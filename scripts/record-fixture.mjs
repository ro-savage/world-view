// Runs only against a loopback demo. Store the sanitized frame stream, never credentials.
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'
const origin = 'http://127.0.0.1:7340'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 Mobile Chrome/134.0',
  })
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(origin + '/')
      ? r.continue()
      : r.abort(),
  )
  await page.goto(origin + '/lab/?utm_medium=email&utm_source=newsletter&utm_campaign=december')
  await page.waitForFunction(() => window.WorldView?.view())
  const id = await page.evaluate(() => window.WorldView.view())
  await page.waitForTimeout(1000)
  await page.mouse.move(110, 205, { steps: 5 })
  await page.locator('[data-city=Auckland]').click()
  await page.waitForTimeout(1300)
  await page.locator('a.card').first().click()
  await page.waitForTimeout(1000)
  const r = await fetch(origin + '/api/v1/events/replay/' + id, {
    headers: { authorization: 'Bearer ' + process.env.WV_ADMIN_KEY },
  })
  const data = await r.json()
  if (!data.complete || !data.frames.some((f) => f.change.kind === 'Patch')) throw Error('Missing replay')
  await writeFile('sql/fixture.json', JSON.stringify(data.frames))
  console.log(data.frames.length, 'sanitized frames', data.frames.at(-1).ms, 'ms')
} finally {
  await browser.close()
}
