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
  pageName,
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
  const standalone = only && !Object.keys(c.filters).length && ['owner', 'reviewer'].includes(c.site.role)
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
      {standalone && !s.sessions && <Standalone ctx={c} />}
      {(!standalone || s.sessions > 0) && (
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
                <PageLabel ctx={c} path={x.landing} />,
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
      {standalone && s.sessions > 0 && <Standalone ctx={c} />}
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
type ReplayProps = { ctx: Ctx; id: string; fromHistory: boolean; close: () => void }
type Chapter = {
  id: string
  page: string
  tab: string
  at: string
  duration: number
  available: boolean
  complete: boolean
}
type Command = { index: number; offset: number; playing: boolean; serial: number }
function clock(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
export function Replay(props: ReplayProps) {
  const { data, error, busy } = useData<Row>(() => props.ctx.api('replay/' + props.id), [props.id])
  if (!data)
    return (
      <Modal title="Session replay" close={props.close} wide>
        <State error={error} busy={busy} />
      </Modal>
    )
  const segments: Chapter[] = data.segments
  let duration = 0
  const pages = segments
    .filter((s) => s.available)
    .map((s) => {
      const start = duration
      duration += s.duration
      return { ...s, start }
    })
  if (!pages.length)
    return (
      <Modal title="Session replay" close={props.close} wide>
        <p>Recording no longer available.</p>
      </Modal>
    )
  return (
    <Timeline
      {...props}
      initial={data}
      pages={pages}
      duration={duration}
      gaps={segments.length - pages.length}
    />
  )
}
type Page = Chapter & { start: number }
function Timeline({
  ctx: c,
  close,
  id,
  initial,
  fromHistory,
  pages,
  duration,
  gaps,
}: ReplayProps & {
  initial: Row
  pages: Page[]
  duration: number
  gaps: number
}) {
  const [speed, setSpeed] = useState(1)
  const [skip, setSkip] = useState(true)
  // History links cue a specific page. The session list always starts at the beginning.
  const [command, setCommand] = useState<Command>(() => ({
    index: fromHistory
      ? Math.max(
          0,
          pages.findIndex((p) => p.id === id),
        )
      : 0,
    offset: 0,
    playing: false,
    serial: 0,
  }))
  const [time, setTime] = useState(pages[command.index].start)
  const [loaded, setLoaded] = useState<{ id: string; clicks: number[] }>()
  const { index, playing } = command
  const here = pages[index]
  const ready = loaded?.id === here.id
  function jump(position: number, play = playing) {
    const i = pages.findLastIndex((p) => p.start <= position)
    setTime(position)
    setCommand((prev) => ({
      index: i,
      offset: position - pages[i].start,
      playing: play && position < duration,
      serial: prev.serial + 1,
    }))
  }
  function update(message: Row) {
    if (message.command !== command.serial) return
    if (message.finished) {
      const next = pages[index + 1]
      jump(next ? next.start : duration, Boolean(next))
    } else if (playing) setTime(here.start + Math.min(here.duration, Math.max(0, message.time)))
  }
  const tabs = [...new Set(pages.map((p) => p.tab))]
  return (
    <Modal title={'Session replay · ' + pageName(c, here.page)} close={close} wide>
      <div className="replay-meta">
        <span>
          Page {index + 1} of {pages.length} · {stamp(here.at, c.site.zone)}
          {tabs.length > 1 && ' · Tab ' + (tabs.indexOf(here.tab) + 1)}
          {!here.complete && ' · Partial page'}
          {gaps > 0 && ' · ' + gaps + ' unrecorded ' + (gaps === 1 ? 'page' : 'pages') + ' skipped'}
        </span>
        {pages.length > 1 && (
          <select aria-label="Replay page" value={index} onChange={(e) => jump(pages[+e.target.value].start)}>
            {pages.map((p, i) => (
              <option key={p.id} value={i}>
                {clock(p.start)} · {i + 1}. {pageName(c, p.page)}
                {!p.complete ? ' · partial' : ''}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="replay-screen">
        {pages.slice(index, index + (ready ? 2 : 1)).map((p, i) => (
          <Clip
            key={p.id}
            ctx={c}
            page={p}
            initial={p.id === id ? initial : undefined}
            command={i === 0 ? command : null}
            speed={speed}
            skip={skip}
            loaded={setLoaded}
            update={update}
          />
        ))}
      </div>
      <div className="replay-track">
        <input
          aria-label="Seek"
          className="slider"
          type="range"
          min={0}
          max={duration}
          value={time}
          aria-valuetext={clock(time) + ' of ' + clock(duration)}
          onChange={(e) => jump(+e.target.value)}
        />
        {pages.slice(1).map((p) => (
          <i key={p.id} style={{ left: (p.start / duration) * 100 + '%' }} />
        ))}
      </div>
      <div className="tools">
        <button
          className="primary"
          disabled={!ready && !playing}
          onClick={() => jump(time >= duration ? 0 : time, !playing)}
        >
          {playing ? <Pause /> : <Play />}
          {playing ? 'Pause' : time >= duration ? 'Replay' : 'Play'}
        </button>
        <span className="replay-time">
          {clock(time)} / {clock(duration)}
        </span>
        <select aria-label="Playback speed" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
          {[1, 2, 4, 8].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
        <label className="inline">
          <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> Skip idle
        </label>
        <button
          className="danger right"
          onClick={async () => {
            if (confirm('Delete the recording of this page permanently? Other recorded pages will remain.')) {
              try {
                await c.api('replay/' + here.id, undefined, 'DELETE')
                close()
                c.reload()
              } catch (e: any) {
                c.alert(e.message)
              }
            }
          }}
        >
          <Trash2 /> Delete page
        </button>
      </div>
      {ready && loaded.clicks.length > 0 && (
        <div className="tools">
          {loaded.clicks.map((ms, i) => (
            <button key={i} onClick={() => jump(here.start + Math.max(0, ms - 100), false)}>
              Click · {clock(here.start + ms)}
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}

// Each page needs its own isolated rrweb node map and versioned styles.
// Keep the next iframe paused and mounted so a transition only swaps visibility.
function Clip({
  ctx: c,
  page,
  initial,
  command,
  speed,
  skip,
  loaded,
  update,
}: {
  ctx: Ctx
  page: Page
  initial?: Row
  command: Command | null
  speed: number
  skip: boolean
  loaded: (v: { id: string; clicks: number[] }) => void
  update: (message: Row) => void
}) {
  const [retry, again] = useState(0)
  const { data, error } = useData<Row>(
    () => (initial ? Promise.resolve(initial) : c.api('replay/' + page.id + '?clip=true')),
    [page.id, retry],
  )
  const active = command !== null
  const [port, connect] = useState<MessagePort>()
  const channel = useRef<MessagePort | null>(null)
  useEffect(() => () => channel.current?.close(), [])
  useEffect(() => {
    if (port)
      port.onmessage = ({ data }) => {
        if (command) update(data)
      }
  }, [port, command, update])
  useEffect(() => {
    if (!port || !active || !data) return
    loaded({
      id: page.id,
      clicks: data.frames
        .filter((f: Row) => f.change.kind === 'Click')
        .slice(0, 24)
        .map((f: Row) => f.ms),
    })
  }, [port, active, data, page.id, loaded])
  useEffect(() => {
    port?.postMessage({ speed, skip })
  }, [port, speed, skip])
  useEffect(() => {
    if (!port) return
    port.postMessage(
      command
        ? { play: command.playing, time: command.offset, command: command.serial }
        : { play: false, time: 0 },
    )
  }, [port, command])
  if (error)
    return command ? (
      <div className="empty" role="alert">
        {error}
        <button onClick={() => again(retry + 1)}>Retry</button>
      </div>
    ) : null
  if (!data) return command ? <State busy /> : null
  return (
    <iframe
      className="player"
      title={command ? 'Recording' : 'Next recorded page'}
      aria-hidden={!command}
      style={{ visibility: command ? 'visible' : 'hidden' }}
      src="/player.html"
      ref={(el) => {
        el?.setAttribute('credentialless', '')
      }}
      onLoad={(e) => {
        channel.current?.close()
        const ch = new MessageChannel()
        channel.current = ch.port1
        ch.port1.onmessage = ({ data: d }) => {
          if (d.connected) ch.port1.postMessage({ frames: data.frames, manifest: data.manifest })
          if (d.ready) connect(ch.port1)
        }
        e.currentTarget.contentWindow?.postMessage({}, location.origin, [ch.port2])
      }}
    />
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
