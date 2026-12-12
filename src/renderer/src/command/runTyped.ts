import { runInput, type RunResult } from '../../../shared/run'
import { chartTarget } from '../layout/focus'
import { currentWindowId, dispatch, getState } from '../store'
import { requestUi } from '../ui'
import { getLibrary } from '../useLibrary'

// Runs input as the command bar does, from anywhere in the window: the Library panel runs items
// through here too. `report` hears of an alert or save the main process refuses after the input
// has run.
export function runTyped(
  input: string,
  history: readonly string[],
  report: (error: string) => void
): RunResult | { error: string } {
  const result = runInput(input, {
    window: currentWindowId(),
    state: getState(),
    history,
    library: getLibrary(),
    chartTarget
  })
  if ('error' in result) return result
  const later = (error: string | null): void => {
    if (error) report(error)
  }
  const failed = (error: Error): void => report(error.message)
  for (const action of result.actions) dispatch(action)
  if (result.ui) requestUi(result.ui)
  for (const alert of result.alerts) window.api.alerts.add(alert).then(later).catch(failed)
  for (const item of result.saves) window.api.library.add(item).then(later).catch(failed)
  return result
}
