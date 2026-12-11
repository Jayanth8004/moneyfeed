import { db } from "@backend/db";
import { authorizedScheduledJob } from "@backend/lib/scheduled-job-auth";
import { purgeExpiredPublicRateLimits } from "@backend/lib/api-rate-limit";
import { purgeExpiredNews } from "@backend/news/retention";
import { syncOfficialTaxSources } from "@backend/tax/rule-registry";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  if (!authorizedScheduledJob(request, process.env.MAINTENANCE_CRON_SECRET)) {
    return Response.json({ error: "Unauthorized." }, { status: 401, headers });
  }
  if (!db) return Response.json({ error: "Database unavailable." }, { status: 503, headers });
  try {
    const now = new Date();
    await purgeExpiredPublicRateLimits(db, now);
    const news = await purgeExpiredNews(db, now);
    const taxSync = await syncOfficialTaxSources(db);
    return Response.json({ status: "complete", news, taxMonitorStatus: taxSync.monitorStatus }, { headers });
  } catch {
    return Response.json({ error: "Maintenance is temporarily unavailable." }, { status: 503, headers });
  }
}
