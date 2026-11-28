import { describe, expect, it } from 'vitest'
import { initI18n } from './index'

describe('initI18n', () => {
  it('实际加载繁体中文资源', async () => {
    const i18n = await initI18n('zh-Hant')
    expect(i18n.t('language.title')).toBe('選擇語言')
  })
})
