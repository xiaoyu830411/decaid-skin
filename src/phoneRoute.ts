export type PhoneRoute =
  | { kind: 'share' | 'entry' | 'historyShare'; token: string }

export function resolvePhoneRoute(search: string): PhoneRoute | null {
  const query = new URLSearchParams(search)
  for (const kind of ['share', 'entry', 'historyShare'] as const) {
    const token = query.get(kind)
    if (token) return { kind, token }
  }
  return null
}
