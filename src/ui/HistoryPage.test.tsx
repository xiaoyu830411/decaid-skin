import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import type { i18n as I18nInstance } from 'i18next'
import { initI18n } from '../i18n'
import { parseShotRecord } from '../decaid/shots'
import { DEFAULT_DRINK_STORE } from '../drinks/model'
import { HistoryPage } from './HistoryPage'
import type { HistoryShareClient } from './HistoryShare'

let i18n: I18nInstance
const profile = {
  version: '2', title: '历史记录曲线', author: 'Decent', notes: '', beverage_type: 'espresso',
  steps: [{ name: 'Extraction', pump: 'flow', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 30, volume: 100, weight: 0, flow: 1.5, pressure: 3 }],
  tank_temperature: 0, target_weight: 36, target_volume: 36, target_volume_count_start: 0,
}
const nativeShot = {
  id: 'shot-history', timestamp: '2026-11-26T08:09:40', nativeExtension: { retained: true },
  workflow: { profile }, annotations: { actualYield: 36 },
  measurements: [{
    machine: {
      state: { state: 'espresso', substate: 'pouring' }, timestamp: '2026-11-26T08:09:10',
      pressure: 9, flow: 2, targetPressure: 9, targetFlow: 2, mixTemperature: 93, profileFrame: 0,
    },
    scale: { timestamp: '2026-11-26T08:09:10', weight: 1, weightFlow: 0.5 }, volume: null,
  }],
}

beforeAll(async () => { i18n = await initI18n('zh') })
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('萃取历史详情分享入口', () => {
  it('从当前选中详情打开分享，并为该记录创建本机浏览器引用', async () => {
    const detail = parseShotRecord(nativeShot)!
    const shareClient: HistoryShareClient = {
      getSystemInfo: vi.fn().mockResolvedValue({
        version: '1.0.0', buildNumber: '1', commitShort: 'test', branch: 'test', fullVersion: '1.0.0-test', localIp: '192.168.1.20',
      }),
      getSkinServerStatus: vi.fn().mockResolvedValue({ serving: true, port: 8888 }),
      setStore: vi.fn().mockResolvedValue(undefined),
      openExternal: vi.fn(),
    }
    const client = {
      getShots: vi.fn().mockResolvedValue({ items: [detail], total: 1, limit: 20, offset: 0 }),
      getShot: vi.fn().mockResolvedValue(detail),
      deleteShot: vi.fn(),
      ...shareClient,
    }
    render(<I18nextProvider i18n={i18n}><HistoryPage client={client} currentDrink={DEFAULT_DRINK_STORE.coverFlow[0]} onBack={vi.fn()} /></I18nextProvider>)

    const shareTrigger = await screen.findByRole('button', { name: '分享萃取记录' })
    const reportTrigger = screen.getByRole('button', { name: '查看阶段报告' })
    expect(shareTrigger.closest('.history-detail-heading-row')).toBeNull()
    expect(shareTrigger.parentElement).toBe(reportTrigger.parentElement)
    expect(shareTrigger.parentElement?.classList.contains('save-actions')).toBe(true)
    expect(shareTrigger.compareDocumentPosition(reportTrigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(shareTrigger)
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /保存分享文件到本地/ }))
    fireEvent.click(screen.getByRole('button', { name: '打开系统浏览器' }))
    await screen.findByRole('status')

    expect(shareClient.setStore).toHaveBeenCalledWith('easy-mode', 'historyShare', expect.objectContaining({
      shotId: 'shot-history', hasMeasurements: true,
      pageBackground: DEFAULT_DRINK_STORE.coverFlow[0].themeColor,
    }))
    const reference = vi.mocked(shareClient.setStore).mock.calls[0][2] as { token: string }
    expect(shareClient.openExternal).toHaveBeenCalledWith(`http://127.0.0.1:8888/?historyShare=${reference.token}`)
    fireEvent.click(screen.getByRole('button', { name: '关闭分享' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(shareTrigger)
    fireEvent.click(screen.getByRole('button', { name: /手机扫码下载/ }))
    await screen.findByRole('img', { name: /手机扫码下载/ })
    expect(shareClient.setStore).toHaveBeenLastCalledWith('easy-mode', 'historyShare', expect.objectContaining({
      shotId: 'shot-history', hasMeasurements: true,
      pageBackground: DEFAULT_DRINK_STORE.coverFlow[0].themeColor,
    }))
  })
})
