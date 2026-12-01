import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { zestyConfig } = await import('./zesty-disasters.ts')
const {
  allowedRequest,
  createSlide,
  deleteSlide,
  listNationalSlides,
  preprodUrl,
  replaceSlideImage,
  saveSlide,
  uploadSlideImage,
  zestyRequest,
} = await import('./zesty-hero-slides.ts')

const settings = zestyConfig({ ZESTY_INSTANCE_ZUID: '8-abc123-def456', ZESTY_API_TOKEN: 'sample-token' })
if (!settings.ok) throw Error('sample settings should be valid')
const config = settings.config
const ITEMS = 'https://8-abc123-def456.api.zesty.io/v1/content/models/6-d4c0fbbee5-8j61c9/items'
const SLIDE = '7-aaaaaaaaaa-bbbbbb'
const IMAGE = '3-1664456d-rssqmd'
const CDN = 'https://8hxvw8tw.media.zestyio.com/sample.jpg'

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const fields = {
  title: 'Sample slide (sample)',
  content: 'Plain text',
  image: IMAGE,
  primaryName: 'Give',
  primaryLink: 'https://give.example.test',
  secondaryName: '',
  secondaryLink: '',
}
const item = (zuid: string, version: number, data: Record<string, unknown>) => ({
  meta: { ZUID: zuid, version, updatedAt: '2026-12-01T00:00:00Z' },
  data,
})

describe('what the tool may send to Zesty', () => {
  it('has no way to publish', () => {
    expect(allowedRequest(config, { url: `${ITEMS}/publishings/batch`, method: 'POST' })).toBe(false)
    expect(allowedRequest(config, { url: `${ITEMS}/${SLIDE}/publishings`, method: 'POST' })).toBe(false)
    expect(allowedRequest(config, { url: `${ITEMS}/${SLIDE}`, method: 'PUT' })).toBe(false)
  })

  it('reaches only the Hero Sliders dataset and the national media bin', () => {
    const other = 'https://8-abc123-def456.api.zesty.io/v1/content/models/6-c2b7f2a9ad-k4frxv/items/7-beb69fc0fa-zk6tts'
    expect(allowedRequest(config, { url: other, method: 'PATCH' })).toBe(false)
    expect(allowedRequest(config, { url: 'https://media-storage.api.zesty.io/upload/gcp/other', method: 'POST' })).toBe(
      false,
    )
    expect(() => zestyRequest(config, { kind: 'read', zuid: '7-x/../../6-y' })).toThrow()
    for (const operation of [
      { kind: 'list', page: 3 },
      { kind: 'read', zuid: SLIDE },
      { kind: 'publishings', zuid: SLIDE },
      { kind: 'create', data: {} },
      { kind: 'save', zuid: SLIDE, data: {} },
      { kind: 'file', zuid: IMAGE },
    ] as const)
      expect(allowedRequest(config, zestyRequest(config, operation))).toBe(true)
  })
})

describe('listing national slides', () => {
  it('pages through the whole dataset, keeps only national slides and marks unpublished drafts', async () => {
    const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === `${ITEMS}?limit=100&page=1`)
        return reply(200, {
          data: [
            item(SLIDE, 2, { title: 'National draft', display_on_national: 1, image: IMAGE, content: '<p>Hi</p>' }),
            item('7-cccccccccc-dddddd', 4, { title: 'Live national', display_on_national: '1', sort_order: -5 }),
            item('7-eeeeeeeeee-ffffff', 1, { title: 'A location slide', display_on_national: 0 }),
            ...Array.from({ length: 97 }, (_, index) => item(`7-${index}a-b`, 1, { display_on_national: null })),
          ],
        })
      if (url.startsWith(`${ITEMS}?limit=100&page=`)) return reply(200, { data: [] })
      if (url === `${ITEMS}/${SLIDE}/publishings`) return reply(200, { data: [] })
      if (url.endsWith('/publishings')) return reply(200, { data: [{ version: 3 }] })
      if (url.endsWith(IMAGE)) return reply(200, { data: [{ id: IMAGE, url: CDN }] })
      return reply(404, {})
    })
    const slides = await listNationalSlides(config, fetcher as unknown as typeof fetch)
    expect(slides.map(slide => [slide.fields.title, slide.draft, slide.imageUrl])).toEqual([
      ['National draft', true, CDN],
      ['Live national', false, null],
    ])
    expect(slides[0]!.fields.content).toBe('Hi')
    expect(fetcher.mock.calls.every(([, init]) => init?.redirect === 'error')).toBe(true)
  })
})

