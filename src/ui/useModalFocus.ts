import { useEffect, useRef, type RefObject } from 'react'

interface ModalFocusOptions {
  triggerRef: RefObject<HTMLElement | null>
  onClose: () => void
  closeDisabled?: boolean
}

export function useModalFocus<T extends HTMLElement>({ triggerRef, onClose, closeDisabled = false }: ModalFocusOptions) {
  const dialogRef = useRef<T>(null)
  const closeRef = useRef(onClose)
  const closeDisabledRef = useRef(closeDisabled)
  closeRef.current = onClose
  closeDisabledRef.current = closeDisabled

  useEffect(() => {
    const handleKeyboard = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        const dialog = dialogRef.current
        // tabindex=-1 的控件（如隐藏的文件选择 input）不可 Tab 聚焦，不计入首尾循环。
        const controls = Array.from(dialog?.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), a[href], [tabindex]:not([tabindex="-1"])') ?? [])
        const first = controls[0]
        const last = controls[controls.length - 1]
        if (!first || !last) return
        const active = document.activeElement
        if (event.shiftKey && (active === first || !dialog?.contains(active))) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (active === last || !dialog?.contains(active))) {
          event.preventDefault()
          first.focus()
        }
        return
      }
      if (event.key !== 'Escape' || closeDisabledRef.current) return
      event.preventDefault()
      closeRef.current()
    }
    document.addEventListener('keydown', handleKeyboard)
    return () => {
      document.removeEventListener('keydown', handleKeyboard)
      triggerRef.current?.focus()
    }
  }, [])

  return dialogRef
}
