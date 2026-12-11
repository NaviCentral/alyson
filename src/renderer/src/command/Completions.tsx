import type { Suggestion } from '../../../shared/commands'

interface CompletionsProps {
  items: Suggestion[]
  selected: number
  onPick(suggestion: Suggestion): void
}

// Drawn bottom-up, so the first suggestion sits next to the input.
export function Completions({ items, selected, onPick }: CompletionsProps): React.JSX.Element {
  return (
    <ul id="cmd-suggestions" className="cmd-suggestions" role="listbox" aria-label="Suggestions">
      {items
        .map((s, i) => (
          <li
            key={`${s.kind}:${s.token}`}
            id={`cmd-suggestion-${i}`}
            role="option"
            aria-selected={i === selected}
            className={`cmd-suggestion ${s.kind}`}
            onClick={() => onPick(s)}
          >
            <span className="cmd-token">
              <mark>{s.token.slice(0, s.matched)}</mark>
              {s.token.slice(s.matched)}
            </span>
            <span className="cmd-detail">{s.detail}</span>
            <span className="cmd-tag">{s.tag}</span>
          </li>
        ))
        .reverse()}
    </ul>
  )
}
