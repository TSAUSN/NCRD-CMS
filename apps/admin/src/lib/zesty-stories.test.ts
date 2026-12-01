import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { zestyConfig } = await import('./zesty-disasters.ts')
const {
  allowedStoryRequest,
  deleteStory,
  forgetStoryList,
  listNationalStories,
  publishStory,
  readStory,
  saveStory,
  storyRequest,
} = await import('./zesty-stories.ts')
const { blankStory } = await import('./national-stories.ts')

const settings = zestyConfig({ ZESTY_INSTANCE_ZUID: '8-abc123-def456', ZESTY_API_TOKEN: 'sample-token' })
if (!settings.ok) throw Error('sample settings should be valid')
const config = settings.config
const ITEMS = 'https://8-abc123-def456.api.zesty.io/v1/content/models/6-80c7e29486-k0pq6s/items'
const STORY = '7-aaaaaaaaaa-bbbbbb'
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const fields = { ...blankStory('2026-12-01'), title: 'Donut Day (sample)', image: '3-1664456d-rssqmd' }

const item = (data: Record<string, unknown>, web: Record<string, unknown> = {}, version = 3) => ({
  meta: { ZUID: STORY, version, contentModelZUID: '6-80c7e29486-k0pq6s', langID: 1 },
  data,
  web: { pathPart: 'old-title', path: '/stories/old-title/', parentZUID: '7-988ac392c5-cl93cs', ...web },
})

function zesty({
  national = 1,
  published = [] as unknown[],
  version = 3,
  listPage = [] as unknown[],
}: { national?: number; published?: unknown[]; version?: number; listPage?: unknown[] } = {}) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith(`${ITEMS}?limit=100&page=`)) return reply(200, { data: url.endsWith('page=1') ? listPage : [] })
    if (url.endsWith('/publishings')) return reply(200, { data: published })
    if (url === ITEMS && init?.method === 'POST') return reply(201, { data: { ZUID: STORY } })
    if (init?.method === 'PUT') return reply(200, { data: { version: version + 1 } })
    if (init?.method === 'DELETE' || url.endsWith('/publishings/batch')) return reply(200, { data: {} })
    return reply(200, {
      data: item({ title: 'Old title', display_on_national: national, body: '<p>Hi</p>' }, {}, version),
    })
  })
}
const calls = (fetcher: ReturnType<typeof zesty>, method: string) =>
  fetcher.mock.calls.filter(([, init]) => init?.method === method)

beforeEach(() => forgetStoryList())

describe('what the tool may send to Zesty', () => {
  it('reaches only the Stories Entries model', () => {
    for (const operation of [
      { kind: 'list', page: 56 },
      { kind: 'read', zuid: STORY },
      { kind: 'publishings', zuid: STORY },
      { kind: 'create', body: {} },
      { kind: 'update', zuid: STORY, body: {} },
      { kind: 'publish', zuid: STORY, version: 2 },
      { kind: 'delete', zuid: STORY },
    ] as const)
      expect(allowedStoryRequest(config, storyRequest(config, operation))).toBe(true)
    const hero = 'https://8-abc123-def456.api.zesty.io/v1/content/models/6-d4c0fbbee5-8j61c9/items/7-aaaaaaaaaa-bbbbbb'
    expect(allowedStoryRequest(config, { url: hero, method: 'DELETE' })).toBe(false)
    expect(allowedStoryRequest(config, { url: ITEMS, method: 'DELETE' })).toBe(false)
    expect(() => storyRequest(config, { kind: 'read', zuid: '../6-x' })).toThrow()
  })
})

describe('listing', () => {
  it('lists only national stories, newest first, and caches the read', async () => {
    const fetcher = zesty({
      listPage: [
        {
          meta: { ZUID: '7-a-a', version: 1 },
          data: { title: 'Older', display_on_national: 1, story_date_picker: '2026-01-02' },
          web: {},
        },
        {
          meta: { ZUID: '7-b-b', version: 1 },
          data: { title: 'Local', display_on_national: 0, story_date_picker: '2026-06-01' },
          web: {},
        },
        {
          meta: { ZUID: '7-c-c', version: 1 },
          data: { title: 'Newer', display_on_national: '1', story_date_picker: '2026-11-30' },
          web: { path: '/stories/newer/' },
        },
      ],
    })
    const first = await listNationalStories(config, {}, fetcher as unknown as typeof fetch)
    expect(first.stories.map(story => story.title)).toEqual(['Newer', 'Older'])
    const reads = fetcher.mock.calls.length
    await listNationalStories(config, {}, fetcher as unknown as typeof fetch)
    expect(fetcher.mock.calls.length).toBe(reads)
  })
})

