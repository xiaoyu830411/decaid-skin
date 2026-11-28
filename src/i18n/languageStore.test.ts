import { describe, it, expect } from 'vitest'
import {
  getStoredLanguage,
  setStoredLanguage,
  guessLanguage,
  SUPPORTED_LANGUAGES,
  LANGUAGE_STORAGE_KEY,
} from './languageStore'

function memStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => {
      m.delete(k)
    },
    setItem: (k, v) => {
      m.set(k, v)
    },
  } as Storage
}

describe('语言存储', () => {
  it('未设置时返回 null', () => {
    expect(getStoredLanguage(memStorage())).toBeNull()
  })

  it('set 后可读回', () => {
    const s = memStorage()
    setStoredLanguage(s, 'zh')
    expect(getStoredLanguage(s)).toBe('zh')
  })

  it('不支持的值（损坏或旧版本数据）视为未设置', () => {
    const s = memStorage()
    s.setItem(LANGUAGE_STORAGE_KEY, 'fr')
    expect(getStoredLanguage(s)).toBeNull()
    s.setItem(LANGUAGE_STORAGE_KEY, '')
    expect(getStoredLanguage(s)).toBeNull()
  })
})

describe('guessLanguage', () => {
  it('繁体地区映射 zh-Hant，其他中文映射 zh', () => {
    expect(guessLanguage({ language: 'zh-TW' })).toBe('zh-Hant')
    expect(guessLanguage({ language: 'zh_HK' })).toBe('zh-Hant')
    expect(guessLanguage({ language: 'zh-Hant' })).toBe('zh-Hant')
    expect(guessLanguage({ language: 'zh-CN' })).toBe('zh')
    expect(guessLanguage({ language: 'zh-SG' })).toBe('zh')
    expect(guessLanguage({ language: 'zh' })).toBe('zh')
  })

  it('其余语言兜底为 en', () => {
    expect(guessLanguage({ language: 'en-US' })).toBe('en')
    expect(guessLanguage({ language: 'de' })).toBe('en')
    expect(guessLanguage({})).toBe('en')
  })
})

describe('SUPPORTED_LANGUAGES', () => {
  it('按原型顺序提供简体、繁体和英文的本地化名称', () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual(['zh', 'zh-Hant', 'en'])
    expect(SUPPORTED_LANGUAGES.map((l) => l.nativeName)).toEqual(['简体中文', '繁體中文', 'English'])
  })
})
