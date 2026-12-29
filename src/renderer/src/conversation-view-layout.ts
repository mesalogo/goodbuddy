/**
 * Pure split-tree model of the conversation view panel.
 *
 * The tree is only a description: the panel renders its leaves as one flat list
 * of rectangles (see `measureConversationViewLayout`), so changing the tree
 * never moves a conversation to another React parent and never remounts it.
 */

export type ConversationViewDirection = "horizontal" | "vertical";

export type ConversationViewLeaf = {
  type: "leaf";
  id: string;
  conversationId?: string;
};

export type ConversationViewSplit = {
  type: "split";
  /** "horizontal" places children side by side, "vertical" stacks them. */
  direction: ConversationViewDirection;
  /** Fractions of the split, summing to 1. */
  sizes: number[];
  children: ConversationViewNode[];
};

export type ConversationViewNode = ConversationViewLeaf | ConversationViewSplit;

/** Fractions of the whole panel. */
export type ConversationViewRect = { x: number; y: number; width: number; height: number };

export type ConversationViewDivider = {
  key: string;
  path: number[];
  index: number;
  direction: ConversationViewDirection;
  /** Position on the divided axis, as a fraction of the panel. */
  position: number;
  /** Extent of the owning split. */
  bounds: ConversationViewRect;
};

export type ConversationViewSize = { width: number; height: number };

export const minimumConversationViewCell: Readonly<ConversationViewSize> = { width: 280, height: 120 };

/** Fractions come from divisions, so compare pixels with a little slack. */
const pixelTolerance = 0.5;

export function createConversationViewLeaf(conversationId?: string): ConversationViewLeaf {
  return { type: "leaf", id: crypto.randomUUID(), ...(conversationId ? { conversationId } : {}) };
}

export function equalSizes(count: number): number[] {
  return Array.from({ length: count }, () => 1 / count);
}

function normalizeSizes(sizes: readonly number[]): number[] {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return sizes.map(size => size / total);
}

function joinNodes(direction: ConversationViewDirection, children: ConversationViewNode[]): ConversationViewNode {
  const [only] = children;
  return children.length === 1 && only
    ? only
    : { type: "split", direction, sizes: equalSizes(children.length), children };
}

/** Builds a grid; the given conversations fill it row by row. */
export function createConversationViewPreset(
  rows: number,
  columns: number,
  conversationIds: readonly string[] = [],
): ConversationViewNode {
  return joinNodes("vertical", Array.from({ length: rows }, (_, row) =>
    joinNodes("horizontal", Array.from({ length: columns }, (__, column) =>
      createConversationViewLeaf(conversationIds[row * columns + column])))));
}

export function conversationViewLeaves(root: ConversationViewNode): ConversationViewLeaf[] {
  return root.type === "leaf" ? [root] : root.children.flatMap(conversationViewLeaves);
}

export function conversationViewBoundIds(root: ConversationViewNode): string[] {
  return conversationViewLeaves(root).flatMap(leaf => leaf.conversationId ? [leaf.conversationId] : []);
}

