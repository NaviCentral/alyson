import { useEffect, type RefObject } from 'react'
import { hostInfo } from '../store'

// Electron parses only plain CSS colours for the title bar overlay, and a theme may use any
// syntax (oklch, color-mix), so tokens are resolved to sRGB by painting one pixel.
function tokenReader(probe: HTMLElement): (token: string) => [number, number, number] {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  return (token) => {
    probe.style.color = `var(${token})`
    context.clearRect(0, 0, 1, 1)
    context.fillStyle = getComputedStyle(probe).color
    context.fillRect(0, 0, 1, 1)
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data
    return [r, g, b]
  }
}

// Marks the platform and full screen on <html> for the title bar's spacing, and tells the main
// process where the title bar sits so the OS window buttons line up with it and match the theme.
export function useWindowChrome(header: RefObject<HTMLElement | null>, fullScreen: boolean): void {
  useEffect(() => {
    document.documentElement.dataset.platform = hostInfo().platform
  }, [])

  useEffect(() => {
    document.documentElement.toggleAttribute('data-fullscreen', fullScreen)
  }, [fullScreen])

  useEffect(() => {
    const element = header.current
    if (!element) return
    const probe = document.createElement('span')
    probe.hidden = true
    document.body.append(probe)
    const read = tokenReader(probe)
    let frame = 0
    let sent = ''
    // Deferred a frame so the theme effect, which runs after this one, has applied.
    const report = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = element.getBoundingClientRect()
        const [r, g, b] = read('--surface-0')
        const metrics = {
          centreY: box.top + box.height / 2,
          symbolColor: `rgb(${read('--text-2').join(', ')})`,
          // Transparent where Electron allows it; otherwise the darkest surface, close to the page.
          backgroundColor: `rgba(${r}, ${g}, ${b}, 0)`
        }
        const key = JSON.stringify(metrics)
        if (key === sent) return
        sent = key
        window.api.setTitleBar(metrics)
      })
    }
    const resize = new ResizeObserver(report)
    resize.observe(element)
    const mutation = new MutationObserver(report)
    mutation.observe(document.documentElement, { attributes: true })
    report()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      mutation.disconnect()
      probe.remove()
    }
  }, [header])
}
