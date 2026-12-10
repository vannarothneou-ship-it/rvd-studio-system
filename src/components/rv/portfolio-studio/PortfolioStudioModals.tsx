import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Portal, useOverlayFocus } from "@/components/rv/ui";
import {
  FORMAT_META,
  SOCIAL_EXPORT_SIZES,
} from "@/lib/portfolio-studio/layout-engine";
import type {
  ExportPageScope,
  PortfolioFormat,
  PortfolioPage,
  PortfolioStyle,
  SocialExportFormat,
  SocialExportLayoutMode,
  StudioInfo,
} from "@/lib/portfolio-studio/types";
import { PortfolioPageCanvas } from "./PortfolioPageCanvas";

export function PortfolioExportModal({
  open,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (opts: {
    format: SocialExportFormat;
    sizeIndex: number;
    layoutMode: SocialExportLayoutMode;
    scope: ExportPageScope;
  }) => void;
}) {
  const [exportFormat, setExportFormat] = useState<SocialExportFormat>("pdf");
  const [sizeIndex, setSizeIndex] = useState(0);
  const [layoutMode, setLayoutMode] = useState<SocialExportLayoutMode>("adapt");
  const [scope, setScope] = useState<ExportPageScope>("all");
  const dialogRef = useRef<HTMLDivElement>(null);
  useOverlayFocus(open, onClose, dialogRef);

  if (!open) return null;

  return (
    <Portal>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Export portfolio"
        onClick={onClose}
        className="fixed inset-0 z-[120] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-2xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl"
        >
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-display text-base font-semibold">
              Export portfolio
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close export modal"
              className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Format</span>
              <select
                value={exportFormat}
                onChange={(e) =>
                  setExportFormat(e.target.value as SocialExportFormat)
                }
                className="field min-h-[38px] max-w-[230px] text-base sm:text-xs"
              >
                <option value="pdf">PDF — High-DPI Crisp (instant download)</option>
                <option value="pdf-vector">
                  PDF — Vector Text (selectable · Save as PDF)
                </option>
                <option value="png">PNG images (social)</option>
                <option value="jpg">JPG images (social)</option>
              </select>
            </label>

            {exportFormat !== "pdf" && exportFormat !== "pdf-vector" && (
              <>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Size</span>
                  <select
                    value={sizeIndex}
                    onChange={(e) => setSizeIndex(Number(e.target.value))}
                    className="field min-h-[38px] max-w-[230px] text-base sm:text-xs"
                  >
                    {SOCIAL_EXPORT_SIZES.map(([label, w, h], idx) => (
                      <option key={label} value={idx}>
                        {label}
                        {w ? ` · ${w}×${h}` : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Layout</span>
                  <select
                    value={layoutMode}
                    onChange={(e) =>
                      setLayoutMode(e.target.value as SocialExportLayoutMode)
                    }
                    className="field min-h-[38px] max-w-[230px] text-base sm:text-xs"
                  >
                    <option value="adapt">
                      Adapt layout to size (recommended)
                    </option>
                    <option value="fit">Keep page, fit inside</option>
                    <option value="fill">Keep page, crop to fill</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Pages</span>
                  <select
                    value={scope}
                    onChange={(e) =>
                      setScope(e.target.value as ExportPageScope)
                    }
                    className="field min-h-[38px] max-w-[230px] text-base sm:text-xs"
                  >
                    <option value="all">All pages</option>
                    <option value="cur">Current page only</option>
                  </select>
                </label>
              </>
            )}

            <p className="rounded-xl border border-border/60 bg-background/50 p-3 text-[0.72rem] leading-relaxed text-muted-foreground">
              {exportFormat === "pdf"
                ? "High-DPI 2.5× lossless PNG PDF: razor-sharp typography with zero JPEG compression artifacts, exact dimensions, and embedded studio metadata."
                : exportFormat === "pdf-vector"
                  ? "Vector Text PDF: opens your browser's native Print-to-PDF engine at exact slide dimensions for 100% selectable, infinitely sharp English & Khmer text."
                  : "Multiple social images are bundled automatically into one ZIP archive. Instagram carousels support up to 20 images."}
            </p>
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-border bg-surface-2 px-4 text-xs font-medium text-foreground hover:border-foreground/40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onConfirm({
                  format: exportFormat,
                  sizeIndex,
                  layoutMode,
                  scope,
                })
              }
              className="min-h-[40px] rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50"
            >
              {busy ? "Exporting…" : "Export"}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

export function PortfolioPreviewOverlay({
  open,
  pages,
  format,
  style,
  info,
  blurredBgUrl,
  autoAdapt,
  autoFitText,
  onClose,
}: {
  open: boolean;
  pages: PortfolioPage[];
  format: PortfolioFormat;
  style: PortfolioStyle;
  info: StudioInfo;
  blurredBgUrl: string | null;
  autoAdapt: boolean;
  autoFitText: boolean;
  onClose: () => void;
}) {
  const [pageIdx, setPageIdx] = useState(0);
  const [viewport, setViewport] = useState({ w: 1200, h: 800 });
  const containerRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useOverlayFocus(open, onClose, dialogRef);

  useEffect(() => {
    if (!open) return;
    setPageIdx(0);
    const updateSize = () =>
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, [open]);

  const goTo = (delta: number) => {
    setPageIdx((prev) => {
      const next = Math.max(0, Math.min(pages.length - 1, prev + delta));
      const child = containerRef.current?.children[next] as
        | HTMLElement
        | undefined;
      child?.scrollIntoView({ behavior: "smooth", block: "center" });
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "p") {
        e.preventDefault();
        onClose();
      } else if (
        e.key === "ArrowDown" ||
        e.key === "ArrowRight" ||
        e.key === "PageDown" ||
        e.key === " "
      ) {
        e.preventDefault();
        goTo(1);
      } else if (
        e.key === "ArrowUp" ||
        e.key === "ArrowLeft" ||
        e.key === "PageUp"
      ) {
        e.preventDefault();
        goTo(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!open) return null;

  const [, , W, H] = FORMAT_META[format];
  const scale = Math.min((viewport.w - 32) / W, (viewport.h - 96) / H);

  return (
    <Portal>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Full screen portfolio preview"
        className="fixed inset-0 z-[130] bg-background"
      >
        <div
          ref={containerRef}
          className="h-screen snap-y snap-mandatory overflow-y-auto"
        >
          {pages.map((page, idx) => (
            <div
              key={page.id}
              className="grid min-h-screen snap-center place-items-center p-4"
            >
              <div
                className="relative overflow-hidden rounded-md shadow-2xl"
                style={{ width: `${W * scale}px`, height: `${H * scale}px` }}
              >
                <PortfolioPageCanvas
                  page={page}
                  pageIndex={idx}
                  format={format}
                  style={style}
                  info={info}
                  blurredBgUrl={blurredBgUrl}
                  scale={scale}
                  edit={false}
                  selectedBlockId={null}
                  cropBlockId={null}
                  autoAdapt={autoAdapt}
                  autoFitText={autoFitText}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="glass-strong fixed bottom-4 left-1/2 z-[140] flex -translate-x-1/2 items-center gap-1 rounded-2xl px-2 py-1.5 opacity-85 transition-opacity hover:opacity-100">
          <button
            type="button"
            title="Previous page"
            aria-label="Previous page"
            onClick={() => goTo(-1)}
            disabled={pageIdx <= 0}
            className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface-2 disabled:opacity-35"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <span className="px-2 text-xs font-medium text-muted-foreground">
            {pageIdx + 1} / {pages.length}
          </span>
          <button
            type="button"
            title="Next page"
            aria-label="Next page"
            onClick={() => goTo(1)}
            disabled={pageIdx >= pages.length - 1}
            className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface-2 disabled:opacity-35"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Exit preview (Esc)"
            onClick={onClose}
            className="ml-1 inline-flex h-9 items-center gap-1 rounded-xl bg-surface-2 px-3 text-xs font-medium text-foreground hover:bg-accent"
          >
            <X className="h-3.5 w-3.5" />
            <span>Exit</span>
          </button>
        </div>
      </div>
    </Portal>
  );
}
