# Moneyfeed — ML and Quantitative Methodology

**Status:** Proposed research protocol, not an implemented or validated model. There are no market data, labels, model artifacts, metrics, probabilities, or backtest results in the audited directory.

## Intended output

If later validated, a directional signal describes a defined horizon and evidence cutoff. It is not a guarantee or individualized recommendation. The system must abstain with “No reliable signal” when coverage, sample size, calibration, freshness, or model-health gates fail. Never display a numerical probability before it is measured on appropriate out-of-sample data and calibrated.

## Dataset and target definition (decision required)

Before training, specify the eligible NSE universe and historical membership, decision timestamp, next-session or other horizon, label construction, treatment of overnight gaps and corporate actions, benchmark/sector context, and minimum usable observations. Labels must be based only on outcomes after the decision time. Exclude or explicitly model suspended, delisted, and newly listed instruments; do not backfill today's universe into past periods.

## Point-in-time feature rules

- Price and technical features use only bars available by the signal cutoff and a declared adjusted/unadjusted series.
- News features use publication/availability times and entity links available by that cutoff. Later corrections and articles cannot leak backward.
- Macro features use release timestamps and historical vintages; revised values cannot replace what was known at the time.
- Fit imputation, scaling, selection, dimensionality reduction, and calibration only within each training fold.
- Keep a lineage record for source data, transformations, feature code/version, and cutoff.

The current `daily-v1` library in `src/quant/technical-features.ts` computes selected price and volume indicators from validated daily bars. It excludes same-day bars and bars retrieved after the cutoff, rejects mixed adjustment bases, and returns null for indicators lacking their required observations. The library is not connected to live provider data, a trading calendar, a model, or the user interface. Backfilled bars retrieved today cannot be treated as available at an earlier historical cutoff. Corporate-action and source-correction policies must be validated before these features can support a published signal or backtest.

## Evaluation protocol

Use chronological walk-forward evaluation, with a final untouched holdout. Apply purge/embargo where overlapping forward labels could contaminate folds. Establish naive, class-prior, and relevant market/sector-aware baselines before comparing models. Tune only within training/validation periods. Report sample sizes, date coverage, class balance, missingness, coverage/abstention, precision/recall by class, balanced accuracy, rank/decision metrics as appropriate, calibration, turnover, and cost-sensitive results. Include confidence intervals or uncertainty estimates and performance by regime/sector where sample sizes allow.

Compare technical-only and technical-plus-news models using identical point-in-time folds and universe. The news ablation must quantify whether news adds robust out-of-sample value after costs and coverage differences; otherwise omit news from signal claims. Avoid selecting a model from repeated peeks at the holdout.

## Probability and signal gates

Define calibration method and acceptance thresholds before evaluation. Track reliability diagrams/calibration error and Brier or log loss alongside discrimination. A signal is unavailable if input freshness, minimum evidence, calibration, drift, or operational health gates fail. Thresholds are research decisions requiring review, not values to invent for UI completion. Log model version, training window, data cutoff, calibration version, and reason for abstention.

## Risk and portfolio calculations

Risk measures must state sampling interval, observation window, benchmark, currency, annualization, missing-data treatment, and whether returns include dividends/corporate actions. Optimizer expected returns, covariance estimation, constraints, and risk-profile mapping must be explicit and independently tested. Use deterministic numerical code; an LLM may explain a result but may not supply weights or figures.

The current `daily-price-risk-v2` library in `src/quant/portfolio-risk.ts` assumes fixed weights rebalanced daily. It needs identical dated INR bar windows for every holding and bars retrieved before the cutoff; otherwise it returns unavailable. Volatility is the sample standard deviation of daily portfolio returns multiplied by √252. Downside deviation uses a zero daily target, the square root of mean squared negative daily returns, and √252. Maximum drawdown is measured from the cumulative daily rebalanced wealth path in the observed window. Concentration uses the largest weight and sum of squared weights; sector exposures appear only if every holding has a supplied sector. Sharpe appears only if a finite annual risk-free rate is provided, converted to a daily equivalent; it is null when portfolio volatility is zero. Beta and correlation appear only for an optional benchmark with the same dated INR window and adjustment basis; they are null if variance is zero. Missing or invalid benchmark history makes the requested benchmark calculation unavailable. The adjustment basis is reported, so split-adjusted input is price-return risk and total-return input can include distributions only if the provider's adjustment method is validated. This library is not wired to user portfolios or a live data source. It does not assert calendar completeness, benchmark source rights, FX conversion, corporate-action correctness, or an investment recommendation.

