import { describe, expect, it, vi } from "vitest";
import { persistConversationOrderChanges, planConversationMove, sortConversationsForDisplay, type Conversation } from "./chat-conversation";

describe("conversation display order", () => {
  it("uses stable message times for details, summaries and live messages attached to summaries", () => {
    const conversations: Conversation[] = [
      { id: "detail", title: "Detail", updatedAt: 900, messages: [
        { id: "a", role: "user", content: "", state: "complete", createdAt: 200 },
        { id: "b", role: "assistant", content: "", state: "streaming", createdAt: 100 },
      ] },
      { id: "summary", title: "Summary", updatedAt: 800, messages: [], messageSummary: { count: 2, latestMessageAt: 300 } },
      { id: "live", title: "Live", updatedAt: 700, messageSummary: { count: 2, latestMessageAt: 100 }, messages: [
        { id: "c", role: "assistant", content: "", state: "streaming", createdAt: 400 },
      ] },
      { id: "empty", title: "Empty", updatedAt: 500, messages: [] },
      { id: "pinned", title: "Pinned", updatedAt: 1, messages: [], pinned: true },
    ];
    const sorted = sortConversationsForDisplay(conversations);
    expect(sorted.map(item => item.id)).toEqual(["pinned", "empty", "live", "summary", "detail"]);
    expect(conversations[0]?.id).toBe("detail");
    expect(sorted.at(-1)).toBe(conversations[0]);
  });

  it("breaks equal message times by ID even when refresh input order and updatedAt change", () => {
    const a: Conversation = { id: "a", title: "A", updatedAt: 20, messages: [], messageSummary: { count: 1, latestMessageAt: 0 } };
    const b: Conversation = { ...a, id: "b", updatedAt: 30 };
    expect(sortConversationsForDisplay([b, a]).map(item => item.id)).toEqual(["a", "b"]);
    expect(sortConversationsForDisplay([{ ...a, updatedAt: 40 }, b]).map(item => item.id)).toEqual(["a", "b"]);
  });

  it("keeps manually placed conversations ahead of recency within a pin group", () => {
    const pinned = (id: string, manualOrder: number, updatedAt: number) =>
      ({ id, title: id, pinned: true, manualOrder, updatedAt, messages: [] }) as unknown as Conversation;
    const conversations = [pinned("recent", 0, 100), pinned("placed", 2, 10), pinned("other", 1, 50)];
    expect(sortConversationsForDisplay(conversations).map((item) => item.id)).toEqual(["other", "placed", "recent"]);
  });

  it("scopes drag moves to the same project and pin group and skips no-op drops", () => {
    const item = (id: string, projectId: string, pinned: boolean, updatedAt: number, manualOrder = 0) =>
      ({ id, title: id, projectId, pinned, manualOrder, updatedAt, messages: [] }) as unknown as Conversation;
    const conversations = [
      item("a1", "p1", false, 300),
      item("a2", "p1", false, 200),
      item("a3", "p1", false, 100),
      item("p1-pin", "p1", true, 50),
      item("b1", "p2", false, 400),
    ];
    expect(planConversationMove(conversations, "a2", "b1")).toBeUndefined();
    expect(planConversationMove(conversations, "a2", "p1-pin")).toBeUndefined();

    const moved = planConversationMove(conversations, "a3", "a1")!;
    expect(moved).toBeDefined();
    expect(sortConversationsForDisplay(moved.next.filter((entry) => entry.projectId === "p1")).map((entry) => entry.id))
      .toEqual(["p1-pin", "a3", "a1", "a2"]);
    expect(moved.changed.map((entry) => [entry.conversation.id, entry.order]))
      .toEqual([["a3", 1], ["a1", 2], ["a2", 3]]);
    // Other projects remain untouched.
    expect(moved.next.find((entry) => entry.id === "b1")?.manualOrder).toBe(0);
    // Dropping a3 right before a1 again is a no-op.
    expect(planConversationMove(moved.next, "a3", "a1")).toBeUndefined();
  });

  it("flushes unacknowledged local drafts before persisting manual orders", async () => {
    const draft = { id: "d1", title: "Draft", updatedAt: 100, messages: [] } as unknown as Conversation;
    const saved = { id: "s1", title: "Saved", updatedAt: 200, messages: [] } as unknown as Conversation;
    const acknowledged = new Map<string, Conversation>([["s1", saved]]);
    const events: string[] = [];
    const onError = vi.fn();
    await persistConversationOrderChanges({
      orderedUpdates: [{ conversation: draft, order: 1 }, { conversation: saved, order: 2 }],
      acknowledged,
      waitForIdle: async () => { events.push("idle"); },
      getConversations: () => [draft, saved],
      saveLocal: async (drafts) => { events.push(`save:${drafts.map((d) => d.id).join(",")}`); },
      setOrder: async (id, order) => { events.push(`order:${id}:${order}`); },
      onError,
    });
    expect(events).toEqual(["idle", "save:d1", "order:d1:1", "order:s1:2"]);
    expect(acknowledged.has("d1")).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });
});
