import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function declarationsFor(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`(?:^|[}{/])\\s*${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule: ${selector}`)
  return match[1] ?? ''
}

describe('PlanChart 图例 CSS 契约', () => {
  it('仅独立计划预览的计划目标线样改为不透明实线', () => {
    const declarations = declarationsFor('.plan-chart-legend .legend-plan-target::before')
    expect(declarations).toMatch(/background:\s*currentColor/)
    expect(declarations).toMatch(/height:\s*2px/)
    expect(declarations).not.toContain('repeating-linear-gradient')
    expect(declarations).not.toMatch(/opacity:\s*0/)
  })
})
