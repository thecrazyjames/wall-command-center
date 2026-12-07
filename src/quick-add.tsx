import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, RefObject } from 'react'
import { maxGroceryText, maxNoteText } from './grocery-types'
import { parseQuickCommand, quickTaskList } from './quick-command'
import { TaskDetailsFields } from './todo-planning'
import { readTaskDetails } from './todo-details'
import { AppearanceFields } from './appearance-picker'
import type { Profile, Todo, TodoDetails, TodoList } from './household-types'
import { groceryCategories, isGroceryCategory } from './grocery-catalog'
import type { GroceryCategory } from './grocery-catalog'

type Recognition = {
  lang: string
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  abort: () => void
}

const options = {
  grocery: { label: 'Grocery item', placeholder: 'Milk, 2 cartons', limit: maxGroceryText, action: 'Add to groceries' },
  chore: { label: 'Chore name', placeholder: 'Pack school bags', limit: 120, action: 'Continue to chore' },
  note: { label: 'Note', placeholder: 'Remember the library books', limit: maxNoteText, action: 'Add family note' },
  event: { label: 'Event name', placeholder: 'Soccer practice', limit: 120, action: 'Continue to event' },
  task: { label: 'Task', placeholder: 'Sign the field trip form', limit: 160, action: 'Add shared task' },
} as const

export type QuickKind = keyof typeof options

