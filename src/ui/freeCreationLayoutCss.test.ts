import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function declarationsFor(selector: string, source = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/,\s*/g, ',\\s*')
  const match = source.match(new RegExp(`(?:^|[}{/])\\s*${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule: ${selector}`)
  return match[1] ?? ''
}

function mediaBlock(query: string, marker?: string): string {
  let searchFrom = 0
  while (searchFrom < css.length) {
    const start = css.indexOf(`@media ${query}`, searchFrom)
    if (start < 0) break
    const opening = css.indexOf('{', start)
    let depth = 0
    for (let index = opening; index < css.length; index += 1) {
      if (css[index] === '{') depth += 1
      if (css[index] === '}') depth -= 1
      if (depth === 0) {
        const block = css.slice(start, index + 1)
        if (!marker || block.includes(marker)) return block
        searchFrom = index + 1
        break
      }
    }
  }
  throw new Error(`Missing media query: ${query}${marker ? ` containing ${marker}` : ''}`)
}

describe('自由创作无滚动图表布局 CSS 契约', () => {
  it('右栏不滚动，中间行容纳图表内容，两个区域使用独立最小高度', () => {
    // jsdom 不计算真实布局；实际遮挡和滚动由生产 Chrome 几何验收覆盖。
    const detail = declarationsFor('.free-detail')
    expect(detail).toMatch(/--free-chart-min-height:\s*150px/)
    expect(detail).toMatch(/--free-temporary-min-height:\s*138px/)
    expect(detail).toMatch(/grid-template-rows:\s*auto minmax\(min-content,\s*1fr\) auto/)
    expect(detail).toMatch(/overflow:\s*hidden/)
    expect(detail).not.toMatch(/overflow:\s*auto/)

    expect(declarationsFor('.free-profile-overview')).toMatch(/min-height:\s*min-content/)
    const chart = declarationsFor('.free-chart .plan-chart-region > .extraction-chart-svg')
    expect(chart).toMatch(/flex:\s*1 1 0/)
    expect(chart).toMatch(/min-height:\s*var\(--free-chart-min-height\)/)
    expect(declarationsFor('.free-temporary-settings')).toMatch(/min-height:\s*var\(--free-temporary-min-height\)/)
  })

  it('901–1100px 且 521–640px 的较矮横屏使用 96px 双下限和紧凑参数', () => {
    const medium = mediaBlock('(max-width: 1100px) and (min-width: 901px) and (min-height: 521px) and (max-height: 640px)')
    const detail = declarationsFor('.free-detail', medium)
    expect(detail).toMatch(/--free-chart-min-height:\s*96px/)
    expect(detail).toMatch(/--free-temporary-min-height:\s*96px/)
    expect(detail).toMatch(/gap:\s*2px/)
    expect(declarationsFor('.free-temporary-settings', medium)).toMatch(/padding:\s*6px 8px/)
    expect(declarationsFor('.free-temporary-settings header p', medium)).toMatch(/display:\s*none/)
    expect(declarationsFor('.free-temporary-tabs', medium)).toMatch(/margin-top:\s*4px/)
    expect(declarationsFor('.free-temporary-adjustment', medium)).toMatch(/margin-top:\s*4px/)
  })

  it('现有紧凑布局保持 96px 曲线下限，极矮横屏才降为 48px', () => {
    const compact = mediaBlock('(max-width: 900px), (max-height: 520px)', '.free-detail')
    const compactDetail = declarationsFor('.free-detail', compact)
    expect(compactDetail).toMatch(/--free-chart-min-height:\s*96px/)
    expect(compactDetail).toMatch(/--free-temporary-min-height:\s*96px/)
    expect(compactDetail).toMatch(/grid-template-rows:\s*auto minmax\(min-content,\s*1fr\) auto/)
    expect(declarationsFor('.free-profile-notes.is-expanded', compact)).toMatch(/min-height:\s*44px/)
    const compactExpanded = declarationsFor('.free-detail-heading p.is-expanded', compact)
    expect(compactExpanded).toMatch(/height:\s*3\.41em/)
    expect(compactExpanded).toMatch(/overflow-y:\s*auto/)

    const short = mediaBlock('(max-height: 520px)')
    const shortDetail = declarationsFor('.free-detail', short)
    expect(shortDetail).toMatch(/--free-chart-min-height:\s*48px/)
    expect(shortDetail).toMatch(/gap:\s*0/)
    const shortTitle = declarationsFor('.free-detail-heading h2', short)
    expect(shortTitle).toMatch(/margin-top:\s*0/)
    expect(shortTitle).toMatch(/line-height:\s*1\b/)
    expect(declarationsFor('.free-profile-notes', short)).toMatch(/margin-top:\s*0/)
    expect(declarationsFor('.free-chart .plan-chart-legend', short)).toMatch(/margin:\s*2px 0/)
    expect(declarationsFor('.free-detail-heading p', short)).toMatch(/-webkit-line-clamp:\s*1\b/)
    expect(declarationsFor('.free-temporary-settings', short)).toMatch(/padding:\s*4px 8px/)
    expect(declarationsFor('.free-temporary-tabs, .free-temporary-adjustment', short)).toMatch(/margin-top:\s*2px/)
  })

  it('压缩只作用于自由创作，不覆盖编辑器的可滚动工作区', () => {
    expect(declarationsFor('.profile-editor-basics, .profile-editor-global, .profile-editor-stages')).toMatch(/overflow-y:\s*auto/)
    expect(declarationsFor('.free-chart .plan-chart-region > .extraction-chart-svg')).toBeTruthy()
  })
})
