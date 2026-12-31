import { test } from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { forward } from '../deploy/forward.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { gunzipSync } from 'node:zlib'

const server = process.env.WV_TEST
const port = new URL(server).port
const auth = 'Bearer ' + process.env.WV_ADMIN_KEY
const shop = 'http://shop.localhost:' + port
const sub = 'http://analytics.shop.localhost:' + port
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function api(path, body, status = 200, method = 'POST') {
  const r = await fetch(server + '/api/v1/' + path, {
    method,
    body: JSON.stringify(body),
    headers: { authorization: auth, 'content-type': 'application/json' },
  })
  const text = await r.text()
  assert.equal(r.status, status, path + ' ' + text.slice(0, 90))
  if (r.ok) return JSON.parse(text)
}
const fixture = async (mode, recognize = true, website = shop) => {
  const site = 'delivery-' + randomUUID().slice(0, 8)
  const collector = mode === 'proxy' ? '' : mode === 'subdomain' ? sub : server

  const policy = {
    host: new URL(website).hostname,
    enabled: true,
    collector,
    website_origin: collector ? website : '',
    recognize,
    replay: true,
    rate: 100,
    routes: { '/': 100, '/two': 100, '/admin': 100 },
    codes: ['buy'],
  }
  await api('sites', { site, zone: 'Pacific/Auckland', policy })
  return { site, website, collector }
}
const trustedUA = 'Mozilla/5.0 Chrome/135.0 Safari/537.36'
async function visit(browser, site, website, collector, scripts, fixedTime) {
  const page = await browser.newPage({ userAgent: trustedUA })
  if (fixedTime) await page.clock.setFixedTime(fixedTime)
  const traffic = [],
    bad = [],
    scriptUrls = []
  const content = scripts
    .map(
      (file) =>
        '<script defer crossorigin="anonymous" referrerpolicy="no-referrer" data-site="' +
        site +
        '" src="' +
        collector +
        '/wv/' +
        file +
        '.js"></script>',
    )
    .join('')
  pages.set(website, { site, content })
  page.on('requestfailed', (r) => bad.push([r.url(), r.failure()]))
  page.on('console', (m) => {
    if (m.type() === 'error') bad.push(m.text())
  })
  page.on('pageerror', (e) => bad.push(e.message))
  page.on('response', (r) => {
    if (r.url().includes('/wv/') && !r.ok()) bad.push([r.url(), r.status()])
  })
  page.on('request', (r) => {
    if (!r.url().includes('/wv/')) return
    scriptUrls.push(r.url())
    if (r.method() !== 'POST') return
    const b = r.postDataBuffer()
    traffic.push({ url: r.url(), body: JSON.parse((b[0] === 31 ? gunzipSync(b) : b).toString()) })
  })
  const policyReady = page.waitForResponse((r) => r.url().endsWith('/config'), { timeout: 5000 })
  await page.goto(website + '/?utm_term=private-sample')
  await (await policyReady).finished()
  return { page, bad, traffic, scriptUrls }
}
const pages = new Map()
async function websiteServer(t) {
  const app = createServer(async (req, res) => {
    const origin = 'http://' + req.headers.host
    const { site, content } = pages.get(origin) || {}
    if (!site) {
      res.writeHead(404).end()
      return
    }
    if (req.url.startsWith('/wv/')) {
      const request = new Request(origin + req.url, {
        method: req.method,
        headers: req.headers,
        ...(req.method === 'POST' ? { body: req, duplex: 'half' } : {}),
      })
      const response = await forward(request, { site, origin, upstream: server, key: 'test-key' })
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
      return
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><head>' +
        content +
        '</head><body><button data-wv="buy">Book</button><input value="private-sample"><a href="/two">Next</a></body></html>',
    )
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => {
    app.closeAllConnections()
    app.close()
  })
  return 'http://shop.localhost:' + app.address().port
}
test('short views count visible seconds across tab changes and navigation', async (t) => {
  const address = await websiteServer(t)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const { site, website, collector } = await fixture('proxy', true, address)
  const start = Date.now()
  const { page, traffic } = await visit(browser, site, website, collector, ['worldview'], start)
  await page.waitForFunction(() => window.WorldView?.view())
  const id = await page.evaluate(() => window.WorldView.view())
  async function visibility(seconds, hidden) {
    await page.clock.setFixedTime(start + seconds * 1000)
    await page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    }, hidden)
  }
  await visibility(3, true)
  await visibility(7, false)
  await page.clock.setFixedTime(start + 9000)
  const next = page.waitForRequest((r) => r.url().endsWith('/collect') && r.postDataJSON().id !== id)
  await page.evaluate(() => window.WorldView.page())
  await next
  const times = traffic.filter((r) => r.body.id === id).map((r) => r.body.active)
  assert.deepEqual([...new Set(times)], [0, 3, 5])
})

