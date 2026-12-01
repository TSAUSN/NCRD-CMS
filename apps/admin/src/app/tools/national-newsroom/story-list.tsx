'use client'
import { useMemo, useState } from 'react'
import { ButtonLink, Card, CardContent, SearchField, TextLink } from '../../../components/ui/index.ts'
import { IconPlus } from '../../../components/icons.tsx'
import type { StorySummary } from '../../../lib/zesty-stories.ts'
import styles from './newsroom.module.css'

export function StoryList({ stories, loadedAt }: { stories: StorySummary[]; loadedAt: string }) {
  const [query, setQuery] = useState('')
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return words.length
      ? stories.filter(story => {
          const text = `${story.title} ${story.author} ${story.storyDate}`.toLowerCase()
          return words.every(word => text.includes(word))
        })
      : stories
  }, [stories, query])
  return (
    <div className={styles.stack}>
      <Card density="compact">
        <CardContent>
          <div className={styles.toolbar}>
            <div className={styles.status}>
              <strong>{stories.length} national stories</strong>
              <span>
                List read from Zesty at {loadedAt.slice(11, 16)} UTC. <TextLink href="?refresh=1">Refresh</TextLink>
              </span>
            </div>
            <div className={styles.toolbarActions}>
              <SearchField
                id="newsroom-search"
                label="Search stories"
                placeholder="Title, author or date"
                value={query}
                onChange={event => setQuery(event.target.value)}
              />
              <ButtonLink href="/tools/national-newsroom/new">
                <IconPlus size={16} /> New story
              </ButtonLink>
            </div>
          </div>
        </CardContent>
      </Card>
      {shown.length === 0 ? (
        <p className={styles.meta}>No national story matches “{query}”.</p>
      ) : (
        <ol className={styles.list} aria-label="National stories">
          {shown.map(story => (
            <li key={story.zuid} className={styles.row}>
              <div className={styles.rowText}>
                <TextLink href={`/tools/national-newsroom/${story.zuid}`} className={styles.rowTitle}>
                  {story.title || 'Untitled story'}
                </TextLink>
                <span className={styles.meta}>
                  {[story.storyDate, story.author, story.path].filter(Boolean).join(' · ')}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
