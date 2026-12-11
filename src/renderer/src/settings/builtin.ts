import { Appearance } from './Appearance'
import { Diagnostics } from './Diagnostics'
import { Keyboard } from './Keyboard'
import { LayoutSettings } from './LayoutSettings'
import { registerSettingsSection } from './sections'

// Gaps in the order leave room for sections other features register (Data, Accounts).
registerSettingsSection({ id: 'appearance', title: 'Appearance', order: 10, Component: Appearance })
registerSettingsSection({ id: 'layout', title: 'Layout', order: 20, Component: LayoutSettings })
registerSettingsSection({ id: 'keyboard', title: 'Keyboard', order: 80, Component: Keyboard })
registerSettingsSection({
  id: 'diagnostics',
  title: 'Diagnostics',
  order: 90,
  Component: Diagnostics
})
