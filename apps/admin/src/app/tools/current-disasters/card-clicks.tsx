'use client'
import { use, useId, type ReactNode } from 'react'
import { Card, CardContent, Note } from '../../../components/ui/index.ts'
import type { ClicksResult, Counts } from '../../../lib/cja-clicks.ts'
import styles from './card-clicks.module.css'

const count = (value: number) => Math.round(value).toLocaleString('en-US')
const money = (value: number) =>
  value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const day = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function PerformanceCard({ children, meta }: { children?: ReactNode; meta: ReactNode }) {
  const headingId = useId()
  return (
    <Card density="compact">
      <CardContent>
        <section className={styles.performance} aria-labelledby={headingId}>
          <div>
            <h2 id={headingId} className={styles.title}>
              Page performance
            </h2>
            <p className={styles.meta}>{meta}</p>
          </div>
          {children}
        </section>
      </CardContent>
    </Card>
  )
}

const KPIS: { key: 'visits' | 'clicks' | 'donations' | 'revenue'; label: string; help: string }[] = [
  { key: 'visits', label: 'Page visits', help: 'Visits that viewed the Current Disasters page.' },
  { key: 'clicks', label: 'Button clicks', help: 'Clicks on the cards’ Learn More and Donate buttons on this page.' },
  {
    key: 'donations',
    label: 'Donations',
    help: 'Successful Classy donations carrying this page’s source code (c_src).',
  },
  { key: 'revenue', label: 'Donation revenue', help: 'Amount donated with this page’s source code, including fees.' },
]

/** The page's headline figures from Adobe CJA: visits, button clicks, donations and revenue. */
export function ClicksSummary({ clicks }: { clicks: Promise<ClicksResult> }) {
  const result = use(clicks)
  if (result.state === 'off')
    return (
      <PerformanceCard meta="Adobe Customer Journey Analytics isn’t connected yet. An administrator sets its credential on the admin service." />
    )
  if (result.state === 'error')
    return (
      <PerformanceCard meta="Adobe Customer Journey Analytics">
        <Note tone="warning">Couldn’t load figures from Adobe: {result.message}</Note>
      </PerformanceCard>
    )
  const { pageVisits, totals, dataThrough } = result.data
  const figures: Record<(typeof KPIS)[number]['key'], Counts> = {
    visits: pageVisits,
    clicks: totals.clicks,
    donations: totals.donations,
    revenue: totals.revenue,
  }
  return (
    <PerformanceCard meta={`Adobe Customer Journey Analytics · last 30 days through ${day(dataThrough)} (US Eastern)`}>
      <dl className={styles.kpis}>
        {KPIS.map(kpi => {
          const format = kpi.key === 'revenue' ? money : count
          const values = figures[kpi.key]
          return (
            <div key={kpi.key} className={styles.kpi}>
              <dt title={kpi.help}>{kpi.label}</dt>
              <dd>
                <span className={styles.value}>{format(values.last30)}</span>
                <span className={styles.meta}>
                  7 days {format(values.last7)} · 90 days {format(values.last90)}
                </span>
              </dd>
            </div>
          )
        })}
      </dl>
      <p className={styles.meta}>
        Clicks count only on this page. Donations count Classy gifts made through this page’s source codes. A new or
        changed link or code starts at zero; earlier figures stay with the old one.
      </p>
    </PerformanceCard>
  )
}

export function ClicksLoading() {
  return (
    <PerformanceCard meta="Adobe Customer Journey Analytics">
      <p className={styles.meta} role="status">
        Loading figures from Adobe…
      </p>
    </PerformanceCard>
  )
}

type Row = { label: string; href: string | null; edited: boolean; shared: boolean }
type Line = { label: string; values: Counts; format: (value: number) => string; notes: string[] }

/** A card's clicks for its live Learn More and Donate links, and donations through its Donate link's codes. */
export function LinkClicks({ clicks, rows }: { clicks: Promise<ClicksResult>; rows: Row[] }) {
  const headingId = useId()
  const result = use(clicks)
  if (result.state !== 'ok' || !rows.some(row => row.href)) return null
  const zero: Counts = { last7: 0, last30: 0, last90: 0 }
  const donate = rows.find(row => row.label === 'Donate' && row.href)
  const giving = donate ? result.data.giving[donate.href!] : undefined
  const lines: Line[] = rows
    .filter(row => row.href)
    .map(row => ({
      label: `${row.label} clicks`,
      values: result.data.clicks[row.href!] ?? zero,
      format: count,
      notes: [
        row.shared ? 'combined with another card that uses the same link' : '',
        row.edited ? 'for the live link; your edit starts at zero once pushed' : '',
      ].filter(Boolean),
    }))
  if (giving)
    lines.push(
      {
        label: 'Donations',
        values: giving.donations,
        format: count,
        notes: giving.combined ? ['combined with another card that uses the same codes'] : [],
      },
      { label: 'Donation revenue', values: giving.revenue, format: money, notes: [] },
    )
  return (
    <section className={styles.clicks}>
      <h4 id={headingId} className={styles.heading}>
        Performance
      </h4>
      <div className={styles.tableFrame}>
        <table className={styles.table} aria-labelledby={headingId}>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col" className={styles.number}>
                7 days
              </th>
              <th scope="col" className={styles.number}>
                30 days
              </th>
              <th scope="col" className={styles.number}>
                90 days
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map(line => (
              <tr key={line.label}>
                <th scope="row">
                  {line.label}
                  {line.notes.length > 0 && <span className={styles.note}>{line.notes.join('; ')}</span>}
                </th>
                <td className={styles.number}>{line.format(line.values.last7)}</td>
                <td className={styles.number}>{line.format(line.values.last30)}</td>
                <td className={styles.number}>{line.format(line.values.last90)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {giving && <p className={styles.codes}>Donations are matched by the Donate link’s codes: {giving.codes}</p>}
    </section>
  )
}
