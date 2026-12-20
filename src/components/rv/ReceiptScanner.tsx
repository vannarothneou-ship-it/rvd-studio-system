import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Cpu,
  ImagePlus,
  Languages,
  Maximize2,
  Minimize2,
  PenTool,
  Pencil,
  RotateCcw,
  RotateCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import { Btn, F, SlideDrawer, SlidingTabs } from "@/components/rv/ui";
import {
  categoryIcon,
  incomeSourceIcon,
  paymentCardIcon,
} from "@/components/rv/FinanceIcons";
import {
  QuickExpenseDrawer,
  QuickIncomeDrawer,
  QuickStudioIncomeDrawer,
} from "@/components/rv/QuickTxDrawer";
import type {
  ReceiptLineItem,
  ReceiptLowConfidenceField,
  ScannedReceiptResult,
} from "@/lib/receipt-scanner";
import {
  CARD_METHODS,
  EXPENSE_CATEGORIES,
  PERSONAL_CATEGORIES,
  PERSONAL_INCOME_METHODS,
  PERSONAL_INCOME_SOURCES,
  STUDIO_INCOME_SOURCES,
  deletePayment,
  getDB,
  inferSubCategory,
  invoiceView,
  isInvoice,
  money,
  recordPayment,
  safeKhrRate,
  saveExpense,
  setDB,
  shortDate,
  stampFxSnapshot,
  today,
  uid,
  useDB,
  type Account,
  type Currency,
  type DB,
  type Expense,
  type Payment,
  type PersonalIncome,
  type StudioIncome,
} from "@/lib/store";
import {
  learnReceiptRule,
  matchLearnedRule,
  parseReceiptText,
  prepareReceiptUploadPayload,
  scanReceiptLocally,
  warmUpReceiptOcr,
  type ReceiptScanMode,
} from "@/lib/local-receipt-ai";
import { cn } from "@/lib/utils";
import { ownerHeaders } from "@/lib/api-auth";

export {
  ReceiptScannerProvider,
  useReceiptScanner,
} from "@/components/rv/ReceiptScannerContext";

interface RecordedRecord {
  id: string;
  txType: "expense" | "income";
  account: Account;
  amount: number;
  currency: Currency;
  date: string;
  merchantOrPayer: string;
  description: string;
  method: string;
  category: string;
  reference: string;
  confidence: "high" | "medium" | "low";
  notes: string;
  receiptThumb: string;
  saved: boolean;
  savedAs?: "expense" | "personalIncome" | "studioIncome" | "payment";
  projectId?: string;
  matchedInvoiceId?: string;
  studioIncomeMode?: "invoice" | "unmatched";
  subtotal?: number;
  tax?: number;
  change?: number;
  depositedAmount?: number;
  receivedAmount?: number;
  lineItems?: ReceiptLineItem[] | undefined;
  lowConfidenceFields?: ReceiptLowConfidenceField[] | undefined;
  validationWarnings?: string[] | undefined;
  ambiguous?: boolean;
  ambiguityReason?: string;
  engine: "gemini" | "local-ocr";
  matchedRule?: string | undefined;
  mathVerified?: boolean | undefined;
}

function buildDescription(rec: RecordedRecord): string {
  const base = rec.description.trim() || rec.merchantOrPayer.trim();
  return rec.reference
    ? `${base} (${rec.reference})`
    : base || "Scanned transaction";
}

function persistRecordToStore(
  rec: RecordedRecord,
  previousId?: string,
): "expense" | "personalIncome" | "studioIncome" | "payment" {
  let savedKind: "expense" | "personalIncome" | "studioIncome" | "payment" =
    "expense";

  setDB((d) => {
    const rate = safeKhrRate(d.settings.khrRate);
    let next: DB = d;

    if (previousId) {
      if (next.payments.some((p) => p.id === previousId)) {
        next = deletePayment(next, previousId);
      }
      next = {
        ...next,
        expenses: next.expenses.filter((e) => e.id !== previousId),
        personalIncome: (next.personalIncome ?? []).filter(
          (i) => i.id !== previousId,
        ),
        studioIncome: (next.studioIncome ?? []).filter(
          (i) => i.id !== previousId,
        ),
      };
    }

    if (rec.txType === "income") {
      if (rec.account === "Studio") {
        // Match against an open Studio invoice when explicitly chosen
        const targetInv =
          rec.studioIncomeMode === "invoice" && rec.matchedInvoiceId
            ? next.invoices.find(
                (i) => i.id === rec.matchedInvoiceId && isInvoice(i),
              )
            : undefined;

        if (targetInv) {
          savedKind = "payment";
          const convertedAmt =
            targetInv.currency === rec.currency
              ? rec.amount
              : targetInv.currency === "KHR"
                ? Math.round(rec.amount * rate)
                : Math.round((rec.amount / rate) * 100) / 100;
          const payment: Payment = stampFxSnapshot(
            {
              id: rec.id,
              invoiceId: targetInv.id,
              date: rec.date || today(),
              amount: Math.max(0, convertedAmt),
              currency: targetInv.currency,
              method: rec.method || "Bank transfer",
              reference: rec.reference || buildDescription(rec),
              exchangeRate: rate,
            },
            rate,
          );
          return recordPayment(next, payment);
        }

        // Unmatched Studio income -> never falls back to personalIncome
        savedKind = "studioIncome";
        const sinc: StudioIncome = stampFxSnapshot(
          {
            id: rec.id,
            date: rec.date || today(),
            source: STUDIO_INCOME_SOURCES.includes(
              rec.category as (typeof STUDIO_INCOME_SOURCES)[number],
            )
              ? rec.category
              : "Client Payment",
            accountMethod: rec.method || "Bank Transfer",
            description: buildDescription(rec),
            amount: Math.max(0, Number(rec.amount) || 0),
            currency: rec.currency,
            reference: rec.reference || "",
            receipt: rec.receiptThumb,
          },
          rate,
        );
        return {
          ...next,
          studioIncome: [...(next.studioIncome ?? []), sinc],
        };
      }

      savedKind = "personalIncome";
      const inc: PersonalIncome = stampFxSnapshot(
        {
          id: rec.id,
          date: rec.date || today(),
          source: PERSONAL_INCOME_SOURCES.includes(
            rec.category as (typeof PERSONAL_INCOME_SOURCES)[number],
          )
            ? rec.category
            : "Other",
          accountMethod: rec.method || "Debit",
          description: buildDescription(rec),
          amount: Math.max(0, Number(rec.amount) || 0),
          currency: rec.currency,
        },
        rate,
      );
      return {
        ...next,
        personalIncome: [...(next.personalIncome ?? []), inc],
      };
    }

    savedKind = "expense";
    const resolvedDesc =
      rec.merchantOrPayer &&
      !rec.description.toLowerCase().includes(rec.merchantOrPayer.toLowerCase())
        ? `${rec.merchantOrPayer} — ${rec.description}`
        : buildDescription(rec);
    const exp: Expense = stampFxSnapshot(
      {
        id: rec.id,
        date: rec.date || today(),
        projectId: rec.account === "Studio" ? rec.projectId || "" : "",
        category: rec.category || "Other",
        subCategory: inferSubCategory(
          rec.category || "Other",
          `${rec.merchantOrPayer} ${resolvedDesc}`,
        ),
        vendor: rec.method || "Debit",
        description: resolvedDesc,
        amount: Math.max(0, Number(rec.amount) || 0),
        currency: rec.currency,
        receipt: rec.receiptThumb,
        account: rec.account,
      },
      rate,
    );

    return {
      ...next,
      expenses: [...next.expenses, exp],
    };
  });

  return savedKind;
}

