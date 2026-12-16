# World View · Build handoff

> **Implementation update** · This document preserves the discovery plan. See the [running project](README.md) and [verified coverage and remaining work](docs/verification.md) for the current build.

**17 December 2026 · Ready for local development**  
Project folder · `/Users/rowan/www/simple/world-view`

World View is a self-hosted web analytics and session replay platform for multiple websites. The first test site is Tech Events. The first release should be useful to someone who can try a preview and check the numbers without reading code.

## Start the next session

> Build World View from scratch in Rust, PostgreSQL and TypeScript. Read START-HERE.md, lessons-learned.md and world-view-plan.md. Implement the first milestone below and demonstrate it with the stated test data. Keep the engine generic and leave public deployment and live account connections for the pilot.

| Document | Use it for |
| --- | --- |
| [Build plan](world-view-plan.md) | Agreed scope, architecture, releases, replay policy and operational checks |
| [Acquisition and goals](acquisition-and-goals.md) | Source attribution, SEO, generative search, Google Ads, costs, goal definitions and worked examples |
| [Plausible coverage](plausible-coverage.md) | Feature-by-feature comparison, current gaps and acceptance criteria |
| [Research notes](research-notes.md) | Evidence, source links, technical limitations and decisions worth retesting |
| [Lessons learned](lessons-learned.md) | Design pitfalls, historical test cases and screenshots |
| [Original brief](analytics-build-brief.md) | Historical context. The later plan covers the generic engine and takes precedence over early marketplace assumptions. |

## What is settled

1. **Build web analytics and performance first, then session replay.** Website goals, funnels, campaigns, SEO, GEO and ad spend belong in web analytics. Broader product analytics and CRM follow later.
2. **One service on a separate server.** Keep one Rust application, one PostgreSQL database per environment, module-specific schemas and a TypeScript tracker and dashboard. The monitored sites use their own origins for collection. No third-party tracking scripts or visitor data exports.
3. **Show the full retained history of a pseudonymous browser within a site.** Session timeout is 30 minutes. Keep individual detail for 90 days and genuinely non-identifying historical statistics indefinitely. Never claim that one browser equals one person.
4. **Capture useful interactions automatically without typed values.** Include safe clicks, scroll milestones, impressions and form attempts. Use server confirmations for actual signups or bookings. Keep replay independent of goal calculations.
5. **Use locally bundled rrweb for high-fidelity replay.** Configure recording by domain and route, including 0–100% sampling and absolute exclusions. Test on synthetic pages without maintaining per-page replay templates.

## First milestone · One browser, two visits, one reliable history

Build the first working slice of workstreams 1A–1C. It needs no Google credentials, public traffic or new infrastructure.

- [ ] Create a new project with a local PostgreSQL database and two small test sites. Keep synthetic traffic isolated.
- [ ] Add a test fixture for two sessions, first from a tagged newsletter and then direct. Cover duplicate page delivery, a second tab, disabled storage and the same browser token submitted to a different site.
- [ ] Define a versioned event contract and initial database schema. Store validated source and campaign codes, page and tab IDs, release and approved interaction keys. Never send raw URLs, free text, form values or key presses.
- [ ] Implement page-only reporting when recognition storage is unavailable. Keep unrecognised views separate.
- [ ] Add a paginated, site-scoped history query with explicit access checks and audit logging. Read up to 90 days of retained detail independently of the overview query. Show the first observed source and each session’s entry source.
- [ ] Link the visitor explorer from the audience and session views. Include page order per tab, active time, allowed interactions, performance and, when available, eligible replay links.
- [ ] Run automated checks against real PostgreSQL and a browser, then provide a local walkthrough, expected totals and remaining limitations. Update coverage status only for work that passed.

**Acceptance example.** A browser arrives from a newsletter, views the list and a detail page in the same tab, and opens another detail in a second tab. Retry the first view once. Exactly 30 minutes after the last activity, the same browser returns directly for one page. Expect **one recognised browser, two sessions, four page views and one returning session**. Only the first tab has a list-to-detail transition. The original source remains newsletter. A fifth view with storage disabled increases page views to five without increasing recognised browsers. A view on the second site never appears here.

## After the first milestone

1. Complete acquisition, approximate geography, goal rules, confirmed conversions, funnels and performance comparisons. Use the [worked examples](acquisition-and-goals.md) as independent fixtures.
2. Add the Google connectors and reporting infrastructure. Develop with fixtures and backfill Search Console once authorised property access exists. Implement server-side aggregates before detailed records expire.
3. Integrate rrweb for capture and playback. Prove input exclusion, deny rules, navigation boundaries, safe playback, independent deletion and stable sampling before live capture.
4. Test privately against the real Rails Turbo navigation and filter behaviour of Tech Events. Measure tracker overhead, monthly storage growth and recovery from outages. Complete authentication, site isolation, permissions and operational checks before public traffic.

**Production decisions that can wait.** The owner intends to update the Tech Events tracking disclosure. Review the proposed no-banner approach for the actual deployment. Confirm the lifetime of ordinary replay recordings separately from the indefinite archive of de-identified material. Seven days was the prototype setting. Live Google connections, server selection and the production rollout remain outstanding.
