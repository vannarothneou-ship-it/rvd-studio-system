import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import { MOTION_DURATIONS, MOTION_SPRINGS } from "@/lib/design-tokens";
import { cn } from "@/lib/utils";

export interface SlidingTabOption<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  badge?: number | string;
}

/**
 * Mini popup label for icon-only controls.
 * Mouse: shows on hover. Touch: shows while you press and hold (≈350 ms),
 * then fades after a moment. Rendered in <body> so scroll containers can't clip it.
 */
export function useHoldTip(label: string) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(timer.current);
  }, []);

  const hide = () => {
    window.clearTimeout(timer.current);
    setRect(null);
  };
  const handlers = {
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse") {
        setRect(e.currentTarget.getBoundingClientRect());
      }
    },
    onPointerLeave: hide,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse") return;
      const el = e.currentTarget;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        setRect(el.getBoundingClientRect());
        timer.current = window.setTimeout(() => setRect(null), 1600);
      }, 350);
    },
    onPointerUp: () => window.clearTimeout(timer.current),
    onPointerCancel: hide,
  };

  const openBelow = rect ? rect.top < 48 : false;
  const bubble =
    rect && typeof document !== "undefined"
      ? createPortal(
          <span
            role="tooltip"
            style={{
              position: "fixed",
              left: Math.min(
                window.innerWidth - 56,
                Math.max(56, rect.left + rect.width / 2),
              ),
              top: openBelow ? rect.bottom + 8 : rect.top - 8,
              transform: openBelow
                ? "translate(-50%, 0)"
                : "translate(-50%, -100%)",
            }}
            className="pointer-events-none z-[200] animate-in fade-in zoom-in-95 whitespace-nowrap rounded-lg border border-border bg-popover px-2.5 py-1 text-[0.7rem] font-medium text-popover-foreground shadow-md duration-150"
          >
            {label}
          </span>,
          document.body,
        )
      : null;
  return { handlers, bubble };
}

function SlidingTabButton({
  label,
  showTip,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  showTip: boolean;
}) {
  const { handlers, bubble } = useHoldTip(label);
  return (
    <button {...rest} {...(showTip ? handlers : {})}>
      {children}
      {showTip ? bubble : null}
    </button>
  );
}

export function SlidingTabs<T extends string>({
  options,
  value,
  onChange,
  tone = "primary",
  size = "sm",
  layoutGroup,
  stretch = false,
  iconOnly = false,
  className,
}: {
  options: readonly SlidingTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  tone?: "primary" | "invert";
  size?: "xs" | "sm";
  layoutGroup?: string;
  stretch?: boolean;
  iconOnly?: boolean;
  className?: string;
}) {
  const autoGroup = useId();
  const groupId = layoutGroup ?? autoGroup;
  return (
    <div
      className={cn(
        "no-scrollbar max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full border border-border bg-background/85 p-0.5",
        stretch ? "flex w-full" : "inline-flex",
        size === "xs" ? "text-[0.75rem]" : "text-[0.8125rem]",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        const Icon = opt.icon;
        const hideLabel = iconOnly && Boolean(Icon);
        return (
          <SlidingTabButton
            key={opt.id}
            type="button"
            label={opt.label}
            showTip={hideLabel}
            onClick={() => onChange(opt.id)}
            aria-label={opt.label}
            aria-pressed={active}
            title={hideLabel ? undefined : opt.label}
            className={cn(
              "relative inline-flex min-h-[40px] shrink-0 items-center justify-center whitespace-nowrap rounded-full font-medium tracking-[-0.01em] transition-colors duration-150 active:scale-[0.97] sm:min-h-0",
              stretch && "flex-1",
              hideLabel
                ? size === "xs"
                  ? "px-2.5 py-1.5"
                  : "px-3 py-1.5"
                : size === "xs"
                  ? "px-3 py-1.5"
                  : "px-3.5 py-2",
              active
                ? tone === "invert"
                  ? "text-primary-foreground"
                  : "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {active && (
              <m.span
                layoutId={`rv-tab-pill-${groupId}`}
                transition={{ type: "spring", stiffness: 500, damping: 36 }}
                aria-hidden="true"
                className={cn(
                  "absolute inset-0 rounded-full",
                  tone === "invert"
                    ? "bg-primary shadow-xs"
                    : "border border-border/80 bg-surface-2 shadow-[inset_0_0.5px_0_oklch(1_0_0/10%)]",
                )}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon && (
                <Icon
                  className={cn(
                    "shrink-0",
                    hideLabel ? "h-4 w-4" : "h-3.5 w-3.5",
                  )}
                />
              )}
              {hideLabel ? (
                <span className="sr-only">{opt.label}</span>
              ) : (
                <span className="whitespace-nowrap">{opt.label}</span>
              )}
              {opt.badge !== undefined && (
                <span className="font-num text-[0.7rem] opacity-75">
                  {opt.badge}
                </span>
              )}
            </span>
          </SlidingTabButton>
        );
      })}
    </div>
  );
}

