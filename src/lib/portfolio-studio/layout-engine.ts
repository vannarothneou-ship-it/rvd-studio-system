import type { DB } from "@/lib/domain/types";
import { designOutputSummary } from "@/lib/store";
import type {
  BlockKind,
  GridRect,
  PortfolioBlock,
  PortfolioFormat,
  PortfolioPage,
  PortfolioStyle,
  StudioBindKey,
  StudioInfo,
} from "./types";

export const FORMAT_META: Record<
  PortfolioFormat,
  readonly [cols: number, rows: number, width: number, height: number]
> = {
  L: [24, 12, 1600, 900],
  P: [12, 18, 1000, 1414],
  S: [12, 12, 1000, 1000],
  F: [12, 15, 1000, 1250],
  T: [12, 21, 1000, 1778],
};

export const FORMAT_NAMES: Record<PortfolioFormat, string> = {
  L: "Horizontal",
  P: "Vertical",
  S: "Square",
  F: "Portrait 4:5",
  T: "Story 9:16",
};

export const BLOCK_BASE_FONT_SIZES: Partial<Record<BlockKind, number>> = {
  eb: 18,
  h: 60,
  p: 21,
  li: 23,
  tag: 18,
  stat: 84,
};

export const SOCIAL_EXPORT_SIZES: readonly [
  label: string,
  width: number,
  height: number,
][] = [
  ["Original page size", 0, 0],
  ["Instagram post 1:1", 1080, 1080],
  ["Instagram portrait 4:5", 1080, 1350],
  ["Story / Reels 9:16", 1080, 1920],
  ["LinkedIn / Facebook 1.91:1", 1200, 627],
  ["Pinterest 2:3", 1000, 1500],
  ["Behance 4:3", 1600, 1200],
];

export function uid6(): string {
  return Math.random().toString(36).slice(2, 8);
}

