import { describe, expect, it } from 'vitest'
import { advanceShotClock } from './clock'

const t0 = '2026-11-14T08:00:00.000Z'
const t1 = '2026-11-14T08:00:01.000Z'

describe('advanceShotClock', () => {
  it('uses the first host timestamp as zero and advances by host deltas', () => {
    const first = advanceShotClock(null, t0, 500)
    const second = advanceShotClock(first, t1, 900)
    expect(first).toMatchObject({ elapsedMs: 0, originTimestampMs: Date.parse(t0), usesHostTime: true })
    expect(second.elapsedMs).toBe(1000)
  })

  it('uses a local monotonic clock for the whole shot when the first timestamp is missing', () => {
    const first = advanceShotClock(null, undefined, 500)
    const second = advanceShotClock(first, t1, 900)
    const third = advanceShotClock(second, undefined, 1200)
    expect(first).toMatchObject({ elapsedMs: 0, originTimestampMs: null, usesHostTime: false })
    expect(second.elapsedMs).toBe(400)
    expect(third.elapsedMs).toBe(700)
  })

  it('anchors a missing later timestamp to the previous elapsed value without mixing wall clocks', () => {
    const first = advanceShotClock(null, t0, 500)
    const second = advanceShotClock(first, t1, 900)
    const missing = advanceShotClock(second, undefined, 1200)
    const resumed = advanceShotClock(missing, '2026-11-14T08:00:02.000Z', 1600)
    expect(missing.elapsedMs).toBe(1300)
    expect(resumed.elapsedMs).toBe(2000)
  })

  it('never moves time backwards for duplicate or decreasing timestamps', () => {
    const first = advanceShotClock(null, t1, 500)
    const duplicate = advanceShotClock(first, t1, 700)
    const backwards = advanceShotClock(duplicate, t0, 900)
    expect(duplicate.elapsedMs).toBe(0)
    expect(backwards.elapsedMs).toBe(0)
  })

  it('ignores backwards local time and keeps local fallback monotonic', () => {
    const first = advanceShotClock(null, undefined, 500)
    const backwards = advanceShotClock(first, undefined, 400)
    const later = advanceShotClock(backwards, undefined, 650)
    expect(backwards.elapsedMs).toBe(0)
    expect(later.elapsedMs).toBe(150)
  })
})
