const DIRECTIONS = ['cockpit', 'editorial', 'instrument']
const SVG = 'http://www.w3.org/2000/svg'

function seeded(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rand = seeded(20261211)
const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand())

function tradingDays(end, count) {
  const days = []
  const d = new Date(end)
  while (days.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) days.unshift(new Date(d))
    d.setDate(d.getDate() - 1)
  }
  return days
}

function makeBars(count, endPrice, vol) {
  const dates = tradingDays('2026-12-11T12:00:00', count)
  const bars = []
  let close = 100
  for (const date of dates) {
    const open = close * (1 + gauss() * vol * 0.35)
    close = open * (1 + gauss() * vol + 0.0006)
    const high = Math.max(open, close) * (1 + Math.abs(gauss()) * vol * 0.45)
    const low = Math.min(open, close) * (1 - Math.abs(gauss()) * vol * 0.45)
    bars.push({ date, open, high, low, close, volume: 38e6 * (0.55 + rand() * 0.9) })
  }
  const scale = endPrice / close
  for (const b of bars) for (const k of ['open', 'high', 'low', 'close']) b[k] *= scale
  return bars
}

function movingAverage(bars, length) {
  return bars.map((_, i) =>
    i < length - 1
      ? null
      : bars.slice(i - length + 1, i + 1).reduce((s, b) => s + b.close, 0) / length
  )
}

const fmt = (n, digits = 2) =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const signed = (n, digits = 2) => (n >= 0 ? '+' : '−') + fmt(Math.abs(n), digits)
const deltaClass = (n) => (n >= 0 ? 'pos' : 'neg')

const allBars = makeBars(176, 231.42, 0.0135)
const ma20 = movingAverage(allBars, 20).slice(50)
const ma50 = movingAverage(allBars, 50).slice(50)
const bars = allBars.slice(50)

const WATCHLIST = [
  ['AAPL', 'Apple', 231.42],
  ['MSFT', 'Microsoft', 438.15],
  ['NVDA', 'NVIDIA', 151.08],
  ['AMZN', 'Amazon', 214.62],
  ['GOOGL', 'Alphabet', 182.33],
  ['META', 'Meta Platforms', 596.8],
  ['TSLA', 'Tesla', 342.1],
  ['AMD', 'AMD', 139.5],
  ['NFLX', 'Netflix', 912.3],
  ['SPY', 'S&P 500 ETF', 598.21],
  ['QQQ', 'Nasdaq 100 ETF', 521.7],
  ['IWM', 'Russell 2000 ETF', 236.4],
  ['XLE', 'Energy ETF', 91.2],
  ['TLT', '20+ Yr Treasury ETF', 92.6]
].map(([symbol, name, last]) => {
  const series = symbol === 'AAPL' ? bars.slice(-31) : makeBars(31, last, 0.014)
  const prev = series[series.length - 2].close
  return {
    symbol,
    name,
    last,
    prev,
    change: (last / prev - 1) * 100,
    closes: series.map((b) => b.close)
  }
})

const POSITIONS = [
  ['AAPL', 100, 212.35],
  ['MSFT', 50, 431.2],
  ['NVDA', 200, 118.4],
  ['SPY', 30, 571.1],
  ['AMD', 150, 152.8],
  ['TLT', 100, 95.3]
]

function sparkline(closes) {
  const w = 72
  const h = 22
  const lo = Math.min(...closes)
  const hi = Math.max(...closes)
  const pts = closes.map(
    (c, i) =>
      `${((i / (closes.length - 1)) * w).toFixed(1)},${(h - 2 - ((c - lo) / (hi - lo)) * (h - 4)).toFixed(1)}`
  )
  return `<svg class="spark" viewBox="0 0 ${w} ${h}"><path d="M${pts.join('L')}"/></svg>`
}

function renderTables() {
  document.getElementById('watchlist').innerHTML = WATCHLIST.map(
    (w) => `<tr class="${w.symbol === 'AAPL' ? 'selected' : ''}">
      <td class="sym">${w.symbol}<small>${w.name}</small></td>
      <td class="r num">${fmt(w.last)}</td>
      <td class="r num"><span class="delta ${deltaClass(w.change)}">${signed(w.change)}%</span></td>
      <td class="r">${sparkline(w.closes)}</td>
    </tr>`
  ).join('')

  let total = 0
  document.getElementById('positions').innerHTML = POSITIONS.map(([symbol, qty, cost]) => {
    const w = WATCHLIST.find((x) => x.symbol === symbol)
    const day = qty * (w.last - w.prev)
    const pl = qty * (w.last - cost)
    total += pl
    return `<tr>
      <td class="sym">${symbol}</td>
      <td class="r num">${qty}</td>
      <td class="r num">${fmt(cost)}</td>
      <td class="r num">${fmt(w.last)}</td>
      <td class="r num"><span class="delta ${deltaClass(day)}">${signed(day)}</span></td>
      <td class="r num"><span class="delta ${deltaClass(pl)}">${signed(pl)}</span></td>
      <td class="r num">${signed((w.last / cost - 1) * 100)}%</td>
    </tr>`
  }).join('')
  document.getElementById('positions-total').textContent = `Total P/L ${signed(total)}`

  const last = bars[bars.length - 1].close
  const prev = bars[bars.length - 2].close
  document.getElementById('quote-last').textContent = fmt(last)
  const change = document.getElementById('quote-change')
  change.textContent = `${signed(last - prev)} (${signed((last / prev - 1) * 100)}%)`
  change.className = `change num delta ${deltaClass(last - prev)}`
  const limit = Math.round((last - 0.05) * 100) / 100
  document.getElementById('limit-price').textContent = fmt(limit)
  document.getElementById('est-cost').textContent = fmt(limit * 100)
}

