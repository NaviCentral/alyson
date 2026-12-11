import { useCallback, useEffect, useState } from 'react'
import { HISTORY_LIMIT } from '../../../shared/commands'

// Commands run in this window and earlier sessions, newest first.
export function useHistory(): { entries: string[]; remember(text: string): void } {
  const [entries, setEntries] = useState<string[]>([])

  useEffect(() => {
    let live = true
    window.api
      .recentHistory(HISTORY_LIMIT)
      .then((saved) => {
        if (live) setEntries((now) => [...now, ...saved.filter((t) => !now.includes(t))])
      })
      .catch(console.error)
    return () => {
      live = false
    }
  }, [])

  const remember = useCallback((text: string) => {
    setEntries((now) => [text, ...now.filter((t) => t !== text)].slice(0, HISTORY_LIMIT))
    window.api.addHistory(text)
  }, [])

  return { entries, remember }
}
