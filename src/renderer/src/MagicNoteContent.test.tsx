import { act, cleanup, render, screen } from '@testing-library/react'
import { createRef, useLayoutEffect, useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MagicNoteContent } from './MagicNoteContent'
import type { MagicCanvasContentHandle } from './MagicCanvasContent'
import { createEmptyCanvasContent } from './magic-canvas/model'
import './i18n'

const core = vi.hoisted(() => ({ mount: vi.fn() }))
vi.mock('./magic-canvas/canvas-note.mjs', () => ({ mountCanvasNote: core.mount }))

afterEach(cleanup)

describe('MagicNoteContent dispatch', () => {
  it('fills rich text before paint on mount and when switching content', () => {
    const samples: (string | null)[] = []
    function Note({ text }: { text: string }): React.JSX.Element {
      const host = useRef<HTMLDivElement>(null)
      useLayoutEffect(() => {
        samples.push(host.current?.querySelector('.ql-editor')?.textContent ?? null)
      }, [text])
      return <div ref={host}><MagicNoteContent content={{ version: 1, ops: [{ insert: `${text}\n` }] }} /></div>
    }
    const view = render(<Note text="First note" />)
    view.rerender(<Note text="Second note" />)
    expect(samples).toEqual(['First note', 'Second note'])
  })

  it('switches between rich text and a read-only canvas with capture access', async () => {
    const content = createEmptyCanvasContent()
    const images = [{ pageId: content.pages[0]!.id, dataUrl: 'data:image/png;base64,YQ==' }]
    const capturePages = vi.fn(async () => images)
    const destroy = vi.fn(async () => {})
    core.mount.mockImplementation((_host, value) => ({
      content: () => value, flush: async () => value, destroy, capturePages,
      focus: vi.fn(), setDisabled: vi.fn()
    }))
    const ref = createRef<MagicCanvasContentHandle>()
    const view = render(<MagicNoteContent content={{ version: 1, ops: [{ insert: 'Rich text remains readable\n' }] }} />)
    expect(screen.getByText('Rich text remains readable')).toBeVisible()
    view.rerender(<MagicNoteContent content={content} canvasRef={ref} />)
    await act(async () => {})
    expect(core.mount.mock.calls[0]![2].disabled).toBe(true)
    expect(await ref.current!.capturePages()).toEqual(images)
    view.rerender(<MagicNoteContent content={{ version: 1, ops: [{ insert: 'Back to text\n' }] }} />)
    expect(screen.getByText('Back to text')).toBeVisible()
    expect(ref.current).toBeNull()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('renders non-empty rich table content as a read-only roundtrip', () => {
    const view = render(
      <MagicNoteContent
        content={{
          version: 1,
          ops: [
            { insert: 'Name' },
            { insert: '\n', attributes: { table: 'table-1' } },
            { insert: 'Value' },
            { insert: '\n', attributes: { table: 'table-1' } }
          ]
        }}
      />
    )

    expect(view.container.querySelectorAll('table td')).toHaveLength(2)
    expect(view.container.querySelector('.ql-editor')).toHaveAttribute(
      'contenteditable',
      'false'
    )
    expect(view.container.querySelector('.ql-editor')).toHaveTextContent('NameValue')
  })

  it('reports the checklist index when a read-mode checkbox is clicked', () => {
    const onToggle = vi.fn()
    const view = render(
      <MagicNoteContent
        onToggleChecklist={onToggle}
        content={{
          version: 1,
          ops: [
            { insert: 'First' },
            { insert: '\n', attributes: { list: 'unchecked' } },
            { insert: '\n', attributes: { list: 'checked' } },
            { insert: 'Plain bullet' },
            { insert: '\n', attributes: { list: 'bullet' } },
            { insert: 'Third' },
            { insert: '\n', attributes: { list: 'checked' } }
          ]
        }}
      />
    )
    const items = view.container.querySelectorAll('li')
    act(() => { items[3]!.querySelector<HTMLElement>('.ql-ui')!.click() })
    expect(onToggle).toHaveBeenCalledWith(2)
    act(() => { items[0]!.click() })
    act(() => { items[2]!.querySelector<HTMLElement>('.ql-ui')!.click() })
    expect(onToggle).toHaveBeenCalledOnce()
  })
})
