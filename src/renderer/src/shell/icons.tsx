function Icon({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      {children}
    </svg>
  )
}

export function BrandMark(): React.JSX.Element {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 19 L9 7 L13 14 L16 10 L21 19" />
    </svg>
  )
}

export const SingleViewIcon = (): React.JSX.Element => (
  <Icon>
    <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
  </Icon>
)

export const SplitViewIcon = (): React.JSX.Element => (
  <Icon>
    <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
    <path d="M10 3.5v13" />
  </Icon>
)

export const BellIcon = (): React.JSX.Element => (
  <Icon>
    <path d="M5 13V9a5 5 0 0 1 10 0v4l1.5 2h-13z" />
    <path d="M8.5 17.5a1.6 1.6 0 0 0 3 0" />
  </Icon>
)

export const DetachIcon = (): React.JSX.Element => (
  <Icon>
    <rect x="2.5" y="6.5" width="11" height="11" rx="2" />
    <path d="M10 3h7v7M17 3l-7 7" />
  </Icon>
)

export const DockIcon = (): React.JSX.Element => (
  <Icon>
    <rect x="2.5" y="6.5" width="11" height="11" rx="2" />
    <path d="M17.5 2.5 11 9M11 4.5V9h4.5" />
  </Icon>
)

export const EnterFullScreenIcon = (): React.JSX.Element => (
  <Icon>
    <path d="M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5" />
  </Icon>
)

export const LeaveFullScreenIcon = (): React.JSX.Element => (
  <Icon>
    <path d="M8 3v5H3M12 3v5h5M17 12h-5v5M3 12h5v5" />
  </Icon>
)

export const GearIcon = (): React.JSX.Element => (
  <Icon>
    <circle cx="10" cy="10" r="2.6" />
    <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
  </Icon>
)

export const ElsewhereIcon = (): React.JSX.Element => (
  <Icon>
    <path d="M8.5 4.5h-4a1.5 1.5 0 0 0-1.5 1.5v9.5a1.5 1.5 0 0 0 1.5 1.5H14a1.5 1.5 0 0 0 1.5-1.5v-4" />
    <path d="M11.5 3H17v5.5M17 3l-7 7" />
  </Icon>
)

export const CloseIcon = (): React.JSX.Element => (
  <Icon>
    <path d="M5 5l10 10M15 5 5 15" />
  </Icon>
)
