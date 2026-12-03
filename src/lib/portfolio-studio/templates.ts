import { uid6 } from "./layout-engine";
import type {
  BlockKind,
  GridRect,
  PortfolioBlock,
  PortfolioStyle,
  StylePresetDefinition,
} from "./types";

export const STUDIO_FONTS = [
  "Inter",
  "Manrope",
  "Poppins",
  "Space Grotesk",
  "Syne",
  "Playfair Display",
  "DM Serif Display",
  "Cormorant Garamond",
  "JetBrains Mono",
  "Kantumruy Pro",
  "Outfit",
  "Libre Franklin",
  "IBM Plex Sans",
] as const;

export const STUDIO_FONTS_LINK =
  "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;700&family=DM+Serif+Display&family=Inter:wght@400;500;600;700&family=Kantumruy+Pro:wght@400;500;700&family=Manrope:wght@400;500;600;700&family=Outfit:wght@400;500;600&family=Playfair+Display:wght@500;700&family=Poppins:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&family=Syne:wght@500;700&display=swap";

export function ensurePortfolioFontsLoaded(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById("rv-pf-google-fonts")) return;
  const link = document.createElement("link");
  link.id = "rv-pf-google-fonts";
  link.rel = "stylesheet";
  link.href = STUDIO_FONTS_LINK;
  document.head.appendChild(link);
}

export const BASE_STYLE: PortfolioStyle = {
  bgm: "solid",
  c0: "#111114",
  c1: "#7c5cff",
  c2: "#ff7ab6",
  c3: "#38c8ff",
  fg: "#f4f4f6",
  mu: "#8b8d98",
  pad: 48,
  gap: 12,
  rad: 14,
  sw: 0,
  sc: "#ffffff",
  sl: 0.5,
  fc: "#1c1c21",
  fa: 1,
  sh: 0,
  sa: 0.25,
  shc: "#000000",
  panel: 0,
  num: "circle",
  bl: 0,
  cp: 14,
  nc: "#8b8d98",
  ts: 100,
  tlh: 1.45,
  hw: 600,
  ht: -2,
  blur: 0,
  fh: "Libre Franklin",
  fb: "IBM Plex Sans",
};

