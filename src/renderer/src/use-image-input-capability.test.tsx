import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ContextAttachment } from '../../shared/contracts'
import { AttachmentStatus } from './AttachmentActions'
import './i18n'
import { useImageInputCapability } from './use-image-input-capability'

const image: ContextAttachment = { id: 'image', name: 'image.png', kind: 'image', size: 1024, preview: '', sendMode: 'image' }

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('keeps the answer while re-checking the same target and never shows another target\'s answer', async () => {
  const answers: Array<{ resolve: (value: { supported: boolean }) => void; reject: (reason: Error) => void }> = []
  const imageCapability = vi.fn(() => new Promise<{ supported: boolean }>((resolve, reject) => { answers.push({ resolve, reject }) }))
  vi.stubGlobal('goodbuddy', { context: { imageCapability } })
  const { result, rerender } = renderHook(props => useImageInputCapability(props), {
    initialProps: { enabled: false, conversationId: 'one', revision: '1' }
  })
  expect(imageCapability).not.toHaveBeenCalled()

  rerender({ enabled: true, conversationId: 'one', revision: '1' })
  expect(result.current).toBeUndefined()
  await act(async () => answers[0]!.resolve({ supported: false }))
  expect(result.current).toBe('unsupported')

  rerender({ enabled: true, conversationId: 'one', revision: '2' })
  expect(imageCapability).toHaveBeenCalledTimes(2)
  expect(result.current).toBe('unsupported')

  rerender({ enabled: true, conversationId: 'two', revision: '2' })
  expect(result.current).toBeUndefined()
  await act(async () => answers[1]!.resolve({ supported: true }))
  expect(result.current).toBeUndefined()
  await act(async () => answers[2]!.reject(new Error('offline')))
  await waitFor(() => expect(result.current).toBe('unconfirmed'))
})

it('labels an image by what the model receives, and leaves extracted text and history alone', () => {
  const { rerender, container } = render(<AttachmentStatus attachment={image} imageInput="checking" />)
  expect(container).toBeEmptyDOMElement()
  rerender(<AttachmentStatus attachment={image} imageInput="unsupported" />)
  expect(screen.getByRole('status')).toHaveTextContent('仅提供原件 · 模型看不到图片')
  expect(screen.queryByText('图片输入')).not.toBeInTheDocument()
  rerender(<AttachmentStatus attachment={image} imageInput="unconfirmed" />)
  expect(screen.getByRole('status')).toHaveTextContent('图片输入待确认')
  rerender(<AttachmentStatus attachment={image} imageInput="supported" />)
  expect(screen.getByText('图片输入')).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  rerender(<AttachmentStatus attachment={image} />)
  expect(screen.getByText('图片输入')).toBeVisible()
  rerender(<AttachmentStatus attachment={{ ...image, kind: 'text', sendMode: 'text' }} imageInput="unsupported" />)
  expect(container).toHaveTextContent('仅发送提取文字，原图保留')
  expect(container).not.toHaveTextContent('模型看不到图片')
})
