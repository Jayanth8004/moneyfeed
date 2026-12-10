export type MarketDataPurpose = "user_display" | "historical_research" | "model_training";

export type MarketDataLicense = {
  agreementId: string;
  provider: string;
  exchanges: string[];
  permittedFields: string[];
  displayToUsers: boolean;
  redistribution: boolean;
  historicalResearch: boolean;
  modelTraining: boolean;
  effectiveFrom: string;
  expiresOn: string | null;
  historicalDataFrom: string | null;
  retentionDays: number | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
};

export type DailyBarInput = {
  providerInstrumentId: string;
  tradingDate: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  currency: string;
};

export type DailyBar = DailyBarInput & {
  exchange: "NSE";
  provider: string;
  sourceAgreementId: string;
  sourceVersion: string;
  retrievedAt: string;
  adjustmentBasis: "unadjusted" | "split_adjusted" | "total_return";
};

export type MarketDataProvider = {
  readonly providerId: string;
  fetchDailyBars(input: { instrumentIds: string[]; startDate: string; endDate: string }): Promise<{
    sourceVersion: string;
    retrievedAt: string;
    adjustmentBasis: DailyBar["adjustmentBasis"];
    bars: DailyBarInput[];
  }>;
};

export type ValidationResult<T> =
  | { ok: true; records: T[] }
  | { ok: false; errors: Array<{ row: number; code: string }> };

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function isTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function decimal(value: string): bigint | null {
  if (!/^\d{1,12}(?:\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
}

export function checkMarketDataLicense(
  license: MarketDataLicense | null,
  input: { purpose: MarketDataPurpose; exchange: string; field: string; asOf: string },
): { allowed: true } | { allowed: false; reason: string } {
  if (!license || !license.agreementId.trim() || !license.provider.trim()) {
    return { allowed: false, reason: "No verified provider agreement is configured." };
  }
  if (!license.verifiedBy?.trim() || !license.verifiedAt || !isTimestamp(license.verifiedAt)) {
    return { allowed: false, reason: "The provider agreement has not been verified by an authorized reviewer." };
  }
  if (!isDate(input.asOf) || !isDate(license.effectiveFrom) ||
      (license.expiresOn !== null && !isDate(license.expiresOn)) ||
      (license.historicalDataFrom !== null && !isDate(license.historicalDataFrom))) {
    return { allowed: false, reason: "The provider agreement has invalid effective dates." };
  }
  if (input.asOf < license.effectiveFrom || (license.expiresOn !== null && input.asOf > license.expiresOn)) {
    return { allowed: false, reason: "The provider agreement is not active for this data date." };
  }
  if (!license.exchanges.map((exchange) => exchange.toUpperCase()).includes(input.exchange.toUpperCase()) ||
      !license.permittedFields.includes(input.field)) {
    return { allowed: false, reason: "The agreement does not cover this exchange or data field." };
  }
  if (input.purpose === "user_display" && (!license.displayToUsers || !license.redistribution)) {
    return { allowed: false, reason: "The agreement does not permit user-facing display and redistribution." };
  }
  if (input.purpose === "historical_research" && !license.historicalResearch) {
    return { allowed: false, reason: "The agreement does not permit historical research use." };
  }
  if (input.purpose === "model_training" && !license.modelTraining) {
    return { allowed: false, reason: "The agreement does not permit model training use." };
  }
  if (license.retentionDays !== null && (!Number.isInteger(license.retentionDays) || license.retentionDays < 1)) {
    return { allowed: false, reason: "The agreement has an invalid retention limit." };
  }
  return { allowed: true };
}

export function validateDailyBars(
  input: DailyBarInput[],
  source: { provider: string; agreementId: string; sourceVersion: string; retrievedAt: string; adjustmentBasis: DailyBar["adjustmentBasis"] },
): ValidationResult<DailyBar> {
  if (!source.provider.trim() || !source.agreementId.trim() || !source.sourceVersion.trim() || !isTimestamp(source.retrievedAt)) {
    return { ok: false, errors: [{ row: 0, code: "invalid_source_provenance" }] };
  }
  if (!Array.isArray(input) || input.length === 0) return { ok: false, errors: [{ row: 0, code: "empty_batch" }] };
  if (!["unadjusted", "split_adjusted", "total_return"].includes(source.adjustmentBasis)) {
    return { ok: false, errors: [{ row: 0, code: "invalid_adjustment_basis" }] };
  }

  const records: DailyBar[] = [];
  const errors: Array<{ row: number; code: string }> = [];
  const seen = new Set<string>();
  input.forEach((bar, index) => {
    const row = index + 1;
    const prices = [bar.open, bar.high, bar.low, bar.close].map(decimal);
    if (!bar.providerInstrumentId.trim() || bar.providerInstrumentId.length > 120) errors.push({ row, code: "invalid_provider_instrument_id" });
    if (!isDate(bar.tradingDate)) errors.push({ row, code: "invalid_trading_date" });
    if (prices.some((price) => price === null)) errors.push({ row, code: "invalid_price" });
    if (!/^\d{1,16}$/.test(bar.volume)) errors.push({ row, code: "invalid_volume" });
    if (bar.currency !== "INR") errors.push({ row, code: "unsupported_currency" });

    if (prices.every((price): price is bigint => price !== null)) {
      const [open, high, low, close] = prices;
      if (low <= 0n || high < low || high < open || high < close || low > open || low > close) {
        errors.push({ row, code: "inconsistent_ohlc" });
      }
    }
    const key = `${bar.providerInstrumentId}\u0000${bar.tradingDate}`;
    if (seen.has(key)) errors.push({ row, code: "duplicate_instrument_date" });
    seen.add(key);

    if (bar.providerInstrumentId.trim() && isDate(bar.tradingDate) && prices.every((price) => price !== null) &&
        /^\d{1,16}$/.test(bar.volume) && bar.currency === "INR") {
      records.push({ ...bar, exchange: "NSE", provider: source.provider, sourceAgreementId: source.agreementId,
        sourceVersion: source.sourceVersion, retrievedAt: source.retrievedAt, adjustmentBasis: source.adjustmentBasis });
    }
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, records };
}

export type DailyIngestionResult =
  | { status: "ready"; records: DailyBar[] }
  | { status: "blocked"; reason: string }
  | { status: "unavailable"; reason: string };

export async function ingestDailyBars(input: {
  provider: MarketDataProvider;
  license: MarketDataLicense | null;
  purpose: MarketDataPurpose;
  instrumentIds: string[];
  startDate: string;
  endDate: string;
  asOfDate: string;
}): Promise<DailyIngestionResult> {
  if (input.instrumentIds.length === 0 || input.instrumentIds.some((id) => !id.trim()) ||
      !isDate(input.startDate) || !isDate(input.endDate) || input.startDate > input.endDate || !isDate(input.asOfDate)) {
    return { status: "blocked", reason: "The ingestion request has invalid instruments or date bounds." };
  }
  const permission = checkMarketDataLicense(input.license, {
    purpose: input.purpose, exchange: "NSE", field: "daily_ohlcv", asOf: input.asOfDate,
  });
  if (!permission.allowed) return { status: "blocked", reason: permission.reason };
  if (input.provider.providerId !== input.license?.provider) {
    return { status: "blocked", reason: "The configured provider does not match the verified agreement." };
  }

  try {
    const response = await input.provider.fetchDailyBars({
      instrumentIds: [...new Set(input.instrumentIds)], startDate: input.startDate, endDate: input.endDate,
    });
    if (!response.sourceVersion.trim() || !isTimestamp(response.retrievedAt) ||
        !["unadjusted", "split_adjusted", "total_return"].includes(response.adjustmentBasis)) {
      return { status: "unavailable", reason: "The provider response is missing required provenance." };
    }
    const requestedIds = new Set(input.instrumentIds);
    if (response.bars.some((bar) => !requestedIds.has(bar.providerInstrumentId) ||
        bar.tradingDate < input.startDate || bar.tradingDate > input.endDate)) {
      return { status: "unavailable", reason: "The provider returned data outside the requested instrument or date range." };
    }
    if (response.bars.some((bar) => bar.tradingDate < input.asOfDate &&
        (!input.license!.historicalDataFrom || bar.tradingDate < input.license!.historicalDataFrom))) {
      return { status: "blocked", reason: "The agreement does not cover the requested historical data period." };
    }
    const validation = validateDailyBars(response.bars, {
      provider: input.provider.providerId,
      agreementId: input.license!.agreementId,
      sourceVersion: response.sourceVersion,
      retrievedAt: response.retrievedAt,
      adjustmentBasis: response.adjustmentBasis,
    });
    if (!validation.ok) return { status: "unavailable", reason: "The provider response failed market-data validation." };
    return { status: "ready", records: validation.records };
  } catch {
    return { status: "unavailable", reason: "Market data is temporarily unavailable." };
  }
}
