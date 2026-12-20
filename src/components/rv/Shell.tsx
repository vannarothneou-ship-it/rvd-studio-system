import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  AlertTriangle,
  Briefcase,
  CalendarDays,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  Grid2x2,
  Home,
  Images,
  LayoutGrid,
  Menu,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Type,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import { m } from "motion/react";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  OfflineIndicator,
  PWAInstallButton,
  SWUpdatePrompt,
} from "@/components/rv/PWAInstallButton";
import {
  ReceiptScannerProvider,
  useReceiptScanner,
} from "@/components/rv/ReceiptScannerContext";
import { BackToTop } from "@/components/rv/BackToTop";
import { BottomSheet, SlideDrawer } from "@/components/rv/ui";
import { scrollToTop, startSafeViewTransition } from "@/lib/scroll";
import { retryPersistDB, usePersistStatus } from "@/lib/store";
import { ledgerRepository } from "@/lib/repository";
import {
  getR2SyncState,
  isR2SyncEnabled,
  subscribeR2SyncEnabled,
  subscribeR2SyncState,
} from "@/lib/r2-sync-adapter";
import {
  getCloudSyncState,
  getSupabaseSession,
  subscribeCloudSyncState,
  subscribeSupabaseSession,
} from "@/lib/supabase-adapter";
import {
  resolveThemeMode,
  useUIStore,
  type GlobalScope,
  type TextScale,
} from "@/lib/ui-store";
import { cn } from "@/lib/utils";

const LazyCommandPalette = lazy(() =>
  import("@/components/rv/CommandPalette").then((m) => ({
    default: m.CommandPalette,
  })),
);

const LazyQuickAddSheet = lazy(() =>
  import("@/components/rv/QuickAddSheet").then((m) => ({
    default: m.QuickAddSheet,
  })),
);

const LazyNotificationManager = lazy(() =>
  import("@/components/rv/NotificationManager").then((m) => ({
    default: m.NotificationManager,
  })),
);

const SIDEBAR_GROUPS = [
  {
    label: "Workspace",
    items: [
      { to: "/", label: "Today", icon: Home },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
      { to: "/personal", label: "Money", icon: Wallet },
      { to: "/projects", label: "Projects", icon: FolderKanban },
    ],
  },
  {
    label: "Studio",
    items: [
      { to: "/invoices", label: "Billing", icon: FileText },
      { to: "/portfolio", label: "Portfolio", icon: Images },
    ],
  },
] as const;

