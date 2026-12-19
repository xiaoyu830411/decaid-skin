import { describe, expect, it } from 'vitest'
import type { ProfileStep } from '../decaid/profile'
import { buildPlanSeries } from './plan'

function step(overrides: Partial<ProfileStep> = {}): ProfileStep {
  return {
    name: 'Stage',
    pump: 'pressure',
    transition: 'fast',
    sensor: 'coffee',
    temperature: 93,
    seconds: 10,
    volume: 0,
    weight: null,
    pressure: 9,
    ...overrides,
  }
}

describe('buildPlanSeries', () => {
  it('returns no plan for missing or empty steps', () => {
    expect(buildPlanSeries(null)).toBeNull()
    expect(buildPlanSeries(undefined)).toBeNull()
    expect(buildPlanSeries([])).toBeNull()
  })

  it('expands one pressure step into start and end points with step metadata', () => {
    const plan = buildPlanSeries([step({ name: 'Bloom', seconds: 12, pressure: 6 })])
    expect(plan).toEqual({
      timeMs: [0, 12000],
      pressure: [6, 6],
      flow: [null, null],
      temperature: [93, 93],
      totalDurationMs: 12000,
      stepMarkers: [{ index: 0, startMs: 0, endMs: 12000, pump: 'pressure', label: 'Bloom' }],
    })
  })

  it('uses the flow channel and leaves pressure disconnected for a flow step', () => {
    const plan = buildPlanSeries([step({ pump: 'flow', pressure: undefined, flow: 4 })])
    expect(plan?.pressure).toEqual([null, null])
    expect(plan?.flow).toEqual([4, 4])
  })

  it('draws a fast transition as a step instead of a ramp', () => {
    const plan = buildPlanSeries([
      step({ seconds: 5, pressure: 9 }),
      step({ seconds: 10, pressure: 4, transition: 'fast' }),
    ])
    expect(plan?.timeMs).toEqual([0, 5000, 5000, 15000])
    expect(plan?.pressure).toEqual([9, 9, 4, 4])
  })

  it('ramps from the previous target for a same-pump smooth transition', () => {
    const plan = buildPlanSeries([
      step({ seconds: 5, pressure: 9, temperature: 90 }),
      step({ seconds: 10, pressure: 6, temperature: 94, transition: 'smooth' }),
    ])
    expect(plan?.pressure).toEqual([9, 9, 9, 6])
    expect(plan?.temperature).toEqual([90, 90, 90, 94])
  })

  it('starts a first smooth pressure or flow step from zero', () => {
    const pressure = buildPlanSeries([step({ transition: 'smooth', pressure: 8 })])
    const flow = buildPlanSeries([step({ pump: 'flow', transition: 'smooth', pressure: undefined, flow: 3 })])
    expect(pressure?.pressure).toEqual([0, 8])
    expect(flow?.flow).toEqual([0, 3])
  })

  it('starts from zero after every pump-mode switch and disconnects inactive channels', () => {
    const plan = buildPlanSeries([
      step({ seconds: 5, pressure: 8 }),
      step({ pump: 'flow', seconds: 10, transition: 'smooth', pressure: undefined, flow: 4 }),
      step({ seconds: 5, transition: 'smooth', pressure: 6 }),
    ])
    expect(plan?.pressure).toEqual([8, 8, null, null, 0, 6])
    expect(plan?.flow).toEqual([null, null, 0, 4, null, null])
    expect(plan?.totalDurationMs).toBe(20000)
  })

  it('does not ramp temperature from zero on the first or fast steps', () => {
    const plan = buildPlanSeries([
      step({ transition: 'smooth', temperature: 92 }),
      step({ transition: 'fast', temperature: 95 }),
    ])
    expect(plan?.temperature).toEqual([92, 92, 95, 95])
  })

  it('keeps duplicate timestamps for zero-second steps', () => {
    const plan = buildPlanSeries([
      step({ seconds: 0, pressure: 3 }),
      step({ seconds: 5, pressure: 7 }),
    ])
    expect(plan?.timeMs).toEqual([0, 0, 0, 5000])
    expect(plan?.pressure).toEqual([3, 3, 7, 7])
    expect(plan?.stepMarkers[0]).toMatchObject({ startMs: 0, endMs: 0 })
  })

  it.each([
    ['NaN seconds', step({ seconds: Number.NaN })],
    ['negative seconds', step({ seconds: -1 })],
    ['out-of-range seconds', step({ seconds: 128 })],
    ['missing active target', step({ pressure: undefined })],
    ['NaN active target', step({ pressure: Number.NaN })],
    ['out-of-range active target', step({ pressure: 13 })],
    ['NaN temperature', step({ temperature: Number.NaN })],
    ['out-of-range temperature', step({ temperature: 106 })],
    ['unknown pump', step({ pump: 'unknown' } as unknown as Partial<ProfileStep>)],
  ])('returns no plan for %s instead of drawing a zero target', (_label, invalidStep) => {
    expect(buildPlanSeries([invalidStep])).toBeNull()
  })

  it('ignores an inactive sibling channel and treats an unknown transition as fast', () => {
    const plan = buildPlanSeries([
      step({ seconds: 5, pressure: 7, flow: Number.NaN, transition: 'unexpected' } as unknown as ProfileStep),
    ])
    expect(plan?.pressure).toEqual([7, 7])
    expect(plan?.flow).toEqual([null, null])
  })

  it('does not let exit, weight, volume or limiter change the nominal geometry', () => {
    const plain = step({ seconds: 8, pressure: 8 })
    const conditional = step({
      seconds: 8,
      pressure: 8,
      weight: 36,
      volume: 60,
      exit: { type: 'pressure', condition: 'over', value: 4 },
      limiter: { value: 5, range: 0.6 },
    })
    expect(buildPlanSeries([conditional])).toEqual(buildPlanSeries([plain]))
  })

  it('accumulates all step markers and returns immutable plan data', () => {
    const plan = buildPlanSeries([
      step({ name: 'One', seconds: 2 }),
      step({ name: 'Two', seconds: 3, pump: 'flow', pressure: undefined, flow: 2 }),
    ])
    expect(plan?.stepMarkers).toEqual([
      { index: 0, startMs: 0, endMs: 2000, pump: 'pressure', label: 'One' },
      { index: 1, startMs: 2000, endMs: 5000, pump: 'flow', label: 'Two' },
    ])
    expect(plan?.totalDurationMs).toBe(5000)
    expect(Object.isFrozen(plan)).toBe(true)
    expect(Object.isFrozen(plan?.timeMs)).toBe(true)
    expect(Object.isFrozen(plan?.stepMarkers)).toBe(true)
    expect(Object.isFrozen(plan?.stepMarkers[0])).toBe(true)
  })
})
