import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { departureOptions, frameMinuteOptions } from './display-settings'
import type { DisplaySettings } from './display-settings'
import type { useFullscreen } from './fullscreen'
import { Spinner } from './loading-status'
import { boardNameLimit } from './household-types'

export const themes = [
  { id: 'harbor', name: 'Harbor', typeface: 'Manrope', palette: 'Mist blue and ink' },
  { id: 'monogram', name: 'Family Monogram', typeface: 'Fraunces', palette: 'Parchment, oxblood, and brass' },
  { id: 'citrus', name: 'Citrus', typeface: 'Fraunces', palette: 'Apricot and terracotta' },
  { id: 'canopy', name: 'Canopy', typeface: 'Outfit', palette: 'Sage and evergreen' },
  { id: 'orchid', name: 'Orchid', typeface: 'Space Grotesk', palette: 'Lilac and plum' },
  { id: 'midnight', name: 'Midnight', typeface: 'IBM Plex Mono', palette: 'Indigo and ice blue' },
  { id: 'tech', name: 'Tech', typeface: 'Space Grotesk and IBM Plex Mono', palette: 'Charcoal, signal cyan, violet, and amber' },
  { id: 'christmas', name: 'Christmas', typeface: 'Fraunces and Outfit', palette: 'Evergreen, cranberry, and gold' },
] as const

export type ThemeId = typeof themes[number]['id']
export const defaultTheme: ThemeId = 'harbor'

function WindowControls({ fullscreen }: { fullscreen: ReturnType<typeof useFullscreen> }) {
  const [notice, setNotice] = useState('')

  function closeApplication() {
    window.close()
    if (!window.closed) setNotice('Use your browser’s close control to close this window or tab.')
  }

  return <fieldset className="theme-options">
    <legend>Window</legend>
    <div className="settings-window-actions">
      <button type="button" className="primary" aria-disabled={fullscreen.busy} onClick={() => { setNotice(''); void fullscreen.toggle() }}>
        {fullscreen.busy && <Spinner />}{fullscreen.label}
      </button>
      <button type="button" className="quiet" onClick={closeApplication}>Close application</button>
    </div>
    {(notice || fullscreen.notice) && <p className="widget-meta settings-note" role="status">{notice || fullscreen.notice}</p>}
  </fieldset>
}

function TouchTest() {
  const [report, setReport] = useState('')
  const contact = useRef('')
  return <details className="household-panel">
    <summary>Touch test</summary>
    <p className="widget-meta">Tap each target with your finger. The box below reports contact and completed taps.</p>
    <div className="touch-test-targets">
      {['Content edge', 'Center', 'Sidebar side'].map(target => <button className="quiet" type="button" key={target}
        onPointerDown={event => {
          contact.current = event.pointerType
          setReport(event.pointerType === 'touch' ? 'Finger contact detected at ' + target + '.' : 'Mouse or pen contact detected at ' + target + '.')
        }}
        onPointerCancel={() => {
          contact.current = ''
          setReport('Contact at ' + target + ' was cancelled before the tap completed.')
        }}
        onClick={event => {
          const touch = contact.current === 'touch'
          contact.current = ''
          setReport((event.detail === 0 ? 'Keyboard activation' : touch ? 'Touch tap received' : 'Click received') + ' at ' + target + '.')
        }}>{target}</button>)}
    </div>
    <p className="touch-test-report" role="status">{report || 'Waiting for input.'}</p>
  </details>
}

function DisplayControls({ display, update }: { display: DisplaySettings; update: (settings: DisplaySettings) => void }) {
  return <>
    <fieldset className="theme-options">
      <legend>Photo frame</legend>
      <div className="display-fields">
        <label>Start after idle time<select value={display.frameMinutes} onChange={event => update({ ...display, frameMinutes: Number(event.target.value) })}>
          {frameMinuteOptions.map(minutes => <option key={minutes} value={minutes}>{minutes ? minutes + ' minutes' : 'Off'}</option>)}
        </select></label>
        <label>Dim from<input type="time" value={display.quietStart} onChange={event => update({ ...display, quietStart: event.target.value })} /></label>
        <label>Dim until<input type="time" value={display.quietEnd} onChange={event => update({ ...display, quietEnd: event.target.value })} /></label>
      </div>
      <p className="widget-meta settings-note">Set both times to dim the slideshow during quiet hours.</p>
    </fieldset>
    <fieldset className="theme-options">
      <legend>Next Up</legend>
      <div className="display-fields">
        <label>Leave-by buffer<select value={display.departureMinutes} onChange={event => update({ ...display, departureMinutes: Number(event.target.value) })}>
          {departureOptions.map(minutes => <option key={minutes} value={minutes}>{minutes ? minutes + ' minutes' : 'Off'}</option>)}
        </select></label>
      </div>
      <p className="widget-meta settings-note">Shows a fixed departure buffer for timed events with an in-person location.</p>
    </fieldset>
  </>
}

function BoardNameSettings({ name, ready, save }: {
  name: string; ready: boolean; save: (name: string) => Promise<void>
}) {
  const [draft, setDraft] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const next = (draft ?? name).trim()

  return <form onSubmit={async event => {
    event.preventDefault()
    if (!ready || saving || !next || next.length > boardNameLimit || next === name) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await save(next)
      setDraft(undefined)
      setNotice('Board name saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the board name.')
    } finally {
      setSaving(false)
    }
  }}>
    <fieldset className="theme-options" disabled={!ready || saving}>
      <legend>Board name</legend>
      <div className="display-fields board-name-fields">
        <label>Family board name<input value={draft ?? name} maxLength={boardNameLimit} required aria-describedby="board-name-limit"
          onChange={event => { setDraft(event.target.value); setNotice(''); setError('') }} /></label>
        <button type="submit" className="primary" disabled={!next || next.length > boardNameLimit || next === name}>{saving ? 'Saving…' : 'Save name'}</button>
      </div>
      <p id="board-name-limit" className="widget-meta settings-note">Use up to {boardNameLimit} characters.</p>
      {error && <p className="widget-meta settings-note" role="alert">{error}</p>}
      {notice && <p className="widget-meta settings-note" role="status">{notice}</p>}
    </fieldset>
  </form>
}

export function SettingsPage({ theme, select, display, updateDisplay, fullscreen, children, boardName, monogram, boardReady, saveBoardName }: {
  theme: ThemeId; select: (theme: ThemeId) => void; display: DisplaySettings
  updateDisplay: (settings: DisplaySettings) => void; fullscreen: ReturnType<typeof useFullscreen>; children: ReactNode
  boardName: string; monogram: string; boardReady: boolean; saveBoardName: (name: string) => Promise<void>
}) {
  return <section className="settings-page" aria-labelledby="settings-title">
    <header className="settings-heading">
      <h1 id="settings-title">Settings</h1>
    </header>
    <BoardNameSettings name={boardName} ready={boardReady} save={saveBoardName} />
    <WindowControls fullscreen={fullscreen} />
    <TouchTest />
    {children}
    <DisplayControls display={display} update={updateDisplay} />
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
              <span className="theme-preview-rail">{option.id === 'monogram' ? <span className="preview-monogram">{monogram}</span> : 'Aa'}</span>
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
