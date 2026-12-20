import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Check,
  ChevronDown,
  Layers3,
  ScanLine,
  Sparkles,
  StickyNote,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { AiConfirmCard } from "@/components/rv/AiConfirmCard";
import { BottomSheet, SlidingTabs } from "@/components/rv/ui";
import { useReceiptScanner } from "@/components/rv/ReceiptScannerContext";
import { useAddQuickNoteMutation } from "@/lib/ledger-queries";
import { buildQuickWorkTask, parseQuickCommand } from "@/lib/ai-central-engine";
import { parseQuickAddWithGemini } from "@/ai/client";
import { applyQuickAddProposal, parseNaturalQuickAdd } from "@/ai/quick-add";
import type { QuickAddProposal } from "@/ai/types";
import {
  DEFAULT_WORK_PROJECTS,
  DESIGN_TYPES,
  EXPENSE_CATEGORIES,
  PERSONAL_CATEGORIES,
  PERSONAL_INCOME_SOURCES,
  STUDIO_INCOME_SOURCES,
  inferSubCategory,
  money,
  safeKhrRate,
  saveExpense,
  setDB,
  stampFxSnapshot,
  subCategoriesFor,
  today,
  uid,
  useDB,
  type Account,
  type CalendarEventRecord,
  type CalendarReminder,
  type Currency,
  type Expense,
  type PersonalIncome,
  type RecurrencePattern,
  type ReminderCategory,
  type StudioIncome,
  type WorkTask,
} from "@/lib/store";
import { showUndoToast } from "@/lib/undo";
import { useUIStore, type QuickAddTab } from "@/lib/ui-store";
import { cn } from "@/lib/utils";

const TAB_OPTIONS: {
  id: QuickAddTab;
  label: string;
  icon: typeof ArrowUpRight;
}[] = [
  { id: "expense", label: "Expense", icon: ArrowUpRight },
  { id: "income", label: "Income", icon: ArrowDownLeft },
  { id: "scan", label: "Scan", icon: ScanLine },
  { id: "task", label: "Task", icon: Layers3 },
  { id: "reminder", label: "Reminder", icon: Bell },
  { id: "note", label: "Note", icon: StickyNote },
];

export function QuickAddSheet() {
  const open = useUIStore((s) => s.quickAddOpen);
  const globalScope = useUIStore((s) => s.scope);
  const closeQuickAdd = useUIStore((s) => s.closeQuickAdd);

  return (
    <BottomSheet
      open={open}
      onClose={closeQuickAdd}
      title="Quick Add"
      subtitle={`Scope · ${globalScope}`}
    >
      <QuickAddSheetBody />
    </BottomSheet>
  );
}