for (const mode of ['proxy', 'subdomain', 'central']) {
  test(mode + ' serves independent analytics, standalone replay and combined tags', async (t) => {
    const address = await websiteServer(t)
    const browser = await chromium.launch()
    t.after(() => browser.close())
    for (const scripts of [
      ['worldview'],
      ['worldview-rp'],
      ['worldview-rp', 'worldview', 'worldview', 'worldview-rp'],
    ]) {
      const analytics = scripts.includes('worldview'),
        replay = scripts.includes('worldview-rp')
      const { site, website, collector } = await fixture(mode, analytics, address)
      const { page, bad, traffic, scriptUrls } = await visit(browser, site, website, collector, scripts)
      const target = (collector || website) + '/wv/'
      await page.locator('input').fill('private-sample')
      await page.locator('button').click()
      await wait(800)
      assert.deepEqual(bad, [])
      assert.equal(scriptUrls.filter((url) => url.endsWith('/config')).length, 1)
      assert.ok(
        scriptUrls.every((url) => url.startsWith(target)),
        JSON.stringify(scriptUrls),
      )
      assert.equal(scriptUrls.includes(target + 'record.js'), replay)
      assert.ok(!JSON.stringify(traffic).includes('private-sample'))
      const records = traffic.filter((x) => x.url.endsWith('/record')),
        collect = traffic.filter((x) => x.url.endsWith('/collect'))
      assert.equal(records.length > 0, replay, 'record ' + JSON.stringify(scriptUrls))
      assert.equal(new Set(collect.map((x) => x.body.id)).size, analytics ? 1 : 0)
      const report = await api(site + '/report', {})
      const stats = report.summary?.find((x) => x.period === 1)
      assert.equal(stats?.views || 0, analytics ? 1 : 0)
      assert.equal(stats?.selected || 0, analytics && replay ? 1 : 0)
      const sessions = await api(site + '/sessions', {})
      assert.equal(sessions.length, analytics ? 1 : 0)
      const list = await api(site + '/standalone', {})
      assert.equal(list.length, analytics ? 0 : 1)
      if (replay) {
        const packet = records[0].body
        const path = site + '/replay/' + packet.id
        const result = await api(path, undefined, 200, 'GET')
        assert.equal(result.frames[0].change.kind, 'Snapshot')
        if (analytics) {
          assert.equal(packet.id, collect[0].body.id)
          assert.equal(sessions[0].recording, packet.id)
          assert.equal(packet.segment, undefined)
        } else {
          assert.equal(await page.evaluate((k) => localStorage.getItem('wv:' + k), site), null)
          assert.equal(list[0].recording, packet.id)
          assert.equal((await api(site + '/live', undefined, 200, 'GET')).sessions, 0)
          const saved = page.waitForResponse((r) => r.url().endsWith('/record') && r.ok(), { timeout: 4000 })
          await page.locator('a').click()
          await saved
          await wait(550)
          const another = await api(path, undefined, 200, 'GET')
          assert.equal(another.segments.length, 2)
          assert.ok(another.segments.every((segment) => segment.available && segment.duration >= 1000))
          assert.equal(another.segments[1].parent, packet.id)
          if (mode === 'central') {
            await api(path, undefined, 200, 'DELETE')
            await api(path, undefined, 404, 'GET')
          }
          const forgotten = page.waitForResponse((r) => r.url().endsWith('/forget'), { timeout: 4000 })
          await page.evaluate(() => window.WorldView.forget())
          assert.equal((await forgotten).status(), 204)
          assert.deepEqual(await api(site + '/standalone', {}), [])
          const late = await fetch(server + '/wv/' + site + '/record', {
            method: 'POST',
            headers: { origin: website },
            body: JSON.stringify(packet),
          })
          assert.equal(late.status, 403)
          assert.deepEqual(await api(site + '/standalone', {}), [])
        }
      }
      await page.close()
    }
  })
}
test('CORS is restricted by site, exact website origin and route', async () => {
  const { site } = await fixture('central')
  for (const origin of [shop, 'http://shop.localhost:99', 'http://untrusted.localhost:' + port, 'null']) {
    const allowed = origin === shop
    const config = await fetch(server + '/wv/' + site + '/config', { headers: { origin } })
    assert.equal(config.status, allowed ? 200 : 403)
    assert.equal(config.headers.get('access-control-allow-origin'), allowed ? shop : null)
    const options = await fetch(server + '/wv/' + site + '/collect', {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    })
    assert.equal(options.status, allowed ? 204 : 403)
    assert.equal(options.headers.get('access-control-allow-origin'), allowed ? shop : null)
    assert.equal(options.headers.has('access-control-allow-credentials'), false)
    const forgotten = await fetch(server + '/wv/' + site + '/forget', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ token: randomUUID() }),
    })
    assert.equal(forgotten.status, allowed ? 204 : 403)
  }
  const privateResponse = await fetch(server + '/api/v1/sites', {
    headers: { origin: shop, authorization: auth },
  })
  assert.equal(privateResponse.headers.has('access-control-allow-origin'), false)
  const invalid = await fetch(server + '/wv/' + site + '/collect', {
    method: 'OPTIONS',
    headers: {
      origin: shop,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization',
    },
  })
  assert.equal(invalid.status, 400)
})

