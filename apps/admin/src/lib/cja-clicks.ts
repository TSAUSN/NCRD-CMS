import 'server-only'
import { readFileSync } from 'node:fs'

// Read-only Adobe Customer Journey Analytics (CJA) reporting for Current
// Disasters: Link Clicks on each card href, counted only on that page, over the
// last 7, 30 and 90 complete days in the data view's timezone (US/Eastern).
// CJA records a click by the href exactly as the page renders it, so hrefs are
// queried exactly as Zesty stores them (entity-decoded, nothing normalized).
// The Adobe OAuth Server-to-Server secret stays on the server.

export type CjaConfig = { clientId: string; clientSecret: string; orgId: string; scopes: string; dataView: string }

/** "SAL Web - All Territories (Prod)". */
export const DEFAULT_DATA_VIEW = 'dv_67e454513518a337988baa68'
const TIME_ZONE = 'America/New_York'
/** The Domain and Page path values CJA stores for the Current Disasters page (verified 8 December 2026). */
export const DISASTERS_PAGE = {
  domain: 'www.salvationarmyusa.org',
  path: '/disaster-relief/current-national-and-international-disaster-efforts/',
}

const IDS = {
  linkUrl: 'variables/web.webInteraction.URL',
  linkClicks: 'metrics/web.webInteraction.linkClicks.value',
  pagePath: 'variables/_thesalvationarmy.web.webPageDetails.path',
  domain: 'variables/web.webPageDetails.server',
  visits: 'metrics/visits',
  /** Derived field "c_src|c_src2" from the Classy donation form; values may carry stray spaces. */
  appealCodes: 'variables/698246b2a661c36a64503169',
  /** Successful monetary donations on Classy forms. */
  donations: 'metrics/67e4446f4dd4f959b30bf687',
  /** Amount donated, including fees. */
  revenue: 'metrics/68239e6aa219c43fee4d6c5a',
}

const TOKEN_URL = 'https://ims-na1.adobelogin.com/ims/token/v3'
const REPORTS_URL = 'https://cja.adobe.io/reports'

export class CjaError extends Error {
  readonly status: number
  constructor(message: string, status = 0) {
    super(message)
    this.name = 'CjaError'
    this.status = status
  }
}

/** The string or string list under any of these keys, searched at any depth, case ignored. */
function find(value: unknown, names: string[], depth = 0): string | string[] | undefined {
  if (!value || typeof value !== 'object' || depth > 8) return undefined
  for (const [key, entry] of Object.entries(value)) {
    if (!names.includes(key.toLowerCase())) continue
    if (typeof entry === 'string' && entry) return entry
    if (Array.isArray(entry) && entry.length && entry.every(item => typeof item === 'string')) return entry
  }
  for (const entry of Object.values(value)) {
    const hit = find(entry, names, depth + 1)
    if (hit !== undefined) return hit
  }
  return undefined
}

/** Reads Developer Console's "Download JSON" file, whose nesting and key case vary. */
export function credentialFromJson(json: unknown): Omit<CjaConfig, 'dataView'> | null {
  // A list of secrets: use the first, as Adobe's reference does.
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)
  const clientId = first(find(json, ['client_id']))
  const clientSecret = first(find(json, ['client_secret', 'client_secrets']))
  const orgId = first(find(json, ['ims_org_id', 'org_id']))
  const scopes = [find(json, ['scopes'])].flat().join(',')
  return clientId && clientSecret && orgId && scopes ? { clientId, clientSecret, orgId, scopes } : null
}

/**
 * The four ADOBE_* settings (hosted: the secret comes from Secret Manager), or
 * locally ADOBE_CREDENTIALS_FILE pointing at the downloaded file outside the repository.
 */
