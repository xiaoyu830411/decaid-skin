import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { FeedbackRequest, FeedbackResult } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { ToggleField } from './ToggleField'
import { SystemSettingsActionBar } from './SystemSettingsActionBar'

export interface FeedbackSettingsClient {
  submitFeedback(request: FeedbackRequest): Promise<FeedbackResult>
}

type FeedbackType = FeedbackRequest['type']
const FEEDBACK_TYPES: readonly FeedbackType[] = ['bug', 'feature', 'question', 'other']
const log = createLogger('info')

export function SystemFeedbackPanel({ client }: { client: FeedbackSettingsClient }) {
  const { t } = useTranslation()
  const [description, setDescription] = useState('')
  const [type, setType] = useState<FeedbackType>('bug')
  const [includeLogs, setIncludeLogs] = useState(false)
  const [includeSystemInfo, setIncludeSystemInfo] = useState(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [result, setResult] = useState<FeedbackResult | null>(null)
  const busy = useRef(false)
  const mounted = useRef(true)
  const operation = useRef(0)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      operation.current += 1
    }
  }, [])

  useEffect(() => {
    if (result) resultRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [result])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = description.trim()
    if (!trimmed || busy.current) return
    busy.current = true
    const id = ++operation.current
    setPending(true)
    setFailed(false)
    setResult(null)
    void client.submitFeedback({ description: trimmed, type, includeLogs, includeSystemInfo }).then((feedback) => {
      if (!mounted.current || operation.current !== id) return
      setResult(feedback)
      setDescription('')
      log.info('feedback panel received issue', { type, issueNumber: feedback.issueNumber })
    }).catch((error: unknown) => {
      log.error('feedback submission failed', { type, includeLogs, includeSystemInfo, error: String(error) })
      if (mounted.current && operation.current === id) setFailed(true)
    }).finally(() => {
      busy.current = false
      if (mounted.current && operation.current === id) setPending(false)
    })
  }

  return <form className="system-action-panel system-feedback-panel" onSubmit={submit}>
    <div className="system-panel-heading"><div><h2>{t('system.feedback')}</h2></div></div>
    <div className="system-action-scroll">
      <p>{t('system.feedbackPrivacyHint')}</p>
      <div className="system-settings-form system-feedback-form">
        <label htmlFor="system-feedback-description">{t('system.feedbackDescription')}</label>
        <textarea id="system-feedback-description" value={description} maxLength={5000} required disabled={pending} onChange={(event) => setDescription(event.target.value)} />
        <fieldset className="system-choice-field system-choice-card-field" disabled={pending}>
          <legend>{t('system.feedbackType')}</legend>
          <div role="radiogroup" aria-label={t('system.feedbackType')}>
            {FEEDBACK_TYPES.map((value) => <label key={value} className="system-choice system-choice-card"><input type="radio" name="feedback-type" checked={type === value} onChange={() => setType(value)} /><span>{t(`system.feedbackTypes.${value}`)}</span></label>)}
          </div>
        </fieldset>
        <ToggleField label={t('system.feedbackIncludeLogs')} checked={includeLogs} disabled={pending} onChange={setIncludeLogs} />
        <ToggleField label={t('system.feedbackIncludeSystemInfo')} checked={includeSystemInfo} disabled={pending} onChange={setIncludeSystemInfo} />
        {failed && <p role="alert">{t('system.feedbackSubmitFailed')}</p>}
      </div>
      {result && <div ref={resultRef} className="system-feedback-result" role="status"><p>{t('system.feedbackCreated', { number: result.issueNumber })}</p><a href={result.issueUrl} target="_blank" rel="noopener noreferrer">{t('system.feedbackViewIssue', { number: result.issueNumber })}</a></div>}
    </div>
    <SystemSettingsActionBar>
      <button type="submit" className="text-button wizard-action" disabled={pending || description.trim().length === 0}><span>{pending ? t('system.feedbackSubmitting') : t('system.feedbackSubmit')}</span><span aria-hidden="true">↗</span></button>
    </SystemSettingsActionBar>
  </form>
}
