import { describe, expect, it } from 'vitest'
import type { ProfileData } from '../decaid/profile'
import { buildProfileShareFileName, parseProfileShare, serializeProfileShare } from './share'

function espressoProfile(overrides: Partial<ProfileData> = {}): ProfileData {
  return {
    version: '2',
    title: 'Classic Italian Espresso',
    author: 'Decent',
    notes: '经典意式',
    beverage_type: 'espresso',
    steps: [
      { name: 'Fill', pump: 'flow', transition: 'fast', sensor: 'coffee', temperature: 93, seconds: 20, volume: 100, weight: 0, flow: 8 },
      { name: 'Infuse', pump: 'pressure', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 30, volume: 100, weight: 36, pressure: 9 },
    ],
    tank_temperature: 25,
    target_weight: 36,
    target_volume: null,
    target_volume_count_start: 0,
    ...overrides,
  } as ProfileData
}

describe('serializeProfileShare', () => {
  it('产出官方单条 Profile JSON，可被 parseProfileShare 原样读回', () => {
    const profile = espressoProfile()
    const text = serializeProfileShare(profile)
    expect(text).not.toBeNull()
    // 官方格式：没有私有信封，顶层就是 profile 本身
    const raw = JSON.parse(text!) as Record<string, unknown>
    expect(raw.format).toBeUndefined()
    expect(raw.schemaVersion).toBeUndefined()
    expect(raw.title).toBe('Classic Italian Espresso')
    // pretty-print，便于人读与官方工具一致
    expect(text).toContain('\n  "title"')

    const parsed = parseProfileShare(text!)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.source).toBe('single')
    expect(parsed.failures).toEqual([])
    expect(parsed.entries).toHaveLength(1)
    expect(parsed.entries[0].metadata).toBeUndefined()
    expect(parsed.entries[0].profile).toEqual(profile)
  })

  it('不信任传入对象：非法 Profile 序列化返回 null', () => {
    expect(serializeProfileShare(espressoProfile({ title: '  ' }))).toBeNull()
    expect(serializeProfileShare({ ...espressoProfile(), steps: [] } as ProfileData)).toBeNull()
  })
})

describe('buildProfileShareFileName', () => {
  it('以曲线名生成 .json 文件名并清洗危险字符', () => {
    expect(buildProfileShareFileName('晨光 浓缩')).toBe('晨光 浓缩.json')
    expect(buildProfileShareFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('abcdefghij.json')
    expect(buildProfileShareFileName('   ')).toBe('profile.json')
    const long = buildProfileShareFileName('长'.repeat(200))
    expect(long.endsWith('.json')).toBe(true)
    expect(long.length).toBeLessThanOrEqual(125)
  })
})

describe('parseProfileShare', () => {
  it('接受官方单条 Profile JSON', () => {
    const result = parseProfileShare(JSON.stringify(espressoProfile()))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.source).toBe('single')
    expect(result.entries[0].profile.title).toBe('Classic Italian Espresso')
  })

  it('接受 decaid 宿主导出的记录数组并保留合法 metadata，忽略 id', () => {
    const text = JSON.stringify([
      {
        id: 'profile:aaaaaaaaaaaaaaaaaaaa',
        visibility: 'visible',
        isDefault: false,
        profile: espressoProfile(),
        metadata: { filename: 'classic.json', source: 'easy-mode', easyModeCategory: 'espresso', easyModeDoseWeight: 18, easyModeTags: ['经典'] },
      },
      {
        id: 'profile:bbbbbbbbbbbbbbbbbbbb',
        profile: espressoProfile({ title: 'Balanced Bloom', beverage_type: 'pourover' }),
      },
    ])
    const result = parseProfileShare(text)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.source).toBe('records')
    expect(result.failures).toEqual([])
    expect(result.entries).toHaveLength(2)
    expect(result.entries[0].metadata?.easyModeCategory).toBe('espresso')
    expect(result.entries[0].metadata?.easyModeDoseWeight).toBe(18)
    expect(result.entries[1].metadata).toBeUndefined()
    expect(result.entries[1].profile.beverage_type).toBe('pourover')
  })

  it('数组逐条校验：非法条目记入失败并给出序号、名称与原因', () => {
    const text = JSON.stringify([
      { profile: espressoProfile() },
      { profile: { ...espressoProfile({ title: '坏曲线' }), steps: [] } },
      { profile: espressoProfile({ title: '好曲线二' }), metadata: { easyModeDoseWeight: 9999 } },
      'not-an-object',
    ])
    const result = parseProfileShare(text)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.entries.map((entry) => entry.profile.title)).toEqual(['Classic Italian Espresso'])
    expect(result.failures).toEqual([
      { index: 1, title: '坏曲线', reason: 'profile' },
      { index: 2, title: '好曲线二', reason: 'metadata' },
      { index: 3, title: null, reason: 'profile' },
    ])
  })

  it('整份拒绝：损坏 JSON、非对象非数组、空数组、非法单条 Profile', () => {
    expect(parseProfileShare('{not json')).toEqual({ ok: false, reason: 'json' })
    expect(parseProfileShare('42')).toEqual({ ok: false, reason: 'shape' })
    expect(parseProfileShare('"text"')).toEqual({ ok: false, reason: 'shape' })
    expect(parseProfileShare('[]')).toEqual({ ok: false, reason: 'empty' })
    expect(parseProfileShare(JSON.stringify({ ...espressoProfile(), title: '' }))).toEqual({ ok: false, reason: 'profile' })
    expect(parseProfileShare(JSON.stringify({ hello: 'world' }))).toEqual({ ok: false, reason: 'profile' })
  })
})
