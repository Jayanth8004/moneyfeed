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
