import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type UIEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ShotDetail, ShotPage, ShotSummary } from '../decaid/client'
import type { Drink } from '../drinks/model'
import { calculateShotMetrics } from '../shots/metrics'
import { formatShotDecimal, formatShotDuration } from '../shots/format'
import { createLogger } from '../logging/logger'
import { BackButton } from './BackButton'
import { MetricTile } from './MetricTile'
import { shotPressureMaximum } from './ShotChart'
import { resolveHistoryChartLayout } from './historyChartLayout'
import { ShotHistoryReadout } from './ShotHistoryReadout'
import { formatProfileStepName, ShotStageCards } from './ShotStageCards'
import { reconstructShotReplay } from '../shots/replay'
import { ChevronRightIcon, ShareIcon, TrashIcon } from './icons'
import { useModalFocus } from './useModalFocus'
import { HistoryDeleteDialog } from './HistoryDeleteDialog'
import { StageReportDialog } from './StageReportDialog'
import { HistoryShare, type HistoryShareClient } from './HistoryShare'
import { ChartLegend } from './ChartControls'
import { ShotChartRangeView } from './ShotChartRangeView'
import { buildPlanSeries } from '../profiles/plan'
import type { ShotChartRange } from '../shots/chartRange'

export interface HistoryClient {
  getShots(options?: { limit?: number; offset?: number }): Promise<ShotPage>
  getShot(id: string): Promise<ShotDetail>
  deleteShot(id: string): Promise<void>
}

type HistoryPageClient = HistoryClient & Partial<HistoryShareClient>

function supportsHistoryShare(client: HistoryPageClient): client is HistoryPageClient & HistoryShareClient {
  return typeof client.getSystemInfo === 'function' && typeof client.getSkinServerStatus === 'function'
    && typeof client.setStore === 'function' && typeof client.openExternal === 'function'
}

// React 18 尚未声明标准 inert 属性；字符串写法同时避免运行时 boolean 属性警告。
const inertProps = (active: boolean) => ({ inert: active ? '' : undefined })

interface HistoryPageProps {
  client: HistoryPageClient
  currentDrink?: Drink | null
  onBack: () => void
}

const log = createLogger('info')

function displayTitles(shot: ShotSummary, free: string, other: string): { primary: string; secondary: string } {
  if (!shot.easyMode || shot.easyMode.profileId !== shot.profileId) {
    return { primary: other, secondary: shot.profile.title }
  }
  if (shot.easyMode.source === 'free') {
    return { primary: shot.profile.title, secondary: free }
  }
  return { primary: shot.easyMode.drinkName ?? other, secondary: shot.profile.title }
}

