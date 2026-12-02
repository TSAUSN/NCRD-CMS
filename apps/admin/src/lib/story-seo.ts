// SEO and readability tips for a national story, worked out in the browser as
// the editor types. Advice only: nothing here blocks a save or a publish.

import { bodyText, META_DESCRIPTION_MAX, storySlug, suggestedDescription } from './national-stories.ts'

export type SeoStatus = 'good' | 'improve' | 'problem'
export type SeoGroup = 'basics' | 'keyphrase' | 'readability'
export type SeoCheck = { id: string; group: SeoGroup; status: SeoStatus; message: string }

export type SeoInput = {
  title: string
  metaTitle: string
  metaDescription: string
  /** The address part under /stories/. */
  slug: string
  /** The address is kept as it is because the story has been live. */
  addressLocked: boolean
  body: string
  keyphrase: string
  hasImage: boolean
  noImageLayout: boolean
}

export type SeoReport = {
  checks: SeoCheck[]
  words: number
  readingEase: number | null
  preview: { title: string; url: string; description: string; descriptionFromBody: boolean }
}

export const SEO_LIMITS = {
  title: { min: 30, max: 60, cut: 70 },
  description: { min: 120, max: META_DESCRIPTION_MAX },
  words: { good: 300, least: 150 },
  sentenceWords: 20,
  paragraphWords: 150,
} as const

const fold = (text: string) =>
  text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()

const wordsOf = (text: string) => text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []
const stripTags = (html: string) => bodyText(html)

function matches(text: string, phrase: string): number {
  if (!phrase) return 0
  const escaped = phrase
    .split(' ')
    .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+')
  return fold(text).match(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'gu'))?.length ?? 0
}

/** English syllable estimate, as readability tools use. */
export function syllables(word: string): number {
  let letters = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!letters) return 0
  if (letters.length <= 3) return 1
  letters = letters.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '')
  return Math.max(1, letters.match(/[aeiouy]{1,2}/g)?.length ?? 0)
}

export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?…])["”’)]*\s+/)
    .map(sentence => sentence.trim())
    .filter(sentence => wordsOf(sentence).length > 0)
}

/** Flesch reading ease: 60–70 is plain English; higher is easier. */
export function readingEase(text: string): number | null {
  const words = wordsOf(text)
  const sentences = sentencesOf(text)
  if (words.length < 30 || !sentences.length) return null
  const syllableCount = words.reduce((sum, word) => sum + syllables(word), 0)
  const score = 206.835 - 1.015 * (words.length / sentences.length) - 84.6 * (syllableCount / words.length)
  return Math.round(Math.min(100, Math.max(0, score)))
}

const PASSIVE =
  /\b(?:am|is|are|was|were|be|been|being|get|gets|got)\s+(?:\w+ly\s+)?(?:\w+ed|given|taken|done|made|seen|known|shown|written|held|built|sent|found|led|brought|kept|told|paid|left|chosen|driven|hidden|spoken|thrown|torn|worn)\b/i

