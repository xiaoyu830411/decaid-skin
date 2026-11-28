import { createLogger } from '../logging/logger'
import { DRINK_SHARE_FILE_SUFFIX } from './share'
import type { ShareableDrink } from './model'
import { isSupportedDrinkImage, isValidDrinkProfileId, parseShareableDrink } from './model'

const log = createLogger('info')

export const SHARE_SESSION_SCHEMA_VERSION = 1
export const SHARE_SNAPSHOT_TTL_MS = 10 * 60 * 1000
export const PHONE_ENTRY_TTL_MS = 2 * 60 * 60 * 1000
const MAX_SNAPSHOT_PAYLOAD = 600_000
const PAGE_BACKGROUND_PATTERN = /^#[0-9a-fA-F]{6}$/

export type ShareSnapshotKind = 'drink' | 'profile'

export interface ShareSnapshot {
  schemaVersion: 1
  token: string
  createdAt: number
  expiresAt: number
  fileName: string
  /** 分享对象：drink=饮品分享文件；profile=官方单条曲线 JSON。缺省为 drink。 */
  kind?: ShareSnapshotKind
  /** 分享序列化文本，手机下载页按对应边界再解析一次。 */
  payload: string
  /** 创建会话时主页当前饮品的背景色；旧会话缺省使用默认背景。 */
  pageBackground?: string
}

export interface PhoneEntryDraft {
  drink: ShareableDrink
  /** 用户上传的自定义图片（PNG data URI）；存在时平板按自定义图标应用。 */
  image?: string
  /** 选择的已有曲线；缺省时平板保留草稿原曲线。 */
  profileId?: string
}

export type PhoneEntryStatus = 'open' | 'submitted' | 'closed'

/** 会话用途：entry=手机录入草稿；import=手机回传分享文件原文。缺省为 entry。 */
export type PhoneEntryMode = 'entry' | 'import'

/** import 模式的分享对象：drink=饮品分享文件；profile=官方曲线 JSON。缺省为 drink。 */
export type PhoneEntryImportKind = 'drink' | 'profile'

export interface PhoneEntrySession {
  schemaVersion: 1
  token: string
  createdAt: number
  expiresAt: number
  status: PhoneEntryStatus
  mode?: PhoneEntryMode
  /** 仅 import 模式：区分回传文件按饮品还是曲线解析。 */
  importKind?: PhoneEntryImportKind
  /** 打开会话时平板写入的当前草稿，供手机预填编辑；结构与 draft 相同。仅 entry 模式。 */
  initial?: PhoneEntryDraft
  draft?: PhoneEntryDraft
  /** import 模式 submitted 时手机回传的分享文件原文；平板按本地导入同一路径整份解析。 */
  sharePayload?: string
  /** 创建会话时主页当前饮品的背景色；旧会话缺省使用默认背景。 */
  pageBackground?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isToken(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 64
}

function isEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
}

function hasValidLifetime(value: Record<string, unknown>, ttlMs: number): boolean {
  if (!isEpoch(value.createdAt) || !isEpoch(value.expiresAt)) return false
  const lifetime = value.expiresAt - value.createdAt
  return lifetime > 0 && lifetime <= ttlMs
}

export function isShareSessionExpired(session: { expiresAt: number }, now: number): boolean {
  return now >= session.expiresAt
}

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function isLanIpv4(value: string): boolean {
  const match = IPV4_PATTERN.exec(value)
  if (!match) return false
  const octets = match.slice(1).map(Number)
  return octets.every((octet) => octet >= 0 && octet <= 255) && value !== '0.0.0.0'
}

export function buildShareDownloadUrl(input: { localIp: string; port: number; token: string }): string | null {
  return buildLanUrl('share', input)
}

export function buildPhoneEntryUrl(input: { localIp: string; port: number; token: string }): string | null {
  return buildLanUrl('entry', input)
}

function buildLanUrl(queryKey: 'share' | 'entry', input: { localIp: string; port: number; token: string }): string | null {
  if (!isLanIpv4(input.localIp)) return null
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) return null
  if (!isToken(input.token)) return null
  return `http://${input.localIp}:${input.port}/?${queryKey}=${encodeURIComponent(input.token)}`
}

