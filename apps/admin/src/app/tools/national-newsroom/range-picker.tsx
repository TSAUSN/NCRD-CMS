'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button, SegmentedControl } from '../../../components/ui/index.ts'
import { EARLIEST_DATE, RANGE_PRESETS, type DateRange } from '../../../lib/analytics-range.ts'
import styles from './analytics.module.css'

/** Presets or typed dates. The range lives in the address, so it can be bookmarked and shared. */
export function RangePicker({ range, today }: { range: DateRange; today: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [custom, setCustom] = useState(range.preset === 'custom')
  const [from, setFrom] = useState(range.from)
  const [to, setTo] = useState(range.to)
  const go = (query: string) =>
    startTransition(() => router.push(`/tools/national-newsroom?${query}`, { scroll: false }))
  const valid = Boolean(from && to && from <= to)

  return (
    <div className={styles.picker} aria-busy={pending || undefined}>
      <SegmentedControl
        label="Date range"
        size="s"
        value={custom ? 'custom' : range.preset}
        options={[
          ...RANGE_PRESETS.map(preset => ({ value: preset.id, label: preset.label })),
          { value: 'custom', label: 'Custom' },
        ]}
        onChange={value => {
          if (value === 'custom') return setCustom(true)
          setCustom(false)
          go(`range=${value}`)
        }}
      />
      {custom && (
        <form
          className={styles.customRange}
          onSubmit={event => {
            event.preventDefault()
            if (valid) go(`from=${from}&to=${to}`)
          }}
        >
          <label className={styles.dateLabel}>
            From
            <input
              type="date"
              value={from}
              min={EARLIEST_DATE}
              max={to || today}
              onChange={e => setFrom(e.target.value)}
            />
          </label>
          <label className={styles.dateLabel}>
            To
            <input
              type="date"
              value={to}
              min={from || EARLIEST_DATE}
              max={today}
              onChange={e => setTo(e.target.value)}
            />
          </label>
          <Button type="submit" size="s" variant="secondary" disabled={!valid} loading={pending}>
            Apply
          </Button>
        </form>
      )}
    </div>
  )
}
