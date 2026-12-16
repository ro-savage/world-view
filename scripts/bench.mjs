import { chromium } from 'playwright'
import { gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
const host = process.env.WV_TEST || 'http://127.0.0.1:7340'
const browser = await chromium.launch()
try {
  const median = (x) => x.sort((a, b) => a - b)[Math.floor(x.length / 2)]
  const runs = []
  let mode = 0,
    bytes = 0
  const config = await (await fetch(host + '/wv/events/config')).json()
  for (let i = 0; i < 6; i++)
    for (mode = 0; mode < 3; mode++) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        userAgent: 'Mozilla/5.0 Chrome/130.0 Mobile',
      })
      const client = await page.context().newCDPSession(page)
      await client.send('Performance.enable')
      async function metrics() {
        return Object.fromEntries(
          (await client.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]),
        )
      }
      await page.route('**/*', async (r) => {
        const path = new URL(r.request().url()).pathname
        if ((path === '/wv/worldview.js' && !mode) || (path === '/wv/worldview-rp.js' && mode < 2))
          return r.fulfill({ body: '', contentType: 'text/javascript' })
        if (path.endsWith('/config'))
          return r.fulfill({ json: { ...config, policy: { ...config.policy, replay: mode === 2 } } })
        if (r.request().method() === 'POST') {
          bytes += r.request().postDataBuffer()?.length || 0
          return r.fulfill({ status: 204 })
        }
        return r.continue()
      })
      bytes = 0
      const before = await metrics()
      await page.goto(host + '/lab/')
      await page.waitForTimeout(500)
      const result = await metrics()
      await page.close()
      if (i)
        runs.push({
          mode,
          bytes,
          script: Math.round((result.ScriptDuration - before.ScriptDuration) * 10000) / 10,
          tasks: Math.round((result.TaskDuration - before.TaskDuration) * 10000) / 10,
        })
    }
  for (const i of [0, 1, 2])
    console.log(
      ['baseline', 'analytics', 'analytics + replay'][i],
      Object.fromEntries(
        ['script', 'tasks', 'bytes'].map((k) => [
          k,
          median(runs.filter((r) => r.mode === i).map((r) => r[k])),
        ]),
      ),
    )
  for (const file of ['worldview', 'worldview-rp', 'record'])
    console.log(file + ' gzip', gzipSync(readFileSync('dist/public/wv/' + file + '.js')).length)
} finally {
  await browser.close()
}
