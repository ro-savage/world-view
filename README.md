# World View

[World View website](https://ro-savage.github.io/world-view/) · [Self-hosting guide](docs/operations.md) · [MIT License](LICENSE)

Self-hosted, first-party analytics, performance monitoring and reviewed session replay. The Rust service serves a TypeScript dashboard and tracker, writes to PostgreSQL and runs retention and optional Google reporting jobs. It can serve multiple websites. Each website can forward same-origin requests, use an analytics subdomain or load scripts directly from a shared World View server.

**Start with [Google login setup](docs/operations.md#google-login)**, then open the [local dashboard](http://127.0.0.1:7340/) when the preview is running. All demo sites, account reports, timings and goal evidence are synthetic. The included replay is an actual rrweb capture of the local events fixture.

- [Installation, Docker and operations](docs/operations.md)
- [Tracker, reporting and management APIs](docs/api.md)
- [Verification, coverage and remaining pilot work](docs/verification.md)
- [Original handoff and design research](START-HERE.md)

## Dashboard access

Google is the only dashboard sign-in method. Configure a Google OAuth web client and reserve the first administrator's email using `WV_FIRST_ADMIN_EMAIL`. The first person to visit the site cannot claim the installation. Admins use **Users** to invite an email address, change roles or remove access. No invitation emails are sent. Both roles have the same access to every site, settings and replay.

For local use, copy [deploy/login.env.example](deploy/login.env.example) to `.env.login` in the project root. Fill in the three blank fields, register `http://127.0.0.1:7340/auth/google/callback` in Google Cloud, and restart the preview. Keep the file private. The test suite uses a local signing fixture and requires no Google account.

## Install analytics, replay or both

In **Settings → Installation**, select the delivery mode, save any policy changes, then select the scripts and copy the generated tags. The same-origin example below installs both. Omit either line to run just the other module.

```html
<script defer crossorigin="anonymous" referrerpolicy="no-referrer" data-site="events" src="/wv/worldview.js"></script>
<script defer crossorigin="anonymous" referrerpolicy="no-referrer" data-site="events" src="/wv/worldview-rp.js"></script>
```

**Upgrade note** · Existing installations using only `worldview.js` will collect analytics only after upgrading. Add the second tag and allow the new script through your proxy to continue recording. Keep your existing site policy and approved routes. Allow up to five minutes for cached scripts to expire or purge your own asset cache.

## Private deployments

Keep site-specific configuration, credentials and runbooks under the gitignored `deployments/<installation>/` directory. For a configured installation run `bin/deploy <installation>` from the project root. The launcher delegates to that installation’s private `deploy.sh`. Back up the directory privately. A fresh clone contains no deployment credentials.

## Run locally

Use a recent stable Rust toolchain, Node 24 or newer, npm and PostgreSQL 18 with its server tools. The preview script also detects Postgres.app. Run from the repository root.

```sh
npm ci
npm run build
cargo build --locked
scripts/preview.sh
```

The script creates an isolated PostgreSQL cluster under `.pgdata`, with a private Unix socket in `.pgsocket` and no TCP listener. Synthetic data is seeded once per new site. Demo mode is bound to loopback and uses the same invite-only Google login. Without credentials the browser stays signed out. **Never expose the demo through a tunnel or public port.** Use a separate database and the production image for real measurement.

Stop the server with Ctrl+C. Stop the local cluster separately with `pg_ctl -D .pgdata -m fast stop`. Restart both with `scripts/preview.sh`. The private database persists across restarts.

## Take a tour

1. In **Overview**, select a metric to change the trend. Click a channel, then open **Content**, **Performance** or **Sessions** with the same filter. Scroll to coverage and metric definitions. The initial view uses seven days including today in the site's timezone.
2. Open a session and inspect its browser's retained timeline. Look for separate tabs, acquisition at first observation and on subsequent visits, ordered actions, goals and browser timings.
3. Reset filters. In **Goals**, select *Event discovery* to run the ordered list → city → detail → ticket funnel. Open **Google Ads** to see campaign spend by touch date. **SEO & GEO** keeps Google generative results within overall search.
4. In **Replays**, play the mobile example. Seek from the filtered list back to eight cards. Create another by opening the [local Turbo site](http://127.0.0.1:7340/lab/), selecting Auckland, opening an event and closing the tab. Refresh Replays with today included. The [second test origin](http://localhost:7340/lab/other/) uses a different site ID with replay disabled.
5. In **Settings**, preview the policy for `/lab/` and `/lab/private/`. Change a percentage, or switch recording off while continuing to measure traffic. The website switcher shows portfolio totals and can register a site.

## Tests

With the local cluster running, install the browser once with `npx playwright install chromium`. The tests allocate a disposable database, run an independent server on loopback port 7342 and remove only that database on exit. The local PostgreSQL user needs permission to create databases.

```sh
scripts/verify.sh
WV_UI=1 scripts/verify.sh
node scripts/bench.mjs
```

The first command builds, type-checks and tests the app. The second adds the full Chromium dashboard walkthrough and writes desktop, mobile and replay screenshots under `dist/`. The benchmark uses the running preview, intercepts uploads and measures five local samples for each mode. For a fast rerun against existing binaries use `npm test`. Rebuild after editing Rust, SQL or TypeScript.

## Structure

| Area | Entry points |
| --- | --- |
| Server and access | `src/main.rs`, `src/admin.rs`, `src/login.rs`, `web/access.tsx`, `sql/login.sql`, `sql/init.sql` |
| Tracker and collection | `web/client.ts`, `web/worldview.ts`, `web/types.ts`, `src/delivery.rs`, `src/collect.rs` |
| Reports and history | `src/report.rs`, `sql/base.sql`, `sql/stats.sql`, `sql/history.sql` |
| Replay | `web/worldview-rp.ts`, `web/record.ts`, `src/replay.rs`, `web/player.ts` |
| Reporting imports | `src/google.rs`, `sql/marketing.sql` |
| Dashboard | `web/app.tsx`, `web/overview.tsx`, `web/reports.tsx`, `web/history.tsx`, `web/settings.tsx` |
| Retention and synthetic fixtures | `sql/maintain.sql`, `sql/demo.sql`, `sql/fixture.json` |
| Delivery | `Dockerfile`, `scripts/container.sh`, `deploy/` |

The unit of traffic is one site-scoped page view. Linked recordings reference a measured view. Replay-only segments and their compressed chunks live under the replay schema without a traffic or browser record. The service keeps one deployable Rust package with module boundaries and separate SQL schemas. Product analytics and CRM remain outside this release.
