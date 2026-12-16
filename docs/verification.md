# Verification and pilot checklist

Local run on 17 December 2026. This records evidence for the implemented service. The original design and comparison documents remain historical planning material.

## Reproduce

Run `WV_UI=1 scripts/verify.sh` from the repository root with the local PostgreSQL cluster running. It builds the TypeScript and Rust programs, runs five Rust unit tests and seventeen tests against a disposable PostgreSQL database and Chromium, then launches a separate dashboard walkthrough. The final local run passed all twenty-two tests and the walkthrough. The integration tests took roughly thirteen seconds with the extra playback check after startup. The quick API fixtures take well under a second each on this machine.

| Evidence | Expected and observed |
| --- | --- |
| Installation matrix | Tested all nine combinations of same-origin forwarding, analytics subdomain and central server with analytics only, replay only and both. The three origins ran on real loopback servers in Chromium. The proxy mode exercised the Fetch forwarding handler. Combined installs shared one policy request and one view even with duplicate tags and the replay tag first. |
| Direct delivery | Unapproved origins, an unexpected port, a null origin and a preflight requesting authorization were denied. The private dashboard API returned no cross-origin permission. Real production DNS, certificates, edge caching and blocklists still require deployment checks. |
| Replay without analytics | Only recording packets were uploaded. No traffic, recognised browser or live session was created. A second page retained its same-tab parent. Withdrawal removed the standalone session and a late packet could not restore it. With both tags and recognition off, the anonymous analytics view and standalone recording had different IDs. |
| One browser, two visits | First newsletter view retried, same-tab detail, second tab detail, return at exactly 30 minutes. One browser, two sessions, four views, one return and one linked list-to-detail transition. Storage disabled adds one anonymous view. Site B cannot expose site A's history. |
| Metric replacement | LCP 100 then 350 then a stale and duplicate update leaves 350. Other views stay missing. Independent samples 100, 200, 300, 400 produce p75 of 325. |
| Conversion ledger | 100 sessions, 20 pricing sessions, 12 clicks across 10 sessions, 4 confirmed demos and 2 retries. Ordered funnel reaches 20, 10 and 4. |
| Sources and spend | A paid first touch and direct conversion have different session and last non-direct credit. A separate NZD 240 ledger with 120 clicks, six confirmations, keyword and term rows still costs NZD 40 per outcome. A signed refund reduces the revenue total. |
| Scope and deletion | Invalid fields, wrong browser tokens, foreign histories and revoked keys fail. A stats-only credential can see only its site's portfolio, without sessions and settings. Analysts cannot retrieve recordings. Deleting a recording preserves traffic. Forget removes the recognised history and its recordings. |
| Browser behavior | Actual Turbo list → query-only filter → detail → back → detail → outbound produced four page views and one outbound event. GPC, opt-out, disabled storage, denied recording and failed collection were exercised separately. |
| Recorded content | The suite inspects decoded uploads, including gzip, and the private replay response for a planted string in URL, input, attributes, editable content and mutations. A real replay starts at eight cards, shows three after filtering and returns to eight on seek. The player automatically continued to a linked event detail page. Both desktop and mobile capture were exercised in Chromium. |
| Replay integrity | Retried chunk 0 and a gap before 2 produce one contiguous chunk and a partial indicator. Invalid fields and cross-site uploads are rejected. A visit's selection stays stable across different tab scores. Turning replay off leaves the traffic report intact. |
| Expiry | An eight-day-old recording disappears while its view survives. Expired historical views disappear after rollup. Repeating maintenance preserves a 23-hour NZ daylight-saving day and the next day's view. The month counts that browser once. |
| Containers | Both Docker targets built. The smoke test checked private access, proxy key rejection, a successful collection, restart persistence and a real pg_dump / pg_restore into a separate PostgreSQL container. The external service started against the restored database. |

The UI walkthrough opens every dashboard section, inspects a retained history and plays a recording. It checks page errors and unsuccessful responses and tests the 390 px layout for horizontal overflow. It writes [desktop](../dist/desktop.png), [mobile](../dist/mobile.png) [player](../dist/replay.png) and [installation](../dist/installation.png) captures. The saved fixture is a real rrweb recording reduced to the approved frame format by [the capture utility](../scripts/record-fixture.mjs). It contains numeric node data and approved dictionary indices. Keep its vocabulary version synchronized with the demo seed when changing the fixture.

