-- Moneyfeed full PostgreSQL / Supabase schema (migrations 0000 through 0010)
-- Paste into Supabase Dashboard -> SQL Editor -> Run.

CREATE TABLE IF NOT EXISTS "_moneyfeed_migrations" (
  "id" text PRIMARY KEY,
  "applied_at" timestamptz NOT NULL DEFAULT now()
);

-- === 0000_brief_solo.sql ===
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "rateLimit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"lastRequest" bigint NOT NULL,
	CONSTRAINT "rateLimit_key_unique" UNIQUE("key")
);

CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);

CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);

CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0000_brief_solo.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0001_user_collections.sql ===
CREATE TABLE "watchlist" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "name" text NOT NULL CHECK (char_length("name") BETWEEN 1 AND 80),
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "watchlist_owner_name_unique" UNIQUE ("owner_user_id", "name")
);
CREATE INDEX "watchlist_owner_user_id_idx" ON "watchlist" ("owner_user_id");

CREATE TABLE "portfolio" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "name" text NOT NULL CHECK (char_length("name") BETWEEN 1 AND 80),
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_owner_name_unique" UNIQUE ("owner_user_id", "name")
);
CREATE INDEX "portfolio_owner_user_id_idx" ON "portfolio" ("owner_user_id");
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0001_user_collections.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0002_market_data_persistence.sql ===
CREATE TABLE "market_data_source" (
  "id" text PRIMARY KEY NOT NULL,
  "provider" text NOT NULL CHECK (char_length("provider") BETWEEN 1 AND 160),
  "agreement_id" text NOT NULL UNIQUE CHECK (char_length("agreement_id") BETWEEN 1 AND 240),
  "exchanges" text[] NOT NULL CHECK (cardinality("exchanges") > 0),
  "permitted_fields" text[] NOT NULL DEFAULT '{}',
  "display_to_users" boolean NOT NULL DEFAULT false,
  "redistribution" boolean NOT NULL DEFAULT false,
  "historical_research" boolean NOT NULL DEFAULT false,
  "model_training" boolean NOT NULL DEFAULT false,
  "effective_from" date NOT NULL,
  "expires_on" date,
  "historical_data_from" date,
  "retention_days" integer CHECK ("retention_days" IS NULL OR "retention_days" > 0),
  "verified_by" text,
  "verified_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CHECK ("expires_on" IS NULL OR "expires_on" >= "effective_from")
);

CREATE TABLE "market_ingestion_job" (
  "id" text PRIMARY KEY NOT NULL,
  "source_id" text NOT NULL REFERENCES "market_data_source"("id") ON DELETE RESTRICT,
  "purpose" text NOT NULL CHECK ("purpose" IN ('user_display', 'historical_research', 'model_training')),
  "status" text NOT NULL DEFAULT 'queued' CHECK ("status" IN ('queued', 'running', 'succeeded', 'partial', 'failed')),
  "start_date" date NOT NULL,
  "end_date" date NOT NULL,
  "started_at" timestamptz,
  "finished_at" timestamptz,
  "records_accepted" integer NOT NULL DEFAULT 0 CHECK ("records_accepted" >= 0),
  "records_rejected" integer NOT NULL DEFAULT 0 CHECK ("records_rejected" >= 0),
  "failure_code" text CHECK ("failure_code" IS NULL OR char_length("failure_code") <= 120),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CHECK ("end_date" >= "start_date"),
  CHECK (("status" IN ('queued', 'running') AND "finished_at" IS NULL) OR ("status" IN ('succeeded', 'partial', 'failed') AND "finished_at" IS NOT NULL))
);
CREATE INDEX "market_ingestion_job_source_created_idx" ON "market_ingestion_job" ("source_id", "created_at");
ALTER TABLE "market_ingestion_job" ADD CONSTRAINT "market_ingestion_job_id_source_unique" UNIQUE ("id", "source_id");

