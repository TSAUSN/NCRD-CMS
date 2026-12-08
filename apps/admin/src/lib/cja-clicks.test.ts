import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const {
  cardClicks,
  CjaError,
  cjaConfig,
  credentialFromJson,
  forgetCardClicks,
  linkClicksRequest,
  readLinkClicks,
  readPageVisits,
  todayIn,
  windowsFor,
} = await import('./cja-clicks.ts')

const config = {
  clientId: 'sample-client',
  clientSecret: 'sample-secret',
  orgId: 'SAMPLE@AdobeOrg',
  scopes: 'openid,AdobeID',
  dataView: 'dv_sample',
}
const GIVE =
  'https://give.helpsalvationarmy.org/give/166081#!/donation/checkout?c_src=USNwebsiteCurrentDisasters&c_src2=HurricaneIsaias'
const STORY = 'https://salarmyeds.org/index.php/2026/10/07/hurricane-isaias/'
// 8 December 2026, 12:00 US/Eastern.
const NOON = Date.parse('2026-12-08T17:00:00Z')

beforeEach(() => forgetCardClicks())

describe('CJA credential', () => {
  it('finds the fields in a Developer Console download, whatever the nesting or key case', () => {
    expect(
      credentialFromJson({
        project: {
          workspace: {
            details: {
              credentials: [
                {
                  oauth_server_to_server: {
                    CLIENT_ID: 'id',
                    CLIENT_SECRETS: ['secret', 'older'],
                    ORG_ID: 'org@AdobeOrg',
                    SCOPES: ['openid', 'AdobeID'],
                  },
                },
              ],
            },
          },
        },
      }),
    ).toEqual({ clientId: 'id', clientSecret: 'secret', orgId: 'org@AdobeOrg', scopes: 'openid,AdobeID' })
    expect(credentialFromJson({ client_id: 'id' })).toBeNull()
  })

  it('prefers the four settings, falls back to the local file, and says when neither works', () => {
    const env = { ADOBE_CLIENT_ID: 'a', ADOBE_CLIENT_SECRET: 'b', ADOBE_ORG_ID: 'c', ADOBE_SCOPES: 'd' }
    expect(cjaConfig(env)).toEqual({
      ok: true,
      config: { clientId: 'a', clientSecret: 'b', orgId: 'c', scopes: 'd', dataView: 'dv_67e454513518a337988baa68' },
    })
    const file = JSON.stringify({ client_id: 'a', client_secret: 'b', ims_org_id: 'c', scopes: 'd' })
    expect(cjaConfig({ ADOBE_CREDENTIALS_FILE: '/x.json', CJA_DATA_VIEW_ID: 'dv_other' }, () => file)).toMatchObject({
      ok: true,
      config: { clientId: 'a', dataView: 'dv_other' },
    })
    expect(cjaConfig({})).toEqual({ ok: false, problem: 'missing' })
    expect(cjaConfig({ ADOBE_CREDENTIALS_FILE: '/x.json' }, () => 'not json')).toEqual({
      ok: false,
      problem: 'unreadable',
    })
  })
})

