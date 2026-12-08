import { describe, expect, it } from 'vitest'
import { DEFAULT_DRINK_STORE, parseDrinkStore, resolveDrinkContent } from './model'

const validStore = {
  schemaVersion: 3,
  coverFlow: [
    {
      id: 'espresso',
      translations: {
        zh: { name: '浓缩', description: '短短一杯，浓郁而有层次。', tags: ['经典', '小杯', '浓郁'] },
        en: { name: 'Espresso', description: 'A small, rich cup with layered flavour.', tags: ['Classic', 'Small', 'Rich'] },
      },
      defaultLanguage: 'zh',
      doseGrams: 18,
      yieldGrams: 36,
      temperatureC: 93,
      basket: 'standard',
      profileId: 'best_practice',
      image: './images/espresso.webp',
      themeColor: '#f2e3cd',
      accentColor: '#b65c2e',
      icon: 'coffee',
    },
  ],
  library: [],
}

const validV4Store = {
  ...validStore,
  schemaVersion: 4,
  coverFlow: [{
    ...validStore.coverFlow[0],
    recipeNotes: '',
    roastLevel: 'medium',
    automaticThemeColor: validStore.coverFlow[0].themeColor,
    automaticAccentColor: validStore.coverFlow[0].accentColor,
  }],
}

const legacyV2Store = {
  ...validStore,
  schemaVersion: 2,
  coverFlow: [{
    id: 'espresso',
    name: '浓缩',
    englishName: 'ESPRESSO',
    descriptions: { zh: '短短一杯，浓郁而有层次。', en: 'Legacy English introduction' },
    defaultDescriptionLanguage: 'zh',
    tags: ['经典', '小杯', '浓郁'],
    doseGrams: 18,
    yieldGrams: 36,
    temperatureC: 93,
    basket: 'standard',
    profileId: 'best_practice',
    image: './images/espresso.webp',
    themeColor: '#f2e3cd',
    accentColor: '#b65c2e',
    icon: 'coffee',
  }],
}

