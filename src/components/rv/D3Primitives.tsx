import * as d3 from "d3";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export function useChartWidth(
  ref: React.RefObject<HTMLDivElement | null>,
  fallback = 340,
): number {
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 40) setWidth(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);

  return width;
}

export function SvgTimeSlotTick({
  x,
  y,
  label,
}: {
  x: number;
  y: number;
  label: string;
}) {
  if (
    label === "Morning" ||
    label === "Midday" ||
    label === "Afternoon" ||
    label === "Evening"
  ) {
    return (
      <g
        transform={`translate(${x}, ${y + 10})`}
        stroke="var(--muted-foreground)"
        fill="none"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <title>{label}</title>
        {label === "Morning" && (
          <>
            <path d="M-5 2a5 5 0 0 1 10 0" />
            <path d="M-7 2h14" />
            <path d="M0-5v2" />
            <path d="m-5-2 1.2 1.2" />
            <path d="m5-2-1.2 1.2" />
          </>
        )}
        {label === "Midday" && (
          <>
            <circle cx="0" cy="0" r="3" />
            <path d="M0-6v1.5M0 4.5V6M-6 0h1.5M4.5 0H6M-4.2-4.2l1 1M3.2 3.2l1 1M4.2-4.2l-1 1M-3.2 3.2l-1 1" />
          </>
        )}
        {label === "Afternoon" && (
          <>
            <path d="M-5 1a5 5 0 0 1 10 0" />
            <path d="M-7 1h14" />
            <path d="M-4 4h8" />
          </>
        )}
        {label === "Evening" && (
          <path d="M2.5-4.5a4.8 4.8 0 1 0 3.2 8.2A4.2 4.2 0 0 1 2.5-4.5Z" />
        )}
      </g>
    );
  }

  return (
    <text
      x={x}
      y={y + 12}
      textAnchor="middle"
      fill="var(--muted-foreground)"
      fontSize={10.5}
    >
      {label}
    </text>
  );
}

function useOutsideDismiss(
  containerRef: React.RefObject<HTMLDivElement | null>,
  active: boolean,
  onDismiss: () => void,
) {
  useEffect(() => {
    if (!active) return;
    const handlePointer = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (
        containerRef.current &&
        target &&
        !containerRef.current.contains(target)
      ) {
        onDismiss();
      }
    };
    document.addEventListener("pointerdown", handlePointer);
    return () => document.removeEventListener("pointerdown", handlePointer);
  }, [containerRef, active, onDismiss]);
}

function computeTickIndices(length: number, maxLabels = 7): Set<number> {
  const out = new Set<number>();
  if (length <= 0) return out;
  if (length <= maxLabels) {
    for (let i = 0; i < length; i++) out.add(i);
    return out;
  }
  out.add(0);
  out.add(length - 1);
  const step = Math.ceil((length - 1) / (maxLabels - 1));
  for (let i = step; i < length - 1; i += step) {
    if (length - 1 - i >= Math.floor(step / 2)) out.add(i);
  }
  return out;
}

export interface D3SeriesDatum {
  label: string;
  primary: number;
  secondary?: number | undefined;
  primaryColor?: string | undefined;
  secondaryColor?: string | undefined;
  primaryOpacity?: number | undefined;
}

