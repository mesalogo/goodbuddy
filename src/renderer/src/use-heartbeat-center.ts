import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  AssistantHeartbeatConfig,
  AssistantHeartbeatEntry,
  AssistantHeartbeatRun,
  AssistantMemory,
  HeartbeatCreateInput,
  HeartbeatUpdateInput,
} from "../../shared/assistant-contracts";
import { displayErrorMessage } from "./error-message";

async function loadHeartbeats() {
  const [configs, memories] = await Promise.all([
    window.goodbuddy.heartbeats.list(),
    window.goodbuddy.memory.list(),
  ]);
  const history = await window.goodbuddy.heartbeats.history();
  // Main returns no suggestions while the supervisor is disabled.
  const suggestions = await window.goodbuddy.supervision?.suggestions?.({ status: "pending", limit: 100 })
    .catch(() => []) ?? [];
  return {
    configs,
    memories,
    runs: history.runs,
    entries: history.entries,
    pendingSuggestions: suggestions.length,
  };
}

/**
 * Heartbeat center data: configs, history, memories and the pending
 * supervisor suggestion count. Loads once projects exist and refreshes every
 * 30 seconds while the heartbeat view is open.
 */
export function useHeartbeatCenter({
  enabled,
  visible,
}: {
  /** Projects are loaded; heartbeats are only read after that. */
  enabled: boolean;
  /** The heartbeat view is open. */
  visible: boolean;
}) {
  const { t } = useTranslation("app");
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const [configs, setConfigs] = useState<AssistantHeartbeatConfig[]>([]);
  const [entries, setEntries] = useState<AssistantHeartbeatEntry[]>([]);
  const [runs, setRuns] = useState<AssistantHeartbeatRun[]>([]);
  const [memories, setMemories] = useState<AssistantMemory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  // Pending supervisor suggestions; earlier report proposals are migrated into them.
  const [pendingSuggestionCount, setPendingSuggestionCount] = useState(0);
  const loadRequestRef = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const requestId = ++loadRequestRef.current;
    const result = await loadHeartbeats();
    if (requestId !== loadRequestRef.current) {
      return;
    }
    setConfigs(result.configs);
    setMemories(result.memories);
    setRuns(result.runs);
    setEntries(result.entries);
    setPendingSuggestionCount(result.pendingSuggestions);
  }, []);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const requestId = ++loadRequestRef.current;
    const timeout = setTimeout(() => {
      if (requestId !== loadRequestRef.current) {
        return;
      }
      setLoading(true);
      setLoadError(undefined);
      setConfigs([]);
      setRuns([]);
      setEntries([]);
      void loadHeartbeats()
        .then((result) => {
          if (requestId !== loadRequestRef.current) {
            return;
          }
          setConfigs(result.configs);
          setMemories(result.memories);
          setRuns(result.runs);
          setEntries(result.entries);
          setPendingSuggestionCount(result.pendingSuggestions);
          setLoadError(undefined);
        })
        .catch((reason: unknown) => {
          if (requestId !== loadRequestRef.current) {
            return;
          }
          setLoadError(
            displayErrorMessage(
              reason,
              tRef.current("notices.heartbeatReadFailed"),
            ),
          );
        })
        .finally(() => {
          if (requestId === loadRequestRef.current) {
            setLoading(false);
          }
        });
    }, 0);
    return () => {
      clearTimeout(timeout);
      if (requestId === loadRequestRef.current) {
        loadRequestRef.current += 1;
      }
    };
  }, [enabled]);

  const retryLoad = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(undefined);
    try {
      await refresh();
      setLoadError(undefined);
    } catch (reason) {
      setLoadError(
        displayErrorMessage(
          reason,
          tRef.current("notices.heartbeatReadFailed"),
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  const create = useCallback(
    async (input: HeartbeatCreateInput): Promise<void> => {
      await window.goodbuddy.heartbeats.create(input);
      await refresh();
    },
    [refresh],
  );

  const update = useCallback(
    async (heartbeatId: string, input: HeartbeatUpdateInput): Promise<void> => {
      await window.goodbuddy.heartbeats.update(heartbeatId, input);
      await refresh();
    },
    [refresh],
  );

  const remove = useCallback(
    async (heartbeatId: string): Promise<void> => {
      await window.goodbuddy.heartbeats.remove(heartbeatId);
      await refresh();
    },
    [refresh],
  );

  const runNow = useCallback(
    async (heartbeatId: string): Promise<void> => {
      await window.goodbuddy.heartbeats.runNow(heartbeatId);
      await refresh();
    },
    [refresh],
  );

  const setPaused = useCallback(
    async (heartbeatId: string, paused: boolean): Promise<void> => {
      await window.goodbuddy.heartbeats.setPaused(heartbeatId, paused);
      await refresh();
    },
    [refresh],
  );

  useEffect(() => {
    if (!visible) {
      return;
    }
    let refreshing = false;
    const poll = (): void => {
      if (refreshing) {
        return;
      }
      refreshing = true;
      void refresh()
        .then(() => setLoadError(undefined))
        .catch((reason: unknown) =>
          setLoadError(
            displayErrorMessage(
              reason,
              tRef.current("notices.heartbeatRefreshFailed"),
            ),
          ),
        )
        .finally(() => {
          refreshing = false;
        });
    };
    const timeout = setTimeout(poll, 0);
    const interval = setInterval(poll, 30_000);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [refresh, visible]);

  /** Drops deleted projects from project-scoped heartbeats, and heartbeats left without any. */
  const pruneProjects = useCallback((deletedProjectIds: ReadonlySet<string>): void => {
    setConfigs((current) =>
      current.flatMap((heartbeat) => {
        if (heartbeat.scope.kind === "global") {
          return heartbeat;
        }
        const projectIds = heartbeat.scope.projectIds.filter(
          (id) => !deletedProjectIds.has(id),
        );
        return projectIds.length > 0
          ? [{ ...heartbeat, scope: { kind: "projects", projectIds } }]
          : [];
      }),
    );
  }, []);

  const patchMemoryStatus = useCallback(
    (memoryId: string, status: AssistantMemory["status"]): void => {
      setMemories((current) =>
        status === "rejected"
          ? current.filter((memory) => memory.id !== memoryId)
          : current.map((memory) =>
              memory.id === memoryId ? { ...memory, status } : memory,
            ),
      );
    },
    [],
  );

  /** Clears everything after local data is erased. */
  const reset = useCallback((): void => {
    setConfigs([]);
    setEntries([]);
    setRuns([]);
    setMemories([]);
  }, []);

  return {
    configs,
    entries,
    runs,
    memories,
    loading,
    loadError,
    pendingSuggestionCount,
    retryLoad,
    create,
    update,
    remove,
    runNow,
    setPaused,
    pruneProjects,
    patchMemoryStatus,
    reset,
  };
}
