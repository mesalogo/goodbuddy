import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { ConversationViewItem } from "./conversation-view-items";
import { ConversationViewStatusDot } from "./ConversationViewStatusDot";
import { activateModalFocus, trapTabFocus } from "./dialog-focus";

const maximumRows = 100;

export type ConversationViewProject = { id: string; name: string; /** Runs on this computer. */ local: boolean };

/** Chooses what an empty cell shows: a new conversation or one of any project. */
export function ConversationViewPicker({ items, placedIds, projects, initialProjectId, onSelect, onCreate, onClose }: {
  items: readonly ConversationViewItem[];
  placedIds: ReadonlySet<string>;
  projects: readonly ConversationViewProject[];
  initialProjectId?: string;
  onSelect: (conversationId: string) => void;
  onCreate: (projectId: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const dialogRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  useEffect(() => activateModalFocus(() => searchRef.current), []);

  const projectById = new Map(projects.map(project => [project.id, project]));
  const newProject = projectById.get(projectFilter) ?? projectById.get(initialProjectId ?? "")
    ?? projects.find(project => project.local) ?? projects[0];
  const needle = query.trim().toLocaleLowerCase();
  const matches = items.filter(item =>
    (!projectFilter || item.projectId === projectFilter) &&
    (!needle || item.title.toLocaleLowerCase().includes(needle)));

  return createPortal(
    <div
      className="custom-task-dialog"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
        trapTabFocus(event, dialogRef.current);
      }}
    >
      <section
        aria-labelledby="conversation-view-picker-title"
        aria-modal="true"
        className="custom-task-dialog__surface conversation-view-picker"
        ref={dialogRef}
        role="dialog"
      >
        <header className="conversation-view-picker__header">
          <h2 id="conversation-view-picker-title">{t("conversationViewPanel.chooseConversation")}</h2>
          <button aria-label={t("conversationViewPanel.cancel")} className="icon-button" onClick={onClose} type="button">
            <X aria-hidden="true" size={16} />
          </button>
          <input
            aria-label={t("conversationViewPanel.search")}
            onChange={event => setQuery(event.target.value)}
            placeholder={t("conversationViewPanel.search")}
            ref={searchRef}
            type="search"
            value={query}
          />
          <select
            aria-label={t("conversationViewPanel.projectFilter")}
            onChange={event => setProjectFilter(event.target.value)}
            value={projectFilter}
          >
            <option value="">{t("conversationViewPanel.allProjects")}</option>
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </header>
        <div className="conversation-view-picker__list">
          <button
            className="conversation-view-picker__row conversation-view-picker__row--new"
            disabled={!newProject}
            onClick={() => { if (newProject) onCreate(newProject.id); }}
            type="button"
          >
            <Plus aria-hidden="true" size={16} />
            <span>{t("sidebar.newConversation")}</span>
            <small>{newProject?.name}</small>
          </button>
          {matches.slice(0, maximumRows).map(item => (
            <button className="conversation-view-picker__row" key={item.id} onClick={() => onSelect(item.id)} type="button">
              <ConversationViewStatusDot status={item.status} />
              <span>{item.title}</span>
              <small>
                {placedIds.has(item.id)
                  ? t("conversationViewPanel.alreadyPlaced")
                  : projectById.get(item.projectId ?? "")?.name}
              </small>
            </button>
          ))}
          {matches.length === 0 && <p role="status">{t("conversationViewPanel.noAvailableConversation")}</p>}
          {matches.length > maximumRows && <p>{t("conversationViewPanel.moreMatches", { count: matches.length - maximumRows })}</p>}
        </div>
      </section>
    </div>,
    document.body,
  );
}
