import { useCallback } from "react";
import { create } from "zustand";

export type GlobalScope = "All" | "Personal" | "Studio";
export type TextScale = 75 | 100 | 150;
export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type QuickAddTab =
  | "expense"
  | "income"
  | "scan"
  | "task"
  | "reminder"
  | "note";

interface UIState {
  scope: GlobalScope;
  privacyHidden: boolean;
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  textScale: TextScale;
  editingLayout: boolean;
  quickAddOpen: boolean;
  quickAddTab: QuickAddTab;
  paletteOpen: boolean;
  hydrated: boolean;
  filters: Record<string, string>;
  hydrateFromStorage: () => void;
  setScope: (scope: GlobalScope) => void;
  toggleScope: () => void;
  setPrivacyHidden: (hidden: boolean) => void;
  togglePrivacyHidden: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setTextScale: (scale: TextScale) => void;
  cycleTextScale: () => void;
  setEditingLayout: (editing: boolean) => void;
  toggleEditingLayout: () => void;
  openQuickAdd: (tab?: QuickAddTab) => void;
  closeQuickAdd: () => void;
  setQuickAddTab: (tab: QuickAddTab) => void;
  setPaletteOpen: (open: boolean) => void;
  setFilter: (key: string, value: string) => void;
  resetFilters: (prefix?: string) => void;
}

const SCOPE_KEY = "rv-global-scope";
const PRIVACY_KEY = "rv-hide-bal";
const THEME_KEY = "rv-theme";
const TEXT_SCALE_KEY = "rv-text-scale";
export const FILTERS_KEY = "rv-filters-v1";

let systemMediaListenerAttached = false;

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function resolveThemeMode(mode: ThemeMode): ResolvedTheme {
  if (mode === "system") return getSystemTheme();
  return mode;
}

function loadStoredFilters(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(FILTERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") clean[k] = v;
    }
    return clean;
  } catch {
    return {};
  }
}

function saveStoredFilters(filters: Record<string, string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FILTERS_KEY, JSON.stringify(filters));
  } catch {
    // ignore storage errors
  }
}

function safeGetStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-browsing errors on iOS Safari
  }
}

function applyThemeToDom(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveThemeMode(mode);
  if (typeof document === "undefined") return resolved;
  const isLight = resolved === "light";
  document.documentElement.classList.toggle("light", isLight);
  document.documentElement.classList.toggle("dark", !isLight);
  document.documentElement.dataset["themeMode"] = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", isLight ? "#FFFFFF" : "#000000");
  }
  const appleBar = document.querySelector(
    'meta[name="apple-mobile-web-app-status-bar-style"]',
  );
  if (appleBar) {
    appleBar.setAttribute(
      "content",
      isLight ? "default" : "black-translucent",
    );
  }
  return resolved;
}

function applyTextScaleToDom(scale: TextScale) {
  if (typeof document === "undefined") return;
  // 100% -> 16px base, 75% -> 12.8px compact, 150% -> 20px comfortable large
  const pct = scale === 75 ? "82%" : scale === 150 ? "122%" : "100%";
  document.documentElement.style.fontSize = pct;
}

