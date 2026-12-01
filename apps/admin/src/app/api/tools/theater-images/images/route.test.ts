import { beforeEach, expect, it, vi } from 'vitest'

const stubs = vi.hoisted(() => ({ user: vi.fn(), upload: vi.fn(), replace: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('../../../../../lib/theater-images-access.ts', () => ({ theaterImagesUser: stubs.user }))
vi.mock('../../../../../lib/zesty-hero-slides.ts', () => ({
  uploadSlideImage: stubs.upload,
  replaceSlideImage: stubs.replace,
}))
const { POST } = await import('./route.ts')

const JPEG = [0xff, 0xd8, 0xff, 0xe0]
function upload(
  bytes: Uint8Array,
  type = 'image/jpeg',
  origin = 'https://cms.example.test',
  extra: Record<string, string> = {},
) {
  return new Request('https://cms.example.test/api/tools/theater-images/images', {
    method: 'POST',
    body: bytes as BodyInit,
    headers: {
      origin,
      host: 'cms.example.test',
      'sec-fetch-site': 'same-origin',
      'content-type': type,
      'content-length': String(bytes.length),
      'x-image-name': encodeURIComponent('Sample hero.jpg'),
      ...extra,
    },
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('ZESTY_INSTANCE_ZUID', '8-abc123-def456')
  vi.stubEnv('ZESTY_API_TOKEN', 'sample-token')
  stubs.user.mockResolvedValue({ email: 'manager@example.test', isSuperAdmin: false })
  stubs.upload.mockResolvedValue({ zuid: '3-abc-def', url: 'https://8hxvw8tw.media.zestyio.com/Sample-hero.jpg' })
})

it('uploads an image of 1 MB or less to Zesty', async () => {
  const bytes = new Uint8Array(1_000_000)
  bytes.set(JPEG)
  const response = await POST(upload(bytes))
  expect(response.status).toBe(201)
  expect(stubs.upload).toHaveBeenCalledWith(expect.anything(), bytes, 'image/jpeg', 'Sample-hero.jpg')
})

it('refuses anything over 1 MB before it reaches Zesty', async () => {
  const bytes = new Uint8Array(1_000_001)
  bytes.set(JPEG)
  const response = await POST(upload(bytes))
  expect(response.status).toBe(413)
  expect(((await response.json()) as { error: { message: string } }).error.message).toMatch(/Optimize it for the web/)
  expect(stubs.upload).not.toHaveBeenCalled()
})

it('refuses files that are not the image type they claim, and other people', async () => {
  expect((await POST(upload(new TextEncoder().encode('<svg onload="x">'), 'image/jpeg'))).status).toBe(415)
  expect((await POST(upload(new Uint8Array(JPEG), 'image/svg+xml'))).status).toBe(415)
  expect((await POST(upload(new Uint8Array(JPEG), 'image/jpeg', 'https://elsewhere.example'))).status).toBe(403)
  stubs.user.mockResolvedValue(null)
  expect((await POST(upload(new Uint8Array(JPEG)))).status).toBe(404)
  expect(stubs.upload).not.toHaveBeenCalled()
})

it('overwrites the slide’s current image when the server allows it, and uploads a new file otherwise', async () => {
  const bytes = new Uint8Array(JPEG)
  const replaceHeaders = { 'x-replace-image': '3-1664456d-rssqmd', 'x-slide': '7-aaaaaaaaaa-bbbbbb' }
  stubs.replace.mockResolvedValueOnce({ zuid: '3-1664456d-rssqmd', url: 'https://8hxvw8tw.media.zestyio.com/a.jpg' })
  const first = await POST(upload(bytes, 'image/jpeg', 'https://cms.example.test', replaceHeaders))
  expect(first.status).toBe(200)
  expect(await first.json()).toMatchObject({ replaced: true, image: { zuid: '3-1664456d-rssqmd' } })
  expect(stubs.replace).toHaveBeenCalledWith(
    expect.anything(),
    '3-1664456d-rssqmd',
    '7-aaaaaaaaaa-bbbbbb',
    bytes,
    'image/jpeg',
  )
  expect(stubs.upload).not.toHaveBeenCalled()
  stubs.replace.mockResolvedValueOnce(null)
  const second = await POST(upload(bytes, 'image/jpeg', 'https://cms.example.test', replaceHeaders))
  expect(second.status).toBe(201)
  expect(stubs.upload).toHaveBeenCalledOnce()
})
