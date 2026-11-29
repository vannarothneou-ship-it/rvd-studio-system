import { create } from "zustand";

export type GlobalScope = "All" | "Personal" | "Studio";
export type QuickAddTab =
  "expense" | "income" | "scan" | "task" | "reminder" | "note";

interface UIState {
  scope: GlobalScope;
  privacyHidden: boolean;
  theme: "dark" | "light";
  quickAddOpen: boolean;
  quickAddTab: QuickAddTab;
  paletteOpen: boolean;
  hydrated: boolean;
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
}

const SCOPE_KEY = "rv-global-scope";
const PRIVACY_KEY = "rv-hide-bal";
const THEME_KEY = "rv-theme";

function applyThemeToDom(theme: "dark" | "light") {
  if (typeof document === "undefined") return;
  const isLight = theme === "light";
  document.documentElement.classList.toggle("light", isLight);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", isLight ? "#f6f7f9" : "#101218");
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

  hydrateFromStorage: () => {
    if (typeof window === "undefined" || get().hydrated) return;
    const rawScope = localStorage.getItem(SCOPE_KEY);
    const scope: GlobalScope =
      rawScope === "Personal" || rawScope === "Studio" ? rawScope : "All";
    const privacyHidden = localStorage.getItem(PRIVACY_KEY) === "1";
    const theme: "dark" | "light" =
      localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
    applyThemeToDom(theme);
    set({ scope, privacyHidden, theme, hydrated: true });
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
}));