export function buildShareSnapshot(input: { token: string; fileName: string; payload: string; now: number; kind?: ShareSnapshotKind; pageBackground?: string }): ShareSnapshot {
  return {
    schemaVersion: SHARE_SESSION_SCHEMA_VERSION,
    token: input.token,
    createdAt: input.now,
    expiresAt: input.now + SHARE_SNAPSHOT_TTL_MS,
    fileName: input.fileName,
    ...(input.kind ? { kind: input.kind } : {}),
    payload: input.payload,
    ...(input.pageBackground ? { pageBackground: input.pageBackground } : {}),
  }
}

const SNAPSHOT_KEYS = new Set(['schemaVersion', 'token', 'createdAt', 'expiresAt', 'fileName', 'kind', 'payload', 'pageBackground'])
const SHARE_SNAPSHOT_KINDS = new Set<ShareSnapshotKind>(['drink', 'profile'])

export function parseShareSnapshot(value: unknown): ShareSnapshot | null {
  if (!isRecord(value)) return null
  for (const key of Object.keys(value)) {
    if (!SNAPSHOT_KEYS.has(key)) return null
  }
  if (value.schemaVersion !== SHARE_SESSION_SCHEMA_VERSION) return null
  if (!isToken(value.token)) return null
  if (!hasValidLifetime(value, SHARE_SNAPSHOT_TTL_MS)) return null
  if (value.kind !== undefined && (typeof value.kind !== 'string' || !SHARE_SNAPSHOT_KINDS.has(value.kind as ShareSnapshotKind))) return null
  const kind = (value.kind as ShareSnapshotKind | undefined) ?? 'drink'
  // 饮品分享文件有固定后缀；曲线分享是官方 .json
  const requiredSuffix = kind === 'profile' ? '.json' : DRINK_SHARE_FILE_SUFFIX
  if (typeof value.fileName !== 'string' || value.fileName.trim().length === 0
    || value.fileName.length > 160 || !value.fileName.endsWith(requiredSuffix)) return null
  if (typeof value.payload !== 'string' || value.payload.length === 0 || value.payload.length > MAX_SNAPSHOT_PAYLOAD) return null
  if (value.pageBackground !== undefined && (typeof value.pageBackground !== 'string'
    || !PAGE_BACKGROUND_PATTERN.test(value.pageBackground))) return null
  return {
    schemaVersion: SHARE_SESSION_SCHEMA_VERSION,
    token: value.token,
    createdAt: value.createdAt as number,
    expiresAt: value.expiresAt as number,
    fileName: value.fileName,
    ...(value.kind !== undefined ? { kind: value.kind as ShareSnapshotKind } : {}),
    payload: value.payload,
    ...(value.pageBackground !== undefined ? { pageBackground: value.pageBackground as string } : {}),
  }
}

export function buildPhoneEntrySession(input: { token: string; now: number; initial?: PhoneEntryDraft; mode?: PhoneEntryMode; importKind?: PhoneEntryImportKind; pageBackground?: string }): PhoneEntrySession {
  return {
    schemaVersion: SHARE_SESSION_SCHEMA_VERSION,
    token: input.token,
    createdAt: input.now,
    expiresAt: input.now + PHONE_ENTRY_TTL_MS,
    status: 'open',
    ...(input.mode ? { mode: input.mode } : {}),
    ...(input.mode === 'import' && input.importKind ? { importKind: input.importKind } : {}),
    ...(input.mode !== 'import' && input.initial ? { initial: input.initial } : {}),
    ...(input.pageBackground ? { pageBackground: input.pageBackground } : {}),
  }
}

const SESSION_KEYS = new Set(['schemaVersion', 'token', 'createdAt', 'expiresAt', 'status', 'mode', 'importKind', 'initial', 'draft', 'sharePayload', 'pageBackground'])
const DRAFT_KEYS = new Set(['drink', 'image', 'profileId'])
const PHONE_ENTRY_STATUSES = new Set<PhoneEntryStatus>(['open', 'submitted', 'closed'])
const PHONE_ENTRY_MODES = new Set<PhoneEntryMode>(['entry', 'import'])
const PHONE_ENTRY_IMPORT_KINDS = new Set<PhoneEntryImportKind>(['drink', 'profile'])
const MAX_PHONE_IMPORT_PAYLOAD = 600_000

