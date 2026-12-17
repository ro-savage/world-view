import { useState } from 'react'
import {
  type Ctx,
  type Row,
  Panel,
  Change,
  Rank,
  n,
  pct,
  day,
  short,
  sec,
  totals,
  breakdown,
  Table,
  Tiles,
  State,
  palettes,
  SymbolIcon,
  stamp,
} from './ui'
import { ArrowRight, ChartNoAxesCombined } from 'lucide-react'
const metrics = [
  ['browsers', 'Recognised browsers'],
  ['sessions', 'Sessions'],
  ['views', 'Page views'],
  ['repeat_visit', 'Returning sessions'],
  ['converting', 'Sessions with goals'],
]
function Trend({ ctx: c }: { ctx: Ctx }) {
  const pageOnly = !totals(c.report).sessions
  const r = c.report,
    [metric, setMetric] = useState(pageOnly ? 'views' : 'browsers'),
    [focus, setFocus] = useState<number>()
  const current = totals(r),
    previous = totals(r, 0)
  const length = Math.round((Date.parse(r.end) - Date.parse(r.start)) / 86400000) + 1
  const days = new Map<string, Row>((r.days || []).map((x: Row) => [x.day, x]))
  const data = Array.from({ length }, (_, i) => {
    const date = day(r.start, i)
    return { date, now: days.get(date)?.[metric], prev: days.get(day(date, -length))?.[metric] }
  })
  const peak = Math.max(1, ...data.flatMap((d) => [d.now || 0, d.prev || 0]))
  const unit = Math.pow(10, Math.floor(Math.log10(peak / 4)))
  const step = Math.max(1, Math.ceil(peak / 4 / unit) * unit)
  const x = (i: number) => (length === 1 ? 500 : (i * 1000) / (length - 1)),
    y = (v: number) => 210 - (200 * v) / (step * 4)
  function lines(key: 'now' | 'prev') {
    const parts: string[] = []
    let seg = '',
      first = 0
    for (let i = 0; i < length; i++) {
      const val = data[i][key]
      if (val == null) {
        if (seg) parts.push(seg)
        seg = ''
        continue
      }
      const u = x(i),
        v = y(val)
      if (!seg) {
        first = i
        seg = 'M' + u + ' ' + v
      } else {
        const mx = (x(i - 1) + u) / 2
        seg += ' C' + mx + ' ' + y(data[i - 1][key]) + ' ' + mx + ' ' + v + ' ' + u + ' ' + v
      }
      if (data[i + 1]?.[key] == null && key === 'now') seg += ' L' + u + ' 210 L' + x(first) + ' 210 Z'
    }
    if (seg) parts.push(seg)
    return parts
  }
  const now = lines('now'),
    prev = lines('prev')
  const selected = focus === undefined ? null : data[focus]
  const notes = (c.settings.data.saved || []).filter((s: Row) => s.kind === 'note')
  return (
    <Panel cls="trend">
      {pageOnly ? (
        <header className="page-only">
          <div>
            <span>Page views</span>
            <strong>{n(current.views)}</strong>
            <Change cur={current.views} prev={previous.views} />
          </div>
          <button className="bare" onClick={() => c.go('Real time')}>
            See live activity <ArrowRight />
          </button>
        </header>
      ) : (
        <div className="kpis">
          {metrics.map(([k, title]) => (
            <button key={k} className={metric === k ? 'selected' : ''} onClick={() => setMetric(k)}>
              <span>{title}</span>
              <div>
                <strong>{n(current[k])}</strong>
                <Change cur={current[k]} prev={previous[k]} />
              </div>
            </button>
          ))}
        </div>
      )}
      <div className="legend">
        <span>
          <i />
          {short(r.start)} – {short(r.end)}
        </span>
        <span>
          <i />
          {short(r.prior)} – {short(day(r.start, -1))}
        </span>
        <small>Daily · {r.zone}</small>
      </div>
      <div
        className="plot"
        onPointerLeave={() => setFocus(undefined)}
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          setFocus(
            Math.max(0, Math.min(length - 1, Math.round(((e.clientX - b.x) / b.width) * (length - 1)))),
          )
        }}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} style={{ top: y(step * i) / 2.1 + '%' }} className="gridline">
            <span>{n(i * step)}</span>
          </div>
        ))}
        <svg viewBox="0 0 1000 210" preserveAspectRatio="none" aria-label={'Daily ' + metric} role="img">
          <defs>
            <linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#15947f" stopOpacity=".19" />
              <stop offset="1" stopColor="#15947f" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {now.map((d, i) => (
            <path key={i} d={d} fill="url(#wash)" />
          ))}
          {prev.map((d, i) => (
            <path
              key={i}
              d={d}
              stroke="#a3afc0"
              strokeWidth="2"
              fill="none"
              strokeDasharray="5 6"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {now.map((d, i) => (
            <path
              key={i}
              d={d.split(' L')[0]}
              stroke="#0d8a73"
              strokeWidth="2.7"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {data.map((d, i) => (
          <div key={i} className="tick" style={{ left: x(i) / 10 + '%' }}>
            {(length <= 8 || i % Math.ceil(length / 7) === 0) && <small>{short(d.date)}</small>}
            {d.now != null && (length < 15 || i === focus) && <i style={{ top: y(d.now) / 2.1 + '%' }} />}
            {notes
              .filter((s: Row) => s.data.day === d.date)
              .map((s: Row) => (
                <b key={s.name} title={s.name}>
                  ⚑
                </b>
              ))}
          </div>
        ))}
        {selected && (
          <div
            className="tip"
            style={{ left: 'clamp(0px, calc(' + x(focus!) / 10 + '% - 80px), 100% - 160px)' }}
          >
            <strong>{short(selected.date)}</strong>
            <div>
              Selected <b>{n(selected.now)}</b>
            </div>
            <div>
              Previous <b>{n(selected.prev)}</b>
            </div>
            {notes
              .filter((s: Row) => s.data.day === selected.date)
              .map((s: Row) => (
                <span key={s.name}>{s.name}</span>
              ))}
          </div>
        )}
      </div>
    </Panel>
  )
}
export function Audience({ ctx: c }: { ctx: Ctx }) {
  const r = c.report,
    s = totals(r),
    devices = breakdown(c, 'device')
  let acc = 0
  return (
    <div className="grid">
      <Panel
        title="Devices"
        tools={
          <button className="bare" onClick={() => c.go('Sessions')}>
            Sessions <ArrowRight />
          </button>
        }
      >
        <div className="donutarea">
          <div
            className="donut"
            style={{
              background:
                'conic-gradient(' +
                devices
                  .map((v, i) => {
                    const a = acc
                    acc += (v.sessions / s.sessions) * 100
                    return palettes[i] + ' ' + a + '% ' + acc + '%'
                  })
                  .join(',') +
                ')',
            }}
          >
            <div>
              <b>{n(s.sessions)}</b>sessions
            </div>
          </div>
          <div>
            {devices.map((v, i) => (
              <button key={v.label} onClick={() => c.apply('device', v.label)}>
                <i style={{ background: palettes[i] }} />
                {v.label}
                <b>{pct(v.sessions, s.sessions)}</b>
              </button>
            ))}
          </div>
        </div>
      </Panel>
      <Panel title="New & returning">
        <div className="pad">
          <div className="split">
            <b>{n(s.fresh)} new</b>
            <b>{n(s.repeat_visit)} returning</b>
          </div>
          <div className="meter">
            <i style={{ width: pct(s.fresh, s.sessions) }} />
          </div>
        </div>
        <Table
          cols={['Follow-up', 'Eligible browsers', 'Returned', 'Rate']}
          rows={(r.retention || []).map((x: Row) => [
            x.n + ' days',
            n(x.eligible),
            n(x.retained),
            pct(x.retained, x.eligible),
          ])}
        />
      </Panel>
    </div>
  )
}
export function Overview({ ctx: c }: { ctx: Ctx }) {
  const r = c.report,
    s = totals(r)
  return (
    <>
      <Trend ctx={c} key={s.sessions ? 'visits' : 'views'} />
      {!s.sessions && (
        <div className="meta">
          <ChartNoAxesCombined />{' '}
          {c.settings.policy.recognize
            ? 'All views in this selection are unrecognised.'
            : 'Page-only collection is on. Browser recognition is off, so sessions and visitor histories are unavailable.'}{' '}
          Updated {stamp(r.now, c.site.zone)}
        </div>
      )}
      <div className="grid">
        <Rank
          ctx={c}
          title="Traffic sources"
          options={['channel', 'domain', 'campaign', 'original']}
          compact
        />
        <Rank ctx={c} title="Top pages" options={['page', 'landing', 'exit', 'route']} compact />
      </div>
      {!s.sessions ? (
        <div className="grid">
          <Rank
            ctx={c}
            title="Devices"
            options={['device', 'browser', 'os', 'language', 'viewport']}
            compact
          />
          <Rank ctx={c} title="Estimated locations" options={['country', 'region', 'city']} compact />
        </div>
      ) : (
        <>
          <Tiles
            items={[
              ['Views / session', s.sessions ? n((s.views - s.anonymous) / s.sessions, 2) : '—'],
              ['Bounce rate', pct(s.bounces, s.sessions)],
              ['Visit duration', sec(s.duration)],
              ['Active per view', sec(s.active)],
            ]}
          />
          <Audience ctx={c} />
          <div className="grid">
            <Rank ctx={c} title="Locations" options={['country', 'region', 'city']} compact />
            <Panel
              title="Goal activity"
              tools={
                <button className="bare" onClick={() => c.go('Goals')}>
                  View goals <ArrowRight />
                </button>
              }
            >
              <Table
                cols={['Goal', 'Sessions', 'Rate']}
                rows={(r.goals || []).map((g: Row) => [g.name, n(g.sessions), pct(g.sessions, s.sessions)])}
              />
            </Panel>
          </div>
          <div className="meta">
            <ChartNoAxesCombined /> {n(s.anonymous)} unrecognised views ·{' '}
            {pct(s.views - s.anonymous, s.views)} recognition coverage · Updated {stamp(r.now, c.site.zone)}
          </div>
        </>
      )}
    </>
  )
}