export function Glass({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
  delay?: number;
}) {
  return (
    <section
      className={cn(
        "glass rise p-4 transition-[border-color,background-color] duration-200 sm:p-5",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  owner?: string;
  action?: ReactNode;
}) {
  return (
    <header className="rise mb-4 flex flex-col gap-2.5 sm:mb-5 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <h1 className="font-display-poster truncate font-display text-2xl font-semibold tracking-[-0.035em] text-foreground sm:text-[2.1rem]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 truncate text-xs text-muted-foreground sm:text-[0.84rem]">
            {subtitle}
          </p>
        )}
      </div>
      {action && (
        <div className="flex w-full shrink-0 flex-wrap items-center justify-start gap-2 sm:w-auto sm:justify-end">
          {action}
        </div>
      )}
    </header>
  );
}

export function Btn({
  variant = "ghost",
  className,
  ...p
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "gold" | "ghost" | "danger";
}) {
  return (
    <button
      {...p}
      className={cn(
        "ios-tap inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2.5 text-[0.875rem] font-medium leading-none tracking-[-0.01em] transition-[transform,background-color,border-color,color,opacity] duration-150 disabled:opacity-50 sm:min-h-[38px]",
        variant === "gold" &&
          "bg-primary text-primary-foreground shadow-xs hover:bg-[var(--primary-hover,var(--primary))]",
        variant === "ghost" &&
          "border border-border bg-card text-foreground hover:bg-surface-2",
        variant === "danger" &&
          "border border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/18",
        className,
      )}
    />
  );
}

let portalLockCount = 0;
let savedBodyOverflow = "";

/**
 * Renders children into <body> so `position: fixed` overlays always cover the
 * whole viewport (an ancestor with backdrop-filter/transform otherwise traps
 * them inside its own box), and locks page scroll while mounted.
 */
export function Portal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!mounted) return;
    const body = document.body;
    if (portalLockCount === 0) {
      savedBodyOverflow = body.style.overflow;
      body.style.overflow = "hidden";
    }
    portalLockCount += 1;
    return () => {
      portalLockCount = Math.max(0, portalLockCount - 1);
      if (portalLockCount === 0) {
        body.style.overflow = savedBodyOverflow;
      }
    };
  }, [mounted]);
  return mounted ? createPortal(children, document.body) : null;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const focusableSelector =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const frame = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      const focusable = dialog?.querySelector<HTMLElement>(focusableSelector);
      (focusable ?? dialog)?.focus();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(focusableSelector),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [open]);
  if (!open) return null;
  const overlay = (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-sm animate-in fade-in sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-border bg-popover p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl animate-in slide-in-from-bottom-8 sm:rounded-2xl sm:p-6",
          wide ? "sm:max-w-3xl" : "sm:max-w-lg",
        )}
      >
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3">
          <h2 id={titleId} className="font-display text-lg font-semibold tracking-[-0.03em] sm:text-xl">
            {title}
          </h2>
          <button
            onClick={onClose}
            className="grid h-11 w-11 place-items-center rounded-full bg-card text-muted-foreground hover:bg-surface-2 hover:text-foreground sm:h-9 sm:w-9"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
  return <Portal>{overlay}</Portal>;
}