export const STYLE_PRESETS: StylePresetDefinition[] = [
  {
    id: "forest",
    name: "Forest Glass",
    style: {
      bgm: "mesh",
      c0: "#06140e",
      c1: "#1f7a55",
      c2: "#0e4a37",
      c3: "#2f9e72",
      fg: "#eaf5ee",
      mu: "#8ea99b",
      pad: 40,
      gap: 14,
      rad: 26,
      sw: 1,
      sc: "#ffffff",
      sl: 0.14,
      fc: "#ffffff",
      fa: 0.07,
      sh: 30,
      sa: 0.35,
      panel: 1,
      bl: 18,
      fh: "Manrope",
      fb: "Inter",
    },
  },
  {
    id: "glass",
    name: "Liquid Glass",
    style: {
      bgm: "mesh",
      c0: "#160f33",
      c1: "#7c5cff",
      c2: "#ff7ab6",
      c3: "#38c8ff",
      fg: "#ffffff",
      mu: "#d0c9ee",
      pad: 40,
      gap: 14,
      rad: 28,
      sw: 1.5,
      sl: 0.5,
      fc: "#ffffff",
      fa: 0.16,
      sh: 40,
      sa: 0.3,
      panel: 1,
      bl: 20,
      fh: "Manrope",
      fb: "Manrope",
    },
  },
  {
    id: "aurora",
    name: "Aurora",
    style: {
      bgm: "mesh",
      c0: "#06121c",
      c1: "#00d4a0",
      c2: "#5b6dff",
      c3: "#c45bff",
      fg: "#ffffff",
      mu: "#a7c2d6",
      pad: 44,
      gap: 14,
      rad: 22,
      sw: 1,
      sl: 0.35,
      fc: "#ffffff",
      fa: 0.1,
      sh: 30,
      sa: 0.35,
      panel: 1,
      bl: 14,
      fh: "Space Grotesk",
      fb: "Inter",
    },
  },
  {
    id: "ios",
    name: "iOS Light",
    style: {
      c0: "#f2f2f7",
      fg: "#1c1c1e",
      mu: "#8e8e93",
      pad: 40,
      gap: 14,
      rad: 26,
      fc: "#ffffff",
      sh: 30,
      sa: 0.1,
      panel: 1,
    },
  },
  {
    id: "dark",
    name: "iOS Dark",
    style: {
      c0: "#000000",
      fg: "#f5f5f7",
      mu: "#98989f",
      pad: 40,
      gap: 14,
      rad: 26,
      fc: "#1c1c1e",
      panel: 1,
    },
  },
  {
    id: "obsidian",
    name: "Obsidian Gold",
    style: {
      c0: "#141417",
      c1: "#e2b857",
      fg: "#f4efe6",
      mu: "#a9a398",
      pad: 44,
      gap: 14,
      rad: 18,
      sw: 1,
      sc: "#ffffff",
      sl: 0.1,
      fc: "#1e1e23",
      fa: 1,
      nc: "#e2b857",
      panel: 0,
      fh: "Playfair Display",
      fb: "IBM Plex Sans",
    },
  },
  {
    id: "paper-editorial",
    name: "Editorial Paper",
    style: {
      c0: "#f7f5f0",
      c1: "#8a5a0a",
      fg: "#1c1c1e",
      mu: "#64615a",
      pad: 44,
      gap: 14,
      rad: 16,
      sw: 1,
      sc: "#1c1c1e",
      sl: 0.1,
      fc: "#ffffff",
      fa: 1,
      nc: "#8a5a0a",
      panel: 0,
      fh: "Playfair Display",
      fb: "IBM Plex Sans",
    },
  },
  {
    id: "slate-minimal",
    name: "Minimal Slate",
    style: {
      c0: "#101620",
      c1: "#59c19c",
      fg: "#edf2fa",
      mu: "#95a5bd",
      pad: 44,
      gap: 14,
      rad: 18,
      sw: 1,
      sc: "#ffffff",
      sl: 0.12,
      fc: "#192334",
      fa: 1,
      nc: "#59c19c",
      panel: 0,
      fh: "Libre Franklin",
      fb: "IBM Plex Sans",
    },
  },
  {
    id: "refb",
    name: "Charcoal",
    style: {
      c0: "#111114",
      fc: "#1c1c21",
      fg: "#f4f4f6",
      mu: "#8b8d98",
      nc: "#8b8d98",
    },
  },
  {
    id: "refw",
    name: "Paper White",
    style: {
      c0: "#ffffff",
      fc: "#f3f4f6",
      fg: "#111114",
      mu: "#76767e",
      nc: "#76767e",
    },
  },
];

export function buildPresetStyle(
  presetId: string,
  prevBgSrc?: string,
): PortfolioStyle {
  const found = STYLE_PRESETS.find((p) => p.id === presetId);
  return {
    ...BASE_STYLE,
    ...(found?.style ?? {}),
    ...(prevBgSrc ? { bgSrc: prevBgSrc } : {}),
  };
}

export const DEFAULT_STUDIO_STYLE: PortfolioStyle = buildPresetStyle("forest");

const LOR =
  "Describe the brief, your approach and the result in two or three sentences.";

function B(
  k: BlockKind,
  L: GridRect,
  P: GridRect,
  extra: Partial<PortfolioBlock> = {},
): PortfolioBlock {
  return { id: uid6(), k, g: { L, P }, ...extra };
}

function EB(t: string, L?: GridRect, P?: GridRect): PortfolioBlock {
  return B("eb", L ?? [0, 0, 12, 0.8], P ?? [0, 0, 12, 0.7], { t });
}

const MO: GridRect[] = [
  [0, 0, 5, 6],
  [5, 0, 3, 2],
  [8, 0, 3, 2],
  [5, 2, 6, 4],
  [11, 0, 5, 6],
  [0, 6, 8, 6],
  [8, 6, 3, 2],
  [8, 8, 3, 4],
  [11, 6, 5, 3],
  [11, 9, 2.5, 3],
  [13.5, 9, 2.5, 3],
];

const MODP = [
  "i",
  "p",
  "i",
  "i",
  "i",
  "i",
  "s",
  "i",
  "p",
  "i",
  "i",
  "i",
] as const;

export type TemplateCategory =
  | "Starter"
  | "Grid systems"
  | "Brand guideline"
  | "Portfolio";

export interface PageTemplateDef {
  id: string;
  title: string;
  subtitle: string;
  category: TemplateCategory;
  build: () => PortfolioBlock[];
}

