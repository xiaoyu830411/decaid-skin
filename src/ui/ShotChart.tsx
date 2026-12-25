import { useId, useMemo, useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { MachineStateSnapshot, ScaleSnapshot } from '../decaid/client'
import type { ProfileStep } from '../decaid/profile'
import { buildPlanDisplaySeries, buildPlanSeries } from '../profiles/plan'
import type { PlanSeries } from '../profiles/plan'
import type { ShotChartRange } from '../shots/chartRange'
import { coordinate, planPath } from './profileChart'

export type ShotChartFrame = Omit<MachineStateSnapshot, 'state'> & { state?: string; elapsedMs?: number }
export type ShotChartScaleFrame = ScaleSnapshot & { elapsedMs?: number }

interface ShotChartProps {
  steps: ProfileStep[]
  plan?: PlanSeries | null
  planTargetStyle?: 'dashed' | 'solid'
  frames: ShotChartFrame[]
  temperatureField?: 'mixTemperature' | 'groupTemperature'
  scaleFrames?: ShotChartScaleFrame[]
  startTimestamp?: string | null
  endTimestamp?: string | null
  timeRange?: ShotChartRange
  stageBoundaries?: Array<{ frame: number; startedAt: string }>
  interactive?: boolean
  selectedElapsed?: number | null
  onSelectTime?: (elapsed: number) => void
  ariaLabel?: string
  uniformScaling?: boolean
  viewBoxHeight?: number
  pressureTickStep?: number
}

const LEFT = 40
const RIGHT = 960
const TOP = 50
const MIN_TIME_TICK_SPACING = 100
const TIME_TICK_INTERVALS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]

export function isPlottedShotFrame(frame: ShotChartFrame): boolean {
  return (frame.substate === 'preinfusion' || frame.substate === 'pouring')
    && (Number.isFinite(frame.elapsedMs) || !!frame.timestamp && Number.isFinite(Date.parse(frame.timestamp)))
}

export function shotPressureMaximum(
  steps: ProfileStep[],
  frames: ShotChartFrame[],
  suppliedPlan?: PlanSeries | null,
): number {
  const plan = suppliedPlan === undefined ? buildPlanSeries(steps) : suppliedPlan
  const targetMaximum = plan?.pressure.reduce<number>((largest, value) => (
    value === null ? largest : Math.max(largest, value)
  ), 12) ?? 12
  return frames.filter(isPlottedShotFrame).reduce((largest, frame) => (
    [frame.pressure, frame.targetPressure].reduce<number>((maximum, value) => (
      typeof value === 'number' && Number.isFinite(value) ? Math.max(maximum, value) : maximum
    ), largest)
  ), targetMaximum)
}

function timeTickInterval(duration: number): number {
  const maximumIntervals = Math.floor((RIGHT - LEFT) / MIN_TIME_TICK_SPACING)
  const minimumInterval = duration / maximumIntervals
  return TIME_TICK_INTERVALS.find((interval) => interval >= minimumInterval)
    ?? Math.ceil(minimumInterval / 3600) * 3600
}

interface ChartPoint {
  x: number
  y: number
}

