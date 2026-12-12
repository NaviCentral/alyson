import { useMemo, useState, type FormEvent } from 'react'
import {
  describeRule,
  easternTime,
  formatLevel,
  watchedPrice,
  type AlertLogEntry,
  type AlertRule,
  type AlertRuleChanges
} from '../../../shared/alerts'
import type { Quote } from '../../../shared/broker'
import { useQuotes } from '../broker/market'
import { DataTable, type Column } from '../components/DataTable'
import { PanelHeader } from '../layout/PanelHeader'
import { currentWindowId, dispatch, useWindow } from '../store'
import { formatPrice } from './format'
import { useAlerts } from './useAlerts'
import './AlertsPanel.css'

const update = (id: string, changes: AlertRuleChanges): void =>
  void window.api.alerts.update(id, changes).catch(console.error)

const remove = (id: string): void => void window.api.alerts.remove(id).catch(console.error)

const EASTERN_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric'
})

const firedAt = (ms: number): string => `${EASTERN_DAY.format(ms)} ${easternTime(ms)}`

interface Segment<T extends string> {
  value: T
  label: string
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string
  options: Segment<T>[]
  value: T
  onChange(value: T): void
}): React.JSX.Element {
  return (
    <span className="alert-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </span>
  )
}

function AddAlert({ focused }: { focused: string | null }): React.JSX.Element {
  const [symbol, setSymbol] = useState('')
  const [condition, setCondition] = useState<AlertRule['condition']>('above')
  const [level, setLevel] = useState('')
  const [price, setPrice] = useState<AlertRule['price']>('last')
  const [repeat, setRepeat] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const target = symbol.trim() || focused || ''
  const value = Number(level)
  const ready = target !== '' && level.trim() !== '' && Number.isFinite(value) && value > 0

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (!ready) return
    window.api.alerts
      .add({ symbol: target, condition, level: value, price, once: !repeat })
      .then((problem) => {
        setError(problem)
        if (!problem) setLevel('')
      })
      .catch((e: Error) => setError(e.message))
  }

  return (
    <form className="alert-form" onSubmit={submit}>
      <div className="alert-form-row">
        <input
          className="alert-input alert-symbol"
          aria-label="Symbol"
          placeholder={focused ?? 'Symbol'}
          spellCheck={false}
          autoComplete="off"
          maxLength={10}
          value={symbol}
          onChange={(e) => setSymbol(e.target.value.toUpperCase())}
        />
        <Segmented<AlertRule['condition']>
          label="Condition"
          options={[
            { value: 'above', label: 'Above' },
            { value: 'below', label: 'Below' }
          ]}
          value={condition}
          onChange={setCondition}
        />
        <input
          className="alert-input alert-level"
          aria-label="Level"
          placeholder="Level"
          inputMode="decimal"
          autoComplete="off"
          value={level}
          onChange={(e) => setLevel(e.target.value.replace(/[^\d.]/g, ''))}
        />
      </div>
      <div className="alert-form-row">
        <Segmented<AlertRule['price']>
          label="Price"
          options={[
            { value: 'last', label: 'Last' },
            { value: 'mid', label: 'Mid' }
          ]}
          value={price}
          onChange={setPrice}
        />
        <label className="alert-repeat">
          <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
          Repeat
        </label>
        <button type="submit" className="alert-add" disabled={!ready}>
          Add alert
        </button>
      </div>
      <p className={error ? 'alert-hint error' : 'alert-hint'} role={error ? 'alert' : undefined}>
        {error ??
          'Fires when the price crosses the level. If it is already past the level, the alert waits for it to come back and cross.'}
      </p>
    </form>
  )
}

// Drawn with the settings dialog's switch styles.
function Switch({ rule }: { rule: AlertRule }): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      className={`switch${rule.active ? ' on' : ''}`}
      aria-checked={rule.active}
      aria-label={describeRule(rule)}
      onClick={(e) => {
        e.stopPropagation()
        update(rule.id, { active: !rule.active })
      }}
    >
      <span className="switch-knob" />
    </button>
  )
}

interface RuleRow {
  rule: AlertRule
  quote: Quote | undefined
}

