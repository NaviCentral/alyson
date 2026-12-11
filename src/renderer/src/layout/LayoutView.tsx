import type { LayoutNode } from '../../../shared/layout'
import type { LayoutKey } from '../../../shared/state'
import { PanelView } from '../panels/registry'
import { useAppState } from '../store'

function NodeView({ node }: { node: LayoutNode }): React.JSX.Element {
  if (node.kind === 'tabs') return <PanelView panel={node.panels[node.active]} />
  return (
    <div style={{ display: 'flex', flexDirection: node.direction, flex: 1, gap: 'var(--gap)' }}>
      {node.children.map((child, i) => (
        <div key={i} style={{ flex: node.sizes[i], display: 'flex', minWidth: 0, minHeight: 0 }}>
          <NodeView node={child} />
        </div>
      ))}
    </div>
  )
}

// Stream B replaces this stub: resizable splits, tab strips, and folding to fit.
export function LayoutView({ layoutKey }: { layoutKey: LayoutKey }): React.JSX.Element {
  const layout = useAppState((s) => s.layouts[layoutKey])
  return <main className="workspace">{layout && <NodeView node={layout} />}</main>
}