function parsePhoneEntryDraft(value: unknown): PhoneEntryDraft | null {
  if (!isRecord(value)) return null
  for (const key of Object.keys(value)) {
    if (!DRAFT_KEYS.has(key)) return null
  }
  const drink = parseShareableDrink(value.drink)
  if (!drink) return null
  let image: string | undefined
  if (value.image !== undefined) {
    // 手机上传只接受 data URI；内置图路径由平板本地映射，不从网络取值。
    if (!isSupportedDrinkImage(value.image) || !value.image.startsWith('data:')) return null
    image = value.image
  }
  let profileId: string | undefined
  if (value.profileId !== undefined) {
    if (!isValidDrinkProfileId(value.profileId)) return null
    profileId = value.profileId
  }
  return { drink, ...(image ? { image } : {}), ...(profileId ? { profileId } : {}) }
}

export function parsePhoneEntrySession(value: unknown): PhoneEntrySession | null {
  if (!isRecord(value)) return null
  for (const key of Object.keys(value)) {
    if (!SESSION_KEYS.has(key)) return null
  }
  if (value.schemaVersion !== SHARE_SESSION_SCHEMA_VERSION) return null
  if (!isToken(value.token)) return null
  if (!hasValidLifetime(value, PHONE_ENTRY_TTL_MS)) return null
  if (typeof value.status !== 'string' || !PHONE_ENTRY_STATUSES.has(value.status as PhoneEntryStatus)) return null
  const status = value.status as PhoneEntryStatus
  if (value.mode !== undefined && (typeof value.mode !== 'string' || !PHONE_ENTRY_MODES.has(value.mode as PhoneEntryMode))) return null
  const mode = (value.mode as PhoneEntryMode | undefined) ?? 'entry'
  if (value.importKind !== undefined) {
    // importKind 只对 import 模式有意义；entry 会话携带即视为篡改。
    if (mode !== 'import' || typeof value.importKind !== 'string'
      || !PHONE_ENTRY_IMPORT_KINDS.has(value.importKind as PhoneEntryImportKind)) {
      log.warn('phone entry session rejected invalid import kind', { mode })
      return null
    }
  }
  // 两种模式的载荷互斥：import 只回传分享文件原文，entry 只回传草稿。
  if (mode === 'import' && (value.initial !== undefined || value.draft !== undefined)) {
    log.warn('phone entry session rejected draft fields in import mode')
    return null
  }
  if (mode === 'entry' && value.sharePayload !== undefined) {
    log.warn('phone entry session rejected share payload in entry mode')
    return null
  }
  let initial: PhoneEntryDraft | undefined
  if (value.initial !== undefined) {
    initial = parsePhoneEntryDraft(value.initial) ?? undefined
    if (!initial) {
      log.warn('phone entry session rejected invalid initial draft')
      return null
    }
  }
  let draft: PhoneEntryDraft | undefined
  if (mode === 'entry' && status === 'submitted') {
    draft = parsePhoneEntryDraft(value.draft) ?? undefined
    if (!draft) {
      log.warn('phone entry session rejected invalid draft')
      return null
    }
  } else if (value.draft !== undefined) {
    return null
  }
  let sharePayload: string | undefined
  if (mode === 'import' && status === 'submitted') {
    if (typeof value.sharePayload !== 'string' || value.sharePayload.length === 0 || value.sharePayload.length > MAX_PHONE_IMPORT_PAYLOAD) {
      log.warn('phone entry session rejected invalid share payload', { length: typeof value.sharePayload === 'string' ? value.sharePayload.length : null })
      return null
    }
    sharePayload = value.sharePayload
  } else if (value.sharePayload !== undefined) {
    return null
  }
  if (value.pageBackground !== undefined && (typeof value.pageBackground !== 'string'
    || !PAGE_BACKGROUND_PATTERN.test(value.pageBackground))) return null
  return {
    schemaVersion: SHARE_SESSION_SCHEMA_VERSION,
    token: value.token,
    createdAt: value.createdAt as number,
    expiresAt: value.expiresAt as number,
    status,
    ...(value.mode !== undefined ? { mode: value.mode as PhoneEntryMode } : {}),
    ...(value.importKind !== undefined ? { importKind: value.importKind as PhoneEntryImportKind } : {}),
    ...(initial ? { initial } : {}),
    ...(draft ? { draft } : {}),
    ...(sharePayload !== undefined ? { sharePayload } : {}),
    ...(value.pageBackground !== undefined ? { pageBackground: value.pageBackground as string } : {}),
  }
}
