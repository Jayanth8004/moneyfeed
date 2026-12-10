# Moneyfeed — Milestone Roadmap

Statuses: **NOT STARTED**, **IN PROGRESS**, **BLOCKED**, **COMPLETE**. A milestone is COMPLETE only after its documented acceptance checks pass. The initial audit confirmed the GitHub repository was empty; the user then confirmed it as the intended Moneyfeed repository and authorized implementation. Milestone 0 is complete; Milestone 1 is in progress.

| Milestone | Status | Scope and exit evidence |
|---|---|---|
| 0. Repository audit + architecture | COMPLETE | Empty repository confirmed; architecture, data, ML, testing, and deployment proposals recorded. User approved proceeding by asking to build the project in the Moneyfeed repository. |
| 1. Application foundation + authentication + database | IN PROGRESS | Next.js/TypeScript app, Better Auth flows, PostgreSQL/Drizzle schema, SQL migration runner, safe unconfigured states, owner-scoped watchlist/portfolio collections, and account-scoped theme preferences are scaffolded. Automated tests cover auth, tenant isolation, API security, market/news persistence, tax-rule math, licensed-purpose gating, security-master validation, technical features, and risk calculations. Needs live PostgreSQL migration/verification and real email delivery before completion. |
| 2. Dynamic NSE universe | IN PROGRESS | Provider-neutral effective-date normalization, provenance capture, validation, ambiguity-safe resolver, and SQL storage for canonical securities and master history implemented. Integration tests use synthetic TEST-ONLY fixtures. No actual NSE records are loaded. Source selection and instrument-master usage rights are pending a provider/license decision. |
| 3. Market-data pipeline | IN PROGRESS | Provider-neutral daily-bar contract, verified-agreement purpose gate, OHLCV validation, and source/version/retrieval/adjustment provenance implemented. SQL migrations persist source rights, ingestion jobs, and provenance-linked bars with database checks. A writer resolves each bar to one effective-dated security identity and stores it idempotently; synthetic PGlite integration tests cover this path. No licensed provider adapter, scheduled ingestion, corporate-action processing, or freshness worker is configured; provider and contract approval remain required. |
| 4. News ingestion | IN PROGRESS | Provider-neutral contract, verified rights gate, metadata normalization, exact canonical URL story grouping with per-source attribution, source/job/story/article SQL tables, transactional writer, and retention cleanup implemented with synthetic tests. No approved news provider, live feed, scheduled cleanup worker, or production source health monitoring is configured. |
| 5. News/event intelligence | IN PROGRESS | Structured event categories, separate reported-fact/model-inference/analyst-explanation evidence labels, validated source URL and article-time linkage, event and evidence persistence, and confidence/provenance entity-link tables implemented. PGlite tests use synthetic fixtures. No real event extraction/classification model, securities resolver, event ranking, or evaluation is configured. |
| 6. Technical feature engineering | IN PROGRESS | Versioned daily-bar feature library calculates returns, moving averages, RSI, MACD, volatility, volume, drawdown, and 52-week distances from bars available before a declared cutoff. Missing history yields null metrics or an explicit unavailable result; synthetic tests check temporal cutoff and mixed-provenance rejection. Needs calendar completeness, corporate-action treatment, persistence, and licensed-data validation. |
| 7. ML directional prediction | NOT STARTED | Baselines, versioned training pipeline, suppressed low-evidence output, and no fabricated probabilities. |
| 8. Rigorous ML evaluation + news ablation | NOT STARTED | Walk-forward/holdout evaluation, leakage tests, calibration and costs, news vs. technical-only ablation report. |
| 9. Risk engine | IN PROGRESS | A versioned portfolio-risk library calculates annualized volatility, maximum drawdown, largest position, and concentration from aligned INR daily bars available by a cutoff. It requires every weighted holding and date, labels daily rebalancing and a 252-session annualization, and has synthetic tests for missing data and temporal leakage. Needs trading-calendar completeness, corporate-action validation, freshness gates, benchmark/currency policy, holdings integration, and licensed-data verification. |
| 10. Portfolio optimizer | NOT STARTED | Explicit constraints and inputs, finite/bounded weights, eligibility checks, no silent omissions, optimizer tests. |
| 11. Historical backtesting | NOT STARTED | Point-in-time universe, corporate actions, execution/cost assumptions, benchmark, leakage tests, reproducible reports. |
| 12. Tool-using AI assistant | NOT STARTED | Typed authorized tools, evidence citations/as-of times, per-user conversations, safe unavailable responses. |
| 13. Professional frontend integration | IN PROGRESS | Responsive Home, Watchlist, My Portfolio, Tax, and Settings screens with signed-out and empty states are present. Account theme selection is stored and applied. Markets, stock detail, assistant, and data-backed states remain to be integrated after their services are validated. |
| 14. Security, QA and deployment | NOT STARTED | Threat/security review, full acceptance suite, monitoring, backup/restore, deployment and rollback runbooks. |
| 15. Tax estimator + lawful tax planning | IN PROGRESS | Client-only listed-equity capital-gains base estimator uses effective-date rule versions and official sources. A daily GitHub workflow checks three official page fingerprints against a reviewed baseline after the repo is pushed; changed pages fail for review. Full tax computation, lawful relief eligibility, wider official-source coverage, and qualified review of rule updates remain open. |

## Ordering and dependencies

Milestones 1–3 establish identity, persistence, and trustworthy market facts. Milestones 4–5 establish rights-aware news evidence. Milestones 6–8 build and validate signals before presentation. Risk and optimization depend on validated prices/returns; backtesting depends on point-in-time data, universe, and costs. Assistant tools depend on stable, authorized APIs and versioned outputs. Frontend integration should consume real service states and should not mask missing capabilities with placeholder financial values.

## Milestone 0 acceptance checklist

- [x] Inspect the target directory and available project files.
- [x] Record observed repository baseline and limitations.
- [x] Propose architecture, data, ML, portfolio, assistant, testing, and deployment approaches.
- [x] Record KEEP / REFACTOR / REMOVE / MISSING and external blockers.
- [x] Confirm the intended Moneyfeed checkout and authorize implementation.
- [x] Record provider, deployment, and methodology choices still required for dependent milestones.

The user has approved proceeding into Milestone 1. Resolve each external provider, licensing, deployment, and methodology decision before implementing the milestone that depends on it. Public market-data and news terms reviewed on 2026-12-10 are summarized in `DATA_SOURCES.md`; no provider has yet been approved for Moneyfeed's multi-user display.
