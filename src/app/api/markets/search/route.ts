import { db } from "@/db";
import { createSecuritySearchApi } from "@/lib/security-search-api";
import { trustedClientAddress } from "@/lib/trusted-client-address";

const headerName = process.env.AUTH_CLIENT_IP_HEADER;
const api = createSecuritySearchApi({ database: db, rateLimitSecret: process.env.BETTER_AUTH_SECRET,
  clientAddress: (request) => {
    return trustedClientAddress(request.headers, headerName, process.env.NODE_ENV === "production");
  },
});
export const GET = api.GET;
