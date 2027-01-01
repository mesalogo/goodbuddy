import { describe, expect, it } from "vitest";
import {
  adjacentConversationViewLeaf,
  assignConversationViewLeaf,
  conversationViewBoundIds,
  conversationViewDividerRange,
  conversationViewLeaves,
  conversationViewPresetObstacle,
  conversationViewSplitObstacle,
  createConversationViewPreset,
  equalizeConversationViewSplit,
  fillConversationViewLeaves,
  measureConversationViewLayout,
  moveConversationViewDivider,
  parseConversationViewLayout,
  removeConversationViewLeaf,
  resizeConversationViewLayout,
  splitConversationViewLeaf,
  type ConversationViewNode,
} from "./conversation-view-layout";

const panel = { width: 1200, height: 800 };
const leafIds = (root: ConversationViewNode): string[] => conversationViewLeaves(root).map(leaf => leaf.id);
const leafIdAt = (root: ConversationViewNode, index: number): string => leafIds(root)[index]!;

describe("conversation view layout model", () => {
  it("creates a grid filled row by row with distinct leaves", () => {
    const layout = createConversationViewPreset(2, 2, ["a", "b", "c"]);
    expect(conversationViewLeaves(layout).map(leaf => leaf.conversationId)).toEqual(["a", "b", "c", undefined]);
    expect(new Set(leafIds(layout)).size).toBe(4);
    expect(measureConversationViewLayout(layout).cells.map(cell => cell.rect)).toEqual([
      { x: 0, y: 0, width: 0.5, height: 0.5 },
      { x: 0.5, y: 0, width: 0.5, height: 0.5 },
      { x: 0, y: 0.5, width: 0.5, height: 0.5 },
      { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
    ]);
  });

  it("creates the six-cell 2 by 3 preset row by row", () => {
    const layout = createConversationViewPreset(2, 3, ["a", "b", "c", "d", "e", "f"]);
    expect(conversationViewLeaves(layout).map(leaf => leaf.conversationId)).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(measureConversationViewLayout(layout).cells.every(cell =>
      cell.rect.width === 1 / 3 && cell.rect.height === 1 / 2,
    )).toBe(true);
  });

  it("never fills or assigns one conversation to two cells", () => {
    const layout = fillConversationViewLeaves(createConversationViewPreset(2, 2, ["a"]), ["a", "b", "b", "c"]);
    expect(conversationViewBoundIds(layout)).toEqual(["a", "b", "c"]);
    const moved = assignConversationViewLeaf(layout, leafIdAt(layout, 3), "a");
    expect(conversationViewLeaves(moved).map(leaf => leaf.conversationId)).toEqual([undefined, "b", "c", "a"]);
  });

  it("splits in half beside the original and keeps the other leaves", () => {
    const layout = createConversationViewPreset(1, 2, ["a", "b"]);
    const beside = splitConversationViewLeaf(layout, leafIdAt(layout, 0), "horizontal");
    expect(beside).toMatchObject({ sizes: [0.25, 0.25, 0.5] });
    expect(conversationViewLeaves(beside).map(leaf => leaf.conversationId)).toEqual(["a", undefined, "b"]);
    const nested = splitConversationViewLeaf(layout, leafIdAt(layout, 0), "vertical");
    expect(nested).toMatchObject({ sizes: [0.5, 0.5], children: [{ type: "split", direction: "vertical" }, { conversationId: "b" }] });
    expect(leafIds(nested)).toEqual(expect.arrayContaining(leafIds(layout)));
  });

  it("collapses a split with one child and only empties the last leaf", () => {
    const layout = createConversationViewPreset(1, 2, ["a", "b"]);
    const single = removeConversationViewLeaf(layout, leafIdAt(layout, 0));
    expect(single).toMatchObject({ type: "leaf", conversationId: "b" });
    const emptied = removeConversationViewLeaf(single, leafIdAt(single, 0));
    expect(emptied).toEqual({ type: "leaf", id: leafIdAt(single, 0) });
  });

  it("moves only the two neighbours of a divider and stops at the minimum size", () => {
    const layout = createConversationViewPreset(1, 3);
    const [first] = measureConversationViewLayout(layout).dividers;
    const moved = moveConversationViewDivider(layout, first!.key, 0.4, panel);
    const widths = measureConversationViewLayout(moved).cells.map(cell => cell.rect.width);
    expect(widths[0]).toBeCloseTo(0.4);
    expect(widths[2]).toBeCloseTo(1 / 3);
    const clamped = moveConversationViewDivider(layout, first!.key, 0, panel);
    expect(measureConversationViewLayout(clamped).cells[0]!.rect.width * panel.width).toBeCloseTo(280);
  });

  it("keeps nested cells at their minimum while an outer divider moves", () => {
    const base = createConversationViewPreset(1, 2);
    const layout = splitConversationViewLeaf(
      splitConversationViewLeaf(base, leafIdAt(base, 1), "vertical"), leafIdAt(base, 1), "horizontal");
    const outer = measureConversationViewLayout(layout).dividers.find(divider => divider.path.length === 0)!;
    expect(conversationViewDividerRange(layout, outer, { width: 1600, height: 800 })!.maximum * 1600).toBeCloseTo(1600 - 560);
    expect(conversationViewDividerRange(layout, outer, { width: 800, height: 800 })).toBeUndefined();
    expect(moveConversationViewDivider(layout, outer.key, 0.7, { width: 800, height: 800 })).toBe(layout);
  });

  it("equalizes one split without touching the others", () => {
    const layout = createConversationViewPreset(2, 2);
    const divider = measureConversationViewLayout(layout).dividers.find(item => item.path[0] === 0)!;
    const uneven = moveConversationViewDivider(layout, divider.key, 0.7, panel);
    expect(uneven).not.toEqual(layout);
    expect(equalizeConversationViewSplit(uneven, divider, panel)).toEqual(layout);
  });

  it("never evens out a cell below its minimum size", () => {
    const base = createConversationViewPreset(1, 2);
    // The right half holds two cells side by side, so it needs 560px of the 1000px.
    const nested = splitConversationViewLeaf(
      splitConversationViewLeaf(base, leafIdAt(base, 1), "vertical"), leafIdAt(base, 1), "horizontal");
    const [outer] = measureConversationViewLayout(nested).dividers.filter(divider => divider.path.length === 0);
    const widths = (width: number): number[] => {
      const evened = equalizeConversationViewSplit(nested, outer!, { width, height: 800 });
      return evened.type === "split" ? evened.sizes.map(size => Math.round(size * width)) : [];
    };
    expect(widths(1200)).toEqual([600, 600]);
    expect(widths(1000)).toEqual([440, 560]);
    expect(equalizeConversationViewSplit(nested, outer!, { width: 700, height: 800 })).toEqual(nested);
  });

  it("takes the sizes of a drag without undoing what happened to the cells meanwhile", () => {
    const layout = createConversationViewPreset(1, 2, ["a"]);
    const [divider] = measureConversationViewLayout(layout).dividers;
    const dragged = moveConversationViewDivider(layout, divider!.key, 0.4, panel);
    const filled = assignConversationViewLeaf(layout, leafIdAt(layout, 1), "b");
    const resized = resizeConversationViewLayout(filled, dragged);
    expect(conversationViewBoundIds(resized)).toEqual(["a", "b"]);
    expect(measureConversationViewLayout(resized).cells[0]!.rect.width).toBeCloseTo(0.4);
    const split = splitConversationViewLeaf(filled, leafIdAt(layout, 1), "horizontal");
    expect(resizeConversationViewLayout(split, dragged)).toBe(split);
  });

  it("names the dimension that prevents a split or a preset", () => {
    expect(conversationViewSplitObstacle({ width: 559, height: 400 }, "horizontal")).toBe("width");
    expect(conversationViewSplitObstacle({ width: 560, height: 239 }, "horizontal")).toBeUndefined();
    expect(conversationViewSplitObstacle({ width: 560, height: 239 }, "vertical")).toBe("height");
    expect(conversationViewPresetObstacle({ width: 839, height: 900 }, 3, 3)).toBe("width");
    expect(conversationViewPresetObstacle({ width: 840, height: 359 }, 3, 3)).toBe("height");
    expect(conversationViewPresetObstacle({ width: 840, height: 360 }, 3, 3)).toBeUndefined();
  });

  it("finds the neighbouring cell in each direction", () => {
    const layout = createConversationViewPreset(2, 2);
    const [topLeft, topRight, bottomLeft] = leafIds(layout);
    expect(adjacentConversationViewLeaf(layout, topLeft!, "ArrowRight")).toBe(topRight);
    expect(adjacentConversationViewLeaf(layout, topLeft!, "ArrowDown")).toBe(bottomLeft);
    expect(adjacentConversationViewLeaf(layout, topLeft!, "ArrowLeft")).toBeUndefined();
  });

  it("reads stored layouts, repairs repeats and rejects malformed ones", () => {
    const layout = createConversationViewPreset(2, 2, ["a", "b"]);
    expect(parseConversationViewLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
    const repaired = parseConversationViewLayout({
      type: "split", direction: "horizontal", sizes: [3, 1],
      children: [{ type: "leaf", conversationId: "a" }, { type: "leaf", conversationId: "a" }],
    })!;
    expect(repaired).toMatchObject({ sizes: [0.75, 0.25] });
    expect(conversationViewBoundIds(repaired)).toEqual(["a"]);
    expect(new Set(leafIds(repaired)).size).toBe(2);
    expect(parseConversationViewLayout({ type: "split" })).toBeUndefined();
    expect(parseConversationViewLayout({
      type: "split", direction: "horizontal", sizes: [1, 0], children: [{ type: "leaf" }, { type: "leaf" }],
    })).toBeUndefined();
  });
});
