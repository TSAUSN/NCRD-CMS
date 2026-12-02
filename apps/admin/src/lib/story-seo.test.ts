import { describe, expect, it } from 'vitest'
import { analyzeStory, readingEase, seoSummary, syllables, type SeoInput } from './story-seo.ts'

const sentence = 'Volunteers served hot meals to families in the shelter today. '
const base: SeoInput = {
  title: 'Disaster relief reaches families in Texas after the floods',
  metaTitle: '',
  metaDescription:
    'Salvation Army teams brought disaster relief to Texas families with hot meals, water and emotional care after this week’s floods.',
  slug: 'disaster-relief-reaches-families-in-texas-after-the-floods',
  addressLocked: false,
  body: `<p>Disaster relief teams arrived in Texas on Monday. ${sentence.repeat(3)}</p><h2>How disaster relief helps</h2>${`<p>${sentence.repeat(10)}</p>`.repeat(3)}<p><a href="/give/">Give today</a>.</p>`,
  keyphrase: 'Disaster relief',
  hasImage: true,
  noImageLayout: false,
}
const status = (input: Partial<SeoInput>, id: string) =>
  analyzeStory({ ...base, ...input }).checks.find(check => check.id === id)?.status

describe('SEO tips', () => {
  it('passes a well-prepared story', () => {
    const report = analyzeStory(base)
    expect(report.checks.filter(check => check.status !== 'good').map(check => check.id)).toEqual([])
    expect(seoSummary(report.checks).label).toBe('Good')
    expect(report.preview.url).toBe(`www.salvationarmyusa.org › stories › ${base.slug}`)
  })

  it('flags titles and descriptions that are missing, short or cut off', () => {
    expect(status({ title: 'Relief' }, 'title')).toBe('improve')
    expect(status({ title: 'x'.repeat(80) }, 'title')).toBe('problem')
    expect(status({ metaTitle: 'Disaster relief in Texas: how Salvation Army teams are helping' }, 'title')).toBe(
      'improve',
    )
    expect(status({ metaDescription: '' }, 'description')).toBe('problem')
    expect(status({ metaDescription: 'x'.repeat(161) }, 'description')).toBe('problem')
    expect(status({ metaDescription: 'x'.repeat(160) }, 'description')).toBe('good')
  })

  it('checks the keyphrase in the title, description, opening, address, headings and body', () => {
    const missing = analyzeStory({ ...base, keyphrase: 'food pantry' }).checks
    for (const id of ['kp-title', 'kp-description', 'kp-intro', 'kp-slug', 'kp-heading', 'kp-density'])
      expect(missing.find(check => check.id === id)?.status).not.toBe('good')
    expect(status({ keyphrase: '' }, 'keyphrase')).toBe('improve')
    expect(status({ keyphrase: 'DISASTER  Relief' }, 'kp-title')).toBe('good')
    expect(status({ keyphrase: 'food pantry', addressLocked: true }, 'kp-slug')).toBeUndefined()
  })

  it('warns about keyword stuffing, missing alt text, an H1 in the body and http links', () => {
    const stuffed = `<p>${'Disaster relief now. '.repeat(40)}</p>`
    expect(status({ body: stuffed }, 'kp-density')).toBe('problem')
    expect(status({ body: `${base.body}<img src="https://x.test/a.jpg">` }, 'alt')).toBe('problem')
    expect(status({ body: `${base.body}<img src="https://x.test/a.jpg" alt="A volunteer">` }, 'alt')).toBeUndefined()
    expect(status({ body: `<h1>Title</h1>${base.body}` }, 'h1')).toBe('improve')
    expect(status({ body: `${base.body}<a href="http://old.test">old</a>` }, 'insecure-links')).toBe('improve')
  })

  it('scores readability', () => {
    expect(syllables('relief')).toBe(2)
    expect(syllables('the')).toBe(1)
    expect(readingEase(sentence.repeat(6))).toBeGreaterThan(60)
    const dense =
      'Notwithstanding considerable organizational complexities, interdenominational collaboration facilitated unprecedented humanitarian infrastructure development throughout geographically distributed communities, '.repeat(
        4,
      )
    expect(status({ body: `<p>${dense}.</p>` }, 'ease')).toBe('problem')
    expect(status({ body: `<p>${'The meals were given by volunteers. '.repeat(12)}</p>` }, 'passive')).toBe('improve')
  })
})
