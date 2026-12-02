// The National Newsroom body schema. Unlike the page editor's closed rich text
// language, story bodies are free HTML on salvationarmyusa.org (Bootstrap 5), so
// this schema keeps their classes, styles, layouts, images and embeds, and keeps
// anything it cannot show whole as a custom HTML block. Word and Office paste
// leftovers are dropped. Safety is enforced on the server by unsafeHtml.
import { Extension, Mark, Node, type Attribute } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import {
  BLOCK_TAGS,
  CONTAINER_TAGS,
  keptClasses,
  keptStyle,
  RAW_TAGS,
  youtubeId,
} from '../../../../../lib/story-body-markup.ts'
import styles from './story-body.module.css'

const classAttribute: Attribute = {
  default: null,
  parseHTML: element => keptClasses(element.getAttribute('class')),
  renderHTML: attributes => (attributes['class'] ? { class: attributes['class'] } : {}),
}
const styleAttribute: Attribute = {
  default: null,
  parseHTML: element => keptStyle(element.getAttribute('style')),
  renderHTML: attributes => (attributes['style'] ? { style: attributes['style'] } : {}),
}
const plain = (name: string): Attribute => ({
  default: null,
  parseHTML: element => element.getAttribute(name),
  renderHTML: attributes => (attributes[name] != null && attributes[name] !== '' ? { [name]: attributes[name] } : {}),
})

/** Classes, styles and IDs on ordinary blocks (a centred paragraph, a Bootstrap-styled heading). */
const KeptAttributes = Extension.create({
  name: 'keptAttributes',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'horizontalRule'],
        attributes: { class: classAttribute, style: styleAttribute, id: plain('id') },
      },
    ]
  },
})

const hasBlockChild = (element: HTMLElement) =>
  [...element.children].some(child => BLOCK_TAGS.has(child.tagName.toLowerCase()))
const keepsAttributes = (element: HTMLElement) =>
  Boolean(
    keptClasses(element.getAttribute('class')) ||
    keptStyle(element.getAttribute('style')) ||
    element.getAttribute('id'),
  )

const containerAttributes = () => ({
  tag: { default: 'div', rendered: false },
  class: classAttribute,
  style: styleAttribute,
  id: plain('id'),
})

/**
 * A layout block holding other blocks: Bootstrap rows and columns, video
 * wrappers, sections. A plain div with nothing to keep is unwrapped, which
 * removes Office's wrapper divs.
 */
const Container = Node.create({
  name: 'container',
  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,
  addAttributes: containerAttributes,
  parseHTML() {
    return CONTAINER_TAGS.map(tag => ({
      tag,
      getAttrs: (element: HTMLElement) =>
        hasBlockChild(element) && (tag !== 'div' || keepsAttributes(element)) ? { tag } : false,
    }))
  },
  renderHTML({ node, HTMLAttributes }) {
    return [node.attrs['tag'] as string, HTMLAttributes, 0]
  },
})

/** A layout element that holds only words, such as a quote's footer or a styled div of text. */
const TextContainer = Node.create({
  name: 'textContainer',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes: containerAttributes,
  parseHTML() {
    return CONTAINER_TAGS.map(tag => ({
      tag,
      getAttrs: (element: HTMLElement) =>
        !hasBlockChild(element) && (tag !== 'div' || keepsAttributes(element)) ? { tag } : false,
    }))
  },
  renderHTML({ node, HTMLAttributes }) {
    return [node.attrs['tag'] as string, HTMLAttributes, 0]
  },
})

const Image = Node.create({
  name: 'image',
  inline: true,
  group: 'inline',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: plain('src'),
      alt: plain('alt'),
      title: plain('title'),
      width: plain('width'),
      height: plain('height'),
      class: classAttribute,
      style: styleAttribute,
      dataId: {
        default: null,
        parseHTML: element => element.getAttribute('data-id'),
        renderHTML: attributes => (attributes['dataId'] ? { 'data-id': attributes['dataId'] } : {}),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'img[src]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['img', HTMLAttributes]
  },
})

