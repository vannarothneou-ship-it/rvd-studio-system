import { useRef, useState } from "react";
import {
  Bell,
  Download,
  PlusSquare,
  RefreshCw,
  Share,
  Smartphone,
  X,
} from "lucide-react";
import { Btn, Portal, useOverlayFocus } from "@/components/rv/ui";
import {
  useOnlineStatus,
  usePWAInstall,
  useSWUpdate,
} from "@/lib/usePWAInstall";
import { cn } from "@/lib/utils";

export function PWAInstallButton({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const guideRef = useRef<HTMLDivElement>(null);
  useOverlayFocus(showIOSGuide, () => setShowIOSGuide(false), guideRef);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install RothVan Ledger app"
        className={cn(
          "inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-secondary/80 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent sm:min-h-0",
          compact ? "h-11 px-3 sm:h-9 sm:px-2.5" : "px-3 py-2",
          className,
        )}
      >
        <Download className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className={compact ? "hidden" : "hidden xl:inline"}>Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install on iPhone or iPad"
          className={cn(
            "inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-secondary/80 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent sm:min-h-0",
            compact ? "h-11 px-3 sm:h-9 sm:px-2.5" : "px-3 py-2",
            className,
          )}
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className={compact ? "text-[0.7rem]" : "hidden lg:inline"}>
            App
          </span>
        </button>

        {showIOSGuide && (
          <Portal>
            <div
              className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
              role="dialog"
              aria-modal="true"
              aria-label="Install on iPhone or iPad"
              onClick={() => setShowIOSGuide(false)}
            >
              <div
                ref={guideRef}
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-3xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl"
              >
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <img
                      src="/apple-touch-icon.png"
                      alt="RothVan Ledger"
                      className="h-11 w-11 rounded-2xl border border-primary/30 shadow-md"
                    />
                    <div>
                      <h3 className="font-display text-base font-bold">
                        Install RothVan Ledger
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Launch full-screen on iPhone &amp; iPad
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label="Close install instructions"
                    className="grid h-11 w-11 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground sm:h-9 sm:w-9"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <ol className="space-y-2.5 rounded-2xl border border-border/70 bg-muted/40 p-3.5 text-xs text-foreground">
                  <li className="flex items-center gap-2.5">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
                      <Share className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      Tap the <strong>Share</strong> icon in Safari&apos;s
                      toolbar.
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
                      <PlusSquare className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      Scroll down and choose <strong>Add to Home Screen</strong>
                      .
                    </span>
                  </li>
                </ol>

                <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-primary/10 p-3 text-xs text-foreground">
                  <Bell className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <p className="leading-relaxed">
                    <strong>iPhone Push Alerts:</strong> Push notifications on
                    iPhone only work when you open RothVan Ledger from your{" "}
                    <strong>Home Screen</strong>.
                  </p>
                </div>

                <p className="mt-2.5 text-[0.72rem] leading-relaxed text-muted-foreground">
                  Running from the Home Screen removes Safari&apos;s URL bar and
                  keeps your local IndexedDB workspace ready offline.
                </p>

                <div className="mt-4 flex justify-end">
                  <Btn
                    type="button"
                    variant="gold"
                    onClick={() => setShowIOSGuide(false)}
                    className="w-full py-2 text-xs"
                  >
                    Got it
                  </Btn>
                </div>
              </div>
            </div>
          </Portal>
        )}
      </>
    );
  }

  return null;
}

export function SWUpdatePrompt() {
  const { updateAvailable, applyUpdate, dismissUpdate } = useSWUpdate();
  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom))] left-3 right-3 z-50 mx-auto flex max-w-md items-center justify-between gap-2.5 rounded-2xl border border-primary/40 bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-2xl sm:bottom-4 sm:left-auto sm:right-4"
    >
      <div className="flex min-w-0 items-center gap-2">
        <RefreshCw className="h-4 w-4 shrink-0 text-primary" />
        <span className="truncate font-medium">
          Update ready for RothVan Ledger
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={dismissUpdate}
          className="inline-flex min-h-[44px] items-center rounded-xl px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground sm:min-h-[34px]"
        >
          Later
        </button>
        <button
          type="button"
          onClick={applyUpdate}
          className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-95 sm:min-h-[34px]"
        >
          Reload
        </button>
      </div>
    </div>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom))] left-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-xl border border-primary/40 bg-popover px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-lg sm:bottom-4"
    >
      <span className="h-2 w-2 rounded-full bg-primary" />
      <span>Offline Mode — Cached workspace ready</span>
    </div>
  );
}
