import { describe, expect, it } from 'vitest'
import { minimumSize, placeWindow, type ScreenArea } from './placement'

// Two 1920 x 1080 screens side by side, each losing 48 px to the taskbar, as on Kusanagi.
const left: ScreenArea = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1032 } }
const right: ScreenArea = { id: 2, workArea: { x: 1920, y: 0, width: 1920, height: 1032 } }
const laptop: ScreenArea = { id: 3, workArea: { x: 0, y: 38, width: 1512, height: 944 } }

describe('placeWindow', () => {
  it('restores a window to the screen it was saved on', () => {
    const saved = { x: 1960, y: 40, width: 1800, height: 980 }
    expect(placeWindow(saved, [left, right], left)).toEqual(saved)
  })

  it('centres a window on the primary screen when its screen is gone', () => {
    const saved = { x: 1960, y: 40, width: 1800, height: 980 }
    expect(placeWindow(saved, [left], left)).toEqual({ x: 60, y: 26, width: 1800, height: 980 })
  })

  it('does not trust a window whose title bar is above every screen', () => {
    const saved = { x: 0, y: -600, width: 1512, height: 944 }
    expect(placeWindow(saved, [laptop], laptop)).toEqual(laptop.workArea)
  })

  it('opens a new detached window on a screen other than the main window', () => {
    expect(placeWindow(null, [left, right], left, left)).toEqual(right.workArea)
    expect(placeWindow(null, [laptop], laptop, laptop)).toEqual(laptop.workArea)
  })
})

describe('minimumSize', () => {
  it('is the usable area of a 1920 x 1080 screen, or less on a smaller screen', () => {
    expect(minimumSize(right)).toEqual({ width: 1920, height: 1032 })
    expect(minimumSize(laptop)).toEqual({ width: 1512, height: 944 })
  })
})
