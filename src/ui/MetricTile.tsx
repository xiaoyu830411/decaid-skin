import type { ReactNode } from 'react'

interface MetricTileProps {
  id?: string
  label: ReactNode
  value: ReactNode
  unit?: string
  valueStatus?: ReactNode
  note?: ReactNode
  className?: string
  ariaLabel?: string
  onClick?: () => void
}

export function MetricTile({ id, label, value, unit, valueStatus, note, className, ariaLabel, onClick }: MetricTileProps) {
  const metricValue = <strong>{value}{unit !== undefined && <small>{unit}</small>}</strong>
  const content = <><span>{label}</span>{valueStatus === undefined ? metricValue : <span className="metric-value-row">{metricValue}{valueStatus}</span>}{note}</>
  if (onClick) return <button id={id} type="button" className={className} aria-label={ariaLabel} onClick={onClick}>{content}</button>
  return <div id={id} className={className}>{content}</div>
}
