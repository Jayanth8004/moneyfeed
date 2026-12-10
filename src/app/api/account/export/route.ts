import { db } from "@/db";
import { createAccountExportApi } from "@/lib/account-export-api";
import { requireUser } from "@/lib/require-user";

const api = createAccountExportApi({ database: db,
  expectedOrigin: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin,
  resolveUser: requireUser });

export const POST = api.POST;
