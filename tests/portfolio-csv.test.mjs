import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePortfolioCsv, PORTFOLIO_CSV_HEADER } from "../backend/lib/portfolio-csv.ts";

const row = 'INE002A01018,"Example, Limited",2025-04-01,10,120.50';

test("portfolio CSV parses quoted issuer labels and validates all purchase fields", () => {
  assert.deepEqual(parsePortfolioCsv(`${PORTFOLIO_CSV_HEADER}\r\n${row}\r\n`, "2026-12-10"), {
    rows: [{ isin: "INE002A01018", issuerLabel: "Example, Limited", acquiredOn: "2025-04-01",
      quantity: 10, unitCostRupees: "120.50" }],
  });
});

test("portfolio CSV rejects invalid or duplicate rows before preview", () => {
  assert.match(parsePortfolioCsv(`${PORTFOLIO_CSV_HEADER}\n${row}\n${row}`, "2026-12-10").error, /twice/);
  assert.match(parsePortfolioCsv(`${PORTFOLIO_CSV_HEADER}\n${row.replace(",10,", ",1.5,")}`, "2026-12-10").error, /Row 2/);
  assert.match(parsePortfolioCsv(`isin,issuer,acquiredOn,quantity,cost\n${row}`, "2026-12-10").error, /columns/);
  assert.match(parsePortfolioCsv(`${PORTFOLIO_CSV_HEADER}\n${row.replace("2025-04-01", "2027-01-01")}`, "2026-12-10").error, /Row 2/);
  assert.match(parsePortfolioCsv(`${PORTFOLIO_CSV_HEADER}\n${row.replace('"Example, Limited"', '"unfinished')}`, "2026-12-10").error, /header/);
  assert.match(parsePortfolioCsv(`${PORTFOLIO_CSV_HEADER}\n${row}\n${row.replace("120.50", "120.5")}`, "2026-12-10").error, /twice/);
});
