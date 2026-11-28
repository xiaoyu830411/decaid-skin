import type { MachineStateSnapshot, ScaleSnapshot } from '../decaid/client'
import type { ShotStage } from './replay'

export interface StageReportMeasurement {
  machine: Omit<MachineStateSnapshot, 'state'> & { state?: string }
  scale: ScaleSnapshot | null
}

export interface StageReportSample {
  elapsedSeconds: number | null
  temperatureC: number | null
  pressureBar: number | null
  flowMlPerSecond: number | null
  weightGrams: number | null
  targetPressureBar: number | null
  targetFlowMlPerSecond: number | null
}

export interface StageReportData {
  start: StageReportSample | null
  average: StageReportSample | null
  end: StageReportSample | null
  durationSeconds: number | null
}

function finite(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function sample(measurement: StageReportMeasurement, origin: number): StageReportSample {
  const timestamp = Date.parse(measurement.machine.timestamp ?? '')
  return {
    elapsedSeconds: Number.isFinite(origin) && Number.isFinite(timestamp) ? (timestamp - origin) / 1000 : null,
    temperatureC: finite(measurement.machine.mixTemperature),
    pressureBar: finite(measurement.machine.pressure),
    flowMlPerSecond: finite(measurement.machine.flow),
    weightGrams: finite(measurement.scale?.weight),
    targetPressureBar: finite(measurement.machine.targetPressure),
    targetFlowMlPerSecond: finite(measurement.machine.targetFlow),
  }
}

function averageSample(samples: StageReportSample[]): StageReportSample {
  const average = (read: (sample: StageReportSample) => number | null): number | null => {
    let total = 0
    let count = 0
    for (const sample of samples) {
      const value = read(sample)
      if (value === null) continue
      total += value
      count += 1
    }
    return count === 0 ? null : finite(total / count)
  }
  return {
    elapsedSeconds: null,
    temperatureC: average((sample) => sample.temperatureC),
    pressureBar: average((sample) => sample.pressureBar),
    flowMlPerSecond: average((sample) => sample.flowMlPerSecond),
    weightGrams: average((sample) => sample.weightGrams),
    targetPressureBar: average((sample) => sample.targetPressureBar),
    targetFlowMlPerSecond: average((sample) => sample.targetFlowMlPerSecond),
  }
}

// Streamline's per-phase summary compares the first and last real samples in
// each profileFrame, including the final pump-stopped frame and scale weight.
export function calculateStageReport(
  measurements: StageReportMeasurement[],
  stage: ShotStage,
  shotStartedAt: string | null,
): StageReportData {
  const startedAt = Date.parse(stage.startedAt)
  const parsedEnd = Date.parse(stage.endedAt ?? '')
  const endedAt = Number.isFinite(parsedEnd) ? parsedEnd : Number.POSITIVE_INFINITY
  const origin = Date.parse(shotStartedAt ?? stage.startedAt)
  if (!Number.isFinite(startedAt)) return { start: null, average: null, end: null, durationSeconds: null }

  const samples = measurements
    .filter((measurement) => {
      const timestamp = Date.parse(measurement.machine.timestamp ?? '')
      return measurement.machine.profileFrame === stage.frame
        && measurement.machine.substate !== 'preparingForShot'
        && Number.isFinite(timestamp)
        && timestamp >= startedAt
        && timestamp <= endedAt
    })
    .sort((left, right) => Date.parse(left.machine.timestamp ?? '') - Date.parse(right.machine.timestamp ?? ''))
  if (samples.length === 0) return { start: null, average: null, end: null, durationSeconds: null }

  const parsedSamples = samples.map((measurement) => sample(measurement, origin))
  const start = parsedSamples[0]
  const end = parsedSamples[parsedSamples.length - 1]
  return {
    start,
    average: averageSample(parsedSamples),
    end,
    durationSeconds: start.elapsedSeconds !== null && end.elapsedSeconds !== null
      ? Math.round(end.elapsedSeconds) - Math.round(start.elapsedSeconds)
      : null,
  }
}
