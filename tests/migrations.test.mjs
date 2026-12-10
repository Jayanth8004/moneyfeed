import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("migration runner reports a safe configuration message without a database URL", () => {
  const result = spawnSync(process.execPath, [join(root, "scripts", "migrate.mjs")], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: "" },
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Database migrations require DATABASE_URL\./);
  assert.doesNotMatch(result.stderr, /node_modules|\\src\\|stack trace/i);
});
