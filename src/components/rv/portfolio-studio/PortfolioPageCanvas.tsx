import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  CaseSensitive,
  Copy,
  Crop,
  Image as ImageIcon,
  Italic,
  Maximize2,
  Minus,
  Plus,
  RefreshCw,
  SquareRoundCorner,
  Trash2,
  Underline,
} from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  BLOCK_BASE_FONT_SIZES,
  FORMAT_META,
  buildFontStack,
  buildPageBackgroundStyle,
  ensurePageFormatCoords,
  formatListBadge,
  getFormatDims,
  hexToRgba,
  intersectionArea,
  rectsOverlap,
  resolveBlockText,
} from "@/lib/portfolio-studio/layout-engine";
import type {
  BlockKind,
  GridRect,
  PortfolioBlock,
  PortfolioFormat,
  PortfolioPage,
  PortfolioStyle,
  StudioInfo,
  TextAlign,
} from "@/lib/portfolio-studio/types";
import { cn } from "@/lib/utils";

interface GuideLine {
  axis: "x" | "y";
  posPx: number;
}

interface DragPreviewState {
  blockId: string;
  ghost: GridRect;
  bad: boolean;
  swapTargetId: string | null;
  guides: GuideLine[];
  cw: number;
  ch: number;
  translatePx?: [number, number];
  resizePx?: [number, number];
}

export interface PortfolioPageCanvasProps {
  page: PortfolioPage;
  pageIndex: number;
  format: PortfolioFormat;
  style: PortfolioStyle;
  info: StudioInfo;
  blurredBgUrl: string | null;
  scale: number;
  edit: boolean;
  selectedBlockId: string | null;
  cropBlockId: string | null;
  autoAdapt: boolean;
  autoFitText: boolean;
  adaptiveSize?: [number, number] | null;
  onSelectBlock?: (blockId: string | null) => void;
  onToggleCrop?: (blockId: string | null) => void;
  onPickImageForBlock?: (blockId: string) => void;
  onDropOnImageBlock?: (
    ev: ReactDragEvent<HTMLDivElement>,
    blockId: string,
  ) => void;
  onDropOnPage?: (
    ev: ReactDragEvent<HTMLDivElement>,
    gridPos: [number, number],
  ) => void;
  onCommitInlineText?: (
    blockId: string,
    field: "t" | "t2" | "n",
    value: string,
  ) => void;
  onUpdateBlock?: (
    blockId: string,
    patch: Partial<PortfolioBlock>,
    options?: { skipAutoFill?: boolean },
  ) => void;
  onDuplicateBlock?: (blockId: string) => void;
  onDeleteBlock?: (blockId: string) => void;
  onMoveOrSwapBlock?: (
    blockId: string,
    nextRect: GridRect,
    swapWithId: string | null,
    isResize: boolean,
  ) => void;
  onUpdateTextFitScales?: (updates: Record<string, number>) => void;
}

function getEdgeDirection(
  x: number,
  y: number,
  width: number,
  height: number,
): string {
  const m = Math.min(9, width / 4, height / 4);
  return (
    (y < m ? "n" : y > height - m ? "s" : "") +
    (x < m ? "w" : x > width - m ? "e" : "")
  );
}

function cursorForDir(dir: string, inCrop: boolean): string | undefined {
  if (dir === "nw" || dir === "se") return "nwse-resize";
  if (dir === "ne" || dir === "sw") return "nesw-resize";
  if (dir === "w" || dir === "e") return "ew-resize";
  if (dir === "n" || dir === "s") return "ns-resize";
  if (inCrop) return "move";
  return undefined;
}

