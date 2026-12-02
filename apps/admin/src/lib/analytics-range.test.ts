import { describe, expect, it } from 'vitest'
import { rangeFrom, rangeLabel } from './analytics-range.ts'

describe('the analytics date range', () => {
  it('defaults to the 28 days ending yesterday, compared with the 28 before', () => {
    expect(rangeFrom({}, '2026-12-02')).toEqual({
      preset: '28d',
      from: '2026-11-04',
      to: '2026-12-01',
      days: 28,
      previous: { from: '2026-10-07', to: '2026-11-03' },
    })
    expect(rangeFrom({ range: '7d' }, '2026-12-02')).toMatchObject({ from: '2026-11-25', to: '2026-12-01', days: 7 })
  })

  it('takes typed dates, and ignores impossible or reversed ones', () => {
    expect(rangeFrom({ from: '2026-01-01', to: '2026-01-31' }, '2026-12-02')).toMatchObject({
      preset: 'custom',
      days: 31,
      previous: { from: '2025-12-01', to: '2025-12-31' },
    })
    for (const params of [
      { from: '2026-02-30', to: '2026-03-01' },
      { from: '2026-03-01', to: '2026-02-01' },
      { from: '2026-11-01', to: '2026-12-09' },
      { from: '2010-01-01', to: '2010-02-01' },
      { from: ['2026-01-01'], to: '2026-01-02' },
    ])
      expect(rangeFrom(params, '2026-12-02').preset).toBe('28d')
  })

  it('labels the range for people', () => {
    expect(rangeLabel('2026-11-04', '2026-12-01')).toBe('Nov 4 – Dec 1, 2026')
    expect(rangeLabel('2025-12-20', '2026-01-02')).toBe('Dec 20, 2025 – Jan 2, 2026')
  })
})