describe('saving', () => {
  it('creates a new slide unpublished, always marked Display on National', async () => {
    const fetcher = vi.fn(async () => reply(201, { data: { ZUID: SLIDE } }))
    expect(await createSlide(config, fields, fetcher as unknown as typeof fetch)).toBe(SLIDE)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect([url, init.method]).toEqual([ITEMS, 'POST'])
    expect(JSON.parse(init.body as string).data).toEqual({
      title: 'Sample slide (sample)',
      content: '<p>Plain text</p>',
      image: IMAGE,
      primary_cta_name: 'Give',
      primary_cta_link: 'https://give.example.test',
      secondary_cta_name: null,
      secondary_cta_link: null,
      display_on_national: 1,
    })
    expect(fetcher).toHaveBeenCalledOnce()
  })

  function saving(current: Record<string, unknown>, published: unknown[] = [], version = 2) {
    return vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/publishings')) return reply(200, { data: published })
      if (init?.method === 'PATCH') return reply(200, { data: { version: version + 1 } })
      return reply(200, { data: item(SLIDE, version, current) })
    })
  }

  it('saves a new version of an unpublished national draft and does not publish it', async () => {
    const fetcher = saving({ display_on_national: 1, content: '<p>Plain text</p>' })
    expect(await saveSlide(config, SLIDE, 2, fields, fetcher as unknown as typeof fetch)).toBe(3)
    const patch = fetcher.mock.calls.find(([, init]) => init?.method === 'PATCH')!
    // Unchanged content is not rewritten.
    expect(JSON.parse(patch[1]!.body as string).data).not.toHaveProperty('content')
    expect(fetcher.mock.calls.some(([url]) => url.includes('publishings/batch'))).toBe(false)
  })

  it('keeps formatted content the editor cannot show unless it was replaced', async () => {
    const html = '<p>Hi</p><div><img src="https://x.test/logo.png"></div>'
    const fetcher = saving({ display_on_national: 1, content: html })
    await saveSlide(config, SLIDE, 2, { ...fields, content: '' }, fetcher as unknown as typeof fetch)
    const patch = fetcher.mock.calls.find(([, init]) => init?.method === 'PATCH')!
    expect(JSON.parse(patch[1]!.body as string).data).not.toHaveProperty('content')
  })

  it('refuses published, non-national or changed slides without writing', async () => {
    for (const [fetcher, version, message] of [
      [saving({ display_on_national: 1 }, [{ version: 1 }]), 2, /has been published/],
      [saving({ display_on_national: 0 }), 2, /not a national slide/],
      [saving({ display_on_national: 1 }), 1, /after you opened it/],
    ] as const) {
      await expect(saveSlide(config, SLIDE, version, fields, fetcher as unknown as typeof fetch)).rejects.toThrow(
        message,
      )
      expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
    }
  })
})

describe('image upload', () => {
  it('posts the file to the national bin and returns its media reference', async () => {
    const fetcher = vi.fn(async () => reply(201, { data: [{ id: IMAGE, url: CDN }] }))
    const result = await uploadSlideImage(
      config,
      new Uint8Array([0xff, 0xd8, 0xff]),
      'image/jpeg',
      'sample.jpg',
      fetcher as unknown as typeof fetch,
    )
    expect(result).toEqual({ zuid: IMAGE, url: CDN })
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://media-storage.api.zesty.io/upload/gcp/zesty-f3f36b4fc9912258178f7cdfa32990b4e98c9708')
    const form = init.body as FormData
    expect([form.get('bin_id'), form.get('group_id')]).toEqual(['1-122953a7-6ldqm4', '1-122953a7-6ldqm4'])
    expect((form.get('file') as File).name).toBe('sample.jpg')
  })
})

