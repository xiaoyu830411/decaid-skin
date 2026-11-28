import { describe, expect, it } from 'vitest'
import { buildHistoryShareDownloadUrl } from './shareSession'

describe('历史分享下载地址', () => {
  it('二维码只携带 32 位临时 token，并指向局域网手机历史下载入口', () => {
    const token = '0123456789abcdef0123456789abcdef'
    expect(buildHistoryShareDownloadUrl({ localIp: '192.168.1.8', port: 18080, token }))
      .toBe(`http://192.168.1.8:18080/?historyShare=${token}`)
    expect(buildHistoryShareDownloadUrl({ localIp: '0.0.0.0', port: 18080, token })).toBeNull()
    expect(buildHistoryShareDownloadUrl({ localIp: '192.168.1.8', port: 0, token })).toBeNull()
    expect(buildHistoryShareDownloadUrl({ localIp: '192.168.1.8', port: 18080, token: '../secret' })).toBeNull()
  })
})
