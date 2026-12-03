import { FORMAT_META, SOCIAL_EXPORT_SIZES } from "./layout-engine";
import { STUDIO_FONTS } from "./templates";
import type {
  ExportPageScope,
  PortfolioFormat,
  PortfolioPage,
  PortfolioStyle,
  SocialExportFormat,
  SocialExportLayoutMode,
  StudioInfo,
} from "./types";

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Strip CSS rules containing unsupported color functions (`oklch`, `oklab`, `color-mix`)
 * in the cloned export document so html2canvas renders `.rv-pf-page` cleanly inside a Tailwind v4 app.
 */
function sanitizeClonedDocForCanvas(clonedDoc: Document): void {
  const root = clonedDoc.documentElement;
  root.style.colorScheme = "normal";

  const sheets = Array.from(clonedDoc.querySelectorAll('style, link[rel="stylesheet"]'));
  for (const node of sheets) {
    if (node.tagName === "STYLE" && /oklch|oklab|color-mix\(/i.test(node.textContent ?? "")) {
      node.textContent = (node.textContent ?? "").replace(
        /[^;{}]*(?:oklch|oklab|color-mix)\([^;{}]*;?/gi,
        "",
      );
    }
  }
}

async function renderPageNodeWithGlassBlur(
  pageNode: HTMLElement,
  scale: number,
  bgColorFallback: string,
): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import("html2canvas");

  const capture = (el: HTMLElement) =>
    html2canvas(el, {
      scale,
      useCORS: true,
      backgroundColor: bgColorFallback || null,
      logging: false,
      onclone: sanitizeClonedDocForCanvas,
    });

  const glassCards = Array.from(
    pageNode.querySelectorAll<HTMLElement>(".rv-pf-card-glass"),
  );
  if (glassCards.length === 0) {
    return capture(pageNode);
  }

  // First pass without frosted glass cards so we capture the crisp underlying artwork/mesh
  const prevVis = glassCards.map((c) => c.style.visibility);
  glassCards.forEach((c) => {
    c.style.visibility = "hidden";
  });
  const baseCanvas = await capture(pageNode);
  glassCards.forEach((c, idx) => {
    c.style.visibility = prevVis[idx] ?? "";
  });

  const hostRect = pageNode.getBoundingClientRect();
  const ratio = baseCanvas.width / Math.max(1, hostRect.width);

  glassCards.forEach((card) => {
    const r = card.getBoundingClientRect();
    const blurAmt = Number(card.dataset["bl"] || 16);
    const factor = 1 + blurAmt / 3;
    const tmp = document.createElement("canvas");
    tmp.width = Math.max(4, Math.round((r.width * ratio) / factor));
    tmp.height = Math.max(4, Math.round((r.height * ratio) / factor));
    const tCtx = tmp.getContext("2d");
    if (!tCtx) return;
    tCtx.drawImage(
      baseCanvas,
      (r.left - hostRect.left) * ratio,
      (r.top - hostRect.top) * ratio,
      r.width * ratio,
      r.height * ratio,
      0,
      0,
      tmp.width,
      tmp.height,
    );
    const fc = card.dataset["fc"] || "rgba(255,255,255,0.12)";
    card.style.backdropFilter = "none";
    card.style.setProperty("-webkit-backdrop-filter", "none");
    card.style.background = `linear-gradient(${fc},${fc}),url(${tmp.toDataURL("image/jpeg", 0.9)}) center/100% 100%`;
  });

  return capture(pageNode);
}

export async function waitForStudioFonts(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  await Promise.all(
    STUDIO_FONTS.map((f) => document.fonts.load(`16px "${f}"`).catch(() => null)),
  );
  await document.fonts.ready.catch(() => null);
}

export async function exportPortfolioPdf(options: {
  pages: PortfolioPage[];
  format: PortfolioFormat;
  style: PortfolioStyle;
  info: StudioInfo;
  renderPageIntoHost: (
    pageIndex: number,
    host: HTMLElement,
    adaptiveSize: null,
  ) => Promise<HTMLElement>;
  onProgress?: (msg: string) => void;
}): Promise<void> {
  const { pages, format, style, info, renderPageIntoHost, onProgress } = options;
  onProgress?.("Loading fonts…");
  await waitForStudioFonts();

  const { jsPDF } = await import("jspdf");
  const [, , width, height] = FORMAT_META[format];
  const orient = width > height ? "l" : "p";

  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;left:-99999px;top:0;pointer-events:none;z-index:-1;";
  document.body.appendChild(host);

  try {
    const pdf = new jsPDF({
      orientation: orient,
      unit: "px",
      format: [width, height],
      hotfixes: ["px_scaling"],
      compress: true,
    });
    pdf.setProperties({
      title: info.doctitle || `${info.studio || "RothVan"} – Portfolio`,
      subject: info.subject,
      author: info.author || info.studio,
      keywords: info.keywords,
      creator: "RothVan Portfolio Studio",
    });

    for (let i = 0; i < pages.length; i++) {
      onProgress?.(`Rendering page ${i + 1} of ${pages.length}…`);
      host.innerHTML = "";
      const pageEl = await renderPageIntoHost(i, host, null);
      const canvas = await renderPageNodeWithGlassBlur(pageEl, 1.5, style.c0);
      if (i > 0) pdf.addPage([width, height], orient);
      pdf.addImage(
        canvas.toDataURL("image/jpeg", 0.92),
        "JPEG",
        0,
        0,
        width,
        height,
      );
    }

    const base = (info.studio || "portfolio").trim().replace(/\s+/g, "-");
    const blob = pdf.output("blob");
    triggerBlobDownload(blob, `${base}-portfolio.pdf`);
    onProgress?.("PDF ready");
  } finally {
    host.remove();
  }
}

export async function exportPortfolioSocialImages(options: {
  pages: PortfolioPage[];
  activePageIndex: number;
  format: PortfolioFormat;
  style: PortfolioStyle;
  info: StudioInfo;
  imageFormat: Exclude<SocialExportFormat, "pdf">;
  sizeIndex: number;
  layoutMode: SocialExportLayoutMode;
  scope: ExportPageScope;
  renderPageIntoHost: (
    pageIndex: number,
    host: HTMLElement,
    adaptiveSize: [number, number] | null,
  ) => Promise<HTMLElement>;
  onProgress?: (msg: string) => void;
}): Promise<void> {
  const {
    pages,
    activePageIndex,
    format,
    style,
    info,
    imageFormat,
    sizeIndex,
    layoutMode,
    scope,
    renderPageIntoHost,
    onProgress,
  } = options;

  onProgress?.("Loading fonts…");
  await waitForStudioFonts();

  const [, , pageW, pageH] = FORMAT_META[format];
  const sizeSpec = SOCIAL_EXPORT_SIZES[sizeIndex] ?? SOCIAL_EXPORT_SIZES[0]!;
  const targetW = sizeSpec[1] || pageW;
  const targetH = sizeSpec[2] || pageH;
  const isAdapt = Boolean(sizeSpec[1] && layoutMode === "adapt");
  const adaptedH = isAdapt ? Math.round((pageW * targetH) / targetW) : pageH;

  const indices =
    scope === "all"
      ? pages.map((_, idx) => idx)
      : [Math.min(Math.max(0, activePageIndex), Math.max(0, pages.length - 1))];

  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;left:-99999px;top:0;pointer-events:none;z-index:-1;";
  document.body.appendChild(host);

  const ext = imageFormat === "jpg" ? "jpg" : "png";
  const mime = imageFormat === "jpg" ? "image/jpeg" : "image/png";

  try {
    const blobs: Blob[] = [];
    for (const pageIdx of indices) {
      onProgress?.(`Rendering ${blobs.length + 1} of ${indices.length}…`);
      host.innerHTML = "";
      const pageEl = await renderPageIntoHost(
        pageIdx,
        host,
        isAdapt ? [pageW, adaptedH] : null,
      );
      const scale = isAdapt
        ? targetW / pageW
        : Math.min(3, Math.max(1, targetW / pageW, targetH / pageH));
      const rendered = await renderPageNodeWithGlassBlur(pageEl, scale, style.c0);

      const out = document.createElement("canvas");
      out.width = targetW;
      out.height = targetH;
      const ctx = out.getContext("2d");
      if (!ctx) continue;

      ctx.fillStyle = style.c0;
      ctx.fillRect(0, 0, targetW, targetH);

      const fitFn = layoutMode === "fill" && !isAdapt ? Math.max : Math.min;
      const fitScale = fitFn(
        targetW / rendered.width,
        targetH / rendered.height,
      );
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        rendered,
        (targetW - rendered.width * fitScale) / 2,
        (targetH - rendered.height * fitScale) / 2,
        rendered.width * fitScale,
        rendered.height * fitScale,
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        out.toBlob((b) => resolve(b), mime, 0.92),
      );
      if (blob) blobs.push(blob);
    }

    const base = (info.studio || "portfolio").trim().replace(/\s+/g, "-");
    if (blobs.length === 1) {
      triggerBlobDownload(blobs[0]!, `${base}-${indices[0]! + 1}.${ext}`);
    } else if (blobs.length > 1) {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      blobs.forEach((b, j) => {
        zip.file(
          `${base}-${String(indices[j]! + 1).padStart(2, "0")}.${ext}`,
          b,
        );
      });
      const zipBlob = await zip.generateAsync({ type: "blob" });
      triggerBlobDownload(zipBlob, `${base}-social.zip`);
    }
    onProgress?.("Images ready");
  } finally {
    host.remove();
  }
}
