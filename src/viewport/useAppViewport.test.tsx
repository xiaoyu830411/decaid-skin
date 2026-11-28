import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useAppViewport } from './useAppViewport'

const originalVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport')

function installVisualViewport() {
  const viewport = Object.assign(new EventTarget(), {
    height: 300,
    offsetTop: 40,
    scale: 1,
  })
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(390)
  return viewport
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  if (originalVisualViewport) Object.defineProperty(window, 'visualViewport', originalVisualViewport)
  else Reflect.deleteProperty(window, 'visualViewport')
  document.documentElement.classList.remove('app-viewport-active')
  document.documentElement.style.removeProperty('--app-vh')
  document.documentElement.style.removeProperty('--app-vv-offset-y')
})

describe('App 可视视口生命周期', () => {
  it('挂载时发布可视高度与偏移，卸载时恢复自然布局', () => {
    installVisualViewport()
    const { unmount } = renderHook(() => useAppViewport())

    expect(document.documentElement.classList.contains('app-viewport-active')).toBe(true)
    expect(document.documentElement.style.getPropertyValue('--app-vh')).toBe('300px')
    expect(document.documentElement.style.getPropertyValue('--app-vv-offset-y')).toBe('40px')

    unmount()
    expect(document.documentElement.classList.contains('app-viewport-active')).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--app-vh')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--app-vv-offset-y')).toBe('')
  })

  it('跟随 resize 与 scroll 事件恢复关闭状态，并支持键盘再次弹出', () => {
    const viewport = installVisualViewport()
    renderHook(() => useAppViewport())

    act(() => {
      viewport.height = 390
      viewport.offsetTop = 0
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(document.documentElement.classList.contains('app-viewport-active')).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--app-vh')).toBe('')

    act(() => {
      viewport.height = 280
      viewport.offsetTop = 20
      viewport.dispatchEvent(new Event('scroll'))
    })
    expect(document.documentElement.classList.contains('app-viewport-active')).toBe(true)
    expect(document.documentElement.style.getPropertyValue('--app-vh')).toBe('280px')
    expect(document.documentElement.style.getPropertyValue('--app-vv-offset-y')).toBe('20px')
  })

  it('非法几何保留最后有效状态，并跟随 window resize 更新布局高度', () => {
    const viewport = installVisualViewport()
    renderHook(() => useAppViewport())

    act(() => {
      viewport.height = Number.NaN
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(document.documentElement.style.getPropertyValue('--app-vh')).toBe('300px')
    expect(document.documentElement.style.getPropertyValue('--app-vv-offset-y')).toBe('40px')

    act(() => {
      vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(500)
      viewport.height = 420
      viewport.offsetTop = 10
      window.dispatchEvent(new Event('resize'))
    })
    expect(document.documentElement.style.getPropertyValue('--app-vh')).toBe('420px')
    expect(document.documentElement.style.getPropertyValue('--app-vv-offset-y')).toBe('10px')
  })

  it('输入框聚焦后在下一帧滚动到可视区域内，不使用平滑动画', () => {
    installVisualViewport()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0)
      return 1
    })
    const input = document.createElement('input')
    const scrollIntoView = vi.fn()
    Object.defineProperty(input, 'scrollIntoView', { value: scrollIntoView })
    document.body.append(input)
    renderHook(() => useAppViewport())

    act(() => input.focus())

    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
    input.remove()
  })

  it('键盘改变可视几何时再次确认当前输入框未被遮挡', () => {
    const viewport = installVisualViewport()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0)
      return 1
    })
    const input = document.createElement('textarea')
    const scrollIntoView = vi.fn()
    Object.defineProperty(input, 'scrollIntoView', { value: scrollIntoView })
    document.body.append(input)
    renderHook(() => useAppViewport())
    act(() => input.focus())
    scrollIntoView.mockClear()

    act(() => {
      viewport.height = 250
      viewport.offsetTop = 20
      viewport.dispatchEvent(new Event('resize'))
    })

    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
    input.remove()
  })

  it('键盘收起恢复布局时不再二次滚动当前输入框', () => {
    const viewport = installVisualViewport()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0)
      return 1
    })
    const input = document.createElement('input')
    const scrollIntoView = vi.fn()
    Object.defineProperty(input, 'scrollIntoView', { value: scrollIntoView })
    document.body.append(input)
    renderHook(() => useAppViewport())
    act(() => input.focus())
    scrollIntoView.mockClear()

    act(() => {
      viewport.height = 390
      viewport.offsetTop = 0
      viewport.dispatchEvent(new Event('resize'))
    })

    expect(scrollIntoView).not.toHaveBeenCalled()
    input.remove()
  })
})
