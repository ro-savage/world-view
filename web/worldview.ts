import { onCLS, onFCP, onINP, onLCP, onTTFB } from 'web-vitals'
import { install } from './client'

// Keep only approved choices in memory. An initial reading rides on the
// existing page packet. Turbo changes do not need a separate identity.
const lastValues = new Map<string, string>()
let lastReading = 0,
  sequence = 0
install({
  analytics: ({ policy, view, send, elapsed }) => {
    const { nav } = view,
      uuid = () => crypto.randomUUID(),
      now = Date.now
    const events: { id: string; kind: string; label: string; at: number }[] = []
    const metrics: { name: string; value: number; seq: number }[] = []
    const controller = new AbortController(),
      { signal } = controller
    let observer: IntersectionObserver | undefined,
      stopped = false,
      active = 0,
      last = document.hidden ? undefined : now()
    const seen = new Set<string>(),
      forms = new WeakSet<Element>()
    function source(initial: boolean) {
      const q = new URLSearchParams(initial ? location.search : '')
      const tag = (k: string, numeric = false) => {
        const val = q.get(k) || ''
        return policy.codes.includes(val) || (numeric && /^\d{1,20}$/.test(val)) ? val : ''
      }
      let domain = ''
      try {
        const ref = new URL(document.referrer).hostname.replace(/^www\./, '')
        if (
          initial &&
          ref !== location.hostname &&
          (policy.domains.includes(ref) || policy.ignore.includes(ref))
        )
          domain = ref
      } catch {}
      return {
        domain,
        source: tag('utm_source'),
        medium: tag('utm_medium'),
        campaign: tag('utm_campaign', true) || tag('utm_id', true),
        content: tag('utm_content', true),
        term: tag('utm_term'),
        group: tag('wv_group', true),
        paid: ['gclid', 'wbraid', 'gbraid'].some((x) => q.has(x)),
      }
    }

    const current = {
      source: source(nav === 'document'),
      width: Math.min(innerWidth, 65000),
      lang: /^[a-z]{2,3}$/.test(navigator.language.split('-')[0]) ? navigator.language.split('-')[0] : '',
      events,
      metrics,
    }
    // A view has one anonymous retry key, separate from replay. Never
    // reuse it across navigations or add a browser, tab or session key.
    const identity = view.token
      ? view
      : { ...view, id: uuid(), tab: undefined, parent: undefined, score: undefined }
    let dimensions: { at: number; seq: number; values: Record<string, string> } | undefined
    if (nav !== 'route' || now() - lastReading >= 1800000) lastValues.clear()
    let changed = true
    function flush() {
      if (stopped || !changed) return
      send('collect', { ...identity, ...current, dimensions, active: Math.floor(active / 1000) })
      dimensions = undefined
      events.length = 0
      metrics.length = 0
      changed = false
    }
    function countActive() {
      if (!view.token || last === undefined) return
      const time = now()
      const delta = time - last
      last = time
      // Keep the heartbeat's idle cutoff and only send new whole seconds.
      if (delta > 0 && delta <= 15000) {
        const before = Math.floor(active / 1000)
        active += delta
        if (Math.floor(active / 1000) > before) changed = true
      }
    }
    const api = {
      start: flush,
      set: (values: Record<string, string>) => {
        if (!view.token || stopped || !policy.dimensions || !values) return
        const time = now()
        for (const [name, definition] of Object.entries(policy.dimensions)) {
          const value = values[name]
          if (!definition.values.includes(value) || lastValues.get(name) === value) continue
          lastValues.set(name, value)
          if (!dimensions) {
            dimensions = { at: time, seq: ++sequence, values: {} }
            setTimeout(flush, 200)
          }
          dimensions.at = time
          dimensions.values[name] = value
          lastReading = time
          changed = true
        }
      },
      track: action,
      link: () => {
        changed = true
        flush()
      },
      flush: () => {
        countActive()
        flush()
      },
      stop: (drop: boolean) => {
        controller.abort()
        observer?.disconnect()
        if (!drop) api.flush()
        stopped = true
      },
    }
    function action(kind: string, label: string) {
      if (!view.token || stopped) return
      if (
        !policy.codes.includes(label) &&
        !policy.domains.includes(label) &&
        !['link', 'button', 'form', '25', '50', '75', '100', 'none', 'few', 'many', 'unknown'].includes(label)
      )
        return
      events.push({ id: uuid(), kind, label, at: now() })

      changed = true
      if (events.length >= 20) flush()
      else setTimeout(flush, 300)
    }
    if (nav === 'document') {
      const seq: Record<string, number> = {}
      const vital = ({ name, value }: { name: string; value: number }) => {
        if (stopped || !Number.isFinite(value) || value < 0) return
        const prior = metrics.findIndex((m) => m.name === name)
        if (prior >= 0) metrics.splice(prior, 1)
        metrics.push({ name, value, seq: (seq[name] = (seq[name] || 0) + 1) })
        changed = true
        if (document.hidden) queueMicrotask(flush)
        else setTimeout(flush, 250)
      }
      for (const fn of [onTTFB, onFCP, onLCP, onCLS, onINP]) {
        // Turbo can end a view without the document becoming hidden.
        try {
          fn(vital, { reportAllChanges: true })
        } catch {
          /* unsupported observer */
        }
      }
      const load = () =>
        setTimeout(() => {
          const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
          if (n?.loadEventEnd) vital({ name: 'Load', value: n.loadEventEnd })
        }, 1)
      if (document.readyState === 'complete') load()
      else addEventListener('load', load, { once: true, signal })
    } else if (elapsed) {
      current.metrics.push({ name: 'Route', value: elapsed, seq: 1 })
      changed = true
    }
    if (!view.token) return api
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (items) => {
          for (const e of items) {
            const k = e.target.getAttribute('data-wv')
            if (k && e.intersectionRatio >= 0.5 && !seen.has(k)) {
              seen.add(k)
              action('impression', k)
            }
          }
        },
        { threshold: 0.5 },
      )
      for (const el of document.querySelectorAll('[data-wv]')) observer.observe(el)
    }
    document.addEventListener(
      'click',
      (e) => {
        if (!current || !(e.target instanceof Element)) return

        const el = e.target.closest('[data-wv],a,button')
        if (!el || el.closest('[contenteditable],input,textarea,[data-wv-block]')) return
        const tag = el.getAttribute('data-wv') || ''
        let kind = 'click',
          label = el instanceof HTMLAnchorElement ? 'link' : 'button'
        if (el instanceof HTMLAnchorElement) {
          if (el.protocol === 'mailto:') kind = 'mail'
          else if (el.protocol === 'tel:') kind = 'phone'
          else if (el.hasAttribute('download') || /\.(pdf|zip|ics|csv)$/i.test(el.pathname)) kind = 'download'
          else if (el.hostname !== location.hostname) {
            kind = 'outbound'
            if (policy.domains.includes(el.hostname)) label = el.hostname
          }
        }
        action(kind, policy.codes.includes(tag) ? tag : label)
      },
      { capture: true, signal },
    )
    for (const event of ['focusin', 'submit', 'invalid'])
      document.addEventListener(
        event,
        (e) => {
          const form = e.target instanceof Element && e.target.closest('form')
          if (!form || !current) return
          if (event === 'focusin') {
            if (forms.has(form)) return
            forms.add(form)
          }
          action(event === 'focusin' ? 'form-start' : event, form.getAttribute('data-wv') || 'form')
        },
        { capture: true, signal },
      )
    addEventListener(
      'scroll',
      () => {
        if (!current) return
        const y = ((scrollY + innerHeight) / document.documentElement.scrollHeight) * 100
        for (const n of [25, 50, 75, 100])
          if (y >= n - 0.1 && !seen.has('#' + n)) {
            action('scroll', String(n))
            seen.add('#' + n)
          }
      },
      { passive: true, signal },
    )

    addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) {
          api.flush()
          last = undefined
        } else last = now()
      },
      { signal },
    )
    return api
  },
})
