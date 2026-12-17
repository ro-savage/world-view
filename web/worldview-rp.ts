import { install } from './client'
const entry = document.currentScript as HTMLScriptElement | null
const revision = entry?.src ? new URL(entry.src).searchParams.get('v') : null
let load: Promise<void> | undefined
// Never enrol an already edited document as a fresh source of public text
// (slow config, idle resume or bfcache). No values or timestamps are read.
const edited = new WeakSet<HTMLElement>()
function markEdited(event: Event) {
  if (document.body && !(event.target instanceof HTMLSelectElement)) edited.add(document.body)
}
for (const name of ['beforeinput', 'input', 'paste', 'compositionstart'])
  document.addEventListener(name, markEdited, true)
const blocked =
  'script,style,template,noscript,input,textarea,[contenteditable],[role="textbox"],[role="searchbox"],[data-wv-block],.rr-block,.rr-mask,[aria-live],[role="alert"],output,iframe,svg,object,canvas,video,audio,embed'

install({
  replay: async ({ url, policy, view, valid }, session, score) => {
    // Freeze reviewed text before the asynchronous recorder load. Later
    // text mutations may reflect a visitor's input and never gain approval.
    const publicCopy = new WeakMap<Node, string>()
    const optionLabels = new Set<string>()
    for (const root of document.querySelectorAll('[data-wv-public]')) {
      if (
        edited.has(document.body) ||
        root.closest(blocked) ||
        root.parentElement?.closest('[data-wv-public]')
      )
        continue
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (node instanceof Element)
            return node.matches(blocked) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
          return NodeFilter.FILTER_ACCEPT
        },
      })
      let node: Node | null
      while ((node = walker.nextNode())) {
        const copy = node.textContent?.replace(/\s+/g, ' ') ?? ''
        if (copy.length <= 16000) publicCopy.set(node, copy)
      }
    }
    // Optional fixed labels for dependent dropdowns populated after load.
    for (const el of document.querySelectorAll('script[type="application/json"][data-wv-options]')) {
      try {
        const labels = JSON.parse(el.textContent || '[]')
        if (Array.isArray(labels))
          for (const label of labels)
            if (typeof label === 'string' && label.length <= 256) optionLabels.add(label)
      } catch {
        /* An invalid list leaves dynamic labels masked. */
      }
    }
    if (!load)
      load = new Promise((ok, fail) => {
        const el = document.createElement('script')
        el.referrerPolicy = 'no-referrer'
        el.crossOrigin = 'anonymous'
        const asset = new URL('/wv/record.js', url)
        if (revision && /^[0-9]{1,8}$/.test(revision)) asset.searchParams.set('v', revision)
        el.src = asset.href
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
      publicCopy,
      optionLabels,
      token: token || session,
      segment: token ? undefined : { route, page, tab, parent, at, score },
    })
  },
})
