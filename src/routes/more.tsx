import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Activity,
  Briefcase,
  Database,
  Download,
  FileText,
  FolderKanban,
  Images,
  Layers3,
  Moon,
  Pencil,
  Plus,
  ScanLine,
  Settings,
  StickyNote,
  Sun,
  Trash2,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import { useReceiptScanner } from "@/components/rv/ReceiptScannerContext";
import { Btn, Glass, PageHeader } from "@/components/rv/ui";
import { StaggerItem } from "@/components/rv/MotionPrimitives";
import { SwipeRow } from "@/components/rv/SwipeRow";
import { EmptyState } from "@/components/rv/Skeletons";
import { VirtualList } from "@/components/rv/VirtualList";
import {
  computeBackupStatus,
  dismissBackupNudgeFor24h,
  isBackupNudgeDismissedRecently,
} from "@/lib/backup-status";
import type { NoteRecord } from "@/lib/schemas";
import { setDB, shortDate, uid, useDB } from "@/lib/store";
import { WorkflowRouteError } from "@/components/rv/WorkflowErrorBoundary";
import { isR2SyncEnabled } from "@/lib/r2-sync-adapter";
import { getSupabaseSession } from "@/lib/supabase-adapter";
import { showUndoToast } from "@/lib/undo";
import { useUIStore } from "@/lib/ui-store";