export const PAGE_TEMPLATES: PageTemplateDef[] = [
  // Starter
  {
    id: "cover",
    title: "Cover",
    subtitle: "studio",
    category: "Starter",
    build: () => [
      B("img", [13, 0, 11, 12], [0, 0, 12, 10]),
      B("eb", [0, 0, 12, 1], [0, 10.4, 12, 0.6], { t: "Portfolio" }),
      B("h", [0, 1, 12, 4.5], [0, 11, 12, 3.2], {
        bind: "studio",
        t2: "Portfolio 2026",
        fs: 96,
      }),
      B("p", [0, 8.5, 11, 2], [0, 14.4, 12, 1.6], { bind: "tagline" }),
      B("p", [0, 10.5, 11, 1.2], [0, 16.4, 12, 1], { bind: "location" }),
    ],
  },
  {
    id: "about",
    title: "About",
    subtitle: "studio + stats",
    category: "Starter",
    build: () => [
      B("img", [0, 0, 9, 12], [0, 0, 12, 6]),
      B("eb", [10, 0, 14, 1], [0, 6.4, 12, 0.7], { t: "About" }),
      B("h", [10, 1, 14, 2.5], [0, 7.1, 12, 2], { t: "Who we", t2: "are" }),
      B("p", [10, 4, 14, 4.5], [0, 9.2, 12, 4.6], { bind: "about" }),
      B("div", [10, 8.8, 14, 0.4], [0, 13.8, 12, 0.4], { th: 2 }),
      B("stat", [10, 9.4, 6, 2.6], [0, 14.2, 6, 3.6], {
        bind: "clients",
        t2: "Clients",
      }),
      B("stat", [17, 9.4, 6, 2.6], [6, 14.2, 6, 3.6], {
        bind: "projects",
        t2: "Projects",
      }),
    ],
  },
  {
    id: "services",
    title: "Services",
    subtitle: "numbered list",
    category: "Starter",
    build: () => [
      B("eb", [0, 0, 12, 1], [0, 0, 12, 0.7], { t: "Services" }),
      B("h", [0, 1, 12, 2.5], [0, 0.8, 12, 2], { t: "What we", t2: "do" }),
      B("div", [0, 4, 24, 0.4], [0, 3.2, 12, 0.4], { th: 2 }),
      ...[0, 1, 2, 3, 4, 5].map((i) =>
        B(
          "li",
          [i < 3 ? 0 : 12, 4.6 + (i % 3) * 2.5, 11, 2.3],
          [0, 4 + i * 2.3, 12, 2.1],
          { n: i + 1, bind: `svc${i}` as PortfolioBlock["bind"] },
        ),
      ),
    ],
  },
  {
    id: "contact",
    title: "Contact",
    subtitle: "closing",
    category: "Starter",
    build: () => [
      B("img", [14, 0, 10, 12], [0, 0, 12, 8]),
      B("eb", [0, 0, 13, 1], [0, 8.4, 12, 0.7], { t: "Contact" }),
      B("h", [0, 1, 13, 5], [0, 9.1, 12, 2.5], {
        t: "Let’s work",
        t2: "together",
        fs: 100,
      }),
      B("p", [0, 8, 13, 4], [0, 12, 12, 5.5], { bind: "contact" }),
    ],
  },
  {
    id: "guide",
    title: "Guidelines",
    subtitle: "3 images + list",
    category: "Starter",
    build: () => [
      B("img", [0, 0, 14, 6], [0, 0, 12, 6]),
      B("img", [0, 6, 7, 6], [0, 6, 6, 5]),
      B("img", [7, 6, 7, 6], [6, 6, 6, 5]),
      B("eb", [15, 0, 9, 1], [0, 11.2, 12, 0.8], { t: "Art Direction" }),
      B("h", [15, 1, 9, 2.5], [0, 12, 12, 2], {
        t: "Imagery",
        t2: "Guidelines",
      }),
      ...[1, 2, 3, 4, 5].map((i) =>
        B("li", [15, 4 + (i - 1) * 1.6, 9, 1.6], [0, 14 + (i - 1) * 0.8, 12, 0.8], {
          n: i,
          t: "Short description of this point.",
        }),
      ),
    ],
  },
  {
    id: "mood",
    title: "Photography mood",
    subtitle: "mosaic",
    category: "Starter",
    build: () => [
      B("eb", [0, 0, 7, 1], [0, 0, 12, 0.8], { t: "Art Direction" }),
      B("h", [0, 1, 7, 2.5], [0, 0.8, 12, 2], { t: "Photography", t2: "Mood" }),
      B("p", [0, 8, 7, 4], [0, 3, 12, 2.8], { t: `${LOR} ${LOR}` }),
      ...MO.map(([x, y, w, h]) =>
        B("img", [x + 8, y, w, h], [x * 0.75, y + 6, w * 0.75, h]),
      ),
    ],
  },
  {
    id: "bento",
    title: "Bento",
    subtitle: "5 images + text",
    category: "Starter",
    build: () => [
      B("img", [0, 0, 12, 8], [0, 0, 12, 7]),
      B("img", [12, 0, 6, 4], [0, 7, 6, 3.5]),
      B("img", [18, 0, 6, 4], [6, 7, 6, 3.5]),
      B("img", [12, 4, 6, 4], [0, 10.5, 6, 3.5]),
      B("img", [18, 4, 6, 4], [6, 10.5, 6, 3.5]),
      B("eb", [0, 8.4, 10, 0.8], [0, 14.4, 12, 0.8], { t: "Project" }),
      B("h", [0, 9.2, 12, 2.8], [0, 15.2, 12, 1.8], {
        t: "Project name",
        t2: "Brand identity",
      }),
      B("p", [13, 9.2, 11, 2.8], [0, 17, 12, 1], { t: LOR }),
    ],
  },
  {
    id: "showcase",
    title: "Bento showcase",
    subtitle: "stats + gallery",
    category: "Starter",
    build: () => [
      B("h", [0, 0, 10, 3], [0, 0, 12, 2.2], {
        t: "Project name",
        t2: "Brand identity",
      }),
      B("p", [0, 3, 10, 2.5], [0, 2.2, 12, 2], { t: LOR }),
      B("stat", [0, 6, 5, 3], [0, 10.6, 6, 2.6], {
        t: "36+",
        t2: "Clients",
      }),
      B("stat", [5, 6, 5, 3], [6, 10.6, 6, 2.6], {
        t: "93+",
        t2: "Projects",
      }),
      B("p", [0, 9.5, 10, 2.5], [0, 13.4, 12, 1], {
        t: "Client: Name\nYear: 2026\nServices: Branding",
      }),
      B("img", [10, 0, 14, 7], [0, 4.4, 12, 6]),
      B("img", [10, 7, 7, 5], [0, 14.6, 6, 3.4]),
      B("img", [17, 7, 7, 5], [6, 14.6, 6, 3.4]),
    ],
  },
  {
    id: "split",
    title: "Case study",
    subtitle: "image + text",
    category: "Starter",
    build: () => [
      B("img", [0, 0, 13, 12], [0, 0, 12, 10]),
      B("eb", [14, 0, 10, 1], [0, 10.4, 12, 0.8], { t: "Case Study" }),
      B("h", [14, 1, 10, 2.5], [0, 11.2, 12, 2], {
        t: "Project",
        t2: "Overview",
      }),
      B("p", [14, 7, 10, 5], [0, 13.6, 12, 4.4], { t: `${LOR} ${LOR}` }),
    ],
  },

  // Grid systems
  {
    id: "manuscript",
    title: "Manuscript grid",
    subtitle: "one text block",
    category: "Grid systems",
    build: () => [
      EB("Grid system"),
      B("h", [0, 0.9, 16, 2.2], [0, 0.8, 12, 2], {
        t: "Manuscript",
        t2: "grid",
      }),
      B("p", [0, 3.6, 16, 8.4], [0, 3, 12, 9], { t: `${LOR} ${LOR} ${LOR}` }),
      B("img", [17, 0, 7, 12], [0, 12.2, 12, 5.8]),
    ],
  },
  {
    id: "columns",
    title: "Column grid",
    subtitle: "three columns",
    category: "Grid systems",
    build: () => [
      EB("Grid system"),
      B("h", [0, 0.9, 24, 2.2], [0, 0.8, 12, 2], {
        t: "Column",
        t2: "grid",
      }),
      B("div", [0, 3.4, 24, 0.3], [0, 3, 12, 0.3], { th: 2 }),
      ...[0, 1, 2].map((c) =>
        B("p", [c * 8.25, 4, 7.5, 8], [0, 3.6 + c * 4.8, 12, 4.4], {
          t: `${LOR} ${LOR}`,
        }),
      ),
    ],
  },
  {
    id: "modular",
    title: "Modular grid",
    subtitle: "12 modules",
    category: "Grid systems",
    build: () =>
      MODP.map((k, j) => {
        const L: GridRect = [(j % 4) * 6, Math.floor(j / 4) * 4, 6, 4];
        const P: GridRect = [(j % 3) * 4, Math.floor(j / 3) * 4.5, 4, 4.5];
        if (k === "i") return B("img", L, P);
        if (k === "s") return B("stat", L, P, { t: "01", t2: "Module" });
        return B("p", L, P, {
          t: "Modules are units of space separated by regular intervals.",
        });
      }),
  },
  {
    id: "hier",
    title: "Hierarchical grid",
    subtitle: "lead + notes",
    category: "Grid systems",
    build: () => [
      B("img", [0, 0, 15, 8], [0, 0, 12, 7]),
      B("p", [0, 8.4, 15, 3.6], [0, 7.2, 12, 2], { t: LOR }),
      EB("Spatial zones", [16, 0, 8, 0.8], [0, 9.4, 12, 0.7]),
      B("h", [16, 0.9, 8, 2.5], [0, 10.1, 12, 2], {
        t: "Primary",
        t2: "and notes",
      }),
      B("p", [16, 4, 8, 3], [0, 12.3, 12, 3], { t: LOR }),
      B("img", [16, 7.4, 8, 4.6], [0, 15.4, 12, 2.6]),
    ],
  },

  // Brand guideline
  {
    id: "divider",
    title: "Section divider",
    subtitle: "big number",
    category: "Brand guideline",
    build: () => [
      EB("Section"),
      B("h", [0, 2, 16, 7], [0, 2, 12, 6], {
        t: "02",
        t2: "Logo",
        fs: 220,
      }),
      B("p", [0, 9.6, 12, 2.4], [0, 9, 12, 3], { t: LOR }),
      B("img", [17, 0, 7, 12], [0, 12.4, 12, 5.6]),
    ],
  },
  {
    id: "welcome",
    title: "Welcome",
    subtitle: "two languages",
    category: "Brand guideline",
    build: () => [
      EB("Brand guidelines"),
      B("h", [0, 1, 18, 4.5], [0, 0.9, 12, 3.2], {
        t: "Welcome to our",
        t2: "brand guidelines.",
        fs: 84,
      }),
      B("p", [0, 6.5, 11, 5.5], [0, 5, 12, 5.5], {
        t: "Please keep your hands within the document as we guide you through the basic elements of our identity system.",
      }),
      B("p", [13, 6.5, 11, 5.5], [0, 10.8, 12, 5.5], {
        t: "Secondary language text goes here. Add a translation to keep both audiences in one document.",
      }),
    ],
  },
  {
    id: "contents",
    title: "Contents",
    subtitle: "numbered index",
    category: "Brand guideline",
    build: () => [
      EB("Index"),
      B("h", [0, 1, 10, 3], [0, 0.9, 12, 2.2], {
        t: "Contents",
        t2: "of this guide",
      }),
      ...[
        "Introduction",
        "Logo",
        "Color",
        "Typography",
        "Motion",
        "Icons",
        "Examples",
        "Notes",
      ].map((label, j) =>
        B(
          "li",
          [j < 4 ? 11 : 18, 1 + (j % 4) * 2.7, 6, 2.2],
          [0, 3.4 + j * 1.8, 12, 1.6],
          { n: j + 1, t: label },
        ),
      ),
    ],
  },
  {
    id: "versions",
    title: "Logo versions",
    subtitle: "icon + wordmark",
    category: "Brand guideline",
    build: () => [
      B("img", [0, 0, 11, 7], [0, 0, 12, 6]),
      B("img", [12, 0, 12, 7], [0, 6, 12, 5]),
      EB("1 · The icon", [0, 7.4, 11, 0.8], [0, 11.3, 12, 0.7]),
      B("p", [0, 8.3, 11, 3.7], [0, 12, 12, 2.3], { t: LOR }),
      EB("2 · The wordmark", [12, 7.4, 12, 0.8], [0, 14.4, 12, 0.7]),
      B("p", [12, 8.3, 12, 3.7], [0, 15.1, 12, 2.9], { t: LOR }),
    ],
  },
  {
    id: "palette",
    title: "Color palette",
    subtitle: "four swatches",
    category: "Brand guideline",
    build: () => [
      EB("Color", [0, 0, 9, 0.8]),
      B("h", [0, 1, 9, 2.5], [0, 0.9, 12, 2], {
        t: "Neutral",
        t2: "palette",
      }),
      B("p", [0, 4, 9, 6], [0, 3.2, 12, 3.6], { t: LOR }),
      ...(
        [
          ["#ffffff", "#111111", "White", "255, 255, 255"],
          ["#e6e6e6", "#111111", "Grey light", "230, 230, 230"],
          ["#666666", "#ffffff", "Grey dark", "102, 102, 102"],
          ["#000000", "#ffffff", "Black", "0, 0, 0"],
        ] as const
      ).map(([bg, col, name, rgb], j) =>
        B("p", [10 + j * 3.5, 0, 3.5, 12], [j * 3, 7, 3, 11], {
          bg,
          col,
          t: `${name}\nRGB ${rgb}\nHEX ${bg.toUpperCase()}`,
        }),
      ),
    ],
  },
  {
    id: "type",
    title: "Typeface specimen",
    subtitle: "Aa + alphabet",
    category: "Brand guideline",
    build: () => [
      EB("Brand typeface", [0, 0, 10, 0.8]),
      B("h", [0, 1, 12, 7], [0, 1, 12, 5], {
        t: "Aa",
        t2: "Field Gothic",
        fs: 240,
      }),
      B("p", [0, 8.6, 14, 3.4], [0, 7, 12, 4], {
        t: "ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789!?@#$%",
        fs: 30,
      }),
      B("h", [15, 1, 9, 2.5], [0, 11.5, 12, 2], {
        t: "Heading",
        t2: "and body",
      }),
      B("p", [15, 4, 9, 5], [0, 13.8, 12, 3], { t: LOR }),
      B("tag", [15, 9.6, 3, 1], [0, 17, 4, 0.8], { t: "Heading" }),
      B("tag", [18.3, 9.6, 3, 1], [4.2, 17, 4, 0.8], { t: "Body" }),
    ],
  },
  {
    id: "donts",
    title: "Do and don’t",
    subtitle: "six examples",
    category: "Brand guideline",
    build: () => [
      B("h", [0, 0, 24, 1.6], [0, 0, 12, 1.4], { t: "Misuses", fs: 44 }),
      ...[0, 1, 2, 3, 4, 5].flatMap((j) => [
        B(
          "img",
          [(j % 3) * 8, 1.8 + Math.floor(j / 3) * 5.2, 7.6, 3.6],
          [(j % 2) * 6, 1.8 + Math.floor(j / 2) * 5.3, 5.8, 4],
        ),
        B(
          "p",
          [(j % 3) * 8, 5.5 + Math.floor(j / 3) * 5.2, 7.6, 1.3],
          [(j % 2) * 6, 5.9 + Math.floor(j / 2) * 5.3, 5.8, 1.2],
          { t: "Avoid this treatment.", fs: 18 },
        ),
      ]),
    ],
  },
  {
    id: "closing",
    title: "Closing note",
    subtitle: "thank you",
    category: "Brand guideline",
    build: () => [
      B("h", [0, 0, 20, 6], [0, 0, 12, 5], {
        t: "Design is what",
        t2: "makes us.",
        fs: 110,
      }),
      B("p", [0, 7, 11, 4], [0, 6, 12, 4.5], { t: LOR }),
      B("p", [13, 7, 11, 4], [0, 11, 12, 4], {
        t: "Secondary language text goes here.",
      }),
      B("p", [0, 11, 24, 1], [0, 16, 12, 1.6], { bind: "email" }),
    ],
  },

  // Portfolio
  {
    id: "hero",
    title: "Hero",
    subtitle: "full image + title",
    category: "Portfolio",
    build: () => [
      B("img", [0, 0, 24, 12], [0, 0, 12, 18]),
      B("h", [1, 8, 16, 3.5], [0.5, 13.5, 11, 3.5], {
        t: "Project name",
        t2: "Brand identity",
        col: "#ffffff",
      }),
    ],
  },
  {
    id: "beforeafter",
    title: "Before and after",
    subtitle: "two images",
    category: "Portfolio",
    build: () => [
      B("img", [0, 0, 12, 10], [0, 0, 12, 7.5]),
      B("img", [12, 0, 12, 10], [0, 8.5, 12, 7.5]),
      EB("Before", [0, 10.3, 12, 0.7], [0, 7.6, 12, 0.8]),
      EB("After", [12, 10.3, 12, 0.7], [0, 16.1, 12, 0.8]),
      B("p", [0, 11, 24, 1], [0, 17, 12, 1], {
        t: "Describe what changed.",
      }),
    ],
  },
  {
    id: "process",
    title: "Process",
    subtitle: "four steps + image",
    category: "Portfolio",
    build: () => [
      B("h", [0, 0, 12, 2.5], [0, 7.2, 12, 2], {
        t: "Our",
        t2: "process",
      }),
      ...["Discover", "Define", "Design", "Deliver"].map((label, j) =>
        B("li", [0, 3.2 + j * 2.2, 12, 2], [0, 9.4 + j * 2.15, 12, 1.9], {
          n: j + 1,
          t: label,
        }),
      ),
      B("img", [13, 0, 11, 12], [0, 0, 12, 7]),
    ],
  },
  {
    id: "quote",
    title: "Testimonial",
    subtitle: "big quote",
    category: "Portfolio",
    build: () => [
      EB("Testimonial", [0, 0, 12, 0.8], [0, 0, 12, 0.7]),
      B("h", [0, 1.5, 22, 7], [0, 1.5, 12, 9], {
        t: "“A short client quote goes here.”",
        t2: "Client name, Company",
        fs: 72,
      }),
      B("div", [0, 9.6, 24, 0.3], [0, 11.4, 12, 0.3], { th: 2 }),
      B("p", [0, 10.2, 12, 1.6], [0, 12, 12, 2], {
        t: "Role · Project name",
      }),
    ],
  },
  {
    id: "metrics",
    title: "Metrics",
    subtitle: "three results",
    category: "Portfolio",
    build: () => [
      B("img", [0, 0, 14, 12], [0, 0, 12, 9]),
      ...(
        [
          ["120%", "Brand recall"],
          ["3×", "Engagement"],
          ["4 wks", "Delivery"],
        ] as const
      ).map(([t, t2], j) =>
        B("stat", [15, j * 4, 9, 4], [j * 4, 9.4, 4, 3.2], { t, t2 }),
      ),
    ],
  },
  {
    id: "gallery",
    title: "Gallery",
    subtitle: "six images",
    category: "Portfolio",
    build: () =>
      [0, 1, 2, 3, 4, 5].map((j) =>
        B(
          "img",
          [(j % 3) * 8, Math.floor(j / 3) * 6, 8, 6],
          [(j % 2) * 6, Math.floor(j / 2) * 6, 6, 6],
        ),
      ),
  },
  {
    id: "timeline",
    title: "Timeline",
    subtitle: "five milestones",
    category: "Portfolio",
    build: () => [
      B("h", [0, 0, 16, 2.5], [0, 0, 12, 2], {
        t: "Project",
        t2: "timeline",
      }),
      B("div", [0, 4.6, 24, 0.3], [0, 3, 12, 0.3], { th: 2 }),
      ...["Brief", "Concept", "Design", "Build", "Launch"].map((label, j) =>
        B("li", [j * 4.8, 5.4, 4.5, 5], [0, 4 + j * 2.8, 12, 2.6], {
          n: j + 1,
          t: label,
        }),
      ),
    ],
  },
  {
    id: "cs-cover",
    title: "Case study cover",
    subtitle: "brief + hero mockup",
    category: "Portfolio",
    build: () => [
      B("eb", [0, 0, 12, 0.8], [0, 0, 12, 0.7], {
        t: "Case Study · Branding & Identity",
      }),
      B("h", [0, 1, 11, 3.6], [0, 0.8, 12, 2.5], {
        t: "Project Title",
        t2: "Client · Deliverable",
        fs: 68,
      }),
      B("div", [0, 4.9, 11, 0.3], [0, 3.6, 12, 0.3], { th: 1 }),
      B("p", [0, 5.4, 11, 3.4], [0, 4.2, 12, 3.2], {
        t: "Outline the brief, visual direction, typography decisions, and final print or digital deliverables.",
      }),
      B("stat", [0, 9.2, 5.2, 2.8], [0, 7.6, 6, 2.6], {
        bind: "clients",
        t2: "Client",
      }),
      B("stat", [5.6, 9.2, 5.4, 2.8], [6, 7.6, 6, 2.6], {
        bind: "projects",
        t2: "Deliverables",
      }),
      B("img", [12, 0, 12, 12], [0, 10.6, 12, 7.4]),
    ],
  },
  {
    id: "cs-2up",
    title: "2-Up showcase",
    subtitle: "two hero plates",
    category: "Portfolio",
    build: () => [
      B("eb", [0, 0, 16, 0.8], [0, 0, 12, 0.7], { t: "Visual Execution" }),
      B("h", [0, 0.9, 16, 2.1], [0, 0.8, 12, 1.8], {
        t: "Key Mockups",
        t2: "Print & Digital",
      }),
      B("img", [0, 3.4, 12, 8.6], [0, 3, 12, 7.2]),
      B("img", [12, 3.4, 12, 8.6], [0, 10.6, 12, 7.4]),
    ],
  },
  {
    id: "cs-rollout",
    title: "Deliverables note",
    subtitle: "checklist + plate",
    category: "Portfolio",
    build: () => [
      B("img", [0, 0, 13, 12], [0, 0, 12, 8.5]),
      B("eb", [14, 0, 10, 0.8], [0, 8.9, 12, 0.7], { t: "Rollout Scope" }),
      B("h", [14, 0.9, 10, 2.3], [0, 9.7, 12, 1.8], {
        t: "Deliverables",
        t2: "Production ready",
      }),
      B("li", [14, 3.7, 10, 2.2], [0, 11.8, 12, 1.8], {
        n: 1,
        t: "Master artwork & die-line specifications",
      }),
      B("li", [14, 6.1, 10, 2.2], [0, 13.8, 12, 1.8], {
        n: 2,
        t: "Color-calibrated CMYK & RGB exports",
      }),
      B("p", [14, 8.7, 10, 3.3], [0, 15.8, 12, 2.2], {
        t: "Prepared cleanly for production sign-off and social launch.",
      }),
    ],
  },
];

