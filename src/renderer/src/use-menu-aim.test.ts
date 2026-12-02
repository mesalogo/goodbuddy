import { describe, expect, it } from 'vitest'
import { isAimingAt } from './use-menu-aim'

const right = { left: 300, right: 600, top: 0, bottom: 400 }

describe('isAimingAt', () => {
  it('accepts movement toward the target inside the triangle', () => {
    expect(isAimingAt({ x: 40, y: 100 }, { x: 120, y: 140 }, right)).toBe(true)
  })

  it('rejects vertical, backward and out-of-triangle movement', () => {
    expect(isAimingAt({ x: 40, y: 100 }, { x: 40, y: 140 }, right)).toBe(false)
    expect(isAimingAt({ x: 40, y: 100 }, { x: 20, y: 100 }, right)).toBe(false)
    expect(isAimingAt({ x: 40, y: 100 }, { x: 50, y: 300 }, right)).toBe(false)
  })

  it('uses the facing edge when the target sits on the left', () => {
    const left = { left: 0, right: 200, top: 0, bottom: 400 }
    expect(isAimingAt({ x: 400, y: 100 }, { x: 330, y: 120 }, left)).toBe(true)
    expect(isAimingAt({ x: 400, y: 100 }, { x: 450, y: 120 }, left)).toBe(false)
  })

  it('ignores a pointer that already overlaps the target horizontally', () => {
    expect(isAimingAt({ x: 350, y: 100 }, { x: 360, y: 100 }, right)).toBe(false)
  })
})
