# Help me design and build our analytics system

Act as my founding product engineer and analytics lead. Work with me to decide what is worth measuring on our public website and in our app. Once we agree on the first release, build it from scratch with **Rust, PostgreSQL and a TypeScript frontend**.

**Start with a discussion.** Bring your own recommendation, challenge the ideas below and tell me what you would cut. Treat the proposed features, metrics and architecture as hypotheses. Keep your first reply focused on the decisions we need to make before you start coding.

## My background and the business

I'm an experienced founder and CTO. My previous company had 16 engineers, 50,000 users and $7m in revenue. I can evaluate architecture, trade-offs and product behaviour. This time AI agents will write, review, test, deploy and operate the software. I will try the product and make business decisions without reading the source code. Make the system easy for me to verify through a working preview, transparent metrics and repeatable tests.

We're starting fresh in New Zealand. Earlier code was experimental. We're building a marketplace that helps older people live independently. Families may organise home help, meals, transport and other services. People may interact through the website, native iOS or Android apps, or a phone assistant. A daughter might find us on Google, a sibling might pay, and their father might use the service by phone. Local providers have to be available for the service to happen.

Plan for a public website before launch, a small pilot and at least six months of limited traffic. Our ambition is 10,000 active users in year one and potentially 100,000–500,000 over time. Those are planning scenarios. Size the first release for the actual workload. We favour Azure in New Zealand, low operating costs and management through APIs.

## The decision I want this system to improve

Imagine it's Monday morning. **Where should we spend the next week of effort, and what evidence would change our minds?** Improve a page, fix onboarding, recruit providers, repair a release, or leave things alone until we have more evidence?

For example, suppose a city page gets more search clicks and completed bookings stay flat. Look for a broken form, a weak offer, a lack of local availability or broken measurement before suggesting more content. A good dashboard should help me distinguish those explanations. If the evidence runs out, show that and suggest the cheapest way to learn more.

## How to start the conversation

In your first response, please give me the following in about one page.

1. **Your independent view.** What would you build if you owned this business? Name the assumption in this brief you most disagree with. Compare a small first-party collector with using Plausible Community Edition or Umami for public traffic alongside our own reporting. Explain the ongoing work each option creates. Check current documentation before relying on a particular edition's capabilities.
2. **Your proposed first screen.** Sketch it in plain language using a few clearly labelled fictional numbers. Show what I would do after looking at it. Include the low-traffic or prelaunch state.
3. **A short priority list.** Separate what to ship now, what to record now because we can't recover it later, and what to defer. For each proposed signal, say what decision it changes and the cost or privacy risk of collecting it.
4. **Up to five questions that would materially change the build.** Give your preferred default for each. Prioritise the first real customer action, the surfaces available at launch, acceptable attribution, and what success means for a household. Resolve routine implementation details yourself.

Then pause for my response. Once we've agreed on scope, move into implementation without another round of routine approvals.

## My current thinking and why

### Own the business reporting. Challenge whether to own every part of collection.

The strongest reason to build is the ability to connect marketing, product, service delivery and cost. We could get that benefit even with an existing web tracker. A small Rust collector is attractive if it lets us collect less data, avoids another database and gives agents a consistent interface. The hidden work is bot filtering, attribution, duplicate events and proving the numbers mean what we think they mean. Tell me where an existing tool earns its keep.

AI makes it cheap to generate dashboards. Each metric still creates a long-term obligation to define it, test it and act on it. If you cannot name a plausible decision a chart would change, leave it out.

### Start with one useful journey on each live surface

Here are candidates. Pick the smallest combination that gives us an end-to-end answer.

| Surface | Question | Possible evidence | Decision |
|---|---|---|---|
| Public website | Which pages attract relevant NZ searches? | Search Console impressions, clicks, CTR and average position alongside landing-page activity | Improve a title, update the page or investigate indexing |
| Enquiry or waitlist | Does interest turn into a real enquiry? | Form starts, broad failure reasons, accepted submissions and phone-link taps shown separately | Fix friction or change the offer |
| App | Can a household get its first service? | Eligible households, requests, matches and completed services within an agreed window | Improve onboarding or service delivery |
| Local marketplace | Why did a request go unfulfilled? | Closed outcomes such as no provider, unavailable time, customer cancellation or technical failure | Recruit locally, change scheduling or investigate a bug |
| Phone | Did a call achieve its purpose? | Confirmed outcomes, handoffs and failed attempts by broad task type | Improve a workflow or add human assistance |

My suggested starting point is **one public landing page through to a server-confirmed enquiry**, plus **one app journey from request to fulfilment** if it exists. If only the marketing site is ready, ship that measurement first. Use synthetic app data to demonstrate a future integration only where useful. Keep demonstration data visibly separate. Don't invent a booking platform to test analytics.

A phone-link tap is evidence of intent. A connected call and a completed booking need their own evidence. Likewise, keep page views, visits, people, households and requests distinct. With anonymous counts we can report submissions per 100 page views. We cannot claim a percentage of unique people converted.

### Preserve the history that matters

