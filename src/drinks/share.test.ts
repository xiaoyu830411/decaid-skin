import { describe, expect, it } from 'vitest'
import type { Drink } from './model'
import { buildShareFileName, parseDrinkShare, serializeDrinkShare } from './share'

const rawProfile = {
  version: '0.1.4',
  title: 'Classic Italian Espresso',
  author: 'Decent',
  notes: '标准浓缩曲线',
  beverage_type: 'espresso',
  stages: [],
  steps: [
    {
      name: 'Preinfusion',
      pump: 'pressure',
      transition: 'smooth',
      sensor: 'coffee',
      temperature: 93,
      seconds: 10,
      volume: 60,
      weight: null,
      pressure: 3,
    },
    {
      name: 'Extraction',
      pump: 'pressure',
      transition: 'fast',
      sensor: 'coffee',
      temperature: 93,
      seconds: 30,
      volume: 100,
      weight: 36,
      pressure: 9,
      exit: { type: 'flow', condition: 'over', value: 4 },
      limiter: { value: 6, range: 0.6 },
    },
  ],
  tank_temperature: 0,
  target_weight: 36,
  target_volume: null,
  target_volume_count_start: 0,
  preferred_water_temperature: 92,
  graph: { phase: 'espresso' },
}

function buildDrink(overrides: Partial<Drink> = {}): Drink {
  return {
    id: 'custom-abc',
    translations: {
      zh: { name: '浓缩', description: '短短一杯。', tags: ['经典'] },
      en: { name: 'Espresso', description: 'A small cup.', tags: ['Classic'] },
    },
    defaultLanguage: 'zh',
    doseGrams: 18,
    yieldGrams: 36,
    temperatureC: 93,
    recipeNotes: '浅烘可降温。',
    roastLevel: 'medium',
    recommendedExtractionSeconds: { min: 20, max: 40 },
    basket: 'standard',
    profileId: 'profile:0123456789abcdef0123',
    image: 'data:image/png;base64,iVBORw0KGgo=',
    themeColor: '#112233',
    accentColor: '#445566',
    automaticThemeColor: '#F2E3CD',
    automaticAccentColor: '#B65C2E',
    icon: 'coffee',
    ...overrides,
  }
}

describe('serializeDrinkShare', () => {
  it('生成带 format 与 schemaVersion 的封套，保留完整原始 profile', () => {
    const text = serializeDrinkShare(buildDrink(), rawProfile)
    expect(text).not.toBeNull()
    const parsed = JSON.parse(text as string) as Record<string, unknown>
    expect(parsed.format).toBe('easy-mode-drink')
    expect(parsed.schemaVersion).toBe(1)
    expect(parsed.profile).toEqual(rawProfile)
    expect((parsed.profile as Record<string, unknown>).version).toBe('0.1.4')
    expect((parsed.profile as Record<string, unknown>).preferred_water_temperature).toBe(92)
    const drink = parsed.drink as Record<string, unknown>
    expect(drink.translations).toEqual({
      zh: { name: '浓缩', description: '短短一杯。', tags: ['经典'] },
      en: { name: 'Espresso', description: 'A small cup.', tags: ['Classic'] },
    })
    expect(drink.defaultLanguage).toBe('zh')
    expect(drink.doseGrams).toBe(18)
    expect(drink.yieldGrams).toBe(36)
    expect(drink.temperatureC).toBe(93)
    expect(drink.recipeNotes).toBe('浅烘可降温。')
    expect(drink.roastLevel).toBe('medium')
    expect(drink.recommendedExtractionSeconds).toEqual({ min: 20, max: 40 })
    expect(drink.basket).toBe('standard')
    expect(drink.icon).toBe('coffee')
  })

  it('不包含本地饮品 ID、图片、源设备 profileId 或自动配色', () => {
    const text = serializeDrinkShare(buildDrink(), rawProfile)
    const drink = (JSON.parse(text as string) as Record<string, unknown>).drink as Record<string, unknown>
    expect(drink.id).toBeUndefined()
    expect(drink.image).toBeUndefined()
    expect(drink.profileId).toBeUndefined()
    expect(drink.automaticThemeColor).toBeUndefined()
    expect(drink.automaticAccentColor).toBeUndefined()
  })

  it('自定义图标归一为 coffee', () => {
    const text = serializeDrinkShare(buildDrink({ icon: 'custom' }), rawProfile)
    const drink = (JSON.parse(text as string) as Record<string, unknown>).drink as Record<string, unknown>
    expect(drink.icon).toBe('coffee')
  })

  it('手动背景色与自动配色不同才携带 manualColors', () => {
    const manual = serializeDrinkShare(buildDrink(), rawProfile)
    const manualDrink = (JSON.parse(manual as string) as Record<string, unknown>).drink as Record<string, unknown>
    expect(manualDrink.manualColors).toEqual({ themeColor: '#112233', accentColor: '#445566' })

    const automatic = serializeDrinkShare(buildDrink({
      themeColor: '#F2E3CD',
      accentColor: '#B65C2E',
    }), rawProfile)
    const automaticDrink = (JSON.parse(automatic as string) as Record<string, unknown>).drink as Record<string, unknown>
    expect(automaticDrink.manualColors).toBeUndefined()
  })

  it('非法 profile 或不被接受的 beverage_type 拒绝生成', () => {
    expect(serializeDrinkShare(buildDrink(), { ...rawProfile, steps: [] })).toBeNull()
    expect(serializeDrinkShare(buildDrink(), { ...rawProfile, beverage_type: 'cleaning' })).toBeNull()
    expect(serializeDrinkShare(buildDrink(), 'not-an-object')).toBeNull()
  })
})

