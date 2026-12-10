# Moneyfeed — Data Sources and Governance

**Status:** No market or news provider is integrated or approved. Resend is scaffolded only for transactional password recovery and requires credentials plus a verified sender. No market or news data was fetched in Milestone 0 or used in the current UI.

## Source inventory

| Data domain | Current source/integration | Required source decision | Product rules |
|---|---|---|---|
| NSE instruments and listing status | None present | Authoritative exchange-compatible security master with rights to store/search/display | Effective dates, symbol changes, delistings, explicit instrument identity; never silently substitute. |
| Equity prices and volume | None present | Licensed provider covering required NSE history and live/delayed needs | Store provider and retrieval time, exchange timestamp, currency, adjustment basis, validation/freshness. |
| Corporate actions | None present | Provider covering splits, dividends, mergers, symbol changes and delistings | Preserve raw events and adjusted/unadjusted convention; test continuity. |
| Benchmarks and sectors | None present | Licensed source and stable constituent/classification history | Version constituents/classifications by effective date; avoid survivorship bias. |
| Indian/global news | None present | Rights-cleared feeds/APIs with display, storage, attribution, and summarization terms | Keep canonical link, publisher, timestamps, attribution, and only content permitted by contract. |
| Macroeconomic releases | None present | Official/statistical sources or licensed data vendor | Store release and revision timestamps separately; use the version available at the historical cutoff. |
| FX, commodities, gold, oil | None present | Licensed source for chosen instruments, units, timestamps, and history | Explicit units, quote convention, currency, timezone, and staleness. |
| Weather/geopolitical/event context | None present | Approved source set only if product use and rights are clear | Evidence-linked claims; uncertainty and publication time are visible. |

## Provider approval checklist

Before connecting any provider, document coverage (symbols, fields, history, delisted securities, corporate actions), latency and service levels, exchange/vendor licensing, display and redistribution rights, storage/retention, derivative-feature and ML use, attribution, rate limits, API stability, security review, data residency, cost, and exit/export terms. Never enter credentials in source control or client bundles. Keep names-only placeholders in `.env.example` after a provider is chosen.

## Provider review (2026-12-10)

No provider is approved yet. Public vendor APIs marketed for individual charting or analysis do not automatically grant Moneyfeed the right to display data to multiple users.

The current user preference is a ₹0 market-data budget for the first launch, superseding the earlier higher-budget selection. No provider, contract, or payment is approved or configured. Free access to view data is not permission to store, train on, or display it to Moneyfeed users.

