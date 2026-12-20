import { useNavigate } from "@tanstack/react-router";
import { Command } from "cmdk";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  BrainCircuit,
  Briefcase,
  CalendarDays,
  Check,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  Grid2x2,
  Layers,
  Layers3,
  Plus,
  ScanLine,
  Search,
  Sparkles,
  StickyNote,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Portal, useOverlayFocus } from "@/components/rv/ui";
import { AiConfirmCard } from "@/components/rv/AiConfirmCard";
import { useReceiptScanner } from "@/components/rv/ReceiptScannerContext";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useUIStore } from "@/lib/ui-store";
import { askDataWithGemini, parseQuickAddWithGemini } from "@/ai/client";
import { applyQuickAddProposal, parseNaturalQuickAdd } from "@/ai/quick-add";
import { askDataLocal } from "@/ai/tools";
import type { AiAskResponse, QuickAddProposal } from "@/ai/types";
import { documentKind, setDB, useDB } from "@/lib/store";
import { showUndoToast } from "@/lib/undo";

interface QuickNavAction {
  id: string;
  label: string;
  sub: string;
  keywords: string;
  icon: typeof ScanLine;
  run: () => void;
}

const EXAMPLE_COMMANDS = [
  "lunch $6.50",
  "Somerset invoice $1200",
  "car service ODO 155000km",
  "Mom birthday Dec 12",
];

