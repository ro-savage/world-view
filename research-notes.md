# World View · Research and decisions

Research reviewed 17 December 2026 · [Build handoff](START-HERE.md) · [Full plan](world-view-plan.md)

These notes preserve the sources behind the design. Check current API fields, access, package versions, licence terms and regional requirements again when implementing an integration.

## Analytics benchmark

**Plausible provides the reporting baseline.** Its [product overview](https://plausible.io/features), [documentation](https://plausible.io/docs) and [metric definitions](https://plausible.io/docs/metrics-definitions) informed the [coverage checklist](plausible-coverage.md). Use the hosted product as the comparison. Features differ by edition. Plausible counts a visitor on different days separately. World View’s persistent site-specific recognition means weekly visitor totals can legitimately differ.

**Why own the collector?** We need one page-view identifier that connects acquisition, performance, interactions and eligible replay. Owning it also means maintaining bot exclusion, measurement coverage, browser behaviour and duplicate handling. [Umami](https://docs.umami.is/docs/install) can use PostgreSQL and has [built-in session and bot handling](https://docs.umami.is/docs/environment-variables). [Plausible Community Edition’s deployment](https://github.com/plausible/community-edition/blob/v3.2.2/compose.yml) includes ClickHouse alongside PostgreSQL. Both would leave us integrating our own history and replay data. Reconsider if maintaining the web collector becomes disproportionately costly.

## Replay

**Adopt rrweb.** [PostHog’s troubleshooting guide](https://posthog.com/docs/session-replay/troubleshooting) documents production use and missing-snapshot failures. [Sentry’s engineering write-up](https://blog.sentry.io/sentry-bundle-size-how-we-reduced-replay-sdk-by-35/) describes its fork and bundle-size work. This supports reusing the browser recorder while keeping ingestion, storage, sampling and access controls in World View. The [upstream project](https://github.com/rrweb-io/rrweb) lists the MIT licence.

**The important implementation detail is privacy before transmission.** The [recorder guide](https://github.com/rrweb-io/rrweb/blob/main/guide.md) documents separate record and replay packages and masking controls. Input masking alone misses text echoed into a page, error message, URL or attribute. Block editable regions, remove input events and review initial snapshots and later changes. Test actual decoded requests and replay using planted fake secrets. New or unsafe routes should receive no recording.

**Operational consequences.** Lazy-load the recorder only after a domain and route pass eligibility. Preserve snapshot boundaries and recorder versions. Bound uploads and playback resource use. A replay sample is unsuitable as the denominator for traffic or goal rates. Measure bytes per captured minute and client overhead before setting site defaults.

## SEO, GEO and paid acquisition

| Evidence | What it supports | Reporting limit |
| --- | --- | --- |
| [Search Console authorisation](https://developers.google.com/webmaster-tools/v1/how-tos/authorizing) and [Search Analytics API](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) | Read-only imports of clicks, impressions, CTR and average position when available. Keep source dates and dimensions. | Google reports in Pacific Time. Results can be incomplete. Map canonical URLs to approved pages before storing. |
| [Search data filtering](https://developers.google.com/search/blog/2022/10/performance-data-deep-dive) | Report organic queries in aggregate and reconcile site totals separately. | Some queries are withheld. A search term cannot be reliably assigned to a visitor or booking. |
| [Google generative search report](https://support.google.com/webmasters/answer/16984139?hl=en) and [API scope](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) | Use the supported `generativeAi` scope for clicks, impressions and CTR. Keep assistant referrals such as ChatGPT separate. | Overall search already includes generative results. Do not add these figures together. Referrals do not reveal unseen citations or prompts. |
| [Plausible referral and campaign guide](https://plausible.io/docs/top-referrers) | Capture approved source, medium, campaign, content and term labels plus referral domain. Keep original and current sources. | Referrers can disappear. A marketing label is distinct from a search query. |
| [Google Ads authentication](https://developers.google.com/google-ads/api/rest/auth), [report example](https://developers.google.com/google-ads/api/docs/reporting/example) and [ValueTrack](https://support.google.com/google-ads/answer/6305529?hl=en) | Resolve supported campaign, ad group and creative IDs. Import independently reported clicks and spend with account timezone and currency. | IDs vary by campaign type. Campaign or ad spend and average CPC do not establish the exact cost of a particular visitor. |
| [Paid search terms](https://support.google.com/google-ads/answer/2472708?hl=en-EN) and [ClickView](https://developers.google.com/google-ads/api/fields/v24/click_view) | Keep reported paid queries and matched keywords separate. ClickView has day-by-day query limits and a 90-day lookback. | Low-volume terms may be omitted. Start with campaign and ad identifiers. Avoid storing raw click identifiers by default. |

**Proposed attribution default.** Give credit to the last observed non-direct touch on the same site and browser within 30 days. Also show first observed and converting-session views. Label the model and window. Compare cost to outcomes at a common reporting level. For a complete numerical example see [Acquisition and goals](acquisition-and-goals.md).

## Location, performance and the pilot

- **Geography.** [Plausible’s geography report](https://plausible.io/docs/countries) uses server-side IP lookup. [MaxMind explains accuracy limits](https://support.maxmind.com/knowledge-base/articles/maxmind-geolocation-accuracy). Use a local database, discard the IP and expose uncertainty. Keep a chosen event city separate from estimated visitor location.
- **Performance.** The [web-vitals library](https://github.com/GoogleChrome/web-vitals) and [Core Web Vitals guidance](https://web.dev/articles/vitals) support measuring real browser experience. At the 75th percentile, good values are LCP ≤ 2.5 seconds, INP ≤ 200 milliseconds and CLS ≤ 0.1. Include observation counts. Missing readings stay missing. Compare mobile and desktop separately.
- **Tech Events.** Its [JavaScript entry point](https://github.com/ro-savage/nz-tech-events/blob/main/app/javascript/application.js) imports Turbo. The [filter script](https://github.com/ro-savage/nz-tech-events/blob/main/app/views/events/_filter_script.html.erb) can change the URL without a page navigation. A filter is an interaction. An [event detail](https://techevents.co.nz/events/329) can lead to calendar and ticket actions. An outbound click alone cannot establish a completed registration. Recheck the live version before integrating.
- **Privacy.** When reviewed, the [About page](https://techevents.co.nz/about) promised no tracking. The owner plans to change the wording to no third-party tracking. New Zealand’s Privacy Commissioner covers [purpose](https://www.privacy.org.nz/privacy-principles/1/), [notice](https://www.privacy.org.nz/privacy-principles/3/), [fair collection](https://www.privacy.org.nz/privacy-principles/4/) and [retention](https://www.privacy.org.nz/privacy-principles/9/). The desired first-party, no-banner experience still needs a deployment-specific review. Removing an identifier by itself does not establish that a recording is anonymous.

## What the local tests established

The previous prototype walkthrough exercised page registration, a mobile filter action, browser timing collection, template playback and seeking, opt-out, deletion and continued site operation during telemetry failure. The database test covered the session boundary, stale performance updates, duplicate replay chunks, restricted recording visibility and expiry. The [lessons and acceptance examples](lessons-learned.md) preserve the test scenarios and expected results after removal of the prototype.

These results apply to the prototype. They do not verify rrweb, real Tech Events navigation, external Google account access, a production privacy configuration or behaviour under sustained traffic.
