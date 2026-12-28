import { useTranslation } from "react-i18next";
import type { ConversationViewStatus } from "./conversation-view-items";

export function ConversationViewStatusDot({ status }: { status?: ConversationViewStatus }): React.JSX.Element {
  const { t } = useTranslation("app");
  if (!status) return <span aria-hidden="true" className="conversation-view-status" />;
  const label = t(`conversationViewPanel.status.${status}`);
  return (
    <span
      aria-label={label}
      className={`conversation-view-status conversation-view-status--${status}`}
      role="img"
      title={label}
    />
  );
}