export function CommandPalette({
  open,
  onOpenChange,
  isStudioContext = false,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  isStudioContext?: boolean;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  return (
    <Portal lockScroll={open}>
      <AnimatePresence>
        {open ? (
          <CommandPaletteDialog
            key="command-palette-dialog"
            onOpenChange={onOpenChange}
            isStudioContext={isStudioContext}
          />
        ) : null}
      </AnimatePresence>
    </Portal>
  );
}

function CommandPaletteDialog({
  onOpenChange,
  isStudioContext = false,
}: {
  onOpenChange: (next: boolean) => void;
  isStudioContext?: boolean;
}) {
  const reduced = useReducedMotion();
  const db = useDB((d) => d);
  const navigate = useNavigate();
  const { openScanner } = useReceiptScanner();
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const togglePrivacyHidden = useUIStore((s) => s.togglePrivacyHidden);
  const scope = useUIStore((s) => s.scope);
  const setScope = useUIStore((s) => s.setScope);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 160);
  const [geminiProposal, setGeminiProposal] = useState<QuickAddProposal | null>(
    null,
  );
  const [proposalOverride, setProposalOverride] =
    useState<QuickAddProposal | null>(null);
  const [geminiAsk, setGeminiAsk] = useState<AiAskResponse | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useOverlayFocus(true, () => onOpenChange(false), dialogRef);

  const localProposal = useMemo(
    () =>
      debouncedQuery.trim() ? parseNaturalQuickAdd(debouncedQuery, db) : null,
    [debouncedQuery, db],
  );

  const activeProposal = proposalOverride ?? geminiProposal ?? localProposal;

  const localAsk = useMemo(() => {
    const q = debouncedQuery.trim();
    if (activeProposal || q.length < 3) {
      return null;
    }
    return askDataLocal(db, q);
  }, [activeProposal, debouncedQuery, db]);

  const activeAsk = geminiAsk ?? localAsk;

  const searchMatches = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return [];
    const results: {
      id: string;
      group: string;
      title: string;
      sub: string;
      icon: typeof Users;
      to: string;
      params?: { id: string };
    }[] = [];

    for (const c of db.clients) {
      if (`${c.name} ${c.code} ${c.contact}`.toLowerCase().includes(q)) {
        results.push({
          id: `cli-${c.id}`,
          group: "Client",
          title: c.name,
          sub: `${c.code} · ${c.status}`,
          icon: Users,
          to: "/clients",
        });
      }
    }

    for (const i of db.invoices) {
      const clientName =
        db.clients.find((c) => c.id === i.clientId)?.name ?? "";
      if (
        `${i.no} ${clientName} ${documentKind(i)}`.toLowerCase().includes(q)
      ) {
        results.push({
          id: `inv-${i.id}`,
          group: documentKind(i),
          title: `${i.no} · ${clientName || "Client"}`,
          sub: `Due ${i.due} · ${i.currency}`,
          icon: FileText,
          to: "/invoices/$id",
          params: { id: i.id },
        });
      }
    }

    for (const p of db.projects) {
      if (`${p.code} ${p.name} ${p.status}`.toLowerCase().includes(q)) {
        results.push({
          id: `prj-${p.id}`,
          group: "Project",
          title: `${p.code} · ${p.name}`,
          sub: p.status,
          icon: FolderKanban,
          to: "/projects",
        });
      }
    }

    for (const t of db.workTasks ?? []) {
      const proj = t.projectName || t.company || "Work";
      if (
        `${t.code} ${t.title} ${proj} ${t.designType}`.toLowerCase().includes(q)
      ) {
        results.push({
          id: `wrk-${t.id}`,
          group: "Work",
          title: `${proj} · ${t.title}`,
          sub: `${t.status}${t.dueDate ? ` · ${t.dueDate}` : ""}`,
          icon: Layers3,
          to: "/work",
        });
      }
    }

    for (const n of db.notes ?? []) {
      if (`${n.title} ${n.body} ${n.scope}`.toLowerCase().includes(q)) {
        results.push({
          id: `note-${n.id}`,
          group: "Note",
          title: n.title,
          sub: `${n.scope} · ${n.body.slice(0, 40) || "Saved note"}`,
          icon: StickyNote,
          to: "/more",
        });
      }
    }

    return results.slice(0, 8);
  }, [debouncedQuery, db]);

  const confirmProposal = (proposal: QuickAddProposal) => {
    const applied = applyQuickAddProposal(db, proposal);
    setDB(() => applied.nextDb);
    showUndoToast(applied.summary, () => setDB((cur) => applied.undo(cur)), {
      variant: "success",
    });
    onOpenChange(false);
    if (applied.navigateTo) {
      navigate({
        to: applied.navigateTo.to,
        ...(applied.navigateTo.params
          ? { params: applied.navigateTo.params }
          : {}),
      });
    }
  };

  const handleRunGeminiParse = async () => {
    const q = query.trim();
    if (!q || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const proposal = await parseQuickAddWithGemini(q, db);
      setGeminiProposal(proposal);
      setProposalOverride(null);
      setGeminiAsk(null);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not parse with Gemini.";
      setAiError(msg);
      toast.error(msg);
    } finally {
      setAiBusy(false);
    }
  };

  const handleRunGeminiAsk = async () => {
    const q = query.trim();
    if (!q || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const ans = await askDataWithGemini(db, q);
      setGeminiAsk(ans);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not ask Gemini right now.";
      setAiError(msg);
      toast.error(msg);
    } finally {
      setAiBusy(false);
    }
  };

  const quickActions: QuickNavAction[] = [
    {
      id: "scan",
      label: "Scan receipt or bank slip",
      sub: "Khmer & English OCR + learned rules",
      keywords: "scan ocr receipt slip photo pos",
      icon: ScanLine,
      run: () => {
        onOpenChange(false);
        openScanner(isStudioContext ? "Studio" : "Personal");
      },
    },
    {
      id: "quick-expense",
      label: "Quick Add Expense / Entry",
      sub: "Fast 2-tap expense, income, task or reminder",
      keywords: "add expense quick entry transaction spend",
      icon: Plus,
      run: () => {
        onOpenChange(false);
        useUIStore.getState().openQuickAdd("expense");
      },
    },
    {
      id: "new-invoice",
      label: "New invoice",
      sub: "Create & send client invoice",
      keywords: "create new invoice bill client",
      icon: FileText,
      run: () => {
        onOpenChange(false);
        navigate({
          to: "/invoices/$id",
          params: { id: "new" },
          search: { kind: "Invoice" },
        });
      },
    },
    {
      id: "new-quote",
      label: "New quotation",
      sub: "Draft proposal with auto-follow-up",
      keywords: "create new quote quotation proposal",
      icon: FileText,
      run: () => {
        onOpenChange(false);
        navigate({
          to: "/invoices/$id",
          params: { id: "new" },
          search: { kind: "Quotation" },
        });
      },
    },
    {
      id: "toggle-privacy",
      label: privacyHidden
        ? "Show balances (Privacy Eye off)"
        : "Hide balances (Privacy Eye on)",
      sub: privacyHidden
        ? "Reveal all dollar & Riel figures"
        : "Mask all sensitive amounts across pages",
      keywords: "privacy eye hide show mask balances money amounts",
      icon: privacyHidden ? Eye : EyeOff,
      run: () => {
        togglePrivacyHidden();
        onOpenChange(false);
        toast.info(privacyHidden ? "Balances visible" : "Balances hidden");
      },
    },
    {
      id: "switch-scope",
      label: `Scope: ${scope} → Switch`,
      sub: "Cycle All / Personal / Studio scope",
      keywords: "scope filter personal studio all switch",
      icon: Layers,
      run: () => {
        const order = ["All", "Personal", "Studio"] as const;
        const next = order[(order.indexOf(scope) + 1) % order.length]!;
        setScope(next);
        onOpenChange(false);
        toast.info(`Switched scope to ${next}`);
      },
    },
    {
      id: "go-personal",
      label: "Personal Money",
      sub: "Cards, daily spending & saving goals",
      keywords: "personal money wallet cards budget jars goals",
      icon: Wallet,
      run: () => {
        onOpenChange(false);
        navigate({ to: "/personal" });
      },
    },
    {
      id: "go-work",
      label: "Work & Portfolio",
      sub: "Tasks, calendar & case studies",
      keywords: "work portfolio tasks dbg connexion ocic",
      icon: Layers3,
      run: () => {
        onOpenChange(false);
        navigate({ to: "/work", search: { view: undefined } });
      },
    },
    {
      id: "go-calendar",
      label: "Calendar & Reminders",
      sub: "Unified schedule, KH holidays & ODO alerts",
      keywords: "calendar schedule reminders holidays odo",
      icon: CalendarDays,
      run: () => {
        onOpenChange(false);
        navigate({ to: "/calendar" });
      },
    },
    {
      id: "quick-note",
      label: "New quick note",
      sub: "Capture ideas or client notes",
      keywords: "note quick memo khmer idea",
      icon: StickyNote,
      run: () => {
        onOpenChange(false);
        useUIStore.getState().openQuickAdd("note");
      },
    },
    {
      id: "go-more",
      label: "All Sections & Notes",
      sub: "Clients, services, documents, settings",
      keywords: "more settings backup clients services",
      icon: Grid2x2,
      run: () => {
        onOpenChange(false);
        navigate({ to: "/more" });
      },
    },
    {
      id: "go-studio",
      label: "Studio Overview",
      sub: "Clients, pipeline & studio profit",
      keywords: "studio overview profit pipeline clients",
      icon: Briefcase,
      run: () => {
        onOpenChange(false);
        navigate({ to: "/studio" });
      },
    },
  ];

  const filteredActions = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return quickActions;
    return quickActions.filter((a) =>
      `${a.label} ${a.sub} ${a.keywords}`.toLowerCase().includes(q),
    );
  }, [debouncedQuery, quickActions]);

  return (
    <m.div
      role="dialog"
      aria-modal="true"
      aria-label="Quick Command Bar"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={reduced ? { duration: 0.01 } : { duration: 0.16, ease: "easeOut" }}
      className="no-print fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-3 pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur-sm sm:pt-[min(5rem,8dvh)]"
      onClick={() => onOpenChange(false)}
    >
      <m.div
        ref={dialogRef}
        tabIndex={-1}
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -4 }}
        transition={
          reduced
            ? { duration: 0.01 }
            : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
        }
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--glass-border)] bg-popover text-popover-foreground shadow-[0_24px_64px_-16px_oklch(0_0_0/70%)]"
      >
          <Command shouldFilter={false} loop className="flex flex-col">
            {/* Command Input Header */}
            <div className="flex items-center gap-2.5 border-b border-border/70 px-3.5 py-2.5 transition-colors focus-within:border-primary/45 focus-within:bg-card/40">
              <Search className="h-4.5 w-4.5 shrink-0 text-primary" />
              <Command.Input
                ref={inputRef}
                value={query}
                onValueChange={(val) => {
                  setQuery(val);
                  setGeminiProposal(null);
                  setProposalOverride(null);
                  setGeminiAsk(null);
                  setAiError(null);
                }}
                placeholder='Type command ("lunch $6.50", "Somerset invoice $1200") or search…'
                className="h-10 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground focus:outline-none sm:text-sm"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setGeminiProposal(null);
                    setProposalOverride(null);
                    setGeminiAsk(null);
                    setAiError(null);
                  }}
                  aria-label="Clear query"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="hidden shrink-0 rounded-md border border-border px-2 py-1 text-[0.65rem] font-semibold text-muted-foreground sm:inline"
              >
                ESC
              </button>
            </div>

            {/* Dynamic Command Body */}
            <Command.List className="max-h-[min(68dvh,28rem)] space-y-2 overflow-y-auto p-3">
              {aiError && (
                <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {aiError}
                </div>
              )}

              {/* 1. Natural Language Quick-Add Confirm Card */}
              {activeProposal && (
                <Command.Group heading="Quick-Add Proposal">
                  <AiConfirmCard
                    proposal={activeProposal}
                    onChange={setProposalOverride}
                    onConfirm={() => confirmProposal(activeProposal)}
                    onDismiss={() => {
                      setGeminiProposal(null);
                      setProposalOverride(null);
                      setQuery("");
                    }}
                    confirmLabel="Confirm & Save"
                  />
                  <Command.Item
                    value="confirm-proposal"
                    onSelect={() => confirmProposal(activeProposal)}
                    className="mt-1.5 flex min-h-[44px] cursor-pointer items-center justify-between rounded-xl border border-transparent px-3 py-2 text-xs font-semibold text-primary transition-colors data-[selected=true]:border-primary/40 data-[selected=true]:bg-primary/12"
                  >
                    <span className="flex items-center gap-2">
                      <Check className="h-4 w-4" />
                      <span>Press Enter to save: {activeProposal.summary}</span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Command.Item>
                </Command.Group>
              )}

              {/* Quiet Gemini parse/ask triggers for ambiguous natural language */}
              {query.trim().length >= 3 && !activeProposal && (
                <Command.Group heading="AI Commands">
                  <div className="flex flex-wrap items-center gap-2 py-0.5">
                    <Command.Item
                      value="ai-parse-gemini"
                      disabled={aiBusy}
                      onSelect={() => void handleRunGeminiParse()}
                      className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-3 text-xs font-semibold text-primary transition-colors data-[selected=true]:bg-primary/20 data-[disabled=true]:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{aiBusy ? "Parsing…" : "Parse with Gemini"}</span>
                    </Command.Item>
                    <Command.Item
                      value="ai-ask-gemini"
                      disabled={aiBusy}
                      onSelect={() => void handleRunGeminiAsk()}
                      className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 text-xs font-medium text-foreground transition-colors data-[selected=true]:border-primary/50 data-[selected=true]:bg-accent data-[disabled=true]:opacity-50"
                    >
                      <BrainCircuit className="h-3.5 w-3.5 text-primary" />
                      <span>Ask Gemini</span>
                    </Command.Item>
                  </div>
                </Command.Group>
              )}

              {/* 2. Ask-Your-Data Read-Only Answer */}
              {activeAsk && (
                <div className="rounded-xl border border-border bg-muted/45 p-3">
                  <div className="flex items-start gap-2.5">
                    <BrainCircuit className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[0.65rem] font-semibold uppercase tracking-wider text-primary">
                          {activeAsk.source === "gemini"
                            ? "Gemini · Verified Data"
                            : "Instant Data Query"}
                        </span>
                        {activeAsk.toolsUsed.length > 0 && (
                          <span className="text-[0.65rem] text-muted-foreground">
                            · {activeAsk.toolsUsed.join(", ")}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold leading-relaxed text-foreground">
                        {activeAsk.answer}
                      </p>
                      {activeAsk.facts.length > 0 && (
                        <div className="grid grid-cols-3 gap-2 border-t border-border/50 pt-2">
                          {activeAsk.facts.map((f) => (
                            <div key={f.label} className="min-w-0">
                              <p className="label-mono truncate">{f.label}</p>
                              <p className="font-num truncate text-xs font-bold text-foreground">
                                {privacyHidden && /\$|៛/.test(f.value)
                                  ? "••••"
                                  : f.value}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                      {activeAsk.routeHint && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChange(false);
                            navigate({ to: activeAsk.routeHint!.to });
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        >
                          <span>{activeAsk.routeHint.label}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 3. Matching Records across Ledger */}
              {searchMatches.length > 0 && (
                <Command.Group heading="Matches">
                  <div className="space-y-1">
                    {searchMatches.map((m) => {
                      const Icon = m.icon;
                      return (
                        <Command.Item
                          key={m.id}
                          value={`${m.id}-${m.title}`}
                          onSelect={() => {
                            onOpenChange(false);
                            navigate({
                              to: m.to,
                              ...(m.params ? { params: m.params } : {}),
                            });
                          }}
                          className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-transparent px-2.5 py-2 text-left transition-colors data-[selected=true]:border-primary/30 data-[selected=true]:bg-accent/75"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Icon className="h-4 w-4 shrink-0 text-primary" />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                                {m.title}
                              </p>
                              <p className="truncate text-[0.7rem] text-muted-foreground">
                                {m.group} · {m.sub}
                              </p>
                            </div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        </Command.Item>
                      );
                    })}
                  </div>
                </Command.Group>
              )}

              {/* 4. Try Quick Add Examples (when empty query) */}
              {!query.trim() && (
                <Command.Group heading="Try Quick Add">
                  <div className="flex flex-wrap gap-1.5 px-0.5 py-1">
                    {EXAMPLE_COMMANDS.map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => setQuery(ex)}
                        className="font-num min-h-[38px] rounded-lg border border-border bg-secondary/80 px-2.5 text-xs text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </Command.Group>
              )}

              {/* 5. Actions & Navigation (always keyboard-selectable via cmdk) */}
              {filteredActions.length > 0 && (
                <Command.Group heading="Jump & Create">
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {filteredActions.map((act) => {
                      const Icon = act.icon;
                      return (
                        <Command.Item
                          key={act.id}
                          value={act.id}
                          onSelect={act.run}
                          className="flex min-h-[46px] cursor-pointer items-center gap-2.5 rounded-xl border border-transparent px-2.5 py-2 text-left transition-colors data-[selected=true]:border-border data-[selected=true]:bg-accent/70"
                        >
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border/70 bg-muted/65 text-primary">
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {act.label}
                            </p>
                            <p className="truncate text-[0.68rem] text-muted-foreground">
                              {act.sub}
                            </p>
                          </div>
                        </Command.Item>
                      );
                    })}
                  </div>
                </Command.Group>
              )}

              <Command.Empty className="py-4 text-center text-xs text-muted-foreground">
                Press Parse with Gemini or Ask Gemini above to interpret custom
                commands.
              </Command.Empty>
            </Command.List>
          </Command>
      </m.div>
    </m.div>
  );
}
