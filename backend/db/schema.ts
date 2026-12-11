import { bigint, boolean, date, foreignKey, index, integer, numeric, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (table) => [index("session_user_id_idx").on(table.userId)]);

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [index("account_user_id_idx").on(table.userId)]);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [index("verification_identifier_idx").on(table.identifier)]);

export const rateLimit = pgTable("rateLimit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("lastRequest", { mode: "number" }).notNull(),
});

export const watchlist = pgTable("watchlist", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("watchlist_owner_user_id_idx").on(table.ownerUserId),
  unique("watchlist_owner_name_unique").on(table.ownerUserId, table.name),
  unique("watchlist_id_owner_unique").on(table.id, table.ownerUserId),
]);

export const watchlistItem = pgTable("watchlist_item", {
  id: text("id").primaryKey(),
  watchlistId: text("watchlist_id").notNull(),
  ownerUserId: text("owner_user_id").notNull(),
  isin: text("isin").notNull(),
  issuerLabel: text("issuer_label").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "watchlist_item_owner_fk", columns: [table.watchlistId, table.ownerUserId],
    foreignColumns: [watchlist.id, watchlist.ownerUserId] }).onDelete("cascade"),
  unique("watchlist_item_isin_unique").on(table.watchlistId, table.isin),
  index("watchlist_item_owner_idx").on(table.ownerUserId, table.watchlistId),
]);

export const portfolio = pgTable("portfolio", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("portfolio_owner_user_id_idx").on(table.ownerUserId),
  unique("portfolio_owner_name_unique").on(table.ownerUserId, table.name),
  unique("portfolio_id_owner_unique").on(table.id, table.ownerUserId),
]);

export const portfolioLot = pgTable("portfolio_lot", {
  id: text("id").primaryKey(),
  portfolioId: text("portfolio_id").notNull(),
  ownerUserId: text("owner_user_id").notNull(),
  isin: text("isin").notNull(),
  issuerLabel: text("issuer_label").notNull(),
  acquiredOn: date("acquired_on").notNull(),
  quantity: integer("quantity").notNull(),
  unitCostRupees: numeric("unit_cost_rupees", { precision: 16, scale: 2 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "portfolio_lot_portfolio_owner_fk",
    columns: [table.portfolioId, table.ownerUserId], foreignColumns: [portfolio.id, portfolio.ownerUserId] }).onDelete("cascade"),
  index("portfolio_lot_owner_portfolio_idx").on(table.ownerUserId, table.portfolioId, table.acquiredOn),
  unique("portfolio_lot_identity_owner_unique").on(table.id, table.portfolioId, table.ownerUserId),
]);

export const portfolioLotSale = pgTable("portfolio_lot_sale", {
  id: text("id").primaryKey(),
  lotId: text("lot_id").notNull(),
  portfolioId: text("portfolio_id").notNull(),
  ownerUserId: text("owner_user_id").notNull(),
  soldOn: date("sold_on").notNull(),
  quantity: integer("quantity").notNull(),
  unitSalePriceRupees: numeric("unit_sale_price_rupees", { precision: 16, scale: 2 }).notNull(),
  transferExpensesRupees: numeric("transfer_expenses_rupees", { precision: 16, scale: 2 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "portfolio_lot_sale_lot_owner_fk",
    columns: [table.lotId, table.portfolioId, table.ownerUserId],
    foreignColumns: [portfolioLot.id, portfolioLot.portfolioId, portfolioLot.ownerUserId] }).onDelete("cascade"),
  index("portfolio_lot_sale_owner_portfolio_idx").on(table.ownerUserId, table.portfolioId, table.soldOn),
  index("portfolio_lot_sale_lot_idx").on(table.lotId),
]);

