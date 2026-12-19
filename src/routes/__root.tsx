import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { LazyMotion, MotionConfig } from "motion/react";
import { Shell } from "@/components/rv/Shell";

import { SkeletonPage } from "@/components/rv/Skeletons";
import { syncSnapshotToQueryClient } from "@/lib/ledger-queries";
import { installScrollBlurRelief } from "@/lib/scroll";
import { useUIStore } from "@/lib/ui-store";
import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

const LazyToaster = lazy(() =>
  import("@/components/ui/sonner").then((mod) => ({ default: mod.Toaster })),
);

const loadMotionFeatures = () =>
  import("@/lib/motion-features").then((mod) => mod.default);

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">
          Page not found
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back
          home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    head: () => ({
      // Replace these placeholders with the app's name and description when first building the app.
      // Each content route, / included, must still set its own head(). Never add og:image or
      // twitter:image here: every page without its own would inherit the root's preview image.
      meta: [
        { charSet: "utf-8" },
        {
          name: "viewport",
          content: "width=device-width, initial-scale=1, viewport-fit=cover",
        },
        { title: "RothVan Ledger" },
        {
          name: "description",
          content:
            "Unified command dashboard across RothVan Studio, full-time design work, and personal money with AI receipt scanning.",
        },
        { name: "theme-color", content: "#FFFFFF" },
        { name: "mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-capable", content: "yes" },
        {
          name: "apple-mobile-web-app-status-bar-style",
          content: "default",
        },
        { name: "apple-mobile-web-app-title", content: "RothVan" },
        { name: "author", content: "RothVan Design" },
        { property: "og:title", content: "RothVan Ledger" },
        {
          property: "og:description",
          content:
            "Unified command dashboard across RothVan Studio, full-time design work, and personal money.",
        },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
      links: [
        {
          rel: "stylesheet",
          href: appCss,
        },
        { rel: "manifest", href: "/manifest.json" },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
        { rel: "icon", type: "image/svg+xml", href: "/icon.svg" },
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        {
          rel: "preconnect",
          href: "https://fonts.gstatic.com",
          crossOrigin: "anonymous",
        },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Arimo:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Kantumruy+Pro:wght@400;500;600;700&display=swap",
        },
        { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      ],
    }),
    shellComponent: RootShell,
    component: RootComponent,
    notFoundComponent: NotFoundComponent,
    errorComponent: ErrorComponent,
  },
);

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

