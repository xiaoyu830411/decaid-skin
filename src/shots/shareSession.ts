const TOKEN = /^[0-9a-f]{32}$/

export function isHistoryShareToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN.test(value)
}

export function buildHistoryShareDownloadUrl(input: { localIp: string; port: number; token: string }): string | null {
  const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(input.localIp)?.slice(1).map(Number)
  if (!octets || octets.some((octet) => octet < 0 || octet > 255) || input.localIp === '0.0.0.0'
    || !Number.isInteger(input.port) || input.port < 1 || input.port > 65535
    || !isHistoryShareToken(input.token)) return null
  return `http://${input.localIp}:${input.port}/?historyShare=${encodeURIComponent(input.token)}`
}
