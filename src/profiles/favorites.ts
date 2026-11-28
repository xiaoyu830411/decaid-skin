import { createLogger } from '../logging/logger'

const log = createLogger('info')

export const PROFILE_FAVORITES_NAMESPACE = 'easy-mode'
export const PROFILE_FAVORITES_KEY = 'profileFavorites'

/** 曲线收藏：只是自由创作列表的排序键，存 skin 侧 KV，不动宿主数据。 */
export interface ProfileFavorites {
  schemaVersion: 1
  ids: string[]
}

export const DEFAULT_PROFILE_FAVORITES: ProfileFavorites = { schemaVersion: 1, ids: [] }

const PROFILE_ID_PATTERN = /^profile:[0-9a-f]{20}$/

export function parseProfileFavorites(value: unknown): ProfileFavorites | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (record.schemaVersion !== 1 || !Array.isArray(record.ids)) return null
  const ids: string[] = []
  for (const id of record.ids) {
    if (typeof id !== 'string' || !PROFILE_ID_PATTERN.test(id)) {
      log.warn('profile favorites rejected', { reason: 'invalid-id', id: typeof id === 'string' ? id : typeof id })
      return null
    }
    if (!ids.includes(id)) ids.push(id)
  }
  return { schemaVersion: 1, ids }
}

export function toggleFavoriteId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((existing) => existing !== id) : [...ids, id]
}

/** 收藏组在前、组内维持 compare 顺序；纯排序键，不改动组内既有规则。 */
export function sortWithFavoritesFirst<T extends { id: string }>(
  records: T[],
  favorites: ReadonlySet<string>,
  compare: (a: T, b: T) => number,
): T[] {
  const favoriteRecords = records.filter((record) => favorites.has(record.id))
  const rest = records.filter((record) => !favorites.has(record.id))
  return [...favoriteRecords.sort(compare), ...rest.sort(compare)]
}
