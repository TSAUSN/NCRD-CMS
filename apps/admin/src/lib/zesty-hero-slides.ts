// Zesty access for the Theater Images tool. Server only: the access token never
// reaches the browser, and nothing here logs it.
//
// The tool saves national Hero Slides as new, unpublished versions so they show
// on the preprod site for review. It cannot publish: there is no publish
// operation below, and the allowlist refuses Zesty's publishing endpoints. It
// can delete only slides this CMS created (Zesty records the token's user as
// their creator) that have never been published.
//
// It reaches one dataset (Hero Sliders) and one media bin, both pinned here
// rather than in settings. Every request is built from these constants, checked
// against the allowlist before it is sent, and never follows a redirect.
import 'server-only'
import {
  contentFromHtml,
  contentToHtml,
  FILE_ZUID,
  ITEM_ZUID,
  type SlideFields,
  type SlideImageType,
} from './hero-slides.ts'
import { ZestyError, type ZestyConfig } from './zesty-disasters.ts'

/** The "Hero Sliders" dataset on salvationarmyusa.org. */
export const HERO_SLIDERS_MODEL_ZUID = '6-d4c0fbbee5-8j61c9'
/** "zesty-the salvation army", where national slide images already live. Uploads go to its top folder. */
export const HERO_MEDIA_BIN = '1-122953a7-6ldqm4'
const HERO_MEDIA_STORAGE = 'zesty-f3f36b4fc9912258178f7cdfa32990b4e98c9708'
export const HERO_MEDIA_CDN = 'https://8hxvw8tw.media.zestyio.com/'

const PAGE_SIZE = 100
const MAX_PAGES = 60

/** The Zesty field behind each editor field. */
const FIELD = {
  title: 'title',
  content: 'content',
  image: 'image',
  primaryName: 'primary_cta_name',
  primaryLink: 'primary_cta_link',
  secondaryName: 'secondary_cta_name',
  secondaryLink: 'secondary_cta_link',
} as const
const NATIONAL = 'display_on_national'

export type HeroSlide = {
  zuid: string
  version: number
  updatedAt: string | null
  sortOrder: number | null
  fields: SlideFields
  /** Content that is more than plain paragraphs stays as it is; the editor shows it read-only. */
  contentLocked: boolean
  contentHtml: string
  imageUrl: string | null
  /** Never published, so a save cannot change what the live site shows. Only these can be edited here. */
  draft: boolean
  /** Created through this CMS's Zesty token. Only unpublished slides created here can be deleted. */
  createdHere: boolean
}

export type ZestyOperation =
  | { kind: 'list'; page: number }
  | { kind: 'read'; zuid: string }
  | { kind: 'publishings'; zuid: string }
  | { kind: 'create'; data: Record<string, unknown> }
  | { kind: 'save'; zuid: string; data: Record<string, unknown> }
  | { kind: 'file'; zuid: string }
  | { kind: 'whoami' }
  | { kind: 'delete'; zuid: string }

type Fetch = typeof fetch

function itemsUrl(config: ZestyConfig) {
  return `https://${config.instance}.api.zesty.io/v1/content/models/${HERO_SLIDERS_MODEL_ZUID}/items`
}
const MEDIA_FILE = 'https://media-manager.api.zesty.io/file/'
const UPLOAD_URL = `https://media-storage.api.zesty.io/upload/gcp/${HERO_MEDIA_STORAGE}`
const VERIFY_URL = 'https://auth.api.zesty.io/verify'
const REPLACE_URL = `https://media-storage.api.zesty.io/replace/gcp/${HERO_MEDIA_STORAGE}`

