import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function assessDeploymentConfiguration(env, nodeVersion = process.versions.node) {
  const checks = [];
  const add = (name, passed, message) => checks.push({ name, passed, message });
  const [major, minor] = nodeVersion.split(".").map(Number);
  add("Node.js", major > 20 || major === 20 && minor >= 9,
    "Use Node.js 20.9 or newer on the app host.");

  let databaseUrl;
  try { databaseUrl = new URL(env.DATABASE_URL); } catch { /* Missing or invalid database URL. */ }
  add("DATABASE_URL", Boolean(databaseUrl && ["postgres:", "postgresql:"].includes(databaseUrl.protocol)
    && databaseUrl.hostname && databaseUrl.username && databaseUrl.pathname.length > 1),
  "Set a PostgreSQL connection URL with database name and service account. Verify TLS and backups with the host.");

  let appUrl;
  try { appUrl = new URL(env.BETTER_AUTH_URL); } catch { /* Missing or invalid app URL. */ }
  add("BETTER_AUTH_URL", Boolean(appUrl && appUrl.protocol === "https:" && appUrl.hostname
    && appUrl.origin === env.BETTER_AUTH_URL && !appUrl.username && !appUrl.password),
  "Set the exact public HTTPS origin, without a path or trailing slash.");
  add("BETTER_AUTH_SECRET", typeof env.BETTER_AUTH_SECRET === "string" && env.BETTER_AUTH_SECRET.length >= 32,
    "Set a private random secret of at least 32 characters.");
  add("AUTH_CLIENT_IP_HEADER", typeof env.AUTH_CLIENT_IP_HEADER === "string"
    && /^[A-Za-z0-9-]{2,80}$/.test(env.AUTH_CLIENT_IP_HEADER),
  "Set the IP header overwritten by your trusted reverse proxy and block direct app access.");
  add("RESEND_API_KEY", typeof env.RESEND_API_KEY === "string" && env.RESEND_API_KEY.length > 0,
    "Set a private Resend key to make password recovery work.");
  add("AUTH_EMAIL_FROM", typeof env.AUTH_EMAIL_FROM === "string"
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.AUTH_EMAIL_FROM),
  "Set a verified sender address for password recovery.");
  add("MAINTENANCE_CRON_SECRET", typeof env.MAINTENANCE_CRON_SECRET === "string"
    && env.MAINTENANCE_CRON_SECRET.length >= 32,
  "Set a private random secret of at least 32 characters for daily maintenance.");
  return checks;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const checks = assessDeploymentConfiguration(process.env);
  for (const check of checks) console.log(`${check.passed ? "PASS" : "FAIL"} ${check.name}: ${check.message}`);
  console.log("This only checks configuration shape. A live database, email delivery, TLS, backup restore, proxy, and provider-rights check are still required.");
  if (checks.some((check) => !check.passed)) process.exitCode = 1;
}
