# Deployment and operations

Run one World View service per environment. Keep the dashboard and all management routes private behind TLS and an identity-aware proxy with multifactor authentication. Expose only the public script and collection routes to websites. Keep the dashboard, credentials and management APIs on a private listener or behind access control.

## Docker

The default target includes PostgreSQL 18. It starts the database on a private Unix socket, creates a database and a non-superuser database role, then starts World View. PostgreSQL and the app share an OS user in this convenience image. For separate process and credential boundaries, use the external target.

Generate fresh secrets once and store them in your deployment secret manager. Keep a recovery copy of the owner key. Use the same proxy key on trusted same-origin forwarding servers only. Direct sites work alongside proxied sites and never need that key. Never include either key in website HTML.

```sh
export WV_ADMIN_KEY="$(openssl rand -hex 32)"
export WV_PROXY_KEY="$(openssl rand -hex 32)"
docker build -t world-view:local .
docker run -d --name world-view --restart unless-stopped \
  --stop-timeout 45 -p 127.0.0.1:7340:7340 \
  -e WV_ADMIN_KEY -e WV_PROXY_KEY \
  -v world-view-data:/var/lib/postgresql world-view:local
```

For a managed PostgreSQL service such as Azure, create a dedicated database with an owner that can create schemas. Supply a TLS-verified PostgreSQL connection URL as `DATABASE_URL`. The external target omits PostgreSQL entirely. Providing a URL to the bundled image also skips its local server.

```sh
docker build --target external -t world-view:external .
docker run -d --name world-view-external --restart unless-stopped \
  -p 127.0.0.1:7340:7340 -e DATABASE_URL -e WV_ADMIN_KEY -e WV_PROXY_KEY \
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

- **Analytics only** uses the first line. It measures traffic and, with recognition enabled, interactions and performance. It never downloads rrweb.
- **Replay only** uses the second line. It uploads only recording packets on selected routes. View them under **Replays → Replay-only sessions** as an owner or reviewer. The script uses a random site-scoped session token that rotates after 30 minutes of inactivity. It creates no analytics page view, persistent browser identity, acquisition evidence or goal. Local storage must be available.
- **Both** uses both tags with the same site ID and collector origin. Both modules share policy, navigation, consent and page identity. Recognised sessions link replay to analytics. If recognition is disabled but replay is explicitly enabled, analytics counts anonymous views and replay stays separate. The recorder implementation `record.js` loads on demand. Never include it manually.

Existing sites using the old combined tracker need to add `worldview-rp.js` to keep recording. Update any same-origin proxy allowlist. Deploy the server and bundles together. Purge stale scripts or allow their five-minute browser cache to expire.

New sites start with only `/` approved, recognition and recording disabled. Approve public routes, marketing codes, control keys and release labels. Exact paths override `:id` patterns. Approve a full public path only if the actual content identifier is safe. Test real-time analytics or open a retained recording to verify installation. For missing data, check hostname, collector origin, proxy key, route, sample rate, consent, GPC and bot exclusions.

Review permission and disclosure requirements for the audience before enabling either script. Load only the permitted tags after required consent. Call `window.WorldView?.off()` to disable both modules, `window.WorldView?.on()` to resume and `window.WorldView?.forget()` to request deletion using the current recognition and replay session tokens. Use forget before clearing storage or opting out. Verify delivery separately for formal requests. Without a persistent identity, previous replay-only sessions cannot be linked to the current session. GPC disables capture.

## Replay approval

Keep replay disabled until a private copy passes a seeded-secret and visual comparison. Review the public CSS, CSS class names and fixed text vocabulary for the site. Set these in Settings. Block entire sensitive or reflected-content subtrees with `data-wv-block`. Exclude the entire page if its structure, changes or pointer movements could disclose sensitive information. Only allow reviewed public pages. Login, admin and other sensitive path classes have built-in denials. Explicit denials take precedence. A blank rate inherits the domain default. A zero excludes the route.

The player reconstructs a restricted rrweb stream, including snapshots, DOM changes, classes, approved text, scroll, pointer movement, clicks and resizes. Unapproved text is replaced. Editable elements, arbitrary attributes, inline styles, images, media, source URLs and network activity are excluded. CSS comes from the versioned manifest. Unreviewed layouts can look sparse. Never put secrets in this manifest. It is public to visitors.

Recording is capped at 30 minutes, 360 chunks and approximately 4 MB compressed per view. A chunk is limited to 512,000 bytes expanded and under 110,000 stored. Gaps stop playback at the last contiguous chunk. The player automatically continues to the next captured page when there is an explicit same-tab link and the current segment is complete. It stops on gaps or unrelated tabs. Reviewers can also select segments manually. Use the metadata to track dropped or partial uploads. Sampling and compression can change with device and content. Measure real bytes per minute in **Replays** before raising a rate.

## Google reporting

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
- Back up PostgreSQL to encrypted, access-controlled storage. For bundled mode use `docker exec -u postgres world-view pg_dump -h /var/run/postgresql/wv -Fc worldview > worldview.dump`. Keep the dump outside the build context. Record and enforce backup expiry separately. Keep an independent deletion ledger. Before restoring service, restore privately, replay all deletions after the backup, run `world-view maintain` with the restored connection, verify counts and denials, then reopen traffic. The binary cannot recover deletion requests made after the backup by itself.
- Disable replay first in Settings, then collection if needed. Ingestion rechecks policy versions. Open pages recheck periodically. For an immediate stop, block the write routes at the website proxy and remove the script. Preserve read access until retention and deletion obligations are met. Rotate compromised credentials. Site keys can be revoked in Settings. Rotate the owner secret by restarting the service.

