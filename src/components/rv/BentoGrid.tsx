import { Check, LayoutGrid } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { SkeletonCard } from "@/components/rv/Skeletons";
import { useHoldTip } from "@/components/rv/ui";
import { autoArrange, recordChoice, type LearnedSpans } from "@/lib/bento-ai";
import { cn } from "@/lib/utils";

const LazyBentoEditGrid = lazy(() =>
  import("@/components/rv/BentoEditGrid").then((m) => ({
    default: m.BentoEditGrid,
  })),
);

export type BentoSpan = 4 | 5 | 6 | 7 | 8 | 12;

export interface LayoutItemConfig {
  id: string;
  span: BentoSpan;
  hidden?: boolean;
}

export interface BentoWidgetDef {
  id: string;
  title: string;
  defaultSpan: BentoSpan;
  render: () => ReactNode;
}

export interface CustomDashboardTab {
  id: string;
  label: string;
  widgetIds: string[];
}

export interface PackedBentoEntry {
  config: LayoutItemConfig;
  effectiveSpan: number;
  mdSpan: 1 | 2;
}

const LAYOUT_STORAGE_KEY = "rv-bento-layouts-v1";
const TABS_STORAGE_KEY = "rv-custom-tabs-v1";
const AUTOFILL_STORAGE_KEY = "rv-bento-autofill-v1";
const LEARNED_STORAGE_KEY = "rv-bento-learned-v1";

function readLearned(): LearnedSpans {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(
      window.localStorage.getItem(LEARNED_STORAGE_KEY) ?? "{}",
    ) as LearnedSpans;
  } catch {
    return {};
  }
}

function writeLearned(v: LearnedSpans) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LEARNED_STORAGE_KEY, JSON.stringify(v));
  } catch {
    /* storage full / private mode */
  }
}

export const SPAN_CLASS: Record<number, string> = {
  4: "lg:col-span-4",
  5: "lg:col-span-5",
  6: "lg:col-span-6",
  7: "lg:col-span-7",
  8: "lg:col-span-8",
  9: "lg:col-span-9",
  10: "lg:col-span-10",
  11: "lg:col-span-11",
  12: "lg:col-span-12",
};

/**
 * First-fit dense Bento packing into 12-column rows.
 * - Smaller cards later in the order flow up to fill earlier row gaps.
 * - When `autoFill` is true, any remaining columns in a row are filled
 *   automatically (preferring trailing items first so the earlier resized
 *   card keeps its chosen width while adjacent cards absorb the gap).
 */
export function packBentoItems(
  items: LayoutItemConfig[],
  autoFill = true,
): PackedBentoEntry[] {
  const rows: { used: number; entries: PackedBentoEntry[] }[] = [];

  for (const item of items) {
    const span = Math.max(4, Math.min(12, item.span));
    const targetRow = rows.find((r) => r.used + span <= 12);
    if (targetRow) {
      targetRow.entries.push({
        config: item,
        effectiveSpan: span,
        mdSpan: span >= 8 ? 2 : 1,
      });
      targetRow.used += span;
    } else {
      rows.push({
        used: span,
        entries: [
          {
            config: item,
            effectiveSpan: span,
            mdSpan: span >= 8 ? 2 : 1,
          },
        ],
      });
    }
  }

  if (autoFill) {
    for (const row of rows) {
      let gap = 12 - row.used;
      if (gap <= 0 || row.entries.length === 0) continue;
      if (row.entries.length === 1) {
        row.entries[0]!.effectiveSpan = 12;
        row.entries[0]!.mdSpan = 2;
        row.used = 12;
        continue;
      }
      for (let i = row.entries.length - 1; i >= 0 && gap > 0; i--) {
        const entry = row.entries[i]!;
        const room = 12 - entry.effectiveSpan;
        if (room <= 0) continue;
        const add = Math.min(gap, room);
        entry.effectiveSpan += add;
        gap -= add;
      }
      row.used = 12 - gap;
    }
  }

  const packed = rows.flatMap((r) => r.entries);
  let mdCol = 0;
  for (let i = 0; i < packed.length; i++) {
    const entry = packed[i]!;
    const next = packed[i + 1];
    if (entry.effectiveSpan >= 8) {
      entry.mdSpan = 2;
      mdCol = 0;
    } else if (mdCol === 0 && (!next || next.effectiveSpan >= 8)) {
      entry.mdSpan = 2;
      mdCol = 0;
    } else {
      entry.mdSpan = 1;
      mdCol = mdCol === 0 ? 1 : 0;
    }
  }

  return packed;
}