export const TEMPLATE_BY_ID = new Map(PAGE_TEMPLATES.map((t) => [t.id, t]));

export type AddBlockKind =
  | "img"
  | "h"
  | "p"
  | "eb"
  | "kv"
  | "li"
  | "tag"
  | "stat"
  | "div";

export const ADD_BLOCK_OPTIONS: Array<{
  kind: AddBlockKind;
  label: string;
  sizeL: [number, number];
  sizeP: [number, number];
  build: () => PortfolioBlock;
}> = [
  {
    kind: "img",
    label: "Image",
    sizeL: [4, 3],
    sizeP: [6, 5],
    build: () => B("img", [6, 3, 8, 6], [2, 4, 8, 6]),
  },
  {
    kind: "h",
    label: "Heading",
    sizeL: [8, 2.5],
    sizeP: [10, 2.5],
    build: () =>
      B("h", [6, 3, 10, 2.5], [1, 4, 10, 2], {
        t: "Heading",
        t2: "Second line",
      }),
  },
  {
    kind: "p",
    label: "Text",
    sizeL: [8, 2.5],
    sizeP: [10, 3],
    build: () =>
      B("p", [6, 6, 10, 3], [1, 7, 10, 3], { t: "Write your text here." }),
  },
  {
    kind: "eb",
    label: "Eyebrow",
    sizeL: [8, 0.9],
    sizeP: [10, 0.8],
    build: () => B("eb", [6, 2, 10, 0.8], [1, 2, 10, 0.7], { t: "Section label" }),
  },
  {
    kind: "kv",
    label: "Project details",
    sizeL: [8, 3],
    sizeP: [10, 3],
    build: () =>
      B("p", [6, 5, 8, 3], [1, 6, 10, 3], {
        t: "Client: Name\nYear: 2026\nServices: Branding",
      }),
  },
  {
    kind: "li",
    label: "List item",
    sizeL: [8, 1.5],
    sizeP: [10, 1.5],
    build: () =>
      B("li", [6, 6, 9, 1.6], [1, 7, 10, 0.8], { n: 1, t: "List item text" }),
  },
  {
    kind: "tag",
    label: "Tag",
    sizeL: [4, 1],
    sizeP: [4, 0.9],
    build: () => B("tag", [6, 5, 4, 1], [1, 6, 4, 0.8], { t: "Branding" }),
  },
  {
    kind: "stat",
    label: "Stat / number",
    sizeL: [5, 3],
    sizeP: [5, 3],
    build: () =>
      B("stat", [6, 5, 5, 3], [1, 6, 5, 3], { t: "36+", t2: "Clients" }),
  },
  {
    kind: "div",
    label: "Divider line",
    sizeL: [10, 0.5],
    sizeP: [10, 0.5],
    build: () => B("div", [6, 5, 10, 0.5], [1, 6, 10, 0.5], { th: 2 }),
  },
];
