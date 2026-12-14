import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { agentRuntimeProviders } from '../../shared/runtime-selection-contracts'
import { RuntimeBrandIcon } from './RuntimeBrandIcon'

describe('RuntimeBrandIcon', () => {
  it('renders a decorative mark for every Runtime, with the GoodBuddy G for the direct model', () => {
    for (const provider of agentRuntimeProviders) {
      const { container, unmount } = render(<RuntimeBrandIcon provider={provider} />)
      const icon = container.querySelector(`[data-runtime-icon="${provider}"]`)
      expect(icon).not.toBeNull()
      expect(icon).toHaveAttribute('aria-hidden', 'true')
      if (provider === 'model') {
        const images = Array.from(icon?.querySelectorAll('img') ?? [])
        expect(images.map((image) => image.className)).toEqual([
          'runtime-brand-icon__goodbuddy-light',
          'runtime-brand-icon__goodbuddy-dark'
        ])
        expect(images.every((image) => image.getAttribute('alt') === '')).toBe(true)
      } else {
        expect(icon?.tagName.toLowerCase()).toBe('svg')
      }
      unmount()
    }
  })

  it('keeps the OpenCode logo at its 16x20 brand minimum and the others square', () => {
    const sizes = Object.fromEntries(
      (['opencode', 'continue', 'deepseek-harness', 'pi'] as const).map((provider) => {
        const { container, unmount } = render(<RuntimeBrandIcon provider={provider} />)
        const icon = container.querySelector('svg')
        const size = `${icon?.getAttribute('width')}x${icon?.getAttribute('height')}`
        unmount()
        return [provider, size]
      })
    )
    expect(sizes).toEqual({
      opencode: '16x20',
      continue: '16x16',
      'deepseek-harness': '16x16',
      pi: '16x16'
    })
  })
})
