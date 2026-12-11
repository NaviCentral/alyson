import type { AlysonApi } from '../shared/checks'

declare global {
  interface Window {
    api: AlysonApi
  }
}
