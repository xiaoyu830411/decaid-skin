export function normalizedDrinkName(name: string): string {
  return name.trim().normalize('NFKC').toLocaleLowerCase()
}

export interface CopyNameInput {
  base: string
  suffix: string
  numberedSuffix: (number: number) => string
  taken: ReadonlySet<string>
  maxLength?: number
}

const MAX_COPY_ATTEMPTS = 1000

export function buildCopyName({ base, suffix, numberedSuffix, taken, maxLength = 40 }: CopyNameInput): string {
  const trimmed = base.trim()
  if (!trimmed) return ''
  const withTail = (tail: string) => `${trimmed.slice(0, Math.max(0, maxLength - tail.length))}${tail}`
  const first = withTail(suffix)
  if (!taken.has(normalizedDrinkName(first))) return first
  for (let number = 2; number <= MAX_COPY_ATTEMPTS; number += 1) {
    const candidate = withTail(numberedSuffix(number))
    if (!taken.has(normalizedDrinkName(candidate))) return candidate
  }
  return withTail(numberedSuffix(MAX_COPY_ATTEMPTS))
}