function QuickAddSheetBody() {
  const open = useUIStore((s) => s.quickAddOpen);
  const tab = useUIStore((s) => s.quickAddTab);
  const globalScope = useUIStore((s) => s.scope);
  const closeQuickAdd = useUIStore((s) => s.closeQuickAdd);
  const setTab = useUIStore((s) => s.setQuickAddTab);
  const db = useDB((d) => d);
  const navigate = useNavigate();
  const { openScanner } = useReceiptScanner();
  const addNoteMutation = useAddQuickNoteMutation();
  const [nlText, setNlText] = useState("");
  const [nlGeminiProposal, setNlGeminiProposal] =
    useState<QuickAddProposal | null>(null);
  const [nlProposalOverride, setNlProposalOverride] =
    useState<QuickAddProposal | null>(null);
  const [nlBusy, setNlBusy] = useState(false);

  const defaultAccount: Account =
    globalScope === "Studio" ? "Studio" : "Personal";

  const [account, setAccount] = useState<Account>(defaultAccount);
  const [currency, setCurrency] = useState<Currency>("USD");
  const [amtText, setAmtText] = useState("");
  const [category, setCategory] = useState<string>(
    PERSONAL_CATEGORIES[0] ?? "Food",
  );
  const [subCategory, setSubCategory] = useState<string>("");
  const [cardMethod, setCardMethod] = useState<string>("Debit");
  const [incomeSource, setIncomeSource] = useState<string>(
    PERSONAL_INCOME_SOURCES[0] ?? "Salary",
  );
  const [desc, setDesc] = useState("");
  const [date, setDate] = useState(() => today());

  const [taskInput, setTaskInput] = useState("");
  const [taskProject, setTaskProject] = useState<string>(
    db.settings.workProjects?.[0] ?? DEFAULT_WORK_PROJECTS[0] ?? "DBG",
  );
  const [taskDue, setTaskDue] = useState(() => today());

  const [remMode, setRemMode] = useState<"reminder" | "event">("reminder");
  const [remTitle, setRemTitle] = useState("");
  const [remDate, setRemDate] = useState(() => today());
  const [remCat, setRemCat] = useState<ReminderCategory>("bill");
  const [remOdo, setRemOdo] = useState("");
  const [remCurrentOdo, setRemCurrentOdo] = useState("");
  const [remRecurrence, setRemRecurrence] = useState<RecurrencePattern>("none");
  const [remNotifyDays, setRemNotifyDays] = useState<number>(3);
  const [evKind, setEvKind] = useState<"event" | "milestone">("event");

  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [noteScope, setNoteScope] = useState<"Personal" | "Studio" | "Work">(
    globalScope === "Studio" ? "Studio" : "Personal",
  );

  const [validationError, setValidationError] = useState<{
    field: "amount" | "task" | "reminder" | "note";
    message: string;
  } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const taskRef = useRef<HTMLInputElement>(null);
  const reminderRef = useRef<HTMLInputElement>(null);
  const noteTitleRef = useRef<HTMLInputElement>(null);

  const showValidationError = (
    field: NonNullable<typeof validationError>["field"],
    message: string,
    input: React.RefObject<HTMLInputElement | null>,
  ) => {
    setValidationError({ field, message });
    input.current?.focus();
  };

  const clearValidationError = (
    field: NonNullable<typeof validationError>["field"],
  ) => {
    setValidationError((current) => (current?.field === field ? null : current));
  };

  useEffect(() => {
    if (!open) return;
    setAccount(globalScope === "Studio" ? "Studio" : "Personal");
    setNoteScope(globalScope === "Studio" ? "Studio" : "Personal");
    setDate(today());
    setTaskDue(today());
    setRemDate(today());
  }, [open, globalScope]);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      if (tab === "expense" || tab === "income") {
        amountRef.current?.focus();
      } else if (tab === "task") {
        taskRef.current?.focus();
      }
    }, 40);
    return () => window.clearTimeout(id);
  }, [open, tab]);

  useEffect(() => {
    if (account === "Studio") {
      if (
        !EXPENSE_CATEGORIES.includes(
          category as (typeof EXPENSE_CATEGORIES)[number],
        )
      ) {
        setCategory(EXPENSE_CATEGORIES[0] ?? "Software");
      }
      if (
        !STUDIO_INCOME_SOURCES.includes(
          incomeSource as (typeof STUDIO_INCOME_SOURCES)[number],
        )
      ) {
        setIncomeSource(STUDIO_INCOME_SOURCES[0] ?? "Client Retainer");
      }
    } else {
      if (
        !PERSONAL_CATEGORIES.includes(
          category as (typeof PERSONAL_CATEGORIES)[number],
        )
      ) {
        setCategory(PERSONAL_CATEGORIES[0] ?? "Food");
      }
      if (
        !PERSONAL_INCOME_SOURCES.includes(
          incomeSource as (typeof PERSONAL_INCOME_SOURCES)[number],
        )
      ) {
        setIncomeSource(PERSONAL_INCOME_SOURCES[0] ?? "Salary");
      }
    }
  }, [account, category, incomeSource]);

  const parsedTaskPreview = useMemo(() => {
    const q = taskInput.trim();
    if (!q) return null;
    const parsed = parseQuickCommand(`task ${q}`, db);
    return parsed?.kind === "work-task" ? parsed : null;
  }, [taskInput, db]);

  const projectOptions = useMemo(() => {
    const base = db.settings.workProjects?.length
      ? db.settings.workProjects
      : [...DEFAULT_WORK_PROJECTS];
    return Array.from(new Set(base));
  }, [db.settings.workProjects]);

  const nlLocalProposal = useMemo(
    () => (nlText.trim() ? parseNaturalQuickAdd(nlText, db) : null),
    [nlText, db],
  );
  const nlActiveProposal =
    nlProposalOverride ?? nlGeminiProposal ?? nlLocalProposal;

  const resolvedManualSub =
    subCategory && subCategoriesFor(category).includes(subCategory)
      ? subCategory
      : inferSubCategory(category, desc);

  const resetForms = () => {
    setValidationError(null);
    setNlText("");
    setNlGeminiProposal(null);
    setNlProposalOverride(null);
    setAmtText("");
    setSubCategory("");
    setDesc("");
    setTaskInput("");
    setRemTitle("");
    setRemOdo("");
    setRemCurrentOdo("");
    setRemRecurrence("none");
    setRemNotifyDays(3);
    setNoteTitle("");
    setNoteBody("");
  };

  const handleConfirmNlProposal = (proposal: QuickAddProposal) => {
    const applied = applyQuickAddProposal(db, proposal);
    setDB(() => applied.nextDb);
    showUndoToast(applied.summary, () => setDB((cur) => applied.undo(cur)), {
      variant: "success",
    });
    resetForms();
    closeQuickAdd();
    if (applied.navigateTo) {
      navigate({
        to: applied.navigateTo.to,
        ...(applied.navigateTo.params
          ? { params: applied.navigateTo.params }
          : {}),
      });
    }
  };

  const handleGeminiParseNl = async () => {
    const q = nlText.trim();
    if (!q || nlBusy) return;
    setNlBusy(true);
    try {
      const proposal = await parseQuickAddWithGemini(q, db);
      setNlGeminiProposal(proposal);
      setNlProposalOverride(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not parse with Gemini.",
      );
    } finally {
      setNlBusy(false);
    }
  };

  const handleSaveExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amtText.replace(/,/g, ""));
    if (!(num > 0)) {
      showValidationError("amount", "Enter an amount greater than 0.", amountRef);
      toast.error("Enter an amount greater than 0.");
      return;
    }
    const cleanAmount =
      currency === "KHR" ? Math.round(num) : Math.round(num * 100) / 100;
    const created: Expense = stampFxSnapshot(
      {
        id: uid(),
        date: date || today(),
        projectId: "",
        category,
        subCategory: resolvedManualSub,
        vendor: cardMethod,
        description: desc.trim() || resolvedManualSub || category,
        amount: cleanAmount,
        currency,
        receipt: "",
        account,
      },
      safeKhrRate(db.settings.khrRate),
      false,
    );
    try {
      setDB((d) => saveExpense(d, created));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save expense.");
      return;
    }
    showUndoToast(
      `Saved ${account} expense ${money(-created.amount, created.currency)}`,
      () =>
        setDB((d) => ({
          ...d,
          expenses: d.expenses.filter((x) => x.id !== created.id),
        })),
      { variant: "success" },
    );
    resetForms();
    closeQuickAdd();
  };

  const handleSaveIncome = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amtText.replace(/,/g, ""));
    if (!(num > 0)) {
      showValidationError("amount", "Enter an amount greater than 0.", amountRef);
      toast.error("Enter an amount greater than 0.");
      return;
    }
    const cleanAmount =
      currency === "KHR" ? Math.round(num) : Math.round(num * 100) / 100;
    const rate = safeKhrRate(db.settings.khrRate);

    if (account === "Studio") {
      const created: StudioIncome = stampFxSnapshot(
        {
          id: uid(),
          date: date || today(),
          source: incomeSource,
          method: cardMethod === "Debit" ? "ABA" : cardMethod,
          accountMethod: cardMethod === "Debit" ? "ABA" : cardMethod,
          description: desc.trim() || incomeSource,
          amount: cleanAmount,
          currency,
        },
        rate,
        false,
      );
      setDB((d) => ({
        ...d,
        studioIncome: [created, ...(d.studioIncome ?? [])],
      }));
      showUndoToast(
        `Saved Studio income +${money(created.amount, created.currency)}`,
        () =>
          setDB((d) => ({
            ...d,
            studioIncome: (d.studioIncome ?? []).filter(
              (x) => x.id !== created.id,
            ),
          })),
        { variant: "success" },
      );
    } else {
      const created: PersonalIncome = stampFxSnapshot(
        {
          id: uid(),
          date: date || today(),
          source: incomeSource,
          accountMethod: cardMethod,
          description: desc.trim() || incomeSource,
          amount: cleanAmount,
          currency,
        },
        rate,
        false,
      );
      setDB((d) => ({
        ...d,
        personalIncome: [created, ...(d.personalIncome ?? [])],
      }));
      showUndoToast(
        `Saved Personal income +${money(created.amount, created.currency)}`,
        () =>
          setDB((d) => ({
            ...d,
            personalIncome: (d.personalIncome ?? []).filter(
              (x) => x.id !== created.id,
            ),
          })),
        { variant: "success" },
      );
    }
    resetForms();
    closeQuickAdd();
  };

  const handleSaveTask = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = taskInput.trim();
    if (!raw) {
      showValidationError("task", "Describe the task first.", taskRef);
      toast.error("Describe the task first.");
      return;
    }
    const created: WorkTask = parsedTaskPreview
      ? buildQuickWorkTask(db, parsedTaskPreview.data)
      : {
          id: uid(),
          code: `WRK-${String((db.workTasks?.length ?? 0) + 1).padStart(2, "0")}`,
          title: raw,
          status: "Design",
          designType: DESIGN_TYPES[0],
          artworkCount: 1,
          projectName: taskProject,
          company: taskProject,
          startDate: today(),
          dueDate: taskDue || today(),
          completedDate: "",
          conceptOnly: false,
          notes: "",
          media: [],
          featured: false,
        };
    setDB((d) => ({
      ...d,
      workTasks: [created, ...(d.workTasks ?? [])],
    }));
    showUndoToast(
      `Added task ${created.projectName} · ${created.title}`,
      () =>
        setDB((d) => ({
          ...d,
          workTasks: (d.workTasks ?? []).filter((x) => x.id !== created.id),
        })),
      { variant: "success" },
    );
    resetForms();
    closeQuickAdd();
  };

  const handleSaveReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) {
      const message =
        remMode === "event"
          ? "Enter an event or milestone title."
          : "Enter a reminder title.";
      showValidationError("reminder", message, reminderRef);
      toast.error(message);
      return;
    }

    if (remMode === "event") {
      const created: CalendarEventRecord = {
        id: `ev-${uid()}`,
        title: remTitle.trim(),
        date: remDate || today(),
        allDay: true,
        scope:
          globalScope === "Studio"
            ? "Studio"
            : globalScope === "Personal"
              ? "Personal"
              : "Work",
        kind: evKind,
        recurrence: remRecurrence,
        notifyDaysBefore: remNotifyDays,
        notes: "",
        createdAt: new Date().toISOString(),
      };
      setDB((d) => ({
        ...d,
        events: [created, ...(d.events ?? [])],
      }));
      showUndoToast(
        `${evKind === "milestone" ? "Milestone" : "Event"} set for ${created.date}: ${created.title}`,
        () =>
          setDB((d) => ({
            ...d,
            events: (d.events ?? []).filter((x) => x.id !== created.id),
          })),
        { variant: "success" },
      );
      resetForms();
      closeQuickAdd();
      return;
    }

    const odoVal = remOdo.trim() ? Number(remOdo.replace(/,/g, "")) : undefined;
    const currentOdoVal = remCurrentOdo.trim()
      ? Number(remCurrentOdo.replace(/,/g, ""))
      : undefined;
    const created: CalendarReminder = {
      id: uid(),
      title: remTitle.trim(),
      date: remDate || today(),
      category: remCat,
      recurrence: remRecurrence,
      repeatYearly: remRecurrence === "yearly",
      notifyDaysBefore: remNotifyDays,
      ...(odoVal && Number.isFinite(odoVal) ? { odoKm: odoVal } : {}),
      ...(currentOdoVal && Number.isFinite(currentOdoVal)
        ? { currentOdoKm: currentOdoVal }
        : {}),
      notes: "",
    };
    setDB((d) => ({
      ...d,
      reminders: [created, ...(d.reminders ?? [])],
    }));
    showUndoToast(
      `Reminder set for ${created.date}: ${created.title}`,
      () =>
        setDB((d) => ({
          ...d,
          reminders: (d.reminders ?? []).filter((x) => x.id !== created.id),
        })),
      { variant: "success" },
    );
    resetForms();
    closeQuickAdd();
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() && !noteBody.trim()) {
      showValidationError("note", "Write a note title or body.", noteTitleRef);
      toast.error("Write a note title or body.");
      return;
    }
    const saved = await addNoteMutation.mutateAsync({
      title: noteTitle.trim() || noteBody.trim().slice(0, 40),
      body: noteBody.trim(),
      scope: noteScope,
    });
    showUndoToast(
      `Saved ${noteScope} note`,
      () =>
        setDB((d) => ({
          ...d,
          notes: (d.notes ?? []).filter((x) => x.id !== saved.id),
        })),
      { variant: "success" },
    );
    resetForms();
    closeQuickAdd();
  };

  const presets =
    currency === "KHR" ? [10000, 20000, 50000, 100000] : [5, 10, 25, 100];
  const expenseCats =
    account === "Studio" ? EXPENSE_CATEGORIES : PERSONAL_CATEGORIES;
  const incSources =
    account === "Studio" ? STUDIO_INCOME_SOURCES : PERSONAL_INCOME_SOURCES;

  return (
    <div className="min-w-0 max-w-full space-y-4">
        <div className="space-y-2 rounded-2xl border border-border bg-muted/35 p-2.5 transition-colors focus-within:border-primary/45 focus-within:bg-card/80">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-primary" />
            <input
              value={nlText}
              onChange={(e) => {
                setNlText(e.target.value);
                setNlGeminiProposal(null);
                setNlProposalOverride(null);
              }}
              placeholder='Quick add: "lunch $6.50", "Somerset invoice $1200", "car service ODO 155000km"…'
              className="h-10 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground focus:outline-none sm:text-xs"
            />
            {nlText.trim().length >= 3 && !nlActiveProposal && (
              <button
                type="button"
                disabled={nlBusy}
                onClick={() => void handleGeminiParseNl()}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-primary/35 bg-primary/12 px-3 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-50 sm:min-h-[36px] sm:px-2.5"
              >
                <Sparkles className="h-3 w-3" />
                <span>{nlBusy ? "Parsing…" : "AI Parse"}</span>
              </button>
            )}
          </div>
          {nlActiveProposal && (
            <AiConfirmCard
              proposal={nlActiveProposal}
              onChange={setNlProposalOverride}
              onConfirm={() => handleConfirmNlProposal(nlActiveProposal)}
              onDismiss={() => {
                setNlGeminiProposal(null);
                setNlProposalOverride(null);
                setNlText("");
              }}
            />
          )}
        </div>

        <SlidingTabs
          layoutGroup="quick-add-sheet-tabs"
          className="no-scrollbar max-w-full overflow-x-auto"
          options={TAB_OPTIONS}
          value={tab}
          onChange={(nextTab) => {
            setValidationError(null);
            setTab(nextTab);
          }}
          size="xs"
        />

        {(tab === "expense" || tab === "income") && (
          <form
            onSubmit={tab === "expense" ? handleSaveExpense : handleSaveIncome}
            className="space-y-3.5"
          >
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted/50 p-1">
              {(["Personal", "Studio"] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setAccount(sc)}
                  className={cn(
                    "min-h-[42px] rounded-xl text-xs font-semibold transition-colors",
                    account === sc
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {sc}
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-border bg-muted/35 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="label-mono">
                  {tab === "expense" ? "Amount Spent" : "Amount Received"}
                </span>
                <div className="inline-flex rounded-xl border border-border bg-background/70 p-0.5">
                  {(["USD", "KHR"] as const).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setCurrency(cur)}
                      className={cn(
                        "font-num min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors",
                        currency === cur
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground",
                      )}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-num text-2xl font-bold text-primary">
                  {currency === "KHR" ? "៛" : "$"}
                </span>
                <input
                  ref={amountRef}
                  type="text"
                  inputMode="decimal"
                  aria-label="Amount"
                  value={amtText}
                  onChange={(e) => {
                    setAmtText(e.target.value.replace(/[^0-9.]/g, ""));
                    clearValidationError("amount");
                  }}
                  aria-invalid={validationError?.field === "amount"}
                  aria-describedby={
                    validationError?.field === "amount"
                      ? "quick-add-amount-error"
                      : undefined
                  }
                  placeholder={currency === "KHR" ? "20,000" : "0.00"}
                  className="font-num w-full bg-transparent text-3xl font-extrabold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/45"
                />
              </div>
              {validationError?.field === "amount" && (
                <p
                  id="quick-add-amount-error"
                  role="alert"
                  className="mt-2 text-xs font-medium text-destructive"
                >
                  {validationError.message}
                </p>
              )}

              <div className="no-scrollbar mt-2.5 flex items-center gap-1.5 overflow-x-auto">
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setAmtText(String(p))}
                    className="font-num min-h-[36px] shrink-0 rounded-lg border border-border bg-background/70 px-3 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  >
                    {currency === "KHR" ? `${p / 1000}k` : `$${p}`}
                  </button>
                ))}
              </div>
            </div>

            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {(tab === "expense" ? expenseCats : incSources).map((opt) => {
                const selected =
                  (tab === "expense" ? category : incomeSource) === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      if (tab === "expense") {
                        setCategory(opt);
                        setSubCategory("");
                      } else {
                        setIncomeSource(opt);
                      }
                    }}
                    className={cn(
                      "min-h-[38px] shrink-0 rounded-xl border px-3 text-xs font-semibold transition-colors",
                      selected
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-secondary/70 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>

            {tab === "expense" && (
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                <span className="label-mono shrink-0 pr-1">Sub</span>
                {subCategoriesFor(category).map((sub) => {
                  const active = resolvedManualSub === sub;
                  return (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setSubCategory(sub)}
                      className={cn(
                        "min-h-[32px] shrink-0 rounded-lg border px-2.5 text-[0.7rem] font-medium transition-colors",
                        active
                          ? "border-primary/60 bg-primary/12 text-primary"
                          : "border-border/80 bg-muted/40 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {sub}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="space-y-2.5">
              <input
                type="text"
                placeholder={
                  tab === "expense"
                    ? "Merchant or note (optional)"
                    : "Payer or note"
                }
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                className="field h-11 text-base sm:text-sm"
              />
              <div className="grid min-w-0 grid-cols-2 gap-2.5">
                <label className="block min-w-0 space-y-1">
                  <span className="label-mono block text-[0.65rem]">
                    Method
                  </span>
                  <div className="relative min-w-0">
                    <select
                      value={cardMethod}
                      onChange={(e) => setCardMethod(e.target.value)}
                      aria-label="Payment method"
                      className="field h-11 w-full cursor-pointer appearance-none pr-9 text-base sm:text-sm"
                    >
                      <option value="Debit">Debit</option>
                      <option value="Credit">Credit</option>
                      <option value="ABA">ABA</option>
                      <option value="Cash">Cash</option>
                    </select>
                    <ChevronDown
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    />
                  </div>
                </label>
                <label className="block space-y-1">
                  <span className="label-mono block text-[0.65rem]">Date</span>
                  <input
                    type="date"
                    aria-label="Transaction date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="field font-num h-11 w-full min-w-0 text-base sm:text-sm [&::-webkit-calendar-picker-indicator]:ml-1 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-65 [&::-webkit-calendar-picker-indicator]:hover:opacity-100"
                  />
                </label>
              </div>
            </div>

            <button
              type="submit"
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-bold text-primary-foreground shadow-[0_8px_22px_-8px_var(--primary)] transition-transform active:scale-98"
            >
              <Check className="h-4 w-4" />
              <span>
                Save {account} {tab === "expense" ? "Expense" : "Income"}
              </span>
            </button>
          </form>
        )}

        {tab === "scan" && (
          <div className="space-y-3 rounded-2xl border border-primary/30 bg-primary/8 p-4 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary/15 text-primary">
              <ScanLine className="h-6 w-6" />
            </div>
            <div>
              <p className="font-display text-base font-bold text-foreground">
                AI Receipt &amp; Bank Slip Scanner
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Snap a receipt or ABA/KHQR slip. Amounts, merchant, and Khmer
                text are parsed into a confirm card before saving.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  closeQuickAdd();
                  openScanner("Personal");
                }}
                className="min-h-[46px] rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground"
              >
                Scan Personal
              </button>
              <button
                type="button"
                onClick={() => {
                  closeQuickAdd();
                  openScanner("Studio");
                }}
                className="min-h-[46px] rounded-xl border border-border bg-secondary px-4 text-xs font-bold text-foreground hover:bg-accent"
              >
                Scan Studio
              </button>
            </div>
          </div>
        )}

        {tab === "task" && (
          <form onSubmit={handleSaveTask} className="space-y-3">
            <input
              ref={taskRef}
              type="text"
              aria-label="Task title"
              value={taskInput}
              onChange={(e) => {
                setTaskInput(e.target.value);
                clearValidationError("task");
              }}
              aria-invalid={validationError?.field === "task"}
              aria-describedby={
                validationError?.field === "task"
                  ? "quick-add-task-error"
                  : undefined
              }
              placeholder='e.g. "DBG banner tomorrow 3 pcs" or "Send logo Friday"'
              className="field h-12 text-base sm:text-sm"
            />
            {validationError?.field === "task" && (
              <p
                id="quick-add-task-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {validationError.message}
              </p>
            )}
            {parsedTaskPreview && (
              <div className="flex items-center gap-2 rounded-xl border border-primary/35 bg-primary/10 px-3 py-2 text-xs text-foreground">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="truncate font-medium">
                  {parsedTaskPreview.summary}
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="relative min-w-0">
                <select
                  value={taskProject}
                  onChange={(e) => setTaskProject(e.target.value)}
                  aria-label="Project"
                  className="field h-11 w-full cursor-pointer appearance-none pr-9 text-base sm:text-sm"
                >
                  {projectOptions.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
              </div>
              <input
                type="date"
                aria-label="Task due date"
                value={taskDue}
                onChange={(e) => setTaskDue(e.target.value)}
                className="field font-num h-11 min-w-0 text-base sm:text-sm [&::-webkit-calendar-picker-indicator]:ml-1 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-65 [&::-webkit-calendar-picker-indicator]:hover:opacity-100"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-bold text-primary-foreground"
            >
              <Check className="h-4 w-4" />
              Save Task
            </button>
          </form>
        )}

        {tab === "reminder" && (
          <form onSubmit={handleSaveReminder} className="space-y-3">
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted/50 p-1">
              {(
                [
                  { id: "reminder", label: "Reminder / Alert" },
                  { id: "event", label: "Event / Milestone" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRemMode(m.id)}
                  className={cn(
                    "min-h-[42px] rounded-xl text-xs font-semibold transition-colors",
                    remMode === m.id
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <input
              ref={reminderRef}
              type="text"
              aria-label={remMode === "event" ? "Event title" : "Reminder title"}
              value={remTitle}
              onChange={(e) => {
                setRemTitle(e.target.value);
                clearValidationError("reminder");
              }}
              aria-invalid={validationError?.field === "reminder"}
              aria-describedby={
                validationError?.field === "reminder"
                  ? "quick-add-reminder-error"
                  : undefined
              }
              placeholder={
                remMode === "event"
                  ? 'e.g. "Client Brand Reveal" or "Print Deadline"'
                  : 'e.g. "Pay rent" or "Prius oil service"'
              }
              className="field h-12 text-base sm:text-sm"
            />
            {validationError?.field === "reminder" && (
              <p
                id="quick-add-reminder-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {validationError.message}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="date"
                aria-label="Reminder date"
                value={remDate}
                onChange={(e) => setRemDate(e.target.value)}
                className="field font-num h-11 min-w-0 text-base sm:text-sm [&::-webkit-calendar-picker-indicator]:ml-1 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-65 [&::-webkit-calendar-picker-indicator]:hover:opacity-100"
              />
              {remMode === "reminder" ? (
                <div className="relative min-w-0">
                  <select
                    value={remCat}
                    onChange={(e) => {
                      const next = e.target.value as ReminderCategory;
                      setRemCat(next);
                      if (next === "birthday") setRemRecurrence("yearly");
                      else if (next === "bill" && remRecurrence === "none")
                        setRemRecurrence("monthly");
                    }}
                    aria-label="Reminder category"
                    className="field h-11 w-full cursor-pointer appearance-none pr-9 text-base sm:text-sm"
                  >
                    <option value="bill">Bill / Rent</option>
                    <option value="car-odo">Car Service (ODO)</option>
                    <option value="birthday">Birthday</option>
                    <option value="special">Special Day</option>
                    <option value="general">General</option>
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
              ) : (
                <div className="relative min-w-0">
                  <select
                    value={evKind}
                    onChange={(e) =>
                      setEvKind(e.target.value as "event" | "milestone")
                    }
                    aria-label="Event type"
                    className="field h-11 w-full cursor-pointer appearance-none pr-9 text-base sm:text-sm"
                  >
                    <option value="event">Calendar Event</option>
                    <option value="milestone">Project Milestone</option>
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="relative min-w-0">
                <select
                  value={remRecurrence}
                  onChange={(e) =>
                    setRemRecurrence(e.target.value as RecurrencePattern)
                  }
                  aria-label="Recurrence"
                  className="field h-11 w-full cursor-pointer appearance-none pr-9 text-base sm:text-sm"
                >
                  <option value="none">One-time</option>
                  <option value="daily">Repeats daily</option>
                  <option value="weekly">Repeats weekly</option>
                  <option value="monthly">Repeats monthly</option>
                  <option value="yearly">Repeats yearly</option>
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
              </div>
              <div className="relative min-w-0">
                <select
                  value={remNotifyDays}
                  onChange={(e) =>
                    setRemNotifyDays(Number(e.target.value) || 0)
                  }
                  aria-label="Alert lead time"
                  className="field font-num h-11 w-full cursor-pointer appearance-none pr-9 text-base sm:text-sm"
                >
                  <option value={0}>Alert on day</option>
                  <option value={1}>Alert 1d before</option>
                  <option value={3}>Alert 3d before</option>
                  <option value={7}>Alert 7d before</option>
                  <option value={14}>Alert 14d before</option>
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
              </div>
            </div>

            {remMode === "reminder" && remCat === "car-odo" && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={remOdo}
                  onChange={(e) =>
                    setRemOdo(e.target.value.replace(/[^0-9]/g, ""))
                  }
                  placeholder="Service ODO km (e.g. 80000)"
                  className="field font-num h-11 text-base sm:text-sm"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={remCurrentOdo}
                  onChange={(e) =>
                    setRemCurrentOdo(e.target.value.replace(/[^0-9]/g, ""))
                  }
                  placeholder="Current km (optional)"
                  className="field font-num h-11 text-base sm:text-sm"
                />
              </div>
            )}

            <button
              type="submit"
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-bold text-primary-foreground"
            >
              <Check className="h-4 w-4" />
              {remMode === "event"
                ? `Save ${evKind === "milestone" ? "Milestone" : "Event"}`
                : "Save Reminder"}
            </button>
          </form>
        )}

        {tab === "note" && (
          <form onSubmit={handleSaveNote} className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border bg-muted/50 p-1">
              {(["Personal", "Studio", "Work"] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setNoteScope(sc)}
                  className={cn(
                    "min-h-[40px] rounded-xl text-xs font-semibold transition-colors",
                    noteScope === sc
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {sc}
                </button>
              ))}
            </div>
            <input
              ref={noteTitleRef}
              type="text"
              aria-label="Note title"
              value={noteTitle}
              onChange={(e) => {
                setNoteTitle(e.target.value);
                clearValidationError("note");
              }}
              aria-invalid={validationError?.field === "note"}
              aria-describedby={
                validationError?.field === "note"
                  ? "quick-add-note-error"
                  : undefined
              }
              placeholder="Note title"
              className="field h-11 text-base sm:text-sm"
            />
            <textarea
              aria-label="Note body"
              value={noteBody}
              onChange={(e) => {
                setNoteBody(e.target.value);
                clearValidationError("note");
              }}
              aria-invalid={validationError?.field === "note"}
              aria-describedby={
                validationError?.field === "note"
                  ? "quick-add-note-error"
                  : undefined
              }
              placeholder="Write ideas, client notes, or checklists (Khmer/English)…"
              className="field min-h-28 text-base sm:text-sm"
            />
            {validationError?.field === "note" && (
              <p
                id="quick-add-note-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {validationError.message}
              </p>
            )}
            <button
              type="submit"
              disabled={addNoteMutation.isPending}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              Save Note
            </button>
          </form>
        )}
      </div>
  );
}
