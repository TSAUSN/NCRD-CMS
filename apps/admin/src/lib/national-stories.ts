// The national story editing model for the National Newsroom tool. Shared by
// the browser editor and the server, so both apply the same rules. Nothing here
// talks to Zesty; see zesty-stories.ts.

export const PAGE_LAYOUTS = ['Image Landscape', 'Image Landscape No Sidebar', 'Image Thumbnail', 'No Image'] as const
export type PageLayout = (typeof PAGE_LAYOUTS)[number]

/** The story fields this tool edits, named after the Zesty fields they mirror. */
export type StoryFields = {
  title: string
  /** A Zesty media file ZUID (3-…). Also used as the meta image. */
  image: string | null
  pageLayout: PageLayout
  /** YYYY-MM-DD */
  storyDate: string
  displayOnNational: boolean
  author: string
  donationLink: string
  primaryName: string
  primaryLink: string
  secondaryName: string
  secondaryLink: string
  externalUrl: string
  metaTitle: string
  metaDescription: string
}

export type StoryField = keyof StoryFields | 'body'
export type StoryProblem = { field: StoryField; message: string }

/** How the body is edited: the rich text editor, or HTML for bodies with embeds and custom markup. */
export type BodyMode = 'rich' | 'html'

export function blankStory(today: string): StoryFields {
  return {
    title: '',
    image: null,
    pageLayout: 'Image Landscape',
    storyDate: today,
    displayOnNational: true,
    author: '',
    donationLink: '',
    primaryName: '',
    primaryLink: '',
    secondaryName: '',
    secondaryLink: '',
    externalUrl: '',
    metaTitle: '',
    metaDescription: '',
  }
}

/** salvationarmyusa.org's limit for meta descriptions; longer ones are cut off in search results. */
export const META_DESCRIPTION_MAX = 160

const FILE_ZUID = /^3-[a-z0-9]+-[a-z0-9]+$/
const LIMITS = {
  title: 300,
  author: 200,
  ctaName: 60,
  link: 2000,
  metaTitle: 300,
  metaDescription: META_DESCRIPTION_MAX,
} as const

function httpsLink(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

/** What must be fixed before a save. An empty list means the story may be saved. */
export function validateStory(fields: StoryFields, body: string | null, bodyMode: BodyMode): StoryProblem[] {
  const problems: StoryProblem[] = []
  if (!fields.title.trim()) problems.push({ field: 'title', message: 'Add a title.' })
  else if (fields.title.length > LIMITS.title)
    problems.push({ field: 'title', message: `Keep the title under ${LIMITS.title} characters.` })
  if (!PAGE_LAYOUTS.includes(fields.pageLayout))
    problems.push({ field: 'pageLayout', message: 'Choose a page layout.' })
  if (!validDate(fields.storyDate)) problems.push({ field: 'storyDate', message: 'Choose the story date.' })
  if (fields.image !== null && !FILE_ZUID.test(fields.image))
    problems.push({ field: 'image', message: 'Upload the image again.' })
  if (fields.pageLayout !== 'No Image' && !fields.image)
    problems.push({ field: 'image', message: 'Upload an image, or choose the No Image layout.' })
  if (fields.author.length > LIMITS.author) problems.push({ field: 'author', message: 'Shorten the author.' })
  for (const field of ['donationLink', 'externalUrl'] as const) {
    const href = fields[field].trim()
    if (href && (href.length > LIMITS.link || !httpsLink(href)))
      problems.push({ field, message: 'Use a full address that starts with https://' })
  }
  for (const [name, link, label] of [
    ['primaryName', 'primaryLink', 'primary'],
    ['secondaryName', 'secondaryLink', 'secondary'],
  ] as const) {
    const text = fields[name].trim()
    const href = fields[link].trim()
    if (text.length > LIMITS.ctaName)
      problems.push({ field: name, message: `Keep the button name under ${LIMITS.ctaName} characters.` })
    if (href && !text) problems.push({ field: name, message: `Name the ${label} button, or clear its link.` })
    if (text && !href) problems.push({ field: link, message: `Add the ${label} button’s link, or clear its name.` })
    if (href && (href.length > LIMITS.link || !httpsLink(href)))
      problems.push({ field: link, message: 'Use a full address that starts with https://' })
  }
  if (fields.metaTitle.length > LIMITS.metaTitle)
    problems.push({ field: 'metaTitle', message: `Keep the meta title under ${LIMITS.metaTitle} characters.` })
  if (fields.metaDescription.length > LIMITS.metaDescription)
    problems.push({
      field: 'metaDescription',
      message: `Shorten the meta description to ${LIMITS.metaDescription} characters (it has ${fields.metaDescription.length}).`,
    })
  if (body !== null) {
    if (body.length > 200_000) problems.push({ field: 'body', message: 'The body is too long to save.' })
    else if (bodyMode === 'html') {
      const unsafe = unsafeHtml(body)
      if (unsafe) problems.push({ field: 'body', message: unsafe })
    }
  }
  return problems
}

/** The address part Zesty shows under /stories/, built from the title. */
export function storySlug(title: string): string {
  return (
    title
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 150)
      .replace(/-+$/, '') || 'story'
  )
}

