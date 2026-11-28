import { describe, expect, it } from 'vitest'
import { calculateShotMetrics } from './metrics'

describe('Shot 共享指标', () => {
  it('萃取时长只计算 pouring 阶段，不包含预热和完成帧', () => {
    const metrics = calculateShotMetrics([
      { substate: 'preheating', elapsedSeconds: 0 },
      { substate: 'pouring', elapsedSeconds: 2 },
      { substate: 'pouring', elapsedSeconds: 6 },
      { substate: 'pouringDone', elapsedSeconds: 7 },
    ])

    expect(metrics.durationSeconds).toBe(4)
  })

  it('出杯液重取末帧有效秤重，无秤数据时才使用并标记人工记录', () => {
    const measurements = [
      { substate: 'pouring', elapsedSeconds: 0, weightGrams: 0 },
      { substate: 'pouringDone', elapsedSeconds: 30, weightGrams: 36.4 },
    ]

    expect(calculateShotMetrics(measurements, 35).actualYield).toEqual({ grams: 36.4, source: 'scale' })
    expect(calculateShotMetrics(measurements.map((frame) => ({ ...frame, weightGrams: null })), 35).actualYield)
      .toEqual({ grams: 35, source: 'manual' })
    expect(calculateShotMetrics(measurements.map((frame) => ({ ...frame, weightGrams: null }))).actualYield)
      .toBeNull()
  })

  it('平均水温和峰值压力只使用 pouring 阶段的有效实测值', () => {
    const metrics = calculateShotMetrics([
      { substate: 'preheating', elapsedSeconds: 0, mixTemperatureC: 100, pressureBar: 15 },
      { substate: 'pouring', elapsedSeconds: 1, mixTemperatureC: 90, pressureBar: 4 },
      { substate: 'pouring', elapsedSeconds: 2, mixTemperatureC: 94, pressureBar: 9 },
      { substate: 'pouringDone', elapsedSeconds: 3, mixTemperatureC: 0, pressureBar: 12 },
    ])

    expect(metrics.averageTemperatureC).toBe(92)
    expect(metrics.peakPressureBar).toBe(9)
  })

  it('历史压力与流速取最后一个有效 pouring 样本，并忽略完成归零帧和非法值', () => {
    const metrics = calculateShotMetrics([
      { substate: 'preheating', elapsedSeconds: 0, pressureBar: 15, flowMlPerSecond: 12 },
      { substate: 'pouring', elapsedSeconds: 1, pressureBar: 4, flowMlPerSecond: 2.5 },
      { substate: 'pouring', elapsedSeconds: 2, pressureBar: 9, flowMlPerSecond: 4 },
      { substate: 'pouring', elapsedSeconds: 3, pressureBar: 17, flowMlPerSecond: -1 },
      { substate: 'pouringDone', elapsedSeconds: 4, pressureBar: 0, flowMlPerSecond: 0 },
    ])

    expect(metrics.lastPressureBar).toBe(9)
    expect(metrics.lastFlowMlPerSecond).toBe(4)
  })
})
