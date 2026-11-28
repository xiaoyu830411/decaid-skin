import { describe, expect, it } from 'vitest'
import { utilityActivityElapsedSeconds, utilityScaleWeight } from './utilityActivity'

describe('机器功能运行数据边界', () => {
  it('使用机器快照时间计算运行时长，缺失或倒退时不伪造时间', () => {
    expect(utilityActivityElapsedSeconds(
      '2026-11-14T08:00:00.000Z',
      '2026-11-14T08:00:02.500Z',
    )).toBe(2.5)
    expect(utilityActivityElapsedSeconds(undefined, '2026-11-14T08:00:02.500Z')).toBeNull()
    expect(utilityActivityElapsedSeconds('2026-11-14T08:00:00.000Z', undefined)).toBeNull()
    expect(utilityActivityElapsedSeconds(
      '2026-11-14T08:00:03.000Z',
      '2026-11-14T08:00:02.000Z',
    )).toBe(0)
  })

  it('热水只使用不晚于机器帧且两秒内的真实秤重', () => {
    const scale = { timestamp: '2026-11-14T08:00:00.500Z', weight: 12.34, weightFlow: 4.9 }
    expect(utilityScaleWeight('2026-11-14T08:00:02.000Z', scale)).toBe(12.34)
    expect(utilityScaleWeight('2026-11-14T08:00:02.500Z', scale)).toBeNull()
    expect(utilityScaleWeight('2026-11-14T08:00:00.400Z', scale)).toBeNull()
    expect(utilityScaleWeight(undefined, scale)).toBeNull()
    expect(utilityScaleWeight('2026-11-14T08:00:02.000Z', null)).toBeNull()
  })
})
