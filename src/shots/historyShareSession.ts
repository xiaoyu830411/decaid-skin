import { createLogger } from '../logging/logger'
import { buildHistoryShareReference, type HistoryShareReference } from './historyShareReference'
import { buildHistoryShareDownloadUrl } from './shareSession'
import type { ShotChartRange } from './chartRange'

const log = createLogger('info')

export interface HistoryShareSessionClient {
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  getSystemInfo(): Promise<{ localIp: string }>
  getSkinServerStatus(): Promise<{ serving: boolean; port: number | null }>
}

export async function createHistoryShareSession(
  client: HistoryShareSessionClient,
  input: { target: 'local' | 'phone'; shotId: string; hasMeasurements: boolean; chartRange?: ShotChartRange; pageBackground?: string },
  dependencies: { createToken: () => string; now: () => number } = {
    createToken: () => {
      const bytes = crypto.getRandomValues(new Uint8Array(16))
      return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
    },
    now: () => Date.now(),
  },
): Promise<{ reference: HistoryShareReference; url: string }> {
  const token = dependencies.createToken()
  const serverStatus = await client.getSkinServerStatus()
  const systemInfo = input.target === 'phone' ? await client.getSystemInfo() : null
  if (!serverStatus.serving || serverStatus.port === null) {
    throw new Error(`skin server unavailable: ${JSON.stringify(serverStatus)}`)
  }
  const localIp = input.target === 'local' ? '127.0.0.1' : systemInfo!.localIp
  const url = buildHistoryShareDownloadUrl({ localIp, port: serverStatus.port, token })
  if (!url) throw new Error(`invalid history share address: ${localIp}:${serverStatus.port}`)
  const reference = buildHistoryShareReference({
    token, shotId: input.shotId, hasMeasurements: input.hasMeasurements, now: dependencies.now(),
    chartRange: input.chartRange,
    pageBackground: input.pageBackground,
  })
  await client.setStore('easy-mode', 'historyShare', reference)
  log.info('history share reference session created', {
    shotId: input.shotId, target: input.target, expiresAt: reference.expiresAt,
  })
  return { reference, url }
}
