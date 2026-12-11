import { db } from "@backend/db";
import { createAccountExportApi } from "@backend/lib/account-export-api";
import { requireUser } from "@backend/lib/require-user";

const api = createAccountExportApi({ database: db,
  expectedOrigin: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin,
  resolveUser: requireUser });

export const POST = api.POST;
