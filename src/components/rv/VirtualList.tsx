import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface VirtualWindowRange {
  startIndex: number;
  endIndex: number;
  offsetTop: number;
  totalHeight: number;
}

/**
 * Pure window calculation used by VirtualList (and unit tested).
 * Computes visible index slice and top transform offset for fixed/estimated rows.
 */
export function computeVirtualWindow(params: {
  itemCount: number;
  itemHeight: number;
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
}): VirtualWindowRange {
  const {
    itemCount,
    itemHeight,
    scrollTop,
    viewportHeight,
    overscan = 4,
  } = params;
  if (itemCount <= 0 || itemHeight <= 0) {
    return { startIndex: 0, endIndex: -1, offsetTop: 0, totalHeight: 0 };
  }
  const safeViewport = Math.max(itemHeight, viewportHeight);
  const safeScroll = Math.max(0, scrollTop);
  const visibleStart = Math.floor(safeScroll / itemHeight);
  const visibleEnd = Math.ceil((safeScroll + safeViewport) / itemHeight) - 1;
  const startIndex = Math.max(0, visibleStart - overscan);
  const endIndex = Math.min(itemCount - 1, visibleEnd + overscan);
  return {
    startIndex,
    endIndex,
    offsetTop: startIndex * itemHeight,
    totalHeight: itemCount * itemHeight,
  };
}

/**
 * Lightweight zero-dependency virtualised list.
 * Renders plain DOM below `virtualizeThreshold` (default 24 items) so short
 * lists retain full CSS/motion fluidity; seamlessly switches to windowed
 * rendering with GPU translate3d offset for large ledgers/directories.
 */
export function VirtualList<T>({
  items,
  getKey,
  renderItem,
  estimateItemHeight = 68,
  virtualizeThreshold = 24,
  maxContainerHeight = 560,
  overscan = 5,
  className,
  itemClassName,
  as = "ul",
  rawItems = false,
}: {
  items: readonly T[];
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  estimateItemHeight?: number;
  virtualizeThreshold?: number;
  maxContainerHeight?: number;
  overscan?: number;
  className?: string;
  itemClassName?: string;
  as?: "ul" | "div";
  rawItems?: boolean;
}) {
  const shouldVirtualize = items.length > virtualizeThreshold;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(() => {
    if (!shouldVirtualize) {
      setScrollTop(0);
    }
  }, [shouldVirtualize]);

  const containerHeight = Math.min(
    maxContainerHeight,
    Math.max(estimateItemHeight * 3, items.length * estimateItemHeight),
  );

  const range = useMemo(
    () =>
      computeVirtualWindow({
        itemCount: items.length,
        itemHeight: estimateItemHeight,
        scrollTop,
        viewportHeight: containerHeight,
        overscan,
      }),
    [items.length, estimateItemHeight, scrollTop, containerHeight, overscan],
  );

  if (!shouldVirtualize) {
    if (as === "div") {
      return (
        <div className={className}>
          {items.map((item, idx) =>
            rawItems ? (
              renderItem(item, idx)
            ) : (
              <div key={getKey(item, idx)} className={itemClassName}>
                {renderItem(item, idx)}
              </div>
            ),
          )}
        </div>
      );
    }
    return (
      <ul className={className}>
        {items.map((item, idx) =>
          rawItems ? (
            renderItem(item, idx)
          ) : (
            <li key={getKey(item, idx)} className={itemClassName}>
              {renderItem(item, idx)}
            </li>
          ),
        )}
      </ul>
    );
  }

  const visibleSlice =
    range.endIndex >= range.startIndex
      ? items.slice(range.startIndex, range.endIndex + 1)
      : [];

  return (
    <div
      ref={scrollerRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      style={{ maxHeight: containerHeight }}
      className="overflow-y-auto overscroll-contain pr-0.5"
    >
      <div
        style={{ height: range.totalHeight, position: "relative" }}
        className="w-full"
      >
        <div
          style={{
            transform: `translate3d(0, ${range.offsetTop}px, 0)`,
            willChange: "transform",
          }}
          className="w-full"
        >
          {as === "div" ? (
            <div className={className}>
              {visibleSlice.map((item, relIdx) => {
                const idx = range.startIndex + relIdx;
                return rawItems ? (
                  renderItem(item, idx)
                ) : (
                  <div key={getKey(item, idx)} className={itemClassName}>
                    {renderItem(item, idx)}
                  </div>
                );
              })}
            </div>
          ) : (
            <ul className={className}>
              {visibleSlice.map((item, relIdx) => {
                const idx = range.startIndex + relIdx;
                return rawItems ? (
                  renderItem(item, idx)
                ) : (
                  <li key={getKey(item, idx)} className={itemClassName}>
                    {renderItem(item, idx)}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
