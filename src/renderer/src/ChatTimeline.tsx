import { AttachmentResultButton } from './AttachmentResultButton'
import { referencedMessagePresentation } from './external-references'
import { MessageDocumentReferences } from './MessageDocumentReferences'
import { ToolOutputReader } from './ToolOutputReader'
import { AttachmentActions, AttachmentStatus } from './AttachmentActions'
import { MessageExpansionScope, useMessageExpansion } from './message-expansion'
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  CircleUserRound,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Folder,
  Library,
  ClockFading,
  LoaderCircle,
  Pencil,
  ShieldCheck,
  UserRound,
  XCircle
} from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImageOperationStatus } from './ImageOperationStatus'
import type { ImageOperation } from '../../shared/image-generation-contracts'
import type { RuntimeChecklist } from '../../shared/runtime-checklist'
import type {
  AgentEvent,
  AgentQuestionAnswer,
  KnowledgeSearchReference
} from '../../shared/contracts'
import type {
  AssistantArtifact,
  ConversationAttachment,
  ConversationContextCompressionMarker,
  ConversationMessage,
  ConversationMessageBlock,
  ConversationSubagentActivity,
  ConversationToolActivity
} from '../../shared/assistant-contracts'
import { AgentQuestionCard } from './AgentQuestionCard'
import { ChannelIcon } from './ChannelIcon'
import { platformToolCard } from './platform-tool-card'
import './platform-tool-card.css'
import { MarkdownRenderer } from './MarkdownRenderer'
import { useLiveMessage } from './live-message-store'
import { formatMessageTime, type TimeFormatLocale } from './time-format'
import { formatCompactTokens } from './token-format'
import { isCancelledMessage } from './message-terminal-status'
import type { MessageWindowSegment } from './chat-message-window'


export type ToolActivity = ConversationToolActivity

export type SubagentActivity = ConversationSubagentActivity

export type KnowledgeRetrievalStatus = Omit<
  Extract<AgentEvent, { type: 'knowledge-retrieval' }>,
  'requestId' | 'type'
>

export type Message = {
  id: string
  queueItemId?: ConversationMessage['queueItemId']
  copiedFromMessageId?: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  blocks?: ConversationMessageBlock[]
  displayCaptureTruncated?: boolean
  createdAt: number
  state: 'streaming' | 'complete' | 'error'
  terminalStatus?: ConversationMessage['terminalStatus']
  status?: string
  /** Remote attachment upload in progress. Renderer only, never persisted. */
  uploadPercent?: number
  runtimeChecklist?: RuntimeChecklist
  contextCompression?: ConversationMessage['contextCompression']
  contextCompressions?: ConversationMessage['contextCompressions']
  tools?: ToolActivity[]
  subagents?: SubagentActivity[]
  expert?: ConversationMessage['expert']
  approval?: {
    id: string
    taskId?: string
    title: string
    description: string
    toolName?: string
    argumentSummary?: string
    allowPermanent?: boolean
  }
  pendingQuestions?: Extract<AgentEvent, { type: 'question' }>[]
  answeredQuestions?: ConversationMessage['answeredQuestions']
  sources?: string[]
  sourceReferences?: KnowledgeSearchReference[]
  knowledgeRetrieval?: KnowledgeRetrievalStatus
  artifactIds?: string[]
  imageOperations?: ConversationMessage['imageOperations']
  imageSourceArtifactIds?: string[]
  imageContextNotice?: ConversationMessage['imageContextNotice']
  task?: ConversationMessage['task']
  attachments?: ConversationAttachment[]
  workingDirectories?: string[]
}

export type ImageViewerItem = {
  src: string
  title: string
}

type MessageBlockRenderItem =
  | {
      kind: 'block'
      block: Extract<
        ConversationMessageBlock,
        { type: 'text' | 'reasoning' }
      >
    }
  | {
      kind: 'tools'
      id: string
      tools: ToolActivity[]
    }
  | {
      kind: 'subagents'
      id: string
      childTaskIds: string[]
    }
  | {
      kind: 'question'
      id: string
      questionId: string
    }
  | {
      kind: 'compression'
      id: string
      scope: 'conversation' | 'agent-run'
    }

function groupMessageBlocks(
  blocks: ConversationMessageBlock[]
): MessageBlockRenderItem[] {
  const items: MessageBlockRenderItem[] = []
  for (const block of blocks) {
    if (block.type === 'question') {
      items.push({ kind: 'question', id: block.id, questionId: block.questionId })
      continue
    }
    if (block.type === 'compression') {
      items.push({ kind: 'compression', id: block.id, scope: block.scope })
      continue
    }
    if (block.type === 'subagent') {
      const previous = items.at(-1)
      if (previous?.kind === 'subagents') {
        previous.childTaskIds.push(block.childTaskId)
      } else {
        items.push({
          kind: 'subagents',
          id: block.id,
          childTaskIds: [block.childTaskId]
        })
      }
      continue
    }
    if (block.type !== 'tool') {
      items.push({ kind: 'block', block })
      continue
    }
    const previous = items.at(-1)
    if (previous?.kind === 'tools') {
      previous.tools.push(block.tool)
    } else {
      items.push({
        kind: 'tools',
        id: block.id,
        tools: [block.tool]
      })
    }
  }
  return items
}

function formatAttachmentSize(size: number): string {
  return `${Math.max(1, Math.ceil(size / 1024))} KB`
}

