import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("Database migrations require DATABASE_URL.");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationDirectory = join(root, "drizzle");
const migrations = (await readdir(migrationDirectory))
  .filter((name) => /^\d+.*\.sql$/.test(name))
  .sort();
const sql = postgres(connectionString, { max: 1, connect_timeout: 10 });

try {
  await sql.begin(async (transaction) => {
    await transaction`SELECT pg_advisory_xact_lock(hashtext('moneyfeed_schema_migrations'))`;
    await transaction.unsafe(`CREATE TABLE IF NOT EXISTS "_moneyfeed_migrations" (
      "id" text PRIMARY KEY,
      "applied_at" timestamptz NOT NULL DEFAULT now()
    )`);

    for (const migration of migrations) {
      const [alreadyApplied] = await transaction`SELECT 1 FROM "_moneyfeed_migrations" WHERE "id" = ${migration}`;
      if (alreadyApplied) continue;
      const contents = await readFile(join(migrationDirectory, migration), "utf8");
      await transaction.unsafe(contents);
      await transaction`INSERT INTO "_moneyfeed_migrations" ("id") VALUES (${migration})`;
      console.log(`Applied ${migration}`);
    }
  });
} catch {
  console.error("Database migrations failed. Check the database connection and migration state.");
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
