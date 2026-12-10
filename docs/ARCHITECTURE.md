# Moneyfeed — Repository Audit and Proposed Architecture

**Audit date:** 2026-12-10

**Scope:** Initial Milestone 0 audit and current Milestone 1 foundation. This document distinguishes observed repository facts from proposed design.

## Executive summary

The GitHub repository was empty when cloned for this project. The initial Milestone 0 audit therefore found no source, technology stack, authentication, database, APIs, integrations, or tests to preserve. With the user's approval, a Next.js foundation has since been added in this repository. This document records both the initial audit and the current implementation; proposed future systems remain clearly identified as proposals.

No pre-existing code was changed or removed during the audit. No market or news data was fetched, generated, or represented as real. The app framework and initial auth/database approach are now scaffolded; hosting and data providers remain undecided.

## Current-state audit

| Area | Finding |
|---|---|
| Initial GitHub contents | Empty repository when cloned; no source, README, dependency manifest, or project docs. |
| Current Git | Cloned from `Jayanth8004/moneyfeed`; no commit history was present when cloned. |
| Current stack / dependencies | Next.js App Router, TypeScript, React, Better Auth, Drizzle ORM, and postgres.js, pinned in `package.json` and `package-lock.json`. |
| Authentication | Better Auth email/password signup/sign-in, session settings, sign-out, password recovery, and database-backed rate limits are scaffolded. Runtime requires PostgreSQL and a Better Auth secret; recovery email also requires Resend configuration. Signup, separate sessions, invalid-password handling, and password reset are integration-tested against PGlite; live PostgreSQL and real email delivery are not yet verified. |
| Database | PostgreSQL schema for Better Auth, rate limits, watchlist containers, and portfolio containers; checked-in SQL migrations, Drizzle connection, and transactional migration runner are present. No live database is configured; migrations and tenant isolation are exercised against PGlite. |
| APIs / services | Better Auth plus authenticated, same-origin-checked GET/POST APIs for watchlist and portfolio containers. Queries are scoped to the session owner; live PostgreSQL is not yet configured. No market/news provider is connected. |
| Market data | No NSE records, price history, corporate actions, benchmark, or provider integration. A provider-neutral effective-date normalizer and ambiguity-safe search resolver are implemented, tested only with synthetic test fixtures. UI explicitly reports unavailable data. |
| News | Provider-neutral metadata ingestion with rights gate, source/job/story/article SQL storage, transactional writer, and synthetic tests. Structured event/evidence and entity-link tables plus validated sourced-event writer are implemented with synthetic tests. No licensed live provider, event extraction model, or production entity resolver. |
| ML / quant | No feature pipeline, model, evaluator, risk calculations, optimizer, or backtest. |
| UI / product | Responsive evidence-first overview, auth screens, signed-in collection pages, and client-only tax estimator. Watchlists/portfolios show no-security/no-holdings states; the tax page clearly limits its base estimate and links official rules plus general capital-loss guidance. Markets, assistant, stock detail, specific tax-relief eligibility, and tax-rule monitoring remain incomplete. |
| Market-data foundation | Provider-neutral daily-bar adapter contract, licensed-purpose gate, historical coverage check, OHLCV validation, and source/agreement/version/retrieval/adjustment provenance. PostgreSQL migrations store source rights, ingestion jobs, canonical securities/history, and daily bars; a transactional writer resolves bars to effective-dated identities. PGlite tests cover persistence constraints and the writer using synthetic fixtures. No live provider call. |
| Tests / CI / deployment | Eighteen local Node tests cover auth, tenant isolation, collection API authorization/CSRF, synthetic-fixture security-master validation/search, and listed-equity tax calculation boundaries. CI, container, and deployment manifests are not present. |
| Environment variable names | `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `RESEND_API_KEY`, and `AUTH_EMAIL_FROM` in `.env.example`. No credential values were inspected. |
| Existing behavior / unfinished functionality | Market search, watchlist entries, portfolio holdings and calculations, market/news feeds, signals, assistant, deployment, and live PostgreSQL/email verification remain unfinished. |
| Current checks (2026-12-10) | `npm run typecheck`, `npm run lint`, `npm test` (37 unit/integration tests), and `npm run build` pass. `npm audit --omit=dev` reports zero vulnerabilities. No live PostgreSQL or provider acceptance tests can run without configuration. |

## Proposed target architecture (not implemented)

Start with a modular web application and a separately deployable background worker when ingestion volume warrants it. Keep provider adapters, domain logic, and user-facing APIs behind explicit interfaces so providers can be replaced without changing portfolio or signal semantics.

```text
Browser
  └─ Web app / BFF ── authentication + authorization
       ├─ Product APIs: search, watchlists, portfolios, analysis, assistant
       ├─ Domain services: market, news/events, features/signals, risk, optimizer, backtest
       └─ PostgreSQL (+ time-series partitioning initially)

