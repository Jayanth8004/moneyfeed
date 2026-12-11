# Moneyfeed

**Global market intelligence and portfolio decision support for Indian investors.**

Moneyfeed is being built in milestones around real, traceable data. The first-launch market-data budget is ₹0. Until a provider grants written rights for public, multi-user use, the interface clearly reports unavailable data and does not display sample prices, headlines, model probabilities, returns, or portfolio values.

## Current foundation

- Next.js App Router with TypeScript.
- Consumer-style responsive market overview with explicit unavailable states.
- A Markets search path that checks the stored NSE security master only when a verified agreement permits display; no actual instrument feed is loaded yet.
- Public market search and stock detail have database-backed request limits keyed by a one-way digest of the trusted client address. Production views stay unavailable if that address cannot be trusted.
- Better Auth email/password flow with PostgreSQL, Drizzle, database-backed rate limits, and session management.
- Password recovery flow wired to a server-side Resend email adapter.
- Private watchlist and portfolio collections. Watchlists accept user-entered ISIN references and issuer labels, clearly marked as unverified until an approved NSE security master is connected. Users can record purchase lots and sales against those lots with their own dates, quantities, and prices. The API and database enforce ownership and prevent sales beyond recorded unsold shares. My Portfolio shows the concentration of remaining recorded purchase cost by ISIN, after sales; this is not current market weight or a volatility risk score. These records do not claim broker-verified holdings or market value.
- Account-scoped light, dark, and system appearance preference, saved in PostgreSQL and available in Settings.
- An authenticated Settings download of the user's recorded watchlists, lots, sales, and appearance preference in JSON. The export excludes auth secrets and other users' records.
- Password-confirmed account deletion in Settings removes the account, its sessions, watchlists, portfolio records, and preference through Better Auth and database cascades. Users can export their records first.
- A client and server listed-equity capital-gains estimator with transfer-date rule labels, pre-February 2018 grandfathering, surcharge & 4% cess breakdown, live official-source rule verification (`/api/tax/rules`), and an interactive Lawful Tax-Saving Simulator (covering >12-month holding, ₹1.25L annual exemption, Section 108/111 loss harvesting, and Section 86/54F residential reinvestment).
- Live NSE stock tracking, technical indicators (`RSI`, `SMA`, `MACD`, volatility), `/optimizer` (portfolio risk, deterministic 1% grid optimization, and out-of-sample next-close backtest replay), and `/assistant` (tool-using AI assistant with Gemini/OpenAI support), all gated behind explicit provider/API configuration so unconfigured deployments remain fail-closed.
- A one-sale handoff from recorded portfolio sales into that estimator. It copies exact user-entered dates and amounts into the same browser tab; STT and other yearly gains still require confirmation.
- Account-wide recorded-sale totals on the tax page, across Moneyfeed portfolios only; these are not tax due.
- Checked-in SQL migrations with a transactional migration runner.
- A versioned, point-in-time technical feature library for validated daily bars; no signals are published from it yet.
- A strict portfolio-risk calculation library that abstains when holding histories do not align; it is not yet connected to user holdings or live data.
- Names-only environment template; secrets stay server-side.
- Architecture and data-governance proposals in `docs/`.

Authentication and account collections require a PostgreSQL database and a private Better Auth secret. Password recovery also requires a Resend API key and verified sender address. Live market search and verified instrument identity remain unavailable until a permitted master feed is loaded. Current market values, prices, news, signals, portfolio calculations, and assistant responses remain unavailable until their provider and methodology milestones are implemented and validated.

## Setup

1. Install Node.js 20.9 or newer.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `BETTER_AUTH_SECRET` (at least 32 high-entropy characters), and `BETTER_AUTH_URL`.
3. Install packages with `npm install`.
4. Apply the checked-in database migrations with `npm run db:migrate`.
5. Start the app with `npm run dev` and open `http://localhost:3000`.
6. Run the local checks with `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`. After building, run `npm run smoke:unconfigured` to check that the production server starts without credentials and shows safe unavailable states.

For a production candidate, run `npm run deploy:check` after setting the private environment variables, then follow [the deployment runbook](docs/DEPLOYMENT.md). The preflight checks configuration shape; it cannot validate live services or source rights.

For production, configure `AUTH_CLIENT_IP_HEADER` to a client-IP header that your trusted reverse proxy replaces, restrict direct access to the app server, and optionally list trusted proxy addresses in `AUTH_TRUSTED_PROXIES`. Authentication stays unavailable in production until this is configured. Do not commit `.env` or provider credentials.

For daily maintenance, configure `MAINTENANCE_CRON_SECRET` (at least 32 random characters) in the app and the matching GitHub Actions repository secret, plus the `MONEYFEED_URL` Actions secret containing the production HTTPS origin. Set the repository variable `MONEYFEED_DEPLOYED=true` after deployment; the scheduled workflow then calls the protected endpoint daily and fails visibly if a secret or the app is unavailable. The job removes Moneyfeed public request counters older than 24 hours and expired news metadata. It leaves Better Auth counters untouched. No news is stored until a licensed source is configured.
