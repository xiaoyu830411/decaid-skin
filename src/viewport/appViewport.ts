export interface AppViewportInput {
  layoutHeight: number
  visualHeight: number
  visualOffsetTop: number
  scale: number
}

export interface AppViewportGeometry {
  height: number
  offsetY: number
}

export function resolveAppViewport(input: AppViewportInput): AppViewportGeometry | null {
  if (!Object.values(input).every(Number.isFinite)
    || input.layoutHeight <= 0
    || input.visualHeight <= 0
    || input.visualOffsetTop < 0
    || input.scale <= 0) {
    return null
  }
  if (Math.abs(input.scale - 1) > 0.01) {
    return { height: input.layoutHeight, offsetY: 0 }
  }
  const height = Math.min(input.visualHeight, input.layoutHeight)
  return {
    height,
    offsetY: Math.min(input.visualOffsetTop, Math.max(0, input.layoutHeight - height)),
  }
}