export function cjaConfig(
  env: Record<string, string | undefined> = process.env,
  readFile: (path: string) => string = path => readFileSync(path, 'utf8'),
): { ok: true; config: CjaConfig } | { ok: false; problem: 'missing' | 'unreadable' } {
  const dataView = /^dv_[a-z0-9]+$/i.test(env['CJA_DATA_VIEW_ID'] ?? '') ? env['CJA_DATA_VIEW_ID']! : DEFAULT_DATA_VIEW
  const clientId = env['ADOBE_CLIENT_ID']?.trim()
  const clientSecret = env['ADOBE_CLIENT_SECRET']?.trim()
  const orgId = env['ADOBE_ORG_ID']?.trim()
  const scopes = env['ADOBE_SCOPES']?.trim()
  if (clientId && clientSecret && orgId && scopes)
    return { ok: true, config: { clientId, clientSecret, orgId, scopes, dataView } }
  const file = env['ADOBE_CREDENTIALS_FILE']?.trim()
  if (!file) return { ok: false, problem: 'missing' }
  let credential: Omit<CjaConfig, 'dataView'> | null = null
  try {
    credential = credentialFromJson(JSON.parse(readFile(file)))
  } catch {
    credential = null
  }
  return credential ? { ok: true, config: { ...credential, dataView } } : { ok: false, problem: 'unreadable' }
}

export type WindowId = 'last7' | 'last30' | 'last90'
export type Window = { id: WindowId; from: string; to: string }
export const WINDOW_DAYS: Record<WindowId, number> = { last7: 7, last30: 30, last90: 90 }

const DAY = 86_400_000
const ymd = (time: number) => new Date(time).toISOString().slice(0, 10)

