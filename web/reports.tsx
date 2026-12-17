import { useState } from 'react'
import {
  type Ctx,
  type Row,
  Panel,
  Table,
  State,
  Tabs,
  Tiles,
  Pick,
  Rank,
  useData,
  stamp,
  n,
  sec,
  timing,
  money,
  pct,
  totals,
  breakdown,
  PageLabel,
  Change,
} from './ui'
import { Audience } from './overview'
import { ArrowRight, Plus } from 'lucide-react'
export function Content({ ctx: c }: { ctx: Ctx }) {
  const [group, setGroup] = useState('Pages')
  const dimension = group === 'Pages' ? 'page' : 'route'
  const pages = breakdown(c, dimension),
    events: Row[] = c.report.events || [],
    paths: Row[] = c.report.paths || []
  const [k, set] = useState('All actions')
  const filtered = events.filter((e) => k === 'All actions' || e.kind === k)
  return (
    <>
      <Panel
        title="Page engagement"
        tools={<Tabs value={group} set={setGroup} options={['Pages', 'Routes']} />}
      >
        <Table
          cols={[
            dimension === 'page' ? 'Page' : 'Route',
            'Views',
            'Sessions',
            'Entries',
            'Exits',
            'Exit rate',
            'Active / view',
          ]}
          rows={pages.map((x) => [
            dimension === 'page' ? <PageLabel ctx={c} path={x.label} /> : x.label,
            x.views,
            x.sessions,
            x.entries,
            x.exits,
            pct(x.exits, x.views),
            sec(x.active),
          ])}
          onClick={(i) => c.apply(dimension, pages[i].label)}
        />
      </Panel>
      <Panel
        title="Journeys"
        caption="Only explicit same-tab links count as transitions. Unlinked views include new tabs and exits."
      >
        <Table
          cols={['Previous', 'Page', 'Next', 'Views', 'Sessions']}
          rows={paths.map((x) => [x.previous, x.page, x.following, n(x.views), n(x.sessions)])}
          onClick={(i) => c.apply('page', paths[i].page)}
        />
      </Panel>
      <Panel
        title="Interactions"
        tools={<Pick value={k} set={set} options={['All actions', ...new Set(events.map((e) => e.kind))]} />}
      >
        <Table
          cols={['Action', 'Label', 'Page', 'Occurrences', 'Views', 'Sessions']}
          rows={filtered.map((e) => [e.kind, e.label, e.page, e.total, e.views, e.sessions])}
          onClick={(i) => c.apply('action', filtered[i].kind + ' · ' + filtered[i].label)}
        />
      </Panel>
    </>
  )
}
export function Visitors({ ctx: c }: { ctx: Ctx }) {
  return (
    <>
      <Audience ctx={c} />
      <Rank
        ctx={c}
        title="Technology"
        options={['device', 'browser', 'major', 'os', 'language', 'viewport', 'release']}
      />
      <Rank ctx={c} title="Estimated location" options={['country', 'region', 'city']} />
      <p>
        Locations are estimates. Regions and cities require five recognised browsers or five anonymous page
        views in the selection.
      </p>
      <button onClick={() => c.go('Sessions')}>
        Explore browser histories <ArrowRight />
      </button>
    </>
  )
}
export function Sources({ ctx: c }: { ctx: Ctx }) {
  const [model, set] = useState('Last non-direct · 30d')
  const rows: Row[] = (c.report.attribution || []).filter((x: Row) => x.model === model)
  return (
    <>
      <Rank ctx={c} title="Acquisition" options={['channel', 'source', 'domain', 'medium', 'original']} />
      <Rank ctx={c} title="Campaigns" options={['campaign', 'content', 'group', 'term', 'landing']} />
      <Panel
        title="Attribution"
        tools={
          <Pick value={model} set={set} options={['Last non-direct · 30d', 'First observed', 'Session']} />
        }
        caption={
          'Raw matching occurrences by conversion evidence. ' +
          (c.report.conflicts || 0) +
          ' conflicting paid tags.'
        }
      >
        <Table
          cols={['Channel', 'Campaign', 'Goal', 'Events', 'Revenue']}
          rows={rows.map((x) => [
            x.channel,
            x.campaign || '—',
            x.name,
            x.events,
            x.currency ? money(x.revenue, x.currency) : '—',
          ])}
        />
      </Panel>
      <Builder ctx={c} />
    </>
  )
}
function Builder({ ctx: c }: { ctx: Ctx }) {
  const [vals, set] = useState(['google', 'cpc', '{campaignid}', '{creative}', '{adgroupid}', ''])
  const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'wv_group', 'utm_term']
  const suffix = keys
    .map((key, i) =>
      vals[i] ? key + '=' + encodeURIComponent(vals[i]).replaceAll('%7B', '{').replaceAll('%7D', '}') : '',
    )
    .filter(Boolean)
    .join('&')
  return (
    <Panel title="Campaign URL builder">
      <div className="pad">
        <div className="fields">
          {keys.map((k, i) => (
            <label key={k}>
              {k}
              <input
                value={vals[i]}
                onChange={(e) => set(vals.map((v, j) => (j === i ? e.target.value : v)))}
              />
            </label>
          ))}
        </div>
        <code>{suffix}</code>
        <button onClick={() => navigator.clipboard.writeText(suffix).then(() => c.alert('Suffix copied'))}>
          Copy suffix
        </button>
        <p>Use approved codes or resolved numeric ad IDs. All other values are dropped.</p>
      </div>
    </Panel>
  )
}
export function Performance({ ctx: c }: { ctx: Ctx }) {
  const [metric, choose] = useState('LCP'),
    [dim, set] = useState('page')
  const rows: Row[] = c.report.performance || [],
    current = rows.filter((p) => p.period === 1 && p.metric === metric),
    groups = current.filter((p) => p.dimension === dim)
  const max: Row = { LCP: 2500, CLS: 0.1, INP: 200 }
  const value = (p?: Row) =>
    p ? (
      <span className={'badge ' + (!max[p.metric] ? '' : p.p75 <= max[p.metric] ? 'good' : 'bad')}>
        {timing(p.metric, p.p75)}
      </span>
    ) : (
      '—'
    )
  return (
    <>
      <Panel
        title="Real user performance"
        caption="75th percentile · p75 thresholds apply to LCP, CLS and INP. Route timing measures client-side navigation. A dash means no reading."
      >
        <Table
          cols={['Metric', 'Samples', 'Median', 'p75', 'Prior p75', 'Change', 'Above threshold']}
          rows={['LCP', 'INP', 'CLS', 'TTFB', 'FCP', 'Load', 'Route'].map((m) => {
            const curr = rows.find((p) => p.period === 1 && p.metric === m && p.dimension === 'total'),
              prev = rows.find((p) => p.period === 0 && p.metric === m && p.dimension === 'total')
            return [
              m,
              n(curr?.samples),
              timing(m, curr?.median),
              value(curr),
              timing(m, prev?.p75),
              <Change cur={curr?.p75} prev={prev?.p75} invert />,
              max[m] ? n(curr?.slow) : '—',
            ]
          })}
          onClick={(i) => choose(['LCP', 'INP', 'CLS', 'TTFB', 'FCP', 'Load', 'Route'][i])}
        />
      </Panel>
      <Panel
        title="Experience by segment"
        tools={<Pick options={['page', 'device', 'release']} value={dim} set={set} />}
      >
        <div className="pad">
          <Tabs options={['LCP', 'INP', 'CLS', 'TTFB', 'FCP', 'Load', 'Route']} value={metric} set={choose} />
        </div>
        <Table
          cols={[dim, 'Samples', 'Median', 'p75', 'Slow views']}
          rows={groups.map((p) => [
            p.label,
            n(p.samples) + (p.samples < 50 ? ' · small sample' : ''),
            timing(metric, p.median),
            value(p),
            n(p.slow),
          ])}
          onClick={(i) => c.apply(dim, groups[i].label)}
        />
        <footer>
          Slow readings exceed {timing(metric, max[metric] || 1000)}.{' '}
          {!!totals(c.report).sessions && (
            <button
              className="bare"
              onClick={() => {
                c.apply('slow', metric)
                c.go('Sessions')
              }}
            >
              Inspect slow sessions <ArrowRight />
            </button>
          )}
        </footer>
      </Panel>
    </>
  )
}
export function Goals({ ctx: c }: { ctx: Ctx }) {
  const [form, set] = useState(false),
    [kind, k] = useState('page'),
    [label, l] = useState('/'),
    [name, title] = useState(''),
    [unit, u] = useState('session')
  const rows: Row[] = c.report.goals || [],
    s = totals(c.report)
  const clicks: Record<string, number> = c.report.clicks || {}
  const preview =
    kind === 'Any click'
      ? label === '*'
        ? Object.values(clicks).reduce((sum, count) => sum + count, 0)
        : Object.hasOwn(clicks, label)
          ? clicks[label]
          : 0
      : kind === 'page'
        ? breakdown(c, 'route').find((x) => x.label === label)?.views
        : (c.report.events || [])
            .filter((x: Row) => x.kind === kind && x.label === label)
            .reduce((sum: number, x: Row) => sum + x.total, 0)
  const rules: Row[] = c.settings.data.goals || []
  const [steps, choose] = useState<string[]>([]),
    [minutes, setMinutes] = useState(30)
  const events: Row[] = c.report.events || []
  return (
    <>
      <Panel
        title="Goal conversions"
        tools={
          <button onClick={() => set(!form)}>
            <Plus /> Goal
          </button>
        }
      >
        {form && (
          <form
            className="pad"
            onSubmit={async (e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              try {
                await c.api('goals', {
                  name,
                  label,
                  kind: kind === 'Any click' ? 'any-click' : kind,
                  unit: kind === 'confirmed' ? 'event' : unit,
                  enabled: !data.has('disable'),
                  engaged: data.has('engaged'),
                  backfill: data.has('backfill'),
                })
                c.reload()
              } catch (e: any) {
                c.alert(e.message)
              }
            }}
          >
            <div className="fields">
              <label>
                Name
                <input value={name} required onChange={(e) => title(e.target.value)} />
              </label>
              <label>
                Evidence
                <Pick
                  options={[
                    'page',
                    'Any click',
                    'click',
                    'outbound',
                    'download',
                    'form-start',
                    'submit',
                    'invalid',
                    'phone',
                    'mail',
                    'search',
                    'custom',
                    'confirmed',
                    'impression',
                    '404',
                  ]}
                  value={kind}
                  set={k}
                />
              </label>
              <label>
                Route or label
                <input required value={label} onChange={(e) => l(e.target.value)} />
              </label>
              <label>
                Count by
                <Pick
                  options={kind === 'confirmed' ? ['event'] : ['session', 'browser', 'event']}
                  value={unit}
                  set={u}
                />
              </label>
            </div>
            <div className="tools">
              <label>
                <input type="checkbox" name="engaged" /> Engagement
              </label>
              <label>
                <input type="checkbox" name="backfill" /> Include retained facts for new goal
              </label>
              <label>
                <input type="checkbox" name="disable" /> Disable
              </label>
            </div>
            <p>
              {kind === 'Any click' &&
                'Includes regular clicks, outbound links and downloads with this label. '}
              Matching occurrences in report · {n(preview)}. Reusing a name creates a new version from now.
            </p>
            <button className="primary">Save goal</button>
          </form>
        )}
        <Table
          cols={['Goal', 'Count by', 'Conversions', 'Raw events', 'Browsers', 'Sessions', 'Session rate']}
          rows={rows.map((g) => [
            g.name + ' · v' + g.rule,
            g.unit,
            n(g.conversions),
            n(g.total),
            n(g.browsers),
            n(g.sessions),
            pct(g.sessions, s.sessions),
          ])}
          onClick={(i) => c.apply('goal', rows[i].name)}
        />
      </Panel>
      <Panel title="Ordered funnel" caption="One count per session. Other events may occur between steps.">
        <div className="pad">
          <div className="tools">
            {(c.settings.data.saved || [])
              .filter((x: Row) => x.kind === 'funnel')
              .map((f: Row) => (
                <button
                  key={f.name}
                  onClick={() => {
                    choose(f.data.steps)
                    setMinutes(f.data.minutes)
                  }}
                >
                  {f.name}
                </button>
              ))}
          </div>
          <div className="tools">
            <select value="" onChange={(e) => choose([...steps, e.target.value])}>
              <option value="" disabled>
                Add a step…
              </option>
              {[...new Set(rules.map((r) => r.name))].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <input
              aria-label="Completion window"
              type="number"
              min="1"
              max="1440"
              value={minutes}
              onChange={(e) => setMinutes(+e.target.value)}
            />{' '}
            minutes<button onClick={() => choose([])}>Clear</button>
            <button
              disabled={steps.length < 2}
              onClick={async () => {
                const name = prompt('Funnel name')
                if (name)
                  try {
                    await c.api('saved', { name, kind: 'funnel', data: { steps, minutes } })
                    c.reload()
                  } catch (e: any) {
                    c.alert(e.message)
                  }
              }}
            >
              Save funnel
            </button>
          </div>
          {steps.length > 0 && <Funnel ctx={c} steps={steps} minutes={minutes} />}
        </div>
      </Panel>
      <Panel
        title="Confirmed outcomes"
        caption="Site-wide by confirmation date, including unlinked outcomes. Revenue is net of signed adjustments."
      >
        <Table
          cols={['Outcome', 'Events', 'Unlinked', 'Net amount']}
          rows={(c.report.outcomes || []).map((x: Row) => [
            x.label,
            n(x.total),
            n(x.unlinked),
            x.currency ? money(x.amount, x.currency) : '—',
          ])}
        />
      </Panel>
      <Panel title="Control exposure">
        <Table
          cols={['Control', 'Page', 'Exposed views', 'Clicks', 'Clicking views']}
          rows={events
            .filter((e) => e.kind === 'impression')
            .map((e) => {
              const clicks = events.filter(
                (x) => x.label === e.label && x.page === e.page && ['click', 'outbound'].includes(x.kind),
              )
              return [
                e.label,
                e.page,
                e.views,
                clicks.reduce((s, x) => s + x.total, 0),
                clicks.reduce((s, x) => s + x.views, 0),
              ]
            })}
        />
      </Panel>
      <Panel title="Rule history">
        <Table
          cols={['Goal', 'Version', 'Evidence', 'Label', 'Effective', 'Status']}
          rows={rules.map((r) => [
            r.name,
            r.version,
            r.kind === 'any-click' ? 'Any click' : r.kind,
            r.label,
            stamp(r.effective, c.site.zone),
            r.enabled ? 'Enabled' : 'Disabled',
          ])}
        />
      </Panel>
    </>
  )
}
function Funnel({ ctx: c, steps, minutes }: { ctx: Ctx; steps: string[]; minutes: number }) {
  const { data, busy, error } = useData(
    () => c.api('report', { ...c.range, filters: c.filters, steps, minutes }),
    [steps, minutes, c.report.now],
  )
  return data ? (
    <Table
      cols={['Step', 'Sessions', 'From start', 'Dropped']}
      rows={(data.funnel || []).map((x: Row, i: number, a: Row[]) => [
        x.step + '. ' + x.name,
        x.sessions,
        pct(x.sessions, a[0].sessions),
        i ? a[i - 1].sessions - x.sessions : '—',
      ])}
    />
  ) : (
    <State busy={busy} error={error} />
  )
}
export function Marketing({ ctx: c, ads }: { ctx: Ctx; ads: boolean }) {
  const [outcome, set] = useState('signup')
  const { data, busy, error } = useData(
    () => c.api('marketing', { ...c.range, outcome }),
    [outcome, c.report.now],
  )
  if (!data) return <State busy={busy} error={error} />
  const facts: Row[] = data.facts || [],
    paid: Row[] = data.paid || [],
    runs: Row[] = data.runs || []
  const total = facts.find((f) => f.level === 'total'),
    ai = facts.find((f) => f.level === 'ai')
  return (
    <>
      <Panel
        title={ads ? 'Google Ads' : 'Search Console'}
        tools={
          <div className="tools">
            {!ads && c.admin && <button onClick={() => c.go('Settings')}>Connection settings</button>}
            <button
              onClick={async () => {
                try {
                  await c.api('sync', c.range)
                  c.alert('Import started')
                } catch (e: any) {
                  c.alert(e.message)
                }
              }}
            >
              Sync dates
            </button>
          </div>
        }
        caption="Account dates · site filters do not apply to external data. Missing or withheld terms are excluded."
      >
        <Table
          cols={['Account', 'Dates received', 'Failed days', 'Last successful refresh']}
          rows={runs
            .filter((r) => r.provider === (ads ? 'ads' : 'search'))
            .map((x) => [x.account, x.days, x.failures, stamp(x.refreshed, c.site.zone)])}
        />
      </Panel>
      {ads ? (
        <>
          <Panel
            title="Campaign return"
            tools={
              <Pick options={[...new Set([outcome, ...(data.outcomes || [])])]} value={outcome} set={set} />
            }
            caption="Last non-direct touch within 30 days, by touch date. Open windows are provisional. Only unique campaign matches receive credit."
          >
            <Table
              cols={[
                'Campaign',
                'Account zone',
                'Spend',
                'Clicks',
                'Avg CPC',
                'Sessions',
                outcome,
                'Cost / outcome',
                'ROAS',
              ]}
              rows={paid.map((p) => [
                p.label,
                p.zone,
                money(p.cost, p.currency),
                n(p.clicks),
                p.clicks ? money(p.cost / p.clicks, p.currency) : '—',
                n(p.sessions),
                n(p.outcomes),
                p.outcomes ? money(p.cost / p.outcomes, p.currency) : '—',
                p.revenue != null && p.cost ? n(p.revenue / p.cost, 2) + '×' : '—',
              ])}
            />
          </Panel>
          {['ad', 'term', 'keyword'].map((k, i) => (
            <Panel key={k} title={['Ad group / creative', 'Paid search terms', 'Matched keywords'][i]}>
              <Table
                cols={['Label', 'Campaign ID', 'Impressions', 'Clicks', 'Spend']}
                rows={facts
                  .filter((f) => f.level === k)
                  .map((f) => [
                    f.label,
                    f.campaign,
                    n(f.impressions),
                    n(f.clicks),
                    money(f.cost, f.currency),
                  ])}
              />
            </Panel>
          ))}
          <Builder ctx={c} />
        </>
      ) : (
        <>
          <Tiles
            items={[
              ['Search clicks', n(total?.clicks)],
              ['Impressions', n(total?.impressions)],
              ['CTR', pct(total?.clicks, total?.impressions)],
              ['Generative clicks', n(ai?.clicks), 'Included in overall search'],
            ]}
          />
          {['query', 'page', 'ai-page', 'country', 'device', 'ai-country'].map((k, i) => (
            <Panel
              key={k}
              title={
                [
                  'Organic queries',
                  'Landing pages',
                  'Generative search · pages',
                  'Countries',
                  'Devices',
                  'Generative search · countries',
                ][i]
              }
              caption="Pacific reporting dates · Google aggregate only"
            >
              <Table
                cols={['Result', 'Impressions', 'Clicks', 'CTR', 'Position']}
                rows={facts
                  .filter((f) => f.level === k)
                  .map((f) => [
                    f.label,
                    n(f.impressions),
                    n(f.clicks),
                    pct(f.clicks, f.impressions),
                    n(f.position, 1),
                  ])}
              />
            </Panel>
          ))}
          <button
            onClick={() => {
              c.apply('channel', 'AI assistants')
              c.go('Acquisition')
            }}
          >
            Explore first-party assistant referrals <ArrowRight />
          </button>
        </>
      )}
    </>
  )
}
