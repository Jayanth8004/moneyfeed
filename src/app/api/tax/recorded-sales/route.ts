import { db } from "@/db";
import { createTaxRecordsApi } from "@/lib/tax-records-api";
import { requireUser } from "@/lib/require-user";

const api = createTaxRecordsApi({ database: db, resolveUser: requireUser });
export const GET = api.GET;
