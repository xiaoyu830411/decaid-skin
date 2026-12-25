import { beforeAll, describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import type { i18n as I18nInstance } from 'i18next'
import { initI18n } from '../i18n'
import type { ProfileStep } from '../decaid/profile'
import { ShotChart, type ShotChartFrame } from './ShotChart'

let i18n: I18nInstance

beforeAll(async () => { i18n = await initI18n('zh') })

const steps: ProfileStep[] = [
  {
    name: 'Preinfusion', pump: 'flow', transition: 'fast', sensor: 'coffee',
    temperature: 93, seconds: 5, volume: 0, weight: null, flow: 2,
  },
  {
    name: 'Extraction', pump: 'pressure', transition: 'fast', sensor: 'coffee',
    temperature: 93, seconds: 15, volume: 0, weight: null, pressure: 9,
  },
]

function frame(elapsedMs: number, values: Partial<ShotChartFrame> = {}): ShotChartFrame {
  return {
    state: 'espresso',
    substate: elapsedMs < 5000 ? 'preinfusion' : 'pouring',
    timestamp: new Date(Date.UTC(2026, 11, 17, 8, 0, elapsedMs / 1000)).toISOString(),
    elapsedMs,
    pressure: 4,
    flow: 2,
    targetPressure: 6,
    targetFlow: 2,
    mixTemperature: 93,
    ...values,
  }
}

function chart(props: Partial<Parameters<typeof ShotChart>[0]> = {}) {
  const { container } = render(
    <I18nextProvider i18n={i18n}>
      <ShotChart steps={steps} frames={[frame(0), frame(10_000)]} timeRange="actual" {...props} />
    </I18nextProvider>,
  )
  return container
}

function path(container: HTMLElement, selector: string): SVGPathElement {
  const element = container.querySelector(selector)
  expect(element).not.toBeNull()
  return element as SVGPathElement
}

describe('ShotChart 三系列与时间范围', () => {
  it('实际、计划目标和机器目标使用同通道颜色及各自线型，机器目标不做平滑', () => {
    const container = chart()
    const expected = [
      ['.live-pressure-path', 'var(--chart-pressure)', '1', null],
      ['.target-pressure-path', 'var(--chart-pressure)', '0.32', '10 6'],
      ['.machine-target-pressure-path', 'var(--chart-pressure)', '0.75', '4 5'],
      ['.live-flow-path', 'var(--chart-flow)', '1', null],
      ['.target-flow-path', 'var(--chart-flow)', '0.32', '10 6'],
      ['.machine-target-flow-path', 'var(--chart-flow)', '0.75', '4 5'],
      ['.live-temperature-path', 'var(--chart-temperature)', '1', null],
      ['.target-temperature-path', 'var(--chart-temperature)', '0.32', '10 6'],
    ] as const

    for (const [selector, color, opacity, dash] of expected) {
      const element = path(container, selector)
      expect(element.getAttribute('stroke'), selector).toBe(color)
      expect(Number(element.getAttribute('stroke-opacity')), selector).toBe(Number(opacity))
      expect(element.getAttribute('stroke-dasharray'), selector).toBe(dash)
    }
    expect(path(container, '.machine-target-pressure-path').getAttribute('d')).toMatch(/^M40 .* L960 /)
    expect(path(container, '.machine-target-pressure-path').getAttribute('d')).not.toContain('C')
    expect(container.querySelector('.machine-target-temperature-path')).toBeNull()
  })

  it('仅显式 solid 计划目标改为不透明实线，实际与机器目标线型不变', () => {
    const container = chart({ planTargetStyle: 'solid' })

    for (const selector of ['.target-temperature-path', '.target-flow-path', '.target-pressure-path']) {
      const target = path(container, selector)
      expect(target.getAttribute('stroke-dasharray'), selector).toBeNull()
      expect(Number(target.getAttribute('stroke-opacity')), selector).toBe(1)
    }
    expect(path(container, '.machine-target-pressure-path').getAttribute('stroke-dasharray')).toBe('4 5')
    expect(Number(path(container, '.machine-target-pressure-path').getAttribute('stroke-opacity'))).toBe(0.75)
    expect(path(container, '.live-pressure-path').getAttribute('stroke-dasharray')).toBeNull()
    expect(Number(path(container, '.live-pressure-path').getAttribute('stroke-opacity'))).toBe(1)
  })

  it('流量到 0 bar 压力再回流量时以零轴和同刻阶跃连续展示换泵', () => {
    const container = chart({
      steps: [
        { ...steps[0], seconds: 5, flow: 4 },
        { name: 'Zero pressure', pump: 'pressure', transition: 'fast', sensor: 'coffee', temperature: 93, seconds: 7, volume: 0, weight: null, pressure: 0 },
        { ...steps[0], seconds: 5, flow: 2 },
      ],
      frames: [],
      timeRange: 'fullPlan',
    })

    expect(path(container, '.target-flow-path').getAttribute('d')).toBe(
      'M40 106 L310.59 106 L310.59 330 L689.41 330 L689.41 218 L960 218',
    )
    const pressure = path(container, '.target-pressure-path').getAttribute('d') ?? ''
    expect(pressure.match(/M/g)).toHaveLength(1)
    expect(pressure).toContain('M310.59 330')
    expect(pressure).toContain('L689.41 330')
    expect(pressure).toMatch(/L960 330$/)
  })

  it('实际值和机器目标缺值时断开，不跨缺口平滑或补零', () => {
    const container = chart({
      frames: [
        frame(0),
        frame(1000),
        frame(2000),
        frame(3000, { pressure: null, targetPressure: null }),
        frame(4000, { pressure: 5, targetPressure: 7 }),
      ],
    })

    for (const selector of ['.live-pressure-path', '.machine-target-pressure-path']) {
      const value = path(container, selector).getAttribute('d') ?? ''
      expect(value.match(/M/g), selector).toHaveLength(2)
      expect(value).not.toContain('NaN')
    }
    expect(path(container, '.live-pressure-path').getAttribute('d')).toContain('C')
    expect(path(container, '.machine-target-pressure-path').getAttribute('d')).not.toContain('C')
  })

  it('实际范围不被更长计划拉长，完整计划只扩展坐标并保留超时实际样本', () => {
    const actual = chart({ frames: [frame(0), frame(5000), frame(10_000)] })
    const full = chart({ frames: [frame(0), frame(5000), frame(10_000)], timeRange: 'fullPlan' })

    expect(path(actual, '.live-pressure-path').getAttribute('d')).toMatch(/ 960 [0-9.]+$/)
    expect(path(full, '.live-pressure-path').getAttribute('d')).toMatch(/ 500 [0-9.]+$/)
    expect(path(full, '.target-pressure-path').getAttribute('d')).toContain('L960')

    const overtimeSteps: ProfileStep[] = [{ ...steps[0], seconds: 5 }]
    const overtime = chart({ steps: overtimeSteps, frames: [frame(0), frame(10_000)], timeRange: 'fullPlan' })
    expect(path(overtime, '.live-pressure-path').getAttribute('d')).toMatch(/ L960 /)
  })

  it('图表原点使用首个有效萃取样本，不使用更早的 shotState pouring 时间', () => {
    const container = chart({ startTimestamp: '2026-12-17T07:59:55.000Z' })
    const value = path(container, '.live-pressure-path').getAttribute('d') ?? ''
    expect(value).toMatch(/^M40 /)
    expect(value).toMatch(/ L960 /)
  })

  it('缺主机时间戳但已有本地单调 elapsedMs 的有效样本仍可绘制', () => {
    const container = chart({
      frames: [frame(0, { timestamp: undefined }), frame(2000, { timestamp: undefined })],
      startTimestamp: null,
    })
    const value = path(container, '.live-pressure-path').getAttribute('d') ?? ''
    expect(value).toMatch(/^M40 /)
    expect(value).toMatch(/ L960 /)
  })
})
