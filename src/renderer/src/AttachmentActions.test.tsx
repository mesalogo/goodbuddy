import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AttachmentActions, AttachmentStatus } from './AttachmentActions'
import { AttachmentResultButton } from './AttachmentResultButton'
import type { ContextAttachment } from '../../shared/contracts'
import { changeUiLocale } from './i18n'

vi.mock('./DocumentResultPreview', () => ({ DocumentResultPreview: () => <p>Saved result</p> }))

const attachment: ContextAttachment = {
  id: 'asset-id', resourceId: 'asset-id', resultId: 'result-id',
  name: 'quarterly-report.pdf', originalName: 'quarterly-report.pdf',
  kind: 'text', size: 1024, preview: 'Report', completeness: 'complete'
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.defineProperty(window, 'goodbuddy', { configurable: true, value: {
    documentParsing: { getSnapshot: vi.fn(async () => ({ settings: { ocrProvider: 'paddleocr-vl' } })) },
    context: { openOriginal: vi.fn(async () => undefined), skipParsing: vi.fn(async () => undefined), retryParsing: vi.fn(async () => undefined) }
  } })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('keeps attachment actions icon-only and named, and restores keyboard focus after preview and menu dismissal', async () => {
  render(<>
    <AttachmentStatus attachment={attachment} />
    <div className="attachment-actions">
      <AttachmentResultButton resultId={attachment.resultId!} name={attachment.name} />
      <AttachmentActions attachment={attachment} />
    </div>
  </>)
  const preview = screen.getByRole('button', { name: `查看解析结果：${attachment.name}` })
  const more = screen.getByRole('button', { name: `更多附件操作：${attachment.name}` })
  for (const button of [preview, more]) {
    expect(button).toHaveClass('icon-button', 'attachment-action')
    expect(button.textContent).toBe('')
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(button.getAttribute('title')).toBe(button.getAttribute('data-tooltip'))
  }
  expect(screen.getByText('解析完成')).toBeVisible()
  preview.focus()
  fireEvent.click(preview)
  expect(screen.getByRole('dialog')).toHaveTextContent('Saved result')
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(preview).toHaveFocus()
  more.focus()
  fireEvent.click(more)
  expect(more).toHaveAttribute('aria-expanded', 'true')
  expect(await screen.findByText('解析来源：HTTP PaddleOCR-VL（远程服务）')).toBeVisible()
  expect(screen.getByRole('menuitem', { name: `打开原文件：${attachment.name}` })).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'End' })
  expect(screen.getByRole('menuitem', { name: '前往文档解析设置' })).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  expect(more).toHaveFocus()
  fireEvent.click(more)
  fireEvent.click(screen.getByRole('menuitem', { name: `打开原文件：${attachment.name}` }))
  await waitFor(() => expect(window.goodbuddy.context.openOriginal).toHaveBeenCalledWith('asset-id'))
})

it('keeps queued attachments read-only and exposes no action for legacy attachments without assets', async () => {
  const { rerender } = render(<AttachmentActions attachment={{ ...attachment, sendMode: 'text' }} conversationId="conversation" readOnly />)
  fireEvent.click(screen.getByRole('button'))
  expect(screen.queryByText(/解析来源/)).not.toBeInTheDocument()
  expect(window.goodbuddy.documentParsing!.getSnapshot).not.toHaveBeenCalled()
  expect(screen.getAllByRole('menuitem')).toHaveLength(1)
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  rerender(<AttachmentActions attachment={{ ...attachment, resourceId: undefined }} />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('names the attachment actions in English when the UI language is English', async () => {
  await changeUiLocale('en-US')
  try {
    render(<>
      <AttachmentStatus attachment={attachment} />
      <div className="attachment-actions">
        <AttachmentResultButton resultId={attachment.resultId!} name={attachment.name} />
        <AttachmentActions attachment={attachment} />
      </div>
    </>)
    expect(screen.getByText('Parsed')).toBeVisible()
    expect(screen.getByRole('button', { name: `View parse result: ${attachment.name}` })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `More attachment actions: ${attachment.name}` })).toBeInTheDocument()
  } finally {
    cleanup()
    await changeUiLocale('zh-CN')
  }
})

it('shows the parsing state of an original and lets a draft skip or retry parsing', async () => {
  const file: ContextAttachment = { ...attachment, resultId: undefined, completeness: undefined, kind: 'file', originalSize: 1024, parsingState: 'parsing' }
  const view = (value: ContextAttachment, conversationId?: string) => <><AttachmentStatus attachment={value} /><AttachmentActions attachment={value} conversationId={conversationId} /></>
  const { rerender } = render(view(file, 'conversation'))
  expect(screen.getByRole('status')).toHaveTextContent('正在解析')
  const skip = screen.getByRole('button', { name: `跳过解析：${file.name}` })
  expect(skip).toHaveClass('icon-button', 'attachment-action')
  expect(skip).toHaveAttribute('title', '跳过解析，仅提供原件')
  fireEvent.click(skip)
  expect(window.goodbuddy.context.skipParsing).toHaveBeenCalledExactlyOnceWith(file.id)

  rerender(view({ ...file, parsingState: 'failed', parsingError: '文档已加密' }, 'conversation'))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByText('解析失败，仅提供原件')).toBeVisible()
  expect(screen.getByText('文档已加密')).toHaveAttribute('title', '文档已加密')
  vi.mocked(window.goodbuddy.context.retryParsing).mockRejectedValueOnce(new Error('附件资源存储不可用'))
  fireEvent.click(screen.getByRole('button', { name: `重新解析：${file.name}` }))
  expect(await screen.findByRole('alert')).toHaveTextContent('附件资源存储不可用')

  // A sent message, a file too large to parse, and a type without a parser offer no parsing control.
  for (const [value, conversationId] of [
    [{ ...file, parsingState: 'failed' }, undefined],
    [{ ...file, parsingState: 'failed', originalSize: 21 * 1024 * 1024 }, 'conversation'],
    [{ ...file, parsingState: undefined }, 'conversation']
  ] as const) {
    rerender(view(value, conversationId))
    expect(screen.getAllByRole('button')).toHaveLength(1)
  }
  expect(screen.getByText('仅提供原件')).toBeVisible()
})
