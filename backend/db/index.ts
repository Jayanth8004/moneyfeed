import "server-only";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import * as schema from "./schema";

type AppDatabase = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __moneyfeedPgClient?: ReturnType<typeof postgres>;
  __moneyfeedPgliteClient?: PGlite;
  __moneyfeedPgliteReady?: Promise<void>;
  __moneyfeedDb?: AppDatabase;
};

async function applyLocalPgliteMigrations(client: PGlite) {
  await client.waitReady;
  await client.exec(`
    CREATE TABLE IF NOT EXISTS "_moneyfeed_migrations" (
      "id" text PRIMARY KEY,
      "applied_at" timestamptz NOT NULL DEFAULT now()
    );
  `);
  const migrationDir = join(/*turbopackIgnore: true*/ process.cwd(), "drizzle");
  const files = readdirSync(migrationDir)
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();

  for (const file of files) {
    const existing = await client.query<{ id: string }>(
      'SELECT "id" FROM "_moneyfeed_migrations" WHERE "id" = $1',
      [file],
    );
    if (existing.rows.length > 0) continue;
    const sqlText = readFileSync(join(migrationDir, file), "utf8").replaceAll("--> statement-breakpoint", "");
    await client.exec("BEGIN");
    try {
      await client.exec(sqlText);
      await client.query('INSERT INTO "_moneyfeed_migrations" ("id") VALUES ($1)', [file]);
      await client.exec("COMMIT");
    } catch (error) {
      await client.exec("ROLLBACK");
      throw error;
    }
  }
}

function resolvePgliteDirectory(spec: string): string {
  const target = spec.slice("pglite://".length).trim();
  if (!target || target === "local") {
    // Store local embedded DB outside OneDrive/cloud-synced folders to prevent page-file locks.
    const base = process.env.LOCALAPPDATA || tmpdir();
    return join(base, "moneyfeed", "pglite-db");
  }
  return resolve(/*turbopackIgnore: true*/ process.cwd(), target);
}

function createDatabase(): AppDatabase | null {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return null;

  if (globalForDb.__moneyfeedDb) {
    return globalForDb.__moneyfeedDb;
  }

  if (connectionString.startsWith("pglite://")) {
    if (process.env.NEXT_PHASE === "phase-production-build") {
      return null;
    }
    const dataDir = resolvePgliteDirectory(connectionString);
    mkdirSync(dataDir, { recursive: true });
    const client = globalForDb.__moneyfeedPgliteClient ?? new PGlite(dataDir);
    if (!globalForDb.__moneyfeedPgliteClient) {
      globalForDb.__moneyfeedPgliteClient = client;
      globalForDb.__moneyfeedPgliteReady = applyLocalPgliteMigrations(client).catch((err) => {
        console.error("Local PGlite migration failed", err);
        throw err;
      });
    }
    const instance = drizzlePglite(client, { schema }) as unknown as AppDatabase;
    globalForDb.__moneyfeedDb = instance;
    return instance;
  }

  const isPooler =
    connectionString.includes("pooler.supabase.com") || /:6543(?:[/?]|$)/.test(connectionString);
  const pgClient =
    globalForDb.__moneyfeedPgClient ??
    postgres(connectionString, {
      max: 5,
      idle_timeout: 20,
      prepare: !isPooler,
    });
  globalForDb.__moneyfeedPgClient = pgClient;
  const instance = drizzle(pgClient, { schema });
  globalForDb.__moneyfeedDb = instance;
  return instance;
}

export const db: AppDatabase | null = createDatabase();
export const dbReady: Promise<void> = globalForDb.__moneyfeedPgliteReady ?? Promise.resolve();
