import { LayoutView } from '../layout/LayoutView'
import { useWindow } from '../store'

// Stream A replaces this stub with single and side-by-side views and the draggable divider.
export function ModuleHost(): React.JSX.Element {
  const window = useWindow()
  return <LayoutView layoutKey={`${window.activeModule}:full`} />
}