export function useOverlayFocus(
  open: boolean,
  onClose: () => void,
  containerRef: { current: HTMLElement | null },
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const focusableSelector =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const frame = requestAnimationFrame(() => {
      const container = containerRef.current;
      const focusable = Array.from(
        container?.querySelectorAll<HTMLElement>(focusableSelector) ?? [],
      ).filter((element) => element.getClientRects().length > 0);
      (focusable[0] ?? container)?.focus();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(focusableSelector),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, containerRef]);
}

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  headerRight,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string | undefined;
  headerRight?: ReactNode;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const dialogRef = useRef<HTMLDivElement>(null);
  useOverlayFocus(open, onClose, dialogRef);

  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
          >
            <m.button
              type="button"
              aria-label={`Close ${title}`}
              onClick={onClose}
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : MOTION_DURATIONS.fastSec }}
              className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            />
            <m.div
              ref={dialogRef}
              tabIndex={-1}
              onClick={(e) => e.stopPropagation()}
              initial={reduced ? false : { opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: 28 }}
              transition={reduced ? { duration: 0.01 } : MOTION_SPRINGS.sheet}
              drag={reduced ? false : "y"}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.45 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 90 || info.velocity.y > 550) {
                  onClose();
                }
              }}
              className="relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[var(--glass-border)] bg-popover shadow-2xl sm:max-w-lg sm:rounded-2xl"
            >
              <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 touch-none rounded-full bg-border sm:hidden" />
              <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3 sm:px-5">
                <div className="min-w-0">
                  {subtitle ? (
                    <span className="label-mono block truncate">
                      {subtitle}
                    </span>
                  ) : null}
                  <h2 className="truncate font-display text-lg font-bold tracking-tight text-foreground">
                    {title}
                  </h2>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {headerRight}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="grid h-11 w-11 place-items-center rounded-full bg-card text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:h-9 sm:w-9"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="flex-1 overflow-y-auto px-4 py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-5"
              >
                {children}
              </div>
            </m.div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

export function SlideDrawer({
  open,
  onClose,
  title,
  subtitle,
  headerAction,
  side = "right",
  widthClass = "max-w-md",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string | undefined;
  headerAction?: ReactNode;
  side?: "right" | "left" | undefined;
  widthClass?: string | undefined;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const dialogRef = useRef<HTMLElement>(null);
  useOverlayFocus(open, onClose, dialogRef);

  const xOffset = side === "left" ? -32 : 32;

  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div
            className={cn(
              "fixed inset-0 z-50 flex items-end sm:items-stretch",
              side === "left" ? "sm:justify-start" : "sm:justify-end",
            )}
            role="dialog"
            aria-modal="true"
            aria-label={title}
          >
            <m.button
              type="button"
              aria-label={`Close ${title}`}
              onClick={onClose}
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : MOTION_DURATIONS.fastSec }}
              className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
            />
            <m.aside
              ref={dialogRef}
              tabIndex={-1}
              initial={reduced ? false : { opacity: 0, x: xOffset }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, x: xOffset }}
              transition={reduced ? { duration: 0.01 } : MOTION_SPRINGS.sheet}
              className={cn(
                "relative z-10 mt-[env(safe-area-inset-top)] flex h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] w-full flex-col rounded-t-2xl border-t border-border bg-popover shadow-2xl sm:mt-0 sm:h-full sm:max-h-none sm:rounded-none sm:border-t-0 sm:pt-[env(safe-area-inset-top)]",
                widthClass,
                side === "left"
                  ? "sm:border-r sm:border-border"
                  : "sm:border-l sm:border-border",
              )}
            >
              <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-border sm:hidden" />
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5 sm:py-4">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Back"
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-secondary text-foreground transition-transform active:scale-95 sm:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    {subtitle ? (
                      <span className="label-mono block truncate">
                        {subtitle}
                      </span>
                    ) : null}
                    <h2 className="truncate font-display text-lg font-bold tracking-tight sm:text-xl">
                      {title}
                    </h2>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {headerAction}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="hidden h-9 w-9 shrink-0 place-items-center rounded-full bg-card text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:grid"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-5 sm:py-5">
                {children}
              </div>
            </m.aside>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

export function F({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block min-w-0 space-y-1.5", className)}>
      <span className="label-mono">{label}</span>
      {children}
    </label>
  );
}

export type SelOption =
  | string
  | { value: string; label: string; icon?: LucideIcon };

