import { createRoot } from 'react-dom/client'
import { useMemo, useState, useEffect, type ReactNode } from 'react'
import {
  Activity,
  UserCog,
  CalendarDays,
  ChevronDown,
  ChevronsUpDown,
  Compass,
  FileText,
  Funnel,
  Globe2,
  LayoutDashboard,
  LogOut,
  Menu,
  MousePointer2,
  PlaySquare,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Target,
  Users,
  X,
  Clock3,
  Bookmark,
  ChartNoAxesCombined,
} from 'lucide-react'
import './app.css'
import { dimensionLabel } from './dimensions'
import { Period, selection, reportHash, dimensions } from './period'
import { type Ctx, type Row, Panel, State, Modal, Pick, Table, day, short, totals, useData, n } from './ui'
import { Overview } from './overview'
import { Sessions, History, Replay, Live } from './history'
import { Visitors, Goals, Content, Sources, Performance, Marketing } from './reports'
import { Settings } from './settings'
import { Login, UsersDialog, request } from './access'
const icons = {
  Overview: LayoutDashboard,
  'Real time': Radio,
  Acquisition: Compass,
  Content: FileText,
  Audience: Users,
  Performance: Activity,
  Goals: Target,
  'SEO & GEO': Search,
  'Google Ads': MousePointer2,
  Sessions: Clock3,
  Replays: PlaySquare,
  Archive: ChartNoAxesCombined,
  Settings: Settings2,
}
const slug = (page: string) => page.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const dashboardPath = (site: string, page: string) => '/sites/' + encodeURIComponent(site) + '/' + slug(page)

function readRoute(path = location.pathname + location.hash) {
  const query = new URLSearchParams(location.search)
  const match = /^\/sites\/([\w.-]+)\/([a-z-]+)$/.exec(path.split('#')[0])
  return {
    hash: path.includes('#') ? path.slice(path.indexOf('#')) : '',
    site: match?.[1] || query.get('site') || '',
    page: query.has('search')
      ? 'Settings'
      : Object.keys(icons).find((name) => slug(name) === match?.[2]) || 'Overview',
  }
}
function initialRoute() {
  // Restore a local dashboard path and its report fragment after Google sign-in.
  try {
    const path = sessionStorage.getItem('wv-return')
    sessionStorage.removeItem('wv-return')
    if (path && location.pathname === '/' && !location.search) return readRoute(path)
  } catch {}
  return readRoute()
}

