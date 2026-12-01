'use server'

import { revalidatePath } from 'next/cache'
import { sanitizeRichText } from '@cms/renderer/richtext'
import { newsroomUser } from '../../../lib/national-newsroom-access.ts'
import {
  PAGE_LAYOUTS,
  validateStory,
  type BodyMode,
  type PageLayout,
  type StoryFields,
  type StoryProblem,
} from '../../../lib/national-stories.ts'
import { deleteStory, publishStory, saveStory } from '../../../lib/zesty-stories.ts'
import { zestyConfig, ZestyError } from '../../../lib/zesty-disasters.ts'

export type StoryResult =
  | { ok: true; zuid: string; version: number | null; message: string }
  | { ok: false; message: string; problems?: StoryProblem[]; conflict?: true }

const ITEM = /^7-[a-z0-9]+-[a-z0-9]+$/
const DENIED = {
  ok: false,
  message: 'Only a National Newsroom Editor or super admin can change national stories.',
} as const

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null
}

/** Server actions accept anything a caller sends, so the fields are rebuilt one by one. */
function readFields(value: unknown): StoryFields | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const strings = {
    title: text(raw['title'], 600),
    storyDate: text(raw['storyDate'], 20),
    author: text(raw['author'], 400),
    donationLink: text(raw['donationLink'], 2000),
    primaryName: text(raw['primaryName'], 200),
    primaryLink: text(raw['primaryLink'], 2000),
    secondaryName: text(raw['secondaryName'], 200),
    secondaryLink: text(raw['secondaryLink'], 2000),
    externalUrl: text(raw['externalUrl'], 2000),
    metaTitle: text(raw['metaTitle'], 600),
    metaDescription: text(raw['metaDescription'], 1000),
  }
  const image = raw['image'] === null ? null : text(raw['image'], 60)
  const layout = raw['pageLayout']
  if (
    Object.values(strings).some(field => field === null) ||
    (raw['image'] !== null && image === null) ||
    typeof raw['displayOnNational'] !== 'boolean' ||
    !(PAGE_LAYOUTS as readonly unknown[]).includes(layout)
  )
    return null
  return {
    ...(strings as Omit<StoryFields, 'image' | 'pageLayout' | 'displayOnNational'>),
    image,
    pageLayout: layout as PageLayout,
    displayOnNational: raw['displayOnNational'],
  }
}

function failed(error: unknown, event: string, fallback: string): { ok: false; message: string; conflict?: true } {
  if (error instanceof ZestyError)
    return { ok: false, message: error.message, ...(error.kind === 'conflict' ? { conflict: true as const } : {}) }
  console.error(JSON.stringify({ event, message: (error as Error).message }))
  return { ok: false, message: fallback }
}

/** Saves a national story in Zesty as a new, unpublished version (or creates it). */
export async function saveNationalStory(input: {
  zuid: unknown
  version: unknown
  fields: unknown
  body: unknown
  bodyMode: unknown
}): Promise<StoryResult> {
  const person = await newsroomUser()
  if (!person) return DENIED
  const fields = readFields(input.fields)
  const bodyMode: BodyMode | null = input.bodyMode === 'rich' || input.bodyMode === 'html' ? input.bodyMode : null
  const typed = input.body === null ? null : text(input.body, 200_000)
  // The rich text editor's language is the shared renderer's allowlist; the server enforces it again.
  const body = typed !== null && bodyMode === 'rich' ? sanitizeRichText(typed) : typed
  const isNew = input.zuid === null
  if (
    !fields ||
    !bodyMode ||
    (input.body !== null && body === null) ||
    (!isNew && (typeof input.zuid !== 'string' || !ITEM.test(input.zuid))) ||
    (!isNew && (typeof input.version !== 'number' || !Number.isInteger(input.version)))
  )
    return { ok: false, message: 'The story could not be read. Reload the page and try again.' }
  const problems = validateStory(fields, body, bodyMode)
  if (problems.length) return { ok: false, message: 'Fix the highlighted fields before saving.', problems }
  const settings = zestyConfig()
  if (!settings.ok) return { ok: false, message: 'The Zesty connection is not set up on this server.' }
  try {
    const saved = await saveStory(settings.config, {
      zuid: isNew ? null : (input.zuid as string),
      version: isNew ? null : (input.version as number),
      fields,
      body,
    })
    console.info(
      JSON.stringify({
        event: isNew ? 'zesty_story_created' : 'zesty_story_saved',
        user: person.email,
        item: saved.zuid,
        version: saved.version,
      }),
    )
    revalidatePath('/tools/national-newsroom')
    return {
      ok: true,
      zuid: saved.zuid,
      version: saved.version,
      message: fields.displayOnNational
        ? 'Saved as a draft. It is not live until you publish it.'
        : 'Saved. Display on National is off, so this story has left the National Newsroom list.',
    }
  } catch (error) {
    return failed(
      error,
      'zesty_story_save_failed',
      'The story could not be saved. Reload to check Zesty before trying again.',
    )
  }
}

/** Publishes the story's latest saved version on salvationarmyusa.org. */
export async function publishNationalStory(input: { zuid: unknown; version: unknown }): Promise<StoryResult> {
  const person = await newsroomUser()
  if (!person) return DENIED
  if (typeof input.zuid !== 'string' || !ITEM.test(input.zuid) || typeof input.version !== 'number')
    return { ok: false, message: 'The story could not be read. Reload the page and try again.' }
  const settings = zestyConfig()
  if (!settings.ok) return { ok: false, message: 'The Zesty connection is not set up on this server.' }
  try {
    const version = await publishStory(settings.config, input.zuid, input.version)
    console.info(JSON.stringify({ event: 'zesty_story_published', user: person.email, item: input.zuid, version }))
    revalidatePath('/tools/national-newsroom')
    return {
      ok: true,
      zuid: input.zuid,
      version,
      message: `Published version ${version}. The live site can take a few minutes to update.`,
    }
  } catch (error) {
    return failed(error, 'zesty_story_publish_failed', 'The story could not be published. Reload to check Zesty.')
  }
}

/** Deletes a national story from Zesty, live or not, once the person has typed DELETE. */
export async function deleteNationalStory(input: {
  zuid: unknown
  confirm: unknown
}): Promise<{ ok: boolean; message: string }> {
  const person = await newsroomUser()
  if (!person) return DENIED
  if (input.confirm !== 'DELETE') return { ok: false, message: 'Type DELETE to confirm.' }
  if (typeof input.zuid !== 'string' || !ITEM.test(input.zuid))
    return { ok: false, message: 'The story could not be read. Reload the page and try again.' }
  const settings = zestyConfig()
  if (!settings.ok) return { ok: false, message: 'The Zesty connection is not set up on this server.' }
  try {
    const { title } = await deleteStory(settings.config, input.zuid)
    console.info(JSON.stringify({ event: 'zesty_story_deleted', user: person.email, item: input.zuid, title }))
    revalidatePath('/tools/national-newsroom')
    return { ok: true, message: `Deleted “${title || 'Untitled story'}”.` }
  } catch (error) {
    return failed(error, 'zesty_story_delete_failed', 'The story could not be deleted. Reload to check Zesty.')
  }
}
