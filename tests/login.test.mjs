import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { issue, signIn } from './support/google.mjs'

const site = process.env.WV_TEST
const headers = { 'x-world-view': 'dashboard', 'content-type': 'application/json' }
async function api(session, path, method = 'GET', body, extra = {}) {
  return fetch(site + '/api/v1/' + path, {
    method,
    headers: { ...headers, cookie: session, ...extra },
    body: body ? JSON.stringify(body) : undefined,
  })
}
async function begin(email, changes = {}, bad = false) {
  const start = await fetch(site + '/auth/google', { redirect: 'manual' })
  assert.equal(start.status, 303)
  const cookie = start.headers.getSetCookie()[0].split(';')[0]
  const callback = await issue(start.headers.get('location'), email, changes, bad)
  return { cookie, callback }
}
async function finish({ cookie, callback }) {
  const res = await fetch(callback, { headers: { cookie }, redirect: 'manual' })
  assert.equal(res.status, 303)
  assert.equal(res.headers.get('location'), '/')
  return (
    res.headers
      .getSetCookie()
      .find((s) => s.startsWith('wv_session='))
      ?.split(';')[0] || ''
  )
}
const login = async (...args) => finish(await begin(...args))
test('reserved admin, signatures, state, subject binding, verified email and one-time callback', async () => {
  const email = 'admin@example.test'
  assert.equal(await login('stranger@example.test'), '')
  for (const claims of [
    { email_verified: false },
    { nonce: 'wrong' },
    { iss: 'wrong' },
    { aud: 'other' },
    { azp: 'other' },
    { exp: 1 },
  ]) {
    assert.equal(await login(email, claims), '')
  }
  assert.equal(await login(email, {}, true), '')
  const flow = await begin(email)
  assert.equal(await finish({ ...flow, cookie: '' }), '')
  assert.equal(await finish({ ...flow, callback: flow.callback + 'x' }), '')
  const session = await finish(flow)
  assert.ok(session)
  assert.equal(await finish(flow), '')
  assert.equal(await login(email, { sub: 'other-account' }), '')
  assert.equal((await (await api(session, 'me')).json()).user.role, 'admin')
  assert.equal((await api(session, 'users', 'POST', { email: 'bad', role: 'user' })).status, 400)
  assert.equal((await api(session, 'users', 'POST', { email: 'x@example.test', role: 'owner' })).status, 400)
  assert.equal((await api(session, 'users', 'GET', null, { origin: 'https://other.example' })).status, 403)
  assert.equal((await fetch(site + '/api/v1/users', { headers: { cookie: session } })).status, 403)
  assert.equal(
    (await api('', 'users', 'GET', null, { authorization: 'Bearer ' + process.env.WV_ADMIN_KEY })).status,
    403,
  )
  assert.equal((await api('', 'sites', 'GET', null, { authorization: 'Bearer local-demo' })).status, 403)
  assert.equal((await api(session, 'logout', 'POST')).status, 200)
  assert.equal((await api(session, 'sites')).status, 403)
})
test('admin invites and changes roles, user can manage sites, removal immediately ends access', async () => {
  const admin = await login('admin@example.test')
  const me = (await (await api(admin, 'me')).json()).user
  assert.equal((await api(admin, 'users/' + me.id, 'DELETE')).status, 400)
  assert.equal((await api(admin, 'users/' + me.id, 'PUT', { role: 'user' })).status, 400)
  const add = await api(admin, 'users', 'POST', { email: '  Person@Example.test ', role: 'user' })
  assert.equal(add.status, 200)
  const { id } = await add.json()
  assert.equal(
    (await api(admin, 'users', 'POST', { email: 'person@example.test', role: 'admin' })).status,
    409,
  )
  const list = await (await api(admin, 'users')).json()
  assert.equal(list.find((u) => u.id === id).active, false)
  const user = await login('person@example.test')
  assert.ok(user)
  for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
    const config = { account: 'sc-domain:127.0.0.1', days: 7, queries: false, generative: true }
    assert.equal(
      (await api(user, 'events/search-console', method, method === 'PUT' ? config : undefined)).status,
      403,
    )
  }
  assert.equal((await api(user, 'users')).status, 403)
  assert.equal((await api(user, 'users', 'POST', { email: 'no@example.test', role: 'user' })).status, 403)
  assert.equal((await api(user, 'users/' + me.id, 'DELETE')).status, 403)
  assert.equal(
    (await api(user, 'sites', 'POST', { site: 'staff', zone: 'UTC', policy: { host: 'example.org' } }))
      .status,
    200,
  )
  assert.equal((await api(user, 'staff/settings')).status, 200)
  assert.equal((await api(user, 'events/standalone', 'POST', {})).status, 200)
  assert.equal((await api(admin, 'users/' + id, 'PUT', { role: 'admin' })).status, 200)
  assert.equal((await api(user, 'users')).status, 200)
  assert.equal((await api(admin, 'users/' + id, 'PUT', { role: 'user' })).status, 200)
  assert.equal((await api(user, 'users')).status, 403)
  assert.equal((await api(admin, 'users/' + id, 'DELETE')).status, 200)
  assert.equal((await api(user, 'sites')).status, 403)
  assert.equal(await login('person@example.test'), '')
})
test('one-button login, admin UI, invited user dashboard and logout', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(site)
  const checkLogin = async () => {
    await page.getByRole('button', { name: 'Sign in with Google' }).waitFor({ timeout: 4000 })
    assert.equal((await page.locator('body').innerText()).trim(), 'Sign in with Google')
    assert.equal(await page.locator('button,input,a').count(), 1)
  }
  await checkLogin()
  await page.screenshot({ path: 'dist/login.png' })
  await signIn(page)
  const cookies = await page.context().cookies()
  assert.ok(cookies.some((c) => c.name === 'wv_session' && c.httpOnly && c.sameSite === 'Lax'))
  await page.waitForSelector('.plot', { timeout: 8000 })
  await page.getByRole('button', { name: 'Users', exact: true }).click()
  await page.getByLabel('Google account email').fill('ui@example.test')
  await page.getByRole('button', { name: 'Invite', exact: true }).click()
  await page.getByText('ui@example.test', { exact: true }).waitFor({ timeout: 4000 })
  await page.screenshot({ path: 'dist/users.png' })
  const user = await browser.newPage()
  await signIn(user, 'ui@example.test')
  assert.equal(await user.getByRole('button', { name: 'Users', exact: true }).count(), 0)
  await user.getByRole('link', { name: 'Settings', exact: true }).click()
  await user.getByText('Installation', { exact: true }).waitFor({ timeout: 5000 })
  await user.reload()
  await user.getByRole('button', { name: 'Sign out' }).waitFor()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByLabel('Remove ui@example.test').click()
  await page.getByText('Removed access for ui@example.test.').waitFor({ timeout: 5000 })
  await user.reload()
  await user.getByRole('button', { name: 'Sign in with Google' }).waitFor({ timeout: 5000 })
  await page.getByLabel('Close', { exact: true }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await checkLogin()
})

