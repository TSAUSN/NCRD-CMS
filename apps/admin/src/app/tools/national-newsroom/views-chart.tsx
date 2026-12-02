'use client'
import { useState } from 'react'
import { Disclosure } from '../../../components/ui/index.ts'
import selectionControlsStyles from '../../../components/workspace-styles/selection-controls.module.css'
import styles from './analytics.module.css'

type Point = { date: string; views: number }

const formatDate = (date: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })

const YEAR: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }

/** Long ranges are shown by week so each bar stays readable. */
export function bucketDays(daily: readonly Point[]): { label: string; views: number; from: string }[] {
  const size = daily.length > 92 ? 7 : 1
  const buckets: { label: string; views: number; from: string }[] = []
  for (let start = 0; start < daily.length; start += size) {
    const slice = daily.slice(start, start + size)
    buckets.push({
      from: slice[0]!.date,
      label:
        size === 1
          ? formatDate(slice[0]!.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
          : `Week of ${formatDate(slice[0]!.date, { month: 'short', day: 'numeric', year: 'numeric' })}`,
      views: slice.reduce((sum, point) => sum + point.views, 0),
    })
  }
  return buckets
}

const niceMax = (value: number) => {
  if (value <= 0) return 1
  const step = 10 ** Math.floor(Math.log10(value))
  return Math.ceil(value / step) * step
}

export function ViewsChart({ daily }: { daily: Point[] }) {
  const [active, setActive] = useState<number | null>(null)
  const buckets = bucketDays(daily)
  const weekly = buckets.length < daily.length
  const max = niceMax(Math.max(...buckets.map(bucket => bucket.views)))
  const total = buckets.reduce((sum, bucket) => sum + bucket.views, 0)
  const shown = active === null ? null : buckets[active]
  const slot = 100 / buckets.length

  return (
    <figure className={styles.chart}>
      <figcaption className={styles.chartTitle}>
        Story views {weekly ? 'per week' : 'per day'}
        <span className={styles.readout} aria-live="polite">
          {shown ? `${shown.label}: ${shown.views.toLocaleString('en-US')} views` : ''}
        </span>
      </figcaption>
      <div className={styles.plot}>
        <div className={styles.yAxis} aria-hidden="true">
          <span>{max.toLocaleString('en-US')}</span>
          <span>{(max / 2).toLocaleString('en-US')}</span>
          <span>0</span>
        </div>
        <div className={styles.bars} onMouseLeave={() => setActive(null)}>
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`${total.toLocaleString('en-US')} story views ${weekly ? 'by week' : 'by day'}, from ${formatDate(daily[0]!.date, YEAR)} to ${formatDate(daily.at(-1)!.date, YEAR)}. The table below lists each value.`}
          >
            <line className={styles.grid} x1="0" x2="100" y1="50" y2="50" vectorEffect="non-scaling-stroke" />
            {buckets.map((bucket, index) => {
              const height = (bucket.views / max) * 100
              return (
                <g key={bucket.from}>
                  <rect
                    className={styles.bar}
                    data-active={active === index || undefined}
                    x={index * slot + slot * 0.12}
                    width={slot * 0.76}
                    y={100 - height}
                    height={height}
                  />
                  <rect
                    className={styles.hit}
                    x={index * slot}
                    width={slot}
                    y="0"
                    height="100"
                    onMouseEnter={() => setActive(index)}
                  />
                </g>
              )
            })}
          </svg>
          {shown && active !== null && (
            <div
              className={styles.tooltip}
              style={{ left: `${Math.min(85, Math.max(15, (active + 0.5) * slot))}%` }}
              aria-hidden="true"
            >
              <span className={styles.tooltipValue}>
                <strong>{shown.views.toLocaleString('en-US')}</strong> views
              </span>
              <span>{shown.label}</span>
            </div>
          )}
          <input
            className={selectionControlsStyles.visuallyHidden}
            type="range"
            min={0}
            max={buckets.length - 1}
            value={active ?? buckets.length - 1}
            aria-label={`Choose a ${weekly ? 'week' : 'day'} to read its views`}
            onChange={event => setActive(Number(event.target.value))}
            onFocus={() => setActive(buckets.length - 1)}
            onBlur={() => setActive(null)}
          />
        </div>
      </div>
      <div className={styles.xAxis} aria-hidden="true">
        <span>{formatDate(daily[0]!.date)}</span>
        <span>{formatDate(daily.at(-1)!.date)}</span>
      </div>
      <Disclosure title="Show as a table">
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{weekly ? 'Week' : 'Day'}</th>
                <th scope="col" className={styles.number}>
                  Views
                </th>
              </tr>
            </thead>
            <tbody>
              {buckets.map(bucket => (
                <tr key={bucket.from}>
                  <td>{bucket.label}</td>
                  <td className={styles.number}>{bucket.views.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
    </figure>
  )
}
