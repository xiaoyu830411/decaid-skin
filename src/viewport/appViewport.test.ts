import { describe, expect, it } from 'vitest'
import { resolveAppViewport } from './appViewport'

describe('Android 可视视口', () => {
  it('以可视高度收缩应用，并保留合法的视觉偏移', () => {
    expect(resolveAppViewport({
      layoutHeight: 390,
      visualHeight: 300,
      visualOffsetTop: 40,
      scale: 1,
    })).toEqual({ height: 300, offsetY: 40 })
  })

  it('将视觉偏移限制在布局剩余空间内，避免整页被顶出', () => {
    expect(resolveAppViewport({
      layoutHeight: 390,
      visualHeight: 500,
      visualOffsetTop: 100,
      scale: 1,
    })).toEqual({ height: 390, offsetY: 0 })
  })

  it('双指缩放期间恢复布局视口，不误判为键盘弹出', () => {
    expect(resolveAppViewport({
      layoutHeight: 390,
      visualHeight: 300,
      visualOffsetTop: 40,
      scale: 1.2,
    })).toEqual({ height: 390, offsetY: 0 })
  })

  it.each([
    { layoutHeight: 0, visualHeight: 300, visualOffsetTop: 40, scale: 1 },
    { layoutHeight: 390, visualHeight: Number.NaN, visualOffsetTop: 40, scale: 1 },
    { layoutHeight: 390, visualHeight: 300, visualOffsetTop: -1, scale: 1 },
    { layoutHeight: 390, visualHeight: 300, visualOffsetTop: 40, scale: Number.POSITIVE_INFINITY },
  ])('拒绝非有限或越界的视口数据：%j', (input) => {
    expect(resolveAppViewport(input)).toBeNull()
  })
})
