import { CollectionWorkspace } from "@frontend/components/collection-workspace";
import { validIsin } from "@backend/lib/portfolio-lot-input";

export default async function WatchlistPage({ searchParams }: {
  searchParams: Promise<{ isin?: string | string[]; issuer?: string | string[] }>;
}) {
  const params = await searchParams;
  const isin = typeof params.isin === "string" ? params.isin.trim().toUpperCase() : "";
  const issuer = typeof params.issuer === "string" ? params.issuer.trim() : "";
  const prefill = validIsin(isin) && issuer.length >= 1 && issuer.length <= 120
    ? { isin, issuerLabel: issuer } : undefined;
  return <CollectionWorkspace kind="watchlists" prefill={prefill} />;
}