function mapLeaves(
  root: ConversationViewNode,
  update: (leaf: ConversationViewLeaf) => ConversationViewNode,
): ConversationViewNode {
  if (root.type === "leaf") return update(root);
  let changed = false;
  const children = root.children.map(child => {
    const next = mapLeaves(child, update);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

function bindLeaf(leaf: ConversationViewLeaf, conversationId: string | undefined): ConversationViewLeaf {
  if (leaf.conversationId === conversationId) return leaf;
  return { type: "leaf", id: leaf.id, ...(conversationId ? { conversationId } : {}) };
}

/** Puts a conversation in a leaf. A conversation is shown once, so any other leaf holding it is emptied. */
export function assignConversationViewLeaf(
  root: ConversationViewNode,
  leafId: string,
  conversationId: string,
): ConversationViewNode {
  if (!conversationViewLeaves(root).some(leaf => leaf.id === leafId)) return root;
  return mapLeaves(root, leaf => {
    if (leaf.id === leafId) return bindLeaf(leaf, conversationId);
    return leaf.conversationId === conversationId ? bindLeaf(leaf, undefined) : leaf;
  });
}

export function clearConversationViewLeaf(root: ConversationViewNode, leafId: string): ConversationViewNode {
  return mapLeaves(root, leaf => leaf.id === leafId ? bindLeaf(leaf, undefined) : leaf);
}

/** Empties leaves whose conversation no longer exists. */
export function pruneConversationViewLeaves(
  root: ConversationViewNode,
  exists: (conversationId: string) => boolean,
): ConversationViewNode {
  return mapLeaves(root, leaf =>
    leaf.conversationId && !exists(leaf.conversationId) ? bindLeaf(leaf, undefined) : leaf);
}

/** Fills empty leaves in reading order, skipping conversations that are already placed. */
export function fillConversationViewLeaves(
  root: ConversationViewNode,
  conversationIds: readonly string[],
): ConversationViewNode {
  const bound = new Set(conversationViewBoundIds(root));
  const remaining = [...new Set(conversationIds)].filter(id => !bound.has(id));
  return mapLeaves(root, leaf => leaf.conversationId ? leaf : bindLeaf(leaf, remaining.shift()));
}

/** Splits a leaf in half; the new half is always empty and follows the original. */
export function splitConversationViewLeaf(
  root: ConversationViewNode,
  leafId: string,
  direction: ConversationViewDirection,
  added: ConversationViewLeaf = createConversationViewLeaf(),
): ConversationViewNode {
  if (root.type === "leaf") {
    return root.id === leafId ? joinNodes(direction, [root, added]) : root;
  }
  const index = root.children.findIndex(child => child.type === "leaf" && child.id === leafId);
  if (index >= 0 && root.direction === direction) {
    const half = (root.sizes[index] ?? 0) / 2;
    return {
      ...root,
      sizes: root.sizes.flatMap((size, position) => position === index ? [half, half] : [size]),
      children: root.children.flatMap((child, position) => position === index ? [child, added] : [child]),
    };
  }
  const children = root.children.map(child => splitConversationViewLeaf(child, leafId, direction, added));
  return children.some((child, position) => child !== root.children[position]) ? { ...root, children } : root;
}

/** Removes a leaf and gives its space to its siblings. The last leaf is only emptied. */
export function removeConversationViewLeaf(root: ConversationViewNode, leafId: string): ConversationViewNode {
  if (root.type === "leaf") return root.id === leafId ? bindLeaf(root, undefined) : root;
  const index = root.children.findIndex(child => child.type === "leaf" && child.id === leafId);
  if (index >= 0) {
    const children = root.children.filter((_, position) => position !== index);
    const [only] = children;
    if (children.length === 1 && only) return only;
    return {
      ...root,
      sizes: normalizeSizes(root.sizes.filter((_, position) => position !== index)),
      children,
    };
  }
  const children = root.children.map(child => removeConversationViewLeaf(child, leafId));
  return children.some((child, position) => child !== root.children[position]) ? { ...root, children } : root;
}

export function measureConversationViewLayout(root: ConversationViewNode): {
  cells: { leaf: ConversationViewLeaf; rect: ConversationViewRect }[];
  dividers: ConversationViewDivider[];
} {
  const cells: { leaf: ConversationViewLeaf; rect: ConversationViewRect }[] = [];
  const dividers: ConversationViewDivider[] = [];
  const visit = (node: ConversationViewNode, rect: ConversationViewRect, path: number[]): void => {
    if (node.type === "leaf") {
      cells.push({ leaf: node, rect });
      return;
    }
    const horizontal = node.direction === "horizontal";
    let position = horizontal ? rect.x : rect.y;
    node.children.forEach((child, index) => {
      const extent = (node.sizes[index] ?? 0) * (horizontal ? rect.width : rect.height);
      visit(child, horizontal
        ? { ...rect, x: position, width: extent }
        : { ...rect, y: position, height: extent }, [...path, index]);
      position += extent;
      if (index < node.children.length - 1) {
        dividers.push({
          key: `${path.join(".")}:${index}`,
          path,
          index,
          direction: node.direction,
          position,
          bounds: rect,
        });
      }
    });
  };
  visit(root, { x: 0, y: 0, width: 1, height: 1 }, []);
  return { cells, dividers };
}

/** Smallest extent along an axis that keeps every leaf inside at its minimum, at the current ratios. */
function minimumExtent(node: ConversationViewNode, direction: ConversationViewDirection): number {
  if (node.type === "leaf") {
    return direction === "horizontal" ? minimumConversationViewCell.width : minimumConversationViewCell.height;
  }
  return Math.max(...node.children.map((child, index) => {
    const extent = minimumExtent(child, direction);
    return node.direction === direction ? extent / (node.sizes[index] ?? 1) : extent;
  }));
}

/** Smallest panel that shows the layout without squeezing a cell; anything smaller scrolls. */
export function minimumConversationViewSize(root: ConversationViewNode): ConversationViewSize {
  return {
    width: Math.ceil(minimumExtent(root, "horizontal") - pixelTolerance),
    height: Math.ceil(minimumExtent(root, "vertical") - pixelTolerance),
  };
}

function updateSplit(
  root: ConversationViewNode,
  path: readonly number[],
  update: (split: ConversationViewSplit) => ConversationViewSplit,
): ConversationViewNode {
  if (root.type === "leaf") return root;
  const [index, ...rest] = path;
  if (index === undefined) return update(root);
  return {
    ...root,
    children: root.children.map((child, position) => position === index ? updateSplit(child, rest, update) : child),
  };
}

/** The positions a divider may take, as fractions of the panel; undefined when neither side can give way. */
export function conversationViewDividerRange(
  root: ConversationViewNode,
  divider: ConversationViewDivider,
  panel: ConversationViewSize,
): { minimum: number; maximum: number } | undefined {
  let split: ConversationViewNode | undefined = root;
  for (const step of divider.path) split = split?.type === "split" ? split.children[step] : undefined;
  if (split?.type !== "split") return undefined;
  const before = split.children[divider.index];
  const after = split.children[divider.index + 1];
  if (!before || !after) return undefined;
  const horizontal = divider.direction === "horizontal";
  const pixels = horizontal ? panel.width : panel.height;
  const extent = horizontal ? divider.bounds.width : divider.bounds.height;
  if (pixels <= 0) return undefined;
  const start = divider.position - (split.sizes[divider.index] ?? 0) * extent;
  const end = divider.position + (split.sizes[divider.index + 1] ?? 0) * extent;
  const minimum = start + minimumExtent(before, divider.direction) / pixels;
  const maximum = end - minimumExtent(after, divider.direction) / pixels;
  return minimum <= maximum ? { minimum, maximum } : undefined;
}

/** Moves one divider to a panel position; only its two neighbours change size. */
export function moveConversationViewDivider(
  root: ConversationViewNode,
  key: string,
  position: number,
  panel: ConversationViewSize,
): ConversationViewNode {
  const divider = measureConversationViewLayout(root).dividers.find(item => item.key === key);
  const range = divider && conversationViewDividerRange(root, divider, panel);
  if (!divider || !range) return root;
  const extent = divider.direction === "horizontal" ? divider.bounds.width : divider.bounds.height;
  const change = (Math.min(Math.max(position, range.minimum), range.maximum) - divider.position) / extent;
  if (!change) return root;
  return updateSplit(root, divider.path, split => ({
    ...split,
    sizes: split.sizes.map((size, index) =>
      index === divider.index ? size + change : index === divider.index + 1 ? size - change : size),
  }));
}

/** Evens out a split; a child that needs more than an equal share keeps its minimum. */
export function equalizeConversationViewSplit(
  root: ConversationViewNode,
  divider: Pick<ConversationViewDivider, "path" | "bounds">,
  panel: ConversationViewSize,
): ConversationViewNode {
  return updateSplit(root, divider.path, split => {
    const extent = split.direction === "horizontal"
      ? divider.bounds.width * panel.width : divider.bounds.height * panel.height;
    const minimums = split.children.map(child => minimumExtent(child, split.direction) / extent);
    const kept = new Set<number>();
    for (;;) {
      const rest = minimums.reduce((left, minimum, index) => kept.has(index) ? left - minimum : left, 1);
      const share = rest / (minimums.length - kept.size);
      const short = minimums.findIndex((minimum, index) => !kept.has(index) && minimum > share + 1e-6);
      if (short < 0) return { ...split, sizes: minimums.map((minimum, index) => kept.has(index) ? minimum : share) };
      // Nothing to even out when the split has no more than its minimum.
      if (kept.size === minimums.length - 1) return split;
      kept.add(short);
    }
  });
}

/** Takes the sizes of another version of the same splits; a layout whose cells changed meanwhile stays as it is. */
export function resizeConversationViewLayout(root: ConversationViewNode, sized: ConversationViewNode): ConversationViewNode {
  const visit = (node: ConversationViewNode, source: ConversationViewNode | undefined): ConversationViewNode | undefined => {
    if (node.type === "leaf") return source?.type === "leaf" && source.id === node.id ? node : undefined;
    if (source?.type !== "split" || source.direction !== node.direction || source.children.length !== node.children.length) return undefined;
    const children = node.children.map((child, index) => visit(child, source.children[index]));
    return children.every(child => child !== undefined) ? { ...node, sizes: source.sizes, children } : undefined;
  };
  return visit(root, sized) ?? root;
}

/** Which dimension is too small to split a cell, or undefined when it can be split. */
export function conversationViewSplitObstacle(
  cell: ConversationViewSize,
  direction: ConversationViewDirection,
): "width" | "height" | undefined {
  if (direction === "horizontal") {
    return cell.width + pixelTolerance < minimumConversationViewCell.width * 2 ? "width" : undefined;
  }
  return cell.height + pixelTolerance < minimumConversationViewCell.height * 2 ? "height" : undefined;
}

export function conversationViewPresetObstacle(
  panel: ConversationViewSize,
  rows: number,
  columns: number,
): "width" | "height" | undefined {
  if (panel.width + pixelTolerance < minimumConversationViewCell.width * columns) return "width";
  return panel.height + pixelTolerance < minimumConversationViewCell.height * rows ? "height" : undefined;
}

/** The nearest cell in a direction, preferring the one that overlaps most. */
export function adjacentConversationViewLeaf(
  root: ConversationViewNode,
  leafId: string,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
): string | undefined {
  const { cells } = measureConversationViewLayout(root);
  const from = cells.find(cell => cell.leaf.id === leafId)?.rect;
  if (!from) return undefined;
  const slack = 1e-6;
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  const forward = key === "ArrowRight" || key === "ArrowDown";
  let best: { id: string; distance: number; overlap: number } | undefined;
  for (const { leaf, rect } of cells) {
    if (leaf.id === leafId) continue;
    const distance = horizontal
      ? forward ? rect.x - (from.x + from.width) : from.x - (rect.x + rect.width)
      : forward ? rect.y - (from.y + from.height) : from.y - (rect.y + rect.height);
    const overlap = horizontal
      ? Math.min(from.y + from.height, rect.y + rect.height) - Math.max(from.y, rect.y)
      : Math.min(from.x + from.width, rect.x + rect.width) - Math.max(from.x, rect.x);
    if (distance < -slack || overlap <= slack) continue;
    if (!best || distance < best.distance - slack ||
      (Math.abs(distance - best.distance) <= slack && overlap > best.overlap + slack)) {
      best = { id: leaf.id, distance, overlap };
    }
  }
  return best?.id;
}

/** Reads a stored layout. Unknown shapes give undefined; repeated conversations are kept once. */
export function parseConversationViewLayout(value: unknown): ConversationViewNode | undefined {
  const seenConversations = new Set<string>();
  const seenLeaves = new Set<string>();
  const visit = (input: unknown): ConversationViewNode | undefined => {
    if (!input || typeof input !== "object") return undefined;
    const node = input as Record<string, unknown>;
    if (node.type === "leaf") {
      const leaf = createConversationViewLeaf();
      if (typeof node.id === "string" && node.id && !seenLeaves.has(node.id)) leaf.id = node.id;
      seenLeaves.add(leaf.id);
      if (typeof node.conversationId === "string" && node.conversationId && !seenConversations.has(node.conversationId)) {
        leaf.conversationId = node.conversationId;
        seenConversations.add(node.conversationId);
      }
      return leaf;
    }
    if (node.type !== "split" || (node.direction !== "horizontal" && node.direction !== "vertical")) return undefined;
    const { sizes, children: inputs } = node;
    if (!Array.isArray(inputs) || !Array.isArray(sizes) || inputs.length < 2 || inputs.length !== sizes.length) return undefined;
    if (!sizes.every((size): size is number => typeof size === "number" && Number.isFinite(size) && size > 0)) return undefined;
    const children: ConversationViewNode[] = [];
    for (const child of inputs) {
      const parsed = visit(child);
      if (!parsed) return undefined;
      children.push(parsed);
    }
    return { type: "split", direction: node.direction, sizes: normalizeSizes(sizes), children };
  };
  return visit(value);
}