The synthetic site now uses an invalid external ticket domain. The browser replay test blocks external requests and cancels the ticket navigation. An early development run followed an example link to the public Meetup homepage before that guard was added. No live analytics installation or Google connection was made.

## Local measurements

- The 10–16 December demo overview returned 1,156 recognised browsers, 1,495 sessions, 3,591 views and 373 returning sessions. Fixture dates are relative to seeding. The campaign and search reports are fictional.
- Local PostgreSQL 18 held 35,606 page views and 108,930 timing readings in a roughly 64 MB demo database including both sites, events, indexes and other tables. One observed synthetic recording of the filter interaction occupied 1,193 compressed bytes. That short example cannot predict bytes per minute for a real application.
- Single loopback requests against the debug service returned the seven-day, thirty-day and ninety-day reports in 0.38, 1.50 and 2.37 seconds respectively. The seed covers about 65 days. These measurements include the aggregate report and comparisons and do not simulate concurrent traffic.
- Run `node scripts/bench.mjs` against the preview to repeat the browser experiment. The analytics bundle was 7,208 bytes gzip including web-vitals. The independent replay loader was 3,000 bytes gzip and the on-demand recorder was 24,229 bytes gzip. A first snapshot and timings produced about 1.8 KB of requests in the measured replay sample.

| Local mobile viewport | Median script CPU | Median total task time |
| --- | ---: | ---: |
| Fixture with tracker stubbed | 1.7 ms | 15.7 ms |
| Analytics | 4.7 ms | 21.6 ms |
| Analytics and replay | 6.8 ms | 32.6 ms |

These are five Chromium samples per mode after warm-up. Each used a fresh page and a 500 ms observation window after load. Collection responses were stubbed. The measurements include the fixture and Turbo. They establish neither a production performance budget nor effects on real Core Web Vitals.

## Remaining release gates

The build is ready for private review. Keep public recording off until the actual site passes its review.

1. **Real integration.** Run a private Tech Events copy through filters, detail, back, ticket and calendar actions on real devices. Verify the installed proxy and notice, route policy, signed-in exclusions, storage permissions and failover. The supplied demonstration uses a synthetic Turbo application. No production site was modified.
2. **Replay fidelity and privacy.** The restricted renderer deliberately omits unapproved content, remote media and arbitrary CSS. Supply reviewed site CSS, fixed text and class names and compare with actual desktop and mobile pages. Test pasted and autofilled values, custom widgets, reflected validation errors, blocked-region changes, keyboard timing and private navigation. The tests cover planted examples only. Ensure applicable consent or another valid collection decision separately. Ordinary segments expire at seven days with no permanent visitor recording archive.
3. **External data.** Configure read-only Google credentials and account mappings and reconcile totals, supported dimensions, date boundaries, limits and adjustment behavior with the provider. A manual backfill must be launched for dates beyond the automatic refresh. The connectors were compiled and aggregate fixtures tested. Live OAuth, actual provider responses, real GeoIP accuracy and a licensed database were not tested. Unknown and non-allowlisted referrers can reduce attribution coverage.
4. **Operations.** Set up the real TLS and multifactor access gateway, private network, log redaction, load tests, alerts, off-host backups, deletion ledger and backup expiry. Verify withdrawal against a restored production-like backup. External identity login and alert delivery belong to the operator. Browser-side fire-and-forget delivery can drop events. Time skew, very late events and simultaneous storage creation in new tabs can affect attribution. No public deployment, sustained-load test or production cost estimate is claimed.
5. **Coverage boundaries.** The UI uses previous-period comparisons, exact combined filters, a channel exclusion and three-page journey groups. It does not yet provide arbitrary exclusion expressions, prior-year overlays, configurable path lengths, or technical sitemap/index audits. Historical archives retain daily and monthly traffic counts. Detailed attribution, paths, goal and latency breakdowns require retained evidence. Materialize any additional historical measures needed before the first 90-day window expires. Broader product analytics, CRM, scheduled exports and outbound notifications remain outside this build.
