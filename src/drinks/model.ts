import type { LanguageCode } from '../i18n/languageStore'

export const DESCRIPTION_LANGUAGES: readonly LanguageCode[] = ['zh', 'zh-Hant', 'en']

export interface DrinkTranslation {
  name?: string
  description?: string
  tags?: string[]
}

export type DrinkTranslations = Partial<Record<LanguageCode, DrinkTranslation>>

export type Basket = 'standard' | 'filter3' | 'custom' | 'none'

export const ROAST_LEVELS = ['extra-light', 'light', 'medium-light', 'medium', 'medium-dark', 'dark', 'extra-dark'] as const
export type RoastLevel = (typeof ROAST_LEVELS)[number]

export interface Drink {
  id: string
  translations: DrinkTranslations
  defaultLanguage: LanguageCode
  doseGrams: number
  yieldGrams: number
  temperatureC: number
  recipeNotes: string
  roastLevel: RoastLevel
  recommendedExtractionSeconds?: { min: number; max: number }
  basket: Basket
  basketNote?: string
  profileId: string
  image: string
  themeColor: string
  accentColor: string
  automaticThemeColor: string
  automaticAccentColor: string
  icon: string
}

export interface DrinkStore {
  schemaVersion: 4
  coverFlow: Drink[]
  library: Drink[]
}

export const BUILT_IN_DRINK_ICONS = ['coffee', 'cup', 'glass', 'leaf', 'tea', 'milk'] as const
export type BuiltInDrinkIcon = (typeof BUILT_IN_DRINK_ICONS)[number]

export interface SharedDrinkColors {
  themeColor: string
  accentColor: string
}

/** 分享文件中的饮品内容：不含本地 ID、图片、源设备 profileId 与自动配色。 */
export interface ShareableDrink {
  translations: DrinkTranslations
  defaultLanguage: LanguageCode
  doseGrams: number
  yieldGrams: number
  temperatureC: number
  recipeNotes: string
  roastLevel: RoastLevel
  recommendedExtractionSeconds?: { min: number; max: number }
  basket: Basket
  basketNote?: string
  icon: BuiltInDrinkIcon
  manualColors?: SharedDrinkColors
}