test('Google form POST completes a bound login exactly once without callback URL parameters', async () => {
  const { cookie, callback } = await begin('admin@example.test')
  const url = new URL(callback)
  const post = () =>
    fetch(url.origin + url.pathname, {
      method: 'POST',
      headers: { cookie },
      body: url.searchParams,
      redirect: 'manual',
    })
  const result = await post()
  assert.equal(result.status, 303)
  assert.equal(result.headers.get('location'), '/')
  assert.ok(result.headers.getSetCookie().some((v) => v.startsWith('wv_session=')))
  assert.ok(!(await post()).headers.getSetCookie().some((v) => v.startsWith('wv_session=')))
})

test('fresh page-only site shows today on first load and updates on returning to the tab', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const key = 'firstday'
  const created = await api(await login('admin@example.test'), 'sites', 'POST', {
    site: key,
    zone: 'Pacific/Auckland',
    policy: { host: '127.0.0.1', enabled: true, routes: { '/about': 0 } },
  })
  assert.equal(created.status, 200)
  const send = async () => {
    const response = await fetch(site + '/wv/' + key + '/collect', {
      method: 'POST',
      headers: { origin: site, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: crypto.randomUUID(),
        at: Date.now(),
        v: 1,
        version: 1,
        route: '/about',
        nav: 'document',
        lang: 'en',
        width: 450,
      }),
    })
    assert.equal(response.status, 204)
  }
  await send()
  const page = await browser.newPage()
  await signIn(page)
  await page.locator('button.site').click()
  await page.locator('button.option').filter({ hasText: key }).click()
  await page.waitForSelector('.page-only strong', { timeout: 5000 })
  assert.equal(await page.locator('.page-only strong').innerText(), '1')
  assert.ok((await page.locator('body').innerText()).includes('Page-only collection is on'))
  assert.ok((await page.locator('tbody').first().innerText()).includes('100%'))
  await send()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForFunction(() => document.querySelector('.page-only strong')?.innerText === '2', null, {
    timeout: 5000,
  })
  await page.screenshot({ path: 'dist/first-day.png' })
})

