import { useEffect, useState } from 'react'
import { currentWindowId, dispatch, useWindow } from '../store'
import { onUiRequest } from '../ui'
import { HelpSheet } from './HelpSheet'
import { isBarToggle } from './keys'

// Stays mounted while the command bar is hidden, so Ctrl+` can bring it back and help can open.
export function CommandLayer(): React.JSX.Element | null {
  const visible = useWindow().commandBar
  const [help, setHelp] = useState(false)

  useEffect(
    () =>
      onUiRequest((request) => {
        if (request === 'help') setHelp(true)
      }),
    []
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!isBarToggle(e)) return
      e.preventDefault()
      dispatch({ type: 'setCommandBar', window: currentWindowId(), visible: !visible })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible])

  return help ? <HelpSheet onClose={() => setHelp(false)} /> : null
}
