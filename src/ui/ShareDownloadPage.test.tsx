import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { initI18n } from '../i18n'
import type { Drink } from '../drinks/model'
import { serializeDrinkShare } from '../drinks/share'
import { buildShareSnapshot } from '../drinks/shareSession'
import { serializeProfileShare } from '../profiles/share'
import { ShareDownloadPage } from './ShareDownloadPage'

const rawProfile = {
  version: '0.1.4',
  title: 'Classic Italian Espresso',
  author: 'Decent',
  notes: '',
  beverage_type: 'espresso',
  steps: [{ name: 'Extraction', pump: 'pressure', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 30, volume: 100, weight: 36, pressure: 9 }],
  tank_temperature: 0,
  target_weight: 36,
  target_volume: null,
  target_volume_count_start: 0,
}

function buildDrink(): Drink {
  return {
    id: 'custom-abc',
    translations: { zh: { name: '浓缩', description: '短短一杯。', tags: ['经典'] } },
    defaultLanguage: 'zh',
    doseGrams: 18,
    yieldGrams: 36,
    temperatureC: 93,
    recipeNotes: '',
    roastLevel: 'medium',
    basket: 'standard',
    profileId: 'profile:0123456789abcdef0123',
    image: 'data:image/png;base64,iVBORw0KGgo=',
    themeColor: '#F2E3CD',
    accentColor: '#B65C2E',
    automaticThemeColor: '#F2E3CD',
    automaticAccentColor: '#B65C2E',
    icon: 'coffee',
  }
}

function buildPayload(): string {
  const text = serializeDrinkShare(buildDrink(), rawProfile)
  if (!text) throw new Error('fixture serialize failed')
  return text
}

interface FakeShareClient {
  getStore: <T>(namespace: string, key: string) => Promise<T | null>
}

function fakeGetStore(snapshot: unknown) {
  return vi.fn().mockImplementation(<T,>(_namespace: string, _key: string): Promise<T | null> => Promise.resolve(snapshot as T | null))
}

function fakeClient(snapshot: unknown): FakeShareClient {
  return { getStore: fakeGetStore(snapshot) }
}

async function renderPage(client: FakeShareClient, token = 'tok-1') {
  const i18n = await initI18n('zh')
  render(
    <I18nextProvider i18n={i18n}>
      <ShareDownloadPage token={token} client={client} />
    </I18nextProvider>,
  )
}

function validSnapshot(now = Date.now()) {
  return buildShareSnapshot({ token: 'tok-1', fileName: '浓缩-20261125-143000.easymode-drink.json', payload: buildPayload(), now })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ShareDownloadPage', () => {
  it('手机页挂载时解除全局滚动锁定，卸载后恢复', async () => {
    const client = fakeClient(validSnapshot())
    await renderPage(client)
    await screen.findByRole('heading', { name: '饮品分享' })
    expect(document.documentElement.classList.contains('phone-page')).toBe(true)
    cleanup()
    expect(document.documentElement.classList.contains('phone-page')).toBe(false)
  })

  it('读取有效快照后显示饮品名、文件名与下载按钮，点击才触发下载', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:mock-url')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }))
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const client = fakeClient({ ...validSnapshot(), pageBackground: '#123456' })
    await renderPage(client)

    expect(await screen.findByRole('heading', { name: '饮品分享' })).toBeTruthy()
    expect(screen.getByRole('main').style.backgroundColor).toBe('rgb(18, 52, 86)')
    expect(screen.getByText('浓缩')).toBeTruthy()
    expect(screen.getByText('JSON')).toBeTruthy()
    expect(screen.getByText('浓缩-20261125-143000.easymode-drink.json')).toBeTruthy()
    expect(screen.getByText(/10 分钟/)).toBeTruthy()
    expect(clickSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '下载分享文件' }))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const blob = createObjectURL.mock.calls[0][0] as Blob
    expect(blob.type).toContain('application/json')
    expect(clickSpy).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url'))
  })

  it('无快照或 token 不匹配时显示失效，不提供下载', async () => {
    const missing = fakeClient(null)
    await renderPage(missing)
    expect(await screen.findByText('分享不存在或已失效。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '下载分享文件' })).toBeNull()

    cleanup()
    const mismatched = fakeClient(validSnapshot())
    await renderPage(mismatched, 'tok-other')
    expect(await screen.findByText('分享不存在或已失效。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '下载分享文件' })).toBeNull()
  })

  it('过期快照显示过期提示', async () => {
    const expired = validSnapshot(Date.now() - 11 * 60 * 1000)
    const client = fakeClient(expired)
    await renderPage(client)
    expect(await screen.findByText('分享已过期，请在平板上重新分享。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '下载分享文件' })).toBeNull()
  })

  it('快照载荷损坏时按失效处理', async () => {
    const broken = { ...validSnapshot(), payload: '{not json' }
    const client = fakeClient(broken)
    await renderPage(client)
    expect(await screen.findByText('分享不存在或已失效。')).toBeTruthy()
  })

  it('读取失败显示错误并可重试', async () => {
    const getStore = fakeGetStore(validSnapshot())
    getStore.mockRejectedValueOnce(new Error('offline'))
    await renderPage({ getStore })
    expect(await screen.findByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByRole('button', { name: '下载分享文件' })).toBeTruthy()
    expect(getStore).toHaveBeenCalledTimes(2)
  })

  it('kind=profile 的快照显示曲线标题并提供官方 JSON 下载', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:mock-url')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }))
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const payload = serializeProfileShare({
      version: '2',
      title: 'Classic Italian Espresso',
      author: 'Decent',
      notes: '',
      beverage_type: 'espresso',
      steps: [{ name: 'Extraction', pump: 'pressure', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 30, volume: 100, weight: 36, pressure: 9 }],
      tank_temperature: 0,
      target_weight: 36,
      target_volume: null,
      target_volume_count_start: 0,
    })
    if (!payload) throw new Error('fixture serialize failed')
    const snapshot = buildShareSnapshot({ token: 'tok-1', fileName: 'Classic Italian Espresso.json', payload, now: Date.now(), kind: 'profile' })
    await renderPage(fakeClient(snapshot))

    expect(await screen.findByRole('heading', { name: '曲线分享' })).toBeTruthy()
    expect(screen.getByText('Classic Italian Espresso')).toBeTruthy()
    expect(screen.getByText('Classic Italian Espresso.json')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '下载分享文件' }))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url'))
  })

  it('kind=profile 的快照载荷不是合法曲线时按失效处理', async () => {
    const snapshot = buildShareSnapshot({ token: 'tok-1', fileName: 'broken.json', payload: '{"hello":"world"}', now: Date.now(), kind: 'profile' })
    await renderPage(fakeClient(snapshot))
    expect(await screen.findByText('分享不存在或已失效。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '下载分享文件' })).toBeNull()
  })
})
