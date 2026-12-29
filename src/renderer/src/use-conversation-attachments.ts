import { useCallback, useEffect, useMemo, useRef, useState, type RefObject, type SetStateAction } from "react";
import type { TFunction } from "i18next";
import type { AssistantArtifact } from "../../shared/assistant-contracts";
import type { ContextAttachment, ContextFileSelectionProgress } from "../../shared/contracts";
import { toConversationMessage, toLocalConversationHeader, type ConversationPersistence } from "./conversation-persistence";
import type { ConversationStore } from "./conversation-store";
import { displayErrorMessage } from "./error-message";

const noAttachments: ContextAttachment[] = [];
const noImages: AssistantArtifact[] = [];

type Options = {
  conversations: ConversationStore;
  persistence: ConversationPersistence;
  /** Failures that no single input asked for, such as saving a draft. */
  onError: (message: string) => void;
  tRef: RefObject<TFunction<"app">>;
};

type FileImport = { conversationId: string; progress?: ContextFileSelectionProgress };

export type ConversationAttachments = ReturnType<typeof useConversationAttachments>;

/**
 * Files and images waiting in the draft of every conversation. Each call names
 * its conversation, so inputs in several windows can work at the same time.
 *
 * The main process runs one file import at a time; `fileImport` says which
 * conversation owns it.
 */
