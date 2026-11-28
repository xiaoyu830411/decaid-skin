import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { LanguagePicker } from './LanguagePicker'
import { initI18n } from '../i18n'
import type { LanguageCode } from '../i18n/languageStore'

afterEach(cleanup)

const LANGS = [
  { code: 'zh', nativeName: '中文' },
  { code: 'en', nativeName: 'English' },
] as const

async function renderPicker(onConfirm: (code: LanguageCode) => void) {
  const i18n = await initI18n('zh')
  render(
    <I18nextProvider i18n={i18n}>
      <LanguagePicker languages={[...LANGS]} onConfirm={onConfirm} />
    </I18nextProvider>,
  )
}

describe('LanguagePicker（iPad 式语言列表）', () => {
  it('以本地化名称渲染所有语言', async () => {
    await renderPicker(() => {})
    expect(screen.getByText('中文')).toBeTruthy()
    expect(screen.getByText('English')).toBeTruthy()
  })

  it('未选择时继续禁用', async () => {
    await renderPicker(() => {})
    expect((screen.getByRole('button', { name: '继续' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('点选后继续可用并携带所选语言回调', async () => {
    const onConfirm = vi.fn()
    await renderPicker(onConfirm)
    fireEvent.click(screen.getByText('English'))
    const confirm = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledWith('en')
  })
})
