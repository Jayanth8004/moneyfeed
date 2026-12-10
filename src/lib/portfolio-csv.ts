import { parsePortfolioLotInput, type PortfolioLotInput } from "./portfolio-lot-input";

export const PORTFOLIO_CSV_HEADER = "isin,issuerLabel,acquiredOn,quantity,unitCostRupees";
export const PORTFOLIO_CSV_MAX_ROWS = 100;
export const PORTFOLIO_CSV_MAX_CHARS = 100_000;

function rowsOf(text: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { cell += '"'; index++; }
      else if (character === '"') { quoted = false; closedQuote = true; }
      else cell += character;
    } else if (character === '"') {
      if (cell || closedQuote) return null;
      quoted = true;
    } else if (character === "," || character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index++;
      row.push(cell);
      cell = "";
      closedQuote = false;
      if (character !== ",") { rows.push(row); row = []; }
    } else {
      if (closedQuote) return null;
      cell += character;
    }
  }
  if (quoted) return null;
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function parsePortfolioCsv(text: string, today: string): { rows: PortfolioLotInput[]; error?: never } | { rows?: never; error: string } {
  if (text.length > PORTFOLIO_CSV_MAX_CHARS) return { error: "CSV must be 100 KB or smaller." };
  const parsed = rowsOf(text.replace(/^\uFEFF/, ""));
  if (!parsed || parsed.length < 2) return { error: "Use the Moneyfeed CSV header and at least one data row." };
  if (parsed[0].join(",") !== PORTFOLIO_CSV_HEADER) return { error: `CSV columns must be: ${PORTFOLIO_CSV_HEADER}` };
  if (parsed.length - 1 > PORTFOLIO_CSV_MAX_ROWS) return { error: `Import at most ${PORTFOLIO_CSV_MAX_ROWS} rows at once.` };
  const rows: PortfolioLotInput[] = [];
  const seen = new Set<string>();
  for (let index = 1; index < parsed.length; index++) {
    const cells = parsed[index];
    const input = cells.length === 5 ? parsePortfolioLotInput({
      isin: cells[0], issuerLabel: cells[1], acquiredOn: cells[2],
      quantity: Number(cells[3]), unitCostRupees: cells[4],
    }, today) : null;
    if (!input || !/^\d+$/.test(cells[3] ?? "")) return { error: `Row ${index + 1}: check ISIN, issuer, date, whole-share quantity and INR cost.` };
    const key = JSON.stringify(input);
    if (seen.has(key)) return { error: `Row ${index + 1}: identical purchase lots appear twice. Resolve this before import.` };
    seen.add(key);
    rows.push(input);
  }
  return { rows };
}
