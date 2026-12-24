import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseShotRecord } from '../decaid/shots'
import { buildHistoryChartExportSvg, exportHistoryChartPng, MAX_HISTORY_PNG_BYTES } from './exportPng'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const detail = parseShotRecord({
  id: 'shot-1', timestamp: '2026-11-26T08:09:40', stopReason: 'weight',
  annotations: { actualYield: 36.2 },
  workflow: {
    profile: {
      version: '2', title: '记录时曲线', author: 'Decent', notes: '', beverage_type: 'espresso',
      steps: [
        { name: 'Preinfusion', pump: 'flow', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 10, volume: 100, weight: 0, flow: 1.5, pressure: 3 },
        { name: 'Extraction', pump: 'pressure', transition: 'fast', sensor: 'coffee', temperature: 93, seconds: 20, volume: 100, weight: 36, flow: 2, pressure: 9 },
      ],
      tank_temperature: 0, target_weight: 36, target_volume: 36, target_volume_count_start: 0,
    },
  },
  measurements: [
    {
      machine: {
        state: { state: 'espresso', substate: 'preinfusion' }, timestamp: '2026-11-26T08:09:10',
        pressure: 2.8, flow: 1.5, targetPressure: 3, targetFlow: 1.5, mixTemperature: 92, groupTemperature: 96, profileFrame: 0,
      },
      scale: { timestamp: '2026-11-26T08:09:10', weight: 1.2, weightFlow: 0.4 }, volume: null,
    },
    {
      machine: {
        state: { state: 'espresso', substate: 'pouring' }, timestamp: '2026-11-26T08:09:20',
        pressure: 8.8, flow: 2, targetPressure: 9, targetFlow: 2, mixTemperature: 93, groupTemperature: 98, profileFrame: 1,
      },
      scale: { timestamp: '2026-11-26T08:09:20', weight: 12.2, weightFlow: 1.4 }, volume: null,
    },
  ],
})!

const metadata = {
  title: '浓缩 / Morning',
  startedAtLabel: '2026/11/26 08:09:10',
  legend: [
    { label: 'Flow', color: 'var(--chart-flow)' },
    { label: 'Pressure', color: 'var(--chart-pressure)' },
    { label: 'Target', color: 'var(--chart-target)' },
  ],
}

describe('独立历史曲线 PNG 导出', () => {
  it('从 Shot 按共享绘图规则生成固定 2000px SVG，包含标题、完整曲线和阶段线且不含游标', () => {
    const exported = buildHistoryChartExportSvg(detail, metadata)
    const documentSvg = new DOMParser().parseFromString(exported.svg, 'image/svg+xml')

    expect(exported.width).toBe(2000)
    expect(exported.height).toBe(1120)
    expect(documentSvg.querySelector('parsererror')).toBeNull()
    expect(documentSvg.documentElement.getAttribute('width')).toBe('2000')
    expect(documentSvg.documentElement.textContent).toContain('浓缩 / Morning')
    expect(documentSvg.documentElement.textContent).toContain('2026/11/26 08:09:10')
    expect(documentSvg.documentElement.textContent).toContain('Flow')
    expect(documentSvg.querySelector('.live-flow-path')?.getAttribute('d')).not.toBe('')
    expect(documentSvg.querySelector('.live-pressure-path')?.getAttribute('d')).not.toBe('')
    expect(documentSvg.querySelector('.live-temperature-path')?.getAttribute('d')).toMatch(/^M40 98\.36(?: |$)/)
    expect(documentSvg.querySelector('.extraction-chart-svg')?.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(documentSvg.querySelector('.live-flow-path')?.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(documentSvg.querySelector('.target-flow-path')).not.toBeNull()
    expect(documentSvg.querySelector('.stage-boundary')).not.toBeNull()
    expect(documentSvg.querySelector('.live-time-cursor')).toBeNull()
    expect(documentSvg.querySelector('.history-time-handle')).toBeNull()
    expect(documentSvg.documentElement.getAttribute('style')).toContain('--chart-flow: #258fb8')
  })

  it('按 2000px 光栅化并直接返回受大小限制的 PNG Blob，不生成 base64', async () => {
    const context = { drawImage: vi.fn(), fillRect: vi.fn(), fillStyle: '' }
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => (
      tag === 'canvas' ? canvas : document.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElement
    ))
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })
    vi.spyOn(canvas, 'toBlob').mockImplementation((callback) => callback(png))
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) { queueMicrotask(() => this.onload?.()) }
    }
    vi.stubGlobal('Image', FakeImage)

    const result = await exportHistoryChartPng(detail, metadata)

    expect(canvas.width).toBe(2000)
    expect(canvas.height).toBe(1120)
    expect(context.drawImage).toHaveBeenCalled()
    expect(result.bytes).toBe(4)
    expect(result.blob).toBe(png)
    expect(result).not.toHaveProperty('base64')
  })

  it('PNG 可跟随完整计划范围，实际样本超过计划时仍全部保留', () => {
    const completed = { ...detail, timestamp: '2026-11-26T08:09:20' }
    const actual = buildHistoryChartExportSvg(completed, metadata)
    const full = buildHistoryChartExportSvg(completed, { ...metadata, chartRange: 'fullPlan' })
    const labels = (svg: string) => [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('.time-tick-label')]
      .map((element) => element.textContent)

    const actualLabels = labels(actual.svg)
    const fullLabels = labels(full.svg)
    expect(actualLabels[actualLabels.length - 1]).toBe('10s')
    expect(fullLabels[fullLabels.length - 1]).toBe('30s')
    expect(full.svg).toContain('machine-target-pressure-path')
  })

  it('完整计划 PNG 使用相同的换泵零轴与同刻阶跃几何', () => {
    const completed = { ...detail, timestamp: '2026-11-26T08:09:20' }
    const full = buildHistoryChartExportSvg(completed, { ...metadata, chartRange: 'fullPlan' })
    const documentSvg = new DOMParser().parseFromString(full.svg, 'image/svg+xml')

    expect(documentSvg.querySelector('.target-flow-path')?.getAttribute('d'))
      .toBe('M40 430 L346.67 316 L346.67 430 L960 430')
    expect(documentSvg.querySelector('.target-pressure-path')?.getAttribute('d'))
      .toBe('M346.67 430 L346.67 145 L960 145')
  })

  it('无实际样本时拒绝生成独立图片', () => {
    expect(() => buildHistoryChartExportSvg({ ...detail, measurements: [] }, metadata)).toThrow('noSamples')
  })

  it('拒绝空 PNG 和超过 8 MiB 的编码结果', async () => {
    const context = { drawImage: vi.fn(), fillRect: vi.fn(), fillStyle: '' }
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => (
      tag === 'canvas' ? canvas : document.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElement
    ))
    const empty = new Blob([], { type: 'image/png' })
    const tooLarge = new Blob([new Uint8Array(MAX_HISTORY_PNG_BYTES + 1)], { type: 'image/png' })
    vi.spyOn(canvas, 'toBlob')
      .mockImplementationOnce((callback) => callback(empty))
      .mockImplementationOnce((callback) => callback(tooLarge))
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) { queueMicrotask(() => this.onload?.()) }
    }
    vi.stubGlobal('Image', FakeImage)

    await expect(exportHistoryChartPng(detail, metadata)).rejects.toThrow('emptyPng')
    await expect(exportHistoryChartPng(detail, metadata)).rejects.toThrow('tooLarge')
  })
})
