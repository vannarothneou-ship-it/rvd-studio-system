import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bell,
  Cloud,
  CloudOff,
  Database,
  Download,
  Eye,
  EyeOff,
  Info,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Smartphone,
  Sun,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import {
  Btn,
  F,
  Glass,
  PageHeader,
  SlidingTabs,
  Stat,
} from "@/components/rv/ui";
import { cn } from "@/lib/utils";
import { EditModal, nextCode, upsert, type Field } from "@/components/rv/Crud";
import { KHQRCard } from "@/components/rv/KHQRCard";
import { R2CloudSyncCard } from "@/components/rv/R2CloudSyncCard";
import { WorkflowRouteError } from "@/components/rv/WorkflowErrorBoundary";
import {
  formatBytes,
  getStorageHealth,
  purgeOrphanedMediaBlobs,
  type StorageHealthReport,
} from "@/lib/media-store";
import { LEDGER_QUERY_KEYS, useBackupStatusQuery } from "@/lib/ledger-queries";
import {
  collectDueNotificationAlerts,
  fetchTelegramServerStatus,
  fetchWebPushServerStatus,
  getWebNotificationSupport,
  sendDailyBriefTelegram,
  sendDailyBriefWebPush,
  sendTelegramAlert,
  sendWebPushOrLocalNotification,
  subscribeToWebPush,
} from "@/lib/notifications";
import { usePWAInstall } from "@/lib/usePWAInstall";
import {
  dismissBackupNudgeFor24h,
  isBackupNudgeDismissedRecently,
  ledgerRepository,
} from "@/lib/repository";
import {
  createR2RepositoryAdapter,
  fetchR2SyncServerStatus,
  getR2SyncState,
  isR2SyncEnabled,
  subscribeR2SyncState,
  type R2SyncServerStatus,
} from "@/lib/r2-sync-adapter";
import {
  createSupabaseRepositoryAdapter,
  fetchSupabaseServerStatus,
  forcePullSnapshotFromCloud,
  forcePushSnapshotToCloud,
  getCloudSyncState,
  inspectCloudSnapshot,
  reconcileWithCloud,
  subscribeCloudSyncState,
  type CloudSnapshotStatus,
  getSupabaseSession,
  signInSupabase,
  restoreSupabaseSession,
  signOutSupabase,
  signUpSupabase,
  subscribeSupabaseSession,
  type SupabaseServerStatus,
  type SupabaseSession,
} from "@/lib/supabase-adapter";
import { useUIStore, type TextScale } from "@/lib/ui-store";
import { useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  PILLARS,
  PRICING_UNITS,
  SCHEMA_VERSION,
  collectReferencedMediaIds,
  fileToDataUrl,
  getDB,
  hasPreRestoreSnapshot,
  money,
  resetDBAsync,
  restorePreRestoreSnapshot,
  retryPersistDB,
  safeKhrRate,
  savePreRestoreSnapshot,
  serviceDeleteBlocker,
  setDB,
  uid,
  useDB,
  usePersistStatus,
  type Service,
  type Settings,
} from "@/lib/store";
import { showUndoToast } from "@/lib/undo";
import { getOwnerToken, setOwnerToken } from "@/lib/api-auth";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings · RothVan Studio" },
      {
        name: "description",
        content:
          "Business details, payment info, services and terms for RothVan Design.",
      },
      { property: "og:title", content: "Settings · RothVan Studio" },
      {
        property: "og:description",
        content:
          "Business details, payment info, services and terms for RothVan Design.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
  errorComponent: WorkflowRouteError,
});

const sfields: Field<Service>[] = [
  { k: "name", label: "Service name", wide: true },
  { k: "pillar", label: "Pillar", type: "select", options: PILLARS },
  { k: "unit", label: "Pricing unit", type: "select", options: PRICING_UNITS },
  { k: "rate", label: "Rate (USD)", type: "number" },
  { k: "overage", label: "Extra revision (USD)", type: "number" },
  { k: "timeline", label: "Timeline", wide: true },
  { k: "scope", label: "Scope (one per line)", type: "textarea" },
];

const LazyMoreToolsWorkspace = lazy(() =>
  import("@/routes/more").then((m) => ({ default: m.MoreToolsWorkspace })),
);

