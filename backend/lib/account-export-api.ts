import type { db } from "@backend/db";
import { exportAccountRecords } from "@backend/lib/account-export";

type Database = NonNullable<typeof db>;
type UserResult = { userId: string } | { response: Response };
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function createAccountExportApi(options: {
  database: Database | null;
  expectedOrigin: string;
  resolveUser: (request: Request) => Promise<UserResult>;
  now?: () => Date;
}) {
  async function POST(request: Request): Promise<Response> {
    if (request.headers.get("origin") !== options.expectedOrigin)
      return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
    if (!options.database)
      return Response.json({ error: "Storage is not configured yet." }, { status: 503, headers });
    try {
      const user = await options.resolveUser(request);
      if ("response" in user) return user.response;
      const exported = await exportAccountRecords(options.database, user.userId, (options.now ?? (() => new Date()))());
      return new Response(JSON.stringify(exported, null, 2), { headers: {
        ...headers, "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": "attachment; filename=moneyfeed-records.json",
      } });
    } catch {
      return Response.json({ error: "Account export is temporarily unavailable." }, { status: 500, headers });
    }
  }
  return { POST };
}
