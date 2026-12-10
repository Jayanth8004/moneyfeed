# Moneyfeed — Tax Estimator and Law-Update Policy

**Status:** First listed-equity capital-gains estimate implemented; not a complete return calculator or tax-advice service. Rule set reviewed on 2026-12-10.

## Current legal sources reviewed

- The Income Tax Department says the Income-tax Act, 2025 applies to Tax Year 2026–27 and later, while pre-April 2026 tax years continue under the Income-tax Act, 1961. The old and new regimes coexist during transition. [New Act scope and transition FAQ](https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/objective-and-scope-new-act) and [tax-payment FAQ](https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/General%20Questions-faqs).
- For TY 2026–27, Section 196 taxes qualifying short-term gains on listed equity at 20% when the sale is chargeable to STT. [Income Tax Department, Section 196](https://www.incometaxindia.gov.in/w/section-196-76).
- Section 198 applies to qualifying long-term listed-equity gains when its STT conditions are met; gains above the aggregate ₹1,25,000 annual threshold are taxed at 12.5%. The official [income-tax rules for special cases](https://wm.incometaxindia.gov.in/w/determination-of-tax-in-certain-special-cases) describe the Section 198 threshold and the resident individual/HUF basic-exemption adjustment. The statutory [Section 198 text](https://www.incometaxindia.gov.in/w/section-198-76) states the STT-on-acquisition and transfer conditions for equity shares, with exceptions that require separate review.
- Listed equity is long-term only after a holding period of more than 12 months under the current capital-gains framework. [Income Tax Department, sale of shares](https://www.incometaxindia.gov.in/en/sale-of-shares).
- For a capital-gains reinvestment example, Section 54F may apply to an eligible individual/HUF transferring a long-term asset other than a residential house and satisfying its home-purchase/construction, ownership, investment, deposit, timing, and cap conditions. It is not a blanket exemption and the app must not recommend it without checking eligibility. [Income Tax Department, Section 54F](https://wmstatic-prd.incometaxindia.gov.in/web/guest/w/section-54f-43).

## Implemented estimator boundary

`src/tax/listed-equity-estimator.ts` currently supports only listed-equity gains transferred on or after 23 July 2024. It calculates a base special-rate income-tax component for a single sale using acquisition cost, sale proceeds, transfer expenses, holding dates, STT confirmations, and the user's other net qualifying long-term equity gains for that tax year. For transfers from 1 April 2026 it labels the Income-tax Act, 2025 and Tax Year; earlier transfers use the Income-tax Act, 1961 and FY/AY labels.

From My Portfolio, a recorded sale can prefill one estimator form. `src/tax/portfolio-sale-prefill.ts` multiplies unit prices by sold shares in integer paise, passes acquisition/sale dates and total transfer expenses through short-lived same-tab browser storage, and validates the stored value before use. The handoff never assumes STT eligibility or other qualifying gains; the user must review those fields. It also cannot verify acquisition fees, corporate actions, contract-note accuracy, or tax lot selection. The prefill is removed from browser storage when the tax page reads it, and the calculation is not saved to the account.

The output is explicitly not a final tax bill or TDS estimate. It excludes other income, basic-exemption adjustments, surcharge, cess, rebates, loss set-off/carry-forward, tax credits, treaty/residency cases, special taxpayer categories, corporate actions/cost-basis reconstruction, and return-form calculations. STT and broker charges are separate from income tax and must be checked against the broker contract note. Unsupported STT cases return a context-required state rather than an invented rate.

## Lawful tax planning

The product language is “lawful tax planning” or “tax savings,” never “escaping tax.” The tax page links the Department's FAQs for capital-loss set-off/carry-forward and transition of prior-year losses. Eligibility depends on loss type, source year, return filing and other facts; Moneyfeed does not calculate that relief yet. No concealment, misreporting, sham transactions, or evasion instructions are allowed. Do not describe selling or holding a security as a guaranteed tax-saving or investment outcome.

## Rule freshness and publication

The current implementation has a 90-day review freshness guard and pauses affected estimates after expiry. `scripts/check-tax-sources.mjs` fingerprints the text of three official Income Tax Department pages against `data/tax-source-baseline.json`; `.github/workflows/tax-source-check.yml` is configured to run the check daily in the pushed repository. The local check matched the baseline on 2026-12-10; a remote scheduled run has not been verified. A changed page or failed fetch fails the workflow for maintainer review. This catches some source changes, not every amendment, Gazette notice, interpretation, or effective-date change. It does not update the estimator automatically. A qualified human review and calculation regression check must approve each new rule version and refresh the baseline and review date before publication.

No government tax-law API or guaranteed instant update mechanism has been established for Moneyfeed. Automated monitoring can reduce detection delay but cannot promise that legal interpretation or the calculator updates immediately when a source changes.
