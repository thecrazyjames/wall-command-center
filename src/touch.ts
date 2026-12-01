import { useRef } from 'react'
import type { TouchEvent } from 'react'

export function useHorizontalSwipe(onSwipe: (direction: -1 | 1) => void) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null)
  return {
    onTouchStart(event: TouchEvent<HTMLElement>) {
      const touch = event.touches[0]
      const interactive = (event.target as Element).closest('button,input,label,select,textarea,a')
      start.current = event.touches.length === 1 && !interactive
        ? { id: touch.identifier, x: touch.clientX, y: touch.clientY } : null
    },
    onTouchEnd(event: TouchEvent<HTMLElement>) {
      const origin = start.current
      start.current = null
      if (!origin || event.touches.length) return
      const touch = Array.from(event.changedTouches).find(item => item.identifier === origin.id)
      if (!touch) return
      const dx = touch.clientX - origin.x
      const dy = touch.clientY - origin.y
      if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.5) onSwipe(dx < 0 ? 1 : -1)
    },
    onTouchCancel() { start.current = null },
  }
}
