import { useEffect, useRef, useState } from 'react'
import {
  type Ctx,
  type Row,
  Panel,
  Modal,
  Table,
  State,
  Device,
  PageLabel,
  locationLabel,
  useData,
  stamp,
  n,
  sec,
  timing,
  Tiles,
} from './ui'
import {
  ArrowLeft,
  ArrowRight,
  Play,
  Pause,
  Trash2,
  MonitorPlay,
  ChevronRight,
  Settings2,
} from 'lucide-react'
function ReplayControl({ ctx: c }: { ctx: Ctx }) {
  const [pending, setPending] = useState(false)
  const { policy, version } = c.settings
  const rates = Object.values(policy.routes).map((x) => Number(x ?? policy.rate))
  const active = rates.filter((n) => n > 0).length
  const enabled = policy.replay
  async function toggle() {
    setPending(true)
    try {
      await c.api('settings', { version, policy: { ...policy, replay: !enabled } }, 'PUT')
      c.reload()
      c.alert(
        enabled
          ? 'Recording paused. Existing replays are retained.'
          : 'Recording enabled for eligible page loads.',
      )
    } catch (e: any) {
      c.alert(e.message)
    } finally {
      setPending(false)
    }
  }
  return (
    <Panel
      title={
        <span className="inline">
          <MonitorPlay /> Session recording
          <span className={'badge ' + (enabled && policy.enabled && active ? 'good' : '')}>
            {!policy.enabled ? 'Collection off' : !enabled ? 'Paused' : active ? 'On' : 'No sampled pages'}
          </span>
        </span>
      }
      tools={
        <div className="tools">
          <button onClick={() => c.go('Settings')}>
            <Settings2 /> Routes & sampling
          </button>
          <button
            disabled={pending || (!enabled && (!policy.enabled || !active))}
            className={enabled ? '' : 'primary'}
            onClick={toggle}
          >
            {enabled ? <Pause /> : <Play />}
            {enabled ? 'Pause recording' : 'Enable recording'}
          </button>
        </div>
      }
    >
      <footer>
        Default sample {policy.rate}% · Changes apply to new page loads. Pausing blocks further uploads and
        keeps existing recordings until their seven-day expiry.
      </footer>
    </Panel>
  )
}
export function Sessions({ ctx: c, only = false }: { ctx: Ctx; only?: boolean }) {
  const [offset, set] = useState(0)
  const { data, error, busy } = useData<Row[]>(
    () =>
      c.api('sessions', {
        ...c.range,
        filters: { ...c.filters, ...(only ? { recorded: 'yes' } : {}) },
        offset,
      }),
    [JSON.stringify(c.range), JSON.stringify(c.filters), offset, c.report.now],
  )
  const r = c.report.replay || {},
    s = c.report.summary?.find((x: Row) => x.period === 1) || {}
  return (
    <>
      {only && ['owner', 'admin'].includes(c.site.role) && <ReplayControl ctx={c} />}
      {only && s.eligible > 0 && (
        <Tiles
          items={[
            ['Eligible views', n(s.eligible)],
            ['Sampled', n(s.selected)],
            ['Uploaded', n(r.uploaded), n(r.complete) + ' complete'],
            [
              'Compressed',
              n((r.bytes || 0) / 1024, 1) + ' KB',
              r.duration ? n((60000 * r.bytes) / 1024 / r.duration, 1) + ' KB / min' : '',
            ],
          ]}
        />
      )}
      {only && !s.sessions && ['owner', 'reviewer'].includes(c.site.role) && <Standalone ctx={c} />}
      {(!only || s.sessions > 0 || !['owner', 'reviewer'].includes(c.site.role)) && (
        <Panel
          title={only ? 'Recordings with analytics' : 'Session explorer'}
          caption={
            only
              ? 'Reviewed routes only. Recordings expire after seven days. Traffic totals include visits without a recording.'
              : 'Open a session to see up to 90 days of site-specific browser history.'
          }
        >
          {data?.length ? (
            <Table
              limit={30}
              cols={[
                'Started',
                'Browser ID',
                'Entry source',
                'Device',
                'Landing page',
                'Views',
                'Active',
                'Replay',
              ]}
              rows={data.map((x) => [
                stamp(x.at, c.site.zone),
                <button className="bare mono">{x.browser.slice(0, 8)}</button>,
                x.entry.channel,
                <Device tech={x.tech} />,
                x.landing,
                x.views,
                sec(x.active),
                x.recording ? (
                  <button
                    className="bare"
                    onClick={(e) => {
                      e.stopPropagation()
                      c.play(x.recording)
                    }}
                  >
                    <Play /> Play
                  </button>
                ) : (
                  '—'
                ),
              ])}
              onClick={(i) => c.inspect(data[i].browser)}
            />
          ) : (
            <State
              busy={busy}
              error={error}
              message={only ? 'No recordings linked to analytics in this period.' : 'No matching sessions.'}
            />
          )}
          <Pager offset={offset} count={data?.length || 0} size={30} set={set} />
        </Panel>
      )}
      {only && s.sessions > 0 && ['owner', 'reviewer'].includes(c.site.role) && <Standalone ctx={c} />}
      {only && c.demo && (
        <Panel title="Record a test visit">
          <p className="pad">
            Open the{' '}
            <a href="/lab/" target="_blank" rel="noreferrer">
              synthetic events site
            </a>
            , choose Auckland, open a card and close the tab. Refresh here with today included.
          </p>
        </Panel>
      )}
    </>
  )
}
function Pager({
  offset,
  count,
  size,
  set,
}: {
  offset: number
  count: number
  size: number
  set: (v: number) => void
}) {
  return offset > 0 || count === size ? (
    <div className="pager">
      <button disabled={!offset} onClick={() => set(offset - size)}>
        <ArrowLeft /> Previous
      </button>
      {offset + 1} – {offset + count}
      <button disabled={count < size} onClick={() => set(offset + size)}>
        Next <ArrowRight />
      </button>
    </div>
  ) : null
}
export function History({ ctx: c, id, close }: { ctx: Ctx; id: string; close: () => void }) {
  const [offset, set] = useState(0)
  const { data, error, busy } = useData<Row[]>(
    () => c.api('history/' + id + '?offset=' + offset),
    [id, offset],
  )
  const first = data?.[0]
  return (
    <Modal title={'Browser · ' + id.slice(0, 8)} close={close} wide>
      {first && data ? (
        <>
          <div className="meta">
            All retained activity · {c.site.site} · {c.site.zone} · Up to 90 days
          </div>
          <Tiles
            items={[
              ['First source', first.original.source || first.original.channel],
              ['First observed', stamp(first.first_seen, c.site.zone)],
              ['Sessions', n(first.visits)],
            ]}
          />
          {data.map((p, i) => (
            <div key={p.id}>
              {data[i - 1]?.visit !== p.visit && (
                <h3 className="session">
                  {stamp(p.started, c.site.zone)} · {p.repeat_visit ? 'Returning' : 'First visit'} ·{' '}
                  {p.source.channel} {p.source.campaign} <Device tech={p.tech} />
                </h3>
              )}
              <div className="event">
                <div>
                  <small>{new Date(p.at).toLocaleTimeString('en-NZ', { timeZone: c.site.zone })}</small>
                  <small>Tab {p.tab.slice(0, 4)}</small>
                </div>
                <div>
                  <b>
                    <PageLabel ctx={c} path={p.page} />
                  </b>{' '}
                  · {sec(p.active)} active{' '}
                  <small>
                    {p.nav} · {p.tech.release}
                  </small>
                  <div>
                    {Object.entries(p.metrics || {}).map(([k, v]) => (
                      <span className="pill" key={k}>
                        {k} {timing(k, Number(v))}
                      </span>
                    ))}
                  </div>
                  {p.events?.map((e: Row, j: number) => (
                    <div key={j} className="action">
                      <ChevronRight />
                      {e.kind} · {e.label}
                    </div>
                  ))}
                  {p.goals?.map((g: string, j: number) => (
                    <span className="badge good" key={j}>
                      {g}
                    </span>
                  ))}
                </div>
                {p.recording && (
                  <button onClick={() => c.play(p.id)}>
                    <MonitorPlay /> Replay
                  </button>
                )}
              </div>
            </div>
          ))}
          <Pager offset={offset} count={data.length} size={60} set={set} />
          <p>
            History can have gaps after storage changes, expiry or opt-out. One browser can represent several
            people.
          </p>
          {['owner', 'admin'].includes(c.site.role) && (
            <button
              className="danger"
              onClick={async () => {
                if (confirm('Erase retained browser activity and recordings?')) {
                  try {
                    await c.api('history/' + id, undefined, 'DELETE')
                    close()
                    c.reload()
                  } catch (e: any) {
                    c.alert(e.message)
                  }
                }
              }}
            >
              <Trash2 /> Erase history
            </button>
          )}
        </>
      ) : (
        <State busy={busy} error={error} />
      )}
    </Modal>
  )
}
type ReplayProps = { ctx: Ctx; id: string; close: () => void }
export function Replay(props: ReplayProps) {
  const [segment, advance] = useState(props.id)
  const [speed, setSpeed] = useState(1)
  const [skip, setSkip] = useState(true)
  return (
    <Segment
      key={segment}
      {...props}
      id={segment}
      autoPlay={segment !== props.id}
      speed={speed}
      skip={skip}
      setSpeed={setSpeed}
      setSkip={setSkip}
      advance={advance}
    />
  )
}
function Segment({
  ctx: c,
  id,
  close,
  autoPlay,
  speed,
  skip,
  setSpeed,
  setSkip,
  advance,
}: ReplayProps & {
  autoPlay: boolean
  speed: number
  skip: boolean
  setSpeed: (v: number) => void
  setSkip: (v: boolean) => void
  advance: (v: string) => void
}) {
  const { data: r, error, busy } = useData<Row>(() => c.api('replay/' + id), [id])
  const index = r?.segments.findIndex((s: Row) => s.id === id)
  const here = r?.segments[index]
  const next = r?.segments[index + 1]
  const linked = r?.complete && next?.available && next.parent === id && here?.tab && here.tab === next.tab
  const port = useRef<MessagePort | null>(null)
  const [state, set] = useState({ time: 0, duration: 1, playing: false, ready: false })
  const send = (v: any) => port.current?.postMessage(v)
  useEffect(() => () => port.current?.close(), [])
  const seek = (time: number) => {
    send({ time, play: false })
    set((s) => ({ ...s, time, playing: false }))
  }
  return (
    <Modal title={'Session replay · ' + (r?.manifest.page || '')} close={close} wide>
      {r ? (
        <>
          <div className="meta">
            {stamp(r.manifest.at, c.site.zone)} · {r.recorder} ·{' '}
            {r.complete ? 'Complete segment' : 'Partial recording · stopped at a gap'}
            {linked ? ' · Continues to ' + next.page : ''}
          </div>
          {r.segments?.length > 1 && (
            <div className="tools">
              {r.segments.map((v: Row, i: number) => (
                <button
                  key={v.id}
                  disabled={!v.available}
                  className={v.id === id ? 'filter' : ''}
                  onClick={() => {
                    if (v.id !== id) advance(v.id)
                  }}
                >
                  {i + 1}. {v.page}
                  {!v.available ? ' · gap' : ''}
                </button>
              ))}
            </div>
          )}
          <iframe
            className="player"
            title="Recording"
            src="/player.html"
            ref={(el) => {
              el?.setAttribute('credentialless', '')
            }}
            onLoad={(e) => {
              const ch = new MessageChannel()
              port.current = ch.port1
              ch.port1.onmessage = ({ data: d }) => {
                if (d.connected) {
                  send(r)
                  return
                }
                if (d.ready) send({ speed, skip, play: autoPlay, time: 0 })
                if (d.finished && linked) {
                  advance(next.id)
                  return
                }
                set((s) => ({ ...s, ...d }))
              }
              e.currentTarget.contentWindow?.postMessage({}, location.origin, [ch.port2])
            }}
          />
          <input
            aria-label="Seek"
            className="slider"
            type="range"
            min={0}
            max={state.duration}
            value={state.time}
            onChange={(e) => seek(+e.target.value)}
          />
          <div className="tools">
            <button
              className="primary"
              disabled={!state.ready}
              onClick={() => send({ time: state.time, play: !state.playing })}
            >
              {state.playing ? <Pause /> : <Play />}
              {state.playing ? 'Pause' : 'Play'}
            </button>
            <span>
              {sec(state.time / 1000)} / {sec(state.duration / 1000)}
            </span>
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(e) => {
                setSpeed(+e.target.value)
                send({ speed: +e.target.value })
              }}
            >
              {[1, 2, 4, 8].map((v) => (
                <option key={v} value={v}>
                  {v}×
                </option>
              ))}
            </select>
            <label className="inline">
              <input
                type="checkbox"
                checked={skip}
                onChange={(e) => {
                  setSkip(e.target.checked)
                  send({ skip: e.target.checked })
                }}
              />{' '}
              Skip idle
            </label>
            <button
              className="danger right"
              onClick={async () => {
                if (confirm('Delete this recording permanently?')) {
                  try {
                    await c.api('replay/' + id, undefined, 'DELETE')
                    close()
                    c.reload()
                  } catch (e: any) {
                    c.alert(e.message)
                  }
                }
              }}
            >
              <Trash2 /> Delete
            </button>
          </div>
          <div className="tools">
            {r.frames
              .filter((f: Row) => f.change.kind === 'Click')
              .slice(0, 24)
              .map((f: Row, i: number) => (
                <button key={i} onClick={() => seek(Math.max(0, f.ms - r.frames[0].ms - 100))}>
                  Click · {n(f.ms / 1000, 1)}s
                </button>
              ))}
          </div>
        </>
      ) : (
        <State busy={busy} error={error} />
      )}
    </Modal>
  )
}
export function Live({ ctx: c }: { ctx: Ctx }) {
  const { data, error, busy } = useData<Row>(() => c.api('live'), [c.site.site], 10000)
  const recent = data?.last && Date.parse(data.now) - Date.parse(data.last) < 300000
  return data ? (
    <>
      <Tiles
        items={[
          [
            'Active sessions',
            !c.settings.policy.recognize && !data.sessions ? 'Off' : recent ? n(data.sessions) : '—',
            !c.settings.policy.recognize ? 'Page-only collection' : 'Last five minutes',
          ],
          ['Page views', recent ? n(data.views) : '—', 'Last five minutes'],
          [
            'Last receipt',
            stamp(data.last, c.site.zone),
            recent ? 'Receiving events' : 'Quiet or interrupted',
          ],
        ]}
      />
      <Panel title="Latest views" caption="Site-wide activity · refreshes every 10 seconds">
        <Table
          cols={['Time', 'Page', 'Source', 'Device', 'Country', 'Goals']}
          rows={(data.recent || []).map((r: Row) => [
            stamp(r.at, c.site.zone),
            <PageLabel ctx={c} path={r.page} />,
            r.source.channel,
            <Device tech={r.tech} />,
            locationLabel(r.tech.country),
            r.goals?.join(', '),
          ])}
          onClick={(i) => {
            const id = data.recent[i].browser
            if (id) c.inspect(id)
          }}
        />
      </Panel>
    </>
  ) : (
    <State error={error} busy={busy} />
  )
}