export const Route = createFileRoute("/more")({
  head: () => ({
    meta: [
      { title: "More · RothVan Ledger" },
      {
        name: "description",
        content:
          "Clients, services, commercial documents, work portfolio, quick notes, activity log, and settings.",
      },
      { property: "og:title", content: "More · RothVan Ledger" },
      {
        property: "og:description",
        content:
          "Clients, services, commercial documents, work portfolio, quick notes, activity log, and settings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MorePage,
  errorComponent: WorkflowRouteError,
});

const DIRECTORY_LINKS = [
  {
    to: "/studio",
    title: "Studio Overview",
    sub: "Studio profit, follow-ups & pipeline",
    icon: Briefcase,
  },
  {
    to: "/clients",
    title: "Clients",
    sub: "Contacts, terms & balances",
    icon: Users,
  },
  {
    to: "/services",
    title: "Services & Rates",
    sub: "Pillars, pricing & scope library",
    icon: Wrench,
  },
  {
    to: "/invoices",
    title: "Documents",
    sub: "Quotations, agreements, invoices & delivery",
    icon: FileText,
  },
  {
    to: "/finance",
    title: "Studio Finance",
    sub: "Combined & studio ledgers",
    icon: Wallet,
  },
  {
    to: "/portfolio",
    title: "Portfolio Studio",
    sub: "Case studies, gallery & deck builder",
    icon: Images,
  },
  {
    to: "/work",
    title: "Work Tasks",
    sub: "Daily design queue & deliverables",
    icon: Layers3,
  },
  {
    to: "/projects",
    title: "Client Projects",
    sub: "Project boards & schedules",
    icon: FolderKanban,
  },
  {
    to: "/settings",
    title: "Settings & Sync",
    sub: "Dark/light mode, cloud sync & backup",
    icon: Settings,
  },
] as const;

function MorePage() {
  return <MoreToolsWorkspace />;
}

export function MoreToolsWorkspace({ embedded = false }: { embedded?: boolean }) {
  const notesData = useDB((d) => d.notes);
  const activityLogData = useDB((d) => d.activityLog);
  const lastBackupAt = useDB((d) => d.lastBackupAt);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const theme = useUIStore((s) => s.theme);
  const resolvedTheme = useUIStore((s) => s.resolvedTheme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const { openScanner } = useReceiptScanner();
  const [nudgeDismissed, setNudgeDismissed] = useState(() =>
    isBackupNudgeDismissedRecently(),
  );

  const [showAllNotes, setShowAllNotes] = useState(false);
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteTitleDraft, setNoteTitleDraft] = useState("");
  const [noteBodyDraft, setNoteBodyDraft] = useState("");
  const [noteScopeDraft, setNoteScopeDraft] =
    useState<NoteRecord["scope"]>("Personal");

  const backupStatus = useMemo(
    () => computeBackupStatus(lastBackupAt),
    [lastBackupAt],
  );
  const notes = notesData ?? [];
  const allActivity = activityLogData ?? [];
  const visibleNotes = showAllNotes ? notes : notes.slice(0, 6);
  const activity = showAllActivity ? allActivity : allActivity.slice(0, 6);

  const startInlineNoteEdit = (note: NoteRecord) => {
    if (editingNoteId === note.id) {
      setEditingNoteId(null);
      return;
    }
    setEditingNoteId(note.id);
    setNoteTitleDraft(note.title);
    setNoteBodyDraft(note.body);
    setNoteScopeDraft(note.scope);
  };

  const saveInlineNote = (note: NoteRecord) => {
    const cleanTitle = noteTitleDraft.trim() || note.title || "Untitled note";
    const updated: NoteRecord = {
      ...note,
      title: cleanTitle,
      body: noteBodyDraft,
      scope: noteScopeDraft,
      updatedAt: new Date().toISOString(),
    };
    setDB((d) => ({
      ...d,
      notes: (d.notes ?? []).map((n) => (n.id === note.id ? updated : n)),
    }));
    setEditingNoteId(null);
    showUndoToast(`Updated "${cleanTitle}"`, () =>
      setDB((d) => ({
        ...d,
        notes: (d.notes ?? []).map((n) => (n.id === note.id ? note : n)),
      })),
    );
  };

  const duplicateNote = (note: NoteRecord) => {
    const nowIso = new Date().toISOString();
    const copy: NoteRecord = {
      ...note,
      id: uid(),
      title: `${note.title} (Copy)`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setDB((d) => ({
      ...d,
      notes: [copy, ...(d.notes ?? [])],
    }));
    showUndoToast(
      `Duplicated "${note.title}"`,
      () =>
        setDB((d) => ({
          ...d,
          notes: (d.notes ?? []).filter((n) => n.id !== copy.id),
        })),
      { variant: "success" },
    );
  };

  const removeNote = (id: string) => {
    const removed = notes.find((n) => n.id === id);
    if (!removed) return;
    setDB((d) => ({
      ...d,
      notes: (d.notes ?? []).filter((n) => n.id !== id),
    }));
    showUndoToast(`Deleted note "${removed.title}"`, () =>
      setDB((d) => ({
        ...d,
        notes: [removed, ...(d.notes ?? [])],
      })),
    );
  };

  return (
    <div className="space-y-4">
      {!embedded && (
        <PageHeader
          title="More Tools"
          subtitle="Quick studio utilities, directory, scratchpad notes, and activity log"
          action={
            <Btn
              type="button"
              variant="gold"
              onClick={() => openQuickAdd("note")}
            >
              <Plus className="h-4 w-4" />
              <span>Quick Note</span>
            </Btn>
          }
        />
      )}

      {/* Quick Studio Utilities — actionable 1-click tools with clear purpose */}
      <Glass>
        <div className="mb-3">
          <h2 className="font-display text-sm font-semibold tracking-[-0.02em] text-foreground">
            Quick Utilities
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Run common studio actions in one tap — scan receipts, log notes, export calendar, or back up data.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <button
            type="button"
            onClick={() => openQuickAdd("expense")}
            className="ios-tap flex min-h-[84px] flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-2/40 p-3 text-left transition-colors hover:border-primary/45 hover:bg-surface-2"
          >
            <Plus className="h-4 w-4 text-primary" />
            <span className="text-xs font-semibold text-foreground">Smart Add</span>
            <span className="text-[0.7rem] text-muted-foreground">Log expense, income, or task</span>
          </button>
          <button
            type="button"
            onClick={() => openScanner("Personal")}
            className="ios-tap flex min-h-[84px] flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-2/40 p-3 text-left transition-colors hover:border-primary/45 hover:bg-surface-2"
          >
            <ScanLine className="h-4 w-4 text-primary" />
            <span className="text-xs font-semibold text-foreground">Scan Receipt</span>
            <span className="text-[0.7rem] text-muted-foreground">Camera OCR to ledger</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="ios-tap flex min-h-[84px] flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-2/40 p-3 text-left transition-colors hover:border-primary/45 hover:bg-surface-2"
          >
            {resolvedTheme === "light" ? (
              <Moon className="h-4 w-4 text-primary" />
            ) : (
              <Sun className="h-4 w-4 text-primary" />
            )}
            <span className="text-xs font-semibold text-foreground">
              {resolvedTheme === "light" ? "Dark Mode" : "Light Mode"}
            </span>
            <span className="text-[0.7rem] text-muted-foreground">
              {theme === "system"
                ? `System (${resolvedTheme})`
                : `Currently ${theme} theme`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => openQuickAdd("reminder")}
            className="ios-tap flex min-h-[84px] flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-2/40 p-3 text-left transition-colors hover:border-primary/45 hover:bg-surface-2"
          >
            <Activity className="h-4 w-4 text-primary" />
            <span className="text-xs font-semibold text-foreground">Add Reminder</span>
            <span className="text-[0.7rem] text-muted-foreground">Bills, ODO, or client dates</span>
          </button>
          <button
            type="button"
            onClick={() => openQuickAdd("note")}
            className="ios-tap flex min-h-[84px] flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-2/40 p-3 text-left transition-colors hover:border-primary/45 hover:bg-surface-2"
          >
            <StickyNote className="h-4 w-4 text-primary" />
            <span className="text-xs font-semibold text-foreground">Scratchpad Note</span>
            <span className="text-[0.7rem] text-muted-foreground">Save briefs &amp; quick ideas</span>
          </button>
          <Link
            to="/settings"
            hash="cloud-sync"
            className="ios-tap flex min-h-[84px] flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-2/40 p-3 text-left transition-colors hover:border-primary/45 hover:bg-surface-2"
          >
            <Download className="h-4 w-4 text-primary" />
            <span className="text-xs font-semibold text-foreground">Cloud &amp; Backup</span>
            <span className="text-[0.7rem] text-muted-foreground">
              {getSupabaseSession()
                ? "Supabase sync & JSON"
                : isR2SyncEnabled()
                  ? "Cloudflare sync & JSON"
                  : "Cloud sync & JSON backup"}
            </span>
          </Link>
        </div>
      </Glass>

      {backupStatus.needsBackupNudge && !nudgeDismissed && (
        <Glass className="border-warning/35 bg-orange-tint">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <Database className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">
                  {backupStatus.lastBackupAt
                    ? `Last backup was ${backupStatus.daysSinceBackup} days ago`
                    : "No backup downloaded yet"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Export a JSON snapshot in Settings so your iPhone &amp; studio
                  data stays safe.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                to="/settings"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground"
              >
                <Download className="h-3.5 w-3.5" />
                Back up
              </Link>
              <button
                type="button"
                onClick={() => {
                  dismissBackupNudgeFor24h();
                  setNudgeDismissed(true);
                }}
                className="min-h-[40px] rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Later
              </button>
            </div>
          </div>
        </Glass>
      )}

      <Glass>
        <h2 className="mb-3 font-display text-base font-bold text-foreground">
          All Sections
        </h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {DIRECTORY_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="ios-tap flex min-h-[56px] items-center gap-3 rounded-xl border border-border/80 bg-muted/30 p-3 transition-colors hover:border-primary/45 hover:bg-muted/60"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-primary">
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {item.title}
                  </p>
                  <p className="truncate text-[0.7rem] text-muted-foreground">
                    {item.sub}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </Glass>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Glass className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <StickyNote className="h-4 w-4 text-primary" />
              <h2 className="font-display text-base font-bold text-foreground">
                Quick Notes
              </h2>
              <span className="font-num text-xs text-muted-foreground">
                · {notes.length}
              </span>
            </div>
            <Btn
              type="button"
              onClick={() => openQuickAdd("note")}
              className="min-h-[34px] px-3 py-1 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </Btn>
          </div>
          {notes.length === 0 ? (
            <EmptyState
              icon={StickyNote}
              title="No notes saved yet"
              description="Capture client brief snippets, Khmer copy ideas, or personal reminders in one tap."
            />
          ) : (
            <>
              <VirtualList
                items={visibleNotes}
                getKey={(note) => note.id}
                estimateItemHeight={78}
                virtualizeThreshold={24}
                maxContainerHeight={440}
                className="divide-y divide-border/60"
                renderItem={(note, idx) => (
                  <StaggerItem index={idx}>
                    <SwipeRow
                      onEdit={() => startInlineNoteEdit(note)}
                      onDuplicate={() => duplicateNote(note)}
                      onDelete={() => removeNote(note.id)}
                    >
                      <div className="py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => startInlineNoteEdit(note)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="truncate text-sm font-semibold text-foreground">
                              {note.title}
                            </p>
                            {note.body && editingNoteId !== note.id && (
                              <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                                {note.body}
                              </p>
                            )}
                            <p className="font-num mt-1 text-[0.68rem] text-muted-foreground">
                              {note.scope} ·{" "}
                              {shortDate(note.updatedAt.slice(0, 10))}
                            </p>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startInlineNoteEdit(note)}
                              aria-label={`Edit note ${note.title}`}
                              className="grid h-11 w-11 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground sm:h-9 sm:w-9"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeNote(note.id)}
                              aria-label={`Delete note ${note.title}`}
                              className="grid h-11 w-11 place-items-center rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:h-9 sm:w-9"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {editingNoteId === note.id && (
                          <div className="mt-2.5 space-y-2 rounded-xl border border-primary/30 bg-background/85 p-3 text-xs">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              <input
                                value={noteTitleDraft}
                                onChange={(e) =>
                                  setNoteTitleDraft(e.target.value)
                                }
                                placeholder="Note title"
                                className="field h-11 text-base sm:col-span-2 sm:h-8 sm:text-xs"
                              />
                              <select
                                value={noteScopeDraft}
                                onChange={(e) =>
                                  setNoteScopeDraft(
                                    e.target.value as NoteRecord["scope"],
                                  )
                                }
                                className="field h-11 text-base sm:h-8 sm:text-xs"
                              >
                                <option value="Personal">Personal</option>
                                <option value="Studio">Studio</option>
                                <option value="Work">Work</option>
                              </select>
                            </div>
                            <textarea
                              rows={2}
                              value={noteBodyDraft}
                              onChange={(e) => setNoteBodyDraft(e.target.value)}
                              placeholder="Note body…"
                              className="field min-h-[60px] text-base sm:text-xs"
                            />
                            <div className="flex justify-end gap-2">
                              <Btn
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="min-h-[44px] px-3 text-xs sm:min-h-[32px]"
                              >
                                Cancel
                              </Btn>
                              <Btn
                                type="button"
                                variant="gold"
                                onClick={() => saveInlineNote(note)}
                                className="min-h-[44px] px-3 text-xs sm:min-h-[32px]"
                              >
                                Save
                              </Btn>
                            </div>
                          </div>
                        )}
                      </div>
                    </SwipeRow>
                  </StaggerItem>
                )}
              />
              {notes.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllNotes((v) => !v)}
                  className="mt-2 inline-flex min-h-[44px] items-center text-xs font-medium text-primary hover:underline sm:min-h-[36px]"
                >
                  {showAllNotes
                    ? "Show recent 6"
                    : `Show all (${notes.length})`}
                </button>
              )}
            </>
          )}
        </Glass>

        <Glass className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary" />
              <h2 className="font-display text-base font-bold text-foreground">
                Recent Activity Log
              </h2>
            </div>
            {allActivity.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllActivity((v) => !v)}
                className="inline-flex min-h-[44px] items-center text-xs font-medium text-primary hover:underline sm:min-h-[36px]"
              >
                {showAllActivity ? "Recent 6" : `All (${allActivity.length})`}
              </button>
            )}
          </div>
          {activity.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="Activity log is ready"
              description="Every record created, edited, deleted, or backed up is tracked safely in IndexedDB."
            />
          ) : (
            <VirtualList
              items={activity}
              getKey={(entry) => entry.id}
              estimateItemHeight={54}
              virtualizeThreshold={24}
              maxContainerHeight={440}
              className="divide-y divide-border/60"
              renderItem={(entry, idx) => (
                <StaggerItem index={idx}>
                  <div className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {entry.summary}
                      </p>
                      <p className="font-num text-[0.68rem] text-muted-foreground">
                        {entry.action} · {entry.entity}
                      </p>
                    </div>
                    <span className="font-num shrink-0 text-[0.68rem] text-muted-foreground">
                      {shortDate(entry.timestamp.slice(0, 10))}
                    </span>
                  </div>
                </StaggerItem>
              )}
            />
          )}
        </Glass>
      </div>
    </div>
  );
}
