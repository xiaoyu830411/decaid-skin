import { describe, expect, it } from 'vitest'
import type { ShareableDrink } from './model'
import {
  PHONE_ENTRY_TTL_MS,
  SHARE_SNAPSHOT_TTL_MS,
  buildPhoneEntrySession,
  buildPhoneEntryUrl,
  buildShareDownloadUrl,
  buildShareSnapshot,
  isShareSessionExpired,
  parsePhoneEntrySession,
  parseShareSnapshot,
} from './shareSession'

const PNG_DATA_URI = 'data:image/png;base64,iVBORw0KGgo='

const sharedDrink: ShareableDrink = {
  translations: { zh: { name: '浓缩', description: '短短一杯。', tags: ['经典'] } },
  defaultLanguage: 'zh',
  doseGrams: 18,
  yieldGrams: 36,
  temperatureC: 93,
  recipeNotes: '',
  roastLevel: 'medium',
  basket: 'standard',
  icon: 'coffee',
}

describe('buildShareSnapshot / parseShareSnapshot', () => {
  it('生成 10 分钟有效期的下载快照并可解析回', () => {
    const now = 1_700_000_000_000
    const snapshot = buildShareSnapshot({ token: 'tok-1', fileName: '浓缩-20261125-143000.easymode-drink.json', payload: '{"format":"easy-mode-drink"}', now })
    expect(snapshot.expiresAt - snapshot.createdAt).toBe(SHARE_SNAPSHOT_TTL_MS)
    expect(SHARE_SNAPSHOT_TTL_MS).toBe(10 * 60 * 1000)
    const parsed = parseShareSnapshot(snapshot)
    expect(parsed).toEqual(snapshot)
  })

  it('新快照保存主页背景色，旧快照可缺省，非法颜色严格拒绝', () => {
    const now = 1_700_000_000_000
    const snapshot = buildShareSnapshot({
      token: 'tok-color', fileName: 'a.easymode-drink.json', payload: '{}', now, pageBackground: '#A1b2C3',
    })
    expect(snapshot.pageBackground).toBe('#A1b2C3')
    expect(parseShareSnapshot(snapshot)).toEqual(snapshot)

    const legacy: Record<string, unknown> = { ...snapshot }
    delete legacy.pageBackground
    expect(parseShareSnapshot(legacy)).toEqual(legacy)
    for (const pageBackground of [null, 42, 'red', '#12345', '#1234567', '#GG0000']) {
      expect(parseShareSnapshot({ ...snapshot, pageBackground })).toBeNull()
    }
  })

  it('拒绝损坏快照：未知键、错误版本、非法文件名或超长载荷', () => {
    const now = 1_700_000_000_000
    const valid = buildShareSnapshot({ token: 'tok-1', fileName: 'a.easymode-drink.json', payload: '{}', now })
    expect(parseShareSnapshot(null)).toBeNull()
    expect(parseShareSnapshot({ ...valid, extra: 1 })).toBeNull()
    expect(parseShareSnapshot({ ...valid, schemaVersion: 2 })).toBeNull()
    expect(parseShareSnapshot({ ...valid, token: '' })).toBeNull()
    expect(parseShareSnapshot({ ...valid, fileName: 'a.json' })).toBeNull()
    expect(parseShareSnapshot({ ...valid, payload: 'x'.repeat(600_001) })).toBeNull()
  })

  it('拒绝有效期超过 10 分钟或不为正的快照', () => {
    const now = 1_700_000_000_000
    const valid = buildShareSnapshot({ token: 'tok-1', fileName: 'a.easymode-drink.json', payload: '{}', now })
    expect(parseShareSnapshot({ ...valid, expiresAt: valid.createdAt + SHARE_SNAPSHOT_TTL_MS + 1 })).toBeNull()
    expect(parseShareSnapshot({ ...valid, expiresAt: valid.createdAt })).toBeNull()
  })

  it('kind=profile 的快照携带曲线 .json 文件名并可解析回', () => {
    const now = 1_700_000_000_000
    const snapshot = buildShareSnapshot({ token: 'tok-2', fileName: 'Classic Italian Espresso.json', payload: '{"title":"x"}', now, kind: 'profile' })
    expect(snapshot.kind).toBe('profile')
    const parsed = parseShareSnapshot(snapshot)
    expect(parsed).toEqual(snapshot)
    expect(parsed?.kind).toBe('profile')
  })

  it('缺省 kind 维持饮品语义：文件名仍要求 .easymode-drink.json', () => {
    const now = 1_700_000_000_000
    const drink = buildShareSnapshot({ token: 'tok-1', fileName: 'a.easymode-drink.json', payload: '{}', now })
    expect(drink.kind).toBeUndefined()
    expect(parseShareSnapshot(drink)?.kind).toBeUndefined()
    // 缺省 kind 接受 .json 但不接受无后缀；profile kind 要求 .json
    const profile = buildShareSnapshot({ token: 'tok-2', fileName: 'a.json', payload: '{}', now, kind: 'profile' })
    expect(parseShareSnapshot(profile)).not.toBeNull()
    expect(parseShareSnapshot({ ...profile, fileName: 'no-extension' })).toBeNull()
    // 未知 kind 拒绝
    expect(parseShareSnapshot({ ...profile, kind: 'video' })).toBeNull()
  })
})

