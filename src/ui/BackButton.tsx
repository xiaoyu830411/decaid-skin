import type { Ref } from 'react'
import { ChevronLeftIcon } from './icons'

interface BackButtonProps {
  label: string
  onClick: () => void
  className?: string
  buttonRef?: Ref<HTMLButtonElement>
  disabled?: boolean
  showLabel?: boolean
}

export function BackButton({ label, onClick, className = '', buttonRef, disabled, showLabel = false }: BackButtonProps) {
  return (
    <button ref={buttonRef} type="button" className={`text-button${className ? ` ${className}` : ''}`} aria-label={label} disabled={disabled} onClick={onClick}>
      <ChevronLeftIcon />
      {showLabel && label}
    </button>
  )
}