export const userPreference = pgTable("user_preference", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  theme: text("theme").notNull().default("system"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const marketDataSource = pgTable("market_data_source", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  agreementId: text("agreement_id").notNull().unique(),
  exchanges: text("exchanges").array().notNull(),
  permittedFields: text("permitted_fields").array().notNull(),
  displayToUsers: boolean("display_to_users").notNull().default(false),
  redistribution: boolean("redistribution").notNull().default(false),
  historicalResearch: boolean("historical_research").notNull().default(false),
  modelTraining: boolean("model_training").notNull().default(false),
  effectiveFrom: date("effective_from").notNull(),
  expiresOn: date("expires_on"),
  historicalDataFrom: date("historical_data_from"),
  retentionDays: integer("retention_days"),
  verifiedBy: text("verified_by"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const marketIngestionJob = pgTable("market_ingestion_job", {
  id: text("id").primaryKey(),
  sourceId: text("source_id").notNull().references(() => marketDataSource.id, { onDelete: "restrict" }),
  purpose: text("purpose").notNull(),
  status: text("status").notNull().default("queued"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  recordsAccepted: integer("records_accepted").notNull().default(0),
  recordsRejected: integer("records_rejected").notNull().default(0),
  failureCode: text("failure_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("market_ingestion_job_source_created_idx").on(table.sourceId, table.createdAt),
  unique("market_ingestion_job_id_source_unique").on(table.id, table.sourceId),
]);

export const security = pgTable("security", {
  id: text("id").primaryKey(),
  exchange: text("exchange").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const securityMasterHistory = pgTable("security_master_history", {
  id: text("id").primaryKey(),
  securityId: text("security_id").notNull().references(() => security.id, { onDelete: "restrict" }),
  sourceId: text("source_id").notNull().references(() => marketDataSource.id, { onDelete: "restrict" }),
  providerInstrumentId: text("provider_instrument_id").notNull(),
  symbol: text("symbol").notNull(),
  companyName: text("company_name").notNull(),
  isin: text("isin"),
  listingStatus: text("listing_status").notNull(),
  validFrom: date("valid_from").notNull(),
  validTo: date("valid_to"),
  sourceVersion: text("source_version").notNull(),
  retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull(),
}, (table) => [
  index("security_master_history_security_valid_idx").on(table.securityId, table.validFrom, table.validTo),
  index("security_master_history_symbol_valid_idx").on(table.symbol, table.validFrom, table.validTo),
  unique("security_master_history_provider_identity_unique").on(table.sourceId, table.providerInstrumentId, table.validFrom),
]);

export const marketDailyBar = pgTable("market_daily_bar", {
  id: text("id").primaryKey(),
  securityId: text("security_id").notNull().references(() => security.id, { onDelete: "restrict" }),
  sourceId: text("source_id").notNull().references(() => marketDataSource.id, { onDelete: "restrict" }),
  ingestionJobId: text("ingestion_job_id").notNull().references(() => marketIngestionJob.id, { onDelete: "restrict" }),
  providerInstrumentId: text("provider_instrument_id").notNull(),
  tradingDate: date("trading_date").notNull(),
  open: numeric("open", { precision: 18, scale: 6 }).notNull(),
  high: numeric("high", { precision: 18, scale: 6 }).notNull(),
  low: numeric("low", { precision: 18, scale: 6 }).notNull(),
  close: numeric("close", { precision: 18, scale: 6 }).notNull(),
  volume: bigint("volume", { mode: "bigint" }).notNull(),
  currency: text("currency").notNull(),
  adjustmentBasis: text("adjustment_basis").notNull(),
  sourceVersion: text("source_version").notNull(),
  retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull(),
  supersedesBarId: text("supersedes_bar_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({
    name: "market_daily_bar_supersedes_fk",
    columns: [table.supersedesBarId],
    foreignColumns: [table.id],
  }),
  foreignKey({
    name: "market_daily_bar_job_source_fk",
    columns: [table.ingestionJobId, table.sourceId],
    foreignColumns: [marketIngestionJob.id, marketIngestionJob.sourceId],
  }),
  index("market_daily_bar_security_date_idx").on(table.securityId, table.tradingDate),
  unique("market_daily_bar_source_observation_version_unique").on(table.sourceId, table.providerInstrumentId, table.tradingDate, table.adjustmentBasis, table.sourceVersion),
]);

export const newsSource = pgTable("news_source", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  agreementId: text("agreement_id").notNull().unique(),
  storeMetadata: boolean("store_metadata").notNull().default(false),
  displayHeadline: boolean("display_headline").notNull().default(false),
  summarize: boolean("summarize").notNull().default(false),
  activeFrom: date("active_from").notNull(),
  expiresOn: date("expires_on"),
  retainDays: integer("retain_days"),
  verifiedBy: text("verified_by"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const newsIngestionJob = pgTable("news_ingestion_job", {
  id: text("id").primaryKey(),
  sourceId: text("source_id").notNull().references(() => newsSource.id, { onDelete: "restrict" }),
  status: text("status").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  recordsAccepted: integer("records_accepted").notNull().default(0),
  failureCode: text("failure_code"),
}, (table) => [unique("news_ingestion_job_id_source_unique").on(table.id, table.sourceId)]);

export const newsStory = pgTable("news_story", {
  id: text("id").primaryKey(),
  canonicalUrl: text("canonical_url").notNull().unique(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

export const newsArticle = pgTable("news_article", {
  id: text("id").primaryKey(),
  storyId: text("story_id").notNull().references(() => newsStory.id, { onDelete: "restrict" }),
  sourceId: text("source_id").notNull().references(() => newsSource.id, { onDelete: "restrict" }),
  ingestionJobId: text("ingestion_job_id").notNull().references(() => newsIngestionJob.id, { onDelete: "restrict" }),
  providerArticleId: text("provider_article_id").notNull(),
  canonicalUrl: text("canonical_url").notNull(),
  headline: text("headline").notNull(),
  publisher: text("publisher").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
  ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull(),
  language: text("language").notNull(),
  sourceVersion: text("source_version").notNull(),
}, (table) => [
  foreignKey({ name: "news_article_job_source_fk", columns: [table.ingestionJobId, table.sourceId],
    foreignColumns: [newsIngestionJob.id, newsIngestionJob.sourceId] }),
  index("news_article_published_idx").on(table.publishedAt),
  unique("news_article_provider_id_unique").on(table.sourceId, table.providerArticleId),
  unique("news_article_source_url_unique").on(table.sourceId, table.canonicalUrl),
]);

export const newsEvent = pgTable("news_event", {
  id: text("id").primaryKey(),
  eventKey: text("event_key").notNull().unique(),
  title: text("title").notNull(),
  category: text("category").notNull(),
  region: text("region").notNull(),
  eventAt: timestamp("event_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
  direction: text("direction").notNull(),
  explanation: text("explanation").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("news_event_published_idx").on(table.publishedAt)]);

export const newsEventEvidence = pgTable("news_event_evidence", {
  id: text("id").primaryKey(),
  eventId: text("event_id").notNull().references(() => newsEvent.id, { onDelete: "cascade" }),
  articleId: text("article_id").notNull().references(() => newsArticle.id, { onDelete: "restrict" }),
  evidenceKind: text("evidence_kind").notNull(),
  claim: text("claim").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [unique("news_event_evidence_unique").on(table.eventId, table.articleId)]);

export const newsEventEntity = pgTable("news_event_entity", {
  id: text("id").primaryKey(),
  eventId: text("event_id").notNull().references(() => newsEvent.id, { onDelete: "cascade" }),
  entityType: text("entity_type").notNull(),
  entityKey: text("entity_key").notNull(),
  entityName: text("entity_name").notNull(),
  confidence: numeric("confidence", { precision: 5, scale: 4 }).notNull(),
  provenance: text("provenance").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [unique("news_event_entity_unique").on(table.eventId, table.entityType, table.entityKey)]);

export const assistantConversation = pgTable("assistant_conversation", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("assistant_conversation_owner_idx").on(table.ownerUserId, table.updatedAt),
  unique("assistant_conversation_id_owner_unique").on(table.id, table.ownerUserId),
]);

export const assistantMessage = pgTable("assistant_message", {
  id: text("id").primaryKey(),
  conversationId: text("conversation_id").notNull(),
  ownerUserId: text("owner_user_id").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  citationsJson: text("citations_json"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({
    name: "assistant_message_owner_fk",
    columns: [table.conversationId, table.ownerUserId],
    foreignColumns: [assistantConversation.id, assistantConversation.ownerUserId],
  }).onDelete("cascade"),
  index("assistant_message_conv_idx").on(table.conversationId, table.createdAt),
]);

export const taxRuleSnapshot = pgTable("tax_rule_snapshot", {
  id: text("id").primaryKey(),
  ruleVersion: text("rule_version").notNull(),
  effectiveFrom: date("effective_from").notNull(),
  reviewedOn: date("reviewed_on").notNull(),
  status: text("status").notNull(),
  sourceChecksJson: text("source_checks_json").notNull(),
  rulesPayloadJson: text("rules_payload_json").notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("tax_rule_snapshot_checked_idx").on(table.checkedAt)]);
