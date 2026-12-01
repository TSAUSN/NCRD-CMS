import { theaterImagesUser } from '../../../../../lib/theater-images-access.ts'
import { isStrictSameOriginRequest } from '../../../../../lib/request-origin.ts'
import { readBoundedRequestBody } from '../../../../../lib/request-body.ts'
import {
  FILE_ZUID,
  formatBytes,
  ITEM_ZUID,
  MAX_SLIDE_IMAGE_BYTES,
  SLIDE_IMAGE_TYPES,
  slideImageName,
  sniffSlideImage,
  type SlideImageType,
} from '../../../../../lib/hero-slides.ts'
import { replaceSlideImage, uploadSlideImage } from '../../../../../lib/zesty-hero-slides.ts'
import { zestyConfig, ZestyError } from '../../../../../lib/zesty-disasters.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
const failure = (status: number, message: string) => Response.json({ error: { message } }, { status, headers })
const TOO_LARGE = `Images must be ${formatBytes(MAX_SLIDE_IMAGE_BYTES)} or smaller. Optimize it for the web and try again.`

/**
 * Uploads one hero slide image to the national Zesty media bin. The body is the
 * raw image; the browser checks the size first, and this route enforces it again
 * so an unoptimized file never reaches Zesty. When the slide's current image
 * (x-replace-image, with x-slide for a saved slide) is one this CMS uploaded and
 * no other slide uses, the file is overwritten in place instead of adding another.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isStrictSameOriginRequest(request, process.env['TRUST_PROXY_HEADERS'] === 'true'))
    return failure(403, 'Upload requests must come from this site.')
  const person = await theaterImagesUser()
  if (!person) return failure(404, 'Not found.')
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
  const current = request.headers.get('x-replace-image') ?? ''
  const slide = request.headers.get('x-slide') ?? ''
  try {
    const replaced =
      FILE_ZUID.test(current) && (slide === '' || ITEM_ZUID.test(slide))
        ? await replaceSlideImage(settings.config, current, slide || null, bytes, type as SlideImageType)
        : null
    const image =
      replaced ??
      (await uploadSlideImage(
        settings.config,
        bytes,
        type as SlideImageType,
        slideImageName(original, type as SlideImageType),
      ))
    console.info(
      JSON.stringify({
        event: replaced ? 'zesty_hero_image_replaced' : 'zesty_hero_image_uploaded',
        user: person.email,
        file: image.zuid,
        bytes: bytes.length,
      }),
    )
    return Response.json({ image, replaced: Boolean(replaced) }, { status: replaced ? 200 : 201, headers })
  } catch (error) {
    if (error instanceof ZestyError) return failure(502, error.message)
    console.error(JSON.stringify({ event: 'zesty_hero_image_failed', message: (error as Error).message }))
    return failure(502, 'The image could not be uploaded to Zesty. Try again.')
  }
}
