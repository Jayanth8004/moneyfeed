import assert from "node:assert/strict";
import { test } from "node:test";
import { listedEquityHoldingType } from "../backend/tax/listed-equity-holding.ts";

test("listed-equity holding period uses a strict 12-month boundary", () => {
  assert.equal(listedEquityHoldingType("2025-04-01", "2026-04-01"), "short_term");
  assert.equal(listedEquityHoldingType("2025-04-01", "2026-04-02"), "long_term");
  assert.equal(listedEquityHoldingType("2024-02-29", "2025-02-28"), "short_term");
  assert.equal(listedEquityHoldingType("2024-02-29", "2025-03-01"), "long_term");
});

test("holding-period classification rejects impossible or reversed dates", () => {
  assert.equal(listedEquityHoldingType("2025-02-30", "2026-03-01"), null);
  assert.equal(listedEquityHoldingType("2026-04-02", "2026-04-01"), null);
});
