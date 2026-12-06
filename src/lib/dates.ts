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

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' })
const short = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const dateTime = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })

export const fmtWeekday = (s: string) => weekday.format(parseISO(s))
export const fmtShort = (s: string) => short.format(parseISO(s))
export const fmtDayMonth = (s: string) => dayMonth.format(parseISO(s))
export const fmtDateTime = (iso: string) => dateTime.format(new Date(iso))

export function euros(cents: number | null | undefined): string {
  if (cents == null) return ''
  return `€${(cents / 100).toFixed(2).replace('.', ',')}`
}
