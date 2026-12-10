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