type BootstrapState = "loading" | "ready" | "error";

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [bootstrapState, setBootstrapState] =
    useState<BootstrapState>("loading");
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);

  useEffect(() => {
    useUIStore.getState().hydrateFromStorage();
    const stopScrollRelief = installScrollBlurRelief();

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    let unsubscribeQueue: (() => void) | undefined;
    let unsubscribeSession: (() => void) | undefined;
    let unsubscribeR2Enabled: (() => void) | undefined;
    let syncDebounceTimer: number | undefined;
    let pollIntervalTimer: number | undefined;
    let lastResumeSyncAt = 0;
    let cleanupWindowEvents: (() => void) | undefined;

    setBootstrapState("loading");
    void import("@/lib/repository")
      .then(async ({ ledgerRepository }) => {
        if (cancelled) return;
        const {
          restoreSupabaseSession,
          createSupabaseRepositoryAdapter,
          reconcileWithCloud,
          subscribeSupabaseSession,
          getSupabaseSession,
        } = await import("@/lib/supabase-adapter");
        const {
          isR2SyncEnabled,
          createR2RepositoryAdapter,
          reconcileWithR2,
          subscribeR2SyncEnabled,
        } = await import("@/lib/r2-sync-adapter");

        const snapshot = await ledgerRepository.initialize();
        if (cancelled) return;

        syncSnapshotToQueryClient(queryClient, snapshot);
        unsubscribe = ledgerRepository.subscribe((nextSnap) => {
          syncSnapshotToQueryClient(queryClient, nextSnap);
        });
        setBootstrapState("ready");

        const isAnyCloudActive = () =>
          Boolean(getSupabaseSession() || isR2SyncEnabled());

        const runReconcile = () => {
          if (cancelled) return;
          if (typeof navigator !== "undefined" && !navigator.onLine) return;
          if (getSupabaseSession()) {
            void reconcileWithCloud({
              onPulled: (pulled) => {
                if (!cancelled) {
                  syncSnapshotToQueryClient(queryClient, pulled);
                }
              },
            });
            return;
          }
          if (isR2SyncEnabled()) {
            void reconcileWithR2({
              onPulled: (pulled) => {
                if (!cancelled) {
                  syncSnapshotToQueryClient(queryClient, pulled);
                }
              },
            });
          }
        };

        const syncActiveAdapter = (hasSupa: boolean) => {
          ledgerRepository.setSyncAdapter(
            hasSupa
              ? createSupabaseRepositoryAdapter()
              : isR2SyncEnabled()
                ? createR2RepositoryAdapter()
                : null,
          );
        };
        syncActiveAdapter(Boolean(getSupabaseSession()));

        unsubscribeSession = subscribeSupabaseSession((nextSession) => {
          syncActiveAdapter(Boolean(nextSession));
          if (nextSession || isR2SyncEnabled()) {
            runReconcile();
          }
        });

        unsubscribeR2Enabled = subscribeR2SyncEnabled((enabled) => {
          syncActiveAdapter(Boolean(getSupabaseSession()));
          if (enabled) {
            lastResumeSyncAt = Date.now();
            runReconcile();
          }
        });

        unsubscribeQueue = ledgerRepository.subscribeSyncQueue((items) => {
          const hasPending = items.some(
            (i) => i.status === "pending" || i.status === "failed",
          );
          if (!hasPending || !isAnyCloudActive()) return;
          if (typeof navigator !== "undefined" && !navigator.onLine) return;
          window.clearTimeout(syncDebounceTimer);
          syncDebounceTimer = window.setTimeout(() => {
            runReconcile();
          }, 1500);
        });

        const triggerThrottledSync = () => {
          const now = Date.now();
          if (now - lastResumeSyncAt < 10_000) return;
          lastResumeSyncAt = now;
          runReconcile();
        };
        const onVisibility = () => {
          if (document.visibilityState === "visible") {
            triggerThrottledSync();
          }
        };
        window.addEventListener("online", triggerThrottledSync);
        window.addEventListener("focus", triggerThrottledSync);
        window.addEventListener("pageshow", triggerThrottledSync);
        document.addEventListener("visibilitychange", onVisibility);
        cleanupWindowEvents = () => {
          window.removeEventListener("online", triggerThrottledSync);
          window.removeEventListener("focus", triggerThrottledSync);
          window.removeEventListener("pageshow", triggerThrottledSync);
          document.removeEventListener("visibilitychange", onVisibility);
        };

        pollIntervalTimer = window.setInterval(() => {
          if (
            document.visibilityState === "visible" &&
            (typeof navigator === "undefined" || navigator.onLine) &&
            isAnyCloudActive()
          ) {
            runReconcile();
          }
        }, 30_000);

        if (isR2SyncEnabled() && !getSupabaseSession()) {
          lastResumeSyncAt = Date.now();
          runReconcile();
        }

        const session = await restoreSupabaseSession();
        if (cancelled) return;
        syncActiveAdapter(Boolean(session));
        if (session) {
          lastResumeSyncAt = Date.now();
          runReconcile();
        }
      })
      .catch((error: unknown) => {
        console.error("RothVan ledger initialization failed", error);
        if (!cancelled) setBootstrapState("error");
      });

    return () => {
      cancelled = true;
      window.clearTimeout(syncDebounceTimer);
      window.clearInterval(pollIntervalTimer);
      stopScrollRelief();
      unsubscribe?.();
      unsubscribeQueue?.();
      unsubscribeSession?.();
      unsubscribeR2Enabled?.();
      cleanupWindowEvents?.();
    };
  }, [bootstrapAttempt, queryClient]);

  const retryBootstrap = () => {
    setBootstrapState("loading");
    setBootstrapAttempt((attempt) => attempt + 1);
  };

  return (
    <QueryClientProvider client={queryClient}>
      <LazyMotion features={loadMotionFeatures}>
        <MotionConfig reducedMotion="user">
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <AppFrame
            bootstrapState={bootstrapState}
            onRetry={retryBootstrap}
          />
        </MotionConfig>
      </LazyMotion>
    </QueryClientProvider>
  );
}

function AppFrame({
  bootstrapState,
  onRetry,
}: {
  bootstrapState: BootstrapState;
  onRetry: () => void;
}) {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  if (!hydrated || bootstrapState === "loading")
    return (
      <div
        className="mx-auto min-h-[100dvh] max-w-[1280px] px-4 py-6"
        aria-busy="true"
        aria-label="Loading RothVan Studio"
      >
        <SkeletonPage />
      </div>
    );

  if (bootstrapState === "error")
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10">
        <section
          className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm"
          role="alert"
          aria-labelledby="bootstrap-error-title"
        >
          <h1
            id="bootstrap-error-title"
            className="text-lg font-semibold tracking-tight text-foreground"
          >
            Your studio data couldn't be loaded
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Your saved information has not been changed. Check your connection
            and try loading the studio again.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-5 inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Try again
          </button>
        </section>
      </main>
    );

  return (
    <>
      {path.startsWith("/print") ? (
        <Outlet />
      ) : (
        <Shell>
          <Outlet />
        </Shell>
      )}
      <Suspense fallback={null}>
        <LazyToaster position="top-center" />
      </Suspense>
    </>
  );
}
