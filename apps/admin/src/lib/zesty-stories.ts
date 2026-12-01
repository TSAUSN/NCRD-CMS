// Zesty access for the National Newsroom tool. Server only: the access token
// never reaches the browser, and nothing here logs it.
//
// It reaches one model ("Stories Entries") and works only on stories marked
// Display on National. It can create, save, publish and delete those stories;
// every request is built from the pinned model, checked against the allowlist
// before it is sent, and never follows a redirect. New stories sit under the
// /stories/ parent with an address made from the title; advanced settings keep
// Zesty's defaults.
import 'server-only'
import {
  bodyModeFor,
  PAGE_LAYOUTS,
  storySlug,
  uniqueSlug,
  type BodyMode,
  type PageLayout,
  type StoryFields,
} from './national-stories.ts'
import { ZestyError, type ZestyConfig } from './zesty-disasters.ts'

/** "Stories Entries" on salvationarmyusa.org. */
export const STORIES_MODEL_ZUID = '6-80c7e29486-k0pq6s'
/** The /stories/ page every story sits under. */
export const STORIES_PARENT_ZUID = '7-988ac392c5-cl93cs'

const ITEM = /^7-[a-z0-9]+-[a-z0-9]+$/
const PAGE_SIZE = 100
const MAX_PAGES = 200
const CACHE_MS = 5 * 60_000

export type StorySummary = {
  zuid: string
  title: string
  storyDate: string
  author: string
  path: string | null
  updatedAt: string | null
}

export type StoryRecord = {
  zuid: string
  version: number
  updatedAt: string | null
  path: string | null
  fields: StoryFields
  body: string
  bodyMode: BodyMode
  /** The version live on the site, or null when the story is not published. */
  liveVersion: number | null
  everPublished: boolean
}

type Fetch = typeof fetch
type Raw = {
  zuid: string
  version: number
  updatedAt: string | null
  data: Record<string, unknown>
  web: Record<string, unknown>
  meta: Record<string, unknown>
}

export type StoryOperation =
  | { kind: 'list'; page: number }
  | { kind: 'read'; zuid: string }
  | { kind: 'publishings'; zuid: string }
  | { kind: 'create'; body: unknown }
  | { kind: 'update'; zuid: string; body: unknown }
  | { kind: 'publish'; zuid: string; version: number }
  | { kind: 'delete'; zuid: string }

function itemsUrl(config: ZestyConfig) {
  return `https://${config.instance}.api.zesty.io/v1/content/models/${STORIES_MODEL_ZUID}/items`
}

/** Builds a request from the pinned model. A caller's ZUIDs are checked against their exact shape first. */
export function storyRequest(
  config: ZestyConfig,
  operation: StoryOperation,
): { url: string; method: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: string } {
  const items = itemsUrl(config)
  const item = (zuid: string) => {
    if (!ITEM.test(zuid)) throw new ZestyError('That story reference is not valid.')
    return `${items}/${zuid}`
  }
  switch (operation.kind) {
    case 'list':
      if (!Number.isInteger(operation.page) || operation.page < 1 || operation.page > MAX_PAGES)
        throw new ZestyError('That page of stories is out of range.')
      return { url: `${items}?limit=${PAGE_SIZE}&page=${operation.page}`, method: 'GET' }
    case 'read':
      return { url: item(operation.zuid), method: 'GET' }
    case 'publishings':
      return { url: `${item(operation.zuid)}/publishings`, method: 'GET' }
    case 'create':
      return { url: items, method: 'POST', body: JSON.stringify(operation.body) }
    case 'update':
      return { url: item(operation.zuid), method: 'PUT', body: JSON.stringify(operation.body) }
    case 'publish':
      item(operation.zuid)
      return {
        url: `${items}/publishings/batch`,
        method: 'POST',
        body: JSON.stringify([
          { ZUID: operation.zuid, version: operation.version, publishAt: 'now', unpublishAt: 'never' },
        ]),
      }
    case 'delete':
      return { url: item(operation.zuid), method: 'DELETE' }
  }
}

