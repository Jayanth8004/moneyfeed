import { and, asc, eq } from "drizzle-orm";
import type { db } from "@backend/db";
import { portfolio, portfolioLot, portfolioLotSale, watchlist, watchlistItem } from "@backend/db/schema";
import { createLiveMarketProvider, getLiveProviderConfig } from "@backend/market/live-provider";
import { calculateTechnicalFeatures } from "@backend/quant/technical-features";
import { runPortfolioQuantAnalysis } from "@backend/quant/portfolio-analysis-service";
import { summarizeRecordedCostConcentration } from "@backend/quant/recorded-cost-concentration";
import { summarizeRecordedSales } from "@backend/tax/recorded-sale-summary";
import { getLatestTaxSyncReport } from "@backend/tax/rule-registry";
import { simulateLawfulTaxStrategies, type IncomeBracket } from "@backend/tax/tax-planner";

type Database = NonNullable<typeof db>;

export type ToolCitation = {
  tool: string;
  source: string;
  asOf: string;
  summary: string;
};

export type ToolContext = {
  database: Database | null;
  userId: string | null;
  citations: ToolCitation[];
};

export const ASSISTANT_TOOL_DECLARATIONS = [
  {
    name: "lookup_nse_stock",
    description:
      "Look up live/latest NSE stock quote, day range, 52-week range, sector, and point-in-time technical indicators (RSI 14, SMA 20/50/200, MACD, 20D volatility, drawdown) for a symbol or ISIN.",
    parameters: {
      type: "object",
      properties: {
        symbolOrIsin: {
          type: "string",
          description: "NSE stock symbol (e.g., RELIANCE, TCS, HDFCBANK) or 12-character ISIN (e.g., INE002A01018).",
        },
      },
      required: ["symbolOrIsin"],
    },
  },
  {
    name: "get_user_portfolio_summary",
    description:
      "Retrieve the signed-in user's private Moneyfeed portfolios, remaining unsold shares, recorded cost concentration, realized sales summary by tax year, and live valuation if a market feed is active.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_user_watchlist",
    description: "Retrieve the signed-in user's private watchlists and saved ISIN entries with live quotes when available.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "optimize_portfolio_basket",
    description:
      "Run deterministic mean-variance-downside portfolio optimization, risk metrics, and out-of-sample backtest replay on 2 to 8 NSE stock symbols.",
    parameters: {
      type: "object",
      properties: {
        symbols: {
          type: "array",
          items: { type: "string" },
          description: "List of 2 to 8 NSE stock symbols (e.g., ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY']).",
        },
        riskPreference: {
          type: "string",
          enum: ["conservative", "moderate", "aggressive"],
        },
        horizonYears: {
          type: "integer",
          description: "Lookback horizon in years: 1, 3, or 5 (defaults to 3).",
        },
      },
      required: ["symbols"],
    },
  },
  {
    name: "estimate_tax_and_lawful_planning",
    description:
      "Calculate Indian listed-equity capital gains tax (STCG 20% or LTCG 12.5% above ₹1.25L, plus surcharge capped at 15% and 4% cess) and simulate lawful tax-saving strategies (holding >12m, ₹1.25L exemption, capital-loss set-off, Section 86/54F residential house reinvestment).",
    parameters: {
      type: "object",
      properties: {
        gainRupees: { type: "number", description: "Capital gain in INR (e.g. 10000000 for ₹1 Crore)." },
        netConsiderationRupees: { type: "number", description: "Net sale proceeds in INR (must be >= gainRupees)." },
        holdingType: { type: "string", enum: ["long_term", "short_term"] },
        incomeBracket: { type: "string", enum: ["under_50l", "50l_to_1cr", "above_1cr"] },
        availableStclRupees: { type: "number", description: "Available short-term capital loss in INR." },
        availableLtclRupees: { type: "number", description: "Available long-term capital loss in INR." },
        houseReinvestmentRupees: { type: "number", description: "Amount reinvested in residential house under Sec 86/54F in INR." },
      },
      required: ["gainRupees", "holdingType"],
    },
  },
  {
    name: "get_current_tax_rules",
    description:
      "Fetch the active Indian listed-equity capital gains tax rules, statutory sections (Income-tax Act 2025 & 1961), and latest official Income Tax Department source verification status.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
] as const;

export async function executeAssistantTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<unknown> {
  const liveConfig = getLiveProviderConfig();

  switch (name) {
    case "lookup_nse_stock": {
      const symbolOrIsin = typeof args.symbolOrIsin === "string" ? args.symbolOrIsin.trim() : "";
      if (!symbolOrIsin) return { status: "invalid_input", reason: "Provide an NSE symbol or ISIN." };
      if (!liveConfig) {
        return { status: "unavailable", reason: "No live market provider is configured (MARKET_DATA_PROVIDER)." };
      }
      try {
        const provider = createLiveMarketProvider(liveConfig);
        const bundle = await provider.fetchLiveHistoryAndQuote(symbolOrIsin, "1y");
        const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) + "T23:59:59.000Z";
        const tech =
          bundle.bars.length >= 2
            ? calculateTechnicalFeatures({
                bars: bundle.bars,
                cutoff: tomorrow,
                providerInstrumentId: bundle.quote.symbol,
              })
            : null;
        ctx.citations.push({
          tool: name,
          source: `${bundle.quote.provider} (${bundle.quote.sourceAgreementId})`,
          asOf: bundle.quote.retrievedAt,
          summary: `${bundle.quote.symbol} ₹${bundle.quote.price.toFixed(2)}`,
        });
        return {
          status: "ready",
          quote: bundle.quote,
          technicals: tech?.status === "ready" ? tech.features : null,
        };
      } catch {
        return { status: "unavailable", reason: `Could not retrieve NSE data for ${symbolOrIsin}.` };
      }
    }

    case "get_user_portfolio_summary": {
      if (!ctx.database || !ctx.userId) {
        return { status: "unavailable", reason: "Sign in to inspect your private portfolios." };
      }
      const portfolios = await ctx.database
        .select()
        .from(portfolio)
        .where(eq(portfolio.ownerUserId, ctx.userId))
        .orderBy(asc(portfolio.createdAt));
      const lots = await ctx.database
        .select()
        .from(portfolioLot)
        .where(eq(portfolioLot.ownerUserId, ctx.userId));
      const sales = await ctx.database
        .select()
        .from(portfolioLotSale)
        .where(eq(portfolioLotSale.ownerUserId, ctx.userId));

      const summaries = portfolios.map((entry) => {
        const pLots = lots.filter((l) => l.portfolioId === entry.id);
        const pSales = sales.filter((s) => s.portfolioId === entry.id);
        const costMix = summarizeRecordedCostConcentration(
          pLots.map((l) => ({
            id: l.id,
            isin: l.isin,
            issuerLabel: l.issuerLabel,
            quantity: l.quantity,
            unitCostRupees: l.unitCostRupees,
          })),
          pSales.map((s) => ({ id: s.id, lotId: s.lotId, quantity: s.quantity })),
        );
        const saleInputs = pSales.map((s) => {
          const lot = pLots.find((l) => l.id === s.lotId);
          const toPaise = (v: string) => {
            const [w, f = ""] = v.split(".");
            return BigInt(w || "0") * 100n + BigInt(f.padEnd(2, "0").slice(0, 2));
          };
          const gainPaise =
            (toPaise(s.unitSalePriceRupees) - toPaise(lot?.unitCostRupees ?? "0.00")) * BigInt(s.quantity) -
            toPaise(s.transferExpensesRupees);
          const neg = gainPaise < 0n;
          const abs = neg ? -gainPaise : gainPaise;
          const gainBeforeTaxRupees = `${neg ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
          return {
            acquiredOn: lot?.acquiredOn ?? s.soldOn,
            soldOn: s.soldOn,
            gainBeforeTaxRupees,
          };
        });
        return {
          portfolioId: entry.id,
          name: entry.name,
          lotCount: pLots.length,
          saleCount: pSales.length,
          costMix,
          recordedSalesByYear: summarizeRecordedSales(saleInputs),
        };
      });

      ctx.citations.push({
        tool: name,
        source: "Moneyfeed owner-scoped PostgreSQL",
        asOf: new Date().toISOString(),
        summary: `${portfolios.length} private portfolio(s)`,
      });
      return { status: "ready", portfolios: summaries };
    }

    case "get_user_watchlist": {
      if (!ctx.database || !ctx.userId) {
        return { status: "unavailable", reason: "Sign in to inspect your private watchlists." };
      }
      const lists = await ctx.database
        .select()
        .from(watchlist)
        .where(eq(watchlist.ownerUserId, ctx.userId))
        .orderBy(asc(watchlist.createdAt));
      const items = await ctx.database
        .select()
        .from(watchlistItem)
        .where(and(eq(watchlistItem.ownerUserId, ctx.userId)));

      ctx.citations.push({
        tool: name,
        source: "Moneyfeed owner-scoped PostgreSQL",
        asOf: new Date().toISOString(),
        summary: `${lists.length} watchlist(s), ${items.length} item(s)`,
      });
      return {
        status: "ready",
        watchlists: lists.map((w) => ({
          id: w.id,
          name: w.name,
          items: items.filter((i) => i.watchlistId === w.id),
        })),
      };
    }

    case "optimize_portfolio_basket": {
      if (!liveConfig) {
        return { status: "unavailable", reason: "No live market provider is configured (MARKET_DATA_PROVIDER)." };
      }
      const symbols = Array.isArray(args.symbols)
        ? args.symbols.filter((s): s is string => typeof s === "string")
        : [];
      const riskPreference =
        args.riskPreference === "conservative" || args.riskPreference === "aggressive"
          ? args.riskPreference
          : "moderate";
      const parsedHorizon = Number(args.horizonYears);
      const horizonYears = parsedHorizon === 1 || parsedHorizon === 5 ? parsedHorizon : 3;
      const provider = createLiveMarketProvider(liveConfig);
      const result = await runPortfolioQuantAnalysis(
        {
          symbols,
          riskPreference,
          horizonYears,
          maxStockWeight: 0.4,
          maxSectorWeight: 0.6,
          minMedianDailyVolumeShares: 10_000,
          returnSessions: 120,
        },
        {
          config: liveConfig,
          fetchHistory: (symbol, range) => provider.fetchLiveHistoryAndQuote(symbol, range),
        },
      );
      if (result.status === "ready") {
        ctx.citations.push({
          tool: name,
          source: `${result.provider} + Moneyfeed Optimizer`,
          asOf: result.asOf,
          summary: `${result.securities.length} securities optimized (${riskPreference}, ${horizonYears}Y)`,
        });
      }
      return result;
    }

    case "estimate_tax_and_lawful_planning": {
      const gainRupees = typeof args.gainRupees === "number" ? args.gainRupees : 0;
      const netConsiderationRupees =
        typeof args.netConsiderationRupees === "number" ? args.netConsiderationRupees : gainRupees;
      const holdingType = args.holdingType === "short_term" ? "short_term" : "long_term";
      const incomeBracket: IncomeBracket =
        args.incomeBracket === "under_50l" || args.incomeBracket === "50l_to_1cr"
          ? args.incomeBracket
          : gainRupees >= 10_000_000
            ? "above_1cr"
            : "under_50l";
      const simulation = simulateLawfulTaxStrategies({
        gainRupees,
        netConsiderationRupees,
        holdingType,
        incomeBracket,
        availableStclRupees: typeof args.availableStclRupees === "number" ? args.availableStclRupees : 0,
        availableLtclRupees: typeof args.availableLtclRupees === "number" ? args.availableLtclRupees : 0,
        houseReinvestmentRupees: typeof args.houseReinvestmentRupees === "number" ? args.houseReinvestmentRupees : 0,
        annualLtcgExemptionUsedElsewhereRupees: 0,
      });
      ctx.citations.push({
        tool: name,
        source: `${simulation.taxAct} (Sections 196/198/86/108/111)`,
        asOf: new Date().toISOString(),
        summary: `Baseline ₹${simulation.baselineTax.totalTaxRupees.toLocaleString("en-IN")} vs planned ₹${simulation.postPlanningTax.totalTaxRupees.toLocaleString("en-IN")}`,
      });
      return simulation;
    }

    case "get_current_tax_rules": {
      const report = await getLatestTaxSyncReport(ctx.database);
      ctx.citations.push({
        tool: name,
        source: `Moneyfeed Tax Rule Registry (${report.catalog.activeRuleVersion})`,
        asOf: report.checkedAt ?? report.baselineReviewedOn,
        summary: `Monitor status: ${report.monitorStatus}`,
      });
      return report;
    }

    default:
      return { status: "unsupported", reason: `Unknown tool: ${name}` };
  }
}
