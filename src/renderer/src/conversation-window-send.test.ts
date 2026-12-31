import type { TFunction } from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RuntimeSettings } from "../../shared/contracts";
import type { AgentRuntimeSelection } from "../../shared/runtime-selection-contracts";
import type { Conversation } from "./chat-conversation";
import { createComposerDraftStore } from "./composer-draft-store";
import { conversationQueueDefaults, retryInDraft, sendConversationDraft, type ConversationSendHost } from "./conversation-window-send";
import { createExternalReferenceStore, formatPersonaFooter, referenceToken } from "./external-references";

const runtime = { provider: "model", profileId: "text" } as AgentRuntimeSelection;
const enqueue = vi.fn<ConversationSendHost["enqueue"]>();
const clearAttachments = vi.fn();
let host: ConversationSendHost;

beforeEach(() => {
  enqueue.mockReset().mockResolvedValue(undefined);
  clearAttachments.mockReset();
  localStorage.clear();
  host = {
    drafts: createComposerDraftStore(),
    references: createExternalReferenceStore(),
    conversation: id => ({ id, title: id, updatedAt: 0, messages: [], projectId: "project" }) as Conversation,
    attachments: () => [],
    attachmentsPending: () => false,
    imageReferences: () => [],
    runtimeSettings: undefined,
    resolveRuntime: () => runtime,
    runtimeControl: () => undefined,
    resolveExpert: id => id ?? "",
    projectRecovering: () => false,
    enqueue,
    clearAttachments,
    t: ((key: string) => key) as unknown as TFunction<"app">,
  };
});