/**
 * Step-reorder a widget up (-1) or down (+1) among non-hidden items.
 */
export function moveBentoItem(
  items: LayoutItemConfig[],
  id: string,
  delta: -1 | 1,
): LayoutItemConfig[] {
  const idx = items.findIndex((x) => x.id === id);
  if (idx < 0) return items;
  let targetIdx = idx + delta;
  while (
    targetIdx >= 0 &&
    targetIdx < items.length &&
    items[targetIdx]?.hidden
  ) {
    targetIdx += delta;
  }
  if (targetIdx < 0 || targetIdx >= items.length) return items;
  const copy = [...items];
  const current = copy[idx]!;
  copy[idx] = copy[targetIdx]!;
  copy[targetIdx] = current;
  return copy;
}

function readLayouts(): Record<string, LayoutItemConfig[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, LayoutItemConfig[]>) : {};
  } catch {
    return {};
  }
}

function writeLayouts(all: Record<string, LayoutItemConfig[]>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* ignore storage quota errors */
  }
}

function readAutoFillMap(): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(AUTOFILL_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeAutoFillMap(all: Record<string, boolean>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUTOFILL_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* ignore storage quota errors */
  }
}

function mergeWithDefaults(
  saved: LayoutItemConfig[] | undefined,
  defaults: LayoutItemConfig[],
): LayoutItemConfig[] {
  if (!saved || saved.length === 0) return defaults.map((d) => ({ ...d }));
  const defMap = new Map(defaults.map((d) => [d.id, d]));
  const result: LayoutItemConfig[] = [];
  const seen = new Set<string>();
  for (const item of saved) {
    if (defMap.has(item.id)) {
      result.push({ ...defMap.get(item.id)!, ...item });
      seen.add(item.id);
    }
  }
  for (const def of defaults) {
    if (!seen.has(def.id)) {
      result.push({ ...def });
    }
  }
  return result;
}