export function HistoryPage({ client, currentDrink = null, onBack }: HistoryPageProps) {
  const { t, i18n } = useTranslation()
  const [records, setRecords] = useState<ShotSummary[]>([])
  const [total, setTotal] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [listState, setListState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [listNonce, setListNonce] = useState(0)
  const [detail, setDetail] = useState<ShotDetail | null>(null)
  const [detailState, setDetailState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [detailNonce, setDetailNonce] = useState(0)
  const [selectedHistorySecond, setSelectedHistorySecond] = useState<number | null>(null)
  const [chartRange, setChartRange] = useState<ShotChartRange>('actual')
  const [detailFullscreen, setDetailFullscreen] = useState(false)
  const [moreState, setMoreState] = useState<'idle' | 'loading' | 'error'>('idle')
  const moreLoading = useRef(false)
  const retryArmed = useRef(true)
  const [swipedId, setSwipedId] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; offset: number } | null>(null)
  const gesture = useRef<{ pointerId: number; startX: number; startY: number; dx: number; horizontal: boolean | null } | null>(null)
  const suppressClick = useRef(false)
  const [deleteCandidate, setDeleteCandidate] = useState<ShotSummary | null>(null)
  const [deleteState, setDeleteState] = useState<'idle' | 'deleting' | 'error'>('idle')
  const [reportOpen, setReportOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null)
  const reportTriggerRef = useRef<HTMLButtonElement | null>(null)
  const shareTriggerRef = useRef<HTMLButtonElement | null>(null)
  const fullscreenTriggerRef = useRef<HTMLButtonElement | null>(null)
  const mounted = useRef(true)

  const enterDetailFullscreen = () => {
    setDetailFullscreen(true)
    log.info('history detail fullscreen entered', { shotId: selectedId })
  }
  const exitDetailFullscreen = () => {
    setDetailFullscreen(false)
    log.info('history detail fullscreen exited', { shotId: selectedId })
  }
  const childDialogOpen = reportOpen || shareOpen || deleteCandidate !== null
  const detailRef = useModalFocus<HTMLElement>({
    triggerRef: fullscreenTriggerRef,
    onClose: exitDetailFullscreen,
    active: detailFullscreen,
    suspended: childDialogOpen,
  })

  useEffect(() => {
    if (detailFullscreen) fullscreenTriggerRef.current?.focus()
  }, [detailFullscreen])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    let alive = true
    setListState('loading')
    setMoreState('idle')
    const load = async () => {
      try {
        const page = await client.getShots({ limit: 20, offset: 0 })
        if (!alive) return
        setRecords(page.items)
        setTotal(page.total)
        setSelectedId((current) => page.items.some((shot) => shot.id === current) ? current : page.items[0]?.id ?? null)
        setListState('ready')
        log.info('history list loaded', { count: page.items.length, total: page.total, offset: page.offset })
      } catch (error) {
        if (!alive) return
        setRecords([])
        setTotal(0)
        setSelectedId(null)
        setListState('error')
        log.error('history list load failed', { error: String(error) })
      }
    }
    void load()
    return () => { alive = false }
  }, [client, listNonce])

  useEffect(() => {
    if (!selectedId) {
      setDetail(null)
      setDetailState('idle')
      return
    }
    let alive = true
    setReportOpen(false)
    setShareOpen(false)
    setSelectedHistorySecond(null)
    setChartRange('actual')
    setDetail(null)
    setDetailState('loading')
    const load = async () => {
      try {
        const shot = await client.getShot(selectedId)
        if (!alive) return
        setDetail(shot)
        setDetailState('ready')
        log.info('history detail loaded', { shotId: selectedId, measurementCount: shot.measurements.length })
      } catch (error) {
        if (!alive) return
        setDetailState('error')
        log.error('history detail load failed', { shotId: selectedId, error: String(error) })
      }
    }
    void load()
    return () => { alive = false }
  }, [client, selectedId, detailNonce])

  const selected = records.find((shot) => shot.id === selectedId) ?? null
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric', month: '2-digit', day: '2-digit',
  }), [i18n.language])
  const timeFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.language, {
    hour: '2-digit', minute: '2-digit', hour12: false,
  }), [i18n.language])
  const dateTime = (timestamp: string) => {
    const date = new Date(timestamp)
    return { date: dateFormatter.format(date), time: timeFormatter.format(date) }
  }
  const measurements = detail?.measurements.map((measurement) => ({
    substate: measurement.machine.substate,
    elapsedSeconds: Date.parse(measurement.machine.timestamp) / 1000,
    pressureBar: measurement.machine.pressure,
    flowMlPerSecond: measurement.machine.flow,
    mixTemperatureC: measurement.machine.mixTemperature,
    weightGrams: measurement.scale?.weight,
  })) ?? []
  const metrics = calculateShotMetrics(measurements, detail?.actualYield)
  const selectedDateTime = selected ? dateTime(selected.timestamp) : null
  const detailTitles = selected ? displayTitles(selected, t('nav.free'), t('history.otherSource')) : null
  const hasMore = records.length < total
  const replay = useMemo(() => detail ? reconstructShotReplay(detail) : null, [detail])
  const historyPlan = useMemo(() => buildPlanSeries(detail?.profile.steps), [detail?.profile.steps])
  const hasActualSamples = (detail?.measurements.length ?? 0) > 0
  const effectiveChartRange: ShotChartRange = !hasActualSamples && historyPlan
    ? 'fullPlan'
    : historyPlan
      ? chartRange
      : 'actual'
  const changeChartRange = (value: ShotChartRange) => {
    setChartRange(value)
    setSelectedHistorySecond(null)
    log.info('history chart range changed', { shotId: detail?.id, value })
  }
  const historyStartTimestamp = replay?.startedAt ?? detail?.timestamp ?? null
  const historyStart = Date.parse(historyStartTimestamp ?? '')
  const [chartStage, setChartStage] = useState<HTMLDivElement | null>(null)
  const [chartStageSize, setChartStageSize] = useState<{ width: number; height: number } | null>(null)
  const shareClient = supportsHistoryShare(client) ? client : null

  useEffect(() => {
    if (!chartStage || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect) return
      setChartStageSize({ width: rect.width, height: rect.height })
    })
    observer.observe(chartStage)
    return () => observer.disconnect()
  }, [chartStage])

  const chartLayout = useMemo(() => {
    if (!detail || chartStageSize === null) return null
    const layout = resolveHistoryChartLayout({
      ...chartStageSize,
      pressureMaximum: shotPressureMaximum(detail.profile.steps, detail.measurements.map((measurement) => measurement.machine)),
    })
    log.debug('history chart layout resolved', {
      width: chartStageSize.width,
      height: chartStageSize.height,
      viewBoxHeight: layout.viewBoxHeight,
      pressureTickStep: layout.pressureTickStep,
      minStageHeight: layout.minStageHeight,
    })
    return layout
  }, [detail, chartStageSize])

  const loadMore = async () => {
    if (moreLoading.current || !hasMore) return
    const offset = records.length
    moreLoading.current = true
    retryArmed.current = false
    setMoreState('loading')
    try {
      const page = await client.getShots({ limit: 20, offset })
      if (!mounted.current) return
      setRecords((current) => {
        const known = new Set(current.map((shot) => shot.id))
        return [...current, ...page.items.filter((shot) => !known.has(shot.id))]
      })
      setTotal(page.total)
      setMoreState('idle')
      log.info('history next page loaded', { count: page.items.length, total: page.total, offset })
    } catch (error) {
      if (!mounted.current) return
      setMoreState('error')
      log.error('history next page load failed', { offset, error: String(error) })
    } finally {
      moreLoading.current = false
    }
  }

  const handleListScroll = (event: UIEvent<HTMLDivElement>) => {
    const list = event.currentTarget
    const remaining = list.scrollHeight - list.scrollTop - list.clientHeight
    if (remaining > 320) {
      retryArmed.current = true
      return
    }
    if (remaining > 240 || !hasMore || moreLoading.current) return
    if (moreState === 'error' && !retryArmed.current) return
    void loadMore()
  }

  const startSwipe = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0 || event.isPrimary === false) return
    gesture.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, dx: 0, horizontal: null }
    suppressClick.current = false
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (swipedId !== id) setSwipedId(null)
  }

  const moveSwipe = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    current.dx = dx
    if (current.horizontal === null && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
      current.horizontal = Math.abs(dx) > Math.abs(dy)
    }
    if (!current.horizontal) return
    event.preventDefault()
    setDrag({ id, offset: Math.max(-88, Math.min(0, dx)) })
  }

  const endSwipe = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return
    suppressClick.current = current.horizontal === true && Math.abs(current.dx) >= 8
    if (current.horizontal) setSwipedId(current.dx < -48 ? id : null)
    gesture.current = null
    setDrag(null)
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  const confirmDelete = async () => {
    if (!deleteCandidate || deleteState === 'deleting') return
    const candidate = deleteCandidate
    setDeleteState('deleting')
    try {
      await client.deleteShot(candidate.id)
      if (!mounted.current) return
      const index = records.findIndex((shot) => shot.id === candidate.id)
      const remaining = records.filter((shot) => shot.id !== candidate.id)
      setRecords(remaining)
      setTotal((current) => Math.max(0, current - 1))
      if (selectedId === candidate.id) {
        setSelectedId(remaining[Math.min(Math.max(0, index), remaining.length - 1)]?.id ?? null)
      }
      setDeleteCandidate(null)
      setDeleteState('idle')
      setSwipedId(null)
      log.info('history record deleted', { shotId: candidate.id })
    } catch (error) {
      if (!mounted.current) return
      setDeleteState('error')
      log.error('history record delete failed', { shotId: candidate.id, error: String(error) })
    }
  }

  return (
    <main className="wizard-shell history-shell">
      <header className="page-header" {...inertProps(detailFullscreen)} aria-hidden={detailFullscreen || undefined}>
        <BackButton className="back-button" label={t('common.backHome')} onClick={onBack} />
        <div><h1>{t('nav.history')}</h1></div>
        <span className="step-count">{t('history.count', { count: total })}</span>
      </header>
      <div className="history-body">
        <aside className="history-list-panel" {...inertProps(detailFullscreen)} aria-hidden={detailFullscreen || undefined}>
          {listState === 'loading' && <p role="status">{t('common.loading')}</p>}
          {listState === 'error' && <div role="alert"><p>{t('history.loadFailed')}</p><button type="button" onClick={() => setListNonce((value) => value + 1)}>{t('history.retry')}</button></div>}
          {listState === 'ready' && records.length === 0 && <p className="history-empty">{t('history.empty')}</p>}
          {records.length > 0 && <div className="history-list" role="listbox" aria-label={t('history.select')} onScroll={handleListScroll}>
            {records.map((shot) => {
              const displayDate = dateTime(shot.timestamp)
              const titles = displayTitles(shot, t('nav.free'), t('history.otherSource'))
              return <div className="history-record" key={shot.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={shot.id === selectedId}
                  className={`history-record-option${shot.id === selectedId ? ' selected' : ''}${shot.id === swipedId ? ' is-swiped' : ''}`}
                  style={drag?.id === shot.id ? { transform: `translateX(${drag.offset}px)` } : undefined}
                  onPointerDown={(event) => startSwipe(event, shot.id)}
                  onPointerMove={(event) => moveSwipe(event, shot.id)}
                  onPointerUp={(event) => endSwipe(event, shot.id)}
                  onPointerCancel={() => { gesture.current = null; setDrag(null) }}
                  onKeyDown={(event) => { if (event.key === 'Delete') setSwipedId(shot.id) }}
                  onClick={() => {
                    if (suppressClick.current) { suppressClick.current = false; return }
                    setSwipedId(null)
                    setSelectedId(shot.id)
                  }}
                >
                  <time dateTime={shot.timestamp}><strong>{displayDate.time}</strong><small>{displayDate.date}</small></time>
                  <span className="history-record-copy"><strong>{titles.primary}</strong><small>{titles.secondary}</small></span>
                  <span className="history-record-yield"><strong>{formatShotDecimal(shot.actualYield)}<small>{shot.actualYield === null ? '' : 'g'}</small></strong></span>
                  <ChevronRightIcon />
                </button>
                {shot.id === swipedId && <button
                  ref={deleteTriggerRef}
                  type="button"
                  className="history-record-delete"
                  aria-label={t('history.deleteRecord', { source: titles.primary, time: displayDate.time })}
                  onClick={() => { setDeleteState('idle'); setDeleteCandidate(shot) }}
                ><TrashIcon /><span>{t('free.delete')}</span></button>}
              </div>
            })}
            {moreState === 'loading' && <p className="history-page-status" role="status">{t('common.loading')}</p>}
            {moreState === 'error' && <p className="history-page-status form-error" role="alert">{t('history.loadMoreFailed')}</p>}
          </div>}
        </aside>
        <section
          ref={detailRef}
          className={`history-detail${detailFullscreen ? ' is-fullscreen' : ''}`}
          role={detailFullscreen ? 'dialog' : undefined}
          aria-label={t('history.detail')}
          aria-live="polite"
          aria-modal={detailFullscreen || undefined}
          {...inertProps(detailFullscreen && childDialogOpen)}
          aria-hidden={detailFullscreen && childDialogOpen ? true : undefined}
        >
          {detailState === 'idle' && listState === 'ready' && <p className="history-empty">{t('history.emptyDetail')}</p>}
          {detailState === 'loading' && <p role="status">{t('common.loading')}</p>}
          {detailState === 'error' && <div role="alert"><p>{t('history.detailLoadFailed')}</p><button type="button" onClick={() => setDetailNonce((value) => value + 1)}>{t('history.retry')}</button></div>}
          {detailState === 'ready' && detail && selected && selectedDateTime && detailTitles && <>
            <header className="extraction-summary history-summary">
              <div className="history-detail-heading-row">
                {detailFullscreen && <BackButton
                  buttonRef={fullscreenTriggerRef}
                  className="back-button history-fullscreen-back"
                  label={t('common.back')}
                  onClick={exitDetailFullscreen}
                />}
                <div className="extraction-title history-detail-heading">
                  <p>{selectedDateTime.date} · {selectedDateTime.time}</p>
                  <h2>{detailTitles.primary}</h2>
                  <h3>{detailTitles.secondary}</h3>
                </div>
              </div>
              <div className="extraction-summary-metrics">
                <MetricTile label={t('history.averageTemperature')} value={formatShotDecimal(metrics.averageTemperatureC)} unit={metrics.averageTemperatureC === null ? undefined : '°C'} note={metrics.averageTemperatureC === null ? <small className="metric-note">{t('history.noSamples')}</small> : undefined} />
                <MetricTile label={t('extraction.pressure')} value={formatShotDecimal(metrics.lastPressureBar)} unit={metrics.lastPressureBar === null ? undefined : 'bar'} note={metrics.lastPressureBar === null ? <small className="metric-note">{t('history.noSamples')}</small> : undefined} />
                <MetricTile label={t('extraction.flow')} value={formatShotDecimal(metrics.lastFlowMlPerSecond)} unit={metrics.lastFlowMlPerSecond === null ? undefined : 'ml/s'} note={metrics.lastFlowMlPerSecond === null ? <small className="metric-note">{t('history.noSamples')}</small> : undefined} />
                <MetricTile label={t('history.duration')} value={formatShotDuration(metrics.durationSeconds)} note={metrics.durationSeconds === null ? <small className="metric-note">{t('history.noSamples')}</small> : undefined} />
                <MetricTile
                  label={t('history.yield')}
                  value={formatShotDecimal(metrics.actualYield?.grams)}
                  unit={metrics.actualYield ? 'g' : undefined}
                  note={<small className="metric-note">{metrics.actualYield?.source === 'manual' ? t('history.manualYield') : metrics.actualYield ? '' : t('history.noYield')}</small>}
                />
              </div>
              {!detailFullscreen && <button
                ref={fullscreenTriggerRef}
                type="button"
                className="text-button history-fullscreen-trigger"
                aria-label={t('history.enterFullscreen')}
                title={t('history.enterFullscreen')}
                onClick={enterDetailFullscreen}
              >{t('history.enterFullscreen')}</button>}
            </header>
            <div className="history-chart extraction-chart-panel">
              <div className="extraction-chart-top">
                <div className="extraction-phase-track">
                  {detail.profile.steps.map((step, index) => <span key={`${index}-${step.name}`}><i>{index + 1}</i>{formatProfileStepName(step.name, t)}</span>)}
                </div>
                <div className="chart-header-controls">
                  <ChartLegend />
                </div>
              </div>
              <div
                className="extraction-chart-stage"
                ref={setChartStage}
                style={chartLayout && chartLayout.minStageHeight > 0 ? { minHeight: chartLayout.minStageHeight } : undefined}
              >
                <span className="chart-unit">bar / ml/s / g/s</span>
                <ShotChartRangeView
                  steps={detail.profile.steps}
                  plan={historyPlan}
                  frames={detail.measurements.map((measurement) => measurement.machine)}
                  temperatureField="groupTemperature"
                  scaleFrames={detail.measurements.flatMap((measurement) => measurement.scale ? [measurement.scale] : [])}
                  startTimestamp={historyStartTimestamp}
                  timeRange={effectiveChartRange}
                  onRangeChange={changeChartRange}
                  canShowFullPlan={historyPlan !== null}
                  canShowActual={hasActualSamples}
                  allowRangeSwitch
                  resetKey={detail.id}
                  stageBoundaries={replay?.stages}
                  interactive={hasActualSamples}
                  selectedElapsed={selectedHistorySecond}
                  onSelectTime={setSelectedHistorySecond}
                  ariaLabel={t('history.chart')}
                  uniformScaling
                  viewBoxHeight={chartLayout?.viewBoxHeight ?? 460}
                  pressureTickStep={chartLayout?.pressureTickStep ?? 1.5}
                />
                {!hasActualSamples && historyPlan === null && (
                  <p className="chart-empty" role="status">{t('extraction.noCurveData')}</p>
                )}
                {selectedHistorySecond !== null && <ShotHistoryReadout
                  selectedElapsed={selectedHistorySecond}
                  historyStart={historyStart}
                  frames={detail.measurements.map((measurement) => measurement.machine)}
                  scaleFrames={detail.measurements.flatMap((measurement) => measurement.scale ? [measurement.scale] : [])}
                />}
              </div>
            </div>
            <footer className="extraction-footer history-finished-footer">
              {replay && <ShotStageCards
                key={detail.id}
                steps={detail.profile.steps}
                stages={replay.stages}
                frames={detail.measurements.map((measurement) => measurement.machine)}
                scaleFrames={detail.measurements.flatMap((measurement) => measurement.scale ? [measurement.scale] : [])}
                finished
                hasShotTiming={replay.stages.length > 0}
                fallbackTimestamp={replay.stoppedAt ?? detail.timestamp}
              />}
              <section className="extraction-complete history-complete save-actions">
                {shareClient && <button
                  ref={shareTriggerRef}
                  type="button"
                  className="text-button wizard-action history-share-trigger"
                  aria-label={t('historyShare.dialogTitle')}
                  aria-haspopup="dialog"
                  title={t('historyShare.dialogTitle')}
                  onClick={() => {
                    setShareOpen(true)
                    log.info('history share opened', { shotId: detail.id })
                  }}
                ><ShareIcon /><span>{t('historyShare.action')}</span></button>}
                <button
                  ref={reportTriggerRef}
                  type="button"
                  className="text-button wizard-action history-report-trigger"
                  aria-haspopup="dialog"
                  onClick={() => {
                    setReportOpen(true)
                    log.info('history stage report opened', { shotId: detail.id, stageCount: replay?.stages.length ?? 0 })
                  }}
                >{t('history.viewStageReport')}</button>
              </section>
            </footer>
          </>}
        </section>
      </div>
      {shareOpen && detail && detailTitles && shareClient && <HistoryShare
        client={shareClient}
        detail={detail}
        currentDrink={currentDrink}
        chartRange={effectiveChartRange}
        subjectName={detailTitles.primary}
        triggerRef={shareTriggerRef}
        onClose={() => {
          setShareOpen(false)
          log.info('history share closed', { shotId: detail.id })
        }}
      />}
      {reportOpen && detail && replay && <StageReportDialog
        profile={detail.profile}
        measurements={detail.measurements}
        replay={replay}
        triggerRef={reportTriggerRef}
        onClose={() => {
          setReportOpen(false)
          log.info('history stage report closed', { shotId: detail.id })
        }}
      />}
      {deleteCandidate && <HistoryDeleteDialog
        deleting={deleteState === 'deleting'}
        failed={deleteState === 'error'}
        triggerRef={deleteTriggerRef}
        onCancel={() => { setDeleteCandidate(null); setDeleteState('idle') }}
        onConfirm={confirmDelete}
      />}
    </main>
  )
}
