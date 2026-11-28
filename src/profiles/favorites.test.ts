import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROFILE_FAVORITES,
  parseProfileFavorites,
  sortWithFavoritesFirst,
  toggleFavoriteId,
} from './favorites'

const ID_A = 'profile:aaaaaaaaaaaaaaaaaaaa'
const ID_B = 'profile:bbbbbbbbbbbbbbbbbbbb'
const ID_C = 'profile:cccccccccccccccccccc'

describe('parseProfileFavorites', () => {
  it('接受合法存储值并去重', () => {
    expect(parseProfileFavorites({ schemaVersion: 1, ids: [ID_A, ID_B, ID_A] }))
      .toEqual({ schemaVersion: 1, ids: [ID_A, ID_B] })
    expect(parseProfileFavorites({ schemaVersion: 1, ids: [] })).toEqual({ schemaVersion: 1, ids: [] })
  })

  it('不信任存储：版本不符、结构非法、id 非法一律返回 null', () => {
    expect(parseProfileFavorites(null)).toBeNull()
    expect(parseProfileFavorites('favorites')).toBeNull()
    expect(parseProfileFavorites({ schemaVersion: 2, ids: [] })).toBeNull()
    expect(parseProfileFavorites({ schemaVersion: 1 })).toBeNull()
    expect(parseProfileFavorites({ schemaVersion: 1, ids: 'x' })).toBeNull()
    expect(parseProfileFavorites({ schemaVersion: 1, ids: ['not-a-profile'] })).toBeNull()
    expect(parseProfileFavorites({ schemaVersion: 1, ids: [ID_A, 42] })).toBeNull()
  })

  it('默认收藏为空', () => {
    expect(DEFAULT_PROFILE_FAVORITES).toEqual({ schemaVersion: 1, ids: [] })
  })
})

describe('toggleFavoriteId', () => {
  it('未收藏则追加，已收藏则移除，不修改原数组', () => {
    const start = [ID_A]
    const added = toggleFavoriteId(start, ID_B)
    expect(added).toEqual([ID_A, ID_B])
    const removed = toggleFavoriteId(added, ID_A)
    expect(removed).toEqual([ID_B])
    expect(start).toEqual([ID_A])
  })
})

describe('sortWithFavoritesFirst', () => {
  const byTitle = (a: { id: string; title: string }, b: { id: string; title: string }) => a.title.localeCompare(b.title)

  it('收藏组在前、组内维持给定比较器顺序，不修改原数组', () => {
    const records = [
      { id: ID_A, title: 'Alpha' },
      { id: ID_B, title: 'Beta' },
      { id: ID_C, title: 'Gamma' },
    ]
    const sorted = sortWithFavoritesFirst(records, new Set([ID_C, ID_B]), byTitle)
    expect(sorted.map((record) => record.id)).toEqual([ID_B, ID_C, ID_A])
    expect(records.map((record) => record.id)).toEqual([ID_A, ID_B, ID_C])
  })

  it('无收藏时等同于纯比较器排序；未知收藏 id 不影响结果', () => {
    const records = [
      { id: ID_B, title: 'Beta' },
      { id: ID_A, title: 'Alpha' },
    ]
    expect(sortWithFavoritesFirst(records, new Set(), byTitle).map((record) => record.id)).toEqual([ID_A, ID_B])
    expect(sortWithFavoritesFirst(records, new Set(['profile:dddddddddddddddddddd']), byTitle).map((record) => record.id))
      .toEqual([ID_A, ID_B])
  })
})
