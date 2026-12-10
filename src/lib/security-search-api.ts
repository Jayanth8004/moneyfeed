import type { db } from "@/db";
import { searchStoredSecurities } from "@/market/search-stored-securities";

type Database = NonNullable<typeof db>;
const headers = { "Cache-Control": "no-store" };

export function createSecuritySearchApi(options: { database: Database | null; now?: () => Date }) {
  async function GET(request: Request): Promise<Response> {
    if (!options.database) return Response.json({ status: "unavailable", reason: "Security search is not configured yet." },
      { status: 503, headers });
    const query = new URL(request.url).searchParams.get("q") ?? "";
    if (query.trim().length < 2 || query.trim().length > 80)
      return Response.json({ error: "Enter 2 to 80 characters to search." }, { status: 400, headers });
    try {
      const result = await searchStoredSecurities(options.database, query, (options.now ?? (() => new Date()))());
      return Response.json(result, { status: result.status === "ready" ? 200 : 503, headers });
    } catch {
      return Response.json({ status: "unavailable", reason: "Security search is temporarily unavailable." },
        { status: 503, headers });
    }
  }
  return { GET };
}