function niceTicks(lo, hi, target) {
  const raw = (hi - lo) / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)
  const ticks = []
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t)
  return ticks
}

function el(tag, attrs, parent) {
  const node = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  parent.appendChild(node)
  return node
}

function drawChart() {
  const svg = document.getElementById('chart')
  const { width, height } = svg.getBoundingClientRect()
  if (!width || !height) return
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.replaceChildren()

  const css = getComputedStyle(document.documentElement)
  const color = (name) => css.getPropertyValue(name).trim()
  const pad = { top: 40, right: 74, bottom: 30, left: 16 }
  const volH = Math.round((height - pad.top - pad.bottom) * 0.17)
  const priceH = height - pad.top - pad.bottom - volH - 18
  const plotW = width - pad.left - pad.right
  const step = plotW / bars.length
  const bodyW = Math.max(1, Math.min(10, step * 0.62))

  const values = bars
    .flatMap((b) => [b.high, b.low])
    .concat(ma20, ma50)
    .filter((v) => v !== null)
  const span = Math.max(...values) - Math.min(...values)
  const lo = Math.min(...values) - span * 0.04
  const hi = Math.max(...values) + span * 0.04
  const y = (p) => pad.top + ((hi - p) / (hi - lo)) * priceH
  const x = (i) => pad.left + step * (i + 0.5)
  const volTop = pad.top + priceH + 18
  const maxVol = Math.max(...bars.map((b) => b.volume))

  const grid = el('g', {}, svg)
  for (const t of niceTicks(lo, hi, 7)) {
    el(
      'line',
      { x1: pad.left, x2: pad.left + plotW, y1: y(t), y2: y(t), stroke: color('--grid-line') },
      grid
    )
    if (Math.abs(y(t) - y(bars[bars.length - 1].close)) < 16) continue
    const label = el(
      'text',
      { x: width - pad.right + 10, y: y(t) + 4, fill: color('--axis-text'), 'font-size': 11.5 },
      grid
    )
    label.textContent = fmt(t)
  }
  bars.forEach((b, i) => {
    if (i === 0 || b.date.getMonth() === bars[i - 1].date.getMonth()) return
    el(
      'line',
      { x1: x(i), x2: x(i), y1: pad.top, y2: volTop + volH, stroke: color('--grid-line') },
      grid
    )
    const label = el(
      'text',
      {
        x: x(i),
        y: height - 10,
        fill: color('--axis-text'),
        'font-size': 11.5,
        'text-anchor': 'middle'
      },
      grid
    )
    label.textContent = b.date.toLocaleString('en-US', { month: 'short' })
  })
  el(
    'line',
    {
      x1: pad.left,
      x2: pad.left + plotW,
      y1: volTop - 9,
      y2: volTop - 9,
      stroke: color('--border')
    },
    grid
  )

  const volume = el('g', { fill: color('--volume') }, svg)
  bars.forEach((b, i) => {
    const h = (b.volume / maxVol) * volH
    el(
      'rect',
      { x: x(i) - bodyW / 2, y: volTop + volH - h, width: bodyW, height: h, rx: 1 },
      volume
    )
  })
  const volLabel = el(
    'text',
    { x: pad.left + 4, y: volTop + 4, fill: color('--axis-text'), 'font-size': 11 },
    svg
  )
  volLabel.textContent = 'Volume'

  const candles = el('g', {}, svg)
  bars.forEach((b, i) => {
    const up = b.close >= b.open
    const c = color(up ? '--up' : '--down')
    el(
      'line',
      { x1: x(i), x2: x(i), y1: y(b.high), y2: y(b.low), stroke: c, 'stroke-width': 1 },
      candles
    )
    const top = y(Math.max(b.open, b.close))
    const h = Math.max(1, Math.abs(y(b.open) - y(b.close)))
    el(
      'rect',
      up
        ? {
            x: x(i) - bodyW / 2 + 0.6,
            y: top + 0.6,
            width: bodyW - 1.2,
            height: Math.max(0.5, h - 1.2),
            fill: color('--surface-1'),
            stroke: c,
            'stroke-width': 1.2
          }
        : { x: x(i) - bodyW / 2, y: top, width: bodyW, height: h, fill: c },
      candles
    )
  })

  for (const [series, name] of [
    [ma50, '--ma2'],
    [ma20, '--ma1']
  ]) {
    const d = series
      .map((v, i) =>
        v === null ? '' : `${i === 0 || series[i - 1] === null ? 'M' : 'L'}${x(i)},${y(v)}`
      )
      .join('')
    el(
      'path',
      { d, fill: 'none', stroke: color(name), 'stroke-width': 2, 'stroke-linejoin': 'round' },
      svg
    )
  }

  const lastBar = bars[bars.length - 1]
  const tag = el('g', {}, svg)
  el(
    'line',
    {
      x1: pad.left,
      x2: pad.left + plotW,
      y1: y(lastBar.close),
      y2: y(lastBar.close),
      stroke: color('--text-3'),
      'stroke-dasharray': '2 4'
    },
    tag
  )
  el(
    'rect',
    {
      x: width - pad.right + 4,
      y: y(lastBar.close) - 11,
      width: pad.right - 8,
      height: 22,
      rx: 4,
      fill: color('--text-1')
    },
    tag
  )
  const tagText = el(
    'text',
    {
      x: width - pad.right + 10,
      y: y(lastBar.close) + 4,
      fill: color('--surface-1'),
      'font-size': 12,
      'font-weight': 600
    },
    tag
  )
  tagText.textContent = fmt(lastBar.close)

  const cross = el(
    'g',
    { visibility: 'hidden', stroke: color('--crosshair'), 'stroke-dasharray': '3 3' },
    svg
  )
  const vLine = el('line', { y1: pad.top, y2: volTop + volH }, cross)
  const hLine = el('line', { x1: pad.left, x2: pad.left + plotW }, cross)
  const hit = el(
    'rect',
    { x: pad.left, y: pad.top, width: plotW, height: volTop + volH - pad.top, fill: 'transparent' },
    svg
  )

  const tooltip = document.getElementById('tooltip')
  hit.addEventListener('mousemove', (e) => {
    const box = svg.getBoundingClientRect()
    const mx = e.clientX - box.left
    const my = e.clientY - box.top
    const i = Math.min(bars.length - 1, Math.max(0, Math.floor((mx - pad.left) / step)))
    const b = bars[i]
    cross.setAttribute('visibility', 'visible')
    vLine.setAttribute('x1', x(i))
    vLine.setAttribute('x2', x(i))
    hLine.setAttribute('y1', my)
    hLine.setAttribute('y2', my)
    const change = (b.close / (bars[i - 1] ?? b).close - 1) * 100
    tooltip.innerHTML = `<div class="t-date">${b.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</div>
      ${[
        ['Open', fmt(b.open)],
        ['High', fmt(b.high)],
        ['Low', fmt(b.low)],
        ['Close', fmt(b.close)],
        ['Change', `${signed(change)}%`],
        ['MA 20', ma20[i] ? fmt(ma20[i]) : '–'],
        ['MA 50', ma50[i] ? fmt(ma50[i]) : '–'],
        ['Volume', `${fmt(b.volume / 1e6, 1)} M`]
      ]
        .map(([k, v]) => `<div class="t-row"><span>${k}</span><span>${v}</span></div>`)
        .join('')}`
    tooltip.hidden = false
    const left =
      x(i) + 16 + tooltip.offsetWidth > width - pad.right
        ? x(i) - 16 - tooltip.offsetWidth
        : x(i) + 16
    tooltip.style.left = `${left}px`
    tooltip.style.top = `${Math.min(Math.max(pad.top, my - 60), height - tooltip.offsetHeight - 8)}px`
  })
  hit.addEventListener('mouseleave', () => {
    cross.setAttribute('visibility', 'hidden')
    tooltip.hidden = true
  })
}

