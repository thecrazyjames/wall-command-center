import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

export const themes = [
  { id: 'harbor', name: 'Harbor', typeface: 'Manrope', palette: 'Mist blue and ink' },
  { id: 'citrus', name: 'Citrus', typeface: 'Fraunces', palette: 'Apricot and terracotta' },
  { id: 'canopy', name: 'Canopy', typeface: 'Outfit', palette: 'Sage and evergreen' },
  { id: 'orchid', name: 'Orchid', typeface: 'Space Grotesk', palette: 'Lilac and plum' },
  { id: 'midnight', name: 'Midnight', typeface: 'IBM Plex Mono', palette: 'Indigo and ice blue' },
] as const

export type ThemeId = typeof themes[number]['id']
export const defaultTheme: ThemeId = 'harbor'

function WindowControls() {
  const [fullScreen, setFullScreen] = useState(() => Boolean(document.fullscreenElement))
  const [notice, setNotice] = useState('')

  useEffect(() => {
    function syncFullScreen() {
      setFullScreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', syncFullScreen)
    return () => document.removeEventListener('fullscreenchange', syncFullScreen)
  }, [])

  async function toggleFullScreen() {
    setNotice('')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (document.fullscreenEnabled) await document.documentElement.requestFullscreen()
      else setNotice('Full screen is unavailable in this browser.')
    } catch {
      setNotice('Could not change full-screen mode. Try using your browser’s full-screen controls.')
    }
  }

  function closeApplication() {
    window.close()
    if (!window.closed) setNotice('Use your browser’s close control to close this window or tab.')
  }

  return <fieldset className="theme-options">
    <legend>Window</legend>
    <div className="settings-window-actions">
      <button type="button" className="primary" onClick={toggleFullScreen}>
        {fullScreen ? 'Exit full screen' : 'Full screen'}
      </button>
      <button type="button" className="quiet" onClick={closeApplication}>Close application</button>
    </div>
    {notice && <p className="widget-meta settings-note" role="status">{notice}</p>}
  </fieldset>
}

export function SettingsPage({ theme, select, children }: { theme: ThemeId; select: (theme: ThemeId) => void; children: ReactNode }) {
  return <section className="settings-page" aria-labelledby="settings-title">
    <header className="settings-heading">
      <h1 id="settings-title">Settings</h1>
    </header>
    <WindowControls />
    {children}
    <fieldset className="theme-options">
      <legend>Appearance</legend>
      <p className="widget-meta settings-note">Choose a theme for this device. Changes apply immediately.</p>
      <div className="theme-grid">
        {themes.map(option => (
          <label key={option.id} className={'theme-choice' + (option.id === theme ? ' theme-choice-selected' : '')}>
            <input type="radio" name="family-board-theme" value={option.id} checked={option.id === theme}
              aria-labelledby={'theme-name-' + option.id} aria-describedby={'theme-meta-' + option.id}
              onChange={() => select(option.id)} />
            <span className="theme-preview" data-theme={option.id} aria-hidden="true">
              <span className="theme-preview-rail">Aa</span>
              <span className="theme-preview-board"><span /><span /><span /></span>
            </span>
            <span className="theme-choice-label">
              <strong id={'theme-name-' + option.id}>{option.name}</strong>
              <span className="theme-choice-indicator" aria-hidden="true">{option.id === theme ? '✓' : ''}</span>
            </span>
            <span className="theme-choice-meta" id={'theme-meta-' + option.id}>{option.palette} · {option.typeface}</span>
          </label>
        ))}
      </div>
    </fieldset>
  </section>
}
