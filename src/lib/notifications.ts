import { buildDailyBrief } from "@/ai/brief-and-suggestions";
import { buildSpecialDaysForYears } from "@/lib/kh-holidays";
import {
  formatOdoKm,
  getCarOdoStatus,
  getDueCalendarEvents,
  getDueReminders,
} from "@/lib/reminders";
import {
  invoiceView,
  isInvoice,
  money,
  shortDate,
  today,
  type DB,
} from "@/lib/store";
import { ownerHeaders } from "./api-auth";

export interface NotificationAlertItem {
  id: string;
  kind: "reminder" | "event" | "invoice" | "odo";
  title: string;
  detail: string;
  severity: "info" | "warning" | "urgent";
  route: "/calendar" | "/invoices" | "/work" | "/projects";
  routeParams?: { id: string } | undefined;
}

export interface DailyBriefDispatchPayload {
  title: string;
  message: string;
  pushBody: string;
  severity: "info" | "warning" | "urgent";
  items: { label: string; detail?: string | undefined }[];
}

const SEEN_KEY = "rv-notifications-seen-v1";
const PUSH_SUB_STORAGE_KEY = "rv-web-push-sub-v1";

function formatTimingLabel(daysUntil: number, dateIso: string): string {
  if (daysUntil < 0) {
    return `${Math.abs(daysUntil)}d overdue (${shortDate(dateIso)})`;
  }
  if (daysUntil === 0) return "Due today";
  if (daysUntil === 1) return "Tomorrow";
  return `In ${daysUntil} days (${shortDate(dateIso)})`;
}

export function collectDueNotificationAlerts(
  db: DB,
  refDate: string = today(),
): NotificationAlertItem[] {
  const alerts: NotificationAlertItem[] = [];

  for (const hit of getDueReminders(db.reminders ?? [], refDate)) {
    const odo = getCarOdoStatus(hit.reminder);
    if (hit.reminder.category === "car-odo" && odo) {
      alerts.push({
        id: `odo:${hit.reminder.id}:${hit.occurrenceDate}`,
        kind: "odo",
        title: hit.reminder.title,
        detail: `${odo.label}${hit.reminder.odoKm ? ` · Target ${formatOdoKm(hit.reminder.odoKm)}` : ""}`,
        severity: odo.isDueByKm || hit.daysUntil < 0 ? "urgent" : "warning",
        route: "/calendar",
      });
    } else {
      alerts.push({
        id: `rem:${hit.reminder.id}:${hit.occurrenceDate}`,
        kind: "reminder",
        title: hit.reminder.title,
        detail: formatTimingLabel(hit.daysUntil, hit.occurrenceDate),
        severity:
          hit.daysUntil < 0
            ? "urgent"
            : hit.daysUntil === 0
              ? "warning"
              : "info",
        route: "/calendar",
      });
    }
  }

  for (const hit of getDueCalendarEvents(db.events ?? [], refDate)) {
    alerts.push({
      id: `evt:${hit.event.id}:${hit.occurrenceDate}`,
      kind: "event",
      title: hit.event.title,
      detail:
        hit.daysUntil < 0
          ? `${Math.abs(hit.daysUntil)}d overdue (${shortDate(hit.occurrenceDate)})`
          : hit.daysUntil === 0
            ? "Scheduled today"
            : `In ${hit.daysUntil}d (${shortDate(hit.occurrenceDate)})`,
      severity:
        hit.daysUntil < 0 ? "urgent" : hit.daysUntil === 0 ? "warning" : "info",
      route: "/calendar",
    });
  }

  for (const inv of db.invoices) {
    if (!isInvoice(inv) || !inv.sent) continue;
    const view = invoiceView(inv, db);
    if (view.balance <= 0.01) continue;
    const isOverdue =
      view.status === "Overdue" || (Boolean(inv.due) && inv.due < refDate);
    if (isOverdue || inv.due === refDate) {
      const clientName =
        db.clients.find((c) => c.id === inv.clientId)?.name || "Client";
      alerts.push({
        id: `inv:${inv.id}:${refDate}`,
        kind: "invoice",
        title: `${inv.no} · ${clientName}`,
        detail: `${isOverdue ? "Overdue" : "Due today"} · ${money(view.balance, inv.currency)}`,
        severity: isOverdue ? "urgent" : "warning",
        route: "/invoices",
        routeParams: { id: inv.id },
      });
    }
  }

  return alerts;
}

