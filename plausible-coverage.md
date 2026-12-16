# World View | Plausible coverage and acceptance criteria

> **Implementation update** · This document preserves the discovery plan. See the [running project](README.md) and [verified coverage and remaining work](docs/verification.md) for the current build.

17 December 2026 · [Build plan](world-view-plan.md) · [Lessons learned](lessons-learned.md)

The benchmark is the analytics product described in [Plausible’s hosted documentation](https://plausible.io/docs) and [feature overview](https://plausible.io/features). Features span multiple plans. This comparison makes no assumption about what is bundled with the Community Edition. The target is to answer the same analytics questions, with the differences below. Billing, reseller and white-label administration are outside scope.

**Status key.** The implementation starts from scratch. Planned means in scope for the initial build. Later means after the first public pilot. Deliberate differences protect visitor data or reflect different counting rules. Each row describes a test for completion.

## 1. Website reporting

| Capability | Scope | Acceptance criterion |
| --- | --- | --- |
| [Overview and real time](https://plausible.io/docs/realtime-dashboard) | Planned | Show active sessions in five minutes, recent views and goals, source, page, country, last receipt and collection health. A broken collector never displays a confirmed zero. |
| [Traffic and engagement](https://plausible.io/docs/metrics-definitions) | Planned | Show visitors, visits, views, views per visit, visit duration, active time per page, bounce and exit rates, scroll depth and sample sizes. Passive scroll, replay and performance events cannot eliminate bounces. |
| Comparisons and annotations | Planned | Choose custom dates, prior period or year, time interval and site timezone. Mark campaigns and releases. Compare equal elapsed portions of incomplete periods. |
| Filters and saved segments | Planned | Combine include/exclude filters across sources, pages, audience and goal properties. Save a segment and reopen the same selection across modules. Preserve the distinction between landing on a page and visiting it anywhere. |
| Sites and consolidated view | Planned | Switch sites or compare allowed sites in a portfolio. Cross-site totals sum site-scoped counts. Never recognise a browser across domains to deduplicate it. |
| Pages and journeys | Planned | View landing pages, exits, page groups and exact public content IDs. Explore preceding and following steps, loops and goals with tab boundaries and a configurable path length. |
| [Sources and campaigns](https://plausible.io/docs/top-referrers) | Planned | Drill from channel to referring domain, approved path, landing page, all five UTMs, campaign and goal. Missing sources stay direct/unknown. Include organic, paid, email, referral, social, affiliate, video, shopping, display and AI classifications. |
| [Location](https://plausible.io/docs/countries) | Planned | Show estimated country, region and city with unknown and unreliable buckets. Verify that lookup is local and raw IPs do not persist. |
| Technology and language | Planned | Filter by browser, major version, OS, device, viewport size group and language. Avoid high-entropy device fingerprints. |
| Exclusions and quality | Planned | Exclude own visits, test traffic, unapproved hosts, paths, spam referrers and known bots. Report excluded counts by reason without retaining blocked payloads. |

## 2. Acquisition, goals and value

| Capability | Scope | Acceptance criterion |
| --- | --- | --- |
| Search Console | Planned | Connect a verified property. Compare Google clicks, impressions, CTR and position by query and landing page. Explain missing queries and show the last successful import. |
| [AI referrals](https://plausible.io/features) | Planned | Show recognised assistants, destinations, engagement and goals. Keep Google generative search performance in a distinct report. |
| URL and event goals | Planned | Configure exact pages, route patterns and named events without redeploying code for already captured facts. Show totals, distinct converting browsers, denominator and rate. |
| Content impressions and CTA clicks | Planned | Count a visible element once per view using a stated visibility threshold. Compare exposures and clicks on the same element, variant and page. |
| Outbound, mail, phone and downloads | Planned | Split approved target categories, files, link types and public destination domains. Never collect telephone numbers, email addresses or arbitrary URL parameters. |
| Forms and server events | Planned | Distinguish interaction, submit attempt, validation failure and confirmed success. A retried backend confirmation counts once. No field values or typed text. |
| Custom properties and site search | Planned with narrower scope | Allow typed categories on events and views. Count search use, result-count bands, empty results and result clicks. Exclude on-site search text even from replay. Google-reported query statistics remain available separately. |
| Missing pages | Planned | Report 404s by sanitised route class and approved referrer, with a test for secret-bearing paths. |
| Funnels and user journeys | Planned | Configure ordered steps with time windows, optional intervening events and explicit counting units. Show drop-offs and eligible session examples. Prevent duplicate conversions from repeated clicks. |
| Revenue and campaign value | Planned | Join confirmed orders and refunds to approved acquisition evidence. Report revenue, value per visitor, cost per goal and return on ad spend by currency. Keep assigned goal value separate from actual sales. |
| A/B test reporting | Later | Compare known exposures and outcomes by variant. Show sample size and avoid declaring a winner from a handful of visits. |

## 3. Operations and access

| Capability | Scope | Target |
| --- | --- | --- |
| Site settings, team roles and sign-in | Planned | Site isolation, admin, analyst and reviewer permissions, authenticated dashboard, 2FA through the login provider, audit trail and scoped API keys. Local flags are insufficient for a network deployment. |
| [Stats, events and sites APIs](https://plausible.io/docs) | Planned | Versioned aggregate queries, authenticated server events, site and goal configuration, pagination and read-only permissions. |
| CSV, history and scheduled exports | Later | Filtered CSV and scheduled aggregate snapshots. Import historical CSV or Google Analytics aggregates with source labels if required. Keep raw exports restricted and exclude recordings. |
| Reports and traffic alerts | Later | Weekly summaries and spike, drop, failed-import and performance alerts. Default to the internal dashboard. Email and Slack require a decision on external delivery. |
| Sharing, integrations and AI access | Later | Authenticated read-only views first. Public links, embeds, external BI tools and AI connectors only with explicit sharing policy and aggregate-only scopes. No implicit data transfer. |

## 4. Additional World View requirements

These are explicit product requirements whether or not another analytics product offers them.

- **Visitor explorer.** Open one pseudonymous browser’s retained history across sessions. Show acquisition, timeline, return gaps, goals, performance and eligible replay links. Audit access. Offer no lookup by email or cross-site identity.
- **Performance.** Connect real browser timings, release and device to observed behaviour. Separate load and interaction metrics, and show sampling coverage.
- **Google Ads.** Import spend and ad metadata, match permitted ad identifiers locally and reconcile independently with Google. Never attach average cost to an individual visitor as their exact click price.
- **GEO.** Separate measured assistant referrals, Google generative search visibility and optional future prompt monitoring. No inference of unseen AI mentions from visits.
- **Replay.** Use rrweb on approved public pages, with site and URL rules, stable session sampling, no typed values and separate review permissions.

**Comparison caveat.** World View recognises returning browsers using a site-specific identifier. [Plausible’s visitor methodology](https://plausible.io/docs/metrics-definitions) differs. Test parity with identical fictional journeys and explicit counting rules. Matching every unique visitor or conversion percentage between products would be the wrong acceptance test.
