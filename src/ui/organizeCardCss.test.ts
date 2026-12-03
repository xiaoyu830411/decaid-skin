import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function declarationsFor(selector: string, source = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = source.match(new RegExp(`(?:^|[}{])\\s*${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule: ${selector}`)
  return match[1] ?? ''
}

function section(start: string, end: string): string {
  const startAt = css.indexOf(start)
  const endAt = css.indexOf(end, startAt + start.length)
  if (startAt < 0 || endAt < 0) throw new Error(`Missing CSS section: ${start} … ${end}`)
  return css.slice(startAt, endAt)
}

describe('整理饮品卡片 CSS 源码契约', () => {
  it('名称与描述都通过单行省略保护图片空间', () => {
    // jsdom 不计算真实样式；此契约不代替浏览器或真机的布局验收。
    for (const selector of ['.organize-card-copy h2', '.organize-card-copy p']) {
      const declarations = declarationsFor(selector)
      expect(declarations).toMatch(/\boverflow:\s*hidden\b/)
      expect(declarations).toMatch(/\btext-overflow:\s*ellipsis\b/)
      expect(declarations).toMatch(/\bwhite-space:\s*nowrap\b/)
    }
  })

  it('中间横屏使用三列，保留完整英文操作名称', () => {
    expect(declarationsFor('.organize-grid')).toMatch(/grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/)
    const intermediate = section('@media (max-width: 1100px) and (min-width: 901px) and (min-height: 521px) {\n  .organize-grid {', '.organize-card {')
    expect(declarationsFor('.organize-grid', intermediate)).toMatch(/grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/)
  })
})
