import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from './i18n'
import { AgentQuestionCard } from './AgentQuestionCard'

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('zh-CN')
})

describe('AgentQuestionCard confirm localization', () => {
  const question = {
    requestId: 'req-1',
    type: 'question' as const,
    questionId: 'pi-q-1',
    questions: [
      {
        header: 'Pi',
        question: 'Continue?',
        kind: 'confirm' as const,
        options: [
          { label: 'yes', description: '' },
          { label: 'no', description: '' }
        ],
        multiple: false,
        custom: false
      }
    ]
  }

  it('displays localized Yes/No labels in zh-CN and en-US while submitting protocol values', async () => {
    const onSubmit = vi.fn(async () => undefined)
    render(<AgentQuestionCard value={question} onReject={async () => undefined} onSubmit={onSubmit} />)
    fireEvent.click(screen.getByLabelText('是'))
    fireEvent.click(screen.getByRole('button', { name: '提交回答' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith([['yes']])

    cleanup()
    onSubmit.mockClear()
    await i18n.changeLanguage('en-US')
    render(<AgentQuestionCard value={question} onReject={async () => undefined} onSubmit={onSubmit} />)
    fireEvent.click(screen.getByLabelText('No'))
    fireEvent.click(screen.getByRole('button', { name: 'Submit answers' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith([['no']])
  })
})
