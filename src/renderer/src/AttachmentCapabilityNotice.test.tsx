import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AttachmentCapabilityNotice } from './AttachmentCapabilityNotice'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it.each([
  ['supported', async () => ({ supported: true }), undefined],
  ['unsupported', async () => ({ supported: false }), '当前模型看不到图片内容，仅提供原文件'],
  ['unconfirmed', async () => { throw new Error('offline') }, '尚未确认图片输入能力；发送时将再次核对']
] as const)('shows whether the model sees the images: %s', async (_state, imageCapability, notice) => {
  vi.stubGlobal('goodbuddy', { context: { imageCapability } })
  render(<AttachmentCapabilityNotice conversationId="one" revision="1" />)
  expect(screen.getByRole('status')).toHaveTextContent('正在核对当前模型与 Runtime 的图片输入能力')
  if (notice) await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(notice))
  else await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
})