function card(kind: string, title: string, detail: string) {
  const dom = document.createElement('div')
  dom.className = styles.card!
  dom.contentEditable = 'false'
  const label = document.createElement('strong')
  label.textContent = kind
  const name = document.createElement('span')
  name.textContent = title
  const more = document.createElement('span')
  more.className = styles.cardDetail!
  more.textContent = detail
  dom.append(label, name, more)
  return dom
}

/** An embedded frame, usually a YouTube video. The admin shows a card; the site plays it. */
const Embed = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: plain('src'),
      title: plain('title'),
      allow: plain('allow'),
      width: plain('width'),
      height: plain('height'),
      frameborder: plain('frameborder'),
      loading: plain('loading'),
      referrerpolicy: plain('referrerpolicy'),
      class: classAttribute,
      style: styleAttribute,
      allowfullscreen: {
        default: false,
        parseHTML: element => element.hasAttribute('allowfullscreen'),
        renderHTML: attributes => (attributes['allowfullscreen'] ? { allowfullscreen: 'true' } : {}),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'iframe' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['iframe', HTMLAttributes]
  },
  addNodeView() {
    return ({ node }) => {
      const src = String(node.attrs['src'] ?? '')
      const video = youtubeId(src)
      return {
        dom: card(
          video ? 'YouTube video' : 'Embedded frame',
          String(node.attrs['title'] ?? '') || (video ? `Video ${video}` : 'Untitled'),
          video ? `youtube.com/watch?v=${video} · plays on the site` : src,
        ),
      }
    }
  },
})

/** Markup the visual editor cannot show (details, tables, style blocks…), kept exactly as written. */
const RawHtml = Node.create({
  name: 'rawHtml',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { html: { default: '', rendered: false, parseHTML: element => element.outerHTML } }
  },
  parseHTML() {
    return RAW_TAGS.map(tag => ({ tag, priority: 60 }))
  },
  renderHTML({ node }) {
    // Parsed into an inert template, so nothing in it loads or runs here.
    const template = document.createElement('template')
    template.innerHTML = String(node.attrs['html'] ?? '')
    return template.content.firstElementChild ?? ['div']
  },
  addNodeView() {
    return ({ node }) => {
      const template = document.createElement('template')
      template.innerHTML = String(node.attrs['html'] ?? '')
      const element = template.content.firstElementChild
      const text = (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
      return {
        dom: card(
          'Custom HTML',
          `<${element?.tagName.toLowerCase() ?? 'html'}> block`,
          `${text.slice(0, 120)}${text.length > 120 ? '…' : ''} · Edit it in Code view`,
        ),
      }
    }
  },
})

/** A span the site styles (a colour, a Bootstrap class). Bare spans and Office spans are dropped. */
const Span = Mark.create({
  name: 'span',
  // Spans nest in pasted copy; let them, so neither loses its classes.
  excludes: '',
  addAttributes: () => ({ class: classAttribute, style: styleAttribute }),
  parseHTML() {
    return [{ tag: 'span', getAttrs: element => (keepsAttributes(element) ? null : false) }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})

const INLINE_TAGS = ['sup', 'sub', 'small', 'mark', 'cite', 'abbr', 'ins', 'del', 'q', 'time'] as const
/** Other inline tags the stories use, kept as they are. */
const InlineTag = Mark.create({
  name: 'inlineTag',
  excludes: '',
  addAttributes: () => ({ tag: { default: 'span', rendered: false }, title: plain('title'), class: classAttribute }),
  parseHTML() {
    return INLINE_TAGS.map(tag => ({ tag, getAttrs: () => ({ tag }) }))
  },
  renderHTML({ mark, HTMLAttributes }) {
    return [mark.attrs['tag'] as string, HTMLAttributes, 0]
  },
})

export function storyBodyExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: false,
      codeBlock: false,
      // Opening a story must not change it; a trailing paragraph would.
      trailingNode: false,
    }),
    Link.configure({
      openOnClick: false,
      autolink: false,
      linkOnPaste: true,
      // Keep every existing link, even a mistyped one; only script addresses are dropped (and refused on save).
      isAllowedUri: url => !/^(?:javascript|vbscript|data):/i.test(url.replace(/[\u0000-\u0020]/g, '')),
    }),
    KeptAttributes,
    Container,
    TextContainer,
    Image,
    Embed,
    RawHtml,
    Span,
    InlineTag,
  ]
}
