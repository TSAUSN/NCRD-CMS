import { describe, expect, it } from 'vitest'
import { isColumn, isRow, keptClasses, keptStyle, tidyStoryHtml, youtubeId } from './story-body-markup.ts'

describe('pasted Office markup', () => {
  it('drops Word, Outlook and Gmail classes and keeps the site’s own', () => {
    expect(keptClasses('NormalTextRun SCXW267321829 BCX0')).toBeNull()
    expect(keptClasses('MsoNormal x_MsoNormal x_gmail-Apple-converted-space')).toBeNull()
    expect(keptClasses('h3 fw-bold mt-4 SCXW1')).toBe('h3 fw-bold mt-4')
    expect(keptClasses('img-fluid rounded')).toBe('img-fluid rounded')
  })

  it('drops mso- declarations and keeps real styles', () => {
    expect(keptStyle('mso-ascii-font-family: Aptos; mso-list: Ignore;')).toBeNull()
    expect(keptStyle("font-family: 'Arial',sans-serif; mso-fareast-font-family: Arial; color: black")).toBe(
      "font-family: 'Arial',sans-serif; color: black",
    )
    expect(keptStyle('text-align: center;')).toBe('text-align: center')
  })
})

describe('Bootstrap and YouTube', () => {
  it('reads the video from every YouTube address form', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=gavg43OQ5wo&t=10s',
      'https://youtu.be/gavg43OQ5wo?si=abc',
      'https://www.youtube.com/embed/gavg43OQ5wo?si=v7lk',
      'https://youtube.com/shorts/gavg43OQ5wo',
      'https://m.youtube.com/watch?v=gavg43OQ5wo',
      'https://www.youtube-nocookie.com/embed/gavg43OQ5wo',
    ])
      expect(youtubeId(url)).toBe('gavg43OQ5wo')
    for (const url of [
      'https://vimeo.com/123',
      'javascript:alert(1)',
      'https://youtube.com/watch?v=short',
      'not a url',
    ])
      expect(youtubeId(url)).toBeNull()
  })

  it('recognises rows and columns', () => {
    expect(isRow('row g-3')).toBe(true)
    expect(isRow('rowdy')).toBe(false)
    for (const name of ['col', 'col-6', 'col-md-4', 'col-lg-12 mx-auto', 'col-sm-auto'])
      expect(isColumn(name)).toBe(true)
    expect(isColumn('collapse')).toBe(false)
  })

  it('writes list items without a paragraph inside, as the site’s bodies do', () => {
    expect(tidyStoryHtml('<ul><li><p>One</p></li><li class="x"><p>Two <strong>b</strong></p></li></ul>')).toBe(
      '<ul><li>One</li><li class="x">Two <strong>b</strong></li></ul>',
    )
    expect(tidyStoryHtml('<li><p>One</p><p>Two</p></li>')).toBe('<li><p>One</p><p>Two</p></li>')
  })
})