export function buildDailyBriefAlertPayload(
  db: DB,
  refDate: string = today(),
): DailyBriefDispatchPayload {
  const brief = buildDailyBrief(db, refDate);
  const alerts = collectDueNotificationAlerts(db, refDate);
  const year = Number(refDate.slice(0, 4)) || new Date().getFullYear();
  const todaySpecials = buildSpecialDaysForYears(
    [year],
    { khHolidays: true, thngaiSel: true, popular: true },
    db.settings?.holidayOverrides,
  ).filter((sp) => sp.date === refDate);

  const items: { label: string; detail?: string | undefined }[] = [];

  for (const sp of todaySpecials.slice(0, 2)) {
    items.push({
      label: sp.khTitle ? `${sp.khTitle} · ${sp.title}` : sp.title,
      detail:
        sp.kind === "kh-public"
          ? "Cambodia Public Holiday"
          : sp.kind === "sel"
            ? "Thngai Sel"
            : "Special Day",
    });
  }

  for (const p of brief.priorities) {
    items.push({ label: p.label, detail: p.detail });
  }

  for (const al of alerts.slice(0, 4)) {
    if (!items.some((i) => i.label.includes(al.title))) {
      items.push({ label: al.title, detail: al.detail });
    }
  }

  const hasCritical =
    brief.priorities.some((p) => p.severity === "critical") ||
    alerts.some((a) => a.severity === "urgent");
  const hasWarn =
    brief.priorities.some((p) => p.severity === "warn") ||
    alerts.some((a) => a.severity === "warning");

  const severity: "info" | "warning" | "urgent" = hasCritical
    ? "urgent"
    : hasWarn
      ? "warning"
      : "info";

  const pushSummaryLine =
    items.length > 0
      ? items
          .slice(0, 3)
          .map((i) => (i.detail ? `${i.label} (${i.detail})` : i.label))
          .join(" · ")
      : brief.headline;

  return {
    title: `RothVan Daily Brief · ${shortDate(refDate)}`,
    message: brief.headline,
    pushBody: pushSummaryLine.slice(0, 560),
    severity,
    items: items.slice(0, 10),
  };
}

export function getWebNotificationSupport(): {
  supported: boolean;
  pushManagerSupported: boolean;
  permission: NotificationPermission | "unsupported";
} {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      supported: false,
      pushManagerSupported: false,
      permission: "unsupported",
    };
  }
  const pushManagerSupported =
    "serviceWorker" in navigator && "PushManager" in window;
  return {
    supported: true,
    pushManagerSupported,
    permission: Notification.permission,
  };
}

export async function requestWebNotificationPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission === "granted") return "granted";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function fetchWebPushServerStatus(): Promise<{
  configured: boolean;
  vapidPublicKey: string | null;
}> {
  try {
    const res = await fetch("/api/web-push");
    if (!res.ok) return { configured: false, vapidPublicKey: null };
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      vapidPublicKey?: string | null;
    };
    return {
      configured: Boolean(data.configured),
      vapidPublicKey:
        typeof data.vapidPublicKey === "string" ? data.vapidPublicKey : null,
    };
  } catch {
    return { configured: false, vapidPublicKey: null };
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buf = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buf);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function readStoredPushSubscription(): {
  endpoint: string;
  keys: { p256dh: string; auth: string };
} | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PUSH_SUB_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
    if (
      typeof parsed?.endpoint === "string" &&
      typeof parsed?.keys?.p256dh === "string" &&
      typeof parsed?.keys?.auth === "string"
    ) {
      return {
        endpoint: parsed.endpoint,
        keys: { p256dh: parsed.keys.p256dh, auth: parsed.keys.auth },
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function subscribeToWebPush(): Promise<{
  ok: boolean;
  mode: "vapid" | "local-sw";
  endpoint?: string;
  error?: string;
}> {
  const perm = await requestWebNotificationPermission();
  if (perm !== "granted") {
    return {
      ok: false,
      mode: "local-sw",
      error: "Notification permission was not granted.",
    };
  }

  const server = await fetchWebPushServerStatus();
  if (
    !server.configured ||
    !server.vapidPublicKey ||
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return { ok: true, mode: "local-sw" };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(server.vapidPublicKey),
      });
    }
    const json = sub.toJSON() as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
    };
    if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
      window.localStorage.setItem(
        PUSH_SUB_STORAGE_KEY,
        JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      );
      return { ok: true, mode: "vapid", endpoint: json.endpoint };
    }
    return { ok: true, mode: "local-sw" };
  } catch (err) {
    return {
      ok: true,
      mode: "local-sw",
      error:
        err instanceof Error
          ? err.message
          : "Using local browser notifications.",
    };
  }
}

