import { describe, expect, it } from 'vitest'
import {
  blankSlide,
  contentFromHtml,
  contentToHtml,
  MAX_SLIDE_IMAGE_BYTES,
  slideImageName,
  sniffSlideImage,
  validateSlide,
} from './hero-slides.ts'

const valid = {
  ...blankSlide(),
  title: 'Sample slide (sample)',
  image: '3-1664456d-rssqmd',
  primaryName: 'Give Monthly',
  primaryLink: 'https://give.example.test/monthly',
}

describe('slide rules', () => {
  it('accepts a slide with a title, an uploaded image and a complete button', () => {
    expect(validateSlide(valid)).toEqual([])
  })

  it('requires a title and an image', () => {
    expect(validateSlide(blankSlide()).map(problem => problem.field)).toEqual(['title', 'image'])
  })

  it('requires each button to have both a name and an https link', () => {
    const fields = validateSlide({
      ...valid,
      primaryLink: 'http://give.example.test',
      secondaryName: 'Learn more',
    }).map(problem => problem.field)
    expect(fields).toEqual(['primaryLink', 'secondaryLink'])
    expect(validateSlide({ ...valid, primaryLink: 'javascript:alert(1)' })[0]?.field).toBe('primaryLink')
    expect(validateSlide({ ...valid, primaryName: '' })[0]?.field).toBe('primaryName')
  })

  it('caps uploads at 1 MB as people see it in their file browser', () => {
    expect(MAX_SLIDE_IMAGE_BYTES).toBe(1_000_000)
  })
})

describe('content', () => {
  it('turns typed text into escaped paragraphs, never markup', () => {
    expect(contentToHtml('First <b>line</b>\nsame paragraph\n\nSecond & last')).toBe(
      '<p>First &lt;b&gt;line&lt;/b&gt;<br>same paragraph</p>\n<p>Second &amp; last</p>',
    )
    expect(contentToHtml('   ')).toBe('')
  })

  it('reads plain paragraphs back as text, including the spans Zesty adds', () => {
    expect(contentFromHtml('<p><span>Give $25 a month &rsquo;til&nbsp;then.</span></p>')).toBe(
      'Give $25 a month ’til then.',
    )
    expect(contentFromHtml(contentToHtml('One\n\nTwo & three'))).toBe('One\n\nTwo & three')
  })

  it('leaves formatted content alone instead of flattening it', () => {
    expect(contentFromHtml('<p>Text</p><div class="logo"><img src="https://x.test/a.png"></div>')).toBeNull()
    expect(contentFromHtml('<p><a href="https://x.test">Link</a></p>')).toBeNull()
    expect(contentFromHtml('<p>Unknown &weird; entity</p>')).toBeNull()
  })
})

describe('image uploads', () => {
  it('recognizes JPEG, PNG and WebP by their bytes and nothing else', () => {
    expect(sniffSlideImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniffSlideImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png')
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    expect(sniffSlideImage(webp)).toBe('image/webp')
    expect(sniffSlideImage(new TextEncoder().encode('<svg onload="x">'))).toBeNull()
  })

  it('gives the file a safe name with the type it really is', () => {
    expect(slideImageName('Hero Banner (final) v2.PNG', 'image/jpeg')).toBe('Hero-Banner-final-v2.jpg')
    expect(slideImageName('../../', 'image/webp')).toBe('hero-slide.webp')
  })
})
