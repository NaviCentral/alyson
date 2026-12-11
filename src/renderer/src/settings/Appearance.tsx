import { useState } from 'react'
import { TEXT_SCALE, TEXT_SIZES, type TextSize, type ThemeChoice } from '../../../shared/state'
import { dispatch, useAppState } from '../store'
import { TEXT_SIZE_LABELS, THEME_OPTIONS } from './labels'

const SWATCH_CANDLES: [string, number][] = [
  ['up', 50],
  ['down', 78],
  ['up', 42],
  ['up', 92],
  ['down', 64],
  ['up', 80]
]

// A miniature of the theme drawn with its own tokens: the swatch carries data-theme, so the
// theme's token rules apply inside it whatever the window's theme is.
function SwatchArt({ theme }: { theme: string }): React.JSX.Element {
  return (
    <span className="swatch-art" data-theme={theme}>
      <span className="swatch-accent" />
      <span className="swatch-candles">
        {SWATCH_CANDLES.map(([direction, height], i) => (
          <i key={i} className={direction} style={{ height: `${height}%` }} />
        ))}
      </span>
      <span className="swatch-text" />
    </span>
  )
}

function ThemeSwatch({ id }: { id: ThemeChoice }): React.JSX.Element {
  return (
    <span className={`theme-swatch${id === 'system' ? ' halves' : ''}`} aria-hidden="true">
      {id === 'system' ? (
        <>
          <SwatchArt theme="dark" />
          <SwatchArt theme="light" />
        </>
      ) : (
        <SwatchArt theme={id} />
      )}
    </span>
  )
}

export function Appearance(): React.JSX.Element {
  const theme = useAppState((s) => s.theme)
  const textSize = useAppState((s) => s.textSize)
  const [preview, setPreview] = useState<TextSize | null>(null)
  const shown = preview ?? textSize

  return (
    <>
      <fieldset className="setting">
        <legend>Theme</legend>
        <div className="theme-grid" role="radiogroup" aria-label="Theme">
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.id}
              role="radio"
              aria-checked={theme === option.id}
              className={`theme-card${theme === option.id ? ' active' : ''}`}
              onClick={() => dispatch({ type: 'setTheme', theme: option.id })}
            >
              <ThemeSwatch id={option.id} />
              <span className="theme-name">{option.label}</span>
              <span className="theme-hint">{option.hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="setting">
        <legend>Text size</legend>
        <div
          className="segmented text-sizes"
          role="radiogroup"
          aria-label="Text size"
          style={
            {
              '--index': TEXT_SIZES.indexOf(textSize),
              '--count': TEXT_SIZES.length
            } as React.CSSProperties
          }
          onPointerLeave={() => setPreview(null)}
          onBlur={() => setPreview(null)}
        >
          <span className="segmented-pill" aria-hidden="true" />
          {TEXT_SIZES.map((size) => (
            <button
              key={size}
              role="radio"
              aria-checked={size === textSize}
              className={size === textSize ? 'active' : ''}
              onPointerEnter={() => setPreview(size)}
              onFocus={() => setPreview(size)}
              onClick={() => dispatch({ type: 'setTextSize', size })}
            >
              {TEXT_SIZE_LABELS[size]}
              <span className="num">{Math.round(TEXT_SCALE[size] * 100)}%</span>
            </button>
          ))}
        </div>
        <p
          className="text-preview"
          style={{ fontSize: `${TEXT_SCALE[shown] / TEXT_SCALE[textSize]}rem` }}
          aria-live="polite"
        >
          <strong className="num">AAPL 231.42</strong>
          <span className="num up">▲ 1.24%</span>
          <span>{TEXT_SIZE_LABELS[shown]}: six-month chart with the 20 and 50 day averages</span>
        </p>
        <p className="setting-note">
          Text size is kept for each screen arrangement. Larger text folds panels into tabs sooner,
          so nothing is clipped.
        </p>
      </fieldset>
    </>
  )
}
