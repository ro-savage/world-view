import { build } from 'esbuild'
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const read = (f) => readFile(f, 'utf8')
await mkdir('dist/public/wv', { recursive: true })
await mkdir('dist/lab', { recursive: true })
const bundle = async (entry, outfile) =>
  build({
    entryPoints: ['web/' + entry],
    outfile: 'dist/' + outfile + '.js',
    bundle: true,
    external: ['/inter.woff2'],
    format: 'iife',
    target: 'es2022',
    minify: true,
    jsx: 'automatic',
    legalComments: 'eof',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
await Promise.all([
  bundle('worldview.ts', 'public/wv/worldview'),
  bundle('worldview-rp.ts', 'public/wv/worldview-rp'),
  bundle('record.ts', 'public/wv/record'),
  bundle('player.ts', 'player'),
  bundle('lab.ts', 'lab/lab'),
  bundle('app.tsx', 'public/app'),
])
for (const f of ['index.html', 'mark.svg']) await copyFile('web/' + f, 'dist/public/' + f)
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'dist/public/inter.woff2',
)
const js = (await read('dist/player.js')).replace(/<\/script/gi, '<\\/script')
const hash = createHash('sha256').update(js).digest('base64')
const css = await read('node_modules/@rrweb/replay/dist/style.css')
await writeFile(
  'dist/public/player.html',
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:; script-src 'sha256-${hash}';style-src 'unsafe-inline';frame-src 'self' about:;base-uri 'none';form-action 'none'"><style>${css}body{margin:0;display:grid;place-items:center;height:100vh;overflow:hidden;background:#e3e8ec}#screen{position:absolute}iframe{border:0;pointer-events:none;background:white}</style><div id="screen"></div><script>${js}</script>`,
)
const style = (await read('sql/demo.sql')).split('$css$')[1]
const cards = [
  'Dev meetup',
  'Rust &amp; friends',
  'Design systems',
  'Data breakfast',
  'AI meetup',
  'Product night',
  'Open source',
  'Cloud summit',
]
  .map(
    (title, i) =>
      `<a class="card" href="/lab/detail/"><div class="date"><small>DEC</small>${17 + i}</div><div class="content"><strong>${title}</strong><div class="place">${['Auckland', 'Wellington', 'Christchurch'][i % 3]}</div></div><small>View event</small></a>`,
  )
  .join('')
const list = `<h1>Upcoming events</h1><input placeholder="Search"><div class="filters"><button class="chosen" data-city="">All cities</button><button data-city="Auckland" data-wv="city"><strong>Auckland</strong></button><button data-city="Wellington" data-wv="city">Wellington</button></div><section class="cards">${cards}</section>`
const detail =
  '<a href="/lab/">Back to events</a><h1>Dev meetup</h1><div class="card"><div class="content">Auckland</div><a href="https://tickets.invalid/" data-wv="tickets" class="action">Get tickets</a><button data-wv="calendar">Add to calendar</button></div>'
for (const path of ['', 'detail/', 'private/', 'other/']) {
  const site = path === 'other/' ? 'journal' : 'events'
  await mkdir('dist/lab/' + path, { recursive: true })
  await writeFile(
    'dist/lab/' + path + 'index.html',
    `<!doctype html><html><head><title>Tech Events</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>${style}</style><script defer src="/lab/lab.js"></script><script defer crossorigin="anonymous" referrerpolicy="no-referrer" data-site="${site}" src="/wv/worldview.js"></script><script defer crossorigin="anonymous" referrerpolicy="no-referrer" data-site="${site}" src="/wv/worldview-rp.js"></script></head><body><main><nav><span class="logo">Tech Events</span><span class="tag">New Zealand</span></nav><div class="hero"><small class="eyebrow">Community</small>${path === 'detail/' ? detail : list}</div></main></body></html>`,
  )
}