test('Search Console binds offline access to an admin session and imports only the chosen property', async () => {
  const session = await login('admin@example.test')
  const other = await login('admin@example.test')
  const path = 'events/search-console'
  assert.equal((await api('', path, 'POST', {})).status, 403)
  const start = await api(session, path, 'POST', {})
  assert.equal(start.status, 200)
  const url = new URL((await start.json()).url)
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/webmasters.readonly')
  assert.equal(url.searchParams.get('access_type'), 'offline')
  const cookie = start.headers.getSetCookie()[0].split(';')[0]
  const callback = await issue(url.href, 'search@example.test', {}, false, true)
  const finishSearch = async (cookie) =>
    (
      await fetch(site + '/auth/google/callback', {
        method: 'POST',
        body: new URL(callback).searchParams,
        headers: { cookie },
        redirect: 'manual',
      })
    ).headers.get('location')
  assert.match(await finishSearch(''), /failed/)
  assert.match(await finishSearch(cookie), /choose/)
  assert.match(await finishSearch(cookie), /failed/)
  const status = async (who = session) => (await api(who, path)).json()
  assert.deepEqual((await status(other)).properties, [])
  const pending = await status()
  assert.deepEqual(pending.properties, ['sc-domain:127.0.0.1'])
  assert.ok(!JSON.stringify(pending).includes('fixture-refresh'))
  const config = { account: pending.properties[0], generative: true, queries: true, days: 1 }
  assert.equal((await api(other, path, 'PUT', config)).status, 400)
  assert.equal((await api(session, path, 'PUT', { ...config, account: 'sc-domain:other.test' })).status, 400)
  assert.equal((await api(session, path, 'PUT', config)).status, 200)
  assert.equal((await status()).account, config.account)
  for (let i = 0; i < 60 && !(await status()).refreshed; i++) await new Promise((r) => setTimeout(r, 100))
  assert.ok((await status()).refreshed)
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  const report = await (await api(session, 'events/marketing', 'POST', { start: day, end: day })).json()
  const facts = report.facts.filter((x) => x.account === config.account)
  assert.equal(facts.find((x) => x.level === 'ai').clicks, 2)
  assert.equal(facts.find((x) => x.level === 'query').label, 'local meetup')
  assert.equal((await api(session, path, 'DELETE')).status, 200)
  assert.equal((await status()).account, null)
  assert.equal((await api(session, path, 'PUT', config)).status, 400)
})

test('admin can choose a Search Console property and disconnect from Settings', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(6500)
  await signIn(page)
  await page.locator('aside').getByRole('link', { name: 'Settings' }).click()
  await page.route('https://accounts.google.com/**', async (route) => {
    const url = await issue(route.request().url(), 'search@example.test', {}, false, true)
    await route.fulfill({ status: 302, headers: { location: url } })
  })
  await page.getByRole('button', { name: 'Connect Google Search Console' }).click()
  await page.getByLabel('Search Console property').waitFor()
  assert.equal(await page.getByLabel('Include search queries').isChecked(), false)
  await page.getByLabel('Initial import').selectOption('7')
  await page.getByRole('button', { name: 'Start import' }).click()
  await page.getByText('sc-domain:127.0.0.1', { exact: true }).first().waitFor()
  page.on('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await page.getByRole('button', { name: 'Connect Google Search Console' }).waitFor()
})

