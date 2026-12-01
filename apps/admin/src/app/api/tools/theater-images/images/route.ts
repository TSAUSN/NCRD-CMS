import { theaterImagesUser } from '../../../../../lib/theater-images-access.ts'
import { handleImageUpload } from '../../../../../lib/image-upload-route.ts'
import { FILE_ZUID, ITEM_ZUID } from '../../../../../lib/hero-slides.ts'
import { replaceSlideImage, uploadSlideImage } from '../../../../../lib/zesty-hero-slides.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Uploads one hero slide image to the national Zesty media bin. The browser
 * checks the size first, and the shared handler enforces it again so an
 * unoptimized file never reaches Zesty. When the slide's current image
 * (x-replace-image, with x-slide for a saved slide) is one this CMS uploaded and
 * no other slide uses, the file is overwritten in place instead of adding another.
 */
export async function POST(request: Request): Promise<Response> {
  const current = request.headers.get('x-replace-image') ?? ''
  const slide = request.headers.get('x-slide') ?? ''
  return handleImageUpload(
    request,
    theaterImagesUser,
    async ({ config, bytes, type, filename }) => {
      const replaced =
        FILE_ZUID.test(current) && (slide === '' || ITEM_ZUID.test(slide))
          ? await replaceSlideImage(config, current, slide || null, bytes, type)
          : null
      return { image: replaced ?? (await uploadSlideImage(config, bytes, type, filename)), replaced: Boolean(replaced) }
    },
    'zesty_hero_image',
  )
}
