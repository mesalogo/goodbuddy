import { useState } from 'react'
import {
  formatShortcutForDisplay,
  recordShortcutFromKeyboardEvent
} from '../../shared/shortcut'

type ShortcutRecorderInputProps = {
  id: string
  label: string
  accelerator: string
  platform: string
  placeholder: string
  /** Shown outside recording while no shortcut is set. */
  unsetText?: string
  disabled?: boolean
  describedBy?: string
  invalid?: boolean
  onChange: (accelerator: string) => void
  onInvalid: () => void
}

// Read-only field that records the next key combination. Esc leaves recording
// without a change; Tab still moves focus. The keydown is consumed so that
// recording a combination never triggers the shortcut it records.
export function ShortcutRecorderInput({
  id,
  label,
  accelerator,
  platform,
  placeholder,
  unsetText = placeholder,
  disabled = false,
  describedBy,
  invalid = false,
  onChange,
  onInvalid
}: ShortcutRecorderInputProps): React.JSX.Element {
  const [recording, setRecording] = useState(false)
  const [preview, setPreview] = useState('')
  const startRecording = (): void => {
    setPreview('')
    setRecording(true)
  }
  return (
    <input
      id={id}
      aria-label={label}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      className="field-control shortcut-recorder"
      disabled={disabled}
      readOnly
      onFocus={startRecording}
      onClick={startRecording}
      onBlur={() => setRecording(false)}
      onKeyDown={(event) => {
        if (event.key === 'Tab') return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape') {
          setRecording(false)
          event.currentTarget.blur()
          return
        }
        const result = recordShortcutFromKeyboardEvent(event, platform)
        setPreview(result.preview)
        setRecording(true)
        if (!result.complete) return
        if (result.accelerator) {
          onChange(result.accelerator)
          setRecording(false)
        } else {
          onInvalid()
        }
      }}
      placeholder={recording ? placeholder : unsetText}
      value={recording ? preview : formatShortcutForDisplay(accelerator, platform)}
    />
  )
}