test('no recognition keeps anonymous counts separate from explicitly enabled replay', async (t) => {
  const address = await websiteServer(t)
  const { site, website, collector } = await fixture('central', false, address)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const { page, bad, traffic } = await visit(browser, site, website, collector, ['worldview', 'worldview-rp'])
  await wait(750)
  assert.deepEqual(bad, [])
  const anonymous = traffic.find((x) => x.url.endsWith('/collect')).body
  assert.equal(anonymous.token, undefined)
  assert.equal(anonymous.tab, undefined)
  const standalone = await api(site + '/standalone', {})
  assert.equal(standalone.length, 1)
  assert.notEqual(anonymous.id, standalone[0].recording)
  const updates = traffic.filter((x) => x.url.endsWith('/collect')).map((x) => x.body)
  assert.ok(updates.length > 1)
  assert.ok(
    updates.every((b) => b.id === anonymous.id && !b.token && !b.tab && !b.parent && b.events.length === 0),
  )
  assert.ok(updates.some((b) => b.metrics.some((m) => m.name === 'Load')))
  const report = await api(site + '/report', {})
  const totals = report.summary.find((x) => x.period === 1)
  assert.equal(report.performance.find((m) => m.metric === 'Load' && m.dimension === 'total').samples, 1)
  assert.deepEqual([totals.anonymous, totals.sessions, totals.selected], [1, 0, 0])
  await page.close()
})

test('site GPC choice applies to browser and server, and never cancels an explicit opt-out', async (t) => {
  const address = await websiteServer(t)
  const { site, website } = await fixture('proxy', false, address)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const settings = await api(site + '/settings', undefined, 200, 'GET')
  assert.equal(settings.policy.respect_gpc, true)
  const send = () =>
    fetch(server + '/wv/' + site + '/collect', {
      method: 'POST',
      headers: { origin: website, 'sec-gpc': '1', 'content-type': 'application/json' },
      body: JSON.stringify({
        v: 1,
        version: 1,
        id: randomUUID(),
        route: '/',
        at: Date.now(),
        nav: 'document',
        width: 360,
        lang: 'en',
      }),
    })
  assert.equal((await send()).status, 403)
  settings.policy.respect_gpc = false
  settings.policy.replay = false
  await api(site + '/settings', settings, 200, 'PUT')
  const context = await browser.newContext({ userAgent: trustedUA, extraHTTPHeaders: { 'Sec-GPC': '1' } })
  await context.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }))
  const { page, traffic, bad } = await visit(context, site, website, '', ['worldview'])
  await wait(450)
  assert.deepEqual(bad, [])
  const beforeOptOut = traffic.length
  assert.ok(beforeOptOut >= 1)
  assert.ok(traffic.every((t) => !t.body.token && !t.body.tab && !t.body.events.length))
  assert.equal(new Set(traffic.map((x) => x.body.id)).size, 1)
  assert.ok(traffic.some((x) => x.body.metrics.some((m) => m.name === 'Load')))
  assert.equal((await api(site + '/report', {})).summary.find((s) => s.period === 1).views, 1)
  await page.evaluate(() => window.WorldView.off())
  await page.reload()
  await wait(350)
  assert.equal(traffic.length, beforeOptOut)
})

