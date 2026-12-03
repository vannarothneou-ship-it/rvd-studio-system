import { loadMediaBlob } from "@/lib/media-store";
import type {
  CaseStudyAspect,
  CaseStudyDoc,
  CaseStudyTheme,
  DesignMedia,
} from "@/lib/store";

interface ThemePalette {
  bg: string;
  bgSoft: string;
  card: string;
  ink: string;
  muted: string;
  accent: string;
  border: string;
}

const THEMES: Record<CaseStudyTheme, ThemePalette> = {
  obsidian: {
    bg: "#161618",
    bgSoft: "#1f1f23",
    card: "#232328",
    ink: "#f4efe6",
    muted: "#a9a398",
    accent: "#e2b857",
    border: "rgba(255,255,255,0.12)",
  },
  paper: {
    bg: "#f7f5f0",
    bgSoft: "#eeebe3",
    card: "#ffffff",
    ink: "#1c1c1e",
    muted: "#64615a",
    accent: "#8a5a0a",
    border: "rgba(28,28,30,0.12)",
  },
  slate: {
    bg: "#101620",
    bgSoft: "#172030",
    card: "#1b2638",
    ink: "#edf2fa",
    muted: "#95a5bd",
    accent: "#59c19c",
    border: "rgba(255,255,255,0.12)",
  },
};