function App() {
  const [auth, setAuth] = useState<Row>(),
    [me, setMe] = useState<Row | null>(),
    [error, msg] = useState(''),
    [route, setRoute] = useState(initialRoute),
    [add, newSite] = useState(false),
    [team, manage] = useState(false)
  function navigate(site: string, page: string, hash = '') {
    const path = dashboardPath(site, page) + hash
    if (path !== location.pathname + location.hash) history.pushState(null, '', path)
    setRoute({ site, page, hash })
  }
  useEffect(() => {
    const restore = () => {
      setRoute(readRoute())
      newSite(false)
      manage(false)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  async function loadSites() {
    try {
      setAuth(await request('sites'))
      msg('')
    } catch (e: any) {
      msg(e.message)
    }
  }
  useEffect(() => {
    let active = true,
      first = true
    const check = async () => {
      try {
        const { user } = await request('me')
        if (!active) return
        setMe(user)
        if (!user) {
          setAuth(undefined)
          manage(false)
          newSite(false)
          first = true
          return
        }
        if (first) {
          first = false
          await loadSites()
        }
      } catch {
        if (active) setMe(null)
      }
    }
    void check()
    window.addEventListener('focus', check)
    window.addEventListener('wv-access', check)
    const timer = setInterval(check, 60000)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('wv-access', check)
    }
  }, [])
  async function leave() {
    try {
      await request('logout', {}, 'POST')
      location.replace('/')
    } catch {
      window.alert('Could not sign out. Please try again.')
    }
  }
  if (me === undefined) return null
  if (!me) return <Login />
  if (!auth)
    return error ? (
      <div className="gate">
        <button onClick={loadSites}>Retry</button>
      </div>
    ) : null
  const users =
    me.role === 'admin' ? (
      <button onClick={() => manage(true)}>
        <UserCog />
        Users
      </button>
    ) : null
  const sites: Row[] = auth.sites.filter((s: Row) => !['stats', 'server'].includes(s.role))
  const current: Row | undefined =
    sites.find((s) => s.site === route.site) ||
    (auth.demo ? sites.find((s) => s.site === 'events') : undefined) ||
    sites[0]
  const modal = (
    <Modal title="Register a website" close={() => newSite(false)}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          try {
            await request('sites', {
              site: f.get('site'),
              zone: f.get('zone'),
              policy: {
                host: f.get('host'),
                enabled: true,
                recognize: false,
                routes: { '/': 0 },
                domains: [
                  'google.com',
                  'google.co.nz',
                  'chatgpt.com',
                  'claude.ai',
                  'bing.com',
                  'perplexity.ai',
                  'gemini.google.com',
                  'copilot.microsoft.com',
                  'linkedin.com',
                  'facebook.com',
                  'youtube.com',
                ],
                codes: ['google', 'email', 'cpc', 'newsletter'],
              },
            })
            await loadSites()
            navigate(String(f.get('site')), 'Overview')
            newSite(false)
          } catch (e: any) {
            msg(e.message)
          }
        }}
      >
        <label>
          Site ID
          <input required name="site" pattern="[a-z0-9_-]+" placeholder="events-nz" />
        </label>
        <label>
          Hostname
          <input name="host" required placeholder="example.org" />
        </label>
        <label>
          Reporting timezone
          <input required name="zone" defaultValue="Pacific/Auckland" />
        </label>
        <p>
          Starts with page-only measurement on /. Review your routes and recognition settings before
          installation.
        </p>
        <button className="primary">Register site</button>
        <p className="error">{error}</p>
      </form>
    </Modal>
  )
  return (
    <>
      {current ? (
        <Dashboard
          key={current.site}
          site={current}
          sites={sites}
          page={route.page}
          hash={route.hash}
          navigate={navigate}
          demo={auth.demo}
          add={() => newSite(true)}
          leave={leave}
          users={users}
          email={me.email}
        />
      ) : (
        <div className="gate">
          <div>
            <Logo />
            <button onClick={() => newSite(true)}>Register your first site</button>
            {users}
            <button onClick={leave}>Sign out</button>
          </div>
        </div>
      )}
      {add && modal}
      {team && me.role === 'admin' && <UsersDialog me={me} close={() => manage(false)} />}
    </>
  )
}
function Logo() {
  return (
    <div className="logo">
      <img src="/mark.svg" alt="" />
      World View
    </div>
  )
}
function Dashboard({
  site,
  sites,
  page,
  hash,
  navigate,
  demo,
  add,
  leave,
  users,
  email,
}: {
  users: ReactNode
  email: string
  site: Row
  sites: Row[]
  page: string
  hash: string
  navigate: (site: string, page: string, hash?: string) => void
  demo: boolean
  add: () => void
  leave: () => void
}) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: site.zone }).format(new Date())
  const params = new URLSearchParams(hash.slice(1))
  const heat = page === 'Content' ? params.get('heatmap') || '' : ''
  params.delete('heatmap')
  const reportParams = params.toString()
  const { range, filters } = useMemo(() => selection('#' + reportParams, today), [reportParams, today])
  const bookmark = reportHash(range, filters, today)
  const heatLink = (path: string) =>
    path ? bookmark + (bookmark ? '&' : '#') + 'heatmap=' + encodeURIComponent(path) : bookmark
  const currentLink = heatLink(heat)
  const filter = (next: Row) => navigate(site.site, page, reportHash(range, next, today))
  const [menu, toggle] = useState(false),
    [popup, show] = useState(''),
    [revision, bump] = useState(0),
    [person, inspect] = useState(''),
    [recording, play] = useState(''),
    [notice, alert] = useState('')
  const [dimension, select] = useState('channel')
  const api = (path: string, body?: any, method?: string) => request(site.site + '/' + path, body, method)
  const reload = () => bump((v) => v + 1)
  const go = (next: string, extra: Row = {}) => {
    navigate(site.site, next, reportHash(range, { ...filters, ...extra }, today))
    toggle(false)
    show('')
    window.scrollTo(0, 0)
  }
  const { data: settings, error } = useData<Row>(() => api('settings'), [revision])
  const {
    data: report,
    busy,
    error: problem,
  } = useData<Row>(
    () => api('report', { ...range, filters }),
    [range, filters, revision],
    ['Overview', 'Performance'].includes(page) && range.end === today ? 30000 : 0,
  )
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => alert(''), 4500)
      return () => clearTimeout(id)
    }
  }, [notice])
  const apply = (d: string, v: string) => {
    filter({ ...filters, [d]: v })
    show('')
    window.scrollTo(0, 0)
  }
  const c: Ctx = {
    admin: Boolean(users),
    site,
    settings: settings!,
    report: report!,
    range,
    filters,
    apply,
    go,
    api,
    reload,
    inspect,
    play,
    demo,
    alert,
  }
  const title = (s: Row) =>
    demo && s.site === 'events' ? 'techevents.co.nz' : demo && s.site === 'journal' ? 'fieldnotes.nz' : s.host
  useEffect(() => {
    const path = dashboardPath(site.site, page)
    if (location.pathname + location.hash !== path + currentLink) {
      const callback = new URLSearchParams(location.search).get('search')
      history.replaceState(
        null,
        '',
        path + (callback ? '?search=' + encodeURIComponent(callback) : '') + currentLink,
      )
    }
    document.title = page + ' · ' + title(site) + ' · World View'
    toggle(false)
    show('')
    inspect('')
    play('')
  }, [site.site, page, currentLink])
  const dateLabel =
    range.end === today && range.start === day(today, -6)
      ? 'Last 7 days'
      : range.end === today && range.start === today
        ? 'Today'
        : short(range.start) + ' – ' + short(range.end)
  const controls = !['Settings', 'Real time'].includes(page)
  const filterable = controls && !['SEO & GEO', 'Google Ads', 'Archive'].includes(page)
  const navs = (names: string[]) =>
    names.map((name) => {
      const Icon = icons[name as keyof typeof icons]
      return (
        <a
          key={name}
          href={dashboardPath(site.site, name) + bookmark}
          className={page === name ? 'selected' : ''}
          aria-current={page === name ? 'page' : undefined}
          onClick={(e) => {
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
            e.preventDefault()
            go(name)
          }}
        >
          <Icon />
          {name}
        </a>
      )
    })
  const saved = settings?.data.saved || []
  const save = async (kind: string, data: Row) => {
    const name = prompt(kind === 'segment' ? 'Segment name' : 'Annotation')
    if (name)
      try {
        await api('saved', { name, kind, data })
        show('')
        reload()
      } catch (e: any) {
        alert(e.message)
      }
  }
  const close = () => show('')
  const content = () => {
    if (error || !settings) return <State error={error} busy={!error} />
    if (page === 'Settings') return <Settings ctx={c} key={revision} />
    if (page === 'Real time') return <Live key={revision} ctx={c} />
    if (!report) return <State busy={busy} error={problem} />
    if (
      !totals(report).views &&
      ['Overview', 'Acquisition', 'Content', 'Audience', 'Performance'].includes(page)
    )
      return (
        <Panel title="No measured views">
          <div className="pad">
            <p>
              There are no matching observations for these dates. Check the last receipt or review the
              installation.
            </p>
            <div className="tools">
              <button onClick={() => go('Real time')}>Check real time</button>
              <button onClick={() => go('Settings')}>Installation</button>
            </div>
          </div>
        </Panel>
      )
    switch (page) {
      case 'Acquisition':
        return <Sources ctx={c} />
      case 'Content':
        return <Content ctx={c} heat={heat} openHeat={(path) => navigate(site.site, page, heatLink(path))} />
      case 'Audience':
        return <Visitors ctx={c} />
      case 'Performance':
        return <Performance ctx={c} />
      case 'Goals':
        return <Goals ctx={c} />
      case 'Sessions':
      case 'Replays':
        return <Sessions key={page + bookmark} ctx={c} only={page === 'Replays'} />
      case 'Google Ads':
      case 'SEO & GEO':
        return <Marketing key={page} ctx={c} ads={page === 'Google Ads'} />
      case 'Archive':
        return (
          <>
            <Panel
              title="Monthly totals"
              caption="Distinct counts for entire calendar months. Choose dates that include the first of the month."
            >
              <Table
                cols={['Month', 'Browsers', 'Sessions', 'Views', 'Returning']}
                rows={(report.monthly || []).map((r: Row) => [
                  r.month_start.slice(0, 7),
                  n(r.totals.browsers),
                  n(r.totals.sessions),
                  n(r.totals.views),
                  n(r.totals.repeat_visit),
                ])}
              />
            </Panel>
            <Panel
              title="Historical daily totals"
              caption="Finalised before detail expiry. Daily browser counts cannot be added across days."
            >
              <Table
                cols={['Date', 'Browsers', 'Sessions', 'Views', 'Returning']}
                rows={(report.archive || []).map((r: Row) => [
                  r.day,
                  n(r.totals.browsers),
                  n(r.totals.sessions),
                  n(r.totals.views),
                  n(r.totals.repeat_visit),
                ])}
              />
            </Panel>
          </>
        )
      default:
        return <Overview ctx={c} />
    }
  }
  return (
    <div className="shell">
      {menu && <div className="shade" onClick={() => toggle(false)} />}
      <aside className={menu ? 'open' : ''}>
        <Logo />
        <button className="site" onClick={() => show('sites')}>
          <span className="avatar">{title(site)[0].toUpperCase()}</span>
          <span>{title(site)}</span>
          <ChevronsUpDown />
        </button>
        <nav>
          <h4>Analytics</h4>
          {navs(['Overview', 'Real time', 'Acquisition', 'Content', 'Audience', 'Performance', 'Goals'])}
          <h4>Search & ads</h4>
          {navs(['SEO & GEO', 'Google Ads'])}
          <h4>Explore</h4>
          {navs(['Sessions', 'Replays', 'Archive'])}
        </nav>
        <div className="sidefoot">
          {navs(['Settings'])}
          {users}
          <small title={email}>{email}</small>
          <button onClick={leave}>
            <LogOut />
            Sign out
          </button>
        </div>
      </aside>
      <main>
        <div className="mobile">
          <button className="bare" aria-label="Open menu" onClick={() => toggle(true)}>
            <Menu />
          </button>
          <Logo />
        </div>
        <div className="crumb">
          <Globe2 />
          {title(site)}
          <span>/</span>
          {page}
          {demo && <span className="demo">Synthetic data</span>}
          <button className="bare right" onClick={reload} aria-label="Refresh">
            <RefreshCw />
          </button>
        </div>
        <div className="headline">
          <h1>{page}</h1>
          <div className="tools">
            {filterable &&
              !['Replays', 'Sessions'].includes(page) &&
              ['owner', 'reviewer'].includes(site.role) && (
                <button onClick={() => go('Replays')}>
                  <PlaySquare />
                  Watch replays
                </button>
              )}
            {filterable && (
              <button onClick={() => show('filter')}>
                <SlidersHorizontal /> Filters
              </button>
            )}
            {controls && (
              <button onClick={() => show('dates')}>
                <CalendarDays />
                {dateLabel}
                <ChevronDown />
              </button>
            )}
          </div>
        </div>
        {filterable && Object.keys(filters).length > 0 && (
          <div className="tools">
            {Object.entries(filters).map(([d, v]) => (
              <button
                key={d}
                className="filter"
                onClick={() => {
                  const next = { ...filters }
                  delete next[d]
                  filter(next)
                }}
              >
                {dimensionLabel(settings?.policy.dimensions, d)} · {v}
                <X />
              </button>
            ))}
            <button className="bare" onClick={() => filter({})}>
              Reset
            </button>
            <button className="bare" onClick={() => save('segment', filters)}>
              <Bookmark /> Save
            </button>
          </div>
        )}
        {range.end === today && controls && page !== 'SEO & GEO' && page !== 'Google Ads' && (
          <p className="info">
            Includes today. {range.compare !== 'none' ? 'The comparison stops at the same local time.' : ''}
            {page === 'Overview' ? ' Updates every 30 seconds.' : ''}
          </p>
        )}
        {content()}
        {['Overview', 'Real time', 'Audience', 'Sessions'].includes(page) && (
          <small>
            Locations are approximate ·{' '}
            <a href="https://db-ip.com" rel="noopener noreferrer" target="_blank">
              IP Geolocation by DB-IP
            </a>
          </small>
        )}
        {report && filterable && (
          <details className="definitions">
            <summary>Coverage & metric definitions</summary>
            <p>
              Site dates in {site.zone}. Counts reflect received views. Missing dates can mean no visits or a
              collection gap. A session ends after 30 minutes of inactivity. Browser counts use site-specific
              recognition. A bounce has one view and no engagement goal. Active time is measured in visible,
              recently active intervals. Report filters include matching sessions and their pages. The trend
              counts distinct browsers per day.
            </p>
            <p>
              {n(totals(report).anonymous)} unrecognised views · Exclusions{' '}
              {Object.entries(report.exclusions || {})
                .map(([k, v]) => k + ' ' + v)
                .join(', ') || 'none reported'}
            </p>
          </details>
        )}
      </main>
      {popup === 'sites' && (
        <Modal title="Websites" close={close} wide>
          <Portfolio range={range} />
          {sites.map((s) => (
            <button
              key={s.site}
              className="option"
              onClick={() => {
                navigate(s.site, page)
                close()
                toggle(false)
              }}
            >
              <Globe2 />
              {title(s)} <small>{s.site}</small>
            </button>
          ))}
          {site.role === 'owner' && (
            <button
              onClick={() => {
                close()
                add()
              }}
            >
              <Plus /> Website
            </button>
          )}
        </Modal>
      )}
      {popup === 'dates' && (
        <Period
          range={range}
          today={today}
          zone={site.zone}
          comparison={filterable}
          close={close}
          apply={(r) => {
            navigate(site.site, page, reportHash(r, filters, today))
            close()
          }}
        />
      )}
      {popup === 'filter' && (
        <Modal title="Filter sessions" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              apply(dimension, String(new FormData(e.currentTarget).get('value')))
            }}
          >
            <label>
              Dimension
              <select value={dimension} onChange={(e) => select(e.target.value)}>
                {dimensions.map((d) => (
                  <option key={d}>{d}</option>
                ))}
                {Object.keys(settings?.policy.dimensions || {}).flatMap((key) =>
                  ['custom:' + key, 'browser:' + key].map((d) => (
                    <option key={d} value={d}>
                      {dimensionLabel(settings?.policy.dimensions, d)}
                    </option>
                  )),
                )}
              </select>
            </label>
            <label>
              {dimension === 'without' ? 'Exclude channel' : 'Equals'}
              {settings?.policy.dimensions?.[dimension.split(':')[1]] ? (
                <select name="value" required key={dimension}>
                  {settings.policy.dimensions[dimension.split(':')[1]].values.map((v: string) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              ) : (
                <input
                  key={dimension}
                  name="value"
                  list="values"
                  required
                  placeholder="Select or enter a value"
                />
              )}
              <datalist id="values">
                {(report?.breakdown || [])
                  .filter((b: Row) => b.dimension === (dimension === 'without' ? 'channel' : dimension))
                  .map((b: Row) => (
                    <option key={b.label}>{b.label}</option>
                  ))}
                {dimension === 'goal' &&
                  report?.goals?.map((g: Row) => <option key={g.name}>{g.name}</option>)}
              </datalist>
            </label>
            <button className="primary">Apply filter</button>
          </form>
          <h3>Saved segments</h3>
          {saved
            .filter((s: Row) => s.kind === 'segment')
            .map((s: Row) => (
              <button
                key={s.name}
                className="option"
                onClick={() => {
                  filter(s.data)
                  close()
                }}
              >
                <Funnel />
                {s.name}
              </button>
            ))}
          <button onClick={() => save('note', { day: range.end })}>Annotate {short(range.end)}</button>
        </Modal>
      )}
      {person && <History ctx={c} id={person} close={() => inspect('')} />}
      {recording && (
        <Replay
          key={recording}
          ctx={c}
          id={recording}
          fromHistory={Boolean(person)}
          close={() => {
            play('')
            inspect('')
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
function Portfolio({ range }: { range: Row }) {
  const { data, error, busy } = useData<Row[]>(() => request('portfolio', range), [range])
  if (!data) return <State busy={busy} error={error} />
  const sum = (key: string) => n(data.reduce((v, r) => v + r[key], 0))
  return (
    <>
      <p>
        {short(range.start)} – {short(range.end)} · Local dates per site. Browser counts are summed across
        sites.
      </p>
      <Table
        cols={['Site', 'Browsers', 'Sessions', 'Views']}
        rows={[
          ...data.map((r) => [r.site, n(r.browsers), n(r.sessions), n(r.views)]),
          [<b>All sites</b>, sum('browsers'), sum('sessions'), sum('views')],
        ]}
      />
      <h3>Switch site</h3>
    </>
  )
}
createRoot(document.getElementById('app')!).render(<App />)
