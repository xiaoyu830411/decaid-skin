import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

interface FreeProfileNotesProps {
  profileId: string
  notes: string
}

export function FreeProfileNotes({ profileId, notes }: FreeProfileNotesProps) {
  const { t } = useTranslation()
  const notesId = useId()
  const paragraphRef = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)

  useEffect(() => {
    setExpanded(false)
    setOverflowing(false)
  }, [profileId, notes])

  useEffect(() => {
    const paragraph = paragraphRef.current
    if (!paragraph || expanded) return
    const measure = () => setOverflowing(paragraph.scrollHeight > paragraph.clientHeight + 1)
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(paragraph)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [expanded, profileId, notes])

  return <div className={`free-profile-notes${overflowing ? ' has-overflow' : ''}${expanded ? ' is-expanded' : ''}`}>
    <p id={notesId} ref={paragraphRef} className={expanded ? 'is-expanded' : ''}>{notes}</p>
    {overflowing && <button
      type="button"
      className="free-profile-notes-toggle"
      aria-label={t(expanded ? 'free.collapseNotes' : 'free.expandNotes')}
      aria-controls={notesId}
      aria-expanded={expanded}
      onClick={() => setExpanded((value) => !value)}
    >{t(expanded ? 'free.collapse' : 'free.expand')}</button>}
  </div>
}
