import type { MachineStateSnapshot, ScaleSnapshot } from '../decaid/client'
import type { ProfileStep } from '../decaid/profile'

export type StageAnalysisFrame = Omit<MachineStateSnapshot, 'state'> & { state?: string }

export interface StageTimingEvidence {
  frame: number
  startedAt: string
  endedAt: string | null
  endReason: string | null
}

export type StageEvidence =
  | { kind: 'time'; target: number; actual: number }
  | { kind: 'weight'; target: number; actual: number }
  | { kind: 'volume'; target: number; actual: number }
  | { kind: 'exit'; exit: NonNullable<ProfileStep['exit']>; actual: number }

const SAMPLE_FRESHNESS_MS = 2000

export function analyzeStageAdvance(
  stage: StageTimingEvidence,
  step: ProfileStep | undefined,
  frames: StageAnalysisFrame[],
  scaleFrames: ScaleSnapshot[],
): StageEvidence[] {
  if (!step || !['profileAdvance', 'snapshotAdvance'].includes(stage.endReason ?? '') || !stage.endedAt) return []
  const startedAt = Date.parse(stage.startedAt)
  const endedAt = Date.parse(stage.endedAt)
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt)) return []

  const evidence: StageEvidence[] = []
  const elapsed = (endedAt - startedAt) / 1000
  if (step.seconds > 0 && Math.abs(elapsed - step.seconds) <= 1) {
    evidence.push({ kind: 'time', target: step.seconds, actual: elapsed })
  }

  const latestScale = scaleFrames.filter((frame) => {
    const timestamp = Date.parse(frame.timestamp)
    return Number.isFinite(timestamp)
      && timestamp >= startedAt
      && timestamp <= endedAt
      && endedAt - timestamp <= SAMPLE_FRESHNESS_MS
  }).reduce<ScaleSnapshot | undefined>((_latest, frame) => frame, undefined)
  if (step.weight !== null && step.weight !== undefined && step.weight > 0
    && latestScale && Number.isFinite(latestScale.weight)
    && latestScale.weight >= step.weight
    && latestScale.weight - step.weight <= Math.max(2, step.weight * 0.2)) {
    evidence.push({ kind: 'weight', target: step.weight, actual: latestScale.weight })
  }

  const stageFrames = frames.filter((frame) => {
    const timestamp = Date.parse(frame.timestamp ?? '')
    return Number.isFinite(timestamp)
      && timestamp >= startedAt
      && timestamp <= endedAt
      && (typeof frame.profileFrame !== 'number' || frame.profileFrame === stage.frame)
  })
  let integratedVolume = 0
  let previousFlow: { timestamp: number; value: number } | null = null
  stageFrames.forEach((frame) => {
    const timestamp = Date.parse(frame.timestamp ?? '')
    if (typeof frame.flow !== 'number' || !Number.isFinite(frame.flow)) {
      previousFlow = null
      return
    }
    if (previousFlow && timestamp > previousFlow.timestamp) {
      integratedVolume += (previousFlow.value + frame.flow) / 2 * (timestamp - previousFlow.timestamp) / 1000
    }
    previousFlow = { timestamp, value: frame.flow }
  })
  if (step.volume > 0 && integratedVolume > 0
    && Math.abs(integratedVolume - step.volume) <= Math.max(1, step.volume * 0.1)) {
    evidence.push({ kind: 'volume', target: step.volume, actual: integratedVolume })
  }

  const latest = stageFrames.reduce<StageAnalysisFrame | undefined>((latest, frame) => {
    const timestamp = Date.parse(frame.timestamp ?? '')
    return endedAt - timestamp <= SAMPLE_FRESHNESS_MS ? frame : latest
  }, undefined)
  if (!step.exit || !latest) return evidence
  const actual = step.exit.type === 'pressure' ? latest.pressure : latest.flow
  if (typeof actual !== 'number' || !Number.isFinite(actual)) return evidence
  const matches = step.exit.condition === 'over'
    ? actual >= step.exit.value
    : actual <= step.exit.value
  if (matches) evidence.push({ kind: 'exit', exit: step.exit, actual })
  return evidence
}
