import { useEffect, useState, type ReactNode } from 'react'
import {
  X,
  ChevronRight,
  ArrowDown,
  ArrowUp,
  Search,
  MousePointer2,
  Users,
  Mail,
  Megaphone,
  Globe2,
  Sparkles,
  FileText,
  ExternalLink,
  Monitor,
  Smartphone,
  Tablet,
} from 'lucide-react'
export type Row = Record<string, any>
export type Ctx = {
  admin: boolean
  site: Row
  settings: Row
  report: Row
  range: Row
  filters: Row
  apply: (d: string, v: string) => void
  go: (page: string, extra?: Row) => void
  api: (path: string, body?: any, method?: string) => Promise<any>
  reload: () => void
  inspect: (browser: string) => void
  play: (id: string) => void
  demo: boolean
  alert: (msg: string) => void
}
export const n = (v?: number, d = 0) =>
  v == null ? '—' : v.toLocaleString('en-NZ', { maximumFractionDigits: d })
export const pct = (v: number, d: number) => (d ? n((100 * v) / d, 1) + '%' : '—')
export const money = (v: number, c: string) =>
  v == null ? '—' : new Intl.NumberFormat('en-NZ', { style: 'currency', currency: c }).format(v / 1e6)
export const sec = (s: number) =>
  s == null ? '—' : s < 60 ? n(s) + 's' : Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's'
export const timing = (m: string, v: number) =>
  v == null ? '—' : m === 'CLS' ? n(v, 3) : v >= 1000 ? n(v / 1000, 2) + ' s' : n(v) + ' ms'
export const day = (d: string, o = 0) => new Date(Date.parse(d) + o * 86400000).toISOString().slice(0, 10)
export const short = (date: string) =>
  new Date(date).toLocaleDateString('en-NZ', { timeZone: 'UTC', day: 'numeric', month: 'short' })