function Page() {
  const db = useDB((d) => d);
  const s = db.settings;
  const routeHash = useRouterState({
    select: (r) => r.location.hash ?? "",
  });
  const resolveTabFromHash = (
    rawHash: string,
  ): "business" | "backup" | "alerts" | "terms" | "tools" | "all" | null => {
    const clean = rawHash.replace(/^#/, "").toLowerCase();
    if (
      clean === "cloud-sync" ||
      clean === "supabase-sync" ||
      clean === "backup" ||
      clean === "system-health"
    ) {
      return "backup";
    }
    if (clean === "alerts") return "alerts";
    if (clean === "terms") return "terms";
    if (clean === "tools") return "tools";
    return null;
  };
  const [settingsTab, setSettingsTab] = useState<
    "business" | "backup" | "alerts" | "terms" | "tools" | "all"
  >(() => {
    const initialHash =
      routeHash ||
      (typeof window !== "undefined" ? window.location.hash : "");
    return resolveTabFromHash(initialHash) ?? "business";
  });
  const showSec = (key: "business" | "backup" | "alerts" | "terms") =>
    settingsTab === "all" || settingsTab === key;
  const queryClient = useQueryClient();
  const { data: backupStatus } = useBackupStatusQuery();
  const [nudgeDismissed, setNudgeDismissed] = useState(() =>
    isBackupNudgeDismissedRecently(),
  );
  const persistStatus = usePersistStatus();
  const [svc, setSvc] = useState<Service | null>(null);
  const [showAllServices, setShowAllServices] = useState(false);
  const [showServicesPanel, setShowServicesPanel] = useState(true);
  const [storageHealth, setStorageHealth] =
    useState<StorageHealthReport | null>(null);
  const [cleaningOrphans, setCleaningOrphans] = useState(false);
  const [canUndoRestore, setCanUndoRestore] = useState(() =>
    hasPreRestoreSnapshot(),
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [rateDraft, setRateDraft] = useState(() => String(s.khrRate));
  const { isIOS, isInstalled } = usePWAInstall();
  const [webNotifSupport, setWebNotifSupport] = useState(() =>
    getWebNotificationSupport(),
  );
  const [tgServerStatus, setTgServerStatus] = useState<{
    configured: boolean;
    hasDefaultChatId: boolean;
  } | null>(null);
  const [webPushServer, setWebPushServer] = useState<{
    configured: boolean;
    vapidPublicKey: string | null;
  } | null>(null);
  const [tgSending, setTgSending] = useState(false);
  const [briefSending, setBriefSending] = useState<"push" | "telegram" | null>(
    null,
  );
  const [supabaseStatus, setSupabaseStatus] =
    useState<SupabaseServerStatus | null>(null);
  const [supabaseSession, setSupabaseSessionState] =
    useState<SupabaseSession | null>(() => getSupabaseSession());
  const [cloudEmail, setCloudEmail] = useState("");
  const [cloudPassword, setCloudPassword] = useState("");
  const [cloudBusy, setCloudBusy] = useState(false);
  const [checkingCloudServer, setCheckingCloudServer] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [cloudSnapshotStatus, setCloudSnapshotStatus] =
    useState<CloudSnapshotStatus | null>(null);
  const [r2ServerStatus, setR2ServerStatus] =
    useState<R2SyncServerStatus | null>(null);
  const [ownerToken, setOwnerTokenDraft] = useState(() => getOwnerToken());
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
  const indexedDbStatus = useSyncExternalStore(
    ledgerRepository.subscribePersistenceStatus,
    ledgerRepository.getPersistenceStatus,
    ledgerRepository.getPersistenceStatus,
  );
  const theme = useUIStore((st) => st.theme);
  const resolvedTheme = useUIStore((st) => st.resolvedTheme);
  const setTheme = useUIStore((st) => st.setTheme);
  const textScale = useUIStore((st) => st.textScale);
  const setTextScale = useUIStore((st) => st.setTextScale);
  const privacyHidden = useUIStore((st) => st.privacyHidden);
  const setPrivacyHidden = useUIStore((st) => st.setPrivacyHidden);

  useEffect(() => {
    setRateDraft(String(s.khrRate));
  }, [s.khrRate]);

  useEffect(() => {
    const applyHash = (rawHash: string) => {
      const targetTab = resolveTabFromHash(rawHash);
      if (targetTab) {
        setSettingsTab(targetTab);
      }
      const cleanId = rawHash.replace(/^#/, "");
      if (cleanId && typeof document !== "undefined") {
        window.requestAnimationFrame(() => {
          document
            .getElementById(cleanId)
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
    };
    if (routeHash) applyHash(routeHash);
    const onHashChange = () => applyHash(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [routeHash]);

  useEffect(() => {
    void fetchTelegramServerStatus().then(setTgServerStatus);
    void fetchWebPushServerStatus().then(setWebPushServer);
    void fetchSupabaseServerStatus().then(setSupabaseStatus);
    void fetchR2SyncServerStatus().then(setR2ServerStatus);
    void ledgerRepository.getPendingSyncCount().then(setPendingSyncCount);
    const unsubSession = subscribeSupabaseSession((nextSession) => {
      setSupabaseSessionState(nextSession);
      ledgerRepository.setSyncAdapter(
        nextSession
          ? createSupabaseRepositoryAdapter()
          : isR2SyncEnabled()
            ? createR2RepositoryAdapter()
            : null,
      );
    });
    const unsubQueue = ledgerRepository.subscribeSyncQueue((items) => {
      setPendingSyncCount(
        items.filter(
          (i) =>
            i.status === "pending" ||
            i.status === "failed" ||
            i.status === "syncing",
        ).length,
      );
    });
    return () => {
      unsubSession();
      unsubQueue();
    };
  }, []);

  const refreshHealth = useCallback(async () => {
    const report = await getStorageHealth(collectReferencedMediaIds(getDB()));
    setStorageHealth(report);
  }, []);

  const mediaRelevantCount =
    db.projects.length +
    (db.workTasks?.length ?? 0) +
    db.invoices.length +
    db.expenses.length;

  useEffect(() => {
    if (settingsTab !== "backup" && settingsTab !== "all") return;
    void refreshHealth();
  }, [settingsTab, mediaRelevantCount, refreshHealth]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) =>
    setDB((d) => ({ ...d, settings: { ...d.settings, [k]: v } }));

  const notif = s.notifications ?? {
    inAppPopups: true,
    webPushEnabled: false,
    telegramEnabled: false,
    telegramChatId: "",
    dailyBriefWebPush: false,
    dailyBriefTelegram: false,
    dailyBriefTime: "08:00",
    webPushSubscribedEndpoint: "",
  };

  const updateNotif = (
    patch: Partial<NonNullable<Settings["notifications"]>>,
  ) => {
    set("notifications", {
      inAppPopups: notif.inAppPopups ?? true,
      webPushEnabled: notif.webPushEnabled ?? false,
      telegramEnabled: notif.telegramEnabled ?? false,
      telegramChatId: notif.telegramChatId ?? "",
      dailyBriefWebPush: notif.dailyBriefWebPush ?? false,
      dailyBriefTelegram: notif.dailyBriefTelegram ?? false,
      dailyBriefTime: notif.dailyBriefTime ?? "08:00",
      ...(notif.webPushSubscribedEndpoint
        ? { webPushSubscribedEndpoint: notif.webPushSubscribedEndpoint }
        : {}),
      ...patch,
    });
  };

  const handleEnableWebPush = async () => {
    const sub = await subscribeToWebPush();
    const support = getWebNotificationSupport();
    setWebNotifSupport(support);
    if (sub.ok) {
      updateNotif({
        webPushEnabled: true,
        ...(sub.mode === "vapid" && sub.endpoint
          ? { webPushSubscribedEndpoint: sub.endpoint }
          : {}),
      });
      await sendWebPushOrLocalNotification({
        action: "test",
        title: "RothVan Ledger notifications enabled",
        body:
          sub.mode === "vapid"
            ? "Web Push (VAPID) is subscribed for due invoices, milestones & ODO alerts."
            : "You will receive browser alerts for due invoices, milestones, and car ODO reminders.",
        url: "/calendar",
        tag: "rothvan-push-test",
      });
      toast.success(
        sub.mode === "vapid"
          ? "Web Push subscribed and test sent."
          : "Browser notifications enabled.",
      );
    } else if (support.permission === "denied") {
      toast.error(
        "Notifications are blocked in browser settings for this site.",
      );
    } else if (support.permission === "unsupported") {
      toast.info(
        "Browser notifications are unavailable here. On iPhone, add the app to your Home Screen first.",
      );
    }
  };

  const handleSendDailyBrief = async (channel: "push" | "telegram") => {
    setBriefSending(channel);
    try {
      if (channel === "push") {
        const res = await sendDailyBriefWebPush(db);
        if (res.ok) {
          toast.success(
            res.channel === "vapid"
              ? "Daily Brief sent via Web Push."
              : "Displayed Daily Brief notification.",
          );
        } else {
          toast.error(res.error || "Enable browser notifications first.");
        }
      } else {
        const res = await sendDailyBriefTelegram(db);
        if (res.ok) {
          toast.success("Sent Daily Brief to Telegram.");
        } else {
          toast.error(res.error || "Could not send Daily Brief to Telegram.");
        }
      }
    } finally {
      setBriefSending(null);
    }
  };

  const handleSendTelegramTest = async (withDueItems: boolean) => {
    setTgSending(true);
    try {
      const dueItems = withDueItems
        ? collectDueNotificationAlerts(db).slice(0, 6)
        : [];
      const res = await sendTelegramAlert({
        title: withDueItems
          ? "RothVan Due & Upcoming Summary"
          : "RothVan Telegram Test",
        message: withDueItems
          ? dueItems.length > 0
            ? `${dueItems.length} active reminder${dueItems.length === 1 ? "" : "s"} / invoice due item${dueItems.length === 1 ? "" : "s"} right now.`
            : "All clear today — no overdue invoices or due reminders."
          : "Telegram reminders from RothVan Studio Ledger are connected.",
        chatId: notif.telegramChatId,
        severity: dueItems.some((a) => a.severity === "urgent")
          ? "urgent"
          : "info",
        items: dueItems.map((a) => ({ label: a.title, detail: a.detail })),
      });
      if (res.ok) {
        toast.success("Sent alert to Telegram.");
      } else {
        toast.error(res.error || "Could not send Telegram alert.");
      }
    } finally {
      setTgSending(false);
    }
  };

  const handleRecheckCloudServer = async () => {
    setCheckingCloudServer(true);
    try {
      const next = await fetchSupabaseServerStatus();
      setSupabaseStatus(next);
      if (next.configured) {
        toast.success("Supabase server connection detected.");
      } else {
        toast.info(
          "Server still reports local-only mode. Set SUPABASE_URL and SUPABASE_ANON_KEY on your host.",
        );
      }
    } finally {
      setCheckingCloudServer(false);
    }
  };

  const handleCloudAuth = async (mode: "signIn" | "signUp") => {
    if (!cloudEmail.trim() || cloudPassword.length < 6) {
      toast.error("Enter a valid email and at least a 6-character password.");
      return;
    }
    setCloudBusy(true);
    try {
      if (mode === "signIn") {
        const res = await signInSupabase(cloudEmail.trim(), cloudPassword);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setCloudPassword("");
        ledgerRepository.setSyncAdapter(createSupabaseRepositoryAdapter());
        toast.success(`Signed in as ${res.session.user.email ?? "owner"}.`);
        const syncRes = await reconcileWithCloud({
          onPulled: () => {
            void queryClient.invalidateQueries({
              queryKey: LEDGER_QUERY_KEYS.root,
            });
          },
        });
        if (syncRes.cloudStatus) setCloudSnapshotStatus(syncRes.cloudStatus);
        if (syncRes.action === "pulled") {
          toast.success("Synced latest studio data from cloud.");
        } else if (syncRes.action === "pushed") {
          toast.success("Uploaded this device's ledger to cloud.");
        } else if (syncRes.action === "conflict") {
          toast.warning(
            "Both this device and the cloud have changes. Choose Pull Cloud or Keep This Device below.",
          );
        }
      } else {
        const res = await signUpSupabase(cloudEmail.trim(), cloudPassword);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setCloudPassword("");
        if (res.needsEmailConfirmation) {
          toast.info("Check your email to confirm your cloud sync account.");
        } else {
          ledgerRepository.setSyncAdapter(createSupabaseRepositoryAdapter());
          toast.success("Cloud sync account created and connected.");
          void reconcileWithCloud();
        }
      }
    } finally {
      setCloudBusy(false);
    }
  };

  const handleRestoreCloudSession = async () => {
    setCloudBusy(true);
    try {
      const session = await restoreSupabaseSession();
      if (!session) {
        toast.info(
          "No saved cloud session was found on this device. Sign in to RothVan once to connect it.",
        );
        return;
      }
      setSupabaseSessionState(session);
      ledgerRepository.setSyncAdapter(createSupabaseRepositoryAdapter());
      toast.success("Saved RothVan cloud session restored.");
      const status = await inspectCloudSnapshot();
      setCloudSnapshotStatus(status);
      const syncRes = await reconcileWithCloud({
        onPulled: () => {
          void queryClient.invalidateQueries({
            queryKey: LEDGER_QUERY_KEYS.root,
          });
        },
      });
      if (syncRes.action === "pulled") {
        toast.success("Updated this device with the latest cloud data.");
      } else if (syncRes.action === "pushed") {
        toast.success("Synced local changes to Supabase.");
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Could not restore the saved cloud session.",
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const handleInspectCloud = async () => {
    setCloudBusy(true);
    try {
      const status = await inspectCloudSnapshot();
      setCloudSnapshotStatus(status);
      if (status.exists) {
        toast.success("Cloud snapshot inspected. No data was changed.");
      } else {
        toast.info("No cloud snapshot exists for this account yet.");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not inspect cloud snapshot.",
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudSyncNow = async () => {
    setCloudBusy(true);
    try {
      const res = await reconcileWithCloud({
        onPulled: () => {
          void queryClient.invalidateQueries({
            queryKey: LEDGER_QUERY_KEYS.root,
          });
        },
      });
      if (res.cloudStatus) setCloudSnapshotStatus(res.cloudStatus);
      const count = await ledgerRepository.getPendingSyncCount();
      setPendingSyncCount(count);
      if (res.action === "pulled") {
        toast.success("Pulled newer changes from Supabase.");
      } else if (res.action === "pushed") {
        toast.success("Synced your latest changes to Supabase.");
      } else if (res.action === "noop") {
        toast.success("Already up to date with Supabase.");
      } else if (res.action === "conflict") {
        toast.warning(
          res.error ||
            "Cloud and local changes both exist. Choose how to resolve below.",
        );
      } else if (res.action === "offline") {
        toast.info("You are offline. Changes will sync automatically when back online.");
      } else if (res.error) {
        toast.error(res.error);
      }
    } finally {
      setCloudBusy(false);
    }
  };

  const handleForcePushCloud = async () => {
    setCloudBusy(true);
    try {
      await forcePushSnapshotToCloud();
      const count = await ledgerRepository.getPendingSyncCount();
      setPendingSyncCount(count);
      const status = await inspectCloudSnapshot().catch(() => null);
      if (status) setCloudSnapshotStatus(status);
      toast.success("Pushed this device's data to Supabase.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not push to cloud.",
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const handleForcePullCloud = async () => {
    setCloudBusy(true);
    try {
      const pulled = await forcePullSnapshotFromCloud();
      setCanUndoRestore(hasPreRestoreSnapshot());
      const count = await ledgerRepository.getPendingSyncCount();
      setPendingSyncCount(count);
      if (!pulled) {
        toast.info("No cloud snapshot found yet for this account.");
      } else {
        await queryClient.invalidateQueries({
          queryKey: LEDGER_QUERY_KEYS.root,
        });
        toast.success("Pulled latest cloud data to this device.");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not pull cloud snapshot.",
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudPull = async () => {
    setCloudBusy(true);
    try {
      savePreRestoreSnapshot();
      setCanUndoRestore(hasPreRestoreSnapshot());
      const pulled = await ledgerRepository.pullFromCloud();
      if (!pulled) {
        toast.info("No cloud snapshot found yet for this account.");
      } else {
        await queryClient.invalidateQueries({
          queryKey: LEDGER_QUERY_KEYS.root,
        });
        toast.success("Pulled latest snapshot from Supabase.");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not pull cloud snapshot.",
      );
    } finally {
      setCloudBusy(false);
    }
  };
  const txt = (k: keyof Settings, label: string, wide = false) => (
    <F label={label} className={wide ? "sm:col-span-2" : ""}>
      <input
        className="field"
        value={String(s[k] ?? "")}
        onChange={(e) => set(k, e.target.value as never)}
      />
    </F>
  );
  const img = (k: "logo" | "khqr" | "signature", label: string) => (
    <F label={label} className="min-w-0">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-border bg-muted sm:h-20 sm:w-20">
          {s[k] ? (
            <img
              src={s[k]}
              alt={label}
              className="h-full w-full object-contain"
            />
          ) : (
            <Upload className="h-4 w-4 text-muted-foreground" />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-secondary px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent active:scale-95">
            <Upload className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>{s[k] ? "Replace" : "Upload"}</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) set(k, await fileToDataUrl(f, 600));
                e.target.value = "";
              }}
            />
          </label>
          {s[k] && (
            <button
              type="button"
              className="inline-flex min-h-[36px] items-center rounded-lg px-2.5 text-xs font-medium text-destructive hover:bg-destructive/10"
              onClick={() => set(k, "")}
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </F>
  );
  const exportData = async () => {
    try {
      const { payload, attachmentCount, missingAttachments } =
        await ledgerRepository.exportBackupPayload();
      const blob = new Blob([JSON.stringify(payload)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rothvan-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      await queryClient.invalidateQueries({
        queryKey: LEDGER_QUERY_KEYS.backupStatus,
      });
      if (missingAttachments === 0) {
        toast.success(
          `Complete backup downloaded with ${attachmentCount} original attachments.`,
        );
      } else {
        toast.warning(
          `Partial backup downloaded: ${missingAttachments} original attachments were unavailable. Thumbnails and records are still included; this backup is not marked complete.`,
        );
      }
    } catch {
      toast.error("Could not create the backup. Please try again.");
    }
  };

  const importData = async (f: File) => {
    try {
      const parsed: unknown = JSON.parse(await f.text());
      const snapshotSaved = savePreRestoreSnapshot();
      setCanUndoRestore(snapshotSaved || hasPreRestoreSnapshot());

      const {
        db: restoredDb,
        restoredMedia,
        backupMediaCount,
      } = await ledgerRepository.importBackupPayload(parsed);

      await queryClient.invalidateQueries({
        queryKey: LEDGER_QUERY_KEYS.root,
      });
      void refreshHealth();
      toast.success(
        `Backup restored (v${restoredDb.schemaVersion ?? SCHEMA_VERSION}). ${restoredMedia} original attachments recovered.`,
      );
      if (restoredMedia < backupMediaCount) {
        toast.warning(
          `${backupMediaCount - restoredMedia} attachments could not be restored in this browser.`,
        );
      }
    } catch (error) {
      const detail =
        error instanceof Error && error.message
          ? error.message
          : "That file isn't a valid RothVan backup.";
      toast.error(
        detail === "Incomplete backup file"
          ? "This backup is missing required RothVan records."
          : detail,
      );
    }
  };

  const handleCleanOrphans = async () => {
    setCleaningOrphans(true);
    try {
      const removed = await purgeOrphanedMediaBlobs(
        collectReferencedMediaIds(getDB()),
      );
      await refreshHealth();
      toast.success(
        removed > 0
          ? `Removed ${removed} orphaned attachment${removed === 1 ? "" : "s"}.`
          : "No orphaned attachments found.",
      );
    } finally {
      setCleaningOrphans(false);
    }
  };

  const handleUndoRestore = () => {
    if (restorePreRestoreSnapshot()) {
      void refreshHealth();
      toast.success("Restored database to state before the last import.");
    } else {
      toast.error("Could not recover pre-restore snapshot.");
    }
  };

  const handleResetSampleData = async () => {
    const snapshotSaved = savePreRestoreSnapshot();
    const canUndo = snapshotSaved || hasPreRestoreSnapshot();
    setCanUndoRestore(canUndo);
    await resetDBAsync();
    setConfirmReset(false);
    void refreshHealth();
    toast.message("Sample data restored.", {
      ...(canUndo
        ? {
            action: {
              label: "Undo",
              onClick: () => {
                if (restorePreRestoreSnapshot()) {
                  void refreshHealth();
                  toast.success("Restored previous database.");
                } else {
                  toast.error("Could not recover pre-reset snapshot.");
                }
              },
            },
          }
        : {}),
    });
  };

  const totalRecords =
    db.expenses.length +
    (db.personalIncome?.length ?? 0) +
    (db.workTasks?.length ?? 0) +
    db.goals.length;

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Studio identity, FX rate, local backups, and cloud sync"
        owner={s.ownerName}
        action={
          <SlidingTabs
            size="sm"
            layoutGroup="settings-category-tabs"
            value={settingsTab}
            onChange={setSettingsTab}
            options={[
              { id: "business", label: "Profile & Billing" },
              { id: "backup", label: "Cloud & Backup" },
              { id: "alerts", label: "Alerts" },
              { id: "terms", label: "Terms" },
              { id: "tools", label: "Tools & Log" },
              { id: "all", label: "All" },
            ]}
          />
        }
      />

      {(settingsTab === "tools" || settingsTab === "all") && (
        <div className="mb-4">
          <Suspense
            fallback={
              <div className="py-8 text-center text-xs text-muted-foreground">
                Loading studio tools &amp; activity log…
              </div>
            }
          >
            <LazyMoreToolsWorkspace embedded />
          </Suspense>
        </div>
      )}

      <div id="system-health" className={cn("mb-4", !showSec("backup") && "hidden")}>
        <Glass className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-foreground">
                System Health &amp; Diagnostics
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Live status across local storage, cloud sync queue, and server integrations
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void refreshHealth();
                void fetchR2SyncServerStatus().then(setR2ServerStatus);
                void fetchSupabaseServerStatus().then(setSupabaseStatus);
                void fetchTelegramServerStatus().then(setTgServerStatus);
                void fetchWebPushServerStatus().then(setWebPushServer);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-sunken"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Recheck
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border bg-surface-sunken/40 px-3 py-2.5 text-xs">
              <p className="text-muted-foreground">Local Database</p>
              <p className="mt-1 font-semibold text-foreground">
                {indexedDbStatus.state === "failed"
                  ? "Error — Retry needed"
                  : persistStatus.quotaExceeded
                    ? "Storage quota full"
                    : "Healthy (IndexedDB)"}
              </p>
              <p className="font-num mt-0.5 text-[0.7rem] text-muted-foreground">
                {totalRecords} tracked records
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface-sunken/40 px-3 py-2.5 text-xs">
              <p className="text-muted-foreground">Active Cloud Sync</p>
              <p className="mt-1 font-semibold text-foreground">
                {supabaseSession
                  ? `Supabase · ${cloudSyncState.phase}`
                  : isR2SyncEnabled()
                    ? `Cloudflare · ${r2SyncState.phase}`
                    : "Local-only"}
              </p>
              <p className="font-num mt-0.5 text-[0.7rem] text-muted-foreground">
                {pendingSyncCount} queued change{pendingSyncCount === 1 ? "" : "s"}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface-sunken/40 px-3 py-2.5 text-xs">
              <p className="text-muted-foreground">Media Storage</p>
              <p className="mt-1 font-semibold text-foreground">
                {storageHealth
                  ? `${storageHealth.idbTotalBlobs} file${storageHealth.idbTotalBlobs === 1 ? "" : "s"}${storageHealth.browserUsageBytes !== null ? ` · ${formatBytes(storageHealth.browserUsageBytes)}` : ""}`
                  : "Checking…"}
              </p>
              <p className="font-num mt-0.5 text-[0.7rem] text-muted-foreground">
                {storageHealth && storageHealth.idbOrphanBlobs > 0
                  ? `${storageHealth.idbOrphanBlobs} unused blob${storageHealth.idbOrphanBlobs === 1 ? "" : "s"}`
                  : "No orphaned media"}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface-sunken/40 px-3 py-2.5 text-xs">
              <p className="text-muted-foreground">Server Services</p>
              <p className="mt-1 font-semibold text-foreground">
                {[
                  r2ServerStatus?.configured ? "Cloudflare" : null,
                  supabaseStatus?.configured ? "Supabase" : null,
                  tgServerStatus?.configured ? "Telegram" : null,
                  webPushServer?.configured ? "Push" : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Local mode only"}
              </p>
              <p className="mt-0.5 text-[0.7rem] text-muted-foreground">
                Passcode:{" "}
                {r2ServerStatus?.hasOwnerToken
                  ? ownerToken.trim()
                    ? "Configured & saved"
                    : "Required on device"
                  : "Server token unset"}
              </p>
            </div>
          </div>
        </Glass>
      </div>

      <R2CloudSyncCard hidden={!showSec("backup")} />

      <Glass
        className={cn(
          "mb-4 min-w-0 border-primary/25",
          !showSec("backup") && "hidden",
        )}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/35 bg-primary/15 text-primary">
              <Database className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold">
                Database Backup &amp; Restore
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                Export and restore records, reminders and original project
                attachments
              </p>
            </div>
          </div>
        </div>

        {backupStatus?.needsBackupNudge && !nudgeDismissed && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
              <span className="font-medium text-foreground">
                {backupStatus.lastBackupAt
                  ? `Last backup was ${backupStatus.daysSinceBackup} days ago.`
                  : "No JSON backup downloaded yet."}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={exportData}
                className="font-semibold text-primary hover:underline"
              >
                Download now
              </button>
              <button
                type="button"
                onClick={() => {
                  dismissBackupNudgeFor24h();
                  setNudgeDismissed(true);
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                Dismiss 24h
              </button>
            </div>
          </div>
        )}

        <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>
            <strong className="font-semibold text-foreground">
              IndexedDB repository + local storage.
            </strong>{" "}
            Your records persist across 16 IndexedDB stores on this device.
            Download a JSON backup before clearing browser data or moving to a
            new device.
          </p>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-3 border-y border-border/70 py-3 sm:grid-cols-4">
          <Stat label="Expenses" value={String(db.expenses.length)} />
          <Stat
            label="Income"
            value={String(
              (db.personalIncome?.length ?? 0) +
                (db.studioIncome?.length ?? 0) +
                db.payments.length,
            )}
            tone="pos"
          />
          <Stat label="Work Tasks" value={String(db.workTasks?.length ?? 0)} />
          <Stat label="Total Saved" value={String(totalRecords)} />
        </div>

        <div className="mb-3 rounded-2xl border border-border/70 bg-muted/25 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              Storage Health · Dexie Schema v
              {db.schemaVersion ?? SCHEMA_VERSION}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {storageHealth && storageHealth.idbOrphanBlobs > 0 && (
                <Btn
                  type="button"
                  onClick={handleCleanOrphans}
                  disabled={cleaningOrphans}
                  className="min-h-[30px] px-2.5 py-1 text-[0.7rem]"
                >
                  <Trash2 className="h-3 w-3 text-destructive" />
                  Clean {storageHealth.idbOrphanBlobs} Orphaned Blobs
                </Btn>
              )}
              {canUndoRestore && (
                <Btn
                  type="button"
                  onClick={handleUndoRestore}
                  className="min-h-[30px] px-2.5 py-1 text-[0.7rem]"
                >
                  <RotateCcw className="h-3 w-3 text-primary" />
                  Undo Last Restore
                </Btn>
              )}
            </div>
          </div>
          <div className="font-num mt-2 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            <span>
              Last backup:{" "}
              {backupStatus?.lastBackupAt
                ? backupStatus.lastBackupAt.slice(0, 10)
                : "Never"}
            </span>
            <span>Activity log: {(db.activityLog ?? []).length} entries</span>
            <span>
              localStorage:{" "}
              {storageHealth
                ? formatBytes(storageHealth.localStorageBytes) || "0 B"
                : "—"}
            </span>
            <span>
              IDB Attachments:{" "}
              {storageHealth
                ? `${storageHealth.idbTotalBlobs} stored (${storageHealth.idbOrphanBlobs} orphaned)`
                : "—"}
            </span>
            {storageHealth?.browserQuotaBytes && (
              <span>
                Quota:{" "}
                {formatBytes(storageHealth.browserUsageBytes ?? 0) || "0 B"} /{" "}
                {formatBytes(storageHealth.browserQuotaBytes)}
              </span>
            )}
          </div>
          {persistStatus.lastError && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-destructive">
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {persistStatus.lastError}
              </span>
              <button
                type="button"
                onClick={() => retryPersistDB()}
                className="font-semibold underline"
              >
                Retry Save
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Btn
            type="button"
            variant="gold"
            onClick={exportData}
            className="w-full justify-center"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Download Database</span>
          </Btn>
          <label className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2 text-sm font-medium text-foreground transition-all hover:bg-accent active:scale-95 sm:min-h-[38px]">
            <Upload className="h-4 w-4 shrink-0 text-primary" />
            <span>Upload Backup</span>
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importData(file);
                e.target.value = "";
              }}
            />
          </label>
          {confirmReset ? (
            <div className="flex w-full items-center gap-2">
              <Btn
                type="button"
                variant="danger"
                onClick={handleResetSampleData}
                className="flex-1 justify-center"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Confirm Reset</span>
              </Btn>
              <Btn
                type="button"
                onClick={() => setConfirmReset(false)}
                className="justify-center px-3"
              >
                Cancel
              </Btn>
            </div>
          ) : (
            <Btn
              type="button"
              variant="danger"
              onClick={() => setConfirmReset(true)}
              className="w-full justify-center"
            >
              <RotateCcw className="h-4 w-4 shrink-0" />
              <span>Reset Sample Data</span>
            </Btn>
          )}
        </div>
      </Glass>

      {supabaseStatus?.configured || supabaseSession ? (
      <Glass className={cn("mb-4 min-w-0", !showSec("backup") && "hidden")}>
        <div
          id="supabase-sync"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 scroll-mt-20"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/35 bg-primary/15 text-primary">
              {supabaseSession ? (
                <Cloud className="h-4 w-4" />
              ) : (
                <CloudOff className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold">
                Cloud Sync (Supabase) &amp; Cross-Device Sync
              </h2>
              <p className="text-xs text-muted-foreground">
                Instant offline Dexie storage with automatic background sync
                across iPhone and desktop
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[0.72rem]">
            <span
              className={cn(
                "rounded-lg border px-2 py-0.5 font-medium",
                supabaseStatus?.configured
                  ? cloudSyncState.phase === "conflict"
                    ? "border-warning/40 bg-warning/15 text-warning"
                    : "border-positive/35 bg-positive/12 text-positive"
                  : "border-border bg-secondary text-muted-foreground",
              )}
            >
              {supabaseStatus === null
                ? "Checking server…"
                : !supabaseStatus.configured
                  ? "Local-only (server env missing)"
                  : cloudSyncState.phase === "syncing"
                    ? "Syncing…"
                    : cloudSyncState.phase === "conflict"
                      ? "Sync conflict"
                      : supabaseSession
                        ? "Connected · Auto-sync on"
                        : "Supabase ready"}
            </span>
            <span className="rounded-lg border border-border bg-secondary px-2 py-0.5 font-num font-medium text-foreground">
              Queue: {pendingSyncCount} pending
            </span>
          </div>
        </div>

        {supabaseStatus && !supabaseStatus.configured && (
          <div className="mb-3 space-y-2.5 rounded-2xl border border-warning/35 bg-warning/10 p-3.5 text-xs leading-relaxed">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold text-foreground">
                    Cloud sync is paused on this host
                  </p>
                  <p className="text-muted-foreground">
                    This server does not have your Supabase project credentials
                    configured yet (
                    {!supabaseStatus.hasUrl && !supabaseStatus.hasAnonKey
                      ? "missing project URL and anon/publishable key"
                      : !supabaseStatus.hasUrl
                        ? "missing project URL"
                        : "missing anon/publishable key"}
                    ). Add{" "}
                    <code className="rounded bg-background/70 px-1 py-0.5 font-mono text-[0.7rem] text-foreground">
                      SUPABASE_URL
                    </code>{" "}
                    and{" "}
                    <code className="rounded bg-background/70 px-1 py-0.5 font-mono text-[0.7rem] text-foreground">
                      SUPABASE_ANON_KEY
                    </code>{" "}
                    in your deployment server secrets, then redeploy.
                  </p>
                </div>
              </div>
              <Btn
                type="button"
                disabled={checkingCloudServer}
                onClick={() => void handleRecheckCloudServer()}
                className="min-h-[36px] shrink-0 px-3 text-xs"
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5",
                    checkingCloudServer && "animate-spin",
                  )}
                />
                Recheck
              </Btn>
            </div>
          </div>
        )}

        {supabaseSession ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/75 bg-muted/25 p-3.5">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  Connected as{" "}
                  {supabaseSession.user.email ?? supabaseSession.user.id}
                </p>
                <p className="text-xs text-muted-foreground">
                  {cloudSyncState.lastSyncedAt
                    ? `Last synced ${new Date(cloudSyncState.lastSyncedAt).toLocaleString()}`
                    : "Auto-syncs on edits, app open, and reconnect"}{" "}
                  · Bucket: {supabaseStatus?.storageBucket ?? "rothvan-attachments"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Btn
                  type="button"
                  variant="gold"
                  disabled={cloudBusy}
                  onClick={() => void handleCloudSyncNow()}
                  className="min-h-[44px] px-3 text-xs"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${cloudBusy || cloudSyncState.phase === "syncing" ? "animate-spin" : ""}`}
                  />
                  Sync Now
                </Btn>
                <Btn
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void handleCloudPull()}
                  className="min-h-[44px] px-3 text-xs"
                >
                  <Download className="h-3.5 w-3.5 text-primary" />
                  Pull Cloud
                </Btn>
                <Btn
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void handleInspectCloud()}
                  className="min-h-[44px] px-3 text-xs"
                >
                  <Database className="h-3.5 w-3.5" />
                  Inspect
                </Btn>
                <Btn
                  type="button"
                  disabled={cloudBusy}
                  onClick={() =>
                    void signOutSupabase().then(() => {
                      setCloudSnapshotStatus(null);
                      toast.info("Signed out of Supabase cloud session");
                    })
                  }
                  className="min-h-[44px] px-3 text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </Btn>
              </div>
            </div>

            {cloudSyncState.phase === "conflict" && (
              <div className="mt-3 space-y-2.5 rounded-2xl border border-warning/45 bg-warning/10 p-3.5 text-xs">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                  <div>
                    <p className="font-semibold text-foreground">
                      Both this device and your cloud account have newer changes
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      {cloudSyncState.lastError ||
                        "Choose which copy to keep. A local undo snapshot is saved automatically before pulling."}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Btn
                    type="button"
                    variant="gold"
                    disabled={cloudBusy}
                    onClick={() => void handleForcePullCloud()}
                    className="min-h-[40px] px-3 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Use Cloud Data (Pull)
                  </Btn>
                  <Btn
                    type="button"
                    disabled={cloudBusy}
                    onClick={() => void handleForcePushCloud()}
                    className="min-h-[40px] px-3 text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Keep This Device (Push)
                  </Btn>
                </div>
              </div>
            )}

            {cloudSnapshotStatus && (
              <div className="mt-3 rounded-xl border border-border/75 bg-muted/20 p-3 text-xs">
                <p className="font-semibold text-foreground">
                  Cloud snapshot:{" "}
                  {cloudSnapshotStatus.exists ? "Found" : "Not created"}
                </p>
                {cloudSnapshotStatus.exists ? (
                  <>
                    <p className="mt-1 text-muted-foreground">
                      Schema v{cloudSnapshotStatus.schemaVersion ?? "unknown"} ·
                      Updated{" "}
                      {cloudSnapshotStatus.updatedAt
                        ? new Date(
                            cloudSnapshotStatus.updatedAt,
                          ).toLocaleString()
                        : "time unavailable"}
                    </p>
                    {cloudSnapshotStatus.counts && (
                      <p className="mt-1 text-muted-foreground">
                        Clients {cloudSnapshotStatus.counts["clients"] ?? 0} ·
                        Projects {cloudSnapshotStatus.counts["projects"] ?? 0} ·
                        Invoices {cloudSnapshotStatus.counts["invoices"] ?? 0} ·
                        Payments {cloudSnapshotStatus.counts["payments"] ?? 0} ·
                        Expenses {cloudSnapshotStatus.counts["expenses"] ?? 0}
                      </p>
                    )}
                    <p className="mt-1 text-muted-foreground">
                      Read-only check — no ledger records were downloaded or
                      changed.
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-muted-foreground">
                    No snapshot exists for this signed-in account. Tap Sync Now
                    to upload this device&apos;s ledger.
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-3 rounded-2xl border border-border/75 bg-muted/25 p-3.5">
            <div>
              <p className="text-sm font-semibold text-foreground">
                Use saved RothVan cloud session
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                RothVan checks this device for its securely saved session
                automatically and syncs changes across desktop and iPhone. If
                the session is not available on this device, sign in once below.
              </p>
            </div>
            <Btn
              type="button"
              disabled={cloudBusy || supabaseStatus?.configured === false}
              onClick={() => void handleRestoreCloudSession()}
              className="min-h-[44px] w-full justify-center text-xs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${cloudBusy ? "animate-spin" : ""}`}
              />
              Restore saved cloud session &amp; sync
            </Btn>
            <details
              open={supabaseStatus?.configured !== false}
              className="rounded-xl border border-border/70 p-3"
            >
              <summary className="cursor-pointer text-xs font-semibold text-foreground">
                Connect this device with email &amp; password
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <F label="Cloud account email">
                  <input
                    type="email"
                    autoComplete="email"
                    className="field"
                    placeholder="owner@rothvan.studio"
                    value={cloudEmail}
                    onChange={(e) => setCloudEmail(e.target.value)}
                  />
                </F>
                <F label="Password (6+ chars)">
                  <input
                    type="password"
                    autoComplete="current-password"
                    className="field"
                    placeholder="••••••••"
                    value={cloudPassword}
                    onChange={(e) => setCloudPassword(e.target.value)}
                  />
                </F>
                <div className="flex items-end gap-2">
                  <Btn
                    type="button"
                    variant="gold"
                    disabled={cloudBusy || supabaseStatus?.configured === false}
                    onClick={() => void handleCloudAuth("signIn")}
                    className="min-h-[44px] flex-1 justify-center text-xs"
                  >
                    Sign In
                  </Btn>
                  <Btn
                    type="button"
                    disabled={cloudBusy || supabaseStatus?.configured === false}
                    onClick={() => void handleCloudAuth("signUp")}
                    className="min-h-[44px] flex-1 justify-center text-xs"
                  >
                    Create Account
                  </Btn>
                </div>
              </div>
            </details>
          </div>
        )}
      </Glass>
      ) : (
        <details
          id="supabase-sync"
          className={cn(
            "mb-4 rounded-2xl border border-border/70 bg-card/50 px-4 py-3 text-xs scroll-mt-20",
            !showSec("backup") && "hidden",
          )}
        >
          <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
            Legacy Supabase Cloud Sync (optional — Cloudflare Auto-Sync above is primary)
          </summary>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-muted-foreground">
            <p>
              {supabaseStatus === null
                ? "Checking optional Supabase status…"
                : "Supabase credentials (SUPABASE_URL / SUPABASE_ANON_KEY) are not configured on this Cloudflare host."}
            </p>
            <Btn
              type="button"
              disabled={checkingCloudServer}
              onClick={() => void handleRecheckCloudServer()}
              className="min-h-[34px] shrink-0 px-3 text-xs"
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  checkingCloudServer && "animate-spin",
                )}
              />
              Recheck
            </Btn>
          </div>
        </details>
      )}

      <Glass className={cn("mb-4 min-w-0", !showSec("alerts") && "hidden")}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 scroll-mt-20">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/35 bg-primary/15 text-primary">
              <Bell className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold">
                Notifications &amp; Reminders
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                In-app pop-ups, Web Push alerts, and optional Telegram bot
                reminders
              </p>
            </div>
          </div>
          <span className="rounded-xl border border-border bg-secondary px-2.5 py-1 text-[0.7rem] font-medium text-muted-foreground">
            Web Push:{" "}
            <strong className="text-foreground">
              {webNotifSupport.permission}
            </strong>
          </span>
        </div>

        {(isIOS || !isInstalled) && (
          <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-primary/25 bg-primary/8 p-3 text-xs leading-relaxed text-foreground">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p>
              <strong>iPhone push hint:</strong> Push notifications on iPhone
              (iOS 16.4+) only work after tapping{" "}
              <strong>Share → Add to Home Screen</strong> and opening the
              installed app. In-app pop-ups and Telegram reminders always work.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-2.5 rounded-2xl border border-border/75 bg-muted/25 p-3.5">
            <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  In-app due pop-ups
                </p>
                <p className="text-xs text-muted-foreground">
                  Always alert inside the app for due invoices, milestones &amp;
                  car ODO
                </p>
              </div>
              <input
                type="checkbox"
                checked={notif.inAppPopups !== false}
                onChange={(e) => updateNotif({ inAppPopups: e.target.checked })}
                className="h-5 w-5 accent-primary"
              />
            </label>

            <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 border-t border-border/60 pt-2.5">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Web Push / OS alerts
                </p>
                <p className="text-xs text-muted-foreground">
                  Send native notifications when granted
                </p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(notif.webPushEnabled)}
                onChange={(e) =>
                  updateNotif({ webPushEnabled: e.target.checked })
                }
                className="h-5 w-5 accent-primary"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2 text-[0.72rem]">
              <span
                className={
                  webPushServer?.configured
                    ? "rounded-lg border border-positive/35 bg-positive/12 px-2 py-0.5 font-medium text-positive"
                    : "rounded-lg border border-border bg-secondary px-2 py-0.5 font-medium text-muted-foreground"
                }
              >
                {webPushServer === null
                  ? "Checking Web Push server…"
                  : webPushServer.configured
                    ? notif.webPushSubscribedEndpoint
                      ? "VAPID Web Push subscribed"
                      : "VAPID Web Push configured"
                    : "Local browser SW alerts"}
              </span>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Btn
                type="button"
                onClick={() => void handleEnableWebPush()}
                className="min-h-[44px] px-3.5 text-xs"
              >
                <Bell className="h-3.5 w-3.5 text-primary" />
                {webNotifSupport.permission === "granted"
                  ? "Send test browser pop-up"
                  : "Enable browser alerts"}
              </Btn>
              <Btn
                type="button"
                variant="gold"
                disabled={briefSending !== null}
                onClick={() => void handleSendDailyBrief("push")}
                className="min-h-[44px] px-3.5 text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                {briefSending === "push" ? "Sending…" : "Send Daily Brief"}
              </Btn>
            </div>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-border/75 bg-muted/25 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Telegram bot reminders
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Bot token stays strictly server-side
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(notif.telegramEnabled)}
                  onChange={(e) =>
                    updateNotif({ telegramEnabled: e.target.checked })
                  }
                  className="h-5 w-5 accent-primary"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[0.72rem]">
              <span
                className={
                  tgServerStatus?.configured
                    ? "rounded-lg border border-positive/35 bg-positive/12 px-2 py-0.5 font-medium text-positive"
                    : "rounded-lg border border-warning/35 bg-warning/12 px-2 py-0.5 font-medium text-warning"
                }
              >
                {tgServerStatus === null
                  ? "Checking server config…"
                  : tgServerStatus.configured
                    ? "Server TELEGRAM_BOT_TOKEN configured"
                    : "Server TELEGRAM_BOT_TOKEN not set"}
              </span>
            </div>

            <F label="Owner access token (this device only)">
              <input
                className="field"
                type="password"
                autoComplete="off"
                placeholder="Same value as OWNER_API_TOKEN on your server"
                value={ownerToken}
                onChange={(e) => {
                  setOwnerTokenDraft(e.target.value);
                  setOwnerToken(e.target.value);
                }}
              />
            </F>

            <F label="Telegram Chat ID (non-secret)">
              <input
                className="field"
                placeholder={
                  tgServerStatus?.hasDefaultChatId
                    ? "Ignored: server TELEGRAM_CHAT_ID is pinned"
                    : "e.g. 123456789"
                }
                value={notif.telegramChatId ?? ""}
                onChange={(e) =>
                  updateNotif({ telegramChatId: e.target.value })
                }
              />
            </F>

            <div className="flex flex-wrap gap-2">
              <Btn
                type="button"
                disabled={tgSending}
                onClick={() => void handleSendTelegramTest(false)}
                className="min-h-[44px] px-3 text-xs"
              >
                <Send className="h-3.5 w-3.5 text-primary" />
                {tgSending ? "Sending…" : "Send test alert"}
              </Btn>
              <Btn
                type="button"
                disabled={tgSending}
                onClick={() => void handleSendTelegramTest(true)}
                className="min-h-[44px] px-3 text-xs"
              >
                <Bell className="h-3.5 w-3.5 text-primary" />
                Send due summary
              </Btn>
              <Btn
                type="button"
                variant="gold"
                disabled={briefSending !== null}
                onClick={() => void handleSendDailyBrief("telegram")}
                className="min-h-[44px] px-3 text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                {briefSending === "telegram" ? "Sending…" : "Send Daily Brief"}
              </Btn>
            </div>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-border/75 bg-muted/25 p-3.5 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Automatic Daily Brief schedule
                </p>
                <p className="text-xs text-muted-foreground">
                  Dispatches once per day after your chosen time when the app is
                  opened
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                <span>After</span>
                <input
                  type="time"
                  className="field font-num w-auto px-2.5 py-1.5 text-xs"
                  value={notif.dailyBriefTime ?? "08:00"}
                  onChange={(e) =>
                    updateNotif({ dailyBriefTime: e.target.value || "08:00" })
                  }
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 border-t border-border/60 pt-2.5 sm:grid-cols-2">
              <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/40 px-3 py-2">
                <span className="text-xs font-semibold text-foreground">
                  Auto-send Daily Brief via Web Push
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(notif.dailyBriefWebPush)}
                  onChange={(e) =>
                    updateNotif({ dailyBriefWebPush: e.target.checked })
                  }
                  className="h-5 w-5 accent-primary"
                />
              </label>

              <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/40 px-3 py-2">
                <span className="text-xs font-semibold text-foreground">
                  Auto-send Daily Brief via Telegram
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(notif.dailyBriefTelegram)}
                  onChange={(e) =>
                    updateNotif({ dailyBriefTelegram: e.target.checked })
                  }
                  className="h-5 w-5 accent-primary"
                />
              </label>
            </div>
          </div>
        </div>
      </Glass>

      <Glass
        className={cn(
          "mb-4 min-w-0",
          !showSec("business") && "hidden",
        )}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-primary/25 bg-blue-tint text-primary">
              {resolvedTheme === "light" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold">
                Appearance &amp; Display
              </h2>
              <p className="text-xs text-muted-foreground">
                Theme, reading scale, and balance privacy for this device
              </p>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5 rounded-xl border border-border/75 bg-muted/25 p-3">
            <p className="label-mono">Color Theme</p>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setTheme("light")}
                aria-pressed={theme === "light"}
                className={cn(
                  "ios-tap inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors",
                  theme === "light"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <Sun className="h-3.5 w-3.5 shrink-0" />
                Light
              </button>
              <button
                type="button"
                onClick={() => setTheme("dark")}
                aria-pressed={theme === "dark"}
                className={cn(
                  "ios-tap inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors",
                  theme === "dark"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <Moon className="h-3.5 w-3.5 shrink-0" />
                Dark
              </button>
              <button
                type="button"
                onClick={() => setTheme("system")}
                aria-pressed={theme === "system"}
                className={cn(
                  "ios-tap inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors",
                  theme === "system"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <Monitor className="h-3.5 w-3.5 shrink-0" />
                Auto
              </button>
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-border/75 bg-muted/25 p-3">
            <p className="label-mono flex items-center gap-1">
              <Type className="h-3 w-3" />
              Text Size
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {([75, 100, 150] as TextScale[]).map((scale) => (
                <button
                  key={scale}
                  type="button"
                  onClick={() => setTextScale(scale)}
                  aria-pressed={textScale === scale}
                  className={cn(
                    "ios-tap font-num inline-flex min-h-[44px] items-center justify-center rounded-lg border px-2 text-xs font-semibold transition-colors",
                    textScale === scale
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {scale}%
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-border/75 bg-muted/25 p-3">
            <p className="label-mono">Balance Privacy</p>
            <button
              type="button"
              onClick={() => setPrivacyHidden(!privacyHidden)}
              aria-pressed={privacyHidden}
              className={cn(
                "ios-tap inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors",
                privacyHidden
                  ? "border-primary/40 bg-blue-tint text-primary"
                  : "border-border bg-card text-foreground hover:bg-surface-2",
              )}
            >
              {privacyHidden ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  Balances Hidden
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Balances Visible
                </>
              )}
            </button>
          </div>
        </div>
      </Glass>

      <div
        className={cn(
          "grid grid-cols-1 gap-4 lg:grid-cols-2",
          !showSec("business") && "hidden",
        )}
      >
        <Glass className="min-w-0">
          <h2 className="mb-4 font-display text-lg font-bold">Business</h2>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {txt("businessName", "Business name")}
            {txt("ownerName", "Your first name")}
            {txt("phones", "Phone numbers", true)}
            {txt("email", "Email")}
            {txt("website", "Website")}
            {txt("address", "Address", true)}
            {img("logo", "Logo")}
          </div>
        </Glass>
        <Glass delay={60} className="min-w-0">
          <h2 className="mb-4 font-display text-lg font-bold">
            Payment &amp; signature
          </h2>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {txt("abaName", "ABA account name")}
            {txt("abaNumber", "ABA account number")}
            <F label="Due after (days)">
              <input
                className="field"
                type="number"
                min={0}
                value={s.dueDays}
                onChange={(e) =>
                  set("dueDays", Math.max(0, Number(e.target.value) || 0))
                }
              />
            </F>
            <F label="KHR per USD (new transactions)">
              <input
                className="field"
                type="number"
                min={1}
                value={rateDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setRateDraft(val);
                  const n = Number(val);
                  if (Number.isFinite(n) && n > 0) {
                    set("khrRate", n);
                  }
                }}
                onBlur={() => {
                  const clean = safeKhrRate(Number(rateDraft));
                  setRateDraft(String(clean));
                  if (clean !== s.khrRate) set("khrRate", clean);
                }}
              />
            </F>
            <F
              label="Planning reserve estimate (% — optional)"
              className="sm:col-span-2"
            >
              <input
                className="field"
                type="number"
                min={0}
                max={50}
                step="0.5"
                value={s.planningReservePct ?? 0}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  const clamped = Number.isFinite(n)
                    ? Math.max(0, Math.min(50, n))
                    : 0;
                  set("planningReservePct", clamped);
                }}
              />
              <p className="mt-1 text-[0.7rem] text-muted-foreground">
                0% = disabled. Internal planning cash-flow reserve guide only;
                not a tax calculation or tax liability.
              </p>
            </F>
            {txt("signatoryName", "Signatory name")}
            {txt("signatoryTitle", "Signatory title")}
            <F label="Bakong KHQR Account ID" className="sm:col-span-2">
              <input
                className="field"
                placeholder="e.g. rothvan@acleda or vannaroth@wing"
                value={s.bakongAccountId ?? ""}
                onChange={(e) => set("bakongAccountId", e.target.value)}
              />
              <p className="mt-1 text-[0.7rem] text-muted-foreground">
                Generates official EMVCo dynamic KHQR codes with invoice amount
                &amp; bill number on every invoice.
              </p>
            </F>
            {txt("bakongMerchantName", "KHQR merchant name")}
            {txt("bakongCity", "KHQR city")}
            {img("khqr", "KHQR fallback image")}
            {img("signature", "Signature")}
            {s.bakongAccountId?.trim() && (
              <div className="sm:col-span-2 flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 p-3">
                <div className="min-w-0">
                  <p className="label-mono">Live KHQR preview</p>
                  <p className="text-xs font-medium text-foreground">
                    {s.bakongAccountId}
                  </p>
                  <p className="text-[0.7rem] text-muted-foreground">
                    {s.bakongMerchantName || s.abaName || s.businessName} ·{" "}
                    {s.bakongCity || "Phnom Penh"}
                  </p>
                </div>
                <KHQRCard
                  compact
                  bakongAccountId={s.bakongAccountId}
                  merchantName={
                    s.bakongMerchantName || s.abaName || s.businessName
                  }
                  merchantCity={s.bakongCity || "Phnom Penh"}
                  currency="USD"
                  fallbackImage={s.khqr}
                />
              </div>
            )}
          </div>
        </Glass>
      </div>
      <Glass
        delay={120}
        className={cn("mt-4", !showSec("business") && "hidden")}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-bold">
              Services &amp; rates
            </h2>
            <span className="font-num text-xs text-muted-foreground">
              · {db.services.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Btn
              type="button"
              onClick={() => {
                if (!showServicesPanel) {
                  setShowServicesPanel(true);
                  setShowAllServices(false);
                } else if (!showAllServices && db.services.length > 3) {
                  setShowAllServices(true);
                } else {
                  setShowServicesPanel(false);
                  setShowAllServices(false);
                }
              }}
              aria-label={
                !showServicesPanel
                  ? "Show services"
                  : showAllServices
                    ? "Hide services"
                    : "Show all services"
              }
              title={
                !showServicesPanel
                  ? "Show services"
                  : showAllServices
                    ? "Hide services"
                    : `Show all ${db.services.length} services`
              }
              className="px-3 text-xs"
            >
              {showServicesPanel ? (
                <Eye className="h-3.5 w-3.5 text-primary" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
              <span>
                {!showServicesPanel
                  ? "Show"
                  : showAllServices
                    ? "Hide"
                    : `Show all (${db.services.length})`}
              </span>
            </Btn>
            <Btn
              onClick={() =>
                setSvc({
                  id: uid(),
                  code: nextCode(
                    "SV-",
                    db.services.map((x) => x.code),
                  ),
                  pillar: PILLARS[0]!,
                  name: "",
                  unit: "Fixed fee",
                  rate: 0,
                  scope: "",
                  timeline: "",
                  overage: 0,
                })
              }
            >
              <Plus className="h-4 w-4" />
              Add
            </Btn>
          </div>
        </div>
        {showServicesPanel && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(showAllServices ? db.services : db.services.slice(0, 3)).map(
                (x) => (
                  <button
                    key={x.id}
                    onClick={() => setSvc(x)}
                    className="rounded-2xl border border-border bg-muted/40 p-4 text-left transition-colors hover:border-primary/45 hover:bg-muted"
                  >
                    <p className="label-mono">{x.pillar}</p>
                    <p className="font-medium">{x.name}</p>
                    <p className="font-num text-sm text-primary">
                      {money(x.rate)}{" "}
                      <span className="text-xs text-muted-foreground">
                        {x.unit.toLowerCase()}
                      </span>
                    </p>
                  </button>
                ),
              )}
            </div>
            {db.services.length > 3 && !showAllServices && (
              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowAllServices(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Show all {db.services.length} services
                </button>
              </div>
            )}
          </>
        )}
      </Glass>
      <div
        className={cn(
          "mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2",
          !showSec("terms") && "hidden",
        )}
      >
        <Glass delay={180} className="min-w-0">
          <h2 className="mb-3 font-display text-lg font-bold">Design terms</h2>
          <div className="space-y-3">
            {s.designTerms.map((t, i) => (
              <div key={i} className="space-y-1.5">
                <input
                  className="field font-medium"
                  value={t.label}
                  onChange={(e) =>
                    set(
                      "designTerms",
                      s.designTerms.map((x, j) =>
                        j === i ? { ...x, label: e.target.value } : x,
                      ),
                    )
                  }
                />
                <textarea
                  className="field min-h-16"
                  value={t.text}
                  onChange={(e) =>
                    set(
                      "designTerms",
                      s.designTerms.map((x, j) =>
                        j === i ? { ...x, text: e.target.value } : x,
                      ),
                    )
                  }
                />
              </div>
            ))}
          </div>
        </Glass>
        <Glass delay={240} className="min-w-0">
          <h2 className="mb-3 font-display text-lg font-bold">
            Payment terms & message
          </h2>
          <F label="Payment terms (one per line)">
            <textarea
              className="field min-h-24"
              value={s.paymentTerms.join("\n")}
              onChange={(e) => set("paymentTerms", e.target.value.split("\n"))}
            />
          </F>
          <F label="Thank-you note" className="mt-3">
            <textarea
              className="field min-h-20"
              value={s.thankYou}
              onChange={(e) => set("thankYou", e.target.value)}
            />
          </F>
        </Glass>
      </div>
      <EditModal
        item={svc}
        fields={sfields}
        title={svc?.code ?? ""}
        onClose={() => setSvc(null)}
        onSave={(v) =>
          setDB((d) => ({ ...d, services: upsert(d.services, v) }))
        }
        onDelete={
          db.services.some((x) => x.id === svc?.id)
            ? (v) => {
                const blocker = serviceDeleteBlocker(db, v.id);
                if (blocker) {
                  toast.error(blocker);
                  return false;
                }
                const removed = db.services.find((x) => x.id === v.id) ?? v;
                setDB((d) => ({
                  ...d,
                  services: d.services.filter((x) => x.id !== removed.id),
                }));
                showUndoToast(
                  `Deleted service "${removed.name || removed.code || "service"}"`,
                  () =>
                    setDB((d) => ({
                      ...d,
                      services: upsert(d.services, removed),
                    })),
                );
                return true;
              }
            : undefined
        }
      />
    </>
  );
}