function MessageReasoning({
  expansionId = 'reasoning',
  content,
  streaming
}: {
  expansionId?: string
  content: string
  streaming: boolean
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const contentRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useMessageExpansion(expansionId, streaming)

  useEffect(() => {
    if (!streaming || !contentRef.current) {
      return
    }
    contentRef.current.scrollTo({
      top: contentRef.current.scrollHeight,
      behavior: 'auto'
    })
  }, [content, streaming])

  return (
    <details className="message-reasoning" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>
        {streaming
          ? t('chat.reasoning.streaming')
          : t('chat.reasoning.complete')}
      </summary>
      <div
        className="markdown-content message-reasoning__content"
        ref={contentRef}
      >
        <MarkdownRenderer>{content}</MarkdownRenderer>
      </div>
    </details>
  )
}

type CopyContent = (content: string, kind?: 'tool') => Promise<boolean>

const ToolDetail = memo(function ToolDetail({ label, content, formatJson = false, onCopy }: {
  label: string
  content: string
  formatJson?: boolean
  onCopy: CopyContent
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const display = useMemo(() => {
    if (formatJson) {
      try {
        return JSON.stringify(JSON.parse(content), null, 2)
      } catch {
        // Truncated JSON and plain-text arguments remain readable as received.
      }
    }
    return content
  }, [content, formatJson])

  return (
    <section className="tool-detail" aria-label={label}>
      <header className="tool-detail__toolbar">
        <strong>{label}</strong>
        <button type="button" aria-label={t('chat.tools.copy', { label })} onClick={() => { void onCopy(content, 'tool') }}>
          <Copy aria-hidden="true" size={13} />
          {t('chat.tools.copyAction')}
        </button>
      </header>
      <pre tabIndex={0} aria-label={label}>
        {display}
      </pre>
    </section>
  )
})

const ToolExecutionRow = memo(function ToolExecutionRow({ onCopy, expansionId, conversationId, ...tool }: Pick<
  ToolActivity, 'name' | 'summary' | 'state' | 'input' | 'output' | 'error' | 'outputReferences'
> & {
  conversationId: string
  expansionId: string
  onCopy: CopyContent
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const [expanded, setExpanded] = useMessageExpansion(`tool:${expansionId}`)
  const [inputExpanded, setInputExpanded] = useMessageExpansion(`tool-input:${expansionId}`)
  const summary = tool.summary.trim()
  // Only suppress known boilerplate; recovery hints and custom summaries remain visible.
  const summaryIdentity = summary.replace(
    /^(?:(?:OpenCode|Continue|DeepSeek Harness|Pi|远端 Runtime) 工具|直连模型工具(?:已完成|执行失败)?|正在执行直连模型工具)\s*[:：]\s*/u,
    ''
  )
  const hasSummary = summary.length > 0 && summaryIdentity !== tool.name.trim()
  const StateIcon = tool.state === 'running' ? LoaderCircle
    : tool.state === 'pending' ? Clock3
      : tool.state === 'completed' ? Check : XCircle
  return (
    <li>
      <details
        open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}
        className={`tool-execution tool-execution--${tool.state}`}
      >
        <summary>
          <ChevronRight aria-hidden="true" size={14} className="tool-execution__chevron" />
          <span className="tool-execution__identity">
            <strong title={tool.name}>{tool.name}</strong>
            {hasSummary && <span title={tool.summary}>{tool.summary}</span>}
          </span>
          <small
            aria-label={t(`chat.tools.states.${tool.state}`)}
            title={t(`chat.tools.states.${tool.state}`)}
            className="tool-execution__status"
          >
            <StateIcon aria-hidden="true" size={13} />
            {(tool.state === 'failed' || tool.state === 'recoverable' || tool.state === 'cancelled') && t(`chat.tools.states.${tool.state}`)}
          </small>
        </summary>
        <div className="tool-execution__details">
          {hasSummary && <p className="tool-execution__full-summary">{tool.summary}</p>}
          {tool.error && (
            <div className="tool-execution__error">
              <ToolDetail label={t('chat.tools.error')} content={tool.error} onCopy={onCopy} />
            </div>
          )}
          {tool.output ? (
            <ToolDetail label={t('chat.tools.output')} content={tool.output} onCopy={onCopy} />
          ) : !tool.error && (
            <p>{t(tool.state === 'running' ? 'chat.tools.waitingOutput'
              : tool.state === 'pending' ? 'chat.tools.waitingStart'
                : tool.state === 'completed' ? 'chat.tools.emptyOutput' : 'chat.tools.noDetails')}</p>
          )}
          {tool.input && (
            <details className="tool-execution__input" open={inputExpanded} onToggle={event => setInputExpanded(event.currentTarget.open)}>
              <summary>{t('chat.tools.input')}</summary>
              <ToolDetail label={t('chat.tools.input')} content={tool.input} formatJson onCopy={onCopy} />
            </details>
          )}
          {tool.outputReferences?.map((reference, index) => <ToolOutputReader
            key={`${conversationId}:${reference.handle}`} conversationId={conversationId}
            reference={reference} index={index + 1} onCopy={onCopy} />)}
        </div>
      </details>
      {tool.error && (
        <p className="tool-execution__error-preview" title={tool.error}>{tool.error}</p>
      )}
      <PlatformToolResult tool={tool} />
    </li>
  )
})

/** Feishu and WeCom calls: what was read or changed, a link, and the undo hint for writes. */
function PlatformToolResult({ tool }: { tool: Pick<ToolActivity, 'name' | 'state' | 'input' | 'output'> }): React.JSX.Element | null {
  const { t } = useTranslation('app')
  const card = useMemo(() => platformToolCard(tool), [tool])
  if (!card) return null
  const platform = t(`chat.platformTools.providers.${card.provider}`)
  const object = t(`chat.platformTools.objects.${card.object}`, { defaultValue: card.object })
  const heading = card.write
    ? t('chat.platformTools.wrote', { platform, object, action: card.action ?? '' })
    : t('chat.platformTools.read', { platform, object })
  return (
    <div className={`platform-tool-card platform-tool-card--${card.write ? 'write' : 'read'}`}>
      <span className="platform-tool-card__heading">
        <ChannelIcon channel={card.provider} size={14} />
        <strong>{heading}</strong>
        {card.count !== undefined && <small>{t('chat.platformTools.count', { count: card.count })}</small>}
      </span>
      {(card.title || card.url) && (
        <span className="platform-tool-card__target">
          {card.title && <span title={card.title}>{card.title}</span>}
          {card.url && (
            <a href={card.url} rel="noreferrer" target="_blank">
              <ExternalLink aria-hidden="true" size={12} />
              {t('chat.platformTools.open')}
            </a>
          )}
        </span>
      )}
      {card.write && <small className="platform-tool-card__hint">{t(`chat.platformTools.undo.${card.provider}`)}</small>}
    </div>
  )
}

function ToolExecutionList({
  conversationId,
  tools,
  onCopy
}: {
  conversationId: string
  tools: ToolActivity[]
  onCopy: CopyContent
}): React.JSX.Element {
  const { t } = useTranslation('app')

  return (
    <section
      aria-label={t('chat.tools.region', { count: tools.length })}
      className="tool-execution-list"
    >
      <ol>
        {tools.map((tool) => (
          <ToolExecutionRow
            conversationId={conversationId}
            key={tool.callId ?? tool.name}
            expansionId={tool.callId ?? tool.name}
            name={tool.name}
            summary={tool.summary}
            state={tool.state}
            input={tool.input}
            output={tool.output}
            outputReferences={tool.outputReferences}
            error={tool.error}
            onCopy={onCopy}
          />
        ))}
      </ol>
    </section>
  )
}

const SubagentStatusCard = memo(function SubagentStatusCard({
  conversationId,
  renderHtml,
  subagent,
  questionFormId,
  onCopy
}: {
  conversationId: string
  renderHtml: boolean
  subagent: SubagentActivity
  questionFormId?: string
  onCopy: CopyContent
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const [expanded, setExpanded] = useMessageExpansion('subagent')
  const StateIcon =
    subagent.state === 'completed'
      ? CheckCircle2
      : subagent.state === 'running'
        ? LoaderCircle
        : subagent.state === 'queued'
          ? Clock3
          : XCircle
  const actor =
    'actor' in subagent
      ? subagent.actor
      : {
          kind: 'expert' as const,
          expertId: subagent.expertId,
          expertName: subagent.expertName
        }
  const actorLabel =
    actor.kind === 'direct-model'
      ? t('chat.subagents.directModelLabel')
      : actor.expertName
  const source =
    actor.kind === 'direct-model'
      ? t('chat.subagents.directModel')
      : subagent.routingMode === 'smart'
      ? t('chat.subagents.smart')
      : subagent.routingMode === 'native'
        ? t('chat.subagents.native')
        : t('chat.subagents.manual')
  const progress = subagent.progress?.filter((block, index, blocks) =>
    !(
      subagent.state === 'completed' &&
      index === blocks.length - 1 &&
      block.type === 'text' &&
      block.content.trim() === subagent.output?.trim()
    )
  )

  return (
    <details
      className={`subagent-status-card subagent-status-card--${subagent.state}`}
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <span className="subagent-status-card__identity">
          <span className="subagent-status-card__heading">
            <span className="subagent-status-card__badge">
              <Bot aria-hidden="true" size={13} />
              {t('chat.subagents.badge')}
            </span>
            <strong>{actorLabel}</strong>
          </span>
          {subagent.reason && (
            <span className="subagent-status-card__task">
              <small>{t('chat.subagents.task')}</small>
              <span>{subagent.reason}</span>
            </span>
          )}
          <small className="subagent-status-card__source">
            {source}
          </small>
        </span>
        <span
          aria-label={questionFormId ? t('chat.status.waitingForAnswer') : t(`chat.subagents.states.${subagent.state}`)}
          className={`subagent-status-card__status subagent-status-card__status--${subagent.state}`}
        >
          <StateIcon aria-hidden="true" size={14} />
          {questionFormId ? t('chat.status.waitingForAnswer') : t(`chat.subagents.states.${subagent.state}`)}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="subagent-status-card__chevron"
          size={15}
        />
      </summary>
      {expanded && (
        <div className="subagent-status-card__details">
          {questionFormId && (
            <button className="secondary-button" type="button" onClick={(event) => {
              const form = event.currentTarget.ownerDocument.getElementById(questionFormId)
              form?.scrollIntoView({ block: 'center' })
              form?.focus({ preventScroll: true })
            }}>
              {t('workspace:question.locate')}
            </button>
          )}
          {progress && progress.length > 0 && (
            <section aria-label={t('chat.subagents.progress')}>
              <strong>{t('chat.subagents.progress')}</strong>
              <div className="subagent-status-card__progress">
                {groupMessageBlocks(progress).map((item) =>
                  item.kind === 'tools' ? (
                    <ToolExecutionList conversationId={conversationId} key={item.id} onCopy={onCopy} tools={item.tools.map((tool) =>
                      (tool.state === 'pending' || tool.state === 'running') &&
                      subagent.state !== 'queued' && subagent.state !== 'running'
                        ? { ...tool, state: subagent.state === 'cancelled' ? 'cancelled' : 'interrupted' }
                        : tool
                    )} />
                  ) : item.kind === 'subagents' || item.kind === 'question' || item.kind === 'compression' ? null
                    : item.block.type === 'reasoning' ? (
                      <MessageReasoning
                        key={item.block.id}
                        expansionId={`reasoning:${item.block.id}`}
                        content={item.block.content}
                        streaming={false}
                      />
                    ) : item.block.type === 'text' ? (
                      <div key={item.block.id} className="markdown-content">
                        <MarkdownRenderer>{item.block.content}</MarkdownRenderer>
                      </div>
                    ) : null
                )}
              </div>
            </section>
          )}
          {subagent.output ? (
            <section aria-label={t('chat.subagents.finalOutput')}>
              <strong>{t('chat.subagents.finalOutput')}</strong>
              <div className="markdown-content">
                <MarkdownRenderer
                  renderHtml={
                    renderHtml && subagent.state === 'completed'
                  }
                >
                  {subagent.output}
                </MarkdownRenderer>
              </div>
            </section>
          ) : !subagent.progress?.length ? (
            <p>{t('chat.subagents.noOutput')}</p>
          ) : null}
          {subagent.error &&
            (subagent.state === 'failed' ||
              subagent.state === 'cancelled') && (
              <section className="subagent-status-card__error">
                <strong>{t('chat.subagents.error')}</strong>
                <p>{subagent.error}</p>
              </section>
            )}
          {subagent.outputReference && <ToolOutputReader
            key={`${conversationId}:${subagent.outputReference.handle}`} conversationId={conversationId}
            reference={subagent.outputReference} index={1} onCopy={onCopy} />}
        </div>
      )}
    </details>
  )
})

function SubagentStatusList({
  conversationId,
  renderHtml,
  subagents,
  pendingQuestions,
  questionFormId,
  onCopy
}: {
  conversationId: string
  renderHtml: boolean
  subagents: SubagentActivity[]
  pendingQuestions?: Message['pendingQuestions']
  questionFormId?: string
  onCopy: CopyContent
}): React.JSX.Element {
  const { t } = useTranslation('app')

  return (
    <section
      aria-label={t('chat.subagents.region')}
      className="subagent-status-list"
    >
      {subagents.map((subagent) => (
        <MessageExpansionScope key={subagent.childTaskId} id={`subagent:${subagent.childTaskId}`}><SubagentStatusCard
          conversationId={conversationId}
          renderHtml={renderHtml}
          subagent={subagent}
          questionFormId={pendingQuestions?.some((question) => question.childTaskId === subagent.childTaskId) ? questionFormId : undefined}
          onCopy={onCopy}
        /></MessageExpansionScope>
      ))}
    </section>
  )
}

type ChatMessageRowProps = {
  onEditMessage?: (conversationId: string, messageId: string) => void
  onOpenWorkspaceFile?: (href: string) => boolean
  onAddToNote?: (conversationId: string, message: Message, trigger: HTMLElement) => void
  onOpenImageModelSettings?: () => void
  onReselectImageSources?: (operation: ImageOperation) => void
  onEditImage?: (artifact: AssistantArtifact) => void
  artifactById: ReadonlyMap<string, AssistantArtifact>
  canRetry: boolean
  conversationId: string
  greeting: boolean
  locale: TimeFormatLocale
  message: Message
  renderAssistantHtml?: boolean
  onArticleRef: (messageId: string, element: HTMLElement | null) => void
  onCopyMessage: CopyContent
  onDownloadImage: (item: ImageViewerItem) => void
  onOpenCitationContext: (
    reference: KnowledgeSearchReference
  ) => Promise<void>
  onOpenCitationSource: (
    reference: KnowledgeSearchReference
  ) => Promise<void>
  onOpenImage: (item: ImageViewerItem, trigger: HTMLElement) => void
  onRespondQuestion: (
    conversationId: string,
    messageId: string,
    questionId: string,
    answers?: AgentQuestionAnswer[]
  ) => Promise<void>
  onRetry: (content: string) => void
  retryContent?: string
}

function ChatMessageRowView({
  onEditMessage,
  onOpenWorkspaceFile,
  onAddToNote,
  onOpenImageModelSettings,
  onReselectImageSources,
  onEditImage,
  artifactById,
  canRetry,
  conversationId,
  greeting,
  locale,
  message,
  renderAssistantHtml = false,
  onArticleRef,
  onCopyMessage,
  onDownloadImage,
  onOpenCitationContext,
  onOpenCitationSource,
  onOpenImage,
  onRespondQuestion,
  onRetry,
  retryContent
}: ChatMessageRowProps): React.JSX.Element {
  const { t } = useTranslation('app')
  const [copied, setCopied] = useState(false)
  const presentation = useMemo(() => message.role === 'user'
    ? referencedMessagePresentation(message.content)
    : { body: message.content, references: [] }, [message.role, message.content])
  const [citationsExpanded, setCitationsExpanded] = useMessageExpansion('citations')
  const copyResetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(copyResetTimer.current), [])

  const copyReply = async (): Promise<void> => {
    const success = await onCopyMessage(greeting ? t('conversation.greeting') : presentation.body)
    clearTimeout(copyResetTimer.current)
    setCopied(success)
    if (success) {
      copyResetTimer.current = setTimeout(() => setCopied(false), 3000)
    }
  }
  const imageArtifactIds = useMemo(() => [...new Set([
    ...(message.artifactIds ?? []),
    ...(message.imageOperations?.flatMap(operation => operation.artifactIds) ?? [])
  ])], [message.artifactIds, message.imageOperations])
  const compressionMarkers =
    message.contextCompressions ??
    (message.contextCompression ? [message.contextCompression] : [])
  const subagentsById = useMemo(() => new Map(
    (message.subagents ?? []).map((subagent) => [
      subagent.childTaskId,
      subagent
    ])
  ), [message.subagents])
  const orderedSubagentIds = useMemo(() => new Set(
    message.blocks
      ?.filter((block) => block.type === 'subagent')
      .map((block) => block.childTaskId)
  ), [message.blocks])
  const unorderedSubagents = useMemo(() => message.subagents?.filter(
    (subagent) => !orderedSubagentIds.has(subagent.childTaskId)
  ), [message.subagents, orderedSubagentIds])
  const compressionLabel = (
    compression: ConversationContextCompressionMarker
  ): string => {
    const base = compressionBaseLabel(compression)
    return compression.nativeRuntime
      ? `${base}${t('chat.contextCompression.nativeSuffix', {
          runtime: t(`runtimeSelection.providers.${compression.nativeRuntime}`)
        })}`
      : base
  }
  const compressionBaseLabel = (
    compression: ConversationContextCompressionMarker
  ): string => {
    const agentRun = compression.scope === 'agent-run'
    if (compression.state === 'compressing') {
      return agentRun
        ? t('chat.contextCompression.agentCompressing')
        : t('chat.contextCompression.compressing')
    }
    if (compression.state === 'failed') {
      return agentRun
        ? t('chat.contextCompression.agentFailed')
        : t('chat.contextCompression.failed')
    }
    // Completed. Runtimes that cannot report sizes still get the divider.
    const before = formatCompactTokens(compression.estimatedBeforeTokens)
    const count = compression.compressionCount ?? 1
    if (compression.estimatedAfterTokens !== undefined) {
      const after = formatCompactTokens(compression.estimatedAfterTokens)
      return agentRun
        ? t('chat.contextCompression.agentCompleted', { before, after, count })
        : t('chat.contextCompression.completed', { before, after })
    }
    if (agentRun) {
      return t('chat.contextCompression.agentCompletedWithoutTokens', { count })
    }
    if (compression.estimatedBeforeTokens > 0 && compression.summaryTokens !== undefined) {
      // Native compaction: the summary is known now; the next call reports the full size.
      return t('chat.contextCompression.completedWithSummary', {
        before,
        summary: formatCompactTokens(compression.summaryTokens)
      })
    }
    return compression.estimatedBeforeTokens > 0
      ? t('chat.contextCompression.completedBeforeOnly', { before })
      : t('chat.contextCompression.completedWithoutTokens')
  }
  // A compression block places its divider where the compaction happened;
  // markers without one (older replies) keep the divider under the reply.
  const inlineCompressionScopes = new Set(
    message.role === 'assistant' && message.blocks?.length && !presentation.references.length
      ? message.blocks.flatMap((block) =>
          block.type === 'compression' &&
          compressionMarkers.some((marker) => (marker.scope ?? 'conversation') === block.scope)
            ? [block.scope]
            : [])
      : []
  )
  const renderCompression = (
    compression: ConversationContextCompressionMarker | undefined,
    key: string
  ): React.JSX.Element | null => compression ? (
    <div
      aria-live={compression.state === 'failed' ? 'assertive' : 'polite'}
      className={`context-compression-event context-compression-event--${compression.state}`}
      key={key}
      role={compression.state === 'failed' ? 'alert' : 'status'}
    >
      <span className="context-compression-event__line" />
      <span className="context-compression-event__label">
        <span
          aria-hidden="true"
          className={
            compression.state === 'compressing'
              ? 'message__status-dot message__status-dot--active'
              : 'message__status-dot'
          }
        />
        {compressionLabel(compression)}
      </span>
      <span className="context-compression-event__line" />
    </div>
  ) : null

  const question = message.pendingQuestions?.[0]
  const questionTask = question?.childTaskId ? subagentsById.get(question.childTaskId) : undefined
  const questionFormId = `agent-question-${message.id}`
  const orderedQuestionIds = useMemo(() => new Set(
    message.blocks?.filter(block => block.type === 'question').map(block => block.questionId)
  ), [message.blocks])
  const answeredQuestionsById = useMemo(() => new Map(
    message.answeredQuestions?.map(review => [review.questionId, review])
  ), [message.answeredQuestions])
  const renderQuestion = (questionId: string): React.JSX.Element | null => {
    if (question?.questionId === questionId) {
      return (
        <AgentQuestionCard
          id={questionFormId}
          pendingCount={message.pendingQuestions?.length}
          taskTitle={questionTask?.reason ??
            (questionTask && 'expertName' in questionTask ? questionTask.expertName : undefined) ?? message.task?.title}
          key={questionId}
          onReject={() => onRespondQuestion(conversationId, message.id, questionId)}
          onSubmit={(answers) => onRespondQuestion(conversationId, message.id, questionId, answers)}
          value={question}
        />
      )
    }
    const review = answeredQuestionsById.get(questionId)
    if (!review) return null
    return (
      <div className="agent-question-review" key={questionId}>
        <header>
          <CircleHelp aria-hidden="true" size={16} />
          <strong>{t('chat.questionReview.title')}</strong>
        </header>
        {review.questions.map((item, index) => (
          <div className="agent-question-review__item" key={`${questionId}:${index}`}>
            <p className="agent-question-review__question">
              <span>{item.header}</span>
              {item.question}
            </p>
            <p className="agent-question-review__answer">
              <span>{t('chat.questionReview.answerLabel')}</span>
              {review.skipped || !item.answer?.length
                ? t('chat.questionReview.skipped')
                : item.answer.map((value) =>
                    item.kind === 'confirm' && value === 'yes'
                      ? t('workspace:question.confirmYes')
                      : item.kind === 'confirm' && value === 'no'
                        ? t('workspace:question.confirmNo')
                        : value,
                  ).join('、')}
            </p>
          </div>
        ))}
      </div>
    )
  }
  const activeTool = message.tools?.find((tool) =>
    tool.state === 'pending' || tool.state === 'running')
  const activeSubagent = message.subagents?.some((subagent) =>
    subagent.state === 'queued' || subagent.state === 'running')
  const activeCompression = compressionMarkers.find((marker) =>
    marker.state === 'compressing')
  // Old snapshots may contain the fallback status as the entire reply. Keep
  // the body (it could be genuine output) and omit only the duplicate status.
  const duplicateLegacyStatus = message.role === 'assistant' &&
    message.state === 'error' && message.terminalStatus === undefined &&
    Boolean(message.status) && message.content === message.status &&
    (!message.blocks?.length || (
      message.blocks.at(-1)?.type === 'text' &&
      message.blocks.every(block => block.type !== 'text' ||
        (block === message.blocks?.at(-1) && block.content === message.status))
    ))
  const failed = message.state === 'error' && !isCancelledMessage(message)
  const statusText = duplicateLegacyStatus ? undefined
    : message.role === 'assistant' && message.state === 'streaming'
    ? question
      ? t('chat.status.waitingForAnswer')
      : message.approval
        ? t('chat.status.waitingForApproval')
        : activeCompression
          ? undefined
          : message.status || (activeTool
            ? t(activeTool.state === 'running'
              ? 'chat.status.runningTool' : 'chat.status.pendingTool', { name: activeTool.name })
            : activeSubagent
              ? t('chat.status.waitingForSubagent')
              : t('chat.status.waitingForProgress'))
    : message.status
  const isWaitingForResponse = message.role === 'assistant' &&
    message.state === 'streaming' &&
    !message.content.trim() &&
    !message.blocks?.some(block => block.type === 'text' && block.content.trim())

  const roleCaption = message.role !== 'assistant'
    ? undefined
    : message.expert?.kind === 'expert'
      ? message.expert.selection
        ? t('composer.experts.expertAuto', { name: message.expert.name, model: message.expert.selection.modelName })
        : message.expert.name
      : message.expert?.kind === 'team'
        ? t('composer.experts.team')
        : message.expert?.kind === 'persona'
        ? t('chat.persona.caption')
        : message.expert?.kind === 'general'
          ? message.expert.selection.outcome === 'selecting'
            ? message.state === 'streaming'
              ? t('composer.experts.selecting', { model: message.expert.selection.modelName })
              : undefined
            : message.expert.selection.outcome === 'uncertain'
              ? message.expert.selection.mode === 'keyword'
                ? t('composer.experts.generalKeywordMissed')
                : t('composer.experts.generalUncertain', { model: message.expert.selection.modelName })
              : t('composer.experts.generalSelectionFailed', { model: message.expert.selection.modelName })
          : undefined

  return (
    <>
    <article
      className={`message message--${message.role}`}
      ref={(element) => onArticleRef(message.id, element)}
      tabIndex={-1}
    >
      <div aria-hidden="true" className="message__avatar">
        {message.role === 'assistant' ? (
          message.expert?.kind === 'persona' ? <CircleUserRound size={18} /> : <Bot size={18} />
        ) : (
          <UserRound size={18} />
        )}
      </div>
      <div className={`message__header${roleCaption ? ' message__header--with-role' : ''}`}>
        <div className="message__meta">
          <strong>
            {message.role === 'assistant'
              ? message.expert?.kind === 'persona' ? message.expert.name : 'GoodBuddy'
              : t('chat.user')}
          </strong>
          {message.task && (
            <span
              aria-label={t('chat.taskResult', {
                title: message.task.title
              })}
              className="message__task"
            >
              <ClockFading aria-hidden="true" size={12} />
              {message.task.title}
            </span>
          )}
          <span>{formatMessageTime(message.createdAt, locale)}</span>
        </div>
        {roleCaption && (
          <small className="message__role" title={t('composer.expertLabel')}>
            {roleCaption}
          </small>
        )}
      </div>
      <div className="message__body">
        {message.blocks && message.blocks.length > 0 && !presentation.references.length ? (
          <div className="message-blocks">
            {groupMessageBlocks(message.blocks).map((item) =>
              item.kind === 'question' ? renderQuestion(item.questionId)
              : item.kind === 'compression' ? renderCompression(
                compressionMarkers.find((marker) => (marker.scope ?? 'conversation') === item.scope),
                item.id
              )
              : item.kind === 'tools' ? (
                <ToolExecutionList conversationId={conversationId} key={item.id} tools={item.tools} onCopy={onCopyMessage} />
              ) : item.kind === 'subagents' ? (
                <SubagentStatusList
                  conversationId={conversationId}
                  pendingQuestions={message.pendingQuestions}
                  questionFormId={questionFormId}
                  onCopy={onCopyMessage}
                  key={item.id}
                  renderHtml={renderAssistantHtml}
                  subagents={item.childTaskIds.flatMap((childTaskId) => {
                    const subagent = subagentsById.get(childTaskId)
                    return subagent ? [subagent] : []
                  })}
                />
              ) : item.block.type === 'reasoning' ? (
                <MessageReasoning
                  expansionId={`reasoning:${item.block.id}`}
                  content={item.block.content}
                  key={item.block.id}
                  streaming={message.state === 'streaming'}
                />
              ) : (
                <div
                  className="markdown-content message__content"
                  key={item.block.id}
                >
                  <MarkdownRenderer
                    onOpenLink={onOpenWorkspaceFile}
                    renderHtml={
                      renderAssistantHtml &&
                      message.role === 'assistant' &&
                      message.state === 'complete'
                    }
                  >
                    {item.block.content}
                  </MarkdownRenderer>
                </div>
              )
            )}
          </div>
        ) : (
          <>
            {message.reasoning && (
              <MessageReasoning
                content={message.reasoning}
                key={`${message.id}-${message.state}`}
                streaming={message.state === 'streaming'}
              />
            )}
            {message.content && (
              <div className="markdown-content message__content">
                <MarkdownRenderer
                  onOpenLink={onOpenWorkspaceFile}
                  renderHtml={
                    renderAssistantHtml &&
                    message.role === 'assistant' &&
                    message.state === 'complete'
                  }
                >
                  {greeting ? t('conversation.greeting') : presentation.body}
                </MarkdownRenderer>
              </div>
            )}
          </>
        )}
        {message.attachments && message.attachments.length > 0 && (
          <div
            aria-label={t('chat.attachments.region')}
            className="message-attachments"
          >
            {message.attachments.map((attachment) => {
              const imageSource =
                attachment.kind === 'image'
                  ? attachment.contentUrl ?? attachment.thumbnailUrl
                  : undefined
              const imageItem = imageSource
                ? {
                    src: imageSource,
                    title: attachment.name
                  }
                : undefined
              return (
                <div
                  className={`message-attachment message-attachment--${attachment.kind}`}
                  key={attachment.id}
                  title={attachment.preview}
                >
                  {imageItem ? (
                    <button
                      aria-label={t('chat.images.viewNamed', {
                        title: attachment.name
                      })}
                      className="message-image-button"
                      onClick={(event) =>
                        onOpenImage(imageItem, event.currentTarget)
                      }
                      type="button"
                    >
                      <img
                        alt={attachment.name}
                        loading="lazy"
                        src={imageSource}
                      />
                    </button>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="message-attachment__icon"
                    >
                      <FileText size={16} />
                    </span>
                  )}
                  <span className="message-attachment__details">
                    {attachment.resourceId ? (
                      <button
                        className="message-attachment__name"
                        onClick={() => void window.goodbuddy.context.openOriginal(attachment.resourceId!)}
                        title={t('chat.attachments.openOriginal', { name: attachment.originalName ?? attachment.name })}
                        type="button"
                      >
                        {attachment.name}
                      </button>
                    ) : (
                      <strong title={attachment.name}>{attachment.name}</strong>
                    )}
                    <span className="attachment-metadata">
                      <AttachmentStatus attachment={attachment} />
                      <small>{formatAttachmentSize(attachment.size)}</small>
                    </span>
                    <span className="attachment-actions">
                      {attachment.resultId && <AttachmentResultButton resultId={attachment.resultId} name={attachment.name} />}
                      <AttachmentActions attachment={attachment} />
                    </span>
                    {imageItem && (
                      <span className="message-image-actions">
                        <button
                          onClick={(event) =>
                            onOpenImage(imageItem, event.currentTarget)
                          }
                          type="button"
                        >
                          {t('chat.images.view')}
                        </button>
                        <button
                          aria-label={t('chat.images.downloadNamed', {
                            title: attachment.name
                          })}
                          className="icon-button attachment-action"
                          title={t('chat.images.downloadImage')}
                          data-tooltip={t('chat.images.downloadImage')}
                          onClick={() => onDownloadImage(imageItem)}
                          type="button"
                        >
                          <Download size={16} aria-hidden="true" />
                        </button>
                      </span>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        )}
        <MessageDocumentReferences references={presentation.references} />
        {message.role === 'user' && message.workingDirectories && message.workingDirectories.length > 0 && (
          <ul aria-label={t('chat.workingDirectories')} className="message-directories">
            {message.workingDirectories.map((path) => (
              <li className="message-directory" key={path} title={path}>
                <Folder aria-hidden="true" size={12} />
                <span className="message-directory__name">{path.split(/[\\/]/).filter(Boolean).at(-1) || path}</span>
              </li>
            ))}
          </ul>
        )}
        {presentation.persona && (
          <div className="message-sources">
            <CircleUserRound aria-hidden="true" size={14} />
            <span>{t('chat.persona.userChip', { name: presentation.persona.name })}</span>
          </div>
        )}
        {unorderedSubagents && unorderedSubagents.length > 0 && (
          <SubagentStatusList
            conversationId={conversationId}
            pendingQuestions={message.pendingQuestions}
            questionFormId={questionFormId}
            onCopy={onCopyMessage}
            renderHtml={renderAssistantHtml}
            subagents={unorderedSubagents}
          />
        )}
        {message.imageOperations?.map(operation => <ImageOperationStatus key={operation.id} operation={operation} onOpenImageModelSettings={onOpenImageModelSettings} onReselectImageSources={onReselectImageSources} />)}
        {imageArtifactIds.map((artifactId) => {
          const candidate = artifactById.get(artifactId)
          const artifact =
            candidate?.kind === 'image' &&
            candidate.content &&
            /^data:image\/(?:png|jpeg|webp);base64,/u.test(candidate.content)
              ? candidate
              : undefined
          return artifact?.content ? (
            <figure className="message-generated-image" key={artifact.id}>
              <button
                aria-label={t('chat.images.viewNamed', {
                  title: artifact.title
                })}
                className="message-image-button"
                onClick={(event) =>
                  onOpenImage(
                    {
                      src: artifact.content!,
                      title: artifact.title
                    },
                    event.currentTarget
                  )
                }
                type="button"
              >
                <img
                  alt={artifact.title}
                  loading="lazy"
                  src={artifact.content}
                />
              </button>
              <figcaption>{artifact.title}</figcaption>
              <div className="message-image-actions">
                {onEditImage && <button type="button" onClick={() => onEditImage(artifact)}>{t('chat.images.edit')}</button>}
                <button
                  onClick={(event) =>
                    onOpenImage(
                      {
                        src: artifact.content!,
                        title: artifact.title
                      },
                      event.currentTarget
                    )
                  }
                  type="button"
                >
                  {t('chat.images.view')}
                </button>
                <button
                  aria-label={t('chat.images.downloadNamed', {
                    title: artifact.title
                  })}
                  className="icon-button attachment-action"
                  title={t('chat.images.downloadImage')}
                  data-tooltip={t('chat.images.downloadImage')}
                  onClick={() =>
                    onDownloadImage({
                      src: artifact.content!,
                      title: artifact.title
                    })
                  }
                  type="button"
                >
                  <Download size={16} aria-hidden="true" />
                </button>
              </div>
            </figure>
          ) : null
        })}
        {message.knowledgeRetrieval && (
          <section
            aria-live={
              message.knowledgeRetrieval.state === 'failed'
                ? 'assertive'
                : 'polite'
            }
            className={`message-retrieval-status message-retrieval-status--${message.knowledgeRetrieval.state}`}
            role={
              message.knowledgeRetrieval.state === 'failed'
                ? 'alert'
                : 'status'
            }
          >
            <Library aria-hidden="true" size={14} />
            <div>
              <strong>
                {t(
                  `chat.knowledgeRetrieval.states.${message.knowledgeRetrieval.state}`
                )}
              </strong>
              <small>
                {t('chat.knowledgeRetrieval.summary', {
                  libraries: message.knowledgeRetrieval.libraryCount,
                  results: message.knowledgeRetrieval.resultCount,
                  duration: message.knowledgeRetrieval.durationMs ?? 0
                })}
              </small>
              {message.knowledgeRetrieval.usedChannels.length > 0 && (
                <small>
                  {t('chat.knowledgeRetrieval.channels', {
                    channels: message.knowledgeRetrieval.usedChannels
                      .map((channel) =>
                        t(
                          `chat.knowledgeRetrieval.channelNames.${channel}`
                        )
                      )
                      .join(' + ')
                  })}
                </small>
              )}
              {message.knowledgeRetrieval.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          </section>
        )}
        {message.sources && message.sources.length > 0 && (
          <div className="message-sources">
            <Library size={14} />
            <span>
              {t('chat.sources', {
                sources: [...new Set(message.sources)].join(
                  locale === 'zh-CN' ? '、' : ', '
                )
              })}
            </span>
          </div>
        )}
        {message.sourceReferences &&
          message.sourceReferences.length > 0 && (
            <details className="message-citations" open={citationsExpanded} onToggle={event => setCitationsExpanded(event.currentTarget.open)}>
              <summary>
                {t('chat.citations.view', {
                  count: message.sourceReferences.length
                })}
              </summary>
              <ol>
                {message.sourceReferences.map(
                  (reference, referenceIndex) => (
                    <li
                      key={`${reference.documentId}:${reference.chunkId ?? reference.locator ?? referenceIndex}`}
                    >
                      <strong>
                        [{referenceIndex + 1}] {reference.documentName}
                      </strong>
                      {reference.locator && (
                        <small>{reference.locator}</small>
                      )}
                      <p>{reference.snippet}</p>
                      {reference.external && <small>{reference.libraryName} · {reference.external.provider} · {reference.sourceName}</small>}
                      {reference.retrievalChannels && (
                        <small>
                          {t('chat.citations.retrieval')}
                          {reference.retrievalChannels
                            .map((channel) =>
                              channel === 'fts'
                                ? t('chat.citations.fullText')
                                : channel === 'cjk'
                                  ? t('chat.citations.cjk')
                                  : channel === 'vector'
                                    ? t('chat.citations.vector')
                                    : t('chat.citations.graph')
                            )
                            .join(' + ')}
                        </small>
                      )}
                      {reference.score !== undefined && (
                        <small>
                          {t('chat.citations.score', {
                            score: reference.score.toFixed(4)
                          })}
                        </small>
                      )}
                      <div className="message-citations__actions">
                        <button
                          className="secondary-button"
                          onClick={() =>
                            void onOpenCitationContext(reference)
                          }
                          type="button"
                        >
                          {t('chat.citations.viewContext')}
                        </button>
                        {!reference.external && <button
                          className="secondary-button"
                          disabled={!reference.chunkId || !reference.documentId}
                          onClick={() =>
                            void onOpenCitationSource(reference)
                          }
                          type="button"
                        >
                          {t('chat.citations.openSource')}
                        </button>}
                      </div>
                    </li>
                  )
                )}
              </ol>
            </details>
          )}
        {(!message.blocks || message.blocks.length === 0) &&
          message.tools &&
          message.tools.length > 0 && (
            <ToolExecutionList conversationId={conversationId} tools={message.tools} onCopy={onCopyMessage} />
          )}
        {message.approval && (
          <div className="approval-card">
            <span
              aria-atomic="true"
              aria-label={t('chat.approval.waiting', {
                tool: message.approval.toolName ?? message.approval.title
              })}
              aria-live="polite"
              className="sr-only"
              role="status"
            >
              {t('chat.approval.waiting', {
                tool: message.approval.toolName ?? message.approval.title
              })}
            </span>
            <ShieldCheck size={18} />
            <div>
              <strong>{message.approval.title}</strong>
              <p>{message.approval.description}</p>
              {message.approval.argumentSummary && (
                <code>{message.approval.argumentSummary}</code>
              )}
            </div>
          </div>
        )}
        {question && !orderedQuestionIds.has(question.questionId) && renderQuestion(question.questionId)}
        {message.answeredQuestions?.filter(review => !orderedQuestionIds.has(review.questionId))
          .map(review => renderQuestion(review.questionId))}
        {message.role === 'assistant' && message.imageContextNotice && (
          <p className="message__image-context-note">
            {t(`chat.images.contextNotice.${message.imageContextNotice}`)}
          </p>
        )}
        {message.displayCaptureTruncated && (
          <div
            aria-live="polite"
            className="message__status"
            role="status"
          >
            <span
              aria-hidden="true"
              className="message__status-dot"
            />
            {t('chat.status.displayCaptureTruncated')}
          </div>
        )}
        {statusText && (
          <div
            aria-atomic="true"
            aria-label={statusText}
            aria-live={
              message.state !== 'error' && (message.knowledgeRetrieval || compressionMarkers.length > 0)
                ? undefined
                : failed
                  ? 'assertive'
                  : 'polite'
            }
            className={
              [
                'message__status',
                failed && 'message__status--error',
                isWaitingForResponse && 'message__status--active'
              ].filter(Boolean).join(' ')
            }
            role={
              message.state !== 'error' && (message.knowledgeRetrieval || compressionMarkers.length > 0)
                ? undefined
                : failed
                  ? 'alert'
                  : 'status'
            }
          >
            <span
              aria-hidden="true"
              className="message__status-dot"
            />
            <span className="message__status-label">{statusText}</span>
            {message.state === 'streaming' && message.uploadPercent !== undefined && (
              // Hidden from the live region so each percentage is not announced.
              <span aria-hidden="true">{message.uploadPercent}%</span>
            )}
          </div>
        )}
        {canRetry && Boolean(retryContent?.trim()) && (
          <button
            className="message-retry"
            onClick={() => {
              if (retryContent !== undefined) {
                onRetry(retryContent)
              }
            }}
            type="button"
          >
            {t('chat.retry')}
          </button>
        )}
        {message.state !== 'streaming' &&
          Boolean(message.content.trim()) && (
            <div className="message__actions">
              {message.role === 'user' && onEditMessage && <button type="button" className="icon-button" aria-label={t('messageEdit.title')} title={t('messageEdit.title')} onClick={() => onEditMessage(conversationId, message.id)}><Pencil aria-hidden="true" size={15} /></button>}
              {message.role === 'assistant' && !greeting && onAddToNote && <button type="button" className="icon-button" aria-label={t('magicNotes:capture.add')} title={t('magicNotes:capture.add')} onMouseDown={event => event.preventDefault()} onClick={event => onAddToNote(conversationId, message, event.currentTarget)}><FileText aria-hidden="true" size={15} /></button>}
              <button
                aria-label={t(copied ? 'notices.messageCopied' : message.role === 'user' ? 'messageEdit.copy' : 'chat.copyMessage')}
                className="icon-button"
                onClick={() => void copyReply()}
                title={t(copied ? 'notices.messageCopied' : message.role === 'user' ? 'messageEdit.copy' : 'chat.copyMessage')}
                type="button"
              >
                {copied
                  ? <Check aria-hidden="true" className="message__copy-success" size={15} />
                  : <Copy aria-hidden="true" size={15} />}
              </button>
            </div>
          )}
      </div>
    </article>
      {message.role === 'assistant' &&
        compressionMarkers
          .filter((compression) => !inlineCompressionScopes.has(compression.scope ?? 'conversation'))
          .map((compression) => renderCompression(compression, compression.scope ?? 'conversation'))}
    </>
  )
}

// Streaming deltas reach only this row through the live message store.
export const ChatMessageRow = memo(function ChatMessageRow(
  props: ChatMessageRowProps
): React.JSX.Element {
  return <MessageExpansionScope id={props.message.id}><ChatMessageRowView {...props} message={useLiveMessage(props.message)} /></MessageExpansionScope>
})

type ChatMessageWindowRowProps = ChatMessageRowProps & {
  index: number
  onRowRef?: (messageId: string, element: HTMLElement | null) => void
}

// A measured wrapper around one row of the windowed timeline. The wrapper
// holds the row's article and its compression markers, so its height is the
// row's full height in the list.
const ChatMessageWindowRow = memo(function ChatMessageWindowRow({
  index,
  onRowRef,
  ...props
}: ChatMessageWindowRowProps): React.JSX.Element {
  const messageId = props.message.id
  const rowRef = useMemo(
    () =>
      onRowRef
        ? (element: HTMLDivElement | null) => onRowRef(messageId, element)
        : undefined,
    [messageId, onRowRef]
  )
  return (
    <div
      className="message-window-row"
      data-message-id={messageId}
      data-message-index={index}
      ref={rowRef}
    >
      <ChatMessageRow {...props} />
    </div>
  )
})

type ChatTimelineProps = {
  onEditMessage?: ChatMessageRowProps['onEditMessage']
  onOpenWorkspaceFile?: (href: string) => boolean
  onAddToNote?: ChatMessageRowProps['onAddToNote']
  onOpenImageModelSettings?: () => void
  onReselectImageSources?: (operation: ImageOperation) => void
  onEditImage?: (artifact: AssistantArtifact) => void
  artifactById: ReadonlyMap<string, AssistantArtifact>
  conversationId: string
  hiddenMessageCount: number
  isUnusedConversation: boolean
  locale: TimeFormatLocale
  messageStartIndex: number
  messages: Message[]
  onArticleRef: (messageId: string, element: HTMLElement | null) => void
  onCopyMessage: CopyContent
  onDownloadImage: (item: ImageViewerItem) => void
  onOpenCitationContext: (
    reference: KnowledgeSearchReference
  ) => Promise<void>
  onOpenCitationSource: (
    reference: KnowledgeSearchReference
  ) => Promise<void>
  onOpenImage: (item: ImageViewerItem, trigger: HTMLElement) => void
  onRespondQuestion: (
    conversationId: string,
    messageId: string,
    questionId: string,
    answers?: AgentQuestionAnswer[]
  ) => Promise<void>
  onRetry: (content: string) => void
  onRevealEarlier: () => void
  renderAssistantHtml?: boolean
  retryContent?: string
  totalMessageCount: number
  /**
   * Windowed layout (PERF-14). When set, `messages` holds every loaded
   * message starting at `messageStartIndex`, and only the rows listed here
   * are mounted; spacers stand in for the rest. Each row is wrapped in an
   * element reported through `onRowRef` so the pane can measure it.
   */
  segments?: readonly MessageWindowSegment[]
  onRowRef?: (messageId: string, element: HTMLElement | null) => void
}

export const ChatTimeline = memo(function ChatTimeline({
  onEditMessage,
  onOpenWorkspaceFile,
  onAddToNote,
  onOpenImageModelSettings,
  onReselectImageSources,
  onEditImage,
  artifactById,
  conversationId,
  hiddenMessageCount,
  isUnusedConversation,
  locale,
  messageStartIndex,
  messages,
  onArticleRef,
  onCopyMessage,
  onDownloadImage,
  onOpenCitationContext,
  onOpenCitationSource,
  onOpenImage,
  onRespondQuestion,
  onRetry,
  onRevealEarlier,
  renderAssistantHtml = false,
  retryContent,
  totalMessageCount,
  segments,
  onRowRef
}: ChatTimelineProps): React.JSX.Element {
  const { t } = useTranslation('app')

  if (segments) {
    const rowProps = {
      onEditMessage,
      onOpenWorkspaceFile,
      onAddToNote,
      onOpenImageModelSettings,
      onReselectImageSources,
      onEditImage,
      artifactById,
      conversationId,
      locale,
      onArticleRef,
      onCopyMessage,
      onDownloadImage,
      onOpenCitationContext,
      onOpenCitationSource,
      onOpenImage,
      onRespondQuestion,
      onRetry,
      renderAssistantHtml,
      retryContent
    }
    // One flat keyed list, so the "load earlier" control keeps its DOM node
    // (and focus) while the rows around it change. The control sits above
    // the top spacer, at the start of the scrollable history.
    const children: React.JSX.Element[] = []
    if (hiddenMessageCount > 0) {
      children.push(
        <button
          className="load-earlier-messages"
          key="load-earlier"
          onClick={onRevealEarlier}
          type="button"
        >
          {t('chat.loadEarlierMessages', { count: hiddenMessageCount })}
        </button>
      )
    }
    for (const segment of segments) {
      if (segment.kind === 'spacer') {
        children.push(
          <div
            aria-hidden="true"
            className="message-window-spacer"
            data-window-spacer={segment.top ? 'top' : 'gap'}
            key={`spacer:${segment.key}`}
            style={{ height: segment.height }}
          />
        )
        continue
      }
      const message = messages[segment.index - messageStartIndex]
      if (!message) continue
      children.push(
        <ChatMessageWindowRow
          {...rowProps}
          canRetry={
            message.state === 'error' &&
            segment.index === totalMessageCount - 1
          }
          greeting={segment.index === 0 && isUnusedConversation}
          index={segment.index}
          key={message.id}
          message={message}
          onRowRef={onRowRef}
        />
      )
    }
    return (
      <div className="message-list message-list--windowed">{children}</div>
    )
  }

  return (
    <div className="message-list">
      {hiddenMessageCount > 0 && (
        <button
          className="load-earlier-messages"
          onClick={onRevealEarlier}
          type="button"
        >
          {t('chat.loadEarlierMessages', {
            count: hiddenMessageCount
          })}
        </button>
      )}
      {messages.map((message, visibleMessageIndex) => {
        const messageIndex = messageStartIndex + visibleMessageIndex
        return (
          <ChatMessageRow
            onEditMessage={onEditMessage}
            onOpenWorkspaceFile={onOpenWorkspaceFile}
            onAddToNote={onAddToNote}
            onOpenImageModelSettings={onOpenImageModelSettings}
            onReselectImageSources={onReselectImageSources}
            onEditImage={onEditImage}
            artifactById={artifactById}
            canRetry={
              message.state === 'error' &&
              messageIndex === totalMessageCount - 1
            }
            conversationId={conversationId}
            greeting={messageIndex === 0 && isUnusedConversation}
            key={message.id}
            locale={locale}
            message={message}
            onArticleRef={onArticleRef}
            onCopyMessage={onCopyMessage}
            onDownloadImage={onDownloadImage}
            onOpenCitationContext={onOpenCitationContext}
            onOpenCitationSource={onOpenCitationSource}
            onOpenImage={onOpenImage}
            onRespondQuestion={onRespondQuestion}
            onRetry={onRetry}
            renderAssistantHtml={renderAssistantHtml}
            retryContent={retryContent}
          />
        )
      })}
    </div>
  )
})