describe('preprod link', () => {
  it('uses the configured Zesty preview address, or the plain preprod site', () => {
    expect(preprodUrl({})).toBe('https://8hxvw8tw-dev.webengine.zesty.io/')
    expect(preprodUrl({ ZESTY_PREPROD_URL: 'https://8hxvw8tw-dev.webengine.zesty.io/?zpw=sample' })).toBe(
      'https://8hxvw8tw-dev.webengine.zesty.io/?zpw=sample',
    )
    expect(preprodUrl({ ZESTY_PREPROD_URL: 'javascript:alert(1)' })).toBe('https://8hxvw8tw-dev.webengine.zesty.io/')
    expect(preprodUrl({ ZESTY_PREPROD_URL: 'https://evil.example/' })).toBe('https://8hxvw8tw-dev.webengine.zesty.io/')
  })
})

describe('deleting', () => {
  const TOKEN_USER = '55-d0e7bdfcf9-c4h4sx'
  function deleting(meta: Record<string, unknown>, data: Record<string, unknown>, published: unknown[] = []) {
    return vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://auth.api.zesty.io/verify') return reply(200, { meta: { userZuid: TOKEN_USER } })
      if (url.endsWith('/publishings')) return reply(200, { data: published })
      if (init?.method === 'DELETE') return reply(200, { data: {} })
      return reply(200, { data: { meta: { ZUID: SLIDE, version: 2, ...meta }, data } })
    })
  }

  it('deletes an unpublished national slide this CMS created', async () => {
    const fetcher = deleting({ createdByUserZUID: TOKEN_USER }, { display_on_national: 1 })
    await deleteSlide(config, SLIDE, 2, fetcher as unknown as typeof fetch)
    const deletes = fetcher.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => url)
    expect(deletes).toEqual([`${ITEMS}/${SLIDE}`])
  })

  it('refuses slides made by people in Zesty, published, non-national or changed slides', async () => {
    for (const [fetcher, version, message] of [
      [deleting({ createdByUserZUID: '5-a4f08beaa1-hdldn0' }, { display_on_national: 1 }), 2, /created in this CMS/],
      [deleting({ createdByUserZUID: TOKEN_USER }, { display_on_national: 1 }, [{ version: 1 }]), 2, /published/],
      [deleting({ createdByUserZUID: TOKEN_USER }, { display_on_national: 0 }), 2, /not a national slide/],
      [deleting({ createdByUserZUID: TOKEN_USER }, { display_on_national: 1 }), 1, /changed after you opened/],
    ] as const) {
      await expect(deleteSlide(config, SLIDE, version, fetcher as unknown as typeof fetch)).rejects.toThrow(message)
      expect(fetcher.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
    }
  })

  it('may delete single slides only, never the model or other content', () => {
    expect(allowedRequest(config, { url: `${ITEMS}/${SLIDE}`, method: 'DELETE' })).toBe(true)
    expect(allowedRequest(config, { url: ITEMS, method: 'DELETE' })).toBe(false)
    expect(
      allowedRequest(config, {
        url: 'https://8-abc123-def456.api.zesty.io/v1/content/models/6-c2b7f2a9ad-k4frxv/items/7-beb69fc0fa-zk6tts',
        method: 'DELETE',
      }),
    ).toBe(false)
  })

  it('marks only slides created through the token as created here', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url === 'https://auth.api.zesty.io/verify') return reply(200, { meta: { userZuid: TOKEN_USER } })
      if (url === `${ITEMS}?limit=100&page=1`)
        return reply(200, {
          data: [
            { meta: { ZUID: SLIDE, version: 1, createdByUserZUID: TOKEN_USER }, data: { display_on_national: 1 } },
            {
              meta: { ZUID: '7-cccccccccc-dddddd', version: 1, createdByUserZUID: '5-a4f08beaa1-hdldn0' },
              data: { display_on_national: 1 },
            },
          ],
        })
      if (url.endsWith('/publishings')) return reply(200, { data: [] })
      return reply(200, { data: [] })
    })
    const slides = await listNationalSlides(config, fetcher as unknown as typeof fetch)
    expect(slides.map(slide => [slide.zuid, slide.createdHere])).toEqual([
      [SLIDE, true],
      ['7-cccccccccc-dddddd', false],
    ])
  })
})

