export interface ShotMeasurement {
  substate: string
  elapsedSeconds: number
  weightGrams?: number | null
  mixTemperatureC?: number | null
  pressureBar?: number | null
  flowMlPerSecond?: number | null
}

export interface ShotMetrics {
  durationSeconds: number | null
  actualYield: { grams: number; source: 'scale' | 'manual' } | null
  averageTemperatureC: number | null
  peakPressureBar: number | null
  lastPressureBar: number | null
  lastFlowMlPerSecond: number | null
}

export function calculateShotMetrics(
  measurements: ShotMeasurement[],
  manualYieldGrams?: number | null,
): ShotMetrics {
  const extractionTimes = measurements
    .filter((measurement) => (measurement.substate === 'preinfusion' || measurement.substate === 'pouring')
      && Number.isFinite(measurement.elapsedSeconds))
    .map((measurement) => measurement.elapsedSeconds)
  const temperatures = measurements
    .filter((measurement) => measurement.substate === 'pouring'
      && typeof measurement.mixTemperatureC === 'number'
      && Number.isFinite(measurement.mixTemperatureC)
      && measurement.mixTemperatureC >= 0 && measurement.mixTemperatureC <= 110)
    .map((measurement) => measurement.mixTemperatureC as number)
  const pressures = measurements
    .filter((measurement) => measurement.substate === 'pouring'
      && typeof measurement.pressureBar === 'number'
      && Number.isFinite(measurement.pressureBar)
      && measurement.pressureBar >= -0.5 && measurement.pressureBar <= 16)
    .map((measurement) => measurement.pressureBar as number)
  const flows = measurements
    .filter((measurement) => measurement.substate === 'pouring'
      && typeof measurement.flowMlPerSecond === 'number'
      && Number.isFinite(measurement.flowMlPerSecond)
      && measurement.flowMlPerSecond >= 0 && measurement.flowMlPerSecond <= 16)
    .map((measurement) => measurement.flowMlPerSecond as number)
  return {
    averageTemperatureC: temperatures.length > 0
      ? temperatures.reduce((total, value) => total + value, 0) / temperatures.length
      : null,
    peakPressureBar: pressures.length > 0 ? Math.max(...pressures) : null,
    lastPressureBar: pressures.length > 0 ? pressures[pressures.length - 1] : null,
    lastFlowMlPerSecond: flows.length > 0 ? flows[flows.length - 1] : null,
    durationSeconds: extractionTimes.length > 0
      ? Math.max(...extractionTimes) - Math.min(...extractionTimes)
      : null,
    actualYield: (() => {
      for (let index = measurements.length - 1; index >= 0; index -= 1) {
        const weight = measurements[index].weightGrams
        if (typeof weight === 'number' && Number.isFinite(weight) && weight >= 0 && weight <= 2000) {
          return { grams: weight, source: 'scale' }
        }
      }
      if (typeof manualYieldGrams === 'number' && Number.isFinite(manualYieldGrams)
        && manualYieldGrams >= 0 && manualYieldGrams <= 2000) {
        return { grams: manualYieldGrams, source: 'manual' }
      }
      return null
    })(),
  }
}
