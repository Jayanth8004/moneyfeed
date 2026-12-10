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
