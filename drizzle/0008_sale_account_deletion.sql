ALTER TABLE "portfolio_lot_sale" DROP CONSTRAINT "portfolio_lot_sale_lot_owner_fk";
ALTER TABLE "portfolio_lot_sale" ADD CONSTRAINT "portfolio_lot_sale_lot_owner_fk"
  FOREIGN KEY ("lot_id", "portfolio_id", "owner_user_id")
  REFERENCES "portfolio_lot"("id", "portfolio_id", "owner_user_id") ON DELETE CASCADE;
