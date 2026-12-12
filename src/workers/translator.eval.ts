import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { afterAll, describe, expect, it } from 'vitest'
import { DEFAULT_CHART } from '../shared/chart'
import { DEFAULT_LAYOUTS, DEFAULT_STATE, MAIN_WINDOW } from '../shared/defaults'
import type { LibraryItem, NewLibraryItem } from '../shared/library'
import { reduce } from '../shared/reducer'
import { runInput } from '../shared/run'
import { TRANSLATE_MODEL, type TranslateResult } from '../shared/translate'
import { translateText } from './translator'

// The phrase test for the command bar's translator (npm run eval:commands). It calls Claude with
// this machine's subscription login, once per phrase, so it is run by hand and never in CI.
// Set ALYSON_TRANSLATE_MODEL to try another model.

interface Phrase {
  text: string
  // Answers that count as right, judged by what they do rather than how they are written; null
  // when the app cannot do it and Claude should say so.
  expect: string[] | null
  // The window's focused symbol, NVDA unless given.
  focused?: string
}

const PHRASES: Phrase[] = [
  // Charts
  { text: "show me apple's chart for the last six months", expect: ['AAPL C 6M'] },
  { text: 'chart tesla over the past year', expect: ['TSLA C 1Y'] },
  { text: 'spy last 5 days overlaid with the median', expect: ['SPY C 5D OVER MED'] },
  {
    text: 'overlay the last five sessions of qqq with the average',
    expect: ['QQQ C 5D OVER MEAN']
  },
  { text: 'nvidia year to date as a line chart', expect: ['NVDA C YTD LINE'], focused: 'SPY' },
  { text: 'switch the chart to candles', expect: ['C CANDLE'] },
  { text: 'chart it for two years', expect: ['C 2Y'] },
  { text: 'give me a 3 month chart of microsoft', expect: ['MSFT C 3M'] },
  { text: 'show amd today', expect: ['AMD C 1D', 'AMD'] },
  { text: 'chart citigroup for a year', expect: ['$C C 1Y'] },
  { text: 'stop overlaying the sessions', expect: ['C NOOVER'] },
  { text: 'last two weeks of meta', expect: ['META C 1M'] },
  { text: 'five year chart of costco', expect: ['COST C 5Y'] },
  { text: 'show the s&p for the last month', expect: ['SPY C 1M'] },
  // Option chains
  { text: "show tesla's option chain", expect: ['TSLA OC'] },
  { text: 'open the options for apple', expect: ['AAPL OC'] },
  { text: 'what are the options on this stock', expect: ['OC'] },
  { text: 'pull up the chain for spy', expect: ['SPY OC'] },
  // Alerts
  { text: 'alert me if tesla drops below 300', expect: ['TSLA ALERT < 300'] },
  { text: 'tell me when nvda goes above 150', expect: ['NVDA ALERT > 150'] },
  { text: 'let me know every time spy crosses above 600', expect: ['SPY ALERT > 600 REPEAT'] },
  { text: 'alert on aapl under 180.50 using the mid price', expect: ['AAPL ALERT < 180.50 MID'] },
  // Whether the price must rise or fall to reach it depends on where it is now.
  { text: 'ping me once when qqq hits 520', expect: ['QQQ ALERT > 520', 'QQQ ALERT < 520'] },
  { text: 'set an alert at 95 in case amd falls that far', expect: ['AMD ALERT < 95'] },
  { text: 'alert me every time it falls under 120', expect: ['ALERT < 120 REPEAT'] },
  { text: 'show my alerts', expect: ['ALERTS'] },
  { text: 'alert me if tesla drops 5%', expect: null },
  // The app
  { text: 'switch to light mode', expect: ['THEME LIGHT'] },
  { text: 'dark theme please', expect: ['THEME DARK'] },
  { text: 'use the colorblind theme', expect: ['THEME COLORBLIND'] },
  { text: 'make the text bigger', expect: ['TEXT +'] },
  { text: 'smallest text size', expect: ['TEXT SMALLEST'] },
  { text: 'show trade and study side by side', expect: ['VIEW SPLIT'] },
  { text: 'go to the study module', expect: ['STUDY'] },
  { text: 'put study in its own window', expect: ['DETACH STUDY'] },
  { text: 'bring the study window back', expect: ['DOCK STUDY'] },
  { text: 'go full screen', expect: ['FULL'] },
  { text: 'hide the command bar', expect: ['BAR'] },
  { text: 'open settings', expect: ['SET'] },
  { text: 'what commands are there', expect: ['HELP'] },
  // The Library
  { text: 'run my morning routine on amd', expect: ['MORNING AMD'] },
  { text: 'apply the open5 template to meta', expect: ['META OPEN5'] },
  { text: 'show the library', expect: ['LIB'] },
  { text: 'save the last two commands as a macro called opening', expect: ['MACRO OPENING 2'] },
  { text: 'save this chart as a template named swing', expect: ['TEMPLATE SWING'] },
  { text: 'open the chart builder', expect: ['BUILD'] },
  { text: 'start a research conversation', expect: ['RESEARCH'] },
  // Several commands
  {
    text: "show tesla's option chain and alert me if it drops below 300",
    expect: ['TSLA OC; TSLA ALERT < 300']
  },
  {
    text: 'chart amzn for 6 months and switch to the light theme',
    expect: ['AMZN C 6M; THEME LIGHT']
  },
  { text: 'focus apple, then chart it for a year as a line', expect: ['AAPL C 1Y LINE'] },
  {
    text: '5 day overlay of spy, its option chain, and an alert above 610',
    expect: ['SPY C 5D OVER; SPY OC; SPY ALERT > 610']
  },
  // Nothing the app can do
  { text: 'buy 100 shares of apple', expect: null },
  { text: "what's the latest news on nvidia", expect: null },
  { text: 'should I sell my tesla calls', expect: null },
  { text: 'sell to close my spy puts', expect: null }
]

