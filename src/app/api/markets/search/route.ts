import { db, dbReady } from "@backend/db";
import { createSecuritySearchApi } from "@backend/lib/security-search-api";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { createLiveMarketProvider, getLiveProviderConfig } from "@backend/market/live-provider";

const headerName = process.env.AUTH_CLIENT_IP_HEADER;
const liveConfig = getLiveProviderConfig();
const liveProvider = liveConfig ? createLiveMarketProvider(liveConfig) : null;

const api = createSecuritySearchApi({
  database: db,
  rateLimitSecret: process.env.BETTER_AUTH_SECRET,
  liveProvider,
  clientAddress: (request) =>
    trustedClientAddress(request.headers, headerName, process.env.NODE_ENV === "production"),
});

export async function GET(request: Request): Promise<Response> {
  await dbReady;
  return api.GET(request);
}
