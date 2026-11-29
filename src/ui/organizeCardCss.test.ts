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
})
