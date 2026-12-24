import { describe, expect, it } from 'vitest'
import type { ProfileStep } from '../decaid/profile'
import { buildPlanDisplaySeries, buildPlanSeries } from './plan'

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
      stepMarkers: [{ index: 0, startMs: 0, endMs: 12000, pump: 'pressure', transition: 'fast', label: 'Bloom' }],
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
      { index: 0, startMs: 0, endMs: 2000, pump: 'pressure', transition: 'fast', label: 'One' },
      { index: 1, startMs: 2000, endMs: 5000, pump: 'flow', transition: 'fast', label: 'Two' },
    ])
    expect(plan?.totalDurationMs).toBe(5000)
    expect(Object.isFrozen(plan)).toBe(true)
    expect(Object.isFrozen(plan?.timeMs)).toBe(true)
    expect(Object.isFrozen(plan?.stepMarkers)).toBe(true)
    expect(Object.isFrozen(plan?.stepMarkers[0])).toBe(true)
  })
})

describe('buildPlanDisplaySeries', () => {
  it('保留首步活动几何和单泵空通道，派生结果不可变且不修改原始计划', () => {
    const plan = buildPlanSeries([step({ seconds: 5, pressure: 8 })])
    const display = buildPlanDisplaySeries(plan)

    expect(display).not.toBe(plan)
    expect(display?.pressure).toEqual([8, 8])
    expect(display?.flow).toEqual([null, null])
    expect(display?.temperature).toBe(plan?.temperature)
    expect(display?.stepMarkers).toBe(plan?.stepMarkers)
    expect(plan?.pressure).toEqual([8, 8])
    expect(plan?.flow).toEqual([null, null])
    expect(Object.isFrozen(display)).toBe(true)
    expect(Object.isFrozen(display?.pressure)).toBe(true)
    expect(Object.isFrozen(display?.flow)).toBe(true)
  })

  it('流量到 0 bar 压力持续 7 秒再回流量时保留原始 null，并以展示零轴连接', () => {
    const plan = buildPlanSeries([
      step({ pump: 'flow', seconds: 5, pressure: undefined, flow: 4 }),
      step({ pump: 'pressure', seconds: 7, pressure: 0 }),
      step({ pump: 'flow', seconds: 5, pressure: undefined, flow: 2 }),
    ])
    const display = buildPlanDisplaySeries(plan)

    expect(plan?.pressure).toEqual([null, null, 0, 0, null, null])
    expect(plan?.flow).toEqual([4, 4, null, null, 2, 2])
    expect(display?.timeMs).toEqual([0, 5000, 5000, 12000, 12000, 17000])
    expect(display?.pressure).toEqual([null, 0, 0, 0, 0, 0])
    expect(display?.flow).toEqual([4, 4, 0, 0, 2, 2])
  })

  it('fast 双向换泵在边界同时完成旧通道归零和新通道阶跃', () => {
    const display = buildPlanDisplaySeries(buildPlanSeries([
      step({ seconds: 5, pressure: 8 }),
      step({ pump: 'flow', seconds: 10, pressure: undefined, flow: 4 }),
      step({ seconds: 5, pressure: 6 }),
    ]))

    expect(display?.pressure).toEqual([8, 8, 0, 0, 6, 6])
    expect(display?.flow).toEqual([null, 0, 4, 4, 0, 0])
  })

  it('smooth 双向换泵让旧通道斜坡归零、新通道从零斜坡到目标', () => {
    const display = buildPlanDisplaySeries(buildPlanSeries([
      step({ seconds: 5, pressure: 8 }),
      step({ pump: 'flow', seconds: 10, transition: 'smooth', pressure: undefined, flow: 4 }),
      step({ seconds: 5, transition: 'smooth', pressure: 6 }),
    ]))

    expect(display?.pressure).toEqual([8, 8, 8, 0, 0, 6])
    expect(display?.flow).toEqual([null, null, 0, 4, 4, 0])
  })

  it('无计划返回 null，同泵及温度几何保持原样', () => {
    const plan = buildPlanSeries([
      step({ seconds: 5, pressure: 8 }),
      step({ seconds: 5, pressure: 6, transition: 'smooth', limiter: { value: 4, range: 0.6 } }),
    ])
    const display = buildPlanDisplaySeries(plan)

    expect(buildPlanDisplaySeries(null)).toBeNull()
    expect(display?.pressure).toEqual(plan?.pressure)
    expect(display?.flow).toEqual(plan?.flow)
    expect(display?.temperature).toBe(plan?.temperature)
  })
})