/** Today's calendar date in the data view's timezone. */
export function todayIn(now: number, timeZone = TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** The last 7, 30 and 90 complete days: each window starts n days ago and ends before today (end exclusive). */
export function windowsFor(today: string): Window[] {
  const end = Date.parse(`${today}T00:00:00Z`)
  return (Object.keys(WINDOW_DAYS) as WindowId[]).map(id => ({ id, from: ymd(end - WINDOW_DAYS[id] * DAY), to: today }))
}

/** CJA reads these in the data view's timezone; no Z. */
const dateRange = (from: string, to: string) => `${from}T00:00:00.000/${to}T00:00:00.000`

function filters(windows: Window[], onPage: boolean) {
  return [
    { id: 'onDomain', type: 'breakdown', dimension: IDS.domain, itemId: DISASTERS_PAGE.domain },
    ...(onPage ? [{ id: 'onPage', type: 'breakdown', dimension: IDS.pagePath, itemId: DISASTERS_PAGE.path }] : []),
    ...windows.map(window => ({ id: window.id, type: 'dateRange', dateRange: dateRange(window.from, window.to) })),
  ]
}

const spanning = (windows: Window[]) => [
  { type: 'dateRange', dateRange: dateRange(windows[windows.length - 1]!.from, windows[0]!.to) },
]

/** Link Clicks per href on the Current Disasters page, one column per window, in one request. */
export function linkClicksRequest(dataView: string, hrefs: string[], windows: Window[]) {
  return {
    dataId: dataView,
    globalFilters: spanning(windows),
    dimension: IDS.linkUrl,
    search: { itemIds: hrefs },
    metricContainer: {
      metrics: windows.map(window => ({
        columnId: window.id,
        id: IDS.linkClicks,
        filters: ['onDomain', 'onPage', window.id],
      })),
      metricFilters: filters(windows, true),
    },
    settings: { limit: Math.max(10, hrefs.length), page: 0, countRepeatInstances: true },
  }
}

/** The Classy appeal codes on a donate link: in the `#!` route's query on Classy give forms, else the query string. */
export function appealCodes(href: string): { csrc: string; csrc2: string } | null {
  let query = ''
  const bang = href.indexOf('#!')
  if (bang >= 0) query = href.slice(bang).split(/\?(.*)/s)[1] ?? ''
  else
    try {
      query = new URL(href).search
    } catch {
      return null
    }
  const params = new URLSearchParams(query)
  const csrc = params.get('c_src')?.trim() ?? ''
  return csrc ? { csrc, csrc2: params.get('c_src2')?.trim() ?? '' } : null
}

/** CJA stores the codes with stray spaces and varying case, so they are compared trimmed and lowercased. */
export const codeKey = (csrc: string, csrc2: string) => `${csrc.trim().toLowerCase()}|${csrc2.trim().toLowerCase()}`

/** Only plain codes go into a search clause, so a quote can never break it. */
const SAFE_CODE = /^[A-Za-z0-9_.:-]{1,100}$/

/** Donations and revenue per "c_src|c_src2" value, for every value containing one of these c_src codes. */
export function donationsRequest(dataView: string, csrcs: string[], windows: Window[]) {
  return {
    dataId: dataView,
    globalFilters: spanning(windows),
    dimension: IDS.appealCodes,
    search: { clause: csrcs.map(code => `( CONTAINS '${code}' )`).join(' OR ') },
    metricContainer: {
      metrics: windows.flatMap(window => [
        { columnId: `donations.${window.id}`, id: IDS.donations, filters: [window.id] },
        { columnId: `revenue.${window.id}`, id: IDS.revenue, filters: [window.id] },
      ]),
      metricFilters: windows.map(window => ({
        id: window.id,
        type: 'dateRange',
        dateRange: dateRange(window.from, window.to),
      })),
    },
    settings: { limit: 1000, page: 0, countRepeatInstances: true },
  }
}

/** Visits to the page per window, for context. */
export function pageVisitsRequest(dataView: string, windows: Window[]) {
  return {
    dataId: dataView,
    globalFilters: spanning(windows),
    dimension: IDS.pagePath,
    search: { itemIds: [DISASTERS_PAGE.path] },
    metricContainer: {
      metrics: windows.map(window => ({ columnId: window.id, id: IDS.visits, filters: ['onDomain', window.id] })),
      metricFilters: filters(windows, false),
    },
    settings: { limit: 1, page: 0, countRepeatInstances: true },
  }
}

export type Counts = Record<WindowId, number>
type Report = {
  columns?: { columnIds?: string[] }
  rows?: { value?: string; data?: unknown[] }[]
  summaryData?: { filteredTotals?: unknown[] }
}

const counted = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const ZERO: Counts = { last7: 0, last30: 0, last90: 0 }

function byColumn(report: Report, values: unknown[] | undefined): Counts {
  const counts = { ...ZERO }
  report.columns?.columnIds?.forEach((id, index) => {
    if (id in counts) counts[id as WindowId] = counted(values?.[index])
  })
  return counts
}

/** One entry per href CJA has seen; an href with no row had no clicks. Rows match hrefs exactly. */
export function readLinkClicks(report: Report): Record<string, Counts> {
  const clicks: Record<string, Counts> = {}
  for (const row of report.rows ?? []) if (typeof row.value === 'string') clicks[row.value] = byColumn(report, row.data)
  return clicks
}

export type Giving = { donations: Counts; revenue: Counts }
const noGiving = (): Giving => ({ donations: { ...ZERO }, revenue: { ...ZERO } })

/** Donations and revenue per code pair, summing values that differ only by spacing or case. */
export function readDonations(report: Report): Map<string, Giving> {
  const totals = new Map<string, Giving>()
  for (const row of report.rows ?? []) {
    if (typeof row.value !== 'string') continue
    const split = row.value.indexOf('|')
    const key = split < 0 ? codeKey(row.value, '') : codeKey(row.value.slice(0, split), row.value.slice(split + 1))
    const giving = totals.get(key) ?? noGiving()
    report.columns?.columnIds?.forEach((id, index) => {
      const [measure, window] = id.split('.') as ['donations' | 'revenue', WindowId]
      if ((measure === 'donations' || measure === 'revenue') && window in giving[measure])
        giving[measure][window] += counted(row.data?.[index])
    })
    totals.set(key, giving)
  }
  return totals
}

/** Page visits are the de-duplicated filtered totals, never a sum of rows. */
export const readPageVisits = (report: Report): Counts => byColumn(report, report.summaryData?.filteredTotals)

function explain(status: number): string {
  if (status === 400) return 'CJA rejected the report request.'
  if (status === 401) return 'Adobe refused the admin’s sign-in.'
  if (status === 403)
    return 'The Adobe credential can’t run reports on the CJA data view yet. Adobe admins add the Experience Platform API to the Developer Console project and put its technical account in a CJA product profile with the data view.'
  if (status === 429) return 'Adobe is busy. Try again in a few minutes.'
  return `Adobe returned HTTP ${status}.`
}

type Fetcher = typeof fetch
let token: { value: string; expiresAt: number; clientId: string } | null = null
let signingIn: Promise<string> | null = null

/** A cached token, or one shared sign-in for requests made together. `rejected` is a token Adobe refused. */
function accessToken(config: CjaConfig, fetcher: Fetcher, now: number, rejected?: string): Promise<string> {
  if (token && token.clientId === config.clientId && token.value !== rejected && now < token.expiresAt - 5 * 60_000)
    return Promise.resolve(token.value)
  signingIn ??= signIn(config, fetcher, now).finally(() => {
    signingIn = null
  })
  return signingIn
}

async function signIn(config: CjaConfig, fetcher: Fetcher, now: number): Promise<string> {
  let response: Response
  try {
    response = await fetcher(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: config.clientId,
        client_secret: config.clientSecret,
        scope: config.scopes,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new CjaError('Adobe could not be reached. Try again in a few minutes.')
  }
  const body = (await response.json().catch(() => ({}))) as { access_token?: unknown; expires_in?: unknown }
  if (!response.ok || typeof body.access_token !== 'string')
    throw new CjaError('Adobe refused the admin’s sign-in. The client secret may be wrong or rotated.', response.status)
  const seconds = typeof body.expires_in === 'number' ? body.expires_in : 86_399
  token = { value: body.access_token, expiresAt: now + seconds * 1000, clientId: config.clientId }
  return token.value
}

async function report(config: CjaConfig, body: unknown, fetcher: Fetcher, now: number): Promise<Report> {
  let rejected: string | undefined
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const bearer = await accessToken(config, fetcher, now, rejected)
    let response: Response
    try {
      response = await fetcher(REPORTS_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${bearer}`,
          'x-api-key': config.clientId,
          'x-gw-ims-org-id': config.orgId,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      })
    } catch {
      throw new CjaError('Adobe Customer Journey Analytics could not be reached. Try again in a few minutes.')
    }
    // An expired or revoked token: sign in again once.
    if (response.status === 401 && attempt === 0) {
      rejected = bearer
      continue
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      console.warn(`CJA report failed: HTTP ${response.status} ${detail.slice(0, 300)}`)
      throw new CjaError(explain(response.status), response.status)
    }
    return (await response.json()) as Report
  }
  throw new CjaError(explain(401), 401)
}

export type CardClicks = {
  /** The last complete day counted, in US/Eastern. */
  dataThrough: string
  windows: Window[]
  pageVisits: Counts
  clicks: Record<string, Counts>
  /** Per donate href with appeal codes. `combined` when another href carries the same codes. */
  giving: Record<string, Giving & { codes: string; combined: boolean }>
  /** Clicks on all the given hrefs; donations and revenue for every code pair under the page's c_src codes. */
  totals: { clicks: Counts } & Giving
  loadedAt: number
}

const sum = (list: Counts[]): Counts => {
  const total = { ...ZERO }
  for (const counts of list) for (const id of Object.keys(total) as WindowId[]) total[id] += counts[id]
  return total
}

const CACHE_MS = 30 * 60_000
const cache = new Map<string, CardClicks>()

/**
 * Clicks on every given href on the Current Disasters page, page visits, and
 * Classy donations and revenue for the appeal codes on the hrefs. Cached for 30 minutes.
 */
export async function cardClicks(
  config: CjaConfig,
  hrefs: readonly string[],
  { fetcher = fetch, now = Date.now }: { fetcher?: Fetcher; now?: () => number } = {},
): Promise<CardClicks> {
  const time = now()
  const today = todayIn(time)
  const windows = windowsFor(today)
  const unique = [...new Set(hrefs.filter(Boolean))].sort()
  const key = [config.dataView, today, ...unique].join('\n')
  const cached = cache.get(key)
  if (cached && time - cached.loadedAt < CACHE_MS) return cached
  const coded = unique.flatMap(href => {
    const codes = appealCodes(href)
    return codes && SAFE_CODE.test(codes.csrc) ? [{ href, codes }] : []
  })
  const csrcs = [...new Set(coded.map(entry => entry.codes.csrc))]
  const [links, visits, donations] = await Promise.all([
    unique.length ? report(config, linkClicksRequest(config.dataView, unique, windows), fetcher, time) : null,
    report(config, pageVisitsRequest(config.dataView, windows), fetcher, time),
    csrcs.length ? report(config, donationsRequest(config.dataView, csrcs, windows), fetcher, time) : null,
  ])
  const clicks = links ? readLinkClicks(links) : {}
  const byCode = donations ? readDonations(donations) : new Map<string, Giving>()
  const keyOf = (entry: (typeof coded)[number]) => codeKey(entry.codes.csrc, entry.codes.csrc2)
  const giving: CardClicks['giving'] = {}
  for (const entry of coded)
    giving[entry.href] = {
      ...(byCode.get(keyOf(entry)) ?? noGiving()),
      codes: `c_src=${entry.codes.csrc}${entry.codes.csrc2 ? `&c_src2=${entry.codes.csrc2}` : ''}`,
      combined: coded.some(other => other.href !== entry.href && keyOf(other) === keyOf(entry)),
    }
  // The page total counts every donation under the page's c_src codes, including cards since removed.
  const sources = new Set(csrcs.map(code => code.toLowerCase()))
  const pageGiving = [...byCode].filter(([key]) => sources.has(key.slice(0, key.indexOf('|'))))
  const result: CardClicks = {
    dataThrough: ymd(Date.parse(`${today}T00:00:00Z`) - DAY),
    windows,
    pageVisits: readPageVisits(visits),
    clicks,
    giving,
    totals: {
      clicks: sum(unique.map(href => clicks[href] ?? ZERO)),
      donations: sum(pageGiving.map(([, entry]) => entry.donations)),
      revenue: sum(pageGiving.map(([, entry]) => entry.revenue)),
    },
    loadedAt: time,
  }
  if (cache.size >= 20) cache.delete(cache.keys().next().value!)
  cache.set(key, result)
  return result
}

/** For tests. */
export function forgetCardClicks() {
  cache.clear()
  token = null
  signingIn = null
}

export type ClicksResult = { state: 'ok'; data: CardClicks } | { state: 'off' } | { state: 'error'; message: string }

/** Never rejects, so the editor can show a note instead of an error page. */
export async function loadCardClicks(hrefs: readonly string[]): Promise<ClicksResult> {
  const settings = cjaConfig()
  if (!settings.ok)
    return settings.problem === 'missing'
      ? { state: 'off' }
      : { state: 'error', message: 'The Adobe credential file could not be read.' }
  try {
    return { state: 'ok', data: await cardClicks(settings.config, hrefs) }
  } catch (error) {
    if (error instanceof CjaError) return { state: 'error', message: error.message }
    console.warn('CJA clicks failed', error)
    return { state: 'error', message: 'Adobe Customer Journey Analytics could not be loaded.' }
  }
}
