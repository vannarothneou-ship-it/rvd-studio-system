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
  Layers3,
  Moon,
  Plus,
  ScanLine,
  Search,
  Settings,
  Sparkles,
  Sun,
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
    label: "Daily",
    items: [
      { to: "/", label: "Today", icon: Home },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
      { to: "/personal", label: "Money", icon: Wallet },
      { to: "/projects", label: "Projects", icon: FolderKanban },
    ],
  },
  {
    label: "Studio & Work",
    items: [
      { to: "/studio", label: "Studio Overview", icon: Briefcase },
      { to: "/clients", label: "Clients", icon: Users },
      { to: "/services", label: "Services", icon: Wrench },
      { to: "/invoices", label: "Documents", icon: FileText },
      { to: "/finance", label: "Studio Finance", icon: Wallet },
      { to: "/work", label: "Work & Portfolio", icon: Layers3 },
    ],
  },
  {
    label: "System",
    items: [
      { to: "/more", label: "Notes & More", icon: Grid2x2 },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
] as const;

const MOBILE_TABS = [
  { to: "/", label: "Today", icon: Home },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/personal", label: "Money", icon: Wallet },
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/more", label: "More", icon: Grid2x2 },
] as const;

const SCOPE_OPTIONS: { id: GlobalScope; short: string; label: string }[] = [
  { id: "All", short: "All", label: "All" },
  { id: "Personal", short: "Per", label: "Personal" },
  { id: "Studio", short: "Stu", label: "Studio" },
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
  const navigate = useNavigate();
  const { openScanner } = useReceiptScanner();

  const scope = useUIStore((s) => s.scope);
  const setScope = useUIStore((s) => s.setScope);
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const togglePrivacyHidden = useUIStore((s) => s.togglePrivacyHidden);
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const quickAddOpen = useUIStore((s) => s.quickAddOpen);
  const paletteOpen = useUIStore((s) => s.paletteOpen);
  const setPaletteOpen = useUIStore((s) => s.setPaletteOpen);

  const [paletteMounted, setPaletteMounted] = useState(false);
  const [quickAddMounted, setQuickAddMounted] = useState(false);
  const [notifMounted, setNotifMounted] = useState(false);
  const persistStatus = usePersistStatus();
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

  const isActive = (to: string) =>
    to === "/" ? path === "/" : path.startsWith(to);

  const isStudioRoute =
    path.startsWith("/studio") ||
    path.startsWith("/clients") ||
    path.startsWith("/services") ||
    path.startsWith("/invoices") ||
    path.startsWith("/finance") ||
    path.startsWith("/projects");

  const pageLabel =
    path === "/"
      ? "Today"
      : path.startsWith("/calendar")
        ? "Calendar"
        : path.startsWith("/personal")
          ? "Money"
          : path.startsWith("/projects")
            ? "Projects"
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
                          ? "Work"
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
  const activeTabIndex = swipeTabs.findIndex((t) =>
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
        '[role="dialog"], input, textarea, select, [data-no-swipe], .recharts-wrapper, .fc',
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

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="min-h-[100dvh] pb-[calc(6.25rem+env(safe-area-inset-bottom))] sm:flex sm:pb-0"
    >
      {/* Desktop Frosted Left Sidebar */}
      <aside
        aria-label="Workspace navigation"
        className="no-print hidden w-56 shrink-0 flex-col border-r border-border bg-[var(--glass-strong)] px-3 py-4 backdrop-blur-xl sm:sticky sm:top-0 sm:flex sm:h-[100dvh] lg:w-60"
      >
        <Link to="/" className="ios-tap mb-4 flex items-center gap-2.5 px-1.5">
          <img
            src="/apple-touch-icon.png"
            alt="RothVan"
            className="h-8 w-8 shrink-0 rounded-xl border border-border object-cover"
          />
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-bold tracking-tight text-foreground">
              RothVan
            </p>
            <p className="truncate text-[0.68rem] text-muted-foreground">
              Studio Ledger
            </p>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => openQuickAdd("expense")}
          className="mb-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground shadow-[0_8px_20px_-6px_color-mix(in_oklch,var(--primary)_55%,transparent)] transition-transform hover:bg-[var(--primary-hover,var(--primary))] active:scale-97"
        >
          <Plus className="h-4 w-4" />
          <span>Quick Add</span>
        </button>

        <div className="no-scrollbar flex-1 space-y-5 overflow-y-auto pr-0.5">
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="label-mono mb-1.5 px-2">{group.label}</p>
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
                          "ios-tap flex min-h-[38px] items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium transition-colors",
                          on
                            ? "bg-primary/15 font-semibold text-primary"
                            : "text-muted-foreground hover:bg-accent/70 hover:text-foreground",
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-3 border-t border-border/70 pt-3">
          <PWAInstallButton />
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Sticky Top Header (Mobile + Desktop) */}
        <header className="no-print sticky top-0 z-40 w-full border-b border-border bg-[var(--glass-strong)] px-2 pt-[max(0.25rem,env(safe-area-inset-top))] backdrop-blur-xl min-[375px]:px-3 sm:px-5 sm:py-2">
          <div className="mx-auto flex h-11 max-w-6xl items-center justify-between gap-1 min-[375px]:gap-2 sm:h-10">
            {/* Mobile Brand + Title */}
            <Link
              to="/"
              className="ios-tap flex min-w-0 flex-1 items-center gap-1.5 min-[375px]:gap-2 sm:hidden"
            >
              <img
                src="/apple-touch-icon.png"
                alt="RothVan"
                className="h-7 w-7 shrink-0 rounded-lg border border-border object-cover"
              />
              <span className="truncate font-display text-xs font-bold tracking-tight text-foreground min-[375px]:text-sm">
                {pageLabel}
              </span>
            </Link>

            {/* Global Scope Switch (Personal / All / Studio) */}
            <div
              role="group"
              aria-label="Global scope filter"
              className="inline-flex shrink-0 items-center rounded-xl border border-border bg-muted/65 p-0.5"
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
                      "min-h-[34px] rounded-lg px-1.5 text-[0.68rem] font-semibold transition-colors min-[375px]:px-2 min-[375px]:text-[0.7rem] sm:min-h-[30px] sm:px-3 sm:text-xs",
                      active
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className="sm:hidden">{opt.short}</span>
                    <span className="hidden sm:inline">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Global Header Actions: Search, Privacy Eye, AI, Theme */}
            <div className="flex shrink-0 items-center gap-0.5 min-[375px]:gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={() => togglePalette(true)}
                aria-label="Search & command bar (⌘K)"
                className="inline-flex h-11 min-w-[40px] items-center justify-center gap-1.5 rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground min-[375px]:min-w-[44px] sm:h-9 sm:border sm:border-border/80 sm:bg-secondary/70 sm:px-2.5 sm:text-xs"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className="hidden lg:inline">Search</span>
                <kbd className="font-num hidden rounded border border-border/70 bg-background/60 px-1 text-[0.62rem] font-semibold md:inline">
                  ⌘K
                </kbd>
              </button>

              <button
                type="button"
                onClick={togglePrivacyHidden}
                aria-label={privacyHidden ? "Show balances" : "Hide balances"}
                aria-pressed={privacyHidden}
                title={privacyHidden ? "Show balances" : "Hide balances"}
                className={cn(
                  "grid h-11 w-10 place-items-center rounded-xl transition-colors min-[375px]:w-11 sm:h-9 sm:w-9",
                  privacyHidden
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {privacyHidden ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => togglePalette(true)}
                aria-label="Ask AI & Quick Commands"
                title="AI Quick Command"
                className="grid h-11 w-10 place-items-center rounded-xl text-primary transition-colors hover:bg-primary/15 min-[375px]:w-11 sm:h-9 sm:w-auto sm:gap-1.5 sm:border sm:border-primary/35 sm:bg-primary/10 sm:px-2.5 sm:text-xs sm:font-semibold"
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                <span className="hidden md:inline">AI</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  openScanner(isStudioRoute ? "Studio" : "Personal")
                }
                aria-label="Scan receipt"
                className="hidden items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover,var(--primary))] sm:inline-flex"
              >
                <ScanLine className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden lg:inline">Scan</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                className="hidden h-9 w-9 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:grid"
              >
                {light ? (
                  <Moon className="h-4 w-4" />
                ) : (
                  <Sun className="h-4 w-4 text-primary" />
                )}
              </button>
            </div>
          </div>
        </header>

        <main
          key={path}
          className={cn(
            "mx-auto w-full max-w-6xl flex-1 px-3 pt-2.5 sm:px-5 sm:py-5",
            swipeDir > 0
              ? "page-enter-next"
              : swipeDir < 0
                ? "page-enter-prev"
                : "page-enter",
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
                  className="inline-flex min-h-[36px] items-center rounded-lg border border-border bg-background px-3 font-medium hover:bg-accent"
                >
                  Retry Save
                </button>
                <Link
                  to="/settings"
                  className="inline-flex min-h-[36px] items-center rounded-lg bg-primary px-3 font-medium text-primary-foreground hover:opacity-90"
                >
                  Backup &amp; Storage
                </Link>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Thumb-zone Quick Add FAB (Mobile) */}
      <button
        type="button"
        onClick={() => openQuickAdd("expense")}
        aria-label="Quick Add"
        className="no-print fixed right-4 bottom-[calc(4.9rem+env(safe-area-inset-bottom))] z-40 grid h-13 w-13 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_10px_28px_-6px_color-mix(in_oklch,var(--primary)_65%,transparent)] transition-transform duration-150 hover:bg-[var(--primary-hover,var(--primary))] active:scale-92 sm:hidden"
      >
        <Plus className="h-6 w-6" strokeWidth={2.4} />
      </button>

      {/* Mobile 5-Tab Bottom Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2 pt-1 pb-[max(0.55rem,env(safe-area-inset-bottom))] min-[375px]:px-3 sm:hidden"
      >
        <div className="pointer-events-auto mx-auto grid max-w-md grid-cols-5 items-center gap-0.5 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-strong)] px-1 py-1 shadow-[0_14px_34px_-12px_oklch(0_0_0/52%),inset_0_1px_0_oklch(1_0_0/12%)] backdrop-blur-2xl backdrop-saturate-150 min-[375px]:gap-1 min-[375px]:px-1.5">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const on = isActive(tab.to);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-label={tab.label}
                aria-current={on ? "page" : undefined}
                onClick={handleBottomTabClick(tab.to)}
                className={cn(
                  "ios-tap relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl transition-colors",
                  on
                    ? "bg-primary/14 text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "h-5 w-5 shrink-0 transition-transform duration-150",
                    on && "scale-105",
                  )}
                  strokeWidth={on ? 2.25 : 1.85}
                />
                <span className="text-[0.62rem] font-semibold tracking-tight">
                  {tab.label}
                </span>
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
