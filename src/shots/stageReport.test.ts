import { describe, expect, it } from 'vitest'
import type { ShotMeasurement } from '../decaid/shots'
import type { ShotStage } from './replay'
import { calculateStageReport } from './stageReport'

function measurement(
  timestamp: string,
  profileFrame: number,
  substate: string,
  values: { pressure: number; flow: number; temperature: number; weight: number | null; targetPressure: number; targetFlow: number },
): ShotMeasurement {
  return {
    machine: {
      state: 'espresso',
      substate,
      timestamp,
      pressure: values.pressure,
      flow: values.flow,
      targetPressure: values.targetPressure,
      targetFlow: values.targetFlow,
      mixTemperature: values.temperature,
      profileFrame,
    },
    scale: values.weight === null ? null : { timestamp, weight: values.weight, weightFlow: 1 },
    volume: null,
  }
}

describe('萃取历史阶段报告', () => {
  it('按阶段边界取开始和结束真实样本，时间相对首个萃取样本并保留最终停泵帧', () => {
    const measurements = [
      measurement('2026-11-19T00:00:00.000Z', 0, 'preparingForShot', { pressure: 15, flow: 10, temperature: 100, weight: 0, targetPressure: 12, targetFlow: 8 }),
      measurement('2026-11-19T00:00:01.000Z', 0, 'preinfusion', { pressure: 3, flow: 1.5, temperature: 89.6, weight: 0, targetPressure: 3, targetFlow: 1.5 }),
      measurement('2026-11-19T00:00:05.000Z', 0, 'pouring', { pressure: 4, flow: 2, temperature: 90.4, weight: 2, targetPressure: 4, targetFlow: 2 }),
      measurement('2026-11-19T00:00:06.000Z', 1, 'pouring', { pressure: 8, flow: 3, temperature: 93.6, weight: 10, targetPressure: 8, targetFlow: 3 }),
      measurement('2026-11-19T00:00:10.000Z', 1, 'pouring', { pressure: 9, flow: 4, temperature: 94.4, weight: 36, targetPressure: 9, targetFlow: 4 }),
      measurement('2026-11-19T00:00:11.000Z', 1, 'pouringDone', { pressure: 0, flow: 0, temperature: 94.4, weight: 36.4, targetPressure: 0, targetFlow: 0 }),
    ]
    const firstStage: ShotStage = { frame: 0, startedAt: '2026-11-19T00:00:01.000Z', endedAt: '2026-11-19T00:00:06.000Z', endReason: 'profileAdvance' }
    const finalStage: ShotStage = { frame: 1, startedAt: '2026-11-19T00:00:06.000Z', endedAt: '2026-11-19T00:00:11.000Z', endReason: 'targetWeight' }

    const first = calculateStageReport(measurements, firstStage, '2026-11-19T00:00:01.000Z')
    expect(first.start).toMatchObject({ elapsedSeconds: 0, pressureBar: 3, flowMlPerSecond: 1.5, temperatureC: 89.6, weightGrams: 0, targetPressureBar: 3, targetFlowMlPerSecond: 1.5 })
    expect(first.end).toMatchObject({ elapsedSeconds: 4, pressureBar: 4, flowMlPerSecond: 2, temperatureC: 90.4, weightGrams: 2, targetPressureBar: 4, targetFlowMlPerSecond: 2 })
    expect(first.durationSeconds).toBe(4)

    const final = calculateStageReport(measurements, finalStage, '2026-11-19T00:00:01.000Z')
    expect(final.start).toMatchObject({ elapsedSeconds: 5, pressureBar: 8, weightGrams: 10 })
    expect(final.end).toMatchObject({ elapsedSeconds: 10, pressureBar: 0, flowMlPerSecond: 0, weightGrams: 36.4 })
    expect(final.durationSeconds).toBe(5)
  })

  it('按阶段内有效真实样本计算平均值，缺失液重不参与平均，时间不生成平均值', () => {
    const measurements = [
      measurement('2026-11-19T00:00:01.000Z', 0, 'pouring', { pressure: 3, flow: 1, temperature: 90, weight: null, targetPressure: 9, targetFlow: 2 }),
      measurement('2026-11-19T00:00:02.000Z', 0, 'pouring', { pressure: 4, flow: 2, temperature: 92, weight: 2, targetPressure: 8, targetFlow: 3 }),
      measurement('2026-11-19T00:00:03.000Z', 0, 'pouring', { pressure: 5, flow: 3, temperature: 94, weight: 4, targetPressure: 6, targetFlow: 4 }),
    ]
    const stage: ShotStage = { frame: 0, startedAt: '2026-11-19T00:00:01.000Z', endedAt: '2026-11-19T00:00:03.000Z', endReason: 'targetWeight' }

    const report = calculateStageReport(measurements, stage, '2026-11-19T00:00:01.000Z')

    expect(report.average).toEqual({
      elapsedSeconds: null,
      temperatureC: 92,
      pressureBar: 4,
      flowMlPerSecond: 2,
      weightGrams: 3,
      targetPressureBar: 23 / 3,
      targetFlowMlPerSecond: 3,
    })
  })
})
