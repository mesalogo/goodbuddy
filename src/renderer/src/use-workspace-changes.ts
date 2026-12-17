import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { WorkspaceChanges } from "../../shared/assistant-contracts";
import type { AppNotificationInput } from "./notifications";

/**
 * Changed files and file access for the active project's workspace, shown in
 * the right sidebar. Results for a project the user has left are dropped.
 */
export function useWorkspaceChanges({
  activeProjectId,
  activeProjectIdRef,
  notify,
}: {
  activeProjectId: string;
  /** Committed active project, read when a load finishes. */
  activeProjectIdRef: RefObject<string>;
  notify: (notification: AppNotificationInput) => void;
}) {
  const { t } = useTranslation("app");
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);
  const [workspaceChanges, setWorkspaceChanges] = useState<{
    projectId: string;
    changes: WorkspaceChanges;
  }>();
  const requestRef = useRef(0);

  const loadWorkspaceChanges = useCallback(
    async (projectId: string): Promise<void> => {
      const requestId = requestRef.current + 1;
      requestRef.current = requestId;
      const changes = await window.goodbuddy.workspace.getChanges(projectId);
      if (
        requestRef.current === requestId &&
        activeProjectIdRef.current === projectId
      ) {
        setWorkspaceChanges((current) => ({
          projectId,
          changes:
            changes.error &&
            current?.projectId === projectId &&
            current.changes.available
              ? { ...current.changes, error: changes.error }
              : changes,
        }));
      }
    },
    [activeProjectIdRef],
  );

  const refreshWorkspaceChanges = useCallback(async (): Promise<void> => {
    if (!activeProjectId) {
      requestRef.current += 1;
      setWorkspaceChanges(undefined);
      return;
    }
    await loadWorkspaceChanges(activeProjectId);
  }, [activeProjectId, loadWorkspaceChanges]);

  const listWorkspaceDirectory = useCallback(
    async (path: string) => {
      if (!activeProjectId) {
        throw new Error(tRef.current("notices.selectProject"));
      }
      return window.goodbuddy.workspace.listDirectory(activeProjectId, path);
    },
    [activeProjectId],
  );

  const loadWorkspaceFile = useCallback(
    async (path: string, offsetBytes = 0) => {
      if (!activeProjectId) {
        throw new Error(tRef.current("notices.selectProject"));
      }
      return window.goodbuddy.workspace.readFile(
        activeProjectId,
        path,
        offsetBytes,
      );
    },
    [activeProjectId],
  );
  const loadWorkspaceDiff = useCallback(
    async (path: string) => {
      if (!activeProjectId)
        throw new Error(tRef.current("notices.selectProject"));
      return window.goodbuddy.workspace.getFileDiff(activeProjectId, path);
    },
    [activeProjectId],
  );
  const openWorkspaceEntry = useCallback(
    async (path: string, type: "file" | "directory"): Promise<void> => {
      if (!activeProjectId) {
        throw new Error(tRef.current("notices.selectProject"));
      }
      await window.goodbuddy.workspace.openPath(activeProjectId, path, type);
    },
    [activeProjectId],
  );

  useEffect(() => {
    const timeout = setTimeout(() => {
      void refreshWorkspaceChanges().catch(() => {
        notifyRef.current({
          tone: "error",
          message: tRef.current("notices.workspaceChangesReadFailed"),
        });
      });
    }, 0);
    return () => clearTimeout(timeout);
  }, [refreshWorkspaceChanges]);

  return {
    activeWorkspaceChanges:
      workspaceChanges?.projectId === activeProjectId
        ? workspaceChanges.changes
        : undefined,
    loadWorkspaceChanges,
    refreshWorkspaceChanges,
    listWorkspaceDirectory,
    loadWorkspaceFile,
    loadWorkspaceDiff,
    openWorkspaceEntry,
  };
}
