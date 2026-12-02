import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { AnalyticsError, allowedAnalyticsRequest, forgetAnalytics, ga4Config, pathVariants, storyAnalytics } =
  await import('./ga4-stories.ts')
const { rangeFrom } = await import('./analytics-range.ts')

const settings = ga4Config({ GA4_PROPERTY_ID: '123456789' })
if (!settings.ok) throw Error('sample settings should be valid')
const config = settings.config
const URL = 'https://analyticsdata.googleapis.com/v1beta/properties/123456789:batchRunReports'
const range = rangeFrom({ range: '7d' }, '2026-12-02')
const token = async () => 'sample-token'
const row = (dims: string[], metrics: number[]) => ({
  dimensionValues: dims.map(value => ({ value })),
  metricValues: metrics.map(value => ({ value: String(value) })),
})

const reports = {
  reports: [
    { rows: [row(['current'], [200, 50, 3000, 0.6]), row(['previous'], [100, 40, 2000, 0.5])] },
    { rows: [row(['20261125'], [30]), row(['20261201'], [70])] },
    {
      rows: [
        row(['/stories/donut-day/'], [120, 30, 1800]),
        row(['/stories/donut-day'], [30, 10, 200]),
        row(['/stories/relief/'], [50, 10, 1000]),
      ],
    },
  ],
}

beforeEach(() => forgetAnalytics())

describe('GA4 settings and requests', () => {
  it('needs a numeric property ID', () => {
    expect(ga4Config({}).ok).toBe(false)
    expect(ga4Config({ GA4_PROPERTY_ID: 'G-ABC123' }).ok).toBe(false)
    expect(ga4Config({ GA4_PROPERTY_ID: ' 123456789 ', GA4_HOSTNAMES: 'www.salvationarmyusa.org, bad host' })).toEqual({
      ok: true,
      config: { property: '123456789', hostnames: ['www.salvationarmyusa.org'] },
    })
  })

  it('reaches only the configured property’s report endpoint', () => {
    expect(allowedAnalyticsRequest(config, { url: URL, method: 'POST' })).toBe(true)
    expect(allowedAnalyticsRequest(config, { url: URL.replace('123456789', '987654321'), method: 'POST' })).toBe(false)
    expect(allowedAnalyticsRequest(config, { url: URL, method: 'GET' })).toBe(false)
  })

  it('matches each story path with and without the trailing slash', () => {
    expect(pathVariants(['/stories/a/', '/stories/b', 'relative', '/'])).toEqual([
      '/stories/a',
      '/stories/a/',
      '/stories/b',
      '/stories/b/',
    ])
  })
})

describe('reading the reports', () => {
  it('sums totals, fills empty days, merges slash variants, and caches the result', async () => {
    const fetcher = vi.fn(async () => Response.json(reports))
    const result = await storyAnalytics(config, ['/stories/donut-day/', '/stories/relief/'], range, {
      fetcher: fetcher as unknown as typeof fetch,
      token,
      now: () => 1_000,
    })
    expect(result.totals).toEqual({ views: 200, users: 50, avgEngagementSeconds: 60, engagementRate: 0.6 })
    expect(result.previous.views).toBe(100)
    expect(result.daily).toHaveLength(7)
    expect(result.daily[0]).toEqual({ date: '2026-11-25', views: 30 })
    expect(result.daily[1]).toEqual({ date: '2026-11-26', views: 0 })
    expect(result.stories[0]).toEqual({ path: '/stories/donut-day/', views: 150, users: 40, avgEngagementSeconds: 50 })

    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(URL)
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
    const sent = JSON.parse(init.body as string)
    expect(sent.requests[0].dateRanges).toEqual([
      { startDate: '2026-11-25', endDate: '2026-12-01', name: 'current' },
      { startDate: '2026-11-18', endDate: '2026-11-24', name: 'previous' },
    ])
    expect(sent.requests[0].dimensionFilter.filter.inListFilter.values).toContain('/stories/relief')

    await storyAnalytics(config, ['/stories/donut-day/', '/stories/relief/'], range, {
      fetcher: fetcher as unknown as typeof fetch,
      token,
      now: () => 2_000,
    })
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('explains missing access and a disabled API in plain words', async () => {
    for (const [status, body, message] of [
      [403, '{"error":{"status":"PERMISSION_DENIED"}}', /Viewer access/],
      [403, '{"error":{"details":[{"reason":"SERVICE_DISABLED"}]}}', /not turned on/],
    ] as const) {
      forgetAnalytics()
      const fetcher = vi.fn(async () => new Response(body, { status }))
      const attempt = storyAnalytics(config, ['/stories/a/'], range, {
        fetcher: fetcher as unknown as typeof fetch,
        token,
      })
      await expect(attempt).rejects.toBeInstanceOf(AnalyticsError)
      await expect(
        storyAnalytics(config, ['/stories/a/'], range, { fetcher: fetcher as unknown as typeof fetch, token }),
      ).rejects.toThrow(message)
    }
  })

  it('reports a missing Google identity without leaking details', async () => {
    const failing = async () => {
      throw new Error('metadata.google.internal ENOTFOUND')
    }
    await expect(storyAnalytics(config, ['/stories/a/'], range, { token: failing })).rejects.toThrow(
      /only loads on Cloud Run/,
    )
  })
})
