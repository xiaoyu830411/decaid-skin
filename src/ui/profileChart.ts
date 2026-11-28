import type { ProfileData, ProfileStep } from '../decaid/profile'

export function coordinate(value: number): number {
  return Number(value.toFixed(2))
}

export function targetPath(
  steps: ProfileStep[],
  key: 'pressure' | 'flow' | 'temperature',
  maximum: number,
  geometry: { totalSeconds?: number; left?: number; right?: number; top?: number; bottom?: number } = {},
): string {
  const scaleMaximum = steps.reduce((largest, step) => {
    const value = step[key]
    return typeof value === 'number' ? Math.max(largest, value) : largest
  }, maximum)
  const profileSeconds = steps.reduce((total, step) => total + step.seconds, 0)
  const totalSeconds = geometry.totalSeconds ?? profileSeconds
  const left = geometry.left ?? 0
  const right = geometry.right ?? 720
  const top = geometry.top ?? 24
  const bottom = geometry.bottom ?? 244
  let elapsed = 0
  let previousEnd: number | null = null
  let path = ''
  steps.forEach((step, index) => {
    const start = totalSeconds > 0 ? left + elapsed / totalSeconds * (right - left) : left + index / steps.length * (right - left)
    elapsed += step.seconds
    const end = totalSeconds > 0 ? left + elapsed / totalSeconds * (right - left) : left + (index + 1) / steps.length * (right - left)
    const value = step[key]
    if (typeof value !== 'number') return
    const y = coordinate(bottom - value / scaleMaximum * (bottom - top))
    if (previousEnd === null || previousEnd !== start) {
      path += `${path ? ' ' : ''}M${coordinate(start)} ${y}`
    }
    path += ` L${coordinate(end)} ${y}`
    previousEnd = end
  })
  return path
}

export function profileDuration(profile: ProfileData): string {
  const seconds = profile.steps.reduce((total, step) => total + step.seconds, 0)
  return String(coordinate(seconds))
}