describe("sending from a conversation window", () => {
  it("queues the draft for its own conversation and then clears it", async () => {
    host.drafts.set("a", "  hello  ");
    host.drafts.set("b", "other");
    await sendConversationDraft("a", host);
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      conversationId: "a", projectId: "project", prompt: "hello", runtimeSelection: runtime,
    }));
    expect(host.drafts.get("a")).toBe("");
    expect(host.drafts.get("b")).toBe("other");
    expect(clearAttachments).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("keeps text typed while the message is being queued", async () => {
    let finish = (): void => {};
    enqueue.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    host.drafts.set("a", "first");
    const sent = sendConversationDraft("a", host);
    host.drafts.set("a", "second");
    finish();
    await sent;
    expect(host.drafts.get("a")).toBe("second");
  });

  it("does not send text again that was continued while the message was being queued", async () => {
    const sentReference = { provider: "local", id: "sent", title: "Sent" } as const;
    const nextReference = { provider: "local", id: "next", title: "Next" } as const;
    host.references.add("a", sentReference);
    const draft = `first ${referenceToken(sentReference)}`;
    host.drafts.set("a", draft);
    enqueue.mockImplementation(async () => {
      host.references.add("a", nextReference);
      host.drafts.set("a", `${draft} and ${referenceToken(nextReference)}`);
    });
    await sendConversationDraft("a", host);
    expect(host.drafts.get("a")).toBe(` and ${referenceToken(nextReference)}`);
    expect(host.references.get("a")).toEqual([nextReference]);
  });

  it("sends the agent chosen in its own conversation, never the default instead", async () => {
    const opencode = { provider: "opencode" } as AgentRuntimeSelection;
    const runtimeControl = vi.fn((id: string) => id === "a" ? { provider: "opencode", agent: "plan" } as const : undefined);
    const change = { resolveRuntime: () => opencode, runtimeControl };
    host.drafts.set("a", "hello");
    await sendConversationDraft("a", { ...host, ...change });
    expect(runtimeControl).toHaveBeenCalledWith("a", opencode);
    expect(enqueue.mock.lastCall![0]).toMatchObject({ runtimeControl: { provider: "opencode", agent: "plan" } });
    expect(conversationQueueDefaults(host.conversation("b")!, { ...host, ...change })).not.toHaveProperty("runtimeControl");
  });

  it("passes the conversation thinking override with the queued request", async () => {
    host.conversation = id => ({
      id,
      title: id,
      updatedAt: 0,
      messages: [],
      projectId: "project",
      reasoningEffort: "high",
    }) as Conversation;
    host.drafts.set("a", "think carefully");

    await sendConversationDraft("a", host);

    expect(enqueue.mock.lastCall![0]).toMatchObject({ reasoningEffort: "high" });
  });

  it("does not send an auto conversation override", () => {
    const defaults = conversationQueueDefaults(
      {
        id: "a",
        title: "a",
        updatedAt: 0,
        messages: [],
        reasoningEffort: "auto",
      } as Conversation,
      host,
    );

    expect(defaults).not.toHaveProperty("reasoningEffort");
  });

  it("sends the chosen command with the agent of the conversation, without memory", async () => {
    host.drafts.set("a", " fix it ");
    await sendConversationDraft("a", {
      ...host,
      resolveRuntime: () => ({ provider: "opencode" }) as AgentRuntimeSelection,
      runtimeControl: () => ({ provider: "opencode", agent: "plan" }),
    }, { command: { name: "review" } });
    expect(enqueue.mock.lastCall![0]).toMatchObject({
      prompt: "/review fix it", includeMemoryContext: false,
      runtimeControl: { provider: "opencode", agent: "plan", command: { name: "review", arguments: "fix it" } },
    });
  });

  it("sends a command without any text", async () => {
    await sendConversationDraft("a", { ...host, resolveRuntime: () => ({ provider: "opencode" }) as AgentRuntimeSelection },
      { command: { name: "review" } });
    expect(enqueue.mock.lastCall![0]).toMatchObject({ prompt: "/review" });
  });

  it("says why the Runtime cannot take the message, but lets a persona answer", async () => {
    host.drafts.set("a", "hello");
    await expect(sendConversationDraft("a", host, { runtimeBlocked: "loading" })).rejects.toThrow("loading");
    expect(host.drafts.get("a")).toBe("hello");
    expect(enqueue).not.toHaveBeenCalled();
    retryInDraft(host.drafts, host.references, "a", `@Ann hi\n\n${formatPersonaFooter({ id: "p1", name: "Ann" })}`);
    await sendConversationDraft("a", host, { runtimeBlocked: "loading" });
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it("keeps the draft and the attachments when queueing fails", async () => {
    enqueue.mockRejectedValue(new Error("offline"));
    host.drafts.set("a", "hello");
    await expect(sendConversationDraft("a", host)).rejects.toThrow("offline");
    expect(host.drafts.get("a")).toBe("hello");
    expect(clearAttachments).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<ConversationSendHost>, string]>([
    ["deleted", { conversation: () => undefined }, "notices.conversationDeleted"],
    ["remote", {
      conversation: id => ({ id, title: id, updatedAt: 0, messages: [], remote: { channel: "wecom" } }) as unknown as Conversation,
    }, "notices.remoteConversationReadOnly"],
    ["recovering", { projectRecovering: () => true }, "runtime.updatingRetry"],
    ["still adding files", { attachmentsPending: () => true }, "composer.attachmentProgress.waitBeforeSending"],
    ["without a runtime", { resolveRuntime: () => undefined }, "runtime.notSelected"],
  ])("explains why a conversation that is %s cannot send", async (_name, change, message) => {
    host.drafts.set("a", "hello");
    await expect(sendConversationDraft("a", { ...host, ...change })).rejects.toThrow(message);
    expect(enqueue).not.toHaveBeenCalled();
    expect(host.drafts.get("a")).toBe("hello");
  });

  it("does nothing without text", async () => {
    host.drafts.set("a", "  \n");
    await sendConversationDraft("a", host);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("passes the expert or the team, but neither to an image model", async () => {
    const conversation = (selectedExpertId: string) => (id: string): Conversation =>
      ({ id, title: id, updatedAt: 0, messages: [], selectedExpertId }) as unknown as Conversation;
    const send = async (change: Partial<ConversationSendHost>): Promise<unknown> => {
      host.drafts.set("a", "hello");
      await sendConversationDraft("a", { ...host, ...change });
      return enqueue.mock.lastCall![0];
    };
    expect(await send({ conversation: conversation("writer") })).toMatchObject({ expertId: "writer" });
    expect(await send({ conversation: conversation("team") })).toMatchObject({ teamMode: true });
    const image = await send({
      conversation: conversation("writer"),
      runtimeSettings: {
        subagentSmartRoutingEnabled: true,
        modelProfiles: [{ id: "text", protocol: "openai-images-generations" }],
      } as unknown as RuntimeSettings,
    });
    expect(image).not.toHaveProperty("expertId");
    expect(image).not.toHaveProperty("smartRouting");
  });

  it("puts a persona message back with the persona it was addressed to", () => {
    retryInDraft(host.drafts, host.references, "a", "plain");
    expect(host.drafts.get("a")).toBe("plain");
    retryInDraft(host.drafts, host.references, "a", `@Ann hi\n\n${formatPersonaFooter({ id: "p1", name: "Ann" })}`);
    const [reference] = host.references.get("a");
    expect(reference).toMatchObject({ provider: "persona", id: "p1" });
    expect(host.drafts.get("a")).toBe(`${referenceToken(reference!)} hi`);
  });
});
