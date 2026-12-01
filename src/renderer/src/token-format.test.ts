import { describe, expect, it } from 'vitest'
import { formatTokenMagnitude } from './token-format'

describe('formatTokenMagnitude', () => {
  it.each([
    [999, '999'],
    [32_000, '32K'],
    [32_768, '≈32.8K'],
    [244_000, '244K'],
    [999_999, '≈1M'],
    [1_000_000, '1M'],
    [1_500_000, '1.5M'],
    [2_000_000_000, '2B']
  ])('formats %d as %s', (tokens, expected) => {
    expect(formatTokenMagnitude(tokens)).toBe(expected)
  })

  it('can omit the approximate mark for prose that already says "about"', () => {
    expect(formatTokenMagnitude(32_768, { approximateMark: false })).toBe('32.8K')
  })
})
