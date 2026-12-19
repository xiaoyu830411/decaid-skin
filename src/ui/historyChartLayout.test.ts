import { describe, expect, it } from 'vitest'
import type { ProfileStep } from '../decaid/profile'
import { resolveHistoryChartLayout } from './historyChartLayout'
import { shotPressureMaximum, type ShotChartFrame } from './ShotChart'

function step(overrides: Partial<ProfileStep>): ProfileStep {
  return { name: 'Extraction', pump: 'flow', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 30, volume: 100, weight: 0, flow: 1.5, pressure: 3, ...overrides }
}

function frame(pressure: unknown, substate = 'pouring'): ShotChartFrame {
  return { pressure, substate, timestamp: '2026-11-25T08:00:01.000Z' } as ShotChartFrame
}

describe('历史曲线压力上限', () => {
  it('无目标与样本时以 12 bar 为基准', () => {
    expect(shotPressureMaximum([], [])).toBe(12)
  })

  it('无效计划目标不伪造曲线，也不抬升压力上限', () => {
    expect(shotPressureMaximum([step({ pump: 'pressure', pressure: 15 })], [])).toBe(12)
  })

  it('机器目标压力高于基准时抬升上限', () => {
    expect(shotPressureMaximum([], [{ ...frame(0), targetPressure: 15 }])).toBe(15)
  })

  it('真实样本压力高于目标时抬升上限，非数值样本忽略', () => {
    expect(shotPressureMaximum([step({ pressure: 9 })], [frame(18), frame('bad'), frame(null)])).toBe(18)
  })

  it('非萃取阶段样本不参与压力上限', () => {
    expect(shotPressureMaximum([], [frame(30, 'idle'), frame(30, 'pouringDone')])).toBe(12)
  })
})

describe('历史详情曲线自适应布局', () => {
  it.each([
    { width: 0, height: 460, pressureMaximum: 12 },
    { width: -10, height: 460, pressureMaximum: 12 },
    { width: Number.NaN, height: 460, pressureMaximum: 12 },
    { width: 1000, height: 0, pressureMaximum: 12 },
    { width: 1000, height: Number.POSITIVE_INFINITY, pressureMaximum: 12 },
    { width: 1000, height: 460, pressureMaximum: 0 },
    { width: 1000, height: 460, pressureMaximum: Number.NaN },
  ])('几何或压力上限未知（%o）时回退到既有 460 视图与 1.5 步长', (input) => {
    expect(resolveHistoryChartLayout(input)).toEqual({
      viewBoxHeight: 460,
      pressureTickStep: 1.5,
      minStageHeight: 0,
    })
  })

  it('容器高宽比直接决定 viewBox 高度，曲线填满全部剩余高度', () => {
    expect(resolveHistoryChartLayout({ width: 1000, height: 700, pressureMaximum: 12 }).viewBoxHeight).toBe(700)
    expect(resolveHistoryChartLayout({ width: 800, height: 500, pressureMaximum: 12 }).viewBoxHeight).toBe(625)
    expect(resolveHistoryChartLayout({ width: 844, height: 390, pressureMaximum: 12 }).viewBoxHeight).toBe(462.09)
  })

  it('大屏不设 viewBox 高度上限', () => {
    expect(resolveHistoryChartLayout({ width: 1000, height: 1600, pressureMaximum: 12 }).viewBoxHeight).toBe(1600)
    expect(resolveHistoryChartLayout({ width: 500, height: 900, pressureMaximum: 12 }).viewBoxHeight).toBe(1800)
  })

  it('剩余高度不足时保证 160 CSS px 最小绘图高度，舞台最小高度随宽度换算', () => {
    const clamped = resolveHistoryChartLayout({ width: 1000, height: 200, pressureMaximum: 12 })
    expect(clamped.minStageHeight).toBe(240)
    expect(clamped.viewBoxHeight).toBe(240)
    const narrow = resolveHistoryChartLayout({ width: 500, height: 150, pressureMaximum: 12 })
    expect(narrow.minStageHeight).toBe(200)
    expect(narrow.viewBoxHeight).toBe(400)
    const exact = resolveHistoryChartLayout({ width: 1000, height: 240, pressureMaximum: 12 })
    expect(exact.minStageHeight).toBe(240)
    expect(exact.viewBoxHeight).toBe(240)
  })

  it('压力刻度步长从 0.5、1、1.5、2、3、5、10… 中选择实际像素间距至少 36px 的最密档', () => {
    expect(resolveHistoryChartLayout({ width: 1000, height: 460, pressureMaximum: 12 }).pressureTickStep).toBe(1.5)
    expect(resolveHistoryChartLayout({ width: 1000, height: 240, pressureMaximum: 12 }).pressureTickStep).toBe(3)
    expect(resolveHistoryChartLayout({ width: 1000, height: 1600, pressureMaximum: 12 }).pressureTickStep).toBe(0.5)
    expect(resolveHistoryChartLayout({ width: 1000, height: 460, pressureMaximum: 60 }).pressureTickStep).toBe(10)
    expect(resolveHistoryChartLayout({ width: 1000, height: 460, pressureMaximum: 500 }).pressureTickStep).toBe(50)
  })

  it('刻度间距按向上取整后的压力上限计算', () => {
    expect(resolveHistoryChartLayout({ width: 1000, height: 460, pressureMaximum: 12.4 }).pressureTickStep).toBe(1.5)
    expect(resolveHistoryChartLayout({ width: 1000, height: 700, pressureMaximum: 12.4 }).pressureTickStep).toBe(1)
  })

  it('窄容器按实际缩放后的像素间距选择步长', () => {
    expect(resolveHistoryChartLayout({ width: 500, height: 460, pressureMaximum: 12 }).pressureTickStep).toBe(1.5)
    expect(resolveHistoryChartLayout({ width: 500, height: 700, pressureMaximum: 12 }).pressureTickStep).toBe(1)
  })
})
