import { signIn } from '../tests/support/google.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 120))
  })
  await signIn(page)
  await page.waitForSelector('.plot', { timeout: 6000 })
  await page.screenshot({ path: 'dist/desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'dist/mobile.png' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.setViewportSize({ width: 1340, height: 950 })
  for (const name of [
    'Acquisition',
    'Content',
    'Audience',
    'Performance',
    'Goals',
    'SEO & GEO',
    'Google Ads',
    'Sessions',
    'Replays',
    'Archive',
    'Settings',
    'Real time',
    'Overview',
  ]) {
    await page.locator('aside').getByRole('button', { name, exact: true }).click()
    await page.waitForTimeout(260)
    if (name === 'Content') {
      const link = page.locator('a[href*="/events/3"]').first()
      await link.waitFor({ timeout: 5000 })
      assert.equal(await link.getAttribute('target'), '_blank')
      await page.getByRole('button', { name: 'Routes', exact: true }).click()
      await page.getByText('/events/:id', { exact: true }).first().waitFor({ timeout: 3000 })
    }
    if (name === 'Goals') {
      await page.getByRole('button', { name: 'Goal', exact: true }).click()
      await page.getByRole('combobox', { name: /Evidence/ }).selectOption('Any click', { timeout: 5000 })
      await page.getByLabel('Route or label').fill('city')
      await page.getByText(/Matching occurrences in report · [1-9]/).waitFor({ timeout: 5000 })
    }
    if (name === 'Sessions') {
      await page.locator('tbody button.mono').first().click({ timeout: 15000 })
      await page.waitForSelector('.event', { timeout: 15000 })
      await page.getByLabel('Close', { exact: true }).click()
    }
    if (name === 'Replays') {
      const toggle = (label) => page.getByRole('button', { name: label, exact: true })
      await toggle('Pause recording').click({ timeout: 6500 })
      await toggle('Enable recording').click({ timeout: 6500 })
      await toggle('Pause recording').waitFor({ timeout: 6500 })
    }
    if (name === 'Replays' && process.env.CHECK_PLAY) {
      await page.locator('tbody').getByText('Play').first().click({ timeout: 15000 })
      await page.locator('.modal .primary:enabled').click({ timeout: 6000 })
      await page.waitForTimeout(450)
      await page.screenshot({ path: 'dist/replay.png' })
      await page.getByLabel('Close', { exact: true }).click()
    }
    if (name === 'Settings') {
      const choose = (label) => page.getByRole('button', { name: label, exact: true }).click()
      const snippet = page.locator('code.snippet')
      await choose('Analytics only')
      assert.match(await snippet.textContent(), /src="\/wv\/worldview.js"/)
      assert.doesNotMatch(await snippet.textContent(), /worldview-rp\.js/)
      await choose('Replay only')
      assert.match(await snippet.textContent(), /worldview-rp\.js/)
      assert.doesNotMatch(await snippet.textContent(), /worldview\.js/)
      await choose('Both')
      await choose('Subdomain')
      assert.match(await snippet.textContent(), /analytics\.localhost/)
      await choose('Central server')
      assert.equal((await snippet.textContent()).split('<script ').length, 3)
      await page.screenshot({ path: 'dist/installation.png' })
      await choose('Same origin')
    }
    if (name === 'Google Ads') await page.getByText('Auckland search').waitFor({ timeout: 6000 })
    console.log(name, await page.locator('h2').allTextContents(), errors)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
