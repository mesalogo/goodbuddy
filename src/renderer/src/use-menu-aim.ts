import { useCallback, useEffect, useMemo, useRef } from 'react'

/** How long a pointer may rest inside the aim triangle before the hovered item wins. */
export const MENU_AIM_DELAY_MS = 300
/** Extra room above and below the target so near-miss diagonals still count. */
export const MENU_AIM_TOLERANCE_PX = 16
/** Pointer samples kept to estimate the movement direction. */
const TRAIL_LENGTH = 3

type Point = { x: number; y: number }

export function pointInTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
  const side = (u: Point, v: Point, w: Point): number =>
    (u.x - w.x) * (v.y - w.y) - (v.x - w.x) * (u.y - w.y)
  const d1 = side(p, a, b)
  const d2 = side(p, b, c)
  const d3 = side(p, c, a)
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0
  return !(hasNegative && hasPositive)
}

/**
 * Whether the pointer, moving from `origin` to `point`, is heading for `rect`.
 * The triangle spans the pointer origin and the target edge facing it.
 */
export function isAimingAt(
  origin: Point,
  point: Point,
  rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  tolerance = MENU_AIM_TOLERANCE_PX
): boolean {
  let edge: number
  if (origin.x <= rect.left) {
    if (point.x <= origin.x) return false
    edge = rect.left
  } else if (origin.x >= rect.right) {
    if (point.x >= origin.x) return false
    edge = rect.right
  } else {
    return false
  }
  return pointInTriangle(
    point,
    origin,
    { x: edge, y: rect.top - tolerance },
    { x: edge, y: rect.bottom + tolerance }
  )
}

export type MenuAim<T> = {
  /** Feed a pointer event over a source item; `key` is the item under the pointer, if any. */
  track: (event: { clientX: number; clientY: number }, key: T | null) => void
  /** Call when the pointer leaves the source list. */
  leave: () => void
  /** Call when the pointer reaches the target, or to drop any pending activation. */
  cancel: () => void
}

/**
 * Safe-triangle hover intent for two-pane menus: hovering a source item
 * activates it immediately, unless the pointer is travelling toward the
 * target pane, in which case activation waits until the pointer rests.
 */
export function useMenuAim<T>({
  targetRef,
  onActivate,
  delay = MENU_AIM_DELAY_MS,
  tolerance = MENU_AIM_TOLERANCE_PX
}: {
  targetRef: React.RefObject<HTMLElement | null>
  onActivate: (key: T) => void
  delay?: number
  tolerance?: number
}): MenuAim<T> {
  const trail = useRef<Point[]>([])
  const hovered = useRef<T | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const activate = useRef(onActivate)
  useEffect(() => {
    activate.current = onActivate
  }, [onActivate])

  const cancel = useCallback((): void => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current)
      timer.current = undefined
    }
  }, [])
  useEffect(() => cancel, [cancel])

  const track = useCallback(
    (event: { clientX: number; clientY: number }, key: T | null): void => {
      hovered.current = key
      const points = trail.current
      points.push({ x: event.clientX, y: event.clientY })
      if (points.length > TRAIL_LENGTH) points.shift()
      if (key === null) return
      const target = targetRef.current
      const origin = points[0]
      const point = points.at(-1)
      if (target && origin && point && isAimingAt(origin, point, target.getBoundingClientRect(), tolerance)) {
        // Restart on every move: the hovered item applies once the pointer rests.
        cancel()
        timer.current = window.setTimeout(() => {
          timer.current = undefined
          if (hovered.current !== null) activate.current(hovered.current)
        }, delay)
        return
      }
      cancel()
      activate.current(key)
    },
    [cancel, delay, targetRef, tolerance]
  )

  const leave = useCallback((): void => {
    hovered.current = null
    trail.current = []
  }, [])

  return useMemo(() => ({ track, leave, cancel }), [track, leave, cancel])
}
