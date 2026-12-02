// Markup rules for the National Newsroom body editor. salvationarmyusa.org
// loads Bootstrap 5, so layouts, images and videos use its classes. Pure
// functions: the Tiptap schema and the tests both use them.

/** Classes that Word, Outlook, Office Online, Gmail and Apple Mail paste in. They style nothing on the site. */
const PASTED_CLASS =
  /^(?:x_)?(?:BCX\d+|SCXW\d+|NormalTextRun|TextRun|Paragraph|EOP|OutlineElement|OutlineGroup|Ltr|Rtl|Selected|Mso\w*|MacChromeBold|ListContainerWrapper|ListMarker\w*|ContextualSpellingAndGrammarError\w*|AdvancedProofingIssue\w*|SpellingError\w*|BulletListStyle\d+|NumberListStyle\d+|LineBreakBlob|BlobObject|WhiteSpaceStrict|TrackedChange\w*|FieldRange|EmptyTextRun|ParaEnd|CommentStart|CommentHighlight\w*|Underlined|Highlight|WACImage\w*|DragDrop|Hyperlink|gmail-\S+|apple-converted-space|Apple-converted-space|Apple-tab-span)$/

/** The classes worth keeping, or null when none are left. */
export function keptClasses(value: string | null | undefined): string | null {
  const kept = (value ?? '').split(/\s+/).filter(name => name && !PASTED_CLASS.test(name))
  return kept.length ? kept.join(' ') : null
}

/** An inline style without Office-only (mso-*) declarations, or null when nothing is left. */
export function keptStyle(value: string | null | undefined): string | null {
  const kept = (value ?? '')
    .split(';')
    .map(declaration => declaration.trim())
    .filter(declaration => declaration.includes(':') && !/^mso-/i.test(declaration))
  return kept.length ? kept.join('; ') : null
}

/** The YouTube video ID in a watch, share, Shorts, embed or no-cookie address, or null. */
export function youtubeId(input: string): string | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.replace(/^(www\.|m\.)/, '')
  let id: string | null = null
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0] ?? null
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v')
    else id = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/)?.[1] ?? null
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null
}

export const YOUTUBE_ALLOW =
  'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'

/** The embed address for a video. */
export const youtubeEmbedUrl = (id: string) => `https://www.youtube.com/embed/${id}`

/** Bootstrap 5 column layouts offered in the editor. Columns stack on phones and sit side by side from md up. */
export const COLUMN_LAYOUTS = [
  { id: '6-6', label: 'Two equal columns', columns: ['col-md-6', 'col-md-6'] },
  { id: '4-4-4', label: 'Three equal columns', columns: ['col-md-4', 'col-md-4', 'col-md-4'] },
  { id: '4-8', label: 'Narrow left, wide right', columns: ['col-md-4', 'col-md-8'] },
  { id: '8-4', label: 'Wide left, narrow right', columns: ['col-md-8', 'col-md-4'] },
  { id: '3-3-3-3', label: 'Four equal columns', columns: ['col-md-3', 'col-md-3', 'col-md-3', 'col-md-3'] },
] as const
export type ColumnLayout = (typeof COLUMN_LAYOUTS)[number]

/** Whether a class list is a Bootstrap row or column. */
export const isRow = (classes: string | null) => /(?:^|\s)row(?:\s|$)/.test(classes ?? '')
export const isColumn = (classes: string | null) =>
  /(?:^|\s)col(?:-(?:sm|md|lg|xl|xxl))?(?:-\d{1,2}|-auto)?(?:\s|$)/.test(classes ?? '')

/** Block-level tags: an element holding any of these is a block container, otherwise a text container. */
export const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'details',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'iframe',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'style',
  'script',
  'table',
  'ul',
  'video',
  'audio',
  'canvas',
  'noscript',
  'svg',
  'object',
  'embed',
])

/** Layout tags kept as containers. */
export const CONTAINER_TAGS = [
  'div',
  'section',
  'article',
  'header',
  'footer',
  'aside',
  'figure',
  'figcaption',
  'main',
  'nav',
] as const

/** Markup the visual editor cannot show, kept whole as a custom HTML block. */
export const RAW_TAGS = [
  'details',
  'table',
  'style',
  'script',
  'form',
  'video',
  'audio',
  'object',
  'embed',
  'noscript',
  'svg',
  'canvas',
  'select',
  'button',
  'input',
  'textarea',
  'label',
  'dl',
  'pre',
  'fieldset',
] as const

/**
 * The editor's HTML, written the way the site's bodies are: list items hold
 * their text directly rather than inside a paragraph, which Bootstrap would
 * space out.
 */
export function tidyStoryHtml(html: string): string {
  return html.replace(/<li([^>]*)><p>((?:(?!<\/?p[\s>])[\s\S])*?)<\/p><\/li>/g, '<li$1>$2</li>')
}
