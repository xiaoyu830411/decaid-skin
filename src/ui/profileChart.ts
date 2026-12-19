import type { ProfileData, ProfileStep } from '../decaid/profile'
import { buildPlanSeries } from '../profiles/plan'
import type { PlanSeries } from '../profiles/plan'

export function coordinate(value: number): number {
  return Number(value.toFixed(2))
}

export function planPath(
  plan: PlanSeries | null,
  key: 'pressure' | 'flow' | 'temperature',
  maximum: number,
  geometry: { totalSeconds?: number; left?: number; right?: number; top?: number; bottom?: number } = {},
): string {
  if (!plan) return ''
  const scaleMaximum = plan[key].reduce<number>((largest, value) => (
    value === null ? largest : Math.max(largest, value)
  ), maximum)
  const totalSeconds = geometry.totalSeconds ?? plan.totalDurationMs / 1000
  const left = geometry.left ?? 0
  const right = geometry.right ?? 720
  const top = geometry.top ?? 24
  const bottom = geometry.bottom ?? 244
  let path = ''
  let move = true

  plan.timeMs.forEach((timeMs, index) => {
    const value = plan[key][index]
    if (value === null || !Number.isFinite(value)) {
      move = true
      return
    }
    const x = totalSeconds > 0 ? left + timeMs / 1000 / totalSeconds * (right - left) : left
    const y = coordinate(bottom - value / scaleMaximum * (bottom - top))
    path += `${path ? ' ' : ''}${move ? 'M' : 'L'}${coordinate(x)} ${y}`
    move = false
  })
  return path
}

export function targetPath(
  steps: ProfileStep[],
  key: 'pressure' | 'flow' | 'temperature',
  maximum: number,
  geometry: { totalSeconds?: number; left?: number; right?: number; top?: number; bottom?: number } = {},
): string {
  return planPath(buildPlanSeries(steps), key, maximum, geometry)
}

export function profileDuration(profile: ProfileData): string {
  const seconds = profile.steps.reduce((total, step) => total + step.seconds, 0)
  return String(coordinate(seconds))
}