- [NSE website terms](https://betanseapi.nseindia.com/static/nse-terms-of-use) prohibit systematic collection and copying, storing, or distributing site data without prior written permission. [NSE Data Sharing & Usage Policy](https://betanseapi.nseindia.com/static/market-data/nse-data-policy) requires an agreement for market-data use and permits redistribution only as agreed. It covers delayed, EOD, historical, and identifier data.
- [Upstox API usage policy](https://upstox.com/developer/api-documentation/api-usage-policy/) explicitly disallows showing its market data to users of another website, including free platforms. A personal broker API cannot be Moneyfeed's shared feed.
- [Indian API](https://indianapi.in/indian-stock-market) advertises a free tier and its [general terms](https://indianapi.in/legal/terms) permit commercial integration, but those terms put legal compliance on the user and do not document exchange redistribution, storage, or model-training rights. Treat it as a candidate only after written confirmation of the upstream source and rights; do not assume the API's terms override NSE's rights.
- [SEBI's research/analysis data policy](https://www.sebi.gov.in/sebi_data/attachdocs/dec-2024/1734693561713.pdf) excludes data shared with vendors for commercial purposes. Its free researcher access does not grant a public product redistribution license. Investor-education sharing of price data under [SEBI's 2026 amendment](https://www.sebi.gov.in/sebi_data/attachdocs/may-2026/1778242522289.pdf) has a 30-day lag and requires a legal agreement.

With the ₹0 constraint, keep prices, market rankings, model signals, and backtests unavailable until written rights are confirmed. Launch useful rights-cleared features such as user-entered tax calculations and private portfolio records without invented valuations while exploring an authorized no-cost data partnership. This is a product-scope constraint, not a coding workaround.

- [NSE Data & Analytics market-data products](https://www.nseindia.com/static/market-data/real-time-data-subscription) offers real-time feeds, stock-wise products, snapshot feeds, and 15-minute delayed feeds. NSE identifies authorized vendors and says snapshot/delayed display commercials are per display medium (website and app are separate). Obtain written terms and a quote for Moneyfeed’s intended audience, data fields, history, and display media before integration.
- [NSE Data Sharing & Usage Policy](https://betanseapi.nseindia.com/static/market-data/nse-data-policy) treats prices, identifiers, volumes, delayed/EOD/historical data and corporate data as Market Data; it says the relevant agreement must define intended use and handling, and redistribution is restricted except as agreed. The [NSE EOD/historical subscription page](https://betanseapi.nseindia.com/static/market-data/eod-historical-data-subscription) directs subscribers to request a subscription. Do not automate downloads from the public website or display a security master in Moneyfeed until the applicable terms are confirmed in writing.
- NSE's [domestic tariff effective 1 April 2026](https://nsearchives.nseindia.com/web/mediaattachment/2026-04/Download_Pricing_file_-_Domestic_clients_20260424122229.pdf) lists Capital Market EOD at ₹1,00,000 per annum, Master Data at ₹2,15,000 per annum, and 15-minute delayed Capital Market Level 1 at ₹1,40,000 per annum per site. Prices exclude taxes; the applicable display media, sites, historical depth, user counts, redistribution terms, and contract scope still need a written quote/confirmation. These official rates may be too costly for an early product, so confirm the budget before any subscription.
- NSE publishes [securities available for trading](https://betanseapi.nseindia.com/static/market-data/securities-available-for-trading), but public availability alone does not establish a right to bulk ingest, store, or redistribute the instrument data in a commercial multi-user product. Obtain the permitted method and terms from NSE Data or an authorized vendor.
- [Global Datafeeds API terms](https://globaldatafeeds.in/apis/) describe API use as charting/analysis for a single subscriber and prohibit certain simulation use. That published individual plan is not sufficient for a multi-user consumer site; request a separate written redistribution/display agreement and exchange approvals.
- [TrueData API terms](https://www.truedata.in/products/marketdataapi) limit the subscriber plan to personal/proprietary single-subscriber use and say redistribution or commercial display requires separate approvals. Request the specific Moneyfeed license and exchange documentation.
- [NewsAPI terms](https://newsapi.org/terms) restrict reproducing or republishing copyrighted material; its free Developer plan is development/testing only. Do not use that plan in staging or production or display source content without the required rights.
- [LSEG News Services](https://developers.lseg.com/en/product/news) says standard news-feed licenses do not permit distribution/redistribution, including client-derived content, unless separately licensed. Any user-facing Moneyfeed news experience requires a license expressly allowing that use.

These are vendor-published terms, not legal advice. The exact contract and exchange permissions govern. The lowest-risk implementation path is to get a written quote for delayed or end-of-day website/app display and historical backfill, then encode the agreed freshness and retention limits. If real-time public display is a requirement, secure that agreement first; do not assume an individual API subscription covers it.

## Ingestion and lineage requirements

Every observation should carry a provider/source ID, provider instrument ID, canonical instrument ID, source event time, publication time where relevant, retrieval time, timezone, currency/unit, adjustment convention, ingestion run/version, validation status, and raw payload reference subject to provider rights. Keep raw and normalized layers distinct. Make ingestion idempotent, replayable, monitored, and explicit about corrections.

Validate schema and types, timestamp order, exchange calendar, duplicates, gaps, stale values, currency/units, corporate-action consistency, outliers, and provider response completeness. Quarantine suspicious observations for review. Do not forward-fill prices into a live UI without a clearly disclosed rule. Expose an as-of timestamp and unavailable/stale state.

The provider-neutral implementation is in `src/market/market-data.ts`: an adapter contract for daily bars, a fail-closed agreement check for user display, historical research, and model training, plus OHLCV/currency/date/duplicate validation. It retains the agreement ID, provider, source version, retrieval time, and adjustment basis on normalized bars. Migration `0002_market_data_persistence.sql` adds source-rights metadata, ingestion jobs, canonical securities and effective-dated identities, and provenance-linked daily bars with database constraints. Corrected observations can link to the observation they supersede. `src/market/persist-daily-bars.ts` resolves each bar to exactly one active identity for its trading date and records the ingest job and bar atomically. PGlite tests use synthetic TEST-ONLY fixtures. No provider integration has fetched exchange data. Calendar completeness, stale-bar policy, corporate actions, retention deletion, and provider contract tests remain open.

`src/market/search-stored-securities.ts` reads the stored master only from an agreement verified for NSE `security_master` user display and redistribution on the current India date. It accepts active effective-dated identities retrieved no later than the request and no more than seven days earlier. Search prefers exact symbol/ISIN, then company-name matches; it returns no more than 20 matches, provider and retrieval time, and a provider-record coverage label. Conflicting identities for the same canonical security return unavailable rather than a guessed match. The public search API and Markets page use this gate. No agreement or real master records are configured, so live searches currently show unavailable. The seven-day freshness limit is a provisional product policy requiring provider cadence and exchange-calendar review before publication.

## Historical and point-in-time policy

For research and backtests, retain what was knowable at each decision time: historical universe membership, publication and ingestion availability of news, macro release vintages/revisions, corporate actions, and instrument status. Document survivorship, delisted-name, missing-bar, and execution policies. Provider history that lacks point-in-time revisions must be labeled as a limitation, not treated as leakage-free truth.

## News ingestion foundation

`src/news/news-ingestion.ts` requires a verified source agreement that permits metadata storage and headline display, checks provider identity, validates publisher attribution and publication/ingestion times, and deduplicates canonical URLs within a batch. `drizzle/0004_news_ingestion.sql` stores rights metadata, jobs, a canonical story key, and per-source article metadata; `src/news/persist-news.ts` records accepted articles transactionally. Observations from different sources with the same canonical URL share a story key while retaining both source records. `src/news/retention.ts` deletes expired article metadata according to each source's configured retention days and removes dependent events and orphaned story keys; ingestion runs cleanup first. A protected endpoint and daily GitHub Actions job are scaffolded to run cleanup during feed pauses, pending production URL and secret configuration. Different URLs for the same syndicated story are not yet resolved. The product does not store full article bodies or publish headlines yet. Synthetic TEST-ONLY fixtures verify this path. A real licensed provider and source-health monitoring are still required.

## User-provided portfolio data

Purchase-lot CSV import uses a fixed five-column Moneyfeed template and an explicit row preview before confirmation. It accepts up to 100 rows or 100 KB, validates the same ISIN/date/quantity/INR cost rules as manual entry, rejects identical rows or lots already recorded, and saves an entire batch atomically after owner authentication. It does not map arbitrary broker formats, import sales, verify contract notes, or reconcile corporate actions. Keep imported holdings private to the owner, encrypt sensitive stored values where appropriate, restrict logs, support deletion, and never use private portfolio data to train shared models without explicit, informed authorization.

Manual purchase lots use user-entered ISIN, issuer label, acquisition date, positive integer share count, and non-negative unit cost. ISIN checksum validation confirms syntax only; it does not verify the issuer or NSE listing. A composite portfolio-owner foreign key and owner-scoped API queries prevent one account from attaching or reading another account's lots. Users can record sales against a specific lot with sale date, quantity, unit price, and transfer expenses. A transaction locks the lot while checking recorded unsold quantity, preventing overselling through the application; the sale-to-lot foreign key also prevents deleting a purchase lot while sales depend on it. The UI computes arithmetic realized gain/loss from user-entered values and labels remaining recorded shares. Corporate actions, dividends, acquisition fees, broker balance, current prices, portfolio value, and final tax liability are not verified or reconciled.

## Unavailability behavior

- Unknown/ambiguous instrument: ask the user to select the intended listed security.
- Provider outage: “Data temporarily unavailable.”
- No source/coverage: “Not available.”
- Insufficient history: “Insufficient historical data.”
- No evidence for a model conclusion: “No reliable signal.”

Never replace missing values with invented quotes, generated headlines, assumed benchmark values, or another security's data.