/** Builds a request from the pinned dataset. A caller's ZUIDs are checked against their exact shape first. */
export function zestyRequest(
  config: ZestyConfig,
  operation: ZestyOperation,
): { url: string; method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: string } {
  const items = itemsUrl(config)
  const item = (zuid: string) => {
    if (!ITEM_ZUID.test(zuid)) throw new ZestyError('That slide reference is not valid.')
    return `${items}/${zuid}`
  }
  switch (operation.kind) {
    case 'list':
      if (!Number.isInteger(operation.page) || operation.page < 1 || operation.page > MAX_PAGES)
        throw new ZestyError('That page of slides is out of range.')
      return { url: `${items}?limit=${PAGE_SIZE}&page=${operation.page}`, method: 'GET' }
    case 'read':
      return { url: item(operation.zuid), method: 'GET' }
    case 'publishings':
      return { url: `${item(operation.zuid)}/publishings`, method: 'GET' }
    case 'create':
      return {
        url: items,
        method: 'POST',
        body: JSON.stringify({
          data: operation.data,
          meta: { contentModelZUID: HERO_SLIDERS_MODEL_ZUID, langID: 1 },
        }),
      }
    case 'save':
      return { url: item(operation.zuid), method: 'PATCH', body: JSON.stringify({ data: operation.data }) }
    case 'file':
      if (!FILE_ZUID.test(operation.zuid)) throw new ZestyError('That image reference is not valid.')
      return { url: MEDIA_FILE + operation.zuid, method: 'GET' }
    case 'whoami':
      return { url: VERIFY_URL, method: 'GET' }
    case 'delete':
      return { url: item(operation.zuid), method: 'DELETE' }
  }
}

/** The only requests this tool may send. Publishing endpoints never match; deletes reach single slides only. */
export function allowedRequest(config: ZestyConfig, request: { url: string; method: string }): boolean {
  const items = itemsUrl(config)
  const escaped = items.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const item = new RegExp(`^${escaped}/7-[a-z0-9]+-[a-z0-9]+$`)
  switch (request.method) {
    case 'GET':
      return (
        new RegExp(`^${escaped}\\?limit=${PAGE_SIZE}&page=[1-9][0-9]?$`).test(request.url) ||
        item.test(request.url) ||
        new RegExp(`^${escaped}/7-[a-z0-9]+-[a-z0-9]+/publishings$`).test(request.url) ||
        /^https:\/\/media-manager\.api\.zesty\.io\/file\/3-[a-z0-9]+-[a-z0-9]+$/.test(request.url) ||
        request.url === VERIFY_URL
      )
    case 'PATCH':
    case 'DELETE':
      return item.test(request.url)
    case 'POST':
      return request.url === items || request.url === UPLOAD_URL
    case 'PUT':
      return request.url === REPLACE_URL
    default:
      return false
  }
}

