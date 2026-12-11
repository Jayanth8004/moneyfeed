import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../backend/db/schema.ts";
import { createMoneyfeedAuth } from "../backend/lib/create-auth.ts";
import { createWatchlist } from "../backend/lib/user-collections.ts";
import { createWatchlistItemApi } from "../backend/lib/watchlist-item-api.ts";

const baseURL = "http://localhost:3000";
const input = { isin: "INE002A01018", issuerLabel: "Issuer from my record" };

async function setup() {
  const client = new PGlite();
  const migrations = (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const name of migrations) await client.exec((await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8"))
    .replaceAll("--> statement-breakpoint", ""));
  const database = drizzle(client, { schema });
  const auth = createMoneyfeedAuth(database, { secret: "test-only-secret-not-used-outside-this-isolated-test",
    baseURL, sendEmail: async () => {} });
  const api = createWatchlistItemApi({ database, expectedOrigin: baseURL, resolveUser: async (request) => {
    const session = await auth.api.getSession({ headers: request.headers });
    return session ? { userId: session.user.id } : { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
  } });
  return { client, auth, api };
}

async function signUp(auth, email) {
  const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, { method: "POST",
    headers: { origin: baseURL, "content-type": "application/json", "x-forwarded-for": "203.0.113.20" },
    body: JSON.stringify({ email, name: "Watchlist Owner", password: "Correct-Horse-Battery-12!" }) }));
  assert.equal(response.status, 200);
  const cookie = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
  return { id: session.user.id, cookie };
}

function request(method, cookie, body, origin = baseURL) {
  return new Request(`${baseURL}/api/watchlists/items`, { method,
    headers: { cookie, origin, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}

test("manual watchlist entries are owner-scoped and reject invalid or duplicate ISINs", async (t) => {
  const { client, auth, api } = await setup();
  t.after(() => client.close());
  const owner = await signUp(auth, "watch-entry-owner@example.test");
  const other = await signUp(auth, "watch-entry-other@example.test");
  const database = drizzle(client, { schema });
  const list = await createWatchlist(database, owner.id, "Research");
  const otherList = await createWatchlist(database, other.id, "Research");
  assert.equal((await api.GET(request("GET", ""), list.id)).status, 401);
  assert.equal((await api.GET(request("GET", other.cookie), list.id)).status, 404);
  assert.equal((await api.POST(request("POST", owner.cookie, input, "https://attacker.example"), list.id)).status, 403);
  assert.equal((await api.POST(request("POST", owner.cookie, { ...input, isin: "INE002A01019" }), list.id)).status, 400);
  assert.equal((await api.POST(request("POST", owner.cookie, { ...input, issuerLabel: " " }), list.id)).status, 400);
  const created = await api.POST(request("POST", owner.cookie, { ...input, isin: input.isin.toLowerCase() }), list.id);
  assert.equal(created.status, 201, await created.clone().text());
  const item = (await created.json()).item;
  assert.equal(item.isin, input.isin);
  assert.equal((await api.POST(request("POST", owner.cookie, input), list.id)).status, 409);
  assert.deepEqual((await (await api.GET(request("GET", other.cookie), otherList.id)).json()).items, []);
  assert.equal((await api.DELETE(request("DELETE", other.cookie, { itemId: item.id }), list.id)).status, 404);
  assert.equal((await api.DELETE(request("DELETE", owner.cookie, { itemId: item.id }, "https://attacker.example"), list.id)).status, 403);
  assert.equal((await api.DELETE(request("DELETE", owner.cookie, { itemId: item.id }), list.id)).status, 200);
  assert.deepEqual((await (await api.GET(request("GET", owner.cookie), list.id)).json()).items, []);
});

test("database rejects a watchlist entry tied to a different owner", async (t) => {
  const { client, auth } = await setup();
  t.after(() => client.close());
  const owner = await signUp(auth, "watch-fk-owner@example.test");
  const other = await signUp(auth, "watch-fk-other@example.test");
  const database = drizzle(client, { schema });
  const list = await createWatchlist(database, owner.id, "Research");
  await assert.rejects(client.query(`INSERT INTO watchlist_item (id, watchlist_id, owner_user_id, isin, issuer_label)
    VALUES ($1, $2, $3, $4, $5)`, [crypto.randomUUID(), list.id, other.id, input.isin, input.issuerLabel]),
  (error) => error.code === "23503");
});