Scheduled jobs / queue → provider adapters → validation & normalization → append-only raw store
                                                   └→ canonical market/news/event tables
                                                       └→ point-in-time features & evaluations

Assistant orchestrator → typed, authorized, read-only analysis tools → evidence-linked answers
```

### Application and security boundaries

- Use the framework and managed authentication service selected at Milestone 1; preserve an existing auth system if one appears in a later supplied checkout. Do not invent password storage.
- Authenticate every private request; authorize each portfolio, watchlist, preference, and conversation against its owner on the server. Enforce tenant ownership in data-access boundaries, and consider database row-level policies as defense in depth.
- Validate request schemas, apply per-user and per-IP rate limits, and return stable public error messages with correlation IDs. Keep stack traces, paths, provider responses, and secrets in protected server logs only.
- Keep provider credentials and model keys server-side. Commit only a `.env.example` containing variable names and safe descriptions, never values.
- In production, set the exact client-IP header overwritten by the trusted reverse proxy, configure trusted proxy addresses where appropriate, and block direct app-server access. Moneyfeed deliberately leaves authentication unavailable when this production rate-limit trust setting is absent.
- Use auditable migration files, least-privilege service credentials, secret rotation, backups, and deletion/export procedures appropriate to personal financial data.

### Proposed database architecture

Use PostgreSQL as the transactional system of record. Auth tables (`user`, `session`, `account`, `verification`), database rate limits, and owner-scoped watchlist/portfolio containers are implemented. Add preferences, collection entries linked to canonical instruments, holdings/transactions, and effective-dated market/news entities in later migrations. Begin with ordinary tables and time partitioning for high-volume time-series data; add a dedicated time-series extension or analytical warehouse only when measured load justifies the operational cost.

Core entities: users/auth identities (owned by the auth system), user preferences, watchlists and entries, portfolios and holdings, transactions, instrument/security master with effective dates, exchanges and benchmarks, provider/source registry, ingestion runs, raw provider payload references, normalized OHLCV bars, corporate actions, news articles and source links, canonical events, entity/event links with confidence and provenance, feature snapshots, model/version/evaluation records, signal outputs, risk snapshots, optimizer runs and allocations, backtest runs and trades/returns, assistant conversations/messages, and audit events.

Persist source, retrieval time, event/effective time, currency, units, adjustment basis, provider instrument identifier, validation status, and version identifiers. Use immutable or append-only records for provider observations and model/backtest outputs; use explicit corrections and supersession rather than silent overwrites. Store monetary values with decimal-safe types and document all return conventions.

### Proposed market-data architecture

Define a versioned instrument master for eligible NSE equities with symbol changes, listing/delisting dates, ISIN where licensed/available, exchange identifiers, and effective-dated status. Resolve user input to a canonical instrument; never silently substitute a different security.

Provider adapters should be selected only after licensing, redistribution, coverage, adjustment, latency, and rate-limit review. Ingest quotes and OHLCV separately from corporate actions and benchmark data. Validate timestamps/time zones, trading calendars, duplicate bars, gaps, units, stale observations, and split/dividend adjustment consistency. Preserve provenance and raw payload references; mark stale or missing data explicitly. Display market session state and “Last updated” based on verified exchange calendar and provider timestamps, not a guessed clock.

Use scheduled incremental ingestion with retries, idempotency keys, backfill controls, monitoring, and a dead-letter path. The UI should distinguish “Not available,” “Insufficient historical data,” and “Data temporarily unavailable.”

### Proposed news and event architecture

Maintain an approved source registry with rights, attribution, access method, languages, coverage, retention limits, and source health. Ingest only sources whose terms permit the intended use; store canonical URLs, publication/update times, publisher, language, and permitted content or a limited excerpt/hash where full-text storage is not licensed.

Deduplicate syndicated copies, normalize timestamps, classify macro/India/sector/company/geopolitical/commodity/FX themes, and link entities to canonical instruments with recorded evidence and confidence. Separate raw articles from canonical events; retain source-to-event links and corrections. Rank a small feed using transparent recency, source reliability, relevance, and impact criteria. LLMs may summarize retrieved evidence but may not create articles, events, links, or market facts; every claim should link to its supporting source and time.

### Proposed ML and signal architecture

Treat a signal as a versioned, evaluated research output, not a forecast promise. Build reproducible, point-in-time datasets; use exchange-session labels and only information available by the decision cutoff. Use chronological walk-forward splits, purge/embargo where label overlap requires it, and a final untouched holdout. Fit scalers, feature selection, and calibration only inside training folds.

Start with simple baselines and a technical-only model. Add news/event features only after entity-linking and timestamp quality are measured. Compare against no-skill and market/sector-aware baselines; report coverage, calibration, class balance, turnover, costs, and uncertainty. Do not show probabilities until out-of-sample calibration and minimum sample criteria are met. Suppress output as “No reliable signal” when data, model, or evidence thresholds fail. Record model, feature, data, and evaluation versions for each signal.

### Proposed portfolio, risk, and backtest architecture

Risk calculations should use explicit return definitions, currency, frequency, observation window, benchmark, missing-data policy, and annualization assumptions. Report volatility, drawdown, concentration, and other measures with observation counts and limitations; distinguish historical estimates from future risk.

The optimizer should be deterministic for a fixed input and version, with explicit eligible universe, budget, constraints, risk profile mapping, expected-return source, covariance estimator, costs, and rounding/cash treatment. Validate finite nonnegative weights, sum-to-one (or explicitly modeled cash), eligibility, and no silent removals. If an input is invalid or evidence is insufficient, return a safe, explainable failure rather than invented weights. Keep any LLM outside the numerical optimization path.

Backtests must use point-in-time universes and data, corporate actions, realistic execution timing, transaction costs, slippage assumptions, delisted securities where available, and a declared benchmark. Avoid look-ahead and survivorship bias. Label simulated results as historical simulations, disclose assumptions, and never claim they predict future returns.

### Proposed assistant architecture

Use a server-side orchestrator with a small typed tool set for authorized market lookups, portfolio/risk summaries, news/event retrieval, methodology, and persisted backtest/signal results. Enforce user ownership and tool input limits in every call. The assistant may explain retrieved, versioned results and cite their source and as-of time; it must not calculate or invent authoritative prices, probabilities, weights, or returns in prose. Ask for clarification when a requested security or time range is ambiguous and return unavailable states when tools lack evidence. Persist conversations per user with retention controls.

### Testing, observability, and release strategy

Create unit tests for provider normalization, exchange calendars, corporate actions, entity resolution, feature cutoffs, metric calculations, constraints, and error handling. Add integration tests for database migrations, ownership isolation, API validation, and provider contract fixtures. Add temporal-leakage tests, walk-forward/evaluation tests, optimizer property tests (finite values, bounds, sums, eligibility, no silent omissions), and deterministic backtest fixtures. Use synthetic fixtures only in tests and mark them unmistakably; never ship them as product data.

Add CI for formatting, static analysis, dependency/security checks, migrations, and tests. Start with a managed app host, managed PostgreSQL, and scheduled worker deployment in a region selected for latency, data policy, and availability. Separate development/staging/production credentials, use encrypted transport and storage, backups with restore drills, health checks, structured logs, metrics/alerts for provider freshness and job failures, and a documented rollback path. Exact vendor choices are blocked pending requirements and credentials.

## Keep / Refactor / Remove / Missing

**KEEP:** The current Moneyfeed foundation, safe unavailable states, and checked-in migrations. No pre-existing code was identified in the initial empty checkout; this work made no deletions.

**REFACTOR:** None in the initial empty checkout. Apply the proposed boundaries as the implementation grows.

**REMOVE:** Nothing. No code was present to remove.

**MISSING:** Dynamic NSE universe and collection entries, licensed market-data pipeline, news/event pipeline, feature and ML evaluation stack, risk engine, portfolio optimizer, unbiased backtesting, tool-using assistant, Markets and stock-detail pages, full tax computation/planning/source monitoring, CI, operations, and deployment configuration. PostgreSQL and email-provider runtime configuration also remain outstanding.

## Blockers and decisions before implementation

1. **Market-data rights/provider:** Select a provider with NSE coverage, history, corporate actions, latency, commercial display/redistribution rights, retention rights, rate limits, and budget suitable for the product. Credentials must be provisioned privately later.
2. **News rights/provider:** Select sources with permitted ingestion, storage, summarization, attribution, and user-facing display; define language and retention needs.
3. **Product scope:** Confirm target users, expected scale, supported order/portfolio import formats, portfolio privacy and retention, and whether data is delayed or real-time.
4. **Technology/deployment:** Choose PostgreSQL host, job queue/worker, cloud/region, observability, and budget.
5. **Quant methodology:** Approve signal horizon/label, investment universe, benchmark, minimum sample and calibration thresholds, trading-cost model, risk profile constraints, and backtest execution assumptions before showing output.
6. **Regulatory/product review:** Obtain qualified review of applicable Indian financial-product, research/advertising, privacy, and data-redistribution obligations before public launch; applicability depends on the final product and claims.

## Audit limitations

The initial review covered the empty Moneyfeed checkout. Findings above were updated after the user authorized implementation; later changes should be reflected in the current-state sections.