async function send(
  config: ZestyConfig,
  fetcher: Fetch,
  request: { url: string; method: string; body?: string | FormData },
): Promise<unknown> {
  // A second check, so a future edit cannot quietly widen what the token is used for.
  if (!allowedRequest(config, request)) throw new ZestyError('This tool can only save national hero slides.')
  let response: Response
  try {
    response = await fetcher(request.url, {
      method: request.method,
      ...(request.body ? { body: request.body } : {}),
      cache: 'no-store',
      // Never send the token on to wherever a redirect points.
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: 'application/json',
        ...(typeof request.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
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

function call(config: ZestyConfig, fetcher: Fetch, operation: ZestyOperation) {
  return send(config, fetcher, zestyRequest(config, operation))
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
const str = (value: unknown) => (typeof value === 'string' ? value : '')

/** Zesty stores the Yes/No field as 1 or "1". */
function isNational(data: Record<string, unknown>): boolean {
  return data[NATIONAL] === 1 || data[NATIONAL] === '1' || data[NATIONAL] === true
}

type RawItem = {
  zuid: string
  version: number
  updatedAt: string | null
  createdBy: string | null
  data: Record<string, unknown>
}

function rawItem(value: unknown): RawItem | null {
  const item = record(value)
  const meta = record(item['meta'])
  const zuid = meta['ZUID']
  const version = Number(meta['version'])
  if (typeof zuid !== 'string' || !ITEM_ZUID.test(zuid) || !Number.isInteger(version)) return null
  return {
    zuid,
    version,
    updatedAt: typeof meta['updatedAt'] === 'string' ? meta['updatedAt'] : null,
    createdBy: typeof meta['createdByUserZUID'] === 'string' ? meta['createdByUserZUID'] : null,
    data: record(item['data']),
  }
}

function slideFrom(raw: RawItem, draft: boolean, imageUrl: string | null, tokenUser: string | null = null): HeroSlide {
  const contentHtml = str(raw.data[FIELD.content])
  const content = contentFromHtml(contentHtml)
  const image = str(raw.data[FIELD.image]).split(',')[0]?.trim() ?? ''
  const sort = Number(raw.data['sort_order'])
  return {
    zuid: raw.zuid,
    version: raw.version,
    updatedAt: raw.updatedAt,
    sortOrder: raw.data['sort_order'] === null || !Number.isFinite(sort) ? null : sort,
    fields: {
      title: str(raw.data[FIELD.title]),
      content: content ?? '',
      image: FILE_ZUID.test(image) ? image : null,
      primaryName: str(raw.data[FIELD.primaryName]),
      primaryLink: str(raw.data[FIELD.primaryLink]),
      secondaryName: str(raw.data[FIELD.secondaryName]),
      secondaryLink: str(raw.data[FIELD.secondaryLink]),
    },
    contentLocked: content === null,
    contentHtml,
    imageUrl,
    draft,
    createdHere: Boolean(tokenUser && raw.createdBy === tokenUser),
  }
}

/** The CDN address of a media file, or null when it is not in the national bin. */
export async function imageUrl(config: ZestyConfig, zuid: string, fetcher: Fetch = fetch): Promise<string | null> {
  const body = record(await call(config, fetcher, { kind: 'file', zuid }))
  const data = Array.isArray(body['data']) ? record(body['data'][0]) : record(body['data'])
  const url = str(data['url'])
  return url.startsWith(HERO_MEDIA_CDN) ? url : null
}

async function neverPublished(config: ZestyConfig, zuid: string, fetcher: Fetch): Promise<boolean> {
  const body = record(await call(config, fetcher, { kind: 'publishings', zuid }))
  const list = body['data']
  if (!Array.isArray(list)) throw new ZestyError('Zesty did not say whether this slide has been published.')
  return list.length === 0
}

const tokenUsers = new Map<string, string>()

/** The Zesty user behind the access token: the creator Zesty records on slides this CMS makes. */
export async function tokenUser(config: ZestyConfig, fetcher: Fetch = fetch): Promise<string> {
  const known = tokenUsers.get(config.token)
  if (known) return known
  const meta = record(record(await call(config, fetcher, { kind: 'whoami' }))['meta'])
  const zuid = str(meta['userZuid'])
  if (!/^[0-9]+-[a-z0-9]+-[a-z0-9]+$/.test(zuid)) throw new ZestyError('Zesty did not say which user the token is.')
  tokenUsers.set(config.token, zuid)
  return zuid
}

/** Runs `work` over `items`, at most `width` at a time. */
async function inBatches<T, R>(items: T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  for (let start = 0; start < items.length; start += width)
    results.push(...(await Promise.all(items.slice(start, start + width).map(work))))
  return results
}

/** Every Hero Slide in the dataset, national or not, read page by page. */
async function allItems(config: ZestyConfig, fetcher: Fetch): Promise<RawItem[]> {
  const items: RawItem[] = []
  let page = 1
  let done = false
  while (!done && page <= MAX_PAGES) {
    const pages = Array.from({ length: Math.min(5, MAX_PAGES - page + 1) }, (_, index) => page + index)
    const results = await Promise.all(pages.map(number => call(config, fetcher, { kind: 'list', page: number })))
    for (const result of results) {
      const list = record(result)['data']
      if (!Array.isArray(list)) throw new ZestyError('Zesty’s reply did not include the list of slides.')
      for (const entry of list) {
        const raw = rawItem(entry)
        if (raw) items.push(raw)
      }
      if (list.length < PAGE_SIZE) done = true
    }
    page += pages.length
  }
  return items
}

/**
 * Every Hero Slide marked Display on National, newest sort first. The dataset
 * also holds territory, division and location slides; those are never returned.
 */
export async function listNationalSlides(config: ZestyConfig, fetcher: Fetch = fetch): Promise<HeroSlide[]> {
  const national = (await allItems(config, fetcher)).filter(raw => isNational(raw.data))
  // Without the token's identity nothing is marked deletable; listing still works.
  const user = await tokenUser(config, fetcher).catch(() => null)
  const slides = await inBatches(national, 8, async raw => {
    const image = slideFrom(raw, false, null).fields.image
    const [draft, url] = await Promise.all([
      neverPublished(config, raw.zuid, fetcher).catch(() => false),
      image ? imageUrl(config, image, fetcher).catch(() => null) : null,
    ])
    return slideFrom(raw, draft, url, user)
  })
  return slides.sort(
    (a, b) =>
      Number(b.draft) - Number(a.draft) ||
      (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
      (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
  )
}

function fieldData(fields: SlideFields, includeContent: boolean): Record<string, unknown> {
  const blankAsNull = (value: string) => value.trim() || null
  return {
    [FIELD.title]: fields.title.trim(),
    ...(includeContent ? { [FIELD.content]: contentToHtml(fields.content) } : {}),
    [FIELD.image]: fields.image,
    [FIELD.primaryName]: blankAsNull(fields.primaryName),
    [FIELD.primaryLink]: blankAsNull(fields.primaryLink),
    [FIELD.secondaryName]: blankAsNull(fields.secondaryName),
    [FIELD.secondaryLink]: blankAsNull(fields.secondaryLink),
    [NATIONAL]: 1,
  }
}

/** Creates an unpublished national slide. Returns its ZUID. */
export async function createSlide(config: ZestyConfig, fields: SlideFields, fetcher: Fetch = fetch): Promise<string> {
  const body = record(await call(config, fetcher, { kind: 'create', data: fieldData(fields, true) }))
  const data = record(body['data'])
  const zuid = data['ZUID'] ?? record(data['meta'])['ZUID']
  if (typeof zuid !== 'string' || !ITEM_ZUID.test(zuid))
    throw new ZestyError('Zesty saved the slide but did not report its reference. Check Hero Sliders in Zesty.')
  return zuid
}

/**
 * Saves an unpublished national slide as a new version. Refuses a slide that
 * is not national, has ever been published, or changed since the editor opened it.
 */
export async function saveSlide(
  config: ZestyConfig,
  zuid: string,
  expectedVersion: number,
  fields: SlideFields,
  fetcher: Fetch = fetch,
): Promise<number> {
  const current = rawItem(record(await call(config, fetcher, { kind: 'read', zuid }))['data'])
  if (!current || current.zuid !== zuid) throw new ZestyError('Zesty returned a different slide, so nothing was saved.')
  if (!isNational(current.data))
    throw new ZestyError('This slide is not a national slide, so it cannot be edited here.')
  if (!(await neverPublished(config, zuid, fetcher)))
    throw new ZestyError('This slide has been published, so it can only be changed in Zesty.', 'conflict')
  if (current.version !== expectedVersion)
    throw new ZestyError(
      `Someone saved this slide in Zesty (version ${current.version}) after you opened it (version ${expectedVersion}). ` +
        'Reload to see their changes. Copy anything you need first.',
      'conflict',
    )
  // Content this editor cannot represent is written back untouched unless the person replaced it.
  const existing = contentFromHtml(str(current.data[FIELD.content]))
  const data = fieldData(fields, existing === null ? fields.content.trim() !== '' : existing !== fields.content.trim())
  const saved = record(record(await call(config, fetcher, { kind: 'save', zuid, data }))['data'])
  const version = Number(saved['version'])
  if (!Number.isInteger(version) || version <= current.version)
    throw new ZestyError('Zesty saved the change but did not report the new version. Check the slide in Zesty.')
  return version
}

/** Uploads an image to the national media bin. The caller has already checked its size and type. */
export async function uploadSlideImage(
  config: ZestyConfig,
  bytes: Uint8Array,
  type: SlideImageType,
  filename: string,
  fetcher: Fetch = fetch,
): Promise<{ zuid: string; url: string }> {
  const form = new FormData()
  form.append('file', new Blob([bytes as BlobPart], { type }), filename)
  form.append('bin_id', HERO_MEDIA_BIN)
  form.append('group_id', HERO_MEDIA_BIN)
  form.append('title', filename)
  const body = record(await send(config, fetcher, { url: UPLOAD_URL, method: 'POST', body: form }))
  const data = Array.isArray(body['data']) ? record(body['data'][0]) : record(body['data'])
  const zuid = str(data['id'])
  const url = str(data['url'])
  if (!FILE_ZUID.test(zuid) || !url.startsWith(HERO_MEDIA_CDN))
    throw new ZestyError('Zesty stored the image but did not report where. Check Zesty Media before trying again.')
  return { zuid, url }
}

/** The preprod (dev WebEngine) site, where saved but unpublished slides show. */
const PREPROD_DEFAULT = 'https://8hxvw8tw-dev.webengine.zesty.io/'

/**
 * The preprod link shown in the editor. ZESTY_PREPROD_URL may carry the preview
 * password (`?zpw=…`), so it lives in server settings rather than in Git.
 * Without it the link opens preprod's password prompt.
 */
export function preprodUrl(env: Record<string, string | undefined> = process.env): string {
  const configured = env['ZESTY_PREPROD_URL']?.trim()
  if (!configured) return PREPROD_DEFAULT
  try {
    const url = new URL(configured)
    return url.protocol === 'https:' && url.hostname.endsWith('.zesty.io') ? url.toString() : PREPROD_DEFAULT
  } catch {
    return PREPROD_DEFAULT
  }
}

/**
 * Deletes a slide this CMS created. Refuses a slide that is not national, was
 * created by anyone else, has ever been published, or changed since the editor
 * listed it.
 */
export async function deleteSlide(
  config: ZestyConfig,
  zuid: string,
  expectedVersion: number,
  fetcher: Fetch = fetch,
): Promise<void> {
  const current = rawItem(record(await call(config, fetcher, { kind: 'read', zuid }))['data'])
  if (!current || current.zuid !== zuid)
    throw new ZestyError('Zesty returned a different slide, so nothing was deleted.')
  if (!isNational(current.data))
    throw new ZestyError('This slide is not a national slide, so it cannot be deleted here.')
  if (current.createdBy !== (await tokenUser(config, fetcher)))
    throw new ZestyError('Only slides created in this CMS can be deleted here.')
  if (!(await neverPublished(config, zuid, fetcher)))
    throw new ZestyError('This slide has been published, so it can only be removed in Zesty.', 'conflict')
  if (current.version !== expectedVersion)
    throw new ZestyError(
      'This slide changed after you opened the page. Reload and check it before deleting.',
      'conflict',
    )
  await call(config, fetcher, { kind: 'delete', zuid })
}

type MediaFile = { zuid: string; url: string; filename: string; binId: string; createdBy: string }

async function mediaFile(config: ZestyConfig, zuid: string, fetcher: Fetch): Promise<MediaFile | null> {
  const body = record(await call(config, fetcher, { kind: 'file', zuid }))
  const data = Array.isArray(body['data']) ? record(body['data'][0]) : record(body['data'])
  const url = str(data['url'])
  if (str(data['id']) !== zuid || !url.startsWith(HERO_MEDIA_CDN)) return null
  return {
    zuid,
    url,
    filename: str(data['filename']) || url.slice(HERO_MEDIA_CDN.length),
    binId: str(data['bin_id']),
    createdBy: str(data['created_by']),
  }
}

/** Slides anywhere in Hero Sliders whose image or meta image is this file. */
async function slidesUsingImage(config: ZestyConfig, fileZuid: string, fetcher: Fetch): Promise<string[]> {
  const uses = (value: unknown) =>
    str(value)
      .split(',')
      .map(part => part.trim())
      .includes(fileZuid)
  return (await allItems(config, fetcher))
    .filter(raw => uses(raw.data[FIELD.image]) || uses(raw.data['og_image']))
    .map(raw => raw.zuid)
}

/**
 * Overwrites an image in place instead of uploading another file, when that is
 * safe: this CMS uploaded it to the national bin, and no slide other than
 * `slideZuid` uses it. When `slideZuid` is given it must be a national slide
 * this CMS created that has never been published. Returns null when any of this
 * does not hold, so the caller uploads a new file instead.
 */
export async function replaceSlideImage(
  config: ZestyConfig,
  fileZuid: string,
  slideZuid: string | null,
  bytes: Uint8Array,
  type: SlideImageType,
  fetcher: Fetch = fetch,
): Promise<{ zuid: string; url: string } | null> {
  if (!FILE_ZUID.test(fileZuid) || (slideZuid !== null && !ITEM_ZUID.test(slideZuid))) return null
  const [file, user] = await Promise.all([mediaFile(config, fileZuid, fetcher), tokenUser(config, fetcher)])
  if (!file || file.binId !== HERO_MEDIA_BIN || file.createdBy !== user) return null
  const users = await slidesUsingImage(config, fileZuid, fetcher)
  if (users.some(zuid => zuid !== slideZuid)) return null
  if (slideZuid) {
    const slide = rawItem(record(await call(config, fetcher, { kind: 'read', zuid: slideZuid }))['data'])
    if (!slide || !isNational(slide.data) || slide.createdBy !== user) return null
    if (!(await neverPublished(config, slideZuid, fetcher))) return null
  }
  const form = new FormData()
  form.append('file_id', fileZuid)
  form.append('file', new Blob([bytes as BlobPart], { type }), file.filename)
  await send(config, fetcher, { url: REPLACE_URL, method: 'PUT', body: form })
  return { zuid: fileZuid, url: file.url }
}
