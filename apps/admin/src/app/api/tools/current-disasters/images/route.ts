import { toolUser } from '../../../../../lib/tool-access.ts'
import { handleImageUpload } from '../../../../../lib/image-upload-route.ts'
import { uploadSlideImage } from '../../../../../lib/zesty-hero-slides.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Uploads one disaster card image (1 MB or less) to the national Zesty media bin, where card images already live. */
export async function POST(request: Request): Promise<Response> {
  return handleImageUpload(
    request,
    () => toolUser('current_disasters'),
    async ({ config, bytes, type, filename }) => ({
      image: await uploadSlideImage(config, bytes, type, filename),
      replaced: false,
    }),
    'zesty_disaster_image',
  )
}
