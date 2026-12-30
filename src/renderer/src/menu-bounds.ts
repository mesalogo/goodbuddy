/** Room kept between a menu and the edge it must stay within. */
const MARGIN = 8

/** Where a menu can be seen: its window, less what the ancestors that clip overflow cut off. */
export function clippingBounds(element: HTMLElement): { left: number; right: number; top: number } {
  const view = element.ownerDocument.defaultView ?? window
  const bounds = { left: MARGIN, right: view.innerWidth - MARGIN, top: MARGIN }
  // A popover is drawn above the page, so nothing around it cuts it off.
  for (let node = element.parentElement; node && !node.hasAttribute('popover'); node = node.parentElement) {
    const style = view.getComputedStyle(node)
    if (!/(hidden|clip|auto|scroll)/u.test(style.overflowX + style.overflow)) continue
    const rect = node.getBoundingClientRect()
    bounds.left = Math.max(bounds.left, rect.left + MARGIN)
    bounds.right = Math.min(bounds.right, rect.right - MARGIN)
    bounds.top = Math.max(bounds.top, rect.top + MARGIN)
  }
  return bounds
}

/** A menu that opens upwards scrolls instead of reaching past the top. */
export function fitMenuBelowTop(menu: HTMLElement): void {
  menu.style.maxHeight = ''
  if ((menu.ownerDocument.defaultView ?? window).getComputedStyle(menu).position === 'static') return
  const rect = menu.getBoundingClientRect()
  const { top } = clippingBounds(menu)
  if (rect.top < top) menu.style.maxHeight = `${Math.max(0, Math.floor(rect.bottom - top))}px`
}
