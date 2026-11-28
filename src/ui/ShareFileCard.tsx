import type { ReactNode } from 'react'
import { DownloadIcon } from './icons'

interface ShareFileCardProps {
  fileType: 'JSON' | 'PNG'
  fileName: string
  title?: string
  actionLabel: string
  actionAriaLabel?: string
  disabled?: boolean
  onDownload(): void
  children?: ReactNode
}

/** 单文件与历史三文件下载共用的文件卡片，不展示文件大小。 */
export function ShareFileCard({ fileType, fileName, title, actionLabel, actionAriaLabel, disabled = false, onDownload, children }: ShareFileCardProps) {
  return (
    <article className="share-file-card">
      <div className="share-file-card-copy">
        <span className="share-file-type">{fileType}</span>
        {title && <strong className="share-page-drink">{title}</strong>}
        <span className="share-page-file">{fileName}</span>
      </div>
      {children}
      <button
        type="button"
        className="text-button share-page-button"
        aria-label={actionAriaLabel}
        disabled={disabled}
        onClick={onDownload}
      >
        <DownloadIcon />{actionLabel}
      </button>
    </article>
  )
}