export function useConversationAttachments({ conversations, persistence, onError, tRef }: Options) {
  const [files, setFiles] = useState<Record<string, ContextAttachment[]>>({});
  const [images, setImages] = useState<Record<string, AssistantArtifact[]>>({});
  const [fileImport, setFileImport] = useState<FileImport>();
  const [operations, setOperations] = useState<Record<string, number>>({});
  const filesRef = useRef(new Map<string, ContextAttachment[]>());
  const fileImportRef = useRef<string>(undefined);
  const operationsRef = useRef(new Map<string, number>());
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  const store = useCallback((conversationId: string, next: ContextAttachment[]): void => {
    filesRef.current.set(conversationId, next);
    setFiles((current) => ({ ...current, [conversationId]: next }));
  }, []);
  const drop = useCallback((conversationId: string): void => {
    filesRef.current.delete(conversationId);
    setFiles((current) => {
      const next = { ...current };
      delete next[conversationId];
      return next;
    });
  }, []);

  useEffect(() => {
    const stopDrafts = window.goodbuddy.context.onDraftChanged(store);
    const stopAttachments = window.goodbuddy.context.onAttachmentChanged((changed) => {
      for (const [conversationId, saved] of filesRef.current) {
        if (saved.some((item) => item.id === changed.id)) {
          store(conversationId, saved.map((item) => item.id === changed.id ? changed : item));
        }
      }
    });
    const stopProgress = window.goodbuddy.context.onFileSelectionProgress((progress) => {
      const conversationId = fileImportRef.current;
      if (conversationId) setFileImport({ conversationId, progress });
    });
    return () => { stopDrafts(); stopAttachments(); stopProgress(); };
  }, [store]);

  const load = useCallback((conversationId: string): void => {
    if (!conversationId || filesRef.current.has(conversationId) || conversations.getConversation(conversationId)?.remote) return;
    void window.goodbuddy.context.getDraft(conversationId).then((saved) => {
      if (!filesRef.current.has(conversationId) && saved.length) store(conversationId, saved);
    }).catch((reason: unknown) =>
      onError(reason instanceof Error ? reason.message : tRef.current("notices.attachmentDraftReadFailed")));
  }, [conversations, onError, store, tRef]);

  const update = useCallback((conversationId: string, change: SetStateAction<ContextAttachment[]>): void => {
    const current = filesRef.current.get(conversationId) ?? noAttachments;
    const next = typeof change === "function" ? change(current) : change;
    saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
      await persistence.idle();
      const owner = conversations.getConversation(conversationId);
      if (!owner || owner.remote) throw new Error(tRef.current("notices.attachmentTargetNotEditable"));
      if (next.length && !persistence.acknowledged().has(conversationId)) {
        await window.goodbuddy.conversations.saveLocal([{ header: toLocalConversationHeader(owner), messages: [] }]);
      }
      await window.goodbuddy.context.saveDraft(conversationId, next.map((attachment) => attachment.id));
    });
    void saveQueue.current.catch((reason: unknown) =>
      onError(reason instanceof Error ? reason.message : tRef.current("notices.attachmentDraftSaveFailed")));
    if (next.length > 0) store(conversationId, next);
    else drop(conversationId);
  }, [conversations, drop, onError, persistence, store, tRef]);

  const add = useCallback(async (
    conversationId: string,
    action: () => Promise<ContextAttachment | ContextAttachment[]>,
    onFailed: (message: string) => void,
  ): Promise<void> => {
    try {
      await persistence.idle();
      if (!persistence.acknowledged().has(conversationId)) {
        const owner = conversations.getConversation(conversationId);
        if (!owner || owner.remote) throw new Error(tRef.current("notices.attachmentTargetNotEditable"));
        await window.goodbuddy.conversations.saveLocal([{ header: toLocalConversationHeader(owner), messages: owner.messages.map(toConversationMessage) }]);
      }
      const result = await action();
      const selected = Array.isArray(result) ? result : [result];
      update(conversationId, (current) => [
        ...current,
        ...selected.filter((item) => !current.some((existing) => existing.id === item.id)),
      ]);
    } catch (reason) {
      onFailed(displayErrorMessage(reason, tRef.current("composer.errors.addContext")));
    }
  }, [conversations, persistence, tRef, update]);

  /** Without `paths` the user chooses the files. Does nothing while another import runs. */
  const importFiles = useCallback(async (
    conversationId: string,
    paths: string[] | undefined,
    onFailed: (message: string) => void,
  ): Promise<void> => {
    if (fileImportRef.current) return;
    fileImportRef.current = conversationId;
    setFileImport({ conversationId });
    try {
      await add(conversationId, () => paths
        ? window.goodbuddy.context.importFiles(paths, conversationId)
        : window.goodbuddy.context.selectFiles(conversationId), onFailed);
    } finally {
      fileImportRef.current = undefined;
      setFileImport(undefined);
    }
  }, [add]);

  const setBusy = useCallback((conversationId: string, busy: boolean): void => {
    const count = Math.max(0, (operationsRef.current.get(conversationId) ?? 0) + (busy ? 1 : -1));
    operationsRef.current.set(conversationId, count);
    setOperations((current) => ({ ...current, [conversationId]: count }));
  }, []);

  const actions = useMemo(() => ({
    load,
    update,
    add,
    importFiles,
    setBusy,
    get: (conversationId: string): ContextAttachment[] => filesRef.current.get(conversationId) ?? noAttachments,
    /** Resolves once every change so far is saved; rejects if the last one failed. */
    saved: (): Promise<void> => saveQueue.current,
    /** An import, an operation or parsing still changes what would be sent. */
    pending: (conversationId: string): boolean =>
      fileImportRef.current === conversationId ||
      (operationsRef.current.get(conversationId) ?? 0) > 0 ||
      (filesRef.current.get(conversationId) ?? noAttachments).some((item) => item.parsingState === "parsing"),
    importing: (): boolean => fileImportRef.current !== undefined,
    remove: (conversationId: string, attachmentId: string): void => {
      void window.goodbuddy.context.remove(attachmentId);
      update(conversationId, (current) => current.filter((item) => item.id !== attachmentId));
    },
    addImage: (conversationId: string, artifact: AssistantArtifact): void =>
      setImages((current) => ({
        ...current,
        [conversationId]: [...(current[conversationId] ?? []).filter((item) => item.id !== artifact.id), artifact].slice(-8),
      })),
    removeImage: (conversationId: string, artifactId: string): void =>
      setImages((current) => ({
        ...current,
        [conversationId]: (current[conversationId] ?? []).filter((item) => item.id !== artifactId),
      })),
    /** After sending: the message owns the files now. */
    clear: (conversationId: string): void => {
      update(conversationId, []);
      setImages((current) => ({ ...current, [conversationId]: [] }));
    },
    /** The conversation is gone, so its draft is not saved again. */
    discard: (conversationId: string): void => {
      for (const attachment of filesRef.current.get(conversationId) ?? []) {
        void window.goodbuddy.context.remove(attachment.id);
      }
      drop(conversationId);
    },
    discardAll: async (): Promise<void> => {
      for (const attachments of filesRef.current.values()) {
        for (const attachment of attachments) await window.goodbuddy.context.remove(attachment.id);
      }
      filesRef.current.clear();
      setFiles({});
      setImages({});
    },
  }), [add, drop, importFiles, load, setBusy, update]);

  return {
    actions,
    /** What the input of one conversation shows. */
    view: (conversationId: string) => ({
      attachments: files[conversationId] ?? noAttachments,
      imageReferences: images[conversationId] ?? noImages,
      selectingContextFiles: fileImport?.conversationId === conversationId,
      fileSelectionProgress: fileImport?.conversationId === conversationId ? fileImport.progress : undefined,
      /** Another conversation is importing, so this one cannot start. */
      importBusy: fileImport !== undefined && fileImport.conversationId !== conversationId,
      attachmentOperations: operations[conversationId] ?? 0,
    }),
  };
}
