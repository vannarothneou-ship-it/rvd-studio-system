import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { WorkflowRouteError } from "@/components/rv/WorkflowErrorBoundary";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  Eraser,
  FilePlus2,
  FileText,
  GripVertical,
  Image as ImageIcon,
  ImagePlus,
  Maximize2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Trash2,
  Upload,
  Wallet,
  Wand2,
} from "lucide-react";
import { InvoiceDoc, type InvoiceDocSlots } from "@/components/rv/InvoiceDoc";
import {
  CanvasAddLine,
  CanvasClientSelect,
  CanvasDate,
  CanvasDndProvider,
  CanvasDiscountLabel,
  CanvasImages,
  CanvasItemRows,
  CanvasNotes,
  CanvasPaymentTermsEditor,
  CanvasRatesEditor,
  CanvasTermsEditor,
  CanvasThankYou,
} from "@/components/rv/InvoiceCanvasEditor";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { BakongPayActions, KHQRCard } from "@/components/rv/KHQRCard";
import { PaymentEditorDrawer } from "@/components/rv/PaymentEditorDrawer";
import { ProjectWorkflowPipeline } from "@/components/rv/ProjectWorkflowPipeline";
import { ServicePicker } from "@/components/rv/ServicePicker";
import { shareDocument } from "@/lib/doc-share";
import { removeImageBackgroundDataUrl } from "@/lib/image-bg";
import { buildLocalDraft } from "@/ai/brief-and-suggestions";
import { requestDraftWithGemini } from "@/ai/client";
import type { DraftKind } from "@/ai/types";
import {
  Btn,
  F,
  Glass,
  Modal,
  Pill,
  Sel,
  SlidingTabs,
} from "@/components/rv/ui";
import {
  DOCUMENT_TYPES,
  PAYMENT_MODES,
  PAYMENT_STATUS_OVERRIDES,
  addDays,
  convertDocument,
  deletePayment,
  docTexts,
  documentKind,
  hasDocTextOverrides,
  type DocTexts,
  fileToDataUrl,
  getDB,
  invoiceDeleteBlocker,
  invoiceView,
  isInvoice,
  money,
  nextInvoiceNo,
  reconcileProjects,
  recordPayment,
  restorePayment,
  safeKhrRate,
  saveDocument,
  serviceItem,
  setDB,
  shortDate,
  today,
  uid,
  updatePayment,
  updateProject,
  useDB,
  type DocumentImageRatio,
  type DocumentImageSize,
  type DocumentType,
  type Img,
  type Invoice,
  type Item,
  type Payment,
  type PaymentMode,
  type PaymentStatusOverride,
  lineTotal,
} from "@/lib/store";
import { showUndoToast } from "@/lib/undo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/invoices/$id")({
  validateSearch: (
    s: Record<string, unknown>,
  ): {
    client?: string;
    project?: string;
    service?: string;
    kind?: DocumentType;
  } => ({
    ...(typeof s["client"] === "string" ? { client: s["client"] } : {}),
    ...(typeof s["project"] === "string" ? { project: s["project"] } : {}),
    ...(typeof s["service"] === "string" ? { service: s["service"] } : {}),
    ...(DOCUMENT_TYPES.includes(s["kind"] as DocumentType)
      ? { kind: s["kind"] as DocumentType }
      : {}),
  }),
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Document workspace · RothVan Studio" },
      {
        name: "description",
        content:
          "Canva-style Bento document workspace for quotations, agreements, invoices, and delivery notes.",
      },
      { property: "og:title", content: "Document workspace · RothVan Studio" },
      {
        property: "og:description",
        content:
          "Canva-style Bento document workspace for quotations, agreements, invoices, and delivery notes.",
      },
    ],
  }),
  component: Editor,
  errorComponent: WorkflowRouteError,
});

const DEFAULT_SECTION_ORDER = [
  "details",
  "items",
  "totals",
  "payments",
  "signatures",
  "photos",
] as const;

type CanvasZoom = "fit" | 0.75 | 1 | 1.15;

const blankItem = (): Item => ({
  id: uid(),
  description: "",
  scope: "",
  timeline: "",
  qty: 1,
  price: 0,
});

function arrayMove<T>(arr: T[], from: number, to: number): T[] {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= arr.length ||
    to >= arr.length
  )
    return arr;
  const copy = [...arr];
  const [moved] = copy.splice(from, 1);
  if (moved !== undefined) copy.splice(to, 0, moved);
  return copy;
}

function makeNew(search: {
  client?: string;
  project?: string;
  service?: string;
  kind?: DocumentType;
}): Invoice {
  const db = getDB();
  const issue = today();
  const proj = db.projects.find((p) => p.id === search.project);
  const svc = db.services.find(
    (s) => s.id === (search.service ?? proj?.serviceId),
  );
  const item = svc
    ? {
        ...serviceItem(svc, "USD", safeKhrRate(db.settings.khrRate)),
        price: proj?.quote || svc.rate,
      }
    : blankItem();
  return {
    id: uid(),
    kind: search.kind ?? "Invoice",
    no: nextInvoiceNo(issue, db.invoices, search.kind),
    clientId: search.client ?? proj?.clientId ?? "",
    projectId: proj?.id ?? "",
    issue,
    due: addDays(issue, db.settings.dueDays),
    currency: "USD",
    discount: 0,
    sent: false,
    showSchedule: search.kind !== "Delivery note",
    includeTerms: true,
    includeRates: true,
    notes: "",
    items: [item],
    images: [],
    response: "Pending",
    paymentMode: proj?.workflow?.payAfterCompletion
      ? "pay-upon-completion"
      : "standard",
    paymentStatusOverride: "Auto",
    sectionOrder: [...DEFAULT_SECTION_ORDER],
  };
}

