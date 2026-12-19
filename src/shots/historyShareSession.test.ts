import { describe, expect, it, vi, afterEach } from 'vitest'
import { createHistoryShareSession } from './historyShareSession'

const token = '0123456789abcdef0123456789abcdef'
const now = 1_800_000_000_000

afterEach(() => { vi.restoreAllMocks() })

function fakeClient() {
  return {
    setStore: vi.fn().mockResolvedValue(undefined),
    getSystemInfo: vi.fn().mockResolvedValue({ localIp: '192.168.1.20' }),
    getSkinServerStatus: vi.fn().mockResolvedValue({ serving: true, port: 24800 }),
  }
}

describe('历史记录引用会话', () => {
  it('手机会话只向 KV 写入小型引用，并返回同一 Skin 的局域网下载页', async () => {
    const client = fakeClient()

    const session = await createHistoryShareSession(client, {
      target: 'phone', shotId: 'shot-1', hasMeasurements: true, pageBackground: '#E2EADb',
    }, { createToken: () => token, now: () => now })

    expect(session.url).toBe(`http://192.168.1.20:24800/?historyShare=${token}`)
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'historyShare', {
      schemaVersion: 1,
      token,
      shotId: 'shot-1',
      createdAt: now,
      expiresAt: now + 600_000,
      hasMeasurements: true,
      chartRange: 'actual',
      pageBackground: '#E2EADb',
    })
    expect(JSON.stringify(vi.mocked(client.setStore).mock.calls[0][2])).not.toContain('payload')
  })

  it('本机会话使用 127.0.0.1 打开同一下载页，不读取局域网地址', async () => {
    const client = fakeClient()

    const session = await createHistoryShareSession(client, {
      target: 'local', shotId: 'shot-2', hasMeasurements: false,
    }, { createToken: () => token, now: () => now })

    expect(session.url).toBe(`http://127.0.0.1:24800/?historyShare=${token}`)
    expect(client.getSystemInfo).not.toHaveBeenCalled()
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'historyShare', expect.objectContaining({
      shotId: 'shot-2', hasMeasurements: false,
    }))
  })

  it('默认用加密随机数生成 32 位 token，并使用当前时间', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const client = fakeClient()

    const session = await createHistoryShareSession(client, {
      target: 'local', shotId: 'shot-3', hasMeasurements: true,
    })

    expect(session.reference.token).toMatch(/^[0-9a-f]{32}$/)
    expect(session.reference.createdAt).toBe(now)
    expect(session.url).toContain(session.reference.token)
  })
})
