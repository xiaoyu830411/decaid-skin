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

describe('范围箭头右移 CSS 契约', () => {
  it('只把箭头与 64×64 触控区右移 16px，不改变曲线视口尺寸', () => {
    const arrow = declarationsFor('.chart-range-arrow')
    expect(arrow).toMatch(/right:\s*-16px/)
    expect(arrow).toMatch(/width:\s*64px/)
    expect(arrow).toMatch(/height:\s*64px/)
    expect(arrow).toMatch(/transform:\s*translateY\(-50%\)/)

    const viewport = declarationsFor('.chart-range-viewport')
    expect(viewport).toMatch(/width:\s*100%/)
    expect(viewport).toMatch(/height:\s*100%/)
    expect(viewport).not.toContain('calc(')
  })
})
