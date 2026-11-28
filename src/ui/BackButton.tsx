import { ChevronLeftIcon } from './icons'

interface BackButtonProps {
  label: string
  onClick: () => void
  className?: string
  disabled?: boolean
  showLabel?: boolean
}

export function BackButton({ label, onClick, className = '', disabled, showLabel = false }: BackButtonProps) {
  return (
    <button type="button" className={`text-button${className ? ` ${className}` : ''}`} aria-label={label} disabled={disabled} onClick={onClick}>
      <ChevronLeftIcon />
      {showLabel && label}
    </button>
  )
}
