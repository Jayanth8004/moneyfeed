import { db } from "@backend/db";
import { createPortfolioSaleApi } from "@backend/lib/portfolio-sale-api";
import { isResponse, requireUser } from "@backend/lib/require-user";

const api = createPortfolioSaleApi({
  database: db,
  expectedOrigin: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin,
  resolveUser: async (request) => {
    const user = await requireUser(request);
    return isResponse(user) ? { response: user.response } : { userId: user.userId };
  },
});

type Context = { params: Promise<{ portfolioId: string }> };

export async function GET(request: Request, { params }: Context) {
  return api.GET(request, (await params).portfolioId);
}

export async function POST(request: Request, { params }: Context) {
  return api.POST(request, (await params).portfolioId);
}

export async function DELETE(request: Request, { params }: Context) {
  return api.DELETE(request, (await params).portfolioId);
}