`mean-variance-grid-v1` in `src/quant/portfolio-optimizer.ts` is a dormant deterministic optimizer. It requires a verified agreement for user display and historical research, 60–252 aligned pre-cutoff INR total-return daily bars per selected NSE security, a sector for every candidate, and a declared minimum median reported daily share volume. It refuses missing or mixed records and infeasible stock/sector caps. All selected securities appear in the result, including zero-weight ones. The current engine accepts 2–8 user-selected candidates and cannot silently prune a broad universe to satisfy `maxHoldings`.

For each candidate, the annualized arithmetic sample mean of daily returns is shrunk 75% toward the cross-sectional sample mean; this is a deliberately conservative but unvalidated expected-return estimator. The sample covariance matrix uses the same aligned window. On a 1% weight grid, deterministic pairwise coordinate moves seek to maximize `expected annual return − λ × (annualized variance + 0.5 × annualized downside semivariance)`. Here λ is 20, 10, or 5 for conservative, moderate, or aggressive preference, divided by the 1, 3, or 5-year horizon. The result is a local grid optimum, not a certificate of global optimality or a return forecast validated for investment use. Historical means, covariance stability, liquidity thresholds, profile mapping, horizon effects, costs, taxes, corporate-action quality, and out-of-sample portfolio performance all need empirical validation before a consumer recommendation can be published. No user-facing allocation is enabled without licensed actual data and that validation.

## Backtesting requirements

Simulate decisions at a declared time and execute no earlier than realistically possible thereafter. Use point-in-time listings, delisted securities where available, corporate actions, realistic costs/slippage, liquidity and position constraints, and a declared benchmark. Separate research selection from final reporting. Record assumptions and data gaps on every report. Historical performance is a simulation and is not a promise of future performance.

`next-close-replay-v1` in `src/quant/portfolio-backtest.ts` is a dormant allocation-decision replay core. It requires a verified agreement for historical research and user display, aligned INR total-return close histories, an explicit sourced trading calendar, and a report as-of time. Each decision must list every selected security, sum to one with long-only weights, identify a strategy version, and declare its latest evidence-availability time no later than the decision. Decisions execute at the following India trading session's close; at least two later valuation sessions are required. The replay marks the existing portfolio to market before a later rebalance, then deducts declared commission and slippage basis points from gross traded notional. It reports initial/final value, total return, 252-session CAGR, drawdown, volatility, turnover, costs and slippage. Sharpe requires an explicit annual risk-free rate. Benchmark total return is null unless aligned licensed benchmark history is supplied; that comparison excludes benchmark trading costs.

This replay cannot itself prove that an upstream model, event study, or optimizer generated a decision without future information: its evidence timestamp and strategy version must be verified against actual point-in-time feature/model lineage. The current market-data store does not yet provide authoritative exchange-calendar coverage, delisted-universe history, validated total-return corporate actions, realistic execution/liquidity models, or licensed benchmark history. No public performance chart or claim is enabled. Walk-forward strategy generation, baselines, news ablation, costs and uncertainty review remain required before using this core for a consumer backtest.

## Model operations and governance

Version datasets, features, code, models, thresholds, and reports. Monitor source freshness, feature drift, calibration, coverage, and realized outcomes. Define retraining triggers and rollback before deployment. Preserve reproducibility and review notes. No financial claim, probability, or performance statistic is publishable until its acceptance criteria, sample scope, and limitations are documented.
