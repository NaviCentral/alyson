import { useMemo, useState, type FormEvent } from 'react'
import {
  RANGES,
  type ChartSpec,
  type ChartStyle,
  type DerivedLine,
  type SessionLine
} from '../../../shared/chart'
import {
  MAX_LINES,
  NEW_LINE,
  canOverlay,
  changeChart,
  readLine,
  type ChartSettings,
  type LineDraft
} from '../../../shared/editing'
import { MAX_DESCRIPTION, type ChartTemplate, type NewLibraryItem } from '../../../shared/library'
import type { ModuleId } from '../../../shared/state'
import { PanelHeader } from '../layout/PanelHeader'
import { draftOf, getDraft, setDraft, targetChart, useDraft } from '../library/builderDraft'
import { CloseIcon, Segmented, StatusLine, type Status } from '../library/controls'
import { barsOf, describeChart, MODULE_NAMES } from '../library/describe'
import { dispatch, useWindow } from '../store'
import { getLibrary, useLibrary } from '../useLibrary'
import { ChartBody } from './ChartPanel'
import { seriesVar } from './chartData'
import './BuilderPanel.css'

// Named as the chart's legend names them.
const LINE_KINDS: { kind: DerivedLine['kind']; label: string }[] = [
  { kind: 'sma', label: 'MA' },
  { kind: 'ema', label: 'EMA' },
  { kind: 'band', label: 'Band' },
  { kind: 'vwap', label: 'VWAP' },
  { kind: 'median', label: 'Median' },
  { kind: 'mean', label: 'Mean' }
]

const ACROSS: { line: SessionLine; label: string }[] = [
  { line: 'median', label: 'Median' },
  { line: 'mean', label: 'Mean' }
]

const OVERLAID_RANGES = RANGES.filter(canOverlay).join(', ')

const takesLength = (kind: DerivedLine['kind']): boolean =>
  kind === 'sma' || kind === 'ema' || kind === 'band'

const where = (key: string): string => MODULE_NAMES[key.split(':')[0] as ModuleId]

function LineRow({
  line,
  index,
  problem,
  onChange,
  onRemove
}: {
  line: LineDraft
  index: number
  problem: string | null
  onChange(line: LineDraft): void
  onRemove(): void
}): React.JSX.Element {
  const n = index + 1
  return (
    <div className="builder-line">
      <i className="builder-swatch" style={{ background: seriesVar(index) }} />
      <select
        className="lib-input"
        aria-label={`Line ${n}`}
        value={line.kind}
        onChange={(e) => onChange({ ...line, kind: e.target.value as DerivedLine['kind'] })}
      >
        {LINE_KINDS.map(({ kind, label }) => (
          <option key={kind} value={kind}>
            {label}
          </option>
        ))}
      </select>
      {takesLength(line.kind) && (
        <label className="builder-num">
          <input
            className="lib-input num"
            aria-label={`Line ${n} length in bars`}
            inputMode="numeric"
            autoComplete="off"
            value={line.length}
            aria-invalid={problem?.startsWith('A length') || undefined}
            onChange={(e) => onChange({ ...line, length: e.target.value })}
          />
          <span>bars</span>
        </label>
      )}
      {line.kind === 'band' && (
        <label className="builder-num" title="Standard deviations either side of the average">
          <span>±</span>
          <input
            className="lib-input num"
            aria-label={`Line ${n} width in standard deviations`}
            inputMode="decimal"
            autoComplete="off"
            value={line.width}
            aria-invalid={problem?.startsWith('A band') || undefined}
            onChange={(e) => onChange({ ...line, width: e.target.value })}
          />
          <span>sd</span>
        </label>
      )}
      <button
        type="button"
        className="lib-icon-button"
        aria-label={`Remove line ${n}`}
        title="Remove"
        onClick={onRemove}
      >
        <CloseIcon />
      </button>
      {problem && <p className="lib-hint error builder-line-problem">{problem}</p>}
    </div>
  )
}

