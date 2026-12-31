import { useState } from 'react'
import { day, Modal, type Row } from './ui'

export const dimensions = [
  'channel',
  'without',
  'domain',
  'source',
  'medium',
  'campaign',
  'content',
  'term',
  'group',
  'landing',
  'page',
  'route',
  'exit',
  'device',
  'browser',
  'os',
  'language',
  'country',
  'region',
  'city',
  'release',
  'goal',
  'action',
  'return',
  'original',
  'major',
]
const valid = (s: string, today: string) =>
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  s >= '1900-01-01' &&
  s <= today &&
  Number.isFinite(Date.parse(s)) &&
  day(s) === s
const interval = (a: string, b: string, today: string) =>
  valid(a, today) && valid(b, today) && a <= b && Date.parse(b) - Date.parse(a) <= 730 * 86400000
export function selection(hash: string, today: string) {
  const params = new URLSearchParams(hash.slice(1))
  const start = params.get('start') || '',
    end = params.get('end') || ''
  const range: Row = interval(start, end, today) ? { start, end } : { start: day(today, -6), end: today }
  const compare = params.get('compare')
  if (compare === 'none' || compare === 'year') range.compare = compare
  if (compare === 'custom') {
    const a = params.get('compareStart') || '',
      b = params.get('compareEnd') || ''
    if (interval(a, b, today)) Object.assign(range, { compare, compareStart: a, compareEnd: b })
  }
  const filters: Row = {}
  const custom = [...params.keys()].filter((k) => /^(custom|browser):[a-z][a-z0-9_]{0,31}$/.test(k))
  for (const dim of [...dimensions, 'slow', 'next', ...custom]) {
    const value = params.get(dim)
    if (value && value.length <= 300 && Object.keys(filters).length < 19) filters[dim] = value
  }
  return { range, filters }
}
// Fragments stay out of reverse-proxy request logs.
export function reportHash(range: Row, filters: Row, today: string) {
  const params = new URLSearchParams()
  if (range.start !== day(today, -6) || range.end !== today || range.compare || Object.keys(filters).length) {
    params.set('start', range.start)
    params.set('end', range.end)
  }
  for (const key of ['compare', 'compareStart', 'compareEnd']) if (range[key]) params.set(key, range[key])
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  return params.size ? '#' + params : ''
}
export function Period({
  range,
  today,
  zone,
  apply,
  close,
  comparison,
}: {
  range: Row
  today: string
  zone: string
  apply: (r: Row) => void
  close: () => void
  comparison: boolean
}) {
  const [start, from] = useState<string>(range.start)
  const [end, to] = useState<string>(range.end)
  const [compare, choose] = useState<string>(range.compare || 'previous')
  const [compareStart, fromPrior] = useState<string>(
    range.compareStart || day(start, -1 - (Date.parse(end) - Date.parse(start)) / 86400000),
  )
  const [compareEnd, toPrior] = useState<string>(range.compareEnd || day(start, -1))
  const mon = day(today, -((new Date(today).getUTCDay() + 6) % 7))
  const month = today.slice(0, 8) + '01',
    last = day(month, -1)
  const presets: [string, string, string][] = [
    ['Today', today, today],
    ['Yesterday', day(today, -1), day(today, -1)],
    ['This week', mon, today],
    ['Last week', day(mon, -7), day(mon, -1)],
    ['This month', month, today],
    ['Last month', last.slice(0, 8) + '01', last],
    ['7 complete days', day(today, -7), day(today, -1)],
    ...[7, 14, 30, 60, 90].map((n): [string, string, string] => [n + ' days', day(today, 1 - n), today]),
  ]
  const ok =
    interval(start, end, today) && (compare !== 'custom' || interval(compareStart, compareEnd, today))
  return (
    <Modal title="Reporting period" close={close}>
      <div className="tools">
        {presets.map(([name, a, b]) => (
          <button
            key={name}
            className={a === start && b === end ? 'filter' : ''}
            onClick={() => {
              from(a)
              to(b)
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (ok)
            apply({
              start,
              end,
              ...(compare === 'previous' ? {} : { compare }),
              ...(compare === 'custom' ? { compareStart, compareEnd } : {}),
            })
        }}
      >
        <div className="fields">
          <label>
            Start
            <input type="date" value={start} max={today} required onChange={(e) => from(e.target.value)} />
          </label>
          <label>
            End
            <input type="date" value={end} max={today} required onChange={(e) => to(e.target.value)} />
          </label>
        </div>
        {comparison && (
          <>
            <label>
              Compare with
              <select value={compare} onChange={(e) => choose(e.target.value)}>
                <option value="previous">Previous period</option>
                <option value="year">Previous year</option>
                <option value="custom">Custom dates</option>
                <option value="none">No comparison</option>
              </select>
            </label>
            {compare === 'custom' && (
              <div className="fields">
                <label>
                  Comparison start
                  <input
                    type="date"
                    value={compareStart}
                    max={today}
                    onChange={(e) => fromPrior(e.target.value)}
                  />
                </label>
                <label>
                  Comparison end
                  <input
                    type="date"
                    value={compareEnd}
                    max={today}
                    onChange={(e) => toPrior(e.target.value)}
                  />
                </label>
              </div>
            )}
          </>
        )}
        <p>
          {zone} · Weeks start on Monday.{' '}
          {comparison && compare !== 'none'
            ? 'Overview and Performance compare periods. Detailed data lasts 90 days. Older comparisons use archived page views where available.'
            : ''}
        </p>
        {!ok && <p className="error">Select valid dates up to 731 days apart.</p>}
        <button className="primary" disabled={!ok}>
          Apply dates
        </button>
      </form>
    </Modal>
  )
}
