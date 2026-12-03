import { useCallback } from "react";
import { create } from "zustand";

export type GlobalScope = "All" | "Personal" | "Studio";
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
  theme: "dark" | "light";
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
  setTheme: (theme: "dark" | "light") => void;
  toggleTheme: () => void;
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
export const FILTERS_KEY = "rv-filters-v1";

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

function applyThemeToDom(theme: "dark" | "light") {
  if (typeof document === "undefined") return;
  const isLight = theme === "light";
  document.documentElement.classList.toggle("light", isLight);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", isLight ? "#fafafa" : "#090909");
  }
}

export const useUIStore = create<UIState>((set, get) => ({
  scope: "All",
  privacyHidden: false,
  theme: "dark",
  quickAddOpen: false,
  quickAddTab: "expense",
  paletteOpen: false,
  hydrated: false,
  filters: loadStoredFilters(),

  hydrateFromStorage: () => {
    if (typeof window === "undefined" || get().hydrated) return;
    const rawScope = localStorage.getItem(SCOPE_KEY);
    const scope: GlobalScope =
      rawScope === "Personal" || rawScope === "Studio" ? rawScope : "All";
    const privacyHidden = localStorage.getItem(PRIVACY_KEY) === "1";
    const theme: "dark" | "light" =
      localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
    const filters = loadStoredFilters();
    applyThemeToDom(theme);
    set({ scope, privacyHidden, theme, filters, hydrated: true });
  },

  setScope: (scope) => {
    if (typeof window !== "undefined") {
      localStorage.setItem(SCOPE_KEY, scope);
    }
    set({ scope });
  },

  toggleScope: () => {
    const order: GlobalScope[] = ["All", "Personal", "Studio"];
    const next = order[(order.indexOf(get().scope) + 1) % order.length]!;
    get().setScope(next);
  },

  setPrivacyHidden: (privacyHidden) => {
    if (typeof window !== "undefined") {
      localStorage.setItem(PRIVACY_KEY, privacyHidden ? "1" : "0");
    }
    set({ privacyHidden });
  },

  togglePrivacyHidden: () => {
    get().setPrivacyHidden(!get().privacyHidden);
  },

  setTheme: (theme) => {
    if (typeof window !== "undefined") {
      localStorage.setItem(THEME_KEY, theme);
    }
    applyThemeToDom(theme);
    set({ theme });
  },

  toggleTheme: () => {
    get().setTheme(get().theme === "light" ? "dark" : "light");
  },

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
