import { CommandBar } from './command/CommandBar'
import { ModuleHost } from './shell/ModuleHost'
import { StatusBar } from './shell/StatusBar'
import { TitleBar } from './shell/TitleBar'
import { useTheme } from './theme/useTheme'
import { useWindow } from './store'

function App(): React.JSX.Element {
  useTheme()
  const window = useWindow()
  return (
    <div className="app">
      <TitleBar />
      <ModuleHost />
      {window.commandBar && <CommandBar />}
      <StatusBar />
    </div>
  )
}

export default App