export function Sel({
  value,
  onChange,
  options,
  placeholder,
  className,
  searchable,
}: {
  value: string;
  onChange: (v: string) => void;
  options: SelOption[];
  placeholder?: string;
  className?: string;
  searchable?: boolean;
}) {
  const normalized = useMemo(
    () =>
      options
        .map((o) =>
          typeof o === "string" ? { value: o, label: o, icon: undefined } : o,
        )
        .filter((o) => Boolean(o.value)),
    [options],
  );

  const shouldSearch = searchable ?? normalized.length > 7;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [rect, setRect] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const selectedOpt = normalized.find((o) => o.value === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalized;
    return normalized.filter((o) => o.label.toLowerCase().includes(q));
  }, [normalized, query]);

  useEffect(() => {
    if (!open) return;
    const syncRect = () => {
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const openUp = spaceBelow < 240 && r.top > spaceBelow;
      setRect({
        top: openUp ? r.top - 6 : r.bottom + 6,
        left: Math.max(
          8,
          Math.min(r.left, window.innerWidth - Math.max(r.width, 220) - 8),
        ),
        width: Math.max(r.width, shouldSearch ? 230 : 184),
        openUp,
      });
    };
    syncRect();
    const id = shouldSearch
      ? requestAnimationFrame(() => searchRef.current?.focus())
      : 0;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("resize", syncRect);
    window.addEventListener("scroll", syncRect, true);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      if (id) cancelAnimationFrame(id);
      window.removeEventListener("resize", syncRect);
      window.removeEventListener("scroll", syncRect, true);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, shouldSearch]);

  const handleListboxKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const optionButtons = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [],
    );
    if (optionButtons.length === 0) return;
    event.preventDefault();
    const currentIndex = optionButtons.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? optionButtons.length - 1
          : event.key === "ArrowDown"
            ? currentIndex < 0
              ? 0
              : (currentIndex + 1) % optionButtons.length
            : currentIndex < 0
              ? optionButtons.length - 1
              : (currentIndex - 1 + optionButtons.length) % optionButtons.length;
    optionButtons[nextIndex]?.focus();
  };

  const SelectedIcon = selectedOpt?.icon;
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => {
          setQuery("");
          setOpen((o) => !o);
        }}
        className={cn(
          "field flex h-auto min-h-10 w-full min-w-0 cursor-pointer items-center justify-between gap-2 text-left text-foreground",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {SelectedIcon && (
            <SelectedIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
          )}
          <span
            className={cn("truncate", !selectedOpt && "text-muted-foreground")}
          >
            {selectedOpt?.label ?? placeholder ?? "Choose…"}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 opacity-60 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open &&
        rect &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            id={listboxId}
            role="listbox"
            onKeyDown={handleListboxKeyDown}
            style={{
              position: "fixed",
              top: rect.openUp ? undefined : rect.top,
              bottom: rect.openUp ? window.innerHeight - rect.top : undefined,
              left: rect.left,
              width: Math.min(rect.width, window.innerWidth - 16),
            }}
            className="z-[120] overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl animate-in fade-in zoom-in-95"
          >
            {shouldSearch && (
              <div className="border-b border-border/70 p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Type to search…"
                    aria-label="Search options"
                    className="field h-9 pl-8 pr-7 text-base sm:h-8 sm:text-xs"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Clear filter"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="max-h-72 overflow-y-auto p-1.5">
              {(placeholder !== undefined || !value) && !query && (
                <button
                  type="button"
                  role="option"
                  aria-selected={!value}
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                  className={cn(
                    "flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                    !value
                      ? "bg-primary/15 font-medium text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <span>{placeholder ?? "Choose…"}</span>
                  {!value && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              )}
              {filtered.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  No matching options
                </p>
              ) : (
                filtered.map((opt) => {
                  const active = opt.value === value;
                  const OptIcon = opt.icon;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={cn(
                        "flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                        active
                          ? "bg-primary font-medium text-primary-foreground"
                          : "text-popover-foreground hover:bg-accent",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {OptIcon && (
                          <OptIcon
                            className={cn(
                              "h-3.5 w-3.5 shrink-0",
                              active
                                ? "text-primary-foreground"
                                : "text-primary",
                            )}
                          />
                        )}
                        <span className="break-words leading-snug">
                          {opt.label}
                        </span>
                      </span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

const tone: Record<string, string> = {
  Paid: "border-positive/30 bg-positive/15 text-positive",
  Partial: "border-accent-blue/35 bg-accent-blue/15 text-accent-blue",
  Sent: "border-border bg-secondary text-foreground",
  Draft: "border-border bg-muted text-muted-foreground",
  Overdue: "border-destructive/35 bg-destructive/15 text-destructive",
  Active: "border-positive/30 bg-positive/15 text-positive",
  Lead: "border-accent-blue/35 bg-accent-blue/15 text-accent-blue",
  Quoted: "border-accent-blue/35 bg-accent-blue/15 text-accent-blue",
  Delivered: "border-positive/30 bg-positive/15 text-positive",
  Closed: "border-positive/30 bg-positive/18 text-positive",
  "In production": "border-accent-blue/35 bg-accent-blue/15 text-accent-blue",
  "On hold": "border-warning/35 bg-warning/15 text-warning",
  Accepted: "border-positive/30 bg-positive/15 text-positive",
  Signed: "border-positive/30 bg-positive/15 text-positive",
  Received: "border-positive/30 bg-positive/15 text-positive",
  Declined: "border-destructive/35 bg-destructive/15 text-destructive",
  Expired: "border-destructive/35 bg-destructive/15 text-destructive",
  Lost: "border-destructive/35 bg-destructive/15 text-destructive",
  Healthy: "border-positive/30 bg-positive/15 text-positive",
  "At risk": "border-warning/35 bg-warning/15 text-warning",
  Delayed: "border-destructive/35 bg-destructive/15 text-destructive",
  Request: "border-border bg-muted text-muted-foreground",
  Design: "border-accent-blue/35 bg-accent-blue/15 text-accent-blue",
  Review: "border-warning/35 bg-warning/15 text-warning",
  Approved: "border-positive/30 bg-positive/15 text-positive",
  Production: "border-accent-blue/40 bg-accent-blue/20 text-accent-blue",
  Current: "border-accent-blue/35 bg-accent-blue/15 text-accent-blue",
  "In review": "border-warning/35 bg-warning/15 text-warning",
  Completed: "border-positive/30 bg-positive/15 text-positive",
  Backlog: "border-border bg-muted text-muted-foreground",
  Unpaid: "border-border bg-muted text-muted-foreground",
  "Pay Upon Completion":
    "border-accent-blue/40 bg-accent-blue/15 text-accent-blue",
  "Pay After Completion":
    "border-accent-blue/40 bg-accent-blue/15 text-accent-blue",
};
export function Pill({ s }: { s: string }) {
  const resolvedTone =
    tone[s] ??
    (s.startsWith("Partially Paid")
      ? "border-accent-blue/40 bg-accent-blue/15 text-accent-blue"
      : "border-border bg-secondary text-muted-foreground");
  return (
    <span
      className={cn(
        "font-num inline-flex shrink-0 items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-[0.68rem] font-medium tracking-wide",
        resolvedTone,
      )}
    >
      {s}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="py-10 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

export function Stat({
  label,
  value,
  fullValue,
  delta,
  tone: t,
  icon: Icon,
  invert = false,
}: {
  label: string;
  value: string;
  fullValue?: string | undefined;
  delta?: string | undefined;
  tone?: "pos" | "neg" | undefined;
  icon?: LucideIcon | undefined;
  invert?: boolean;
}) {
  return (
    <div
      className="flex min-w-0 flex-col justify-between gap-0.5"
      title={fullValue ?? value}
    >
      <div className="flex items-center justify-between gap-1.5">
        <p
          className={cn(
            "label-mono flex items-center gap-1 truncate",
            invert && "text-white/75",
          )}
        >
          {Icon && (
            <Icon
              className={cn(
                "h-3 w-3 shrink-0",
                invert ? "text-white/80" : "text-accent-red/85",
              )}
            />
          )}
          <span className="truncate">{label}</span>
        </p>
        {delta && (
          <span
            className={cn(
              "font-num shrink-0 rounded-full border px-1.5 py-0.5 text-[0.65rem] font-semibold leading-none",
              t === "pos"
                ? "border-positive/30 bg-positive/12 text-positive"
                : t === "neg"
                  ? "border-destructive/30 bg-destructive/12 text-destructive"
                  : "border-border bg-surface-2 text-muted-foreground",
            )}
          >
            {delta}
          </span>
        )}
      </div>
      <p
        className={cn(
          "font-num truncate text-base font-bold leading-tight sm:text-lg",
          invert
            ? t === "pos"
              ? "text-emerald-200"
              : t === "neg"
                ? "text-rose-200"
                : "text-white"
            : cn(
                t === "pos" && "text-positive",
                t === "neg" && "text-destructive",
              ),
        )}
      >
        {value}
      </p>
    </div>
  );
}
