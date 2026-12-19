import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import type { i18n as I18nInstance } from 'i18next'
import { initI18n } from '../i18n'
import { parseShotRecord } from '../decaid/shots'
import { buildHistoryShareReference } from '../shots/historyShareReference'
import { HistoryShareDownloadPage, type HistoryShareDownloadClient } from './HistoryShareDownloadPage'

const exportPng = vi.hoisted(() => vi.fn())
vi.mock('../shots/exportPng', () => ({ exportHistoryChartPng: exportPng }))

const token = '0123456789abcdef0123456789abcdef'
let i18n: I18nInstance

beforeAll(async () => { i18n = await initI18n('zh') })
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function reference(overrides: Partial<Parameters<typeof buildHistoryShareReference>[0]> = {}) {
  return buildHistoryShareReference({
    token,
    shotId: 'shot-1',
    hasMeasurements: true,
    now: Date.now(),
    ...overrides,
  })
}

function fakeClient(value: unknown = reference()) {
  return {
    getStore: vi.fn().mockResolvedValue(value),
    getShot: vi.fn(),
  } satisfies HistoryShareDownloadClient
}

const nativeShot = {
  id: 'shot-1', timestamp: '2026-11-26T08:09:40', stopReason: 'weight',
  annotations: { actualYield: 36.2 },
  workflow: {
    profile: {
      version: '2', title: '记录时曲线', author: 'Decent', notes: '', beverage_type: 'espresso',
      steps: [{ name: 'Extraction', pump: 'flow', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 30, volume: 100, weight: 0, flow: 1.5, pressure: 3 }],
      tank_temperature: 0, target_weight: 36, target_volume: 36, target_volume_count_start: 0,
    },
  },
  measurements: [{
    machine: {
      state: { state: 'espresso', substate: 'pouring' }, timestamp: '2026-11-26T08:09:10',
      pressure: 8.8, flow: 2, targetPressure: 9, targetFlow: 2, mixTemperature: 93, profileFrame: 0,
    },
    scale: { timestamp: '2026-11-26T08:09:10', weight: 1.2, weightFlow: 0.4 }, volume: null,
  }],
}

function shotWithExtension(extension: string) {
  return parseShotRecord({ ...nativeShot, nativeExtension: { extension } })!
}

function renderPage(client: HistoryShareDownloadClient) {
  render(<I18nextProvider i18n={i18n}><HistoryShareDownloadPage token={token} client={client} /></I18nextProvider>)
}