export const stamp = (date: string, z: string) =>
  date
    ? new Date(date).toLocaleString('en-NZ', {
        timeZone: z,
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'
export function useData<T = any>(
  load: () => Promise<T>,
  deps: any[],
  refreshMs = 0,
  refreshWhile?: (data: T) => boolean,
) {
  const [state, set] = useState<{ data?: T; error?: string; busy: boolean }>({ busy: true })
  useEffect(() => {
    let active = true,
      running = false,
      polling = true
    async function update() {
      if (running) return
      running = true
      try {
        const data = await load()
        polling = refreshWhile?.(data) ?? true
        if (active) set({ data, busy: false })
      } catch (e: any) {
        if (active) set({ error: e.message, busy: false })
      } finally {
        running = false
      }
    }
    set({ busy: true })
    void update()
    const refresh = () => {
      if (!document.hidden) void update()
    }
    const timer = refreshMs
      ? window.setInterval(() => {
          if (polling) refresh()
        }, refreshMs)
      : undefined
    if (refreshMs) document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [...deps, refreshMs])
  return state
}
export function Panel({
  title,
  tools,
  children,
  caption,
  cls = '',
}: {
  title?: ReactNode
  tools?: ReactNode
  children: ReactNode
  caption?: ReactNode
  cls?: string
}) {
  return (
    <section className={'panel ' + cls}>
      {(title || tools) && (
        <header>
          <h2>{title}</h2>
          {tools}
        </header>
      )}
      {children}
      {caption && <footer>{caption}</footer>}
    </section>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        close()
      }
    }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [close])
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className={'modal ' + (wide ? 'wide' : '')}>
        <header>
          <h2>{title}</h2>
          <button aria-label="Close" className="bare" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}
export function State({
  error,
  busy,
  message = 'No observations in this period',
}: {
  error?: string
  busy?: boolean
  message?: string
}) {
  return (
    <div className={'empty ' + (error ? 'error' : '')}>
      {busy ? (
        <>
          <i className="spin" /> Loading…
        </>
      ) : (
        error || message
      )}
    </div>
  )
}
export function Table({
  cols,
  rows,
  onClick,
  limit = 12,
}: {
  cols: string[]
  rows: ReactNode[][]
  onClick?: (i: number) => void
  limit?: number
}) {
  const [more, set] = useState(false)
  if (!rows.length) return <State />
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {cols.map((c, i) => (
                <th key={i}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, more ? undefined : limit).map((row, i) => (
              <tr
                key={i}
                className={onClick ? 'link' : ''}
                onClick={() => onClick?.(i)}
                tabIndex={onClick ? 0 : undefined}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.target === e.currentTarget) onClick?.(i)
                }}
              >
                {row.map((c, j) => (
                  <td key={j}>{c ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <button className="more" onClick={() => set(!more)}>
          {more ? 'Show less' : 'Show all ' + rows.length}
          <ChevronRight />
        </button>
      )}
    </>
  )
}
export function Tiles({ items }: { items: [string, ReactNode, ReactNode?][] }) {
  return (
    <div className="tiles">
      {items.map(([label, value, info]) => (
        <div key={label}>
          <span>{label}</span>
          <b>{value}</b>
          {info && <small>{info}</small>}
        </div>
      ))}
    </div>
  )
}
export function Tabs({
  options,
  value,
  set,
}: {
  options: string[]
  value: string
  set: (x: string) => void
}) {
  return (
    <div className="tabs">
      {options.map((o) => (
        <button key={o} className={value === o ? 'selected' : ''} onClick={() => set(o)}>
          {o}
        </button>
      ))}
    </div>
  )
}
export function Pick({
  options,
  value,
  set,
}: {
  options: string[]
  value: string
  set: (x: string) => void
}) {
  return (
    <select value={value} onChange={(e) => set(e.target.value)}>
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  )
}
export function Change({ cur, prev, invert = false }: { cur: number; prev: number; invert?: boolean }) {
  if (!prev || cur == null) return <small>—</small>
  const up = cur >= prev
  return (
    <small className={'badge ' + (up !== invert ? 'good' : 'bad')}>
      {up ? <ArrowUp /> : <ArrowDown />}
      {n(Math.abs(cur / prev - 1) * 100, 1)}%
    </small>
  )
}
const icons: Record<string, any> = {
  'Organic search': Search,
  'Direct / unknown': MousePointer2,
  Social: Users,
  Email: Mail,
  'Paid search': Megaphone,
  'AI assistants': Sparkles,
  Referral: Globe2,
  Desktop: Monitor,
  Mobile: Smartphone,
  Tablet,
}
export const palettes = ['#12846f', '#527fc9', '#8d69cc', '#d08736', '#ce647c', '#41889f', '#71934c']
export function SymbolIcon({ label, i = 0 }: { label: string; i?: number }) {
  const Icon = icons[label] || (label.startsWith('/') ? FileText : Globe2),
    color = label.startsWith('/') ? '#688099' : palettes[i % 7]
  return (
    <span className="symbol" style={{ color, background: color + '13' }}>
      <Icon />
    </span>
  )
}
export function Device({ tech }: { tech: Row }) {
  const Icon = icons[tech.device] || Monitor
  return (
    <span className="inline">
      <Icon />
      {tech.browser} · {tech.device}
    </span>
  )
}
export function breakdown(c: Ctx, d: string): Row[] {
  return (c.report.breakdown || []).filter((b: Row) => b.dimension === d)
}
export const totals = (r: Row, k = 1) => r.summary?.find((s: Row) => s.period === k) || {}
const regions = new Intl.DisplayNames(['en'], { type: 'region' })
export function locationLabel(code?: string) {
  return code && /^[A-Z]{2}$/.test(code) ? regions.of(code) || code : code || 'Unknown'
}
export function pageName(c: Ctx, path: string) {
  const titles = c.settings?.titles
  return titles && Object.hasOwn(titles, path) ? titles[path] : path
}
export function PageLabel({ ctx: c, path }: { ctx: Ctx; path: string }) {
  if (!path) return <>—</>
  const name = pageName(c, path)
  const link = /^\/(?!\/)[a-zA-Z0-9/_-]*$/.test(path) && !path.split('/').some((x) => x === '..' || x === '.')
  return (
    <span className="inline">
      {name !== path ? (
        <span className="page-name" title={name}>
          {name}
          <small>{path}</small>
        </span>
      ) : (
        path
      )}
      {link && (
        <a
          className="visit-page"
          href={'https://' + c.site.host + path}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={'Open ' + path}
          title={'Open ' + path}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <ExternalLink />
        </a>
      )}
    </span>
  )
}
export function Rank({
  ctx: c,
  title,
  options,
  compact = false,
}: {
  ctx: Ctx
  title: string
  options: string[]
  compact?: boolean
}) {
  const [dim, set] = useState(options[0])
  const items = breakdown(c, dim)
  const simple = compact || !totals(c.report).sessions
  const count = !totals(c.report).sessions || ['page', 'route'].includes(dim) ? 'views' : 'sessions'
  items.sort((a, b) => b[count] - a[count])
  const max = items[0]?.[count] || 1
  return (
    <Panel
      title={title}
      tools={options.length > 1 ? <Pick options={options} value={dim} set={set} /> : undefined}
    >
      <Table
        limit={compact ? 6 : 15}
        cols={
          simple
            ? [dim, count, 'Share']
            : [dim, 'Sessions', 'Browsers', 'Views', 'Returning', 'Active / view', 'With goal']
        }
        onClick={(i) => c.apply(dim, items[i].label)}
        rows={items.map((x, i) => [
          <span className="bar" style={{ backgroundSize: (100 * x[count]) / max + '% 100%' }}>
            <SymbolIcon label={x.label} i={i} />
            {['page', 'landing', 'exit'].includes(dim) ? (
              <PageLabel ctx={c} path={x.label} />
            ) : dim === 'country' ? (
              locationLabel(x.label)
            ) : (
              x.label
            )}
          </span>,
          ...(simple
            ? [n(x[count]), pct(x[count], totals(c.report)[count])]
            : [
                n(x.sessions),
                n(x.browsers),
                n(x.views),
                pct(x.repeat_visit, x.sessions),
                sec(x.active),
                n(x.converting),
              ]),
        ])}
      />
    </Panel>
  )
}
