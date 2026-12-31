import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID as uuid } from 'node:crypto'
const origin = process.env.WV_TEST || 'http://127.0.0.1:7340',
  site = 'test-' + uuid().slice(0, 8),
  other = site + 'b'
const headers = {
  authorization: 'Bearer ' + process.env.WV_ADMIN_KEY,
  'content-type': 'application/json',
  origin,
}
async function request(
  path,
  body,
  status = 200,
  method = body ? 'POST' : 'GET',
  token = process.env.WV_ADMIN_KEY,
) {
  const res = await fetch(origin + path, {
    method,
    headers: { ...headers, authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  assert.equal(res.status, status, path + ' ' + text.slice(0, 150))
  if (status === 200) return JSON.parse(text)
}
const api = (path, body, ...args) => request('/api/v1/' + site + '/' + path, body, ...args)
const send = (b, s = site, status = 204) => request('/wv/' + s + '/collect', b, status)
const stamp = Date.now() - 3700000,
  token = uuid(),
  tab = uuid()
const view = (data = {}) => ({
  v: 1,
  version: 1,
  id: uuid(),
  at: stamp,
  nav: 'document',
  width: 810,
  lang: 'en',
  route: '/',
  token,
  tab,
  score: 25,
  ...data,
})
const fixture = async (s = site) =>
  request('/api/v1/sites', {
    site: s,
    zone: 'Pacific/Auckland',
    policy: {
      host: '127.0.0.1',
      enabled: true,
      recognize: true,
      replay: true,
      rate: 50,
      codes: ['newsletter', 'email', 'cta'],
      routes: { '/': null, '/detail': 0 },
    },
  })
const summary = (r) => r.summary.find((s) => s.period === 1)
test('two visits, scoped identity, duplicates, anonymous and last reading wins', async () => {
  await fixture()
  await fixture(other)
  const a = view({
    source: { medium: 'email', source: 'newsletter' },
    metrics: [{ name: 'LCP', seq: 1, value: 100 }],
  })
  await Promise.all([send(a), send(a)])
  const m = { ...a, metrics: [{ name: 'LCP', seq: 2, value: 350 }] }
  await send(m)
  await send(a)
  await send(m)
  const b = view({ at: stamp + 5000, parent: a.id, route: '/detail' })
  await send(b)
  await send(view({ at: stamp + 6000, tab: uuid(), route: '/detail' }))
  await send(view({ at: stamp + 1806000 }))
  await send(a, other)
  const report = await api('report', {})
  const s = summary(report)
  assert.deepEqual([s.browsers, s.sessions, s.views, s.repeat_visit], [1, 2, 4, 1])
  assert.equal(report.paths.find((p) => p.page === '/' && p.following === '/detail').views, 1)
  assert.equal(report.performance.find((p) => p.dimension === 'total').p75, 350)
  const sessions = await api('sessions', {})
  assert.equal(sessions[0].entry.channel, 'Direct / unknown')
  assert.equal(sessions[0].original.source, 'newsletter')
  const browser = sessions[0].browser
  const history = await api('history/' + browser)
  assert.equal(history.length, 4)
  assert.equal(history.filter((p) => p.metrics).length, 1)
  await request('/api/v1/' + other + '/history/' + browser, undefined, 404)
  await send(view({ token: undefined, tab: undefined, score: undefined }))
  const five = summary(await api('report', {}))
  assert.equal(five.views, 5)
  assert.equal(five.anonymous, 1)
  assert.equal(five.browsers, 1)
  await send({ ...a, token: uuid() }, site, 400)
  await send({ ...a, free: 'FAKESECRET' }, site, 400)
  const analyst = (await api('grants/viewer', { role: 'analyst' }, 200, 'PUT')).key
  await api('history/' + browser, undefined, 200, 'GET', analyst)
  await request('/api/v1/' + other + '/report', {}, 403, 'POST', analyst)
  await api('replay/' + a.id, undefined, 403, 'GET', analyst)
  await api('grants/viewer', undefined, 200, 'DELETE')
  await api('history/' + browser, undefined, 403, 'GET', analyst)
  await api('history/' + browser, undefined, 200, 'DELETE')
  assert.equal(summary(await api('report', {})).views, 1)
})
test('100 eligible sessions, 20 pricing views, 12 clicks, 4 durable outcomes, and ordered funnel', async () => {
  const name = site + 'c'
  await fixture(name)
  const call = (path, data) => request('/api/v1/' + name + '/' + path, data)
  for (const [goal, kind, label, unit] of [
    ['Pricing', 'page', '/detail', 'session'],
    ['CTA', 'click', 'cta', 'event'],
    ['Demo', 'confirmed', 'demo', 'event'],
  ])
    await call('goals', { name: goal, kind, label, unit, enabled: true, engaged: true, backfill: true })
  for (let i = 0; i < 100; i++) {
    const b = view({
      token: uuid(),
      route: i < 20 ? '/detail' : '/',
      events: Array.from({ length: i < 2 ? 2 : i < 10 ? 1 : 0 }, (_, j) => ({
        id: uuid(),
        kind: 'click',
        label: 'cta',
        at: stamp + 10 + j,
      })),
      metrics: i < 4 ? [{ name: 'LCP', value: 100 * (i + 1), seq: 1 }] : [],
    })
    await send(b, name)
    if (i < 4) {
      const x = { key: uuid(), label: 'demo', view: b.id, at: new Date(stamp + 1000) }
      assert.equal((await call('outcomes', x)).created, true)
      if (i < 2) assert.equal((await call('outcomes', x)).created, false)
    }
  }
  const r = await call('report', { steps: ['Pricing', 'CTA', 'Demo'] })
  assert.equal(summary(r).sessions, 100)
  assert.deepEqual(
    r.funnel.map((x) => x.sessions),
    [20, 10, 4],
  )
  const dropoffs = await call('sessions', { steps: ['Pricing', 'CTA', 'Demo'], depth: 2, minutes: 30 })
  assert.equal(dropoffs.length, 6)
  assert.equal(r.goals.find((g) => g.name === 'CTA').total, 12)
  assert.equal(r.goals.find((g) => g.name === 'Demo').total, 4)
  assert.equal(r.performance.find((m) => m.dimension === 'total').p75, 325)
  assert.equal(summary(await call('report', { filters: { goal: 'Demo' } })).sessions, 4)
})
test('marketing totals stay independent from conversion rows', async () => {
  const date = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
  const r = await request('/api/v1/events/marketing', { start: date(7), end: date(1) })
  assert.equal(r.paid.length, 1)
  assert.equal(r.paid[0].cost / r.paid[0].clicks, 2000000)
  assert.ok(r.facts.some((f) => f.level === 'ai' && f.position === null))
})
test('sample boundaries, chunk gaps, invalid vocabulary and site isolation', async () => {
  const name = site + 'd'
  await fixture(name)
  const first = view({ at: Date.now() - 5000, score: 49 })
  await send(first, name)
  const snap = {
    ms: 0,
    change: { kind: 'Snapshot', root: { id: 1, tag: 0 }, width: 390, height: 844, x: 0, y: 0 },
  }
  const packet = { v: 1, version: 1, id: first.id, token: first.token, seq: 0, frames: [snap] }
  const url = '/wv/' + name + '/record',
    path = '/api/v1/' + name + '/replay/' + first.id
  await request(url, { ...packet, frames: [{ ...snap, change: { ...snap.change, raw: 'FAKESECRET' } }] }, 400)
  await request(url, { ...packet, token: uuid() }, 403)
  await request(url, packet, 204)
  await request(url, packet, 204)
  await request(url, { ...packet, seq: 2, frames: [{ ms: 3000, change: { kind: 'End' } }] }, 204)
  const partial = await request(path)
  assert.equal(partial.complete, false)
  assert.equal(partial.frames.length, 1)
  assert.equal(partial.segments[0].duration, 1000, 'the missing packet cuts off the later end frame')
  assert.equal(partial.segments[0].complete, false)
  const isolated = name + '-other'
  await fixture(isolated)
  await request('/wv/' + isolated + '/record', packet, 403)
  const only = summary(await request('/api/v1/' + name + '/report', {}))
  assert.equal(only.views, 1)
  assert.equal(only.selected, 1)
  const skipped = view({ at: first.at + 1000, score: 50, token: uuid() })
  await send(skipped, name)
  await request(url, { ...packet, token: skipped.token, id: skipped.id }, 403)
  const settings = await request('/api/v1/' + name + '/settings')
  settings.policy.deny = ['/']
  await request('/api/v1/' + name + '/settings', settings, 200, 'PUT')
  await request(url, { ...packet, version: 2 }, 403)
  await request(path, undefined, 200, 'DELETE')
  await request(path, undefined, 404)
  assert.equal(summary(await request('/api/v1/' + name + '/report', {})).views, 2)
})
test('paid first touch, direct conversion, signed refund, duplicate outcome and no spend multiplication', async () => {
  const name = site + 'paid'
  await fixture(name)
  const paid = view({ token: uuid(), source: { paid: true, campaign: '2103' } })
  const second = view({ token: paid.token, at: stamp + 1800000 })
  await send(paid, name)
  await send(second, name)
  const call = (path, data) => request('/api/v1/' + name + '/' + path, data)
  await call('goals', {
    name: 'Order',
    kind: 'confirmed',
    label: 'order',
    unit: 'event',
    backfill: true,
    enabled: true,
    engaged: true,
  })
  const order = {
    key: uuid(),
    label: 'order',
    view: second.id,
    amount: 30000000,
    currency: 'NZD',
    at: new Date(stamp + 1801000),
  }
  await call('outcomes', order)
  await call('outcomes', order)
  await call('outcomes', { ...order, key: uuid(), label: 'refund', amount: -10000000 })
  const r = await call('report', {})
  assert.equal(r.attribution.find((a) => a.model === 'Session').channel, 'Direct / unknown')
  assert.equal(r.attribution.find((a) => a.model.startsWith('Last')).campaign, '2103')
  assert.equal(r.outcomes.length, 2)
  const data = await call('marketing', { start: r.start, end: r.end, outcome: 'order' })
  assert.equal(data.sales.NZD, 20000000)
})
test('replay selection is stable across tabs and eligibility stays independent from traffic', async () => {
  const name = site + 's'
  await fixture(name)
  const a = view({ token: uuid(), score: 70 })
  await send(a, name)
  await send(view({ at: stamp + 3000, token: a.token, score: 1, tab: uuid() }), name)
  let stats = summary(await request('/api/v1/' + name + '/report', {}))
  assert.equal(stats.sessions, 1)
  assert.equal(stats.eligible, 2)
  assert.equal(stats.selected, 0)
  const settings = await request('/api/v1/' + name + '/settings')
  settings.policy.replay = false
  await request('/api/v1/' + name + '/settings', settings, 200, 'PUT')
  assert.deepEqual(summary(await request('/api/v1/' + name + '/report', {})), stats)
})
test('site-restricted portfolio, unauthorised dashboard and forbidden configuration', async () => {
  const d = new Date().toISOString().slice(0, 10)
  const name = site + 'portfolio'
  await fixture(name)
  const key = (await request('/api/v1/' + name + '/grants/report', { role: 'stats' }, 200, 'PUT')).key
  const sites = await request('/api/v1/portfolio', { start: d, end: d }, 200, 'POST', key)
  assert.deepEqual(
    sites.map((x) => x.site),
    [name],
  )
  await request('/api/v1/' + name + '/settings', undefined, 403, 'GET', key)
  await request('/api/v1/' + name + '/sessions', {}, 403, 'POST', key)
  await request('/api/v1/sites', undefined, 403, 'GET', 'none')
})

test('anonymous timings update a single immutable view and cannot carry interactions', async () => {
  const name = site + 'perf'
  await fixture(name)
  const b = view({ id: uuid(), token: undefined, tab: undefined, score: undefined })
  const timing = (seq, value) => ({ ...b, metrics: [{ name: 'LCP', seq, value }] })
  await send(b, name)
  await send(timing(2, 375), name)
  await send(timing(1, 100), name)
  await send(timing(2, 375), name)
  await send({ ...b, nav: 'route', metrics: [{ name: 'Route', seq: 1, value: 5 }] }, name, 400)
  await send({ ...b, events: [{ id: uuid(), kind: 'click', label: 'cta', at: b.at }] }, name, 400)
  const r = await request('/api/v1/' + name + '/report', {})
  assert.equal(summary(r).views, 1)
  assert.equal(summary(r).sessions, 0)
  const lcp = r.performance.find((x) => x.metric === 'LCP' && x.dimension === 'total')
  assert.deepEqual([lcp.samples, lcp.p75], [1, 375])
})

test('Any click combines retained clicks, outbound links and downloads for just one label', async () => {
  const name = site + 'clicks'
  await fixture(name)
  const call = (path, data) => request('/api/v1/' + name + '/' + path, data)
  const events = ['click', 'outbound', 'download', 'impression', 'click'].map((kind, i) => ({
    id: uuid(),
    kind,
    label: i === 4 ? 'newsletter' : 'cta',
    at: stamp + i,
  }))
  await send(view({ events }), name)
  for (const kind of ['any-click', 'click'])
    await call('goals', {
      name: kind,
      kind,
      label: 'cta',
      unit: 'event',
      enabled: true,
      engaged: true,
      backfill: true,
    })
  const report = await call('report', {})
  assert.equal(report.goals.find((g) => g.name === 'any-click')?.conversions, 3)
  assert.equal(report.goals.find((g) => g.name === 'click').conversions, 1)
  assert.equal(report.clicks.cta, 3)
  assert.equal(report.clicks.newsletter, 1)
  assert.equal(summary(await call('report', { filters: { goal: 'any-click' } })).sessions, 1)
})

test('report tools count only goal pages, keep nonconverters and map recorded clicks', async () => {
  const name = site + 'tools'
  await fixture(name)
  const call = (path, body) => request('/api/v1/' + name + '/' + path, body)
  const at = Date.now() - 60000
  const first = view({ at })
  await send(first, name)
  const detail = view({
    route: '/detail',
    at: at + 2000,
    parent: first.id,
    events: [0, 1].map((i) => ({ at: at + 2200 + i, kind: 'click', label: 'cta', id: uuid() })),
  })
  await send(detail, name)
  await send(view({ at, route: '/detail', token: uuid() }), name)
  await call('goals', {
    name: 'Tickets',
    kind: 'click',
    label: 'cta',
    unit: 'event',
    enabled: true,
    engaged: true,
    backfill: true,
  })
  const breakdown = await call('goal-breakdown', {
    goal: 'Tickets',
    dimension: 'page',
    filters: { goal: 'Tickets' },
  })
  const row = breakdown.find((x) => x.label === '/detail')
  assert.deepEqual([row.sessions, row.converted, row.events], [2, 1, 2])
  assert.equal(breakdown.find((x) => x.label === '/').converted, 0)
  assert.equal((await call('goal-breakdown', { goal: 'Tickets', dimension: 'device' }))[0].converted, 1)
  await request(
    '/wv/' + name + '/record',
    {
      id: first.id,
      token: first.token,
      v: 1,
      seq: 0,
      version: 1,
      frames: [
        {
          ms: 0,
          change: { kind: 'Snapshot', root: { id: 1, tag: 0 }, width: 1000, height: 500, x: 0, y: 0 },
        },
        ...[10, 60, 200].map((ms) => ({ ms, change: { kind: 'Click', id: 1, x: 120, y: 100 } })),
        { ms: 500, change: { kind: 'End' } },
      ],
    },
    204,
  )
  const map = await call('heatmap', { page: '/', device: 'Desktop' })
  assert.equal(map.clicks, 3)
  assert.equal(map.repeats, 1)
  assert.equal(map.cells[0].count, 3)
  assert.ok(!JSON.stringify(map).includes('Snapshot'))
  assert.equal((await call('heatmap', { page: '/', device: 'Mobile' })).clicks, 0)
  const matching = await call('sessions', { filters: { goal: 'Tickets', recorded: 'yes' } })
  assert.equal(matching[0].recording, first.id)
  const current = await call('report', { compare: 'none' })
  assert.equal(current.prior, null)
  const comparison = await call('report', {
    compare: 'custom',
    compareStart: current.start,
    compareEnd: current.end,
  })
  assert.equal(comparison.summary.find((x) => x.period === 0).views, 3)
  assert.equal(comparison.changes.length, 0)
  const annual = await call('report', { compare: 'year' })
  assert.equal(annual.prior.slice(0, 4), String(Number(current.start.slice(0, 4)) - 1))
})

test('custom dimensions count the latest selection per session and browser independently', async () => {
  const name = site + 'prefs'
  await fixture(name)
  const call = (p, ...args) => request('/api/v1/' + name + '/' + p, ...args)
  const { policy } = await call('settings')
  policy.dimensions = {
    area: { label: 'Search area', values: ['North', 'South', 'All'] },
    place: { label: 'Search place', values: ['City', 'All'] },
  }
  await call('settings', { policy, version: 1 }, 200, 'PUT')
  const pick = (at, area, place = 'All') => ({ at, values: { area, place } })
  const a = view({ version: 2, dimensions: pick(stamp, 'North', 'City') })
  await send(a, name)
  const updated = { ...a, dimensions: pick(stamp + 500, 'South') }
  await send(updated, name)
  await send(updated, name)
  await send(a, name)
  await send(view({ version: 2, at: stamp + 1000 }), name)
  const later = stamp + 2000000
  await send(view({ version: 2, at: later, dimensions: pick(later, 'North', 'City') }), name)
  await send(view({ version: 2, at: later, token: uuid(), dimensions: pick(later, 'All') }), name)
  await send(view({ version: 2, at: later, token: uuid() }), name)
  await send({ ...a, dimensions: pick(stamp + 1000, 'PRIVATE') }, name, 400)
  await send({ ...a, dimensions: { at: stamp, values: { unapproved: 'All' } } }, name, 400)
  await send({ ...a, id: uuid(), token: undefined, tab: undefined, score: undefined }, name, 400)
  const report = await call('report', {})
  assert.equal(summary(report).sessions, 4)
  const values = report.dimensions.filter((x) => x.name === 'area')
  const counts = Object.fromEntries(values.map((x) => [x.value, [x.sessions, x.browsers]]))
  assert.deepEqual(counts, { South: [1, 0], North: [1, 1], All: [1, 1] })
  assert.equal(
    (await call('report', { filters: { 'custom:area': 'South' } })).dimensions.find((x) => x.name === 'place')
      .value,
    'All',
  )
  const north = await call('report', { filters: { 'browser:area': 'North' } })
  assert.equal(summary(north).sessions, 2)
  assert.equal(north.dimensions.find((x) => x.name === 'place' && x.browsers === 1).value, 'City')
  assert.equal((await call('sessions', { filters: { 'custom:area': 'South' } })).length, 1)
  await call('goals', {
    name: 'Home',
    kind: 'page',
    label: '/',
    unit: 'event',
    enabled: true,
    engaged: true,
    backfill: true,
  })
  const goals = await call('goal-breakdown', { goal: 'Home', dimension: 'custom:area' })
  assert.equal(goals.find((x) => x.label === 'South').converted, 1)
})
