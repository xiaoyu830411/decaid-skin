import { PROFILE_FIELD_LIMITS } from '../decaid/profile'
import type { ProfileStep } from '../decaid/profile'

export interface StepMarker {
  index: number
  startMs: number
  endMs: number
  pump: ProfileStep['pump']
  label: string | null
}

export interface PlanSeries {
  timeMs: readonly number[]
  pressure: readonly (number | null)[]
  flow: readonly (number | null)[]
  temperature: readonly (number | null)[]
  totalDurationMs: number
  stepMarkers: readonly StepMarker[]
}

function validNumber(value: unknown, limits: { min: number; max: number }): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= limits.min && value <= limits.max
}

/** Expand the nominal Profile without trying to predict exits, limiters or machine execution. */
export function buildPlanSeries(steps: readonly ProfileStep[] | null | undefined): PlanSeries | null {
  if (!steps || steps.length === 0) return null

  const timeMs: number[] = []
  const pressure: (number | null)[] = []
  const flow: (number | null)[] = []
  const temperature: (number | null)[] = []
  const stepMarkers: StepMarker[] = []

  let elapsedMs = 0
  let previousPump: ProfileStep['pump'] | null = null
  let previousTarget = 0
  let previousTemperature: number | null = null

  for (const [index, step] of steps.entries()) {
    if (!step || (step.pump !== 'pressure' && step.pump !== 'flow')) return null
    if (!validNumber(step.seconds, PROFILE_FIELD_LIMITS.seconds)
      || !validNumber(step.temperature, PROFILE_FIELD_LIMITS.temperature)) return null
    const target = step[step.pump]
    if (!validNumber(target, PROFILE_FIELD_LIMITS[step.pump])) return null

    const durationMs = step.seconds * 1000
    const smooth = step.transition === 'smooth'
    const startTarget = smooth
      ? previousPump === step.pump ? previousTarget : 0
      : target
    const startTemperature = smooth && previousTemperature !== null
      ? previousTemperature
      : step.temperature

    timeMs.push(elapsedMs, elapsedMs + durationMs)
    pressure.push(
      step.pump === 'pressure' ? startTarget : null,
      step.pump === 'pressure' ? target : null,
    )
    flow.push(
      step.pump === 'flow' ? startTarget : null,
      step.pump === 'flow' ? target : null,
    )
    temperature.push(startTemperature, step.temperature)
    stepMarkers.push(Object.freeze({
      index,
      startMs: elapsedMs,
      endMs: elapsedMs + durationMs,
      pump: step.pump,
      label: typeof step.name === 'string' ? step.name : null,
    }))

    elapsedMs += durationMs
    previousPump = step.pump
    previousTarget = target
    previousTemperature = step.temperature
  }

  return Object.freeze({
    timeMs: Object.freeze(timeMs),
    pressure: Object.freeze(pressure),
    flow: Object.freeze(flow),
    temperature: Object.freeze(temperature),
    totalDurationMs: elapsedMs,
    stepMarkers: Object.freeze(stepMarkers),
  })
}
