import { isValidProfileMetadata, parseProfileData, type ProfileData, type ProfileMetadata } from '../decaid/profile'
import { createLogger } from '../logging/logger'

const log = createLogger('info')

/** 分享文件就是官方单条 Profile JSON；导入 additionally 接受 decaid 宿主导出的记录数组。 */
export interface ProfileShareEntry {
  profile: ProfileData
  /** 仅记录数组携带且通过严格校验的 metadata；单条分享没有。 */
  metadata?: ProfileMetadata
}

export interface ProfileShareEntryFailure {
  index: number
  title: string | null
  reason: 'profile' | 'metadata'
}

export type ProfileShareParseResult =
  | { ok: true; source: 'single' | 'records'; entries: ProfileShareEntry[]; failures: ProfileShareEntryFailure[] }
  | { ok: false; reason: 'json' | 'shape' | 'empty' | 'profile' }

const UNSAFE_FILENAME_CHARS = /[\\/:*?"<>|\x00-\x1f]/g
const MAX_FILENAME_BASE = 120

export function buildProfileShareFileName(title: string): string {
  const base = title
    .replace(UNSAFE_FILENAME_CHARS, '')
    .trim()
    .slice(0, MAX_FILENAME_BASE)
    .trim() || 'profile'
  return `${base}.json`
}

export function serializeProfileShare(profile: ProfileData): string | null {
  // 不信任传入对象：序列化前重新过一遍严格边界。
  const validated = parseProfileData(profile)
  if (!validated) {
    log.warn('serialize profile share rejected', { title: typeof profile?.title === 'string' ? profile.title : null })
    return null
  }
  return JSON.stringify(validated, null, 2)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rawTitle(value: unknown): string | null {
  if (!isRecord(value)) return null
  const profile = value.profile
  if (!isRecord(profile)) return null
  return typeof profile.title === 'string' && profile.title.trim() ? profile.title : null
}

export function parseProfileShare(text: string): ProfileShareParseResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (cause) {
    log.warn('profile share parse failed', { error: String(cause) })
    return { ok: false, reason: 'json' }
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return { ok: false, reason: 'empty' }
    const entries: ProfileShareEntry[] = []
    const failures: ProfileShareEntryFailure[] = []
    parsed.forEach((item, index) => {
      // 宿主导出记录为 {id, profile, metadata}；id/visibility 等由宿主重新分配，导入时忽略。
      const profile = isRecord(item) ? parseProfileData(item.profile) : null
      if (!profile) {
        failures.push({ index, title: rawTitle(item), reason: 'profile' })
        return
      }
      if (isRecord(item) && item.metadata !== undefined && !isValidProfileMetadata(item.metadata)) {
        failures.push({ index, title: profile.title, reason: 'metadata' })
        return
      }
      entries.push({
        profile,
        ...(isRecord(item) && item.metadata !== undefined ? { metadata: item.metadata as ProfileMetadata } : {}),
      })
    })
    log.info('profile share records parsed', { total: parsed.length, valid: entries.length, failed: failures.length })
    return { ok: true, source: 'records', entries, failures }
  }

  if (!isRecord(parsed)) return { ok: false, reason: 'shape' }
  const single = parseProfileData(parsed)
  if (!single) {
    log.warn('profile share single profile rejected', { hasTitle: typeof parsed.title === 'string' })
    return { ok: false, reason: 'profile' }
  }
  return { ok: true, source: 'single', entries: [{ profile: single }], failures: [] }
}
