const LOCALE = 'en-SG'

const PRESETS = {
  full: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } as const,
  short: { weekday: 'short', day: 'numeric', month: 'short' } as const,
  default: { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } as const,
  compact: { day: 'numeric', month: 'short', year: 'numeric' } as const,
  monthYear: { month: 'short', year: 'numeric' } as const,
  minimal: {} as Intl.DateTimeFormatOptions,
}

export type DatePreset = keyof typeof PRESETS

/** Returns local YYYY-MM-DD string without UTC conversion. */
export function toLocalDateString(d: Date): string {
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/** Returns a relative label like "Today", "Tomorrow", or "in 3 days". */
export function getRelativeDay(dateStr: string): string {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(dateStr + 'T00:00:00')
  target.setHours(0, 0, 0, 0)
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Tomorrow'
  if (diffDays > 1) return `in ${diffDays} days`
  return ''
}

export function formatDate(
  date: string | Date,
  preset: DatePreset = 'default',
  options?: Intl.DateTimeFormatOptions,
): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleDateString(LOCALE, options ?? PRESETS[preset])
}

export function formatTime_HH_MM(timestamp: string | Date): string {
  const d = typeof timestamp === 'string' ? new Date(timestamp) : timestamp
  return d.toLocaleTimeString(LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    // hour12: false lets some engines print midnight as 24:05; this time can become a sighting time.
    hourCycle: 'h23',
  });
}

/** The `HH:MM` of a `YYYY-MM-DDTHH:mm` wall-clock value; empty when there is no time. */
export function wallClockTime(dateTime: string): string {
  return dateTime.slice(11, 16)
}

/** Reads `0930`, `930`, `9:30` or `09:30` as `HH:MM` on a 24-hour clock; null if not a valid time. */
export function parseTime24(text: string): string | null {
  const match = /^(\d{1,2}):?(\d{2})$/.exec(text.trim())
  if (!match) return null
  const hours = Number(match[1])
  if (hours > 23 || Number(match[2]) > 59) return null
  return `${String(hours).padStart(2, '0')}:${match[2]}`
}

/** Sighting times are stored as wall-clock time in UTC, so they are printed in UTC. */
export function formatSightingTime(observedAt: string): string {
  return new Date(observedAt).toLocaleString(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  })
}