function setDirection(name) {
  if (!DIRECTIONS.includes(name)) name = DIRECTIONS[0]
  document.documentElement.dataset.direction = name
  history.replaceState(null, '', `#${name}`)
  for (const b of document.querySelectorAll('.direction-switcher button')) {
    b.classList.toggle('active', b.dataset.direction === name)
  }
  requestAnimationFrame(drawChart)
}

function startClock() {
  const clock = document.getElementById('clock')
  let seconds = 10 * 3600 + 42 * 60 + 17
  setInterval(() => {
    seconds += 1
    const hh = String(Math.floor(seconds / 3600)).padStart(2, '0')
    const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')
    const ss = String(seconds % 60).padStart(2, '0')
    clock.textContent = `${hh}:${mm}:${ss} ET`
  }, 1000)
}

document
  .querySelectorAll('.direction-switcher button')
  .forEach((b) => b.addEventListener('click', () => setDirection(b.dataset.direction)))
document.addEventListener('keydown', (e) => {
  const index = Number(e.key) - 1
  if (DIRECTIONS[index]) setDirection(DIRECTIONS[index])
})
new ResizeObserver(drawChart).observe(document.getElementById('chart-body'))

renderTables()
startClock()
window.addEventListener('hashchange', () => setDirection(location.hash.slice(1)))
setDirection(location.hash.slice(1))
document.fonts.ready.then(drawChart)