test('approved numeric content separates public pages, groups routes, and honours the replay switch', async (t) => {
  const address = await websiteServer(t)
  const { site, website } = await fixture('proxy', false, address)
  const settings = await api(site + '/settings', undefined, 200, 'GET')
  settings.policy.routes = { '/events/:id': null }
  settings.policy.numeric_pages = ['/events/:id']
  await api(site + '/settings', settings, 200, 'PUT')
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const { page, traffic, bad } = await visit(browser, site, website, '', ['worldview', 'worldview-rp'])
  const open = async (id) => {
    const receipt = page.waitForResponse((r) => r.url().endsWith('/collect') && r.status() === 204, {
      timeout: 4000,
    })
    await page.goto(website + '/events/' + id + '?private=hidden#secret')
    await receipt
  }
  await open('312')
  await wait(650)
  const replay = await api(site + '/standalone', {})
  assert.equal(replay.length, 1)
  assert.equal(replay[0].page, '/events/312')
  const fresh = await api(site + '/settings', undefined, 200, 'GET')
  fresh.policy.replay = false
  await api(site + '/settings', fresh, 200, 'PUT')
  await open('313')
  await wait(550)
  assert.equal((await api(site + '/standalone', {}))[0].segments, 1)
  await page.goto(website + '/events/my_events')
  await wait(320)
  const views = traffic.filter((x) => x.url.endsWith('/collect')).map((x) => x.body)
  assert.deepEqual([...new Set(views.map((v) => v.page))], ['/events/312', '/events/313'])
  assert.ok(views.every((v) => v.route === '/events/:id' && !v.token))
  assert.ok(!JSON.stringify(traffic).includes('hidden'))
  const report = await api(site + '/report', {})
  assert.equal(report.breakdown.filter((x) => x.dimension === 'page').length, 2)
  assert.equal(report.breakdown.find((x) => x.dimension === 'route').views, 2)
  assert.equal(
    (await api(site + '/report', { filters: { page: '/events/312' } })).summary.find((s) => s.period === 1)
      .views,
    1,
  )
  const invalid = { ...views.at(-1), page: '/events/313?token=secret' }
  assert.equal(
    (
      await fetch(server + '/wv/' + site + '/collect', {
        method: 'POST',
        headers: { origin: website, 'content-type': 'application/json' },
        body: JSON.stringify(invalid),
      })
    ).status,
    400,
  )
  assert.ok(
    bad.every(
      (x) =>
        (Array.isArray(x) && x[0].endsWith('/record') && x[1] === 400) ||
        (typeof x === 'string' && x.includes('400')),
    ),
    JSON.stringify(bad),
  )
})

