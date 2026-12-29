import { afterEach, expect, it } from 'vitest'
import { selectedNoteExcerpt } from './magic-note-selection'

afterEach(() => { document.body.replaceChildren(); window.getSelection()?.removeAllRanges() })
it('reads the selection of the window that shows the answer', () => {
  const child = document.body.appendChild(document.createElement('iframe')).contentDocument!
  child.body.innerHTML = '<article data-message-id="a"><div class="message__content">Keep this excerpt</div><button>Capture</button></article>'
  const range = child.createRange()
  range.selectNodeContents(child.querySelector('.message__content')!)
  child.getSelection()!.addRange(range)
  expect(selectedNoteExcerpt(child.querySelector('button')!)).toBe('Keep this excerpt')
})
it('uses only the selection inside the chosen answer body', () => {
  document.body.innerHTML = '<article data-message-id="a"><div class="message__content">Keep this excerpt</div><button>Capture</button></article><p>Outside text</p>'
  const body = document.querySelector('.message__content')!
  const button = document.querySelector('button')!
  const range = document.createRange()
  range.setStart(body.firstChild!, 5)
  range.setEnd(body.firstChild!, 9)
  window.getSelection()!.addRange(range)
  expect(selectedNoteExcerpt(button)).toBe('this')
  range.selectNodeContents(document.querySelector('p')!)
  expect(selectedNoteExcerpt(button)).toBeUndefined()
  range.setStart(body.firstChild!, 5)
  range.setEnd(document.querySelector('p')!.firstChild!, 5)
  expect(selectedNoteExcerpt(button)).toBeUndefined()
})
