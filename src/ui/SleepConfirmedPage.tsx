import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

interface SleepConfirmedPageProps {
  pendingWake: boolean
  error: string | null
  connectionInterrupted: boolean
  onWake: () => void
}

export function SleepConfirmedPage({ pendingWake, error, connectionInterrupted, onWake }: SleepConfirmedPageProps) {
  const { t, i18n } = useTranslation()
  const [now, setNow] = useState(() => new Date())
  const timeFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }), [i18n.resolvedLanguage])

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  return <main className="sleep-page sleep-page-confirmed" aria-label={t('sleep.title')} onClick={onWake}>
    <button
      type="button"
      className="sleep-confirmed-wake"
      aria-label={t(pendingWake ? 'sleep.waking' : 'sleep.wake')}
      disabled={pendingWake}
    >
      <span className="sleep-confirmed-content">
        <time className="sleep-confirmed-clock" dateTime={now.toISOString()}>{timeFormatter.format(now)}</time>
        <span className="sleep-confirmed-brand">Decent Espresso</span>
        <span className="sleep-confirmed-title" role="heading" aria-level={1}>{t('sleep.title')}</span>
      </span>
      <span className="sleep-confirmed-messages">
        {pendingWake && <span className="sleep-confirmed-message" role="status">{t('sleep.waking')}</span>}
        {error && <span className="sleep-confirmed-message" role="alert">{error}</span>}
        {connectionInterrupted && <span className="sleep-confirmed-message" role="status">{t('sleep.snapshotInterrupted')}</span>}
      </span>
    </button>
  </main>
}
