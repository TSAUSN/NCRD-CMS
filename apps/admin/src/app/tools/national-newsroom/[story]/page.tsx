import { notFound } from 'next/navigation'
import { AppShell } from '../../../../components/app-shell.tsx'
import { navigationFor } from '../../../../components/nav.ts'
import { PageHeader } from '../../../../components/shell.tsx'
import { EmptyState } from '../../../../components/ui/index.ts'
import { currentSession } from '../../../../lib/session.ts'
import { newsroomUser } from '../../../../lib/national-newsroom-access.ts'
import { blankStory } from '../../../../lib/national-stories.ts'
import { readStory, type StoryRecord } from '../../../../lib/zesty-stories.ts'
import { imageUrl, preprodUrl } from '../../../../lib/zesty-hero-slides.ts'
import { zestyConfig, ZestyError } from '../../../../lib/zesty-disasters.ts'
import { StoryEditor } from './story-editor.tsx'

export const dynamic = 'force-dynamic'

const LIVE_SITE = 'https://www.salvationarmyusa.org'

/** The preprod address of a story, keeping the preview password from ZESTY_PREPROD_URL. */
function preprodFor(path: string | null): string {
  const url = new URL(preprodUrl())
  url.hash = ''
  if (path) url.pathname = path
  return url.toString()
}

export default async function NationalStory({ params }: { params: Promise<{ story: string }> }) {
  const [session, person, { story }] = await Promise.all([currentSession(), newsroomUser(), params])
  if (!session || !person) notFound()
  const isNew = story === 'new'
  if (!isNew && !/^7-[a-z0-9]+-[a-z0-9]+$/.test(story)) notFound()
  const settings = zestyConfig()
  let content
  let title = 'New story'
  if (!settings.ok) {
    content = (
      <EmptyState title="Connect Zesty first">
        <p>An administrator needs to set ZESTY_INSTANCE_ZUID and ZESTY_API_TOKEN before stories can be edited.</p>
      </EmptyState>
    )
  } else {
    try {
      const record: StoryRecord | null = isNew ? null : await readStory(settings.config, story)
      const image = record?.fields.image
      const url = image ? await imageUrl(settings.config, image).catch(() => null) : null
      if (record) title = record.fields.title || 'Untitled story'
      content = (
        <StoryEditor
          key={record ? `${record.zuid}-${record.version}` : 'new'}
          record={record}
          blank={blankStory(new Date().toISOString().slice(0, 10))}
          imageUrl={url}
          liveUrl={record?.path && record.liveVersion !== null ? LIVE_SITE + record.path : null}
          preprodUrl={preprodFor(record?.path ?? null)}
        />
      )
    } catch (error) {
      if (!(error instanceof ZestyError)) throw error
      content = (
        <EmptyState title="Couldn’t open this story">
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
          title={title}
          crumbs={[
            { label: 'Home', href: '/' },
            { label: 'National Newsroom', href: '/tools/national-newsroom' },
            { label: title },
          ]}
        />
        {content}
      </main>
    </AppShell>
  )
}
