import { CheckCircle2, CircleAlert, Info, X } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { FloatingPortal } from "./FloatingPortal";
import type { AppNotification, AppNotificationAction } from "./notifications";

function AppNotificationItem({
  notification,
  dispatch,
}: {
  notification: AppNotification;
  dispatch: React.Dispatch<AppNotificationAction>;
}): React.JSX.Element {
  const { t } = useTranslation("app");

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      dispatch({ dismiss: notification.id });
    }, notification.tone === "error" ? 5_000 : 3_000);
    return () => window.clearTimeout(timeout);
  }, [dispatch, notification.id, notification.revision, notification.tone]);

  const label =
    notification.tone === "success"
      ? t("notifications.success")
      : notification.tone === "error"
        ? t("notifications.error")
        : t("notifications.info");
  const Icon =
    notification.tone === "success"
      ? CheckCircle2
      : notification.tone === "error"
        ? CircleAlert
        : Info;
  return (
    <div
      aria-live={notification.tone === "error" ? "assertive" : "polite"}
      className={`app-notification app-notification--${notification.tone}`}
      role={notification.tone === "error" ? "alert" : "status"}
    >
      <Icon aria-hidden="true" size={17} />
      <div>
        <strong>{label}</strong>
        <span>{notification.message}</span>
      </div>
      <button
        aria-label={t("notifications.close")}
        onClick={() => dispatch({ dismiss: notification.id })}
        type="button"
      >
        <X aria-hidden="true" size={14} />
      </button>
    </div>
  );
}

export function AppNotificationViewport({
  notifications,
  dispatch,
}: {
  notifications: AppNotification[];
  dispatch: React.Dispatch<AppNotificationAction>;
}): React.JSX.Element | null {
  const { t } = useTranslation("app");

  if (notifications.length === 0) {
    return null;
  }
  return (
    <FloatingPortal><section
      aria-label={t("notifications.viewport")}
      className="app-notification-viewport"
    >
      {notifications.map((notification) => (
        <AppNotificationItem
          dispatch={dispatch}
          key={`${notification.id}:${notification.revision}`}
          notification={notification}
        />
      ))}
    </section></FloatingPortal>
  );
}
