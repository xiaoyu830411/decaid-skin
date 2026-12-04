import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function declarationsFor(selector: string, source = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = source.match(new RegExp(`(?:^|[}{/])\\s*${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule: ${selector}`)
  return match[1] ?? ''
}

function section(start: string, end: string): string {
  const startAt = css.indexOf(start)
  const endAt = css.indexOf(end, startAt + start.length)
  if (startAt < 0 || endAt < 0) throw new Error(`Missing CSS section: ${start} … ${end}`)
  return css.slice(startAt, endAt)
}

describe('历史与萃取页 CSS 源码契约', () => {
  it('1024×720 所属中间横屏恢复记录列表尺寸，详情头部可分两行且五项指标不互相覆盖', () => {
    // jsdom 不计算真实布局；此契约不代替 1024×720 浏览器截图验收。
    expect(declarationsFor('.history-body')).toMatch(/grid-template-columns:\s*330px minmax\(0, 1fr\)/)
    const intermediate = section(
      '@media (max-width: 1100px) and (min-width: 901px) and (min-height: 521px) {\n  .history-body',
      '.history-detail-heading {',
    )
    expect(declarationsFor('.history-body', intermediate)).toMatch(/grid-template-columns:\s*330px minmax\(0, 1fr\)/)
    expect(declarationsFor('.history-body', intermediate)).toMatch(/gap:\s*24px/)
    expect(declarationsFor('.history-list-panel', intermediate)).toMatch(/padding-right:\s*20px/)

    const summary = declarationsFor('.history-summary', intermediate)
    expect(summary).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) max-content/)
    expect(summary).toMatch(/grid-template-areas:\s*['"]heading fullscreen['"]\s*['"]metrics metrics['"]/)
    expect(declarationsFor('.history-detail-heading-row', intermediate)).toMatch(/grid-area:\s*heading/)
    expect(declarationsFor('.history-fullscreen-trigger', intermediate)).toMatch(/grid-area:\s*fullscreen/)

    expect(declarationsFor('.history-summary .extraction-summary-metrics')).toMatch(/grid-template-columns:\s*repeat\(5, minmax\(0, 1fr\)\)/)
    const metrics = declarationsFor('.history-summary .extraction-summary-metrics', intermediate)
    expect(metrics).toMatch(/grid-area:\s*metrics/)
    expect(metrics).toMatch(/width:\s*100%/)
    expect(metrics).toMatch(/max-width:\s*616px/)
    expect(metrics).toMatch(/justify-self:\s*end/)
    expect(metrics).toMatch(/gap:\s*12px/)
    expect(declarationsFor('.history-summary .extraction-summary-metrics > div > span', intermediate)).toMatch(/flex-basis:\s*1.2em/)
    expect(declarationsFor('.history-summary .extraction-summary-metrics strong', intermediate)).toMatch(/font-size:\s*28px/)
  })

  it('实时与完成萃取在中间横屏共用两排页头和历史同款五列指标', () => {
    const intermediate = section(
      '@media (max-width: 1100px) and (min-width: 901px) and (min-height: 521px) {\n  .extraction-shell .extraction-summary {',
      '.connection-warning,',
    )
    const summary = declarationsFor('.extraction-shell .extraction-summary', intermediate)
    expect(summary).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) max-content/)
    expect(summary).toMatch(/grid-template-areas:\s*['"]heading aside['"]\s*['"]metrics metrics['"]/)
    expect(summary).toMatch(/gap:\s*8px 12px/)
    expect(declarationsFor('.extraction-shell .extraction-summary > .extraction-title', intermediate)).toMatch(/grid-area:\s*heading/)
    expect(declarationsFor('.extraction-shell .extraction-summary > .live-state', intermediate)).toMatch(/grid-area:\s*aside/)

    const metrics = declarationsFor('.extraction-shell .extraction-summary > .extraction-summary-metrics', intermediate)
    expect(metrics).toMatch(/grid-area:\s*metrics/)
    expect(metrics).toMatch(/display:\s*grid/)
    expect(metrics).toMatch(/width:\s*100%/)
    expect(metrics).toMatch(/max-width:\s*616px/)
    expect(metrics).toMatch(/justify-self:\s*end/)
    expect(metrics).toMatch(/grid-template-columns:\s*repeat\(5, minmax\(0, 1fr\)\)/)
    expect(metrics).toMatch(/align-items:\s*start/)
    expect(metrics).toMatch(/gap:\s*12px/)
    expect(declarationsFor('.extraction-shell .extraction-summary > .extraction-summary-metrics > div', intermediate)).toMatch(/min-width:\s*0/)
    const label = declarationsFor('.extraction-shell .extraction-summary > .extraction-summary-metrics > div > span', intermediate)
    expect(label).toMatch(/flex:\s*0 0 1.2em/)
    expect(label).toMatch(/font-size:\s*10px/)
    expect(label).toMatch(/white-space:\s*nowrap/)
    expect(declarationsFor('.extraction-shell .extraction-summary > .extraction-summary-metrics strong', intermediate)).toMatch(/font-size:\s*28px/)
    expect(declarationsFor('.extraction-shell .extraction-summary > .extraction-summary-metrics .metric-note', intermediate)).toMatch(/white-space:\s*normal/)
  })

  it('实时与完成页保留五项指标，设备状态容器允许标题省略而不挤压指标', () => {
    expect(declarationsFor('.extraction-summary')).toMatch(/grid-template-columns:\s*minmax\(160px, 1fr\) auto auto/)
    expect(declarationsFor('.extraction-title-copy')).toMatch(/min-width:\s*0/)
    expect(declarationsFor('.extraction-device-statuses')).toMatch(/flex:\s*0 0 auto/)
    expect(declarationsFor('.extraction-summary-metrics')).toMatch(/display:\s*flex/)
  })

  it('全屏入口使用错误红，全屏标题行在返回按钮右侧对齐并复用紧凑间距', () => {
    expect(declarationsFor('.history-fullscreen-trigger')).toMatch(/color:\s*var\(--error\)/)
    const fullscreenHeading = declarationsFor('.history-detail.is-fullscreen .history-detail-heading-row')
    expect(fullscreenHeading).toMatch(/display:\s*flex/)
    expect(fullscreenHeading).toMatch(/align-items:\s*center/)
    expect(fullscreenHeading).toMatch(/gap:\s*16px/)

    const compactHistory = section(
      '  .history-detail {\n    padding-top: 0;',
      '  .history-chart .extraction-chart-top {',
    )
    expect(declarationsFor('.history-detail.is-fullscreen .history-detail-heading-row', compactHistory)).toMatch(/gap:\s*12px/)
  })

  it('实时与完成萃取的曲线名按返回与标题间距对齐，并保留原垂直结构', () => {
    const subtitle = declarationsFor('.extraction-title > span')
    expect(subtitle).toMatch(/margin-left:\s*84px/)
    expect(subtitle).toMatch(/margin-top:\s*5px/)
    const compactExtraction = section(
      '  .extraction-title-header {\n    gap: 12px;',
      '  .extraction-state-hint {',
    )
    const compactSubtitle = declarationsFor('.extraction-title > span', compactExtraction)
    expect(compactSubtitle).toMatch(/margin-left:\s*84px/)
    expect(compactSubtitle).toMatch(/margin-top:\s*3px/)
  })
})
