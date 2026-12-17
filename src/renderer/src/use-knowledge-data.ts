import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { KnowledgeSnapshot } from "../../shared/contracts";
import type { ExternalKnowledgeInstanceSummary } from "../../shared/external-knowledge-contracts";
import { displayErrorMessage } from "./error-message";
import type { ConversationsUpdate } from "./live-message-store";

/**
 * The knowledge snapshot and external service list. Loads at startup, polls
 * while the knowledge page is open or a source action runs, and drops deleted
 * libraries from conversations.
 */
export function useKnowledgeData({
  knowledgeViewOpen,
  setConversations,
}: {
  knowledgeViewOpen: boolean;
  setConversations: (update: ConversationsUpdate) => void;
}) {
  const { t } = useTranslation("app");
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const [knowledgeSnapshot, setKnowledgeSnapshot] = useState<KnowledgeSnapshot>(
    {
      libraries: [],
      sources: [],
      documents: [],
      graphNodes: [],
      graphRelations: [],
      evidence: [],
      tasks: [],
    },
  );
  const [externalInstances, setExternalInstances] = useState<ExternalKnowledgeInstanceSummary[]>([]);
  const [knowledgeLoading, setKnowledgeLoading] = useState(true);
  const [knowledgeLoadError, setKnowledgeLoadError] = useState<string>();
  const [knowledgeOperationCount, setKnowledgeOperationCount] = useState(0);
  /** Running source actions, readable outside render (route cache, quit guard). */
  const knowledgeOperationCountRef = useRef(knowledgeOperationCount);
  const knowledgeLoadRequestRef = useRef(0);
  const failedKnowledgeLibraryIdRef = useRef<string | undefined>(undefined);

  const refreshKnowledge = useCallback(
    async (libraryId?: string): Promise<KnowledgeSnapshot> => {
      const requestId = ++knowledgeLoadRequestRef.current;
      try {
        const [snapshot, instances] = await Promise.all([
          window.goodbuddy.knowledge.getSnapshot(libraryId),
          window.goodbuddy.knowledge.externalInstancesList(),
        ]);
        if (requestId !== knowledgeLoadRequestRef.current) {
          return snapshot;
        }
        failedKnowledgeLibraryIdRef.current = undefined;
        setKnowledgeSnapshot(snapshot);
        setExternalInstances(instances);
        setKnowledgeLoadError(undefined);
        const availableIds = new Set(
          snapshot.libraries.map((library) => library.id),
        );
        setConversations((current) =>
          current.map((conversation) => {
            const previous = conversation.knowledgeLibraryIds ?? [];
            const next = previous.filter((id) => availableIds.has(id));
            return previous.length === next.length
              ? conversation
              : {
                  ...conversation,
                  knowledgeLibraryIds: next,
                  updatedAt: Date.now(),
                };
          }),
        );
        return snapshot;
      } catch (reason) {
        if (requestId !== knowledgeLoadRequestRef.current) {
          throw reason;
        }
        failedKnowledgeLibraryIdRef.current = libraryId;
        setKnowledgeLoadError(
          displayErrorMessage(
            reason,
            tRef.current("notices.knowledgeReadFailed"),
          ),
        );
        throw reason;
      }
    },
    [setConversations],
  );

  const retryKnowledgeLoad = useCallback(async (): Promise<void> => {
    setKnowledgeLoading(true);
    setKnowledgeLoadError(undefined);
    try {
      await refreshKnowledge(failedKnowledgeLibraryIdRef.current);
    } catch {
      // The recoverable page state is set by refreshKnowledge.
    } finally {
      setKnowledgeLoading(false);
    }
  }, [refreshKnowledge]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      void refreshKnowledge()
        .catch(() => {
          // refreshKnowledge exposes a recoverable page-local error.
        })
        .finally(() => setKnowledgeLoading(false));
    }, 0);
    return () => clearTimeout(timeout);
  }, [refreshKnowledge]);

  useEffect(() => {
    if (
      knowledgeLoadError ||
      (!knowledgeViewOpen && knowledgeOperationCount === 0)
    ) {
      return;
    }
    const interval = setInterval(
      () => {
        void refreshKnowledge(knowledgeSnapshot.selectedLibraryId).catch(() => {
          // The task center keeps the last successful snapshot while polling.
        });
      },
      knowledgeOperationCount > 0 ? 350 : 1_000,
    );
    return () => clearInterval(interval);
  }, [
    knowledgeLoadError,
    knowledgeOperationCount,
    knowledgeSnapshot.selectedLibraryId,
    refreshKnowledge,
    knowledgeViewOpen,
  ]);

  const selectedLibraryId = knowledgeSnapshot.selectedLibraryId;
  const refreshSelectedKnowledge = useCallback(async (): Promise<void> => {
    await refreshKnowledge(selectedLibraryId);
  }, [refreshKnowledge, selectedLibraryId]);

  const deleteKnowledgeLibrary = useCallback(async (libraryId: string): Promise<void> => {
    await window.goodbuddy.knowledge.deleteLibrary(libraryId);
    await refreshKnowledge();
  }, [refreshKnowledge]);

  const runKnowledgeSourceAction = useCallback(async <T,>(
    action: () => Promise<T>,
  ): Promise<T> => {
    setKnowledgeOperationCount((count) => {
      const next = count + 1;
      knowledgeOperationCountRef.current = next;
      return next;
    });
    try {
      const result = await action();
      await refreshSelectedKnowledge();
      return result;
    } catch (error) {
      await refreshSelectedKnowledge().catch(() => undefined);
      throw error;
    } finally {
      setKnowledgeOperationCount((count) => {
        const next = Math.max(0, count - 1);
        knowledgeOperationCountRef.current = next;
        return next;
      });
    }
  }, [refreshSelectedKnowledge]);

  return {
    knowledgeSnapshot,
    setKnowledgeSnapshot,
    externalInstances,
    knowledgeLoading,
    knowledgeLoadError,
    knowledgeOperationCount,
    knowledgeOperationCountRef,
    refreshKnowledge,
    refreshSelectedKnowledge,
    retryKnowledgeLoad,
    deleteKnowledgeLibrary,
    runKnowledgeSourceAction,
  };
}
