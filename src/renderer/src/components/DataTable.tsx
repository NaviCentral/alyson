import './DataTable.css'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export interface Column<Row> {
  id: string
  header: string
  // As the table narrows, the lowest-priority columns are dropped first.
  priority: number
  // Right-aligned, with fixed-width digits.
  numeric?: boolean
  // Columns in one group are dropped and brought back together, such as a chain's two bid columns.
  group?: string
  // Added to the column's header and cells.
  className?: string
  render(row: Row): ReactNode
}

const classes = (...names: Array<string | false | undefined>): string | undefined =>
  names.filter(Boolean).join(' ') || undefined

// The column's id, with the ids of the others in its group among `columns`.
function together<Row>(columns: Column<Row>[], column: Column<Row>): string[] {
  return column.group
    ? columns.filter((c) => c.group === column.group).map((c) => c.id)
    : [column.id]
}

interface Props<Row> {
  columns: Column<Row>[]
  rows: Row[]
  rowKey(row: Row): string
  selected?: string | null
  onSelect?(key: string): void
  rowClass?(row: Row): string | undefined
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
  rowClass,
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
      const drop = together(
        visible,
        visible.reduce((low, c) => (c.priority <= low.priority ? c : low))
      )
      drop.forEach((id) => failedAt.current.set(id, width))
      setHidden((h) => [...h, ...drop])
    } else {
      const back = hidden.findLast((id) => columns.some((c) => c.id === id))
      const column = columns.find((c) => c.id === back)
      if (column && width > (failedAt.current.get(column.id) ?? 0)) {
        const ids = together(
          columns.filter((c) => hidden.includes(c.id)),
          column
        )
        setHidden((h) => h.filter((id) => !ids.includes(id)))
      }
    }
  }, [width, hidden, columns, rows])

  return (
    <div className="data-table" ref={box}>
      <table ref={table} aria-label={label}>
        <thead>
          <tr>
            {shown.map((c) => (
              <th key={c.id} className={classes(c.numeric && 'numeric', c.className)} scope="col">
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
                className={classes(key === selected && 'selected', rowClass?.(row))}
                onClick={onSelect && (() => onSelect(key))}
              >
                {shown.map((c) => (
                  <td key={c.id} className={classes(c.numeric && 'numeric num', c.className)}>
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
