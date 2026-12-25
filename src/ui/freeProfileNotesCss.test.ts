import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function declarationsFor(selector: string, source = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = source.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule: ${selector}`)
  return match[1] ?? ''
}

describe('自由创作 Notes CSS 源码契约', () => {
  it('桌面收起固定四行，展开保持同一高度并在介绍内部滚动', () => {
    // jsdom 不计算真实布局；此契约不代替浏览器或真机视觉验收。
    const collapsed = declarationsFor('.free-detail-heading p')
    expect(collapsed).toMatch(/\bdisplay:\s*-webkit-box\b/)
    expect(collapsed).toMatch(/\bheight:\s*6\.2em\b/)
    expect(collapsed).toMatch(/\boverflow:\s*hidden\b/)
    expect(collapsed).toMatch(/-webkit-line-clamp:\s*4\b/)

    const expanded = declarationsFor('.free-detail-heading p.is-expanded')
    expect(expanded).toMatch(/\bheight:\s*6\.2em\b/)
    expect(expanded).toMatch(/\boverflow-y:\s*auto\b/)
    expect(expanded).toMatch(/-webkit-line-clamp:\s*unset\b/)
    expect(expanded).not.toMatch(/\boverflow:\s*visible\b/)

    const toggle = declarationsFor('.free-profile-notes.is-expanded .free-profile-notes-toggle')
    expect(toggle).toMatch(/position:\s*absolute/)
    expect(toggle).not.toMatch(/position:\s*static/)
  })

  it('小横屏收起状态固定两行，不沿用桌面四行', () => {
    const collapsed = [...css.matchAll(/(?:^|\})\s*\.free-detail-heading p\s*\{([^}]*)\}/g)]
      .map((match) => match[1] ?? '')
      .find((declarations) => /-webkit-line-clamp:\s*2\b/.test(declarations))
    expect(collapsed).toBeTruthy()
    expect(collapsed).toMatch(/\bheight:\s*3\.41em\b/)
    expect(collapsed).toMatch(/-webkit-line-clamp:\s*2\b/)
  })
})
