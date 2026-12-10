import { PROJECT_STATUSES } from "@/lib/store";

export const BOARD_CONFIG_STORAGE_KEY = "rv-project-boards-v1";

export interface BoardColorPreset {
  id: string;
  label: string;
  dot: string;
  headerBg: string;
  headerBorder: string;
  pillText: string;
  colBorder: string;
  calBg: string;
  calBorder: string;
  calText: string;
}

export const BOARD_COLORS: readonly BoardColorPreset[] = [
  {
    id: "gold",
    label: "Gold",
    dot: "#e6b85c",
    headerBg: "rgba(230, 184, 92, 0.16)",
    headerBorder: "rgba(230, 184, 92, 0.45)",
    pillText: "#f3cf80",
    colBorder: "rgba(230, 184, 92, 0.35)",
    calBg: "var(--primary)",
    calBorder: "oklch(0.9 0.12 82)",
    calText: "#18181b",
  },
  {
    id: "amber",
    label: "Amber",
    dot: "#d99a4e",
    headerBg: "rgba(217, 154, 78, 0.16)",
    headerBorder: "rgba(217, 154, 78, 0.42)",
    pillText: "#eab875",
    colBorder: "rgba(217, 154, 78, 0.32)",
    calBg: "oklch(0.68 0.12 80)",
    calBorder: "var(--primary)",
    calText: "#18181b",
  },
  {
    id: "emerald",
    label: "Emerald",
    dot: "#4ea87f",
    headerBg: "rgba(78, 168, 127, 0.16)",
    headerBorder: "rgba(78, 168, 127, 0.42)",
    pillText: "#72cfa3",
    colBorder: "rgba(78, 168, 127, 0.32)",
    calBg: "oklch(0.68 0.13 155)",
    calBorder: "oklch(0.78 0.13 155)",
    calText: "#09150f",
  },
  {
    id: "sky",
    label: "Slate Blue",
    dot: "#6d98c9",
    headerBg: "rgba(109, 152, 201, 0.16)",
    headerBorder: "rgba(109, 152, 201, 0.42)",
    pillText: "#97bce4",
    colBorder: "rgba(109, 152, 201, 0.32)",
    calBg: "oklch(0.56 0.09 245)",
    calBorder: "oklch(0.7 0.1 245)",
    calText: "#ffffff",
  },
  {
    id: "violet",
    label: "Violet",
    dot: "#9b87d4",
    headerBg: "rgba(155, 135, 212, 0.16)",
    headerBorder: "rgba(155, 135, 212, 0.42)",
    pillText: "#bfb0ec",
    colBorder: "rgba(155, 135, 212, 0.32)",
    calBg: "oklch(0.56 0.12 290)",
    calBorder: "oklch(0.7 0.12 290)",
    calText: "#ffffff",
  },
  {
    id: "rose",
    label: "Crimson",
    dot: "#e03e2d",
    headerBg: "rgba(224, 62, 45, 0.16)",
    headerBorder: "rgba(224, 62, 45, 0.42)",
    pillText: "#f08074",
    colBorder: "rgba(224, 62, 45, 0.32)",
    calBg: "oklch(0.6 0.18 26)",
    calBorder: "oklch(0.68 0.18 26)",
    calText: "#ffffff",
  },
  {
    id: "neutral",
    label: "Obsidian",
    dot: "#969087",
    headerBg: "rgba(150, 144, 135, 0.14)",
    headerBorder: "rgba(150, 144, 135, 0.35)",
    pillText: "#c2bdb4",
    colBorder: "rgba(150, 144, 135, 0.28)",
    calBg: "oklch(0.55 0.04 155)",
    calBorder: "oklch(0.68 0.06 155)",
    calText: "#ffffff",
  },
] as const;

export interface BoardConfig {
  title: string;
  colorId: string;
  visible: boolean;
}

export const DEFAULT_BOARD_CONFIGS: Record<string, BoardConfig> = {
  Inquiry: { title: "Inquiry", colorId: "sky", visible: true },
  Quoted: { title: "Quoted", colorId: "amber", visible: true },
  "In production": { title: "In production", colorId: "rose", visible: true },
  Delivered: { title: "Delivered", colorId: "emerald", visible: true },
  Closed: { title: "Closed", colorId: "neutral", visible: true },
  "On hold": { title: "On hold", colorId: "violet", visible: false },
  Lost: { title: "Lost", colorId: "rose", visible: false },
};

export function boardColorFor(colorId: string): BoardColorPreset {
  return BOARD_COLORS.find((c) => c.id === colorId) ?? BOARD_COLORS[0]!;
}

export function loadBoardConfigs(): Record<string, BoardConfig> {
  const base: Record<string, BoardConfig> = {};
  for (const status of PROJECT_STATUSES) {
    base[status] = {
      ...(DEFAULT_BOARD_CONFIGS[status] ?? {
        title: status,
        colorId: "neutral",
        visible: true,
      }),
    };
  }
  if (typeof window === "undefined") return base;
  try {
    const raw = window.localStorage.getItem(BOARD_CONFIG_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Record<string, Partial<BoardConfig>>;
    for (const status of PROJECT_STATUSES) {
      const saved = parsed?.[status];
      if (!saved) continue;
      base[status] = {
        title:
          typeof saved.title === "string" && saved.title.trim()
            ? saved.title
            : base[status]!.title,
        colorId:
          typeof saved.colorId === "string" &&
          BOARD_COLORS.some((c) => c.id === saved.colorId)
            ? saved.colorId
            : base[status]!.colorId,
        visible:
          typeof saved.visible === "boolean"
            ? saved.visible
            : base[status]!.visible,
      };
    }
  } catch {
    // ignore storage errors
  }
  return base;
}

export function saveBoardConfigs(configs: Record<string, BoardConfig>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      BOARD_CONFIG_STORAGE_KEY,
      JSON.stringify(configs),
    );
  } catch {
    // ignore storage errors
  }
}
