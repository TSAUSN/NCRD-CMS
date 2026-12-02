import { describe, expect, it } from 'vitest'
import {
  blankStory,
  bodyModeFor,
  storySlug,
  suggestedDescription,
  uniqueSlug,
  unsafeHtml,
  validateStory,
} from './national-stories.ts'

const story = { ...blankStory('2026-12-01'), title: 'Sample story (sample)', image: '3-1664456d-rssqmd' }

describe('story rules', () => {
  it('accepts a titled, dated story with an image', () => {
    expect(validateStory(story, null, 'rich')).toEqual([])
  })

  it('needs a title, a real date, and an image unless the layout has none', () => {
    const fields = validateStory({ ...story, title: '', storyDate: '2026-02-30', image: null }, null, 'rich').map(
      problem => problem.field,
    )
    expect(fields).toEqual(['title', 'storyDate', 'image'])
    expect(validateStory({ ...story, image: null, pageLayout: 'No Image' }, null, 'rich')).toEqual([])
  })

  it('requires https links and complete buttons', () => {
    const fields = validateStory(
      { ...story, donationLink: 'http://give.example.test', externalUrl: 'javascript:alert(1)', primaryName: 'Give' },
      null,
      'rich',
    ).map(problem => problem.field)
    expect(fields).toEqual(['donationLink', 'externalUrl', 'primaryLink'])
  })

  it('caps the meta description at 160 characters', () => {
    expect(validateStory({ ...story, metaDescription: 'x'.repeat(160) }, null, 'rich')).toEqual([])
    expect(validateStory({ ...story, metaDescription: 'x'.repeat(161) }, null, 'rich')).toEqual([
      { field: 'metaDescription', message: 'Shorten the meta description to 160 characters (it has 161).' },
    ])
    expect(suggestedDescription(`<p>${'word '.repeat(60)}</p>`).length).toBeLessThanOrEqual(160)
  })

  it('starts new stories as national with the default layout', () => {
    expect(blankStory('2026-12-01')).toMatchObject({
      displayOnNational: true,
      pageLayout: 'Image Landscape',
      storyDate: '2026-12-01',
    })
  })
})

describe('the body', () => {
  it('opens simple formatting in the rich text editor', () => {
    expect(bodyModeFor('<p>One <strong>bold</strong> <a href="https://x.test" target="_blank">link</a></p>')).toBe(
      'rich',
    )
    expect(bodyModeFor('<p><span>Plain span</span></p><ul><li>Item</li></ul><h2>Heading</h2>')).toBe('rich')
  })

  it('opens embeds, images, styles and custom blocks as HTML so nothing is lost', () => {
    for (const html of [
      '<p>Text</p><iframe src="https://www.youtube.com/embed/x"></iframe>',
      '<p><img src="https://8hxvw8tw.media.zestyio.com/a.jpg"></p>',
      '<p style="text-align:center">Centered</p>',
      '<div class="callout"><p>Box</p></div>',
      '<p><span class="x">Styled</span></p>',
      '<style>.x{}</style><p>Text</p>',
    ])
      expect(bodyModeFor(html)).toBe('html')
  })

  it('refuses scripts, handlers and script addresses in HTML, but keeps https embeds', () => {
    expect(unsafeHtml('<p>Hi</p><iframe src="https://www.youtube.com/embed/x" allowfullscreen></iframe>')).toBeNull()
    expect(unsafeHtml('<div style="color:red"><img src="https://x.test/a.png" alt=""></div>')).toBeNull()
    for (const html of [
      '<script>alert(1)</script>',
      '<img src=x onerror="alert(1)">',
      '<img/onerror="alert(1)" src=x>',
      '<a href="javascript:alert(1)">x</a>',
      '<a href="javascript&#x3a;alert(1)">x</a>',
      '<a href="&#106;avascript:alert(1)">x</a>',
      '<iframe src="http://insecure.test"></iframe>',
      '<iframe src="data:text/html,<script>x</script>"></iframe>',
      '<object data="x"></object>',
    ])
      expect(unsafeHtml(html)).not.toBeNull()
  })

  it('suggests a short plain-text meta description from the body', () => {
    expect(suggestedDescription('<p>Short &amp; sweet.</p>')).toBe('Short & sweet.')
    expect(suggestedDescription(`<p>${'word '.repeat(60)}</p>`).length).toBeLessThanOrEqual(160)
  })
})

describe('the address', () => {
  it('builds the /stories/ address from the title and avoids ones in use', () => {
    expect(storySlug('Give What You Can — This Giving Tuesday!')).toBe('give-what-you-can-this-giving-tuesday')
    expect(storySlug('Café & Pantry')).toBe('cafe-and-pantry')
    expect(uniqueSlug('donut-day', new Set(['donut-day', 'donut-day-2']))).toBe('donut-day-3')
  })
})