describe('saving', () => {
  it('creates a national story under /stories/ with an address from the title and the image as meta image', async () => {
    const fetcher = zesty({
      listPage: [{ meta: { ZUID: '7-x-x', version: 1 }, data: {}, web: { pathPart: 'donut-day-sample' } }],
    })
    const saved = await saveStory(
      config,
      { zuid: null, version: null, fields, body: '<p>Body</p>' },
      fetcher as unknown as typeof fetch,
    )
    expect(saved).toEqual({ zuid: STORY, version: null, path: '/stories/donut-day-sample-2/' })
    const sent = JSON.parse(calls(fetcher, 'POST')[0]![1]!.body as string)
    expect(sent.data).toMatchObject({
      title: 'Donut Day (sample)',
      image: '3-1664456d-rssqmd',
      og_image: '3-1664456d-rssqmd',
      display_on_national: 1,
      page_layout: 'Image Landscape',
      story_date_picker: '2026-12-01',
      body: '<p>Body</p>',
    })
    expect(sent.web).toMatchObject({
      parentZUID: '7-988ac392c5-cl93cs',
      pathPart: 'donut-day-sample-2',
      metaTitle: 'Donut Day (sample)',
      metaLinkText: 'Donut Day (sample)',
      canonicalTagMode: 1,
    })
  })

  it('saves a never-published story with an address that follows the title, keeping fields it does not edit', async () => {
    const fetcher = zesty()
    const saved = await saveStory(
      config,
      { zuid: STORY, version: 3, fields, body: null },
      fetcher as unknown as typeof fetch,
    )
    expect(saved.version).toBe(4)
    const sent = JSON.parse(calls(fetcher, 'PUT')[0]![1]!.body as string)
    expect(sent.web.pathPart).toBe('donut-day-sample')
    expect(sent.data.body).toBe('<p>Hi</p>')
    expect(sent.web).not.toHaveProperty('path')
    expect(calls(fetcher, 'POST').some(([url]) => String(url).includes('publishings'))).toBe(false)
  })

  it('keeps the address of a story that has been live', async () => {
    const fetcher = zesty({ published: [{ version: 2, _active: true, unpublishAt: null }] })
    await saveStory(config, { zuid: STORY, version: 3, fields, body: '<p>New</p>' }, fetcher as unknown as typeof fetch)
    const sent = JSON.parse(calls(fetcher, 'PUT')[0]![1]!.body as string)
    expect(sent.web.pathPart).toBe('old-title')
    expect(sent.data.body).toBe('<p>New</p>')
  })

  it('refuses a story changed since it was opened, or one not marked national', async () => {
    for (const [fetcher, message] of [
      [zesty({ version: 5 }), /after you opened it/],
      [zesty({ national: 0 }), /not marked Display on National/],
    ] as const) {
      await expect(
        saveStory(config, { zuid: STORY, version: 3, fields, body: null }, fetcher as unknown as typeof fetch),
      ).rejects.toThrow(message)
      expect(calls(fetcher, 'PUT')).toEqual([])
    }
  })
})

describe('status, publishing and deleting', () => {
  it('reports the live version and the body’s editing mode', async () => {
    const fetcher = zesty({ published: [{ version: 2, _active: true, unpublishAt: null }] })
    const story = await readStory(config, STORY, fetcher as unknown as typeof fetch)
    expect(story).toMatchObject({ version: 3, liveVersion: 2, everPublished: true, bodyMode: 'rich' })
  })

  it('publishes the version the editor opened, and refuses a newer one', async () => {
    const fetcher = zesty()
    expect(await publishStory(config, STORY, 3, fetcher as unknown as typeof fetch)).toBe(3)
    const batch = calls(fetcher, 'POST').find(([url]) => String(url).endsWith('/publishings/batch'))!
    expect(JSON.parse(batch[1]!.body as string)).toEqual([
      { ZUID: STORY, version: 3, publishAt: 'now', unpublishAt: 'never' },
    ])
    await expect(publishStory(config, STORY, 2, zesty() as unknown as typeof fetch)).rejects.toThrow(/changed/)
  })

  it('deletes national stories only', async () => {
    const fetcher = zesty()
    await deleteStory(config, STORY, fetcher as unknown as typeof fetch)
    expect(calls(fetcher, 'DELETE').map(([url]) => url)).toEqual([`${ITEMS}/${STORY}`])
    const local = zesty({ national: 0 })
    await expect(deleteStory(config, STORY, local as unknown as typeof fetch)).rejects.toThrow(/not marked/)
    expect(calls(local, 'DELETE')).toEqual([])
  })
})