/** The first free address part, adding -2, -3… when another story already uses it. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base
  for (let n = 2; ; n += 1) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
}

// The formatting the rich text editor can hold (the shared renderer's allowlist),
// plus attribute-less spans that it can drop without losing anything.
const RICH_TAGS = new Set(['p', 'br', 'strong', 'em', 'b', 'i', 'ul', 'ol', 'li', 'blockquote', 'h2', 'h3', 'h4', 'a'])
const LINK_ATTRIBUTES = new Set(['href', 'target', 'rel', 'title'])

/**
 * Whether the rich text editor can open this body without losing anything.
 * Embeds, images, styles, classes and custom blocks need the HTML view instead.
 */
export function bodyModeFor(html: string): BodyMode {
  for (const match of html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const name = match[1]!.toLowerCase()
    const attributes = [
      ...match[2]!.replace(/"[^"]*"|'[^']*'/g, '').matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=|(?=\s|\/|$))/g),
    ].map(found => found[1]!.toLowerCase())
    if (name === 'span' && attributes.length === 0) continue
    if (!RICH_TAGS.has(name)) return 'html'
    if (attributes.some(attribute => !(name === 'a' && LINK_ATTRIBUTES.has(attribute)))) return 'html'
  }
  if (/<!--/.test(html)) return 'html'
  return 'rich'
}

const character = (code: number) => (code <= 0x10ffff ? String.fromCodePoint(code) : '')

/**
 * Why this HTML cannot be saved, or null. The HTML view keeps embeds and custom
 * markup, but never scripts, event handlers or script-like addresses.
 */
export function unsafeHtml(html: string): string | null {
  if (/<\s*(script|object|embed|applet|base|meta|link|form|frameset|frame)\b/i.test(html))
    return 'Remove script, object, embed, form, meta, link and base tags before saving.'
  if (/<[^>]*[\s/](on[a-z]+)\s*=/i.test(html)) return 'Remove event handler attributes (such as onclick) before saving.'
  // Browsers decode character references and ignore tabs and newlines inside addresses.
  const decoded = html
    .replace(/&#x([0-9a-f]{1,6});?/gi, (_, hex: string) => character(parseInt(hex, 16)))
    .replace(/&#([0-9]{1,7});?/g, (_, dec: string) => character(Number(dec)))
    .replace(/&colon;/gi, ':')
    .replace(/&(tab|newline);/gi, '')
    .replace(/[\t\n\r]/g, '')
  if (/(javascript|vbscript|livescript)\s*:/i.test(decoded)) return 'Remove javascript: addresses before saving.'
  if (/(src|href|srcset|action|formaction|data)\s*=\s*["']?\s*data:(?!image\/(png|jpeg|gif|webp);)/i.test(decoded))
    return 'Remove data: addresses before saving.'
  for (const match of html.matchAll(/<iframe\b[^>]*\ssrc\s*=\s*["']?([^"'\s>]+)/gi))
    if (!/^https:\/\//i.test(match[1]!)) return 'Embedded frames must use an https:// address.'
  return null
}

/** Plain text of a body, for the meta description suggestion. */
export function bodyText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;|&apos;/g, '’')
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&[a-z0-9#]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function suggestedDescription(html: string): string {
  const text = bodyText(html)
  if (text.length <= 160) return text
  const cut = text.slice(0, 157)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 100))}…`
}
