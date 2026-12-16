// Mount on /wv/* in a server-side Fetch handler. Provide no visitor cookies,
// authorization, referrer, raw search parameters or arbitrary upstream paths.
export async function forward(
  request: Request,
  settings: { site: string; origin: string; upstream: string; key: string },
) {
  const { pathname } = new URL(request.url)
  const site = '/wv/' + settings.site + '/'
  const get = ['/wv/worldview.js', '/wv/worldview-rp.js', '/wv/record.js', site + 'config'].includes(pathname)
  const post = ['collect', 'record', 'forget'].some((k) => pathname === site + k)
  if (!((get && request.method === 'GET') || (post && request.method === 'POST')))
    return new Response(null, { status: 404 })
  if (post && request.headers.get('Origin') !== settings.origin) return new Response(null, { status: 403 })
  const headers = new Headers({ 'X-WV-Key': settings.key })
  for (const k of ['Content-Type', 'Origin', 'User-Agent', 'Sec-GPC']) {
    const v = request.headers.get(k)
    if (v) headers.set(k, v)
  }
  try {
    const init: RequestInit & { duplex?: string } = {
      method: request.method,
      headers,
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
      credentials: 'omit',
    }
    if (post) {
      init.body = request.body
      init.duplex = 'half'
    }
    const response = await fetch(new URL(pathname, settings.upstream), init)
    return new Response(response.body, {
      status: response.status,
      headers: {
        'Content-Type': response.headers.get('Content-Type') || 'text/plain',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return new Response(null, { status: 503 })
  }
}
