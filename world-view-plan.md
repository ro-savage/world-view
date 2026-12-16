# World View | Build plan

> **Implementation update** · This document preserves the discovery plan. See the [running project](README.md) and [verified coverage and remaining work](docs/verification.md) for the current build.

**A first-party analytics service for multiple websites**  
Agreed scope · 17 December 2026 · First planned public test site · [techevents.co.nz](https://techevents.co.nz/)

[Start the next session](START-HERE.md) · [Research notes and sources](research-notes.md)

[Acquisition and goals](acquisition-and-goals.md) · [Plausible feature comparison](plausible-coverage.md) · [Lessons and acceptance examples](lessons-learned.md)

**Status.** Ready for a fresh implementation. The exploratory prototype has been removed. The capabilities below are planned. No previous code, database schema or recording format needs to be carried forward.

**First milestone.** Follow a recognised browser from its original campaign through a direct return. Prove the history, page counts and site boundaries with the [two-visit acceptance example](START-HERE.md). Keep this work local.

| Priority | Release | What you should be able to do |
| --- | --- | --- |
| **1** | **Web analytics** | Understand visitor history, acquisition, search and AI visibility, ad cost, on-site goals and performance. |
| **2** | **Session replay** | Replay eligible pages using self-hosted rrweb with per-domain and per-route sampling. Keep typed values out. |
| **3** | **Product analytics** | Extend web goals into authenticated workflows, feature adoption, cross-surface funnels and product retention. |
| **4** | **CRM** | Open an authorised account history with verified activity, contact context and follow-up work. |

**Current scope is priorities 1 and 2.** Website goals, SEO, GEO and paid acquisition are part of priority 1. Ship in order from one codebase. Priorities 3 and 4 are future integration points. The first release should be useful on a static site with no accounts, custom events or recordings. The engine owns the data model. A small per-site configuration supplies the hostname, route rules, exclusions, timezone and supported navigation behaviour.

## 1 · Web analytics

**The first question is how people find the site, where they go and whether they return.** Make the overview useful in the first five minutes of installation. Keep a drill-down from any traffic segment to the relevant pages, paths and sessions.

### The first screen

*Fictional example for Tech Events. Last seven complete days compared with the preceding seven. All example visits have browser recognition enabled.*

| Traffic | Last 7 days | Previous 7 days |
| --- | ---: | ---: |
| Recognised browsers active | 800 | 720 |
| Sessions | 1,000 | 900 |
| Page views | 2,500 | 2,070 |
| Views per session | 2.50 | 2.30 |
| Sessions from a previously seen browser | 320 (32%) | 252 (28%) |

Below the trend, show **where traffic came from**, **top entry and exit pages**, **common next pages**, and **new versus returning visits**. Show fresh activity separately from completed periods. Select a channel, campaign, landing page, device class or release to apply the same filter across the report. Display the denominator, last refresh and coverage alongside the result.

> **Example drill-down**  
> 400 sessions began on the event list. The next page was an event detail in 220, Recently Added in 60, another page in 20 and there was no further page view in 100.  
> Open those 100 sessions to see active time and outbound clicks. A one-page visit that led to a ticket website may have done exactly what the visitor wanted.

| View | What to ship | Why it matters |
| --- | --- | --- |
| Live | Sessions with activity in the last five minutes, recent page views, last accepted event and collector health | Verify installation, detect spikes and distinguish a broken tracker from a quiet site. |
| Acquisition | First observed source, session entry source, UTMs, campaign, ad IDs, referring domain and landing page | Find channels that attract visits and repeat traffic. Keep direct or unknown separate from a known referral. |
| Content | Page views, entries, exits, active time, scroll milestones, downloads and outbound clicks | Find useful pages and places where people stop. Compare page templates and individual approved public pages. |
| Navigation | Previous and next page, common paths, loops, exits and a chronological session timeline with tab boundaries | See how visitors navigate and where they backtrack. |
| Return visits | First observed and returning sessions, visits per browser, days between visits and 7/30-day return rates | Distinguish a temporary spike from an audience that comes back. |
| Audience and quality | Device class, browser family, estimated country, region and city, release, bot exclusions and missing data | Investigate changes isolated to a device or release. Use a local country lookup if needed and discard the IP. |

Start with the overview, live feed and paths. Follow with performance and replay. Start source imports early to preserve historical coverage. For an empty site, show installation status and a test visit. When collection is interrupted, mark the interval incomplete. Show zero only for a healthy period with zero observations.

### Installation and identity

1. **Register the site.** Assign a site ID, allowed hosts, environment, local timezone and collection policy. Serve the small asynchronous script and collection endpoint from the site's own origin. Offer a reverse proxy for an existing web server and a forwarding function for static hosting. Both send only approved analytics fields to the owner's Rust service. A public site ID routes data and gives no read access.
2. **Start with a no-banner design.** The proposed default avoids cookies and an opt-in dialog where appropriate for the deployment. A random site-scoped ID in first-party local storage recognises the same browser for up to 90 days. The server stores a site-scoped digest and assigns an internal browser key. This is persistent pseudonymous tracking. First-party storage alone cannot determine which notice or permissions a public deployment needs.
3. **Keep the choice visible.** Offer a durable off switch and honour Global Privacy Control. Avoid fingerprinting and matching across sites. Keep IDs out of links and logs. If storage is unavailable, fall back to page-only reporting with coverage clearly separated before public release. Consider a session-only mode where later recognition is unnecessary.
4. **Define the session.** Start a new session after 30 minutes of inactivity, including at exactly 30 minutes. Do not split at midnight or when a campaign changes. Group tabs within the visit, but build paths from actual same-tab transitions. Preserve a per-view key and explicit parent when available. Mark uncertain links rather than inventing a path from overlapping tabs.
5. **Define the return.** A returning session has an earlier distinct session for the same recognised browser on this site. For a 7-day return rate, divide browsers with another session within seven days of first observation by first-observed browsers with a full seven days of follow-up. Apply the same rule at 30 days. A browser can have a first and a returning session in the same reporting period.
6. **Be precise about people.** Shared devices can merge people. A new device, private window, blocked storage or cleared storage can split one person. Label the metric “recognised browsers”. Keep account identity out of this release.

### What belongs in the website release

[Acquisition, attribution and goal specification](acquisition-and-goals.md) · [Plausible coverage checklist](plausible-coverage.md)

| Workstream | Deliverable | How to verify |
| --- | --- | --- |
| 1A · Collection | Generic first-party script, separate server, site and environment isolation, active time, session and tab boundaries, automatic safe interactions and deployment version | Install on static and Turbo sites. Repeated delivery creates one fact. Collection failure never blocks the host. |
| 1B · Visitor explorer | All retained sessions for one pseudonymous browser, first and latest sources, paths, interactions, goals, performance and eligible replay links | Return after 30 minutes. See two visits on the same browser. An unrelated domain cannot reveal that history. Blocked storage produces separate anonymous counts. |
| 1C · Acquisition | Referring domains, five UTMs, campaigns, AI referrals, device, language and local country, region and city estimates | Follow a tagged referral and a direct return. First observed and current sources remain distinct. No IP or unsafe URL persists. |
| 1D · Goals | Configurable page, CTA, download, form, outbound, sign-up and demo-booking goals, ordered funnels and source comparisons | Repeated clicks, retry deliveries and confirmed outcomes count under their own definitions. No typed values enter analytics. |
| 1E · Performance | Real browser timing and deployment comparisons linked to visits, page paths and goals | Independently reproduce p75. Missing values stay missing. Filter to the slow pages and inspect a measured visit. |
| 1F · SEO and GEO | Connect Search Console as soon as access exists. Backfill available data. Report organic queries and landing pages, Google generative AI performance and assistant referrals | Reconcile source totals and show incomplete data explicitly. Never attach a search query to an individual. |
| 1G · Ads | Google Ads spend and creative IDs, paid search terms, attributed goal cost and revenue where confirmed | Reconcile one account and period. Joining multiple conversions never multiplies ad spend. |
| 1H · Reporting and hosting | Durable aggregate reports, comparisons, saved segments, collector health, role enforcement, rate limits and a private Tech Events trial | Confirm expected counts independently, verify clean logs and measure site overhead before release. |

### Visitor explorer

Open a browser from the audience report or an authorised session. Show the first observed source, most recent visit, visit count, return gaps, active time, page sequence, approved clicks, scroll milestones, performance, conversions and eligible playback. Keep site and time filters visible. Allow an explicit expansion to the full retained 90 days for that site. Explain gaps due to expiry, sampling, lost storage or opt-out.

Example with fictional data. A browser first arrives from a newsletter, visits pricing, and leaves. Two days later it returns directly and books a demo. Show one recognised browser, two sessions, one pricing goal and one verified booking. The converting session is direct. Under the proposed last non-direct model the newsletter earns credit. The two reports describe the same booking.

### What to preserve from the first real visit

Preserve time, approved route and public content key, source and marketing codes, site-scoped visitor and session keys, page-view and tab keys, release, browser and device class, estimated region, rule versions and allowed interaction facts. Count each real activation once even if a nested element fires several handlers. Use stable event and source keys for retries. Do not retroactively infer identifiers, visits or goals outside the period of available evidence.


### Performance is part of web analytics

Measure the experience on real browsers. Separate document loads from client-side route changes. Use a locally bundled [web-vitals library](https://github.com/GoogleChrome/web-vitals). Send the metric name, value, page-view ID and sequence only. A newer reading replaces an earlier one for the same view and metric. Missing readings stay missing.

| Question | Measure | Next action |
| --- | --- | --- |
| Is the server slow to respond? | Time to first byte (TTFB) | Compare cached and uncached paths and investigate backend timing. |
| How long before content appears? | First contentful paint (FCP), largest contentful paint (LCP), document load | Compare routes and device classes. Inspect images, fonts and blocking resources. |
| Is interaction sluggish? | Interaction to next paint (INP) on visits with qualifying input | Reproduce on a similar device and inspect long-running work. |
| Does the page jump? | Cumulative layout shift (CLS) | Check size reservations, delayed content and rendering changes. |
| Does in-app navigation feel slow? | Router start to rendered view, where supported | Diagnose client-side transitions separately from full page loads. |

Show sample size, median and 75th percentile by page and device. Rank slow pages by affected views. Use the [Core Web Vitals thresholds](https://web.dev/articles/vitals) of LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1 at p75. Flag small samples. A fast local test cannot establish production performance. Track release and browser mix before attributing a change to a deployment. Later add aggregate server timings, error categories and synthetic uptime checks if browser readings leave a real gap.

**Exit test.** Feed known samples with duplicate and late updates. Verify percentile calculations independently and prove missing INP stays blank. Navigate from a slow route to a specific view and, if eligible, its replay. Measure the impact of the tracker itself with and without replay.

## 2 · Session replay with rrweb

**Use [rrweb](https://github.com/rrweb-io/rrweb) for browser capture and playback.** The fixed-template prototype made it easy to prove a recording could omit typed values. Maintaining a reconstruction for every page would miss unexpected changes. Verify the recorder against the mobile filtering example in [Lessons learned](lessons-learned.md).

[PostHog uses rrweb](https://posthog.com/docs/session-replay/troubleshooting), and [Sentry describes its production fork](https://blog.sentry.io/sentry-bundle-size-how-we-reduced-replay-sdk-by-35/). Start with pinned, locally bundled `@rrweb/record` and `@rrweb/replay` packages behind small TypeScript interfaces. Avoid a fork until a demonstrated gap warrants one. Test upgrades against old recordings. No external recorder service, CDN script or data export is required.

### What World View owns

| Component | Responsibility |
| --- | --- |
| Site policy | Match a verified domain and normalised route, check exclusions and opt-out, decide if this segment is sampled, and record the rule version. |
| Recorder boundary | Lazy-load only on eligible pages. Sanitise the initial DOM snapshot, incremental mutations, URLs and interactions before sending. Drop a segment if safe capture is uncertain. |
| Rust ingestion | Accept a new versioned replay format on a separate bounded endpoint. Validate tenant, permission, sizes, sequence, duration and payload. Reject unexpected fields. Keep traffic ingestion independent of replay load. |
| PostgreSQL | Store metadata separately from compressed chunks. Deduplicate by site, recording, segment and sequence. Index expiry and visit lookup. Retain the recorder version and approved asset manifest. |
| Viewer | Start at a valid snapshot. Reconstruct multiple eligible pages in order. Display gaps, seek to a click or metric, pause, change speed and skip idle time. Render in isolation without application credentials, scripts or outbound network requests. Serve reviewed assets locally. |
| Review and deletion | Separate site-level reviewer grant, read and deletion audit, expiry job, withdrawal, backup expiry and restore checks. No raw recordings in routine exports, CRM or AI tools. |

### Domain and URL controls

An administrator should be able to preview the rule that applies to a sample URL before saving. Use exact hostnames, normalised paths and bounded route patterns. Do not persist raw query strings or fragments. Deny rules override all rates. Otherwise use the most specific matching rule, reject ambiguous ties and fall back to the domain default. Unknown hosts and unreviewed routes fail closed.

**Illustrative rules only, not a live configuration**

| Host | Page | Replay rate |
| --- | --- | ---: |
| techevents.co.nz | Unreviewed pages | 0% |
| techevents.co.nz | / | 10% |
| techevents.co.nz | /recent | 25% |
| techevents.co.nz | /events/:id on approved public events | 100% |
| All sites | Login, account, forms with sensitive data, admin, payment and private routes | Blocked |

Use one stable random sample value per site and session. A session scoring 18 out of 100 skips a 10% page and records a 25% page. Rechecking the same rule never rerolls the sample. Stop recording before a navigation boundary, including Turbo, back/forward cache restores and SPA transitions. Re-evaluate before resuming, with a fresh snapshot. Never buffer an excluded page. Report eligible, selected, uploaded, partial and dropped segments. Calculate traffic, goals and rates from the full eligible analytics population.

### No typed values

The [rrweb recorder guide](https://github.com/rrweb-io/rrweb/blob/main/guide.md) documents that masking all inputs is off by default. Enable input masking as defence in depth. Block editable subtrees and discard input, keyboard, selection, clipboard and composition payloads. A constant placeholder must not disclose a value or its length. Avoid character-by-character timing. Apply the same restrictions to ordinary interaction capture.

A typed string can reappear in a search-results heading, validation error, URL, DOM attribute, accessibility label or live preview. Default to masked text and allow only reviewed public content. Strip unsafe attributes, scripts, media, dynamic asset URLs and network details. Exclude cross-origin frames, canvas, console, audio and network recording. Where a UI reflects user text, block the entire region or exclude the page. High fidelity applies only to reviewed content.

### Release gates

1. Compare original and replay at mobile and desktop sizes on a synthetic test page and a private Tech Events copy. Exercise filters, scrolling, delayed content, back navigation and changed layouts. Prove no hand-authored page template is needed.
2. Plant distinct secrets in inputs, pasted text, autofill, contenteditable, URL, attributes, server-rendered errors and client-side mutations. Inspect decoded outbound requests, stored data, logs and playback. Any leak blocks public replay.
3. Verify 0%, 100%, intermediate rates, cross-domain isolation, deny overrides, stop on navigation, opt-out, missing snapshots, lost chunks, retries and denied playback. Confirm no capture or uploads on excluded pages.
4. Check original website performance with capture on and off. Measure compressed bytes per recorded minute, device overhead, database growth, backup impact and playback latency. Throttle or drop capture before it affects customer activity.
5. Independently test recording deletion, visitor history expiry, aggregate survival and restore behaviour. Keep synthetic recordings for testing future rrweb upgrades.

## 3 · One application and database

Deploy World View to its **own server**, independent of the websites it measures. Sites serve the tracker and forward collection under their own origin, with bounded timeouts. Only ingestion is public. Isolate dashboard, Google credentials, management and playback behind authentication. Never proxy private routes through monitored sites. The server runs the shared Rust application and scheduled imports with one PostgreSQL database per environment.

One Rust workspace and one deployment keep operations simple. Axum routes HTTP requests. Each active module has a Rust crate, SQL schema and dashboard section. The dashboard keeps site, time window and filters when moving between modules. Use schema boundaries to assign responsibility and permissions. Promote a module to a separate process only if load or access requirements justify the extra operations.

| Owner | Unit of data | Shared interface |
| --- | --- | --- |
| Core | Site, environment, pseudonymous browser and visit | Site-scoped identifiers, reporting clock and authorisation |
| Traffic | One row per measured page view | View ID, route, timestamp, visit, referrer class, device and engagement |
| Performance | One current value per view and metric | Latest readings and percentile distributions |
| Acquisition | One acquisition touch and daily external source facts at each supported reporting level | Site, source, approved campaign, public page and comparable dates |
| Goals | One rule version or confirmed conversion | Stable goal ID, source key, visit where available and outcome status |
| Replay | One ordered batch of sanitised rrweb events per recorded segment | Availability and expiry in analytics, restricted playback separately |
| Reporting | Read-only queries combining these facts | Count distinct views before joining details. Aggregate metrics and recording metadata separately to avoid multiplying rows. |

**Data flow.** Website → first-party collector → validate site, version, shape and size → deduplicate → commit to PostgreSQL → query the shared report. The tracker must never block page navigation. Reject unexpected fields before persistence. Keep payloads out of logs. Bind every child write to the original site and browser. Filter at the server before sharing results between modules.

**Future modules.** Product analytics can attach structured actions to a page or visit and reuse the confirmed backend outcomes collected for website goals. CRM can own contacts, accounts and follow-up history. Create a purpose-specific, authorised association only after a real identity workflow exists. Never use a pseudonymous browser key as a CRM contact key. Product and CRM should have no implicit access to replay. Leave their tables and navigation out of this build.

### Architecture decisions

| Choice | Why now | When to change |
| --- | --- | --- |
| Own a small first-party collector | One contract for performance, page identity and replay eligibility. Costs include bot filtering, browser testing and duplicate handling. | [Umami](https://docs.umami.is/docs/install) is a PostgreSQL-backed alternative if maintaining standard traffic reporting costs more than integrating it. [Plausible CE](https://github.com/plausible/community-edition/blob/v3.2.2/compose.yml) adds ClickHouse to operate. |
| Self-hosted rrweb | Reuse a production-used recorder for dynamic layouts, with our own eligibility, privacy, storage and playback rules. | If a page cannot meet the no-typing test, exclude the page. Use synthetic pages for regression tests. |
| Store ordinary facts in PostgreSQL | Straightforward joins and independent expiry. A page with six metrics and ten chunks still counts once. | Partition or isolate recording storage if measured write load, backup size or retention jobs affect the site. |

## 4 · Pilot and operational checklist

- **Tech Events.** The public [application imports Turbo](https://github.com/ro-savage/nz-tech-events/blob/main/app/javascript/application.js). The [filter code](https://github.com/ro-savage/nz-tech-events/blob/main/app/views/events/_filter_script.html.erb) can change the displayed URL without a new page. Test list → filter → detail → back → detail → outbound link. Expect four page views and one outbound action. Do not count filter changes as page loads. Exclude sign-in, posting, admin, subscription and unapproved detail pages. Record no search strings or external ticket URLs.
- **Public rollout.** Start with a private copy. The owner plans to update the [About page](https://techevents.co.nz/about) and footer to say “No third-party tracking”. Explain first-party recognition, replay eligibility, retention, choices and withdrawal before a public pilot. Review [NZ collection purpose](https://www.privacy.org.nz/privacy-principles/1/) and [notice guidance](https://www.privacy.org.nz/privacy-principles/3/). Check [fairness and intrusiveness](https://www.privacy.org.nz/privacy-principles/4/) separately for browser recognition and replay. If the no-prompt approach is unsuitable for a given audience, disable that feature there pending review. Send browser measurements only to controlled infrastructure. Google reporting integrations import account data on the server. Verify proxy logs, backups, monitoring and the browser network trace.
- **Permissions.** Separate public write-only collection from private reporting. Require a reviewer grant for replay. Restrict site administration, audit reads and deletion, and keep agent access to approved aggregates. Before hosting, isolate roles and credentials, test cross-site denial and add rate limits and health alarms.
- **Retention.** Keep individual detail for 90 days. Store approved non-identifying aggregates indefinitely. See the separate recording policy below.
- **Scale on evidence.** Start with indexed relational tables, a limited number of connections, UTC timestamps and site-local calendar boundaries. Measure bytes per view, bytes per replay minute, DB growth, report latency and overhead on the page. Add rollups when measured query times warrant them. No queue, warehouse or separate replay infrastructure initially.
- **Roll back.** Disable replay, then collection independently. Remove the script if necessary. Keep read access to historical reports until their normal expiry. Never let an outage break the host page.

## 5 · Retention and storage

| Class | Target | Safeguards |
| --- | --- | --- |
| Individual browser and visit activity | 90 days | Apply expiry to page views, interactions, performance, attribution links and recognising IDs. Test unlinking and removal at the boundary. |
| Non-identifying historical analytics | Indefinite | Create daily and period summaries before expiry. Remove identifiers and exact timestamps, merge sparse dimensions and suppress rare combinations. Reconcile historical totals before deleting detail. |
| Search and marketing data | Indefinite for safe summaries | Keep external data separate from individual history. Remove sensitive or rare terms. Respect data-provider retention terms. |
| Replays | Confirm the lifetime of routine recordings before launch. Preserve genuinely de-identified material indefinitely. | A replay still depicts one visit after identifiers are removed. Use the archive policy below before changing production expiry. |

**Replay archive.** Separate identifiable review from long-term storage. Permit permanent retention of reviewed, genuinely de-identified examples or synthetic reproductions. Remove all visitor links and distinctive context, including dates, location and linkable paths. Restrict access, keep deletion available and assess remaining identification risk. A recording is not an aggregate. Decide the lifetime of unreviewed session recordings explicitly before deployment. Test that restored backups reapply deletions before service resumes. [New Zealand Privacy Principle 9](https://www.privacy.org.nz/privacy-principles/9/) limits how long personal information can be retained for its lawful purpose.

**Capacity planning.** Measure eligible sessions per domain, selected fraction, average captured minutes and compressed bytes per minute. Multiply those values to obtain daily ingestion. Multiply by the retention window for steady-state recording storage or by elapsed days for an indefinite archive. Budget separately for indexes, backups and replication. Show the estimate and monthly growth before increasing a domain to 100%.

See [Lessons learned](lessons-learned.md) for historical evidence and [Start here](START-HERE.md) for the first acceptance test.