function deleteRecordFromStore(id: string) {
  setDB((d) => {
    let next = d;
    if (next.payments.some((p) => p.id === id)) {
      next = deletePayment(next, id);
    }
    return {
      ...next,
      expenses: next.expenses.filter((e) => e.id !== id),
      personalIncome: (next.personalIncome ?? []).filter((i) => i.id !== id),
      studioIncome: (next.studioIncome ?? []).filter((i) => i.id !== id),
    };
  });
}

function resolveCategoryForAccount(
  txType: "expense" | "income",
  account: Account,
  rawCategory: string,
): string {
  if (txType === "income") {
    if (account === "Studio") {
      return STUDIO_INCOME_SOURCES.includes(
        rawCategory as (typeof STUDIO_INCOME_SOURCES)[number],
      )
        ? rawCategory
        : "Client Payment";
    }
    return PERSONAL_INCOME_SOURCES.includes(
      rawCategory as (typeof PERSONAL_INCOME_SOURCES)[number],
    )
      ? rawCategory
      : "Other";
  }

  if (account === "Studio") {
    return EXPENSE_CATEGORIES.includes(
      rawCategory as (typeof EXPENSE_CATEGORIES)[number],
    )
      ? rawCategory
      : "Other";
  }

  return PERSONAL_CATEGORIES.includes(rawCategory) ? rawCategory : "Food";
}

const SCAN_MODES: {
  id: ReceiptScanMode;
  label: string;
  icon: typeof Sparkles;
}[] = [
  { id: "auto", label: "Auto", icon: Sparkles },
  { id: "khm+eng", label: "Khmer", icon: Languages },
  { id: "handwriting", label: "Script", icon: PenTool },
];

