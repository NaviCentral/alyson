import { useSyncExternalStore } from 'react'
import { DEFAULT_CHART, type ChartSpec } from '../../../shared/chart'
import { lineDraft, type ChartSettings, type LineDraft } from '../../../shared/editing'
import { openChart, type ChartTemplate } from '../../../shared/library'
import { chartTarget, findPanel, type PanelTarget } from '../layout/focus'
import { currentWindowId, getState } from '../store'

// What the chart builder is working on. It lives here rather than in the panel so it survives
// the builder's tab being hidden, and so the Library can open a template in it. Each window has
// its own, as it has its own focus.

export interface BuilderDraft {
  // Its derived lines are read from `lines` when the chart is drawn or saved.
  chart: ChartSettings
  lines: LineDraft[]
  // The chart template being edited, or null for a new one.
  editing: string | null
  name: string
  description: string
}

let draft: BuilderDraft | null = null
const listeners = new Set<() => void>()

const settingsOf = (spec: ChartSpec | undefined): ChartSettings =>
  openChart(spec ?? DEFAULT_CHART) ?? openChart(DEFAULT_CHART)!

export function draftOf(chart: ChartSettings, item?: ChartTemplate): BuilderDraft {
  return {
    chart,
    lines: chart.derived.map(lineDraft),
    editing: item?.id ?? null,
    name: item?.name ?? '',
    description: item?.description ?? ''
  }
}

// The chart commands go to in this window, as the builder would edit it.
export function targetChart(): { target: PanelTarget; chart: ChartSettings } | null {
  const state = getState()
  const win = state.windows[currentWindowId()]
  const target = win ? chartTarget(state, win) : null
  const layout = target && state.layouts[target.key]
  const panel = layout && findPanel(layout, (p) => p.id === target.panelId)
  return target && panel ? { target, chart: settingsOf(panel.chart) } : null
}

// The builder starts from the chart commands go to when it is first shown.
const current = (): BuilderDraft =>
  (draft ??= draftOf(targetChart()?.chart ?? settingsOf(undefined)))

export function setDraft(next: BuilderDraft): void {
  draft = next
  listeners.forEach((l) => l())
}

export function getDraft(): BuilderDraft {
  return current()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useDraft(): BuilderDraft {
  return useSyncExternalStore(subscribe, current)
}

export function openInBuilder(item: ChartTemplate): void {
  setDraft(draftOf(item.chart, item))
}
