export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

export interface LogEntry {
  level: LogLevel
  message: string
  context?: Record<string, unknown>
  timestamp: number
}

export interface LogSink {
  write(entry: LogEntry): void
}

export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void
  info(message: string, context?: Record<string, unknown>): void
  warn(message: string, context?: Record<string, unknown>): void
  error(message: string, context?: Record<string, unknown>): void
}

const consoleSink: LogSink = {
  write(entry) {
    const suffix = entry.context ? ` ${JSON.stringify(entry.context)}` : ''
    const line = `[${entry.level}] ${entry.message}${suffix}`
    if (entry.level === 'error') console.error(line)
    else if (entry.level === 'warn') console.warn(line)
    else console.log(line)
  },
}

export function createLogger(minLevel: LogLevel, sink: LogSink = consoleSink): Logger {
  const emit =
    (level: LogLevel) =>
    (message: string, context?: Record<string, unknown>): void => {
      if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel]) return
      sink.write({ level, message, context, timestamp: Date.now() })
    }
  return { debug: emit('debug'), info: emit('info'), warn: emit('warn'), error: emit('error') }
}
