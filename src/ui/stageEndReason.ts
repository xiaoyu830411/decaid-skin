import type { useTranslation } from 'react-i18next'
import type { ScaleSnapshot } from '../decaid/client'
import type { ProfileStep } from '../decaid/profile'
import type { ShotStage } from '../shots/replay'
import { analyzeStageAdvance } from './shotStageAnalysis'
import type { StageAnalysisFrame } from './shotStageAnalysis'

function reasonValue(value: number): string {
  return String(Number(value.toFixed(2)))
}

export function formatStageEndReason(
  stage: ShotStage,
  steps: ProfileStep[],
  frames: StageAnalysisFrame[],
  scaleFrames: ScaleSnapshot[],
  t: ReturnType<typeof useTranslation>['t'],
): string {
  if (!stage.endReason) return t('extraction.stageEndReason.unknown')
  if (stage.endReason === 'profileAdvance' || stage.endReason === 'snapshotAdvance') {
    const evidence = analyzeStageAdvance(stage, steps[stage.frame], frames, scaleFrames)
    if (evidence.length > 0) {
      const reasons = evidence.map((item) => {
        if (item.kind === 'time') return t('extraction.stageEndReason.inferredTime', {
          target: reasonValue(item.target), actual: reasonValue(item.actual),
        })
        if (item.kind === 'weight') return t('extraction.stageEndReason.inferredWeight', {
          target: reasonValue(item.target), actual: reasonValue(item.actual),
        })
        if (item.kind === 'volume') return t('extraction.stageEndReason.inferredVolume', {
          target: reasonValue(item.target), actual: reasonValue(item.actual),
        })
        return t('extraction.stageEndReason.inferredExit', {
          type: t(`extraction.${item.exit.type === 'pressure' ? 'pressure' : 'flow'}`),
          condition: t(`free.editor.condition.${item.exit.condition}`),
          target: reasonValue(item.exit.value),
          actual: reasonValue(item.actual),
          unit: item.exit.type === 'pressure' ? 'bar' : 'ml/s',
        })
      })
      return t('extraction.stageEndReason.inferred', { reasons: reasons.join(t('extraction.stageEndReason.reasonSeparator')) })
    }
  }
  if (['targetWeight', 'targetVolume', 'apiStop', 'appStop', 'machineEnded', 'noScale', 'error', 'disconnected'].includes(stage.endReason)) {
    return t(`extraction.endReason.${stage.endReason}`)
  }
  return t(`extraction.stageEndReason.${stage.endReason}`, {
    defaultValue: t('extraction.stageEndReason.other', { reason: stage.endReason }),
  })
}