export function ReceiptScannerDrawer({
  open,
  defaultAccount = "Personal",
  onClose,
}: {
  open: boolean;
  defaultAccount?: Account;
  onClose: () => void;
}) {
  const db = useDB((d) => d);
  const learnedRules = db.learnedReceiptRules ?? [];
  const [activeAccount, setActiveAccount] = useState<Account>(defaultAccount);
  const [scanMode, setScanMode] = useState<ReceiptScanMode>("auto");
  const [scanDirection, setScanDirection] = useState<
    "auto" | "expense" | "income"
  >("auto");
  const [rotationDeg, setRotationDeg] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanPct, setScanPct] = useState(0);
  const [scanStatus, setScanStatus] = useState("Reading slip…");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [expandImage, setExpandImage] = useState(false);
  const [blurryRetake, setBlurryRetake] = useState<{ reason: string } | null>(
    null,
  );
  const [record, setRecord] = useState<RecordedRecord | null>(null);
  const [ambiguityConfirmed, setAmbiguityConfirmed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [showRawText, setShowRawText] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [scanMeta, setScanMeta] = useState<{
    angle: number;
    lang: "eng+khm" | "eng" | "gemini";
    passes: 1 | 2;
    confidencePct: number;
  } | null>(null);
  const [manualDraft, setManualDraft] = useState<Expense | null>(null);
  const [manualIncomeDraft, setManualIncomeDraft] =
    useState<PersonalIncome | null>(null);
  const [manualStudioIncomeDraft, setManualStudioIncomeDraft] =
    useState<StudioIncome | null>(null);

  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setActiveAccount(defaultAccount);
    }
  }, [open, defaultAccount]);

  const openInvoices = useMemo(() => {
    return db.invoices
      .filter((inv) => isInvoice(inv))
      .map((inv) => {
        const v = invoiceView(inv, db);
        const client = db.clients.find((c) => c.id === inv.clientId);
        return { inv, view: v, clientName: client?.name ?? "Client" };
      })
      .filter((row) => row.view.status !== "Draft" && row.view.balance > 0.01)
      .sort((a, b) => a.inv.due.localeCompare(b.inv.due));
  }, [db]);

  const resetScan = useCallback(() => {
    setScanning(false);
    setScanPct(0);
    setScanStatus("Reading slip…");
    setErrorMsg(null);
    setPreviewUrl("");
    setExpandImage(false);
    setBlurryRetake(null);
    setRecord(null);
    setAmbiguityConfirmed(false);
    setEditing(false);
    setLastFile(null);
    setRotationDeg(0);
    setRawText("");
    setShowRawText(false);
    setScanMeta(null);
  }, []);

  const handleClose = () => {
    resetScan();
    onClose();
  };

  const openManualExpense = () => {
    const targetAcc = activeAccount;
    resetScan();
    onClose();
    setManualDraft({
      id: uid(),
      date: today(),
      projectId: "",
      category:
        targetAcc === "Studio"
          ? (EXPENSE_CATEGORIES[0] ?? "Software and subscriptions")
          : (PERSONAL_CATEGORIES[0] ?? "Food"),
      vendor: "Debit",
      description: "",
      amount: 0,
      currency: "USD",
      receipt: "",
      account: targetAcc,
    });
  };

  const openManualIncome = () => {
    const targetAcc = activeAccount;
    resetScan();
    onClose();
    if (targetAcc === "Studio") {
      setManualStudioIncomeDraft({
        id: uid(),
        date: today(),
        source: "Client Payment",
        accountMethod: "Bank Transfer",
        description: "",
        amount: 0,
        currency: "USD",
      });
      return;
    }
    setManualIncomeDraft({
      id: uid(),
      date: today(),
      source: PERSONAL_INCOME_SOURCES[0] ?? "Salary",
      accountMethod: "Debit",
      description: "",
      amount: 0,
      currency: "USD",
    });
  };

  const scanFile = useCallback(
    async (
      file: File,
      override?: {
        rotation?: number;
        mode?: ReceiptScanMode;
        allowBlurry?: boolean;
      },
    ) => {
      if (
        !file.type.startsWith("image/") &&
        !/\.(heic|heif|png|jpe?g|webp)$/i.test(file.name)
      ) {
        setErrorMsg(
          "Please choose a photo or screenshot image (PNG, JPG, WebP, or HEIC).",
        );
        return;
      }

      const nextRot = override?.rotation ?? rotationDeg;
      const nextMode = override?.mode ?? scanMode;
      const allowBlurry = Boolean(override?.allowBlurry);
      const prevSavedId = record?.saved ? record.id : undefined;
      if (prevSavedId) {
        deleteRecordFromStore(prevSavedId);
      }

      setLastFile(file);
      setScanning(true);
      setScanPct(10);
      setScanStatus("Preparing & checking image focus…");
      setErrorMsg(null);
      setBlurryRetake(null);
      setRecord(null);
      setAmbiguityConfirmed(false);
      setEditing(false);

      const quickUrl =
        typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(file)
          : "";
      if (quickUrl) setPreviewUrl(quickUrl);

      try {
        const dbNow = getDB();
        const s = dbNow.settings;
        const ownerNames = [s.ownerName, s.signatoryName, s.abaName].filter(
          (v) => Boolean(v && v.trim()),
        );

        let finalResult:
          | (ScannedReceiptResult & {
              matchedRule?: string | undefined;
              mathVerified?: boolean | undefined;
            })
          | null = null;
        let thumbUrl = "";
        let previewOut = quickUrl;

        // 1. Pre-process image (blur detection, deskew, grayscale, contrast, resize) & try Gemini Vision first
        let preDetectedAngle = 0;
        let blockedByBlur = false;
        try {
          setScanPct(24);
          setScanStatus("Pre-processing receipt image…");
          const uploadPayload = await prepareReceiptUploadPayload(
            file,
            nextRot,
            allowBlurry,
          );
          previewOut = uploadPayload.previewDataUrl;
          thumbUrl = uploadPayload.thumbDataUrl;
          preDetectedAngle = uploadPayload.detectedAngleDeg ?? 0;
          setPreviewUrl(previewOut);

          if (uploadPayload.isBlurry && !allowBlurry) {
            blockedByBlur = true;
            setBlurryRetake({
              reason:
                uploadPayload.blurReason ||
                "Photo looks blurry or out of focus — please retake a steady shot instead of guessing.",
            });
            return;
          }

          setScanPct(34);
          setScanStatus("Analyzing receipt with Gemini Vision…");
          const res = await fetch("/api/scan-receipt", {
            method: "POST",
            headers: ownerHeaders({ "content-type": "application/json" }),
            body: JSON.stringify({
              imageBase64: uploadPayload.imageBase64,
              mimeType: uploadPayload.mimeType,
              defaultAccount: activeAccount,
              fallbackDate: today(),
            }),
          });
          if (res.ok) {
            const payload = (await res.json()) as {
              ok?: boolean;
              result?: ScannedReceiptResult;
            };
            if (payload.ok && payload.result) {
              if (payload.result.retakeRequired && !allowBlurry) {
                blockedByBlur = true;
                setBlurryRetake({
                  reason:
                    payload.result.retakeReason ||
                    payload.result.ambiguityReason ||
                    "Photo is too blurry to read reliably — please retake instead of guessing.",
                });
                return;
              }
              const matched = matchLearnedRule(
                payload.result.merchantOrPayer,
                `${payload.result.merchantOrPayer} ${payload.result.description}`,
                dbNow.learnedReceiptRules ?? [],
              );
              finalResult = {
                ...payload.result,
                ...(matched
                  ? {
                      txType: matched.txType,
                      category: matched.category,
                      method: matched.method,
                      matchedRule: matched.displayPattern,
                    }
                  : {}),
                engine: "gemini",
              };
              setScanMeta({
                angle: preDetectedAngle,
                lang: "gemini",
                passes: 1,
                confidencePct: 0,
              });
              setRawText("");
              setScanPct(100);
              setScanStatus("Done");
            }
          }
        } catch {
          // Graceful automatic fallback to on-device OCR below unless stopped for blur
        }

        if (blockedByBlur) return;

        // 2. Local Tesseract OCR fallback (offline / unconfigured key / transient error)
        if (!finalResult) {
          setScanPct(40);
          setScanStatus("Running on-device OCR fallback…");
          const localScan = await scanReceiptLocally(
            file,
            today(),
            (pct, status) => {
              setScanPct(pct);
              setScanStatus(status);
            },
            {
              rotationDeg: nextRot,
              mode: nextMode,
              allowBlurry,
              context: {
                ownerNames,
                khrRate: s.khrRate,
                learnedRules: dbNow.learnedReceiptRules ?? [],
                defaultAccount: activeAccount,
              },
            },
          );
          if (localScan.result.retakeRequired && !allowBlurry) {
            setPreviewUrl(localScan.previewDataUrl);
            setBlurryRetake({
              reason:
                localScan.result.retakeReason ||
                localScan.result.ambiguityReason ||
                "Photo is blurry — please retake a steady photo instead of guessing.",
            });
            return;
          }
          finalResult = localScan.result;
          previewOut = localScan.previewDataUrl;
          thumbUrl = localScan.thumbDataUrl;
          setPreviewUrl(previewOut);
          setRawText(localScan.rawText);
          setScanMeta({
            angle: localScan.detectedAngleDeg,
            lang: localScan.engineLang,
            passes: localScan.passes,
            confidencePct: localScan.ocrConfidence,
          });
        }

        if (!finalResult) {
          throw new Error("Could not read receipt text cleanly.");
        }

        const resolvedType =
          scanDirection === "auto" ? finalResult.txType : scanDirection;
        const resolvedAccount: Account = finalResult.account || activeAccount;
        setActiveAccount(resolvedAccount);

        const resolvedCategory = resolveCategoryForAccount(
          resolvedType,
          resolvedAccount,
          finalResult.category,
        );

        const isAmbiguous =
          Boolean(finalResult.ambiguous) || !(finalResult.amount > 0);

        const nextRecord: RecordedRecord = {
          id: uid(),
          txType: resolvedType,
          account: resolvedAccount,
          amount: finalResult.amount,
          currency: finalResult.currency,
          date: finalResult.date || today(),
          merchantOrPayer: finalResult.merchantOrPayer,
          description: finalResult.description,
          method: finalResult.method,
          category: resolvedCategory,
          reference: finalResult.reference,
          confidence: finalResult.confidence,
          notes: finalResult.notes,
          receiptThumb: thumbUrl,
          saved: false,
          projectId: "",
          matchedInvoiceId:
            resolvedAccount === "Studio" &&
            resolvedType === "income" &&
            openInvoices.length === 1
              ? openInvoices[0]!.inv.id
              : "",
          studioIncomeMode:
            resolvedAccount === "Studio" &&
            resolvedType === "income" &&
            openInvoices.length === 1
              ? "invoice"
              : "unmatched",
          ...(finalResult.subtotal !== undefined
            ? { subtotal: finalResult.subtotal }
            : {}),
          ...(finalResult.tax !== undefined ? { tax: finalResult.tax } : {}),
          ...(finalResult.change !== undefined
            ? { change: finalResult.change }
            : {}),
          ...(finalResult.depositedAmount !== undefined
            ? { depositedAmount: finalResult.depositedAmount }
            : {}),
          ...(finalResult.receivedAmount !== undefined
            ? { receivedAmount: finalResult.receivedAmount }
            : {}),
          ...(finalResult.lineItems?.length
            ? { lineItems: finalResult.lineItems }
            : {}),
          ...(finalResult.lowConfidenceFields?.length
            ? { lowConfidenceFields: finalResult.lowConfidenceFields }
            : {}),
          ...(finalResult.validationWarnings?.length
            ? { validationWarnings: finalResult.validationWarnings }
            : {}),
          ...(isAmbiguous ? { ambiguous: true } : {}),
          ...(finalResult.ambiguityReason
            ? { ambiguityReason: finalResult.ambiguityReason }
            : {}),
          engine: finalResult.engine ?? "local-ocr",
          matchedRule: finalResult.matchedRule,
          mathVerified: finalResult.mathVerified,
        };

        // Never auto-save scanned transactions; always open review confirmation UI.
        setEditing(true);
        if (!(nextRecord.amount > 0) && rawText) {
          setShowRawText(true);
        }
        setRecord(nextRecord);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Could not read receipt text cleanly.";
        setErrorMsg(msg);
      } finally {
        if (quickUrl && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(quickUrl);
        }
        setScanning(false);
      }
    },
    [
      activeAccount,
      openInvoices,
      rawText,
      record,
      rotationDeg,
      scanDirection,
      scanMode,
    ],
  );

  // Pre-warm on-device AI worker quietly after drawer animation finishes
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => warmUpReceiptOcr(), 160);
    return () => window.clearTimeout(t);
  }, [open]);

  // Allow Ctrl/Cmd+V image paste while drawer is open
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            setRotationDeg(0);
            void scanFile(blob, { rotation: 0 });
            break;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open, scanFile]);

  const handlePasteButton = async () => {
    try {
      if (!navigator.clipboard?.read) {
        toast.info("Press Ctrl+V or ⌘V to paste a screenshot.");
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], "clipboard-receipt.png", {
            type: imgType,
          });
          setRotationDeg(0);
          void scanFile(file, { rotation: 0 });
          return;
        }
      }
      toast.info(
        "No image found in clipboard. Copy a receipt screenshot first.",
      );
    } catch {
      toast.info("Press Ctrl+V or ⌘V to paste a screenshot.");
    }
  };

  const updateRecord = (patch: Partial<RecordedRecord>) => {
    if (!record) return;
    const nextAccount = patch.account ?? record.account;
    const nextType = patch.txType ?? record.txType;
    const next: RecordedRecord = {
      ...record,
      ...patch,
      account: nextAccount,
      txType: nextType,
    };

    if (
      patch.account !== undefined ||
      patch.txType !== undefined ||
      patch.category !== undefined
    ) {
      next.category = resolveCategoryForAccount(
        next.txType,
        next.account,
        next.category,
      );
    }

    if (patch.amount !== undefined && patch.amount > 0) {
      setAmbiguityConfirmed(true);
    }

    const touchedLearning =
      patch.txType !== undefined ||
      patch.method !== undefined ||
      patch.category !== undefined;
    if (
      touchedLearning &&
      next.merchantOrPayer.trim().length >= 3 &&
      next.merchantOrPayer !== "Scanned Slip"
    ) {
      next.matchedRule = next.merchantOrPayer.trim();
    }

    setRecord(next);
    if (next.saved) {
      persistRecordToStore(next, record.id);
    }
    if (touchedLearning) {
      setDB((d) => ({
        ...d,
        learnedReceiptRules: learnReceiptRule(d.learnedReceiptRules ?? [], {
          merchantOrPayer: next.merchantOrPayer,
          txType: next.txType,
          category: next.category,
          method: next.method === "Credit" ? "Credit" : "Debit",
        }),
      }));
    }
  };

  const handleReparseRaw = () => {
    if (!record) return;
    const dbNow = getDB();
    const s = dbNow.settings;
    const ownerNames = [s.ownerName, s.signatoryName, s.abaName].filter((v) =>
      Boolean(v && v.trim()),
    );
    const parsed = parseReceiptText(rawText, record.date || today(), {
      ownerNames,
      khrRate: s.khrRate,
      learnedRules: dbNow.learnedReceiptRules ?? [],
      defaultAccount: record.account,
    });
    const next: RecordedRecord = {
      ...record,
      txType: parsed.txType,
      account: parsed.account,
      amount: parsed.amount,
      currency: parsed.currency,
      date: parsed.date || today(),
      merchantOrPayer: parsed.merchantOrPayer,
      description: parsed.description,
      method: parsed.method,
      category: parsed.category,
      reference: parsed.reference,
      confidence: parsed.confidence,
      matchedRule: parsed.matchedRule,
      mathVerified: parsed.mathVerified,
      ...(parsed.ambiguous ? { ambiguous: true } : { ambiguous: false }),
      ...(parsed.ambiguityReason
        ? { ambiguityReason: parsed.ambiguityReason }
        : {}),
    };
    setAmbiguityConfirmed(false);
    if (next.saved) {
      persistRecordToStore(next, record.id);
    }
    setRecord(next);
    toast.success("Updated fields from OCR text.");
  };

  const handleRotateAndRescan = () => {
    if (!lastFile) return;
    const nextRot = (rotationDeg + 90) % 360;
    setRotationDeg(nextRot);
    void scanFile(lastFile, { rotation: nextRot });
  };

  const cycleScanMode = () => {
    const idx = SCAN_MODES.findIndex((m) => m.id === scanMode);
    const nextMode = SCAN_MODES[(idx + 1) % SCAN_MODES.length]!.id;
    setScanMode(nextMode);
    if (lastFile && !scanning) {
      void scanFile(lastFile, { mode: nextMode });
    }
  };

  const confirmManualSave = () => {
    if (!record) return;
    if (!(record.amount > 0)) {
      toast.error("Enter a confirmed amount greater than 0.");
      return;
    }
    if (record.ambiguous && !ambiguityConfirmed) {
      toast.error(
        "Please verify the total amount against the receipt before saving.",
      );
      return;
    }
    if (
      record.txType === "income" &&
      record.account === "Studio" &&
      record.studioIncomeMode === "invoice" &&
      !record.matchedInvoiceId
    ) {
      toast.error("Select a Studio invoice or choose Unmatched Studio Income.");
      return;
    }

    let savedAs: "expense" | "personalIncome" | "studioIncome" | "payment";
    try {
      savedAs = persistRecordToStore(
        record,
        record.saved ? record.id : undefined,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save scanned transaction.");
      return;
    }
    const savedRec: RecordedRecord = { ...record, saved: true, savedAs };
    setDB((d) => ({
      ...d,
      learnedReceiptRules: learnReceiptRule(d.learnedReceiptRules ?? [], {
        merchantOrPayer: savedRec.merchantOrPayer,
        txType: savedRec.txType,
        category: savedRec.category,
        method: savedRec.method === "Credit" ? "Credit" : "Debit",
      }),
    }));
    setRecord(savedRec);
    setEditing(false);
    toast.success(
      savedAs === "payment"
        ? "Matched payment recorded to Studio invoice."
        : savedAs === "studioIncome"
          ? "Saved to Studio income ledger."
          : savedAs === "personalIncome"
            ? "Saved to Personal income."
            : `Saved to ${savedRec.account} expenses.`,
    );
  };

  const handleUndoDelete = () => {
    if (!record) return;
    if (record.saved) {
      deleteRecordFromStore(record.id);
      toast.message("Transaction removed.");
    }
    resetScan();
  };

  const CategoryIcon = record
    ? record.txType === "income"
      ? incomeSourceIcon(record.category)
      : categoryIcon(record.category)
    : Sparkles;
  const MethodIcon = record ? paymentCardIcon(record.method) : ScanLine;
  const activeModeMeta =
    SCAN_MODES.find((m) => m.id === scanMode) ?? SCAN_MODES[0]!;
  const ActiveModeIcon = activeModeMeta.icon;

  const activeCategoryChoices = record
    ? record.txType === "income"
      ? record.account === "Studio"
        ? [...STUDIO_INCOME_SOURCES]
        : [...PERSONAL_INCOME_SOURCES]
      : record.account === "Studio"
        ? [...EXPENSE_CATEGORIES]
        : [...PERSONAL_CATEGORIES]
    : [];

  const lowConfSet = useMemo(
    () => new Set<ReceiptLowConfidenceField>(record?.lowConfidenceFields ?? []),
    [record?.lowConfidenceFields],
  );

  const needsAmbiguityCheck = Boolean(
    record && !record.saved && (record.ambiguous || !(record.amount > 0)),
  );
  const canConfirmSave = Boolean(
    record &&
    record.amount > 0 &&
    (!record.ambiguous || ambiguityConfirmed) &&
    !(
      record.txType === "income" &&
      record.account === "Studio" &&
      record.studioIncomeMode === "invoice" &&
      !record.matchedInvoiceId
    ),
  );

  return (
    <>
      <SlideDrawer
        open={open}
        onClose={handleClose}
        title="Scan or Quick Log"
        subtitle={`${activeAccount} Workspace · Review Before Saving`}
        widthClass={record ? "max-w-2xl" : "max-w-lg"}
      >
        <div className="space-y-3.5">
          {/* Controls Bar: Account Switch + OCR Focus + Direction Bias */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <SlidingTabs
                size="xs"
                layoutGroup="scan-workspace-account"
                value={activeAccount}
                onChange={(nextAcc) => {
                  setActiveAccount(nextAcc);
                  if (record && !record.saved) {
                    updateRecord({ account: nextAcc });
                  }
                }}
                options={[
                  { id: "Personal" as Account, label: "Personal", icon: User },
                  {
                    id: "Studio" as Account,
                    label: "Studio",
                    icon: Briefcase,
                  },
                ]}
              />

              <button
                type="button"
                onClick={cycleScanMode}
                title="Tap to cycle OCR focus: Auto, Khmer, Script"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-muted/45 px-3 text-xs font-medium text-foreground transition-[transform,background-color,border-color,color,opacity] hover:border-primary/45 active:scale-95"
              >
                <ActiveModeIcon className="h-3.5 w-3.5 text-primary" />
                <span>{activeModeMeta.label}</span>
              </button>
            </div>

            <SlidingTabs
              size="xs"
              layoutGroup="scan-dir-bias"
              value={scanDirection}
              onChange={setScanDirection}
              options={[
                { id: "auto", label: "Auto" },
                { id: "expense", label: "Expense" },
                { id: "income", label: "Income" },
              ]}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/8 px-3 py-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Always confirms with you before saving
            </span>
            <span className="text-[0.68rem]">Gemini + On-device OCR</span>
          </div>

          {/* Hidden File Inputs */}
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setRotationDeg(0);
                void scanFile(f, { rotation: 0 });
              }
              e.target.value = "";
            }}
          />
          <input
            ref={uploadRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setRotationDeg(0);
                void scanFile(f, { rotation: 0 });
              }
              e.target.value = "";
            }}
          />

          {/* Capture Card + Manual Entry (Idle) */}
          {!scanning && !record && !blurryRetake && (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) {
                    setRotationDeg(0);
                    void scanFile(f, { rotation: 0 });
                  }
                }}
                className={cn(
                  "glass rounded-2xl border border-dashed p-5 text-center transition-colors",
                  dragging
                    ? "border-primary bg-primary/15"
                    : "border-primary/40 bg-gradient-to-b from-primary/10 via-muted/25 to-transparent",
                )}
              >
                <div className="mx-auto mb-2.5 grid h-12 w-12 place-items-center rounded-xl border border-primary/35 bg-primary/15 text-primary">
                  <ScanLine className="h-6 w-6" />
                </div>
                <h3 className="font-display text-base font-bold text-foreground">
                  Snap or upload slip ({activeAccount})
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Reads POS receipts, bank transfers &amp; Khmer/English slips
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => cameraRef.current?.click()}
                    className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-2xl bg-primary px-3 py-3 text-sm font-bold text-primary-foreground shadow-[0_8px_24px_-8px_var(--primary)] transition-transform active:scale-95"
                  >
                    <Camera className="h-5 w-5 shrink-0" />
                    <span>Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => uploadRef.current?.click()}
                    className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border border-border bg-secondary px-3 py-3 text-sm font-bold text-foreground transition-[transform,background-color,border-color,color,opacity] hover:bg-accent active:scale-95"
                  >
                    <ImagePlus className="h-5 w-5 shrink-0 text-primary" />
                    <span>Photo</span>
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handlePasteButton()}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <ClipboardPaste className="h-4 w-4 text-primary" />
                    <span>Paste screenshot</span>
                  </button>
                  {learnedRules.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowRules((v) => !v)}
                      className="font-num inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <Sparkles className="h-4 w-4 text-primary" />
                      <span>Learned rules · {learnedRules.length}</span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 transition-transform",
                          showRules && "rotate-180",
                        )}
                      />
                    </button>
                  )}
                </div>

                {showRules && learnedRules.length > 0 && (
                  <div className="mt-3 max-h-44 overflow-y-auto border-t border-border/60 pt-2.5 text-left">
                    <div className="divide-y divide-border/50">
                      {learnedRules.map((rule) => (
                        <div
                          key={rule.id}
                          className="flex items-center justify-between gap-2 py-1.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {rule.displayPattern}
                            </p>
                            <p className="font-num truncate text-[0.68rem] text-muted-foreground">
                              {rule.txType === "income" ? "In" : "Out"} ·{" "}
                              {rule.category} · {rule.method} · {rule.hits}×
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDB((d) => ({
                                ...d,
                                learnedReceiptRules: (
                                  d.learnedReceiptRules ?? []
                                ).filter((r) => r.id !== rule.id),
                              }))
                            }
                            aria-label={`Delete rule ${rule.displayPattern}`}
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Large Thumb-Friendly Manual Entry Triggers */}
              <div className="space-y-2">
                <p className="label-mono px-1">
                  Or log manually ({activeAccount})
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={openManualExpense}
                    className="flex min-h-[68px] items-center gap-3 rounded-2xl border border-border bg-secondary/75 p-3 text-left transition-[transform,background-color,border-color,color,opacity] hover:border-destructive/45 hover:bg-destructive/8 active:scale-[0.97]"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-destructive/15 text-destructive">
                      <ArrowUpRight className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-foreground">
                        Manual Expense
                      </p>
                      <p className="truncate text-[0.7rem] text-muted-foreground">
                        {activeAccount} spending
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={openManualIncome}
                    className="flex min-h-[68px] items-center gap-3 rounded-2xl border border-border bg-secondary/75 p-3 text-left transition-[transform,background-color,border-color,color,opacity] hover:border-positive/45 hover:bg-positive/10 active:scale-[0.97]"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-positive/15 text-positive">
                      <ArrowDownLeft className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-foreground">
                        Manual Income
                      </p>
                      <p className="truncate text-[0.7rem] text-muted-foreground">
                        {activeAccount === "Studio"
                          ? "Studio receipt"
                          : "Salary, draw & pay"}
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Scanning Progress */}
          {scanning && (
            <div className="glass space-y-3 rounded-2xl border-primary/40 p-4 text-center">
              {previewUrl && (
                <div className="relative mx-auto h-52 w-full overflow-hidden rounded-xl border border-primary/35 bg-black/50">
                  <img
                    src={previewUrl}
                    alt="Scanning receipt"
                    className="h-full w-full object-cover opacity-85"
                  />
                  <span className="pointer-events-none absolute left-3 top-3 h-5 w-5 rounded-tl-lg border-l-2 border-t-2 border-primary" />
                  <span className="pointer-events-none absolute right-3 top-3 h-5 w-5 rounded-tr-lg border-r-2 border-t-2 border-primary" />
                  <span className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 rounded-bl-lg border-b-2 border-l-2 border-primary" />
                  <span className="pointer-events-none absolute bottom-3 right-3 h-5 w-5 rounded-br-lg border-b-2 border-r-2 border-primary" />
                  <div className="scan-sweep pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-primary to-transparent shadow-[0_0_20px_4px_var(--primary)]" />
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-primary">{scanStatus}</span>
                  <span className="font-num text-muted-foreground">
                    {scanPct}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${Math.max(8, scanPct)}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Error Fallback */}
          {errorMsg && !scanning && (
            <div className="space-y-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
              <p className="font-semibold">Could not read image</p>
              <p className="leading-relaxed text-foreground/90">{errorMsg}</p>
              {lastFile && (
                <Btn
                  type="button"
                  variant="gold"
                  onClick={() => void scanFile(lastFile)}
                  className="w-full"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry Scan
                </Btn>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Btn type="button" onClick={openManualExpense}>
                  <ArrowUpRight className="h-3.5 w-3.5 text-destructive" />
                  Manual Expense
                </Btn>
                <Btn type="button" onClick={openManualIncome}>
                  <ArrowDownLeft className="h-3.5 w-3.5 text-positive" />
                  Manual Income
                </Btn>
              </div>
            </div>
          )}

          {/* Blurry Image Retake Request (never guesses digits) */}
          {blurryRetake && !scanning && !record && (
            <div className="space-y-3 rounded-xl border border-warning/40 bg-orange-tint p-4">
              {previewUrl && (
                <div className="overflow-hidden rounded-lg border border-warning/35 bg-black/45">
                  <img
                    src={previewUrl}
                    alt="Blurry receipt preview"
                    className="h-44 w-full object-contain"
                  />
                </div>
              )}
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">
                    Blurry image — please retake
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {blurryRetake.reason}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <Btn
                  type="button"
                  variant="gold"
                  onClick={() => cameraRef.current?.click()}
                  className="min-h-[46px]"
                >
                  <Camera className="h-4 w-4" />
                  Retake Photo
                </Btn>
                <Btn
                  type="button"
                  onClick={() => uploadRef.current?.click()}
                  className="min-h-[46px]"
                >
                  <ImagePlus className="h-4 w-4" />
                  Choose Photo
                </Btn>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-warning/25 pt-2.5">
                <button
                  type="button"
                  onClick={openManualExpense}
                  className="min-h-[36px] text-xs font-semibold text-foreground underline-offset-4 hover:underline"
                >
                  Enter manually instead
                </button>
                {lastFile && (
                  <button
                    type="button"
                    onClick={() =>
                      void scanFile(lastFile, { allowBlurry: true })
                    }
                    className="min-h-[36px] text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    Scan anyway
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Scanned Result & Explicit Confirmation Review (image beside editable fields on tablet/desktop) */}
          {record && !scanning && (
            <div className="grid grid-cols-1 items-start gap-3.5 md:grid-cols-[228px_minmax(0,1fr)]">
              {previewUrl && (
                <div className="space-y-2 md:sticky md:top-0">
                  <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-black/35">
                    <img
                      src={previewUrl}
                      alt="Uploaded slip"
                      className={cn(
                        "w-full transition-[transform,background-color,border-color,color,opacity] duration-200",
                        expandImage
                          ? "max-h-96 object-contain bg-black/70"
                          : "h-44 object-contain md:h-72",
                      )}
                    />
                    <div className="absolute right-2 top-2 flex items-center gap-1.5">
                      {lastFile && (
                        <button
                          type="button"
                          onClick={handleRotateAndRescan}
                          aria-label="Rotate 90 degrees and rescan"
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-white/20 bg-black/65 px-2.5 py-1 text-[0.68rem] font-medium text-white backdrop-blur-md transition-transform active:scale-95"
                        >
                          <RotateCw className="h-3 w-3" />
                          <span>Rotate</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandImage((v) => !v)}
                        aria-label={
                          expandImage ? "Compact preview" : "Expand preview"
                        }
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-white/20 bg-black/65 px-2.5 py-1 text-[0.68rem] font-medium text-white backdrop-blur-md transition-transform active:scale-95"
                      >
                        {expandImage ? (
                          <>
                            <Minimize2 className="h-3 w-3" />
                            <span>Fit</span>
                          </>
                        ) : (
                          <>
                            <Maximize2 className="h-3 w-3" />
                            <span>Full</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  {record.receiptThumb && (
                    <p className="px-1 text-[0.68rem] font-medium text-muted-foreground">
                      Image attaches to{" "}
                      {record.txType === "income" &&
                      record.account === "Personal"
                        ? "review"
                        : "saved transaction"}
                    </p>
                  )}
                </div>
              )}

              <div className="min-w-0 space-y-3">
                {/* Ambiguity / Missing Amount Gate */}
                {needsAmbiguityCheck && (
                  <div className="space-y-2 rounded-xl border border-warning/40 bg-orange-tint p-3 text-xs">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                      <div className="space-y-1">
                        <p className="font-semibold text-foreground">
                          Manual verification required
                        </p>
                        <p className="text-muted-foreground">
                          {record.ambiguityReason ||
                            "The receipt amount is missing or unclear. Edit the amount and verify against the slip before saving."}
                        </p>
                      </div>
                    </div>
                    {record.amount > 0 && record.ambiguous && (
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-warning/35 bg-card/80 px-2.5 py-2 font-medium text-foreground">
                        <input
                          type="checkbox"
                          checked={ambiguityConfirmed}
                          onChange={(e) =>
                            setAmbiguityConfirmed(e.target.checked)
                          }
                          className="h-4 w-4 accent-primary"
                        />
                        <span>
                          I verified the final total (
                          {money(record.amount, record.currency)}) on the
                          receipt
                        </span>
                      </label>
                    )}
                  </div>
                )}

                {/* Summary Card */}
                <div
                  className={cn(
                    "rounded-2xl border p-4 transition-colors",
                    record.saved
                      ? "border-positive/40 bg-positive/12"
                      : "border-primary/40 bg-primary/12",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "grid h-10 w-10 shrink-0 place-items-center rounded-xl",
                          record.saved
                            ? "bg-positive/20 text-positive"
                            : "bg-primary/20 text-primary",
                        )}
                      >
                        {record.saved ? (
                          <CheckCircle2 className="h-5 w-5" />
                        ) : record.txType === "income" ? (
                          <ArrowDownLeft className="h-5 w-5" />
                        ) : (
                          <ArrowUpRight className="h-5 w-5" />
                        )}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-[0.68rem] font-semibold uppercase tracking-wider text-muted-foreground">
                            {record.account} ·{" "}
                            {record.txType === "income" ? "Income" : "Expense"}{" "}
                            · {record.saved ? "Saved" : "Review"}
                          </p>
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[0.62rem] font-semibold",
                              record.confidence === "high"
                                ? "bg-green-tint text-positive"
                                : record.confidence === "medium"
                                  ? "bg-orange-tint text-warning"
                                  : "bg-red-tint text-destructive",
                            )}
                          >
                            {record.confidence} conf.
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditing((v) => !v)}
                          title="Tap to edit amount or details"
                          className="group mt-0.5 inline-flex items-center gap-1.5 rounded-lg text-left transition-opacity hover:opacity-85 active:scale-[0.98]"
                        >
                          <span
                            className={cn(
                              "font-num text-2xl font-extrabold tracking-tight",
                              record.txType === "income"
                                ? "text-positive"
                                : "text-foreground",
                            )}
                          >
                            {money(
                              record.txType === "income"
                                ? record.amount
                                : -record.amount,
                              record.currency,
                              true,
                            )}
                          </span>
                          <Pencil className="h-3.5 w-3.5 text-muted-foreground opacity-70 transition-colors group-hover:text-primary group-hover:opacity-100" />
                        </button>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                      <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/50 px-1.5 py-0.5 text-[0.64rem] font-semibold text-foreground">
                        {record.engine === "gemini" ? (
                          <>
                            <Sparkles className="h-3 w-3 text-primary" />
                            Gemini Vision
                          </>
                        ) : (
                          <>
                            <Cpu className="h-3 w-3 text-muted-foreground" />
                            On-device OCR
                          </>
                        )}
                      </span>
                      {scanMeta && record.engine === "local-ocr" && (
                        <span className="font-num text-[0.65rem] font-medium text-muted-foreground">
                          {scanMeta.lang === "eng+khm" ? "KH+EN" : "EN"} ·{" "}
                          {scanMeta.passes}×
                          {scanMeta.confidencePct > 0
                            ? ` · ${scanMeta.confidencePct}%`
                            : ""}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Extracted Subtotal / Tax / Change / Deposited / Received / Line Items */}
                  {(record.subtotal !== undefined ||
                    record.tax !== undefined ||
                    record.change !== undefined ||
                    record.depositedAmount !== undefined ||
                    record.receivedAmount !== undefined ||
                    (record.lineItems && record.lineItems.length > 0)) && (
                    <div className="mt-2 space-y-1.5 border-t border-border/40 pt-2 text-[0.68rem]">
                      <div className="flex flex-wrap gap-1.5">
                        {record.subtotal !== undefined && (
                          <span className="font-num rounded-md bg-background/50 px-2 py-0.5 text-muted-foreground">
                            Subtotal:{" "}
                            <b className="text-foreground">
                              {money(record.subtotal, record.currency)}
                            </b>
                          </span>
                        )}
                        {record.tax !== undefined && (
                          <span
                            className={cn(
                              "font-num rounded-md px-2 py-0.5",
                              lowConfSet.has("tax")
                                ? "border border-warning/45 bg-orange-tint text-warning"
                                : "bg-background/50 text-muted-foreground",
                            )}
                          >
                            Tax:{" "}
                            <b className="text-foreground">
                              {money(record.tax, record.currency)}
                            </b>
                          </span>
                        )}
                        {record.change !== undefined && (
                          <span className="font-num rounded-md bg-background/50 px-2 py-0.5 text-muted-foreground">
                            Change:{" "}
                            <b className="text-foreground">
                              {money(record.change, record.currency)}
                            </b>
                          </span>
                        )}
                        {record.depositedAmount !== undefined && (
                          <span className="font-num rounded-md bg-background/50 px-2 py-0.5 text-muted-foreground">
                            Deposited:{" "}
                            <b className="text-foreground">
                              {money(record.depositedAmount, record.currency)}
                            </b>
                          </span>
                        )}
                        {record.receivedAmount !== undefined && (
                          <span className="font-num rounded-md bg-background/50 px-2 py-0.5 text-muted-foreground">
                            Received:{" "}
                            <b className="text-foreground">
                              {money(record.receivedAmount, record.currency)}
                            </b>
                          </span>
                        )}
                      </div>
                      {record.lineItems && record.lineItems.length > 0 && (
                        <div className="rounded-xl bg-background/45 px-2.5 py-1.5 text-[0.68rem] text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            {record.lineItems.length} items detected:
                          </span>{" "}
                          {record.lineItems
                            .slice(0, 3)
                            .map(
                              (it) =>
                                `${it.qty > 1 ? `${it.qty}× ` : ""}${it.description} (${money(it.price, record.currency)})`,
                            )
                            .join(" · ")}
                          {record.lineItems.length > 3
                            ? ` +${record.lineItems.length - 3} more`
                            : ""}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-medium text-foreground">
                      <MethodIcon className="h-3.5 w-3.5 text-primary" />
                      {record.method}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-foreground">
                      <CategoryIcon className="h-3.5 w-3.5 text-primary" />
                      {record.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-num">{shortDate(record.date)}</span>
                    {record.mathVerified && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-positive">
                          <Check className="h-3 w-3" />
                          Math verified
                        </span>
                      </>
                    )}
                    {record.matchedRule && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-primary">
                          <Sparkles className="h-3 w-3" />
                          Rule: {record.matchedRule}
                        </span>
                      </>
                    )}
                  </div>

                  <p className="mt-1.5 truncate text-sm font-semibold text-foreground">
                    {record.merchantOrPayer || "Scanned slip"}
                    {record.description &&
                    record.description !== record.merchantOrPayer
                      ? ` — ${record.description}`
                      : ""}
                  </p>

                  {/* Account + Direction + Method + OCR inspector controls */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SlidingTabs
                        size="xs"
                        layoutGroup="scan-res-account"
                        value={record.account}
                        onChange={(v) => updateRecord({ account: v })}
                        options={[
                          { id: "Personal" as Account, label: "Personal" },
                          { id: "Studio" as Account, label: "Studio" },
                        ]}
                      />
                      <SlidingTabs
                        size="xs"
                        layoutGroup="scan-res-type"
                        value={record.txType}
                        onChange={(v) => updateRecord({ txType: v })}
                        options={[
                          { id: "expense", label: "Out" },
                          { id: "income", label: "In" },
                        ]}
                      />
                      <div className="flex items-center gap-1">
                        {(record.txType === "income"
                          ? PERSONAL_INCOME_METHODS
                          : CARD_METHODS
                        ).map((m) => {
                          const active = record.method === m;
                          return (
                            <button
                              key={m}
                              type="button"
                              onClick={() => updateRecord({ method: m })}
                              className={cn(
                                "min-h-[34px] rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                                active
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-card/60 text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {m}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {rawText && (
                      <button
                        type="button"
                        onClick={() => setShowRawText((v) => !v)}
                        className="inline-flex min-h-[34px] items-center gap-1 px-2 text-xs font-medium text-primary hover:underline"
                      >
                        <span>OCR</span>
                        <ChevronDown
                          className={cn(
                            "h-3.5 w-3.5 transition-transform",
                            showRawText && "rotate-180",
                          )}
                        />
                      </button>
                    )}
                  </div>

                  {/* Studio Income Invoice Matcher vs Unmatched Studio Income */}
                  {record.account === "Studio" &&
                    record.txType === "income" && (
                      <div className="mt-3 space-y-2 rounded-xl border border-primary/35 bg-background/55 p-3">
                        <p className="label-mono">Studio income destination</p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateRecord({
                                studioIncomeMode: "invoice",
                                matchedInvoiceId:
                                  record.matchedInvoiceId ||
                                  openInvoices[0]?.inv.id ||
                                  "",
                              })
                            }
                            disabled={openInvoices.length === 0}
                            className={cn(
                              "rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition-colors disabled:opacity-45",
                              record.studioIncomeMode === "invoice"
                                ? "border-primary bg-primary/15 text-primary"
                                : "border-border bg-card/50 text-muted-foreground hover:text-foreground",
                            )}
                          >
                            Match Invoice ({openInvoices.length})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateRecord({
                                studioIncomeMode: "unmatched",
                                matchedInvoiceId: "",
                              })
                            }
                            className={cn(
                              "rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition-colors",
                              record.studioIncomeMode !== "invoice"
                                ? "border-primary bg-primary/15 text-primary"
                                : "border-border bg-card/50 text-muted-foreground hover:text-foreground",
                            )}
                          >
                            Unmatched Studio Income
                          </button>
                        </div>
                        {record.studioIncomeMode === "invoice" &&
                          openInvoices.length > 0 && (
                            <select
                              aria-label="Match Studio invoice"
                              value={record.matchedInvoiceId || ""}
                              onChange={(e) =>
                                updateRecord({
                                  matchedInvoiceId: e.target.value,
                                })
                              }
                              className="field h-10 text-base sm:text-xs"
                            >
                              <option value="">Choose unpaid invoice…</option>
                              {openInvoices.map(({ inv, view, clientName }) => (
                                <option key={inv.id} value={inv.id}>
                                  {inv.no} · {clientName} · Due{" "}
                                  {money(view.balance, inv.currency)}
                                </option>
                              ))}
                            </select>
                          )}
                      </div>
                    )}

                  {/* 1-Tap Category / Source Chips */}
                  <div className="no-scrollbar mt-2.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
                    {activeCategoryChoices.map((cat) => {
                      const Icon =
                        record.txType === "income"
                          ? incomeSourceIcon(cat)
                          : categoryIcon(cat);
                      const active = record.category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => updateRecord({ category: cat })}
                          className={cn(
                            "inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold transition-colors",
                            active
                              ? "border-primary bg-primary/20 text-primary"
                              : "border-border/80 bg-card/45 text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span>{cat}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Raw OCR Text Inspector */}
                {showRawText && (
                  <div className="space-y-2 rounded-2xl border border-border bg-muted/35 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="label-mono">OCR text</span>
                      <button
                        type="button"
                        onClick={handleReparseRaw}
                        className="rounded-lg bg-primary px-2.5 py-1 text-[0.68rem] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                      >
                        Re-parse
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={rawText}
                      onChange={(e) => setRawText(e.target.value)}
                      placeholder="Edit detected text and tap Re-parse…"
                      className="field w-full resize-y font-mono text-base sm:text-xs"
                    />
                  </div>
                )}

                {/* Low-confidence / Validation highlights notice */}
                {lowConfSet.size > 0 && !record.saved && (
                  <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-orange-tint px-3 py-2 text-xs text-foreground">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Check highlighted fields (
                        {Array.from(lowConfSet).join(", ")})
                      </p>
                      {record.validationWarnings &&
                        record.validationWarnings.length > 0 && (
                          <p className="text-[0.7rem] text-muted-foreground">
                            {record.validationWarnings[0]}
                          </p>
                        )}
                    </div>
                  </div>
                )}

                {/* Full Editable Field Review with low-confidence highlighting */}
                {(editing || !record.saved) && (
                  <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-border bg-muted/35 p-3">
                    <F
                      label={
                        lowConfSet.has("amount") ? "Amount · Check" : "Amount"
                      }
                      className={cn(
                        "col-span-1",
                        lowConfSet.has("amount") && "text-warning",
                      )}
                    >
                      <input
                        aria-label="Receipt amount"
                        type="number"
                        step="any"
                        inputMode="decimal"
                        data-low-confidence={
                          lowConfSet.has("amount") ? "true" : undefined
                        }
                        className={cn(
                          "field font-num text-base sm:text-sm",
                          lowConfSet.has("amount") &&
                            "border-warning/75 bg-orange-tint ring-1 ring-warning/35",
                        )}
                        value={record.amount || ""}
                        onChange={(e) =>
                          updateRecord({ amount: Number(e.target.value) || 0 })
                        }
                      />
                    </F>
                    <F
                      label={
                        lowConfSet.has("currency")
                          ? "Currency · Check"
                          : "Currency"
                      }
                      className={cn(
                        "col-span-1",
                        lowConfSet.has("currency") && "text-warning",
                      )}
                    >
                      <div
                        data-low-confidence={
                          lowConfSet.has("currency") ? "true" : undefined
                        }
                        className={cn(
                          "flex gap-1.5 rounded-lg pt-0.5",
                          lowConfSet.has("currency") &&
                            "ring-1 ring-warning/50 p-0.5",
                        )}
                      >
                        {(["USD", "KHR"] as Currency[]).map((cur) => (
                          <button
                            key={cur}
                            type="button"
                            onClick={() => updateRecord({ currency: cur })}
                            className={cn(
                              "font-num min-h-[42px] flex-1 rounded-lg border text-xs font-semibold transition-colors",
                              record.currency === cur
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-card/50 text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {cur}
                          </button>
                        ))}
                      </div>
                    </F>
                    <F
                      label={lowConfSet.has("date") ? "Date · Check" : "Date"}
                      className={cn(
                        "col-span-1",
                        lowConfSet.has("date") && "text-warning",
                      )}
                    >
                      <input
                        aria-label="Receipt date"
                        type="date"
                        data-low-confidence={
                          lowConfSet.has("date") ? "true" : undefined
                        }
                        className={cn(
                          "field font-num text-base sm:text-sm",
                          lowConfSet.has("date") &&
                            "border-warning/75 bg-orange-tint ring-1 ring-warning/35",
                        )}
                        value={record.date}
                        onChange={(e) => updateRecord({ date: e.target.value })}
                      />
                    </F>
                    <F
                      label={
                        lowConfSet.has("merchant")
                          ? "Merchant / Payer · Check"
                          : "Merchant / Payer"
                      }
                      className={cn(
                        "col-span-1",
                        lowConfSet.has("merchant") && "text-warning",
                      )}
                    >
                      <input
                        aria-label="Merchant or payer"
                        data-low-confidence={
                          lowConfSet.has("merchant") ? "true" : undefined
                        }
                        className={cn(
                          "field text-base sm:text-sm",
                          lowConfSet.has("merchant") &&
                            "border-warning/75 bg-orange-tint ring-1 ring-warning/35",
                        )}
                        value={record.merchantOrPayer}
                        onChange={(e) =>
                          updateRecord({ merchantOrPayer: e.target.value })
                        }
                      />
                    </F>
                    <F label="Reference / ID" className="col-span-1">
                      <input
                        aria-label="Transaction reference"
                        className="field font-num text-base sm:text-sm"
                        value={record.reference}
                        onChange={(e) =>
                          updateRecord({ reference: e.target.value })
                        }
                      />
                    </F>
                    {record.account === "Studio" &&
                      record.txType === "expense" &&
                      db.projects.length > 0 && (
                        <F label="Project (optional)" className="col-span-1">
                          <select
                            aria-label="Studio project"
                            className="field text-base sm:text-xs"
                            value={record.projectId || ""}
                            onChange={(e) =>
                              updateRecord({ projectId: e.target.value })
                            }
                          >
                            <option value="">General overhead</option>
                            {db.projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.code} · {p.name}
                              </option>
                            ))}
                          </select>
                        </F>
                      )}
                    <F label="Note" className="col-span-2">
                      <input
                        aria-label="Transaction note"
                        className="field text-base sm:text-sm"
                        value={record.description}
                        onChange={(e) =>
                          updateRecord({ description: e.target.value })
                        }
                      />
                    </F>
                  </div>
                )}

                {/* Action Bar */}
                <div className="grid grid-cols-2 gap-2.5 border-t border-border/70 pt-3">
                  {record.saved ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <Btn
                          type="button"
                          variant="danger"
                          onClick={handleUndoDelete}
                          className="px-2"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Undo
                        </Btn>
                        <Btn
                          type="button"
                          onClick={() => setEditing((e) => !e)}
                          className="px-2"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {editing ? "Less" : "Edit"}
                        </Btn>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Btn type="button" onClick={resetScan} className="px-2">
                          <Camera className="h-3.5 w-3.5" />
                          Next
                        </Btn>
                        <Btn
                          type="button"
                          variant="gold"
                          onClick={handleClose}
                          className="px-2"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Done
                        </Btn>
                      </div>
                    </>
                  ) : (
                    <>
                      <Btn type="button" onClick={resetScan}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        Rescan
                      </Btn>
                      <Btn
                        type="button"
                        variant="gold"
                        disabled={!canConfirmSave}
                        onClick={confirmManualSave}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Confirm &amp; Save
                      </Btn>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </SlideDrawer>

      <QuickExpenseDrawer
        item={manualDraft}
        onClose={() => setManualDraft(null)}
        onSave={(v) => {
          try {
            setDB((d) => saveExpense(d, v));
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save expense.");
            return;
          }
          toast.success(`${v.account || "Personal"} expense saved.`, {
            action: {
              label: "Undo",
              onClick: () =>
                setDB((d) => ({
                  ...d,
                  expenses: d.expenses.filter((x) => x.id !== v.id),
                })),
            },
          });
        }}
      />

      <QuickIncomeDrawer
        item={manualIncomeDraft}
        onClose={() => setManualIncomeDraft(null)}
        onSave={(v) => {
          setDB((d) => ({
            ...d,
            personalIncome: [...(d.personalIncome ?? []), v],
          }));
          toast.success("Personal income saved.", {
            action: {
              label: "Undo",
              onClick: () =>
                setDB((d) => ({
                  ...d,
                  personalIncome: (d.personalIncome ?? []).filter(
                    (x) => x.id !== v.id,
                  ),
                })),
            },
          });
        }}
      />

      <QuickStudioIncomeDrawer
        item={manualStudioIncomeDraft}
        onClose={() => setManualStudioIncomeDraft(null)}
        onSave={(v) => {
          setDB((d) => ({
            ...d,
            studioIncome: [...(d.studioIncome ?? []), v],
          }));
          toast.success("Studio income saved.", {
            action: {
              label: "Undo",
              onClick: () =>
                setDB((d) => ({
                  ...d,
                  studioIncome: (d.studioIncome ?? []).filter(
                    (x) => x.id !== v.id,
                  ),
                })),
            },
          });
        }}
      />
    </>
  );
}
