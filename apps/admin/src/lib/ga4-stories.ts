import 'server-only'
import { createMetadataAccessTokenProvider, type GoogleAccessToken } from '@cms/platform'
import { isoDate, type DateRange } from './analytics-range.ts'

// Read-only GA4 reporting for the National Newsroom. The admin service signs in
// with its own Cloud Run identity (no key file) and can only run reports on the
// one configured property, filtered to the national story addresses.

export type Ga4Config = { property: string; hostnames: string[] }

export const ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'

export class AnalyticsError extends Error {
  readonly status: number
  constructor(message: string, status = 0) {
    super(message)
    this.name = 'AnalyticsError'
    this.status = status
  }
}

export function ga4Config(
  env: Record<string, string | undefined> = process.env,
): { ok: true; config: Ga4Config } | { ok: false } {
  const property = env['GA4_PROPERTY_ID']?.trim() ?? ''
  if (!/^\d{6,12}$/.test(property)) return { ok: false }
  const hostnames = (env['GA4_HOSTNAMES'] ?? '')
    .split(',')
    .map(host => host.trim().toLowerCase())
    .filter(host => /^[a-z0-9.-]+$/.test(host))
  return { ok: true, config: { property, hostnames } }
}

export type Totals = { views: number; users: number; avgEngagementSeconds: number; engagementRate: number }
export type StoryStat = { path: string; views: number; users: number; avgEngagementSeconds: number }
export type StoryAnalytics = {
  totals: Totals
  previous: Totals
  daily: { date: string; views: number }[]
  stories: StoryStat[]
  loadedAt: number
}

const REPORT_URL = (config: Ga4Config) =>
  `https://analyticsdata.googleapis.com/v1beta/properties/${config.property}:batchRunReports`

/** Only the batch report endpoint of the configured property, by POST. */
export function allowedAnalyticsRequest(config: Ga4Config, request: { url: string; method: string }): boolean {
  return request.method === 'POST' && request.url === REPORT_URL(config)
}

/** Each story path in both forms GA4 may record: with and without the trailing slash. */
export function pathVariants(paths: readonly string[]): string[] {
  const all = new Set<string>()
  for (const path of paths) {
    if (!path.startsWith('/')) continue
    const bare = path.replace(/\/+$/, '')
    if (!bare) continue
    all.add(bare)
    all.add(`${bare}/`)
  }
  return [...all].sort()
}

function filterFor(config: Ga4Config, paths: readonly string[]) {
  const pathFilter = {
    filter: { fieldName: 'pagePath', inListFilter: { values: pathVariants(paths), caseSensitive: false } },
  }
  if (!config.hostnames.length) return pathFilter
  return {
    andGroup: {
      expressions: [
        pathFilter,
        { filter: { fieldName: 'hostName', inListFilter: { values: config.hostnames, caseSensitive: false } } },
      ],
    },
  }
}

/** The three reports, sent as one batch: totals for both periods, views per day, and per story. */
export function reportRequest(config: Ga4Config, paths: readonly string[], range: DateRange) {
  const current = { startDate: range.from, endDate: range.to }
  const previous = { startDate: range.previous.from, endDate: range.previous.to }
  const dimensionFilter = filterFor(config, paths)
  const metric = (name: string) => ({ name })
  return {
    requests: [
      {
        dateRanges: [
          { ...current, name: 'current' },
          { ...previous, name: 'previous' },
        ],
        metrics: ['screenPageViews', 'activeUsers', 'userEngagementDuration', 'engagementRate'].map(metric),
        dimensionFilter,
      },
      {
        dateRanges: [current],
        dimensions: [{ name: 'date' }],
        metrics: [metric('screenPageViews')],
        dimensionFilter,
        orderBys: [{ dimension: { dimensionName: 'date' } }],
        limit: 1200,
      },
      {
        dateRanges: [current],
        dimensions: [{ name: 'pagePath' }],
        metrics: ['screenPageViews', 'activeUsers', 'userEngagementDuration'].map(metric),
        dimensionFilter,
        orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
        limit: 1000,
      },
    ],
  }
}

type Row = { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }
type Report = { rows?: Row[] }

const number = (row: Row | undefined, index: number) => {
  const value = Number(row?.metricValues?.[index]?.value ?? 0)
  return Number.isFinite(value) ? value : 0
}

function totals(row: Row | undefined): Totals {
  const users = number(row, 1)
  return {
    views: number(row, 0),
    users,
    avgEngagementSeconds: users ? number(row, 2) / users : 0,
    engagementRate: number(row, 3),
  }
}

