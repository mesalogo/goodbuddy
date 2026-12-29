import type { AssistantArtifact } from "../../shared/assistant-contracts";
import type { ContextAttachment, ConversationQueueUserInput, RuntimeControl, RuntimeSettings } from "../../shared/contracts";
import type { AgentRuntimeSelection } from "../../shared/runtime-selection-contracts";
import type { TFunction } from "i18next";
import type { Conversation } from "./chat-conversation";
import type { ComposerDraftStore } from "./composer-draft-store";
import { directoryStorageKey, readDirectories } from "./conversation-directories";
import {
  personaPrompt,
  personaRetryDraft,
  promptWithReferences,
  referenceKey,
  referencesInDraft,
  type ExternalReferenceStore,
} from "./external-references";

/** What sending a draft needs from App, read when the message is sent. */
export type ConversationSendHost = {
  drafts: ComposerDraftStore;
  references: ExternalReferenceStore;
  conversation: (conversationId: string) => Conversation | undefined;
  attachments: (conversationId: string) => readonly ContextAttachment[];
  imageReferences: (conversationId: string) => readonly AssistantArtifact[];
  runtimeSettings: RuntimeSettings | undefined;
  resolveRuntime: (conversation: Conversation) => AgentRuntimeSelection | undefined;
  /** The OpenCode agent or Continue preset chosen in the conversation. */
  runtimeControl: (conversationId: string, selection: AgentRuntimeSelection) => RuntimeControl | undefined;
  resolveExpert: (expertId: string | undefined) => string;
  /** The project's remote connection is still being restored. */
  projectRecovering: (projectId: string) => boolean;
  /** Saves pending conversation and attachment changes, then queues the message. */
  enqueue: (input: ConversationQueueUserInput) => Promise<void>;
  clearAttachments: (conversationId: string) => void;
  t: TFunction<"app">;
};

const isImageRuntime = (selection: AgentRuntimeSelection, settings: RuntimeSettings | undefined): boolean =>
  selection.provider === "model" && settings?.modelProfiles.some(profile =>
    profile.id === selection.profileId && profile.protocol === "openai-images-generations") === true;

/** The Runtime, expert and knowledge a conversation sends its next message with. */
export function conversationQueueDefaults(
  conversation: Conversation,
  host: Pick<ConversationSendHost, "resolveRuntime" | "runtimeControl" | "resolveExpert" | "runtimeSettings">,
): Pick<ConversationQueueUserInput,
  "runtimeSelection" | "runtimeControl" | "expertId" | "teamMode" | "smartRouting" | "knowledgeLibraryIds"> {
  const runtimeSelection = host.resolveRuntime(conversation);
  const runtimeControl = runtimeSelection && host.runtimeControl(conversation.id, runtimeSelection);
  const imageRuntime = Boolean(runtimeSelection && isImageRuntime(runtimeSelection, host.runtimeSettings));
  const expert = imageRuntime ? "" : host.resolveExpert(conversation.selectedExpertId);
  return {
    runtimeSelection,
    ...(runtimeControl ? { runtimeControl } : {}),
    ...(expert === "team" ? { teamMode: true } : expert ? { expertId: expert } : {}),
    ...(!expert && !imageRuntime && host.runtimeSettings?.subagentSmartRoutingEnabled ? { smartRouting: true } : {}),
    knowledgeLibraryIds: conversation.knowledgeLibraryIds ?? [],
  };
}

/**
 * Sends the draft of any conversation, active or not. The message always goes
 * through the conversation's queue, which decides when it runs. Rejects with a
 * message for the user and keeps the draft when it cannot be sent.
 */
export async function sendConversationDraft(conversationId: string, host: ConversationSendHost): Promise<void> {
  const { t } = host;
  const conversation = host.conversation(conversationId);
  if (!conversation) throw new Error(t("notices.conversationDeleted"));
  if (conversation.remote) throw new Error(t("notices.remoteConversationReadOnly"));
  if (conversation.projectId && host.projectRecovering(conversation.projectId)) {
    throw new Error(t("runtime.updatingRetry"));
  }
  const attachments = host.attachments(conversationId).slice(0, 8);
  if (attachments.some(attachment => attachment.parsingState === "parsing")) {
    throw new Error(t("composer.attachmentProgress.waitBeforeSending"));
  }
  const draft = host.drafts.get(conversationId);
  const references = host.references.get(conversationId);
  const imageReferences = host.imageReferences(conversationId);
  const persona = personaPrompt(draft.trim(), references, attachments.length + imageReferences.length > 0);
  if (persona && "error" in persona) throw new Error(t(`composer.persona.${persona.error}`));
  const prompt = persona?.prompt ?? promptWithReferences(draft.trim(), references, t("composer.references.defaultPrompt"));
  if (!prompt) return;
  const defaults = conversationQueueDefaults(conversation, host);
  if (!defaults.runtimeSelection) throw new Error(t("runtime.notSelected"));

  await host.enqueue({
    ...defaults,
    conversationId,
    ...(conversation.projectId ? { projectId: conversation.projectId } : {}),
    includeMemoryContext: true,
    workingDirectories: readDirectories(directoryStorageKey(conversation.projectId ?? "", conversationId)),
    prompt,
    attachments,
    imageContextArtifactIds: imageReferences.map(artifact => artifact.id),
    knowledgeRetrievalMode: conversation.knowledgeRetrievalMode ?? "auto",
  });
  // Text typed while the message was being queued belongs to the next one.
  host.drafts.set(conversationId, current => current.startsWith(draft) ? current.slice(draft.length) : current);
  const rest = host.drafts.get(conversationId);
  if (!rest) host.references.clear(conversationId);
  else {
    const kept = referencesInDraft(rest, references);
    for (const reference of referencesInDraft(draft, references)) {
      if (!kept.includes(reference)) host.references.remove(conversationId, referenceKey(reference));
    }
  }
  host.clearAttachments(conversationId);
}

/** Puts a sent message back into its conversation's draft, with the persona it was addressed to. */
export function retryInDraft(
  drafts: ComposerDraftStore,
  references: ExternalReferenceStore,
  conversationId: string,
  content: string,
): void {
  const persona = personaRetryDraft(content);
  if (persona) references.add(conversationId, persona.reference);
  drafts.set(conversationId, persona?.draft ?? content);
}
