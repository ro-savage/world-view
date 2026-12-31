import { match, type Policy } from './types'

type View = {
  v: 1
  id: string
  version: number
  at: number
  nav: string
  route: string
  page?: string
  tab?: string
  parent?: string
  token?: string
  score?: number
}
type Client = {
  url: string
  policy: Policy
  view: View
  elapsed: number
  send: (endpoint: string, data: unknown) => void
  valid: () => boolean
}
export type Analytics = (c: Client) => {
  start: () => void
  set: (values: Record<string, string>) => void
  flush: () => void
  track: (kind: string, label: string) => void
  stop: (drop: boolean) => void
  link: () => void
}
export type Replay = (
  c: Client,
  token: string,
  score: number,
) => Promise<((drop?: boolean) => void) | undefined>
type Modules = { analytics?: Analytics; replay?: Replay }
declare global {
  interface Window {
    __worldView?: { url: string; register: (plugin: Modules) => void }
  }
}

// Bundled into both entry points. Only the first script installs the navigation
// and consent handlers. Each module attaches once, in either loading order.
export function install(plugin: Modules) {
  const script = document.currentScript as HTMLScriptElement | null
  const site = script?.dataset.site
  if (!script?.src || !site || !/^[-\w.]{1,64}$/.test(site) || site === '.' || site === '..') return
  const origin = new URL(script.src).origin
  const url = origin + '/wv/' + site + '/'
  if (window.__worldView) {
    if (window.__worldView.url === url) window.__worldView.register(plugin)
    return
  }
  const key = 'wv:' + site,
    uuid = () => crypto.randomUUID(),
    now = Date.now
  function read(k: string, local = true) {
    try {
      return (local ? localStorage : sessionStorage).getItem(key + k)
    } catch {
      return null
    }
  }
  function write(k: string, v: string, local = true) {
    try {
      const storage = local ? localStorage : sessionStorage
      if (v) storage.setItem(key + k, v)
      else storage.removeItem(key + k)
      return read(k, local) === (v || null)
    } catch {
      return false
    }
  }
  const gpc = () => Boolean((navigator as any).globalPrivacyControl)
  let off = read(':off') === '1'
  let policy: Policy,
    version = 0,
    current: Client | undefined,
    analytics: ReturnType<Analytics> | undefined
  let stop: ((drop?: boolean) => void) | undefined,
    capturing = false
  let replayScore = 100
  let start = 0,
    lastActivity = 0,
    path = location.pathname
  const modules: Modules = {}
  function send(endpoint: string, data: unknown) {
    void fetch(url + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      referrerPolicy: 'no-referrer',
      credentials: 'omit',
      keepalive: true,
      body: JSON.stringify(data),
    }).catch(() => {})
  }
  function recognition() {
    if (!policy.recognize) return
    const [id, created] = (read('') || '').split(',')
    if (id && now() - Number(created) < 90 * 86400000 && write('', id + ',' + created)) return id
    const fresh = uuid()
    if (write('', fresh + ',' + now())) return fresh
  }
  // Replay-only storage rotates independently of 90-day analytics recognition.
  function sample() {
    const [time, score, session] = (read(':sample') || '').split(',')
    const fresh =
      !session || now() - Number(time) >= 1800000 || !Number.isInteger(+score) || +score < 0 || +score >= 100
    const id = fresh ? uuid() : session,
      value = fresh ? Math.floor(Math.random() * 100) : +score
    if (write(':sample', [now(), value, id].join(','))) {
      if (fresh && !modules.analytics) {
        write(':prev', '', false)
        write(':tab', '', false)
      }
      return { value, id }
    }
  }
  function attach() {
    const c = current
    if (!c || !c.valid()) return
    const v = c.view
    const m = match(policy, path)
    if (!m) return
    const sampling =
      modules.replay && policy.replay && (modules.analytics || m.rate > 0) ? sample() : undefined
    const joining = !!analytics && v.score === undefined
    if (modules.analytics && !analytics) v.token = recognition()
    if (v.token || sampling) {
      if (!v.tab) {
        const newTab =
          v.nav === 'document' &&
          (!!window.opener ||
            (!document.referrer &&
              !['reload', 'back_forward'].includes(
                (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type,
              )))
        v.tab = (!newTab && read(':tab', false)) || uuid()
        v.parent = (!newTab && read(':prev', false)) || undefined
        write(':tab', v.tab, false)
        write(':prev', v.id, false)
      }
      if (v.token && sampling && m.rate > 0) v.score = sampling.value
    }
    if (modules.analytics && !analytics) {
      analytics = modules.analytics(c)
      if (v.token && policy.dimensions) window.dispatchEvent(new Event('worldview:ready'))
      analytics?.start()
    } else if (joining && v.score !== undefined) analytics?.link()
    if (!modules.replay || capturing || !sampling || sampling.value >= m.rate) return
    replayScore = sampling.value
    capturing = true
    const activeCapture = { ...c, valid: () => capturing && c.valid() }
    modules
      .replay(activeCapture, sampling.id, sampling.value)
      .then((fn) => {
        if (activeCapture.valid()) stop = fn
        else fn?.(true)
      })
      .catch(() => {})
  }
  function register(plugin: Modules) {
    if (plugin.analytics && !modules.analytics) modules.analytics = plugin.analytics
    else if (plugin.replay && !modules.replay) modules.replay = plugin.replay
    else return
    attach()
  }
  window.__worldView = { url, register }
  register(plugin)
  function end(drop = false) {
    stop?.(drop)
    stop = undefined
    capturing = false
    analytics?.stop(drop)
    analytics = undefined
    current = undefined
  }
  function begin(nav: string) {
    if (current || off || !policy?.enabled || !crypto.randomUUID) return
    path = location.pathname
    const route = match(policy, path)
    if (!route || (!modules.analytics && !route.rate)) write(':prev', '', false)
    if (!route) return
    const id = uuid()
    lastActivity = now()
    current = {
      url,
      policy,
      send,
      elapsed: start ? performance.now() - start : 0,
      valid: () => !off && current?.view.id === id && path === location.pathname,
      view: { id, v: 1, version, nav, at: lastActivity, route: route.route, page: route.page },
    }
    start = 0
    attach()
  }
  function disable(forget = false) {
    const token = read('')?.split(',')[0],
      session = read(':sample')?.split(',')[2]
    off = true
    end(true)
    write(':off', '1')
    if (forget && (token || session)) send('forget', { token, session })
    write('', '')
    write(':sample', '')
    write(':prev', '', false)
    write(':tab', '', false)
  }
  window.WorldView = {
    off: () => disable(),
    forget: () => disable(true),
    on: () => {
      write(':off', '0')
      location.reload()
    },
    page: () => {
      end()
      begin('route')
    },
    view: () => (current?.view.token ? current.view.id : undefined),
    set: (values) => {
      if (current?.view.token && current.valid()) analytics?.set(values)
    },
    track: (kind, label) => {
      if (['search', 'custom', '404', 'click'].includes(kind)) analytics?.track(kind, label)
    },
  }
  if (off) return
  addEventListener('storage', (e) => {
    if (e.key === key + ':off' && e.newValue === '1') {
      off = true
      end(true)
    }
  })
  for (const k of ['pointerdown', 'scroll', 'pointermove', 'touchstart', 'click', 'change'])
    addEventListener(
      k,
      () => {
        if (!current) return
        if (now() - lastActivity >= 1800000) {
          end()
          begin('restore')
        }
        lastActivity = now()
      },
      { passive: true, capture: true },
    )
  setInterval(() => {
    if (current && !document.hidden && now() - lastActivity < 30000) {
      if (capturing || current.view.score !== undefined) sample()
      analytics?.flush()
    }
  }, 10000)
  addEventListener('visibilitychange', () => {
    if (!document.hidden && now() - lastActivity < 1800000) lastActivity = now()
  })
  addEventListener('pagehide', () => end())
  addEventListener('pageshow', (e) => {
    if (e.persisted) begin('restore')
  })
  function boundary() {
    filterHistory = false
    end()
    if (!start) start = performance.now()
  }
  function route() {
    begin('route')
  }
  document.addEventListener('turbo:before-visit', () => {
    if (policy?.turbo) boundary()
  })
  document.addEventListener('turbo:before-render', () => {
    if (policy?.turbo) boundary()
  })
  document.addEventListener('turbo:load', () => {
    if (policy?.turbo && !current && start) route()
  })
  // Only an explicitly marked same-document update can retain the view.
  // Apply the destination's own denial rules and sample to active capture.
  let filterHistory = false
  function filterChange(marked: boolean) {
    if (!marked || !policy?.turbo || !current) return false
    const next = match(policy, location.pathname)
    if (!next) return false
    if (capturing && replayScore >= next.rate) {
      stop?.(true)
      stop = undefined
      capturing = false
    }
    path = location.pathname
    filterHistory = true
    return true
  }
  addEventListener('popstate', (event) => {
    if (path !== location.pathname) {
      if (filterChange(event.state?.wvFilter === true || (filterHistory && !event.state?.turbo))) return

      boundary()
      if (!policy?.turbo) requestAnimationFrame(route)
    }
  })
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method]
    history[method] = function (...args: Parameters<History['pushState']>) {
      const old = location.pathname,
        result = original.apply(this, args)
      if (old !== location.pathname) {
        if (filterChange(args[0]?.wvFilter === true)) return result
        boundary()
        if (!policy?.turbo) requestAnimationFrame(route)
      }
      return result
    }
  }
  async function config() {
    const r = await fetch(url + 'config', { credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!r.ok) throw Error()
    const c = await r.json()
    if (c.policy.host !== location.hostname || (c.policy.collector || location.origin) !== origin)
      throw Error()
    if (gpc() && c.policy.respect_gpc !== false) {
      off = true
      end(true)
      throw Error('Site honours Global Privacy Control')
    }
    return c
  }
  setInterval(() => {
    if (!off && !document.hidden)
      void config()
        .then((c) => {
          if (c.version !== version) {
            end(true)
            policy = c.policy
            version = c.version
          }
        })
        .catch(() => stop?.(true))
  }, 60000)
  void config()
    .then((c) => {
      policy = c.policy
      version = c.version
      // Defer tags can run while readyState is already interactive. Wait for
      // the declared analytics entry so the initial snapshot links to its page.
      const pending =
        modules.replay &&
        !modules.analytics &&
        Array.from(document.scripts).find(
          (el) =>
            el.dataset.site === site &&
            el.src &&
            new URL(el.src).origin === origin &&
            new URL(el.src).pathname === '/wv/worldview.js',
        )
      if (pending && document.readyState !== 'complete') {
        const ready = () => begin('document')
        pending.addEventListener('load', ready, { once: true })
        pending.addEventListener('error', ready, { once: true })
        addEventListener('load', ready, { once: true })
      } else if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', () => begin('document'), { once: true })
      else begin('document')
    })
    .catch(() => {})
}
