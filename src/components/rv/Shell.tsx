import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  AlertTriangle,
  Briefcase,
  CalendarDays,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  Grid2x2,
  Home,
  Images,
  LayoutGrid,
  Moon,
  Plus,
  ScanLine,
  Search,
  Settings,
  Sun,
  Type,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import {
  Suspense,
  lazy,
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
import { scrollToTop, startSafeViewTransition } from "@/lib/scroll";
import { retryPersistDB, usePersistStatus } from "@/lib/store";
import { ledgerRepository } from "@/lib/repository";
import { useUIStore, type GlobalScope } from "@/lib/ui-store";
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
      { to: "/portfolio", label: "Portfolio", icon: Images },
    ],
  },
  {
    label: "Studio",
    items: [
      { to: "/studio", label: "Overview", icon: Briefcase },
      { to: "/invoices", label: "Invoices & Quotes", icon: FileText },
      { to: "/finance", label: "Studio Money", icon: Wallet },
      { to: "/clients", label: "Clients", icon: Users },
      { to: "/services", label: "Services", icon: Wrench },
    ],
  },
] as const;

const SIDEBAR_FOOTER_ITEMS = [
  { to: "/more", label: "More tools", icon: Grid2x2 },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

const MOBILE_TABS = [
  { to: "/", label: "Today", icon: Home },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/personal", label: "Money", icon: Wallet },
  { to: "/projects", label: "Projects", icon: FolderKanban },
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
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const togglePrivacyHidden = useUIStore((s) => s.togglePrivacyHidden);
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const textScale = useUIStore((s) => s.textScale);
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
  const persistStatus = usePersistStatus();
  const indexedDbPersistStatus = useSyncExternalStore(
    ledgerRepository.subscribePersistenceStatus,
    ledgerRepository.getPersistenceStatus,
    ledgerRepository.getPersistenceStatus,
  );
  const light = theme === "light";

  useEffect(() => {
    if (quickAddOpen) setQuickAddMounted(true);
  }, [quickAddOpen]);

  useEffect(() => {
    const id = window.setTimeout(() => setNotifMounted(true), 700);
    return () => window.clearTimeout(id);
  }, []);

  const togglePalette = (next?: boolean) => {
    setPaletteMounted(true);
    setPaletteOpen(typeof next === "boolean" ? next : !paletteOpen);
  };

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
  });

  const isProjectsWorkspace =
    path.startsWith("/projects") ||
    path.startsWith("/work") ||
    path.startsWith("/portfolio");

  const isActive = (to: string) =>
    to === "/"
      ? path === "/"
      : to === "/projects"
        ? path.startsWith("/projects") || path.startsWith("/work")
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

  const swipeTabs = [
    "/",
    "/calendar",
    "/personal",
    "/projects",
    "/more",
  ] as const;
  const activeTabIndex = path.startsWith("/portfolio")
    ? swipeTabs.indexOf("/projects")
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
      {/* Desktop workspace navigation */}
      <aside
        aria-label="Workspace navigation"
        className="no-print hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3.5 py-5 sm:sticky sm:top-0 sm:flex sm:h-[100dvh] xl:w-64"
      >
        <Link to="/" className="ios-tap mb-5 flex items-center gap-3 px-1.5">
          <div className="relative shrink-0">
            <img
              src="/apple-touch-icon.png"
              alt="RothVan"
              className="h-8 w-8 shrink-0 rounded-full border border-border object-cover"
            />
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-sidebar bg-accent-red"
            />
          </div>
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold tracking-[-0.02em] text-sidebar-foreground">
              RothVan
            </p>
            <p className="truncate text-[0.72rem] text-muted-foreground">
              Studio workspace
            </p>
          </div>
        </Link>

        <div className="no-scrollbar flex-1 space-y-6 overflow-y-auto pr-0.5">
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-2.5 text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground/75">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const on = isActive(item.to);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "ios-tap relative flex min-h-[38px] items-center gap-2.5 rounded-[10px] px-2.5 text-[0.84rem] font-medium tracking-[-0.01em] transition-colors",
                          on
                            ? "border border-border/80 bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_0_0.5px_0_oklch(1_0_0/8%)]"
                            : "border border-transparent text-muted-foreground hover:bg-card hover:text-foreground",
                        )}
                      >
                        {on && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-accent-red"
                          />
                        )}
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            on ? "text-accent-red" : "text-current",
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-3 space-y-3 border-t border-sidebar-border pt-3">
          <ul className="space-y-0.5">
            {SIDEBAR_FOOTER_ITEMS.map((item) => {
              const Icon = item.icon;
              const on = isActive(item.to);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "ios-tap relative flex min-h-[38px] items-center gap-2.5 rounded-[10px] border px-2.5 text-[0.84rem] font-medium tracking-[-0.01em] transition-colors",
                      on
                        ? "border-border/80 bg-sidebar-accent text-sidebar-accent-foreground"
                        : "border-transparent text-muted-foreground hover:bg-card hover:text-foreground",
                    )}
                  >
                    {on && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-accent-red"
                      />
                    )}
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        on ? "text-accent-red" : "text-current",
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link
            to="/settings"
            className="block rounded-xl border border-border/75 bg-card/80 px-3 py-2.5 transition-colors hover:border-border hover:bg-card"
          >
            <div className="flex items-center justify-between gap-2 text-[0.72rem]">
              <span className="font-medium text-foreground">Ledger Sync</span>
              <span
                className={cn(
                  "font-num inline-flex items-center gap-1.5 font-medium",
                  indexedDbPersistStatus.state === "failed"
                    ? "text-destructive"
                    : indexedDbPersistStatus.state === "saving"
                      ? "text-warning"
                      : "text-positive",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    indexedDbPersistStatus.state === "failed"
                      ? "bg-destructive"
                      : indexedDbPersistStatus.state === "saving"
                        ? "bg-warning"
                        : "bg-positive",
                  )}
                />
                {indexedDbPersistStatus.state === "failed"
                  ? "Attention"
                  : indexedDbPersistStatus.state === "saving"
                    ? "Saving"
                    : "Ready"}
              </span>
            </div>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-300",
                  indexedDbPersistStatus.state === "failed"
                    ? "w-full bg-destructive"
                    : indexedDbPersistStatus.state === "saving"
                      ? "w-2/3 bg-accent-red"
                      : "w-full bg-foreground/80",
                )}
              />
            </div>
            <p className="mt-1.5 truncate text-[0.68rem] text-muted-foreground">
              Local IndexedDB · Backup &amp; Cloud
            </p>
          </Link>
          <PWAInstallButton />
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Sticky Top Header — Responsive Desktop + Icon-Only Mobile */}
        <header className="no-print sticky top-0 z-40 w-full border-b border-[var(--hairline-soft)] bg-background/95 px-2.5 pt-[max(0.25rem,env(safe-area-inset-top))] backdrop-blur-md sm:px-5 sm:py-0">
          <div
            className={cn(
              "mx-auto flex h-12 items-center justify-between gap-1.5 sm:h-14 sm:gap-3",
              isWideWorkspace ? "max-w-[1680px]" : "max-w-6xl",
            )}
          >
            {/* Mobile Brand Icon + Settings Icon (Icons only on mobile) */}
            <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
              <Link
                to="/"
                aria-label={`RothVan — ${pageLabel}`}
                className="ios-tap grid h-10 w-10 place-items-center rounded-full"
              >
                <img
                  src="/apple-touch-icon.png"
                  alt="RothVan"
                  className="h-7 w-7 shrink-0 rounded-full border border-border object-cover"
                />
              </Link>
              <Link
                to="/settings"
                aria-label="Open Settings"
                title="Settings"
                className={cn(
                  "ios-tap grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border/70 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground",
                  path.startsWith("/settings") &&
                    "border-accent-red/50 bg-accent-red/12 text-accent-red",
                )}
              >
                <Settings className="h-4 w-4" />
              </Link>
            </div>

            {/* Desktop Left Action: Smart Add */}
            <div className="hidden items-center gap-2 sm:flex">
              <button
                type="button"
                onClick={() => openQuickAdd("expense")}
                aria-label="Smart Add"
                title="Smart Add (type naturally — e.g. coffee 1.65)"
                className="ios-tap inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[0.8125rem] font-medium leading-none tracking-[-0.01em] text-primary-foreground shadow-xs transition-colors hover:bg-[var(--primary-hover,var(--primary))]"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>Smart Add</span>
              </button>
              <button
                type="button"
                onClick={() => togglePalette(true)}
                aria-label="Search & command bar (⌘K)"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[0.8125rem] text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
              >
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">Search</span>
                <kbd className="font-num hidden rounded border border-border bg-background px-1.5 py-0.5 text-[0.65rem] font-medium text-muted-foreground lg:inline">
                  ⌘K
                </kbd>
              </button>
            </div>

            {/* Global Header Utility Icons (Icon-only on mobile, crisp controls on desktop) */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              {/* Mobile Smart Add (icon-only) */}
              <button
                type="button"
                onClick={() => openQuickAdd("expense")}
                aria-label="Smart Add"
                title="Smart Add"
                className="ios-tap grid h-10 w-10 place-items-center rounded-full bg-primary text-primary-foreground shadow-xs sm:hidden"
              >
                <Plus className="h-4 w-4" />
              </button>

              {/* Mobile Search (icon-only) */}
              <button
                type="button"
                onClick={() => togglePalette(true)}
                aria-label="Search & command bar"
                title="Search"
                className="ios-tap grid h-10 w-10 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:hidden"
              >
                <Search className="h-4 w-4" />
              </button>

              {/* Text Scale Toggle (75% / 100% / 150%) */}
              <button
                type="button"
                onClick={cycleTextScale}
                aria-label={`Text size ${textScale}% — click to switch`}
                title={`Text size: ${textScale}% (75% / 100% / 150%)`}
                className={cn(
                  "ios-tap inline-flex h-10 min-w-10 items-center justify-center gap-1 rounded-full transition-colors sm:h-9 sm:border sm:border-border sm:bg-card sm:px-2.5",
                  textScale !== 100
                    ? "border-accent-red/50 bg-accent-red/12 text-accent-red"
                    : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
                )}
              >
                <Type className="h-4 w-4 shrink-0" />
                <span className="font-num hidden text-[0.72rem] font-semibold sm:inline">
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
                  "ios-tap grid h-10 w-10 place-items-center rounded-full transition-colors sm:h-9 sm:w-9 sm:border sm:border-border sm:bg-card",
                  editingLayout
                    ? "border-accent-red/60 bg-accent-red/15 text-accent-red"
                    : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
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
                  "ios-tap grid h-10 w-10 place-items-center rounded-full transition-colors sm:h-9 sm:w-9 sm:border sm:border-border sm:bg-card",
                  privacyHidden
                    ? "border-accent-red/60 bg-accent-red/15 text-accent-red"
                    : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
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
                aria-label="Toggle theme"
                title={light ? "Switch to dark mode" : "Switch to light mode"}
                className="ios-tap grid h-10 w-10 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:h-9 sm:w-9 sm:border sm:border-border sm:bg-card"
              >
                {light ? (
                  <Moon className="h-4 w-4" />
                ) : (
                  <Sun className="h-4 w-4 text-foreground" />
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
                className="ios-tap hidden h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[0.8125rem] font-medium leading-none tracking-[-0.01em] text-foreground transition-colors hover:border-accent-red/50 hover:text-accent-red sm:inline-flex"
              >
                <ScanLine className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden lg:inline">Scan</span>
              </button>
            </div>
          </div>
        </header>

        <main
          className={cn(
            "mx-auto w-full min-w-0 flex-1 px-3 pt-2.5 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-5 sm:py-5 sm:pb-8",
            isWideWorkspace ? "max-w-[1680px]" : "max-w-6xl",
          )}
        >
          {persistStatus.lastError && (
            <div
              role="alert"
              className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/45 bg-destructive/10 px-4 py-3 text-xs text-foreground"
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
                  className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-card px-3.5 font-medium hover:bg-surface-2"
                >
                  Retry Save
                </button>
                <Link
                  to="/settings"
                  className="inline-flex min-h-[36px] items-center rounded-full bg-primary px-3.5 font-medium text-primary-foreground hover:bg-[var(--primary-hover,var(--primary))]"
                >
                  Backup &amp; Storage
                </Link>
              </div>
            </div>
          )}
          {indexedDbPersistStatus.state === "failed" && (
            <div
              role="alert"
              className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/45 bg-destructive/10 px-4 py-3 text-xs text-foreground"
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
                className="inline-flex min-h-[36px] shrink-0 items-center rounded-full border border-border bg-card px-3.5 font-medium hover:bg-surface-2"
              >
                Retry IndexedDB Save
              </button>
            </div>
          )}
          {indexedDbPersistStatus.state === "saving" && (
            <p className="no-print mb-3 text-[11px] text-muted-foreground" role="status">
              Saving local database…
            </p>
          )}
          {children}
        </main>
      </div>

      {/* Mobile 5-Tab Bottom Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2 pt-1 pb-[max(0.55rem,env(safe-area-inset-bottom))] min-[375px]:px-3 sm:hidden"
      >
        <div className="pointer-events-auto mx-auto grid max-w-md grid-cols-5 items-center gap-0.5 rounded-[22px] border border-[var(--glass-border)] bg-[var(--glass-strong)] px-1 py-1 shadow-[0_14px_34px_-12px_oklch(0_0_0/65%),inset_0_0.5px_0_oklch(1_0_0/12%)] backdrop-blur-2xl backdrop-saturate-150 min-[375px]:gap-1 min-[375px]:px-1.5">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const on =
              tab.to === "/projects"
                ? path.startsWith("/projects") ||
                  path.startsWith("/work") ||
                  path.startsWith("/portfolio")
                : isActive(tab.to);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-label={tab.label}
                aria-current={on ? "page" : undefined}
                title={tab.label}
                onClick={handleBottomTabClick(tab.to)}
                className={cn(
                  "ios-tap relative flex min-h-[48px] shrink-0 items-center justify-center rounded-2xl transition-colors",
                  on
                    ? "bg-surface-2 text-foreground shadow-[inset_0_0.5px_0_oklch(1_0_0/10%)]"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "h-5 w-5 shrink-0 transition-transform duration-150",
                    on && "scale-105 text-accent-red",
                  )}
                  strokeWidth={on ? 2.25 : 1.75}
                />
                {on ? (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 h-1 w-1 rounded-full bg-accent-red"
                  />
                ) : null}
              </Link>
            );
          })}
        </div>
      </nav>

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
