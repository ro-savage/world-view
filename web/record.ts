import { record } from '@rrweb/record'
import { tags, type Context } from './types'
window.wvCapture = ({
  id,
  token,
  segment,
  publicCopy,
  optionLabels,
  policy: p,
  url,
  version,
  valid,
}: Context) => {
  const start = performance.now(),
    frames: any[] = []
  let seq = 0,
    stopped = false,
    snapshot = false
  const classes = (s: string) =>
    String(s || '')
      .split(/\s+/)
      .map((c) => p.classes.indexOf(c))
      .filter((i) => i >= 0)
  const text = (s: string) => {
    const i = p.words.indexOf(s.trim())
    return i >= 0 ? i : undefined
  }
  const privateRegion =
    '[contenteditable],[role="textbox"],[data-wv-block],.rr-block,.rr-mask,[aria-live],[role="alert"],output,textarea,input'
  const controls = new Map<HTMLSelectElement, number[]>()
  function publicSelect(el: Element | null): el is HTMLSelectElement {
    return el instanceof HTMLSelectElement && !!el.closest('[data-wv-public]') && !el.closest(privateRegion)
  }
  function node(n: any): any {
    if (n.id < 1) return
    const out: any = {
      id: n.id,
      tag: n.type === 0 ? 0 : n.type === 1 ? 1 : n.type === 3 ? 2 : Math.max(0, tags.indexOf(n.tagName)) || 6,
    }
    if (n.type === 3) {
      const original = record.mirror.getNode(n.id)
      const parent = original?.parentElement
      if (original && parent && !parent.closest(privateRegion)) {
        const frozen = publicCopy.get(original)
        if (frozen !== undefined) out.copy = frozen
        else if (
          parent instanceof HTMLOptionElement &&
          publicSelect(parent.closest('select')) &&
          optionLabels.has(original.textContent || '')
        )
          out.copy = original.textContent
        else out.text = text(n.textContent)
      }
    }
    if (n.type === 2) {
      const element = record.mirror.getNode(n.id)
      if (element instanceof HTMLOptionElement && publicSelect(element.closest('select')) && element.selected)
        out.selected = true
      if (element instanceof HTMLSelectElement && publicSelect(element)) {
        if (element.multiple) out.multiple = true
        controls.set(element, [])
      }
      const c = classes(n.attributes?.class)
      if (c.length) out.classes = c
    }
    if (n.childNodes?.length) out.children = n.childNodes.map(node).filter(Boolean)
    return out
  }
  function syncSelections(initial = false) {
    if (!valid() || stopped) return
    for (const [el, previous] of controls) {
      if (!el.isConnected || !publicSelect(el)) {
        controls.delete(el)
        continue
      }
      const selected = Array.from(el.selectedOptions, (o) => record.mirror.getId(o)).filter((id) => id > 0)
      if (!initial && (selected.length !== previous.length || selected.some((id, i) => id !== previous[i]))) {
        const changes = Array.from(el.options, (o) => [record.mirror.getId(o), o.selected]).filter(
          ([id]) => Number(id) > 0,
        )
        if (changes.length && changes.length <= 4096) push({ kind: 'Selection', options: changes })
      }
      controls.set(el, selected)
    }
  }
  const selectionChanged = () => queueMicrotask(() => syncSelections())
  function push(change: any) {
    if (!snapshot || stopped) return
    frames.push({ ms: Math.min(1800000, Math.round(performance.now() - start)), change })
    if (frames.length > 120) flush()
  }
  function post(bytes: Uint8Array, keepalive: boolean) {
    if (bytes.length > 512000 || (stopped && seq === 0)) return
    void fetch(url + 'record', {
      method: 'POST',
      referrerPolicy: 'no-referrer',
      credentials: 'omit',
      body: bytes as BodyInit,
      keepalive: keepalive && bytes.length < 58000,
    }).catch(() => {})
  }
  function flush(final = false) {
    if (!frames.length || !valid() || seq >= 360) return
    const bytes = new TextEncoder().encode(
      JSON.stringify({ v: 2, id, token, segment, version, seq: seq++, frames: frames.splice(0) }),
    )
    if (!final && 'CompressionStream' in window) {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
      new Response(stream)
        .arrayBuffer()
        .then((buf) => {
          if (valid()) post(new Uint8Array(buf), false)
        })
        .catch(() => {})
    } else post(bytes, true)
  }
  const stop = record({
    blockSelector:
      'input,textarea,[contenteditable],[role="textbox"],output,[aria-live],[role="alert"],[data-wv-block],iframe,canvas,video,audio,script,style,svg,object,embed',
    maskAllInputs: true,
    maskInputFn: () => '',
    maskTextSelector: 'body *',
    maskTextFn: (s) => (p.words.includes(s.trim()) ? s.trim() : '•'),
    inlineStylesheet: false,
    recordCanvas: false,
    collectFonts: false,
    recordCrossOriginIframes: false,
    sampling: { mousemove: 120, scroll: 120, input: 'last' },
    slimDOMOptions: true,
    emit(e: any) {
      if (!valid() || stopped) return
      const d = e.data
      if (e.type === 2 && !snapshot) {
        snapshot = true
        push({
          kind: 'Snapshot',
          root: node(d.node),
          width: innerWidth,
          height: innerHeight,
          x: Math.round(scrollX),
          y: Math.round(scrollY),
        })
        syncSelections(true)
        setTimeout(() => flush(), 350)
        return
      }
      if (e.type !== 3 || !snapshot) return
      const pos = (kind: string, t: any) => push({ kind, id: t.id, x: Math.round(t.x), y: Math.round(t.y) })
      if (d.source === 0) {
        const add = d.adds
          .filter((a: any) => a.node.id > 0)
          .map((a: any) => [a.parentId, a.nextId, node(a.node)])
        const remove = d.removes.map((a: any) => [a.parentId, a.id])
        const cls = d.attributes
          .filter((a: any) => 'class' in a.attributes)
          .map((a: any) => [a.id, classes(a.attributes.class)])
        const texts = d.texts
          .filter((a: any) => text(a.value) !== undefined)
          .map((a: any) => [a.id, text(a.value)])
        if (add.length + remove.length + cls.length + texts.length)
          push({ kind: 'Patch', add, remove, classes: cls, text: texts })
        if (add.length || remove.length) selectionChanged()
      } else if (d.source === 3) pos('Scroll', d)
      else if (d.source === 2 && d.type === 2) pos('Click', d)
      else if (d.source === 1 && d.positions.length) pos('Move', d.positions.at(-1))
      else if (d.source === 4) push({ kind: 'Resize', width: d.width, height: d.height })
    },
  })
  document.addEventListener('change', selectionChanged)
  document.addEventListener('click', selectionChanged)
  addEventListener('popstate', selectionChanged)
  const timer = setInterval(() => {
    if (performance.now() - start >= 1799000 || seq >= 359) finish()
    else flush()
  }, 3000)
  function finish(drop = false) {
    if (stopped) return
    clearInterval(timer)
    document.removeEventListener('change', selectionChanged)
    document.removeEventListener('click', selectionChanged)
    removeEventListener('popstate', selectionChanged)
    controls.clear()
    stop?.()
    if (!drop && valid()) {
      push({ kind: 'End' })
      flush(true)
    }
    frames.length = 0
    stopped = true
  }
  return finish
}
