import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function declarationsFor(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule: ${selector}`)
  return match[1] ?? ''
}

describe('饮品选填内容卡片 CSS 源码契约', () => {
  it('空介绍仍保留与一行内容相同的高度', () => {
    // jsdom 不计算真实布局；此契约不代替浏览器或真机验收。
    expect(declarationsFor('.drink-title p')).toMatch(/min-height:\s*1\.65em/)
    expect(declarationsFor('.drink-title p')).toMatch(/line-height:\s*1\.65/)
    expect(declarationsFor('.organize-card-copy p')).toMatch(/min-height:\s*1\.5em/)
    expect(declarationsFor('.organize-card-copy p')).toMatch(/line-height:\s*1\.5/)
  })

  it('空标签仍保留固定高度槽位', () => {
    expect(declarationsFor('.drink-tags')).toMatch(/height:\s*30px/)
  })
})
