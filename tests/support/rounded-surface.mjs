// Runs in Chromium, not jsdom. Only for boxes with four equal circular corners.
const { document, getComputedStyle } = globalThis

export function checkCorners(selector) {
  const box = document.querySelector(selector)
  if (!box?.getClientRects().length) return [`${selector}: missing or hidden`]
  const style = getComputedStyle(box)
  const rect = box.getBoundingClientRect()
  const radius = Math.min(parseFloat(style.borderTopLeftRadius), rect.width / 2, rect.height / 2)
  if (!style.borderRadius.match(/^\d+(\.\d+)?px$/) || radius < 8) return [`${selector}: unexpected corners ${style.borderRadius}`]
  const issues = []
  const scroll = new Map()
  for (let p = box.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight || p.scrollWidth > p.clientWidth) scroll.set(p, [p.scrollLeft, p.scrollTop])
  }
  try {
    for (const edge of ['start', 'end']) {
      box.scrollIntoView({ block: edge, inline: 'nearest', behavior: 'instant' })
      const r = box.getBoundingClientRect()
      // On the diagonal the arc starts at ~0.293r. Probe both sides, away from antialiasing.
      for (const side of ['left', 'right']) {
        const hits = d => document.elementsFromPoint(
          side === 'left' ? r.left + d : r.right - d,
          edge === 'start' ? r.top + d : r.bottom - d
        ).filter(e => box.contains(e))
        const outside = hits(radius * 0.18)
        if (outside.length) issues.push(`${edge}-${side}: outside hit ${outside[0].className}`)
        if (!hits(radius * 0.6).includes(box)) issues.push(`${edge}-${side}: inside not reachable`)
      }
    }
  } finally {
    for (const [element, [left, top]] of scroll) element.scrollTo({ left, top, behavior: 'instant' })
  }
  return issues
}

export function checkSegmentedControl(selector) {
  const issues = checkCorners(selector)
  const box = document.querySelector(selector)
  const button = box.querySelector('[aria-pressed="true"]')
  const indicator = box.querySelector('.segmented-indicator')
  // The sliding background ignores pointer input, so it needs a geometry check.
  const a = button.getBoundingClientRect(), b = indicator.getBoundingClientRect()
  for (const edge of ['left', 'top', 'right', 'bottom']) {
    if (Math.abs(a[edge] - b[edge]) > 0.5) issues.push(`indicator ${edge}: ${b[edge]} vs ${a[edge]}`)
  }
  if (getComputedStyle(button).borderRadius !== getComputedStyle(indicator).borderRadius) issues.push('indicator radius differs from option')
  return issues
}

export function checkGraphFrame() {
  const root = document.querySelector('.supervisor-workspace')
  const issues = checkCorners('.supervisor-workspace__graph-layout')
  const canvas = root.querySelector('.supervisor-workspace__graph-canvas')
  const list = root.querySelector('.supervisor-workspace__graph-list')
  const detail = root.querySelector('.supervisor-workspace__detail')
  const drawer = root.clientWidth <= 1190
  const visible = e => Boolean(e?.getClientRects().length)
  if (visible(canvas.querySelector('.supervisor-workspace__detail-toggle')) !== drawer) issues.push('unexpected detail trigger visibility')
  if (visible(detail.querySelector('.supervisor-workspace__detail-toggle')) !== (drawer && visible(detail))) issues.push('unexpected close button visibility')
  const a = canvas.getBoundingClientRect(), b = list.getBoundingClientRect()
  const narrow = root.clientWidth <= 860
  const gap = narrow ? b.top - a.bottom : a.left - b.right
  if (Math.abs(gap) > 0.5) issues.push(`list/canvas gap ${gap}px`)
  const c = getComputedStyle(canvas), l = getComputedStyle(list)
  const seam = narrow ? [c.borderBottomWidth, l.borderTopWidth] : [l.borderRightWidth, c.borderLeftWidth]
  if (seam.reduce((sum, width) => sum + parseFloat(width), 0) !== 1) issues.push(`divider ${seam}`)
  if (c.borderTopWidth !== '0px') issues.push(`duplicate top border ${c.borderTopWidth}`)
  if (drawer && c.borderRightWidth !== '0px') issues.push('duplicate right border')
  if (!drawer && (!visible(detail) || parseFloat(c.borderRightWidth) + parseFloat(getComputedStyle(detail).borderLeftWidth) !== 1)) issues.push('missing detail column or incorrect divider')
  if (narrow && (l.borderTopLeftRadius !== '0px' || l.borderTopRightRadius !== '0px')) issues.push('rounded internal list seam')
  return issues
}
