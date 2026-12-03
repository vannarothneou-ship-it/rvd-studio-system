import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FilePlus2,
  FileText,
  FolderCheck,
  Minus,
  Plus,
  RotateCcw,
  SkipForward,
} from "lucide-react";
import {
  adjustProjectRevisions,
  resolveProjectWorkflow,
  setWorkflowStepStatus,
  togglePayAfterCompletion,
  type ResolvedWorkflowStep,
} from "@/lib/project-workflow";
import {
  today,
  type DB,
  type DocumentType,
  type Project,
  type ProjectWorkflowState,
  type ProjectWorkflowStepKey,
} from "@/lib/store";
import { Modal } from "@/components/rv/ui";
import { cn } from "@/lib/utils";

export function ProjectWorkflowPipeline({
  project,
  db,
  onChangeWorkflow,
  onNavigateDoc,
  onCreateDoc,
  compact = false,
}: {
  project: Project;
  db: Pick<DB, "invoices" | "payments" | "settings">;
  onChangeWorkflow: (
    nextWorkflow: ProjectWorkflowState,
    message?: string,
  ) => void;
  onNavigateDoc?: ((docId: string) => void) | undefined;
  onCreateDoc?: ((kind: DocumentType) => void) | undefined;
  compact?: boolean | undefined;
}) {
  const [expanded, setExpanded] = useState(!compact);
  const [fileLinkDraft, setFileLinkDraft] = useState(
    project.workflow?.deliveredFileLink ?? "",
  );
  const resolved = resolveProjectWorkflow(project, db);

  const patchWorkflow = (next: ProjectWorkflowState, msg?: string) => {
    onChangeWorkflow(next, msg);
  };

  const renderStepNode = (step: ResolvedWorkflowStep) => {
    const isCompleted = step.status === "completed";
    const isActive = step.status === "active";
    const isSkipped = step.status === "skipped";

    return (
      <div
        key={step.key}
        className={cn(
          "flex flex-col justify-between gap-2 rounded-xl border p-3 transition-colors",
          isCompleted && "border-positive/35 bg-positive/8",
          isActive && "border-primary/50 bg-primary/10",
          isSkipped && "border-dashed border-border bg-muted/35 opacity-80",
          step.status === "pending" && "border-border bg-card/70",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <span
              className={cn(
                "font-num mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md text-[0.7rem] font-bold",
                isCompleted && "bg-positive text-primary-foreground",
                isActive && "bg-primary text-primary-foreground",
                isSkipped && "bg-muted text-muted-foreground",
                step.status === "pending" &&
                  "bg-secondary text-muted-foreground",
              )}
            >
              {isCompleted ? (
                <Check className="h-3.5 w-3.5" />
              ) : isSkipped ? (
                <SkipForward className="h-3.5 w-3.5" />
              ) : (
                String(step.order).padStart(2, "0")
              )}
            </span>
            <div className="min-w-0">
              <p
                className={cn(
                  "text-xs font-semibold leading-snug",
                  isSkipped
                    ? "text-muted-foreground line-through"
                    : "text-foreground",
                )}
              >
                {step.label}
              </p>
              <p className="mt-0.5 text-[0.7rem] text-muted-foreground">
                {step.autoReason}
              </p>
            </div>
          </div>

          <span
            className={cn(
              "font-num shrink-0 rounded-md border px-1.5 py-0.5 text-[0.65rem] font-semibold",
              isCompleted && "border-positive/30 bg-positive/15 text-positive",
              isActive && "border-primary/40 bg-primary/15 text-primary",
              isSkipped && "border-border bg-muted text-muted-foreground",
              step.status === "pending" &&
                "border-border bg-secondary text-muted-foreground",
            )}
          >
            {isCompleted
              ? "Done"
              : isSkipped
                ? "Optional / Skipped"
                : isActive
                  ? "In Progress"
                  : "Pending"}
          </span>
        </div>

        {/* Step-specific interactive controls */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {step.key === "design-iterations" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center rounded-lg border border-border bg-background/80 p-0.5">
                <button
                  type="button"
                  aria-label="Decrease revision count"
                  onClick={() =>
                    patchWorkflow(
                      adjustProjectRevisions(project.workflow, -1),
                      "Revision count updated",
                    )
                  }
                  className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="font-num px-2 text-xs font-bold text-foreground">
                  {resolved.revisionCount}/{resolved.maxIncludedRevisions}
                </span>
                <button
                  type="button"
                  aria-label="Increase revision count"
                  onClick={() =>
                    patchWorkflow(
                      adjustProjectRevisions(project.workflow, 1),
                      "Revision round added",
                    )
                  }
                  className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
              {resolved.extraRevisions > 0 && (
                <span className="font-num inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/15 px-2 py-0.5 text-[0.68rem] font-semibold text-warning">
                  <AlertTriangle className="h-3 w-3" />+
                  {resolved.extraRevisions} Extra Revision
                </span>
              )}
            </div>
          )}

          {step.key === "deliver-file" && (
            <div className="flex w-full flex-col gap-1.5">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={fileLinkDraft}
                  onChange={(e) => setFileLinkDraft(e.target.value)}
                  placeholder="Final Drive/Dropbox link or folder…"
                  className="field h-8 flex-1 text-base sm:text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    patchWorkflow(
                      {
                        ...setWorkflowStepStatus(
                          project.workflow,
                          "deliver-file",
                          "completed",
                        ),
                        deliveredFileLink: fileLinkDraft.trim(),
                        deliveredFileDate:
                          project.workflow?.deliveredFileDate || today(),
                      },
                      "Final files marked delivered",
                    )
                  }
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-positive px-2.5 text-[0.7rem] font-semibold text-primary-foreground"
                >
                  <FolderCheck className="h-3 w-3" />
                  Mark Sent
                </button>
              </div>
            </div>
          )}

          {step.linkedDoc &&
            (onNavigateDoc ? (
              <button
                type="button"
                onClick={() => onNavigateDoc(step.linkedDoc!.id)}
                className="font-num inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-secondary px-2 text-[0.7rem] font-medium text-foreground hover:border-primary"
              >
                <FileText className="h-3 w-3 text-primary" />
                {step.linkedDoc.no}
              </button>
            ) : (
              <Link
                to="/invoices/$id"
                params={{ id: step.linkedDoc.id }}
                className="font-num inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-secondary px-2 text-[0.7rem] font-medium text-foreground hover:border-primary"
              >
                <FileText className="h-3 w-3 text-primary" />
                {step.linkedDoc.no}
              </Link>
            ))}

          {step.linkedDocKind &&
            !step.linkedDoc &&
            onCreateDoc &&
            !isSkipped && (
              <button
                type="button"
                onClick={() => onCreateDoc(step.linkedDocKind!)}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-primary/35 bg-primary/10 px-2 text-[0.7rem] font-medium text-primary hover:bg-primary/20"
              >
                <FilePlus2 className="h-3 w-3" />
                Create {step.linkedDocKind}
              </button>
            )}

          {step.optional && (
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  patchWorkflow(
                    setWorkflowStepStatus(
                      project.workflow,
                      step.key,
                      isSkipped ? null : "skipped",
                    ),
                    isSkipped
                      ? `${step.shortLabel} restored`
                      : `${step.shortLabel} marked Optional / Skipped`,
                  )
                }
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[0.68rem] font-medium transition-colors",
                  isSkipped
                    ? "border-primary/40 bg-primary/12 text-primary"
                    : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                )}
              >
                <SkipForward className="h-3 w-3" />
                {isSkipped ? "Restore" : "Skip"}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchWorkflow(
                    setWorkflowStepStatus(
                      project.workflow,
                      step.key,
                      isCompleted ? null : "completed",
                    ),
                    isCompleted
                      ? `${step.shortLabel} reset to auto`
                      : `${step.shortLabel} completed`,
                  )
                }
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[0.68rem] font-medium transition-colors",
                  isCompleted && step.overridden
                    ? "border-positive/40 bg-positive/15 text-positive"
                    : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                )}
              >
                <CheckCircle2 className="h-3 w-3" />
                {isCompleted ? "Done" : "Complete"}
              </button>
            </div>
          )}

          {!step.optional && step.key !== "deliver-file" && (
            <div className="ml-auto flex items-center gap-1">
              {step.overridden && (
                <button
                  type="button"
                  title="Reset to auto-detected state"
                  onClick={() =>
                    patchWorkflow(
                      setWorkflowStepStatus(project.workflow, step.key, null),
                      `${step.shortLabel} synced automatically`,
                    )
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-secondary px-1.5 text-[0.68rem] text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  patchWorkflow(
                    setWorkflowStepStatus(
                      project.workflow,
                      step.key as ProjectWorkflowStepKey,
                      isCompleted ? "pending" : "completed",
                    ),
                    isCompleted
                      ? `${step.shortLabel} reopened`
                      : `${step.shortLabel} completed`,
                  )
                }
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[0.68rem] font-medium transition-colors",
                  isCompleted
                    ? "border-positive/35 bg-positive/12 text-positive hover:bg-positive/20"
                    : "border-border bg-secondary text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                <Check className="h-3 w-3" />
                {isCompleted ? "Completed" : "Mark done"}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-border bg-muted/40 p-3.5">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="label-mono">Freelance Project Workflow</span>
            <span className="font-num rounded-md border border-border bg-background px-2 py-0.5 text-[0.7rem] font-semibold text-foreground">
              {resolved.completedCount}/{resolved.activeTotalCount} steps ·{" "}
              {resolved.progressPct}%
            </span>
            <span
              className={cn(
                "font-num rounded-md border px-2 py-0.5 text-[0.7rem] font-semibold",
                resolved.extraRevisions > 0
                  ? "border-warning/40 bg-warning/15 text-warning"
                  : "border-border bg-background text-muted-foreground",
              )}
            >
              Rev {resolved.revisionLabel}
            </span>
            <span
              className={cn(
                "font-num rounded-md border px-2 py-0.5 text-[0.7rem] font-semibold",
                resolved.paymentSummaryLabel === "Paid"
                  ? "border-positive/35 bg-positive/15 text-positive"
                  : resolved.payAfterCompletion
                    ? "border-primary/40 bg-primary/12 text-primary"
                    : "border-border bg-background text-muted-foreground",
              )}
            >
              {resolved.paymentSummaryLabel}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border/60">
            <div
              className="h-full rounded-full bg-positive transition-[width] duration-300"
              style={{ width: `${resolved.progressPct}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-[var(--primary)]"
              checked={resolved.payAfterCompletion}
              onChange={(e) =>
                patchWorkflow(
                  togglePayAfterCompletion(project.workflow, e.target.checked),
                  e.target.checked
                    ? "Pay After Completion enabled (delivery unblocked)"
                    : "Standard deposit/payment flow enabled",
                )
              }
            />
            <span>Pay After Completion</span>
          </label>

          {compact && (
            <button
              type="button"
              onClick={() => setExpanded((x) => !x)}
              className="inline-flex h-8 items-center gap-1 rounded-xl border border-border bg-secondary px-2.5 text-xs font-medium text-foreground hover:bg-accent"
            >
              <Clock className="h-3.5 w-3.5 text-primary" />
              {compact || !expanded
                ? `Step ${resolved.currentStep.order}: ${resolved.currentStep.shortLabel}`
                : "Collapse 11 steps"}
            </button>
          )}
        </div>
      </div>

      {/* Horizontal compact step track preview */}
      <div className="no-scrollbar mt-3 flex items-center gap-1 overflow-x-auto pb-1">
        {resolved.steps.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setExpanded(true)}
            title={`${s.order}. ${s.label} — ${s.autoReason}`}
            className={cn(
              "font-num inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[0.68rem] font-medium transition-colors",
              s.status === "completed" &&
                "border-positive/35 bg-positive/12 text-positive",
              s.status === "active" &&
                "border-primary/50 bg-primary/15 text-primary",
              s.status === "skipped" &&
                "border-dashed border-border bg-muted/40 text-muted-foreground line-through",
              s.status === "pending" &&
                "border-border bg-card/60 text-muted-foreground hover:text-foreground",
            )}
          >
            <span>{s.order}.</span>
            <span>{s.shortLabel}</span>
          </button>
        ))}
      </div>

      {compact ? (
        // In the document editor the 11 step cards open in a dialog so they
        // never push the paper off the screen.
        <Modal
          open={expanded}
          onClose={() => setExpanded(false)}
          title="Project workflow"
          wide
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {resolved.steps.map(renderStepNode)}
          </div>
        </Modal>
      ) : (
        expanded && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {resolved.steps.map(renderStepNode)}
          </div>
        )
      )}
    </div>
  );
}
