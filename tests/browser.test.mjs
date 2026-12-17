import { signIn } from './support/google.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { gunzipSync } from 'node:zlib'
const origin = process.env.WV_TEST || 'http://127.0.0.1:7340'
const secret = 'FakeSecretZ91'
const launch = () => chromium.launch()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
test('real Turbo filter, rrweb redaction, seeking, permissions and deletion', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 Chrome/130.0 Mobile',
  })
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(origin + '/')
      ? r.continue()
      : r.abort(),
  )
  const traffic = [],
    errors = [],
    records = []
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  page.on('response', (r) => {
    if (r.url().includes('/wv/') && r.status() >= 400) errors.push([r.status(), r.url()])
  })
  page.on('request', (r) => {
    if (r.method() !== 'POST') return
    const b = r.postDataBuffer()
    if (!b) return
    const raw = b[0] === 31 ? gunzipSync(b).toString() : b.toString()
    traffic.push(raw)
    if (r.url().endsWith('/record')) records.push(JSON.parse(raw))
  })
  await page.goto(origin + '/lab/?utm_term=' + secret)
  await page.waitForFunction(() => window.WorldView?.view())
  const id = await page.evaluate(() => window.WorldView.view())
  await page.locator('input').fill(secret)
  await page.evaluate((value) => {
    const el = document.createElement('div')
    el.textContent = value
    el.title = value
    document.body.append(el)
    const editor = document.createElement('div')
    editor.contentEditable = 'true'
    editor.textContent = value
    document.body.append(editor)
  }, secret)
  await wait(700)
  await page.locator('[data-city=Auckland] strong').click()
  assert.equal(await page.locator('.card').count(), 3)
  await wait(600)
  await page.locator('a.card').first().click()
  await page.waitForURL('**/detail/')
  await wait(700)
  await page.goBack()
  await page.waitForURL((u) => u.pathname === '/lab/', { timeout: 2400 })
  await wait(700)
  await page.locator('a.card').first().click()
  await wait(600)
  await page.evaluate(() => {
    const el = document.querySelector('.action')
    el.addEventListener('click', (e) => e.preventDefault())
    el.click()
  })
  await wait(400)
  await page.goto(origin + '/lab/private/')
  await wait(500)
  assert.ok(!traffic.join('').includes(secret))
  assert.deepEqual(errors, [])
  const batches = traffic.map((x) => JSON.parse(x)).filter((x) => x.route && x.route !== '/lab/private/')
  assert.equal(new Set(batches.map((b) => b.id)).size, 4)
  assert.ok(batches.some((b) => b.nav === 'route' && b.metrics.some((m) => m.name === 'Route')))
  assert.equal(batches.flatMap((b) => b.events).filter((e) => e.kind === 'outbound').length, 1)
  assert.ok(records.length > 0)
  assert.equal(
    records
      .filter((r) => r.id === id)
      .at(-1)
      .frames.at(-1).change.kind,
    'End',
  )
  const read = async (method = 'GET') =>
    fetch(origin + '/api/v1/events/replay/' + id, {
      method,
      headers: { authorization: 'Bearer ' + process.env.WV_ADMIN_KEY },
    })
  const r = await read()
  assert.equal(r.status, 200)
  const data = await r.json()
  assert.equal(data.complete, true)
  assert.equal(data.segments[1].parent, id)
  assert.equal(data.segments[1].tab, data.segments[0].tab)
  assert.equal(data.segments[1].available, true)
  const chapters = data.segments.filter((s) => s.available)
  assert.equal(chapters.length, 4)
  const duration = chapters.reduce((total, s) => total + s.duration, 0)
  assert.ok(duration >= 4000)
  const clip = await fetch(origin + '/api/v1/events/replay/' + chapters[1].id + '?clip=true', {
    headers: { authorization: 'Bearer ' + process.env.WV_ADMIN_KEY },
  })
  const body = await clip.json()
  assert.equal(body.manifest.page, '/lab/detail/')
  assert.equal(body.segments, undefined)
  assert.ok(!JSON.stringify(data).includes(secret))
  const host = await browser.newPage()
  host.on('pageerror', (e) => errors.push(e.message))
  host.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await host.goto(origin + '/').catch(() => {})
  errors.length = 0
  await host.setContent('<iframe credentialless width="390" height="844"></iframe>')
  await host.evaluate(
    async ({ data, origin }) => {
      const frame = document.querySelector('iframe'),
        ch = new MessageChannel()
      window.port = ch.port1
      ch.port1.onmessage = (e) => {
        if (e.data.connected) ch.port1.postMessage(data)
        if (e.data.ready) window.ready = true
      }
      frame.onload = () => frame.contentWindow.postMessage({}, '*', [ch.port2])
      frame.src = origin + '/player.html'
    },
    { data, origin },
  )
  await wait(700)
  assert.deepEqual(errors, [])
  await host.waitForFunction(() => window.ready, null, { timeout: 2500 })
  const cards = host.frameLocator('iframe').frameLocator('iframe').locator('.card')
  assert.equal(await cards.count(), 8)
  const seek = async (time) => {
    await host.evaluate((time) => window.port.postMessage({ play: false, time }), time)
    await wait(200)
  }
  await seek(data.frames.at(-1).ms - 50)
  assert.equal(await cards.count(), 3)
  await seek(0)
  assert.equal(await cards.count(), 8)
  if (process.env.WV_UI === '1') {
    await signIn(host)
    await host.getByRole('link', { name: 'Replays', exact: true }).click()
    await host.locator('tbody').getByText('Play').first().click({ timeout: 15000 })
    const slider = host.getByRole('slider', { name: 'Seek', exact: true })
    await slider.waitFor()
    assert.equal(Number(await slider.getAttribute('max')), duration)
    const chapter = host.getByLabel('Replay page', { exact: true })
    await host.getByLabel('Playback speed').selectOption('2')
    await host.locator('.modal .primary:enabled').click()
    await host.locator('.modal h2').filter({ hasText: 'Dev meetup' }).waitFor({ timeout: 6000 })
    assert.ok(Number(await slider.inputValue()) >= chapters[0].duration)
    await host.waitForFunction(
      () => document.querySelector('[aria-label="Replay page"]')?.selectedIndex === 3,
      null,
      { timeout: 7500 },
    )
    assert.equal(await host.getByLabel('Playback speed').inputValue(), '2')
    await host.waitForFunction(
      () => document.querySelector('.slider')?.value === document.querySelector('.slider')?.max,
    )
    await host.locator('.modal .primary:enabled').click()
    await host.waitForFunction(
      () => document.querySelector('[aria-label="Replay page"]')?.selectedIndex === 0,
    )
    await host.locator('.modal .primary').click()
    await slider.focus()
    await slider.press('End')
    assert.equal(await chapter.evaluate((el) => el.selectedIndex), 3)
    await slider.press('Home')
    assert.equal(await chapter.evaluate((el) => el.selectedIndex), 0)
    await host.locator('.modal .primary:enabled').waitFor()
    assert.equal(await slider.inputValue(), '0')
    await host.getByLabel('Close', { exact: true }).click()

    // A partial first page and missing second capture must not end the session.
    const interrupted = structuredClone({ ...data, segments: chapters })
    interrupted.complete = false
    interrupted.segments[0].complete = false
    interrupted.segments[1].available = false
    interrupted.segments[2].parent = null
    interrupted.segments[2].tab = 'another-tab'
    await host.route('**/replay/' + id, (route) => route.fulfill({ json: interrupted }), { times: 1 })
    await host.locator('tbody').getByText('Play').first().click()
    await host.locator('.replay-meta').waitFor({ timeout: 4000 })
    assert.match(await host.locator('.replay-meta').innerText(), /1 unrecorded page skipped/)
    assert.equal(Number(await slider.getAttribute('max')), duration - chapters[1].duration)
    await host.getByLabel('Playback speed').selectOption('2')
    await host.locator('.modal .primary:enabled').click()
    await host.getByText(/Page 2 of 3.*Tab 2/).waitFor({ timeout: 6000 })
    await host.getByText(/Page 3 of 3/).waitFor({ timeout: 6000 })
    assert.equal(await host.locator('.replay-screen iframe').count(), 1)
    await host.getByLabel('Close', { exact: true }).click()
    assert.deepEqual(errors, [])
  }
  assert.equal((await read('DELETE')).status, 200)
  assert.equal((await read()).status, 404)
})
test('GPC, unavailable storage, own opt-out, failure and excluded pages', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  for (const mode of ['gpc', 'storage', 'off', 'failure', 'denied']) {
    const page = await browser.newPage()
    const calls = []
    page.on('request', (r) => {
      if (r.url().includes('/wv/')) calls.push(r)
    })
    await page.addInitScript((mode) => {
      if (mode === 'gpc') Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })
      if (mode === 'storage')
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw Error('disabled')
          },
        })
      if (mode === 'off') localStorage.setItem('wv:events:off', '1')
    }, mode)
    if (mode === 'failure') await page.route('**/wv/**', (r) => r.abort())
    await page.goto(origin + (mode === 'denied' ? '/lab/private/' : '/lab/'))
    await wait(300)
    assert.equal(calls.filter((r) => r.url().endsWith('record.js')).length, 0)
    if (mode === 'gpc' || mode === 'off') assert.equal(calls.filter((r) => r.method() === 'POST').length, 0)
    if (mode === 'storage')
      assert.equal(calls.find((r) => r.method() === 'POST').postDataJSON().token, undefined)
    if (mode === 'failure') {
      await page.locator('a.card').first().click()
      await page.waitForURL('**/detail/')
    }
    await page.close()
  }
})
test('desktop input masking, deployment boundary and forget', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 Chrome/135.0 Safari/537.36',
  })
  const uploads = []
  page.on('request', (r) => {
    if (!r.url().endsWith('/record')) return
    const b = r.postDataBuffer()
    uploads.push(JSON.parse((b[0] === 31 ? gunzipSync(b) : b).toString()))
  })
  await page.goto(origin + '/lab/')
  await page.waitForFunction(() => window.WorldView?.view())
  const id = await page.evaluate(() => window.WorldView.view())
  await page.waitForTimeout(500)
  await page.locator('input').fill(secret)
  await page.evaluate((secret) => {
    const input = document.querySelector('input')
    input.value = secret
    input.setAttribute('placeholder', secret)
    const result = document.createElement('h1')
    result.innerText = secret
    result.setAttribute('aria-label', secret)
    document.body.append(result)
    const detail = document.createElement('div')
    detail.dataset.wvBlock = ''
    detail.textContent = secret
    document.body.append(detail)
  }, secret)
  await page.locator('[data-city=Auckland]').click()
  await page.waitForTimeout(300)
  await page.locator('a.card').first().click()
  await page.waitForTimeout(600)
  const link = origin + '/api/v1/events/replay/' + id
  const read = () => fetch(link, { headers: { authorization: 'Bearer ' + process.env.WV_ADMIN_KEY } })
  const data = await (await read()).json()
  assert.equal(data.manifest.page, '/lab/')
  assert.equal(data.frames[0].change.width, 1440)
  assert.ok(uploads.some((p) => p.frames.some((f) => f.change.kind === 'Patch')))
  assert.ok(!JSON.stringify([data, uploads]).includes(secret))
  const forget = page.waitForResponse((r) => r.url().endsWith('/forget'))
  await page.evaluate(() => window.WorldView.forget())
  assert.equal((await forget).status(), 204)
  assert.equal((await read()).status, 404)
  await page.reload()
  assert.equal(await page.evaluate(() => window.WorldView.view()), undefined)
})

test('Turbo filter path keeps one analytics view until a real or unapproved navigation', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ userAgent: 'Mozilla/5.0 Chrome/135.0 Safari/537.36' })
  const requests = []
  page.on('request', (r) => {
    if (r.url().endsWith('/collect')) requests.push(r.postDataJSON())
  })
  await page.goto(origin + '/lab/')
  await page.waitForFunction(() => window.WorldView?.view())
  const id = await page.evaluate(() => window.WorldView.view())
  await page.evaluate(() => {
    history.pushState({ wvFilter: true }, '', '/recent')
    window.WorldView.track('click', 'city')
  })
  assert.equal(await page.evaluate(() => window.WorldView.view()), id)
  await wait(500)
  assert.equal(new Set(requests.map((x) => x.id)).size, 1)
  assert.equal(
    requests.flatMap((x) => x.events).filter((e) => e.kind === 'click' && e.label === 'city').length,
    1,
  )
  await page.evaluate(() => history.pushState({ wvFilter: true }, '', '/admin/never'))
  assert.equal(await page.evaluate(() => window.WorldView.view()), undefined)
})