export async function dispatchBrowserNotification(
  title: string,
  body: string,
  url = "/calendar",
  tag?: string,
): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return false;
  }
  if (Notification.permission !== "granted") return false;

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, {
          body,
          icon: "/pwa-192x192.png",
          badge: "/pwa-192x192.png",
          tag: tag || `rothvan-${title.slice(0, 32)}`,
          data: { url },
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: "/pwa-192x192.png",
    });
    return true;
  } catch {
    return false;
  }
}

export async function sendWebPushOrLocalNotification(params: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  action?: "send" | "daily-brief" | "test";
}): Promise<{ ok: boolean; channel: "vapid" | "local-sw"; error?: string }> {
  const sub = readStoredPushSubscription();
  if (sub) {
    try {
      const res = await fetch("/api/web-push", {
        method: "POST",
        headers: ownerHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({
          action: params.action || "send",
          subscription: sub,
          title: params.title,
          body: params.body,
          url: params.url || "/calendar",
          tag: params.tag || "rothvan-ledger-push",
        }),
      });
      if (res.ok) {
        return { ok: true, channel: "vapid" };
      }
      if (res.status === 410 && typeof window !== "undefined") {
        window.localStorage.removeItem(PUSH_SUB_STORAGE_KEY);
      }
    } catch {
      /* fallback cleanly to local SW notification */
    }
  }

  const localOk = await dispatchBrowserNotification(
    params.title,
    params.body,
    params.url || "/calendar",
    params.tag,
  );
  return localOk
    ? { ok: true, channel: "local-sw" }
    : {
        ok: false,
        channel: "local-sw",
        error: "Enable browser notifications first.",
      };
}

export async function sendDailyBriefWebPush(
  db: DB,
  refDate: string = today(),
): Promise<{ ok: boolean; channel: "vapid" | "local-sw"; error?: string }> {
  const payload = buildDailyBriefAlertPayload(db, refDate);
  return sendWebPushOrLocalNotification({
    action: "daily-brief",
    title: payload.title,
    body: payload.pushBody,
    url: "/",
    tag: `rothvan-daily-brief-${refDate}`,
  });
}

export async function sendTelegramAlert(payload: {
  title: string;
  message: string;
  chatId?: string | undefined;
  severity?: "info" | "warning" | "urgent" | undefined;
  items?: { label: string; detail?: string | undefined }[] | undefined;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/telegram-notify", {
      method: "POST",
      headers: ownerHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({
        title: payload.title,
        message: payload.message,
        ...(payload.chatId?.trim() ? { chatId: payload.chatId.trim() } : {}),
        ...(payload.severity ? { severity: payload.severity } : {}),
        ...(payload.items ? { items: payload.items } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || "Could not send Telegram alert.",
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error reaching /api/telegram-notify." };
  }
}

export async function sendDailyBriefTelegram(
  db: DB,
  refDate: string = today(),
): Promise<{ ok: boolean; error?: string }> {
  const payload = buildDailyBriefAlertPayload(db, refDate);
  return sendTelegramAlert({
    title: payload.title,
    message: payload.message,
    chatId: db.settings.notifications?.telegramChatId,
    severity: payload.severity,
    items: payload.items,
  });
}

export async function fetchTelegramServerStatus(): Promise<{
  configured: boolean;
  hasDefaultChatId: boolean;
}> {
  try {
    const res = await fetch("/api/telegram-notify");
    if (!res.ok) return { configured: false, hasDefaultChatId: false };
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      hasDefaultChatId?: boolean;
    };
    return {
      configured: Boolean(data.configured),
      hasDefaultChatId: Boolean(data.hasDefaultChatId),
    };
  } catch {
    return { configured: false, hasDefaultChatId: false };
  }
}

export function readSeenAlertsForDate(dateIso: string): Set<string> {
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") {
    return new Set();
  }
  try {
    const raw = sessionStorage.getItem(SEEN_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as { date?: string; ids?: string[] };
    if (parsed.date !== dateIso || !Array.isArray(parsed.ids)) return new Set();
    return new Set(parsed.ids);
  } catch {
    return new Set();
  }
}

export function markAlertsSeenForDate(
  dateIso: string,
  ids: Iterable<string>,
): void {
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") {
    return;
  }
  try {
    const existing = readSeenAlertsForDate(dateIso);
    for (const id of ids) existing.add(id);
    sessionStorage.setItem(
      SEEN_KEY,
      JSON.stringify({ date: dateIso, ids: Array.from(existing) }),
    );
  } catch {
    /* ignore storage quota errors */
  }
}