I'd start importing Search Console data as soon as we have a verified site. Keep source dates, dimensions and import status. Compare search and on-site performance at compatible levels such as landing page and period. Avoid claiming an individual search term produced a particular booking. Preserve unknown sources and distinguish a customer-reported referral from an observed campaign.

For product outcomes, record the minimum context needed to interpret change later, such as the point at which a request failed, a stable reason code and the release actually experienced. Prefer deriving facts from existing business records. Avoid collecting speculative fields just in case. For native apps, allow older clients to send older event versions and retry after being offline.

### Make the first screen useful with very little data

I'd favour a short list of decisions over a wall of charts. Show counts beside rates, compare like periods, identify incomplete data and let me drill into the evidence behind a change. Distinguish zero activity from a broken import. Make small samples obvious. Use accessible colours, readable type, keyboard navigation and responsive layouts.

At low volume a breakdown of ten failed requests can be more valuable than a statistically weak A/B test. A short weekly review generated from reliable queries may be enough for months. Start there before building a permanent AI analyst.

## Privacy and reliability boundaries

- Keep public measurement anonymous by default. Avoid persistent tracking, fingerprinting, cross-device matching and third-party advertising pixels. Use approved page identifiers, broad channels and validated campaign codes. Explicitly discuss any proposal for short-lived visitor identifiers and what we gain or lose.
- Keep names, contact details, IP addresses, raw URLs, free text, medical information, audio, transcripts, credentials and payment details out of analytics storage. Check proxy logs, traces, error reports and rejected payloads too. Treat sensitive page names and small geographic groups as potentially identifying.
- Keep authenticated operational records separate from marketing data. Compute repeat use or household outcomes inside an authorised boundary and publish only necessary aggregates. Don't silently join anonymous browsing to household histories. Give agents restricted read-only access to approved metrics, with safeguards against revealing small groups.
- Propose a retention and deletion policy for each data class. Explain any overseas data flows and flag unresolved privacy questions before real data is enabled. Use synthetic data for development, previews and AI debugging.
- Web telemetry can be best effort. Losing it must never block a booking. Confirmed bookings, refunds and revenue must be reproducible from durable business records. Preserve normal PostgreSQL safety settings. Measure actual bottlenecks before changing them.

## A simple technical starting point

Use Rust for ingestion, reporting APIs and jobs, PostgreSQL for persistence, and TypeScript for the internal dashboard and browser integration. Axum, SQLx and React are reasonable defaults. Keep native integrations thin. If we have an existing product repository, respect its conventions and avoid unrelated changes.

I'd start with a modular app, a restricted analytics database or schema, limited connections, versioned event contracts and straightforward SQL. Keep analytical queries from starving production. Prefer a scheduled job to a new service where possible. No need to introduce a warehouse, ClickHouse, Kafka, Redis or a general-purpose dashboard builder without evidence.

For every metric we ship, document its source, unit, numerator and denominator where relevant, exclusions, date window, reporting timezone, freshness and owner. Make the definition available from the dashboard. Store timestamps consistently and handle New Zealand daylight saving and external reporting dates explicitly. Ensure imports and reprocessing are repeatable without double counting.

## Session replay when the numbers leave a question unanswered

Suppose visitors repeatedly open the location picker and leave before seeing any providers. The funnel tells us where we lose people. A replay might show that the keyboard covers the confirmation button on a small screen. Reproduce the issue, fix it and check whether more people reach the results. Repeated taps are a clue. They don't tell us what someone intended or whether they have an impairment.

**Start with the cheapest way to answer the question.** If a browser test or a count of failed interactions is enough, use that. Keep replay out of the first release unless we agree on a specific question it can answer. Don't collect recordings now just in case.

### What I'd reuse and what I'd build

I'd prototype with [rrweb](https://github.com/rrweb-io/rrweb) for browser capture and playback. Use OpenReplay as a reference for the experience. A fork would leave us maintaining substantial changes to its processing and storage services. Writing our own DOM recorder would make us responsible for browser compatibility and playback fidelity. Check the chosen packages' licences and test their behaviour on our actual pages before committing.

- Keep replay inside the analytics app as a separate Rust module with its own PostgreSQL schema, access rules and deletion job. Put the recorder and player behind small TypeScript interfaces. Version the recording format so we can test upgrades against old synthetic recordings.
- From a funnel step, let authorised reviewers open eligible examples, jump to the relevant interaction, pause, seek and change speed. Show the sampled count and flag incomplete recordings. Calculate conversion rates from the full eligible analytics population. People who opt in may behave differently.
- If linking events is necessary, discuss a random recording ID scoped to the consented visit. Leave ordinary anonymous events untouched. Expire the link with the replay. Never connect it to a household, CRM contact or persistent visitor profile.
- Defer native mobile replay, live co-browsing, canvas capture and automatic error uploads. If we later need bug reports, consider a consented 30–60 second in-memory buffer with an explicit send action. Buffering itself counts as capture.

### Conditions for a live pilot