export function usePageLayout(pageKey: string, defaults: LayoutItemConfig[]) {
  const defaultSig = defaults.map((d) => `${d.id}:${d.span}`).join(",");
  const [items, setItems] = useState<LayoutItemConfig[]>(() =>
    mergeWithDefaults(readLayouts()[pageKey], defaults),
  );
  const [autoFill, setAutoFillState] = useState<boolean>(
    () => readAutoFillMap()[pageKey] ?? true,
  );

  useEffect(() => {
    setItems(mergeWithDefaults(readLayouts()[pageKey], defaults));
    setAutoFillState(readAutoFillMap()[pageKey] ?? true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey, defaultSig]);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const commit = useCallback(
    (updater: (prev: LayoutItemConfig[]) => LayoutItemConfig[]) => {
      setItems((prev) => {
        const next = updater(prev);
        itemsRef.current = next;
        const all = readLayouts();
        all[pageKey] = next;
        writeLayouts(all);
        return next;
      });
    },
    [pageKey],
  );

  const setSpan = useCallback(
    (id: string, span: BentoSpan) => {
      writeLearned(recordChoice(readLearned(), id, span));
      commit((prev) => prev.map((x) => (x.id === id ? { ...x, span } : x)));
    },
    [commit],
  );

  /** Smart layout: re-split visible cards into gap-free rows. Returns fit %. */
  const smartLayout = useCallback(
    (titles: Map<string, string>) => {
      const visible = itemsRef.current.filter((x) => !x.hidden);
      const result = autoArrange(
        visible.map((x) => ({
          id: x.id,
          title: titles.get(x.id) ?? x.id,
          span: x.span,
        })),
        readLearned(),
      );
      const map = new Map(result.spans.map((r) => [r.id, r.span]));
      commit((prev) =>
        prev.map((x) => (map.has(x.id) ? { ...x, span: map.get(x.id)! } : x)),
      );
      return result.fit;
    },
    [commit],
  );

  const toggleHide = useCallback(
    (id: string) => {
      commit((prev) =>
        prev.map((x) => (x.id === id ? { ...x, hidden: !x.hidden } : x)),
      );
    },
    [commit],
  );

  const showWidget = useCallback(
    (id: string) => {
      commit((prev) => {
        if (prev.some((x) => x.id === id)) {
          return prev.map((x) => (x.id === id ? { ...x, hidden: false } : x));
        }
        const def = defaults.find((d) => d.id === id);
        return [...prev, { id, span: def?.span ?? 6, hidden: false }];
      });
    },
    [commit, defaults],
  );

  const reorder = useCallback(
    (activeId: string, overId: string) => {
      if (activeId === overId) return;
      commit((prev) => {
        const fromIdx = prev.findIndex((x) => x.id === activeId);
        const toIdx = prev.findIndex((x) => x.id === overId);
        if (fromIdx < 0 || toIdx < 0) return prev;
        const copy = [...prev];
        const [moved] = copy.splice(fromIdx, 1);
        if (!moved) return prev;
        copy.splice(toIdx, 0, moved);
        return copy;
      });
    },
    [commit],
  );

  const moveItem = useCallback(
    (id: string, delta: -1 | 1) => {
      commit((prev) => moveBentoItem(prev, id, delta));
    },
    [commit],
  );

  const setAutoFill = useCallback(
    (next: boolean) => {
      setAutoFillState(next);
      const map = readAutoFillMap();
      map[pageKey] = next;
      writeAutoFillMap(map);
    },
    [pageKey],
  );

  const pairWithNext = useCallback(
    (id: string) => {
      commit((prev) => {
        const idx = prev.findIndex((x) => x.id === id);
        if (idx < 0) return prev;
        let partnerIdx = -1;
        for (let i = idx + 1; i < prev.length; i++) {
          if (!prev[i]?.hidden) {
            partnerIdx = i;
            break;
          }
        }
        if (partnerIdx < 0) {
          for (let i = idx - 1; i >= 0; i--) {
            if (!prev[i]?.hidden) {
              partnerIdx = i;
              break;
            }
          }
        }
        if (partnerIdx < 0) return prev;
        return prev.map((x, i) =>
          i === idx || i === partnerIdx ? { ...x, span: 6 } : x,
        );
      });
    },
    [commit],
  );

  const resetLayout = useCallback(() => {
    const fresh = defaults.map((d) => ({ ...d }));
    setItems(fresh);
    setAutoFillState(true);
    const all = readLayouts();
    delete all[pageKey];
    writeLayouts(all);
    const af = readAutoFillMap();
    delete af[pageKey];
    writeAutoFillMap(af);
  }, [pageKey, defaults]);

  return {
    items,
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
  };
}

export function useDashboardTabs() {
  const [tabs, setTabs] = useState<CustomDashboardTab[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(TABS_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as CustomDashboardTab[]) : [];
    } catch {
      return [];
    }
  });

  const persist = (next: CustomDashboardTab[]) => {
    setTabs(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    }
  };

  const addTab = (label: string, widgetIds: string[]) => {
    const clean = label.trim() || `Board ${tabs.length + 1}`;
    const id =
      "tab-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const nextTab: CustomDashboardTab = {
      id,
      label: clean,
      widgetIds:
        widgetIds.length > 0 ? widgetIds : ["netProfit", "personalExpenses"],
    };
    persist([...tabs, nextTab]);
    return nextTab;
  };

  const removeTab = (id: string) => {
    persist(tabs.filter((t) => t.id !== id));
    if (typeof window !== "undefined") {
      const all = readLayouts();
      delete all[`overview:${id}`];
      writeLayouts(all);
    }
  };

  const updateTabWidgets = (id: string, widgetIds: string[]) => {
    persist(tabs.map((t) => (t.id === id ? { ...t, widgetIds } : t)));
  };

  return { tabs, addTab, removeTab, updateTabWidgets };
}

export function EditLayoutButton({
  editing,
  onToggle,
}: {
  editing: boolean;
  onToggle: () => void;
}) {
  const { handlers, bubble } = useHoldTip(
    editing ? "Finish rearranging cards" : "Rearrange & resize bento cards",
  );
  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        {...handlers}
        aria-pressed={editing}
        className={cn(
          "ios-tap inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
          editing
            ? "border-primary bg-primary text-primary-foreground shadow-xs"
            : "border-border bg-card text-muted-foreground hover:border-border hover:bg-surface-2 hover:text-foreground",
        )}
      >
        {editing ? (
          <>
            <Check className="h-3.5 w-3.5" />
            <span className="sm:hidden">Done</span>
            <span className="hidden sm:inline">Done editing</span>
          </>
        ) : (
          <>
            <LayoutGrid className="h-3.5 w-3.5" />
            <span className="sm:hidden">Edit</span>
            <span className="hidden sm:inline">Edit layout</span>
          </>
        )}
      </button>
      {bubble}
    </>
  );
}