/** The only requests this tool may send: the Stories Entries model and nothing else. */
export function allowedStoryRequest(config: ZestyConfig, request: { url: string; method: string }): boolean {
  const items = itemsUrl(config)
  const escaped = items.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const item = new RegExp(`^${escaped}/7-[a-z0-9]+-[a-z0-9]+$`)
  switch (request.method) {
    case 'GET':
      return (
        new RegExp(`^${escaped}\\?limit=${PAGE_SIZE}&page=[1-9][0-9]{0,2}$`).test(request.url) ||
        item.test(request.url) ||
        new RegExp(`^${escaped}/7-[a-z0-9]+-[a-z0-9]+/publishings$`).test(request.url)
      )
    case 'POST':
      return request.url === items || request.url === `${items}/publishings/batch`
    case 'PUT':
    case 'DELETE':
      return item.test(request.url)
    default:
      return false
  }
}

async function call(config: ZestyConfig, fetcher: Fetch, operation: StoryOperation): Promise<unknown> {
  const request = storyRequest(config, operation)
  // A second check, so a future edit cannot quietly widen what the token is used for.
  if (!allowedStoryRequest(config, request)) throw new ZestyError('This tool can only change national stories.')
  let response: Response
  try {
    response = await fetcher(request.url, {
      method: request.method,
      ...(request.body ? { body: request.body } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: 'application/json',
        ...(request.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
  } catch {
    throw new ZestyError('Zesty did not respond. Check the connection and try again.')
  }
  const text = await response.text()
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  if (!response.ok) {
    const body = record(json)
    const detail = [body['error'], body['message']].find(value => typeof value === 'string') as string | undefined
    throw new ZestyError(
      response.status === 401 || response.status === 403
        ? 'Zesty refused the access token. Ask an administrator to check ZESTY_API_TOKEN and its role.'
        : `Zesty returned ${response.status}${detail ? `: ${detail.slice(0, 200)}` : '.'}`,
    )
  }
  return json
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
const str = (value: unknown) => (typeof value === 'string' ? value : '')
const isNational = (data: Record<string, unknown>) =>
  data['display_on_national'] === 1 || data['display_on_national'] === '1' || data['display_on_national'] === true

function raw(value: unknown): Raw | null {
  const item = record(value)
  const meta = record(item['meta'])
  const zuid = meta['ZUID']
  const version = Number(meta['version'])
  if (typeof zuid !== 'string' || !ITEM.test(zuid) || !Number.isInteger(version)) return null
  return {
    zuid,
    version,
    updatedAt: typeof meta['updatedAt'] === 'string' ? meta['updatedAt'] : null,
    data: record(item['data']),
    web: record(item['web']),
    meta,
  }
}

type Listing = { at: number; instance: string; national: StorySummary[]; pathParts: Set<string> }
let listing: Listing | null = null

/** Forgets the cached list, so the next read sees a save, publish or delete. */
export function forgetStoryList() {
  listing = null
}

async function readListing(config: ZestyConfig, fetcher: Fetch, fresh: boolean): Promise<Listing> {
  if (!fresh && listing && listing.instance === config.instance && Date.now() - listing.at < CACHE_MS) return listing
  const national: StorySummary[] = []
  const pathParts = new Set<string>()
  let page = 1
  let done = false
  while (!done && page <= MAX_PAGES) {
    const pages = Array.from({ length: Math.min(10, MAX_PAGES - page + 1) }, (_, index) => page + index)
    const results = await Promise.all(pages.map(number => call(config, fetcher, { kind: 'list', page: number })))
    for (const result of results) {
      const list = record(result)['data']
      if (!Array.isArray(list)) throw new ZestyError('Zesty’s reply did not include the list of stories.')
      for (const entry of list) {
        const item = raw(entry)
        if (!item) continue
        const part = str(item.web['pathPart'])
        if (part) pathParts.add(part)
        if (isNational(item.data))
          national.push({
            zuid: item.zuid,
            title: str(item.data['title']),
            storyDate: str(item.data['story_date_picker']).slice(0, 10),
            author: str(item.data['author']),
            path: str(item.web['path']) || null,
            updatedAt: item.updatedAt,
          })
      }
      if (list.length < PAGE_SIZE) done = true
    }
    page += pages.length
  }
  national.sort(
    (a, b) => b.storyDate.localeCompare(a.storyDate) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
  )
  listing = { at: Date.now(), instance: config.instance, national, pathParts }
  return listing
}

/** Every story marked Display on National, newest story date first. Cached for five minutes. */
export async function listNationalStories(
  config: ZestyConfig,
  options: { fresh?: boolean } = {},
  fetcher: Fetch = fetch,
): Promise<{ stories: StorySummary[]; loadedAt: number }> {
  const result = await readListing(config, fetcher, options.fresh === true)
  return { stories: result.national, loadedAt: result.at }
}

async function readRaw(config: ZestyConfig, zuid: string, fetcher: Fetch): Promise<Raw> {
  const item = raw(record(await call(config, fetcher, { kind: 'read', zuid }))['data'])
  if (!item || item.zuid !== zuid) throw new ZestyError('Zesty returned a different story, so nothing was changed.')
  return item
}

async function publishings(config: ZestyConfig, zuid: string, fetcher: Fetch) {
  const list = record(await call(config, fetcher, { kind: 'publishings', zuid }))['data']
  if (!Array.isArray(list)) throw new ZestyError('Zesty did not say whether this story is published.')
  const active = list.map(record).find(entry => entry['_active'] === true && entry['unpublishAt'] == null)
  return { everPublished: list.length > 0, liveVersion: active ? Number(active['version']) || null : null }
}

function fieldsFrom(item: Raw): StoryFields {
  const image = str(item.data['image']).split(',')[0]?.trim() ?? ''
  const layout = str(item.data['page_layout'])
  return {
    title: str(item.data['title']),
    image: /^3-[a-z0-9]+-[a-z0-9]+$/.test(image) ? image : null,
    pageLayout: (PAGE_LAYOUTS as readonly string[]).includes(layout) ? (layout as PageLayout) : 'Image Landscape',
    storyDate: str(item.data['story_date_picker']).slice(0, 10),
    displayOnNational: isNational(item.data),
    author: str(item.data['author']),
    donationLink: str(item.data['donation_link']),
    primaryName: str(item.data['primary_cta_name']),
    primaryLink: str(item.data['primary_cta_link']),
    secondaryName: str(item.data['secondary_cta_name']),
    secondaryLink: str(item.data['secondary_cta_link']),
    externalUrl: str(item.data['external_url']),
    metaTitle: str(item.web['metaTitle']),
    metaDescription: str(item.web['metaDescription']),
  }
}

/** One national story with its live status, for the editor. Refuses stories not marked national. */
export async function readStory(config: ZestyConfig, zuid: string, fetcher: Fetch = fetch): Promise<StoryRecord> {
  const [item, status] = await Promise.all([readRaw(config, zuid, fetcher), publishings(config, zuid, fetcher)])
  if (!isNational(item.data)) throw new ZestyError('This story is not marked Display on National.')
  const body = str(item.data['body'])
  return {
    zuid,
    version: item.version,
    updatedAt: item.updatedAt,
    path: str(item.web['path']) || null,
    fields: fieldsFrom(item),
    body,
    bodyMode: bodyModeFor(body),
    ...status,
  }
}

function storyData(fields: StoryFields): Record<string, unknown> {
  const blankAsNull = (value: string) => value.trim() || null
  return {
    title: fields.title.trim(),
    image: fields.image,
    // The meta image always follows the story image.
    og_image: fields.image,
    page_layout: fields.pageLayout,
    story_date_picker: fields.storyDate,
    display_on_national: fields.displayOnNational ? 1 : 0,
    author: blankAsNull(fields.author),
    donation_link: blankAsNull(fields.donationLink),
    primary_cta_name: blankAsNull(fields.primaryName),
    primary_cta_link: blankAsNull(fields.primaryLink),
    secondary_cta_name: blankAsNull(fields.secondaryName),
    secondary_cta_link: blankAsNull(fields.secondaryLink),
    external_url: blankAsNull(fields.externalUrl),
  }
}

function seo(fields: StoryFields) {
  const title = fields.title.trim()
  return {
    metaTitle: fields.metaTitle.trim() || title,
    metaDescription: fields.metaDescription.trim() || null,
    metaLinkText: title,
  }
}

/** The Zesty web settings this tool may write. Everything else keeps the value Zesty has. */
const WEB_KEYS = [
  'metaTitle',
  'metaDescription',
  'metaLinkText',
  'metaKeywords',
  'parentZUID',
  'pathPart',
  'sitemapPriority',
  'canonicalTagMode',
  'canonicalQueryParamWhitelist',
  'canonicalTagCustomValue',
] as const

export type SaveStoryInput = {
  zuid: string | null
  version: number | null
  fields: StoryFields
  /** The new body, or null to keep the body Zesty has. */
  body: string | null
}

/**
 * Saves a national story as a new, unpublished version (or creates it). A new
 * story, or one never published, takes its address from the title; a story that
 * has been live keeps its address so links to it keep working.
 */
export async function saveStory(
  config: ZestyConfig,
  input: SaveStoryInput,
  fetcher: Fetch = fetch,
): Promise<{ zuid: string; version: number | null; path: string | null }> {
  const { pathParts } = await readListing(config, fetcher, false)
  if (input.zuid === null) {
    const pathPart = uniqueSlug(storySlug(input.fields.title), pathParts)
    const created = record(
      record(
        await call(config, fetcher, {
          kind: 'create',
          body: {
            data: { ...storyData(input.fields), body: input.body ?? '' },
            web: {
              ...seo(input.fields),
              parentZUID: STORIES_PARENT_ZUID,
              pathPart,
              canonicalTagMode: 1,
              sitemapPriority: -1,
            },
            meta: { contentModelZUID: STORIES_MODEL_ZUID, langID: 1 },
          },
        }),
      )['data'],
    )
    const zuid = created['ZUID'] ?? record(created['meta'])['ZUID']
    if (typeof zuid !== 'string' || !ITEM.test(zuid))
      throw new ZestyError('Zesty saved the story but did not report its reference. Check Stories in Zesty.')
    forgetStoryList()
    return { zuid, version: null, path: `/stories/${pathPart}/` }
  }
  const [current, status] = await Promise.all([
    readRaw(config, input.zuid, fetcher),
    publishings(config, input.zuid, fetcher),
  ])
  if (!isNational(current.data)) throw new ZestyError('This story is not marked Display on National.')
  if (current.version !== input.version)
    throw new ZestyError(
      `Someone saved this story in Zesty (version ${current.version}) after you opened it (version ${input.version}). ` +
        'Reload to see their changes. Copy anything you need first.',
      'conflict',
    )
  const web: Record<string, unknown> = Object.fromEntries(
    WEB_KEYS.filter(key => key in current.web).map(key => [key, current.web[key]]),
  )
  Object.assign(web, seo(input.fields))
  if (!status.everPublished) {
    const own = str(current.web['pathPart'])
    const taken = new Set([...pathParts].filter(part => part !== own))
    web['pathPart'] = uniqueSlug(storySlug(input.fields.title), taken)
  }
  const meta = Object.fromEntries(
    ['ZUID', 'masterZUID', 'contentModelZUID', 'langID', 'listed', 'sort']
      .filter(key => key in current.meta)
      .map(key => [key, current.meta[key]]),
  )
  const saved = record(
    record(
      await call(config, fetcher, {
        kind: 'update',
        zuid: input.zuid,
        body: {
          data: { ...current.data, ...storyData(input.fields), ...(input.body === null ? {} : { body: input.body }) },
          web,
          meta,
        },
      }),
    )['data'],
  )
  forgetStoryList()
  const reported = Number(saved['version'] ?? record(saved['meta'])['version'])
  const version =
    Number.isInteger(reported) && reported > current.version
      ? reported
      : (await readRaw(config, input.zuid, fetcher)).version
  return { zuid: input.zuid, version, path: str(web['pathPart']) ? `/stories/${str(web['pathPart'])}/` : null }
}

/** Publishes the story's latest version on the live site. Refuses a story changed since the editor opened it. */
export async function publishStory(config: ZestyConfig, zuid: string, expectedVersion: number, fetcher: Fetch = fetch) {
  const current = await readRaw(config, zuid, fetcher)
  if (!isNational(current.data)) throw new ZestyError('This story is not marked Display on National.')
  if (current.version !== expectedVersion)
    throw new ZestyError('This story changed after you opened it. Reload and check it before publishing.', 'conflict')
  await call(config, fetcher, { kind: 'publish', zuid, version: current.version })
  forgetStoryList()
  return current.version
}

/** Deletes a national story from Zesty, live or not. The caller has the person's typed confirmation. */
export async function deleteStory(config: ZestyConfig, zuid: string, fetcher: Fetch = fetch) {
  const current = await readRaw(config, zuid, fetcher)
  if (!isNational(current.data))
    throw new ZestyError('This story is not marked Display on National, so it was not deleted.')
  await call(config, fetcher, { kind: 'delete', zuid })
  forgetStoryList()
  return { title: str(current.data['title']) }
}