describe('HistoryShareDownloadPage', () => {
  it('只读取并校验小型 KV 引用，展示三个独立入口且挂载时不读取 Shot 或生成文件', async () => {
    const client = fakeClient(reference({ pageBackground: '#123456' }))
    const createObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL }))
    renderPage(client)

    expect(await screen.findByRole('button', { name: '下载萃取数据' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '下载萃取曲线' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '下载曲线图' })).toBeTruthy()
    expect(screen.getByRole('main').style.backgroundColor).toBe('rgb(18, 52, 86)')
    expect(screen.getAllByText('JSON')).toHaveLength(2)
    expect(screen.getByText('PNG')).toBeTruthy()
    expect(document.querySelectorAll('.share-file-card')).toHaveLength(3)
    expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'historyShare')
    expect(client.getShot).not.toHaveBeenCalled()
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(document.documentElement.classList.contains('phone-page')).toBe(true)
  })

  it('每次点击萃取数据都重新请求当前 Shot，只下载完整原生 JSON', async () => {
    const client = fakeClient()
    client.getShot
      .mockResolvedValueOnce(shotWithExtension('first'))
      .mockResolvedValueOnce(shotWithExtension('second'))
    const createObjectURL = vi.fn()
      .mockReturnValueOnce('blob:first')
      .mockReturnValueOnce('blob:second')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    renderPage(client)
    const download = await screen.findByRole('button', { name: '下载萃取数据' })

    fireEvent.click(download)
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1))
    fireEvent.click(download)
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(2))

    expect(client.getShot).toHaveBeenCalledTimes(2)
    expect(client.getShot).toHaveBeenNthCalledWith(1, 'shot-1')
    expect(client.getShot).toHaveBeenNthCalledWith(2, 'shot-1')
    const firstBlob = createObjectURL.mock.calls[0][0] as Blob
    const secondBlob = createObjectURL.mock.calls[1][0] as Blob
    expect(firstBlob.type).toBe('application/json;charset=utf-8')
    expect(JSON.parse(await firstBlob.text())).toEqual({ ...nativeShot, nativeExtension: { extension: 'first' } })
    expect(JSON.parse(await secondBlob.text())).toEqual({ ...nativeShot, nativeExtension: { extension: 'second' } })
    expect(click).toHaveBeenCalledTimes(2)
    const anchor = click.mock.instances[0] as HTMLAnchorElement
    expect(anchor.download).toBe('记录时曲线-20261126-080910.shot.json')
  })

  it('点击萃取曲线时重新请求 Shot，但只下载记录时 Profile JSON', async () => {
    const client = fakeClient()
    client.getShot.mockResolvedValue(shotWithExtension('profile'))
    const createObjectURL = vi.fn().mockReturnValue('blob:profile')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    renderPage(client)

    fireEvent.click(await screen.findByRole('button', { name: '下载萃取曲线' }))
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1))

    expect(client.getShot).toHaveBeenCalledWith('shot-1')
    const blob = createObjectURL.mock.calls[0][0] as Blob
    expect(JSON.parse(await blob.text())).toEqual(nativeShot.workflow.profile)
    expect(click).toHaveBeenCalledTimes(1)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('记录时曲线-20261126-080910.profile.json')
  })

  it('每次点击曲线图都重新请求 Shot 并生成当前 2000px PNG，不共享图片缓存', async () => {
    const client = fakeClient(reference({ chartRange: 'fullPlan' }))
    client.getShot
      .mockResolvedValueOnce(shotWithExtension('image-first'))
      .mockResolvedValueOnce(shotWithExtension('image-second'))
    const firstPng = new Blob(['first'], { type: 'image/png' })
    const secondPng = new Blob(['second'], { type: 'image/png' })
    exportPng
      .mockResolvedValueOnce({ blob: firstPng, bytes: 5, svg: '<svg/>', width: 2000, height: 1120 })
      .mockResolvedValueOnce({ blob: secondPng, bytes: 6, svg: '<svg/>', width: 2000, height: 1120 })
    const createObjectURL = vi.fn().mockReturnValueOnce('blob:image-first').mockReturnValueOnce('blob:image-second')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    renderPage(client)
    const download = await screen.findByRole('button', { name: '下载曲线图' })

    fireEvent.click(download)
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1))
    fireEvent.click(download)
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(2))

    expect(client.getShot).toHaveBeenCalledTimes(2)
    expect(exportPng).toHaveBeenCalledTimes(2)
    expect(exportPng.mock.calls[0][0].source.nativeExtension).toEqual({ extension: 'image-first' })
    expect(exportPng.mock.calls[1][0].source.nativeExtension).toEqual({ extension: 'image-second' })
    expect(exportPng.mock.calls[0][1]).toEqual(expect.objectContaining({
      title: '记录时曲线',
      startedAtLabel: expect.stringContaining('2026'),
      chartRange: 'fullPlan',
    }))
    expect(exportPng.mock.calls[0][1].legend).toContainEqual({
      label: '°C', color: 'var(--chart-temperature)',
    })
    expect(createObjectURL.mock.calls[0][0]).toBe(firstPng)
    expect(createObjectURL.mock.calls[1][0]).toBe(secondPng)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('记录时曲线-20261126-080910.png')
    expect((click.mock.instances[1] as HTMLAnchorElement).download).toBe('记录时曲线-20261126-080910.png')
  })

  it('PNG 生成失败只显示图片错误，不创建图片 Blob，也不阻止萃取数据重试下载', async () => {
    const client = fakeClient()
    client.getShot.mockResolvedValue(shotWithExtension('failure-isolated'))
    exportPng.mockRejectedValueOnce(new Error('tooLarge'))
    const createObjectURL = vi.fn().mockReturnValue('blob:shot-after-image-error')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    renderPage(client)

    fireEvent.click(await screen.findByRole('button', { name: '下载曲线图' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '曲线图生成失败，无法分享图片。')
    expect(createObjectURL).not.toHaveBeenCalled()
    const shot = screen.getByRole('button', { name: '下载萃取数据' })
    expect(shot).toHaveProperty('disabled', false)
    fireEvent.click(shot)
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1))
    expect(client.getShot).toHaveBeenCalledTimes(2)
  })

  it('无样本引用提前禁用图片入口，但保留两个 JSON 下载入口', async () => {
    const client = fakeClient(reference({ hasMeasurements: false }))
    renderPage(client)

    expect(await screen.findByRole('button', { name: '下载曲线图' })).toHaveProperty('disabled', true)
    expect(screen.getByText('这条记录没有有效萃取采样，无法生成曲线图。')).toBeTruthy()
    expect(screen.getByRole('button', { name: '下载萃取数据' })).toHaveProperty('disabled', false)
    expect(screen.getByRole('button', { name: '下载萃取曲线' })).toHaveProperty('disabled', false)
    expect(client.getShot).not.toHaveBeenCalled()
  })

  it('token 不匹配或引用夹带额外内容时按失效处理，不请求 Shot', async () => {
    const client = fakeClient({ ...reference(), payload: nativeShot })
    renderPage(client)

    expect(await screen.findByText('分享不存在或已失效。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '下载萃取数据' })).toBeNull()
    expect(client.getShot).not.toHaveBeenCalled()
  })

  it('过期引用不提供下载入口', async () => {
    const now = Date.now()
    const client = fakeClient(reference({ now: now - 10 * 60 * 1000 }))
    renderPage(client)

    expect(await screen.findByText('分享已过期，请在平板上重新分享。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '下载萃取数据' })).toBeNull()
    expect(client.getShot).not.toHaveBeenCalled()
  })

  it('引用读取失败可重试，成功后显示下载入口', async () => {
    const client = fakeClient()
    client.getStore.mockRejectedValueOnce(new Error('network down'))
    renderPage(client)

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '读取分享失败，请检查网络后重试。')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByRole('button', { name: '下载萃取数据' })).toBeTruthy()
    expect(client.getStore).toHaveBeenCalledTimes(2)
  })
})