export function BuilderPanel(): React.JSX.Element {
  const draft = useDraft()
  const library = useLibrary()
  const focused = useWindow().focusedSymbol
  const [chartStatus, setChartStatus] = useState<Status | null>(null)
  const [saveStatus, setSaveStatus] = useState<Status | null>(null)

  const editing =
    library.find((i): i is ChartTemplate => i.kind === 'chart' && i.id === draft.editing) ?? null

  const { settings, spec, problems } = useMemo(() => {
    const read = draft.lines.map(readLine)
    const settings: ChartSettings = {
      ...draft.chart,
      derived: read.filter((l): l is DerivedLine => typeof l !== 'string')
    }
    return {
      settings,
      spec: { ...settings, symbol: null } satisfies ChartSpec,
      problems: read.map((l) => (typeof l === 'string' ? l : null))
    }
  }, [draft])
  const problem = problems.find((p) => p !== null) ?? null

  const { chart } = draft
  const overlaid = chart.grouping === 'session'
  const across = chart.across ?? ['median']

  const edit = (change: Partial<typeof draft>): void => {
    setDraft({ ...draft, ...change })
    setChartStatus(null)
    setSaveStatus(null)
  }
  const editChart = (change: Parameters<typeof changeChart>[1]): void =>
    edit({ chart: changeChart(chart, change) })

  const load = (): void => {
    const found = targetChart()
    if (!found) {
      setChartStatus({ kind: 'error', text: 'There is no chart in this window to load' })
      return
    }
    const { editing: id, name, description } = draft
    setDraft({ ...draftOf(found.chart), editing: id, name, description })
    setChartStatus({ kind: 'done', text: `Loaded the chart in ${where(found.target.key)}` })
  }

  const apply = (): void => {
    const found = targetChart()
    if (!found) {
      setChartStatus({ kind: 'error', text: 'There is no chart in this window to apply it to' })
      return
    }
    // The chart keeps its own symbol, or keeps following the focused one.
    dispatch({ type: 'updateChart', ...found.target, chart: settings })
    setChartStatus({ kind: 'done', text: `Applied to the chart in ${where(found.target.key)}` })
  }

  const save = (asNew: boolean): void => {
    if (problem) {
      setSaveStatus({ kind: 'error', text: problem })
      return
    }
    const item: NewLibraryItem = {
      kind: 'chart',
      name: draft.name.trim(),
      description: draft.description.trim(),
      chart: settings
    }
    const update = editing !== null && !asNew
    const request = update
      ? window.api.library.update(editing.id, item)
      : window.api.library.add(item)
    request
      .then((reason) => {
        if (reason) {
          setSaveStatus({ kind: 'error', text: reason })
          return
        }
        // The main process sends the new list before it answers, so the item is here with its id
        // and the builder goes on to edit it.
        const saved = getLibrary().find((i) => i.kind === 'chart' && i.name === item.name)
        if (!update && saved) setDraft({ ...getDraft(), editing: saved.id })
        setSaveStatus({ kind: 'done', text: `Saved ${item.name}` })
      })
      .catch((e: Error) => setSaveStatus({ kind: 'error', text: e.message }))
  }

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    save(false)
  }

  return (
    <div className="builder-panel">
      <PanelHeader sub={editing ? `Editing ${editing.name}` : 'New chart'} />
      <div className="builder-body">
        <div className="builder-grid">
          <form className="builder-form" onSubmit={submit}>
            <section className="builder-group">
              <span className="lib-label">Range</span>
              <Segmented
                label="Range"
                className="builder-ranges"
                options={RANGES.map((range) => ({
                  value: range,
                  label: range,
                  title: barsOf(range, changeChart(chart, { range }).interval)
                }))}
                value={chart.range}
                onChange={(range) => editChart({ range })}
              />
            </section>

            <section className="builder-group">
              <span className="lib-label">Style</span>
              <Segmented<ChartStyle>
                label="Style"
                options={[
                  { value: 'candle', label: 'Candles' },
                  { value: 'line', label: 'Line' }
                ]}
                value={chart.style}
                onChange={(style) => editChart({ style })}
              />
            </section>

            <section className="builder-group">
              <span className="lib-label">Sessions</span>
              <Segmented<ChartSettings['grouping']>
                label="Sessions"
                options={[
                  { value: 'none', label: 'One after another' },
                  {
                    value: 'session',
                    label: 'Overlaid',
                    disabled: !canOverlay(chart.range),
                    title: 'Each session over the others on one time of day'
                  }
                ]}
                value={chart.grouping}
                onChange={(grouping) => editChart({ overlay: grouping === 'session' })}
              />
              {overlaid ? (
                <div className="builder-row">
                  <span className="builder-row-label">Across them</span>
                  <span className="lib-seg" role="group" aria-label="Lines across sessions">
                    {ACROSS.map(({ line, label }) => {
                      const on = across.includes(line)
                      return (
                        <button
                          key={line}
                          type="button"
                          aria-pressed={on}
                          title={`${label} of the sessions at each time of day`}
                          onClick={() =>
                            editChart({
                              across: on ? across.filter((a) => a !== line) : [...across, line]
                            })
                          }
                        >
                          {label}
                        </button>
                      )
                    })}
                  </span>
                </div>
              ) : (
                !canOverlay(chart.range) && (
                  <p className="lib-hint">Only {OVERLAID_RANGES} can be overlaid.</p>
                )
              )}
            </section>

            <section className="builder-group">
              <span className="lib-label">Lines</span>
              {overlaid && (
                <p className="lib-hint">
                  An overlay draws only the lines across its sessions. These are drawn when the
                  sessions are not overlaid.
                </p>
              )}
              {draft.lines.map((line, i) => (
                <LineRow
                  key={i}
                  line={line}
                  index={i}
                  problem={problems[i]}
                  onChange={(next) =>
                    edit({ lines: draft.lines.map((l, j) => (j === i ? next : l)) })
                  }
                  onRemove={() => edit({ lines: draft.lines.filter((_, j) => j !== i) })}
                />
              ))}
              {draft.lines.length === 0 && !overlaid && <p className="lib-hint">No lines.</p>}
              <button
                type="button"
                className="lib-button quiet builder-add"
                disabled={draft.lines.length >= MAX_LINES}
                title={
                  draft.lines.length >= MAX_LINES
                    ? `At most ${MAX_LINES} lines, so each keeps a clear colour`
                    : undefined
                }
                onClick={() => edit({ lines: [...draft.lines, NEW_LINE] })}
              >
                Add line
              </button>
            </section>

            <section className="builder-group builder-save">
              <span className="lib-label">
                {editing ? `Chart template ${editing.name}` : 'Save as a chart template'}
              </span>
              <div className="lib-edit-row">
                <label className="lib-field lib-field-name">
                  <span className="lib-hint">Name</span>
                  <input
                    className="lib-input code"
                    value={draft.name}
                    maxLength={16}
                    placeholder="OPEN5"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(e) => edit({ name: e.target.value.toUpperCase() })}
                  />
                </label>
                <label className="lib-field lib-field-grow">
                  <span className="lib-hint">Description</span>
                  <input
                    className="lib-input"
                    value={draft.description}
                    maxLength={MAX_DESCRIPTION}
                    placeholder="What it shows"
                    onChange={(e) => edit({ description: e.target.value })}
                  />
                </label>
              </div>
              <div className="lib-actions">
                <button
                  type="submit"
                  className="lib-button primary"
                  disabled={!draft.name.trim() || problem !== null}
                >
                  {editing ? 'Save changes' : 'Save template'}
                </button>
                {editing && (
                  <>
                    <button
                      type="button"
                      className="lib-button"
                      disabled={!draft.name.trim() || problem !== null}
                      onClick={() => save(true)}
                    >
                      Save as new
                    </button>
                    <button
                      type="button"
                      className="lib-button quiet"
                      onClick={() => edit({ editing: null, name: '', description: '' })}
                    >
                      Stop editing
                    </button>
                  </>
                )}
              </div>
              <StatusLine
                status={saveStatus}
                hint="A template leaves the symbol open: type its name to show any symbol this way."
              />
            </section>
          </form>

          <div className="builder-preview">
            <div className="builder-preview-head">
              <span className="builder-preview-title">
                <strong>{focused ?? 'No symbol'}</strong>
                <span>{describeChart(settings)}</span>
              </span>
              <span className="builder-preview-tools">
                <button
                  type="button"
                  className="lib-button quiet"
                  title="Start from the chart commands go to"
                  onClick={load}
                >
                  Load from chart
                </button>
                <button
                  type="button"
                  className="lib-button"
                  title="Draw the chart commands go to this way"
                  disabled={problem !== null}
                  onClick={apply}
                >
                  Apply to chart
                </button>
              </span>
            </div>
            <StatusLine status={chartStatus} />
            <div className="builder-chart">
              <ChartBody spec={spec} symbol={focused} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
