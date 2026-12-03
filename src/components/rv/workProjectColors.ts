import {
  Building2,
  FolderKanban,
  Landmark,
  Layers3,
  Package,
  type LucideIcon,
} from "lucide-react";

export interface WorkProjectAccent {
  dot: string;
  calBg: string;
  calBorder: string;
  calText: string;
}

export interface WorkProjectMeta {
  icon: LucideIcon;
  shortCode: string;
  accent: WorkProjectAccent;
}

/** Mix each project hue with theme surfaces so event chips adapt to light/dark mode. */
function createAccent(
  dot: string,
  hue: string,
  backgroundMix = 24,
): WorkProjectAccent {
  return {
    dot,
    calBg: `color-mix(in oklch, ${hue} ${backgroundMix}%, var(--calendar-work-surface))`,
    calBorder: `color-mix(in oklch, ${hue} 62%, var(--calendar-grid-border))`,
    calText: "var(--calendar-work-text)",
  };
}

const PRESET_ACCENTS: Record<string, WorkProjectAccent> = {
  dbg: createAccent("oklch(0.65 0.16 268)", "oklch(0.57 0.17 268)"),
  connexion: createAccent("oklch(0.7 0.14 230)", "oklch(0.68 0.14 230)"),
  ocic: createAccent("oklch(0.68 0.16 146)", "oklch(0.65 0.16 146)"),
  sdbpp: createAccent("oklch(0.75 0.16 62)", "oklch(0.75 0.16 62)"),
};

const PALETTE: WorkProjectAccent[] = [
  createAccent("oklch(0.7 0.14 295)", "oklch(0.7 0.14 295)"),
  createAccent("oklch(0.75 0.16 62)", "oklch(0.75 0.16 62)"),
  createAccent("oklch(0.7 0.12 195)", "oklch(0.7 0.12 195)"),
  createAccent("oklch(0.68 0.17 22)", "oklch(0.68 0.17 22)"),
];

const FALLBACK_ACCENT = createAccent(
  "oklch(0.62 0.015 264)",
  "oklch(0.62 0.015 264)",
  18,
);

export function workTaskProjectName(task: {
  projectName?: string | undefined;
  company?: string | undefined;
}): string {
  return (task.projectName || task.company || "").trim();
}

export function workProjectAccent(projectName: string): WorkProjectAccent {
  const key = projectName.trim().toLowerCase();
  if (!key) return FALLBACK_ACCENT;
  if (PRESET_ACCENTS[key]) return PRESET_ACCENTS[key]!;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length]!;
}

export function workProjectMeta(projectName: string): WorkProjectMeta {
  const raw = projectName.trim();
  const key = raw.toLowerCase();
  const accent = workProjectAccent(raw);
  if (key === "dbg") {
    return { icon: Layers3, shortCode: "DBG", accent };
  }
  if (key === "connexion") {
    return { icon: Building2, shortCode: "CNX", accent };
  }
  if (key === "ocic") {
    return { icon: Landmark, shortCode: "OCIC", accent };
  }
  if (key === "sdbpp") {
    return { icon: Package, shortCode: "SDBPP", accent };
  }
  const shortCode = raw
    ? raw.length <= 5
      ? raw.toUpperCase()
      : raw.slice(0, 4).toUpperCase()
    : "WRK";
  return { icon: FolderKanban, shortCode, accent };
}