test('public text and dropdowns survive playback without option values, input, or reflected text', async (t) => {
  const website = await websiteServer(t)
  const { site } = await fixture('proxy', false, website)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ userAgent: trustedUA })
  const failures = []
  const packets = []
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) failures.push([r.url(), r.status()])
  })
  page.on('request', (r) => {
    if (r.method() !== 'POST') return
    const b = r.postDataBuffer()
    packets.push(JSON.parse((b[0] === 31 ? gunzipSync(b) : b).toString()))
  })
  pages.set(website, {
    site,
    content: `
 <script defer data-site="${site}" src="/wv/worldview-rp.js"></script>
 <script type="application/json" data-wv-options>["South Island","North Island"]</script>
 </head><body><main data-wv-public>
 <h1>Fresh conference – session 42</h1>
 <p data-secret="private-attribute">A paragraph with <b>public words</b>.</p>
 <label>Region<select><option value="private-value">Anywhere</option><option value="private-value-two">Somewhere</option></select></label>
 <select><option>All cities</option></select>
 <input value="private-input"><textarea>private-textarea</textarea>
 <div contenteditable>private-editor</div>
 <div data-wv-block><b>private-menu</b></div>
 <div role="alert">private-warning</div><div id="preview"></div></main>`,
  })
  await page.goto(website + '/?q=private-query')
  await page.waitForTimeout(600)
  await page.locator('select').first().selectOption({ index: 1 })
  await page.evaluate(() => {
    const el = document.querySelectorAll('select')[1]
    el.replaceChildren(
      new Option('North Island', 'private-option'),
      new Option('South Island', 'private-option2'),
    )
  })
  await page.waitForTimeout(120)
  await page.locator('select').nth(1).selectOption({ index: 1 })
  await page.locator('main input').fill('private-typed')
  await page.evaluate(() => {
    document.querySelector('#preview').textContent = 'private-typed'
    document.querySelector('p').firstChild.nodeValue = 'private-echo'
  })
  await page.waitForTimeout(250)
  const upload = page.waitForResponse((r) => r.url().endsWith('/record'), { timeout: 4000 })
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  await upload
  assert.deepEqual(failures, [])
  assert.ok(!JSON.stringify(packets).includes('private-'))
  const data = await api(site + '/replay/' + packets[0].id, undefined, 200, 'GET')
  assert.equal(data.complete, true)
  assert.ok(!JSON.stringify(data.frames).includes('private-'))
  assert.ok(data.frames.some((f) => f.change.kind === 'Selection'))
  const host = await browser.newPage()
  host.on('pageerror', (e) => failures.push(e.message))
  await host.goto(server + '/')
  await host.setContent('<iframe credentialless width="1000" height="700"></iframe>')
  await host.evaluate(
    ({ data, server }) => {
      const ch = new MessageChannel()
      const frame = document.querySelector('iframe')
      window.port = ch.port1
      window.port.onmessage = (e) => {
        if (e.data.connected) window.port.postMessage(data)
        if (e.data.ready) window.ready = true
      }
      frame.onload = () => frame.contentWindow.postMessage({}, '*', [ch.port2])
      frame.src = server + '/player.html'
    },
    { data, server },
  )
  await host.waitForFunction(() => window.ready, null, { timeout: 4000 })
  const root = host.frameLocator('iframe').frameLocator('iframe')
  const selected = () =>
    root.locator('select').evaluateAll((els) => els.map((s) => s.selectedOptions[0]?.textContent))
  await root.locator('h1').waitFor({ state: 'attached', timeout: 3000 })
  assert.equal(await root.locator('h1').innerText(), 'Fresh conference – session 42')
  assert.equal(await root.locator('p').innerText(), 'A paragraph with public words.')
  assert.deepEqual(await selected(), ['Anywhere', 'All cities'])
  const seek = async (time) => {
    await host.evaluate((time) => window.port.postMessage({ time, play: false }), time)
    await wait(250)
  }
  await seek(data.frames.at(-1).ms - data.frames[0].ms - 10)
  assert.deepEqual(await selected(), ['Somewhere', 'South Island'])
  assert.ok(!(await root.locator('body').innerText()).includes('private-'))
  await seek(0)
  assert.deepEqual(await selected(), ['Anywhere', 'All cities'])
  assert.deepEqual(failures, [])
})

test('WorldView.set sends only approved changed dimensions for recognised browsers', async (t) => {
  const address = await websiteServer(t)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  for (const recognize of [true, false]) {
    const { site, website, collector } = await fixture('proxy', recognize, address)
    const { version, policy } = await api(site + '/settings', undefined, 200, 'GET')
    policy.dimensions = { choice: { label: 'Choice', values: ['One', 'Two', 'All'] } }
    await api(site + '/settings', { version, policy }, 200, 'PUT')
    const { page, traffic } = await visit(browser, site, website, collector, ['worldview'])
    await page.addInitScript(() =>
      window.addEventListener('worldview:ready', () =>
        window.WorldView.set({ choice: 'One', junk: 'private-sample' }),
      ),
    )
    await page.reload()
    await page.waitForFunction(() => typeof window.WorldView?.set === 'function', {}, { timeout: 2500 })
    await wait(400)
    await page.evaluate(() => {
      window.WorldView.set({ choice: 'One' })
      window.WorldView.set({ choice: 'private-sample' })
      window.WorldView.set({ choice: 'Two' })
      window.WorldView.set({ choice: 'Two' })
    })
    await wait(500)
    await page.evaluate(() => {
      window.WorldView.off()
      window.WorldView.set({ choice: 'All' })
    })
    await wait(400)
    const selections = traffic.flatMap((x) => (x.body.dimensions ? [x.body.dimensions.values] : []))
    assert.deepEqual(selections, recognize ? [{ choice: 'One' }, { choice: 'Two' }] : [])
    assert.ok(!JSON.stringify(traffic).includes('private-sample'))
    await page.close()
  }
})
