import { db } from "@/db";
import { authorizedScheduledJob } from "@/lib/scheduled-job-auth";
import { purgeExpiredNews } from "@/news/retention";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  if (!authorizedScheduledJob(request, process.env.NEWS_RETENTION_CRON_SECRET)) {
    return Response.json({ error: "Unauthorized." }, { status: 401, headers });
  }
  if (!db) return Response.json({ error: "Database unavailable." }, { status: 503, headers });
  try {
    const result = await purgeExpiredNews(db, new Date());
    return Response.json({ status: "complete", ...result }, { headers });
  } catch {
    return Response.json({ error: "News retention is temporarily unavailable." }, { status: 503, headers });
  }
}
