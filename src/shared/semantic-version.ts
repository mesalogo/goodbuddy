function parseSemanticVersion(
  value: string
): [bigint, bigint, bigint, string[] | undefined] {
  const match =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/u
      .exec(value)
  const prerelease = match?.[4]?.split('.')
  if (
    !match ||
    prerelease?.some(
      (part) =>
        part.length === 0 ||
        (
          /^\d+$/u.test(part) &&
          !/^(?:0|[1-9]\d*)$/u.test(part)
        )
    )
  ) {
    throw new Error(`Invalid semantic version: ${value}`)
  }
  return [
    BigInt(match[1]!),
    BigInt(match[2]!),
    BigInt(match[3]!),
    prerelease
  ]
}

/** False when either version cannot be compared. */
export function isNewerVersion(version: string, than: string): boolean {
  try {
    return compareSemanticVersions(version, than) > 0
  } catch {
    return false
  }
}

/** Newest first; versions GoodBuddy cannot compare are left out. */
export function newestVersionsFirst<T extends { version: string }>(
  items: readonly T[]
): T[] {
  return items
    .filter(({ version }) => {
      try {
        return compareSemanticVersions(version, version) === 0
      } catch {
        return false
      }
    })
    .sort((left, right) => compareSemanticVersions(right.version, left.version))
}

/** Ordering for the `major.minor.patch[-prerelease]` versions GoodBuddy publishes; throws on anything else. */
export function compareSemanticVersions(
  left: string,
  right: string
): number {
  const leftParts = parseSemanticVersion(left)
  const rightParts = parseSemanticVersion(right)
  for (const index of [0, 1, 2] as const) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] > rightParts[index] ? 1 : -1
    }
  }
  const leftPrerelease = leftParts[3]
  const rightPrerelease = rightParts[3]
  if (
    leftPrerelease === undefined &&
    rightPrerelease === undefined
  ) {
    return 0
  }
  if (leftPrerelease === undefined) {
    return 1
  }
  if (rightPrerelease === undefined) {
    return -1
  }
  for (
    let index = 0;
    index < Math.max(
      leftPrerelease.length,
      rightPrerelease.length
    );
    index += 1
  ) {
    const leftIdentifier = leftPrerelease[index]
    const rightIdentifier = rightPrerelease[index]
    if (leftIdentifier === undefined) {
      return -1
    }
    if (rightIdentifier === undefined) {
      return 1
    }
    if (leftIdentifier === rightIdentifier) {
      continue
    }
    const leftNumeric = /^\d+$/u.test(leftIdentifier)
    const rightNumeric = /^\d+$/u.test(rightIdentifier)
    if (leftNumeric && rightNumeric) {
      return BigInt(leftIdentifier) > BigInt(rightIdentifier)
        ? 1
        : -1
    }
    if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1
    }
    return leftIdentifier > rightIdentifier ? 1 : -1
  }
  return 0
}
