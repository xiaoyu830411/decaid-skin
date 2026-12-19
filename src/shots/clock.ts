export interface ShotClockState {
  elapsedMs: number
  originTimestampMs: number | null
  lastMonotonicMs: number
  usesHostTime: boolean
}

/**
 * Keep one clock mode for a shot. If a host timestamp disappears mid-shot,
 * advance from the last elapsed value by a monotonic local delta instead of
 * comparing browser and host wall clocks directly.
 */
export function advanceShotClock(
  previous: ShotClockState | null,
  timestamp: string | undefined,
  monotonicMs: number,
): ShotClockState {
  const hostTimestampMs = timestamp ? Date.parse(timestamp) : Number.NaN
  const hasHostTimestamp = Number.isFinite(hostTimestampMs)
  const now = Number.isFinite(monotonicMs) ? monotonicMs : 0

  if (previous === null) {
    return {
      elapsedMs: 0,
      originTimestampMs: hasHostTimestamp ? hostTimestampMs : null,
      lastMonotonicMs: now,
      usesHostTime: hasHostTimestamp,
    }
  }

  const localDelta = Math.max(0, now - previous.lastMonotonicMs)
  const candidate = previous.usesHostTime && hasHostTimestamp && previous.originTimestampMs !== null
    ? hostTimestampMs - previous.originTimestampMs
    : previous.elapsedMs + localDelta

  return {
    ...previous,
    elapsedMs: Math.max(previous.elapsedMs, candidate),
    lastMonotonicMs: Math.max(previous.lastMonotonicMs, now),
  }
}
