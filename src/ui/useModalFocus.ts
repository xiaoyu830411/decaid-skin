import { useEffect, useRef, type RefObject } from 'react'

interface ModalFocusOptions {
  triggerRef: RefObject<HTMLElement | null>
  onClose: () => void
  closeDisabled?: boolean
  active?: boolean
  /** 上层弹窗打开时暂停本层键盘处理，但不卸载本层或恢复入口焦点。 */
  suspended?: boolean
}

export function useModalFocus<T extends HTMLElement>({ triggerRef, onClose, closeDisabled = false, active = true, suspended = false }: ModalFocusOptions) {
  const dialogRef = useRef<T>(null)
  const closeRef = useRef(onClose)
  const closeDisabledRef = useRef(closeDisabled)
  const suspendedRef = useRef(suspended)
  closeRef.current = onClose
  closeDisabledRef.current = closeDisabled
  suspendedRef.current = suspended

  useEffect(() => {
    if (!active) return
    const handleKeyboard = (event: KeyboardEvent) => {
      // 机器接管等场景只隐藏页面而不卸载，隐藏层不得继续响应全局键盘。
      if (suspendedRef.current || dialogRef.current?.closest('[hidden]')) return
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
  }, [active])

  return dialogRef
}
