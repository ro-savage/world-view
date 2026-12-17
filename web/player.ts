import { Replayer } from '@rrweb/replay'
import { tags } from './types'
let player: Replayer | undefined
let channel: MessagePort
let duration = 0,
  playing = false,
  command = 0
const root = document.getElementById('screen')!
function open(data: any) {
  const { frames, manifest: m } = data,
    events: any[] = []
  const attrs = (indices: number[] = []) => ({ class: indices.map((i) => m.classes[i]).join(' ') })
  function node(n: any): any {
    if (n.tag === 1) return { type: 1, id: n.id, name: 'html', publicId: '', systemId: '' }
    if (n.tag === 2) return { type: 3, id: n.id, textContent: n.copy ?? m.words[n.text] ?? '•••' }
    const childNodes = (n.children || []).map(node)
    if (n.tag === 0) return { type: 0, id: n.id, childNodes }
    return {
      type: 2,
      id: n.id,
      childNodes,
      tagName: tags[n.tag] || 'div',
      attributes: {
        ...attrs(n.classes),
        ...(n.selected ? { selected: '' } : {}),
        ...(n.multiple ? { multiple: '' } : {}),
      },
    }
  }
  let width = 0,
    height = 0
  for (const { ms, change: c } of frames) {
    // The session index uses elapsed time from the start of capture.
    const timestamp = 1000 + (c.kind === 'Snapshot' ? 0 : ms)
    const emit = (type: number, data: any) => events.push({ type, data, timestamp })
    const inc = (source: number, data: any) => emit(3, { source, ...data })
    const { id, x, y } = c
    switch (c.kind) {
      case 'Snapshot':
        width = c.width
        height = c.height
        emit(4, { href: 'about:blank', width, height })
        emit(2, { node: node(c.root), initialOffset: { left: x, top: y } })
        break
      case 'Click':
        inc(2, { id, x, y, type: 2 })
        break
      case 'Scroll':
        inc(3, { id, x, y })
        break
      case 'Move':
        inc(1, { positions: [{ id, x, y, timeOffset: 0 }] })
        break
      case 'Resize':
        inc(4, { width: c.width, height: c.height })
        break
      case 'Patch':
        inc(0, {
          adds: c.add.map(([parentId, nextId, n]: any) => ({ parentId, nextId, node: node(n) })),
          removes: c.remove.map(([parentId, id]: any) => ({ parentId, id })),
          texts: c.text.map(([id, t]: any) => ({ id, value: m.words[t] ?? '•••' })),
          attributes: c.classes.map(([id, cls]: any) => ({ id, attributes: attrs(cls) })),
        })
        break
      case 'Selection':
        inc(0, {
          adds: [],
          removes: [],
          texts: [],
          attributes: c.options.map(([id, chosen]: [number, boolean]) => ({
            id,
            attributes: { selected: chosen ? '' : null },
          })),
        })
        break
      case 'End':
        emit(1, {})
        break
    }
  }
  duration = Math.max(1000, events.at(-1).timestamp - 1000)
  events.push({ type: 1, data: {}, timestamp: 1000 + duration })
  const resize = () => {
    const scale = Math.min(innerWidth / width, innerHeight / height, 1)
    root.style.transform = 'scale(' + scale + ')'
    root.style.width = width + 'px'
    root.style.height = height + 'px'
  }
  const styles = new CSSStyleSheet()
  styles.replaceSync(m.css || 'body{font:16px system-ui}')
  player = new Replayer(events, {
    root,
    skipInactive: true,
    showWarning: false,
    mouseTail: false,
    insertStyleRules: Array.from(styles.cssRules, (r) => r.cssText),
    blockClass: 'wvblocked',
  })
  player.on('resize' as any, (d: any) => {
    width = d.width
    height = d.height
    resize()
  })
  player.on('finish' as any, () => {
    if (!playing) return
    playing = false
    channel.postMessage({ time: duration, playing, finished: true, command })
  })
  resize()
  window.onresize = resize
  player.pause(0)
  channel.postMessage({ ready: true, duration })
  setInterval(() => {
    if (playing) channel.postMessage({ time: player!.getCurrentTime(), playing, command })
  }, 100)
}
addEventListener('message', (e) => {
  if (e.source !== parent || channel || !e.ports[0]) return
  channel = e.ports[0]
  channel.onmessage = ({ data: d }) => {
    if (d.frames) {
      open(d)
      return
    }
    if (!player) return
    if (d.speed) player.setConfig({ speed: d.speed })
    if (d.skip !== undefined) player.setConfig({ skipInactive: d.skip })
    if (d.play !== undefined) {
      command = d.command
      playing = d.play
      if (playing) player.play(d.time >= duration ? 0 : d.time)
      else player.pause(Math.max(1, d.time))
      channel.postMessage({ time: d.time, playing, command })
    }
  }
  channel.postMessage({ connected: true })
})
