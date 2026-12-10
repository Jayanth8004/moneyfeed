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