function headingsOf(html: string) {
  return [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map(match => ({
    level: Number(match[1]),
    text: stripTags(match[2]!),
  }))
}

function paragraphsOf(html: string): string[] {
  const found = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(match => stripTags(match[1]!)).filter(Boolean)
  return found.length ? found : [stripTags(html)].filter(Boolean)
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

export function analyzeStory(input: SeoInput): SeoReport {
  const checks: SeoCheck[] = []
  const add = (id: string, group: SeoGroup, status: SeoStatus, message: string) =>
    checks.push({ id, group, status, message })

  const text = stripTags(input.body)
  const words = wordsOf(text)
  const seoTitle = input.metaTitle.trim() || input.title.trim()
  const description = input.metaDescription.trim()
  const headings = headingsOf(input.body)
  const paragraphs = paragraphsOf(input.body)
  const links = [...input.body.matchAll(/<a\b[^>]*\shref\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]!.trim())
  const images = [...input.body.matchAll(/<img\b[^>]*>/gi)].map(match => match[0])

  // Basics
  const { title: T, description: D, words: W } = SEO_LIMITS
  if (!seoTitle) add('title', 'basics', 'problem', 'Add a title. Google shows it as the link to the story.')
  else if (seoTitle.length < T.min)
    add(
      'title',
      'basics',
      'improve',
      `The search title is ${seoTitle.length} characters. Aim for ${T.min}–${T.max} so it says enough to earn the click.`,
    )
  else if (seoTitle.length > T.cut)
    add(
      'title',
      'basics',
      'problem',
      `The search title is ${seoTitle.length} characters; Google cuts it off after about ${T.max}. Shorten it or set a shorter meta title.`,
    )
  else if (seoTitle.length > T.max)
    add(
      'title',
      'basics',
      'improve',
      `The search title is ${seoTitle.length} characters and may be cut off. Aim for ${T.max} or fewer.`,
    )
  else add('title', 'basics', 'good', `The search title is a good length (${seoTitle.length} characters).`)

  if (!description)
    add(
      'description',
      'basics',
      'problem',
      'Add a meta description. Without one, Google picks text from the page itself.',
    )
  else if (description.length < D.min)
    add(
      'description',
      'basics',
      'improve',
      `The meta description is ${description.length} characters. Aim for ${D.min}–${D.max} to fill the search result.`,
    )
  else if (description.length > D.max)
    add(
      'description',
      'basics',
      'problem',
      `The meta description is ${description.length} characters; the limit is ${D.max}. Shorten it before saving.`,
    )
  else add('description', 'basics', 'good', `The meta description is a good length (${description.length} characters).`)

  if (words.length >= W.good) add('length', 'basics', 'good', `The body has ${words.length} words.`)
  else
    add(
      'length',
      'basics',
      words.length >= W.least ? 'improve' : 'problem',
      `The body has ${plural(words.length, 'word')}. Stories with at least ${W.good} words rank better and answer more questions.`,
    )

  if (input.hasImage) add('image', 'basics', 'good', 'The story image is also shared on social media and in search.')
  else if (input.noImageLayout)
    add('image', 'basics', 'improve', 'There’s no image, so links shared on social media show no picture.')
  else add('image', 'basics', 'problem', 'Add a story image. It is also the picture shown when the story is shared.')

  if (headings.some(heading => heading.level === 1))
    add(
      'h1',
      'basics',
      'improve',
      'The body has a top-level heading (H1). The title is already the page’s H1; use H2 for sections.',
    )
  if (words.length > W.good) {
    if (headings.length)
      add('subheadings', 'basics', 'good', `The body is broken up with ${plural(headings.length, 'subheading')}.`)
    else
      add('subheadings', 'basics', 'improve', 'Add a subheading or two (H2) so readers and Google can scan the story.')
  }

  const internal = links.filter(
    href => href.startsWith('/') || /^https:\/\/(www\.)?salvationarmyusa\.org(\/|$)/i.test(href),
  )
  const insecure = links.filter(href => /^http:\/\//i.test(href))
  if (internal.length)
    add(
      'internal-links',
      'basics',
      'good',
      `The body links to ${plural(internal.length, 'other page')} on salvationarmyusa.org.`,
    )
  else if (words.length)
    add(
      'internal-links',
      'basics',
      'improve',
      'Link to a related page on salvationarmyusa.org, such as a program or a way to give.',
    )
  if (insecure.length)
    add(
      'insecure-links',
      'basics',
      'improve',
      `${plural(insecure.length, 'link uses', 'links use')} http://. Use https:// where the site supports it.`,
    )
  const noAlt = images.filter(tag => !/\salt\s*=\s*("[^"]*\S[^"]*"|'[^']*\S[^']*'|[^\s"'>]+)/i.test(tag))
  if (noAlt.length)
    add(
      'alt',
      'basics',
      'problem',
      `${plural(noAlt.length, 'image')} in the body ${noAlt.length === 1 ? 'has' : 'have'} no alt text. Describe each one for screen readers and image search.`,
    )

  // Focus keyphrase
  const phrase = fold(input.keyphrase)
    .replace(/[^\p{L}\p{N}' -]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!phrase)
    add(
      'keyphrase',
      'keyphrase',
      'improve',
      'Add a focus keyphrase: the words someone would search to find this story.',
    )
  else {
    const phraseWords = phrase.split(' ').length
    if (phraseWords > 4)
      add(
        'keyphrase-length',
        'keyphrase',
        'improve',
        `The keyphrase has ${phraseWords} words. Two to four words are easier to rank for.`,
      )
    const inTitle = matches(seoTitle, phrase)
    add(
      'kp-title',
      'keyphrase',
      inTitle ? 'good' : 'problem',
      inTitle
        ? 'The search title includes the keyphrase.'
        : 'Use the keyphrase in the title or meta title, near the start if you can.',
    )
    const inDescription = matches(description, phrase)
    add(
      'kp-description',
      'keyphrase',
      inDescription ? 'good' : 'improve',
      inDescription
        ? 'The meta description includes the keyphrase.'
        : 'Use the keyphrase in the meta description. Google bolds matching words.',
    )
    const inIntro = matches(paragraphs[0] ?? '', phrase)
    add(
      'kp-intro',
      'keyphrase',
      inIntro ? 'good' : 'improve',
      inIntro ? 'The first paragraph includes the keyphrase.' : 'Use the keyphrase in the first paragraph.',
    )
    if (!input.addressLocked) {
      const slugPhrase = storySlug(phrase)
      const inSlug = slugPhrase !== 'story' && `-${input.slug}-`.includes(`-${slugPhrase}-`)
      add(
        'kp-slug',
        'keyphrase',
        inSlug ? 'good' : 'improve',
        inSlug
          ? 'The address includes the keyphrase.'
          : 'The address doesn’t include the keyphrase. It follows the title until the story is first published.',
      )
    }
    if (words.length > W.good) {
      const inHeading = headings.some(heading => matches(heading.text, phrase))
      add(
        'kp-heading',
        'keyphrase',
        inHeading ? 'good' : 'improve',
        inHeading
          ? 'A subheading includes the keyphrase.'
          : 'Use the keyphrase, or a close variation, in a subheading.',
      )
    }
    if (words.length >= 50) {
      const count = matches(text, phrase)
      const density = (count * phraseWords * 100) / words.length
      const rounded = density.toFixed(1)
      if (count === 0) add('kp-density', 'keyphrase', 'problem', 'The body never uses the keyphrase.')
      else if (density > 3)
        add(
          'kp-density',
          'keyphrase',
          'problem',
          `The keyphrase makes up ${rounded}% of the body (${plural(count, 'time')}). Over 3% reads as keyword stuffing; use natural variations.`,
        )
      else if (density < 0.5)
        add(
          'kp-density',
          'keyphrase',
          'improve',
          `The keyphrase appears ${plural(count, 'time')} (${rounded}%). Use it a little more, about once per 100–200 words.`,
        )
      else
        add(
          'kp-density',
          'keyphrase',
          'good',
          `The keyphrase appears ${plural(count, 'time')} (${rounded}% of the body).`,
        )
    }
  }

  // Readability
  const ease = readingEase(text)
  if (ease !== null) {
    if (ease >= 60)
      add(
        'ease',
        'readability',
        'good',
        `Reading ease is ${ease} out of 100: plain English most readers follow easily.`,
      )
    else
      add(
        'ease',
        'readability',
        ease >= 50 ? 'improve' : 'problem',
        `Reading ease is ${ease} out of 100, which is hard going. Use shorter sentences and everyday words; aim for 60 or more.`,
      )
    const sentences = sentencesOf(text)
    const long = sentences.filter(sentence => wordsOf(sentence).length > SEO_LIMITS.sentenceWords).length
    const share = Math.round((long / sentences.length) * 100)
    add(
      'sentences',
      'readability',
      share <= 25 ? 'good' : 'improve',
      share <= 25
        ? `Most sentences are short (${share}% are over ${SEO_LIMITS.sentenceWords} words).`
        : `${share}% of sentences are over ${SEO_LIMITS.sentenceWords} words. Split some to keep it under 25%.`,
    )
    const passive = Math.round((sentences.filter(sentence => PASSIVE.test(sentence)).length / sentences.length) * 100)
    add(
      'passive',
      'readability',
      passive <= 10 ? 'good' : 'improve',
      passive <= 10
        ? 'Sentences mostly use the active voice.'
        : `About ${passive}% of sentences use the passive voice (“was given”). Say who did what; aim for 10% or less.`,
    )
    const longParagraphs = paragraphs.filter(paragraph => wordsOf(paragraph).length > SEO_LIMITS.paragraphWords).length
    if (longParagraphs)
      add(
        'paragraphs',
        'readability',
        'improve',
        `${plural(longParagraphs, 'paragraph is', 'paragraphs are')} over ${SEO_LIMITS.paragraphWords} words. Break ${longParagraphs === 1 ? 'it' : 'them'} up for phone readers.`,
      )
  }

  const shownDescription = description || suggestedDescription(input.body)
  return {
    checks,
    words: words.length,
    readingEase: ease,
    preview: {
      title: seoTitle.length > T.max ? `${seoTitle.slice(0, T.max - 1).trimEnd()}…` : seoTitle,
      url: `www.salvationarmyusa.org › stories › ${input.slug}`,
      description:
        shownDescription.length > D.max ? `${shownDescription.slice(0, D.max - 1).trimEnd()}…` : shownDescription,
      descriptionFromBody: !description && Boolean(shownDescription),
    },
  }
}

/** Counts per status, worst first. */
export function seoSummary(checks: readonly SeoCheck[]) {
  const count = (status: SeoStatus) => checks.filter(check => check.status === status).length
  const problems = count('problem')
  const improvements = count('improve')
  return {
    problems,
    improvements,
    good: count('good'),
    label: problems ? 'Needs work' : improvements > 2 ? 'Okay' : 'Good',
  } as const
}
