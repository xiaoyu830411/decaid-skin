import { useEffect } from 'react'
import { createLogger } from '../logging/logger'
import { resolveAppViewport } from './appViewport'

const log = createLogger('debug')

export function useAppViewport(): void {
  useEffect(() => {
    const root = document.documentElement
    const viewport = window.visualViewport
    const restore = () => {
      root.classList.remove('app-viewport-active')
      root.style.removeProperty('--app-vh')
      root.style.removeProperty('--app-vv-offset-y')
    }

    if (!viewport) {
      log.debug('visual viewport unavailable; use natural CSS viewport units')
      return
    }

    let active = false
    const update = () => {
      const input = {
        layoutHeight: root.clientHeight,
        visualHeight: viewport.height,
        visualOffsetTop: viewport.offsetTop,
        scale: viewport.scale,
      }
      const geometry = resolveAppViewport(input)
      if (!geometry) {
        log.warn('invalid visual viewport geometry; preserve last valid state', input)
        return
      }

      const nextActive = Math.abs(geometry.height - input.layoutHeight) > 0.5 || geometry.offsetY > 0.5
      if (nextActive) {
        root.style.setProperty('--app-vh', `${geometry.height}px`)
        root.style.setProperty('--app-vv-offset-y', `${geometry.offsetY}px`)
        root.classList.add('app-viewport-active')
      } else {
        restore()
      }
      if (nextActive !== active) {
        log.info(nextActive ? 'app visual viewport activated' : 'app visual viewport restored', {
          ...input,
          ...geometry,
        })
        active = nextActive
      }
      if (nextActive) onFocusIn()
    }

    let focusFrame: number | null = null
    const revealFocusedEditable = () => {
      focusFrame = null
      const target = document.activeElement
      if (!(target instanceof HTMLInputElement)
        && !(target instanceof HTMLTextAreaElement)
        && !(target instanceof HTMLElement && target.isContentEditable)) return
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
      log.debug('revealed focused editable in app viewport', { tagName: target.tagName })
    }
    const onFocusIn = () => {
      if (focusFrame !== null) window.cancelAnimationFrame(focusFrame)
      focusFrame = window.requestAnimationFrame(revealFocusedEditable)
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      document.removeEventListener('focusin', onFocusIn)
      if (focusFrame !== null) window.cancelAnimationFrame(focusFrame)
      restore()
      log.debug('app visual viewport listener disposed')
    }
  }, [])
}