describe('parseDrinkShare', () => {
  it('介绍省略且标签为空的饮品可以分享并完整解析回来', () => {
    const text = serializeDrinkShare(buildDrink({
      translations: { zh: { name: '只有名称', tags: [] } },
      defaultLanguage: 'zh',
    }), rawProfile)
    expect(text).not.toBeNull()
    const serialized = JSON.parse(text as string) as { drink: { translations: { zh: { name: string; description?: string; tags: string[] } } } }
    expect(serialized.drink.translations.zh).toEqual({ name: '只有名称', tags: [] })

    const result = parseDrinkShare(text as string)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.drink.translations.zh).toEqual({ name: '只有名称', tags: [] })
  })

  it('序列化结果可以完整解析回饮品与原始 profile', () => {
    const text = serializeDrinkShare(buildDrink(), rawProfile)
    const result = parseDrinkShare(text as string)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.drink.defaultLanguage).toBe('zh')
    expect(result.value.drink.translations.zh?.name).toBe('浓缩')
    expect(result.value.drink.icon).toBe('coffee')
    expect(result.value.drink.manualColors).toEqual({ themeColor: '#112233', accentColor: '#445566' })
    expect(result.value.drink.recommendedExtractionSeconds).toEqual({ min: 20, max: 40 })
    expect(result.value.profile).toEqual(rawProfile)
    expect(result.value.profileData.title).toBe('Classic Italian Espresso')
    expect(result.value.profileData.version).toBe('0.1.4')
  })

  it('损坏 JSON、错误 format 与不支持版本分别拒绝', () => {
    expect(parseDrinkShare('{not json')).toEqual({ ok: false, reason: 'json' })
    const wrongFormat = JSON.parse(serializeDrinkShare(buildDrink(), rawProfile) as string) as Record<string, unknown>
    wrongFormat.format = 'other-format'
    expect(parseDrinkShare(JSON.stringify(wrongFormat))).toEqual({ ok: false, reason: 'format' })
    const wrongVersion = JSON.parse(serializeDrinkShare(buildDrink(), rawProfile) as string) as Record<string, unknown>
    wrongVersion.schemaVersion = 2
    expect(parseDrinkShare(JSON.stringify(wrongVersion))).toEqual({ ok: false, reason: 'version' })
  })

  it('饮品字段越界或携带本地字段时整份拒绝', () => {
    const base = JSON.parse(serializeDrinkShare(buildDrink(), rawProfile) as string) as Record<string, unknown>
    const withId = { ...base, drink: { ...(base.drink as Record<string, unknown>), id: 'custom-abc' } }
    expect(parseDrinkShare(JSON.stringify(withId))).toEqual({ ok: false, reason: 'drink' })
    const outOfRange = { ...base, drink: { ...(base.drink as Record<string, unknown>), doseGrams: 999 } }
    expect(parseDrinkShare(JSON.stringify(outOfRange))).toEqual({ ok: false, reason: 'drink' })
    const unknownIcon = { ...base, drink: { ...(base.drink as Record<string, unknown>), icon: 'custom' } }
    expect(parseDrinkShare(JSON.stringify(unknownIcon))).toEqual({ ok: false, reason: 'drink' })
  })

  it('非法 profile 或不接受的 beverage_type 整份拒绝', () => {
    const base = JSON.parse(serializeDrinkShare(buildDrink(), rawProfile) as string) as Record<string, unknown>
    const brokenSteps = { ...base, profile: { ...rawProfile, steps: [{ name: 'x' }] } }
    expect(parseDrinkShare(JSON.stringify(brokenSteps))).toEqual({ ok: false, reason: 'profile' })
    const utility = { ...base, profile: { ...rawProfile, beverage_type: 'manual' } }
    expect(parseDrinkShare(JSON.stringify(utility))).toEqual({ ok: false, reason: 'profile' })
    const missing = { ...base }
    delete missing.profile
    expect(parseDrinkShare(JSON.stringify(missing))).toEqual({ ok: false, reason: 'profile' })
  })
})

describe('buildShareFileName', () => {
  it('生成饮品名加时间戳的分享文件名', () => {
    const now = new Date(2026, 10, 25, 14, 30, 0)
    expect(buildShareFileName('浓缩', now)).toBe('浓缩-20261125-143000.easymode-drink.json')
  })

  it('清理文件系统不安全字符并限制长度，空名称回退', () => {
    const now = new Date(2026, 0, 2, 3, 4, 5)
    expect(buildShareFileName('a/b\\c:d*e?f"g<h>i|j', now)).toBe('abcdefghij-20260102-030405.easymode-drink.json')
    expect(buildShareFileName('   ', now)).toBe('drink-20260102-030405.easymode-drink.json')
    const long = buildShareFileName('很'.repeat(80), now)
    expect(long.length).toBeLessThanOrEqual(60 + '-20260102-030405.easymode-drink.json'.length)
    expect(long.endsWith('.easymode-drink.json')).toBe(true)
  })
})
