// The checks every Zesty image upload route shares: same-origin request, a
// permitted person, a JPEG, PNG or WebP of 1 MB or less whose bytes match its
// type. The route supplies the access check and what to do with the image.
import { isStrictSameOriginRequest } from './request-origin.ts'
import { readBoundedRequestBody } from './request-body.ts'
import {
  formatBytes,
  MAX_SLIDE_IMAGE_BYTES,
  SLIDE_IMAGE_TYPES,
  slideImageName,
  sniffSlideImage,
  type SlideImageType,
} from './hero-slides.ts'
import { zestyConfig, ZestyError, type ZestyConfig } from './zesty-disasters.ts'

const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
const failure = (status: number, message: string) => Response.json({ error: { message } }, { status, headers })
const TOO_LARGE = `Images must be ${formatBytes(MAX_SLIDE_IMAGE_BYTES)} or smaller. Optimize it for the web and try again.`

export type ImageUpload = { config: ZestyConfig; bytes: Uint8Array; type: SlideImageType; filename: string }

export async function handleImageUpload(
  request: Request,
  person: () => Promise<{ email: string } | null>,
  store: (upload: ImageUpload) => Promise<{ image: { zuid: string; url: string }; replaced: boolean }>,
  event: string,
): Promise<Response> {
  if (!isStrictSameOriginRequest(request, process.env['TRUST_PROXY_HEADERS'] === 'true'))
    return failure(403, 'Upload requests must come from this site.')
  const user = await person()
  if (!user) return failure(404, 'Not found.')
  const type = request.headers.get('content-type')?.trim().toLowerCase() ?? ''
  if (!(type in SLIDE_IMAGE_TYPES)) return failure(415, 'Choose a JPEG, PNG or WebP image.')
  const declared = request.headers.get('content-length')
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_SLIDE_IMAGE_BYTES))
    return failure(413, TOO_LARGE)
  let bytes: Uint8Array
  try {
    bytes = await readBoundedRequestBody(request, MAX_SLIDE_IMAGE_BYTES)
  } catch (error) {
    if ((error as Error).message === 'too-large') return failure(413, TOO_LARGE)
    return failure(400, 'The image did not arrive completely. Try again.')
  }
  if (!bytes.length || (declared !== null && bytes.length !== Number(declared)))
    return failure(400, 'The image did not arrive completely. Try again.')
  if (sniffSlideImage(bytes) !== type) return failure(415, 'This file is not the JPEG, PNG or WebP image it claims.')
  let original = ''
  try {
    original = decodeURIComponent(request.headers.get('x-image-name') ?? '').slice(0, 200)
  } catch {
    original = ''
  }
  const settings = zestyConfig()
  if (!settings.ok) return failure(503, 'The Zesty connection is not set up on this server.')
  try {
    const { image, replaced } = await store({
      config: settings.config,
      bytes,
      type: type as SlideImageType,
      filename: slideImageName(original, type as SlideImageType),
    })
    console.info(
      JSON.stringify({
        event: replaced ? `${event}_replaced` : `${event}_uploaded`,
        user: user.email,
        file: image.zuid,
        bytes: bytes.length,
      }),
    )
    return Response.json({ image, replaced }, { status: replaced ? 200 : 201, headers })
  } catch (error) {
    if (error instanceof ZestyError) return failure(502, error.message)
    console.error(JSON.stringify({ event: `${event}_failed`, message: (error as Error).message }))
    return failure(502, 'The image could not be uploaded to Zesty. Try again.')
  }
}