describe('buildPhoneEntrySession / parsePhoneEntrySession', () => {
  it('生成 2 小时上限的录入会话并可解析回', () => {
    const now = 1_700_000_000_000
    const session = buildPhoneEntrySession({ token: 'entry-1', now })
    expect(session.status).toBe('open')
    expect(session.expiresAt - session.createdAt).toBe(PHONE_ENTRY_TTL_MS)
    expect(PHONE_ENTRY_TTL_MS).toBe(2 * 60 * 60 * 1000)
    expect(parsePhoneEntrySession(session)).toEqual(session)
  })

  it('手机录入会话保存主页背景色并拒绝非法值', () => {
    const now = 1_700_000_000_000
    const session = buildPhoneEntrySession({ token: 'entry-color', now, pageBackground: '#E2EADb' })
    expect(session.pageBackground).toBe('#E2EADb')
    expect(parsePhoneEntrySession(session)).toEqual(session)

    const legacy: Record<string, unknown> = { ...session }
    delete legacy.pageBackground
    expect(parsePhoneEntrySession(legacy)).toEqual(legacy)
    expect(parsePhoneEntrySession({ ...session, pageBackground: 'rgb(1,2,3)' })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, pageBackground: null })).toBeNull()
  })

  it('submitted 会话必须携带合法草稿，open/closed 不得携带草稿', () => {
    const now = 1_700_000_000_000
    const session = buildPhoneEntrySession({ token: 'entry-1', now })
    const submitted = { ...session, status: 'submitted', draft: { drink: sharedDrink } }
    expect(parsePhoneEntrySession(submitted)).toEqual(submitted)
    expect(parsePhoneEntrySession({ ...session, status: 'submitted' })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, draft: { drink: sharedDrink } })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, status: 'closed', draft: { drink: sharedDrink } })).toBeNull()
  })

  it('open 会话可携带 initial 预填草稿，供手机编辑现有内容', () => {
    const now = 1_700_000_000_000
    const initial = { drink: sharedDrink, profileId: 'Default1' }
    const session = buildPhoneEntrySession({ token: 'entry-1', now, initial })
    expect(session.initial).toEqual(initial)
    expect(parsePhoneEntrySession(session)).toEqual(session)
    expect(parsePhoneEntrySession({ ...session, initial: { drink: { ...sharedDrink, doseGrams: 999 } } })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, initial: { drink: sharedDrink, extra: 1 } })).toBeNull()
  })

  it('草稿图片必须是 data PNG，profileId 必须通过引用边界', () => {
    const now = 1_700_000_000_000
    const session = buildPhoneEntrySession({ token: 'entry-1', now })
    const withImage = { ...session, status: 'submitted', draft: { drink: sharedDrink, image: PNG_DATA_URI, profileId: 'Default1' } }
    expect(parsePhoneEntrySession(withImage)).toEqual(withImage)
    const badImage = { ...session, status: 'submitted', draft: { drink: sharedDrink, image: 'data:image/jpeg;base64,AAAA' } }
    expect(parsePhoneEntrySession(badImage)).toBeNull()
    const badProfile = { ...session, status: 'submitted', draft: { drink: sharedDrink, profileId: '!!bad!!' } }
    expect(parsePhoneEntrySession(badProfile)).toBeNull()
  })

  it('拒绝未知键、错误版本与非法状态', () => {
    const now = 1_700_000_000_000
    const session = buildPhoneEntrySession({ token: 'entry-1', now })
    expect(parsePhoneEntrySession({ ...session, extra: true })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, schemaVersion: 2 })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, status: 'pending' })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, expiresAt: session.createdAt + PHONE_ENTRY_TTL_MS + 1 })).toBeNull()
  })

  it('缺省 mode 视为 entry，import 会话可生成并解析回', () => {
    const now = 1_700_000_000_000
    const entry = buildPhoneEntrySession({ token: 'entry-1', now })
    expect(entry.mode).toBeUndefined()
    expect(parsePhoneEntrySession(entry)).toEqual(entry)

    const importing = buildPhoneEntrySession({ token: 'import-1', now, mode: 'import' })
    expect(importing.mode).toBe('import')
    expect(importing.status).toBe('open')
    expect(importing.initial).toBeUndefined()
    expect(importing.expiresAt - importing.createdAt).toBe(PHONE_ENTRY_TTL_MS)
    expect(parsePhoneEntrySession(importing)).toEqual(importing)
  })

  it('import 会话 submitted 必须携带合法 sharePayload 原文', () => {
    const now = 1_700_000_000_000
    const session = buildPhoneEntrySession({ token: 'import-1', now, mode: 'import' })
    const payload = '{"format":"easy-mode-drink","schemaVersion":1}'
    const submitted = { ...session, status: 'submitted', sharePayload: payload }
    expect(parsePhoneEntrySession(submitted)).toEqual(submitted)
    // 缺 payload、空串、非字符串、超上限均拒绝
    expect(parsePhoneEntrySession({ ...session, status: 'submitted' })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, status: 'submitted', sharePayload: '' })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, status: 'submitted', sharePayload: 42 })).toBeNull()
    expect(parsePhoneEntrySession({ ...session, status: 'submitted', sharePayload: 'x'.repeat(600_001) })).toBeNull()
  })

  it('import 会话可携带 importKind 区分饮品与曲线，缺省视为饮品', () => {
    const now = 1_700_000_000_000
    const profileImport = buildPhoneEntrySession({ token: 'import-2', now, mode: 'import', importKind: 'profile' })
    expect(profileImport.importKind).toBe('profile')
    expect(parsePhoneEntrySession(profileImport)).toEqual(profileImport)

    const drinkImport = buildPhoneEntrySession({ token: 'import-1', now, mode: 'import' })
    expect(drinkImport.importKind).toBeUndefined()
    expect(parsePhoneEntrySession(drinkImport)?.importKind).toBeUndefined()

    // entry 模式不得携带 importKind；非法 importKind 拒绝
    const entry = buildPhoneEntrySession({ token: 'entry-1', now })
    expect(parsePhoneEntrySession({ ...entry, importKind: 'profile' })).toBeNull()
    expect(parsePhoneEntrySession({ ...drinkImport, importKind: 'video' })).toBeNull()
  })

  it('拒绝模式混用与非法 mode', () => {
    const now = 1_700_000_000_000
    const importing = buildPhoneEntrySession({ token: 'import-1', now, mode: 'import' })
    // import 会话任何状态都不得携带 draft/initial
    expect(parsePhoneEntrySession({ ...importing, status: 'submitted', sharePayload: '{}', draft: { drink: sharedDrink } })).toBeNull()
    expect(parsePhoneEntrySession({ ...importing, draft: { drink: sharedDrink } })).toBeNull()
    expect(parsePhoneEntrySession({ ...importing, initial: { drink: sharedDrink } })).toBeNull()
    // open/closed 不得携带 sharePayload
    expect(parsePhoneEntrySession({ ...importing, sharePayload: '{}' })).toBeNull()
    expect(parsePhoneEntrySession({ ...importing, status: 'closed', sharePayload: '{}' })).toBeNull()
    // entry 会话不得携带 sharePayload
    const entry = buildPhoneEntrySession({ token: 'entry-1', now })
    expect(parsePhoneEntrySession({ ...entry, status: 'submitted', draft: { drink: sharedDrink }, sharePayload: '{}' })).toBeNull()
    expect(parsePhoneEntrySession({ ...entry, sharePayload: '{}' })).toBeNull()
    // 非法 mode
    expect(parsePhoneEntrySession({ ...importing, mode: 'other' })).toBeNull()
  })
})

