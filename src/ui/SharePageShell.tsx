import type { ReactNode } from 'react'
import { DEFAULT_DRINK_THEME } from './drinkTheme'

interface SharePageShellProps {
  title: string
  pageBackground?: string
  className?: string
  children: ReactNode
}

/** 手机分享与录入页共用外壳；背景只取创建会话时保存的主页颜色。 */
export function SharePageShell({ title, pageBackground, className = '', children }: SharePageShellProps) {
  return (
    <main className="share-page" style={{ backgroundColor: pageBackground ?? DEFAULT_DRINK_THEME.themeColor }}>
      <section className={`share-page-card ${className}`.trim()}>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  )
}
