import { useEffect, useRef, useState } from 'react'

export function useFullscreen() {
  const [active, setActive] = useState(() => Boolean(document.fullscreenElement))
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const toggling = useRef(false)

  useEffect(() => {
    function sync() { setActive(Boolean(document.fullscreenElement)) }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  async function toggle() {
    if (toggling.current) return
    toggling.current = true
    setNotice('')
    try {
      const transition = document.fullscreenElement ? document.exitFullscreen()
        : document.fullscreenEnabled ? document.documentElement.requestFullscreen() : undefined
      if (transition) {
        setBusy(true)
        await transition
        setActive(Boolean(document.fullscreenElement))
      } else setNotice('Full screen is unavailable in this browser.')
    } catch {
      setNotice('Could not change full-screen mode. Try using your browser’s full-screen controls.')
    } finally {
      toggling.current = false
      setBusy(false)
    }
  }

  return { active, notice, toggle, busy, label: busy ? 'Switching…' : active ? 'Exit full screen' : 'Full screen' }
}
