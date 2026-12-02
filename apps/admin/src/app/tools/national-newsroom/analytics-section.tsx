import { Card, CardContent, Note, TextLink } from '../../../components/ui/index.ts'
import { IconArrowDown, IconArrowUp } from '../../../components/icons.tsx'
import { rangeLabel, type DateRange } from '../../../lib/analytics-range.ts'
import { AnalyticsError, ga4Config, storyAnalytics, type Totals } from '../../../lib/ga4-stories.ts'
import type { StorySummary } from '../../../lib/zesty-stories.ts'
import { RangePicker } from './range-picker.tsx'
import { ViewsChart } from './views-chart.tsx'
import styles from './analytics.module.css'

const count = (value: number) => Math.round(value).toLocaleString('en-US')
const duration = (seconds: number) => {
  const whole = Math.round(seconds)
  return whole < 60 ? `${whole}s` : `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`
}
const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`

/** Change from the previous period: percent for counts, percentage points for a rate. */
function Change({ now, before, days, rate }: { now: number; before: number; days: number; rate: boolean }) {
  if (!before) return <span className={styles.change}>No data for the {days} days before</span>
  const change = rate ? (now - before) * 100 : ((now - before) / before) * 100
  const rounded = Math.abs(change) < 0.05 ? 0 : change
  const Icon = rounded > 0 ? IconArrowUp : IconArrowDown
  return (
    <span className={styles.change}>
      {rounded !== 0 && <Icon size={14} />}
      {rounded > 0 ? '+' : ''}
      {rounded.toFixed(1)}
      {rate ? ' pts' : '%'} vs the {days} days before
    </span>
  )
}

const pathKey = (path: string) => `${path.toLowerCase().replace(/\/+$/, '')}/`

const KPIS: { key: keyof Totals; label: string; format: (value: number) => string; help: string }[] = [
  { key: 'views', label: 'Views', format: count, help: 'Times a national story page was viewed.' },
  { key: 'users', label: 'Visitors', format: count, help: 'People who viewed at least one national story.' },
  {
    key: 'avgEngagementSeconds',
    label: 'Avg. engagement time',
    format: duration,
    help: 'Time the story was on screen and in focus, per visitor.',
  },
  {
    key: 'engagementRate',
    label: 'Engagement rate',
    format: percent,
    help: 'Visits that lasted 10 seconds or more, viewed 2+ pages, or converted.',
  },
]

/** The bit of the page that waits on GA4, so the story list can show first. */
export async function AnalyticsSection({
  stories,
  range,
  today,
}: {
  stories: StorySummary[]
  range: DateRange
  today: string
}) {
  const settings = ga4Config()
  const header = (
    <div className={styles.header}>
      <div>
        <h2 className={styles.heading}>Story performance</h2>
        <p className={styles.meta}>
          {rangeLabel(range.from, range.to)} · Google Analytics 4, national story pages only
        </p>
      </div>
      {settings.ok && <RangePicker range={range} today={today} />}
    </div>
  )
  if (!settings.ok)
    return (
      <AnalyticsCard>
        {header}
        <Note tone="info">
          Analytics isn’t connected yet. An administrator sets <code>GA4_PROPERTY_ID</code> on the admin service and
          gives its service account Viewer access in GA4.
        </Note>
      </AnalyticsCard>
    )

  const paths = stories.map(story => story.path).filter((path): path is string => Boolean(path))
  let analytics
  try {
    analytics = await storyAnalytics(settings.config, paths, range)
  } catch (error) {
    if (!(error instanceof AnalyticsError)) throw error
    return (
      <AnalyticsCard>
        {header}
        <Note tone="warning">Couldn’t load Google Analytics: {error.message}</Note>
      </AnalyticsCard>
    )
  }

  const byPath = new Map(stories.filter(story => story.path).map(story => [pathKey(story.path!), story]))
  const top = analytics.stories
    .map(stat => ({ ...stat, story: byPath.get(stat.path) }))
    .filter(row => row.story)
    .slice(0, 10)

  return (
    <AnalyticsCard>
      {header}
      <dl className={styles.kpis}>
        {KPIS.map(kpi => (
          <div key={kpi.key} className={styles.kpi}>
            <dt title={kpi.help}>{kpi.label}</dt>
            <dd>
              <span className={styles.value}>{kpi.format(analytics.totals[kpi.key])}</span>
              <Change
                now={analytics.totals[kpi.key]}
                before={analytics.previous[kpi.key]}
                days={range.days}
                rate={kpi.key === 'engagementRate'}
              />
            </dd>
          </div>
        ))}
      </dl>
      <ViewsChart daily={analytics.daily} />
      <section aria-labelledby="top-stories">
        <h3 id="top-stories" className={styles.subheading}>
          Most viewed stories
        </h3>
        {top.length === 0 ? (
          <p className={styles.meta}>
            No national story was viewed in this range. If that seems wrong, check that GA4_PROPERTY_ID is the
            salvationarmyusa.org property.
          </p>
        ) : (
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Story</th>
                  <th scope="col" className={styles.number}>
                    Views
                  </th>
                  <th scope="col" className={styles.number}>
                    Visitors
                  </th>
                  <th scope="col" className={styles.number}>
                    Avg. engagement
                  </th>
                </tr>
              </thead>
              <tbody>
                {top.map(row => (
                  <tr key={row.path}>
                    <td>
                      <TextLink href={`/tools/national-newsroom/${row.story!.zuid}`}>
                        {row.story!.title || row.path}
                      </TextLink>
                    </td>
                    <td className={styles.number}>{count(row.views)}</td>
                    <td className={styles.number}>{count(row.users)}</td>
                    <td className={styles.number}>{duration(row.avgEngagementSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className={styles.meta}>
        Figures refresh every 15 minutes; GA4 can take a day to finish counting recent visits.
      </p>
    </AnalyticsCard>
  )
}

export function AnalyticsCard({ children }: { children: React.ReactNode }) {
  return (
    <Card density="compact">
      <CardContent>
        <div className={styles.section}>{children}</div>
      </CardContent>
    </Card>
  )
}

export function AnalyticsLoading() {
  return (
    <AnalyticsCard>
      <h2 className={styles.heading}>Story performance</h2>
      <p className={styles.meta} role="status">
        Loading Google Analytics…
      </p>
    </AnalyticsCard>
  )
}
