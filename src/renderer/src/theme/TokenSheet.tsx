import './token-sheet.css'
import { useAppState } from '../store'
import { useResolvedTheme } from './useTheme'

// Every token in use on one screen, for judging a theme by eye. Not mounted in the app.

const SURFACES = ['surface-0', 'surface-1', 'surface-2', 'surface-3'] as const
const STATUS = [
  ['good', '✓', 'Filled'],
  ['warning', '!', 'Paper account'],
  ['critical', '×', 'Rejected']
] as const
const SESSIONS = [1, 2, 3, 4, 5, 6] as const

// Deterministic pseudo-random walk, so captures are comparable from run to run.
function walk(seed: number, length: number): number[] {
  let x = seed
  let value = 50
  return Array.from({ length }, () => {
    x = (x * 16807) % 2147483647
    value += ((x % 1000) / 1000 - 0.48) * 6
    return value
  })
}

function Candles(): React.JSX.Element {
  const closes = walk(7, 40)
  const w = 14
  const ys = closes.flatMap((c) => [c - 5, c + 5])
  const lo = Math.min(...ys)
  const hi = Math.max(...ys)
  const y = (v: number): number => 150 - ((v - lo) / (hi - lo)) * 140
  const ma = (n: number): string =>
    closes
      .map((_, i) => {
        const part = closes.slice(Math.max(0, i - n + 1), i + 1)
        return `${i * w + w / 2},${y(part.reduce((a, b) => a + b, 0) / part.length)}`
      })
      .join(' ')
  return (
    <svg viewBox={`0 0 ${closes.length * w} 160`} className="sheet-chart">
      {[30, 70, 110, 150].map((g) => (
        <line key={g} x1={0} x2={closes.length * w} y1={g} y2={g} className="sheet-grid" />
      ))}
      {closes.map((close, i) => {
        const open = i === 0 ? close - 1 : closes[i - 1]
        const up = close >= open
        const x = i * w + w / 2
        const top = y(Math.max(open, close))
        const bottom = y(Math.min(open, close))
        const color = up ? 'var(--up)' : 'var(--down)'
        return (
          <g key={i} style={{ stroke: color }}>
            <line
              x1={x}
              x2={x}
              y1={y(Math.max(open, close) + 3)}
              y2={y(Math.min(open, close) - 3)}
            />
            <rect
              x={x - 4}
              y={top}
              width={8}
              height={Math.max(1, bottom - top)}
              style={{ fill: up ? 'transparent' : color }}
            />
          </g>
        )
      })}
      <polyline points={ma(5)} className="sheet-line" style={{ stroke: 'var(--series-1)' }} />
      <polyline points={ma(12)} className="sheet-line" style={{ stroke: 'var(--series-2)' }} />
    </svg>
  )
}

function Overlay(): React.JSX.Element {
  const sessions = SESSIONS.map((s) => walk(s * 97, 60))
  const median = sessions[0].map((_, i) => [...sessions.map((s) => s[i])].sort((a, b) => a - b)[3])
  const all = sessions.flat()
  const lo = Math.min(...all)
  const hi = Math.max(...all)
  const points = (values: number[]): string =>
    values.map((v, i) => `${i * 9},${150 - ((v - lo) / (hi - lo)) * 140}`).join(' ')
  return (
    <svg viewBox="0 0 540 160" className="sheet-chart">
      {[...SESSIONS].reverse().map((s) => (
        <polyline
          key={s}
          points={points(sessions[s - 1])}
          className="sheet-line"
          style={{ stroke: `var(--series-${s})`, opacity: `var(--series-opacity-${s})` }}
        />
      ))}
      <polyline
        points={points(median)}
        className="sheet-line sheet-derived"
        style={{ stroke: 'var(--series-derived)' }}
      />
    </svg>
  )
}

export function TokenSheet(): React.JSX.Element {
  const theme = useResolvedTheme()
  const textSize = useAppState((s) => s.textSize)
  return (
    <main className="token-sheet">
      <section className="sheet-panel">
        <h2>
          {theme} <span className="sheet-sub">text {textSize}</span>
        </h2>
        <div className="sheet-surfaces">
          {SURFACES.map((s) => (
            <div key={s} style={{ background: `var(--${s})` }}>
              <span className="sheet-label">{s}</span>
              <span style={{ color: 'var(--text-1)' }}>Primary text 1,234.56</span>
              <span style={{ color: 'var(--text-2)' }}>Secondary text</span>
              <span style={{ color: 'var(--text-3)' }}>Tertiary label</span>
              <span className="sheet-status">
                <i style={{ color: 'var(--good)' }}>+2.4%</i>
                <i style={{ color: 'var(--warning)' }}>Paper</i>
                <i style={{ color: 'var(--critical)' }}>−1.8%</i>
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="sheet-panel">
        <h2>Controls</h2>
        <div className="sheet-row">
          <button className="sheet-primary">Review order</button>
          <button className="sheet-primary sheet-focus">Focused</button>
          <div className="sheet-segmented">
            <button className="active">Trade</button>
            <button>Study</button>
          </div>
          <button className="sheet-ghost">Ghost</button>
          <button className="sheet-ghost sheet-focus">Focused</button>
        </div>
        <div className="sheet-row">
          {STATUS.map(([kind, icon, label]) => (
            <span key={kind} className="sheet-badge" style={{ color: `var(--${kind})` }}>
              <b>{icon}</b> {label}
            </span>
          ))}
          <span className="sheet-field">AAPL C 6M</span>
          <span className="sheet-field sheet-focus">Focused field</span>
        </div>
        <div className="sheet-tooltip">
          <span>Open</span>
          <span className="num">187.42</span>
          <span>Close</span>
          <span className="num">189.10</span>
        </div>
      </section>

      <section className="sheet-panel sheet-chart-panel">
        <h2>
          Candles <span className="sheet-sub">up hollow, down filled, MA 1 and 2</span>
        </h2>
        <Candles />
      </section>

      <section className="sheet-panel sheet-chart-panel">
        <h2>
          Last six sessions <span className="sheet-sub">latest strongest, median on top</span>
        </h2>
        <Overlay />
        <div className="sheet-row">
          {SESSIONS.map((s) => (
            <span key={s} className="sheet-key">
              <i
                style={{ background: `var(--series-${s})`, opacity: `var(--series-opacity-${s})` }}
              />
              {s === 1 ? 'Today' : `${s - 1} back`}
            </span>
          ))}
        </div>
      </section>
    </main>
  )
}
