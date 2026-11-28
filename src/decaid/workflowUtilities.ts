export interface SteamWorkflowSettings {
  targetTemperature: number
  duration: number
  flow: number
  stopAtTemperature: number
}

export interface HotWaterWorkflowSettings {
  targetTemperature: number
  duration: number
  volume: number
  flow: number
}

export interface RinseWorkflowSettings {
  targetTemperature: number
  duration: number
  flow: number
}

export interface WorkflowUtilities {
  steamSettings: SteamWorkflowSettings
  hotWaterData: HotWaterWorkflowSettings
  rinseData: RinseWorkflowSettings
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function inRange(value: unknown, min: number, max: number, integer = false): value is number {
  return typeof value === 'number' && Number.isFinite(value)
    && value >= min && value <= max && (!integer || Number.isInteger(value))
}

export function parseWorkflowUtilities(value: unknown): WorkflowUtilities | null {
  if (!isRecord(value) || !isRecord(value.steamSettings)
    || !isRecord(value.hotWaterData) || !isRecord(value.rinseData)) return null
  const steam = value.steamSettings
  const hotWater = value.hotWaterData
  const rinse = value.rinseData
  if ((!inRange(steam.targetTemperature, 135, 170, true) && steam.targetTemperature !== 0)
    || !inRange(steam.duration, 0, 120, true)
    || !inRange(steam.flow, 0.4, 2.5)
    || !inRange(steam.stopAtTemperature, 0, 100)
    || !inRange(hotWater.targetTemperature, 50, 95, true)
    || !inRange(hotWater.duration, 0, 60, true)
    || !inRange(hotWater.volume, 0, 250, true)
    || !inRange(hotWater.flow, 1, 10)
    || !inRange(rinse.targetTemperature, 5, 95, true)
    || !inRange(rinse.duration, 0, 60, true)
    || !inRange(rinse.flow, 1, 8)) return null
  return {
    steamSettings: {
      targetTemperature: steam.targetTemperature,
      duration: steam.duration,
      flow: steam.flow,
      stopAtTemperature: steam.stopAtTemperature,
    },
    hotWaterData: {
      targetTemperature: hotWater.targetTemperature,
      duration: hotWater.duration,
      volume: hotWater.volume,
      flow: hotWater.flow,
    },
    rinseData: {
      targetTemperature: rinse.targetTemperature,
      duration: rinse.duration,
      flow: rinse.flow,
    },
  }
}
