import type { ReactNode } from 'react'
import { BrandCupIcon } from './icons'

interface StatusBarProps {
  children?: ReactNode
  actions?: ReactNode
  actionsLabel?: string
}

export function StatusBar({ children, actions, actionsLabel }: StatusBarProps) {
  return (
    <header className="status-bar">
      <div className="brand-block">
        <BrandCupIcon className="brand-icon" />
        {children}
      </div>
      {actions && <nav className="status-actions" aria-label={actionsLabel}>{actions}</nav>}
    </header>
  )
}
