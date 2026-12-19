import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ShotDetail } from '../decaid/shots'
import { createLogger } from '../logging/logger'
import { reconstructShotReplay } from './replay'
import { ShotChart, shotPressureMaximum } from '../ui/ShotChart'
import { resolveHistoryChartLayout } from '../ui/historyChartLayout'
import type { ShotChartRange } from './chartRange'

const log = createLogger('info')
const SVG_NS = 'http://www.w3.org/2000/svg'
const EXPORT_WIDTH = 2000
const CHART_VIEWBOX_HEIGHT = 460
const HEADER_HEIGHT = 100
export const MAX_HISTORY_PNG_BYTES = 8 * 1024 * 1024

export interface HistoryChartExportMetadata {
  title: string
  startedAtLabel: string
  legend: Array<{ label: string; color: string; dash?: string; opacity?: number }>
  chartRange?: ShotChartRange
}

export interface HistoryChartExportSvg {
  svg: string
  width: number
  height: number
}

export interface HistoryChartPng extends HistoryChartExportSvg {
  blob: Blob
  bytes: number
}

const CHART_STYLE = [
  '--chart-flow: #258fb8',
  '--chart-pressure: #c86b7c',
  '--chart-temperature: #8e7b6d',
  '--chart-output: #219878',
  '--drink-accent: #2f5943',
  '--page-bg: #fbfaf7',
].join('; ')

/** 从当前 Shot 重新绘制独立图表，不读取或复制平板视口 DOM。 */
export function buildHistoryChartExportSvg(
  detail: ShotDetail,
  metadata: HistoryChartExportMetadata,
): HistoryChartExportSvg {
  const replay = reconstructShotReplay(detail)
  const startedAt = replay.startedAt ?? detail.timestamp
  const frames = detail.measurements.map((measurement) => measurement.machine)
  const scaleFrames = detail.measurements.flatMap((measurement) => measurement.scale ? [measurement.scale] : [])
  const pressureMaximum = shotPressureMaximum(detail.profile.steps, frames)
  const layout = resolveHistoryChartLayout({ width: EXPORT_WIDTH, height: 920, pressureMaximum })
  const markup = renderToStaticMarkup(createElement(ShotChart, {
    steps: detail.profile.steps,
    frames,
    temperatureField: 'groupTemperature',
    scaleFrames,
    startTimestamp: startedAt,
    endTimestamp: replay.stoppedAt ?? detail.timestamp,
    timeRange: metadata.chartRange ?? 'actual',
    stageBoundaries: replay.stages,
    interactive: false,
    uniformScaling: true,
    viewBoxHeight: CHART_VIEWBOX_HEIGHT,
    pressureTickStep: layout.pressureTickStep,
  }))
  // React SSR does not emit xmlns. Parse as HTML so the nested chart and all
  // descendants are real SVG elements when serialized into the standalone image.
  const sourceDocument = new DOMParser().parseFromString(markup, 'text/html')
  const source = sourceDocument.querySelector('svg')
  if (!source || source.namespaceURI !== SVG_NS) throw new Error('invalidChart')
  const hasSamples = [
    '.live-temperature-path', '.live-flow-path', '.live-output-path', '.live-pressure-path',
  ].some((selector) => (source.querySelector(selector)?.getAttribute('d')?.trim().length ?? 0) > 0)
  if (!hasSamples) throw new Error('noSamples')

  const outer = document.createElementNS(SVG_NS, 'svg')
  const height = CHART_VIEWBOX_HEIGHT + HEADER_HEIGHT
  outer.setAttribute('viewBox', `0 0 1000 ${height}`)
  outer.setAttribute('width', String(EXPORT_WIDTH))
  outer.setAttribute('height', String(EXPORT_WIDTH * height / 1000))
  outer.setAttribute('style', CHART_STYLE)
  const background = document.createElementNS(SVG_NS, 'rect')
  background.setAttribute('width', '1000')
  background.setAttribute('height', String(height))
  background.setAttribute('fill', 'var(--page-bg)')
  outer.append(background)

  const text = (value: string, x: number, y: number, size: number, weight = '400') => {
    const element = document.createElementNS(SVG_NS, 'text')
    element.setAttribute('x', String(x))
    element.setAttribute('y', String(y))
    element.setAttribute('font-size', String(size))
    element.setAttribute('font-weight', weight)
    element.setAttribute('font-family', 'sans-serif')
    element.setAttribute('fill', '#292725')
    element.textContent = value
    outer.append(element)
  }
  text(metadata.title, 40, 35, 22, '600')
  text(metadata.startedAtLabel, 40, 61, 13)
  metadata.legend.forEach((item, index) => {
    const x = 40 + index * (920 / Math.max(1, metadata.legend.length))
    const swatch = document.createElementNS(SVG_NS, 'line')
    swatch.setAttribute('x1', String(x))
    swatch.setAttribute('x2', String(x + 24))
    swatch.setAttribute('y1', '84')
    swatch.setAttribute('y2', '84')
    swatch.setAttribute('stroke', item.color)
    swatch.setAttribute('stroke-width', '3')
    if (item.dash) swatch.setAttribute('stroke-dasharray', item.dash)
    if (item.opacity !== undefined) swatch.setAttribute('stroke-opacity', String(item.opacity))
    outer.append(swatch)
    text(item.label, x + 32, 89, 12)
  })

  source.querySelectorAll([
    '.live-time-cursor', '.history-time-cursor', '.history-time-handle', '.history-time-handle-center',
  ].join(',')).forEach((element) => element.remove())
  source.removeAttribute('tabindex')
  source.setAttribute('role', 'img')
  source.setAttribute('x', '0')
  source.setAttribute('y', String(HEADER_HEIGHT))
  source.setAttribute('width', '1000')
  source.setAttribute('height', String(CHART_VIEWBOX_HEIGHT))
  outer.append(document.importNode(source, true))
  log.debug('standalone history chart SVG built', {
    shotId: detail.id,
    sampleCount: detail.measurements.length,
    viewBoxHeight: CHART_VIEWBOX_HEIGHT,
  })
  return { svg: new XMLSerializer().serializeToString(outer), width: EXPORT_WIDTH, height: EXPORT_WIDTH * height / 1000 }
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('pngReadFailed'))
    reader.onerror = () => reject(reader.error ?? new Error('pngReadFailed'))
    reader.readAsDataURL(blob)
  })
}

/** Rasterizes the current Shot into a PNG Blob for a one-off browser download. */
export async function exportHistoryChartPng(
  detail: ShotDetail,
  metadata: HistoryChartExportMetadata,
): Promise<HistoryChartPng> {
  const exported = buildHistoryChartExportSvg(detail, metadata)
  try {
    const image = new Image()
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('svgRasterizeFailed'))
    })
    image.src = await readDataUrl(new Blob([exported.svg], { type: 'image/svg+xml;charset=utf-8' }))
    await loaded
    const canvas = document.createElement('canvas')
    canvas.width = exported.width
    canvas.height = exported.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvasUnavailable')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value && value.type === 'image/png'
        ? resolve(value)
        : reject(new Error('pngEncodeFailed')), 'image/png')
    })
    if (blob.size === 0) throw new Error('emptyPng')
    if (blob.size > MAX_HISTORY_PNG_BYTES) throw new Error('tooLarge')
    log.info('standalone history chart PNG exported', {
      shotId: detail.id,
      bytes: blob.size,
      width: exported.width,
      height: exported.height,
    })
    return { ...exported, blob, bytes: blob.size }
  } catch (error) {
    log.warn('standalone history chart PNG export failed', { shotId: detail.id, error: String(error) })
    throw error
  }
}
