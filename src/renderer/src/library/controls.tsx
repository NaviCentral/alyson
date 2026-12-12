import './controls.css'

export interface Option<T extends string> {
  value: T
  label: string
  title?: string
  disabled?: boolean
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className
}: {
  label: string
  options: Option<T>[]
  value: T | null
  onChange(value: T): void
  className?: string
}): React.JSX.Element {
  return (
    <span className={`lib-seg${className ? ` ${className}` : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          disabled={o.disabled}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </span>
  )
}

export interface Status {
  kind: 'done' | 'error'
  text: string
}

// A line under a form: what happened, why not, or a hint while nothing has.
export function StatusLine({
  status,
  hint
}: {
  status: Status | null
  hint?: React.ReactNode
}): React.JSX.Element | null {
  if (!status && !hint) return null
  return (
    <p
      className={`lib-hint${status ? ` ${status.kind}` : ''}`}
      role={status?.kind === 'error' ? 'alert' : status ? 'status' : undefined}
    >
      {status?.text ?? hint}
    </p>
  )
}

export const CloseIcon = (): React.JSX.Element => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 7l10 10M17 7 7 17" />
  </svg>
)
