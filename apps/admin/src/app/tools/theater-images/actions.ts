'use server'

import { revalidatePath } from 'next/cache'
import { theaterImagesUser } from '../../../lib/theater-images-access.ts'
import { ITEM_ZUID, validateSlide, type SlideFields, type SlideProblem } from '../../../lib/hero-slides.ts'
import { createSlide, deleteSlide, saveSlide } from '../../../lib/zesty-hero-slides.ts'
import { zestyConfig, ZestyError } from '../../../lib/zesty-disasters.ts'

export type SaveResult =
  | { ok: true; zuid: string; version: number | null; message: string }
  | { ok: false; message: string; problems?: SlideProblem[]; conflict?: true }

const DENIED = {
  ok: false,
  message: 'Only a USN Theater Image Manager or super admin can save national hero slides.',
} as const

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null
}

/** Server actions accept anything a caller sends, so the fields are rebuilt one by one. */
function readFields(value: unknown): SlideFields | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const fields = {
    title: text(raw['title'], 400),
    content: text(raw['content'], 4000),
    primaryName: text(raw['primaryName'], 200),
    primaryLink: text(raw['primaryLink'], 2000),
    secondaryName: text(raw['secondaryName'], 200),
    secondaryLink: text(raw['secondaryLink'], 2000),
  }
  const image = raw['image'] === null ? null : text(raw['image'], 60)
  if (Object.values(fields).some(field => field === null) || (raw['image'] !== null && image === null)) return null
  return { ...(fields as Omit<SlideFields, 'image'>), image }
}

/**
 * Saves a national hero slide in Zesty without publishing it. A new slide is
 * created; an existing one must be national and never published. The saved
 * version shows on the preprod site; publishing stays with Zesty's own users.
 */
export async function saveHeroSlide(input: { zuid: unknown; version: unknown; fields: unknown }): Promise<SaveResult> {
  const person = await theaterImagesUser()
  if (!person) return DENIED
  const fields = readFields(input.fields)
  const zuid = input.zuid
  const version = input.version
  const isNew = zuid === null
  if (
    !fields ||
    (!isNew && (typeof zuid !== 'string' || !ITEM_ZUID.test(zuid))) ||
    (!isNew && (typeof version !== 'number' || !Number.isInteger(version)))
  )
    return { ok: false, message: 'The slide could not be read. Reload the page and try again.' }
  const problems = validateSlide(fields)
  if (problems.length) return { ok: false, message: 'Fix the highlighted fields before saving.', problems }
  const settings = zestyConfig()
  if (!settings.ok) return { ok: false, message: 'The Zesty connection is not set up on this server.' }
  try {
    const saved = isNew
      ? { zuid: await createSlide(settings.config, fields), version: null }
      : {
          zuid: zuid as string,
          version: await saveSlide(settings.config, zuid as string, version as number, fields),
        }
    // Cloud Logging keeps this line as the record of who saved which slide.
    console.info(
      JSON.stringify({
        event: isNew ? 'zesty_hero_slide_created' : 'zesty_hero_slide_saved',
        user: person.email,
        item: saved.zuid,
        version: saved.version,
      }),
    )
    revalidatePath('/tools/theater-images')
    return {
      ok: true,
      ...saved,
      message: isNew
        ? 'Slide saved as a draft. It is not published. Open preprod to check it.'
        : `Saved as version ${saved.version}. It is not published. Open preprod to check it.`,
    }
  } catch (error) {
    if (error instanceof ZestyError)
      return { ok: false, message: error.message, ...(error.kind === 'conflict' ? { conflict: true as const } : {}) }
    console.error(JSON.stringify({ event: 'zesty_hero_slide_failed', message: (error as Error).message }))
    return { ok: false, message: 'The slide could not be saved. Reload to check Zesty before trying again.' }
  }
}

/**
 * Deletes a national slide that this CMS created and that has never been
 * published. Slides made by anyone else in Zesty, and anything ever live, stay.
 */
export async function deleteHeroSlide(input: {
  zuid: unknown
  version: unknown
}): Promise<{ ok: boolean; message: string }> {
  const person = await theaterImagesUser()
  if (!person) return { ok: false, message: 'Only a USN Theater Image Manager or super admin can delete slides.' }
  const { zuid, version } = input
  if (typeof zuid !== 'string' || !ITEM_ZUID.test(zuid) || typeof version !== 'number' || !Number.isInteger(version))
    return { ok: false, message: 'The slide could not be read. Reload the page and try again.' }
  const settings = zestyConfig()
  if (!settings.ok) return { ok: false, message: 'The Zesty connection is not set up on this server.' }
  try {
    await deleteSlide(settings.config, zuid, version)
    console.info(JSON.stringify({ event: 'zesty_hero_slide_deleted', user: person.email, item: zuid, version }))
    revalidatePath('/tools/theater-images')
    return { ok: true, message: 'Slide deleted.' }
  } catch (error) {
    if (error instanceof ZestyError) return { ok: false, message: error.message }
    console.error(JSON.stringify({ event: 'zesty_hero_slide_delete_failed', message: (error as Error).message }))
    return { ok: false, message: 'The slide could not be deleted. Reload to check Zesty before trying again.' }
  }
}
