export const SHOT_CHART_RANGES = ['actual', 'fullPlan'] as const

export type ShotChartRange = typeof SHOT_CHART_RANGES[number]
