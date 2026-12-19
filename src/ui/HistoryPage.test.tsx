import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import type { i18n as I18nInstance } from 'i18next'
import { initI18n } from '../i18n'
import { parseShotRecord } from '../decaid/shots'
import { DEFAULT_DRINK_STORE } from '../drinks/model'
import { HistoryPage, type HistoryClient } from './HistoryPage'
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
      pressure: 9, flow: 2, targetPressure: 9, targetFlow: 2, mixTemperature: 93, groupTemperature: 96, profileFrame: 0,
    },
    scale: { timestamp: '2026-11-26T08:09:10', weight: 1, weightFlow: 0.5 }, volume: null,
  }],
}

beforeAll(async () => { i18n = await initI18n('zh') })
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals() })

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
    fireEvent.click(screen.getByRole('button', { name: '显示完整计划' }))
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
      chartRange: 'fullPlan',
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
      chartRange: 'fullPlan',
      pageBackground: DEFAULT_DRINK_STORE.coverFlow[0].themeColor,
    }))
  })
})

describe('萃取历史详情温度曲线', () => {
  function createClient(detail = parseShotRecord(nativeShot)!) {
    const client: HistoryClient & Partial<HistoryShareClient> = {
      getShots: vi.fn().mockResolvedValue({ items: [detail], total: 1, limit: 20, offset: 0 }),
      getShot: vi.fn().mockResolvedValue(detail),
      deleteShot: vi.fn(),
    }
    return client
  }

  async function renderHistory(client: HistoryClient & Partial<HistoryShareClient>) {
    render(<I18nextProvider i18n={i18n}><HistoryPage client={client} currentDrink={DEFAULT_DRINK_STORE.coverFlow[0]} onBack={vi.fn()} /></I18nextProvider>)
    const detailRegion = await screen.findByRole('region', { name: '萃取记录详情' })
    await within(detailRegion).findByRole('heading', { name: profile.title, level: 3 })
    return detailRegion
  }

  it('实际温度曲线使用 groupTemperature 和官方 °C 图例，平均指标与时刻回读仍用 mixTemperature', async () => {
    const detailRegion = await renderHistory(createClient())
    const chart = within(detailRegion).getByRole('slider', { name: '完整萃取曲线' })

    expect(chart.querySelector('.live-temperature-path')?.getAttribute('d')).toBe('M40 98.36')
    expect(detailRegion.querySelector('.legend-temperature')?.textContent).toBe('°C')
    expect(detailRegion.querySelector('.extraction-summary-metrics')?.textContent).toContain('93.0')

    fireEvent.keyDown(chart, { key: 'Home' })
    const readout = within(detailRegion).getByRole('region', { name: '历史时刻数据' })
    expect(within(readout).getByText('水温').parentElement?.textContent).toContain('93.0°C')
  })

  it('历史默认实际范围，用右缘箭头切完整计划，并用三种线型说明区分系列', async () => {
    const detailRegion = await renderHistory(createClient())
    const chart = await within(detailRegion).findByRole('slider', { name: '完整萃取曲线' })
    const showFullPlan = within(detailRegion).getByRole('button', { name: '显示完整计划' })

    expect(chart.getAttribute('aria-valuemax')).toBe('1')
    expect(showFullPlan.classList.contains('chart-range-arrow')).toBe(true)
    expect(showFullPlan.querySelector('svg path')?.getAttribute('d')).toBe('m15 18-6-6 6-6')
    expect(within(detailRegion).queryByRole('button', { name: '返回实际范围' })).toBeNull()
    expect(within(detailRegion).queryByRole('button', { name: '实际范围' })).toBeNull()
    expect(within(detailRegion).queryByRole('button', { name: '完整计划' })).toBeNull()
    expect(within(detailRegion).getByText('实际')).toBeTruthy()
    expect(within(detailRegion).getByText('计划目标')).toBeTruthy()
    expect(within(detailRegion).getByText('机器目标')).toBeTruthy()

    fireEvent.click(showFullPlan)
    expect(within(detailRegion).getByRole('slider', { name: '完整萃取曲线' }).getAttribute('aria-valuemax')).toBe('30')
    const showActual = within(detailRegion).getByRole('button', { name: '返回实际范围' })
    expect(showActual.querySelector('svg path')?.getAttribute('d')).toBe('m9 18 6-6-6-6')
    fireEvent.click(showActual)
    expect(within(detailRegion).getByRole('slider', { name: '完整萃取曲线' }).getAttribute('aria-valuemax')).toBe('1')
  })

  it('目标范围不可用时隐藏箭头，二者都无时明确无数据', async () => {
    const withPlan = { ...parseShotRecord(nativeShot)!, measurements: [] }
    let detailRegion = await renderHistory(createClient(withPlan))
    let chart = await within(detailRegion).findByRole('img', { name: '完整萃取曲线' })
    expect(within(detailRegion).queryByRole('button', { name: '返回实际范围' })).toBeNull()
    expect(within(detailRegion).queryByRole('button', { name: '显示完整计划' })).toBeNull()
    expect(chart.querySelector('.target-flow-path')?.getAttribute('d')).not.toBe('')

    cleanup()
    const withoutPlan = {
      ...withPlan,
      profile: { ...withPlan.profile, steps: [] },
    }
    detailRegion = await renderHistory(createClient(withoutPlan))
    chart = await within(detailRegion).findByRole('img', { name: '完整萃取曲线' })
    expect(within(detailRegion).queryByRole('button', { name: '返回实际范围' })).toBeNull()
    expect(within(detailRegion).queryByRole('button', { name: '显示完整计划' })).toBeNull()
    expect(within(detailRegion).getByRole('status').textContent).toBe('无曲线数据')
    expect(chart.querySelector('.target-flow-path')?.getAttribute('d')).toBe('')

    cleanup()
    const actualDetail = parseShotRecord(nativeShot)!
    const actualWithoutPlan = { ...actualDetail, profile: { ...actualDetail.profile, steps: [] } }
    detailRegion = await renderHistory(createClient(actualWithoutPlan))
    chart = await within(detailRegion).findByRole('slider', { name: '完整萃取曲线' })
    expect(within(detailRegion).queryByRole('button', { name: '返回实际范围' })).toBeNull()
    expect(within(detailRegion).queryByRole('button', { name: '显示完整计划' })).toBeNull()
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).not.toBe('')
    expect(within(detailRegion).queryByRole('status')).toBeNull()
  })

  it('滑动中切换 Shot 会取消旧图层并恢复新记录的实际范围', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    const first = parseShotRecord(nativeShot)!
    const second = parseShotRecord({
      ...nativeShot,
      id: 'shot-history-2',
      workflow: { profile: { ...profile, title: '第二杯曲线' } },
    })!
    const client: HistoryClient & Partial<HistoryShareClient> = {
      getShots: vi.fn().mockResolvedValue({ items: [first, second], total: 2, limit: 20, offset: 0 }),
      getShot: vi.fn().mockImplementation((id: string) => Promise.resolve(id === first.id ? first : second)),
      deleteShot: vi.fn(),
    }
    const detailRegion = await renderHistory(client)
    fireEvent.click(within(detailRegion).getByRole('button', { name: '显示完整计划' }))
    expect(detailRegion.querySelector('.chart-range-layer-full-plan.is-entering')).not.toBeNull()

    fireEvent.click(screen.getAllByRole('option')[1])

    expect(detailRegion.querySelector('.is-entering')).toBeNull()
    expect(detailRegion.querySelector('.chart-range-layer-full-plan')).toBeNull()
    await within(detailRegion).findByRole('heading', { name: '第二杯曲线', level: 3 })
    expect(within(detailRegion).getByRole('slider', { name: '完整萃取曲线' }).getAttribute('aria-valuemax')).toBe('1')
    expect(within(detailRegion).getByRole('button', { name: '显示完整计划' })).toBeTruthy()
    expect(client.getShot).toHaveBeenCalledTimes(2)
  })

  it('非法 groupTemperature 只省略对应实际温度点，不回退 mixTemperature 或拒绝整杯', async () => {
    const detail = parseShotRecord({
      ...nativeShot,
      measurements: [{
        ...nativeShot.measurements[0],
        machine: { ...nativeShot.measurements[0].machine, groupTemperature: 111 },
      }],
    })!
    const detailRegion = await renderHistory(createClient(detail))
    const chart = within(detailRegion).getByRole('slider', { name: '完整萃取曲线' })

    expect(chart.querySelector('.live-temperature-path')?.getAttribute('d')).toBe('')
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).not.toBe('')
    expect(detailRegion.querySelector('.extraction-summary-metrics')?.textContent).toContain('93.0')
  })
})

