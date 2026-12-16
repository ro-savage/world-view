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
async function visit(browser, site, website, collector, scripts) {
  const page = await browser.newPage({ userAgent: trustedUA })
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
  await page.goto(website + '/?utm_term=private-sample')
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
    res.writeHead(200, { 'content-type': 'text/html' })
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
  const report = await api(site + '/report', {})
  const totals = report.summary.find((x) => x.period === 1)
  assert.deepEqual([totals.anonymous, totals.sessions, totals.selected], [1, 0, 0])
  await page.close()
})
