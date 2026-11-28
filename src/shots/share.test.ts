import { describe, expect, it } from 'vitest'
import { buildHistoryShareFileStem, serializeShotShare } from './share'
import type { ProfileData } from '../decaid/profile'

const profile: ProfileData = {
  version: '2',
  title: '历史曲线',
  author: 'Decent',
  notes: '',
  beverage_type: 'espresso',
  steps: [{
    name: 'Extraction', pump: 'flow', transition: 'smooth', sensor: 'coffee',
    temperature: 93, seconds: 30, volume: 100, weight: 0, flow: 2,
  }],
  tank_temperature: 0,
  target_weight: 36,
  target_volume: 0,
  target_volume_count_start: 0,
}

function shotSource() {
  return {
    id: 'shot-share',
    timestamp: '2026-11-26T08:09:10.000+08:00',
    createdAt: '2026-11-26T00:09:11.000Z',
    workflow: {
      id: 'workflow-share',
      name: '完整工作流',
      profile,
      context: { targetDoseWeight: 18, targetYield: 36 },
      futureExtension: { enabled: true, values: [1, 2, 3] },
    },
    measurements: [],
    annotations: { espressoNotes: '保留注释', actualYield: 35.5 },
    stopReason: 'targetWeight',
  }
}

describe('萃取历史分享文件', () => {
  it('完整保留原生 ShotRecord 中详情窄模型未使用的字段', () => {
    const source = shotSource()

    const result = serializeShotShare(source)

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected a valid share')
    expect(JSON.parse(result.text)).toEqual(source)
    expect(JSON.parse(result.text).workflow).not.toEqual({ profile })
  })

  it('拒绝会被 JSON 静默改写、丢弃或无法序列化的扩展数据', () => {
    const nanSource = shotSource()
    const undefinedSource = shotSource()
    const cyclicSource = shotSource()
    const cyclicWorkflow: Record<string, unknown> = { ...cyclicSource.workflow }
    const cyclic = { ...cyclicSource, workflow: cyclicWorkflow }
    cyclicWorkflow.futureExtension = cyclic

    const candidates = [
      { ...nanSource, workflow: { ...nanSource.workflow, futureExtension: Number.NaN } },
      { ...undefinedSource, workflow: { ...undefinedSource.workflow, futureExtension: undefined } },
      cyclic,
    ]

    for (const candidate of candidates) {
      expect(serializeShotShare(candidate)).toEqual({ ok: false, reason: 'invalid' })
    }
  })

  it('按 UTF-8 字节计数，超过 32 MiB 时明确拒绝而不截断', () => {
    const valid = serializeShotShare(shotSource())
    expect(valid.ok).toBe(true)
    if (!valid.ok) throw new Error('expected a valid share')
    expect(valid.bytes).toBe(new TextEncoder().encode(valid.text).byteLength)

    const source = shotSource()
    const oversized = {
      ...source,
      annotations: { espressoNotes: '雪'.repeat(12 * 1024 * 1024) },
    }
    expect(serializeShotShare(oversized)).toEqual({ ok: false, reason: 'tooLarge' })
  })

  it('用实际萃取开始时间和安全标题生成三个文件共用的名称主干', () => {
    expect(buildHistoryShareFileStem('  美式:/雪?  ', '2026-11-26T08:09:10'))
      .toBe('美式雪-20261126-080910')
    expect(buildHistoryShareFileStem('', '2026-11-26T08:09:10')).toBe('shot-20261126-080910')
    expect(buildHistoryShareFileStem('坏时间', 'not-a-time')).toBeNull()

    const long = buildHistoryShareFileStem('长'.repeat(200), '2026-11-26T08:09:10')
    expect(long).toHaveLength(136)
    expect(`${long}.profile.json`).toHaveLength(149)
  })
})
