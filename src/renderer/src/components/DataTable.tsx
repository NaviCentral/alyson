import './DataTable.css'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export interface Column<Row> {
  id: string
  header: string
  // As the table narrows, the lowest-priority columns are dropped first.
  priority: number
  // Right-aligned, with fixed-width digits.
  numeric?: boolean
  render(row: Row): ReactNode
}

interface Props<Row> {
  columns: Column<Row>[]
  rows: Row[]
  rowKey(row: Row): string
  selected?: string | null
  onSelect?(key: string): void
  // Shown under the header when there are no rows.
  empty?: ReactNode
  label?: string
}

export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  selected,
  onSelect,
  empty,
  label
}: Props<Row>): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const [width, setWidth] = useState(0)
  const [hidden, setHidden] = useState<string[]>([])
  // The box width at which each hidden column last failed to fit; it comes back only when the
  // box is wider than that, so a column never flickers in and out.
  const failedAt = useRef(new Map<string, number>())

  useLayoutEffect(() => {
    const el = box.current!
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    setWidth(el.clientWidth)
    return () => observer.disconnect()
  }, [])

  const shown = columns.filter((c) => !hidden.includes(c.id))

  // Cells never wrap or truncate, so a table wider than its box means a column has to go.
  // Rows are a dependency because new values can widen a column.
  useLayoutEffect(() => {
    if (!width || !table.current) return
    const visible = columns.filter((c) => !hidden.includes(c.id))
    if (table.current.offsetWidth > width + 0.5 && visible.length > 1) {
      const drop = visible.reduce((low, c) => (c.priority <= low.priority ? c : low))
      failedAt.current.set(drop.id, width)
      setHidden((h) => [...h, drop.id])
    } else {
      const back = hidden.findLast((id) => columns.some((c) => c.id === id))
      if (back && width > (failedAt.current.get(back) ?? 0)) {
        setHidden((h) => h.filter((id) => id !== back))
      }
    }
  }, [width, hidden, columns, rows])

  return (
    <div className="data-table" ref={box}>
      <table ref={table} aria-label={label}>
        <thead>
          <tr>
            {shown.map((c) => (
              <th key={c.id} className={c.numeric ? 'numeric' : undefined} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row)
            return (
              <tr
                key={key}
                className={key === selected ? 'selected' : undefined}
                onClick={onSelect && (() => onSelect(key))}
              >
                {shown.map((c) => (
                  <td key={c.id} className={c.numeric ? 'numeric num' : undefined}>
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      {!rows.length && empty && <div className="data-table-empty">{empty}</div>}
    </div>
  )
}