function aspectWidthHeight(aspect: CaseStudyAspect): {
  width: number;
  minHeight: number;
  pageHeight: number;
} {
  if (aspect === "social-4x5") {
    return { width: 1000, minHeight: 1250, pageHeight: 1250 };
  }
  if (aspect === "square-1x1") {
    return { width: 1000, minHeight: 1000, pageHeight: 1000 };
  }
  if (aspect === "slide-16x9") {
    return { width: 1600, minHeight: 900, pageHeight: 900 };
  }
  if (aspect === "story-9x16") {
    return { width: 1000, minHeight: 1778, pageHeight: 1778 };
  }
  return { width: 1000, minHeight: 1414, pageHeight: 1414 };
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const rawParagraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

async function resolveImageElement(
  media: DesignMedia | undefined,
): Promise<HTMLImageElement | null> {
  if (!media || media.kind !== "image") return null;
  let src: string | null = await loadMediaBlob(media.id);
  if (!src) src = media.dataUrl ?? null;
  if (!src) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawImageContained(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
) {
  const scale = Math.min(boxW / img.width, boxH / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = x + (boxW - dw) / 2;
  const dy = y + (boxH - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function drawImageCrop(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
  options: {
    fit?: "contain" | "cover";
    zoom?: number;
    panX?: number;
    panY?: number;
    flipX?: boolean;
  },
) {
  const fitScale =
    options.fit === "cover"
      ? Math.max(boxW / img.width, boxH / img.height)
      : Math.min(boxW / img.width, boxH / img.height);
  const scale = fitScale * Math.max(1, Math.min(2, options.zoom ?? 1));
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  const dx = x + (boxW - drawW) * (0.5 + (options.panX ?? 0) / 100);
  const dy = y + (boxH - drawH) * (0.5 + (options.panY ?? 0) / 100);
  ctx.save();
  if (options.flipX) {
    ctx.translate(x * 2 + boxW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, dx, dy, drawW, drawH);
  ctx.restore();
}

/**
 * Pure TypeScript PDF 1.4 generator packing JPEG page images with exact xref offsets.
 * Zero external dependencies and safely testable in Node.
 */
export function buildPdfFromJpegs(
  pages: { jpegBytes: Uint8Array; width: number; height: number }[],
  metadata: { title?: string; author?: string; subject?: string; creator?: string } = {},
): Uint8Array {
  const enc = new TextEncoder();
  const escapePdfLiteral = (value: string) =>
    value
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)")
      .replace(/[\r\n]/g, " ");
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };

  pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  const offsets: number[] = [0]; // obj 0 free
  const totalPages = Math.max(1, pages.length);

  // Reserve obj 1 = Catalog, obj 2 = Pages
  // Each page uses 3 objects: Page (3 + i*3), Contents (4 + i*3), Image XObject (5 + i*3)
  const pageObjNums: number[] = [];
  for (let i = 0; i < totalPages; i++) {
    pageObjNums.push(3 + i * 3);
  }

  offsets[1] = offset;
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets[2] = offset;
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${totalPages} >>\nendobj\n`,
  );

  for (let i = 0; i < pages.length; i++) {
    const pg = pages[i]!;
    const pageObj = 3 + i * 3;
    const contentObj = 4 + i * 3;
    const imgObj = 5 + i * 3;

    // A4-friendly point width (595.28pt) scaled cleanly to preserve aspect ratio
    const ptW = 595.28;
    const ptH =
      Math.round(((ptW * pg.height) / Math.max(1, pg.width)) * 100) / 100;
    const streamStr = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im0 Do\nQ\n`;

    offsets[pageObj] = offset;
    pushStr(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im0 ${imgObj} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`,
    );

    offsets[contentObj] = offset;
    pushStr(
      `${contentObj} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}endstream\nendobj\n`,
    );

    offsets[imgObj] = offset;
    pushStr(
      `${imgObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.width} /Height ${pg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpegBytes.length} >>\nstream\n`,
    );
    pushBytes(pg.jpegBytes);
    pushStr("\nendstream\nendobj\n");
  }

  const infoObj = 3 + totalPages * 3;
  offsets[infoObj] = offset;
  const pdfTitle = escapePdfLiteral(metadata.title || "RothVan Design Portfolio");
  const pdfAuthor = escapePdfLiteral(metadata.author || "RothVan Design");
  const pdfSubject = escapePdfLiteral(metadata.subject || "Design case study");
  const pdfCreator = escapePdfLiteral(metadata.creator || "RothVan Studio");
  pushStr(
    `${infoObj} 0 obj\n<< /Title (${pdfTitle}) /Author (${pdfAuthor}) /Subject (${pdfSubject}) /Creator (${pdfCreator}) >>\nendobj\n`,
  );

  const xrefOffset = offset;
  const count = offsets.length;
  pushStr(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) {
    const pos = String(offsets[i] ?? 0).padStart(10, "0");
    pushStr(`${pos} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${count} /Root 1 0 R /Info ${infoObj} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const out = new Uint8Array(offset);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(",");
  const base64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function renderCaseStudyMasterCanvas(
  doc: CaseStudyDoc,
  mediaList: DesignMedia[],
  ownerName: string,
): Promise<HTMLCanvasElement> {
  const palette = THEMES[doc.theme] ?? THEMES.obsidian;
  const dims = aspectWidthHeight(doc.aspect);
  const W = dims.width;
  const autoAdapt = doc.smartOptions?.autoAdaptLayout !== false;
  const formatPadding = autoAdapt
    ? doc.aspect === "slide-16x9"
      ? 5.8
      : doc.aspect === "story-9x16"
        ? 7.2
        : 6.8
    : 6.8;
  const paddingPercent = Math.max(4, Math.min(12, doc.pagePadding ?? formatPadding));
  const padX = Math.round(W * (paddingPercent / 100));
  const innerW = W - padX * 2;
  const blockGap = Math.max(0, Math.min(64, doc.blockGap ?? (autoAdapt ? 18 : 24)));
  const cornerRadius = Math.max(0, Math.min(32, doc.cornerRadius ?? 16));
  const headingFamily = doc.headingFont === "sans"
    ? "'Plus Jakarta Sans', Inter, sans-serif"
    : "Georgia, Merriweather, serif";
  const bodyFamily = doc.bodyFont === "serif"
    ? "Georgia, Merriweather, serif"
    : "'Plus Jakarta Sans', Inter, sans-serif";
  const mediaMap = new Map(mediaList.map((m) => [m.id, m]));

  // Preload all needed images
  const imageCache = new Map<string, HTMLImageElement | null>();
  for (const b of doc.blocks) {
    for (const mid of b.mediaIds ?? []) {
      if (!imageCache.has(mid)) {
        imageCache.set(mid, await resolveImageElement(mediaMap.get(mid)));
      }
    }
  }

  // First pass on offscreen canvas to measure exact height
  const probe = document.createElement("canvas");
  probe.width = W;
  probe.height = 400;
  const pCtx = probe.getContext("2d")!;
  const getHeaderFontSize = (
    context: CanvasRenderingContext2D,
    title: string,
  ) => {
    if (doc.smartOptions?.autoFitText === false) return 44;
    let size = 44;
    while (size > 30) {
      context.font = `700 ${size}px ${headingFamily}`;
      if (wrapLines(context, title, innerW).length <= 2) break;
      size -= 2;
    }
    return size;
  };

  let y = 72;
  // Top monogram eyebrow
  y += 38;

  for (const block of doc.blocks) {
    if (block.type === "header") {
      const title = block.title || doc.title || "Case Study";
      const titleSize = getHeaderFontSize(pCtx, title);
      pCtx.font = `700 ${titleSize}px ${headingFamily}`;
      const hLines = wrapLines(pCtx, title, innerW);
      y += hLines.length * (titleSize * 1.22);
      if (block.text) {
        pCtx.font = `500 20px ${bodyFamily}`;
        const sLines = wrapLines(pCtx, block.text, innerW);
        y += 10 + sLines.length * 28;
      }
      y += 28;
    } else if (block.type === "subheader") {
      pCtx.font = `700 28px ${headingFamily}`;
      const lines = wrapLines(pCtx, block.title || "Section", innerW);
      y += 12 + lines.length * 36;
      if (block.text) y += 26;
      y += 14;
    } else if (block.type === "eyebrow") {
      y += 36;
    } else if (block.type === "tag") {
      y += 62;
    } else if (block.type === "list") {
      pCtx.font = `400 20px ${bodyFamily}`;
      const items = (block.text || "").split("\n").filter(Boolean);
      for (const item of items) {
        y += Math.max(1, wrapLines(pCtx, item, innerW - 44).length) * 32 + 8;
      }
      y += 12;
    } else if (block.type === "paragraph") {
      pCtx.font = `400 20px ${bodyFamily}`;
      const lines = wrapLines(pCtx, block.text || "", innerW);
      y += Math.max(1, lines.length) * 32 + 22;
    } else if (block.type === "divider") {
      y += 34;
    } else if (block.type === "metrics" || block.type === "stat") {
      y += 116;
    } else if (block.type === "quote") {
      pCtx.font = `italic 22px ${headingFamily}`;
      const lines = wrapLines(pCtx, block.text || "", innerW - 56);
      y += 44 + lines.length * 32 + 28;
    } else if (block.type === "image") {
      const mid = block.mediaIds?.[0];
      const img = mid ? imageCache.get(mid) : null;
      const boxW = innerW * (Math.max(50, Math.min(100, block.imageWidth ?? 100)) / 100);
      const boxH = block.imageHeight
        ? Math.max(180, Math.min(640, block.imageHeight))
        : img
          ? Math.min(680, Math.max(280, Math.round((boxW * img.height) / Math.max(1, img.width))))
          : 220;
      y += boxH + (block.caption ? 34 : 16) + 20;
    } else if (block.type === "gallery") {
      const ids = (block.mediaIds ?? []).slice(0, 2);
      const colW = (innerW - 22) / 2;
      let maxImgH = 260;
      for (const id of ids) {
        const img = imageCache.get(id);
        if (img) {
          const h = Math.min(
            440,
            Math.max(
              220,
              Math.round((colW * img.height) / Math.max(1, img.width)),
            ),
          );
          if (h > maxImgH) maxImgH = h;
        }
      }
      y += maxImgH + (block.caption ? 34 : 16) + 20;
    }
    y += blockGap;
  }

  y += doc.showFooter === false ? 40 : 88; // footer space
  const totalH = Math.max(dims.minHeight, y);

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d")!;

  // Background
  if (doc.backgroundMode === "gradient") {
    const backgroundGradient = ctx.createLinearGradient(0, 0, W, totalH);
    backgroundGradient.addColorStop(0, doc.gradientStart || palette.bg);
    backgroundGradient.addColorStop(1, doc.gradientEnd || palette.bgSoft);
    ctx.fillStyle = backgroundGradient;
  } else {
    ctx.fillStyle = doc.backgroundColor || palette.bg;
  }
  ctx.fillRect(0, 0, W, totalH);

  // Subtle top glow bar
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, palette.accent);
  grad.addColorStop(1, "transparent");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 6);

  // Header eyebrow bar
  let cy = 62;
  ctx.font = `700 13px ${bodyFamily}`;
  ctx.fillStyle = palette.accent;
  ctx.fillText(
    `${doc.projectGroup || "ROTHVAN DESIGN"} · CASE STUDY`.toUpperCase(),
    padX,
    cy,
  );
  ctx.textAlign = "right";
  ctx.fillStyle = palette.muted;
  ctx.fillText(
    (doc.designType || "DESIGN PORTFOLIO").toUpperCase(),
    W - padX,
    cy,
  );
  ctx.textAlign = "left";
  cy += 42;

  for (const block of doc.blocks) {
    if (block.type === "header") {
      const center = block.align === "center";
      ctx.textAlign = center ? "center" : "left";
      const tx = center ? W / 2 : padX;
      const title = block.title || doc.title || "Case Study";
      const titleSize = getHeaderFontSize(ctx, title);
      ctx.font = `700 ${titleSize}px ${headingFamily}`;
      ctx.fillStyle = palette.ink;
      const hLines = wrapLines(ctx, title, innerW);
      for (const line of hLines) {
        ctx.fillText(line, tx, cy);
        cy += titleSize * 1.22;
      }
      if (block.text) {
        cy += 4;
        ctx.font = `500 20px ${bodyFamily}`;
        ctx.fillStyle = palette.muted;
        const sLines = wrapLines(ctx, block.text, innerW);
        for (const line of sLines) {
          ctx.fillText(line, tx, cy);
          cy += 28;
        }
      }
      ctx.textAlign = "left";
      cy += 24;
    } else if (block.type === "subheader") {
      cy += 8;
      if (block.text) {
        ctx.font = `700 12px ${bodyFamily}`;
        ctx.fillStyle = palette.accent;
        ctx.fillText(block.text.toUpperCase(), padX, cy);
        cy += 24;
      }
      ctx.font = `700 28px ${headingFamily}`;
      ctx.fillStyle = palette.ink;
      const lines = wrapLines(ctx, block.title || "Section", innerW);
      for (const line of lines) {
        ctx.fillText(line, padX, cy);
        cy += 36;
      }
      cy += 12;
    } else if (block.type === "eyebrow") {
      ctx.font = `700 13px ${bodyFamily}`;
      ctx.fillStyle = palette.accent;
      ctx.fillText((block.text || "SECTION").toUpperCase(), padX, cy);
      cy += 34;
    } else if (block.type === "tag") {
      const label = block.text || "Tag";
      ctx.font = `600 14px ${bodyFamily}`;
      const tagW = Math.min(innerW, ctx.measureText(label).width + 36);
      drawRoundedRect(ctx, padX, cy - 22, tagW, 42, cornerRadius);
      ctx.fillStyle = palette.card;
      ctx.globalAlpha = doc.frostedGlass ? 0.82 : 1;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (doc.stroke !== false) {
        if (doc.stroke !== false) {
          ctx.strokeStyle = palette.border;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      ctx.fillStyle = palette.accent;
      ctx.fillText(label, padX + 18, cy + 5);
      cy += 62;
    } else if (block.type === "list") {
      ctx.font = `400 20px ${bodyFamily}`;
      ctx.fillStyle = palette.ink;
      const items = (block.text || "").split("\n").filter(Boolean);
      items.forEach((item, index) => {
        const lines = wrapLines(ctx, item, innerW - 44);
        if (block.listStyle === "plain") {
          ctx.font = `700 16px ${bodyFamily}`;
          ctx.fillStyle = palette.accent;
          ctx.fillText(String(index + 1) + ".", padX, cy);
          ctx.font = `400 20px ${bodyFamily}`;
          ctx.fillStyle = palette.ink;
        } else {
          ctx.beginPath();
          ctx.arc(padX + 8, cy - 7, 4, 0, Math.PI * 2);
          if (block.listStyle === "outline") {
            ctx.strokeStyle = palette.accent;
            ctx.lineWidth = 2;
            ctx.stroke();
          } else {
            ctx.fillStyle = palette.accent;
            ctx.fill();
          }
        }
        for (const line of lines) {
          ctx.fillText(line, padX + 32, cy);
          cy += 32;
        }
        cy += 8;
      });
      cy += 12;
    } else if (block.type === "paragraph") {
      ctx.font = `400 20px ${bodyFamily}`;
      ctx.fillStyle = palette.ink;
      const lines = wrapLines(ctx, block.text || "", innerW);
      for (const line of lines) {
        ctx.fillText(line, padX, cy);
        cy += 32;
      }
      cy += 20;
    } else if (block.type === "divider") {
      if (doc.stroke !== false) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
      ctx.moveTo(padX, cy + 12);
        ctx.lineTo(W - padX, cy + 12);
        ctx.stroke();
      }
      cy += 34;
    } else if (block.type === "metrics") {
      const stats = (block.stats ?? []).slice(0, 4);
      const count = Math.max(1, stats.length);
      const gap = 16;
      const boxW = (innerW - gap * (count - 1)) / count;
      const boxH = 92;
      stats.forEach((st, idx) => {
        const bx = padX + idx * (boxW + gap);
        drawRoundedRect(ctx, bx, cy, boxW, boxH, cornerRadius);
        ctx.fillStyle = palette.card;
        ctx.globalAlpha = doc.frostedGlass ? 0.82 : 1;
        ctx.fill();
        ctx.globalAlpha = 1;
        if (doc.stroke !== false) {
          ctx.strokeStyle = palette.border;
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        ctx.font = `700 11px ${bodyFamily}`;
        ctx.fillStyle = palette.muted;
        ctx.fillText(st.label.toUpperCase(), bx + 16, cy + 30);

        ctx.font = `700 20px ${bodyFamily}`;
        ctx.fillStyle = idx === 0 ? palette.accent : palette.ink;
        const val =
          st.value.length > 20 ? `${st.value.slice(0, 18)}…` : st.value;
        ctx.fillText(val, bx + 16, cy + 64);
      });
      cy += boxH + 24;
    } else if (block.type === "stat") {
      const boxW = Math.min(innerW, 360);
      const boxH = 92;
      drawRoundedRect(ctx, padX, cy, boxW, boxH, cornerRadius);
      ctx.fillStyle = palette.card;
      ctx.fill();
      if (doc.stroke !== false) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.font = `700 11px ${bodyFamily}`;
      ctx.fillStyle = palette.muted;
      ctx.fillText((block.title || "STAT").toUpperCase(), padX + 16, cy + 30);
      ctx.font = `700 24px ${bodyFamily}`;
      ctx.fillStyle = palette.accent;
      ctx.fillText(block.text || "—", padX + 16, cy + 66);
      cy += boxH + 24;
    } else if (block.type === "quote") {
      ctx.font = `italic 22px ${headingFamily}`;
      const lines = wrapLines(ctx, block.text || "", innerW - 56);
      const boxH = 42 + lines.length * 32;
      drawRoundedRect(ctx, padX, cy, innerW, boxH, cornerRadius);
      ctx.fillStyle = palette.bgSoft;
      ctx.globalAlpha = doc.frostedGlass ? 0.82 : 1;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (doc.stroke !== false) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = palette.accent;
      ctx.fillRect(padX, cy + 14, 5, boxH - 28);

      let qy = cy + 32;
      if (block.title) {
        ctx.font = `700 12px ${bodyFamily}`;
        ctx.fillStyle = palette.accent;
        ctx.fillText(block.title.toUpperCase(), padX + 26, qy);
        qy += 26;
      }
      ctx.font = `italic 20px ${headingFamily}`;
      ctx.fillStyle = palette.ink;
      for (const line of lines) {
        ctx.fillText(line, padX + 26, qy);
        qy += 30;
      }
      cy += boxH + 22;
    } else if (block.type === "image") {
      const mid = block.mediaIds?.[0];
      const img = mid ? imageCache.get(mid) : null;
      const boxW = innerW * (Math.max(50, Math.min(100, block.imageWidth ?? 100)) / 100);
      const boxX = padX + (innerW - boxW) / 2;
      const boxH = block.imageHeight
        ? Math.max(180, Math.min(640, block.imageHeight))
        : img
          ? Math.min(680, Math.max(280, Math.round((boxW * img.height) / Math.max(1, img.width))))
          : 220;
      if (doc.shadow !== false) {
        ctx.shadowColor = "rgba(0,0,0,0.18)";
        ctx.shadowBlur = 20;
        ctx.shadowOffsetY = 8;
      }
      drawRoundedRect(ctx, boxX, cy, boxW, boxH, cornerRadius);
      ctx.fillStyle = palette.bgSoft;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      if (doc.stroke !== false) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      if (img) {
        ctx.save();
        const radius = Math.max(0, Math.min(32, block.imageRadius ?? cornerRadius));
        drawRoundedRect(
          ctx,
          boxX + 12,
          cy + 12,
          boxW - 24,
          boxH - 24,
          radius,
        );
        ctx.clip();
        drawImageCrop(ctx, img, boxX + 12, cy + 12, boxW - 24, boxH - 24, {
          fit: block.imageFit ?? "contain",
          zoom: block.imageZoom ?? 1,
          panX: block.imageX ?? 0,
          panY: block.imageY ?? 0,
          flipX: block.imageFlipX ?? false,
        });
        ctx.restore();
      } else {
        ctx.font = `500 16px ${bodyFamily}`;
        ctx.fillStyle = palette.muted;
        ctx.textAlign = "center";
        ctx.fillText("Visual mockup slot", boxX + boxW / 2, cy + boxH / 2);
        ctx.textAlign = "left";
      }
      cy += boxH + 14;
      if (block.caption && block.showCaption !== false) {
        ctx.font = `500 14px ${bodyFamily}`;
        ctx.fillStyle = palette.muted;
        ctx.fillText(block.caption, padX, cy + 12);
        cy += 26;
      }
      cy += 16;
    } else if (block.type === "gallery") {
      const ids = (block.mediaIds ?? []).slice(0, 2);
      const gap = 22;
      const colW = (innerW - gap) / 2;
      let maxImgH = 260;
      for (const id of ids) {
        const img = imageCache.get(id);
        if (img) {
          const h = Math.min(
            440,
            Math.max(
              220,
              Math.round((colW * img.height) / Math.max(1, img.width)),
            ),
          );
          if (h > maxImgH) maxImgH = h;
        }
      }
      for (let i = 0; i < 2; i++) {
        const gx = padX + i * (colW + gap);
        drawRoundedRect(ctx, gx, cy, colW, maxImgH, 18);
        ctx.fillStyle = palette.bgSoft;
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.stroke();
        const mid = ids[i];
        const img = mid ? imageCache.get(mid) : null;
        if (img) {
          ctx.save();
          drawRoundedRect(ctx, gx + 10, cy + 10, colW - 20, maxImgH - 20, 12);
          ctx.clip();
          drawImageContained(
            ctx,
            img,
            gx + 10,
            cy + 10,
            colW - 20,
            maxImgH - 20,
          );
          ctx.restore();
        } else {
          ctx.font = `500 14px ${bodyFamily}`;
          ctx.fillStyle = palette.muted;
          ctx.textAlign = "center";
          ctx.fillText(`Image ${i + 1}`, gx + colW / 2, cy + maxImgH / 2);
          ctx.textAlign = "left";
        }
      }
      cy += maxImgH + 14;
      if (block.caption && block.showCaption !== false) {
        ctx.font = `500 14px ${bodyFamily}`;
        ctx.fillStyle = palette.muted;
        ctx.fillText(block.caption, padX, cy + 12);
        cy += 26;
      }
      cy += 16;
    }
    cy += blockGap;
  }

  if (doc.showFooter !== false) {
    const fy = totalH - 42;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, fy - 24);
    ctx.lineTo(W - padX, fy - 24);
    ctx.stroke();

    ctx.font = `600 13px ${bodyFamily}`;
    ctx.fillStyle = palette.muted;
    ctx.fillText(
      `Prepared by ${doc.preparedBy || ownerName || "RothVan Design"}`,
      padX,
      fy,
    );
    ctx.textAlign = "right";
    ctx.fillStyle = palette.accent;
    ctx.fillText([doc.projectGroup || doc.studioName || "RothVan Studio", doc.studioWebsite].filter(Boolean).join(" · "), W - padX, fy);
    ctx.textAlign = "left";
  }

  return canvas;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStoredFiles(
  files: { name: string; bytes: Uint8Array }[],
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;
  let centralSize = 0;
  const write16 = (view: DataView, offset: number, value: number) =>
    view.setUint16(offset, value, true);
  const write32 = (view: DataView, offset: number, value: number) =>
    view.setUint32(offset, value >>> 0, true);

  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.bytes);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    write32(localView, 0, 0x04034b50);
    write16(localView, 4, 20);
    write16(localView, 6, 0);
    write16(localView, 8, 0);
    write32(localView, 14, crc);
    write32(localView, 18, file.bytes.length);
    write32(localView, 22, file.bytes.length);
    write16(localView, 26, name.length);
    local.set(name, 30);
    localParts.push(local, file.bytes);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    write32(centralView, 0, 0x02014b50);
    write16(centralView, 4, 20);
    write16(centralView, 6, 20);
    write16(centralView, 8, 0);
    write16(centralView, 10, 0);
    write32(centralView, 16, crc);
    write32(centralView, 20, file.bytes.length);
    write32(centralView, 24, file.bytes.length);
    write16(centralView, 28, name.length);
    write32(centralView, 42, localOffset);
    central.set(name, 46);
    centralParts.push(central);
    localOffset += local.length + file.bytes.length;
    centralSize += central.length;
  }

  const centralOffset = localOffset;
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  write32(endView, 0, 0x06054b50);
  write16(endView, 8, files.length);
  write16(endView, 10, files.length);
  write32(endView, 12, centralSize);
  write32(endView, 16, centralOffset);
  const parts = [...localParts, ...centralParts, end];
  const result = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

export async function downloadCaseStudy(
  doc: CaseStudyDoc,
  mediaList: DesignMedia[],
  ownerName: string,
  format: "png" | "jpeg" | "pdf",
): Promise<void> {
  const documentPages = doc.pages?.length
    ? doc.pages
    : [{ id: "page-1", title: "Page 1", blocks: doc.blocks }];
  const masters = await Promise.all(
    documentPages.map((page) =>
      renderCaseStudyMasterCanvas(
        { ...doc, blocks: page.blocks },
        mediaList,
        ownerName,
      ),
    ),
  );
  const slug =
    (doc.title || "case-study")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "case-study";

  const triggerHref = (href: string, filename: string, revoke = false) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (revoke) {
      setTimeout(() => URL.revokeObjectURL(href), 1500);
    }
  };

  if (format === "png" || format === "jpeg") {
    const mime = format === "png" ? "image/png" : "image/jpeg";
    const extension = format === "png" ? "png" : "jpg";
    const files = masters.map((master, index) => ({
      name: `${slug}-page-${String(index + 1).padStart(2, "0")}.${extension}`,
      bytes: dataUrlToUint8Array(master.toDataURL(mime, 0.92)),
    }));
    if (files.length === 1) {
      const safeBytes = new Uint8Array(files[0]!.bytes.byteLength);
      safeBytes.set(files[0]!.bytes);
      const href = URL.createObjectURL(
        new Blob([safeBytes.buffer], { type: mime }),
      );
      triggerHref(href, files[0]!.name, true);
    } else {
      const archive = zipStoredFiles(files);
      const safeArchive = new Uint8Array(archive.byteLength);
      safeArchive.set(archive);
      const href = URL.createObjectURL(
        new Blob([safeArchive.buffer], { type: "application/zip" }),
      );
      triggerHref(href, `${slug}-portfolio-pages.zip`, true);
    }
    return;
  }

  const pages: { jpegBytes: Uint8Array; width: number; height: number }[] = [];
  for (const master of masters) {
    const pageH = aspectWidthHeight(doc.aspect).pageHeight;
    for (let sy = 0; sy < master.height; sy += pageH) {
      const sliceH = Math.min(pageH, master.height - sy);
      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = master.width;
      pageCanvas.height = sliceH;
      const pCtx = pageCanvas.getContext("2d")!;
      pCtx.drawImage(
        master,
        0,
        sy,
        master.width,
        sliceH,
        0,
        0,
        master.width,
        sliceH,
      );
      const jpgDataUrl = pageCanvas.toDataURL("image/jpeg", 0.92);
      pages.push({
        jpegBytes: dataUrlToUint8Array(jpgDataUrl),
        width: pageCanvas.width,
        height: pageCanvas.height,
      });
    }
  }

  const pdfBytes = buildPdfFromJpegs(pages, {
    title: doc.pdfTitle || doc.title,
    author: doc.pdfAuthor || doc.preparedBy || ownerName,
    subject: doc.pdfSubject || doc.projectGroup,
    creator: doc.studioName || ownerName,
  });
  const safeBytes = new Uint8Array(pdfBytes.byteLength);
  safeBytes.set(pdfBytes);
  const blob = new Blob([safeBytes.buffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  triggerHref(url, `${slug}-case-study.pdf`, true);
}
