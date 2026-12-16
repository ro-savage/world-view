# What we learned from the World View prototype

17 December 2026 · [Build handoff](START-HERE.md) · [Research](research-notes.md)

We deliberately removed the prototype. The next build starts from the [agreed plan](world-view-plan.md). There is no previous database, tracker protocol, recording format or dashboard layout to support.

## Findings that should influence the new design

| Observation | Decision for the rebuild |
| --- | --- |
| A single page view gathered several timing readings and recording chunks. Counting joined rows could multiply traffic. | Define what one row represents for each metric. Aggregate child records before joining them to page views. Test against an independent ledger. |
| The browser collector could send duplicates, and timing updates could arrive late. | Give events stable retry keys. For changing metrics, keep the newest sequence per page and metric. A missing measurement stays unknown. |
| When storage failed, a fresh identifier on each load could inflate visitor counts. | Record unrecognised views separately. Identify a browser only within a site. Never claim a browser identifies a person. |
| Browsers can use several tabs at once. Tech Events also updates the URL while filtering without loading a page. | Keep visits and tabs distinct. Build paths from actual navigation within a tab. Count a filter change as an interaction. Verify Turbo separately. |
| The demo built reports in the browser from a capped 31-day extract. That cannot provide complete 90-day histories or reliable long-term comparisons. | Compute totals in PostgreSQL. Page through individual histories separately. Prepare anonymous summaries before expiring detail. Never sum daily unique counts to estimate monthly uniques. |
| Handwritten replay templates could reproduce a known filter, but every page state required advance work. | Use locally bundled rrweb on approved routes. Test initial snapshots and later DOM changes for leaks. Keep typed values, text echoed by the UI and raw URLs out of the recording. |
| The local app shared a single database connection and trusted anyone with access to the preview. | Before hosting, separate public ingestion from authenticated reporting and playback. Limit database connections and query time. Measure overhead with and without replay. |

## Checks the prototype passed

Keep these examples as independent acceptance criteria. Repeat them against the new implementation.

| Scenario | Expected result |
| --- | --- |
| Register page A twice, then B, then C after exactly 30 minutes without activity. | Three views, one recognised browser and two visits. C begins a returning visit. |
| Send LCP values of 100 ms at sequence 1 and 350 ms at sequence 2, then a stale sequence 1 and duplicate sequence 2. | The reported value remains 350 ms. A separate view with no reading has no LCP value. |
| Deliver recording chunks 0, 0 and 2 for one page. | Two distinct chunks. Traffic still counts one page view. The new player should also flag the missing chunk. |
| Reduce a mobile list from eight cards to three by clicking a filter. Seek to the beginning of playback. | The filtered state shows three cards, and the initial state shows eight. The old test used templates. Repeat with rrweb. |
| Put a fake secret in a query string, input, text and attribute. Submit an unexpected field or a recording against the wrong site. | The test secret is absent from captured analytics and playback. Both invalid submissions are rejected. |
| Delete a recording, or age it past the test expiry and run cleanup. | Playback becomes unavailable. The page and its analytics survive. The seven-day test window was a prototype setting. |
| Disable tracking, then separately simulate a failed collection endpoint. | Opt-out stops collection. A broken endpoint still lets a visitor open an event. |

## What remains unproven

The experiments used synthetic data, local PostgreSQL and Chrome. They did not establish rrweb privacy or fidelity, live Tech Events compatibility, cross-browser behaviour, production capacity, Google integration accuracy or public deployment readiness. Use the [pilot checks](world-view-plan.md) and [marketing reconciliation examples](acquisition-and-goals.md) when those features are built.

## Visual references

[Traffic overview](docs/preview/overview.png) · [Mobile performance](docs/preview/mobile.png) · [Template replay](docs/preview/replay.png)

The screenshots preserve the questions the dashboard helped answer. The figures are fictional and the layout is open to redesign.
