const MAX_TAGS = 12
const MAX_TAG_LENGTH = 24

export function parseTagInput(value: string): string[] {
  return value.split(/[、,，]/).map((tag) => tag.trim()).filter(Boolean)
}

export function isTagListValid(tags: readonly string[]): boolean {
  return tags.length <= MAX_TAGS && tags.every((tag) => tag.length <= MAX_TAG_LENGTH)
}
