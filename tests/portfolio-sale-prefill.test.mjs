import test from "node:test";
import assert from "node:assert/strict";
import { prefillFromPortfolioSale, parseStoredTaxPrefill } from "../backend/tax/portfolio-sale-prefill.ts";

test("tax handoff multiplies recorded prices by sold quantity exactly in paise", () => {
  const prefill = prefillFromPortfolioSale({
    acquiredOn: "2025-04-01", soldOn: "2026-05-01", quantity: 3,
    unitCostRupees: "120.55", unitSalePriceRupees: "150.35", transferExpensesRupees: "2.10",
  });
  assert.deepEqual(prefill, {
    acquiredOn: "2025-04-01", transferredOn: "2026-05-01",
    acquisitionCostRupees: "361.65", saleProceedsRupees: "451.05", transferExpensesRupees: "2.10",
  });
  assert.deepEqual(parseStoredTaxPrefill(JSON.parse(JSON.stringify(prefill))), prefill);
});

test("tax handoff rejects malformed sale values and invalid browser storage", () => {
  const sale = { acquiredOn: "2025-04-01", soldOn: "2026-05-01", quantity: 3,
    unitCostRupees: "120.55", unitSalePriceRupees: "150.35", transferExpensesRupees: "2.10" };
  assert.equal(prefillFromPortfolioSale({ ...sale, quantity: 0 }), null);
  assert.equal(prefillFromPortfolioSale({ ...sale, unitCostRupees: "1e3" }), null);
  assert.equal(prefillFromPortfolioSale({ ...sale, soldOn: "2025-03-01" }), null);
  assert.equal(parseStoredTaxPrefill({ acquiredOn: "2025-04-01", transferredOn: "2026-05-01" }), null);
});