function Editor() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const nav = useNavigate();
  const db = useDB((d) => d);
  const stored = db.invoices.find((i) => i.id === id);
  const [draft, setDraft] = useState<Invoice>(() => stored ?? makeNew(search));
  useEffect(() => {
    if (stored) setDraft(stored);
  }, [stored]);

  type InspectorTab = "setup" | "payments" | "media";
  const [tab, setTab] = useState<"form" | "preview">("form");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("setup");
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [bgBusyId, setBgBusyId] = useState<string | null>(null);
  const [uploadTargetItemId, setUploadTargetItemId] = useState<string>(
    () => (stored ?? makeNew(search)).items[0]?.id ?? "__general__",
  );
  const addPhotoItemIdRef = useRef<string | null>(null);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const [canvasScale, setCanvasScale] = useState(1);
  const [canvasZoom, setCanvasZoom] = useState<CanvasZoom>("fit");
  const [paymentDrawerState, setPaymentDrawerState] = useState<{
    payment: Payment;
    isExisting: boolean;
  } | null>(null);
  const [newClient, setNewClient] = useState(false);
  const [followNote, setFollowNote] = useState("");
  const [draftBusy, setDraftBusy] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const kind = documentKind(draft);
  const effectiveInspectorTab: InspectorTab =
    !isInvoice(draft) && inspectorTab === "payments" ? "setup" : inspectorTab;
  const effectiveUploadTargetItemId =
    uploadTargetItemId === "__general__"
      ? "__general__"
      : draft.items.some((it) => it.id === uploadTargetItemId)
        ? uploadTargetItemId
        : (draft.items[0]?.id ?? "__general__");

  const resetKey = `${id}|${search.kind ?? ""}|${search.client ?? ""}|${search.project ?? ""}|${search.service ?? ""}`;
  const prevResetKeyRef = useRef<string>(resetKey);
  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) return;
    prevResetKeyRef.current = resetKey;
    if (id === "new") {
      setDraft(makeNew(search));
    } else if (stored) {
      setDraft(stored);
    }
  }, [resetKey, id, search, stored]);

  const isNew = !stored;
  const v = invoiceView(draft, db);
  const dirty = stored
    ? JSON.stringify(stored) !== JSON.stringify(draft)
    : Boolean(draft.clientId || draft.items.some((i) => i.description.trim()));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const up = (p: Partial<Invoice>) => {
    setSaveError(null);
    setDraft((d) => ({ ...d, ...p }));
  };
  const upItem = (iid: string, p: Partial<Item>) => {
    setSaveError(null);
    setDraft((d) => ({
      ...d,
      items: d.items.map((x) => (x.id === iid ? { ...x, ...p } : x)),
    }));
  };

  const save = (extra: Partial<Invoice> = {}) => {
    const inv = { ...draft, ...extra };
    if (!inv.clientId) {
      const message = "Choose a client in Setup before saving.";
      setSaveError(message);
      setInspectorTab("setup");
      setTab("form");
      toast.error(message);
      return undefined;
    }
    if (!inv.items.some((it) => it.description.trim())) {
      const message = "Add at least one line item description before saving.";
      setSaveError(message);
      setInspectorTab("setup");
      setTab("form");
      toast.error(message);
      return undefined;
    }
    try {
      setDB((d) => saveDocument(d, inv));
      setSaveError(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unable to save";
      setSaveError(message);
      toast.error(message);
      return undefined;
    }
    const saved = getDB().invoices.find((i) => i.id === inv.id) ?? inv;
    setDraft(saved);
    if (isNew)
      nav({ to: "/invoices/$id", params: { id: inv.id }, replace: true });
    return saved;
  };

  const acceptAndConvert = (nextKind: DocumentType) => {
    const patch: Partial<Invoice> =
      kind === "Invoice"
        ? { sent: true }
        : {
            sent: true,
            response: "Accepted",
            confirmedOn: draft.confirmedOn || today(),
            confirmedBy:
              draft.confirmedBy || client?.contact || client?.name || "",
          };
    const source = save(patch);
    if (!source) return;
    const copy = convertDocument(
      source,
      nextKind,
      getDB().invoices,
      today(),
      db.settings.dueDays,
    );
    setDB((d) => saveDocument(d, copy));
    toast.success(`Created ${nextKind.toLowerCase()} ${copy.no}`);
    nav({ to: "/invoices/$id", params: { id: copy.id } });
  };

  const client = db.clients.find((c) => c.id === draft.clientId);
  const project = db.projects.find((p) => p.id === draft.projectId);
  const relatedDocs = project
    ? db.invoices.filter((i) => i.projectId === project.id)
    : db.invoices.filter(
        (i) => i.sourceId === draft.id || i.id === draft.sourceId,
      );
  const pays = db.payments
    .filter((p) => p.invoiceId === draft.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const fileRef = useRef<HTMLInputElement>(null);
  const sigRef = useRef<HTMLInputElement>(null);

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const handleItemDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromIdx = draft.items.findIndex((it) => it.id === String(active.id));
    const toIdx = draft.items.findIndex((it) => it.id === String(over.id));
    if (fromIdx < 0 || toIdx < 0) return;
    up({ items: arrayMove(draft.items, fromIdx, toIdx) });
  };

  const openNewPaymentDrawer = (
    presetRatio?: number,
    presetStatus: Payment["status"] = "Completed",
    presetRef = "",
  ) => {
    if (isNew) {
      const saved = save();
      if (!saved) return;
    }
    const baseBalance = Math.max(0, v.balance);
    const cur = draft.currency;
    const rawAmt =
      presetRatio !== undefined
        ? Math.min(baseBalance || v.total, v.total * presetRatio)
        : baseBalance;
    const rounded =
      cur === "KHR" ? Math.round(rawAmt) : Math.round(rawAmt * 100) / 100;
    setPaymentDrawerState({
      isExisting: false,
      payment: {
        id: uid(),
        invoiceId: draft.id,
        date: today(),
        amount: rounded,
        currency: cur,
        exchangeRate: safeKhrRate(draft.exchangeRate ?? db.settings.khrRate),
        method: "KHQR",
        reference: presetRef,
        status: presetStatus,
        note: "",
      },
    });
  };

  /** One "write note" action: Gemini if reachable, local template otherwise. */
  const writeNote = async () => {
    setDraftBusy("notes");
    const ctx = {
      docNo: draft.no,
      clientName: client?.name,
      projectName: project?.name,
      amountFormatted: money(v.total, draft.currency),
      balanceFormatted: money(v.balance, draft.currency),
      dueDate: draft.due,
      currency: draft.currency,
    };
    try {
      const res = await requestDraftWithGemini({
        kind:
          kind === "Quotation"
            ? "quotation-notes"
            : kind === "Invoice" && v.balance > 0.005
              ? "payment-reminder"
              : "invoice-notes",
        ...ctx,
        existingText: draft.notes,
      });
      up({ notes: res.text });
    } catch {
      const local = buildLocalDraft(
        {
          kind: kind === "Quotation" ? "quotation-notes" : "invoice-notes",
          ...ctx,
        },
        db,
      );
      up({ notes: local.text });
      toast.message("AI unavailable — used a local note template.");
    } finally {
      setDraftBusy(null);
    }
  };

  const makeTextsStudioDefault = () => {
    const t = docTexts(draft, db.settings);
    const prev = {
      designTerms: db.settings.designTerms,
      extraRates: db.settings.extraRates,
      paymentTerms: db.settings.paymentTerms,
      thankYou: db.settings.thankYou,
    };
    setDB((d) => ({ ...d, settings: { ...d.settings, ...t } }));
    up({ texts: undefined });
    showUndoToast(
      "Studio defaults updated for new documents",
      () => setDB((d) => ({ ...d, settings: { ...d.settings, ...prev } })),
      { variant: "success" },
    );
  };

  const markSent = () => {
    const prevDoc = stored;
    const saved = save({
      sent: true,
      ...(kind === "Quotation" && !draft.followUp
        ? { followUp: addDays(today(), 3) }
        : {}),
    });
    if (!saved) return;
    if (prevDoc) {
      showUndoToast(
        "Marked as sent",
        () => setDB((d) => saveDocument(d, prevDoc)),
        { variant: "success" },
      );
    } else {
      toast.success("Marked as sent");
    }
  };

  const markDelivered = () => {
    const prevDoc = stored;
    const saved = save({
      sent: true,
      response: "Accepted",
      confirmedOn: draft.confirmedOn || today(),
    });
    if (!saved) return;
    if (prevDoc) {
      showUndoToast(
        "Marked delivered & project updated",
        () => setDB((d) => saveDocument(d, prevDoc)),
        { variant: "success" },
      );
    } else {
      toast.success("Marked delivered & project updated");
    }
  };

  const addImages = async (files: FileList | null, targetItemId?: string) => {
    if (!files || files.length === 0) return;
    const room = 6 - draft.images.length;
    if (room <= 0) {
      toast.message("Maximum of 6 reference photos per document.");
      return;
    }
    const list = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, room);
    if (list.length === 0) {
      toast.error("Please choose valid image files.");
      return;
    }
    const chosenTarget = targetItemId ?? effectiveUploadTargetItemId;
    const resolvedItemId =
      chosenTarget && chosenTarget !== "__general__" ? chosenTarget : undefined;
    try {
      const imgs: Img[] = await Promise.all(
        list.map(async (f) => ({
          id: uid(),
          src: await fileToDataUrl(f, 1200),
          caption: "",
          size: "md" as const,
          fit: "contain" as const,
          ratio: "auto" as const,
          ...(resolvedItemId ? { itemId: resolvedItemId } : {}),
        })),
      );
      up({ images: [...draft.images, ...imgs] });
      if (files.length > room) toast("Up to 6 photos per document.");
    } catch {
      toast.error("Could not read one of the selected images.");
    }
  };

  const replaceImage = async (imgId: string, file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file.");
      return;
    }
    try {
      const src = await fileToDataUrl(file, 1200);
      up({
        images: draft.images.map((x) =>
          x.id === imgId
            ? { ...x, src, bgRemoved: false, originalSrc: undefined }
            : x,
        ),
      });
    } catch {
      toast.error("Could not load replacement image.");
    }
  };

  const updateImage = (imgId: string, patch: Partial<Img>) =>
    up({
      images: draft.images.map((x) =>
        x.id === imgId ? { ...x, ...patch } : x,
      ),
    });

  const applyBgRemoval = async (img: Img, tolerance = 30) => {
    setBgBusyId(img.id);
    const baseSrc = img.originalSrc ?? img.src;
    try {
      const cleaned = await removeImageBackgroundDataUrl(baseSrc, tolerance);
      updateImage(img.id, {
        src: cleaned,
        originalSrc: baseSrc,
        bgRemoved: true,
      });
      toast.success("Background cleaned");
    } catch {
      toast.error("Could not remove background from this image.");
    } finally {
      setBgBusyId((cur) => (cur === img.id ? null : cur));
    }
  };

  const restoreOriginalBg = (img: Img) => {
    if (!img.originalSrc) return;
    updateImage(img.id, {
      src: img.originalSrc,
      originalSrc: undefined,
      bgRemoved: false,
    });
  };

  const toggleBgRemove = (img: Img) => {
    if (img.bgRemoved && img.originalSrc) {
      restoreOriginalBg(img);
    } else {
      void applyBgRemoval(img, 30);
    }
  };

  const itemIdSet = useMemo(
    () => new Set(draft.items.map((it) => it.id)),
    [draft.items],
  );

  const photoGroupKey = (im: Img) =>
    im.itemId && itemIdSet.has(im.itemId) ? im.itemId : "";

  const movePhotoInGroup = (imgId: string, delta: -1 | 1) => {
    const idx = draft.images.findIndex((x) => x.id === imgId);
    if (idx < 0) return;
    const key = photoGroupKey(draft.images[idx]!);
    const groupIndices = draft.images
      .map((im, i) => (photoGroupKey(im) === key ? i : -1))
      .filter((i) => i >= 0);
    const pos = groupIndices.indexOf(idx);
    const neighborPos = pos + delta;
    const neighborIdx = groupIndices[neighborPos];
    if (pos < 0 || neighborIdx === undefined) return;
    const copy = [...draft.images];
    const tmp = copy[idx]!;
    copy[idx] = copy[neighborIdx]!;
    copy[neighborIdx] = tmp;
    up({ images: copy });
  };

  const move = <T,>(arr: T[], i: number, d: number) => {
    const a = [...arr];
    const j = i + d;
    const first = a[i];
    const second = a[j];
    if (first === undefined || second === undefined) return a;
    a[i] = second;
    a[j] = first;
    return a;
  };

  const telegram = () => {
    const msg =
      kind === "Quotation" && draft.sent
        ? `Hello ${client?.contact || client?.name || ""}, following up on quotation ${draft.no} for ${project?.name || draft.items[0]?.description || "your project"}. Would you like to proceed, adjust the scope, or pause for now? The quotation is valid until ${shortDate(draft.due)}.`
        : `Hello ${client?.contact || client?.name || ""}, here is your ${kind.toLowerCase()} ${draft.no} for ${project?.name || draft.items[0]?.description || "your project"}.${kind !== "Delivery note" ? ` Total ${money(v.total, draft.currency)}.` : ""}`;
    navigator.clipboard
      .writeText(msg)
      .then(() => toast.success("Telegram message copied"));
  };

  const duplicate = () => {
    const issue = today();
    const copy = convertDocument(
      draft,
      kind,
      getDB().invoices,
      issue,
      db.settings.dueDays,
    );
    setDB((d) => ({ ...d, invoices: [...d.invoices, copy] }));
    toast.success("Duplicated as " + copy.no);
    nav({ to: "/invoices/$id", params: { id: copy.id } });
  };

  const del = () => {
    const snap = getDB();
    const blocker = invoiceDeleteBlocker(snap, draft.id);
    if (blocker) {
      toast.error(blocker);
      return;
    }
    const deletedDoc = snap.invoices.find((i) => i.id === draft.id) ?? draft;
    setDB((d) =>
      reconcileProjects({
        ...d,
        invoices: d.invoices.filter((i) => i.id !== draft.id),
      }),
    );
    showUndoToast(
      `Deleted ${deletedDoc.no || "document"}`,
      () => {
        setDB((d) =>
          reconcileProjects({
            ...d,
            invoices: d.invoices.some((i) => i.id === deletedDoc.id)
              ? d.invoices
              : [...d.invoices, deletedDoc],
          }),
        );
        toast.success(`Restored ${deletedDoc.no || "document"}`);
      },
      { variant: "success" },
    );
    nav({ to: "/invoices" });
  };

  const replacePhotoRef = useRef<HTMLInputElement>(null);
  const replaceTargetIdRef = useRef<string | null>(null);

  const inlineEdit = isDesktop && kind !== "Agreement";
  const showSetupItemsAndTotals = !inlineEdit;

  const detailsCard = (
    <Glass className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
        <h2 className="text-sm font-semibold text-foreground">
          Document details
        </h2>
        <span className="font-num text-xs text-muted-foreground">{kind}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="Document type">
          <Sel
            value={kind}
            onChange={(x) => {
              const k = x as DocumentType;
              if (!isNew) return;
              up({
                kind: k,
                no: nextInvoiceNo(draft.issue, db.invoices, k),
                showSchedule: k !== "Delivery note",
              });
            }}
            options={isNew ? [...DOCUMENT_TYPES] : [kind]}
          />
        </F>
        <F label="Document no.">
          <input
            className="field font-num"
            value={draft.no}
            onChange={(e) => up({ no: e.target.value })}
          />
        </F>
        <F label="Currency">
          <Sel
            value={draft.currency}
            onChange={(x) => {
              const currency = x as "USD" | "KHR";
              if (currency === draft.currency) return;
              const rate = safeKhrRate(
                draft.exchangeRate ?? db.settings.khrRate,
              );
              up({
                currency,
                exchangeRate: rate,
                items: draft.items.map((it) => ({
                  ...it,
                  price:
                    currency === "KHR"
                      ? Math.round(it.price * rate)
                      : Math.round((it.price / rate) * 100) / 100,
                })),
              });
            }}
            options={["USD", "KHR"]}
          />
        </F>
        <F label="Client">
          <div className="flex min-w-0 gap-2">
            <div className="min-w-0 flex-1">
              <Sel
                value={draft.clientId}
                onChange={(x) => {
                  const currentProj = db.projects.find(
                    (p) => p.id === draft.projectId,
                  );
                  up({
                    clientId: x,
                    ...(currentProj && currentProj.clientId !== x
                      ? { projectId: "" }
                      : {}),
                  });
                }}
                placeholder="Choose client"
                options={db.clients.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
            </div>
            <button
              type="button"
              onClick={() => setNewClient(true)}
              className="shrink-0 rounded-xl border border-border px-3 hover:bg-accent"
              aria-label="Add client"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </F>
        <F
          label="Project (auto-created on send if blank)"
          className="sm:col-span-2"
        >
          <Sel
            value={draft.projectId}
            onChange={(x) => {
              const p = db.projects.find((proj) => proj.id === x);
              const s = db.services.find((svc) => svc.id === p?.serviceId);
              up({
                projectId: x,
                ...(p ? { clientId: p.clientId } : {}),
                ...(s && !draft.items.some((i) => i.description.trim())
                  ? {
                      items: [
                        {
                          ...serviceItem(
                            s,
                            draft.currency,
                            safeKhrRate(db.settings.khrRate),
                          ),
                          price: p?.quote
                            ? draft.currency === "KHR"
                              ? Math.round(
                                  p.quote * safeKhrRate(db.settings.khrRate),
                                )
                              : p.quote
                            : serviceItem(
                                s,
                                draft.currency,
                                safeKhrRate(db.settings.khrRate),
                              ).price,
                        },
                      ],
                    }
                  : {}),
              });
            }}
            placeholder="None (auto-create on send)"
            options={db.projects
              .filter((p) => !draft.clientId || p.clientId === draft.clientId)
              .map((p) => ({
                value: p.id,
                label: `${p.code} · ${p.name}`,
              }))}
          />
        </F>
        <F label="Issue date">
          <input
            type="date"
            className="field font-num"
            value={draft.issue}
            onChange={(e) => {
              const issue = e.target.value;
              up({
                issue,
                due: addDays(issue, db.settings.dueDays),
                ...(isNew
                  ? { no: nextInvoiceNo(issue, db.invoices, kind) }
                  : {}),
              });
            }}
          />
        </F>
        <F
          label={
            kind === "Quotation"
              ? "Valid until"
              : kind === "Delivery note"
                ? "Delivery date"
                : "Due date"
          }
        >
          <input
            type="date"
            className="field font-num"
            value={draft.due}
            onChange={(e) => up({ due: e.target.value })}
          />
        </F>
      </div>
    </Glass>
  );

  const optionsCard = (
    <Glass className="p-4">
      <p className="label-mono mb-2.5">Show on document</p>
      <div className="grid gap-2">
        {(
          [
            ...(kind === "Delivery note"
              ? []
              : ([
                  ["showSchedule", "50% deposit / 50% balance amounts"],
                  ["includeTerms", "Design terms"],
                  ["includeRates", "Extra service rates"],
                ] as const)),
          ] as readonly (readonly [
            "showSchedule" | "includeTerms" | "includeRates",
            string,
          ])[]
        ).map(([k, l]) => (
          <label
            key={k}
            className="flex min-h-[36px] cursor-pointer items-center gap-3 text-sm"
          >
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--primary)]"
              checked={draft[k]}
              onChange={(e) => up({ [k]: e.target.checked })}
            />
            {l}
          </label>
        ))}
      </div>
      {kind !== "Delivery note" && (
        <div className="mt-3 rounded-xl border border-border/70 bg-muted/30 p-2.5 text-xs">
          {hasDocTextOverrides(draft) ? (
            <>
              <p className="font-medium text-foreground">
                Terms &amp; wording customised for this document
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => up({ texts: undefined })}
                  className="min-h-[34px] rounded-lg border border-border px-2.5 hover:border-primary/50"
                >
                  Reset to studio default
                </button>
                <button
                  type="button"
                  onClick={makeTextsStudioDefault}
                  className="min-h-[34px] rounded-lg border border-primary/40 bg-primary/10 px-2.5 text-primary"
                >
                  Use for all documents
                </button>
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">
              Terms and wording use your studio defaults. Click directly on the
              document page to customize for <b>this document only</b>.
            </p>
          )}
        </div>
      )}
      {draft.currency === "KHR" && (
        <p className="mt-2 text-xs text-muted-foreground">
          Rate 1 USD = {safeKhrRate(draft.exchangeRate ?? db.settings.khrRate)}{" "}
          KHR
        </p>
      )}
    </Glass>
  );

  const itemsCard = (
    <Glass className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
        <h2 className="text-sm font-semibold text-foreground">
          Line items ({draft.items.length})
        </h2>
        <span className="font-num text-xs text-muted-foreground">
          {money(v.subtotal, draft.currency)}
        </span>
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <ServicePicker
            services={db.services}
            triggerLabel="+ Pick from services"
            title="Add service to document"
            onSelect={(s) =>
              up({
                items: [
                  ...draft.items.filter((x) => x.description || x.price),
                  serviceItem(
                    s,
                    draft.currency,
                    safeKhrRate(draft.exchangeRate ?? db.settings.khrRate),
                  ),
                ],
              })
            }
          />
        </div>
        <Btn
          type="button"
          onClick={() => up({ items: [...draft.items, blankItem()] })}
          className="min-h-[40px] py-2 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          Custom
        </Btn>
      </div>

      <DndContext
        sensors={dndSensors}
        collisionDetection={closestCenter}
        onDragEnd={handleItemDragEnd}
      >
        <div className="space-y-3">
          {draft.items.map((it, i) => (
            <DraggableLineItemRow
              key={it.id}
              item={it}
              index={i}
              currency={draft.currency}
              onRemove={() =>
                up({
                  items: draft.items.filter((x) => x.id !== it.id),
                })
              }
              onChange={(patch) => upItem(it.id, patch)}
            />
          ))}
        </div>
      </DndContext>
    </Glass>
  );

  const totalsCard = (
    <Glass className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
        <h2 className="text-sm font-semibold text-foreground">
          Totals, discount &amp; notes
        </h2>
        <span className="font-num text-xs font-semibold text-foreground">
          {money(v.total, draft.currency)}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="Discount (%)">
          <input
            className="field font-num"
            type="number"
            min={0}
            max={100}
            value={draft.discount}
            onChange={(e) => up({ discount: Number(e.target.value) })}
          />
        </F>
        <F label="Notes">
          <div className="space-y-1.5">
            <input
              className="field"
              value={draft.notes}
              onChange={(e) => up({ notes: e.target.value })}
            />
            <button
              type="button"
              disabled={draftBusy === "notes"}
              onClick={() => void writeNote()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 text-xs font-medium text-primary disabled:opacity-60"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {draftBusy === "notes"
                ? "Writing…"
                : draft.notes.trim()
                  ? "Polish note"
                  : "Write note"}
            </button>
          </div>
        </F>
      </div>
      <div className="mt-4 space-y-1 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-num">{money(v.subtotal, draft.currency)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Discount</span>
          <span className="font-num">
            −{money(v.discountAmt, draft.currency)}
          </span>
        </div>
        <div className="flex items-end justify-between border-t border-border pt-2">
          <span>Grand total</span>
          <span className="font-num text-xl font-extrabold">
            {money(v.total, draft.currency)}
          </span>
        </div>
      </div>
    </Glass>
  );

  const photoAssignOptions = [
    ...draft.items.map((it, idx) => ({
      value: it.id,
      label: `Item ${String(idx + 1).padStart(2, "0")} · ${it.description.trim() || "Untitled item"}`,
    })),
    { value: "__general__", label: "General (above bottom divider)" },
  ];

  const photosCard = (
    <Glass className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Reference photos ({draft.images.length}/6)
          </h2>
          <p className="text-[0.7rem] text-muted-foreground">
            Attach per service item, pick ratio (Auto / 1:1 / 4:3), or remove
            solid/grey backgrounds.
          </p>
        </div>
        <Btn
          type="button"
          onClick={() => {
            addPhotoItemIdRef.current = effectiveUploadTargetItemId;
            fileRef.current?.click();
          }}
          disabled={draft.images.length >= 6}
          className="min-h-[34px] px-3 py-1 text-xs"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          Add
        </Btn>
      </div>

      {draft.items.length > 0 && draft.images.length < 6 && (
        <div className="mb-3">
          <F label="Attach new uploads to">
            <Sel
              value={effectiveUploadTargetItemId}
              onChange={setUploadTargetItemId}
              options={photoAssignOptions}
            />
          </F>
        </div>
      )}

      {draft.images.length < 6 && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void addImages(e.dataTransfer.files, effectiveUploadTargetItemId);
          }}
          onClick={() => {
            addPhotoItemIdRef.current = effectiveUploadTargetItemId;
            fileRef.current?.click();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              addPhotoItemIdRef.current = effectiveUploadTargetItemId;
              fileRef.current?.click();
            }
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/35 text-center transition-colors hover:border-primary/50 hover:bg-muted/60",
            draft.images.length === 0
              ? "min-h-28 px-4 py-6"
              : "mb-3 px-3 py-2.5",
          )}
        >
          <p className="text-xs font-medium text-foreground">
            {draft.images.length === 0
              ? "Drop reference images here or click to upload"
              : "Drop or click to add another photo"}
          </p>
          {draft.images.length === 0 && (
            <p className="mt-1 text-[0.7rem] text-muted-foreground">
              Original proportions kept automatically (square stays 1:1) with no
              grey frame.
            </p>
          )}
        </div>
      )}

      {draft.images.length > 0 && (
        <div className="space-y-3">
          {draft.images.map((im, i) => {
            const size: DocumentImageSize = im.size ?? "md";
            const fit = im.fit ?? "contain";
            const ratio: DocumentImageRatio = im.ratio ?? "auto";
            const currentGroup = photoGroupKey(im);
            const groupPos = draft.images.filter(
              (x) => photoGroupKey(x) === currentGroup,
            );
            const idxInGroup = groupPos.findIndex((x) => x.id === im.id);
            const isBusy = bgBusyId === im.id;
            return (
              <div
                key={im.id}
                className="rounded-xl border border-border bg-muted/30 p-2.5"
              >
                <div
                  className={cn(
                    "relative overflow-hidden rounded-lg border border-border/80",
                    im.bgRemoved
                      ? "bg-white bg-[radial-gradient(#d4d4d8_1px,transparent_1px)] [background-size:10px_10px]"
                      : "bg-white",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewPhotoId(im.id)}
                    aria-label={`Inspect photo ${i + 1} full size`}
                    className="block w-full cursor-zoom-in p-1.5"
                  >
                    <img
                      src={im.src}
                      alt={im.caption || `Reference photo ${i + 1}`}
                      referrerPolicy="no-referrer"
                      className={cn(
                        "h-36 w-full rounded",
                        fit === "cover" && ratio !== "auto"
                          ? "object-cover"
                          : "object-contain",
                      )}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewPhotoId(im.id)}
                    aria-label={`Enlarge photo ${i + 1}`}
                    className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-lg border border-border bg-popover/90 text-foreground shadow-sm hover:border-primary/50"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {draft.items.length > 0 && (
                  <div className="mt-2.5">
                    <F label="Show under item">
                      <Sel
                        value={
                          im.itemId && itemIdSet.has(im.itemId)
                            ? im.itemId
                            : "__general__"
                        }
                        onChange={(val) =>
                          updateImage(im.id, {
                            itemId: val === "__general__" ? undefined : val,
                          })
                        }
                        options={photoAssignOptions}
                      />
                    </F>
                  </div>
                )}

                {/* Ratio & Size controls */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "sm", label: "S" },
                        { id: "md", label: "M" },
                        { id: "lg", label: "L" },
                        { id: "full", label: "XL" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateImage(im.id, { size: opt.id })}
                        aria-pressed={size === opt.id}
                        aria-label={`Photo ${i + 1} size ${opt.label}`}
                        className={cn(
                          "font-num min-h-[30px] min-w-[30px] rounded-lg border px-2 text-xs font-semibold transition-colors",
                          size === opt.id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex rounded-lg border border-border bg-secondary p-0.5">
                    {(
                      [
                        { id: "contain", label: "Fit" },
                        { id: "cover", label: "Fill" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          updateImage(im.id, {
                            ...(ratio === "auto" && opt.id === "cover"
                              ? { ratio: "1:1", fit: "cover" }
                              : { fit: opt.id }),
                          })
                        }
                        aria-pressed={fit === opt.id}
                        className={cn(
                          "min-h-[26px] rounded-md px-2 text-[0.7rem] font-semibold transition-colors",
                          fit === opt.id
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Aspect ratio presets */}
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: "auto", label: "Auto" },
                      { id: "1:1", label: "1:1" },
                      { id: "4:3", label: "4:3" },
                      { id: "16:9", label: "16:9" },
                      { id: "3:4", label: "3:4" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updateImage(im.id, {
                          ratio: opt.id,
                          ...(opt.id === "auto" ? { fit: "contain" } : {}),
                        })
                      }
                      aria-pressed={ratio === opt.id}
                      className={cn(
                        "font-num min-h-[26px] rounded-md border px-2 text-[0.68rem] font-medium transition-colors",
                        ratio === opt.id
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Background knockout actions */}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => toggleBgRemove(im)}
                    className={cn(
                      "inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border px-2.5 text-[0.72rem] font-medium transition-colors disabled:opacity-50",
                      im.bgRemoved
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-secondary text-foreground hover:border-primary/50",
                    )}
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    {isBusy
                      ? "Cleaning…"
                      : im.bgRemoved
                        ? "Restore BG"
                        : "Remove grey BG"}
                  </button>
                  {im.bgRemoved && (
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { label: "Soft", tol: 18 },
                          { label: "Std", tol: 30 },
                          { label: "Strong", tol: 46 },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          disabled={isBusy}
                          onClick={() => void applyBgRemoval(im, preset.tol)}
                          className="min-h-[26px] rounded-md border border-border bg-secondary px-2 text-[0.68rem] font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    className="field min-h-[34px] flex-1 py-1 text-xs"
                    placeholder="Caption (optional)"
                    value={im.caption}
                    aria-label={`Inspector photo ${i + 1} caption`}
                    onChange={(e) =>
                      updateImage(im.id, { caption: e.target.value })
                    }
                  />
                  <button
                    type="button"
                    disabled={idxInGroup <= 0}
                    aria-label={`Move photo ${i + 1} earlier`}
                    onClick={() => movePhotoInGroup(im.id, -1)}
                    className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg border border-border bg-secondary text-muted-foreground hover:text-foreground disabled:opacity-35"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idxInGroup >= groupPos.length - 1}
                    aria-label={`Move photo ${i + 1} later`}
                    onClick={() => movePhotoInGroup(im.id, 1)}
                    className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg border border-border bg-secondary text-muted-foreground hover:text-foreground disabled:opacity-35"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Replace photo ${i + 1}`}
                    onClick={() => {
                      replaceTargetIdRef.current = im.id;
                      replacePhotoRef.current?.click();
                    }}
                    className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg border border-border bg-secondary text-muted-foreground hover:text-foreground"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete photo ${i + 1}`}
                    onClick={() =>
                      up({
                        images: draft.images.filter((x) => x.id !== im.id),
                      })
                    }
                    className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg border border-border bg-secondary text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Glass>
  );

  const signaturesCard = (
    <Glass className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
        <h2 className="text-sm font-semibold text-foreground">
          {kind === "Quotation"
            ? "Response, follow-up & signature"
            : kind === "Agreement"
              ? "Agreement & signatures"
              : kind === "Delivery note"
                ? "Delivery & receipt signatures"
                : "Client signature & confirmation"}
        </h2>
        <span className="text-xs text-muted-foreground">
          {draft.confirmedBy || draft.response || "Optional"}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {!isInvoice(draft) && (
          <F label="Client response">
            <Sel
              value={draft.response ?? "Pending"}
              onChange={(x) =>
                up({
                  response: x as "Pending" | "Accepted" | "Declined",
                })
              }
              options={[
                { value: "Pending", label: "Awaiting response" },
                {
                  value: "Accepted",
                  label:
                    kind === "Agreement"
                      ? "Signed (recorded)"
                      : kind === "Delivery note"
                        ? "Received"
                        : "Accepted",
                },
                { value: "Declined", label: "Declined" },
              ]}
            />
          </F>
        )}
        {kind === "Quotation" && (
          <F label="Next follow-up">
            <input
              type="date"
              className="field font-num"
              value={draft.followUp ?? ""}
              onChange={(e) => up({ followUp: e.target.value })}
            />
          </F>
        )}
        <F
          label={
            kind === "Delivery note"
              ? "Received by (client signatory)"
              : "Client signatory"
          }
        >
          <input
            className="field"
            placeholder={
              client?.contact || client?.name || "Authorized representative"
            }
            value={draft.confirmedBy ?? ""}
            onChange={(e) => up({ confirmedBy: e.target.value })}
          />
        </F>
        <F
          label={
            kind === "Delivery note" ? "Received on" : "Signed / confirmed on"
          }
        >
          <input
            type="date"
            className="field font-num"
            value={draft.confirmedOn ?? ""}
            onChange={(e) => up({ confirmedOn: e.target.value })}
          />
        </F>
        <F label="Client signature image (optional)" className="sm:col-span-2">
          <div className="flex flex-wrap items-center gap-3">
            <div className="grid h-14 w-32 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-border bg-muted">
              {draft.clientSignature ? (
                <img
                  src={draft.clientSignature}
                  alt="Client signature"
                  className="h-full w-full object-contain"
                />
              ) : (
                <Upload className="h-4 w-4 text-muted-foreground" />
              )}
            </div>
            <input
              ref={sigRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  up({
                    clientSignature: await fileToDataUrl(f, 500),
                  });
                  e.target.value = "";
                }
              }}
            />
            <Btn
              type="button"
              onClick={() => sigRef.current?.click()}
              className="text-xs"
            >
              Upload signature
            </Btn>
            {draft.clientSignature && (
              <Btn
                type="button"
                variant="danger"
                onClick={() => up({ clientSignature: "" })}
                className="text-xs"
              >
                Remove
              </Btn>
            )}
          </div>
        </F>
        {kind === "Agreement" && (
          <F label="Additional agreement clauses" className="sm:col-span-2">
            <div className="space-y-1.5">
              <textarea
                className="field min-h-32"
                value={draft.agreementText ?? ""}
                onChange={(e) => up({ agreementText: e.target.value })}
              />
              <button
                type="button"
                onClick={() => {
                  const res = buildLocalDraft(
                    {
                      kind: "agreement-clauses",
                      docNo: draft.no,
                      clientName: client?.name,
                      projectName: project?.name,
                      dueDate: draft.due,
                    },
                    db,
                  );
                  up({ agreementText: res.text });
                }}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-primary/35 bg-primary/10 px-2.5 text-xs font-medium text-primary hover:bg-primary/15"
              >
                <Wand2 className="h-3 w-3" />
                <span>Suggest clauses</span>
              </button>
            </div>
          </F>
        )}
        {kind === "Delivery note" && (
          <>
            <F label="Delivery method">
              <Sel
                value={draft.deliveryMethod ?? "Email"}
                onChange={(x) => up({ deliveryMethod: x })}
                options={[
                  "Email",
                  "Telegram",
                  "Cloud drive",
                  "Physical handover",
                  "Other",
                ]}
              />
            </F>
            <F label="File link / handover reference">
              <input
                className="field"
                value={draft.deliveryLink ?? ""}
                onChange={(e) => up({ deliveryLink: e.target.value })}
              />
            </F>
          </>
        )}
      </div>
      {kind === "Quotation" && (
        <div className="mt-4 space-y-3 border-t border-border/60 pt-3">
          <F label="Follow-up note">
            <div className="space-y-1.5">
              <input
                className="field"
                value={followNote}
                onChange={(e) => setFollowNote(e.target.value)}
              />
              <button
                type="button"
                onClick={() => {
                  const res = buildLocalDraft(
                    {
                      kind: "follow-up-message",
                      docNo: draft.no,
                      clientName: client?.name,
                      projectName: project?.name,
                      dueDate: draft.due,
                    },
                    db,
                  );
                  setFollowNote(res.text);
                }}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-primary/35 bg-primary/10 px-2.5 text-xs font-medium text-primary hover:bg-primary/15"
              >
                <Wand2 className="h-3 w-3" />
                <span>Suggest follow-up</span>
              </button>
            </div>
          </F>
          <Btn
            disabled={!followNote.trim()}
            onClick={() => {
              const saved = save({
                followUps: [
                  ...(draft.followUps ?? []),
                  { date: today(), note: followNote.trim() },
                ],
              });
              if (saved) {
                setFollowNote("");
                toast.success("Follow-up recorded");
              }
            }}
          >
            Log follow-up
          </Btn>
          {draft.followUps?.map((f, i) => (
            <p key={i} className="break-words text-sm text-muted-foreground">
              {shortDate(f.date)} · {f.note}
            </p>
          ))}
        </div>
      )}
    </Glass>
  );

  const paymentsCard = isInvoice(draft) ? (
    <div className="space-y-3.5">
      <Glass className="p-4">
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
          <h2 className="text-sm font-semibold text-foreground">
            Payments &amp; completion
          </h2>
          <Pill s={v.paymentStatusLabel} />
        </div>
        <div className="space-y-3.5">
          <div className="rounded-xl border border-border bg-muted/40 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                Received:{" "}
                <b className="font-num text-positive">
                  {money(v.totalPaid, draft.currency)}
                </b>{" "}
                <span className="font-num">({v.paidPct}%)</span>
              </span>
              <span className="text-muted-foreground">
                Balance due:{" "}
                <b className="font-num text-foreground">
                  {money(v.remainingBalance, draft.currency)}
                </b>
              </span>
            </div>
            <div
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-border/60"
              role="progressbar"
              aria-label="Invoice payment progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={v.paidPct}
            >
              <div
                className="h-full rounded-full bg-positive transition-[width] duration-300"
                style={{ width: `${v.paidPct}%` }}
              />
            </div>

            {v.remainingBalance > 0.005 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    openNewPaymentDrawer(0.3, "Deposit", "30% deposit")
                  }
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-primary/40 bg-primary/12 px-2.5 text-[0.7rem] font-semibold text-primary transition-colors hover:bg-primary/20"
                >
                  <Plus className="h-3 w-3" />
                  30% Deposit
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openNewPaymentDrawer(0.5, "Deposit", "50% deposit")
                  }
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-primary/40 bg-primary/12 px-2.5 text-[0.7rem] font-semibold text-primary transition-colors hover:bg-primary/20"
                >
                  <Plus className="h-3 w-3" />
                  50% Deposit
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openNewPaymentDrawer(
                      undefined,
                      pays.length > 0 ? "Final Balance" : "Completed",
                      pays.length > 0 ? "Final balance" : "Full payment",
                    )
                  }
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-positive/40 bg-positive/12 px-2.5 text-[0.7rem] font-semibold text-positive transition-colors hover:bg-positive hover:text-primary-foreground"
                >
                  <Wallet className="h-3 w-3" />
                  Record balance ({money(v.remainingBalance, draft.currency)})
                </button>
              </div>
            )}
          </div>

          <F label="Payment structure">
            <Sel
              value={draft.paymentMode ?? "standard"}
              onChange={(val) => up({ paymentMode: val as PaymentMode })}
              options={PAYMENT_MODES.map((m) => ({
                value: m,
                label:
                  m === "pay-upon-completion"
                    ? "Pay Upon Completion"
                    : m === "deposit"
                      ? "Deposit & Milestones"
                      : "Standard Invoice",
              }))}
            />
          </F>

          <details className="rounded-xl border border-border/70 px-3 py-2 text-xs">
            <summary className="cursor-pointer text-muted-foreground">
              Advanced: override status label
            </summary>
            <div className="mt-2">
              <F label="Payment status display (does not change money)">
                <Sel
                  value={draft.paymentStatusOverride ?? "Auto"}
                  onChange={(val) =>
                    up({
                      paymentStatusOverride: val as PaymentStatusOverride,
                    })
                  }
                  options={[...PAYMENT_STATUS_OVERRIDES]}
                />
              </F>
            </div>
          </details>

          {isNew ? (
            <p className="text-xs text-muted-foreground">
              Save this invoice first or click a milestone preset above to
              record a payment.
            </p>
          ) : pays.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No payments recorded yet.
              {draft.paymentMode === "pay-upon-completion"
                ? " Set as Pay Upon Completion."
                : ""}
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-foreground">
                  Payment history
                </h3>
                <span className="text-[0.7rem] text-muted-foreground">
                  {pays.length} {pays.length === 1 ? "payment" : "payments"}
                </span>
              </div>
              <ul className="divide-y divide-border rounded-xl border border-border bg-card/50">
                {pays.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-num font-semibold text-foreground">
                          {shortDate(p.date)}
                        </span>
                        <span className="text-muted-foreground">
                          · {p.method}
                        </span>
                        {p.status && (
                          <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[0.65rem] font-medium text-muted-foreground">
                            {p.status}
                          </span>
                        )}
                      </div>
                      {(p.reference || p.note) && (
                        <p className="mt-0.5 truncate text-[0.7rem] text-muted-foreground">
                          {[p.reference, p.note].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="font-num font-bold text-positive">
                        +{money(p.amount, p.currency)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPaymentDrawerState({
                            payment: p,
                            isExisting: true,
                          })
                        }
                        aria-label={`Edit payment from ${shortDate(p.date)} for ${money(p.amount, p.currency)}`}
                        className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-secondary text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const removed = p;
                          setDB((d) => deletePayment(d, removed.id));
                          showUndoToast(
                            `Deleted ${money(removed.amount, removed.currency)} payment`,
                            () => setDB((d) => restorePayment(d, removed)),
                          );
                        }}
                        className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-secondary text-muted-foreground transition-colors hover:border-destructive/50 hover:text-destructive"
                        aria-label={`Delete payment from ${shortDate(p.date)} for ${money(p.amount, p.currency)}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Glass>

      {v.balance > 0.005 && (
        <Glass className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="label-mono">Bakong KHQR pay block</p>
            <p className="text-sm font-semibold text-foreground">
              {db.settings.bakongAccountId
                ? `${draft.no} · ${money(v.balance > 0.005 ? v.balance : v.total, draft.currency)}`
                : "Set Bakong Account ID in Settings to generate dynamic KHQR"}
            </p>
            <p className="text-xs text-muted-foreground">
              {db.settings.bakongAccountId
                ? `Account: ${db.settings.bakongAccountId} · Included automatically on PDF & print`
                : db.settings.khqr
                  ? "Using uploaded static KHQR image fallback on PDF."
                  : "Supports USD (840) and KHR (116) dynamic amount codes."}
            </p>
            {db.settings.bakongAccountId && (
              <BakongPayActions
                bakongAccountId={db.settings.bakongAccountId}
                merchantName={
                  db.settings.bakongMerchantName ||
                  db.settings.abaName ||
                  db.settings.businessName
                }
                merchantCity={db.settings.bakongCity || "Phnom Penh"}
                currency={draft.currency}
                amount={v.balance > 0.005 ? v.balance : v.total}
                billNumber={draft.no}
                isPaidInFull={v.balance <= 0.005}
                onPaymentDetected={(tx) => {
                  const fresh = getDB();
                  const freshInv = fresh.invoices.find(
                    (i) => i.id === draft.id,
                  );
                  if (!freshInv) return;
                  const balance = invoiceView(freshInv, fresh).balance;
                  if (balance <= 0.005) return;
                  if (
                    fresh.payments.some(
                      (p) =>
                        p.invoiceId === draft.id &&
                        p.reference === tx.reference,
                    )
                  ) {
                    toast.message("This KHQR payment is already recorded.");
                    return;
                  }
                  const rate = safeKhrRate(
                    draft.exchangeRate ?? db.settings.khrRate,
                  );
                  const received =
                    tx.currency === draft.currency
                      ? tx.amount
                      : draft.currency === "KHR"
                        ? Math.round(tx.amount * rate)
                        : Math.round((tx.amount / rate) * 100) / 100;
                  const amt = Math.min(balance, received);
                  if (!(amt > 0)) return;
                  const paymentId = uid();
                  const nextPayment: Payment = {
                    id: paymentId,
                    invoiceId: draft.id,
                    date: today(),
                    amount:
                      draft.currency === "KHR"
                        ? Math.round(amt)
                        : Math.round(amt * 100) / 100,
                    currency: draft.currency,
                    exchangeRate: rate,
                    method: "KHQR",
                    reference: tx.reference,
                    status: "Completed",
                    note: "KHQR verified",
                  };
                  try {
                    if (!draft.sent && !save({ sent: true })) return;
                    setDB((d) => recordPayment(d, nextPayment));
                  } catch (err) {
                    toast.error(
                      `Bank confirmed ${tx.reference}, but it could not be recorded: ${
                        err instanceof Error ? err.message : "unknown error"
                      }. Add it manually under Payments.`,
                      { duration: 12000 },
                    );
                    return;
                  }
                  showUndoToast(
                    `KHQR payment verified & recorded (${money(nextPayment.amount, nextPayment.currency)})`,
                    () => setDB((d) => deletePayment(d, paymentId)),
                    { variant: "success" },
                  );
                }}
              />
            )}
          </div>
          <KHQRCard
            compact
            showMd5
            bakongAccountId={db.settings.bakongAccountId}
            merchantName={
              db.settings.bakongMerchantName ||
              db.settings.abaName ||
              db.settings.businessName
            }
            merchantCity={db.settings.bakongCity || "Phnom Penh"}
            currency={draft.currency}
            amount={v.balance > 0.005 ? v.balance : v.total}
            billNumber={draft.no}
            fallbackImage={db.settings.khqr}
          />
        </Glass>
      )}
    </div>
  ) : null;

  const inspectorOptions = [
    { id: "setup" as const, label: "Setup", icon: SlidersHorizontal },
    ...(isInvoice(draft)
      ? [{ id: "payments" as const, label: "Payments", icon: CreditCard }]
      : []),
    {
      id: "media" as const,
      label: "Photos & Sign",
      icon: ImageIcon,
      ...(draft.images.length > 0 ? { badge: `${draft.images.length}/6` } : {}),
    },
  ];

  const leftInspector = (
    <div className="space-y-3.5">
      {kind !== "Delivery note" && (
        <Glass className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="label-mono">
                {kind === "Invoice"
                  ? v.balance > 0.005
                    ? "Balance due"
                    : "Invoice total"
                  : "Total"}
              </p>
              <p className="font-num text-3xl font-extrabold leading-tight">
                {money(
                  kind === "Invoice" && v.balance > 0.005 ? v.balance : v.total,
                  draft.currency,
                )}
              </p>
            </div>
            {kind === "Invoice" && <Pill s={v.paymentStatusLabel} />}
          </div>
          <dl className="font-num mt-3 space-y-1 border-t border-border pt-2.5 text-xs text-muted-foreground">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{money(v.subtotal, draft.currency)}</dd>
            </div>
            {v.discountAmt > 0 && (
              <div className="flex justify-between">
                <dt>Discount</dt>
                <dd>−{money(v.discountAmt, draft.currency)}</dd>
              </div>
            )}
            {kind === "Invoice" && v.totalPaid > 0.005 && (
              <>
                <div className="flex justify-between">
                  <dt>Total</dt>
                  <dd>{money(v.total, draft.currency)}</dd>
                </div>
                <div className="flex justify-between text-positive">
                  <dt>Paid ({v.paidPct}%)</dt>
                  <dd>−{money(v.totalPaid, draft.currency)}</dd>
                </div>
              </>
            )}
            <div className="flex justify-between">
              <dt>{kind === "Quotation" ? "Valid until" : "Due"}</dt>
              <dd>{shortDate(draft.due)}</dd>
            </div>
          </dl>
        </Glass>
      )}

      <SlidingTabs
        layoutGroup="invoice-inspector-tabs"
        stretch
        size="sm"
        value={effectiveInspectorTab}
        onChange={setInspectorTab}
        options={inspectorOptions}
      />

      {effectiveInspectorTab === "setup" && (
        <div className="space-y-3.5">
          {detailsCard}
          {showSetupItemsAndTotals && itemsCard}
          {showSetupItemsAndTotals && totalsCard}
          {optionsCard}
        </div>
      )}

      {effectiveInspectorTab === "payments" && paymentsCard}

      {effectiveInspectorTab === "media" && (
        <div className="space-y-3.5">
          {photosCard}
          {signaturesCard}
        </div>
      )}
    </div>
  );

  const switchNewKind = (k: DocumentType) => {
    up({
      kind: k,
      no: nextInvoiceNo(draft.issue, db.invoices, k),
      showSchedule: k !== "Delivery note",
    });
  };

  const docByKindMap = useMemo(() => {
    const map = new Map<DocumentType, Invoice>();
    for (const d of relatedDocs) {
      const k = documentKind(d);
      if (!map.has(k) || d.id === draft.id) {
        map.set(k, d);
      }
    }
    return map;
  }, [relatedDocs, draft.id]);

  const editingPaymentRemainingWithoutSelf = useMemo(() => {
    if (!paymentDrawerState) return 0;
    const otherPaid = db.payments
      .filter(
        (p) =>
          p.invoiceId === draft.id && p.id !== paymentDrawerState.payment.id,
      )
      .reduce((s, p) => s + p.amount, 0);
    return Math.max(0, v.total - otherPaid);
  }, [db.payments, draft.id, paymentDrawerState, v.total]);

  // One primary "what happens next" button, based on where the document is.
  let nextAction: {
    label: string;
    onClick: () => void;
    icon: typeof Wallet;
  } | null = null;
  if (kind === "Quotation" && !isNew) {
    nextAction = {
      label: "Accept & issue invoice",
      onClick: () => acceptAndConvert("Invoice"),
      icon: CheckCircle2,
    };
  } else if (kind === "Agreement" && !isNew) {
    nextAction = {
      label: "Signed → issue invoice",
      onClick: () => acceptAndConvert("Invoice"),
      icon: CheckCircle2,
    };
  } else if (kind === "Invoice" && !isNew) {
    nextAction = !draft.sent
      ? { label: "Mark as sent", onClick: markSent, icon: Share2 }
      : v.balance > 0.005
        ? {
            label: "Record payment",
            onClick: () => openNewPaymentDrawer(),
            icon: Wallet,
          }
        : {
            label: "Issue delivery note",
            onClick: () => acceptAndConvert("Delivery note"),
            icon: FilePlus2,
          };
  } else if (kind === "Delivery note" && draft.response !== "Accepted") {
    nextAction = {
      label: "Mark delivered",
      onClick: markDelivered,
      icon: CheckCircle2,
    };
  } else if (isNew && !draft.sent && kind !== "Delivery note") {
    nextAction = null;
  }
  const showRecordPaymentToo =
    kind === "Invoice" &&
    !isNew &&
    !draft.sent &&
    v.balance > 0.005 &&
    nextAction?.label !== "Record payment";

  const texts = docTexts(draft, db.settings);
  const setTexts = (patch: Partial<DocTexts>) =>
    up({ texts: { ...(draft.texts ?? {}), ...patch } });

  const removeLine = (itemId: string) => {
    const index = draft.items.findIndex((x) => x.id === itemId);
    const removed = draft.items[index];
    if (!removed) return;
    up({ items: draft.items.filter((x) => x.id !== itemId) });
    showUndoToast("Removed line", () =>
      setDraft((d) => {
        const next = [...d.items];
        next.splice(Math.min(index, next.length), 0, removed);
        return { ...d, items: next };
      }),
    );
  };

  const generalImages = draft.images.filter(
    (im) => !im.itemId || !itemIdSet.has(im.itemId),
  );

  const editSlots: InvoiceDocSlots | undefined = inlineEdit
    ? {
        items: (
          <CanvasItemRows
            items={draft.items}
            currency={draft.currency}
            delivery={kind === "Delivery note"}
            onChange={upItem}
            onRemove={removeLine}
            photoCount={draft.images.length}
            onAddPhotoForItem={(itemId) => {
              addPhotoItemIdRef.current = itemId;
              fileRef.current?.click();
            }}
            renderItemImages={(itemId) => {
              const itemImgs = draft.images.filter(
                (im) => im.itemId === itemId,
              );
              if (itemImgs.length === 0) return null;
              return (
                <CanvasImages
                  images={itemImgs}
                  totalPhotoCount={draft.images.length}
                  hideAddButton
                  onUpdate={updateImage}
                  onMove={(index, delta) => {
                    const target = itemImgs[index];
                    if (target) movePhotoInGroup(target.id, delta);
                  }}
                  onRemove={(imgId) =>
                    up({ images: draft.images.filter((x) => x.id !== imgId) })
                  }
                  onAddFiles={(files) => void addImages(files, itemId)}
                  onReplaceImage={(imgId, file) =>
                    void replaceImage(imgId, file)
                  }
                  onPreview={(im) => setPreviewPhotoId(im.id)}
                  onToggleBgRemove={toggleBgRemove}
                />
              );
            }}
          />
        ),
        afterItems: (
          <CanvasAddLine
            services={db.services}
            onPickService={(svc) =>
              up({
                items: [
                  ...draft.items.filter((x) => x.description || x.price),
                  serviceItem(
                    svc,
                    draft.currency,
                    safeKhrRate(draft.exchangeRate ?? db.settings.khrRate),
                  ),
                ],
              })
            }
            onAddBlank={() => up({ items: [...draft.items, blankItem()] })}
          />
        ),
        ...(kind !== "Delivery note"
          ? {
              discountLabel: (
                <CanvasDiscountLabel
                  value={draft.discount}
                  onCommit={(n) => up({ discount: n })}
                />
              ),
              designTerms: (
                <CanvasTermsEditor
                  value={texts.designTerms}
                  onChange={(designTerms) => setTexts({ designTerms })}
                />
              ),
              extraRates: (
                <CanvasRatesEditor
                  value={texts.extraRates}
                  onChange={(extraRates) => setTexts({ extraRates })}
                />
              ),
              paymentTerms: (
                <CanvasPaymentTermsEditor
                  value={texts.paymentTerms}
                  onChange={(paymentTerms) => setTexts({ paymentTerms })}
                />
              ),
              thankYou: (
                <CanvasThankYou
                  value={texts.thankYou}
                  onChange={(thankYou) => setTexts({ thankYou })}
                />
              ),
            }
          : {}),
        clientName: (
          <CanvasClientSelect
            value={draft.clientId}
            clients={db.clients}
            onChange={(clientId) =>
              up({
                clientId,
                // a project belongs to one client; drop a mismatched one
                ...(project && project.clientId !== clientId
                  ? { projectId: "" }
                  : {}),
              })
            }
          />
        ),
        issueDate: (
          <CanvasDate
            label="Issue date"
            value={draft.issue}
            onChange={(issue) => up({ issue })}
          />
        ),
        dueDate: (
          <CanvasDate
            label={kind === "Quotation" ? "Valid until" : "Due date"}
            value={draft.due}
            onChange={(due) => up({ due })}
          />
        ),
        notes: (
          <CanvasNotes
            value={draft.notes}
            onChange={(notes) => up({ notes })}
            onWrite={() => void writeNote()}
            busy={draftBusy === "notes"}
          />
        ),
        images: (
          <CanvasImages
            images={generalImages}
            totalPhotoCount={draft.images.length}
            hideAddButton
            onUpdate={updateImage}
            onMove={(index, delta) => {
              const target = generalImages[index];
              if (target) movePhotoInGroup(target.id, delta);
            }}
            onRemove={(imgId) =>
              up({ images: draft.images.filter((x) => x.id !== imgId) })
            }
            onAddFiles={(files) => void addImages(files, "__general__")}
            onReplaceImage={(imgId, file) => void replaceImage(imgId, file)}
            onPreview={(im) => setPreviewPhotoId(im.id)}
            onToggleBgRemove={toggleBgRemove}
          />
        ),
      }
    : undefined;

  const headerStatusLabel = isNew
    ? "Draft"
    : isInvoice(draft) && v.status !== "Draft" && v.status !== "Overdue"
      ? v.paymentStatusLabel
      : v.status;
  const headerSubStatus =
    isInvoice(draft) &&
    v.status === "Overdue" &&
    (v.paidPct > 0 || v.paymentStatusLabel === "Pay Upon Completion")
      ? v.paymentStatusLabel
      : null;

  const previewPhotoIndex = previewPhotoId
    ? draft.images.findIndex((im) => im.id === previewPhotoId)
    : -1;
  const previewPhoto =
    previewPhotoIndex >= 0 ? draft.images[previewPhotoIndex] : undefined;

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const target = addPhotoItemIdRef.current ?? undefined;
          addPhotoItemIdRef.current = null;
          void addImages(e.target.files, target);
          e.target.value = "";
        }}
      />
      <input
        ref={replacePhotoRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          const targetId = replaceTargetIdRef.current;
          if (f && targetId) void replaceImage(targetId, f);
          e.target.value = "";
        }}
      />

      {/* Workspace Header */}
      <div className="rise mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link to="/invoices" className="hover:text-foreground">
              ← Documents
            </Link>
            {client && <span>· {client.name}</span>}
            {project && (
              <Link
                to="/projects"
                className="font-num text-primary hover:underline"
              >
                · {project.code} {project.name}
              </Link>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2.5">
            <h1 className="truncate font-display text-2xl font-bold sm:text-3xl">
              {draft.no}
            </h1>
            <Pill s={headerStatusLabel} />
            {headerSubStatus && (
              <span className="text-xs font-medium text-muted-foreground">
                · {headerSubStatus}
              </span>
            )}
          </div>
        </div>

        {/* Connected Project Documents Tabs */}
        <div className="no-print flex flex-wrap items-center gap-1.5">
          {DOCUMENT_TYPES.map((docType) => {
            const existing = docByKindMap.get(docType);
            const active = kind === docType;
            if (existing) {
              return (
                <Link
                  key={docType}
                  to="/invoices/$id"
                  params={{ id: existing.id }}
                  className={cn(
                    "font-num inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-[36px]",
                    active
                      ? "border-primary bg-primary text-primary-foreground shadow-xs"
                      : "border-border bg-secondary text-foreground hover:border-primary/50",
                  )}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span>{docType}</span>
                  <span className="opacity-75">· {existing.no}</span>
                </Link>
              );
            }
            return isNew ? (
              <button
                key={docType}
                type="button"
                onClick={() => switchNewKind(docType)}
                className={cn(
                  "inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-dashed border-border bg-muted/40 text-muted-foreground hover:border-primary/45 hover:text-foreground",
                )}
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>{docType}</span>
              </button>
            ) : (
              <button
                key={docType}
                type="button"
                onClick={() => {
                  const source = save();
                  if (!source) return;
                  const copy = convertDocument(
                    source,
                    docType,
                    getDB().invoices,
                    today(),
                    db.settings.dueDays,
                  );
                  setDB((d) => saveDocument(d, copy));
                  toast.success(`Created ${docType} ${copy.no}`);
                  nav({ to: "/invoices/$id", params: { id: copy.id } });
                }}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-dashed border-border bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{docType}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Connected Freelance Project 11-Step Workflow Strip */}
      {project && (
        <div className="no-print mb-4">
          <ProjectWorkflowPipeline
            compact
            project={project}
            db={db}
            onChangeWorkflow={(nextWorkflow, msg) => {
              setDB((d) =>
                updateProject(d, { ...project, workflow: nextWorkflow }),
              );
              if (msg) toast.success(msg);
            }}
            onNavigateDoc={(docId) =>
              nav({ to: "/invoices/$id", params: { id: docId } })
            }
            onCreateDoc={(docType) => {
              const source = save();
              if (!source) return;
              const copy = convertDocument(
                source,
                docType,
                getDB().invoices,
                today(),
                db.settings.dueDays,
              );
              setDB((d) => saveDocument(d, copy));
              toast.success(`Created ${docType} ${copy.no}`);
              nav({ to: "/invoices/$id", params: { id: copy.id } });
            }}
          />
        </div>
      )}

      {saveError && (
        <p
          role="alert"
          aria-live="assertive"
          className="no-print mb-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
        >
          {saveError}
        </p>
      )}

      {/* Docked command bar: opaque full-bleed strip beneath Shell so paper never peeks or overlaps */}
      <div className="no-print mb-4 flex flex-wrap items-center gap-2 sm:sticky sm:top-[57px] sm:z-30 sm:-mx-5 sm:border-y sm:border-border/80 sm:bg-background sm:px-5 sm:py-2.5">
        <div className="hidden min-w-0 items-center gap-2 pr-2 xl:flex">
          <span className="font-num truncate text-sm font-semibold">
            {draft.no}
          </span>
          <span className="text-xs text-muted-foreground">
            {dirty ? "· Unsaved" : "· Saved"}
          </span>
        </div>
        <Btn
          variant="gold"
          onClick={() => {
            if (save()) toast.success("Saved");
          }}
        >
          Save
          {dirty && (
            <span
              role="img"
              aria-label="Unsaved changes"
              title="Unsaved changes"
              className="ml-1.5 inline-block h-2 w-2 rounded-full bg-current opacity-80"
            />
          )}
        </Btn>
        {nextAction && (
          <Btn onClick={nextAction.onClick} className="font-semibold">
            <nextAction.icon className="h-4 w-4" />
            {nextAction.label}
          </Btn>
        )}
        {showRecordPaymentToo && (
          <Btn onClick={() => openNewPaymentDrawer()}>
            <Wallet className="h-4 w-4" />
            Record payment
          </Btn>
        )}
        <div className="ml-auto flex items-center gap-2">
          {!isNew && (
            <Btn
              type="button"
              onClick={() => void shareDocument(draft, client?.name ?? "", v)}
            >
              <Share2 className="h-4 w-4" />
              Share
            </Btn>
          )}
          {!isNew && (
            <Link
              to="/print/$id"
              params={{ id: draft.id }}
              onClick={(event) => {
                if (!save()) event.preventDefault();
              }}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-secondary px-3 text-sm font-medium text-foreground hover:border-primary/50"
            >
              <Download className="h-4 w-4 text-primary" />
              PDF
            </Link>
          )}
          <MoreMenu
            items={[
              ...(kind === "Quotation"
                ? [
                    {
                      label: "Client signs agreement first",
                      onSelect: () => acceptAndConvert("Agreement"),
                    },
                  ]
                : []),
              { label: "Copy for Telegram", onSelect: telegram },
              ...(!isNew ? [{ label: "Duplicate", onSelect: duplicate }] : []),
              ...(!isNew
                ? [
                    {
                      label: "Delete",
                      onSelect: del,
                      destructive: true,
                    },
                  ]
                : []),
            ]}
          />
        </div>
      </div>

      {draft.sourceId && (
        <Link
          to="/invoices/$id"
          params={{ id: draft.sourceId }}
          className="mb-3 block text-sm text-primary hover:underline"
        >
          Source:{" "}
          {db.invoices.find((i) => i.id === draft.sourceId)?.no ??
            "Original document"}{" "}
          →
        </Link>
      )}
      {kind === "Agreement" && (
        <p className="mb-3 text-sm text-muted-foreground">
          Design Services Agreement uses your studio terms &amp; client details
          across 2–5 A4 pages. Have local counsel review before signing.
        </p>
      )}

      {/* Phone: switch between the form and the document preview */}
      <div className="mb-4 lg:hidden">
        <SlidingTabs
          layoutGroup="invoice-mobile-tab"
          value={tab}
          onChange={setTab}
          className="w-full justify-center"
          options={[
            { id: "form", label: "Edit" },
            { id: "preview", label: "Document" },
          ]}
        />
      </div>

      {/* Desktop: wide A4 Document Canvas paired with clean 3-tab Bento Inspector */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_370px] xl:grid-cols-[minmax(0,1fr)_410px]">
        <div
          className={cn(
            "min-w-0 lg:order-2 lg:sticky lg:top-[122px] lg:max-h-[calc(100dvh-8.5rem)] lg:self-start lg:overflow-y-auto lg:pr-1",
            tab === "preview" && "hidden lg:block",
          )}
        >
          {leftInspector}
        </div>
        <div
          className={cn(
            "min-w-0 lg:order-1",
            tab === "form" && "hidden lg:block",
          )}
        >
          <CanvasPreview
            inv={draft}
            zoom={canvasZoom}
            onZoomChange={setCanvasZoom}
            onScaleChange={setCanvasScale}
            editing={inlineEdit}
            slots={editSlots}
            items={draft.items}
            photoCount={draft.images.length}
            onAddPhoto={() => {
              addPhotoItemIdRef.current = effectiveUploadTargetItemId;
              fileRef.current?.click();
            }}
            onReorder={(from, to) =>
              up({ items: arrayMove(draft.items, from, to) })
            }
          />
        </div>
      </div>

      {paymentDrawerState && (
        <PaymentEditorDrawer
          payment={paymentDrawerState.payment}
          invoice={draft}
          clientName={client?.name}
          invoiceTotal={v.total}
          remainingWithoutSelf={editingPaymentRemainingWithoutSelf}
          isExisting={paymentDrawerState.isExisting}
          onClose={() => setPaymentDrawerState(null)}
          onSave={(nextPay) => {
            try {
              if (!draft.sent) save({ sent: true });
              if (paymentDrawerState.isExisting) {
                setDB((d) => updatePayment(d, nextPay));
                toast.success("Payment & Studio Income updated");
              } else {
                setDB((d) => recordPayment(d, nextPay));
                toast.success("Payment recorded & Studio Income updated");
              }
            } catch (err) {
              toast.error(
                err instanceof Error ? err.message : "Unable to save payment",
              );
              return false;
            }
            return true;
          }}
          onDelete={
            paymentDrawerState.isExisting
              ? (removed) => {
                  setDB((d) => deletePayment(d, removed.id));
                  showUndoToast(
                    `Deleted ${money(removed.amount, removed.currency)} payment`,
                    () => setDB((d) => restorePayment(d, removed)),
                  );
                }
              : undefined
          }
        />
      )}

      <Modal
        open={Boolean(previewPhoto)}
        onClose={() => setPreviewPhotoId(null)}
        title={
          previewPhoto
            ? `Reference photo (${previewPhotoIndex + 1} of ${draft.images.length})`
            : "Reference photo"
        }
      >
        {previewPhoto && (
          <div className="space-y-4">
            <div
              className={cn(
                "overflow-hidden rounded-xl border border-border p-3",
                previewPhoto.bgRemoved
                  ? "bg-white bg-[radial-gradient(#d4d4d8_1px,transparent_1px)] [background-size:12px_12px]"
                  : "bg-white",
              )}
            >
              <img
                src={previewPhoto.src}
                alt={
                  previewPhoto.caption ||
                  `Reference photo ${previewPhotoIndex + 1}`
                }
                referrerPolicy="no-referrer"
                className={cn(
                  "mx-auto max-h-[46vh] w-full rounded",
                  (previewPhoto.fit ?? "contain") === "cover" &&
                    (previewPhoto.ratio ?? "auto") !== "auto"
                    ? "object-cover"
                    : "object-contain",
                )}
              />
            </div>

            {draft.items.length > 0 && (
              <F label="Show under item">
                <Sel
                  value={
                    previewPhoto.itemId && itemIdSet.has(previewPhoto.itemId)
                      ? previewPhoto.itemId
                      : "__general__"
                  }
                  onChange={(val) =>
                    updateImage(previewPhoto.id, {
                      itemId: val === "__general__" ? undefined : val,
                    })
                  }
                  options={photoAssignOptions}
                />
              </F>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "sm", label: "S" },
                    { id: "md", label: "M" },
                    { id: "lg", label: "L" },
                    { id: "full", label: "XL" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateImage(previewPhoto.id, { size: opt.id })
                    }
                    className={cn(
                      "font-num min-h-[34px] min-w-[34px] rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                      (previewPhoto.size ?? "md") === opt.id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-lg border border-border bg-secondary p-0.5">
                {(
                  [
                    { id: "contain", label: "Fit (uncropped)" },
                    { id: "cover", label: "Fill frame" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateImage(previewPhoto.id, {
                        ...((previewPhoto.ratio ?? "auto") === "auto" &&
                        opt.id === "cover"
                          ? { ratio: "1:1", fit: "cover" }
                          : { fit: opt.id }),
                      })
                    }
                    className={cn(
                      "min-h-[30px] rounded-md px-2.5 text-xs font-semibold transition-colors",
                      (previewPhoto.fit ?? "contain") === opt.id
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "auto", label: "Auto ratio" },
                    { id: "1:1", label: "1:1 Square" },
                    { id: "4:3", label: "4:3" },
                    { id: "16:9", label: "16:9" },
                    { id: "3:4", label: "3:4" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateImage(previewPhoto.id, {
                        ratio: opt.id,
                        ...(opt.id === "auto" ? { fit: "contain" } : {}),
                      })
                    }
                    className={cn(
                      "font-num min-h-[30px] rounded-lg border px-2.5 text-xs font-medium transition-colors",
                      (previewPhoto.ratio ?? "auto") === opt.id
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={bgBusyId === previewPhoto.id}
                onClick={() => toggleBgRemove(previewPhoto)}
                className={cn(
                  "inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-50",
                  previewPhoto.bgRemoved
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-secondary text-foreground hover:border-primary/50",
                )}
              >
                <Eraser className="h-3.5 w-3.5" />
                {bgBusyId === previewPhoto.id
                  ? "Cleaning background…"
                  : previewPhoto.bgRemoved
                    ? "Restore original background"
                    : "Remove grey/solid background"}
              </button>
              {previewPhoto.bgRemoved && (
                <div className="flex items-center gap-1">
                  {(
                    [
                      { label: "Soft", tol: 18 },
                      { label: "Standard", tol: 30 },
                      { label: "Strong", tol: 46 },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={bgBusyId === previewPhoto.id}
                      onClick={() =>
                        void applyBgRemoval(previewPhoto, preset.tol)
                      }
                      className="min-h-[30px] rounded-lg border border-border bg-secondary px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <F label="Caption on document">
              <input
                className="field"
                placeholder="Add caption (optional)"
                value={previewPhoto.caption}
                onChange={(e) =>
                  updateImage(previewPhoto.id, { caption: e.target.value })
                }
              />
            </F>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <div className="flex items-center gap-1.5">
                <Btn
                  type="button"
                  disabled={previewPhotoIndex <= 0}
                  onClick={() => {
                    const prev = draft.images[previewPhotoIndex - 1];
                    if (prev) setPreviewPhotoId(prev.id);
                  }}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Prev
                </Btn>
                <Btn
                  type="button"
                  disabled={previewPhotoIndex >= draft.images.length - 1}
                  onClick={() => {
                    const next = draft.images[previewPhotoIndex + 1];
                    if (next) setPreviewPhotoId(next.id);
                  }}
                >
                  Next
                  <ArrowRight className="h-3.5 w-3.5" />
                </Btn>
              </div>
              <div className="flex items-center gap-2">
                <Btn
                  type="button"
                  onClick={() => {
                    replaceTargetIdRef.current = previewPhoto.id;
                    replacePhotoRef.current?.click();
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Replace
                </Btn>
                <Btn
                  type="button"
                  className="text-destructive hover:border-destructive/50"
                  onClick={() => {
                    const remaining = draft.images.filter(
                      (x) => x.id !== previewPhoto.id,
                    );
                    up({ images: remaining });
                    setPreviewPhotoId(
                      remaining[
                        Math.min(previewPhotoIndex, remaining.length - 1)
                      ]?.id ?? null,
                    );
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Btn>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <QuickClient
        open={newClient}
        onClose={() => setNewClient(false)}
        onCreated={(cid) => up({ clientId: cid, projectId: "" })}
      />
    </>
  );
}

function DraggableLineItemRow({
  item,
  index,
  currency,
  onRemove,
  onChange,
}: {
  item: Item;
  index: number;
  currency: "USD" | "KHR";
  onRemove: () => void;
  onChange: (patch: Partial<Item>) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    transform,
    isDragging,
  } = useDraggable({ id: item.id });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: item.id });
  const style = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  return (
    <div
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      style={style}
      className={cn(
        "rounded-2xl border bg-muted p-3 transition-colors",
        isOver ? "border-primary bg-primary/10" : "border-border",
        isDragging && "z-20 opacity-60 shadow-xl",
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            {...listeners}
            {...attributes}
            aria-label={`Drag Item ${index + 1}`}
            className="grid h-7 w-7 cursor-grab touch-none place-items-center rounded-lg border border-border/70 bg-background/60 text-muted-foreground hover:text-foreground active:cursor-grabbing"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
          <span className="label-mono">Item {index + 1}</span>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="rounded-lg p-1.5 text-destructive hover:bg-destructive/10"
          aria-label={`Remove item ${index + 1}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="grid gap-2">
        <input
          className="field font-medium"
          placeholder="Description"
          aria-label={`Item ${index + 1} description`}
          value={item.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
        <textarea
          className="field min-h-20"
          placeholder="Scope of work, one per line"
          aria-label={`Item ${index + 1} scope of work`}
          value={item.scope}
          onChange={(e) => onChange({ scope: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <input
            className="field col-span-2 sm:col-span-1"
            placeholder="Timeline"
            aria-label={`Item ${index + 1} timeline`}
            value={item.timeline}
            onChange={(e) => onChange({ timeline: e.target.value })}
          />
          <input
            className="field font-num"
            type="number"
            min={0}
            placeholder="Qty"
            aria-label={`Item ${index + 1} quantity`}
            value={item.qty}
            onChange={(e) => onChange({ qty: Number(e.target.value) })}
          />
          <input
            className="field font-num"
            type="number"
            min={0}
            step="0.01"
            placeholder="Price"
            aria-label={`Item ${index + 1} price`}
            value={item.price}
            onChange={(e) => onChange({ price: Number(e.target.value) })}
          />
        </div>
        <p className="font-num text-right text-sm font-semibold">
          {money(lineTotal(item, currency), currency)}
        </p>
      </div>
    </div>
  );
}

function MoreMenu({
  items,
}: {
  items: { label: string; onSelect: () => void; destructive?: boolean }[];
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label="More actions"
          className="grid h-10 w-10 place-items-center rounded-xl border border-border bg-secondary text-muted-foreground hover:border-primary/50 hover:text-foreground"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-[200] min-w-52 rounded-2xl border border-[var(--glass-border)] bg-popover p-1.5 text-popover-foreground shadow-2xl"
        >
          {items.map((it) => (
            <DropdownMenu.Item
              key={it.label}
              onSelect={it.onSelect}
              className={cn(
                "flex min-h-[40px] cursor-pointer select-none items-center rounded-xl px-3 text-sm outline-none data-[highlighted]:bg-accent",
                it.destructive && "text-destructive",
              )}
            >
              {it.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function CanvasPreview({
  inv,
  zoom,
  onZoomChange,
  onScaleChange,
  editing,
  slots,
  items,
  photoCount,
  onAddPhoto,
  onReorder,
}: {
  inv: Invoice;
  zoom: CanvasZoom;
  onZoomChange: (z: CanvasZoom) => void;
  onScaleChange: (scale: number) => void;
  /** True when the paper is editable in place (desktop). */
  editing: boolean;
  slots: InvoiceDocSlots | undefined;
  items: Item[];
  photoCount: number;
  onAddPhoto?: () => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
}) {
  const db = useDB((d) => d);
  const ref = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(0.9);
  const [height, setHeight] = useState(2246);
  const pagesRef = useRef<HTMLDivElement>(null);
  const kind = documentKind(inv);
  const pageCount =
    kind === "Delivery note" ? 1 : kind === "Agreement" ? "2+" : 2;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const available = Math.max(300, el.clientWidth - 24);
      // Let the paper grow to fill the wide canvas: the old 1.12 cap left a
      // desktop page at roughly 70% of the available width.
      setFitScale(Math.min(1.35, available / 794));
      if (pagesRef.current) setHeight(pagesRef.current.scrollHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (pagesRef.current) ro.observe(pagesRef.current);
    return () => ro.disconnect();
  }, []);

  const scale = zoom === "fit" ? fitScale : zoom;
  useEffect(() => {
    onScaleChange(scale);
  }, [scale, onScaleChange]);
  const paper = <InvoiceDoc inv={inv} db={db} slots={slots} />;
  const doc = editing ? (
    <CanvasDndProvider items={items} scale={scale} onReorder={onReorder}>
      {paper}
    </CanvasDndProvider>
  ) : (
    paper
  );

  return (
    <div className="rounded-2xl border border-border/80 bg-muted/45 p-3 sm:p-4">
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="label-mono">
            {editing ? "Click paper to edit" : "Document preview"}
          </span>
          <span className="font-num rounded-md border border-border bg-card px-2 py-0.5 text-[0.68rem] text-muted-foreground">
            {pageCount} A4 {pageCount === 1 ? "page" : "pages"} ·{" "}
            {Math.round(scale * 100)}%
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onAddPhoto && kind !== "Agreement" && photoCount < 6 && (
            <button
              type="button"
              onClick={onAddPhoto}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50"
            >
              <ImagePlus className="h-3.5 w-3.5 text-primary" />
              Photo ({photoCount}/6)
            </button>
          )}
          {(
            [
              { id: "fit", label: "Fit" },
              { id: 0.75, label: "75%" },
              { id: 1, label: "100%" },
              { id: 1.15, label: "115%" },
            ] as const
          ).map((opt) => (
            <button
              key={String(opt.id)}
              type="button"
              onClick={() => onZoomChange(opt.id)}
              className={cn(
                "font-num min-h-[30px] rounded-lg border px-2.5 text-xs font-medium transition-colors",
                zoom === opt.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {opt.id === "fit" ? (
                <span className="inline-flex items-center gap-1">
                  <Maximize2 className="h-3 w-3" />
                  Fit
                </span>
              ) : (
                opt.label
              )}
            </button>
          ))}
        </div>
      </div>

      {/* No inner scrollbar: the page scrolls, so the document is never boxed in */}
      <div
        ref={ref}
        className="overflow-x-auto rounded-xl bg-black/25 p-3 light:bg-black/5"
      >
        <div
          className="mx-auto"
          style={{ width: 794 * scale, height: height * scale }}
        >
          <div
            ref={pagesRef}
            style={{
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              width: 794,
            }}
            className="[&_.paper]:mb-5 [&_.paper]:rounded-sm [&_.paper]:shadow-2xl"
          >
            {doc}
          </div>
        </div>
      </div>
    </div>
  );
}

export function QuickClient({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [n, setN] = useState({ name: "", contact: "", telegram: "" });
  return (
    <Modal open={open} onClose={onClose} title="New client">
      <div className="grid gap-3">
        <F label="Name">
          <input
            className="field"
            value={n.name}
            onChange={(e) => setN({ ...n, name: e.target.value })}
          />
        </F>
        <F label="Contact person">
          <input
            className="field"
            value={n.contact}
            onChange={(e) => setN({ ...n, contact: e.target.value })}
          />
        </F>
        <F label="Email / Telegram">
          <input
            className="field"
            value={n.telegram}
            onChange={(e) => setN({ ...n, telegram: e.target.value })}
          />
        </F>
      </div>
      <Btn
        variant="gold"
        className="mt-5 w-full"
        disabled={!n.name.trim()}
        onClick={() => {
          const id = uid();
          const count = getDB().clients.length + 1;
          setDB((d) => ({
            ...d,
            clients: [
              ...d.clients,
              {
                id,
                code: `CL-${String(count).padStart(2, "0")}`,
                name: n.name.trim(),
                contact: n.contact,
                email:
                  n.telegram.includes("@") && n.telegram.includes(".")
                    ? n.telegram
                    : "",
                telegram: n.telegram.includes(".") ? "" : n.telegram,
                type: "SME",
                industry: "",
                phone: "",
                source: "Other",
                status: "Active",
                notes: "",
              },
            ],
          }));
          onCreated(id);
          setN({ name: "", contact: "", telegram: "" });
          onClose();
        }}
      >
        Add client
      </Btn>
    </Modal>
  );
}
