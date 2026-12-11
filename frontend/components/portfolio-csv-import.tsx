"use client";

import { useState, type ChangeEvent } from "react";
import { parsePortfolioCsv, PORTFOLIO_CSV_HEADER, PORTFOLIO_CSV_MAX_CHARS } from "@backend/lib/portfolio-csv";
import type { PortfolioLotInput } from "@backend/lib/portfolio-lot-input";

export function PortfolioCsvImport({ path, onImported }: { path: string; onImported: () => Promise<void> }) {
  const [rows, setRows] = useState<PortfolioLotInput[]>([]);
  const [filename, setFilename] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setRows([]);
    setFilename("");
    setNotice("");
    if (!file) return;
    if (file.size > PORTFOLIO_CSV_MAX_CHARS) { setNotice("CSV must be 100 KB or smaller."); return; }
    try {
      const result = parsePortfolioCsv(await file.text(), new Date().toISOString().slice(0, 10));
      event.target.value = "";
      if (result.error) { setNotice(result.error); return; }
      setRows(result.rows ?? []);
      setFilename(file.name);
    } catch { setNotice("Could not read this CSV file."); }
  }

  async function importRows() {
    setSaving(true);
    setNotice("");
    let saved = false;
    try {
      const response = await fetch(`${path}/import`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rows }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not import purchase lots.");
      saved = true;
      setRows([]);
      setFilename("");
      await onImported();
      setNotice(`${result.imported} purchase lot${result.imported === 1 ? "" : "s"} imported.`);
    } catch (error) {
      setNotice(saved ? "Import saved, but the updated list could not be loaded. Refresh this page." :
        error instanceof Error ? error.message : "Could not import purchase lots.");
    } finally { setSaving(false); }
  }

  return <div className="csv-import">
    <div className="section-head"><div><h3 className="section-title">Import purchase lots from CSV</h3><p className="section-sub">Use one row per purchase lot, with INR cost per share. Review every row before saving.</p></div></div>
    <p className="field-help">Required header: <code>{PORTFOLIO_CSV_HEADER}</code>. Dates use YYYY-MM-DD. Shares must be whole numbers. Limit: 100 rows or 100 KB. ISIN syntax is checked, but issuer and exchange listing are not verified.</p>
    <label className="field-label">Choose a Moneyfeed CSV<input type="file" accept=".csv,text/csv" onChange={(event) => void chooseFile(event)} /></label>
    {notice && <p className="collection-notice" role="status">{notice}</p>}
    {rows.length > 0 && <><p className="field-help">Previewing {rows.length} row{rows.length === 1 ? "" : "s"} from {filename}. Compare with your contract notes, including dates, ISINs, quantities and costs.</p>
      <div className="csv-preview"><table><thead><tr><th>ISIN</th><th>Issuer</th><th>Acquired</th><th>Shares</th><th>Cost/share (₹)</th></tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.isin}-${index}`}><td>{row.isin}</td><td>{row.issuerLabel}</td><td>{row.acquiredOn}</td><td>{row.quantity}</td><td>{row.unitCostRupees}</td></tr>)}</tbody></table></div>
      <button type="button" className="button-primary" disabled={saving} onClick={() => void importRows()}>{saving ? "Importing…" : `Confirm import of ${rows.length} lots`}</button>
    </>}
  </div>;
}