1. **Start off.** Load the recorder only after explicit opt-in on reviewed public pages. Consider sampling 1% of eligible, consenting visits for seven days. Agree the sample, retention and stop condition before launch. Never record signed-in, care, booking, payment or account flows. Stop before a route change and discard pending data on withdrawal. If eligibility is uncertain, stop capture.
2. **Minimise before transmission.** Block unapproved content by default. Allow only reviewed layout, controls and interactions. Exclude input values, search terms, dynamic text, identifying attributes, raw URLs, images, embedded frames, console output and network bodies. Inspect initial snapshots and later DOM changes. If the recorder can't enforce these limits, keep the pilot disabled.
3. **Restrict playback.** Treat recordings as sensitive and untrusted. Require a separate reviewer permission, log access and isolate the player from application credentials, script execution and external asset requests. Use approved local assets. Keep recordings out of AI tools and exports.
4. **Make deletion verifiable.** Propose automatic expiry within seven days of capture. Remove chunks, metadata and links together. Document backup expiry and prevent restores from reviving expired data. Provide a collection kill switch and a way to delete a recording early.

### Keep storage simple and test the limits

Send small compressed batches asynchronously to Rust. Bound both compressed and expanded sizes. Store metadata separately from binary PostgreSQL `bytea` chunks, deduplicate by recording ID and sequence number, and mark gaps explicitly. Start playback from a valid snapshot. Cap upload volume, retries and recording duration. Drop replay data under pressure before it affects the customer journey.

Measure page responsiveness, bytes per recorded minute, database write volume, backup growth and playback latency. Estimate cost from observed eligible sessions, sample rate, duration and retention. Consider separate storage only if those measurements justify it.

### What I'd want to see before enabling replay

- **Useful playback.** On a synthetic mobile-sized page, recreate a hidden confirmation button. Find the example from the funnel and show the problem in playback. Replay a duplicate batch and omit another. Confirm there's one recording, a visible gap and unchanged funnel totals.
- **Privacy.** Plant unique fake secrets in text, inputs, attributes, URLs and dynamically inserted content. Inspect decoded outbound batches, stored data, logs and playback for those values. Verify zero capture before consent and on excluded routes, including client-side navigation. Test withdrawal mid-upload and denial of unauthorised playback.
- **Failure and expiry.** Simulate a slow or unavailable endpoint and show the customer can still finish. Advance the test clock, run cleanup and demonstrate that the recording and its links are gone while aggregate metrics still agree.

## How I'll verify the first release without reading code

Once we agree, write down the scope and expected results, then build one complete journey at a time. For each surface, show the exact integration point, the event or business record it produces, a sample permitted payload, how to verify receipt and what appears on the dashboard. Keep the browser integration small and asynchronous. Explain the impact on page performance. Treat client events as untrusted input. Limit payload sizes, accepted values and request rates.

Deliver a working local system with a seeded demo, a preview if available, and a short integration guide. If the real site or credentials are unavailable, supply a runnable example and identify the connection still required. Include a short worked example showing how a future agent would add a metric or event.

Give me a small, independently specified set of examples with expected answers. Adapt these to our agreed release.

- **Website.** 100 accepted page views, 12 form starts, eight distinct accepted enquiries and two retries of previously accepted enquiries should show eight enquiries and eight enquiries per 100 views. Show phone taps separately.
- **Marketplace.** Of 20 requests, 12 completed, four lacked availability, two were cancelled and two are still pending. Show the difference between 12 of 20 total and 12 of 18 resolved. Explain which denominator you recommend and why.
- **Trust.** Reimport a day, deliver a late event, simulate a failed import and submit an event containing fake sensitive data. Demonstrate correct totals, visible freshness, safe rejection and clean logs. Prove preview traffic stays out of production and a failed analytics endpoint leaves the customer flow usable.

Include automated tests against real PostgreSQL, a browser-level walkthrough, independent verification of the reported numbers and a concise account of what passed, what remains untested, ongoing cost and how to disable or roll back collection. Report limitations honestly.

## Where this might eventually go

Use these as design considerations. Only implement the agreed release.

| When this becomes a real decision | Capability to consider |
|---|---|
| We have a growing content library | Rank page improvements by search opportunity, local capacity and eventual value. Add independent rank checks or sampled AI visibility when justified. |
| Households have had time to come back | Compare repeat bookings, retention and contribution margin by mature acquisition cohort. |
| Unfulfilled requests become material | Map unmet demand against provider availability and estimate the value of recruiting locally. |
| Voice volume or inference spend grows | Compare cost per confirmed outcome by model, prompt and workflow, with quality and escalation safeguards. |
| We have enough comparable traffic | Record experiment exposure and measure releases against business outcomes. Define minimum evidence and rollback rules before automating decisions. |
| We trust the metrics and routinely act on them | Have an agent flag anomalies, show supporting evidence, propose a fix in preview and measure the result. Keep consequential decisions under human control. |
| Reporting affects production | Use measured query latency, resource pressure and cost to decide when to isolate or change storage. |

For each future idea worth preserving, identify the smallest decision we need to make today and the observable trigger for revisiting it. **It's fine to conclude we need to do nothing yet.**

Begin with your recommendation and the questions you need me to answer.
