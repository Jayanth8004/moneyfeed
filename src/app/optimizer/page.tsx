import { OptimizerWorkspace } from "@frontend/components/optimizer-workspace";

export default async function OptimizerPage({
  searchParams,
}: {
  searchParams: Promise<{ portfolioId?: string | string[] }>;
}) {
  const raw = (await searchParams).portfolioId;
  const portfolioId = typeof raw === "string" ? raw : undefined;
  return <OptimizerWorkspace initialPortfolioId={portfolioId} />;
}
