import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { createCollectionApi } from "../backend/lib/collection-api.ts";
import * as schema from "../backend/db/schema.ts";
import { createMoneyfeedAuth } from "../backend/lib/create-auth.ts";
import { createPortfolio, createWatchlist, listPortfolios, listWatchlists } from "../backend/lib/user-collections.ts";
import { getTheme, setTheme } from "../backend/lib/user-preferences.ts";

const baseURL = "http://localhost:3000";
const secret = "test-only-secret-not-used-outside-this-isolated-test";

async function createTestDatabase() {
  const client = new PGlite();
  const migrationFiles = (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();
  for (const file of migrationFiles) {
    const migration = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    await client.exec(migration.replaceAll("--> statement-breakpoint", ""));
  }
  const database = drizzle(client, { schema });
  const auth = createMoneyfeedAuth(database, { secret, baseURL, sendEmail: async () => {} });
  return { client, database, auth };
}

async function createUser(auth, email, name) {
  const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL, "x-forwarded-for": "203.0.113.20" },
    body: JSON.stringify({ email, name, password: "Correct-Horse-Battery-12!" }),
  }));
  assert.equal(response.status, 200, await response.clone().text());
  const cookie = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const sessionResponse = await auth.handler(new Request(`${baseURL}/api/auth/get-session`, {
    headers: { cookie, origin: baseURL, "x-forwarded-for": "203.0.113.20" },
  }));
  assert.equal(sessionResponse.status, 200);
  return { id: (await sessionResponse.json()).user.id, cookie };
}

test("watchlists and portfolios remain isolated by authenticated owner", async (t) => {
  const { client, database, auth } = await createTestDatabase();
  t.after(() => client.close());

  const firstUserId = await createUser(auth, "owner-one@example.test", "Owner One");
  const secondUserId = await createUser(auth, "owner-two@example.test", "Owner Two");

  await createWatchlist(database, firstUserId.id, "Long term");
  await createWatchlist(database, firstUserId.id, "Research");
  await createWatchlist(database, secondUserId.id, "Long term");
  await createPortfolio(database, firstUserId.id, "Retirement");
  await createPortfolio(database, secondUserId.id, "Retirement");

  assert.deepEqual((await listWatchlists(database, firstUserId.id)).map(({ name }) => name), ["Long term", "Research"]);
  assert.deepEqual((await listWatchlists(database, secondUserId.id)).map(({ name }) => name), ["Long term"]);
  assert.deepEqual((await listPortfolios(database, firstUserId.id)).map(({ name }) => name), ["Retirement"]);
  assert.deepEqual((await listPortfolios(database, secondUserId.id)).map(({ name }) => name), ["Retirement"]);
});

test("collection names are constrained per owner and by database length rules", async (t) => {
  const { client, database, auth } = await createTestDatabase();
  t.after(() => client.close());
  const firstUserId = await createUser(auth, "owner-one@example.test", "Owner One");
  const secondUserId = await createUser(auth, "owner-two@example.test", "Owner Two");

  await createWatchlist(database, firstUserId.id, "Main");
  await assert.rejects(createWatchlist(database, firstUserId.id, "Main"), (error) => error.cause?.code === "23505");
  await createWatchlist(database, secondUserId.id, "Main");
  await assert.rejects(createPortfolio(database, firstUserId.id, "x".repeat(81)), (error) => error.cause?.code === "23514");
});

test("collection HTTP handlers reject anonymous and cross-origin requests and ignore client owner IDs", async (t) => {
  const { client, database, auth } = await createTestDatabase();
  t.after(() => client.close());
  const firstUser = await createUser(auth, "http-owner@example.test", "HTTP Owner");
  const secondUser = await createUser(auth, "http-other@example.test", "HTTP Other");
  const api = createCollectionApi({
    kind: "watchlist",
    database,
    expectedOrigin: baseURL,
    resolveUser: async (request) => {
      const session = await auth.api.getSession({ headers: request.headers });
      return session ? { userId: session.user.id } : { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
    },
  });

  const anonymous = await api.GET(new Request(`${baseURL}/api/watchlists`));
  assert.equal(anonymous.status, 401);
  const crossOrigin = await api.POST(new Request(`${baseURL}/api/watchlists`, {
    method: "POST",
    headers: { origin: "https://attacker.example", cookie: firstUser.cookie, "content-type": "application/json" },
    body: JSON.stringify({ name: "Blocked" }),
  }));
  assert.equal(crossOrigin.status, 403);

  const oversized = await api.POST(new Request(`${baseURL}/api/watchlists`, {
    method: "POST",
    headers: { origin: baseURL, cookie: firstUser.cookie, "content-type": "application/json" },
    body: JSON.stringify({ name: "Private list", padding: "x".repeat(17_000) }),
  }));
  assert.equal(oversized.status, 413);

  const created = await api.POST(new Request(`${baseURL}/api/watchlists`, {
    method: "POST",
    headers: { origin: baseURL, cookie: firstUser.cookie, "content-type": "application/json" },
    body: JSON.stringify({ name: "Private list", ownerUserId: secondUser.id }),
  }));
  assert.equal(created.status, 201, await created.clone().text());
  const otherUserResponse = await api.GET(new Request(`${baseURL}/api/watchlists`, { headers: { cookie: secondUser.cookie } }));
  assert.deepEqual((await otherUserResponse.json()).watchlists, []);
});

test("theme preferences stay with their authenticated user and reject invalid database values", async (t) => {
  const { client, database, auth } = await createTestDatabase();
  t.after(() => client.close());
  const first = await createUser(auth, "theme-one@example.test", "Theme One");
  const second = await createUser(auth, "theme-two@example.test", "Theme Two");
  assert.equal(await getTheme(database, first.id), "system");
  await setTheme(database, first.id, "dark");
  assert.equal(await getTheme(database, first.id), "dark");
  assert.equal(await getTheme(database, second.id), "system");
  await assert.rejects(client.query("UPDATE user_preference SET theme = 'invalid' WHERE user_id = $1", [first.id]),
    (error) => error.code === "23514");
});
