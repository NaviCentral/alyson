import type { AlysonApi } from '../shared/api'

declare global {
  interface Window {
    api: AlysonApi
  }
}