describe('饮品 KV 模型', () => {
  it('内置浓缩、手冲、泡茶保留配方与指定曲线，并提供简体、繁体和英文完整内容', () => {
    expect(DEFAULT_DRINK_STORE.coverFlow.map((drink) => ({
      id: drink.id,
      profileId: drink.profileId,
      doseGrams: drink.doseGrams,
      yieldGrams: drink.yieldGrams,
      temperatureC: drink.temperatureC,
      basket: drink.basket,
      basketNote: drink.basketNote,
    }))).toEqual([
      { id: 'espresso', profileId: 'Default1', doseGrams: 18, yieldGrams: 36, temperatureC: 93, basket: 'standard', basketNote: undefined },
      { id: 'filter', profileId: 'filter3', doseGrams: 22, yieldGrams: 280, temperatureC: 92, basket: 'filter3', basketNote: undefined },
      { id: 'tea', profileId: 'tea_portafilter_pressurized', doseGrams: 5, yieldGrams: 230, temperatureC: 100, basket: 'custom', basketNote: '泡茶手把' },
    ])
    for (const drink of DEFAULT_DRINK_STORE.coverFlow) {
      for (const language of ['zh', 'zh-Hant', 'en'] as const) {
        const content = drink.translations[language]
        expect(content?.name?.trim()).toBeTruthy()
        expect(content?.description?.trim()).toBeTruthy()
        expect(content?.tags?.length).toBeGreaterThan(0)
      }
    }
    expect(parseDrinkStore(DEFAULT_DRINK_STORE)).toEqual(DEFAULT_DRINK_STORE)
  })

  it('将 schemaVersion 3 迁移到 v4，并补充安全的配方与自动配色默认值', () => {
    expect(parseDrinkStore(validStore)).toEqual(validV4Store)
    expect(parseDrinkStore(validStore)?.coverFlow[0]).not.toHaveProperty('recommendedExtractionSeconds')
  })

  it('接受符合 schemaVersion 4 的整体国际化饮品内容', () => {
    expect(parseDrinkStore(validV4Store)).toEqual(validV4Store)
  })

  it('默认语言只有名称时也接受，介绍省略且空标签保持为空数组', () => {
    const withoutOptionalContent = {
      ...validV4Store,
      coverFlow: [{
        ...validV4Store.coverFlow[0],
        translations: { zh: { name: '浓缩', tags: [] } },
        defaultLanguage: 'zh',
      }],
    }
    expect(parseDrinkStore(withoutOptionalContent)).toEqual(withoutOptionalContent)
  })

  it('回读共享配方备注，并拒绝非字符串或超过 240 字符的备注', () => {
    const withNotes = { ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], recipeNotes: '先润湿滤纸，再装入粉碗。' }] }
    expect(parseDrinkStore(withNotes)).toEqual(withNotes)
    expect(parseDrinkStore({ ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], recipeNotes: 42 }] })).toBeNull()
    expect(parseDrinkStore({ ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], recipeNotes: '注'.repeat(241) }] })).toBeNull()
  })

  it('回读七档烘焙度，并拒绝未知枚举', () => {
    const withRoast = { ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], roastLevel: 'extra-dark' }] }
    expect(parseDrinkStore(withRoast)).toEqual(withRoast)
    expect(parseDrinkStore({ ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], roastLevel: 'burnt' }] })).toBeNull()
    expect(parseDrinkStore({ ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], roastLevel: 3 }] })).toBeNull()
  })

  it('分别回读实际与自动配色，并拒绝非法自动颜色', () => {
    const withColors = {
      ...validV4Store,
      coverFlow: [{
        ...validV4Store.coverFlow[0],
        themeColor: '#112233',
        accentColor: '#223344',
        automaticThemeColor: '#a1b2c3',
        automaticAccentColor: '#d4e5f6',
      }],
    }
    expect(parseDrinkStore(withColors)).toEqual(withColors)
    for (const patch of [{ automaticThemeColor: 'red' }, { automaticThemeColor: 42 }, { automaticAccentColor: '#fff' }]) {
      expect(parseDrinkStore({ ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], ...patch }] })).toBeNull()
    }
  })

  it('回读推荐萃取秒数区间，并拒绝缺端、越界、非整数或倒序范围', () => {
    const withRange = { ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], recommendedExtractionSeconds: { min: 20, max: 30 } }] }
    expect(parseDrinkStore(withRange)).toEqual(withRange)
    const invalidRanges = [
      { min: 20 },
      { max: 30 },
      { min: 0, max: 30 },
      { min: 20, max: 601 },
      { min: 35, max: 25 },
      { min: 1.5, max: 30 },
      { min: Number.NaN, max: 30 },
      '20-30',
      [],
    ]
    for (const recommendedExtractionSeconds of invalidRanges) {
      expect(parseDrinkStore({ ...validV4Store, coverFlow: [{ ...validV4Store.coverFlow[0], recommendedExtractionSeconds }] })).toBeNull()
    }
  })

  it('将 schemaVersion 2 的名称、各语言介绍和标签迁移到对应语言，不保留英文类别', () => {
    expect(parseDrinkStore(legacyV2Store)).toEqual({
      ...validV4Store,
      coverFlow: [{
        ...validV4Store.coverFlow[0],
        translations: {
          zh: validStore.coverFlow[0].translations.zh,
          en: { description: 'Legacy English introduction' },
        },
      }],
    })
  })

  it('将 schemaVersion 1 的介绍和温度区间迁移为默认中文与中间值', () => {
    const legacy = {
      ...legacyV2Store,
      schemaVersion: 1,
      coverFlow: [{
        ...legacyV2Store.coverFlow[0],
        descriptions: undefined,
        defaultDescriptionLanguage: undefined,
        description: '短短一杯，浓郁而有层次。',
        temperatureC: { min: 92, max: 94 },
      }],
    }
    expect(parseDrinkStore(legacy)).toEqual({
      ...validV4Store,
      coverFlow: [{
        ...validV4Store.coverFlow[0],
        translations: { zh: validStore.coverFlow[0].translations.zh },
      }],
    })
  })

  it('将旧饮品库按原顺序并入全部饮品，不再保留独立的库', () => {
    const archived = {
      ...validStore.coverFlow[0],
      id: 'old-custom',
      translations: { zh: { name: '旧自定义饮品', description: '仍然保留。', tags: ['日常'] } },
    }
    const parsed = parseDrinkStore({ ...validStore, library: [archived] })
    expect(parsed?.coverFlow.map((drink) => drink.id)).toEqual(['espresso', 'old-custom'])
    expect(parsed?.coverFlow[1]).toMatchObject({ translations: archived.translations })
    expect(parsed?.library).toEqual([])
  })

  it('名称、介绍和标签一起按当前语言解析，缺失字段回退到饮品默认语言', () => {
    const drink = {
      ...validStore.coverFlow[0],
      defaultLanguage: 'zh' as const,
      translations: {
        zh: validStore.coverFlow[0].translations.zh,
        en: { name: 'Espresso', description: 'English introduction', tags: ['Classic'] },
        'zh-Hant': { description: '繁體介紹' },
      },
    }
    expect(resolveDrinkContent(drink, 'en')).toEqual({ name: 'Espresso', description: 'English introduction', tags: ['Classic'] })
    expect(resolveDrinkContent(drink, 'zh-Hant')).toEqual({
      name: '浓缩', description: '繁體介紹', tags: ['经典', '小杯', '浓郁'],
    })
    expect(resolveDrinkContent(drink, 'unsupported')).toEqual(resolveDrinkContent(drink, 'zh'))
  })

  it('接受图标模式和无元数据的 PNG 自定义封面', () => {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    expect(parseDrinkStore({ ...validStore, coverFlow: [{ ...validStore.coverFlow[0], image: '' }] })).not.toBeNull()
    expect(parseDrinkStore({ ...validStore, coverFlow: [{ ...validStore.coverFlow[0], image, icon: 'custom' }] })).toMatchObject({
      schemaVersion: 4,
      coverFlow: [{ image, icon: 'custom' }],
    })
  })

  it.each([
    ['空值', null],
    ['不支持的版本', { ...validStore, schemaVersion: 5 }],
    ['封面流不是数组', { ...validStore, coverFlow: {} }],
    ['封面流为空', { ...validStore, coverFlow: [] }],
    ['饮品不是对象', { ...validStore, coverFlow: [42] }],
    ['id 为空', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], id: '' }] }],
    ['id 含非法字符', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], id: '../espresso' }] }],
    ['重复 id', { ...validStore, library: [validStore.coverFlow[0]] }],
    ['默认语言名称为空白', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], translations: { ...validStore.coverFlow[0].translations, zh: { ...validStore.coverFlow[0].translations.zh, name: '  ' } } }] }],
    ['名称超长', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], translations: { ...validStore.coverFlow[0].translations, zh: { ...validStore.coverFlow[0].translations.zh, name: '浓'.repeat(41) } } }] }],
    ['没有任何内容', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], translations: {} }] }],
    ['内容语言未知', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], translations: { fr: { name: 'Espresso', description: 'Bonjour' } } }] }],
    ['介绍超长', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], translations: { ...validStore.coverFlow[0].translations, zh: { ...validStore.coverFlow[0].translations.zh, description: '浓'.repeat(241) } } }] }],
    ['标签类型非法', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], translations: { ...validStore.coverFlow[0].translations, zh: { ...validStore.coverFlow[0].translations.zh, tags: ['经典', 2] } } }] }],
    ['粉量类型非法', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], doseGrams: '18' }] }],
    ['粉量越界', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], doseGrams: 0 }] }],
    ['液量为无穷', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], yieldGrams: Infinity }] }],
    ['液量越界', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], yieldGrams: 1001 }] }],
    ['温度类型非法', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], temperatureC: '93' }] }],
    ['温度越界', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], temperatureC: 101 }] }],
    ['粉碗未知', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], basket: 'filter2' }] }],
    ['曲线 id 非法', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], profileId: '../best_practice' }] }],
    ['封面不是本地资源', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], image: 'https://example.com/espresso.webp' }] }],
    ['封面是 SVG 数据', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }] }],
    ['PNG 数据签名不完整', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], image: 'data:image/png;base64,AAAA' }] }],
    ['PNG 数据含非 Base64 字符', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], image: 'data:image/png;base64,iVBORw0KGgo$AAAA' }] }],
    ['PNG 数据超长', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], image: `data:image/png;base64,${'A'.repeat(350_000)}` }] }],
    ['主题色非法', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], themeColor: 'red' }] }],
    ['强调色非法', { ...validStore, coverFlow: [{ ...validStore.coverFlow[0], accentColor: '#fff' }] }],
  ])('拒绝%s', (_label, value) => {
    expect(parseDrinkStore(value)).toBeNull()
  })
})