export const DEFAULT_DRINK_STORE: DrinkStore = {
  schemaVersion: 4,
  coverFlow: [
    {
      id: 'espresso',
      translations: {
        zh: { name: '浓缩', description: '短短一杯，浓郁而有层次。', tags: ['经典', '小杯', '浓郁'] },
        'zh-Hant': { name: '濃縮', description: '短短一杯，濃郁而有層次。', tags: ['經典', '小杯', '濃郁'] },
        en: { name: 'Espresso', description: 'A small, rich cup with layered flavours.', tags: ['Classic', 'Small', 'Rich'] },
      },
      defaultLanguage: 'zh',
      recipeNotes: '',
      roastLevel: 'medium',
      doseGrams: 18,
      yieldGrams: 36,
      temperatureC: 93,
      basket: 'standard',
      profileId: 'Default1',
      image: './images/espresso.webp',
      themeColor: '#f2e3cd',
      accentColor: '#b65c2e',
      automaticThemeColor: '#f2e3cd',
      automaticAccentColor: '#b65c2e',
      icon: 'coffee',
    },
    {
      id: 'filter',
      translations: {
        zh: { name: '手冲', description: '一大杯滤泡浓度咖啡，干净轻盈。', tags: ['清澈', '大杯', 'filter3'] },
        'zh-Hant': { name: '手沖', description: '一大杯濾泡濃度咖啡，乾淨輕盈。', tags: ['清澈', '大杯', 'filter3'] },
        en: { name: 'Pour-over', description: 'A large filter-strength coffee, clean and light.', tags: ['Clear', 'Large', 'filter3'] },
      },
      defaultLanguage: 'zh',
      recipeNotes: '',
      roastLevel: 'medium',
      doseGrams: 22,
      yieldGrams: 280,
      temperatureC: 92,
      basket: 'filter3',
      profileId: 'filter3',
      image: './images/filter.webp',
      themeColor: '#edd9d2',
      accentColor: '#a34f45',
      automaticThemeColor: '#edd9d2',
      automaticAccentColor: '#a34f45',
      icon: 'leaf',
    },
    {
      id: 'tea',
      translations: {
        zh: { name: '泡茶', description: '茶叶加压萃取，约三分钟得到一杯浓茶。', tags: ['茶饮', '加压', '大杯'] },
        'zh-Hant': { name: '泡茶', description: '茶葉加壓萃取，約三分鐘得到一杯濃茶。', tags: ['茶飲', '加壓', '大杯'] },
        en: { name: 'Tea', description: 'Pressurized tea brewing for a rich cup in about three minutes.', tags: ['Tea', 'Pressurized', 'Large'] },
      },
      defaultLanguage: 'zh',
      recipeNotes: '使用泡茶手把，可放入茶包或散装茶叶。',
      roastLevel: 'medium',
      doseGrams: 5,
      yieldGrams: 230,
      temperatureC: 100,
      basket: 'custom',
      basketNote: '泡茶手把',
      profileId: 'tea_portafilter_pressurized',
      image: './images/tea.webp',
      themeColor: '#e2eadb',
      accentColor: '#52704b',
      automaticThemeColor: '#e2eadb',
      automaticAccentColor: '#52704b',
      icon: 'tea',
    },
  ],
  library: [],
}

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const IMAGE_PATTERN = /^\.\/images\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/
const BASKETS = new Set<Basket>(['standard', 'filter3', 'custom', 'none'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength
}

function isFiniteNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function isSupportedImage(value: string): boolean {
  if (value === '' || IMAGE_PATTERN.test(value)) return true
  const prefix = 'data:image/png;base64,'
  if (value.length > 350_000 || !value.startsWith(prefix)) return false
  const encoded = value.slice(prefix.length)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false
  try {
    const signature = atob(encoded.slice(0, 12))
    return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
      .every((byte, index) => signature.charCodeAt(index) === byte)
  } catch {
    return false
  }
}

/** 手机录入回传图片等外部输入使用的同一图片边界。 */
export function isSupportedDrinkImage(value: unknown): value is string {
  return typeof value === 'string' && isSupportedImage(value)
}

/** 饮品 profileId 引用边界（与 Drink.profileId 相同规则）。 */
export function isValidDrinkProfileId(value: unknown): value is string {
  return isText(value, 128) && ID_PATTERN.test(value)
}

function isLanguage(value: unknown): value is LanguageCode {
  return typeof value === 'string' && DESCRIPTION_LANGUAGES.includes(value as LanguageCode)
}

function parseTags(value: unknown): string[] | null {
  return Array.isArray(value) && value.length <= 12 && value.every((tag) => isText(tag, 24)) ? [...value] : null
}

function parseTranslations(value: unknown, defaultLanguage: unknown): { translations: DrinkTranslations; defaultLanguage: LanguageCode } | null {
  if (!isRecord(value) || !isLanguage(defaultLanguage)) return null
  const translations: DrinkTranslations = {}
  for (const [language, content] of Object.entries(value)) {
    if (!isLanguage(language) || !isRecord(content)) return null
    const translation: DrinkTranslation = {}
    if (content.name !== undefined) {
      if (!isText(content.name, 40)) return null
      translation.name = content.name
    }
    if (content.description !== undefined) {
      if (!isText(content.description, 240)) return null
      translation.description = content.description
    }
    if (content.tags !== undefined) {
      const tags = parseTags(content.tags)
      if (!tags) return null
      translation.tags = tags
    }
    if (Object.keys(translation).length === 0) return null
    translations[language] = translation
  }
  const fallback = translations[defaultLanguage]
  if (!fallback || !isText(fallback.name, 40) || !isText(fallback.description, 240)) return null
  return { translations, defaultLanguage }
}

function legacyTranslations(value: Record<string, unknown>, schemaVersion: 1 | 2): { translations: DrinkTranslations; defaultLanguage: LanguageCode } | null {
  if (!isText(value.name, 40) || !isText(value.englishName, 80)) return null
  const tags = parseTags(value.tags)
  if (!tags) return null
  let descriptions: Partial<Record<LanguageCode, string>>
  let defaultLanguage: LanguageCode
  if (schemaVersion === 1) {
    if (!isText(value.description, 240)) return null
    descriptions = { zh: value.description }
    defaultLanguage = 'zh'
  } else {
    if (!isRecord(value.descriptions) || !isLanguage(value.defaultDescriptionLanguage)) return null
    descriptions = {}
    for (const [language, text] of Object.entries(value.descriptions)) {
      if (!isLanguage(language) || !isText(text, 240)) return null
      descriptions[language] = text
    }
    defaultLanguage = value.defaultDescriptionLanguage
    if (!descriptions[defaultLanguage]) return null
  }
  const translations: DrinkTranslations = {
    [defaultLanguage]: { name: value.name, description: descriptions[defaultLanguage], tags },
  }
  for (const language of DESCRIPTION_LANGUAGES) {
    if (language !== defaultLanguage && descriptions[language]) translations[language] = { description: descriptions[language] }
  }
  return { translations, defaultLanguage }
}

function parseDrink(value: unknown, schemaVersion: 1 | 2 | 3 | 4): Drink | null {
  if (!isRecord(value)) return null
  if (!isText(value.id, 128) || !ID_PATTERN.test(value.id)) return null
  const content = schemaVersion === 3 || schemaVersion === 4
    ? parseTranslations(value.translations, value.defaultLanguage)
    : legacyTranslations(value, schemaVersion)
  if (!content) return null
  if (!isFiniteNumber(value.doseGrams, 0.1, 50) || !isFiniteNumber(value.yieldGrams, 0, 1000)) return null
  let temperatureC: number
  if (isFiniteNumber(value.temperatureC, 20, 100)) {
    temperatureC = value.temperatureC
  } else if (schemaVersion === 1 && isRecord(value.temperatureC)) {
    const { min, max } = value.temperatureC
    if (!isFiniteNumber(min, 20, 100) || !isFiniteNumber(max, 20, 100) || min > max) return null
    temperatureC = Math.round((min + max) / 2)
  } else {
    return null
  }
  if (typeof value.basket !== 'string' || !BASKETS.has(value.basket as Basket)) return null
  if (value.basketNote !== undefined && (typeof value.basketNote !== 'string' || value.basketNote.length > 80)) return null
  const recipeNotes = value.recipeNotes ?? ''
  if (typeof recipeNotes !== 'string' || recipeNotes.length > 240) return null
  const roastLevel = value.roastLevel ?? 'medium'
  if (typeof roastLevel !== 'string' || !ROAST_LEVELS.includes(roastLevel as RoastLevel)) return null
  let recommendedExtractionSeconds: Drink['recommendedExtractionSeconds']
  if (value.recommendedExtractionSeconds !== undefined) {
    const range = value.recommendedExtractionSeconds
    if (!isRecord(range)) return null
    const { min, max } = range
    if (!isFiniteNumber(min, 1, 600) || !isFiniteNumber(max, 1, 600)
      || !Number.isInteger(min) || !Number.isInteger(max) || min > max) return null
    recommendedExtractionSeconds = { min, max }
  }
  if (!isText(value.profileId, 128) || !ID_PATTERN.test(value.profileId)) return null
  if (typeof value.image !== 'string' || !isSupportedImage(value.image)) return null
  if (typeof value.themeColor !== 'string' || !COLOR_PATTERN.test(value.themeColor)) return null
  if (typeof value.accentColor !== 'string' || !COLOR_PATTERN.test(value.accentColor)) return null
  const automaticThemeColor = value.automaticThemeColor ?? value.themeColor
  const automaticAccentColor = value.automaticAccentColor ?? value.accentColor
  if (typeof automaticThemeColor !== 'string' || !COLOR_PATTERN.test(automaticThemeColor)) return null
  if (typeof automaticAccentColor !== 'string' || !COLOR_PATTERN.test(automaticAccentColor)) return null
  if (!isText(value.icon, 40) || !ID_PATTERN.test(value.icon)) return null

  return {
    id: value.id,
    translations: content.translations,
    defaultLanguage: content.defaultLanguage,
    doseGrams: value.doseGrams,
    yieldGrams: value.yieldGrams,
    temperatureC,
    recipeNotes,
    roastLevel: roastLevel as RoastLevel,
    ...(recommendedExtractionSeconds ? { recommendedExtractionSeconds } : {}),
    basket: value.basket as Basket,
    ...(value.basketNote === undefined ? {} : { basketNote: value.basketNote as string }),
    profileId: value.profileId,
    image: value.image,
    themeColor: value.themeColor,
    accentColor: value.accentColor,
    automaticThemeColor,
    automaticAccentColor,
    icon: value.icon,
  }
}

export function parseDrinkStore(value: unknown): DrinkStore | null {
  if (!isRecord(value)) return null
  if ((value.schemaVersion !== 1 && value.schemaVersion !== 2 && value.schemaVersion !== 3 && value.schemaVersion !== 4) || !Array.isArray(value.coverFlow) || !Array.isArray(value.library)) return null
  const schemaVersion = value.schemaVersion
  if (value.coverFlow.length < 1 || value.coverFlow.length > 100 || value.library.length > 100) return null
  const coverFlow = value.coverFlow.map((drink) => parseDrink(drink, schemaVersion))
  const library = value.library.map((drink) => parseDrink(drink, schemaVersion))
  if (coverFlow.some((drink) => drink === null) || library.some((drink) => drink === null)) return null
  const drinks = [...coverFlow, ...library] as Drink[]
  if (drinks.length > 100 || new Set(drinks.map((drink) => drink.id)).size !== drinks.length) return null
  // 旧版 library 只是历史存储分区；所有饮品统一进入封面流，后续写回保持为空。
  return { schemaVersion: 4, coverFlow: drinks, library: [] }
}

export function resolveDrinkContent(
  drink: Pick<Drink, 'translations' | 'defaultLanguage'>,
  language: string,
): Required<DrinkTranslation> {
  const current = isLanguage(language) ? drink.translations[language] : undefined
  const fallback = drink.translations[drink.defaultLanguage]
  return {
    name: current?.name ?? fallback?.name ?? '',
    description: current?.description ?? fallback?.description ?? '',
    tags: current?.tags ?? fallback?.tags ?? [],
  }
}

export function shareableDrinkFrom(drink: Drink): ShareableDrink {
  const icon: BuiltInDrinkIcon = (BUILT_IN_DRINK_ICONS as readonly string[]).includes(drink.icon)
    ? drink.icon as BuiltInDrinkIcon
    : 'coffee'
  const manual = drink.themeColor.toUpperCase() !== drink.automaticThemeColor.toUpperCase()
    || drink.accentColor.toUpperCase() !== drink.automaticAccentColor.toUpperCase()
  return {
    translations: drink.translations,
    defaultLanguage: drink.defaultLanguage,
    doseGrams: drink.doseGrams,
    yieldGrams: drink.yieldGrams,
    temperatureC: drink.temperatureC,
    recipeNotes: drink.recipeNotes,
    roastLevel: drink.roastLevel,
    ...(drink.recommendedExtractionSeconds ? { recommendedExtractionSeconds: { ...drink.recommendedExtractionSeconds } } : {}),
    basket: drink.basket,
    ...(drink.basketNote === undefined ? {} : { basketNote: drink.basketNote }),
    icon,
    ...(manual ? {
      manualColors: {
        themeColor: drink.themeColor.toUpperCase(),
        accentColor: drink.accentColor.toUpperCase(),
      },
    } : {}),
  }
}

const SHAREABLE_DRINK_KEYS = new Set([
  'translations', 'defaultLanguage', 'doseGrams', 'yieldGrams', 'temperatureC',
  'recipeNotes', 'roastLevel', 'recommendedExtractionSeconds', 'basket', 'basketNote',
  'icon', 'manualColors',
])

export function parseShareableDrink(value: unknown): ShareableDrink | null {
  if (!isRecord(value)) return null
  for (const key of Object.keys(value)) {
    if (!SHAREABLE_DRINK_KEYS.has(key)) return null
  }
  const content = parseTranslations(value.translations, value.defaultLanguage)
  if (!content) return null
  if (!isFiniteNumber(value.doseGrams, 0.1, 50) || !isFiniteNumber(value.yieldGrams, 0, 1000)) return null
  if (!isFiniteNumber(value.temperatureC, 20, 100)) return null
  const recipeNotes = value.recipeNotes
  if (typeof recipeNotes !== 'string' || recipeNotes.length > 240) return null
  const roastLevel = value.roastLevel
  if (typeof roastLevel !== 'string' || !ROAST_LEVELS.includes(roastLevel as RoastLevel)) return null
  let recommendedExtractionSeconds: ShareableDrink['recommendedExtractionSeconds']
  if (value.recommendedExtractionSeconds !== undefined) {
    const range = value.recommendedExtractionSeconds
    if (!isRecord(range)) return null
    const { min, max } = range
    if (!isFiniteNumber(min, 1, 600) || !isFiniteNumber(max, 1, 600)
      || !Number.isInteger(min) || !Number.isInteger(max) || min > max) return null
    recommendedExtractionSeconds = { min, max }
  }
  if (typeof value.basket !== 'string' || !BASKETS.has(value.basket as Basket)) return null
  if (value.basketNote !== undefined && (typeof value.basketNote !== 'string' || value.basketNote.length > 80)) return null
  if (typeof value.icon !== 'string' || !(BUILT_IN_DRINK_ICONS as readonly string[]).includes(value.icon)) return null
  let manualColors: SharedDrinkColors | undefined
  if (value.manualColors !== undefined) {
    const colors = value.manualColors
    if (!isRecord(colors)) return null
    const keys = Object.keys(colors)
    if (keys.length !== 2 || !keys.includes('themeColor') || !keys.includes('accentColor')) return null
    if (typeof colors.themeColor !== 'string' || !COLOR_PATTERN.test(colors.themeColor)) return null
    if (typeof colors.accentColor !== 'string' || !COLOR_PATTERN.test(colors.accentColor)) return null
    manualColors = { themeColor: colors.themeColor, accentColor: colors.accentColor }
  }
  return {
    translations: content.translations,
    defaultLanguage: content.defaultLanguage,
    doseGrams: value.doseGrams,
    yieldGrams: value.yieldGrams,
    temperatureC: value.temperatureC,
    recipeNotes,
    roastLevel: roastLevel as RoastLevel,
    ...(recommendedExtractionSeconds ? { recommendedExtractionSeconds } : {}),
    basket: value.basket as Basket,
    ...(value.basketNote === undefined ? {} : { basketNote: value.basketNote as string }),
    icon: value.icon as BuiltInDrinkIcon,
    ...(manualColors ? { manualColors } : {}),
  }
}
