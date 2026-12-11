import { db } from "@backend/db";
import { createTaxRecordsApi } from "@backend/lib/tax-records-api";
import { requireUser } from "@backend/lib/require-user";

const api = createTaxRecordsApi({ database: db, resolveUser: requireUser });
export const GET = api.GET;
