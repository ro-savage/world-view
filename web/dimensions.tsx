import { useState } from 'react'
import { Panel, Table, Tabs, type Ctx, type Row, n, pct } from './ui'
import type { Policy } from './types'

type Definitions = NonNullable<Policy['dimensions']>

export function dimensionLabel(defs: Definitions | undefined, key: string) {
  const [scope, name] = key.split(':')
  const label = defs?.[name]?.label
  return label ? label + (scope === 'browser' ? ' (browser)' : '') : key
}

export function CustomDimensions({ ctx: c }: { ctx: Ctx }) {
  const defs: Definitions = c.settings.policy.dimensions || {}
  const [unit, choose] = useState(
    Object.keys(c.filters).some((k) => k.startsWith('custom:')) ? 'Sessions' : 'Browsers',
  )
  const sessions = unit === 'Sessions'
  const field = sessions ? 'sessions' : 'browsers'
  const entries = Object.entries(defs).sort(([a], [b]) => a.localeCompare(b))
  if (!entries.length) return null
  return (
    <Panel
      title="Custom dimensions"
      tools={<Tabs options={['Browsers', 'Sessions']} value={unit} set={choose} />}
      caption={
        'Latest reported value per ' +
        (sessions ? 'session' : 'recognised browser') +
        '. Shares only include ' +
        unit.toLowerCase() +
        ' with a recorded value in this period. Select a row to filter reports.'
      }
    >
      <div className="dimension-grid">
        {entries.map(([key, def]) => {
          const rows: Row[] = (c.report.dimensions || [])
            .filter((r: Row) => r.name === key && r[field] > 0)
            .sort((a: Row, b: Row) => b[field] - a[field])
          const total = rows.reduce((sum, r) => sum + r[field], 0)
          return (
            <div key={key}>
              <h3>
                <span>{def.label}</span>{' '}
                <small>
                  {n(total)} {unit.toLowerCase()}
                </small>
              </h3>
              <Table
                cols={['Value', unit, 'Share']}
                rows={rows.map((r) => [
                  <span className="bar" style={{ backgroundSize: (100 * r[field]) / total + '% 100%' }}>
                    {r.value}
                  </span>,
                  n(r[field]),
                  pct(r[field], total),
                ])}
                onClick={(i) => c.apply((sessions ? 'custom:' : 'browser:') + key, rows[i].value)}
              />
            </div>
          )
        })}
      </div>
    </Panel>
  )
}

export function DimensionEditor({
  definitions = {},
  change,
}: {
  definitions?: Definitions
  change: (next: Definitions) => void
}) {
  const [key, setKey] = useState('')
  const set = (name: string, value: Definitions[string]) => change({ ...definitions, [name]: value })
  return (
    <details>
      <summary>Custom dimensions</summary>
      <p>
        Use public categories only. Keys and approved values are visible to visitors. Never include personal
        identifiers, search text or private account details.
      </p>
      {Object.entries(definitions).map(([name, d]) => (
        <div key={name} className="fields">
          <label>
            {name} · Display name
            <input
              maxLength={96}
              value={d.label}
              onChange={(e) => set(name, { ...d, label: e.target.value })}
            />
          </label>
          <label>
            Approved values, one per line
            <textarea
              rows={4}
              defaultValue={d.values.join('\n')}
              onChange={(e) =>
                set(name, {
                  ...d,
                  values: e.target.value
                    .split('\n')
                    .map((v) => v.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>
          <button
            className="bare danger"
            onClick={() => {
              const next = { ...definitions }
              delete next[name]
              change(next)
            }}
          >
            Remove
          </button>
        </div>
      ))}
      <div className="tools">
        <input
          aria-label="New dimension key"
          placeholder="e.g. product_type"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button
          disabled={
            !/^[a-z][a-z0-9_]{0,31}$/.test(key) ||
            Object.hasOwn(definitions, key) ||
            Object.keys(definitions).length >= 10
          }
          onClick={() => {
            set(key, { label: key.replaceAll('_', ' '), values: [] })
            setKey('')
          }}
        >
          Add dimension
        </button>
      </div>
      <p>
        Use Save policy below to publish changes. The tracker accepts only exact matches via WorldView.set().
      </p>
    </details>
  )
}
