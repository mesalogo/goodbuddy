export function formatCompactTokens(tokens: number): string {
  if (tokens < 1_000) {
    return tokens.toLocaleString()
  }
  const value = tokens / 1_000
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)}K`
}

const tokenMagnitudeUnits = [
  { size: 1_000_000_000, suffix: 'B' },
  { size: 1_000_000, suffix: 'M' },
  { size: 1_000, suffix: 'K' }
] as const

/** Readable magnitude for a raw token count, e.g. 244000 → "244K", 1500000 → "1.5M". */
export function formatTokenMagnitude(
  tokens: number,
  { approximateMark = true }: { approximateMark?: boolean } = {}
): string {
  const approx = approximateMark ? '≈' : ''
  for (let index = tokenMagnitudeUnits.length - 1; index >= 0; index -= 1) {
    const unit = tokenMagnitudeUnits[index]!
    if (tokens < unit.size) break
    const larger = tokenMagnitudeUnits[index - 1]
    if (larger && tokens >= larger.size) continue
    const value = tokens / unit.size
    const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2
    const rounded = Number(value.toFixed(digits))
    // 999999 rounds to 1000K; show the next unit instead.
    if (larger && rounded >= 1_000) {
      return `${approx}${Number((tokens / larger.size).toFixed(2))}${larger.suffix}`
    }
    return `${rounded === value ? '' : approx}${rounded}${unit.suffix}`
  }
  return tokens.toLocaleString()
}
