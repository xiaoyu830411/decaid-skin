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

function section(start: string, end: string): string {
  const startAt = css.indexOf(start)
  const endAt = css.indexOf(end, startAt + start.length)
  if (startAt < 0 || endAt < 0) throw new Error(`Missing CSS section: ${start} … ${end}`)
  return css.slice(startAt, endAt)
}

describe('Free Brew 底栏 CSS 源码契约', () => {
  it('中间横屏固定保存提示宽度，两侧完整操作不被压缩，长提示只增加高度', () => {
    // jsdom 不计算真实布局；此契约不代替 1024×720 浏览器截图验收。
    expect(declarationsFor('.free-save-notice')).toMatch(/max-width:\s*58%/)
    const intermediate = section(
      '@media (max-width: 1100px) and (min-width: 901px) and (min-height: 521px) {\n  .free-footer {',
      '.library-backdrop.profile-editor-backdrop',
    )

    const footer = declarationsFor('.free-footer', intermediate)
    expect(footer).toMatch(/flex-basis:\s*auto/)
    expect(footer).toMatch(/min-height:\s*72px/)

    const notice = declarationsFor('.free-footer .free-save-notice', intermediate)
    expect(notice).toMatch(/flex:\s*0 0 320px/)
    expect(notice).toMatch(/max-width:\s*320px/)
    expect(notice).toMatch(/overflow-wrap:\s*anywhere/)
    expect(notice).not.toMatch(/text-overflow:\s*ellipsis/)

    expect(declarationsFor('.free-footer-action, .free-footer .save-actions', intermediate)).toMatch(/flex-shrink:\s*0/)
    expect(declarationsFor('.free-footer .wizard-action', intermediate)).toMatch(/white-space:\s*nowrap/)
  })
})
