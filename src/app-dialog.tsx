import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'

export function AppDialog({ labelledBy, describedBy, role, close, busy = false, children }: {
  labelledBy: string; describedBy?: string; role?: 'alertdialog'; close: () => void; busy?: boolean; children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    const opener = document.activeElement
    if (!element?.open) element?.showModal()
    return () => {
      element?.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  return <dialog className="app-dialog" ref={dialog} role={role} aria-labelledby={labelledBy} aria-describedby={describedBy}
    onCancel={event => {
      if (event.target !== event.currentTarget) return
      event.preventDefault()
      if (!busy) close()
    }}>{children}</dialog>
}