function smoothPath(points: ChartPoint[]): string {
  if (points.length === 0) return ''
  let path = `M${points[0].x} ${points[0].y}`
  if (points.length < 3) {
    return points.slice(1).reduce((result, point) => `${result} L${point.x} ${point.y}`, path)
  }

  const slopes = points.slice(0, -1).map((point, index) => {
    const width = points[index + 1].x - point.x
    return width > 0 ? (points[index + 1].y - point.y) / width : null
  })
  const tangents = points.map((_point, index) => {
    if (index === 0) return slopes[0] ?? 0
    if (index === points.length - 1) return slopes[slopes.length - 1] ?? 0
    const previous = slopes[index - 1]
    const next = slopes[index]
    if (previous === null || next === null || previous * next <= 0) return 0
    const previousWidth = points[index].x - points[index - 1].x
    const nextWidth = points[index + 1].x - points[index].x
    return 3 * (previousWidth + nextWidth) / (
      (2 * nextWidth + previousWidth) / previous
      + (nextWidth + 2 * previousWidth) / next
    )
  })

  points.slice(0, -1).forEach((point, index) => {
    const next = points[index + 1]
    const width = next.x - point.x
    if (width <= 0) {
      path += ` L${next.x} ${next.y}`
      return
    }
    const firstControl = {
      x: coordinate(point.x + width / 3),
      y: coordinate(point.y + tangents[index] * width / 3),
    }
    const secondControl = {
      x: coordinate(next.x - width / 3),
      y: coordinate(next.y - tangents[index + 1] * width / 3),
    }
    path += ` C${firstControl.x} ${firstControl.y} ${secondControl.x} ${secondControl.y} ${next.x} ${next.y}`
  })
  return path
}

function straightPath(points: ChartPoint[]): string {
  return points.reduce((path, point, index) => (
    `${path}${index === 0 ? 'M' : ' L'}${point.x} ${point.y}`
  ), '')
}

function segmentedPath(points: Array<ChartPoint | null>, smooth: boolean): string {
  const segments: ChartPoint[][] = []
  let current: ChartPoint[] = []
  points.forEach((point) => {
    if (point === null) {
      if (current.length > 0) segments.push(current)
      current = []
    } else {
      current.push(point)
    }
  })
  if (current.length > 0) segments.push(current)
  return segments.map((segment) => smooth ? smoothPath(segment) : straightPath(segment)).join(' ')
}