/** Turns GA4's reports into the newsroom figures. Days with no views are filled with zero. */
export function readReports(reports: Report[], range: DateRange, now: number): StoryAnalytics {
  const [summary, perDay, perPath] = reports
  const byRange = new Map(summary?.rows?.map(row => [row.dimensionValues?.[0]?.value, row]) ?? [])
  const views = new Map<string, number>()
  for (const row of perDay?.rows ?? []) {
    const raw = row.dimensionValues?.[0]?.value ?? ''
    if (/^\d{8}$/.test(raw)) views.set(`${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}`, number(row, 0))
  }
  const daily: StoryAnalytics['daily'] = []
  const start = Date.parse(`${range.from}T00:00:00Z`)
  for (let day = 0; day < range.days; day += 1) {
    const date = isoDate(start + day * 86_400_000)
    daily.push({ date, views: views.get(date) ?? 0 })
  }
  // GA4 may record /stories/a and /stories/a/ separately; count them as one story.
  const stories = new Map<string, { views: number; users: number; seconds: number }>()
  for (const row of perPath?.rows ?? []) {
    const path = `${(row.dimensionValues?.[0]?.value ?? '').toLowerCase().replace(/\/+$/, '')}/`
    const stat = stories.get(path) ?? { views: 0, users: 0, seconds: 0 }
    stat.views += number(row, 0)
    stat.users += number(row, 1)
    stat.seconds += number(row, 2)
    stories.set(path, stat)
  }
  return {
    totals: totals(byRange.get('current')),
    previous: totals(byRange.get('previous')),
    daily,
    stories: [...stories]
      .map(([path, stat]) => ({
        path,
        views: stat.views,
        users: stat.users,
        avgEngagementSeconds: stat.users ? stat.seconds / stat.users : 0,
      }))
      .sort((a, b) => b.views - a.views),
    loadedAt: now,
  }
}

function explain(status: number, body: string): string {
  if (status === 401) return 'Google refused the admin service’s sign-in for Analytics.'
  if (status === 403 && /SERVICE_DISABLED|has not been used|is disabled/i.test(body))
    return 'The Google Analytics Data API is not turned on for this Google Cloud project yet.'
  if (status === 403) return 'The admin service account has not been given Viewer access to the GA4 property.'
  if (status === 404) return 'GA4 could not find the configured property. Check GA4_PROPERTY_ID.'
  if (status === 429) return 'Google Analytics reporting is busy. Try again in a few minutes.'
  return `Google Analytics returned HTTP ${status}.`
}

const CACHE_MS = 15 * 60_000
const cache = new Map<string, StoryAnalytics>()
let defaultToken: GoogleAccessToken | null = null

/** Views, visitors and engagement for the national stories over a date range. Cached for 15 minutes. */
export async function storyAnalytics(
  config: Ga4Config,
  paths: readonly string[],
  range: DateRange,
  {
    fetcher = fetch,
    token,
    now = Date.now,
  }: { fetcher?: typeof fetch; token?: GoogleAccessToken; now?: () => number } = {},
): Promise<StoryAnalytics> {
  const body = JSON.stringify(reportRequest(config, paths, range))
  const key = `${config.property}|${body}`
  const cached = cache.get(key)
  if (cached && now() - cached.loadedAt < CACHE_MS) return cached
  const request = { url: REPORT_URL(config), method: 'POST' }
  if (!allowedAnalyticsRequest(config, request)) throw new AnalyticsError('That analytics request is not allowed.')
  let accessToken: string
  try {
    accessToken = await (
      token ?? (defaultToken ??= createMetadataAccessTokenProvider(fetch, Date.now, [ANALYTICS_SCOPE]))
    )()
  } catch {
    throw new AnalyticsError('The admin service could not sign in to Google. Analytics only loads on Cloud Run.')
  }
  let response: Response
  try {
    response = await fetcher(request.url, {
      method: request.method,
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new AnalyticsError('Google Analytics could not be reached. Try again in a few minutes.')
  }
  if (!response.ok)
    throw new AnalyticsError(explain(response.status, await response.text().catch(() => '')), response.status)
  const result = (await response.json()) as { reports?: Report[] }
  const analytics = readReports(result.reports ?? [], range, now())
  if (cache.size >= 50) cache.delete(cache.keys().next().value!)
  cache.set(key, analytics)
  return analytics
}

/** For tests. */
export function forgetAnalytics() {
  cache.clear()
}