export const useUIStore = create<UIState>((set, get) => ({
  scope: "All",
  privacyHidden: false,
  theme: "light",
  resolvedTheme: "light",
  textScale: 100,
  editingLayout: false,
  quickAddOpen: false,
  quickAddTab: "expense",
  paletteOpen: false,
  hydrated: false,
  filters: loadStoredFilters(),

  hydrateFromStorage: () => {
    if (typeof window === "undefined" || get().hydrated) return;
    const rawScope = safeGetStorage(SCOPE_KEY);
    const scope: GlobalScope =
      rawScope === "Personal" || rawScope === "Studio" ? rawScope : "All";
    const privacyHidden = safeGetStorage(PRIVACY_KEY) === "1";
    const rawTheme = safeGetStorage(THEME_KEY);
    const theme: ThemeMode =
      rawTheme === "dark" || rawTheme === "light" || rawTheme === "system"
        ? rawTheme
        : "light";
    const rawScale = Number(safeGetStorage(TEXT_SCALE_KEY));
    const textScale: TextScale =
      rawScale === 75 || rawScale === 150 ? rawScale : 100;
    const filters = loadStoredFilters();
    const resolvedTheme = applyThemeToDom(theme);
    applyTextScaleToDom(textScale);

    if (
      !systemMediaListenerAttached &&
      typeof window.matchMedia === "function"
    ) {
      systemMediaListenerAttached = true;
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const handleMediaChange = () => {
        if (useUIStore.getState().theme === "system") {
          const nextResolved = applyThemeToDom("system");
          useUIStore.setState({ resolvedTheme: nextResolved });
        }
      };
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", handleMediaChange);
      }
    }

    set({
      scope,
      privacyHidden,
      theme,
      resolvedTheme,
      textScale,
      filters,
      hydrated: true,
    });
  },

  setScope: (scope) => {
    safeSetStorage(SCOPE_KEY, scope);
    set({ scope });
  },

  toggleScope: () => {
    const order: GlobalScope[] = ["All", "Personal", "Studio"];
    const next = order[(order.indexOf(get().scope) + 1) % order.length]!;
    get().setScope(next);
  },

  setPrivacyHidden: (privacyHidden) => {
    safeSetStorage(PRIVACY_KEY, privacyHidden ? "1" : "0");
    set({ privacyHidden });
  },

  togglePrivacyHidden: () => {
    get().setPrivacyHidden(!get().privacyHidden);
  },

  setTheme: (theme) => {
    safeSetStorage(THEME_KEY, theme);
    const resolvedTheme = applyThemeToDom(theme);
    set({ theme, resolvedTheme });
  },

  toggleTheme: () => {
    const current = resolveThemeMode(get().theme);
    get().setTheme(current === "light" ? "dark" : "light");
  },

  setTextScale: (textScale) => {
    safeSetStorage(TEXT_SCALE_KEY, String(textScale));
    applyTextScaleToDom(textScale);
    set({ textScale });
  },

  cycleTextScale: () => {
    const order: TextScale[] = [75, 100, 150];
    const next = order[(order.indexOf(get().textScale) + 1) % order.length]!;
    get().setTextScale(next);
  },

  setEditingLayout: (editingLayout) => set({ editingLayout }),

  toggleEditingLayout: () =>
    set((state) => ({ editingLayout: !state.editingLayout })),

  openQuickAdd: (tab = "expense") =>
    set({ quickAddOpen: true, quickAddTab: tab }),

  closeQuickAdd: () => set({ quickAddOpen: false }),

  setQuickAddTab: (quickAddTab) => set({ quickAddTab }),

  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),

  setFilter: (key, value) => {
    set((state) => {
      if (state.filters[key] === value) return state;
      const next = { ...state.filters, [key]: value };
      saveStoredFilters(next);
      return { filters: next };
    });
  },

  resetFilters: (prefix) => {
    set((state) => {
      const next: Record<string, string> = {};
      if (prefix) {
        for (const [k, v] of Object.entries(state.filters)) {
          if (!k.startsWith(prefix)) next[k] = v;
        }
      }
      saveStoredFilters(next);
      return { filters: next };
    });
  },
}));

/**
 * Persisted filter state remembered across route changes and page reloads.
 */
export function useRememberedFilter<T extends string>(
  key: string,
  defaultValue: T,
  allowedValues?: readonly T[],
): [T, (next: T | ((prev: T) => T)) => void] {
  const raw = useUIStore((s) => s.filters[key]);
  const setFilter = useUIStore((s) => s.setFilter);

  const isAllowed = (val: string | undefined): val is T => {
    if (val === undefined) return false;
    if (!allowedValues) return true;
    return (allowedValues as readonly string[]).includes(val);
  };

  const value: T = isAllowed(raw) ? raw : defaultValue;

  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      const curRaw = useUIStore.getState().filters[key];
      const cur: T =
        curRaw !== undefined &&
        (!allowedValues ||
          (allowedValues as readonly string[]).includes(curRaw))
          ? (curRaw as T)
          : defaultValue;
      const resolved = typeof next === "function" ? next(cur) : next;
      setFilter(key, resolved);
    },
    [key, defaultValue, allowedValues, setFilter],
  );

  return [value, setValue];
}
