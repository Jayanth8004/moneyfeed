import { db } from "@/db";
import { createSecuritySearchApi } from "@/lib/security-search-api";

const api = createSecuritySearchApi({ database: db });
export const GET = api.GET;
