import type { ScaleSnapshot } from '../decaid/client'

function timestampMs(timestamp: string | undefined): number | null {
  if (timestamp === undefined) return null
  const parsed = Date.parse(timestamp)
  return Number.isFinite(parsed) ? parsed : null
}

export function utilityActivityElapsedSeconds(
  startedAt: string | undefined,
  currentTimestamp: string | undefined,
): number | null {
  const start = timestampMs(startedAt)
  const current = timestampMs(currentTimestamp)
  if (start === null || current === null) return null
  return Math.max(0, (current - start) / 1000)
}

export function utilityScaleWeight(
  machineTimestamp: string | undefined,
  scale: ScaleSnapshot | null,
): number | null {
  if (scale === null) return null
  const machine = timestampMs(machineTimestamp)
  const scaleTime = timestampMs(scale.timestamp)
  if (machine === null || scaleTime === null || scaleTime > machine || machine - scaleTime >= 2000) return null
  return scale.weight
}
