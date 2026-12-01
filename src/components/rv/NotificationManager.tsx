import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  collectDueNotificationAlerts,
  markAlertsSeenForDate,
  readSeenAlertsForDate,
  sendDailyBriefTelegram,
  sendDailyBriefWebPush,
  sendWebPushOrLocalNotification,
} from "@/lib/notifications";
import { setDB, today, useDB } from "@/lib/store";

const DAILY_BRIEF_LOCAL_KEY = "rv-daily-brief-dispatched-v1";

function getDispatchedBriefDate(kind: "push" | "tg"): string {
  if (typeof window === "undefined") return "";
  try {
    return (
      window.localStorage.getItem(`${DAILY_BRIEF_LOCAL_KEY}:${kind}`) ?? ""
    );
  } catch {
    return "";
  }
}

function setDispatchedBriefDate(kind: "push" | "tg", dateIso: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${DAILY_BRIEF_LOCAL_KEY}:${kind}`, dateIso);
  } catch {
    /* ignore quota errors */
  }
}

/**
 * Quiet background notification coordinator:
 * - Surfaces deduplicated in-app N-days-before & overdue pop-ups once per day/session
 * - Sends Web Push / SW alerts when granted & enabled
 * - Dispatches once-daily brief via Web Push and/or Telegram when opted in
 */
export function NotificationManager() {
  const db = useDB((d) => d);
  const navigate = useNavigate();
  const dispatchedWebPushRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const prefs = db.settings.notifications;
    const inAppEnabled = prefs?.inAppPopups !== false;
    const webPushEnabled = prefs?.webPushEnabled === true;
    const briefPushEnabled = prefs?.dailyBriefWebPush === true;
    const briefTgEnabled = prefs?.dailyBriefTelegram === true;

    const timer = window.setTimeout(() => {
      const refDate = today();
      const alerts = collectDueNotificationAlerts(db, refDate);

      if (alerts.length > 0) {
        const seen = readSeenAlertsForDate(refDate);
        const unseen = alerts.filter((a) => !seen.has(a.id));

        if (unseen.length > 0) {
          markAlertsSeenForDate(
            refDate,
            unseen.map((a) => a.id),
          );

          if (inAppEnabled) {
            const primary = unseen[0]!;
            const extraCount = unseen.length - 1;
            const desc =
              extraCount > 0
                ? `${primary.detail} · +${extraCount} more due`
                : primary.detail;

            if (primary.severity === "urgent") {
              toast.warning(primary.title, {
                description: desc,
                duration: 7000,
                action: {
                  label: "View",
                  onClick: () =>
                    navigate({
                      to: primary.route,
                      ...(primary.routeParams
                        ? { params: primary.routeParams }
                        : {}),
                    }),
                },
              });
            } else {
              toast.info(primary.title, {
                description: desc,
                duration: 6000,
                action: {
                  label: "Open",
                  onClick: () =>
                    navigate({
                      to: primary.route,
                      ...(primary.routeParams
                        ? { params: primary.routeParams }
                        : {}),
                    }),
                },
              });
            }
          }

          if (webPushEnabled && !dispatchedWebPushRef.current.has(refDate)) {
            dispatchedWebPushRef.current.add(refDate);
            const top = unseen[0]!;
            const body =
              unseen.length > 1
                ? `${top.title} (${top.detail}) + ${unseen.length - 1} more due`
                : `${top.title} — ${top.detail}`;
            void sendWebPushOrLocalNotification({
              title: "RothVan Ledger Reminder",
              body,
              url: top.route,
              tag: `rothvan-due-${refDate}`,
            });
          }
        }
      }

      // Optional automated once-per-day Daily Brief dispatch
      const minTime = prefs?.dailyBriefTime || "08:00";
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      if (hhmm >= minTime) {
        if (briefPushEnabled && getDispatchedBriefDate("push") !== refDate) {
          setDispatchedBriefDate("push", refDate);
          void sendDailyBriefWebPush(db, refDate);
        }
        if (
          briefTgEnabled &&
          prefs?.telegramEnabled &&
          getDispatchedBriefDate("tg") !== refDate &&
          prefs?.lastDailyBriefSentDate !== refDate
        ) {
          setDispatchedBriefDate("tg", refDate);
          void sendDailyBriefTelegram(db, refDate).then((res) => {
            if (res.ok) {
              setDB((d) => ({
                ...d,
                settings: {
                  ...d.settings,
                  notifications: {
                    ...d.settings.notifications,
                    lastDailyBriefSentDate: refDate,
                  },
                },
              }));
            }
          });
        }
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [db, navigate]);

  return null;
}
