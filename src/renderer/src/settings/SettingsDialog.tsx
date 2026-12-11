import './settings.css'

import { useEffect, useRef, useState } from 'react'
import { CloseIcon } from '../shell/icons'
import { onUiRequest } from '../ui'
import { SETTINGS_SECTIONS } from './sections'

// A native modal dialog: the browser traps focus, closes it on Esc and puts focus back after.
export function SettingsDialog(): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const pressedBackdrop = useRef(false)
  const [open, setOpen] = useState(false)
  const [sectionId, setSectionId] = useState<string>()

  useEffect(
    () =>
      onUiRequest((request) => {
        if (request === 'settings') setOpen(true)
      }),
    []
  )

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const section = SETTINGS_SECTIONS.find((s) => s.id === sectionId) ?? SETTINGS_SECTIONS[0]

  return (
    <dialog
      ref={dialog}
      className="settings-dialog"
      aria-label="Settings"
      onClose={() => setOpen(false)}
      // Only a click that starts and ends on the backdrop closes, not a drag out of a field.
      onPointerDown={(event) => (pressedBackdrop.current = event.target === event.currentTarget)}
      onClick={(event) => {
        if (pressedBackdrop.current && event.target === event.currentTarget) setOpen(false)
      }}
    >
      {open && section && (
        <div className="settings-frame">
          <nav className="settings-nav" aria-label="Settings sections">
            <h2>Settings</h2>
            {SETTINGS_SECTIONS.map((s) => (
              <button
                key={s.id}
                className={s === section ? 'active' : ''}
                aria-current={s === section ? 'page' : undefined}
                onClick={() => setSectionId(s.id)}
              >
                {s.title}
              </button>
            ))}
          </nav>
          <div className="settings-body">
            <header className="settings-head">
              <h3>{section.title}</h3>
              <button
                className="icon-button"
                aria-label="Close settings"
                title="Close (Esc)"
                onClick={() => setOpen(false)}
              >
                <CloseIcon />
              </button>
            </header>
            <div className="settings-content">
              <section.Component />
            </div>
          </div>
        </div>
      )}
    </dialog>
  )
}
