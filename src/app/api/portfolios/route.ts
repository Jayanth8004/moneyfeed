import { db } from "@backend/db";
import { createCollectionApi } from "@backend/lib/collection-api";
import { isResponse, requireUser } from "@backend/lib/require-user";

const api = createCollectionApi({
  kind: "portfolio",
  database: db,
  expectedOrigin: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin,
  resolveUser: async (request) => {
    const user = await requireUser(request);
    return isResponse(user) ? { response: user.response } : { userId: user.userId };
  },
});

export const GET = api.GET;
export const POST = api.POST;