export function getFormatDims(fmt: PortfolioFormat): readonly [number, number] {
  const [cols, rows] = FORMAT_META[fmt];
  return [cols, rows];
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex?.trim().startsWith("#") ? hex.trim().slice(1) : "000000";
  const normalized =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const n = Number.parseInt(normalized, 16);
  if (Number.isNaN(n)) return `rgba(0,0,0,${alpha})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export function buildFontStack(name: string): string {
  return `'${name}','Kantumruy Pro','Noto Sans Khmer',sans-serif`;
}

export function buildPageBackgroundStyle(
  st: PortfolioStyle,
  blurredBgDataUrl: string | null,
): Record<string, string> {
  if (st.bgm === "mesh") {
    return {
      backgroundColor: st.c0,
      backgroundImage: `radial-gradient(circle at 12% 8%,${st.c1},${hexToRgba(st.c1, 0)} 55%),radial-gradient(circle at 92% 14%,${st.c2},${hexToRgba(st.c2, 0)} 50%),radial-gradient(circle at 58% 100%,${st.c3},${hexToRgba(st.c3, 0)} 55%)`,
    };
  }
  if (st.bgm === "grad") {
    return {
      backgroundColor: st.c0,
      backgroundImage: `linear-gradient(135deg,${st.c1},${st.c2})`,
    };
  }
  if (st.bgm === "image" && blurredBgDataUrl) {
    return {
      backgroundColor: st.c0,
      backgroundImage: `url("${blurredBgDataUrl}")`,
      backgroundSize: "cover",
      backgroundPosition: "center",
    };
  }
  return {
    backgroundColor: st.c0,
  };
}

export function rectsOverlap(a: GridRect, b: GridRect): boolean {
  return (
    a[0] < b[0] + b[2] - 0.01 &&
    b[0] < a[0] + a[2] - 0.01 &&
    a[1] < b[1] + b[3] - 0.01 &&
    b[1] < a[1] + a[3] - 0.01
  );
}

export function intersectionArea(a: GridRect, b: GridRect): number {
  const ix = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  return ix * iy;
}

export function findFreeSpot(
  page: PortfolioPage,
  fmt: PortfolioFormat,
  w: number,
  h: number,
): GridRect {
  const [cols, rows] = getFormatDims(fmt);
  const others = page.blocks
    .map((o) => o.g[fmt])
    .filter((g): g is GridRect => Boolean(g));

  for (let y = 0; y + h <= rows + 0.001; y += 0.5) {
    for (let x = 0; x + w <= cols + 0.001; x += 0.5) {
      const candidate: GridRect = [x, y, w, h];
      if (!others.some((o) => rectsOverlap(candidate, o))) {
        return candidate;
      }
    }
  }
  return [0, 0, Math.min(w, cols), Math.min(h, rows)];
}

export function cloneBlocks(blocks: PortfolioBlock[]): PortfolioBlock[] {
  return blocks.map((b) => ({
    ...structuredClone(b),
    id: uid6(),
  }));
}

export function stripImagesFromBlocks(
  blocks: PortfolioBlock[],
): PortfolioBlock[] {
  return blocks.map((b) => {
    const copy = structuredClone(b);
    delete copy.src;
    return copy;
  });
}

export function formatListBadge(
  block: Pick<PortfolioBlock, "n">,
  numStyle: PortfolioStyle["num"],
): string {
  const raw = String(block.n ?? "");
  return numStyle === "plain" && /^\d$/.test(raw) ? `0${raw}` : raw;
}

export function getStudioBindValue(
  info: StudioInfo,
  bind: StudioBindKey,
): string {
  if (bind.startsWith("svc")) {
    const idx = Number(bind.slice(3));
    return info.services.split("\n")[idx] ?? "";
  }
  if (bind === "contact") {
    return [info.location, info.email, info.phone, info.web, info.social]
      .filter(Boolean)
      .join("\n");
  }
  const value = info[bind as keyof StudioInfo];
  return typeof value === "string" ? value : String(value ?? "");
}

export function setStudioBindValue(
  info: StudioInfo,
  bind: StudioBindKey,
  value: string,
): { nextInfo: StudioInfo; updated: boolean } {
  if (bind === "contact") {
    return { nextInfo: info, updated: false };
  }
  if (bind.startsWith("svc")) {
    const idx = Number(bind.slice(3));
    const lines = info.services.split("\n");
    lines[idx] = value;
    return {
      nextInfo: { ...info, services: lines.join("\n") },
      updated: true,
    };
  }
  return {
    nextInfo: { ...info, [bind]: value },
    updated: true,
  };
}

export function resolveBlockText(
  block: PortfolioBlock,
  info: StudioInfo,
): string {
  return block.bind ? getStudioBindValue(info, block.bind) : (block.t ?? "");
}

function estimateLines(text: string | undefined, charsPerLine: number): number {
  return String(text || "")
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
}

/**
 * Expand unlocked image blocks into adjacent empty grid cells (0.5 step).
 * Mutates block rects on the cloned page returned.
 */
export function packFillPageImages(
  page: PortfolioPage,
  fmt: PortfolioFormat,
  skipIds: Set<string> = new Set(),
  force = false,
): PortfolioPage {
  const [cols, rows] = getFormatDims(fmt);
  const nextBlocks = page.blocks.map((b) => ({
    ...b,
    ...(force ? { lock: undefined } : {}),
    g: { ...b.g },
  }));

  if (force) {
    nextBlocks.forEach((b) => {
      delete b.lock;
    });
  }

  const imgs = nextBlocks.filter(
    (b) => b.k === "img" && !b.lock && !skipIds.has(b.id),
  );

  const probes: Array<(g: GridRect) => GridRect> = [
    (g) => [g[0] + g[2], g[1], 0.5, g[3]],
    (g) => [g[0], g[1] + g[3], g[2], 0.5],
    (g) => [g[0] - 0.5, g[1], 0.5, g[3]],
    (g) => [g[0], g[1] - 0.5, g[2], 0.5],
  ];
  const grows: Array<(g: GridRect) => GridRect> = [
    (g) => [g[0], g[1], g[2] + 0.5, g[3]],
    (g) => [g[0], g[1], g[2], g[3] + 0.5],
    (g) => [g[0] - 0.5, g[1], g[2] + 0.5, g[3]],
    (g) => [g[0], g[1] - 0.5, g[2], g[3] + 0.5],
  ];

  let changed = true;
  let guard = 0;
  while (changed && guard++ < 400) {
    changed = false;
    for (const imgBlock of imgs) {
      let rect = imgBlock.g[fmt];
      if (!rect) continue;
      const others = nextBlocks
        .filter((o) => o.id !== imgBlock.id)
        .map((o) => o.g[fmt])
        .filter((g): g is GridRect => Boolean(g));

      for (let dir = 0; dir < 4; dir++) {
        const probeRect = probes[dir]!(rect);
        if (
          probeRect[0] < -0.01 ||
          probeRect[1] < -0.01 ||
          probeRect[0] + probeRect[2] > cols + 0.01 ||
          probeRect[1] + probeRect[3] > rows + 0.01 ||
          others.some((o) => rectsOverlap(probeRect, o))
        ) {
          continue;
        }
        rect = grows[dir]!(rect);
        imgBlock.g[fmt] = rect;
        changed = true;
      }
    }
  }

  return { ...page, blocks: nextBlocks };
}

/**
 * Rebuilds a page band-by-band from its Vertical ("P") layout for Square, 4:5, and Story formats.
 */
export function reflowPageFromPortrait(
  page: PortfolioPage,
  fmt: PortfolioFormat,
  st: PortfolioStyle,
  info: StudioInfo,
): PortfolioPage {
  const [cols, rows, width, height] = FORMAT_META[fmt];
  const gp = st.gap / 2;
  const cw = (width - 2 * st.pad) / cols;
  const ch = (height - 2 * st.pad) / rows;
  const textScale = (st.ts ?? 100) / 100;
  const FS: Record<BlockKind, number> = {
    img: 18,
    div: 18,
    eb: 15,
    p: 18,
    li: 19,
    tag: 15,
    h: 46,
    stat: 64,
  };
  const LH: Record<BlockKind, number> = {
    img: 1.4,
    div: 1.4,
    eb: 1.4,
    p: 1.45,
    li: 1.35,
    tag: 1.4,
    h: 1.05,
    stat: 1.1,
  };

  const withP = page.blocks.filter((b) => Boolean(b.g.P));
  if (!withP.length) return page;

  const estimateHeight = (b: PortfolioBlock): number => {
    if (b.k === "img" || b.k === "div") return 0;
    const pRect = b.g.P!;
    const boxW = pRect[2] * cw - 2 * gp;
    const fs = (b.fs ? b.fs * 0.72 : FS[b.k]) * textScale;
    const cpl = Math.max(3, boxW / (fs * 0.52));
    let pxHeight = estimateLines(resolveBlockText(b, info), cpl) * fs * LH[b.k];
    if (b.k === "h") {
      pxHeight += estimateLines(b.t2, cpl) * fs * LH[b.k];
    }
    if (b.k === "stat") {
      pxHeight += 26;
    }
    const cardPad = st.panel && b.k !== "eb" ? 2 * (st.cp ?? 14) : 0;
    return (pxHeight + 2 * gp + cardPad) / ch;
  };

  interface Band {
    blocks: PortfolioBlock[];
    y1: number;
    y2: number;
    sh: number;
    hasImg: boolean;
    min: number;
    h: number;
  }

  const bands: Band[] = [];
  const sorted = [...withP].sort(
    (a, b) => a.g.P![1] - b.g.P![1] || a.g.P![0] - b.g.P![0],
  );
  for (const block of sorted) {
    const g = block.g.P!;
    const last = bands[bands.length - 1];
    if (last && g[1] < last.y2 - 0.01) {
      last.blocks.push(block);
      last.y2 = Math.max(last.y2, g[1] + g[3]);
    } else {
      bands.push({
        blocks: [block],
        y1: g[1],
        y2: g[1] + g[3],
        sh: 0.1,
        hasImg: false,
        min: 0.1,
        h: 0.1,
      });
    }
  }

  bands.forEach((band, idx) => {
    if (idx < bands.length - 1) {
      band.y2 = bands[idx + 1]!.y1;
    }
    band.sh = Math.max(0.1, band.y2 - band.y1);
    band.hasImg = band.blocks.some((b) => b.k === "img");
  });

  const totalSpan = Math.max(1, bands[bands.length - 1]!.y2 - bands[0]!.y1);
  bands.forEach((band) => {
    const txtBlocks = band.blocks.filter((b) => estimateHeight(b) > 0);
    const need = Math.max(
      0,
      ...txtBlocks.map((t) => {
        const a = t.g.P!;
        return txtBlocks
          .filter(
            (u) => u.g.P![0] < a[0] + a[2] && a[0] < u.g.P![0] + u.g.P![2],
          )
          .reduce((sum, u) => sum + estimateHeight(u), 0);
      }),
    );
    band.min = Math.max(need, ((band.sh * rows) / totalSpan) * 0.25);
    band.h = Math.max((band.sh * rows) / totalSpan, band.min);
  });

  const sumH = bands.reduce((s, b) => s + b.h, 0);
  if (sumH > rows + 0.001) {
    const excess = bands.reduce((s, b) => s + b.h - b.min, 0);
    const cut = sumH - rows;
    if (excess >= cut && excess > 0) {
      bands.forEach((b) => {
        b.h -= ((b.h - b.min) * cut) / excess;
      });
    } else {
      const minSum = Math.max(0.1, bands.reduce((s, b) => s + b.min, 0));
      bands.forEach((b) => {
        b.h = (b.min * rows) / minSum;
      });
    }
  } else if (sumH < rows - 0.001) {
    const imgBands = bands.filter((b) => b.hasImg);
    const targets = imgBands.length ? imgBands : bands;
    const spanSum = Math.max(0.1, targets.reduce((s, b) => s + b.sh, 0));
    targets.forEach((b) => {
      b.h += ((rows - sumH) * b.sh) / spanSum;
    });
  }

  const nextCoords = new Map<string, GridRect>();
  let top = 0;
  for (const band of bands) {
    const scale = band.h / band.sh;
    for (const block of band.blocks) {
      const g = block.g.P!;
      nextCoords.set(block.id, [
        g[0],
        +(top + (g[1] - band.y1) * scale).toFixed(3),
        g[2],
        +Math.max(0.2, g[3] * scale).toFixed(3),
      ]);
    }
    top += band.h;
  }

  return {
    ...page,
    blocks: page.blocks.map((b) => {
      const next = nextCoords.get(b.id);
      return next ? { ...b, g: { ...b.g, [fmt]: next } } : b;
    }),
  };
}

export function ensurePageFormatCoords(
  page: PortfolioPage,
  fmt: PortfolioFormat,
  st: PortfolioStyle,
  info: StudioInfo,
  autoAdapt: boolean,
): PortfolioPage {
  const rows = FORMAT_META[fmt][1];
  let working = page;

  if (!working.gv) {
    working = {
      ...working,
      gv: 2,
      blocks: working.blocks.map((b) => {
        const g = { ...b.g };
        delete g.S;
        delete g.F;
        delete g.T;
        return { ...b, g };
      }),
    };
  }

  if (fmt === "L" || fmt === "P") return working;

  const shouldAuto = autoAdapt && !working.man?.[fmt];
  if (shouldAuto) {
    working = reflowPageFromPortrait(working, fmt, st, info);
  }

  let changed = false;
  const filledBlocks = working.blocks.map((b) => {
    if (b.g[fmt]) return b;
    const pRect = b.g.P ?? b.g.L;
    if (!pRect) return b;
    changed = true;
    const r = (v: number) => +v.toFixed(3);
    const fallback: GridRect = [
      pRect[0],
      r((pRect[1] * rows) / 18),
      Math.min(FORMAT_META[fmt][0], pRect[2]),
      r(Math.max(0.25, (pRect[3] * rows) / 18)),
    ];
    return { ...b, g: { ...b.g, [fmt]: fallback } };
  });

  return changed ? { ...working, blocks: filledBlocks } : working;
}

export function buildDefaultStudioInfoFromDB(db: DB): StudioInfo {
  const summary = designOutputSummary(db);
  const serviceNames = db.services.slice(0, 6).map((s) => s.name).filter(Boolean);
  const clientCount = Math.max(db.clients.length, 1);
  const projectCount = Math.max(summary.items.length, db.projects.length, 1);

  return {
    studio: db.settings.businessName || "RothVan Design",
    tagline:
      db.settings.portfolioHeadline ||
      "Branding, packaging, spatial and digital design studio.",
    about:
      db.settings.portfolioBio ||
      "RothVan Design is a creative studio based in Phnom Penh, Cambodia. We partner with owner-operated businesses, enterprises, startups, SMEs and NGOs to build brands, packaging, spaces and digital products.",
    services:
      serviceNames.length > 0
        ? serviceNames.join("\n")
        : "Branding\nCreative assets\nMarketing collateral\nProduct packaging\nSpatial design\nWeb & app design",
    location: db.settings.address || "Phnom Penh, Cambodia",
    email: db.settings.email || "",
    phone: db.settings.phones || "",
    web: db.settings.website || "",
    social: "",
    clients: `${clientCount}+`,
    projects: `${projectCount}+`,
    doctitle: "",
    author: db.settings.signatoryName || db.settings.ownerName || "RothVan Design",
    subject: "Selected Design Portfolio & Brand Case Studies",
    keywords: "branding, packaging, spatial design, web design, Phnom Penh",
    footer: 1,
  };
}
