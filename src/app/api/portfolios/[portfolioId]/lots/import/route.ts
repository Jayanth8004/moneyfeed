import { db } from "@backend/db";
import { createPortfolioLotImportApi } from "@backend/lib/portfolio-lot-import-api";
import { isResponse, requireUser } from "@backend/lib/require-user";

const api = createPortfolioLotImportApi({
  database: db,
  expectedOrigin: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin,
  resolveUser: async (request) => {
    const user = await requireUser(request);
    return isResponse(user) ? { response: user.response } : { userId: user.userId };
  },
});

export async function POST(request: Request, { params }: { params: Promise<{ portfolioId: string }> }) {
  return api.POST(request, (await params).portfolioId);
}
