// The date range the National Newsroom analytics cover. Shared by the range
// picker and the server so both read ?range=, ?from= and ?to= the same way.

export const RANGE_PRESETS = [
  { id: '7d', label: '7 days', days: 7 },
  { id: '28d', label: '28 days', days: 28 },
  { id: '90d', label: '90 days', days: 90 },
  { id: '365d', label: '12 months', days: 365 },
] as const
export type RangePreset = (typeof RANGE_PRESETS)[number]['id']
export const DEFAULT_PRESET: RangePreset = '28d'

/** GA4 has no data before this date. */
export const EARLIEST_DATE = '2015-08-14'
const LONGEST_DAYS = 3 * 366

export type DateRange = {
  /** A preset id, or 'custom' for typed dates. */
  preset: RangePreset | 'custom'
  /** YYYY-MM-DD, inclusive. */
  from: string
  to: string
  days: number
  /** The same number of days immediately before, for comparison. */
  previous: { from: string; to: string }
}

const DAY = 86_400_000
const parse = (value: string) => Date.parse(`${value}T00:00:00Z`)
export const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10)

function realDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isoDate(parse(value)) === value
}

function range(preset: DateRange['preset'], from: string, to: string): DateRange {
  const days = Math.round((parse(to) - parse(from)) / DAY) + 1
  return {
    preset,
    from,
    to,
    days,
    previous: { from: isoDate(parse(from) - days * DAY), to: isoDate(parse(from) - DAY) },
  }
}

/**
 * The range a request asks for. Presets end yesterday, as in GA4, because today
 * is still being counted. Invalid or out-of-bounds custom dates fall back to the
 * default preset rather than failing the page.
 */
export function rangeFrom(
  params: { range?: string | string[]; from?: string | string[]; to?: string | string[] },
  today: string,
): DateRange {
  const yesterday = isoDate(parse(today) - DAY)
  const { from, to } = params
  if (
    realDate(from) &&
    realDate(to) &&
    from <= to &&
    from >= EARLIEST_DATE &&
    to <= today &&
    (parse(to) - parse(from)) / DAY < LONGEST_DAYS
  )
    return range('custom', from, to)
  const preset = RANGE_PRESETS.find(choice => choice.id === params.range) ?? RANGE_PRESETS[1]
  return range(preset.id, isoDate(parse(yesterday) - (preset.days - 1) * DAY), yesterday)
}

/** "Nov 4 – Dec 1, 2026" */
export function rangeLabel(from: string, to: string): string {
  const format = (value: string, year: boolean) =>
    new Date(parse(value)).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
      ...(year ? { year: 'numeric' } : {}),
    })
  const sameYear = from.slice(0, 4) === to.slice(0, 4)
  return from === to ? format(to, true) : `${format(from, !sameYear)} – ${format(to, true)}`
}
