import { describe, expect, it } from 'vitest'
import { resolvePhoneRoute } from './phoneRoute'

describe('手机独立页面路由', () => {
  it('识别既有分享、手机录入和新的历史文件分享入口', () => {
    expect(resolvePhoneRoute('?share=drink-token')).toEqual({ kind: 'share', token: 'drink-token' })
    expect(resolvePhoneRoute('?entry=entry-token')).toEqual({ kind: 'entry', token: 'entry-token' })
    expect(resolvePhoneRoute('?historyShare=0123456789abcdef0123456789abcdef')).toEqual({
      kind: 'historyShare',
      token: '0123456789abcdef0123456789abcdef',
    })
    expect(resolvePhoneRoute('?historyShare=')).toBeNull()
    expect(resolvePhoneRoute('')).toBeNull()
  })
})
