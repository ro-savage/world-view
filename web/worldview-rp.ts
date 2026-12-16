import { install } from './client'
let load: Promise<void> | undefined
install({
  replay: async ({ url, policy, view, valid }, session, score) => {
    if (!load)
      load = new Promise((ok, fail) => {
        const el = document.createElement('script')
        el.referrerPolicy = 'no-referrer'
        el.crossOrigin = 'anonymous'
        el.src = new URL('/wv/record.js', url).href
        el.async = true
        el.onload = () => ok()
        el.onerror = () => {
          load = undefined
          fail()
        }
        document.head.append(el)
      })
    await load
    if (!valid()) return
    const { id, version, token, route, page, tab, parent, at } = view
    return window.wvCapture?.({
      url,
      policy,
      id,
      version,
      valid,
      token: token || session,
      segment: token ? undefined : { route, page, tab, parent, at, score },
    })
  },
})
