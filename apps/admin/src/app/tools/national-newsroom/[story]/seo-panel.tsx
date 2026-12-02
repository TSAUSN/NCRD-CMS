'use client'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Badge, Card, CardContent, Field } from '../../../../components/ui/index.ts'
import { IconAlert, IconCheck, IconInfo } from '../../../../components/icons.tsx'
import selectionControlsStyles from '../../../../components/workspace-styles/selection-controls.module.css'
import { analyzeStory, seoSummary, type SeoGroup, type SeoInput, type SeoStatus } from '../../../../lib/story-seo.ts'
import styles from './seo.module.css'

const GROUPS: { group: SeoGroup; title: string }[] = [
  { group: 'basics', title: 'Search basics' },
  { group: 'keyphrase', title: 'Focus keyphrase' },
  { group: 'readability', title: 'Readability' },
]
const ORDER: Record<SeoStatus, number> = { problem: 0, improve: 1, good: 2 }
const STATUS_TEXT: Record<SeoStatus, string> = { problem: 'Problem', improve: 'Could improve', good: 'Good' }
const ICONS = { problem: IconAlert, improve: IconInfo, good: IconCheck }

function storedKeyphrase(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

/** SEO and readability tips for the story being edited. Advice only; it never blocks a save. */
export function SeoPanel({
  storyKey,
  title,
  metaTitle,
  metaDescription,
  slug,
  addressLocked,
  hasImage,
  noImageLayout,
  body: liveBody,
}: Omit<SeoInput, 'keyphrase'> & { storyKey: string }) {
  const storageKey = `newsroom-keyphrase:${storyKey}`
  const [keyphrase, setKeyphrase] = useState('')
  useEffect(() => setKeyphrase(storedKeyphrase(storageKey)), [storageKey])
  const remember = (value: string) => {
    setKeyphrase(value)
    try {
      if (value.trim()) window.localStorage.setItem(storageKey, value)
      else window.localStorage.removeItem(storageKey)
    } catch {
      // Private windows may refuse storage; the tips still work for this visit.
    }
  }
  // The body can be long; let typing stay responsive while the tips catch up.
  const body = useDeferredValue(liveBody)
  const report = useMemo(
    () =>
      analyzeStory({
        title,
        metaTitle,
        metaDescription,
        slug,
        addressLocked,
        hasImage,
        noImageLayout,
        body,
        keyphrase,
      }),
    [title, metaTitle, metaDescription, slug, addressLocked, hasImage, noImageLayout, body, keyphrase],
  )
  const summary = seoSummary(report.checks)

  return (
    <Card density="compact">
      <CardContent>
        <div className={styles.panel}>
          <div className={styles.header}>
            <h2 className={styles.heading}>SEO tips</h2>
            <Badge tone={summary.problems ? 'error' : summary.label === 'Okay' ? 'pending' : 'live'}>
              {summary.label}
            </Badge>
          </div>
          <p className={styles.meta}>
            Suggestions only: they never stop a save or a publish. {report.words} words
            {report.readingEase !== null ? ` · reading ease ${report.readingEase}/100` : ''}.
          </p>
          <Field
            id="story-keyphrase"
            label="Focus keyphrase"
            help="What someone would type into Google to find this story, such as “disaster relief Texas”. Used only for these tips and remembered in this browser; not saved to Zesty."
          >
            <input value={keyphrase} maxLength={100} onChange={event => remember(event.target.value)} />
          </Field>

          <section aria-labelledby="seo-preview-heading" className={styles.previewBlock}>
            <h3 id="seo-preview-heading" className={styles.subheading}>
              Google preview
            </h3>
            <div className={styles.preview}>
              <span className={styles.previewUrl}>{report.preview.url}</span>
              <span className={styles.previewTitle}>{report.preview.title || 'Add a title'}</span>
              <span className={styles.previewDescription}>
                {report.preview.description || 'Add a meta description, or Google picks text from the page.'}
              </span>
            </div>
            {report.preview.descriptionFromBody && (
              <p className={styles.meta}>No meta description yet, so this shows the opening of the body.</p>
            )}
          </section>

          {GROUPS.map(({ group, title }) => {
            const checks = report.checks
              .filter(check => check.group === group)
              .sort((a, b) => ORDER[a.status] - ORDER[b.status])
            if (!checks.length) return null
            return (
              <section key={group} aria-labelledby={`seo-${group}`}>
                <h3 id={`seo-${group}`} className={styles.subheading}>
                  {title}
                </h3>
                <ul className={styles.checks}>
                  {checks.map(check => {
                    const Icon = ICONS[check.status]
                    return (
                      <li key={check.id} className={styles.check} data-status={check.status}>
                        <span className={styles.icon} aria-hidden="true">
                          <Icon size={16} />
                        </span>
                        <span>
                          <span className={selectionControlsStyles.visuallyHidden}>{STATUS_TEXT[check.status]}: </span>
                          {check.message}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