function Standalone({ ctx: c }: { ctx: Ctx }) {
  const [offset, set] = useState(0)
  const { data, error, busy } = useData<Row[]>(
    () => c.api('standalone', { ...c.range, offset }),
    [JSON.stringify(c.range), offset, c.report.now],
  )
  if (
    !busy &&
    !error &&
    !data?.length &&
    !offset &&
    c.report.summary?.some((x: Row) => x.period === 1 && x.sessions)
  )
    return null
  return (
    <Panel
      title="Replay-only sessions"
      caption="These recordings are separate from analytics. Only the date range applies."
    >
      {data ? (
        <Table
          limit={30}
          cols={['Started', 'First recorded page', 'Segments', 'Duration', 'Size', 'Status', 'Replay']}
          rows={data.map((x) => [
            stamp(x.at, c.site.zone),
            <PageLabel ctx={c} path={x.page} />,
            n(x.segments),
            sec(x.duration / 1000),
            n(x.bytes / 1024, 1) + ' KB',
            x.complete ? 'Complete' : 'Partial',
            <button className="bare" onClick={() => c.play(x.recording)}>
              <Play /> Play
            </button>,
          ])}
        />
      ) : (
        <State busy={busy} error={error} />
      )}
      <Pager offset={offset} count={data?.length || 0} size={30} set={set} />
    </Panel>
  )
}
