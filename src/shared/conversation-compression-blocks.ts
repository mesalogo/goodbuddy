import type { ConversationMessageBlock } from './assistant-contracts'

export type ConversationCompressionScope = 'conversation' | 'agent-run'

/**
 * Places the divider of a context compression between the output produced
 * before it and the output that follows. A message keeps one divider per
 * scope (see the markers), so the block of that scope is moved, not added.
 *
 * - `start`: the compression begins now, after everything streamed so far;
 *   the block moves to the end.
 * - `settle`: the compression finished or failed; the block stays where it
 *   started, or is appended when its start was never recorded.
 */
export function placeConversationCompressionBlock(
  blocks: ConversationMessageBlock[] | undefined,
  scope: ConversationCompressionScope,
  mode: 'start' | 'settle'
): ConversationMessageBlock[] | undefined {
  if (!blocks) return blocks
  const index = blocks.findIndex(block => block.type === 'compression' && block.scope === scope)
  if (index >= 0 && (mode === 'settle' || index === blocks.length - 1)) return blocks
  const existing = index >= 0 ? blocks[index]! : undefined
  return [
    ...blocks.filter((_, position) => position !== index),
    existing ?? { id: crypto.randomUUID(), type: 'compression', scope }
  ]
}