const dim = (rule: AlertRule): string | undefined => (rule.active ? undefined : 'off')

const RULE_COLUMNS: Column<RuleRow>[] = [
  {
    id: 'on',
    header: 'On',
    priority: 99,
    render: ({ rule }) => <Switch rule={rule} />
  },
  {
    id: 'symbol',
    header: 'Symbol',
    priority: 100,
    render: ({ rule }) => <span className={rule.active ? 'sym' : 'sym off'}>{rule.symbol}</span>
  },
  {
    id: 'rule',
    header: 'Level',
    priority: 98,
    render: ({ rule }) => (
      <span className={dim(rule)}>
        <span className="alert-condition">{rule.condition}</span>{' '}
        <span className="num">{formatLevel(rule.level)}</span>
      </span>
    )
  },
  {
    id: 'kind',
    header: 'Watches',
    priority: 70,
    render: ({ rule }) => (
      <span className={dim(rule)}>
        {rule.price === 'mid' ? 'Mid' : 'Last'} · {rule.once ? 'once' : 'repeat'}
      </span>
    )
  },
  {
    id: 'now',
    header: 'Now',
    priority: 40,
    numeric: true,
    render: ({ rule, quote }) => {
      const price = quote && watchedPrice(quote, rule.price)
      return price ? formatPrice(price) : '–'
    }
  },
  {
    id: 'delete',
    header: '',
    priority: 97,
    numeric: true,
    render: ({ rule }) => (
      <button
        type="button"
        className="alert-delete"
        aria-label={`Delete ${describeRule(rule)}`}
        title="Delete"
        onClick={(e) => {
          e.stopPropagation()
          remove(rule.id)
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 7l10 10M17 7 7 17" />
        </svg>
      </button>
    )
  }
]

function logColumns(fresh: number | null): Column<AlertLogEntry>[] {
  // Only the firing that just arrived slides in; rows already shown never move.
  const cell = (entry: AlertLogEntry, content: React.ReactNode): React.ReactNode =>
    entry.id === fresh ? <span className="alert-fresh">{content}</span> : content
  return [
    {
      id: 'at',
      header: 'Fired (ET)',
      priority: 100,
      render: (e) => cell(e, <span className="num">{firedAt(e.at)}</span>)
    },
    {
      id: 'alert',
      header: 'Alert',
      priority: 90,
      render: (e) => cell(e, describeRule(e))
    },
    {
      id: 'price',
      header: 'Price',
      priority: 80,
      numeric: true,
      render: (e) => cell(e, formatLevel(e.price))
    }
  ]
}

export function AlertsPanel(): React.JSX.Element {
  const { rules, log, fresh } = useAlerts()
  const focused = useWindow().focusedSymbol
  const quotes = useQuotes([...new Set(rules.map((r) => r.symbol))])
  const active = rules.filter((r) => r.active).length
  const logCols = useMemo(() => logColumns(fresh), [fresh])

  return (
    <div className="alerts-panel">
      <PanelHeader sub={rules.length ? `${active} on` : undefined} />
      <AddAlert focused={focused} />
      <div className="alerts-rules">
        <DataTable
          columns={RULE_COLUMNS}
          rows={rules.map((rule) => ({ rule, quote: quotes[rule.symbol] }))}
          rowKey={(row) => row.rule.id}
          onSelect={(id) => {
            const rule = rules.find((r) => r.id === id)
            if (rule)
              dispatch({ type: 'focusSymbol', window: currentWindowId(), symbol: rule.symbol })
          }}
          empty={
            <p className="alerts-none">
              No alerts yet. Add one above, or type <kbd>SPY ALERT &gt; 600</kbd> in the command
              bar.
            </p>
          }
          label="Alert rules"
        />
      </div>
      <div className="alerts-log">
        <DataTable
          columns={logCols}
          rows={log}
          rowKey={(e) => String(e.id)}
          selected={fresh === null ? null : String(fresh)}
          empty={<p className="alerts-none">Nothing has fired yet.</p>}
          label="Alert log"
        />
      </div>
    </div>
  )
}
