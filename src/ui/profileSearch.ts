import type { ProfileRecord } from '../decaid/client'
import { displayProfileTitle } from './profileDisplay'
import { profileTags } from './profileTags'

export function filterProfilesBySearch(
  records: readonly ProfileRecord[],
  query: string,
  language: string,
  translate: (key: string) => string,
): ProfileRecord[] {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  if (!normalizedQuery) return [...records]
  return records.filter((record) => [
    record.profile.title,
    displayProfileTitle(record, language),
    record.profile.notes,
    record.metadata?.easyModeCategory ?? '',
    record.profile.beverage_type,
    translate(`wizard.beverage.${record.profile.beverage_type}`),
    ...profileTags(record),
  ].join(' ').toLocaleLowerCase().includes(normalizedQuery))
}
