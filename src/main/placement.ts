import type { Display, Rectangle } from 'electron'

export type ScreenArea = Pick<Display, 'id' | 'workArea'>

// The smallest window is what a 1920 x 1080 screen leaves after the Windows taskbar (48 px).
const BASELINE = { width: 1920, height: 1032 }

export function minimumSize(display: ScreenArea): { width: number; height: number } {
  return {
    width: Math.min(BASELINE.width, display.workArea.width),
    height: Math.min(BASELINE.height, display.workArea.height)
  }
}

const inside = (area: Rectangle, x: number, y: number): boolean =>
  x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height

// Checks the top centre, where the title bar is: if that is on a screen, the window can be grabbed.
function reachable(bounds: Rectangle, displays: ScreenArea[]): boolean {
  return displays.some((d) => inside(d.workArea, bounds.x + bounds.width / 2, bounds.y + 8))
}

function centreOn(display: ScreenArea, size?: { width: number; height: number }): Rectangle {
  const area = display.workArea
  const width = Math.min(size?.width ?? area.width, area.width)
  const height = Math.min(size?.height ?? area.height, area.height)
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height
  }
}

// Saved bounds are used when still reachable, otherwise the window is centred on the primary
// screen. A window with nothing saved fills a screen's usable area, preferring one other than
// `avoid` (the main window's screen) so a detached module lands on the second monitor.
export function placeWindow(
  saved: Rectangle | null,
  displays: ScreenArea[],
  primary: ScreenArea,
  avoid?: ScreenArea
): Rectangle {
  if (saved && reachable(saved, displays)) return saved
  if (saved) return centreOn(primary, saved)
  const other = avoid && displays.find((d) => d.id !== avoid.id)
  return centreOn(other ?? primary)
}
