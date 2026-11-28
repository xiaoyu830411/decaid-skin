import { describe, it, expect, vi } from 'vitest'
import { createLogger, type LogSink, type LogEntry } from './logger'

function collectingSink(): { sink: LogSink; entries: LogEntry[] } {
  const entries: LogEntry[] = []
  return { sink: { write: (e) => entries.push(e) }, entries }
}

describe('logger 分级', () => {
  it('低于最小级别的日志被丢弃', () => {
    const { sink, entries } = collectingSink()
    const log = createLogger('info', sink)
    log.debug('hidden')
    log.info('shown')
    expect(entries.map((e) => e.message)).toEqual(['shown'])
  })

  it('warn/error 在 info 级别下保留', () => {
    const { sink, entries } = collectingSink()
    const log = createLogger('info', sink)
    log.warn('w')
    log.error('e')
    expect(entries).toHaveLength(2)
  })

  it('条目带级别、时间戳与上下文', () => {
    const { sink, entries } = collectingSink()
    const log = createLogger('debug', sink)
    log.error('boom', { state: 'needsWater' })
    const e = entries[0]
    expect(e.level).toBe('error')
    expect(e.message).toBe('boom')
    expect(e.context).toEqual({ state: 'needsWater' })
    expect(typeof e.timestamp).toBe('number')
  })

  it('console sink 输出含级别与消息', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const log = createLogger('debug')
    log.error('boom', { a: 1 })
    expect(err).toHaveBeenCalled()
    const text = String(err.mock.calls[0]?.[0])
    expect(text).toContain('error')
    expect(text).toContain('boom')
    err.mockRestore()
  })
})
