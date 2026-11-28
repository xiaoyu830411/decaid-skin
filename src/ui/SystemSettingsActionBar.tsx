import type { ReactNode } from 'react'

export function SystemSettingsActionBar({ children }: { children: ReactNode }) {
  return <footer className="wizard-footer system-settings-action-bar"><span /><div className="save-actions">{children}</div></footer>
}
