import type { WorkbarTabInstance } from '../../shared/workbar-contracts'

/**
 * Whether a tab belongs in the cell of a conversation: tabs bound to another
 * conversation or project stay out, everything else is shared by all cells.
 */
export function isWorkbarTabOf(
  { targetRef }: WorkbarTabInstance,
  conversationId: string,
  projectId: string | undefined
): boolean {
  if (targetRef?.type === 'conversation') return targetRef.conversationId === conversationId
  if (targetRef?.type === 'project') return targetRef.projectId === projectId
  return true
}
