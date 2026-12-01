import { notFound } from 'next/navigation'
import { AppShell } from '../../../components/app-shell.tsx'
import { navigationFor } from '../../../components/nav.ts'
import { PageHeader } from '../../../components/shell.tsx'
import { EmptyState } from '../../../components/ui/index.ts'
import { currentSession } from '../../../lib/session.ts'
import { theaterImagesUser } from '../../../lib/theater-images-access.ts'
import { listNationalSlides, preprodUrl } from '../../../lib/zesty-hero-slides.ts'
import { zestyConfig, ZestyError } from '../../../lib/zesty-disasters.ts'
import { SlideEditor } from './slide-editor.tsx'

export const dynamic = 'force-dynamic'

export default async function TheaterImages() {
  const [session, person] = await Promise.all([currentSession(), theaterImagesUser()])
  if (!session || !person) notFound()
  const settings = zestyConfig()
  const preprod = preprodUrl()
  let content
  if (!settings.ok) {
    content = (
      <EmptyState title="Connect Zesty first">
        <p>An administrator needs to set these server settings before slides can be loaded:</p>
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
      content = <SlideEditor slides={await listNationalSlides(settings.config)} preprodUrl={preprod} />
    } catch (error) {
      if (!(error instanceof ZestyError)) throw error
      content = (
        <EmptyState title="Couldn’t load the hero slides from Zesty">
          <p>{error.message}</p>
        </EmptyState>
      )
    }
  }
  return (
    <AppShell
      email={session.email}
      role={person.isSuperAdmin ? 'Super admin' : 'USN Theater Image Manager'}
      groups={navigationFor(undefined, session.principal)}
    >
      <main id="main" className="wrap">
        <PageHeader
          title="Theater Images"
          crumbs={[{ label: 'Home', href: '/' }, { label: 'Theater Images' }]}
          lede="Add national hero slides for salvationarmyusa.org. Saving stores a draft in Zesty that shows on preprod; it does not publish to the live site."
        />
        {content}
      </main>
    </AppShell>
  )
}
