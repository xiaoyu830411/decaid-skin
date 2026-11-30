import { describe, expect, it } from 'vitest'
import { initI18n } from './index'

describe('initI18n', () => {
  it('实际加载繁体中文资源', async () => {
    const i18n = await initI18n('zh-Hant')
    expect(i18n.t('language.title')).toBe('選擇語言')
  })

  it.each([
    {
      language: 'zh',
      direction: '数值越大，越早提醒加水；0 mm 表示水位降至 0 mm 时才提醒，不是关闭提醒。',
      delay: '保存后，需等待咖啡机下次上报才会更新。期间当前值可能仍显示旧值，请稍后重新查看。',
    },
    {
      language: 'zh-Hant',
      direction: '數值越大，越早提醒加水；0 mm 表示水位降至 0 mm 時才提醒，不是關閉提醒。',
      delay: '儲存後，需等待咖啡機下次上報才會更新。期間目前值可能仍顯示舊值，請稍後重新查看。',
    },
    {
      language: 'en',
      direction: 'Higher values alert you to refill earlier. 0 mm alerts only when the level reaches 0 mm; it does not turn the alert off.',
      delay: 'After saving, wait for the machine’s next report. The current value may remain unchanged until then; check again shortly.',
    },
  ])('$language 水位阈值方向与延迟说明完整', async ({ language, direction, delay }) => {
    const i18n = await initI18n(language)
    expect(i18n.t('waterLevel.thresholdHint')).toBe(direction)
    expect(i18n.t('waterLevel.reportingHint')).toBe(delay)
  })
})