describe('萃取历史详情全屏', () => {
  function createClient() {
    const detail = parseShotRecord(nativeShot)!
    const client: HistoryClient & Partial<HistoryShareClient> = {
      getShots: vi.fn().mockResolvedValue({ items: [detail], total: 1, limit: 20, offset: 0 }),
      getShot: vi.fn().mockResolvedValue(detail),
      deleteShot: vi.fn(),
    }
    return client
  }

  async function renderHistory(client: HistoryClient & Partial<HistoryShareClient>) {
    render(<I18nextProvider i18n={i18n}><HistoryPage client={client} currentDrink={DEFAULT_DRINK_STORE.coverFlow[0]} onBack={vi.fn()} /></I18nextProvider>)
    const detailRegion = await screen.findByRole('region', { name: '萃取记录详情' })
    await within(detailRegion).findByRole('heading', { name: profile.title, level: 3 })
    return detailRegion
  }

  it('在同一详情 DOM 上切换全屏，保留时刻回读且不重新请求 Shot', async () => {
    const client = createClient()
    const detailRegion = await renderHistory(client)
    const chart = within(detailRegion).getByRole('slider', { name: '完整萃取曲线' })
    chart.focus()
    fireEvent.keyDown(chart, { key: 'End' })
    const readout = within(detailRegion).getByRole('region', { name: '历史时刻数据' })
    const enter = screen.getByRole('button', { name: '全屏查看' })
    expect(enter.closest('.history-summary')).not.toBeNull()
    expect(enter.textContent).toBe('全屏查看')
    expect(enter.querySelector('svg')).toBeNull()

    fireEvent.click(enter)

    const fullscreen = screen.getByRole('dialog', { name: '萃取记录详情' })
    expect(fullscreen).toBe(detailRegion)
    expect(fullscreen.classList.contains('is-fullscreen')).toBe(true)
    expect(fullscreen.getAttribute('aria-modal')).toBe('true')
    expect(within(fullscreen).getByRole('button', { name: '显示完整计划' }).classList.contains('chart-range-arrow')).toBe(true)
    expect(within(fullscreen).getByRole('region', { name: '历史时刻数据' })).toBe(readout)
    expect(client.getShot).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.history-list-panel')?.hasAttribute('inert')).toBe(true)
    expect(document.querySelector('.history-shell > .page-header')?.hasAttribute('inert')).toBe(true)

    const exit = within(fullscreen).getByRole('button', { name: '返回' })
    const headingRow = fullscreen.querySelector('.history-detail-heading-row')
    expect(headingRow?.children[0]).toBe(exit)
    expect(headingRow?.children[1]?.classList.contains('history-detail-heading')).toBe(true)
    expect(exit.classList.contains('history-fullscreen-back')).toBe(true)
    expect(exit.textContent).toBe('')
    expect(exit.querySelector('svg')).not.toBeNull()
    expect(within(fullscreen).queryByRole('button', { name: '恢复查看' })).toBeNull()
    expect(fullscreen.querySelector('.history-fullscreen-trigger')).toBeNull()
    expect(document.activeElement).toBe(exit)

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '查看阶段报告' }))
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(exit)

    screen.getByRole('button', { name: '查看阶段报告' }).focus()
    fireEvent.click(exit)
    expect(screen.getByRole('region', { name: '萃取记录详情' })).toBe(detailRegion)
    expect(within(detailRegion).getByRole('region', { name: '历史时刻数据' })).toBe(readout)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '全屏查看' }))
    expect(document.querySelector('.history-list-panel')?.hasAttribute('inert')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    chart.focus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '萃取记录详情' })).toBeNull()
    expect(screen.getByRole('region', { name: '萃取记录详情' })).toBe(detailRegion)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '全屏查看' }))
    expect(client.getShot).toHaveBeenCalledTimes(1)
  })

  it('全屏上的阶段报告只响应最上层 Escape，并恢复入口焦点', async () => {
    await renderHistory(createClient())
    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    const fullscreen = screen.getByRole('dialog', { name: '萃取记录详情' })
    const reportTrigger = screen.getByRole('button', { name: '查看阶段报告' })
    fireEvent.click(reportTrigger)
    expect(screen.getByRole('dialog', { name: '阶段报告' })).toBeTruthy()

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: '阶段报告' })).toBeNull()
    expect(screen.getByRole('dialog', { name: '萃取记录详情' })).toBe(fullscreen)
    expect(document.activeElement).toBe(reportTrigger)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '萃取记录详情' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '全屏查看' }))
  })

  it('全屏上的分享弹窗关闭后仍保留全屏与分享入口焦点', async () => {
    const client = createClient()
    client.getSystemInfo = vi.fn()
    client.getSkinServerStatus = vi.fn()
    client.setStore = vi.fn()
    client.openExternal = vi.fn()
    await renderHistory(client)
    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    const fullscreen = screen.getByRole('dialog', { name: '萃取记录详情' })
    const shareTrigger = screen.getByRole('button', { name: '分享萃取记录' })
    fireEvent.click(shareTrigger)
    expect(screen.getByRole('dialog', { name: '分享萃取记录' })).toBeTruthy()

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: '分享萃取记录' })).toBeNull()
    expect(screen.getByRole('dialog', { name: '萃取记录详情' })).toBe(fullscreen)
    expect(document.activeElement).toBe(shareTrigger)
    expect(client.setStore).not.toHaveBeenCalled()
  })
})
