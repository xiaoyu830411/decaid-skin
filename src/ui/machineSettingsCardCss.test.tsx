import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { UtilityPattern } from './UtilityPattern'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function declarationsFor(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule: ${selector}`)
  return match[1] ?? ''
}

describe('冲煮头和水位设置卡片 CSS 源码契约', () => {
  it('四卡始终同行等高，并使用统一高度的图片区域', () => {
    const grid = declarationsFor('.operation-grid')
    expect(grid).toMatch(/grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/)
    expect(grid).toMatch(/grid-auto-rows:\s*1fr/)
    expect(grid).toMatch(/align-items:\s*stretch/)

    const card = declarationsFor('.operation-card')
    expect(card).toMatch(/--utility-pattern-height:/)
    expect(card).toMatch(/grid-template-rows:\s*var\(--utility-pattern-height\) minmax\(0, 1fr\) var\(--utility-footer-height, auto\)/)
  })

  it('内容过高时允许纵向滚动，不裁切卡片底部', () => {
    // jsdom 不计算真实布局；此契约不代替浏览器或真机验收。
    expect(declarationsFor('.utility-shell .settings-content')).toMatch(/overflow-y:\s*auto/)
    expect(declarationsFor('.operation-grid')).toMatch(/margin:\s*auto 0/)
  })

  it('四卡底部统一预留三行指标，避免蒸气挤压标题空间', () => {
    const metrics = declarationsFor('.operation-card-metrics')
    expect(metrics).toMatch(/grid-template-rows:\s*repeat\(3, minmax\(1\.4em, auto\)\)/)
    expect(metrics).toMatch(/line-height:\s*1\.4/)
    expect(metrics).toMatch(/align-content:\s*center/)
  })

  it('卡片不使用跨卡 subgrid，图片与标题保持独立行', () => {
    expect(css).not.toContain('@supports (grid-template-rows: subgrid)')
    expect(css).not.toMatch(/\.operation-card\s*\{[^}]*grid-template-rows:\s*subgrid/)
  })

  it('底部指标逐行排列，设置入口位于右侧并垂直居中', () => {
    expect(declarationsFor('.operation-card-metrics')).toMatch(/display:\s*grid/)
    expect(declarationsFor('.operation-card-metric')).toMatch(/overflow-wrap:\s*anywhere/)
    const settings = declarationsFor('.operation-card-footer > .operation-card-settings')
    expect(settings).toMatch(/align-self:\s*center/)
    expect(settings).toMatch(/flex:\s*0 0 auto/)
  })

  it('所有功能图片保持原始宽高比并完整显示', () => {
    for (const type of ['hotWater', 'steam', 'flush', 'water'] as const) {
      const { container, unmount } = render(<UtilityPattern type={type} />)
      expect(container.querySelector('svg')?.getAttribute('preserveAspectRatio')).toBe('xMidYMin meet')
      unmount()
    }
  })

  it('小屏水位弹窗仍显示阈值与延迟提醒', () => {
    expect(declarationsFor('.utility-dialog-water .utility-save-hint')).toMatch(/display:\s*block/)
  })
})
