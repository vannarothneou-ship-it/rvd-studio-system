import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Columns2,
  Eye,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Plus,
  RotateCcw,
  Sparkles,
  Wand2,
} from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  SPAN_CLASS,
  packBentoItems,
  type BentoSpan,
  type BentoWidgetDef,
  type LayoutItemConfig,
} from "@/components/rv/BentoGrid";
import { cn } from "@/lib/utils";

const SPAN_CHOICES: { span: BentoSpan; label: string }[] = [
  { span: 4, label: "1/3" },
  { span: 6, label: "1/2" },
  { span: 8, label: "2/3" },
  { span: 12, label: "Full" },
];

export interface BentoEditGridProps {
  widgets: BentoWidgetDef[];
  widgetMap: Map<string, BentoWidgetDef>;
  visibleItems: LayoutItemConfig[];
  hiddenItems: LayoutItemConfig[];
  autoFill: boolean;
  setAutoFill: (next: boolean) => void;
  setSpan: (id: string, span: BentoSpan) => void;
  smartLayout: (titles: Map<string, string>) => number;
  pairWithNext: (id: string) => void;
  toggleHide: (id: string) => void;
  showWidget: (id: string) => void;
  reorder: (activeId: string, overId: string) => void;
  moveItem: (id: string, delta: -1 | 1) => void;
  resetLayout: () => void;
  doneEdit: () => void;
}

