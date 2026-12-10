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
