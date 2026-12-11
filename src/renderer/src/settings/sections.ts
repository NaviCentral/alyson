export interface SettingsSection {
  id: string
  title: string
  // Sections are shown in ascending order.
  order: number
  Component: () => React.JSX.Element
}

// The settings dialog shows every section registered here. A feature adds its own section
// with registerSettingsSection rather than editing the dialog.
export const SETTINGS_SECTIONS: SettingsSection[] = []

export function registerSettingsSection(section: SettingsSection): void {
  if (!SETTINGS_SECTIONS.some((s) => s.id === section.id)) SETTINGS_SECTIONS.push(section)
  SETTINGS_SECTIONS.sort((a, b) => a.order - b.order)
}