export function BentoEditGrid({
  widgets,
  widgetMap,
  visibleItems,
  hiddenItems,
  autoFill,
  setAutoFill,
  setSpan,
  smartLayout,
  pairWithNext,
  toggleHide,
  showWidget,
  reorder,
  moveItem,
  resetLayout,
  doneEdit,
}: BentoEditGridProps) {
  const reduced = useReducedMotion();
  const gridRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [resizingState, setResizingState] = useState<{
    id: string;
    span: BentoSpan;
  } | null>(null);
  const lastSwapRef = useRef<{ time: number; targetId: string }>({
    time: 0,
    targetId: "",
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 140, tolerance: 8 },
    }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    setActiveId(id);
    setOverId(id);
    lastSwapRef.current = { time: Date.now(), targetId: id };
  };

  const handleDragOver = (event: DragOverEvent) => {
    if (!event.over || !activeId) return;
    const nextOver = String(event.over.id);
    if (nextOver === activeId) return;
    const now = Date.now();
    if (
      nextOver !== lastSwapRef.current.targetId &&
      now - lastSwapRef.current.time < 180
    ) {
      return;
    }
    if (nextOver === overId) return;
    lastSwapRef.current = { time: now, targetId: nextOver };
    setOverId(nextOver);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const src = String(event.active.id);
    const eventOver = event.over ? String(event.over.id) : null;
    const dst = eventOver && eventOver !== src ? eventOver : overId;
    setActiveId(null);
    setOverId(null);
    if (dst && src !== dst) {
      reorder(src, dst);
    }
  };

  const handleDragCancel = () => {
    setActiveId(null);
    setOverId(null);
  };

  const packedEntries = useMemo(() => {
    let working = resizingState
      ? visibleItems.map((x) =>
          x.id === resizingState.id ? { ...x, span: resizingState.span } : x,
        )
      : visibleItems;
    if (activeId && overId && activeId !== overId) {
      const fromIdx = working.findIndex((x) => x.id === activeId);
      const toIdx = working.findIndex((x) => x.id === overId);
      if (fromIdx >= 0 && toIdx >= 0) {
        working = [...working];
        const [moved] = working.splice(fromIdx, 1);
        if (moved) {
          working.splice(toIdx, 0, moved);
        }
      }
    }
    return packBentoItems(working, autoFill);
  }, [visibleItems, activeId, overId, autoFill, resizingState]);

  const activeWidget = activeId ? widgetMap.get(activeId) : undefined;
  const activePacked = activeId
    ? packedEntries.find((e) => e.config.id === activeId)
    : undefined;

  return (
    <>
      <div
        data-no-swipe
        className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/40 bg-card px-3.5 py-3 rise sm:gap-3 sm:px-4"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
            <LayoutGrid className="h-3.5 w-3.5" />
            Layout editor
          </span>
          <span className="text-muted-foreground sm:hidden">
            Hold drag handle or tap ↑/↓ to reorder
          </span>
          <span className="hidden text-muted-foreground sm:inline">
            Hold handle to lift &amp; reorder · Resize width · Pair ½+½
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hiddenItems.map((h) => {
            const def = widgetMap.get(h.id);
            if (!def) return null;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => showWidget(h.id)}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"
              >
                <Plus className="h-3 w-3" />
                <Eye className="h-3 w-3" />
                {def.title}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              const fit = smartLayout(
                new Map(widgets.map((w) => [w.id, w.title])),
              );
              toast.success(`Smart layout applied · ${fit}% fit`, {
                description: "No empty gaps. Resize a card to teach it.",
              });
            }}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-primary bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
            title="Arrange every card into gap-free rows, using your past resizes"
          >
            <Wand2 className="h-3 w-3" />
            Smart layout
          </button>
          <button
            type="button"
            onClick={() => setAutoFill(!autoFill)}
            className={cn(
              "inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-3 py-1 text-xs font-medium transition-colors",
              autoFill
                ? "border-primary/50 bg-primary/15 text-primary"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
            title="Automatically expand rows and pack smaller cards to eliminate empty bento gaps"
          >
            <Sparkles className="h-3 w-3" />
            Auto-fill: {autoFill ? "On" : "Off"}
          </button>
          <button
            type="button"
            onClick={resetLayout}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-card px-3.5 py-1 text-xs text-muted-foreground hover:bg-surface-2 hover:text-foreground"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
          <button
            type="button"
            onClick={doneEdit}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary px-4 py-1 text-xs font-medium text-primary-foreground hover:bg-[var(--primary-hover,var(--primary))]"
          >
            <Check className="h-3 w-3" />
            Done
          </button>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={
          ((args) => {
            const hit = pointerWithin(args);
            return hit.length > 0 ? hit : closestCenter(args);
          }) as CollisionDetection
        }
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div
          ref={gridRef}
          className="grid grid-cols-1 items-stretch gap-4 [grid-auto-flow:dense] md:grid-cols-2 lg:grid-cols-12"
        >
          {packedEntries.map((entry, idx) => {
            const def = widgetMap.get(entry.config.id);
            if (!def) return null;
            const isPreviewSlot = activeId === entry.config.id;
            return (
              <BentoSlot
                key={entry.config.id}
                config={entry.config}
                effectiveSpan={entry.effectiveSpan}
                mdSpan={entry.mdSpan}
                title={def.title}
                isDragging={Boolean(activeId)}
                isPreviewSlot={isPreviewSlot}
                isResizing={resizingState?.id === entry.config.id}
                canPair={visibleItems.length > 1 && entry.effectiveSpan >= 8}
                canMoveUp={idx > 0}
                canMoveDown={idx < packedEntries.length - 1}
                reduced={Boolean(reduced)}
                gridRef={gridRef}
                onSpan={(span) => setSpan(entry.config.id, span)}
                onResizePreview={(span) =>
                  setResizingState({ id: entry.config.id, span })
                }
                onResizeCommit={(span) => {
                  setResizingState(null);
                  setSpan(entry.config.id, span);
                }}
                onPair={() => pairWithNext(entry.config.id)}
                onMoveUp={() => moveItem(entry.config.id, -1)}
                onMoveDown={() => moveItem(entry.config.id, 1)}
                onHide={() => toggleHide(entry.config.id)}
              >
                {def.render()}
              </BentoSlot>
            );
          })}
        </div>

        <DragOverlay dropAnimation={null}>
          {activeWidget && activePacked ? (
            <m.div
              initial={reduced ? false : { scale: 1, opacity: 0.92 }}
              animate={reduced ? { opacity: 1 } : { scale: 1.025, opacity: 1 }}
              transition={{ duration: 0.14 }}
              className="pointer-events-none w-72 rounded-3xl border-2 border-primary bg-popover p-4 text-popover-foreground shadow-[0_24px_48px_-12px_oklch(0_0_0/65%)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-primary">
                  <GripVertical className="h-4 w-4" />
                  {activeWidget.title}
                </span>
                <span className="font-num rounded-md bg-primary/15 px-2 py-0.5 text-[0.65rem] text-primary">
                  {activePacked.effectiveSpan}/12
                </span>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Lifted — release to place in grid
              </p>
            </m.div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </>
  );
}

function snapSpanFromCols(cols: number): BentoSpan {
  if (cols <= 4.8) return 4;
  if (cols <= 7.1) return 6;
  if (cols <= 9.8) return 8;
  return 12;
}

function spanLabel(span: number): string {
  if (span <= 4) return "1/3";
  if (span <= 6) return "1/2";
  if (span <= 8) return "2/3";
  return "Full";
}

function BentoSlot({
  config,
  effectiveSpan,
  mdSpan,
  title,
  isDragging,
  isPreviewSlot,
  isResizing,
  canPair,
  canMoveUp,
  canMoveDown,
  reduced,
  gridRef,
  onSpan,
  onResizePreview,
  onResizeCommit,
  onPair,
  onMoveUp,
  onMoveDown,
  onHide,
  children,
}: {
  config: LayoutItemConfig;
  effectiveSpan: number;
  mdSpan: 1 | 2;
  title: string;
  isDragging: boolean;
  isPreviewSlot: boolean;
  isResizing: boolean;
  canPair: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  reduced: boolean;
  gridRef: React.RefObject<HTMLDivElement | null>;
  onSpan: (s: BentoSpan) => void;
  onResizePreview: (s: BentoSpan) => void;
  onResizeCommit: (s: BentoSpan) => void;
  onPair: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onHide: () => void;
  children: ReactNode;
}) {
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: config.id,
  });
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    setActivatorNodeRef,
  } = useDraggable({
    id: config.id,
  });

  const slotRef = useRef<HTMLDivElement | null>(null);
  const setRefs = (el: HTMLDivElement | null) => {
    slotRef.current = el;
    setDropRef(el);
    setDragRef(el);
  };

  const startEdgeResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const gridEl = gridRef.current;
    const cardEl = slotRef.current;
    if (!gridEl || !cardEl) return;
    const gridRect = gridEl.getBoundingClientRect();
    const startX = e.clientX;
    const startWidth = cardEl.getBoundingClientRect().width;
    const colWidth = Math.max(40, gridRect.width / 12);
    let latestSpan: BentoSpan = config.span;

    const onMove = (mv: PointerEvent) => {
      const targetWidth = Math.max(
        colWidth * 3.5,
        startWidth + (mv.clientX - startX),
      );
      const approxCols = targetWidth / colWidth;
      const snapped = snapSpanFromCols(approxCols);
      if (snapped !== latestSpan) {
        latestSpan = snapped;
        onResizePreview(snapped);
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      onResizeCommit(latestSpan);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const autoExpanded = effectiveSpan !== config.span;

  return (
    <m.div
      ref={setRefs}
      layout={reduced || isDragging ? false : "position"}
      transition={
        reduced
          ? { duration: 0.01 }
          : { type: "spring", stiffness: 460, damping: 36 }
      }
      className={cn(
        "group/bento relative col-span-1 flex h-full min-w-0 flex-col rounded-3xl border border-dashed border-primary/45 p-1.5 transition-[opacity,border-color] duration-200",
        mdSpan === 2 && "md:col-span-2",
        SPAN_CLASS[effectiveSpan] ?? SPAN_CLASS[config.span],
        isOver && !isPreviewSlot && "border-primary ring-2 ring-primary/60",
        isResizing && "border-primary ring-2 ring-primary/80",
        isPreviewSlot &&
          "min-h-40 border-2 border-dashed border-primary bg-primary/10 p-2 ring-2 ring-primary/30",
      )}
    >
      {isPreviewSlot ? (
        <div className="relative flex h-full min-h-36 flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl p-4 text-center">
          <div className="pointer-events-none absolute inset-0 opacity-20">
            {children}
          </div>
          <div className="relative z-10 flex flex-col items-center rounded-xl border border-primary/50 bg-background/90 px-4 py-3 shadow-lg">
            <span className="font-num rounded-md bg-primary/20 px-3 py-1 text-xs font-semibold text-primary">
              Drop preview · {title}
            </span>
            <span className="mt-1.5 text-xs tabular-nums text-muted-foreground">
              Release to place here ({effectiveSpan}/12 cols)
            </span>
          </div>
        </div>
      ) : (
        <>
          <div
            data-no-swipe
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/95 px-2.5 py-1.5 sm:px-3"
          >
            <div className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-foreground">
              <button
                ref={setActivatorNodeRef}
                type="button"
                {...listeners}
                {...attributes}
                aria-label={`Drag to reorder ${title}`}
                title="Hold and drag to reorder card"
                className="grid h-9 w-9 shrink-0 cursor-grab touch-none select-none place-items-center rounded-lg bg-primary/10 text-primary transition-transform hover:bg-primary/20 active:scale-95 active:cursor-grabbing"
              >
                <GripVertical className="h-4 w-4" />
              </button>
              <span className="truncate">{title}</span>
              {autoExpanded && (
                <span className="font-num hidden shrink-0 rounded-md bg-primary/15 px-1.5 py-0.5 text-[0.6rem] text-primary md:inline-flex">
                  fill {effectiveSpan}/12
                </span>
              )}
            </div>
            <div
              className="flex shrink-0 flex-wrap items-center gap-1"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="mr-0.5 flex items-center gap-0.5 rounded-lg border border-border/80 bg-muted/60 p-0.5">
                <button
                  type="button"
                  disabled={!canMoveUp}
                  onClick={onMoveUp}
                  aria-label={`Move ${title} up`}
                  title="Move card earlier"
                  className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:opacity-30"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={!canMoveDown}
                  onClick={onMoveDown}
                  aria-label={`Move ${title} down`}
                  title="Move card later"
                  className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:opacity-30"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
              </div>
              {canPair && (
                <button
                  type="button"
                  onClick={onPair}
                  title="Combine 2 cards side by side (½ + ½)"
                  className="font-num mr-0.5 hidden min-h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-primary/40 bg-primary/10 px-2 py-0.5 text-[0.65rem] font-medium text-primary hover:bg-primary/20 md:inline-flex"
                >
                  <Columns2 className="h-3 w-3" />
                  Pair ½+½
                </button>
              )}
              <div className="hidden items-center gap-1 md:flex">
                {SPAN_CHOICES.map((c) => {
                  const active =
                    config.span === c.span ||
                    (c.span === 6 && (config.span === 5 || config.span === 7));
                  return (
                    <button
                      key={c.span}
                      type="button"
                      onClick={() => onSpan(c.span)}
                      title={`Resize target to ${c.label}`}
                      className={cn(
                        "font-num min-h-[30px] shrink-0 whitespace-nowrap rounded-lg px-2 py-0.5 text-[0.65rem] transition-colors",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={onHide}
                aria-label={`Hide ${title}`}
                title={`Hide ${title}`}
                className="ml-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
              >
                <EyeOff className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="pointer-events-none flex flex-1 flex-col opacity-90">
            {children}
          </div>
          <button
            type="button"
            onPointerDown={startEdgeResize}
            aria-label={`Drag edge to resize ${title}`}
            title="Drag right edge to resize bento card"
            className="group/edge absolute inset-y-4 -right-1.5 z-20 hidden w-4 cursor-ew-resize items-center justify-center rounded-full lg:flex"
          >
            <span className="h-12 w-1.5 rounded-full bg-primary/45 transition-all group-hover/edge:h-16 group-hover/edge:bg-primary" />
          </button>
          {isResizing && (
            <div className="font-num pointer-events-none absolute right-4 top-12 z-30 rounded-lg border border-primary bg-background/95 px-2.5 py-1 text-[0.7rem] font-semibold text-primary shadow-xl">
              Width: {spanLabel(effectiveSpan)} ({effectiveSpan}/12)
            </div>
          )}
        </>
      )}
    </m.div>
  );
}
