import type { ShotDetail } from '../decaid/client'

export interface ShotStage {
  frame: number
  startedAt: string
  endedAt: string | null
  endReason: string | null
}

export interface ShotReplayTiming {
  startedAt: string | null
  stoppedAt: string | null
  stages: ShotStage[]
}

function isPouring(detail: ShotDetail['measurements'][number]): boolean {
  return detail.machine.substate === 'preinfusion' || detail.machine.substate === 'pouring'
}

// A persisted Shot has frame transitions and a final stop reason, not the live
// decision-event stream. Intermediate reasons are therefore inferred from data.
export function reconstructShotReplay(detail: ShotDetail): ShotReplayTiming {
  const plotted = detail.measurements
    .filter(isPouring)
    .sort((a, b) => Date.parse(a.machine.timestamp) - Date.parse(b.machine.timestamp))
  const stages: ShotStage[] = []
  plotted.forEach((measurement) => {
    const machine = measurement.machine
    const current = stages[stages.length - 1]
    if (current && machine.profileFrame <= current.frame) return
    if (current) {
      current.endedAt = machine.timestamp
      current.endReason = 'profileAdvance'
    }
    stages.push({
      frame: machine.profileFrame,
      startedAt: machine.timestamp,
      endedAt: null,
      endReason: null,
    })
  })
  const last = plotted[plotted.length - 1]
  if (!last) return { startedAt: null, stoppedAt: null, stages }
  const lastTimestamp = Date.parse(last.machine.timestamp)
  const stoppedAt = detail.measurements.find((measurement) => (
    !isPouring(measurement) && Date.parse(measurement.machine.timestamp) >= lastTimestamp
  ))?.machine.timestamp ?? last.machine.timestamp
  const finalStage = stages[stages.length - 1]
  finalStage.endedAt = stoppedAt
  finalStage.endReason = detail.stopReason
  return { startedAt: plotted[0].machine.timestamp, stoppedAt, stages }
}
