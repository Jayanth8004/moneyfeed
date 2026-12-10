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