CREATE TABLE "security" (
  "id" text PRIMARY KEY NOT NULL,
  "exchange" text NOT NULL CHECK ("exchange" = 'NSE'),
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "security_master_history" (
  "id" text PRIMARY KEY NOT NULL,
  "security_id" text NOT NULL REFERENCES "security"("id") ON DELETE RESTRICT,
  "source_id" text NOT NULL REFERENCES "market_data_source"("id") ON DELETE RESTRICT,
  "provider_instrument_id" text NOT NULL CHECK (char_length("provider_instrument_id") BETWEEN 1 AND 120),
  "symbol" text NOT NULL CHECK ("symbol" ~ '^[A-Z0-9][A-Z0-9.&_-]{0,31}$'),
  "company_name" text NOT NULL CHECK (char_length("company_name") BETWEEN 1 AND 200),
  "isin" text CHECK ("isin" IS NULL OR "isin" ~ '^IN[A-Z0-9]{10}$'),
  "listing_status" text NOT NULL CHECK ("listing_status" IN ('ACTIVE', 'INACTIVE')),
  "valid_from" date NOT NULL,
  "valid_to" date,
  "source_version" text NOT NULL CHECK (char_length("source_version") BETWEEN 1 AND 160),
  "retrieved_at" timestamptz NOT NULL,
  CHECK ("valid_to" IS NULL OR "valid_to" >= "valid_from"),
  UNIQUE ("source_id", "provider_instrument_id", "valid_from")
);
CREATE INDEX "security_master_history_security_valid_idx" ON "security_master_history" ("security_id", "valid_from", "valid_to");
CREATE INDEX "security_master_history_symbol_valid_idx" ON "security_master_history" ("symbol", "valid_from", "valid_to");

CREATE TABLE "market_daily_bar" (
  "id" text PRIMARY KEY NOT NULL,
  "security_id" text NOT NULL REFERENCES "security"("id") ON DELETE RESTRICT,
  "source_id" text NOT NULL REFERENCES "market_data_source"("id") ON DELETE RESTRICT,
  "ingestion_job_id" text NOT NULL REFERENCES "market_ingestion_job"("id") ON DELETE RESTRICT,
  "provider_instrument_id" text NOT NULL CHECK (char_length("provider_instrument_id") BETWEEN 1 AND 120),
  "trading_date" date NOT NULL,
  "open" numeric(18, 6) NOT NULL CHECK ("open" > 0),
  "high" numeric(18, 6) NOT NULL CHECK ("high" > 0),
  "low" numeric(18, 6) NOT NULL CHECK ("low" > 0),
  "close" numeric(18, 6) NOT NULL CHECK ("close" > 0),
  "volume" bigint NOT NULL CHECK ("volume" >= 0),
  "currency" text NOT NULL CHECK ("currency" = 'INR'),
  "adjustment_basis" text NOT NULL CHECK ("adjustment_basis" IN ('unadjusted', 'split_adjusted', 'total_return')),
  "source_version" text NOT NULL CHECK (char_length("source_version") BETWEEN 1 AND 160),
  "retrieved_at" timestamptz NOT NULL,
  "supersedes_bar_id" text REFERENCES "market_daily_bar"("id") ON DELETE RESTRICT,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY ("ingestion_job_id", "source_id") REFERENCES "market_ingestion_job"("id", "source_id") ON DELETE RESTRICT,
  CHECK ("low" <= "open" AND "low" <= "close" AND "low" <= "high"),
  CHECK ("high" >= "open" AND "high" >= "close"),
  UNIQUE ("source_id", "provider_instrument_id", "trading_date", "adjustment_basis", "source_version")
);
CREATE INDEX "market_daily_bar_security_date_idx" ON "market_daily_bar" ("security_id", "trading_date");
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0002_market_data_persistence.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0003_user_preferences.sql ===
CREATE TABLE "user_preference" (
  "user_id" text PRIMARY KEY NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "theme" text NOT NULL DEFAULT 'system' CHECK ("theme" IN ('light', 'dark', 'system')),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0003_user_preferences.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0004_news_ingestion.sql ===
CREATE TABLE "news_source" (
  "id" text PRIMARY KEY NOT NULL,
  "provider" text NOT NULL CHECK (char_length("provider") BETWEEN 1 AND 160),
  "agreement_id" text NOT NULL UNIQUE CHECK (char_length("agreement_id") BETWEEN 1 AND 240),
  "store_metadata" boolean NOT NULL DEFAULT false,
  "display_headline" boolean NOT NULL DEFAULT false,
  "summarize" boolean NOT NULL DEFAULT false,
  "active_from" date NOT NULL,
  "expires_on" date,
  "retain_days" integer CHECK ("retain_days" IS NULL OR "retain_days" > 0),
  "verified_by" text,
  "verified_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CHECK ("expires_on" IS NULL OR "expires_on" >= "active_from")
);

CREATE TABLE "news_ingestion_job" (
  "id" text PRIMARY KEY NOT NULL,
  "source_id" text NOT NULL REFERENCES "news_source"("id") ON DELETE RESTRICT,
  "status" text NOT NULL CHECK ("status" IN ('running', 'succeeded', 'failed')),
  "started_at" timestamptz NOT NULL,
  "finished_at" timestamptz,
  "records_accepted" integer NOT NULL DEFAULT 0 CHECK ("records_accepted" >= 0),
  "failure_code" text,
  CONSTRAINT "news_ingestion_job_id_source_unique" UNIQUE ("id", "source_id")
);

CREATE TABLE "news_story" (
  "id" text PRIMARY KEY NOT NULL,
  "canonical_url" text NOT NULL UNIQUE CHECK (char_length("canonical_url") BETWEEN 1 AND 2048),
  "first_seen_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "news_article" (
  "id" text PRIMARY KEY NOT NULL,
  "story_id" text NOT NULL REFERENCES "news_story"("id") ON DELETE RESTRICT,
  "source_id" text NOT NULL REFERENCES "news_source"("id") ON DELETE RESTRICT,
  "ingestion_job_id" text NOT NULL,
  "provider_article_id" text NOT NULL CHECK (char_length("provider_article_id") BETWEEN 1 AND 240),
  "canonical_url" text NOT NULL CHECK (char_length("canonical_url") BETWEEN 1 AND 2048),
  "headline" text NOT NULL CHECK (char_length("headline") BETWEEN 1 AND 500),
  "publisher" text NOT NULL CHECK (char_length("publisher") BETWEEN 1 AND 160),
  "published_at" timestamptz NOT NULL,
  "ingested_at" timestamptz NOT NULL,
  "language" text NOT NULL CHECK ("language" ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
  "source_version" text NOT NULL CHECK (char_length("source_version") BETWEEN 1 AND 160),
  FOREIGN KEY ("ingestion_job_id", "source_id") REFERENCES "news_ingestion_job"("id", "source_id") ON DELETE RESTRICT,
  CONSTRAINT "news_article_provider_id_unique" UNIQUE ("source_id", "provider_article_id"),
  CONSTRAINT "news_article_source_url_unique" UNIQUE ("source_id", "canonical_url"),
  CHECK ("published_at" <= "ingested_at")
);
CREATE INDEX "news_article_published_idx" ON "news_article" ("published_at");
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0004_news_ingestion.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0005_news_events.sql ===
CREATE TABLE "news_event" (
  "id" text PRIMARY KEY NOT NULL,
  "event_key" text NOT NULL UNIQUE CHECK ("event_key" ~ '^[a-z0-9][a-z0-9._:-]{0,119}$'),
  "title" text NOT NULL CHECK (char_length("title") BETWEEN 1 AND 300),
  "category" text NOT NULL CHECK ("category" IN ('company','earnings','merger_acquisition','regulation','government_policy','central_bank','inflation','employment','gdp','trade','tariffs','sanctions','geopolitics','supply_chain','crude_oil','natural_gas','gold','metals','currency','technology','sector')),
  "region" text NOT NULL CHECK (char_length("region") BETWEEN 1 AND 120),
  "event_at" timestamptz,
  "published_at" timestamptz NOT NULL,
  "direction" text NOT NULL CHECK ("direction" IN ('positive','negative','mixed','unknown')),
  "explanation" text NOT NULL CHECK (char_length("explanation") BETWEEN 1 AND 2000),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "news_event_published_idx" ON "news_event" ("published_at");

CREATE TABLE "news_event_evidence" (
  "id" text PRIMARY KEY NOT NULL,
  "event_id" text NOT NULL REFERENCES "news_event"("id") ON DELETE CASCADE,
  "article_id" text NOT NULL REFERENCES "news_article"("id") ON DELETE RESTRICT,
  "evidence_kind" text NOT NULL CHECK ("evidence_kind" IN ('reported_fact','model_inference','analyst_explanation')),
  "claim" text NOT NULL CHECK (char_length("claim") BETWEEN 1 AND 1000),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("event_id", "article_id")
);

CREATE TABLE "news_event_entity" (
  "id" text PRIMARY KEY NOT NULL,
  "event_id" text NOT NULL REFERENCES "news_event"("id") ON DELETE CASCADE,
  "entity_type" text NOT NULL CHECK ("entity_type" IN ('security','company','sector','commodity','currency','country','region')),
  "entity_key" text NOT NULL CHECK (char_length("entity_key") BETWEEN 1 AND 160),
  "entity_name" text NOT NULL CHECK (char_length("entity_name") BETWEEN 1 AND 200),
  "confidence" numeric(5,4) NOT NULL CHECK ("confidence" >= 0 AND "confidence" <= 1),
  "provenance" text NOT NULL CHECK (char_length("provenance") BETWEEN 1 AND 1000),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("event_id", "entity_type", "entity_key")
);
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0005_news_events.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0006_portfolio_lots.sql ===
ALTER TABLE "portfolio" ADD CONSTRAINT "portfolio_id_owner_unique" UNIQUE ("id", "owner_user_id");

CREATE TABLE "portfolio_lot" (
  "id" text PRIMARY KEY NOT NULL,
  "portfolio_id" text NOT NULL,
  "owner_user_id" text NOT NULL,
  "isin" text NOT NULL CHECK ("isin" ~ '^IN[A-Z0-9]{9}[0-9]$'),
  "issuer_label" text NOT NULL CHECK (char_length("issuer_label") BETWEEN 1 AND 120),
  "acquired_on" date NOT NULL,
  "quantity" integer NOT NULL CHECK ("quantity" > 0),
  "unit_cost_rupees" numeric(16,2) NOT NULL CHECK ("unit_cost_rupees" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_lot_portfolio_owner_fk" FOREIGN KEY ("portfolio_id", "owner_user_id")
    REFERENCES "portfolio"("id", "owner_user_id") ON DELETE CASCADE
);
CREATE INDEX "portfolio_lot_owner_portfolio_idx" ON "portfolio_lot" ("owner_user_id", "portfolio_id", "acquired_on");
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0006_portfolio_lots.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0007_portfolio_sales.sql ===
ALTER TABLE "portfolio_lot" ADD CONSTRAINT "portfolio_lot_identity_owner_unique"
  UNIQUE ("id", "portfolio_id", "owner_user_id");

CREATE TABLE "portfolio_lot_sale" (
  "id" text PRIMARY KEY NOT NULL,
  "lot_id" text NOT NULL,
  "portfolio_id" text NOT NULL,
  "owner_user_id" text NOT NULL,
  "sold_on" date NOT NULL,
  "quantity" integer NOT NULL CHECK ("quantity" > 0),
  "unit_sale_price_rupees" numeric(16,2) NOT NULL CHECK ("unit_sale_price_rupees" >= 0),
  "transfer_expenses_rupees" numeric(16,2) NOT NULL CHECK ("transfer_expenses_rupees" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_lot_sale_lot_owner_fk" FOREIGN KEY ("lot_id", "portfolio_id", "owner_user_id")
    REFERENCES "portfolio_lot"("id", "portfolio_id", "owner_user_id") ON DELETE RESTRICT
);
CREATE INDEX "portfolio_lot_sale_owner_portfolio_idx" ON "portfolio_lot_sale" ("owner_user_id", "portfolio_id", "sold_on");
CREATE INDEX "portfolio_lot_sale_lot_idx" ON "portfolio_lot_sale" ("lot_id");
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0007_portfolio_sales.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0008_sale_account_deletion.sql ===
ALTER TABLE "portfolio_lot_sale" DROP CONSTRAINT "portfolio_lot_sale_lot_owner_fk";
ALTER TABLE "portfolio_lot_sale" ADD CONSTRAINT "portfolio_lot_sale_lot_owner_fk"
  FOREIGN KEY ("lot_id", "portfolio_id", "owner_user_id")
  REFERENCES "portfolio_lot"("id", "portfolio_id", "owner_user_id") ON DELETE CASCADE;
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0008_sale_account_deletion.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0009_watchlist_items.sql ===
ALTER TABLE "watchlist" ADD CONSTRAINT "watchlist_id_owner_unique" UNIQUE ("id", "owner_user_id");

CREATE TABLE "watchlist_item" (
  "id" text PRIMARY KEY,
  "watchlist_id" text NOT NULL,
  "owner_user_id" text NOT NULL,
  "isin" text NOT NULL,
  "issuer_label" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "watchlist_item_owner_fk" FOREIGN KEY ("watchlist_id", "owner_user_id")
    REFERENCES "watchlist" ("id", "owner_user_id") ON DELETE CASCADE,
  CONSTRAINT "watchlist_item_isin_unique" UNIQUE ("watchlist_id", "isin"),
  CONSTRAINT "watchlist_item_isin_format" CHECK ("isin" ~ '^IN[A-Z0-9]{9}[0-9]$'),
  CONSTRAINT "watchlist_item_issuer_length" CHECK (char_length("issuer_label") BETWEEN 1 AND 120)
);

CREATE INDEX "watchlist_item_owner_idx" ON "watchlist_item" ("owner_user_id", "watchlist_id");
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0009_watchlist_items.sql') ON CONFLICT ("id") DO NOTHING;

-- === 0010_assistant_and_tax_rules.sql ===
CREATE TABLE "assistant_conversation" (
  "id" text PRIMARY KEY,
  "owner_user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "assistant_conversation_id_owner_unique" UNIQUE ("id", "owner_user_id"),
  CONSTRAINT "assistant_conversation_title_length" CHECK (char_length("title") BETWEEN 1 AND 120)
);

CREATE INDEX "assistant_conversation_owner_idx" ON "assistant_conversation" ("owner_user_id", "updated_at");

CREATE TABLE "assistant_message" (
  "id" text PRIMARY KEY,
  "conversation_id" text NOT NULL,
  "owner_user_id" text NOT NULL,
  "role" text NOT NULL,
  "content" text NOT NULL,
  "citations_json" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "assistant_message_owner_fk" FOREIGN KEY ("conversation_id", "owner_user_id")
    REFERENCES "assistant_conversation" ("id", "owner_user_id") ON DELETE CASCADE,
  CONSTRAINT "assistant_message_role_check" CHECK ("role" IN ('user', 'assistant'))
);

CREATE INDEX "assistant_message_conv_idx" ON "assistant_message" ("conversation_id", "created_at");

CREATE TABLE "tax_rule_snapshot" (
  "id" text PRIMARY KEY,
  "rule_version" text NOT NULL,
  "effective_from" date NOT NULL,
  "reviewed_on" date NOT NULL,
  "status" text NOT NULL,
  "source_checks_json" text NOT NULL,
  "rules_payload_json" text NOT NULL,
  "checked_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tax_rule_snapshot_status_check" CHECK ("status" IN ('verified_match', 'change_detected', 'fetch_error'))
);

CREATE INDEX "tax_rule_snapshot_checked_idx" ON "tax_rule_snapshot" ("checked_at");
INSERT INTO "_moneyfeed_migrations" ("id") VALUES ('0010_assistant_and_tax_rules.sql') ON CONFLICT ("id") DO NOTHING;