describe('replacing an image in place', () => {
  const TOKEN_USER = '55-d0e7bdfcf9-c4h4sx'
  const REPLACE = 'https://media-storage.api.zesty.io/replace/gcp/zesty-f3f36b4fc9912258178f7cdfa32990b4e98c9708'
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff])
  function zesty({
    createdBy = TOKEN_USER,
    bin = '1-122953a7-6ldqm4',
    usedBy = [] as string[],
    slideCreator = TOKEN_USER,
    published = [] as unknown[],
  } = {}) {
    return vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://auth.api.zesty.io/verify') return reply(200, { meta: { userZuid: TOKEN_USER } })
      if (url.endsWith(IMAGE))
        return reply(200, {
          data: [{ id: IMAGE, url: CDN, filename: 'sample.jpg', bin_id: bin, created_by: createdBy }],
        })
      if (url === `${ITEMS}?limit=100&page=1`)
        return reply(200, {
          data: usedBy.map(zuid => ({ meta: { ZUID: zuid, version: 1 }, data: { image: IMAGE } })),
        })
      if (url.endsWith('/publishings')) return reply(200, { data: published })
      if (url === REPLACE && init?.method === 'PUT') return reply(200, { status: 'OK' })
      if (url === `${ITEMS}/${SLIDE}`)
        return reply(200, {
          data: {
            meta: { ZUID: SLIDE, version: 2, createdByUserZUID: slideCreator },
            data: { display_on_national: 1 },
          },
        })
      return reply(200, { data: [] })
    })
  }
  const replaced = (fetcher: ReturnType<typeof zesty>) =>
    fetcher.mock.calls.some(([url, init]) => url === REPLACE && init?.method === 'PUT')

  it('overwrites a CMS-uploaded image used only by this unpublished CMS slide, keeping its reference', async () => {
    const fetcher = zesty({ usedBy: [SLIDE] })
    const result = await replaceSlideImage(config, IMAGE, SLIDE, JPEG, 'image/jpeg', fetcher as unknown as typeof fetch)
    expect(result).toEqual({ zuid: IMAGE, url: CDN })
    const put = fetcher.mock.calls.find(([url]) => url === REPLACE)!
    const form = put[1]!.body as FormData
    expect(form.get('file_id')).toBe(IMAGE)
    expect((form.get('file') as File).name).toBe('sample.jpg')
  })

  it('overwrites an image uploaded for a new slide that is not saved yet', async () => {
    const fetcher = zesty()
    expect(
      await replaceSlideImage(config, IMAGE, null, JPEG, 'image/jpeg', fetcher as unknown as typeof fetch),
    ).toEqual({
      zuid: IMAGE,
      url: CDN,
    })
  })

  it('leaves shared, someone else’s, other-bin or live images alone so a new file is uploaded instead', async () => {
    for (const [fetcher, slide] of [
      [zesty({ createdBy: '5-a4f08beaa1-hdldn0' }), SLIDE],
      [zesty({ bin: '1-other-bin' }), SLIDE],
      [zesty({ usedBy: [SLIDE, '7-cccccccccc-dddddd'] }), SLIDE],
      [zesty({ usedBy: ['7-cccccccccc-dddddd'] }), null],
      [zesty({ published: [{ version: 1 }] }), SLIDE],
      [zesty({ slideCreator: '5-a4f08beaa1-hdldn0' }), SLIDE],
    ] as const) {
      expect(
        await replaceSlideImage(config, IMAGE, slide, JPEG, 'image/jpeg', fetcher as unknown as typeof fetch),
      ).toBeNull()
      expect(replaced(fetcher)).toBe(false)
    }
  })
})
