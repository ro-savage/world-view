// Disposable signing provider for integration tests. Browser requests to the
// Google authorization page are intercepted before leaving the machine.
import { createServer } from 'node:http'
import { generateKeyPairSync, randomUUID, sign, createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const origin = process.env.WV_TEST
const admin = 'admin@example.test'
const provider = () => 'http://127.0.0.1:' + process.env.WV_TEST_GOOGLE_PORT
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')

function start() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const codes = new Map()
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname === '/keys')
      return res.end(
        JSON.stringify({
          keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' }],
        }),
      )
    let body = ''
    for await (const c of req) body += c
    if (url.pathname === '/issue') {
      const code = randomUUID()
      codes.set(code, JSON.parse(body))
      return res.end(JSON.stringify({ code }))
    }
    if (
      url.pathname.startsWith('/webmasters/v3/sites') &&
      req.headers.authorization === 'Bearer fixture-access'
    ) {
      if (req.method === 'GET')
        return res.end(
          JSON.stringify({
            siteEntry: [
              { siteUrl: 'sc-domain:127.0.0.1', permissionLevel: 'siteOwner' },
              { siteUrl: 'sc-domain:other.test', permissionLevel: 'siteOwner' },
              { siteUrl: 'https://127.0.0.1/', permissionLevel: 'siteUnverifiedUser' },
            ],
          }),
        )
      const { dimensions, scope } = JSON.parse(body)
      return res.end(
        JSON.stringify({
          rows: [
            {
              keys: [dimensions[0] === 'query' ? 'local meetup' : 'US'],
              clicks: scope === 'generativeAi' ? 2 : 4,
              impressions: 7,
            },
          ],
        }),
      )
    }
    if (url.pathname === '/token' && new URLSearchParams(body).get('refresh_token') === 'fixture-refresh')
      return res.end(JSON.stringify({ access_token: 'fixture-access' }))
    if (url.pathname !== '/token') return res.writeHead(404).end()
    const form = Object.fromEntries(new URLSearchParams(body)),
      record = codes.get(form.code)
    codes.delete(form.code)
    if (
      !record ||
      form.client_id !== 'integration-test' ||
      form.client_secret !== 'fixture-only' ||
      form.grant_type !== 'authorization_code' ||
      form.redirect_uri !== origin + '/auth/google/callback' ||
      createHash('sha256')
        .update(form.code_verifier || '')
        .digest('base64url') !== record.challenge
    )
      return res.writeHead(400).end()
    if (record.search)
      return res.end(
        JSON.stringify({
          access_token: 'fixture-access',
          refresh_token: 'fixture-refresh',
          scope: 'https://www.googleapis.com/auth/webmasters.readonly',
        }),
      )
    const now = Math.floor(Date.now() / 1000)
    const claims = {
      iss: 'https://accounts.google.com',
      aud: form.client_id,
      sub: record.email,
      email: record.email,
      email_verified: true,
      iat: now,
      exp: now + 300,
      nonce: record.nonce,
      ...record.changes,
    }
    const payload = b64({ alg: 'RS256', kid: 'test' }) + '.' + b64(claims)
    const sig = sign('RSA-SHA256', Buffer.from(payload), privateKey)
    if (record.invalidSignature) sig[0] ^= 1
    res.end(JSON.stringify({ id_token: payload + '.' + sig.toString('base64url') }))
  })
  server.listen(0, '127.0.0.1', () => writeFileSync(process.argv[3], String(server.address().port)))
}
if (process.argv[2] === '--serve' && import.meta.url === pathToFileURL(process.argv[1]).href) start()

export async function issue(redirect, email = admin, changes = {}, invalidSignature = false, search = false) {
  const target = new URL(redirect),
    q = target.searchParams
  assert.equal(target.origin, 'https://accounts.google.com')
  assert.equal(q.get('redirect_uri'), origin + '/auth/google/callback')
  assert.equal(
    q.get('scope'),
    search ? 'https://www.googleapis.com/auth/webmasters.readonly' : 'openid email',
  )
  assert.equal(q.get('code_challenge_method'), 'S256')
  assert.ok(q.get('state') && (search || q.get('nonce')) && q.get('code_challenge'))
  const { code } = await (
    await fetch(provider() + '/issue', {
      method: 'POST',
      body: JSON.stringify({
        email,
        nonce: q.get('nonce'),
        challenge: q.get('code_challenge'),
        changes,
        invalidSignature,
        search,
      }),
    })
  ).json()
  const callback = new URL(q.get('redirect_uri'))
  callback.searchParams.set('code', code)
  callback.searchParams.set('state', q.get('state'))
  return callback.href
}

export async function signIn(page, email = admin, path = '') {
  assert.ok(origin && process.env.WV_TEST_GOOGLE_PORT, 'Only available in the isolated test suite')
  await page.route(
    origin + '/auth/google',
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 })
      assert.equal(response.status(), 303)
      const location = await issue(response.headers().location, email)
      await route.fulfill({ response, headers: { ...response.headers(), location } })
    },
    { times: 1 },
  )
  await page.goto(origin + path)
  await page.getByRole('button', { name: 'Sign in with Google' }).click()
  await page.getByRole('button', { name: 'Sign out' }).waitFor({ state: 'attached', timeout: 8000 })
}