export function EditableBentoGrid({
  pageKey,
  widgets,
  editing: controlledEditing,
  onToggleEditing,
  onDoneEditing,
  showToolbarToggle = true,
  className,
}: {
  pageKey: string;
  widgets: BentoWidgetDef[];
  editing?: boolean | undefined;
  onToggleEditing?: (() => void) | undefined;
  onDoneEditing?: (() => void) | undefined;
  showToolbarToggle?: boolean | undefined;
  className?: string | undefined;
}) {
  const reduced = useReducedMotion();
  const [internalEditing, setInternalEditing] = useState(false);
  const editing = controlledEditing ?? internalEditing;
  const toggleEdit = onToggleEditing ?? (() => setInternalEditing((v) => !v));
  const doneEdit =
    onDoneEditing ?? onToggleEditing ?? (() => setInternalEditing(false));
  const { handlers: arrangeTipHandlers, bubble: arrangeTipBubble } = useHoldTip(
    "Rearrange & resize bento cards",
  );

  const defaults = useMemo<LayoutItemConfig[]>(
    () => widgets.map((w) => ({ id: w.id, span: w.defaultSpan })),
    [widgets],
  );
  const {
    items,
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
  } = usePageLayout(pageKey, defaults);

  const widgetMap = useMemo(
    () => new Map(widgets.map((w) => [w.id, w])),
    [widgets],
  );

  const visibleItems = useMemo(
    () => items.filter((it) => !it.hidden && widgetMap.has(it.id)),
    [items, widgetMap],
  );
  const hiddenItems = useMemo(
    () => items.filter((it) => it.hidden && widgetMap.has(it.id)),
    [items, widgetMap],
  );

  const packedEntries = useMemo(
    () => packBentoItems(visibleItems, autoFill),
    [visibleItems, autoFill],
  );

  return (
    <div className={className}>
      {!editing && showToolbarToggle && (
        <div className="mb-2.5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={toggleEdit}
            aria-label="Rearrange bento cards"
            {...arrangeTipHandlers}
            className="ios-tap inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-accent-blue" />
            <span>Arrange</span>
          </button>
          {arrangeTipBubble}
        </div>
      )}

      {editing ? (
        <Suspense
          fallback={
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
              {packedEntries.map((entry) => (
                <div
                  key={entry.config.id}
                  className={cn(
                    "col-span-1",
                    entry.mdSpan === 2 && "md:col-span-2",
                    SPAN_CLASS[entry.effectiveSpan] ??
                      SPAN_CLASS[entry.config.span],
                  )}
                >
                  <SkeletonCard lines={4} />
                </div>
              ))}
            </div>
          }
        >
          <LazyBentoEditGrid
            widgets={widgets}
            widgetMap={widgetMap}
            visibleItems={visibleItems}
            hiddenItems={hiddenItems}
            autoFill={autoFill}
            setAutoFill={setAutoFill}
            setSpan={setSpan}
            smartLayout={smartLayout}
            pairWithNext={pairWithNext}
            toggleHide={toggleHide}
            showWidget={showWidget}
            reorder={reorder}
            moveItem={moveItem}
            resetLayout={resetLayout}
            doneEdit={doneEdit}
          />
        </Suspense>
      ) : (
        <div className="grid grid-cols-1 items-stretch gap-4 [grid-auto-flow:dense] md:grid-cols-2 lg:grid-cols-12">
          {packedEntries.map((entry) => {
            const def = widgetMap.get(entry.config.id);
            if (!def) return null;
            return (
              <m.div
                key={entry.config.id}
                layout={reduced ? false : "position"}
                transition={
                  reduced
                    ? { duration: 0.01 }
                    : { type: "spring", stiffness: 460, damping: 36 }
                }
                className={cn(
                  "group/bento col-span-1 flex h-full min-w-0 flex-col",
                  entry.mdSpan === 2 && "md:col-span-2",
                  SPAN_CLASS[entry.effectiveSpan] ??
                    SPAN_CLASS[entry.config.span],
                )}
              >
                <div className="flex flex-1 flex-col">{def.render()}</div>
              </m.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
