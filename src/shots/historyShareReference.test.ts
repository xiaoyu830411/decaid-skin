import { describe, expect, it } from 'vitest'
import { buildHistoryShareReference, isHistoryShareReferenceExpired, parseHistoryShareReference } from './historyShareReference'

describe('萃取历史分享引用', () => {
  it('只保存 Shot 定位、样本可用性和十分钟有效期，不保存任何分享文件内容', () => {
    const reference = buildHistoryShareReference({
      token: '0123456789abcdef0123456789abcdef',
      shotId: 'shot-2026-11-27-001',
      hasMeasurements: true,
      now: 1_800_000_000_000,
    })

    expect(reference).toEqual({
      schemaVersion: 1,
      token: '0123456789abcdef0123456789abcdef',
      shotId: 'shot-2026-11-27-001',
      createdAt: 1_800_000_000_000,
      expiresAt: 1_800_000_600_000,
      hasMeasurements: true,
      chartRange: 'actual',
    })
    expect(JSON.stringify(reference)).not.toContain('measurements')
    expect(JSON.stringify(reference)).not.toContain('profile')
  })

  it('小引用保存主页背景色，兼容旧引用并拒绝非法颜色', () => {
    const reference = buildHistoryShareReference({
      token: '0123456789abcdef0123456789abcdef',
      shotId: 'shot-color',
      hasMeasurements: true,
      now: 1_800_000_000_000,
      pageBackground: '#E2EADb',
    })
    expect(reference.pageBackground).toBe('#E2EADb')
    expect(parseHistoryShareReference(reference, reference.token)).toEqual(reference)

    const legacy: Record<string, unknown> = { ...reference }
    delete legacy.pageBackground
    expect(parseHistoryShareReference(legacy, reference.token)).toEqual(legacy)
    for (const pageBackground of [null, false, '#fff', 'url(javascript:alert(1))', '#GG0000']) {
      expect(parseHistoryShareReference({ ...reference, pageBackground }, reference.token)).toBeNull()
    }
  })

  it('小引用保存 PNG 范围，旧引用缺省为实际范围并拒绝非法枚举', () => {
    const reference = buildHistoryShareReference({
      token: '0123456789abcdef0123456789abcdef',
      shotId: 'shot-range',
      hasMeasurements: true,
      now: 1_800_000_000_000,
      chartRange: 'fullPlan',
    })
    expect(reference.chartRange).toBe('fullPlan')
    expect(parseHistoryShareReference(reference, reference.token)).toEqual(reference)

    const legacy: Record<string, unknown> = { ...reference }
    delete legacy.chartRange
    expect(parseHistoryShareReference(legacy, reference.token)?.chartRange).toBe('actual')
    for (const chartRange of [null, 'plan', 1, true]) {
      expect(parseHistoryShareReference({ ...reference, chartRange }, reference.token)).toBeNull()
    }
  })

  it('严格校验 KV 读回结构、token 和字段边界，并拒绝夹带文件内容', () => {
    const reference = buildHistoryShareReference({
      token: '0123456789abcdef0123456789abcdef',
      shotId: 'shot-2026-11-27-001',
      hasMeasurements: false,
      now: 1_800_000_000_000,
    })

    expect(parseHistoryShareReference(reference, reference.token)).toEqual(reference)
    expect(parseHistoryShareReference(reference, 'ffffffffffffffffffffffffffffffff')).toBeNull()
    expect(parseHistoryShareReference({ ...reference, payload: '{}' }, reference.token)).toBeNull()
    expect(parseHistoryShareReference({ ...reference, shotId: '' }, reference.token)).toBeNull()
    expect(parseHistoryShareReference({ ...reference, hasMeasurements: 'yes' }, reference.token)).toBeNull()
    expect(parseHistoryShareReference({ ...reference, expiresAt: reference.createdAt + 600_001 }, reference.token)).toBeNull()
  })

  it('到期时刻起拒绝继续读取，到期前仍可使用', () => {
    const reference = buildHistoryShareReference({
      token: '0123456789abcdef0123456789abcdef',
      shotId: 'shot-2026-11-27-001',
      hasMeasurements: true,
      now: 1_800_000_000_000,
    })

    expect(isHistoryShareReferenceExpired(reference, reference.expiresAt - 1)).toBe(false)
    expect(isHistoryShareReferenceExpired(reference, reference.expiresAt)).toBe(true)
  })
})
