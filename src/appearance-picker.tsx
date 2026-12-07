import { useState } from 'react'
import { iconGroups, icons, sharedStyleKeys, styles, taskStyleKeys } from './appearance'
import type { Appearance } from './appearance'

export function AppearanceIcon({ appearance }: { appearance?: Appearance }) {
  const icon = appearance?.icon && icons[appearance.icon]
  return icon ? <span aria-hidden="true" className="appearance-icon">{icon[0]}</span> : null
}

const groups = Object.keys(iconGroups) as Array<keyof typeof iconGroups>

export function AppearancePicker({ value, change, disabled, forTask = false }: {
  value?: Appearance; change: (appearance: Appearance) => void; disabled?: boolean; forTask?: boolean
}) {
  const [group, setGroup] = useState(() => {
    const icon = value?.icon
    return groups.find(key => icon && iconGroups[key].includes(icon)) ?? 'Favorites'
  })
  return <details className="list-options appearance-settings">
    <summary>Icon and style <AppearanceIcon appearance={value} /></summary>
    <fieldset disabled={disabled}>
      <legend>Icon</legend>
      {forTask && <div className="appearance-icon-groups" role="group" aria-label="Icon category">
        {groups.map(key => <button key={key} type="button" className="chip" aria-pressed={group === key}
          onClick={() => setGroup(key)}>{key}</button>)}
      </div>}
      <div className="appearance-icons">
        <button type="button" className="quiet" aria-pressed={!value?.icon}
          onClick={() => change({ ...value, icon: undefined })}>None</button>
        {iconGroups[forTask ? group : 'Favorites'].map(icon => <button type="button" className="quiet" key={icon}
          aria-label={icons[icon][1]} title={icons[icon][1]} aria-pressed={value?.icon === icon}
          onClick={() => change({ ...value, icon })}>{icons[icon][0]}</button>)}
      </div>
    </fieldset>
    <fieldset disabled={disabled}>
      <legend>Style</legend>
      <div className="appearance-styles">
        <button type="button" className="quiet" aria-pressed={!value?.style}
          onClick={() => change({ ...value, style: undefined })}>Default</button>
        {(forTask ? taskStyleKeys : sharedStyleKeys).map(style => <button type="button" className="quiet" key={style}
          data-appearance={style} aria-pressed={value?.style === style} onClick={() => change({ ...value, style })}>{styles[style]}</button>)}
      </div>
    </fieldset>
  </details>
}

export function AppearanceFields({ initial, disabled, forTask }: { initial?: Appearance; disabled?: boolean; forTask?: boolean }) {
  const [value, setValue] = useState(initial)
  return <>
    <AppearancePicker value={value} change={setValue} disabled={disabled} forTask={forTask} />
    <input type="hidden" name="appearance-icon" value={value?.icon ?? ''} />
    <input type="hidden" name="appearance-style" value={value?.style ?? ''} />
  </>
}
