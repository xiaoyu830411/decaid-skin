import { useEffect, useState, type AnimationEvent, type ComponentProps } from 'react'
import type { ShotChartRange } from '../shots/chartRange'
import { ChartRangeArrow } from './ChartControls'
import { ShotChart } from './ShotChart'

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const ANIMATION_FALLBACK_MS = 320

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return window.matchMedia(REDUCED_MOTION_QUERY).matches
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readReducedMotion)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(REDUCED_MOTION_QUERY)
    const update = () => setReduced(query.matches)
    update()
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update)
      return () => query.removeEventListener('change', update)
    }
    query.addListener(update)
    return () => query.removeListener(update)
  }, [])
  return reduced
}

type ShotChartProps = ComponentProps<typeof ShotChart>

interface ShotChartRangeViewProps extends Omit<ShotChartProps, 'timeRange' | 'interactive'> {
  timeRange: ShotChartRange
  onRangeChange(value: ShotChartRange): void
  canShowFullPlan: boolean
  canShowActual: boolean
  allowRangeSwitch: boolean
  resetKey: string
  interactive?: boolean
}

interface RangeTransition {
  from: ShotChartRange
  to: ShotChartRange
  resetKey: string
}

// 两层各自使用真实时间映射；动画只移动整图 DOM，不插值伪造曲线几何。
export function ShotChartRangeView({
  timeRange,
  onRangeChange,
  canShowFullPlan,
  canShowActual,
  allowRangeSwitch,
  resetKey,
  interactive = false,
  ...chartProps
}: ShotChartRangeViewProps) {
  const reducedMotion = useReducedMotion()
  const [transition, setTransition] = useState<RangeTransition | null>(null)
  const activeTransition = allowRangeSwitch && transition !== null
    && transition.resetKey === resetKey && transition.to === timeRange
    ? transition
    : null

  useEffect(() => {
    setTransition((current) => current !== null && (
      !allowRangeSwitch || current.resetKey !== resetKey || current.to !== timeRange || reducedMotion
    ) ? null : current)
  }, [allowRangeSwitch, reducedMotion, resetKey, timeRange])

  useEffect(() => {
    if (activeTransition === null) return
    const pending = activeTransition
    const timeout = window.setTimeout(() => {
      setTransition((current) => current === pending ? null : current)
    }, ANIMATION_FALLBACK_MS)
    return () => window.clearTimeout(timeout)
  }, [activeTransition])

  const requestRange = (target: ShotChartRange) => {
    if (activeTransition !== null || target === timeRange) return
    if (reducedMotion) {
      onRangeChange(target)
      return
    }
    setTransition({ from: timeRange, to: target, resetKey })
    onRangeChange(target)
  }

  const chart = (range: ShotChartRange) => (
    <ShotChart
      {...chartProps}
      timeRange={range}
      interactive={interactive && activeTransition === null}
    />
  )
  const layer = (
    range: ShotChartRange,
    hidden: boolean,
    animation: 'entering' | 'exiting' | null = null,
    pending: RangeTransition | null = null,
  ) => {
    const finish = (event: AnimationEvent<HTMLDivElement>) => {
      if (pending === null || event.target !== event.currentTarget) return
      const expectedName = animation === 'entering' ? 'chart-range-full-enter' : 'chart-range-full-exit'
      if (event.animationName !== expectedName) return
      setTransition((current) => current === pending ? null : current)
    }
    return (
      <div
        key={range}
        className={`chart-range-layer chart-range-layer-${range === 'fullPlan' ? 'full-plan' : 'actual'}${animation ? ` is-${animation}` : ''}`}
        aria-hidden={hidden || undefined}
        {...(hidden ? { inert: '' } : {})}
        onAnimationEnd={animation ? finish : undefined}
      >{chart(range)}</div>
    )
  }

  return (
    <>
      <div className={`chart-range-viewport${activeTransition ? ' is-animating' : ''}`}>
        {activeTransition?.to === 'fullPlan' ? <>
          {layer('actual', true)}
          {layer('fullPlan', false, 'entering', activeTransition)}
        </> : activeTransition?.to === 'actual' ? <>
          {layer('fullPlan', true, 'exiting', activeTransition)}
          {layer('actual', false)}
        </> : layer(timeRange, false)}
      </div>
      {allowRangeSwitch && <ChartRangeArrow
        value={timeRange}
        onChange={requestRange}
        canShowFullPlan={canShowFullPlan}
        canShowActual={canShowActual}
        busy={activeTransition !== null}
      />}
    </>
  )
}
