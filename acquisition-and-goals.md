# From source to goal | Acquisition specification

[World View plan](world-view-plan.md) · [Plausible coverage](plausible-coverage.md)

**What should we spend more or less on?** Start with channels and spend, then drill down to campaign, landing page, goal, cost per outcome and return visits. Show separate evidence from our site, Google Search Console and Google Ads. Every report lists its source, observation window, missing coverage, timezone, currency where applicable and last successful refresh.

## 1. Three questions require different evidence

| Question | Evidence | Limit |
| --- | --- | --- |
| Which website sent a visit? | External referrer hostname when passed, validated campaign tags, recognised ad IDs and the first observed landing page | Apps, redirects and privacy settings can remove referrers. Never treat unknown as a confirmed bookmark. |
| What did people search for? | Search Console query statistics for organic Google results and Google Ads search-term reports for paid results | These reports omit some terms. A matched bidding keyword can differ from the actual search. Neither report provides a reliable individual search history. |
| Which ad generated a goal and how much did it cost? | Tagged ad landing → measured visit → goal. Join ad-level spend at the corresponding account, period and campaign or ad level | Report measured spend, average CPC and attributed cost per goal. Do not claim a specific visitor cost an exact amount. |

### First-party acquisition

- Record the original observed source per site-scoped browser, the entry source of every session, and separate campaign touches during the visit. A later direct visit leaves the original source intact. Ignore internal navigation as acquisition.
- Capture the external referring **domain** where available. Accept referring paths only on a reviewed allowlist, such as a known article. Drop fragments, credentials, free text and unknown parameters before transmission. Suppress unsafe route segments and flag missing referrers.
- Keep the five standard [UTM fields](https://plausible.io/docs/top-referrers) plus an optional stable campaign ID. Restrict values to approved marketing codes or a controlled vocabulary. Treat `utm_term` as an advertiser label. Never send the contents of a search box or a raw query string. Keep the original campaign code and a mapped display name so renaming does not split history.
- Classify source, medium and channel with versioned rules. Preserve each distinct allowed signal. Prefer recognised paid identifiers, then approved campaign tags, then known referrers, then direct/unknown. Flag conflicts. A tag alone is a claim, not a billing record.
- Resolve country, region and city at ingress using a **local** IP database behind trusted forwarding infrastructure. Discard the IP before logging or persistence. No external per-visit geolocation call. Apply uncertainty thresholds, group sparse locations and provide unknown/VPN categories. A selected city filter is a content preference. [IP location can be inaccurate](https://support.maxmind.com/knowledge-base/articles/maxmind-geolocation-accuracy), especially on mobile networks and VPNs.
- The acquisition screen shows referring websites, campaigns, first visits, returning visits, landing pages, performance, goals, spend and revenue. Drill down only on compatible dimensions. A city filter must not allocate an entire national campaign’s spend to one city.

## 2. Search Console, SEO and generative engine optimisation

**Connection.** A site administrator selects a verified property using [read-only Search Console authorisation](https://developers.google.com/webmaster-tools/v1/how-tos/authorizing). Keep credentials server-side. Start a historical backfill when connected, import daily and refresh recent dates until final. Record partial results, quota limits, failures, property changes and revocations. Replace only successfully completed partitions. No visitor identifiers go to Google.

**Organic search.** Store independent site totals, page totals and available query breakdowns by source date. Request country, device and search type separately or in supported combinations. Keep canonical page mappings versioned. Show clicks, impressions, CTR, average position, change versus prior period, rising and declining queries, high-impression pages with low CTR and pages with impressions but no clicks. Preserve [Google’s Pacific reporting dates and row limits](https://developers.google.com/webmaster-tools/v1/searchanalytics/query). Compare site activity over the same boundaries.

**Unknown search terms.** [Some organic queries are omitted](https://developers.google.com/search/blog/2022/10/performance-data-deep-dive). Protect query reports from sensitive strings, keep them separate from visitor histories, and show their coverage. A query table and a page’s total clicks can legitimately differ. Never multiply each query row by all bookings on that page. A campaign landing page can be associated with goal outcomes at aggregate level without asserting a query caused them.

**GEO.** Maintain three distinct views.

1. **Assistant referrals.** Recognise known referring domains and validated tags for ChatGPT, Claude, Gemini, Copilot, Perplexity and others. Show visits, destinations, goals and engagement. A missing referrer stays unknown. Separate crawler requests from people.
2. **Google generative search.** Import [Search Analytics with the generative AI scope](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) for supported properties. Show clicks, impressions and CTR by supported page, country and date dimensions. Compare them with overall search. The overall figure already includes this subset. Do not add the two totals, fabricate a position or infer the user’s prompt. Use [Google’s report definitions](https://support.google.com/webmasters/answer/16984139?hl=en) for reconciliation.
3. **Visibility without a click.** A future, separate study can run a fixed sample of public, non-personal prompts and record whether the brand or domain is mentioned or linked. Store engine, date, locale and prompt set version. Treat this as a sample. Do not send visitor data or automatically commission an external service.

**Technical SEO.** After the search import is trustworthy, add sitemap and indexing checks on important pages, canonical mismatches, redirect failures, broken links and release annotations. Pair these with real-user performance to prioritise fixes. Keep rank tracking separate from Google’s reported average position.

## 3. Google Ads and marketing spend

**Setup.** Link one or more Ads customer IDs to each site through [Google Ads API authentication](https://developers.google.com/google-ads/api/rest/auth) using OAuth and a developer token. Use an account with read-only access where available. Allow reporting requests only. No tag pixels, audience sync, conversion uploads or ad mutations. Keep site and ad-account permissions separate.

**Landing attribution.** Provide a campaign URL builder and preview. Example [ValueTrack](https://support.google.com/google-ads/answer/6305348?hl=en) final URL suffix for supported campaigns follows.

```text
utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={creative}&wv_group={adgroupid}
```

Test the *resolved* landing URL after redirects. Map numeric IDs to the correct customer, campaign, ad group and ad using imported metadata. Use campaign-level attribution if an ad ID is unsupported or absent. Detect click-ID presence as a paid signal without storing raw unique click IDs by default. Keep [matched keywords](https://support.google.com/google-ads/answer/6305529?hl=en) separate from [reported search terms](https://support.google.com/google-ads/answer/2472708?hl=en-EN). If a parameter could contain what somebody typed, discard it.

**Costs.** Import daily [reported impressions, clicks, spend and average CPC](https://developers.google.com/google-ads/api/docs/reporting/example) by account, campaign, ad group and ad where supported. Store money as integer micros with currency and account-local dates. Keep search-term and keyword breakdowns in distinct reports. Never sum different levels of the same spend. Reprocess recent dates for adjustments. Show invalid or unmatched traffic and conflicting tags. Google clicks and measured sessions need not match.

**Attribution.** Default to the most recent observed non-direct touch within 30 days on the same recognised browser and site. Also offer first observed and converting-session views. Label the selected model and lookback. A conversion with no eligible evidence stays unattributed. Credit one touch per conversion in each model. For cost per goal, group attributed conversions by the touch date matching the ad spend. Mark open attribution windows provisional. Show conversion-date totals separately for operational reporting.

**Example with fictional NZD amounts**

| Campaign | Spend | Ad clicks | Measured sessions | CTA clicks | Confirmed demos | Avg CPC | Cost per demo |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Auckland search | $240 | 120 | 100 | 18 | 6 | $2 | $40 |

The 20-click difference warrants checking tagging, repeat clicks, redirects and measurement coverage. It does not prove 20 visitors abandoned the site. With zero confirmed demos, cost per demo is undefined. Missing spend is unavailable. Show return on ad spend only when actual revenue is available in a compatible currency.

## 4. Goals, funnels and automatic interaction capture

**Configure a goal in the dashboard.** Select the site, give the goal a name, choose evidence, match the page or approved control, choose a counting rule and preview the most recent matching events. Save a version with an effective date and owner. Mark whether the goal counts as engagement and whether it is a primary outcome. Allow historical recomputation only when the underlying facts existed and are retained. Show definition changes on charts.

| Goal | Required evidence | Count |
| --- | --- | --- |
| Visited pricing | Page matches the pricing route | Once per session, with raw views separately |
| Clicked a CTA | Click on an approved stable element key | Total clicks, distinct clicking browsers and visible impressions |
| Started signup | Click on signup or form start, separately labelled | Once per session for each step |
| Signed up | Backend confirms account creation | Once per durable source event, even after retries |
| Booked a demo | Backend or authorised scheduler webhook confirms booking | One per distinct booking, with cancellations separately |
| Tech Events registration interest | Approved outbound registration link click | Distinguish from completed registration on another website |

**Automatic collection.** Automatically record approved link and control activations, scroll thresholds, CTA visibility, downloads, outbound clicks, phone and email link taps, form starts and submit attempts. Use stable keys, safe route classes and type codes. Never collect typed input, text selections, clipboard content, arbitrary labels, raw DOM paths or telephone and email destinations. When a control has no safe identifier, use a coarse kind or skip it. Use a reviewed attribute for meaningful goals. A nested icon and its parent button must generate a single activation.

**Counting rules.** Show total occurrences, distinct converting sessions and distinct converting browsers. Use the same eligible population, filter and time window for numerator and denominator. Show missing identifiers separately. Distinguish overall conversion from CTA exposure-to-click rate. A funnel requires ordered steps with a declared completion window. Goals and funnels must use all eligible events regardless of replay sampling.

**Tech Events pilot.** List viewed → city filter used → detail viewed → registration outbound clicked. A second path starts on an event detail page from search. Keep it visible. Report add-to-calendar and outbound interest as different goals. Confirmed subscriptions require a server event. No field values need to leave the site.

## 5. Reporting contract and verification

- Site-scoped tables for acquisition touches, interaction facts, goal definitions, conversions, daily search results, daily ad costs and import runs. Join by approved keys at a common reporting level. Aggregate spend and conversions independently before joining. Replays have no role in the counting path.
- One owner and unique business key per fact. Version channel mappings, goal rules and attribution. Retain UTC event times, site time, Google source dates, currency and coverage. Keep provider-specific secrets server-side and log only sanitised run metadata.
- Test a return from a direct visit after a paid click, missing tags, a stripped referrer, low-volume queries, a late refund, duplicate webhooks, two sites sharing a campaign name, failed imports and NZ daylight saving. Reimport one day twice and prove identical totals.
- With 100 eligible sessions, 20 pricing visits in distinct sessions, 12 CTA activations in 10 sessions, 4 confirmed demos in 4 sessions and 2 retried confirmations, expect 4 demos, 4% session conversion, 10% CTA session reach and 12 activations. Changing replay sampling from 100% to 0% must leave every number unchanged.
- Before individual detail expires, materialise approved aggregate reports. Distinct counts must be computed for each supported reporting period. Summing daily unique browsers overcounts revisits. Suppress rare combinations and remove identifiers, sensitive query strings and raw paths before indefinite retention.
