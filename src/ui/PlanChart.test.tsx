import { beforeAll, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import type { i18n as I18nInstance } from 'i18next'
import { initI18n } from '../i18n'
import type { ProfileData } from '../decaid/profile'
import { PlanChart } from './PlanChart'

let i18n: I18nInstance

beforeAll(async () => { i18n = await initI18n('zh') })

const profile: ProfileData = {
  version: '2', title: 'Preview', author: 'Decent', notes: '', beverage_type: 'espresso',
  steps: [
    {
      name: 'Preinfusion', pump: 'flow', transition: 'fast', sensor: 'coffee',
      temperature: 90, seconds: 5, volume: 0, weight: null, flow: 4,
    },
    {
      name: 'Extraction', pump: 'pressure', transition: 'fast', sensor: 'coffee',
      temperature: 93, seconds: 15, volume: 0, weight: null, pressure: 9,
    },
  ],
  tank_temperature: 0, target_weight: 36, target_volume: 36, target_volume_count_start: 0,
}

describe('PlanChart 独立计划预览', () => {
  it('压力、流量和温度目标均为不透明实线，且没有实际或机器目标样本', () => {
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <PlanChart profile={profile} regionLabel="计划预览" invalidMessage="无效" />
      </I18nextProvider>,
    )

    for (const selector of ['.target-temperature-path', '.target-flow-path', '.target-pressure-path']) {
      const target = container.querySelector(selector)
      expect(target, selector).not.toBeNull()
      expect(target?.getAttribute('d'), selector).not.toBe('')
      expect(target?.getAttribute('stroke-dasharray'), selector).toBeNull()
      expect(Number(target?.getAttribute('stroke-opacity')), selector).toBe(1)
    }
    expect(container.querySelector('.target-flow-path')?.getAttribute('d')).toBe('M40 106 L270 106 L270 330 L960 330')
    expect(container.querySelector('.target-pressure-path')?.getAttribute('d')).toBe('M270 330 L270 120 L960 120')
    expect(container.querySelector('.live-pressure-path')?.getAttribute('d')).toBe('')
    expect(container.querySelector('.machine-target-pressure-path')?.getAttribute('d')).toBe('')

    const region = screen.getByRole('region', { name: '计划预览' })
    expect(within(region).getByText('计划目标')).toBeTruthy()
    expect(within(region).queryByText('机器目标')).toBeNull()
  })
})
