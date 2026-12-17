# Deployment and operations

Run one World View service per environment. Serve the dashboard over HTTPS. Google sign-in and the local invitation list control dashboard access. Expose only the public script and collection routes to websites. Keep the dashboard, credentials and management APIs on a private listener or behind access control.

## Google login

1. In [Google Cloud](https://console.cloud.google.com/auth/clients), configure the Google Auth Platform audience and create an OAuth client of type **Web application**. Sign-in requests only `openid` and `email`. The optional Search Console connection uses a separate consent step on the same client. Use a separate client for file-based imports.
2. Register the exact authorized redirect URI for each environment. Local preview uses `http://127.0.0.1:7340/auth/google/callback`. For a dashboard at `https://dashboard.example.org`, use `https://dashboard.example.org/auth/google/callback`. See [Google's web application flow](https://developers.google.com/identity/protocols/oauth2/web-server). If the Google app has a restricted audience, users also need to be eligible there.
3. Copy [login.env.example](../deploy/login.env.example) to `.env.login` in the project root. Set the four values below. The preview reads this file. The Docker examples supply it with `--env-file`. Restrict it to the operator, keep it out of source control and use a secret manager for production.
4. Start the service. Sign in at the configured dashboard origin with the reserved account. Open **Users**, enter the person's primary Google account email, select **User** or **Admin** and click **Invite**. Share the dashboard address yourself. There is no invitation link, mail delivery or password setup.

| Variable | Meaning |
| --- | --- |
| `WV_PUBLIC_URL` | Exact dashboard origin with scheme and optional port. Use HTTPS except for local loopback. |
| `WV_LOGIN_CLIENT_ID` | Web application client ID issued by Google. |
| `WV_LOGIN_CLIENT_SECRET` | Client secret held by the server. |
| `WV_FIRST_ADMIN_EMAIL` | Required when initializing an empty user list. Use the actual address Google returns for that account. |

### Invitations and sessions

When the user list is empty, startup reserves the first admin address before serving requests. Once any user exists, changing the bootstrap email has no effect. You can remove that variable after initialization. Review the address before starting. A mistaken first address requires a database operator to correct the unclaimed row. Keep a second trusted administrator for recovery.

Addresses are trimmed and compared case-insensitively. Aliases, Gmail dots and plus suffixes remain distinct. The first successful login attaches the verified address to Google's stable account ID. A different Google account cannot take over the invitation later. Google [explains the limits of third-party email verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token). Confirm ownership separately before inviting non-Gmail addresses outside Google Workspace.

Both roles have full, installation-wide website access, including modifying sites, viewing replays and managing scoped API keys. Only admins can manage Search Console connections, list users, invite, change roles and remove accounts. An admin cannot remove or demote themselves. Removing an account ends its dashboard sessions. Revoke any separately issued API keys as part of offboarding.

Login uses a ten-minute, browser-bound, single-use authorization request. The server exchanges the code with PKCE, checks Google's signature, audience, issuer, expiry, nonce and verified email, then issues an opaque seven-day HttpOnly cookie. Credentials and Google tokens never enter dashboard JavaScript. The signed-out page only displays the Google button. Denied or cancelled sign-ins return there. If login is unavailable, check the server startup log, Google redirect URI and invited address. Never log callback query parameters, cookies, authorization headers or tokens at the proxy.

For HTTPS deployments the Google authorization response is posted as a form to avoid putting one-time codes in proxy query logs. Allow POST on the callback. Reverse proxies need to forward the dashboard paths `/auth/google`, `/auth/google/callback` and `/api/v1/*` on the dashboard host. Keep them off monitored website origins. Use the configured public URL directly so the browser-bound cookie returns to the same host.

## Docker

The default target includes PostgreSQL 18. It starts the database on a private Unix socket, creates a database and a non-superuser database role, then starts World View. PostgreSQL and the app share an OS user in this convenience image. For separate process and credential boundaries, use the external target.

Set the Google login variables first. The optional `WV_ADMIN_KEY` enables an installation-wide automation credential with site permissions. Leave it unset unless needed. It cannot manage dashboard users. Use the same proxy key on trusted same-origin forwarding servers only. Direct sites work alongside proxied sites and never need that key. Never include either key in website HTML.

```sh
export WV_PROXY_KEY="$(openssl rand -hex 32)"
docker build -t world-view:local .
docker run -d --name world-view --restart unless-stopped \
  --stop-timeout 45 -p 127.0.0.1:7340:7340 \
  --env-file .env.login -e WV_PROXY_KEY \
  -v world-view-data:/var/lib/postgresql world-view:local
```

For a managed PostgreSQL service such as Azure, create a dedicated database with an owner that can create schemas. Supply a TLS-verified PostgreSQL connection URL as `DATABASE_URL`. The external target omits PostgreSQL entirely. Providing a URL to the bundled image also skips its local server.

```sh
docker build --target external -t world-view:external .
docker run -d --name world-view-external --restart unless-stopped \
  -p 127.0.0.1:7340:7340 -e DATABASE_URL --env-file .env.login -e WV_PROXY_KEY \
  world-view:external
```

Run one of the two examples on a host port. With both images built, `sh scripts/test-docker.sh` checks them on ephemeral loopback ports, including a restart with persisted state. The app initializes the schema transactionally under a PostgreSQL advisory lock on startup. Keep a backup before upgrading. The current bootstrap supports this initial release. Add versioned migrations before making incompatible schema changes.

## Choose a delivery mode

One service can handle any mixture of these modes across different websites. Each site has one configured delivery origin. Register the exact website hostname and reporting timezone. Under **Settings → Installation**, select the mode, fill in the applicable origins and save the policy.

| Mode | Example script URL | Setup |
| --- | --- | --- |
| Same origin | `/wv/worldview.js` | Forward the approved routes on the existing website. This is the default and keeps the browser on one origin. |
| Subdomain | `https://analytics.techevents.co.nz/wv/worldview.js` | Point the subdomain at your collector ingress. Configure a certificate and route that hostname to the public paths. |
| Central server | `https://metrics.example.org/wv/worldview.js` | Use a public HTTPS origin you control. No website DNS or forwarding change is needed. |

**Same origin.** A reverse proxy is a forwarding rule on the website's server or hosting platform. For example, Tech Events can send `/events/329` to Rails as usual and forward the script and collection paths to World View. Adapt the [nginx location](../deploy/nginx.conf) or [Fetch handler](../deploy/forward.ts) for that site ID. Strip cookies, authorization, referrers and query strings. Add `X-WV-Key` from the server environment only. Use verified HTTPS or a private encrypted connection. Disable access logs containing identifiers. The optional MaxMind City lookup requires a mounted database at `WV_MMDB`, a proxy key and a trusted proxy that overwrites `X-WV-IP`. Direct browser installs ignore this header.

**Subdomain and central server.** Both use browser requests directly to the configured collector. Supply only the HTTPS origin, with no path. The website origin defaults to HTTPS plus the registered hostname. Specify an exact origin for a custom port. Plain HTTP is supported for loopback development. The central option is cross-site when the domains differ. The operator of the collector receives the requests and the browser's network address. Browser privacy tools may block them. World View uses storage on the monitored website and omits credentials and referrers from telemetry. It does not use a shared visitor cookie. Choose same-origin delivery if requests must stay entirely on the website origin.

On a direct collector, pass through the following routes and preserve the browser's Origin and CORS headers. Allow the script origin in the website's `script-src` and `connect-src` directives. Configure server-side request size limits, timeouts and rate limits. Do not log visitor headers, IPs, request bodies or URL parameters. Keep the public collector separate from private dashboard authentication. The browser's Origin check helps isolate sites but cannot authenticate a public write.

| Public routes | Methods |
| --- | --- |
| `/wv/worldview.js`, `/wv/worldview-rp.js`, `/wv/record.js` | GET |
| `/wv/{site}/config` | GET |
| `/wv/{site}/collect`, `/wv/{site}/record`, `/wv/{site}/forget` | POST and OPTIONS |

## Choose scripts

Copy the code from Settings into the website head. Script selection changes what you install. The saved policy still determines which routes are approved, whether collection and replay are enabled and how often a session is sampled.

```html
<script defer crossorigin="anonymous" referrerpolicy="no-referrer" data-site="events" src="/wv/worldview.js"></script>
<script defer crossorigin="anonymous" referrerpolicy="no-referrer" data-site="events" src="/wv/worldview-rp.js"></script>
```

- **Analytics only** uses the first line. It measures traffic and real-user performance even in anonymous mode. Recognised sessions also support interaction and history reports. It never downloads rrweb.
- **Replay only** uses the second line. It uploads only recording packets on selected routes. View them under **Replays → Replay-only sessions** as a signed-in user. The script uses a random site-scoped session token that rotates after 30 minutes of inactivity. It creates no analytics page view, persistent browser identity, acquisition evidence or goal. Local storage must be available.
- **Both** uses both tags with the same site ID and collector origin. Both modules share policy, navigation, consent and page identity. Recognised sessions link replay to analytics. If recognition is disabled but replay is explicitly enabled, analytics counts anonymous views and replay stays separate. The recorder implementation `record.js` loads on demand. Never include it manually.

Existing sites using the old combined tracker need to add `worldview-rp.js` to keep recording. Update any same-origin proxy allowlist. Deploy the server and bundles together. Purge stale scripts or allow their five-minute browser cache to expire.

New sites start with only `/` approved, recognition and recording disabled. Approve public routes, marketing codes, control keys and release labels. Exact paths override `:id` patterns. Approve a full public path only if the actual content identifier is safe. Test real-time analytics or open a retained recording to verify installation. For missing data, check hostname, collector origin, proxy key, route, sample rate, consent, GPC and bot exclusions.

Review permission and disclosure requirements for the audience before enabling either script. Load only the permitted tags after required consent. Call `window.WorldView?.off()` to disable both modules, `window.WorldView?.on()` to resume and `window.WorldView?.forget()` to request deletion using the current recognition and replay session tokens. Use forget before clearing storage or opting out. Verify delivery separately for formal requests. Without a persistent identity, previous replay-only sessions cannot be linked to the current session. Sites honour Global Privacy Control by default. Clearing **Honour Global Privacy Control** in Settings permits collection for that site even when GPC is sent. The explicit site opt-out still stops collection. Review permission and disclosure requirements before changing this setting.

## Public pages and location

For an approved route with one numeric placeholder, enable **Public numeric IDs** in Settings to preserve both the route and individual pages. For example, /events/312 can be opened from the page table and counted within /events/:id. Only opt in to public content IDs. Arbitrary labels, tokens, queries and fragments are excluded. Earlier grouped data stays grouped.

For a same-origin deployment behind Cloudflare and Kamal Proxy, mount a local city MMDB and set WV_MMDB, WV_EDGE_PROXY to the immediate trusted proxy hostname and WV_CLOUDFLARE_RANGES to a file of [Cloudflare IP ranges](https://www.cloudflare.com/ips/) in CIDR notation, one per line. Leave forward_headers disabled so Kamal replaces X-Forwarded-For with the actual incoming peer. This mode uses no WV_PROXY_KEY. Require a trusted immediate proxy and an approved edge before using Cloudflare headers. Keep the app port private. Restart after changing the proxy address or the database. The alternative secret-authenticated X-WV-IP forwarding mode remains available.

The lookup uses [DB-IP City Lite](https://db-ip.com/db/download/ip-to-city-lite) or compatible data locally. Keep provider files and ranges current and observe attribution requirements. Country can be available when finer estimates are missing or disagree. Interactive region and city tables require five recognised browsers or five anonymous views per group. Country estimates are visible even for a single view. No coordinates or client address are stored as analytics fields.

## Replay approval

Use **Replays → Pause recording** or **Enable recording** to save the capture switch immediately. This requires the replay loader tag. Individual route percentages, exclusions and retained recordings are preserved. In-flight uploads under a superseded policy can be dropped. New page loads fetch the saved policy.

Keep replay disabled until a private copy passes a seeded-secret and visual comparison. Review the public CSS, CSS class names and fixed text vocabulary for the site. Set these in Settings. Block entire sensitive or reflected-content subtrees with `data-wv-block`. Exclude the entire page if its structure, changes or pointer movements could disclose sensitive information. Only allow reviewed public pages. Login, admin and other sensitive path classes have built-in denials. Explicit denials take precedence. A blank rate inherits the domain default. A zero excludes the route.

### Public text and selections

Mark reviewed public regions with `data-wv-public`. The recorder freezes their initial static text before loading rrweb. New content on the next page load is captured automatically. Keep private components, account messages, search echoes and user-authored previews outside public regions or add `data-wv-block` to them. Only mark the entire body public after auditing all server-rendered text including errors and signed-in content. Do not opt in a region that can reflect query parameters or typed data. A body already edited before capture falls back to the reviewed vocabulary.

```html
<section data-wv-public>
  <h2>Upcoming events</h2>
  <select><option>All cities</option><option>Auckland</option></select>
  <div data-wv-block>Private information</div>
</section>
<script type="application/json" data-wv-options>["All cities", "Auckland CBD", "North Shore"]</script>
```

Native dropdowns replay their labels and selected state. Use the optional fixed JSON list for labels that can appear later in dependent dropdowns. It must come from the site’s public catalogue. The underlying option values are discarded. The operating system’s expanded popup is outside the DOM. Later arbitrary text mutations remain masked. The words in Settings are fallback labels for unmarked or dynamic content. Changes apply to new recordings. Previously masked text cannot be recovered.

The player reconstructs a restricted rrweb stream, including snapshots, DOM changes, classes, approved text, scroll, pointer movement, clicks and resizes. Unapproved text is replaced. Editable elements, arbitrary attributes, inline styles, images, media, source URLs and network activity are excluded. CSS comes from the versioned manifest. Unreviewed layouts can look sparse. Never put secrets in this manifest. It is public to visitors.

Recording is capped at 30 minutes, 360 chunks and approximately 4 MB compressed per view. A chunk is limited to 512,000 bytes expanded and under 110,000 stored. A single seek bar joins available pages in order of their start times. Simultaneous tabs play sequentially. Unrecorded pages are skipped. A missing packet ends that page at its last contiguous frame. The player prepares the next page in its own isolated frame with its original manifest. The page selector jumps between chapters. Delete page affects only the active chapter. Use the metadata to track dropped or partial uploads. Sampling and compression can change with device and content. Measure real bytes per minute in **Replays** before raising a rate.

## Public page titles

Optional `WV_TITLE_FEEDS` is standard Base64 of a UTF-8 JSON object keyed by site ID. Supply trusted, public labels only. For example:

```json
{"sample":{"host":"example.org","titles":{"/":"Home"},"feeds":[{"path":"/api/articles","items":"articles","prefix":"/articles/"}]}}
```

World View fetches same-host HTTPS feeds hourly with no credentials or redirects. Each list holds positive numeric IDs and public titles in `id` and `title`. It requests `page` and `per_page=100` with optional `meta.total_pages`. It only retains mapped paths allowed by site policy. The last good catalogue expires from display after 24 hours. Reports resolve the current title against the stored path, including historical visits. No browser document titles are collected.

## Search Console from Settings

Enable the Google Search Console API in the dashboard OAuth project. Set a stable `WV_SEARCH_KEY` secret generated with `openssl rand -hex 32`. Store it separately from the database. Losing it requires reconnecting. Google login and Search Console share the registered callback. An external OAuth project in Testing can issue [refresh tokens lasting only seven days](https://developers.google.com/identity/protocols/oauth2#expiration).

In **Settings → Google Search Console**, a dashboard admin requests offline access with the [read-only scope](https://developers.google.com/webmaster-tools/v1/how-tos/authorizing). Choose a matching domain or root URL property within ten minutes, select 7, 28 or 90 days and start the import. Only verified access for the exact configured host is offered. Google generative results are optional and included in the overall totals. Eligible landing pages include approved numeric paths. Query text is off by default. Opting in stores all queries returned by Google, including low-volume terms, for report viewers. This can include personal information. Imported data has no automatic expiry.

The server encrypts refresh tokens with AES-256-GCM. Disconnect removes the local credential and stops imports. Past reports remain. Revoke Google's grant separately in the Google account if needed. Reconnect to change import choices. Use **SEO & GEO → Sync dates** for other ranges or interrupted jobs. The daily refresh covers the previous seven days.

## File-based Google reporting

Use read-only accounts and server-held OAuth refresh tokens. Obtain the appropriate access for the [Search Analytics API](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) and [Google Ads reporting](https://developers.google.com/google-ads/api/rest/common/search). Ads also needs a developer token. Set `WV_GOOGLE_ID`, `WV_GOOGLE_SECRET` and `WV_GOOGLE_FILE` to a read-only mounted JSON file path. Never build the file into the image. Each entry belongs to one World View site.

```json
[
  {"site":"events","provider":"search","account":"sc-domain:example.org","refresh_token":"REPLACE","generative":true,"terms":["public meetups"]},
  {"site":"events","provider":"ads","account":"1234567890","refresh_token":"REPLACE","developer_token":"REPLACE","terms":["public meetups"]}
]
```

Use digits without dashes for Ads accounts. Add `manager` for a manager customer ID. Only exact reviewed terms with at least ten daily impressions are retained. Approve canonical landing paths separately. The service requests overall web results and, when enabled, the generative subset from its supported start date. Ads uses Google Ads REST v26. Only reporting requests are sent. No browser IDs, visitor evidence, uploads or audience updates go to Google.

**Sync dates** queues the selected range in-process, newest first. Backfill in manageable intervals and inspect coverage. Restart interrupted syncs explicitly. The periodic worker refreshes the last seven source dates approximately daily. A failed request stops that account's batch and preserves its old partition. The run log reports failed days. Live property support, token permissions, quotas and totals need account-specific reconciliation. Query suppression and account timezones can cause differences. Aggregate spend by campaign separately from ad and keyword reports.

## Operation and rollback

- Check `GET /health` for 204 and monitor receipt freshness and import status separately. A working database cannot prove an installation is delivering traffic.
- Two Rust worker threads, five ingestion connections and three reporting connections are the defaults. Reporting has a 25-second statement timeout. Ingestion has eight seconds. Keep the database local or close to the service. The bundled cluster uses 64 MB shared buffers. Test CPU, memory, I/O and backup performance on the intended host.
- Only disposable browser telemetry transactions use asynchronous WAL commit. A host crash can lose recently acknowledged analytics. Confirmed outcomes, access changes and schema updates retain normal durability. Do not disable fsync. Browser telemetry is best effort and is never the source of truth for orders.
- Retention runs before serving requests and approximately hourly. It finalizes site-local daily and monthly traffic counts independently, expires recordings after seven days, and removes detail and audit entries after 90 days. Small-location breakdowns are suppressed in interactive reports. Historical traffic rollups contain counts and active seconds without paths, IDs or dimensions. External source facts and rule versions are separate.
- Back up PostgreSQL to encrypted, access-controlled storage. For bundled mode use `docker exec -u postgres world-view pg_dump -h /var/run/postgresql/wv -Fc worldview > worldview.dump`. Keep the dump outside the build context. Record and enforce backup expiry separately. Keep an independent deletion ledger. Before restoring service, restore privately, clear `core.dashboard_sessions` and `core.login_attempts`, reconcile access changes and replay all deletions after the backup, run `world-view maintain` with the restored connection, verify counts and denials, then reopen traffic. The binary cannot recover deletion requests made after the backup by itself.
- Disable replay first in Settings, then collection if needed. Ingestion rechecks policy versions. Open pages recheck periodically. For an immediate stop, block the write routes at the website proxy and remove the script. Preserve read access until retention and deletion obligations are met. Rotate compromised credentials. Site keys can be revoked in Settings. If configured, rotate the owner API secret by restarting the service.