describe('CJA dates and requests', () => {
  it('counts complete days in US/Eastern, never today', () => {
    expect(todayIn(Date.parse('2026-12-09T03:00:00Z'))).toBe('2026-12-08')
    expect(windowsFor('2026-12-08')).toEqual([
      { id: 'last7', from: '2026-12-01', to: '2026-12-08' },
      { id: 'last30', from: '2026-11-08', to: '2026-12-08' },
      { id: 'last90', from: '2026-09-09', to: '2026-12-08' },
    ])
  })

  it('asks for every href in one request, scoped to the page by domain and path', () => {
    const request = linkClicksRequest('dv_sample', [GIVE, STORY], windowsFor('2026-12-08'))
    expect(request.dimension).toBe('variables/web.webInteraction.URL')
    expect(request.search).toEqual({ itemIds: [GIVE, STORY] })
    expect(request.globalFilters).toEqual([
      { type: 'dateRange', dateRange: '2026-09-09T00:00:00.000/2026-12-08T00:00:00.000' },
    ])
    expect(request.metricContainer.metrics[0]).toEqual({
      columnId: 'last7',
      id: 'metrics/web.webInteraction.linkClicks.value',
      filters: ['onDomain', 'onPage', 'last7'],
    })
    expect(request.metricContainer.metricFilters).toContainEqual({
      id: 'onPage',
      type: 'breakdown',
      dimension: 'variables/_thesalvationarmy.web.webPageDetails.path',
      itemId: '/disaster-relief/current-national-and-international-disaster-efforts/',
    })
  })

  it('reads rows by exact href and page visits from the filtered totals', () => {
    const columns = { columnIds: ['last7', 'last30', 'last90'] }
    expect(readLinkClicks({ columns, rows: [{ value: GIVE, data: [3, 11, 43] }] })).toEqual({
      [GIVE]: { last7: 3, last30: 11, last90: 43 },
    })
    expect(
      readPageVisits({
        columns,
        rows: [{ value: 'x', data: [1, 1, 1] }],
        summaryData: { filteredTotals: [356, 930, 2419] },
      }),
    ).toEqual({ last7: 356, last30: 930, last90: 2419 })
  })
})

describe('cardClicks', () => {
  const columns = { columnIds: ['last7', 'last30', 'last90'] }
  function adobe(reportStatus: number[] = []) {
    const calls: { url: string; body: string }[] = []
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body) })
      if (String(url).startsWith('https://ims-na1.adobelogin.com/'))
        return Response.json({ access_token: `token-${calls.length}`, expires_in: 86_399 })
      const status = reportStatus.shift() ?? 200
      if (status !== 200) return new Response('{"error_code":"403027"}', { status })
      const body = JSON.parse(String(init?.body)) as { dimension: string }
      return Response.json(
        body.dimension === 'variables/web.webInteraction.URL'
          ? { columns, rows: [{ value: GIVE, data: [3, 11, 43] }] }
          : { columns, summaryData: { filteredTotals: [356, 930, 2419] } },
      )
    })
    return { calls, fetcher: fetcher as unknown as typeof fetch }
  }

  it('signs in once, sends both reports, and caches the result', async () => {
    const { calls, fetcher } = adobe()
    const result = await cardClicks(config, [STORY, GIVE, GIVE, ''], { fetcher, now: () => NOON })
    expect(result).toMatchObject({
      dataThrough: '2026-12-07',
      pageVisits: { last7: 356, last30: 930, last90: 2419 },
      clicks: { [GIVE]: { last7: 3, last30: 11, last90: 43 } },
    })
    expect(calls.map(call => call.url)).toEqual([
      'https://ims-na1.adobelogin.com/ims/token/v3',
      'https://cja.adobe.io/reports',
      'https://cja.adobe.io/reports',
    ])
    expect(calls[0]!.body).toContain('grant_type=client_credentials')
    expect(JSON.parse(calls[1]!.body).search.itemIds).toEqual([GIVE, STORY])
    await cardClicks(config, [GIVE, STORY], { fetcher, now: () => NOON + 60_000 })
    expect(calls).toHaveLength(3)
  })

  it('signs in again once when Adobe rejects the token', async () => {
    const { calls, fetcher } = adobe([401])
    await cardClicks(config, [GIVE], { fetcher, now: () => NOON })
    expect(calls.filter(call => call.url.includes('adobelogin')).length).toBe(2)
  })

  it('explains a missing CJA permission without exposing the secret', async () => {
    const { fetcher } = adobe([403, 403])
    const error = await cardClicks(config, [GIVE], { fetcher, now: () => NOON }).catch(caught => caught)
    expect(error).toBeInstanceOf(CjaError)
    expect(error.status).toBe(403)
    expect(error.message).toContain('Experience Platform API')
    expect(error.message).not.toContain('sample-secret')
  })
})
