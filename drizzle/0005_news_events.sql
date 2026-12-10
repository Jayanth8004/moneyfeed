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
