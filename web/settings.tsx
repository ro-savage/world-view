import { useState, useEffect } from 'react'
import { DimensionEditor } from './dimensions'
import { match, type Policy } from './types'
import { Panel, Table, Pick, useData, Tabs, type Ctx, type Row, stamp } from './ui'
import { Plus, Trash2 } from 'lucide-react'
export function Settings({ ctx: c }: { ctx: Ctx }) {
  const [p, set] = useState<Policy>(c.settings.policy),
    [path, preview] = useState('/'),
    [route, add] = useState('')
  const [actor, user] = useState(''),
    [role, choose] = useState('analyst'),
    [issued, token] = useState('')
  const edit = (x: Partial<Policy>) => set({ ...p, ...x })
  let result
  try {
    const url = new URL(path, 'https://' + p.host)
    if (url.hostname === p.host) result = match(p, url.pathname)
  } catch {}
  const submit = async () => {
    try {
      await c.api('settings', { version: c.settings.version, policy: p }, 'PUT')
      c.reload()
      c.alert('Site policy saved')
    } catch (e: any) {
      c.alert(e.message)
    }
  }
  return (
    <>
      {c.admin && <SearchConsole ctx={c} />}
      <Installation ctx={c} policy={p} edit={edit} submit={submit} />
      <Panel
        title="Collection & replay"
        tools={
          <button className="primary" onClick={submit}>
            Save policy
          </button>
        }
      >
        <div className="pad">
          <div className="fields">
            <label>
              Allowed hostname
              <input value={p.host} onChange={(e) => edit({ host: e.target.value })} />
            </label>
            <label>
              Release
              <input value={p.release} onChange={(e) => edit({ release: e.target.value })} />
            </label>
            <label>
              Default replay %
              <input
                value={p.rate}
                type="number"
                min="0"
                max="100"
                onChange={(e) => edit({ rate: +e.target.value })}
              />
            </label>
          </div>
          <div className="tools">
            {(['enabled', 'recognize', 'replay', 'turbo', 'respect_gpc'] as const).map((k, i) => (
              <label className="toggle" key={k}>
                <input type="checkbox" checked={p[k]} onChange={(e) => edit({ [k]: e.target.checked })} />
                {
                  [
                    'Collection',
                    '90-day recognition',
                    'Record replay',
                    'Turbo navigation',
                    'Honour Global Privacy Control',
                  ][i]
                }
              </label>
            ))}
          </div>
          <DimensionEditor definitions={p.dimensions} change={(dimensions) => edit({ dimensions })} />
          <h3>Public numeric IDs</h3>
          <p>
            Keep individual page paths alongside their route totals. Only select routes with public numeric
            content IDs.
          </p>
          {Object.keys(p.routes)
            .filter((r) => r.split('/').filter((part) => part === ':id').length === 1)
            .map((r) => (
              <label className="inline" key={r}>
                <input
                  type="checkbox"
                  checked={p.numeric_pages?.includes(r) ?? false}
                  onChange={(e) =>
                    edit({
                      numeric_pages: e.target.checked
                        ? [...(p.numeric_pages || []), r]
                        : p.numeric_pages?.filter((key) => key !== r),
                    })
                  }
                />
                {r}
              </label>
            ))}
          <h3>Reviewed routes</h3>
          <p>
            Use :id for a public path segment. Unknown routes are skipped. Denials take priority over
            percentages.
          </p>
          {Object.entries(p.routes).map(([key, v]) => (
            <div key={key} className="rule">
              <span className="mono">{key}</span>
              <input
                type="number"
                min={0}
                max={100}
                aria-label={key + ' rate'}
                placeholder="Default"
                value={v ?? ''}
                onChange={(e) =>
                  edit({ routes: { ...p.routes, [key]: e.target.value === '' ? null : +e.target.value } })
                }
              />
              %
              <button
                className="bare"
                onClick={() => {
                  const routes = { ...p.routes }
                  delete routes[key]
                  edit({ routes, numeric_pages: p.numeric_pages?.filter((r) => r !== key) })
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <div className="tools">
            <input placeholder="/events/:id" value={route} onChange={(e) => add(e.target.value)} />
            <button
              disabled={!route.startsWith('/') || route in p.routes}
              onClick={() => {
                edit({ routes: { ...p.routes, [route]: 0 } })
                add('')
              }}
            >
              <Plus /> Add route
            </button>
          </div>
          <label>
            Never record these path prefixes
            <List value={p.deny} set={(deny) => edit({ deny })} />
          </label>
          <label>
            Preview a URL
            <input value={path} onChange={(e) => preview(e.target.value)} />
          </label>
          <code>
            {result && p.enabled
              ? (result.page || result.route) + ' · ' + result.rate + '% replay'
              : 'No collection'}
          </code>
          <details>
            <summary>Approved data & replay appearance</summary>
            {(['codes', 'domains', 'ignore', 'pages', 'classes', 'words'] as const).map((k, i) => (
              <label key={k}>
                {
                  [
                    'Action and marketing codes',
                    'Referring and outbound domains',
                    'Ignored referrers',
                    'Public paths to preserve',
                    'Reviewed CSS classes',
                    'Reviewed public text',
                  ][i]
                }
                <List value={p[k]} set={(v) => edit({ [k]: v })} />
              </label>
            ))}
            <label>
              Reviewed CSS
              <textarea rows={8} value={p.css} onChange={(e) => edit({ css: e.target.value })} />
            </label>
          </details>
          <button className="primary" onClick={submit}>
            Save policy
          </button>
        </div>
      </Panel>
      {c.site.role === 'owner' && (
        <Panel title="Scoped API keys">
          <div className="pad">
            <div className="tools">
              <input placeholder="Key name" value={actor} onChange={(e) => user(e.target.value)} />
              <Pick options={['analyst', 'reviewer', 'stats', 'server', 'admin']} value={role} set={choose} />
              <button
                onClick={async () => {
                  try {
                    const v = await c.api('grants/' + encodeURIComponent(actor), { role }, 'PUT')
                    token(v.key)
                  } catch (e: any) {
                    c.alert(e.message)
                  }
                }}
              >
                Issue key
              </button>
            </div>
            {issued && <code>Copy once · {issued}</code>}
          </div>
          <Table
            cols={['Key', 'Scope', '']}
            rows={(c.settings.data.grants || []).map((g: Row) => [
              g.actor,
              g.role,
              <button
                onClick={async () => {
                  if (confirm('Revoke ' + g.actor + '?')) {
                    await c.api('grants/' + g.actor, undefined, 'DELETE')
                    c.reload()
                  }
                }}
              >
                Revoke
              </button>,
            ])}
          />
        </Panel>
      )}
      <Panel title="Access log">
        <Table
          cols={['Time', 'Actor', 'Action', 'Subject']}
          rows={(c.settings.data.audit || []).map((r: Row) => [
            stamp(r.at, c.site.zone),
            r.actor,
            r.action,
            r.subject,
          ])}
        />
      </Panel>
    </>
  )
}
function List({ value, set }: { value: string[]; set: (v: string[]) => void }) {
  const [v, edit] = useState(value.join('\n'))
  return (
    <textarea
      rows={3}
      value={v}
      onChange={(e) => {
        edit(e.target.value)
        set(e.target.value.split('\n').filter(Boolean))
      }}
    />
  )
}

function Installation({
  ctx: c,
  policy: p,
  edit,
  submit,
}: {
  ctx: Ctx
  policy: Policy
  edit: (change: Partial<Policy>) => void
  submit: () => void
}) {
  const modes = ['Same origin', 'Subdomain', 'Central server']
  const local = ['localhost', '127.0.0.1'].includes(p.host)
  const suffix = local ? 'localhost' : p.host
  const [mode, choose] = useState(() =>
    !p.collector ? modes[0] : new URL(p.collector).hostname.endsWith('.' + suffix) ? modes[1] : modes[2],
  )
  const [bundle, select] = useState(p.replay ? 'Both' : 'Analytics only')
  const proxy = mode === modes[0],
    sub = mode === modes[1]
  const [central, setCentral] = useState(
    mode === modes[2]
      ? p.collector!
      : local
        ? 'http://' + (p.host === 'localhost' ? '127.0.0.1' : 'localhost') + ':' + location.port
        : location.origin,
  )
  const [subdomain, setSubdomain] = useState(
    sub
      ? p.collector!
      : local
        ? 'http://analytics.localhost:' + location.port
        : 'https://analytics.' + p.host,
  )
  const change = (next: string) => {
    choose(next)
    edit({
      collector: next === modes[0] ? '' : next === modes[1] ? subdomain : central,
      website_origin:
        next === modes[0] ? '' : p.website_origin || (local ? 'http://' + p.host + ':' + location.port : ''),
    })
  }
  const endpoint = p.collector || ''
  let valid = proxy
  if (!proxy)
    try {
      const url = new URL(endpoint)
      valid =
        url.origin === endpoint &&
        (url.protocol === 'https:' ||
          (url.protocol === 'http:' && /^(127\.0\.0\.1|(.+\.)?localhost)$/.test(url.hostname))) &&
        (!sub || url.hostname.endsWith('.' + suffix))
    } catch {}
  const changed =
    endpoint !== (c.settings.policy.collector || '') ||
    (p.website_origin || '') !== (c.settings.policy.website_origin || '')
  const files =
    bundle === 'Both'
      ? ['worldview', 'worldview-rp']
      : bundle === 'Analytics only'
        ? ['worldview']
        : ['worldview-rp']
  const snippet = files
    .map(
      (file) =>
        `<script defer crossorigin="anonymous" referrerpolicy="no-referrer" data-site="${c.site.site}" src="${endpoint}/wv/${file}.js"></script>`,
    )
    .join('\n')
  return (
    <Panel title="Installation">
      <div className="pad">
        <Tabs options={modes} value={mode} set={change} />
        <p>
          {proxy
            ? 'Forward the public World View paths through ' + p.host + '.'
            : sub
              ? 'Point an analytics subdomain at World View and configure HTTPS for that hostname.'
              : 'Use the HTTPS address of your World View collector. No changes to website routing are needed.'}
        </p>
        {!proxy && (
          <div className="fields">
            <label>
              Collector origin
              <input
                type="url"
                value={endpoint}
                onChange={(e) => {
                  const v = e.target.value.trim().replace(/\/$/, '')
                  ;(sub ? setSubdomain : setCentral)(v)
                  edit({ collector: v })
                }}
              />
            </label>
            <label>
              Website origin
              <input
                type="url"
                value={p.website_origin || ''}
                placeholder={'https://' + p.host}
                onChange={(e) => edit({ website_origin: e.target.value.trim().replace(/\/$/, '') })}
              />
            </label>
          </div>
        )}
        {!valid && (
          <p className="error">
            Use a secure {sub ? 'subdomain of ' + p.host : 'collector origin'} without a path.
          </p>
        )}
        {changed && (
          <div className="tools">
            <button className="primary" disabled={!valid} onClick={submit}>
              Save policy
            </button>{' '}
            Save before installing the updated tags.
          </div>
        )}
        <h3>Scripts</h3>
        <Tabs options={['Analytics only', 'Replay only', 'Both']} value={bundle} set={select} />
        <p>
          {bundle === 'Replay only'
            ? 'Record sampled pages without sending analytics or creating a visitor history.'
            : bundle === 'Both'
              ? 'Link recorded pages to recognised analytics sessions.'
              : 'Measure traffic and performance without loading a recorder.'}
        </p>
        {bundle !== 'Analytics only' && !p.replay && (
          <p className="info">Recording is disabled. Enable replay and review route rates below.</p>
        )}
        {valid && (
          <>
            <code className="snippet">{snippet}</code>
            <div className="tools">
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(snippet)
                    c.alert('Copied installation code')
                  } catch {
                    c.alert('Select and copy the code above')
                  }
                }}
              >
                Copy code
              </button>
              Paste into the document head.
            </div>
          </>
        )}
        {c.demo && (
          <a
            href={c.site.site === 'journal' ? 'http://localhost:7340/lab/other/' : '/lab/'}
            target="_blank"
            rel="noreferrer"
          >
            Open synthetic test site ↗
          </a>
        )}
      </div>
    </Panel>
  )
}

function SearchConsole({ ctx: c }: { ctx: Ctx }) {
  const [result, setResult] = useState(() => new URLSearchParams(location.search).get('search'))
  const [pending, setPending] = useState(false)
  const [revision, update] = useState(0)
  const [message, setMessage] = useState('')
  const { data, error } = useData<Row>(() => c.api('search-console'), [revision], 15000)
  useEffect(() => {
    if (result) history.replaceState(null, '', location.pathname + location.hash)
  }, [result])
  async function action(method: string, body?: Row) {
    setPending(true)
    setResult(null)
    setMessage('')
    try {
      const response = await c.api('search-console', body, method)
      if (method === 'POST') return location.assign(response.url)
      update((x) => x + 1)
      c.alert(method === 'PUT' ? 'Search Console connected. Import started.' : 'Search Console disconnected.')
    } catch (e: any) {
      setMessage(e.message)
    } finally {
      setPending(false)
    }
  }
  const properties: string[] = data?.properties || []
  return (
    <Panel title="Google Search Console" caption="Read-only access. Search Console dates use Pacific time.">
      <div className="pad">
        {error && <p className="error">{error}</p>}
        {message && (
          <p role="alert" className="error">
            {message}
          </p>
        )}
        {result === 'failed' && (
          <p role="alert">Google authorisation failed or expired. Check API access and try again.</p>
        )}
        {result === 'missing' && (
          <p role="alert">
            No matching property for {c.site.host}. Choose a Google account with access to the domain or its
            root URL.
          </p>
        )}
        {result === 'cancelled' && <p>Authorisation cancelled. Your connection is unchanged.</p>}
        {data &&
          (data.file ? (
            <p>Managed by server configuration.</p>
          ) : (
            <>
              {data.account && (
                <>
                  <p>
                    Connected to <strong>{data.account}</strong> · Generative results{' '}
                    {data.generative ? 'on' : 'off'} · Search queries {data.queries ? 'on' : 'off'}
                  </p>
                  <p>
                    {data.refreshed
                      ? 'Last successful import ' + stamp(data.refreshed, c.site.zone)
                      : 'Waiting for the first successful import.'}
                  </p>
                  {data.failed > 0 && (
                    <p role="alert">
                      {data.failed} failed days. Retry the dates in SEO &amp; GEO or reconnect if Google
                      access expired.
                    </p>
                  )}
                  <div className="tools">
                    <button onClick={() => c.go('SEO & GEO')}>View SEO &amp; GEO</button>
                    <button
                      disabled={pending}
                      onClick={() => {
                        if (
                          confirm(
                            'Stop future imports and remove the saved token? Past reports will remain. You can revoke access separately in your Google account.',
                          )
                        )
                          void action('DELETE')
                      }}
                    >
                      Disconnect
                    </button>
                  </div>
                </>
              )}
              {!data.configured ? (
                <p>Configure WV_SEARCH_KEY on the server to enable Search Console imports.</p>
              ) : properties.length ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const form = new FormData(e.currentTarget)
                    void action('PUT', {
                      account: form.get('account'),
                      generative: form.has('generative'),
                      queries: form.has('queries'),
                      days: Number(form.get('days')),
                    })
                  }}
                >
                  <div className="fields">
                    <label>
                      Search Console property
                      <select name="account">
                        {properties.map((p) => (
                          <option key={p}>{p}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Initial import
                      <select name="days" defaultValue="28">
                        {[7, 28, 90].map((n) => (
                          <option key={n} value={n}>
                            Last {n} days
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="tools">
                    <label className="toggle">
                      <input type="checkbox" name="generative" defaultChecked /> Include generative AI results
                    </label>
                    <label className="toggle">
                      <input type="checkbox" name="queries" /> Include search queries
                    </label>
                  </div>
                  <p>
                    Query text can include personal information. Enabling it stores all terms Google returns
                    and makes them visible to report viewers.
                  </p>
                  <button disabled={pending} className="primary">
                    Start import
                  </button>
                </form>
              ) : (
                <>
                  {!data.account && (
                    <p>
                      Import search clicks, impressions, landing pages and generative AI results for{' '}
                      {c.site.host}. World View refreshes the last seven days daily.
                    </p>
                  )}
                  <button
                    disabled={pending}
                    className={data.account ? '' : 'primary'}
                    onClick={() => void action('POST', {})}
                  >
                    {data.account ? 'Reconnect Google Search Console' : 'Connect Google Search Console'}
                  </button>
                </>
              )}
            </>
          ))}
      </div>
    </Panel>
  )
}