const item = (fields: NewLibraryItem): LibraryItem =>
  ({ id: fields.name, createdAt: 0, updatedAt: 0, ...fields }) as LibraryItem

const LIBRARY: LibraryItem[] = [
  item({
    kind: 'macro',
    name: 'MORNING',
    description: 'Five-day overlay and the option chain',
    params: [{ name: 'symbol', kind: 'symbol' }],
    steps: ['$1 C 5D OVER', '$1 OC']
  }),
  item({
    kind: 'chart',
    name: 'OPEN5',
    description: 'The open, five sessions overlaid',
    chart: { ...DEFAULT_CHART, range: '5D', interval: 'minute', grouping: 'session' }
  }),
  item({
    kind: 'layout',
    name: 'WIDE',
    description: '',
    module: 'trade',
    layout: DEFAULT_LAYOUTS['trade:full']
  })
]

// For MACRO, which saves from history.
const HISTORY = ['SPY OC', 'SPY C 5D OVER']

// What an input does: the state it leaves and what it asks the main process to save.
function meaning(input: string, focused: string): unknown {
  const state = {
    ...DEFAULT_STATE,
    windows: { main: { ...MAIN_WINDOW, focusedSymbol: focused } }
  }
  const result = runInput(input, {
    window: 'main',
    state,
    history: HISTORY,
    library: LIBRARY,
    chartTarget: () => ({ key: 'trade:full', panelId: 'trade-chart' })
  })
  if ('error' in result) return { error: result.error }
  const { actions, alerts, saves, ui } = result
  return { state: actions.reduce(reduce, state), alerts, saves, ui }
}

// The translator's own failures, as opposed to Claude saying the app cannot do it.
const FAILED = /^Claude (could not|took|ended)/

function judge(phrase: Phrase, result: TranslateResult): boolean {
  if (!phrase.expect) return !result.ok && !FAILED.test(result.error)
  if (!result.ok) return false
  const focused = phrase.focused ?? 'NVDA'
  const got = meaning(result.commands, focused)
  return phrase.expect.some((answer) => isDeepStrictEqual(meaning(answer, focused), got))
}

// Vitest keeps console output from passing tests to itself.
const say = (text: string): void => void process.stdout.write(`${text}\n`)

const percentile = (sorted: number[], p: number): number =>
  sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]

describe('translation phrase test', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'alyson-eval-'))
  afterAll(() => rmSync(dataDir, { recursive: true, force: true }))

  it('expects answers that run', () => {
    for (const phrase of PHRASES) {
      for (const answer of phrase.expect ?? []) {
        expect(meaning(answer, phrase.focused ?? 'NVDA'), answer).not.toHaveProperty('error')
      }
    }
  })

  it('translates the phrases', async () => {
    const rows: { phrase: Phrase; result: TranslateResult; ms: number; right: boolean }[] = []
    for (const phrase of PHRASES) {
      const start = performance.now()
      const result = await translateText(
        { text: phrase.text, focusedSymbol: phrase.focused ?? 'NVDA', module: 'trade' },
        LIBRARY,
        dataDir
      )
      const ms = Math.round(performance.now() - start)
      const right = judge(phrase, result)
      rows.push({ phrase, result, ms, right })
      const answer = result.ok
        ? result.commands + (result.skipped.length ? ` (skipped ${result.skipped.join('; ')})` : '')
        : `cannot: ${result.error}`
      say(`${right ? 'ok  ' : 'MISS'} ${String(ms).padStart(6)} ms  ${phrase.text}  ->  ${answer}`)
    }

    const times = rows.map((r) => r.ms).sort((a, b) => a - b)
    const right = rows.filter((r) => r.right).length
    const accuracy = right / rows.length
    say(
      [
        '',
        `Model: ${process.env.ALYSON_TRANSLATE_MODEL || TRANSLATE_MODEL}`,
        `Right: ${right} of ${rows.length} (${(accuracy * 100).toFixed(0)}%)`,
        `Latency: median ${percentile(times, 0.5)} ms, p90 ${percentile(times, 0.9)} ms, slowest ${times.at(-1)} ms`,
        ...rows
          .filter((r) => !r.right)
          .map(
            (r) =>
              `  missed: ${r.phrase.text} -> ${r.result.ok ? r.result.commands : r.result.error} (wanted ${r.phrase.expect?.join(' or ') ?? 'cannot'})`
          )
      ].join('\n')
    )
    // About nine in ten right is the bar the owner set before trying a larger model.
    expect(accuracy).toBeGreaterThanOrEqual(0.9)
  })
})
