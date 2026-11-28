import { parseShotRecord } from '../decaid/shots'
import { parseProfileData } from '../decaid/profile'
import { createLogger } from '../logging/logger'

const log = createLogger('info')

export const MAX_SHOT_SHARE_BYTES = 32 * 1024 * 1024
export const MAX_RECORDED_PROFILE_SHARE_BYTES = 600_000
const UNSAFE_FILENAME_CHARS = /[\\/:*?"<>|\x00-\x1f]/g
const MAX_SHARE_TITLE_LENGTH = 120

export type ShotShareResult =
  | { ok: true; text: string; bytes: number }
  | { ok: false; reason: 'invalid' | 'tooLarge' }

function serializeJsonValue(value: unknown, maximum: number): ShotShareResult {
  try {
    const text = JSON.stringify(value, (_key, nested: unknown) => {
      if ((typeof nested === 'number' && !Number.isFinite(nested))
        || nested === undefined || typeof nested === 'function' || typeof nested === 'symbol' || typeof nested === 'bigint') {
        throw new TypeError(`value is not lossless JSON: ${typeof nested}`)
      }
      return nested
    }, 2)
    const bytes = new TextEncoder().encode(text).byteLength
    if (bytes > maximum) {
      log.warn('share JSON exceeded byte limit', { bytes, maximum })
      return { ok: false, reason: 'tooLarge' }
    }
    return { ok: true, text, bytes }
  } catch (error) {
    log.warn('share JSON rejected non-JSON data', { error: String(error) })
    return { ok: false, reason: 'invalid' }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 导出完整原生 ShotRecord，而不是图表详情使用的窄化模型。 */
export function serializeShotShare(source: unknown): ShotShareResult {
  if (!parseShotRecord(source)) {
    log.warn('shot share rejected invalid native record')
    return { ok: false, reason: 'invalid' }
  }
  return serializeJsonValue(source, MAX_SHOT_SHARE_BYTES)
}

/** 导出 Shot 内嵌的记录时 Profile，保留官方原生字段。 */
export function serializeRecordedProfileShare(source: unknown): ShotShareResult {
  if (!isRecord(source) || !isRecord(source.workflow)
    || !parseProfileData(source.workflow.profile, { recorded: true })) {
    log.warn('recorded profile share rejected invalid native record')
    return { ok: false, reason: 'invalid' }
  }
  return serializeJsonValue(source.workflow.profile, MAX_RECORDED_PROFILE_SHARE_BYTES)
}

export function buildHistoryShareFileStem(title: string, startedAt: string): string | null {
  const date = new Date(startedAt)
  if (typeof title !== 'string' || typeof startedAt !== 'string' || !Number.isFinite(date.getTime())) return null
  const base = title.replace(UNSAFE_FILENAME_CHARS, '').trim()
    .slice(0, MAX_SHARE_TITLE_LENGTH).trim() || 'shot'
  const pad = (value: number) => String(value).padStart(2, '0')
  const timestamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
    + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `${base}-${timestamp}`
}
