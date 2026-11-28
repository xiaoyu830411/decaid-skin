import { parseProfileData, type ProfileData } from '../decaid/profile'
import { createLogger } from '../logging/logger'
import type { Drink, ShareableDrink } from './model'
import { parseShareableDrink, shareableDrinkFrom } from './model'

const log = createLogger('info')

export const DRINK_SHARE_FORMAT = 'easy-mode-drink'
export const DRINK_SHARE_SCHEMA_VERSION = 1
export const DRINK_SHARE_FILE_SUFFIX = '.easymode-drink.json'

export interface DrinkShare {
  drink: ShareableDrink
  /** 原始 Decent Profile JSON（深拷贝），保留自己的 version 与未建模字段。 */
  profile: Record<string, unknown>
  /** 通过标准边界校验后的建模子集，用于同名匹配与创建。 */
  profileData: ProfileData
}

export type DrinkShareFailure = 'json' | 'format' | 'version' | 'drink' | 'profile'

export type DrinkShareParseResult =
  | { ok: true; value: DrinkShare }
  | { ok: false; reason: DrinkShareFailure }

const ENVELOPE_KEYS = new Set(['format', 'schemaVersion', 'drink', 'profile'])

const UNSAFE_FILENAME_CHARS = /[\\/:*?"<>|-]/g
const MAX_FILENAME_BASE = 60

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function buildShareFileName(name: string, now: Date): string {
  const base = name
    .replace(UNSAFE_FILENAME_CHARS, '')
    .trim()
    .slice(0, MAX_FILENAME_BASE)
    .trim() || 'drink'
  const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`
    + `-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
  return `${base}-${stamp}${DRINK_SHARE_FILE_SUFFIX}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseDrinkShare(text: string): DrinkShareParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (cause) {
    log.warn('share parse rejected malformed json', { error: String(cause) })
    return { ok: false, reason: 'json' }
  }
  if (!isRecord(raw)) {
    log.warn('share parse rejected non-object envelope')
    return { ok: false, reason: 'json' }
  }
  for (const key of Object.keys(raw)) {
    if (!ENVELOPE_KEYS.has(key)) {
      log.warn('share parse rejected unknown envelope key', { key })
      return { ok: false, reason: 'format' }
    }
  }
  if (raw.format !== DRINK_SHARE_FORMAT) {
    log.warn('share parse rejected format', { format: raw.format })
    return { ok: false, reason: 'format' }
  }
  if (raw.schemaVersion !== DRINK_SHARE_SCHEMA_VERSION) {
    log.warn('share parse rejected schema version', { schemaVersion: raw.schemaVersion })
    return { ok: false, reason: 'version' }
  }
  const drink = parseShareableDrink(raw.drink)
  if (!drink) {
    log.warn('share parse rejected drink payload')
    return { ok: false, reason: 'drink' }
  }
  const profileData = parseProfileData(raw.profile)
  if (!profileData) {
    log.warn('share parse rejected invalid profile', { title: (raw.profile as { title?: unknown })?.title })
    return { ok: false, reason: 'profile' }
  }
  if (profileData.beverage_type !== 'espresso' && profileData.beverage_type !== 'pourover') {
    log.warn('share parse rejected beverage type', { beverageType: profileData.beverage_type, title: profileData.title })
    return { ok: false, reason: 'profile' }
  }
  log.info('share parsed', { name: drink.translations[drink.defaultLanguage]?.name, profileTitle: profileData.title })
  return { ok: true, value: { drink, profile: raw.profile as Record<string, unknown>, profileData } }
}

export function serializeDrinkShare(drink: Drink, profile: unknown): string | null {
  const profileData = parseProfileData(profile)
  if (!profileData) {
    log.warn('share serialize rejected invalid profile', { title: (profile as { title?: unknown })?.title })
    return null
  }
  if (profileData.beverage_type !== 'espresso' && profileData.beverage_type !== 'pourover') {
    log.warn('share serialize rejected beverage type', { beverageType: profileData.beverage_type, title: profileData.title })
    return null
  }
  // 不信任传入的 Drink：重新通过分享边界校验一次，越界字段直接拒绝。
  const drinkPayload = parseShareableDrink(shareableDrinkFrom(drink))
  if (!drinkPayload) {
    log.warn('share serialize rejected invalid drink', { drinkId: drink.id })
    return null
  }
  try {
    return JSON.stringify({
      format: DRINK_SHARE_FORMAT,
      schemaVersion: DRINK_SHARE_SCHEMA_VERSION,
      drink: drinkPayload,
      profile,
    }, null, 2)
  } catch (cause) {
    log.error('share serialize failed to encode json', { drinkId: drink.id, error: String(cause) })
    return null
  }
}
