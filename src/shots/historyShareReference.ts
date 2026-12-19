import type { ShotChartRange } from './chartRange'

export const HISTORY_SHARE_REFERENCE_TTL_MS = 10 * 60 * 1000

export interface HistoryShareReference {
  schemaVersion: 1
  token: string
  shotId: string
  createdAt: number
  expiresAt: number
  hasMeasurements: boolean
  /** PNG 跟随分享时的视图；旧引用缺省为实际范围。 */
  chartRange: ShotChartRange
  /** 创建引用时主页当前饮品的背景色；旧引用缺省使用默认背景。 */
  pageBackground?: string
}

export function buildHistoryShareReference(input: {
  token: string
  shotId: string
  hasMeasurements: boolean
  now: number
  chartRange?: ShotChartRange
  pageBackground?: string
}): HistoryShareReference {
  return {
    schemaVersion: 1,
    token: input.token,
    shotId: input.shotId,
    createdAt: input.now,
    expiresAt: input.now + HISTORY_SHARE_REFERENCE_TTL_MS,
    hasMeasurements: input.hasMeasurements,
    chartRange: input.chartRange ?? 'actual',
    ...(input.pageBackground ? { pageBackground: input.pageBackground } : {}),
  }
}

const REFERENCE_KEYS = new Set(['schemaVersion', 'token', 'shotId', 'createdAt', 'expiresAt', 'hasMeasurements', 'chartRange', 'pageBackground'])
const TOKEN_PATTERN = /^[0-9a-f]{32}$/
const PAGE_BACKGROUND_PATTERN = /^#[0-9a-fA-F]{6}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function isHistoryShareReferenceExpired(reference: HistoryShareReference, now: number): boolean {
  return now >= reference.expiresAt
}

export function parseHistoryShareReference(value: unknown, expectedToken: string): HistoryShareReference | null {
  if (!TOKEN_PATTERN.test(expectedToken) || !isRecord(value)
    || Object.keys(value).some((key) => !REFERENCE_KEYS.has(key))
    || value.schemaVersion !== 1 || value.token !== expectedToken
    || typeof value.shotId !== 'string' || value.shotId.length < 1 || value.shotId.length > 128
    || !isEpoch(value.createdAt) || !isEpoch(value.expiresAt)
    || value.expiresAt <= value.createdAt
    || value.expiresAt - value.createdAt > HISTORY_SHARE_REFERENCE_TTL_MS
    || typeof value.hasMeasurements !== 'boolean'
    || (value.chartRange !== undefined && value.chartRange !== 'actual' && value.chartRange !== 'fullPlan')
    || (value.pageBackground !== undefined && (typeof value.pageBackground !== 'string'
      || !PAGE_BACKGROUND_PATTERN.test(value.pageBackground)))) return null
  return {
    schemaVersion: 1,
    token: expectedToken,
    shotId: value.shotId,
    createdAt: value.createdAt,
    expiresAt: value.expiresAt,
    hasMeasurements: value.hasMeasurements,
    chartRange: value.chartRange as ShotChartRange | undefined ?? 'actual',
    ...(value.pageBackground !== undefined ? { pageBackground: value.pageBackground as string } : {}),
  }
}
