/** Automatic continuations allowed for one user request. */
export const OPENCODE_OUTPUT_LIMIT_CONTINUATIONS = 2

export const opencodeOutputLimitNotice =
  '[Your previous reply hit the output token limit while a tool call was still being written. That tool call was never executed and changed nothing. Continue the same task now with smaller tool calls: for a large file, write a short skeleton first, then add the remaining content in several separate edits. Do not resend the whole content in one call.]'

export const opencodeOutputLimitError =
  `模型输出达到上限，工具参数未生成完整，工具未执行；已自动续跑 ${OPENCODE_OUTPUT_LIMIT_CONTINUATIONS} 次仍未完成。请让模型先写文件骨架，再分段补充内容`

/**
 * Finds tool calls cut off by the output token limit in a Session's latest
 * reply. OpenCode reports them only as "Tool execution aborted", the same text
 * it uses for cancelled tools that already ran, so the finish reason and the
 * tool's own history decide.
 *
 * Keep this function self-contained: the remote OpenCode plugin embeds its
 * source text.
 */
export function createOpenCodeOutputLimitTracker(sessionId: string) {
  let messageId: string | undefined
  let limited = false
  const calls = new Map<string, 'pending' | 'started' | 'interrupted'>()
  return {
    update(event: { type: string; properties: unknown }): void {
      const { info, part } = event.properties as {
        info?: {
          id: string; sessionID: string; role: string
          finish?: string; error?: unknown; summary?: unknown
        }
        part?: {
          sessionID?: string; messageID?: string; type: string; callID?: string
          state?: { status: string; metadata?: { interrupted?: unknown } }
        }
      }
      if (event.type === 'message.updated' && info?.sessionID === sessionId && info.role === 'assistant') {
        if (info.id !== messageId) calls.clear()
        messageId = info.id
        limited = info.finish === 'length' && !info.error && info.summary !== true
      } else if (
        event.type === 'message.part.updated' && part?.type === 'tool' && part.callID && part.state &&
        part.sessionID === sessionId && messageId !== undefined && part.messageID === messageId
      ) {
        const previous = calls.get(part.callID)
        calls.set(part.callID, previous === 'started' ? 'started'
          : part.state.status === 'pending' ? 'pending'
          : part.state.status === 'error' && part.state.metadata?.interrupted === true ? 'interrupted'
          : 'started')
      }
    },
    /** Returns the unexecuted calls once; empty when continuing is not safe. */
    take(): string[] {
      if (!limited || [...calls.values()].some(state => state !== 'interrupted')) return []
      const interrupted = [...calls.keys()]
      calls.clear()
      messageId = undefined
      limited = false
      return interrupted
    }
  }
}
