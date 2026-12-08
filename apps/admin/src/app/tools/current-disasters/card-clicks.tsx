'use client'
import { use, useId } from 'react'
import { Note } from '../../../components/ui/index.ts'
import type { ClicksResult, Counts } from '../../../lib/cja-clicks.ts'
import styles from './card-clicks.module.css'

const count = (value: number) => Math.round(value).toLocaleString('en-US')
const day = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** The page-level line: where the numbers come from, how fresh they are, and page visits. */
export function ClicksSummary({ clicks }: { clicks: Promise<ClicksResult> }) {
  const result = use(clicks)
  if (result.state === 'off')
    return (
      <p className={styles.meta}>
        Click counts aren’t connected yet. An administrator sets the Adobe Customer Journey Analytics credential on the
        admin service.
      </p>
    )
  if (result.state === 'error')
    return <Note tone="warning">Couldn’t load clicks from Adobe Customer Journey Analytics: {result.message}</Note>
  const { pageVisits, dataThrough } = result.data
  return (
    <p className={styles.meta}>
      Clicks from Adobe Customer Journey Analytics, counted on this page only, through {day(dataThrough)} (US Eastern).
      Page visits: {count(pageVisits.last7)} · {count(pageVisits.last30)} · {count(pageVisits.last90)} in the last 7 ·
      30 · 90 days. A new or changed link starts at zero; earlier clicks stay with the old link.
    </p>
  )
}

export function ClicksLoading() {
  return (
    <p className={styles.meta} role="status">
      Loading clicks from Adobe…
    </p>
  )
}

type Row = { label: string; href: string | null; edited: boolean; shared: boolean }

/** A card's clicks for its live Learn More and Donate links. */
export function LinkClicks({ clicks, rows }: { clicks: Promise<ClicksResult>; rows: Row[] }) {
  const headingId = useId()
  const result = use(clicks)
  if (result.state !== 'ok' || !rows.some(row => row.href)) return null
  const zero: Counts = { last7: 0, last30: 0, last90: 0 }
  return (
    <section className={styles.clicks}>
      <h4 id={headingId} className={styles.heading}>
        Clicks on this page
      </h4>
      <div className={styles.tableFrame}>
        <table className={styles.table} aria-labelledby={headingId}>
          <thead>
            <tr>
              <th scope="col">Button</th>
              <th scope="col" className={styles.number}>
                Last 7 days
              </th>
              <th scope="col" className={styles.number}>
                Last 30 days
              </th>
              <th scope="col" className={styles.number}>
                Last 90 days
              </th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter(row => row.href)
              .map(row => {
                const counts = result.data.clicks[row.href!] ?? zero
                const notes = [
                  row.shared ? 'combined with another card that uses the same link' : '',
                  row.edited ? 'for the live link; your edit starts at zero once pushed' : '',
                ].filter(Boolean)
                return (
                  <tr key={row.label}>
                    <th scope="row">
                      {row.label}
                      {notes.length > 0 && <span className={styles.note}>{notes.join('; ')}</span>}
                    </th>
                    <td className={styles.number}>{count(counts.last7)}</td>
                    <td className={styles.number}>{count(counts.last30)}</td>
                    <td className={styles.number}>{count(counts.last90)}</td>
                  </tr>
                )
              })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