describe('isShareSessionExpired', () => {
  it('到达 expiresAt 即过期', () => {
    expect(isShareSessionExpired({ expiresAt: 1000 }, 999)).toBe(false)
    expect(isShareSessionExpired({ expiresAt: 1000 }, 1000)).toBe(true)
    expect(isShareSessionExpired({ expiresAt: 1000 }, 1001)).toBe(true)
  })
})

describe('buildShareDownloadUrl', () => {
  it('用局域网 IP 与实际端口生成下载链接', () => {
    expect(buildShareDownloadUrl({ localIp: '192.168.1.10', port: 24800, token: 'tok-1' }))
      .toBe('http://192.168.1.10:24800/?share=tok-1')
  })

  it('拒绝空 IP、非法 IP、0.0.0.0、越界端口与空 token', () => {
    expect(buildShareDownloadUrl({ localIp: '', port: 24800, token: 'tok-1' })).toBeNull()
    expect(buildShareDownloadUrl({ localIp: '0.0.0.0', port: 24800, token: 'tok-1' })).toBeNull()
    expect(buildShareDownloadUrl({ localIp: '192.168.1.256', port: 24800, token: 'tok-1' })).toBeNull()
    expect(buildShareDownloadUrl({ localIp: 'fe80::1', port: 24800, token: 'tok-1' })).toBeNull()
    expect(buildShareDownloadUrl({ localIp: '192.168.1.10', port: 0, token: 'tok-1' })).toBeNull()
    expect(buildShareDownloadUrl({ localIp: '192.168.1.10', port: 70000, token: 'tok-1' })).toBeNull()
    expect(buildShareDownloadUrl({ localIp: '192.168.1.10', port: 24800, token: '' })).toBeNull()
  })
})

describe('buildPhoneEntryUrl', () => {
  it('用局域网 IP 与实际端口生成录入链接', () => {
    expect(buildPhoneEntryUrl({ localIp: '192.168.1.10', port: 24800, token: 'entry-1' }))
      .toBe('http://192.168.1.10:24800/?entry=entry-1')
  })

  it('拒绝非法地址与空 token', () => {
    expect(buildPhoneEntryUrl({ localIp: '0.0.0.0', port: 24800, token: 'entry-1' })).toBeNull()
    expect(buildPhoneEntryUrl({ localIp: '192.168.1.10', port: 70000, token: 'entry-1' })).toBeNull()
    expect(buildPhoneEntryUrl({ localIp: '192.168.1.10', port: 24800, token: '' })).toBeNull()
  })
})
