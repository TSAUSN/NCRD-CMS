// The national Hero Slide editing model for the Theater Images tool. Shared by
// the browser editor and the server, so both apply the same rules. Nothing here
// talks to Zesty; see zesty-hero-slides.ts.

/** Uploads larger than this are refused in the browser and again on the server. 1 MB as Finder and Explorer show it. */
export const MAX_SLIDE_IMAGE_BYTES = 1_000_000

export const SLIDE_IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const
export type SlideImageType = keyof typeof SLIDE_IMAGE_TYPES

/** The fields this tool edits. "Display on National" is always Yes and never shown. */
export type SlideFields = {
  title: string
  /** Plain text. Blank lines separate paragraphs. */
  content: string
  /** A Zesty media file ZUID (3-…). */
  image: string | null
  primaryName: string
  primaryLink: string
  secondaryName: string
  secondaryLink: string
}

export type SlideField = keyof SlideFields
export type SlideProblem = { field: SlideField; message: string }

export const FILE_ZUID = /^3-[a-z0-9]+-[a-z0-9]+$/
export const ITEM_ZUID = /^7-[a-z0-9]+-[a-z0-9]+$/

const LIMITS = { title: 200, content: 2000, ctaName: 60, link: 2000 } as const

export function blankSlide(): SlideFields {
  return {
    title: '',
    content: '',
    image: null,
    primaryName: '',
    primaryLink: '',
    secondaryName: '',
    secondaryLink: '',
  }
}

function httpsLink(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}

/** What must be fixed before a save. An empty list means the slide may be saved. */
export function validateSlide(fields: SlideFields): SlideProblem[] {
  const problems: SlideProblem[] = []
  if (!fields.title.trim()) problems.push({ field: 'title', message: 'Add a title.' })
  else if (fields.title.length > LIMITS.title)
    problems.push({ field: 'title', message: `Keep the title under ${LIMITS.title} characters.` })
  if (fields.content.length > LIMITS.content)
    problems.push({ field: 'content', message: `Keep the content under ${LIMITS.content} characters.` })
  if (!fields.image || !FILE_ZUID.test(fields.image)) problems.push({ field: 'image', message: 'Upload an image.' })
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
  return problems
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Plain text to the paragraphs Zesty's basic WYSIWYG field stores. Typed text never becomes markup. */
export function contentToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean)
    .map(paragraph => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('\n')
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  mdash: '—',
  ndash: '–',
  hellip: '…',
}

/**
 * Reads content this editor can show as plain text: paragraphs, line breaks
 * and plain spans. Anything else (images, links, styling) returns null, and the
 * editor keeps that content exactly as it is.
 */
export function contentFromHtml(html: string): string | null {
  if (!html.trim()) return ''
  if (/<(?!\/?p>|\/?span>|br\s*\/?>)/i.test(html)) return null
  let unknown = false
  const text = html
    .replace(/\s*<\/p>\s*<p>\s*/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|span)>/gi, '')
    .replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});/gi, (_, entity: string) => {
      const lower = entity.toLowerCase()
      if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16))
      if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10))
      const known = ENTITIES[lower]
      if (known === undefined) unknown = true
      return known ?? ''
    })
  if (unknown || /[<>]/.test(text)) return null
  return text.trim()
}

/** Which kind of image these bytes are, by their signature rather than their name. */
export function sniffSlideImage(bytes: Uint8Array): SlideImageType | null {
  const at = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value)
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  return null
}

/** A file name Zesty Media will accept and that keeps the uploaded type. */
export function slideImageName(original: string, type: SlideImageType): string {
  const stem =
    original
      .replace(/\.[^.]*$/, '')
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'hero-slide'
  return `${stem}.${SLIDE_IMAGE_TYPES[type]}`
}

export function formatBytes(bytes: number): string {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`
}