export function PortfolioPageCanvas({
  page: rawPage,
  pageIndex,
  format,
  style,
  info,
  blurredBgUrl,
  scale,
  edit,
  selectedBlockId,
  cropBlockId,
  autoAdapt,
  autoFitText,
  adaptiveSize = null,
  onSelectBlock,
  onToggleCrop,
  onPickImageForBlock,
  onDropOnImageBlock,
  onDropOnPage,
  onCommitInlineText,
  onUpdateBlock,
  onDuplicateBlock,
  onDeleteBlock,
  onMoveOrSwapBlock,
  onUpdateTextFitScales,
}: PortfolioPageCanvasProps) {
  const page = ensurePageFormatCoords(rawPage, format, style, info, autoAdapt);
  const isLandscape = format === "L";
  const isCompactFont = !isLandscape;
  const [, , defaultW, defaultH] = FORMAT_META[format];
  const Z =
    adaptiveSize ??
    (["S", "F", "T"].includes(format)
      ? ([defaultW, defaultH] as [number, number])
      : null);
  const W = Z ? Z[0] : defaultW;
  const H = Z ? Z[1] : defaultH;
  const [cols, rows] = getFormatDims(format);
  const cw = (W - 2 * style.pad) / cols;
  const ch = (H - 2 * style.pad) / rows;
  const marginEdge = style.pad + style.gap / 2;
  const footerBottom = Math.max(2, style.pad / 2 - 7);

  const pageRef = useRef<HTMLDivElement>(null);
  const [dragState, setDragState] = useState<DragPreviewState | null>(null);
  const [hoverCursor, setHoverCursor] = useState<{
    id: string;
    cursor?: string | undefined;
  } | null>(null);
  const [editingField, setEditingField] = useState<{
    blockId: string;
    field: "t" | "t2" | "n";
  } | null>(null);

  // Auto-fit text measurement pass (shrinks .tw smoothly inside .card without overflowing)
  useLayoutEffect(() => {
    if (!autoFitText || !pageRef.current) return;
    const root = pageRef.current;
    const updates: Record<string, number> = {};
    let hasChange = false;

    for (const block of page.blocks) {
      if (block.k === "img" || block.k === "div") continue;
      const blkEl = root.querySelector<HTMLElement>(
        `.rv-pf-blk[data-id="${block.id}"]`,
      );
      const cardEl = blkEl?.querySelector<HTMLElement>(".rv-pf-card");
      const twEl = cardEl?.querySelector<HTMLElement>(":scope > .rv-pf-tw");
      if (!cardEl || !twEl) continue;

      const cs = getComputedStyle(cardEl);
      const availH =
        cardEl.clientHeight -
        (parseFloat(cs.paddingTop) || 0) -
        (parseFloat(cs.paddingBottom) || 0);

      const applyFactor = (f: number) => {
        twEl.style.width = `${100 / f}%`;
        twEl.style.transform = f === 1 ? "" : `scale(${f})`;
        twEl.style.transformOrigin = "0 0";
      };

      let factor = 1;
      applyFactor(1);
      if (twEl.offsetHeight > availH + 1) {
        for (factor = 0.95; factor > 0.38; factor -= 0.05) {
          applyFactor(factor);
          if (twEl.offsetHeight * factor <= availH + 1) break;
        }
      }
      factor = +Math.max(factor, 0.38).toFixed(2);
      applyFactor(factor);
      const prev = block.sf?.[format] ?? 1;
      if (Math.abs(prev - factor) > 0.005) {
        updates[block.id] = factor;
        hasChange = true;
      }
    }

    if (hasChange && onUpdateTextFitScales) {
      onUpdateTextFitScales(updates);
    }
  }, [autoFitText, page.blocks, format, style, info, W, H, onUpdateTextFitScales]);

  const startPointerDrag = (
    ev: ReactPointerEvent<HTMLDivElement>,
    block: PortfolioBlock,
  ) => {
    if (!edit) return;
    const target = ev.target as HTMLElement;
    if (target.closest(".rv-pf-tbx") || target.isContentEditable) return;

    if (cropBlockId && cropBlockId !== block.id) {
      onToggleCrop?.(null);
    }

    const blkEl = ev.currentTarget;
    const rect = blkEl.getBoundingClientRect();
    const edgeDir = getEdgeDirection(
      ev.clientX - rect.left,
      ev.clientY - rect.top,
      rect.width,
      rect.height,
    );

    // Image Crop/Pan mode
    if (!edgeDir && cropBlockId === block.id && block.k === "img") {
      ev.stopPropagation();
      ev.preventDefault();
      onSelectBlock?.(block.id);
      const x0 = ev.clientX;
      const y0 = ev.clientY;
      const px0 = block.px ?? 50;
      const py0 = block.py ?? 50;
      const g = block.g[format] ?? [0, 0, 4, 3];
      const clamp = (v: number) => Math.min(100, Math.max(0, v));

      const onMove = (m: PointerEvent) => {
        const nx = clamp(px0 - ((m.clientX - x0) / scale / (g[2] * cw)) * 100);
        const ny = clamp(py0 - ((m.clientY - y0) / scale / (g[3] * ch)) * 100);
        onUpdateBlock?.(block.id, { px: Math.round(nx), py: Math.round(ny) }, { skipAutoFill: true });
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    ev.stopPropagation();
    onSelectBlock?.(block.id);

    const g0: GridRect = [...(block.g[format] ?? [0, 0, 4, 3])] as GridRect;
    const x0 = ev.clientX;
    const y0 = ev.clientY;
    const snap = (v: number) => Math.round(v * 2) / 2;
    const clamp = (v: number, min: number, max: number) =>
      Math.min(Math.max(v, min), max);
    const others = page.blocks.filter((o) => o.id !== block.id);
    const isResize = Boolean(edgeDir);

    let hasMoved = false;
    let latestRect: GridRect = g0;
    let latestBad = false;
    let latestSwapId: string | null = null;

    const calcResize = (dx: number, dy: number, doSnap: boolean): GridRect => {
      const fn = doSnap ? snap : (v: number) => v;
      let [x, y, w, h] = g0;
      if (edgeDir.includes("e")) w = Math.max(1, fn(g0[2] + dx));
      if (edgeDir.includes("s")) h = Math.max(0.5, fn(g0[3] + dy));
      if (edgeDir.includes("w")) {
        x = Math.max(0, Math.min(fn(g0[0] + dx), g0[0] + g0[2] - 1));
        w = g0[0] + g0[2] - x;
      }
      if (edgeDir.includes("n")) {
        y = Math.max(0, Math.min(fn(g0[1] + dy), g0[1] + g0[3] - 0.5));
        h = g0[1] + g0[3] - y;
      }
      return [x, y, Math.min(w, cols - x), Math.min(h, rows - y)];
    };

    const onMove = (m: PointerEvent) => {
      const px = m.clientX - x0;
      const py = m.clientY - y0;
      if (!hasMoved && Math.abs(px) + Math.abs(py) < 5) return;
      hasMoved = true;

      const dx = px / scale / cw;
      const dy = py / scale / ch;
      let g: GridRect;
      latestBad = false;
      latestSwapId = null;

      if (isResize) {
        g = calcResize(dx, dy, true);
        const free = (w: number, h: number, rx = g[0], ry = g[1]) =>
          !others.some((o) => o.g[format] && rectsOverlap([rx, ry, w, h], o.g[format]!));
        if (!free(g[2], g[3])) {
          let wa = g[2];
          let ha = g[3];
          while (wa > g0[2] && !free(wa, g[3])) wa -= 0.5;
          while (ha > g0[3] && !free(g[2], ha)) ha -= 0.5;
          if (wa * g[3] >= g[2] * ha && free(wa, g[3])) g[2] = wa;
          else if (free(g[2], ha)) g[3] = ha;
          else {
            g[2] = g0[2];
            g[3] = g0[3];
          }
        }
        latestRect = g;
        const raw = calcResize(dx, dy, false);
        setDragState({
          blockId: block.id,
          ghost: g,
          bad: false,
          swapTargetId: null,
          guides: computeGuides(g, others, format, cw, ch),
          cw,
          ch,
          resizePx: [raw[2] * cw, raw[3] * ch],
        });
      } else {
        g = [
          clamp(snap(g0[0] + dx), 0, cols - g0[2]),
          clamp(snap(g0[1] + dy), 0, rows - g0[3]),
          g0[2],
          g0[3],
        ];
        const hits = others.filter(
          (o) => o.g[format] && rectsOverlap(g, o.g[format]!),
        );
        if (hits.length === 1) {
          const q = hits[0]!.g[format]!;
          const area = intersectionArea(g, q);
          if (area >= 0.35 * Math.min(g[2] * g[3], q[2] * q[3])) {
            latestSwapId = hits[0]!.id;
            g = [...q] as GridRect;
          } else {
            latestBad = true;
          }
        } else if (hits.length > 1) {
          latestBad = true;
        }
        latestRect = g;
        setDragState({
          blockId: block.id,
          ghost: g,
          bad: latestBad,
          swapTargetId: latestSwapId,
          guides: computeGuides(g, others, format, cw, ch),
          cw,
          ch,
          translatePx: [px / scale, py / scale],
        });
      }
    };

    const onUp = (upEv: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragState(null);

      if (!hasMoved) {
        const upTarget = upEv.target as HTMLElement | null;
        if (upTarget?.closest(".rv-pf-ph") && block.k === "img") {
          onPickImageForBlock?.(block.id);
        }
        return;
      }

      if (!latestBad) {
        onMoveOrSwapBlock?.(block.id, latestRect, latestSwapId, isResize);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pageInlineStyle = {
    width: `${W}px`,
    height: `${H}px`,
    ...buildPageBackgroundStyle(style, blurredBgUrl),
    "--hf": buildFontStack(style.fh || "Inter"),
    "--bf": buildFontStack(style.fb || "Inter"),
    fontFamily: "var(--bf)",
    "--fg": style.fg,
    "--mu": style.mu,
    "--fc": hexToRgba(style.fc, style.fa),
    "--r": `${style.rad}px`,
    "--gp": `${style.gap / 2}px`,
    "--bd":
      style.sw > 0
        ? `${style.sw}px solid ${hexToRgba(style.sc, style.sl)}`
        : "none",
    "--sd":
      style.sa > 0 && style.sh > 0
        ? `0 ${Math.round(style.sh / 3)}px ${style.sh}px ${hexToRgba(style.shc || "#000000", style.sa)}`
        : "none",
    "--ts": String((style.ts ?? 100) / 100),
    "--tlh": String(style.tlh ?? 1.45),
    "--hw": String(style.hw ?? 600),
    "--ht": `${style.ht ?? -2}px`,
    "--cp": `${style.cp ?? 14}px`,
    "--nc": style.nc || style.mu,
    "--phbg": hexToRgba(style.fg, 0.045),
    "--phbd": hexToRgba(style.fg, 0.22),
    transform: scale !== 1 ? `scale(${scale})` : undefined,
  } as CSSProperties;

  return (
    <div
      ref={pageRef}
      className={cn(
        "rv-pf-page",
        isCompactFont && "P",
        edit && "edit",
        Boolean(style.panel) && "pan",
        `n-${style.num}`,
      )}
      style={pageInlineStyle}
      onDragOver={(ev) => {
        if (!edit || !onDropOnPage) return;
        ev.preventDefault();
      }}
      onDrop={(ev) => {
        if (!edit || !onDropOnPage || !pageRef.current) return;
        const t = ev.target as HTMLElement;
        // Let existing filled or unfilled image slots handle direct drop first
        if (t.closest(".rv-pf-blk.img")) return;
        ev.preventDefault();
        const rect = pageRef.current.getBoundingClientRect();
        const rawX = (ev.clientX - rect.left) / scale - style.pad;
        const rawY = (ev.clientY - rect.top) / scale - style.pad;
        const gx = Math.max(0, Math.min(cols - 1, Math.round((rawX / cw) * 2) / 2));
        const gy = Math.max(0, Math.min(rows - 1, Math.round((rawY / ch) * 2) / 2));
        onDropOnPage(ev, [gx, gy]);
      }}
      onPointerDown={(ev) => {
        if (!edit) return;
        const t = ev.target as HTMLElement;
        if (t === ev.currentTarget || t.classList.contains("rv-pf-cv")) {
          onToggleCrop?.(null);
          onSelectBlock?.(null);
        }
      }}
    >
      <div className="rv-pf-cv" style={{ position: "absolute", inset: `${style.pad}px` }}>
        {dragState && (
          <>
            <div
              className="rv-pf-sg"
              style={{ backgroundSize: `${dragState.cw}px ${dragState.ch}px` }}
            />
            <div
              className={cn("rv-pf-gh", dragState.bad && "bad")}
              style={{
                left: `${dragState.ghost[0] * cw}px`,
                top: `${dragState.ghost[1] * ch}px`,
                width: `${dragState.ghost[2] * cw}px`,
                height: `${dragState.ghost[3] * ch}px`,
              }}
            />
            {dragState.guides.map((g, idx) =>
              g.axis === "x" ? (
                <div
                  key={`gx-${idx}`}
                  className="rv-pf-gd"
                  style={{ left: `${g.posPx}px`, top: 0, bottom: 0, width: "1px" }}
                />
              ) : (
                <div
                  key={`gy-${idx}`}
                  className="rv-pf-gd"
                  style={{ top: `${g.posPx}px`, left: 0, right: 0, height: "1px" }}
                />
              ),
            )}
          </>
        )}

        {page.blocks.map((block) => {
          const g = block.g[format];
          if (!g) return null;
          const isSelected = edit && selectedBlockId === block.id;
          const isCrop = edit && cropBlockId === block.id;
          const isDraggingThis = dragState?.blockId === block.id;
          const isSwapTarget = dragState?.swapTargetId === block.id;
          const toolbarScale = Math.max(1, Math.min(2, 1 / Math.max(0.25, scale)));
          const toolbarBelow = g[1] < 1.2;

          const blkStyle: CSSProperties = {
            left: `${g[0] * cw}px`,
            top: `${g[1] * ch}px`,
            width: isDraggingThis && dragState.resizePx
              ? `${dragState.resizePx[0]}px`
              : `${g[2] * cw}px`,
            height: isDraggingThis && dragState.resizePx
              ? `${dragState.resizePx[1]}px`
              : `${g[3] * ch}px`,
            transform: isDraggingThis && dragState.translatePx
              ? `translate(${dragState.translatePx[0]}px, ${dragState.translatePx[1]}px)`
              : undefined,
            cursor:
              edit && hoverCursor?.id === block.id
                ? hoverCursor.cursor
                : undefined,
          };

          if (block.k === "div") {
            blkStyle.display = "flex";
            blkStyle.alignItems = "center";
          }

          return (
            <div
              key={block.id}
              data-id={block.id}
              className={cn(
                "rv-pf-blk",
                block.k,
                isSelected && "sel",
                isCrop && "cropm",
                isSwapTarget && "tgt",
                isDraggingThis && "drag",
              )}
              style={blkStyle}
              onPointerMove={(ev) => {
                if (!edit || ev.buttons) return;
                const r = ev.currentTarget.getBoundingClientRect();
                const dir = getEdgeDirection(
                  ev.clientX - r.left,
                  ev.clientY - r.top,
                  r.width,
                  r.height,
                );
                const nextCursor = cursorForDir(dir, cropBlockId === block.id);
                if (
                  hoverCursor?.id !== block.id ||
                  hoverCursor.cursor !== nextCursor
                ) {
                  setHoverCursor({ id: block.id, cursor: nextCursor });
                }
              }}
              onPointerLeave={() => {
                if (hoverCursor?.id === block.id) setHoverCursor(null);
              }}
              onPointerDown={(ev) => startPointerDrag(ev, block)}
              onDoubleClick={(ev) => {
                if (!edit) return;
                const target = ev.target as HTMLElement;
                if (block.k === "img" && !target.closest(".rv-pf-tbx")) {
                  onToggleCrop?.(cropBlockId === block.id ? null : block.id);
                  return;
                }
                const fieldEl = target.closest<HTMLElement>("[data-f]");
                const field = fieldEl?.dataset["f"] as
                  | "t"
                  | "t2"
                  | "n"
                  | undefined;
                if (field && fieldEl) {
                  setEditingField({ blockId: block.id, field });
                  requestAnimationFrame(() => {
                    fieldEl.focus();
                    const sel = window.getSelection();
                    if (sel) {
                      const range = document.createRange();
                      range.selectNodeContents(fieldEl);
                      sel.removeAllRanges();
                      sel.addRange(range);
                    }
                  });
                }
              }}
              onWheel={(ev: ReactWheelEvent<HTMLDivElement>) => {
                if (edit && cropBlockId === block.id && block.k === "img") {
                  ev.preventDefault();
                  const nextZoom = Math.min(
                    300,
                    Math.max(100, Math.round((block.zoom || 100) - ev.deltaY * 0.2)),
                  );
                  onUpdateBlock?.(block.id, { zoom: nextZoom }, { skipAutoFill: true });
                }
              }}
              onDragOver={(ev) => {
                if (edit && block.k === "img") ev.preventDefault();
              }}
              onDrop={(ev) => {
                if (edit && block.k === "img") {
                  onDropOnImageBlock?.(ev, block.id);
                }
              }}
            >
              {block.k === "img" ? (
                <ImageBlockBody block={block} edit={edit} />
              ) : block.k === "div" ? (
                <div
                  className="rv-pf-ln"
                  style={{
                    width: "100%",
                    borderTop: `${block.th || 2}px ${block.dash ? "dashed" : "solid"} ${block.col || style.mu}`,
                  }}
                />
              ) : (
                <TextBlockBody
                  block={block}
                  style={style}
                  info={info}
                  isLandscape={isLandscape}
                  autoFitText={autoFitText}
                  format={format}
                  editingField={
                    editingField?.blockId === block.id
                      ? editingField.field
                      : null
                  }
                  onBlurEdit={(field, value) => {
                    setEditingField(null);
                    onCommitInlineText?.(block.id, field, value);
                  }}
                />
              )}

              {edit && (
                <>
                  <div
                    className={cn("rv-pf-tbx", toolbarBelow && "bt")}
                    style={{
                      transform: `scale(${toolbarScale})`,
                      transformOrigin: toolbarBelow ? "left top" : "left bottom",
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <BlockFloatingToolbar
                      block={block}
                      style={style}
                      isCrop={isCrop}
                      onPickImage={() => onPickImageForBlock?.(block.id)}
                      onToggleCrop={() =>
                        onToggleCrop?.(isCrop ? null : block.id)
                      }
                      onUpdate={(patch) => onUpdateBlock?.(block.id, patch)}
                      onCycleStyleRadius={() => {
                        onUpdateBlock?.(block.id, {
                          rad: ((block.rad ?? style.rad) + 8) > 64 ? 0 : (block.rad ?? style.rad) + 8,
                        });
                      }}
                      onDuplicate={() => onDuplicateBlock?.(block.id)}
                      onDelete={() => onDeleteBlock?.(block.id)}
                    />
                  </div>
                  {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const).map(
                    (dir) => (
                      <div key={dir} className={cn("rv-pf-hd", dir)} />
                    ),
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      {Boolean(info.footer) && (
        <div
          className="rv-pf-ft"
          style={{
            left: `${marginEdge}px`,
            right: `${marginEdge}px`,
            bottom: `${footerBottom}px`,
            fontSize: "12px",
          }}
        >
          <span>{info.studio}</span>
          <span>{info.doctitle || info.web || ""}</span>
        </div>
      )}

      <div
        className="rv-pf-pn"
        style={{
          right: `${marginEdge}px`,
          bottom: `${footerBottom}px`,
        }}
      >
        {String(pageIndex + 1).padStart(2, "0")}
      </div>
    </div>
  );
}

function computeGuides(
  g: GridRect,
  others: PortfolioBlock[],
  format: PortfolioFormat,
  cw: number,
  ch: number,
): GuideLine[] {
  const xs = [g[0], g[0] + g[2]];
  const ys = [g[1], g[1] + g[3]];
  const out: GuideLine[] = [];
  for (const o of others) {
    const q = o.g[format];
    if (!q) continue;
    for (const v of [q[0], q[0] + q[2]]) {
      if (xs.includes(v)) out.push({ axis: "x", posPx: v * cw });
    }
    for (const v of [q[1], q[1] + q[3]]) {
      if (ys.includes(v)) out.push({ axis: "y", posPx: v * ch });
    }
  }
  return out;
}

function ImageBlockBody({
  block,
  edit,
}: {
  block: PortfolioBlock;
  edit: boolean;
}) {
  const hasTransform = Boolean(
    block.src &&
      ((block.zoom ?? 100) > 100 ||
        block.px != null ||
        block.py != null ||
        block.fx ||
        block.fy),
  );
  const px = block.px ?? 50;
  const py = block.py ?? 50;
  const zz = (block.zoom || 100) / 100;

  const boxStyle: CSSProperties = {};
  if (block.rc) {
    boxStyle.borderRadius = block.rc.map((v) => `${v}px`).join(" ");
  } else if (block.rad != null) {
    boxStyle.borderRadius = `${block.rad}px`;
  }
  if (block.op != null) {
    boxStyle.opacity = block.op / 100;
  }
  if (block.src && !hasTransform) {
    boxStyle.backgroundImage = `url("${block.src}")`;
  }

  return (
    <div
      className={cn(
        "rv-pf-in",
        block.fit && "ct",
        !block.src && (edit ? "is-empty" : "is-empty-hidden"),
      )}
      style={boxStyle}
    >
      {block.src && hasTransform && (
        <div
          className="rv-pf-zm"
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage: `url("${block.src}")`,
            backgroundPosition: `${px}% ${py}%`,
            backgroundSize: block.fit ? "contain" : "cover",
            backgroundRepeat: "no-repeat",
            transform: `scale(${block.fx ? -zz : zz}, ${block.fy ? -zz : zz})`,
            transformOrigin:
              block.fx || block.fy ? "50% 50%" : `${px}% ${py}%`,
          }}
        />
      )}
      {!block.src && edit && (
        <div className="rv-pf-ph">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <ImageIcon className="h-6 w-6 opacity-70" />
            <span className="text-[15px] font-medium">+ Add image</span>
            <span className="text-[12px] opacity-65">Click, drop file, or drag from Assets</span>
          </div>
        </div>
      )}
    </div>
  );
}

function TextBlockBody({
  block,
  style,
  info,
  isLandscape,
  autoFitText,
  format,
  editingField,
  onBlurEdit,
}: {
  block: PortfolioBlock;
  style: PortfolioStyle;
  info: StudioInfo;
  isLandscape: boolean;
  autoFitText: boolean;
  format: PortfolioFormat;
  editingField: "t" | "t2" | "n" | null;
  onBlurEdit: (field: "t" | "t2" | "n", value: string) => void;
}) {
  const cardMode =
    block.cs ||
    (style.panel && style.bl > 0 && block.k !== "eb" && block.k !== "tag"
      ? "glass"
      : "");

  const cardStyle: CSSProperties = {};
  if (block.al) cardStyle.textAlign = block.al;

  if (cardMode) {
    const padStr = `var(--cp,14px) calc(var(--cp,14px)*1.4)`;
    if (cardMode === "plain") {
      Object.assign(cardStyle, {
        background: "none",
        border: 0,
        boxShadow: "none",
        padding: 0,
        overflow: "visible",
      });
    } else if (cardMode === "card" || cardMode === "glass") {
      Object.assign(cardStyle, {
        background: "var(--fc)",
        border: style.sw > 0 ? "var(--bd)" : "1px solid rgba(255,255,255,.22)",
        borderRadius: "var(--r)",
        boxShadow: "var(--sd)",
        padding: padStr,
        overflow: "hidden",
      });
      if (cardMode === "glass") {
        const blur = block.bl ?? (style.bl > 0 ? style.bl : 16);
        cardStyle.backdropFilter = `blur(${blur}px) saturate(1.5)`;
        (cardStyle as Record<string, unknown>)["WebkitBackdropFilter"] =
          `blur(${blur}px) saturate(1.5)`;
      }
    } else if (cardMode === "outline") {
      Object.assign(cardStyle, {
        background: "none",
        border: `1.5px solid ${hexToRgba(style.fg, 0.45)}`,
        borderRadius: "var(--r)",
        boxShadow: "none",
        padding: padStr,
      });
    } else if (cardMode === "solid") {
      Object.assign(cardStyle, {
        background: style.c1,
        border: 0,
        borderRadius: "var(--r)",
        boxShadow: "var(--sd)",
        padding: padStr,
      });
    }
  }

  if (block.bg) {
    Object.assign(cardStyle, {
      background: block.bg,
      borderRadius: "var(--r)",
      padding: "16px 18px",
      boxShadow: "none",
      border: 0,
    });
  }

  const textStyle = (isSecondary: boolean): CSSProperties => {
    const s: CSSProperties = {};
    if (block.ff) s.fontFamily = buildFontStack(block.ff);
    if (block.fs) {
      s.fontSize = `${Math.round(block.fs * (isLandscape ? 1 : 0.72))}px`;
    }
    if (block.fw) s.fontWeight = block.fw;
    if (cardMode === "solid") {
      s.color = "#ffffff";
    } else if (block.col && !isSecondary) {
      s.color = block.col;
    }
    if (block.it) s.fontStyle = "italic";
    if (block.un) s.textDecoration = "underline";
    if (block.uc) s.textTransform = "uppercase";
    if (block.ls != null) s.letterSpacing = `${block.ls}px`;
    if (block.lh) s.lineHeight = block.lh;
    return s;
  };

  const fitScale = autoFitText ? block.sf?.[format] : undefined;
  const twStyle: CSSProperties = fitScale
    ? {
        width: `${100 / fitScale}%`,
        transform: `scale(${fitScale})`,
        transformOrigin: "0 0",
      }
    : {};

  const primaryText = resolveBlockText(block, info);
  const glassBlur =
    cardMode === "glass" ? block.bl ?? (style.bl > 0 ? style.bl : 16) : undefined;

  return (
    <div
      className={cn("rv-pf-card", cardMode === "glass" && "rv-pf-card-glass")}
      data-bl={glassBlur}
      data-fc={cardMode === "glass" ? hexToRgba(style.fc, style.fa) : undefined}
      style={cardStyle}
    >
      {block.k === "li" && (
        <div
          className="rv-pf-bd"
          data-f="n"
          contentEditable={editingField === "n"}
          suppressContentEditableWarning
          onBlur={(e) => onBlurEdit("n", e.currentTarget.innerText)}
        >
          {formatListBadge(block, style.num)}
        </div>
      )}
      <div className="rv-pf-tw" style={twStyle}>
        <div
          className="rv-pf-t"
          data-f="t"
          contentEditable={editingField === "t"}
          suppressContentEditableWarning
          style={textStyle(false)}
          onBlur={(e) => onBlurEdit("t", e.currentTarget.innerText)}
        >
          {primaryText}
        </div>
        {(block.k === "h" || block.k === "stat") && (
          <div
            className="rv-pf-t m"
            data-f="t2"
            contentEditable={editingField === "t2"}
            suppressContentEditableWarning
            style={textStyle(true)}
            onBlur={(e) => onBlurEdit("t2", e.currentTarget.innerText)}
          >
            {block.t2 ?? ""}
          </div>
        )}
      </div>
    </div>
  );
}

function BlockFloatingToolbar({
  block,
  style,
  isCrop,
  onPickImage,
  onToggleCrop,
  onUpdate,
  onCycleStyleRadius,
  onDuplicate,
  onDelete,
}: {
  block: PortfolioBlock;
  style: PortfolioStyle;
  isCrop: boolean;
  onPickImage: () => void;
  onToggleCrop: () => void;
  onUpdate: (patch: Partial<PortfolioBlock>) => void;
  onCycleStyleRadius: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const baseFont = block.fs || BLOCK_BASE_FONT_SIZES[block.k as BlockKind] || 21;
  const currentAlign: TextAlign = block.al ?? "";

  return (
    <>
      <span className="rv-pf-tg2">
        {block.k === "img" ? (
          <>
            <button
              type="button"
              title="Rounder corners"
              aria-label="Rounder corners"
              onClick={(e) => {
                e.stopPropagation();
                onCycleStyleRadius();
              }}
            >
              <SquareRoundCorner className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Show whole image / fill"
              aria-label="Show whole image or fill"
              className={cn(block.fit && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ fit: !block.fit || undefined });
              }}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Crop / pan image (or double-click)"
              aria-label="Crop or pan image"
              className={cn(isCrop && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onToggleCrop();
              }}
            >
              <Crop className="h-3.5 w-3.5" />
            </button>
          </>
        ) : block.k !== "div" ? (
          <>
            <button
              type="button"
              title="Bold"
              aria-label="Bold"
              className={cn(block.fw === 700 && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ fw: block.fw === 700 ? undefined : 700 });
              }}
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Italic"
              aria-label="Italic"
              className={cn(block.it && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ it: !block.it || undefined });
              }}
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Underline"
              aria-label="Underline"
              className={cn(block.un && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ un: !block.un || undefined });
              }}
            >
              <Underline className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Uppercase"
              aria-label="Uppercase"
              className={cn(block.uc && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ uc: !block.uc || undefined });
              }}
            >
              <CaseSensitive className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Smaller text"
              aria-label="Smaller text"
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ fs: Math.max(10, baseFont - 4) });
              }}
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Larger text"
              aria-label="Larger text"
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ fs: Math.min(220, baseFont + 4) });
              }}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Align left"
              aria-label="Align left"
              className={cn((currentAlign || "left") === "left" && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ al: undefined });
              }}
            >
              <AlignLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Align center"
              aria-label="Align center"
              className={cn(currentAlign === "center" && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ al: "center" });
              }}
            >
              <AlignCenter className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Align right"
              aria-label="Align right"
              className={cn(currentAlign === "right" && "on")}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ al: "right" });
              }}
            >
              <AlignRight className="h-3.5 w-3.5" />
            </button>
            <input
              type="color"
              aria-label="Text color"
              title="Text color"
              value={block.col || style.fg}
              onChange={(e) => onUpdate({ col: e.target.value })}
            />
          </>
        ) : null}
      </span>
      {block.k === "img" && (
        <button
          type="button"
          title="Replace"
          aria-label="Replace image"
          onClick={(e) => {
            e.stopPropagation();
            onPickImage();
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        type="button"
        title="Duplicate"
        aria-label="Duplicate block"
        onClick={(e) => {
          e.stopPropagation();
          onDuplicate();
        }}
      >
        <Copy className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Delete"
        aria-label="Delete block"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </>
  );
}