export function ShotChart({
  steps,
  plan: suppliedPlan,
  planTargetStyle = 'dashed',
  frames,
  temperatureField = 'mixTemperature',
  scaleFrames = [],
  startTimestamp,
  endTimestamp,
  timeRange = 'actual',
  stageBoundaries = [],
  interactive = false,
  selectedElapsed,
  onSelectTime,
  ariaLabel,
  uniformScaling = false,
  viewBoxHeight = 360,
  pressureTickStep,
}: ShotChartProps) {
  const { t } = useTranslation()
  const plotClipId = useId()
  const draggingPointer = useRef<number | null>(null)
  const plotted = frames.filter(isPlottedShotFrame)
  const plan = suppliedPlan === undefined ? buildPlanSeries(steps) : suppliedPlan
  const displayPlan = useMemo(() => buildPlanDisplaySeries(plan), [plan])
  const planTargetOpacity = planTargetStyle === 'solid' ? '1' : '.32'
  const planTargetDash = planTargetStyle === 'solid' ? undefined : '10 6'
  const firstFrameStart = plotted.length > 0 ? Date.parse(plotted[0].timestamp ?? '') : Number.NaN
  const authoritativeStart = startTimestamp ? Date.parse(startTimestamp) : Number.NaN
  const start = Number.isFinite(firstFrameStart) ? firstFrameStart : authoritativeStart
  const points = plotted.map((frame) => ({
    frame,
    elapsed: Number.isFinite(frame.elapsedMs)
      ? (frame.elapsedMs as number) / 1000
      : (Date.parse(frame.timestamp as string) - start) / 1000,
  }))
  const profileSeconds = (plan?.totalDurationMs ?? 0) / 1000
  const parsedEnd = endTimestamp ? Date.parse(endTimestamp) : Number.NaN
  const endSecond = Number.isFinite(start) && Number.isFinite(parsedEnd)
    ? Math.max(0, (parsedEnd - start) / 1000)
    : Number.NaN
  const scaleElapsed = (frame: ShotChartScaleFrame): number => {
    if (Number.isFinite(frame.elapsedMs)) return (frame.elapsedMs as number) / 1000
    const timestamp = Date.parse(frame.timestamp)
    return Number.isFinite(start) && Number.isFinite(timestamp) ? (timestamp - start) / 1000 : Number.NaN
  }
  const scaleLastSecond = scaleFrames.reduce((latest, frame) => {
    const elapsed = scaleElapsed(frame)
    return Number.isFinite(elapsed) ? Math.max(latest, elapsed) : latest
  }, Number.NEGATIVE_INFINITY)
  const actualLastSecond = Math.max(
    ...points.map((point) => point.elapsed),
    Number.isFinite(endSecond) ? endSecond : Number.NEGATIVE_INFINITY,
    scaleLastSecond,
    1,
  )
  const lastSecond = timeRange === 'fullPlan'
    ? Math.max(profileSeconds, actualLastSecond)
    : actualLastSecond
  const tickInterval = timeTickInterval(lastSecond)
  const totalSeconds = Math.max(tickInterval, lastSecond)

  const commonMaximum = (
    base: number,
    stepKey: 'pressure' | 'flow' | 'temperature',
    frameKey: 'pressure' | 'flow' | 'mixTemperature' | 'groupTemperature',
    machineTargetKey?: 'targetPressure' | 'targetFlow',
  ) => {
    const targetMaximum = plan?.[stepKey].reduce<number>((largest, value) => (
      value === null ? largest : Math.max(largest, value)
    ), base) ?? base
    return points.reduce<number>((largest, point) => {
      const value = point.frame[frameKey]
      const target = machineTargetKey ? point.frame[machineTargetKey] : null
      return [value, target].reduce<number>((maximum, candidate) => (
        typeof candidate === 'number' && Number.isFinite(candidate)
          ? Math.max(maximum, candidate)
          : maximum
      ), largest)
    }, targetMaximum)
  }
  const measuredPressureMaximum = shotPressureMaximum(steps, frames, plan)
  const pressureMaximum = pressureTickStep
    ? Math.ceil(measuredPressureMaximum / pressureTickStep) * pressureTickStep
    : measuredPressureMaximum
  const flowMaximum = commonMaximum(5, 'flow', 'flow', 'targetFlow')
  const temperatureMaximum = commonMaximum(110, 'temperature', temperatureField)
  const bottom = viewBoxHeight - 30

  const xCoordinate = (elapsed: number) => coordinate(LEFT + Math.min(Math.max(elapsed, 0), totalSeconds) / totalSeconds * (RIGHT - LEFT))
  const yCoordinate = (value: number, maximum: number) => coordinate(bottom - value / maximum * (bottom - TOP))

  function actualPath(key: 'pressure' | 'flow' | 'mixTemperature' | 'groupTemperature', maximum: number): string {
    return segmentedPath(points.map((point) => {
      const value = point.frame[key]
      return typeof value === 'number' && Number.isFinite(value)
        ? { x: xCoordinate(point.elapsed), y: yCoordinate(value, maximum) }
        : null
    }), true)
  }

  function machineTargetPath(key: 'targetPressure' | 'targetFlow', maximum: number): string {
    return segmentedPath(points.map((point) => {
      const value = point.frame[key]
      return typeof value === 'number' && Number.isFinite(value)
        ? { x: xCoordinate(point.elapsed), y: yCoordinate(value, maximum) }
        : null
    }), false)
  }

  const outputPath = segmentedPath(scaleFrames.map((frame) => {
    const elapsed = scaleElapsed(frame)
    return typeof frame.weightFlow === 'number' && Number.isFinite(frame.weightFlow) && Number.isFinite(elapsed)
      ? { x: xCoordinate(elapsed), y: yCoordinate(Math.max(0, frame.weightFlow), 10) }
      : null
  }), true)
  const pressureTicks = pressureTickStep
    ? Array.from({ length: Math.round(pressureMaximum / pressureTickStep) + 1 }, (_, index) => coordinate(pressureMaximum - index * pressureTickStep))
    : [1, .75, .5, .25, 0].map((ratio) => coordinate(pressureMaximum * ratio))
  const timeTicks = Array.from({ length: Math.floor(totalSeconds / tickInterval) + 1 }, (_, index) => index * tickInterval)
  const latestPoint = points.length > 0 ? points[points.length - 1] : undefined
  const targetOptions = { left: LEFT, right: RIGHT, top: TOP, bottom, totalSeconds }
  const selectedTime = selectedElapsed ?? latestPoint?.elapsed ?? 0
  const selectTime = (elapsed: number) => {
    onSelectTime?.(Math.min(totalSeconds, Math.max(0, elapsed)))
  }
  const selectClientX = (clientX: number, element: SVGSVGElement) => {
    const bounds = element.getBoundingClientRect()
    if (bounds.width <= 0) return
    const viewX = (clientX - bounds.left) / bounds.width * 1000
    const clampedX = Math.min(RIGHT, Math.max(LEFT, viewX))
    selectTime((clampedX - LEFT) / (RIGHT - LEFT) * totalSeconds)
  }
  const handleTimeKey = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      selectTime(selectedTime + (event.key === 'ArrowRight' ? 1 : -1))
    } else if (event.key === 'Home') {
      selectTime(0)
    } else if (event.key === 'End') {
      selectTime(totalSeconds)
    } else {
      return
    }
    event.preventDefault()
  }

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return
    draggingPointer.current = event.pointerId
    event.currentTarget.setPointerCapture?.(event.pointerId)
    selectClientX(event.clientX, event.currentTarget)
    event.currentTarget.focus({ preventScroll: true })
    event.preventDefault()
  }
  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (draggingPointer.current !== event.pointerId) return
    selectClientX(event.clientX, event.currentTarget)
    event.preventDefault()
  }
  const finishPointerDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (draggingPointer.current !== event.pointerId) return
    draggingPointer.current = null
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <svg
      className="extraction-chart-svg"
      viewBox={`0 0 1000 ${viewBoxHeight}`}
      fill="none"
      role={interactive ? 'slider' : 'img'}
      aria-label={ariaLabel ?? t(interactive ? 'extraction.historyChart' : 'extraction.liveChart')}
      aria-valuemin={interactive ? 0 : undefined}
      aria-valuemax={interactive ? totalSeconds : undefined}
      aria-valuenow={interactive ? selectedTime : undefined}
      aria-valuetext={interactive ? t('extraction.historyTime', { value: `${Math.round(selectedTime)}s` }) : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={interactive ? (event) => {
        selectClientX(event.clientX, event.currentTarget)
        event.currentTarget.focus()
      } : undefined}
      onPointerDown={interactive ? handlePointerDown : undefined}
      onPointerMove={interactive ? handlePointerMove : undefined}
      onPointerUp={interactive ? finishPointerDrag : undefined}
      onPointerCancel={interactive ? finishPointerDrag : undefined}
      onLostPointerCapture={interactive ? finishPointerDrag : undefined}
      onKeyDown={interactive ? handleTimeKey : undefined}
      preserveAspectRatio={uniformScaling ? 'xMidYMid meet' : 'none'}
    >
      <defs>
        <clipPath id={plotClipId} clipPathUnits="userSpaceOnUse">
          <rect x={LEFT} y="34" width={RIGHT - LEFT} height={bottom - 34} />
        </clipPath>
      </defs>
      {pressureTicks.map((tick) => {
        const y = yCoordinate(tick, pressureMaximum)
        return <g key={tick}>
          <line className="pressure-grid" x1={LEFT} y1={y} x2={RIGHT} y2={y} stroke="rgba(29,29,29,.12)" vectorEffect="non-scaling-stroke" />
          <text className="pressure-tick-label" x="22" y={y + 4} textAnchor="end" fill="rgba(29,29,29,.6)" fontSize="12">{tick}</text>
        </g>
      })}
      {timeTicks.map((tick) => {
        const x = xCoordinate(tick)
        return <g key={tick}>
          <line className="time-grid" x1={x} y1="40" x2={x} y2={bottom} stroke="rgba(29,29,29,.045)" vectorEffect="non-scaling-stroke" />
          <text className="time-tick-label" x={x} y={viewBoxHeight - 6} textAnchor="middle" fill="rgba(29,29,29,.58)" fontSize="12">{tick}s</text>
        </g>
      })}
      {stageBoundaries.filter((boundary) => boundary.frame > 0 && Number.isFinite(Date.parse(boundary.startedAt)) && Number.isFinite(start)).map((boundary) => {
        const elapsed = (Date.parse(boundary.startedAt) - start) / 1000
        const x = xCoordinate(elapsed)
        return <line
          className="stage-boundary"
          data-frame={boundary.frame}
          key={boundary.frame}
          x1={x}
          y1="34"
          x2={x}
          y2={bottom}
          stroke="var(--drink-accent)"
          strokeOpacity=".52"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      })}
      <g clipPath={`url(#${plotClipId})`}>
        <path className="target-temperature-path" d={planPath(displayPlan, 'temperature', temperatureMaximum, targetOptions)} stroke="var(--chart-temperature)" strokeOpacity={planTargetOpacity} strokeWidth="1.4" strokeDasharray={planTargetDash} vectorEffect="non-scaling-stroke" />
        <path className="target-flow-path" d={planPath(displayPlan, 'flow', flowMaximum, targetOptions)} stroke="var(--chart-flow)" strokeOpacity={planTargetOpacity} strokeWidth="1.4" strokeDasharray={planTargetDash} vectorEffect="non-scaling-stroke" />
        <path className="target-pressure-path" d={planPath(displayPlan, 'pressure', pressureMaximum, targetOptions)} stroke="var(--chart-pressure)" strokeOpacity={planTargetOpacity} strokeWidth="1.6" strokeDasharray={planTargetDash} vectorEffect="non-scaling-stroke" />
        <path className="machine-target-flow-path" d={machineTargetPath('targetFlow', flowMaximum)} stroke="var(--chart-flow)" strokeOpacity=".75" strokeWidth="1.4" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
        <path className="machine-target-pressure-path" d={machineTargetPath('targetPressure', pressureMaximum)} stroke="var(--chart-pressure)" strokeOpacity=".75" strokeWidth="1.6" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
        <path className="live-temperature-path" d={actualPath(temperatureField, temperatureMaximum)} stroke="var(--chart-temperature)" strokeOpacity="1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <path className="live-flow-path" d={actualPath('flow', flowMaximum)} stroke="var(--chart-flow)" strokeOpacity="1" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <path className="live-output-path" d={outputPath} stroke="var(--chart-output)" strokeOpacity="1" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <path className="live-pressure-path" d={actualPath('pressure', pressureMaximum)} stroke="var(--chart-pressure)" strokeOpacity="1" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </g>
      {latestPoint && <line className="live-time-cursor" x1={xCoordinate(latestPoint.elapsed)} y1="34" x2={xCoordinate(latestPoint.elapsed)} y2={bottom} stroke="rgba(29,29,29,.28)" strokeWidth="1" strokeDasharray="3 7" vectorEffect="non-scaling-stroke" />}
      {interactive && typeof selectedElapsed === 'number' && <>
        <line className="history-time-cursor" x1={xCoordinate(selectedElapsed)} y1="42" x2={xCoordinate(selectedElapsed)} y2={bottom} stroke="var(--drink-accent)" strokeOpacity=".35" strokeWidth="1" strokeDasharray="2 5" vectorEffect="non-scaling-stroke" />
        <circle className="history-time-handle" cx={xCoordinate(selectedElapsed)} cy="32" r="7" fill="var(--page-bg)" stroke="var(--drink-accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        <circle className="history-time-handle-center" cx={xCoordinate(selectedElapsed)} cy="32" r="2" fill="var(--drink-accent)" />
      </>}
    </svg>
  )
}
