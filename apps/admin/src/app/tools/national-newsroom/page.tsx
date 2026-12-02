import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { AppShell } from '../../../components/app-shell.tsx'
import { navigationFor } from '../../../components/nav.ts'
import { PageHeader } from '../../../components/shell.tsx'
import { EmptyState } from '../../../components/ui/index.ts'
import { currentSession } from '../../../lib/session.ts'
import { newsroomUser } from '../../../lib/national-newsroom-access.ts'
import { listNationalStories } from '../../../lib/zesty-stories.ts'
import { zestyConfig, ZestyError } from '../../../lib/zesty-disasters.ts'
import { rangeFrom } from '../../../lib/analytics-range.ts'
import { StoryList } from './story-list.tsx'
import { AnalyticsLoading, AnalyticsSection } from './analytics-section.tsx'
import styles from './newsroom.module.css'

export const dynamic = 'force-dynamic'

export default async function NationalNewsroom({
  searchParams,
}: {
  searchParams: Promise<{ refresh?: string; range?: string; from?: string; to?: string }>
}) {
  const [session, person, params] = await Promise.all([currentSession(), newsroomUser(), searchParams])
  if (!session || !person) notFound()
  const settings = zestyConfig()
  let content
  if (!settings.ok) {
    content = (
      <EmptyState title="Connect Zesty first">
        <p>An administrator needs to set these server settings before stories can be loaded:</p>
        <ul>
          {settings.missing.map(name => (
            <li key={name}>
              <code>{name}</code>
            </li>
          ))}
        </ul>
      </EmptyState>
    )
  } else {
    try {
      const { stories, loadedAt } = await listNationalStories(settings.config, { fresh: params.refresh === '1' })
      // GA4 reports days in the property's US time zone; Eastern is the national office's.
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
      const range = rangeFrom(params, today)
      content = (
        <div className={styles.stack}>
          <Suspense key={`${range.from}|${range.to}`} fallback={<AnalyticsLoading />}>
            <AnalyticsSection stories={stories} range={range} today={today} />
          </Suspense>
          <StoryList stories={stories} loadedAt={new Date(loadedAt).toISOString()} />
        </div>
      )
    } catch (error) {
      if (!(error instanceof ZestyError)) throw error
      content = (
        <EmptyState title="Couldn’t load the stories from Zesty">
          <p>{error.message}</p>
        </EmptyState>
      )
    }
  }
  return (
    <AppShell
      email={session.email}
      role={person.isSuperAdmin ? 'Super admin' : 'National Newsroom Editor'}
      groups={navigationFor(undefined, session.principal)}
    >
      <main id="main" className="wrap">
        <PageHeader
          title="National Newsroom"
          crumbs={[{ label: 'Home', href: '/' }, { label: 'National Newsroom' }]}
          lede="The stories marked Display on National on salvationarmyusa.org. Saving stores a draft in Zesty; Publish makes it live."
        />
        {content}
      </main>
    </AppShell>
  )
}
