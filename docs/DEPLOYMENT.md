# Moneyfeed deployment runbook

**State:** Preparation only. No production host, PostgreSQL instance, email sender, licensed data provider, backup service, or public URL has been configured or verified.

## Before a public release

1. Choose an HTTPS application host and managed PostgreSQL service. Create separate staging and production databases and credentials. Restrict database ingress and require encrypted connections. Confirm automated backups and perform a restore drill into an isolated database.
2. Set the variables named in `.env.example` in the host's private secret manager. Generate a unique `BETTER_AUTH_SECRET` for each environment. Set `BETTER_AUTH_URL` to the exact public HTTPS origin. Configure `AUTH_CLIENT_IP_HEADER` only for a header overwritten by the trusted reverse proxy; block direct access to the app server. Configure a verified sender and private Resend key so password recovery works.
3. Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run smoke:unconfigured` for the release commit. `.github/workflows/quality.yml` runs those checks on pushes and pull requests. The smoke check starts the built server without credentials and verifies safe unavailable states; inspect the CI run for each release commit.
4. Run `npm run deploy:check` in the release environment. It checks required configuration shape without printing values. A pass cannot prove database connectivity, proxy trust, mail delivery, TLS, backups, or provider rights.
5. Take a database backup and record its restore point. Run `npm run db:migrate` as a one-off deployment job with the production database URL. The runner serializes migrations with a PostgreSQL advisory lock and records applied SQL filenames. Review every pending migration before execution; the runner does not automatically roll back a failed or incompatible schema change.
6. Deploy the same tested commit. Verify sign-up, sign-in, sign-out, password reset email, user isolation between two test accounts, account-record export, and password-confirmed account deletion with a disposable test account against the live deployment. Confirm its session and private records are gone. Verify that public market search identifies clients only through the configured, proxy-overwritten IP header and returns a request-limit response after repeated requests. Check responses for private data leakage and inspect application logs for errors without copying secrets into tickets.
7. Configure daily maintenance: set the app's `MAINTENANCE_CRON_SECRET`, matching Actions secret, `MONEYFEED_URL`, and `MONEYFEED_DEPLOYED=true`. Trigger the workflow manually and confirm a successful protected call. It removes Moneyfeed public request counters older than 24 hours and, when present, expired licensed news metadata. Verify the daily official tax-source check and arrange qualified review of any changed source before publishing a new rule version.
8. Publish market, news, signal, optimization, or backtest features only after source agreements, provenance, freshness, model validation, and relevant product review are recorded. Unavailable states remain visible until then.

## Rollback and incident response

- Keep the previous tested application artifact or commit deployable. If a release fails without an incompatible schema change, restore the previous application version and verify auth and owner-scoped reads.
- If a migration changed data or schema incompatibly, stop writes, preserve logs, and restore the pre-migration backup into an isolated database first. Validate its contents and authentication tables before any production restore or cutover. Do not assume a reverse SQL migration can reconstruct deleted or transformed data.
- If a secret is exposed, rotate it in the provider and host, revoke affected tokens or sessions as appropriate, and redeploy. Do not paste secret values into logs or issue reports.
- If market/news freshness, licensing, or tax-rule review fails, suppress the affected output and display an unavailable state. Do not fill gaps with cached or synthetic values that exceed their authorized use.

## Unverified gates

The project cannot claim deployment readiness until a production host and database exist, the backup restore and email flow are exercised, the proxy trust boundary is checked, and approved source rights and product review cover the public financial features. CI passed once on GitHub, but must pass on the release commit too.
