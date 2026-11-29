import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  collectDueNotificationAlerts,
  dispatchBrowserNotification,
  markAlertsSeenForDate,
  readSeenAlertsForDate,
} from "@/lib/notifications";
import { today, useDB } from "@/lib/store";

/**
 * Quiet background notification coordinator:
 * - Always surfaces in-app due reminder/invoice/ODO pop-ups once per session/day
 * - Fires Web Push / Browser notifications when granted & enabled
 */
export function NotificationManager() {
  const db = useDB((d) => d);
  const navigate = useNavigate();
  const dispatchedWebPushRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const prefs = db.settings.notifications;
    const inAppEnabled = prefs?.inAppPopups !== false;
    const webPushEnabled = prefs?.webPushEnabled === true;

    const timer = window.setTimeout(() => {
      const refDate = today();
      const alerts = collectDueNotificationAlerts(db, refDate);
      if (alerts.length === 0) return;

      const seen = readSeenAlertsForDate(refDate);
      const unseen = alerts.filter((a) => !seen.has(a.id));
      if (unseen.length === 0) return;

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
        void dispatchBrowserNotification(
          "RothVan Ledger Reminder",
          body,
          top.route,
        );
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [db, navigate]);

  return null;
}
