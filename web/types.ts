export type Policy = {
  host: string
  collector?: string
  website_origin?: string
  enabled: boolean
  recognize: boolean
  respect_gpc: boolean
  replay: boolean
  rate: number
  routes: Record<string, number | null>
  deny: string[]
  codes: string[]
  dimensions?: Record<string, { label: string; values: string[] }>
  domains: string[]
  ignore: string[]
  pages: string[]
  numeric_pages?: string[]
  classes: string[]
  words: string[]
  css: string
  release: string
  turbo: boolean
}
export function match(p: Policy, path: string) {
  if (!path.startsWith('/') || path.includes('%') || path.includes('\\') || path.includes('//')) return
  const parts = path.split('/')
  const candidates = Object.keys(p.routes).filter(
    (r) =>
      r.split('/').length === parts.length &&
      r.split('/').every((s, i) => s === parts[i] || (s === ':id' && /^[a-z0-9_-]{1,90}$/i.test(parts[i]))),
  )
  const route = candidates.sort((a, b) => a.split(':id').length - b.split(':id').length)[0]
  if (!route) return
  const numeric = p.numeric_pages?.includes(route)
  if (numeric && !route.split('/').every((part, i) => part !== ':id' || /^[1-9][0-9]{0,9}$/.test(parts[i])))
    return
  const denied =
    parts.some((x) =>
      /^(login|admin|account|payment|checkout|private|signin|sign-in|password|subscribe)$/i.test(x),
    ) ||
    p.deny.some(
      (d) =>
        d === '/' ||
        d.split('/').every((x, i) => x === parts[i] || (x === ':id' && !!parts[i])) ||
        path === d ||
        path.startsWith(d + '/') ||
        route === d ||
        route.startsWith(d + '/'),
    )
  return {
    route,
    page: numeric || p.pages.includes(path) ? path : undefined,
    rate: p.enabled && p.replay && !denied ? (p.routes[route] ?? p.rate) : 0,
  }
}
export const tags =
  'document doctype text html head body div main header footer nav section article aside span h1 h2 h3 h4 h5 h6 p a button ul ol li small strong em br hr table thead tbody tr th td label form fieldset legend b i time figure figcaption details summary code pre blockquote dl dt dd address sup sub mark input select option optgroup'.split(
    ' ',
  )
export type Context = {
  id: string
  token: string
  version: number
  url: string
  policy: Policy
  segment?: { route: string; page?: string; tab?: string; parent?: string; at: number; score: number }
  publicCopy: WeakMap<Node, string>
  optionLabels: Set<string>
  valid: () => boolean
}
declare global {
  interface Window {
    WorldView?: {
      off: () => void
      on: () => void
      set: (values: Record<string, string>) => void
      track: (kind: string, key: string) => void
      view: () => string | undefined
      page: () => void
      forget: () => void
    }
    wvCapture?: (c: Context) => (drop?: boolean) => void
  }
}
