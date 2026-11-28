export type LanguageCode = 'zh' | 'zh-Hant' | 'en'

export const LANGUAGE_STORAGE_KEY = 'easymode.language'

export interface LanguageOption {
  code: LanguageCode
  nativeName: string
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'zh', nativeName: '简体中文' },
  { code: 'zh-Hant', nativeName: '繁體中文' },
  { code: 'en', nativeName: 'English' },
]

const SUPPORTED = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.code))

export function getStoredLanguage(storage: Storage): LanguageCode | null {
  const raw = storage.getItem(LANGUAGE_STORAGE_KEY)
  return raw !== null && SUPPORTED.has(raw) ? (raw as LanguageCode) : null
}

export function setStoredLanguage(storage: Storage, code: LanguageCode): void {
  storage.setItem(LANGUAGE_STORAGE_KEY, code)
}

export function guessLanguage(nav: { language?: string }): LanguageCode {
  const lang = typeof nav.language === 'string' ? nav.language.toLowerCase().replace('_', '-') : ''
  if (lang === 'zh-hant' || /^zh-(tw|hk|mo)\b/.test(lang)) return 'zh-Hant'
  return lang.startsWith('zh') ? 'zh' : 'en'
}
