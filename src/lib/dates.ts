// All dates are local calendar dates as "YYYY-MM-DD" strings.

export function todayISO(): string {
  const d = new Date()
  return toISO(d)
}

export function toISO(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function parseISO(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s: string, n: number): string {
  const d = parseISO(s)
  d.setDate(d.getDate() + n)
  return toISO(d)
}

const nl = 'nl-NL'
const weekday = new Intl.DateTimeFormat(nl, { weekday: 'long' })
const weekdayShort = new Intl.DateTimeFormat(nl, { weekday: 'short' })
const short = new Intl.DateTimeFormat(nl, { weekday: 'short', day: 'numeric', month: 'short' })
const long = new Intl.DateTimeFormat(nl, { weekday: 'long', day: 'numeric', month: 'short' })
const dayMonth = new Intl.DateTimeFormat(nl, { day: 'numeric', month: 'short' })
const dateTime = new Intl.DateTimeFormat(nl, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
const money = new Intl.NumberFormat(nl, { style: 'currency', currency: 'EUR' })

export const fmtWeekday = (s: string) => weekday.format(parseISO(s))
export const fmtWd = (s: string) => weekdayShort.format(parseISO(s)).replace('.', '')
export const fmtShort = (s: string) => short.format(parseISO(s))
export const fmtLong = (s: string) => long.format(parseISO(s))
export const fmtDayMonth = (s: string) => dayMonth.format(parseISO(s))
export const fmtDateTime = (iso: string) => dateTime.format(new Date(iso))

/** "Vandaag", "Morgen", or "vr 12 dec." */
export function fmtRelative(s: string): string {
  const t = todayISO()
  if (s === t) return 'Vandaag'
  if (s === addDays(t, 1)) return 'Morgen'
  return fmtShort(s)
}

export function euros(cents: number | null | undefined): string {
  if (cents == null) return ''
  return money.format(cents / 100)
}
