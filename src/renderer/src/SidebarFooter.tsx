import { ChevronUp, Grid2X2, Settings, Store } from "lucide-react";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";

/** View panel, applications and settings, at the bottom of the sidebar or the application rail. */
export function SidebarFooter({
  iconsOnly, viewPanelReady, viewPanelShown, viewPanelAlerts, viewPanelShortcut, onToggleViewPanel,
  menuButtonRef, menuOpen, onMenuOpenChange, settingsShortcut, onPreloadSettings, onOpenSettings,
}: {
  /** The rail hides the labels, so every entry needs a tooltip. */
  iconsOnly: boolean;
  /** False until the conversations are loaded. */
  viewPanelReady: boolean;
  viewPanelShown: boolean;
  /** Conversations that wait for the user or failed. */
  viewPanelAlerts: number;
  viewPanelShortcut: string;
  onToggleViewPanel: () => void;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  settingsShortcut: string;
  onPreloadSettings: () => void;
  onOpenSettings: (trigger: HTMLElement) => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  return (
    <div className="sidebar-footer sidebar-footer--applications">
      <button
        aria-pressed={viewPanelShown}
        className={viewPanelShown ? "nav-item nav-item--active" : "nav-item"}
        disabled={!viewPanelReady}
        onClick={onToggleViewPanel}
        title={t("navigation.viewPanelWithShortcut", { shortcut: viewPanelShortcut })}
        type="button"
      >
        <Grid2X2 aria-hidden="true" size={17} />
        <span>{t("navigation.viewPanel")}</span>
        {viewPanelAlerts > 0 && (
          <span aria-label={t("navigation.viewPanelAlerts", { count: viewPanelAlerts })} className="nav-item__badge">
            {viewPanelAlerts > 99 ? "99+" : viewPanelAlerts}
          </span>
        )}
      </button>
      <div className="sidebar-footer__divider" aria-hidden="true" />
      <button
        aria-controls="application-menu"
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className="nav-item"
        onClick={() => onMenuOpenChange(!menuOpen)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          if (!menuOpen) onMenuOpenChange(true);
        }}
        ref={menuButtonRef}
        title={iconsOnly ? t("applications.menuLabel") : undefined}
        type="button"
      >
        <Store aria-hidden="true" size={17} />
        <span>{t("applications.menuLabel")}</span>
        <ChevronUp aria-hidden="true" size={16} />
      </button>
      <div className="sidebar-footer__divider" aria-hidden="true" />
      <button
        aria-label={t("navigation.settings")}
        className="nav-item"
        onClick={(event) => {
          onPreloadSettings();
          onOpenSettings(event.currentTarget);
        }}
        onFocus={onPreloadSettings}
        onPointerEnter={onPreloadSettings}
        title={t("navigation.settingsWithShortcut", { shortcut: settingsShortcut })}
        type="button"
      >
        <Settings aria-hidden="true" size={16} />
        <span>{t("navigation.settings")}</span>
      </button>
    </div>
  );
}