export function D3SeriesChart<T>({
  rows,
  mapRow,
  mode,
  height = 224,
  gradientId = "rv-d3-series",
  primaryColor = "var(--primary)",
  secondaryColor = "var(--muted-foreground)",
  showSecondary = false,
  showZeroLine = false,
  referenceY,
  yAxisWidth = 46,
  formatY,
  renderTooltip,
  maxBarWidth = 34,
}: {
  rows: readonly T[];
  mapRow: (row: T, index: number) => D3SeriesDatum;
  mode: "bar" | "line" | "area";
  height?: number;
  gradientId?: string;
  primaryColor?: string;
  secondaryColor?: string;
  showSecondary?: boolean;
  showZeroLine?: boolean;
  referenceY?: number | undefined;
  yAxisWidth?: number;
  formatY: (val: number) => string;
  renderTooltip: (row: T, index: number) => ReactNode;
  maxBarWidth?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = useChartWidth(wrapRef, 340);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  useOutsideDismiss(wrapRef, activeIdx !== null, () => setActiveIdx(null));

  const mapped = useMemo(
    () =>
      rows.map((row, index) => {
        const datum = mapRow(row, index);
        return {
          ...datum,
          primary: Number.isFinite(datum.primary) ? datum.primary : 0,
          secondary:
            datum.secondary === undefined || Number.isFinite(datum.secondary)
              ? datum.secondary
              : 0,
        };
      }),
    [rows, mapRow],
  );
  const safeActiveIdx =
    activeIdx !== null && activeIdx >= 0 && activeIdx < rows.length
      ? activeIdx
      : null;

  const margin = { top: 10, right: 12, bottom: 24, left: yAxisWidth };
  const innerW = Math.max(120, width - margin.left - margin.right);
  const innerH = Math.max(80, height - margin.top - margin.bottom);

  const yDomain = useMemo(() => {
    let minVal = 0;
    let maxVal = 0;
    for (const d of mapped) {
      minVal = Math.min(
        minVal,
        d.primary,
        showSecondary ? (d.secondary ?? 0) : 0,
      );
      maxVal = Math.max(
        maxVal,
        d.primary,
        showSecondary ? (d.secondary ?? 0) : 0,
      );
    }
    if (referenceY !== undefined) {
      maxVal = Math.max(maxVal, referenceY);
    }
    if (minVal === maxVal) {
      return [0, maxVal === 0 ? 10 : maxVal * 1.2] as const;
    }
    const padTop = (maxVal - minVal) * 0.1;
    const padBottom = minVal < 0 ? (maxVal - minVal) * 0.1 : 0;
    return [minVal - padBottom, maxVal + padTop] as const;
  }, [mapped, showSecondary, referenceY]);

  const yScale = useMemo(
    () => d3.scaleLinear().domain(yDomain).nice(4).range([innerH, 0]),
    [yDomain, innerH],
  );

  const xBand = useMemo(
    () =>
      d3
        .scaleBand<number>()
        .domain(mapped.map((_, i) => i))
        .range([0, innerW])
        .padding(mapped.length > 16 ? 0.18 : 0.28),
    [mapped, innerW],
  );

  const xPoint = useMemo(
    () =>
      d3
        .scalePoint<number>()
        .domain(mapped.map((_, i) => i))
        .range([8, Math.max(8, innerW - 8)]),
    [mapped, innerW],
  );

  const xCenter = useCallback(
    (idx: number) =>
      mode === "bar"
        ? (xBand(idx) ?? 0) + xBand.bandwidth() / 2
        : mapped.length === 1
          ? innerW / 2
          : (xPoint(idx) ?? 0),
    [mode, xBand, xPoint, mapped.length, innerW],
  );

  const primaryLinePath = useMemo(() => {
    if (mapped.length === 0) return "";
    const gen = d3
      .line<D3SeriesDatum>()
      .x((_, i) => xCenter(i))
      .y((d) => yScale(d.primary))
      .curve(d3.curveMonotoneX);
    return gen(mapped) ?? "";
  }, [mapped, yScale, xCenter]);

  const primaryAreaPath = useMemo(() => {
    if (mapped.length === 0) return "";
    const zeroY = yScale(0);
    const gen = d3
      .area<D3SeriesDatum>()
      .x((_, i) => xCenter(i))
      .y0(zeroY)
      .y1((d) => yScale(d.primary))
      .curve(d3.curveMonotoneX);
    return gen(mapped) ?? "";
  }, [mapped, yScale, xCenter]);

  const secondaryLinePath = useMemo(() => {
    if (!showSecondary || mapped.length === 0) return "";
    const gen = d3
      .line<D3SeriesDatum>()
      .x((_, i) => xCenter(i))
      .y((d) => yScale(d.secondary ?? 0))
      .curve(d3.curveMonotoneX);
    return gen(mapped) ?? "";
  }, [showSecondary, mapped, yScale, xCenter]);

  const secondaryAreaPath = useMemo(() => {
    if (!showSecondary || mapped.length === 0) return "";
    const zeroY = yScale(0);
    const gen = d3
      .area<D3SeriesDatum>()
      .x((_, i) => xCenter(i))
      .y0(zeroY)
      .y1((d) => yScale(d.secondary ?? 0))
      .curve(d3.curveMonotoneX);
    return gen(mapped) ?? "";
  }, [showSecondary, mapped, yScale, xCenter]);

  const yTicks = useMemo(() => yScale.ticks(4), [yScale]);
  const visibleXTicks = useMemo(
    () => computeTickIndices(mapped.length, width < 400 ? 5 : 8),
    [mapped.length, width],
  );

  const baselineY = yScale(0);
  const slotHitW =
    mapped.length > 0 ? Math.max(12, innerW / mapped.length) : innerW;

  const activeDatum =
    safeActiveIdx !== null ? mapped[safeActiveIdx] : undefined;
  const activeRow = safeActiveIdx !== null ? rows[safeActiveIdx] : undefined;
  const activePxX =
    safeActiveIdx !== null ? margin.left + xCenter(safeActiveIdx) : 0;

  return (
    <div
      ref={wrapRef}
      data-no-swipe
      className="relative w-full select-none"
      style={{ height }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block max-w-full overflow-hidden touch-pan-y"
        role="img"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={primaryColor} stopOpacity={0.38} />
            <stop offset="1" stopColor={primaryColor} stopOpacity={0} />
          </linearGradient>
          <linearGradient id={`${gradientId}-sec`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={secondaryColor} stopOpacity={0.2} />
            <stop offset="1" stopColor={secondaryColor} stopOpacity={0} />
          </linearGradient>
        </defs>

        <g transform={`translate(${margin.left}, ${margin.top})`}>
          {yAxisWidth > 0 &&
            yTicks.map((tick) => {
              const ty = yScale(tick);
              return (
                <g key={tick}>
                  <line
                    x1={0}
                    x2={innerW}
                    y1={ty}
                    y2={ty}
                    stroke="var(--border)"
                    strokeDasharray="3 6"
                    opacity={0.75}
                  />
                  <text
                    x={-8}
                    y={ty + 3.5}
                    textAnchor="end"
                    fill="var(--muted-foreground)"
                    fontSize={10}
                    className="font-num"
                  >
                    {formatY(tick)}
                  </text>
                </g>
              );
            })}

          {showZeroLine && (
            <line
              x1={0}
              x2={innerW}
              y1={baselineY}
              y2={baselineY}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              strokeOpacity={0.55}
            />
          )}

          {referenceY !== undefined && (
            <line
              x1={0}
              x2={innerW}
              y1={yScale(referenceY)}
              y2={yScale(referenceY)}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              strokeOpacity={0.7}
            />
          )}

          {safeActiveIdx !== null && (
            <line
              x1={xCenter(safeActiveIdx)}
              x2={xCenter(safeActiveIdx)}
              y1={0}
              y2={innerH}
              stroke="var(--accent-blue)"
              strokeWidth={1}
              strokeDasharray="3 3"
              strokeOpacity={0.75}
            />
          )}

          {mode === "bar" &&
            mapped.map((d, i) => {
              const bw = Math.min(maxBarWidth, Math.max(4, xBand.bandwidth()));
              const center = xCenter(i);
              const pairGap = showSecondary ? 2 : 0;
              const barW = showSecondary ? Math.max(3, (bw - pairGap) / 2) : bw;
              const topY = Math.min(baselineY, yScale(d.primary));
              const h1 = Math.max(
                d.primary !== 0 ? 2 : 0,
                Math.abs(yScale(d.primary) - baselineY),
              );
              const x1 = showSecondary ? center - bw / 2 : center - barW / 2;

              const secVal = d.secondary ?? 0;
              const topY2 = Math.min(baselineY, yScale(secVal));
              const h2 = Math.max(
                secVal !== 0 ? 2 : 0,
                Math.abs(yScale(secVal) - baselineY),
              );
              const x2 = x1 + barW + pairGap;

              return (
                <g key={`${d.label}-${i}`}>
                  <rect
                    x={x1}
                    y={topY}
                    width={barW}
                    height={h1}
                    rx={Math.min(5, barW / 2)}
                    fill={d.primaryColor ?? primaryColor}
                    fillOpacity={
                      safeActiveIdx !== null && safeActiveIdx !== i
                        ? 0.48
                        : (d.primaryOpacity ?? 0.9)
                    }
                  />
                  {showSecondary && (
                    <rect
                      x={x2}
                      y={topY2}
                      width={barW}
                      height={h2}
                      rx={Math.min(5, barW / 2)}
                      fill={d.secondaryColor ?? secondaryColor}
                      fillOpacity={
                        safeActiveIdx !== null && safeActiveIdx !== i
                          ? 0.3
                          : 0.62
                      }
                    />
                  )}
                </g>
              );
            })}

          {mode === "area" && (
            <>
              <path d={primaryAreaPath} fill={`url(#${gradientId})`} />
              {showSecondary && (
                <path d={secondaryAreaPath} fill={`url(#${gradientId}-sec)`} />
              )}
              <path
                d={primaryLinePath}
                fill="none"
                stroke={primaryColor}
                strokeWidth={2.1}
              />
              {showSecondary && (
                <path
                  d={secondaryLinePath}
                  fill="none"
                  stroke={secondaryColor}
                  strokeWidth={1.7}
                  strokeDasharray="5 5"
                />
              )}
            </>
          )}

          {mode === "line" && (
            <>
              <path
                d={primaryLinePath}
                fill="none"
                stroke={primaryColor}
                strokeWidth={2.4}
              />
              {showSecondary && (
                <path
                  d={secondaryLinePath}
                  fill="none"
                  stroke={secondaryColor}
                  strokeWidth={1.75}
                  strokeDasharray="5 5"
                />
              )}
              {mapped.length <= 32 &&
                mapped.map((d, i) => (
                  <circle
                    key={`pt-${d.label}-${i}`}
                    cx={xCenter(i)}
                    cy={yScale(d.primary)}
                    r={safeActiveIdx === i ? 4.5 : 2.3}
                    fill={d.primaryColor ?? primaryColor}
                    stroke={safeActiveIdx === i ? "var(--background)" : "none"}
                    strokeWidth={2}
                  />
                ))}
            </>
          )}

          {safeActiveIdx !== null && activeDatum && mode !== "bar" && (
            <circle
              cx={xCenter(safeActiveIdx)}
              cy={yScale(activeDatum.primary)}
              r={4.5}
              fill={activeDatum.primaryColor ?? primaryColor}
              stroke="var(--background)"
              strokeWidth={2}
            />
          )}

          {/* X Axis Ticks */}
          {mapped.map((d, i) =>
            visibleXTicks.has(i) ? (
              <SvgTimeSlotTick
                key={`xt-${d.label}-${i}`}
                x={xCenter(i)}
                y={innerH + 4}
                label={d.label}
              />
            ) : null,
          )}

          {/* Full-height touch & pointer hit zones */}
          {mapped.map((_, i) => {
            const cx = xCenter(i);
            const hitX = Math.max(0, cx - slotHitW / 2);
            const hitW = Math.min(innerW - hitX, slotHitW);
            return (
              <rect
                key={`hit-${i}`}
                x={hitX}
                y={0}
                width={Math.max(12, hitW)}
                height={innerH + 18}
                fill="transparent"
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveIdx((cur) => (cur === i ? null : i));
                }}
                onMouseEnter={() => setActiveIdx(i)}
                onMouseLeave={() => setActiveIdx(null)}
              />
            );
          })}
        </g>
      </svg>

      {safeActiveIdx !== null && activeRow !== undefined && (
        <div
          className="pointer-events-auto absolute top-1 z-30 max-w-[235px]"
          style={{
            left: Math.min(
              Math.max(8, activePxX - 96),
              Math.max(8, width - 240),
            ),
          }}
          onClick={() => setActiveIdx(null)}
        >
          {renderTooltip(activeRow, safeActiveIdx)}
        </div>
      )}
    </div>
  );
}

export interface D3DonutSlice {
  id: string;
  value: number;
  color: string;
  clickable?: boolean | undefined;
}

export function D3DonutChart({
  slices,
  size = 192,
  innerRadius = 54,
  outerRadius = 84,
  activeId,
  onSliceTap,
  centerContent,
  renderTooltip,
}: {
  slices: readonly D3DonutSlice[];
  size?: number;
  innerRadius?: number;
  outerRadius?: number;
  activeId: string | null;
  onSliceTap: (slice: D3DonutSlice) => void;
  centerContent?: ReactNode;
  renderTooltip?: ((slice: D3DonutSlice) => ReactNode) | undefined;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const displayId = activeId ?? hoverId;

  useOutsideDismiss(wrapRef, activeId !== null, () => {
    const match = slices.find((s) => s.id === activeId);
    if (match) onSliceTap(match);
  });

  const arcs = useMemo(() => {
    const pie = d3
      .pie<D3DonutSlice>()
      .value((d) => Math.max(0, d.value))
      .sort(null)
      .padAngle(0.035);
    const arcGen = d3
      .arc<d3.PieArcDatum<D3DonutSlice>>()
      .innerRadius(innerRadius)
      .outerRadius(outerRadius)
      .cornerRadius(5);
    const activeArcGen = d3
      .arc<d3.PieArcDatum<D3DonutSlice>>()
      .innerRadius(innerRadius - 1)
      .outerRadius(outerRadius + 4)
      .cornerRadius(5);
    const validSlices = slices.filter(
      (slice) => Number.isFinite(slice.value) && slice.value > 0,
    );
    return pie(validSlices).map((d) => ({
      data: d.data,
      path:
        displayId === d.data.id ? (activeArcGen(d) ?? "") : (arcGen(d) ?? ""),
    }));
  }, [slices, innerRadius, outerRadius, displayId]);

  const activeSlice = useMemo(
    () => slices.find((s) => s.id === displayId) ?? null,
    [slices, displayId],
  );

  return (
    <div
      ref={wrapRef}
      data-no-swipe
      className="relative mx-auto shrink-0 select-none"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible"
        role="img"
      >
        <g transform={`translate(${size / 2}, ${size / 2})`}>
          {arcs.map((a) => {
            const isDim = displayId !== null && displayId !== a.data.id;
            return (
              <path
                key={a.data.id}
                d={a.path}
                fill={a.data.color}
                opacity={isDim ? 0.48 : 1}
                className={cn(
                  "transition-opacity duration-150",
                  a.data.clickable ? "cursor-pointer" : "cursor-pointer",
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  onSliceTap(a.data);
                }}
                onMouseEnter={() => setHoverId(a.data.id)}
                onMouseLeave={() => setHoverId(null)}
              />
            );
          })}
        </g>
      </svg>

      {centerContent && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {centerContent}
        </div>
      )}

      {activeSlice && renderTooltip && (
        <div
          className="pointer-events-auto absolute -top-2 left-1/2 z-30 -translate-x-1/2 -translate-y-full whitespace-nowrap"
          onClick={() => onSliceTap(activeSlice)}
        >
          {renderTooltip(activeSlice)}
        </div>
      )}
    </div>
  );
}

export interface D3StackedRow {
  label: string;
  a: number;
  b: number;
}

export function D3StackedBarChart<T>({
  rows,
  mapRow,
  layout = "vertical",
  height = 240,
  colorA = "var(--primary)",
  colorB = "var(--chart-3)",
  labelWidth = 116,
  renderTooltip,
}: {
  rows: readonly T[];
  mapRow: (row: T, index: number) => D3StackedRow;
  layout?: "horizontal" | "vertical";
  height?: number;
  colorA?: string;
  colorB?: string;
  labelWidth?: number;
  renderTooltip: (row: T, index: number) => ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = useChartWidth(wrapRef, 340);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  useOutsideDismiss(wrapRef, activeIdx !== null, () => setActiveIdx(null));

  const mapped = useMemo(
    () =>
      rows.map((row, index) => {
        const datum = mapRow(row, index);
        return {
          ...datum,
          a: Number.isFinite(datum.a) ? Math.max(0, datum.a) : 0,
          b: Number.isFinite(datum.b) ? Math.max(0, datum.b) : 0,
        };
      }),
    [rows, mapRow],
  );
  const maxVal = useMemo(() => {
    let m = 0;
    for (const d of mapped) m = Math.max(m, d.a + d.b);
    return Math.max(1, m);
  }, [mapped]);

  const safeIdx =
    activeIdx !== null && activeIdx >= 0 && activeIdx < rows.length
      ? activeIdx
      : null;

  if (layout === "horizontal") {
    const margin = { top: 6, right: 16, bottom: 20, left: labelWidth };
    const innerW = Math.max(80, width - margin.left - margin.right);
    const innerH = Math.max(80, height - margin.top - margin.bottom);
    const xScale = d3
      .scaleLinear()
      .domain([0, maxVal])
      .nice(4)
      .range([0, innerW]);
    const yBand = d3
      .scaleBand<number>()
      .domain(mapped.map((_, i) => i))
      .range([0, innerH])
      .padding(0.28);
    const xTicks = xScale.ticks(4);

    return (
      <div
        ref={wrapRef}
        data-no-swipe
        className="relative w-full select-none"
        style={{ height }}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
        >
          <g transform={`translate(${margin.left}, ${margin.top})`}>
            {xTicks.map((t) => (
              <g key={t}>
                <line
                  x1={xScale(t)}
                  x2={xScale(t)}
                  y1={0}
                  y2={innerH}
                  stroke="var(--border)"
                  strokeDasharray="3 6"
                  opacity={0.75}
                />
                <text
                  x={xScale(t)}
                  y={innerH + 14}
                  textAnchor="middle"
                  fill="var(--muted-foreground)"
                  fontSize={10}
                  className="font-num"
                >
                  {t}
                </text>
              </g>
            ))}
            {mapped.map((d, i) => {
              const y = yBand(i) ?? 0;
              const bh = Math.min(20, Math.max(6, yBand.bandwidth()));
              const yCentered = y + (yBand.bandwidth() - bh) / 2;
              const wA = xScale(d.a);
              const wB = xScale(d.a + d.b) - wA;
              const dim = safeIdx !== null && safeIdx !== i;
              return (
                <g
                  key={`${d.label}-${i}`}
                  className="cursor-pointer"
                  opacity={dim ? 0.45 : 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIdx((cur) => (cur === i ? null : i));
                  }}
                  onMouseEnter={() => setActiveIdx(i)}
                  onMouseLeave={() => setActiveIdx(null)}
                >
                  <text
                    x={-8}
                    y={y + yBand.bandwidth() / 2 + 3.5}
                    textAnchor="end"
                    fill="var(--muted-foreground)"
                    fontSize={10.5}
                  >
                    {d.label}
                  </text>
                  {wA > 0 && (
                    <rect
                      x={0}
                      y={yCentered}
                      width={wA}
                      height={bh}
                      rx={d.b === 0 ? 4 : 0}
                      fill={colorA}
                    />
                  )}
                  {wB > 0 && (
                    <rect
                      x={wA}
                      y={yCentered}
                      width={wB}
                      height={bh}
                      rx={4}
                      fill={colorB}
                    />
                  )}
                  <rect
                    x={-margin.left}
                    y={y}
                    width={width}
                    height={yBand.bandwidth()}
                    fill="transparent"
                  />
                </g>
              );
            })}
          </g>
        </svg>
        {safeIdx !== null && rows[safeIdx] !== undefined && (
          <div
            className="pointer-events-auto absolute right-2 top-2 z-30"
            onClick={() => setActiveIdx(null)}
          >
            {renderTooltip(rows[safeIdx]!, safeIdx)}
          </div>
        )}
      </div>
    );
  }

  // Vertical stacked bar chart
  const margin = { top: 10, right: 12, bottom: 24, left: 32 };
  const innerW = Math.max(100, width - margin.left - margin.right);
  const innerH = Math.max(80, height - margin.top - margin.bottom);
  const yScale = d3
    .scaleLinear()
    .domain([0, maxVal])
    .nice(4)
    .range([innerH, 0]);
  const xBand = d3
    .scaleBand<number>()
    .domain(mapped.map((_, i) => i))
    .range([0, innerW])
    .padding(0.28);
  const yTicks = yScale.ticks(4);
  const visibleXTicks = computeTickIndices(mapped.length, width < 400 ? 5 : 8);

  return (
    <div
      ref={wrapRef}
      data-no-swipe
      className="relative w-full select-none"
      style={{ height }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
      >
        <g transform={`translate(${margin.left}, ${margin.top})`}>
          {yTicks.map((t) => (
            <g key={t}>
              <line
                x1={0}
                x2={innerW}
                y1={yScale(t)}
                y2={yScale(t)}
                stroke="var(--border)"
                strokeDasharray="3 6"
                opacity={0.75}
              />
              <text
                x={-8}
                y={yScale(t) + 3.5}
                textAnchor="end"
                fill="var(--muted-foreground)"
                fontSize={10}
                className="font-num"
              >
                {t}
              </text>
            </g>
          ))}
          {mapped.map((d, i) => {
            const x = xBand(i) ?? 0;
            const bw = Math.min(28, Math.max(6, xBand.bandwidth()));
            const bx = x + (xBand.bandwidth() - bw) / 2;
            const hA = Math.max(0, innerH - yScale(d.a));
            const yA = innerH - hA;
            const totalY = yScale(d.a + d.b);
            const hB = Math.max(0, yA - totalY);
            const dim = safeIdx !== null && safeIdx !== i;
            return (
              <g
                key={`${d.label}-${i}`}
                className="cursor-pointer"
                opacity={dim ? 0.45 : 1}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveIdx((cur) => (cur === i ? null : i));
                }}
                onMouseEnter={() => setActiveIdx(i)}
                onMouseLeave={() => setActiveIdx(null)}
              >
                {hA > 0 && (
                  <rect
                    x={bx}
                    y={yA}
                    width={bw}
                    height={hA}
                    rx={d.b === 0 ? 5 : 0}
                    fill={colorA}
                  />
                )}
                {hB > 0 && (
                  <rect
                    x={bx}
                    y={totalY}
                    width={bw}
                    height={hB}
                    rx={5}
                    fill={colorB}
                  />
                )}
                {visibleXTicks.has(i) && (
                  <text
                    x={bx + bw / 2}
                    y={innerH + 14}
                    textAnchor="middle"
                    fill="var(--muted-foreground)"
                    fontSize={10.5}
                  >
                    {d.label}
                  </text>
                )}
                <rect
                  x={x}
                  y={0}
                  width={Math.max(12, xBand.bandwidth())}
                  height={innerH + 18}
                  fill="transparent"
                />
              </g>
            );
          })}
        </g>
      </svg>
      {safeIdx !== null && rows[safeIdx] !== undefined && (
        <div
          className="pointer-events-auto absolute top-2 z-30"
          style={{
            left: Math.min(
              Math.max(8, margin.left + (xBand(safeIdx) ?? 0) - 60),
              Math.max(8, width - 210),
            ),
          }}
          onClick={() => setActiveIdx(null)}
        >
          {renderTooltip(rows[safeIdx]!, safeIdx)}
        </div>
      )}
    </div>
  );
}