test('SEO report updates in place when the newest dates return no data during import', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(8500)
  await signIn(page)
  let loads = 0
  await page.route('**/api/v1/events/marketing', (route) => {
    const importing = ++loads === 1
    return route.fulfill({
      json: {
        importing,
        runs: [
          { provider: 'search', account: 'sc-domain:example.org', days: importing ? 2 : 7, failures: 0 },
        ],
        facts: importing
          ? []
          : [
              {
                level: 'total',
                provider: 'search',
                account: 'sc-domain:example.org',
                days: 4,
                latest: '2026-12-14',
                clicks: 50,
                impressions: 1708,
              },
            ],
      },
    })
  })
  await page.locator('aside').getByRole('link', { name: 'SEO & GEO' }).click()
  await page.getByText(/Import in progress/).waitFor()
  await page.getByText('1,708', { exact: true }).waitFor()
  await page
    .getByText(/14 Dec 2026/)
    .first()
    .waitFor()
  assert.equal(await page.getByRole('button', { name: 'Sync dates' }).isEnabled(), true)
})

test('dashboard links survive login, refresh, site switches and browser history', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5500)
  const path = '/sites/events/seo-geo'
  const response = await page.goto(site + path)
  assert.equal(response.status(), 200)
  await signIn(page, undefined, path)
  const current = async (name, url) => {
    await page.locator('aside a[aria-current="page"]').filter({ hasText: name }).waitFor()
    await page.waitForURL(site + url)
    assert.equal(new URL(page.url()).pathname, url)
    assert.ok((await page.title()).includes(name))
  }
  await current('SEO & GEO', path)
  const links = page.locator('aside a')
  assert.equal(new Set(await links.evaluateAll((as) => as.map((a) => a.pathname))).size, 13)
  await page.getByRole('button', { name: 'Connection settings' }).click()
  await current('Settings', '/sites/events/settings')
  await page.reload()
  await current('Settings', '/sites/events/settings')
  await page.goBack()
  await current('SEO & GEO', path)
  await page.goForward()
  await current('Settings', '/sites/events/settings')
  await page.locator('aside').getByRole('link', { name: 'Real time' }).click()
  await current('Real time', '/sites/events/real-time')
  await page.locator('aside .site').click()
  await page.locator('button.option').filter({ hasText: 'fieldnotes.nz' }).click()
  await current('Real time', '/sites/journal/real-time')
  await page.goBack()
  await current('Real time', '/sites/events/real-time')
  assert.equal((await page.request.get(site + '/api/v1/missing')).status(), 404)
})

test('report shortcuts, dates and filters survive navigation, reload and history', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(9000)
  await signIn(page)
  await page.locator('.plot').waitFor()
  await page.getByRole('button', { name: 'Last 7 days', exact: true }).click()
  await page.getByRole('button', { name: 'Last week', exact: true }).click()
  await page.getByLabel('Compare with').selectOption('none')
  await page.getByRole('button', { name: 'Apply dates' }).click()
  await page.locator('.plot').waitFor()
  assert.match(page.url(), /compare=none/)
  await page.getByRole('button', { name: 'Mobile', exact: false }).first().click()
  await page.locator('.filter').first().waitFor()
  const url = page.url()
  assert.match(url, /device=Mobile/)
  await page.reload()
  await page.locator('.plot').waitFor()
  assert.match(await page.locator('.filter').first().innerText(), /Mobile/)
  await page.getByRole('button', { name: 'Watch replays', exact: true }).first().click()
  await page.waitForURL(/replays.*device=Mobile/)
  await page.goBack()
  assert.equal(page.url(), url)
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await page.getByRole('link', { name: 'Content', exact: true }).click()
  await page.getByRole('button', { name: 'Heatmap', exact: true }).first().click()
  await page.getByRole('dialog').getByText('Scroll depth', { exact: true }).waitFor()
  await page.getByLabel('Close', { exact: true }).click()
  await page.getByRole('link', { name: 'Goals', exact: true }).click()
  await page.getByText('Goal breakdown', { exact: true }).waitFor()
  await page.getByLabel('Break down by').selectOption('device')
  await page.getByText('Converting sessions', { exact: true }).first().waitFor()
  await page.goto(site + '/sites/events/content#page=%2Flab%2F')
  const lab = page
    .locator('tr')
    .filter({ has: page.locator('a[href$="/lab/"]') })
    .first()
  await lab.getByText('Upcoming events', { exact: false }).first().waitFor()
  await lab.getByRole('button', { name: 'Heatmap' }).click()
  await page.getByLabel('Heatmap device').selectOption('Mobile')
  await page.locator('.heat svg ellipse').first().waitFor()
  await page
    .frameLocator('iframe[title="Recorded layout"]')
    .frameLocator('iframe')
    .locator('.card')
    .first()
    .waitFor()
  await page.screenshot({ path: 'dist/heatmap.png' })
  await page.getByLabel('Close', { exact: true }).click()
  await lab.getByRole('button', { name: 'Play latest' }).click()
  await page.getByRole('slider', { name: 'Seek' }).waitFor()
})

