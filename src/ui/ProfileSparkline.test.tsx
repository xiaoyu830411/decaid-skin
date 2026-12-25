import { beforeAll, describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import type { i18n as I18nInstance } from 'i18next'
import { initI18n } from '../i18n'
import type { ProfileData, ProfileStep } from '../decaid/profile'
import { ProfileSparkline } from './ProfileSparkline'

let i18n: I18nInstance

beforeAll(async () => { i18n = await initI18n('zh') })

function step(overrides: Partial<ProfileStep> = {}): ProfileStep {
  return {
    name: 'Stage', pump: 'pressure', transition: 'fast', sensor: 'coffee',
    temperature: 93, seconds: 10, volume: 0, weight: null, pressure: 9,
    ...overrides,
  }
}

function profile(steps: ProfileStep[]): ProfileData {
  return {
    version: '2', title: 'Preview', author: 'Decent', notes: '', beverage_type: 'espresso',
    steps, tank_temperature: 0, target_weight: 36, target_volume: 36, target_volume_count_start: 0,
  }
}

function renderSparkline(data: ProfileData, props: Partial<Parameters<typeof ProfileSparkline>[0]> = {}) {
  const { container } = render(
    <I18nextProvider i18n={i18n}>
      <ProfileSparkline profile={data} {...props} />
    </I18nextProvider>,
  )
  return container.querySelector('svg') as SVGSVGElement
}

describe('ProfileSparkline 紧凑计划预览', () => {
  it('压力与流量分别使用通道色、10 6 长虚线与 .32 透明度，不随旧 color prop 改变', () => {
    const svg = renderSparkline(profile([
      step({ seconds: 10 }),
      step({ pump: 'flow', pressure: undefined, flow: 4, seconds: 20 }),
    ]), { color: 'var(--drink-accent)' })

    const pressure = svg.querySelector('.pressure-path') as SVGPathElement
    const flow = svg.querySelector('.flow-path') as SVGPathElement
    expect(pressure.getAttribute('stroke')).toBe('var(--chart-pressure)')
    expect(pressure.getAttribute('stroke-dasharray')).toBe('10 6')
    expect(Number(pressure.getAttribute('stroke-opacity'))).toBe(0.32)
    expect(flow.getAttribute('stroke')).toBe('var(--chart-flow)')
    expect(flow.getAttribute('stroke-dasharray')).toBe('10 6')
    expect(Number(flow.getAttribute('stroke-opacity'))).toBe(0.32)
  })

  it('只渲染压力与流量两条计划路径，无坐标轴、图例、温度或实际/机器目标', () => {
    const svg = renderSparkline(profile([step()]))
    expect(svg.querySelectorAll('path')).toHaveLength(2)
    expect(svg.querySelector('.pressure-path')?.getAttribute('d')).toBe('M0 79 L720 79')
    expect(svg.querySelector('.flow-path')?.getAttribute('d')).toBe('')
    expect(svg.querySelector('.temperature-path, .target-temperature-path, .live-pressure-path, .live-flow-path, .machine-target-pressure-path, .machine-target-flow-path')).toBeNull()
    expect(svg.querySelector('line, text, g')).toBeNull()
  })

  it('复用名义计划几何：fast 阶跃及 smooth 换泵时双通道连续斜坡', () => {
    const fast = renderSparkline(profile([
      step({ seconds: 10, pressure: 9 }),
      step({ seconds: 20, pressure: 3 }),
    ])).querySelector('.pressure-path')
    expect(fast?.getAttribute('d')).toBe('M0 79 L240 79 L240 189 L720 189')

    const smooth = renderSparkline(profile([
      step({ seconds: 10, pressure: 9, transition: 'smooth' }),
      step({ seconds: 20, pump: 'flow', pressure: undefined, flow: 4, transition: 'smooth' }),
    ]))
    expect(smooth.querySelector('.pressure-path')?.getAttribute('d')).toBe('M0 244 L240 79 L240 79 L720 244')
    expect(smooth.querySelector('.flow-path')?.getAttribute('d')).toBe('M240 244 L720 68')
  })

  it('非法或缺失步骤不伪造零目标曲线', () => {
    const svg = renderSparkline(profile([step({ pressure: 14 })]))
    expect(svg.querySelector('.pressure-path')?.getAttribute('d')).toBe('')
    expect(svg.querySelector('.flow-path')?.getAttribute('d')).toBe('')
  })
})
