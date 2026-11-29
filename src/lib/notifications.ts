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

export interface NotificationAlertItem {
  id: string;
  kind: "reminder" | "event" | "invoice" | "odo";
  title: string;
  detail: string;
  severity: "info" | "warning" | "urgent";
  route: "/calendar" | "/invoices" | "/work" | "/projects";
  routeParams?: { id: string } | undefined;
}

const SEEN_KEY = "rv-notifications-seen-v1";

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
        severity: odo.isDueByKm ? "urgent" : "warning",
        route: "/calendar",
      });
    } else {
      alerts.push({
        id: `rem:${hit.reminder.id}:${hit.occurrenceDate}`,
        kind: "reminder",
        title: hit.reminder.title,
        detail:
          hit.daysUntil === 0
            ? "Due today"
            : hit.daysUntil === 1
              ? "Tomorrow"
              : `In ${hit.daysUntil} days (${shortDate(hit.occurrenceDate)})`,
        severity: hit.daysUntil === 0 ? "warning" : "info",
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
        hit.daysUntil === 0
          ? "Scheduled today"
          : `In ${hit.daysUntil}d (${shortDate(hit.occurrenceDate)})`,
      severity: hit.daysUntil === 0 ? "warning" : "info",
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

export function getWebNotificationSupport(): {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
} {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { supported: false, permission: "unsupported" };
  }
  return { supported: true, permission: Notification.permission };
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

export async function dispatchBrowserNotification(
  title: string,
  body: string,
  url = "/calendar",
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
          tag: `rothvan-${title.slice(0, 32)}`,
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
      headers: { "content-type": "application/json" },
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