test('Heatmaps button is visible without scrolling on mobile and supports direct page links', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  await signIn(page, undefined, '/sites/events/content')
  await page.setViewportSize({ width: 390, height: 844 })
  const button = page.getByRole('button', { name: 'Heatmaps', exact: true })
  await button.waitFor()
  const box = await button.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844)
  await button.click()
  const picker = page.getByLabel('Heatmap page', { exact: true })
  await picker.selectOption('/')
  assert.match(page.url(), /heatmap=%2F$/)
  await picker.selectOption('/lab/')
  assert.match(page.url(), /heatmap=%2Flab%2F/)
  await page.reload()
  await picker.waitFor()
  assert.equal(await picker.inputValue(), '/lab/')
  assert.equal(await page.getByLabel('Heatmap device').inputValue(), 'Mobile')
  await page.locator('.heat svg ellipse').first().waitFor()
  assert.ok(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.getByLabel('Close', { exact: true }).click()
  assert.ok(!page.url().includes('heatmap='))
  await page.getByRole('button', { name: 'Routes', exact: true }).click()
  await button.click()
  await picker.waitFor()
})

test('custom dimensions report switches counts and filters goals and replays via links', async (t) => {
  const admin = await login('admin@example.test')
  const siteId = 'dimensions'
  const dimensions = {
    topic: { label: 'Reading topic', values: ['Art', 'Music'] },
    format: { label: 'Format', values: ['Print', 'Online'] },
  }
  assert.equal(
    (
      await api(admin, 'sites', 'POST', {
        site: siteId,
        zone: 'UTC',
        policy: { host: '127.0.0.1', recognize: true, enabled: true, routes: { '/': 0 }, dimensions },
      })
    ).status,
    200,
  )
  const token = crypto.randomUUID()
  const base = Date.now() - 4000000
  for (const [i, topic, format] of [
    [0, 'Art', 'Print'],
    [1, 'Music', 'Online'],
    [2, 'Art', 'Online'],
  ]) {
    const at = base + i * 1900000
    const v = {
      v: 1,
      id: crypto.randomUUID(),
      version: 1,
      at,
      route: '/',
      width: 1024,
      lang: 'en',
      nav: 'document',
      token: i === 2 ? crypto.randomUUID() : token,
      tab: crypto.randomUUID(),
      dimensions: { at, values: { topic, format } },
    }
    assert.equal(
      (
        await fetch(site + '/wv/' + siteId + '/collect', {
          method: 'POST',
          headers: { origin: site, 'content-type': 'application/json' },
          body: JSON.stringify(v),
        })
      ).status,
      204,
    )
  }
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(7000)
  await signIn(page, undefined, '/sites/dimensions/audience')
  const panel = page.locator('section').filter({ hasText: 'Custom dimensions' }).first()
  await panel.getByText('Reading topic', { exact: true }).first().waitFor()
  const art = panel.locator('tr').filter({ hasText: 'Art' })
  assert.match(await art.innerText(), /50%/)
  await panel.getByRole('button', { name: 'Sessions', exact: true }).click()
  assert.match(await art.innerText(), /66.7%/)
  await art.click()
  await page.waitForURL(/custom%3Atopic=Art/)
  await page.reload()
  await panel.getByText('Reading topic', { exact: true }).first().waitFor()
  await page.getByRole('button', { name: 'Watch replays', exact: true }).click()
  await page.waitForURL(/replays.*custom%3Atopic=Art/)
})
