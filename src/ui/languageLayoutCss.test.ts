import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function declarationsFor(selector: string, source = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = source.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule: ${selector}`)
  return match[1] ?? ''
}

function section(start: string, end: string): string {
  const startAt = css.indexOf(start)
  const endAt = css.indexOf(end, startAt + start.length)
  if (startAt < 0 || endAt < 0) throw new Error(`Missing CSS section: ${start} … ${end}`)
  return css.slice(startAt, endAt)
}

const short = section('@media (max-height: 760px)', '@media (max-width: 900px), (max-height: 520px)')
const compact = section('@media (max-width: 900px), (max-height: 520px) {\n  :root {', '@media (max-height: 430px)')

describe('语言页与主页顶栏 CSS 源码契约', () => {
  it('Continue 保持右侧垂直居中，语言栏按按钮宽度与明确间隙双侧预留', () => {
    // jsdom 不计算真实布局；此契约不代替约定视口的浏览器截图验收。
    const action = declarationsFor('.onboarding-next')
    expect(action).toMatch(/\bposition:\s*absolute\b/)
    expect(action).toMatch(/\btop:\s*50%/)
    expect(action).toMatch(/\btransform:\s*translateY\(-50%\)/)
    expect(action).toMatch(/\bmin-width:\s*var\(--touch\)/)
    expect(action).toMatch(/\bmin-height:\s*var\(--touch\)/)
    expect(action).toMatch(/\bfont-size:\s*18px/)

    const shell = declarationsFor('.language-shell')
    expect(shell).toContain('--language-action-inset: clamp(64px, 10vw, 144px)')
    expect(shell).toContain('--language-action-width: 124px')
    expect(shell).toContain('--language-gap: 24px')
    expect(declarationsFor('.onboarding-language-next')).toMatch(/\bright:\s*var\(--language-action-inset\)/)

    const content = declarationsFor('.language-content')
    expect(content).toContain('width: min(600px, calc(100vw - 2 * (var(--language-action-inset) + var(--language-action-width) + var(--language-gap))))')
    expect(content).toMatch(/\bmin-width:\s*0/)
    expect(declarationsFor('.language-list button > span')).toMatch(/\bfont-size:\s*23px/)
  })

  it('紧凑横屏继续缩宽并降档字号，但不缩小触控区域或低于可读下限', () => {
    const shell = declarationsFor('.language-shell', compact)
    expect(shell).toContain('--language-action-inset: clamp(56px, 8vw, 96px)')
    expect(shell).toContain('--language-action-width: 100px')
    expect(shell).toContain('--language-gap: 16px')

    const content = declarationsFor('.language-content', compact)
    expect(content).toContain('width: min(480px, calc(100vw - 2 * (var(--language-action-inset) + var(--language-action-width) + var(--language-gap))))')
    expect(declarationsFor('.onboarding-next', compact)).toMatch(/\bfont-size:\s*14px/)
    expect(declarationsFor('.language-list button', compact)).toMatch(/\bmin-height:\s*var\(--touch\)/)
    expect(declarationsFor('.language-list button > span', compact)).toMatch(/\bfont-size:\s*20px/)
  })

  it('首页与 en/中 共用顶部和右侧间距，较矮与紧凑视口只改变共享变量', () => {
    const root = declarationsFor(':root')
    expect(root).toContain('--home-top-inset: 16px')
    expect(root).toContain('--home-right-inset: 20px')

    expect(declarationsFor('.home')).toMatch(/\bpadding:\s*var\(--home-top-inset\)\s+var\(--home-right-inset\)\s+18px/)
    const badge = declarationsFor('.lang-badge')
    expect(badge).toMatch(/\btop:\s*var\(--home-top-inset\)/)
    expect(badge).toMatch(/\bright:\s*var\(--home-right-inset\)/)
    expect(badge).toMatch(/\bmin-height:\s*var\(--touch\)/)

    expect(declarationsFor(':root', short)).toContain('--home-top-inset: 10px')
    expect(declarationsFor('.home', short)).toMatch(/\bpadding-top:\s*var\(--home-top-inset\)/)

    const compactRoot = declarationsFor(':root', compact)
    expect(compactRoot).toContain('--home-top-inset: 8px')
    expect(compactRoot).toContain('--home-right-inset: 10px')
    expect(declarationsFor('.home', compact)).toMatch(/\bpadding:\s*var\(--home-top-inset\)\s+var\(--home-right-inset\)/)
    expect(declarationsFor('.lang-badge', compact)).toMatch(/\btop:\s*var\(--home-top-inset\)/)
    expect(declarationsFor('.lang-badge', compact)).toMatch(/\bright:\s*var\(--home-right-inset\)/)
  })

  it('最窄横屏压缩状态摘要间距和字号，并按优先级隐藏热水', () => {
    const narrow = section('@media (max-width: 700px)', '@media (max-height: 430px)')
    expect(declarationsFor('.machine-current-temperature > strong')).toMatch(/\bflex:\s*0 0 58px/)
    expect(declarationsFor('.machine-summary', narrow)).toMatch(/\bgap:\s*4px/)
    expect(declarationsFor('.machine-summary', narrow)).toMatch(/\bpadding:\s*0 2px/)
    expect(declarationsFor('.machine-utility-setting', narrow)).toMatch(/\bgap:\s*4px/)
    expect(declarationsFor('.machine-utility-setting', narrow)).toMatch(/\bfont-size:\s*10px/)
    expect(declarationsFor('.machine-utility-setting + .machine-utility-setting', narrow)).toMatch(/\bpadding-left:\s*6px/)
    expect(declarationsFor('.machine-water-level', narrow)).toMatch(/\bgap:\s*4px/)
    expect(declarationsFor('.machine-water-level', narrow)).toMatch(/\bpadding-left:\s*6px/)
    expect(declarationsFor('.machine-water-level', narrow)).toMatch(/\bfont-size:\s*10px/)
    expect(declarationsFor('.machine-hot-water', narrow)).toMatch(/\bdisplay:\s*none/)
  })

  it('中间宽度先压缩导航，继续变窄时先隐藏蒸气', () => {
    const medium = section('@media (max-width: 1100px)', '@media (max-height: 760px)')
    const narrow = section('@media (max-width: 960px)', '@media (max-height: 760px)')
    expect(declarationsFor('.home-navigation button')).toMatch(/\bwhite-space:\s*nowrap/)
    expect(declarationsFor('.home-navigation button', medium)).toMatch(/\bpadding:\s*0 8px/)
    expect(declarationsFor('.home-primary-actions', medium)).toMatch(/\bgap:\s*12px\s*!important/)
    expect(declarationsFor('.machine-summary', medium)).toMatch(/\bgap:\s*10px/)
    expect(declarationsFor('.machine-steam', narrow)).toMatch(/\bdisplay:\s*none/)
  })

  it('饮品标签使用固定三槽或双槽，紧凑横屏继续整体隐藏', () => {
    const tags = declarationsFor('.drink-tags')
    expect(tags).toMatch(/\bdisplay:\s*grid/)
    expect(tags).toMatch(/\bgrid-template-columns:\s*repeat\(3, 60px\)/)
    expect(tags).toMatch(/\bflex:\s*0 0 192px/)
    expect(tags).toMatch(/\bheight:\s*30px/)
    expect(tags).toMatch(/\boverflow:\s*hidden/)
    expect(declarationsFor('.drink-tags.slots-2')).toMatch(/\bgrid-template-columns:\s*repeat\(2, 60px\)/)
    expect(declarationsFor('.drink-tags.slots-2')).toMatch(/\bflex:\s*0 0 126px/)
    expect(declarationsFor('.drink-tags span')).toMatch(/\bwidth:\s*60px/)
    expect(declarationsFor('.drink-tags span')).toMatch(/\bheight:\s*30px/)
    expect(declarationsFor('.drink-tags span')).toMatch(/\bwhite-space:\s*nowrap/)
    expect(declarationsFor('.drink-tags', compact)).toMatch(/\bdisplay:\s*none/)
  })
})