const SIDEBAR_FOOTER_ITEMS = [
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

const MOBILE_TABS = [
  { to: "/", label: "Today", icon: Home },
  { to: "/personal", label: "Money", icon: Wallet },
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/more", label: "More", icon: Grid2x2 },
] as const;

const SCOPE_OPTIONS: { id: GlobalScope; label: string }[] = [
  { id: "All", label: "All" },
  { id: "Personal", label: "Personal" },
  { id: "Studio", label: "Studio" },
];

export function Shell({ children }: { children: ReactNode }) {
  return (
    <ReceiptScannerProvider>
      <ShellInner>{children}</ShellInner>
    </ReceiptScannerProvider>
  );
}

function ShellInner({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const routeSearch = useRouterState({
    select: (r) => r.location.search,
  }) as Record<string, unknown>;
  const navigate = useNavigate();
  const { openScanner } = useReceiptScanner();

  const scope = useUIStore((s) => s.scope);
  const setScope = useUIStore((s) => s.setScope);
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const togglePrivacyHidden = useUIStore((s) => s.togglePrivacyHidden);
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const textScale = useUIStore((s) => s.textScale);
  const setTextScale = useUIStore((s) => s.setTextScale);
  const cycleTextScale = useUIStore((s) => s.cycleTextScale);
  const editingLayout = useUIStore((s) => s.editingLayout);
  const toggleEditingLayout = useUIStore((s) => s.toggleEditingLayout);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const quickAddOpen = useUIStore((s) => s.quickAddOpen);
  const paletteOpen = useUIStore((s) => s.paletteOpen);
  const setPaletteOpen = useUIStore((s) => s.setPaletteOpen);

  const [paletteMounted, setPaletteMounted] = useState(false);
  const [quickAddMounted, setQuickAddMounted] = useState(false);
  const [notifMounted, setNotifMounted] = useState(false);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [tabletNavOpen, setTabletNavOpen] = useState(false);
  const [cloudSession, setCloudSession] = useState(() => getSupabaseSession());
  const [r2Enabled, setR2Enabled] = useState(() => isR2SyncEnabled());
  const persistStatus = usePersistStatus();
  const indexedDbPersistStatus = useSyncExternalStore(
    ledgerRepository.subscribePersistenceStatus,
    ledgerRepository.getPersistenceStatus,
    ledgerRepository.getPersistenceStatus,
  );
  const cloudSyncState = useSyncExternalStore(
    subscribeCloudSyncState,
    getCloudSyncState,
    getCloudSyncState,
  );
  const r2SyncState = useSyncExternalStore(
    subscribeR2SyncState,
    getR2SyncState,
    getR2SyncState,
  );
  const light = resolveThemeMode(theme) === "light";

  useEffect(() => subscribeSupabaseSession(setCloudSession), []);
  useEffect(() => subscribeR2SyncEnabled(setR2Enabled), []);

  const activeCloudBackend: "supabase" | "cloudflare" | null = cloudSession
    ? "supabase"
    : r2Enabled
      ? "cloudflare"
      : null;
  const activeSyncState =
    activeCloudBackend === "cloudflare" ? r2SyncState : cloudSyncState;
  const activeCloudLabel =
    activeCloudBackend === "cloudflare"
      ? r2SyncState.lastSyncedAt
        ? `Cloudflare · ${new Date(r2SyncState.lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
        : "Cloudflare auto-sync active"
      : activeCloudBackend === "supabase"
        ? cloudSession?.user.email || "Supabase auto-sync active"
        : "Local IndexedDB · Connect cloud";

  useEffect(() => {
    if (quickAddOpen) setQuickAddMounted(true);
  }, [quickAddOpen]);

  useEffect(() => {
    const id = window.setTimeout(() => setNotifMounted(true), 700);
    return () => window.clearTimeout(id);
  }, []);

  const togglePalette = useCallback(
    (next?: boolean) => {
      setPaletteMounted(true);
      setPaletteOpen(typeof next === "boolean" ? next : !paletteOpen);
    },
    [paletteOpen, setPaletteOpen],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePalette();
      } else if (e.key === "Escape" && paletteOpen) {
        e.preventDefault();
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen, setPaletteOpen, togglePalette]);

  const hasActiveQuickOverride =
    privacyHidden || editingLayout || textScale !== 100 || scope !== "All";

  const isActive = (to: string) =>
    to === "/"
      ? path === "/"
      : to === "/projects"
        ? path.startsWith("/projects") || path.startsWith("/work")
        : to === "/personal"
          ? path.startsWith("/personal") ||
            path.startsWith("/finance") ||
            path.startsWith("/studio")
          : to === "/invoices"
            ? path.startsWith("/invoices") ||
              path.startsWith("/clients") ||
              path.startsWith("/services")
            : to === "/settings"
              ? path.startsWith("/settings") || path.startsWith("/more")
              : path.startsWith(to);

  const isStudioRoute =
    path.startsWith("/studio") ||
    path.startsWith("/clients") ||
    path.startsWith("/services") ||
    path.startsWith("/invoices") ||
    path.startsWith("/finance") ||
    path.startsWith("/projects") ||
    path.startsWith("/work") ||
    path.startsWith("/portfolio");

  const pageLabel =
    path === "/"
      ? "Today"
      : path.startsWith("/calendar")
        ? "Calendar"
        : path.startsWith("/personal")
          ? "Money"
          : path.startsWith("/projects")
            ? "Projects"
            : path.startsWith("/portfolio")
              ? "Portfolio"
              : path.startsWith("/more")
                ? "More"
                : path.startsWith("/studio")
                  ? "Studio"
                  : path.startsWith("/clients")
                    ? "Clients"
                    : path.startsWith("/services")
                      ? "Services"
                      : path.startsWith("/invoices")
                        ? "Documents"
                        : path.startsWith("/finance")
                          ? "Finance"
                          : path.startsWith("/work")
                            ? "Projects"
                            : "Settings";

  const handleBottomTabClick =
    (to: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (isActive(to)) {
        e.preventDefault();
        scrollToTop();
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("rv:tab-retap", { detail: { to } }),
          );
        }
      }
    };

  const swipeTabs = ["/", "/personal", "/projects", "/calendar", "/more"] as const;
  const activeTabIndex =
    path.startsWith("/settings") ||
    path.startsWith("/invoices") ||
    path.startsWith("/clients") ||
    path.startsWith("/services") ||
    path.startsWith("/portfolio")
      ? swipeTabs.indexOf("/more")
      : path.startsWith("/work")
        ? swipeTabs.indexOf("/projects")
        : path.startsWith("/finance") || path.startsWith("/studio")
          ? swipeTabs.indexOf("/personal")
          : swipeTabs.findIndex((t) =>
              t === "/" ? path === "/" : path.startsWith(t),
            );

  const prevTabIndexRef = useRef<number>(activeTabIndex);
  const [swipeDir, setSwipeDir] = useState<-1 | 0 | 1>(0);
  useEffect(() => {
    const prev = prevTabIndexRef.current;
    if (prev >= 0 && activeTabIndex >= 0 && prev !== activeTabIndex) {
      setSwipeDir(activeTabIndex > prev ? 1 : -1);
    } else if (prev !== activeTabIndex) {
      setSwipeDir(0);
    }
    prevTabIndexRef.current = activeTabIndex;
  }, [activeTabIndex]);

  const swipeStartRef = useRef<{
    x: number;
    y: number;
    time: number;
    ignore: boolean;
  } | null>(null);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (activeTabIndex < 0 || e.touches.length !== 1) {
      swipeStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (
      target.closest(
        '[role="dialog"], input, textarea, select, [data-no-swipe], .fc',
      )
    ) {
      swipeStartRef.current = null;
      return;
    }
    let cur: HTMLElement | null = target;
    let inHorizontalScroll = false;
    while (cur && cur !== e.currentTarget) {
      if (
        cur.scrollWidth > cur.clientWidth + 6 &&
        window.getComputedStyle(cur).overflowX !== "visible"
      ) {
        inHorizontalScroll = true;
        break;
      }
      cur = cur.parentElement;
    }
    const t = e.touches[0]!;
    swipeStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      time: Date.now(),
      ignore: inHorizontalScroll,
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.ignore || activeTabIndex < 0) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const dt = Date.now() - start.time;
    if (dt > 520 || Math.abs(dx) < 62 || Math.abs(dx) < Math.abs(dy) * 1.35) {
      return;
    }
    const nextIdx =
      dx < 0
        ? Math.min(swipeTabs.length - 1, activeTabIndex + 1)
        : Math.max(0, activeTabIndex - 1);
    if (nextIdx !== activeTabIndex) {
      setSwipeDir(nextIdx > activeTabIndex ? 1 : -1);
      startSafeViewTransition(() => navigate({ to: swipeTabs[nextIdx]! }));
    }
  };

  const isWideWorkspace =
    /^\/invoices\/[^/]+$/.test(path) ||
    (path.startsWith("/portfolio") && routeSearch?.["view"] === "studio");

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="min-h-[100dvh] pb-0 sm:flex sm:pb-0"
    >
      {/* Tablet Compact Rail (640px–1024px) & Desktop Persistent Sidebar (>=1024px) */}
      <aside
        aria-label="Workspace navigation"
        className="no-print hidden w-[72px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-2 py-4 sm:sticky sm:top-0 sm:flex sm:h-[100dvh] lg:w-60 lg:px-3.5 lg:py-5 xl:w-[248px]"
      >
        <div className="mb-4 flex items-center justify-center lg:mb-5 lg:justify-between lg:px-1.5">
          <Link to="/" className="ios-tap flex min-w-0 items-center gap-2.5">
            <img
              src="/apple-touch-icon.png"
              alt="RothVan"
              className="h-8 w-8 shrink-0 rounded-lg border border-border object-cover"
            />
            <div className="hidden min-w-0 lg:block">
              <p className="truncate font-display text-sm font-semibold tracking-[-0.015em] text-sidebar-foreground">
                RothVan
              </p>
              <p className="truncate text-[0.72rem] text-muted-foreground">
                Ledger workspace
              </p>
            </div>
          </Link>
        </div>

        {/* Tablet Expand Drawer Trigger */}
        <button
          type="button"
          onClick={() => setTabletNavOpen(true)}
          aria-label="Expand navigation menu"
          title="Expand navigation"
          className="ios-tap mx-auto mb-3 grid h-10 w-10 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:text-foreground lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="no-scrollbar flex-1 space-y-5 overflow-y-auto pr-0.5">
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 hidden px-2.5 text-[0.7rem] font-medium text-muted-foreground lg:block">
                {group.label}
              </p>
              <ul className="space-y-1 lg:space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const on = isActive(item.to);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        title={item.label}
                        aria-label={item.label}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "ios-tap relative flex min-h-[40px] items-center justify-center gap-2.5 rounded-lg px-2 text-[0.84rem] font-medium transition-colors lg:min-h-[38px] lg:justify-start lg:px-2.5",
                          on
                            ? "bg-sidebar-accent text-sidebar-accent-foreground"
                            : "text-muted-foreground hover:bg-card hover:text-foreground",
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-[18px] w-[18px] shrink-0 lg:h-4 lg:w-4",
                            on ? "text-primary" : "text-current",
                          )}
                        />
                        <span className="hidden truncate lg:inline">
                          {item.label}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-3 space-y-2.5 border-t border-sidebar-border pt-3">
          <ul className="space-y-1 lg:space-y-0.5">
            {SIDEBAR_FOOTER_ITEMS.map((item) => {
              const Icon = item.icon;
              const on = isActive(item.to);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    title={item.label}
                    aria-label={item.label}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "ios-tap relative flex min-h-[40px] items-center justify-center gap-2.5 rounded-lg px-2 text-[0.84rem] font-medium transition-colors lg:min-h-[38px] lg:justify-start lg:px-2.5",
                      on
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-muted-foreground hover:bg-card hover:text-foreground",
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-[18px] w-[18px] shrink-0 lg:h-4 lg:w-4",
                        on ? "text-primary" : "text-current",
                      )}
                    />
                    <span className="hidden truncate lg:inline">
                      {item.label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link
            to="/settings"
            hash="cloud-sync"
            title={activeCloudBackend ? "Cloud sync active" : "Local storage"}
            className="hidden rounded-xl border border-border bg-card px-3 py-2.5 transition-colors hover:bg-surface-sunken lg:block"
          >
            <div className="flex items-center justify-between gap-2 text-[0.74rem]">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                {activeCloudBackend ? (
                  <Cloud className="h-3.5 w-3.5 text-positive" />
                ) : (
                  <CloudOff className="h-3.5 w-3.5 text-muted-foreground" />
                )}
                Ledger Sync
              </span>
              <span
                className={cn(
                  "font-num inline-flex items-center gap-1 font-medium",
                  indexedDbPersistStatus.state === "failed" ||
                    activeSyncState.phase === "error"
                    ? "text-destructive"
                    : activeSyncState.phase === "conflict" ||
                        activeSyncState.phase === "offline" ||
                        indexedDbPersistStatus.state === "saving" ||
                        activeSyncState.phase === "syncing"
                      ? "text-warning"
                      : activeCloudBackend
                        ? "text-positive"
                        : "text-muted-foreground",
                )}
              >
                {indexedDbPersistStatus.state === "failed"
                  ? "Attention"
                  : activeSyncState.phase === "conflict"
                    ? "Conflict"
                    : activeSyncState.phase === "offline"
                      ? "Offline"
                      : activeSyncState.phase === "error"
                        ? "Error"
                        : activeSyncState.phase === "syncing"
                          ? "Syncing…"
                          : indexedDbPersistStatus.state === "saving"
                            ? "Saving"
                            : activeCloudBackend
                              ? "Cloud on"
                              : "Local"}
              </span>
            </div>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-surface-sunken">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-200",
                  indexedDbPersistStatus.state === "failed" ||
                    activeSyncState.phase === "error"
                    ? "w-full bg-destructive"
                    : activeSyncState.phase === "conflict" ||
                        activeSyncState.phase === "offline"
                      ? "w-3/4 bg-warning"
                      : indexedDbPersistStatus.state === "saving" ||
                          activeSyncState.phase === "syncing"
                        ? "w-2/3 bg-primary"
                        : activeCloudBackend
                          ? "w-full bg-positive"
                          : "w-full bg-muted-foreground/50",
                )}
              />
            </div>
            <p className="mt-1.5 truncate text-[0.7rem] text-muted-foreground">
              {activeCloudLabel}
            </p>
          </Link>
          <div className="hidden lg:block">
            <PWAInstallButton />
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Sticky Top Header */}
        <header className="no-print glass-strong sticky top-0 z-40 w-full border-x-0 border-t-0 border-b border-border px-2.5 pt-[max(0.25rem,env(safe-area-inset-top))] sm:px-5 sm:py-0">
          <div
            className={cn(
              "mx-auto flex h-[54px] items-center justify-between gap-2 sm:h-14 sm:gap-3",
              isWideWorkspace ? "max-w-[1680px]" : "max-w-[1280px]",
            )}
          >
            {/* Mobile Left: Brand + Current Page Title */}
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:hidden">
              <Link
                to="/"
                aria-label={`RothVan — ${pageLabel}`}
                className="ios-tap flex min-w-0 items-center gap-2 rounded-lg pr-1"
              >
                <img
                  src="/apple-touch-icon.png"
                  alt="RothVan"
                  className="h-[32px] w-[32px] shrink-0 rounded-lg border border-border object-cover"
                />
                <span className="truncate font-display text-[16px] font-semibold tracking-[-0.02em] text-foreground">
                  {pageLabel}
                </span>
              </Link>
            </div>

            {/* Mobile Right: 4 Spacious 44px Touch Targets — Theme Toggle ALWAYS Visible */}
            <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
              <button
                type="button"
                onClick={() => openQuickAdd("expense")}
                aria-label="Smart Add"
                title="Smart Add"
                className="ios-tap grid h-[42px] w-[42px] min-[375px]:h-[44px] min-[375px]:w-[44px] place-items-center rounded-lg bg-primary text-primary-foreground"
              >
                <Plus className="h-[19px] w-[19px]" />
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  light ? "Switch to dark mode" : "Switch to light mode"
                }
                title={light ? "Switch to dark mode" : "Switch to light mode"}
                className="ios-tap grid h-[42px] w-[42px] min-[375px]:h-[44px] min-[375px]:w-[44px] place-items-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-surface-sunken"
              >
                {light ? (
                  <Moon className="h-[18px] w-[18px]" />
                ) : (
                  <Sun className="h-[18px] w-[18px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => togglePalette(true)}
                aria-label="Search & command bar"
                title="Search"
                className="ios-tap grid h-[42px] w-[42px] min-[375px]:h-[44px] min-[375px]:w-[44px] place-items-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-surface-sunken hover:text-foreground"
              >
                <Search className="h-[18px] w-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => setMobileControlsOpen(true)}
                aria-label="Quick display & studio controls"
                aria-expanded={mobileControlsOpen}
                title="Display, scan & studio controls"
                className={cn(
                  "ios-tap relative grid h-[42px] w-[42px] min-[375px]:h-[44px] min-[375px]:w-[44px] place-items-center rounded-lg border transition-colors",
                  hasActiveQuickOverride || cloudSyncState.phase === "conflict"
                    ? "border-primary/45 bg-blue-tint text-blue-strong"
                    : "border-border bg-card text-muted-foreground hover:bg-surface-sunken hover:text-foreground",
                )}
              >
                <SlidersHorizontal className="h-[18px] w-[18px]" />
              </button>
            </div>

            {/* Tablet & Desktop Left Actions: Smart Add + Search + Scope Switcher */}
            <div className="hidden items-center gap-2 sm:flex">
              <button
                type="button"
                onClick={() => openQuickAdd("expense")}
                aria-label="Smart Add"
                title="Smart Add (type naturally — e.g. coffee 1.65)"
                className="ios-tap inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[0.84rem] font-medium leading-none text-primary-foreground transition-colors hover:bg-[var(--primary-hover,var(--primary))]"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>Smart Add</span>
              </button>
              <button
                type="button"
                onClick={() => togglePalette(true)}
                aria-label="Search & command bar (⌘K)"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[0.84rem] text-muted-foreground transition-colors hover:bg-surface-sunken hover:text-foreground"
              >
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">Search</span>
                <kbd className="font-num hidden rounded border border-border bg-surface-sunken px-1.5 py-0.5 text-[0.68rem] font-medium text-muted-foreground lg:inline">
                  ⌘K
                </kbd>
              </button>
              <div
                role="group"
                aria-label="Workspace scope"
                className="hidden items-center rounded-lg border border-border bg-surface-sunken p-0.5 lg:inline-flex"
              >
                {SCOPE_OPTIONS.map((opt) => {
                  const active = scope === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setScope(opt.id)}
                      aria-pressed={active}
                      className={cn(
                        "rounded-md px-2.5 py-1.5 text-[0.78rem] font-medium leading-none transition-colors",
                        active
                          ? "bg-card text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tablet & Desktop Utility Controls */}
            <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
              {/* Text Scale Toggle (75% / 100% / 150%) */}
              <button
                type="button"
                onClick={cycleTextScale}
                aria-label={`Text size ${textScale}% — click to switch`}
                title={`Text size: ${textScale}% (75% / 100% / 150%)`}
                className={cn(
                  "ios-tap inline-flex h-10 min-w-10 items-center justify-center gap-1 rounded-lg border border-border bg-card px-2.5 transition-colors",
                  textScale !== 100
                    ? "border-primary/45 bg-blue-tint text-blue-strong"
                    : "text-muted-foreground hover:bg-surface-sunken hover:text-foreground",
                )}
              >
                <Type className="h-4 w-4 shrink-0" />
                <span className="font-num text-[0.74rem] font-medium">
                  {textScale}%
                </span>
              </button>

              {/* Global Edit Layout / Arrange Toggle */}
              <button
                type="button"
                onClick={toggleEditingLayout}
                aria-label={
                  editingLayout ? "Done editing layout" : "Edit page layout"
                }
                aria-pressed={editingLayout}
                title={editingLayout ? "Done arranging" : "Edit layout"}
                className={cn(
                  "ios-tap grid h-10 w-10 place-items-center rounded-lg border border-border bg-card transition-colors",
                  editingLayout
                    ? "border-primary/45 bg-blue-tint text-blue-strong"
                    : "text-muted-foreground hover:bg-surface-sunken hover:text-foreground",
                )}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>

              {/* Privacy Eye Toggle */}
              <button
                type="button"
                onClick={togglePrivacyHidden}
                aria-label={privacyHidden ? "Show balances" : "Hide balances"}
                aria-pressed={privacyHidden}
                title={privacyHidden ? "Show balances" : "Hide balances"}
                className={cn(
                  "ios-tap grid h-10 w-10 place-items-center rounded-lg border border-border bg-card transition-colors",
                  privacyHidden
                    ? "border-primary/45 bg-blue-tint text-blue-strong"
                    : "text-muted-foreground hover:bg-surface-sunken hover:text-foreground",
                )}
              >
                {privacyHidden ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  light ? "Switch to dark mode" : "Switch to light mode"
                }
                title={light ? "Switch to dark mode" : "Switch to light mode"}
                className="ios-tap grid h-10 w-10 place-items-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-surface-sunken"
              >
                {light ? (
                  <Moon className="h-4 w-4" />
                ) : (
                  <Sun className="h-4 w-4" />
                )}
              </button>

              {/* Receipt Scanner */}
              <button
                type="button"
                onClick={() =>
                  openScanner(
                    scope === "Studio" || (scope === "All" && isStudioRoute)
                      ? "Studio"
                      : "Personal",
                  )
                }
                aria-label="Scan receipt"
                title="Scan receipt"
                className="ios-tap inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[0.84rem] font-medium leading-none text-foreground transition-colors hover:border-primary/45 hover:bg-blue-tint/50 hover:text-blue-strong"
              >
                <ScanLine className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden lg:inline">Scan</span>
              </button>
            </div>
          </div>
        </header>

        <main
          className={cn(
            "mx-auto w-full min-w-0 flex-1 px-3 pt-3 pb-[calc(6.25rem+env(safe-area-inset-bottom))] sm:px-5 sm:py-5 sm:pb-8",
            isWideWorkspace ? "max-w-[1680px]" : "max-w-[1280px]",
            swipeDir === 1
              ? "page-enter-next"
              : swipeDir === -1
                ? "page-enter-prev"
                : "page-enter",
          )}
        >
          {activeSyncState.phase === "conflict" && (
            <div
              role="alert"
              className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange/35 bg-orange-tint px-4 py-3 text-xs text-foreground"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    {activeCloudBackend === "cloudflare"
                      ? "Cloudflare sync needs your choice"
                      : "Cloud sync needs your choice"}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    Another device updated your studio data while this device had
                    offline edits.
                  </p>
                </div>
              </div>
              <Link
                to="/settings"
                hash={
                  activeCloudBackend === "supabase"
                    ? "supabase-sync"
                    : "cloud-sync"
                }
                className="inline-flex min-h-[38px] shrink-0 items-center rounded-lg bg-primary px-3.5 font-medium text-primary-foreground hover:bg-[var(--primary-hover,var(--primary))]"
              >
                Resolve in Settings
              </Link>
            </div>
          )}
          {persistStatus.lastError && (
            <div
              role="alert"
              className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/35 bg-red-tint px-4 py-3 text-xs text-foreground"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <div className="min-w-0">
                  <p className="font-semibold text-destructive">
                    {persistStatus.quotaExceeded
                      ? "Browser storage limit reached"
                      : "Local save issue"}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {persistStatus.lastError}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => retryPersistDB()}
                  className="inline-flex min-h-[36px] items-center rounded-lg border border-border bg-card px-3.5 font-medium hover:bg-surface-sunken"
                >
                  Retry Save
                </button>
                <Link
                  to="/settings"
                  hash="cloud-sync"
                  className="inline-flex min-h-[36px] items-center rounded-lg bg-primary px-3.5 font-medium text-primary-foreground hover:bg-[var(--primary-hover,var(--primary))]"
                >
                  Backup &amp; Storage
                </Link>
              </div>
            </div>
          )}
          {indexedDbPersistStatus.state === "failed" && (
            <div
              role="alert"
              className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/35 bg-red-tint px-4 py-3 text-xs text-foreground"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <div className="min-w-0">
                  <p className="font-semibold text-destructive">
                    IndexedDB save failed
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {indexedDbPersistStatus.lastError ??
                      "Your latest local database update could not be committed."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void ledgerRepository.retryPersistence()}
                className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg border border-border bg-card px-3.5 font-medium hover:bg-surface-sunken"
              >
                Retry IndexedDB Save
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Tablet Expanded Navigation Drawer */}
      <SlideDrawer
        open={tabletNavOpen}
        onClose={() => setTabletNavOpen(false)}
        title="RothVan Ledger"
        subtitle="Workspace navigation"
        side="left"
        widthClass="max-w-xs"
      >
        <div className="space-y-5">
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-2 text-xs font-medium text-muted-foreground">
                {group.label}
              </p>
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const on = isActive(item.to);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        onClick={() => setTabletNavOpen(false)}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                          on
                            ? "bg-sidebar-accent text-sidebar-accent-foreground"
                            : "text-muted-foreground hover:bg-surface-sunken hover:text-foreground",
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            on ? "text-primary" : "text-current",
                          )}
                        />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div className="border-t border-border pt-3">
            <ul className="space-y-1">
              {SIDEBAR_FOOTER_ITEMS.map((item) => {
                const Icon = item.icon;
                const on = isActive(item.to);
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      onClick={() => setTabletNavOpen(false)}
                      aria-current={on ? "page" : undefined}
                      className={cn(
                        "flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                        on
                          ? "bg-sidebar-accent text-sidebar-accent-foreground"
                          : "text-muted-foreground hover:bg-surface-sunken hover:text-foreground",
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          on ? "text-primary" : "text-current",
                        )}
                      />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </SlideDrawer>

      {/* Mobile 5-Tab Bottom Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2 pt-1 pb-[max(0.45rem,env(safe-area-inset-bottom))] min-[375px]:px-3 sm:hidden"
      >
        <div className="glass-strong pointer-events-auto mx-auto grid max-w-md grid-cols-5 items-center gap-0.5 rounded-2xl px-1.5 py-1 shadow-[var(--shadow-overlay)]">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const on =
              tab.to === "/more"
                ? path.startsWith("/more") ||
                  path.startsWith("/settings") ||
                  path.startsWith("/invoices") ||
                  path.startsWith("/clients") ||
                  path.startsWith("/services") ||
                  path.startsWith("/portfolio")
                : isActive(tab.to);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-label={tab.label}
                aria-current={on ? "page" : undefined}
                onClick={handleBottomTabClick(tab.to)}
                className={cn(
                  "ios-tap relative flex min-h-[48px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors",
                  on
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {on && (
                  <m.span
                    layoutId="mobile-nav-active-pill"
                    transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-blue-tint"
                  />
                )}
                <Icon
                  className={cn(
                    "relative z-10 h-[20px] w-[20px] shrink-0",
                    on && "text-primary",
                  )}
                  strokeWidth={on ? 2.2 : 1.75}
                />
                <span
                  className={cn(
                    "relative z-10 max-w-full truncate text-[10px] leading-none",
                    on ? "font-semibold text-primary" : "font-medium",
                  )}
                >
                  {tab.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Mobile Quick Display & Studio Controls Sheet */}
      <BottomSheet
        open={mobileControlsOpen}
        onClose={() => setMobileControlsOpen(false)}
        title="Display & Quick Controls"
        subtitle="RothVan Ledger"
      >
        <div className="space-y-4">
          {/* Light / Dark / System Mode */}
          <div className="space-y-1.5">
            <p className="label-mono">Appearance</p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setTheme("light")}
                aria-pressed={theme === "light"}
                className={cn(
                  "ios-tap inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                  theme === "light"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-surface-sunken",
                )}
              >
                <Sun className="h-3.5 w-3.5 shrink-0" />
                Light mode
              </button>
              <button
                type="button"
                onClick={() => setTheme("dark")}
                aria-pressed={theme === "dark"}
                className={cn(
                  "ios-tap inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                  theme === "dark"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-surface-sunken",
                )}
              >
                <Moon className="h-3.5 w-3.5 shrink-0" />
                Dark mode
              </button>
              <button
                type="button"
                onClick={() => setTheme("system")}
                aria-pressed={theme === "system"}
                className={cn(
                  "ios-tap inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                  theme === "system"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-surface-sunken",
                )}
              >
                <Monitor className="h-3.5 w-3.5 shrink-0" />
                System
              </button>
            </div>
          </div>

          {/* Text Scale */}
          <div className="space-y-1.5">
            <p className="label-mono">Text Size</p>
            <div className="grid grid-cols-3 gap-2">
              {([75, 100, 150] as TextScale[]).map((scale) => (
                <button
                  key={scale}
                  type="button"
                  onClick={() => setTextScale(scale)}
                  aria-pressed={textScale === scale}
                  className={cn(
                    "ios-tap font-num inline-flex min-h-[44px] items-center justify-center rounded-xl border text-sm font-semibold transition-colors",
                    textScale === scale
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-surface-2",
                  )}
                >
                  {scale}%
                </button>
              ))}
            </div>
          </div>

          {/* Workspace Scope */}
          <div className="space-y-1.5">
            <p className="label-mono">Workspace Focus</p>
            <div className="grid grid-cols-3 gap-2">
              {SCOPE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id)}
                  aria-pressed={scope === opt.id}
                  className={cn(
                    "ios-tap inline-flex min-h-[44px] items-center justify-center rounded-xl border text-sm font-semibold transition-colors",
                    scope === opt.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-surface-2",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Studio Tools */}
          <div className="space-y-1.5">
            <p className="label-mono">Tools</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileControlsOpen(false);
                  openScanner(
                    scope === "Studio" || (scope === "All" && isStudioRoute)
                      ? "Studio"
                      : "Personal",
                  );
                }}
                className="ios-tap flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-surface-sunken"
              >
                <ScanLine className="h-4 w-4 text-primary" />
                Scan Receipt
              </button>

              <button
                type="button"
                onClick={togglePrivacyHidden}
                aria-pressed={privacyHidden}
                className={cn(
                  "ios-tap flex min-h-[48px] items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-colors",
                  privacyHidden
                    ? "border-primary/45 bg-blue-tint text-blue-strong"
                    : "border-border bg-card text-foreground hover:bg-surface-sunken",
                )}
              >
                {privacyHidden ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
                {privacyHidden ? "Hidden" : "Privacy"}
              </button>

              <button
                type="button"
                onClick={() => {
                  toggleEditingLayout();
                  setMobileControlsOpen(false);
                }}
                aria-pressed={editingLayout}
                className={cn(
                  "ios-tap flex min-h-[48px] items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-colors",
                  editingLayout
                    ? "border-primary/45 bg-blue-tint text-blue-strong"
                    : "border-border bg-card text-foreground hover:bg-surface-sunken",
                )}
              >
                <LayoutGrid className="h-4 w-4" />
                {editingLayout ? "Done Layout" : "Edit Layout"}
              </button>

              <Link
                to="/settings"
                onClick={() => setMobileControlsOpen(false)}
                className="ios-tap flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-surface-sunken"
              >
                <Settings className="h-4 w-4 text-muted-foreground" />
                Settings
              </Link>
            </div>
          </div>

          {/* Cloud Sync Quick Status */}
          <Link
            to="/settings"
            hash="cloud-sync"
            onClick={() => setMobileControlsOpen(false)}
            className="ios-tap flex min-h-[54px] items-center justify-between gap-3 rounded-xl border border-border bg-surface-sunken px-3.5 py-2.5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              {activeCloudBackend ? (
                <Cloud
                  className={cn(
                    "h-4 w-4 shrink-0",
                    activeSyncState.phase === "conflict" ||
                      activeSyncState.phase === "offline"
                      ? "text-warning"
                      : activeSyncState.phase === "error"
                        ? "text-destructive"
                        : "text-positive",
                  )}
                />
              ) : (
                <CloudOff className="h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {activeCloudBackend
                    ? activeCloudBackend === "cloudflare"
                      ? "Cloudflare Auto-Sync Active"
                      : "Cloud Sync Active"
                    : "Cloud Sync & Backup"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {activeSyncState.phase === "conflict"
                    ? "Tap to resolve sync conflict"
                    : activeSyncState.phase === "offline"
                      ? "Offline — changes queued locally"
                      : activeSyncState.phase === "error"
                        ? "Tap to check sync error"
                        : activeCloudLabel}
                </p>
              </div>
            </div>
            <RefreshCw
              className={cn(
                "h-4 w-4 shrink-0 text-muted-foreground",
                activeSyncState.phase === "syncing" && "animate-spin text-primary",
              )}
            />
          </Link>
        </div>
      </BottomSheet>

      {quickAddMounted && (
        <Suspense fallback={null}>
          <LazyQuickAddSheet />
        </Suspense>
      )}
      {notifMounted && (
        <Suspense fallback={null}>
          <LazyNotificationManager />
        </Suspense>
      )}
      <BackToTop />
      <SWUpdatePrompt />
      <OfflineIndicator />
      {paletteMounted && (
        <Suspense fallback={null}>
          <LazyCommandPalette
            open={paletteOpen}
            onOpenChange={(next) => {
              if (next) setPaletteMounted(true);
              setPaletteOpen(next);
            }}
            isStudioContext={isStudioRoute}
          />
        </Suspense>
      )}
    </div>
  );
}
