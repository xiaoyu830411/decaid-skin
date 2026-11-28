import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ScaleSnapshot } from '../decaid/client'
import type { ProfileStep } from '../decaid/profile'
import { formatShotDecimal as decimal, formatShotDuration as duration } from '../shots/format'
import type { ShotStage } from '../shots/replay'
import type { StageAnalysisFrame } from './shotStageAnalysis'
import { formatStageEndReason } from './stageEndReason'

interface ShotStageCardsProps {
  steps: ProfileStep[]
  stages: ShotStage[]
  frames: StageAnalysisFrame[]
  scaleFrames: ScaleSnapshot[]
  finished: boolean
  hasShotTiming: boolean
  activeFrame?: number | null
  fallbackTimestamp?: string
  actualWeight?: number
}

export function formatProfileStepName(name: string, t: ReturnType<typeof useTranslation>['t']): string {
  const scan = /^Scan (\d+\.\d+) mL\.s$/.exec(name)
  if (scan) return t('extraction.scanStep', { value: scan[1] })
  const wet = /^Wet (1a|1b|2|3)$/.exec(name)
  if (wet) return t('extraction.wetStep', { value: wet[1] })
  return t(`extraction.steps.${name}`, { defaultValue: name })
}

export function ShotStageCards({
  steps,
  stages,
  frames,
  scaleFrames,
  finished,
  hasShotTiming,
  activeFrame,
  fallbackTimestamp,
  actualWeight,
}: ShotStageCardsProps) {
  const { t } = useTranslation()
  const [expandedStage, setExpandedStage] = useState<number | null>(null)
  const [reasonPosition, setReasonPosition] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const id = useId()

  const stageEndReason = (stage: ShotStage) => formatStageEndReason(stage, steps, frames, scaleFrames, t)

  return (
    <section className="extraction-phases" aria-label={t('extraction.stages')}>
      <ol className="phase-strip">
        {steps.map((step, index) => {
          const active = !finished && index === activeFrame
          const stage = stages.find((value) => value.frame === index)
          const stageStart = Date.parse(stage?.startedAt ?? '')
          const stageEnd = Date.parse(stage?.endedAt ?? fallbackTimestamp ?? '')
          const stageDuration = stage && Number.isFinite(stageStart) && Number.isFinite(stageEnd)
            ? Math.max(0, (stageEnd - stageStart) / 1000)
            : null
          const weight = active ? actualWeight : undefined
          const reasonId = `stage-end-reason-${id}-${index}`
          return (
            <li className={`phase-card${active ? ' active' : ''}`} aria-current={active ? 'step' : undefined} key={`${index}-${step.name}`}>
              <div className="phase-card-heading">
                <span><i>{index + 1}</i><strong>{formatProfileStepName(step.name, t)}</strong><small>{step.name}</small></span>
                <b>{duration(stageDuration ?? step.seconds)}</b>
              </div>
              {stage?.endedAt ? (
                <>
                  <button
                    type="button"
                    className={`phase-end-reason${expandedStage === index ? ' is-expanded' : ''}`}
                    aria-expanded={expandedStage === index}
                    aria-describedby={expandedStage === index ? reasonId : undefined}
                    onClick={(event) => {
                      if (expandedStage === index) {
                        setExpandedStage(null)
                        setReasonPosition(null)
                        return
                      }
                      const bounds = event.currentTarget.getBoundingClientRect()
                      const maximumWidth = Math.min(320, window.innerWidth * .75)
                      const left = Math.max(8, Math.min(bounds.left, window.innerWidth - maximumWidth - 8))
                      setReasonPosition(bounds.top >= window.innerHeight / 2
                        ? { left, bottom: window.innerHeight - bounds.top + 8 }
                        : { left, top: bounds.bottom + 8 })
                      setExpandedStage(index)
                    }}
                  >
                    {stageEndReason(stage)}
                  </button>
                  {expandedStage === index && <span id={reasonId} className="phase-end-reason-full" role="tooltip" style={reasonPosition ?? undefined}>{stageEndReason(stage)}</span>}
                </>
              ) : (
                <p>{finished && !hasShotTiming
                  ? t('extraction.finished')
                  : active ? t('extraction.currentPhase') : t('extraction.configuredPhase')}</p>
              )}
              <div className="phase-values">
                <span>{decimal(weight)}{weight !== undefined ? ' g' : ''}</span>
                <span>{step.temperature}°C</span>
                <span>{step.pressure !== undefined ? `${step.pressure} bar` : `${step.flow} ml/s`}</span>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
