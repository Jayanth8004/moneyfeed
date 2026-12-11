export type ProviderInstrumentRecord = {
  providerInstrumentId: string;
  exchange: string;
  symbol: string;
  companyName: string;
  isin?: string | null;
  listingStatus: "ACTIVE" | "INACTIVE";
  validFrom: string;
  validTo?: string | null;
};

export type InstrumentSource = {
  sourceId: string;
  sourceVersion: string;
  retrievedAt: string;
};

export type NormalizedInstrument = {
  providerInstrumentId: string;
  exchange: "NSE";
  symbol: string;
  companyName: string;
  isin: string | null;
  listingStatus: "ACTIVE" | "INACTIVE";
  validFrom: string;
  validTo: string | null;
  sourceId: string;
  sourceVersion: string;
  retrievedAt: string;
};

export type BatchValidation =
  | { ok: true; records: NormalizedInstrument[] }
  | { ok: false; errors: Array<{ row: number; code: string }> };

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isIsoTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function intervalsOverlap(
  firstFrom: string,
  firstTo: string | null,
  secondFrom: string,
  secondTo: string | null,
): boolean {
  return firstFrom <= (secondTo ?? "9999-12-31") && secondFrom <= (firstTo ?? "9999-12-31");
}

export function normalizeInstrumentBatch(
  input: ProviderInstrumentRecord[],
  source: InstrumentSource,
): BatchValidation {
  const errors: Array<{ row: number; code: string }> = [];
  if (!source.sourceId.trim() || !source.sourceVersion.trim() || !isIsoTimestamp(source.retrievedAt)) {
    return { ok: false, errors: [{ row: 0, code: "invalid_source_provenance" }] };
  }
  if (input.length === 0) return { ok: false, errors: [{ row: 0, code: "empty_batch" }] };

  const records: NormalizedInstrument[] = [];
  for (const [index, item] of input.entries()) {
    const row = index + 1;
    const exchange = item.exchange.trim().toUpperCase();
    const symbol = item.symbol.trim().toUpperCase();
    const companyName = item.companyName.trim();
    const providerInstrumentId = item.providerInstrumentId.trim();
    const isin = item.isin?.trim().toUpperCase() || null;
    const validTo = item.validTo?.trim() || null;

    if (exchange !== "NSE") errors.push({ row, code: "unsupported_exchange" });
    if (!providerInstrumentId || providerInstrumentId.length > 120) errors.push({ row, code: "invalid_provider_instrument_id" });
    if (!/^[A-Z0-9][A-Z0-9.&_-]{0,31}$/.test(symbol)) errors.push({ row, code: "invalid_symbol" });
    if (!companyName || companyName.length > 200) errors.push({ row, code: "invalid_company_name" });
    if (isin !== null && !/^IN[A-Z0-9]{10}$/.test(isin)) errors.push({ row, code: "invalid_isin" });
    if (!isIsoDate(item.validFrom) || (validTo !== null && !isIsoDate(validTo))) errors.push({ row, code: "invalid_effective_date" });
    if (validTo !== null && isIsoDate(item.validFrom) && isIsoDate(validTo) && validTo < item.validFrom) {
      errors.push({ row, code: "invalid_effective_range" });
    }
    if (item.listingStatus !== "ACTIVE" && item.listingStatus !== "INACTIVE") errors.push({ row, code: "invalid_listing_status" });

    if (exchange === "NSE" && providerInstrumentId && symbol && companyName && isIsoDate(item.validFrom) &&
      (validTo === null || isIsoDate(validTo)) && (item.listingStatus === "ACTIVE" || item.listingStatus === "INACTIVE")) {
      records.push({
        providerInstrumentId,
        exchange,
        symbol,
        companyName,
        isin,
        listingStatus: item.listingStatus,
        validFrom: item.validFrom,
        validTo,
        sourceId: source.sourceId.trim(),
        sourceVersion: source.sourceVersion.trim(),
        retrievedAt: source.retrievedAt,
      });
    }
  }

  for (let first = 0; first < records.length; first += 1) {
    for (let second = first + 1; second < records.length; second += 1) {
      const a = records[first];
      const b = records[second];
      if (a.providerInstrumentId === b.providerInstrumentId && intervalsOverlap(a.validFrom, a.validTo, b.validFrom, b.validTo)) {
        errors.push({ row: second + 1, code: "overlapping_provider_instrument_id" });
      }
      if (a.symbol === b.symbol && intervalsOverlap(a.validFrom, a.validTo, b.validFrom, b.validTo)) {
        errors.push({ row: second + 1, code: "overlapping_symbol_identity" });
      }
      if (a.isin && b.isin === a.isin && a.symbol !== b.symbol && intervalsOverlap(a.validFrom, a.validTo, b.validFrom, b.validTo)) {
        errors.push({ row: second + 1, code: "overlapping_isin_identity" });
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, records };
}

export type InstrumentResolution =
  | { status: "resolved"; instrument: NormalizedInstrument }
  | { status: "ambiguous"; candidates: NormalizedInstrument[] }
  | { status: "not_available" };

export function resolveInstrument(
  query: string,
  records: NormalizedInstrument[],
  asOf = new Date().toISOString().slice(0, 10),
): InstrumentResolution {
  const value = query.trim();
  if (!value || !isIsoDate(asOf)) return { status: "not_available" };
  const active = records.filter((record) => record.listingStatus === "ACTIVE" && record.validFrom <= asOf && (record.validTo === null || record.validTo >= asOf));
  const upper = value.toUpperCase();
  const exact = active.filter((record) => record.symbol === upper || record.isin === upper);
  const candidates = exact.length > 0
    ? exact
    : active.filter((record) => record.companyName.toLocaleLowerCase().includes(value.toLocaleLowerCase()));
  if (candidates.length === 0) return { status: "not_available" };
  if (candidates.length > 1) return { status: "ambiguous", candidates };
  return { status: "resolved", instrument: candidates[0] };
}
