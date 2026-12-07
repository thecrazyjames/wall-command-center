import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'

export const defaultWidgets = ['today', 'calendar', 'weather', 'photos', 'finances']
export type WidgetDefinition = { id: string; title: string; action: string; open: () => void; content: ReactNode; className?: string }

export function WidgetGrid({ widgets, order, onChange, quickAdd }: {
  widgets: WidgetDefinition[]; order: string[]; onChange: (order: string[]) => void; quickAdd: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [picker, setPicker] = useState(false)
  const [dragged, setDragged] = useState<string | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const hold = useRef<{ timer: number; id: string; pointer: number; x: number; y: number; active: boolean } | null>(null)
  const visible = order.flatMap(id => widgets.find(widget => widget.id === id) ?? [])
  const hidden = widgets.filter(widget => !order.includes(widget.id))
  useEffect(() => () => window.clearTimeout(hold.current?.timer), [])

  function move(id: string, next: string) {
    if (id === next || !order.includes(next)) return
    const updated = order.filter(item => item !== id)
    updated.splice(order.indexOf(next), 0, id)
    onChange(updated)
  }

  function start(event: PointerEvent<HTMLElement>, id: string) {
    if (event.button !== 0 || hold.current || (event.target as Element).closest('button,input,label,a,select,textarea')) return
    if (event.pointerType === 'touch' && !(event.target as Element).closest('.widget-grip, h2')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const pointer = event.pointerId
    const current = { timer: 0, id, pointer, x: event.clientX, y: event.clientY, active: editing }
    hold.current = current
    if (editing) {
      setDragged(id)
    } else {
      current.timer = window.setTimeout(() => {
        if (hold.current !== current) return
        current.active = true
        setEditing(true)
        setDragged(id)
      }, 450)
    }
  }

  function dropTarget(event: PointerEvent<HTMLElement>) {
    return document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-home-widget]')?.dataset.homeWidget ?? null
  }

  function track(event: PointerEvent<HTMLElement>) {
    const current = hold.current
    if (!current || current.pointer !== event.pointerId) return
    if (current.active) setTarget(dropTarget(event))
    else if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > 10) {
      window.clearTimeout(current.timer)
      hold.current = null
    }
  }

  function finish(event: PointerEvent<HTMLElement>, drop = false) {
    const current = hold.current
    if (!current || current.pointer !== event.pointerId) return
    const next = drop && current.active ? dropTarget(event) : null
    window.clearTimeout(current.timer)
    hold.current = null
    setDragged(null)
    setTarget(null)
    if (next) move(current.id, next)
  }

  return <div className="home-page">
    <div className="widget-heading home-header">
      <h1>Home</h1>
      <div className="view-picker home-actions">
        <button className="primary" type="button" onClick={quickAdd}>＋ Quick Add</button>
        <button className="quiet" onClick={() => { setEditing(!editing); setPicker(false) }}>{editing ? 'Done' : 'Edit Home'}</button>
        <button className="primary icon" aria-label="Customize Home widgets" aria-expanded={picker} onClick={() => { setPicker(!picker); setEditing(true) }}>＋</button>
      </div>
    </div>
    {picker && <section className="dashboard-widget widget-picker" aria-label="Available widgets">
      <h2>Add widgets</h2>
      <div className="view-picker">{hidden.map(widget => <button className="chip" key={widget.id} onClick={() => onChange([...order, widget.id])}>＋ {widget.title}</button>)}</div>
      {!hidden.length && <p className="widget-meta">All available widgets are on Home. Create more lists in To-dos.</p>}
    </section>}
    {editing && <p className="widget-meta home-edit-note">Drag the grip to move a widget, or use its move buttons. Tap × to remove it from Home.</p>}
    <div className={'dashboard-grid' + (editing ? ' editing-widgets' : '')}>
      {visible.map((widget, index) => <section key={widget.id}
        data-home-widget={widget.id}
        className={['dashboard-widget', widget.className ?? '', dragged === widget.id ? 'dragging-widget' : '', target === widget.id && dragged !== widget.id ? 'drop-widget' : ''].join(' ')}
        onPointerDown={event => start(event, widget.id)} onPointerMove={track}
        onPointerUp={event => finish(event, true)} onPointerCancel={finish} onLostPointerCapture={finish}>
        <div className="widget-heading">
          <div className="widget-title">{editing && <span className="widget-grip" aria-hidden="true">⠿</span>}<h2>{widget.title}</h2></div>
          {editing ? <div className="view-picker">
            <button className="quiet icon" aria-label={'Move ' + widget.title + ' earlier'} disabled={!index}
              onClick={() => move(widget.id, visible[index - 1].id)}>‹</button>
            <button className="quiet icon" aria-label={'Move ' + widget.title + ' later'} disabled={index === visible.length - 1}
              onClick={() => move(widget.id, visible[index + 1].id)}>›</button>
            <button className="quiet icon" aria-label={'Remove ' + widget.title + ' widget'}
              onClick={() => onChange(order.filter(id => id !== widget.id))}>×</button>
          </div> : <button className="quiet" onClick={widget.open}>{widget.action}</button>}
        </div>
        {widget.content}
      </section>)}
    </div>
    {!visible.length && <p className="widget-meta">Home has no widgets. Use ＋ to add one.</p>}
  </div>
}
