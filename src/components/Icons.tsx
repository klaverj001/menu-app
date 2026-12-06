// 2px line icons (24x24). Tab icons get a filled variant when active.
import type { ReactNode } from 'react'

const line = { stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const Svg = ({ children, filled }: { children: ReactNode; filled?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...line} fill={filled ? 'currentColor' : 'none'}>{children}</svg>
)

/** Fork and knife: Lucide "utensils" (ISC License, Copyright (c) Lucide Contributors, https://lucide.dev). */
export const MenuIcon = (_: { active?: boolean }) => (
  <Svg><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" /><path d="M7 2v20" /><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7" /></Svg>
)
/** Shopping bag. */
export const BagIcon = ({ active }: { active?: boolean }) => (
  <Svg><path d="M5 8h14l-1 12H6z" fill={active ? 'currentColor' : 'none'} /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></Svg>
)
/** Two people. */
export const PeopleIcon = ({ active }: { active?: boolean }) => (
  <Svg>
    <circle cx="9" cy="8" r="3.5" fill={active ? 'currentColor' : 'none'} />
    <path d="M2.5 20a6.5 6.5 0 0 1 13 0z" fill={active ? 'currentColor' : 'none'} />
    <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 13.6A6.5 6.5 0 0 1 21.5 20" />
  </Svg>
)

export const ClockIcon = () => <Svg><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>
export const FlameIcon = () => <Svg><path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z" /></Svg>
export const SwapIcon = () => <Svg><path d="M7 4 3 8l4 4M3 8h13M17 20l4-4-4-4M21 16H8" /></Svg>
export const CloseIcon = () => <Svg><path d="M6 6l12 12M18 6 6 18" /></Svg>
export const BackIcon = () => <Svg><path d="M15 5l-7 7 7 7" /></Svg>
export const ChevronIcon = () => <Svg><path d="M9 5l7 7-7 7" /></Svg>
export const HeartIcon = ({ filled }: { filled?: boolean }) => (
  <Svg filled={filled}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></Svg>
)
export const XIcon = () => <Svg><path d="M7 7l10 10M17 7 7 17" /></Svg>
export const CheckIcon = () => <Svg><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>
export const PlateIcon = () => <Svg><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /></Svg>
export const EyeIcon = ({ off }: { off?: boolean }) => (
  <Svg><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{off && <path d="M3 3l18 18" />}</Svg>
)
export const PeopleSmallIcon = () => <Svg><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /></Svg>
export const PlusIcon = () => <Svg><path d="M12 5v14M5 12h14" /></Svg>
/** Bell: Lucide "bell" (ISC License, Copyright (c) Lucide Contributors, https://lucide.dev). */
export const BellIcon = ({ active }: { active?: boolean }) => (
  <Svg><path d="M10.27 21a2 2 0 0 0 3.46 0" /><path fill={active ? 'currentColor' : 'none'} d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33" /></Svg>
)
