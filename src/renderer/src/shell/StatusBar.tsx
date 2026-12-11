import { useAppState } from '../store'

export function StatusBar(): React.JSX.Element {
  const theme = useAppState((s) => s.theme)
  const textSize = useAppState((s) => s.textSize)
  return (
    <footer className="statusbar">
      Theme {theme} · Text {textSize}
    </footer>
  )
}