export function QuickAddDialog({ dialog, kind, onKind, allowSwitch, saveItem, continueToEditor, lists, profiles, today, ready, saveTask }: {
  dialog: RefObject<HTMLDialogElement | null>; kind: QuickKind; onKind: (kind: QuickKind) => void; allowSwitch: boolean
  saveItem: (kind: 'grocery' | 'note', item: { id: string; text: string; category?: GroceryCategory }) => Promise<void>
  continueToEditor: (kind: 'chore' | 'event', title: string) => void
  lists: TodoList[]; profiles: Profile[]; today: Date; ready: boolean
  saveTask: (list: string, item: Todo) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [listening, setListening] = useState(false)
  const [voiceError, setVoiceError] = useState('')
  const [suggestion, setSuggestion] = useState<{ details: TodoDetails; version: number }>()
  const [appearanceVersion, setAppearanceVersion] = useState(0)
  const draft = useRef<{ id: string; text: string; kind: QuickKind } | null>(null)
  const microphone = useRef<Recognition | null>(null)
  const speech = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
  const SpeechRecognition = speech.SpeechRecognition ?? speech.webkitSpeechRecognition
  const { label, placeholder, limit, action } = options[kind]

  useEffect(() => () => {
    const active = microphone.current
    microphone.current = null
    active?.abort()
  }, [])

  function reset() {
    const active = microphone.current
    microphone.current = null
    active?.abort()
    draft.current = null
    setText('')
    setError('')
    setListening(false)
    setVoiceError('')
    setSuggestion(undefined)
    setAppearanceVersion(value => value + 1)
  }

  function reviewCommand(words: string) {
    const command = parseQuickCommand(words, today)
    if (!command) return false
    onKind(command.kind)
    setText(command.text)
    setSuggestion(previous => ({ details: { due: command.due, dueTime: command.dueTime }, version: (previous?.version ?? 0) + 1 }))
    setError('')
    setVoiceError('Review the destination and wording before saving.')
    return true
  }

  function dictate() {
    if (!SpeechRecognition || microphone.current) return
    setVoiceError('')
    const recognition = new SpeechRecognition()
    microphone.current = recognition
    recognition.lang = navigator.language
    recognition.onresult = event => {
      if (microphone.current !== recognition) return
      const words = event.results[0]?.[0]?.transcript.trim()
      if (words && allowSwitch && reviewCommand(words)) return
      if (words) setText(current => [current.trim(), words].filter(Boolean).join(' ').slice(0, limit))
    }
    recognition.onerror = () => {
      if (microphone.current !== recognition) return
      microphone.current = null
      setListening(false)
      setVoiceError('Dictation is unavailable. Type the item or use your keyboard’s microphone.')
    }
    recognition.onend = () => {
      if (microphone.current !== recognition) return
      microphone.current = null
      setListening(false)
    }
    try {
      recognition.start()
      setListening(true)
    } catch {
      microphone.current = null
      setVoiceError('Dictation is unavailable. Type the item or use your keyboard’s microphone.')
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const item = text.trim()
    if (!item || item.length > limit || saving || listening) return
    const fields = new FormData(event.currentTarget)
    if (kind === 'chore' || kind === 'event') {
      dialog.current?.close()
      continueToEditor(kind, item)
      return
    }
    if (draft.current?.text !== item || draft.current.kind !== kind) draft.current = { id: crypto.randomUUID(), text: item, kind }
    setError('')
    setSaving(true)
    try {
      const id = draft.current.id
      if (kind === 'task') {
        if (!ready) throw new Error('Wait for the shared lists to load.')
        const list = String(fields.get('list') ?? quickTaskList)
        await saveTask(list, { id, text: item, done: false, ...readTaskDetails(fields) })
      } else {
        const category = fields.get('category')
        await saveItem(kind, { id, text: item, ...(kind === 'grocery' && isGroceryCategory(category) && { category }) })
      }
      dialog.current?.close()
    } catch (problem) {
      setError(kind === 'task' && problem instanceof Error ? problem.message : 'Could not add the item. Check the connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  const field = {
    autoFocus: true, value: text, required: true, maxLength: limit, placeholder, disabled: saving,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText(event.target.value),
  }

  return <dialog ref={dialog} aria-labelledby="quick-add-title" onClose={reset}
    onCancel={event => { if (saving) event.preventDefault() }}>
    <form onSubmit={save}>
      <h2 id="quick-add-title">{allowSwitch ? 'Quick Add' : kind === 'note' ? 'Add family note' : 'Add to groceries'}</h2>
      {allowSwitch && <label>Add a<select value={kind} disabled={saving || listening} onChange={event => {
        setError('')
        setVoiceError('')
        onKind(event.target.value as QuickKind)
      }}><option value="grocery">Grocery item</option><option value="chore">Chore</option><option value="note">Family note</option>
        <option value="event">Calendar event</option><option value="task">Shared task</option></select></label>}
      <label>{label}{kind === 'note' ? <textarea rows={3} {...field} /> : <input {...field} />}</label>
      {kind === 'grocery' && <label>Category<select name="category" disabled={saving} defaultValue="">
        <option value="">Automatic</option>
        {groceryCategories.map(category => <option key={category}>{category}</option>)}
      </select></label>}
      {kind === 'task' && <>
        <label>Shared list<select name="list" disabled={saving}>
          {lists.length ? lists.map(list => <option value={list.id} key={list.id}>{list.name}</option>) :
            <option value={quickTaskList}>Family tasks (new list)</option>}
        </select></label>
        <TaskDetailsFields key={suggestion?.version ?? 0} id="quick-task" profiles={profiles} initial={suggestion?.details} disabled={saving} />
        <AppearanceFields key={appearanceVersion} disabled={saving} forTask />
      </>}
      {text.trim().length > limit && <p className="widget-meta">Shorten to {limit} characters to continue.</p>}
      {SpeechRecognition && window.isSecureContext && <button className="quiet grocery-dictate" type="button"
        onClick={dictate} disabled={listening || saving}>{listening ? 'Listening…' : allowSwitch ? 'Speak a command' : 'Dictate item'}</button>}
      {allowSwitch && <div className="quick-command">
        <p className="widget-meta">Try “Add milk to groceries” or “Remind me to sign the form Friday.”</p>
        {text.trim() && <button className="quiet" type="button" disabled={listening || saving} onClick={() => {
          if (!reviewCommand(text)) setVoiceError('Start with “Add … to groceries” or “Remind me to …”.')
        }}>Review command</button>}
      </div>}
      {voiceError && <p className="widget-meta" role="status">{voiceError}</p>}
      {error && <p className="event-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="quiet" disabled={saving} onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="primary" type="submit" disabled={!text.trim() || text.trim().length > limit || saving || listening || kind === 'task' && !ready}>{saving ? 'Adding…' : action}</button>
      </div>
    </form>
  </dialog>
}
