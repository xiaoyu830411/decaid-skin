import { SUPPORTED_LANGUAGES, type LanguageCode } from '../i18n/languageStore'

export interface OnboardingPreferences {
  schemaVersion: 1
  language: LanguageCode
  completed: boolean
}

const LANGUAGES = new Set<string>(SUPPORTED_LANGUAGES.map((language) => language.code))

export function parseOnboardingPreferences(value: unknown): OnboardingPreferences | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Record<string, unknown>
  if (candidate.schemaVersion !== 1) return null
  if (typeof candidate.language !== 'string' || !LANGUAGES.has(candidate.language)) return null
  if (typeof candidate.completed !== 'boolean') return null
  return {
    schemaVersion: 1,
    language: candidate.language as LanguageCode,
    completed: candidate.completed,
  }
}
