export interface HistoryChartLayoutInput {
  width: number
  height: number
  pressureMaximum: number
}

export interface HistoryChartLayout {
  viewBoxHeight: number
  pressureTickStep: number
  minStageHeight: number
}

const FALLBACK_LAYOUT: HistoryChartLayout = {
  viewBoxHeight: 460,
  pressureTickStep: 1.5,
  minStageHeight: 0,
}

// Matches ShotChart geometry: 50 viewBox units above the plot, 30 below.
const VIEWBOX_VERTICAL_CHROME = 80
const MIN_PLOT_HEIGHT_PX = 160
const MIN_TICK_SPACING_PX = 36
const TICK_STEP_MANTISSAS = [0.5, 1, 1.5, 2, 3, 5]

function* pressureTickSteps(): Generator<number> {
  for (let decade = 1; ; decade *= 10) {
    for (const mantissa of TICK_STEP_MANTISSAS) yield mantissa * decade
  }
}

function resolvePressureTickStep(plotHeightPx: number, pressureMaximum: number): number {
  for (const step of pressureTickSteps()) {
    const roundedMaximum = Math.ceil(pressureMaximum / step) * step
    if (plotHeightPx * step / roundedMaximum >= MIN_TICK_SPACING_PX) return step
  }
  return Number.POSITIVE_INFINITY
}

function isValidGeometry(value: number): boolean {
  return Number.isFinite(value) && value > 0
}

export function resolveHistoryChartLayout(input: HistoryChartLayoutInput): HistoryChartLayout {
  if (!isValidGeometry(input.width) || !isValidGeometry(input.height) || !isValidGeometry(input.pressureMaximum)) {
    return FALLBACK_LAYOUT
  }
  const minStageHeight = Number((MIN_PLOT_HEIGHT_PX + VIEWBOX_VERTICAL_CHROME * input.width / 1000).toFixed(2))
  const effectiveHeight = Math.max(input.height, minStageHeight)
  const plotHeightPx = effectiveHeight - VIEWBOX_VERTICAL_CHROME * input.width / 1000
  return {
    viewBoxHeight: Number((effectiveHeight / input.width * 1000).toFixed(2)),
    pressureTickStep: resolvePressureTickStep(plotHeightPx, input.pressureMaximum),
    minStageHeight,
  }
}
