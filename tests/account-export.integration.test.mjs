import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../backend/db/schema.ts";
import { createMoneyfeedAuth } from "../backend/lib/create-auth.ts";
import { createAccountExportApi } from "../backend/lib/account-export-api.ts";
import { createPortfolio, createWatchlist } from "../backend/lib/user-collections.ts";
import { createPortfolioLot } from "../backend/lib/portfolio-lots.ts";
import { createPortfolioSale } from "../backend/lib/portfolio-sales.ts";
import { createWatchlistItem } from "../backend/lib/watchlist-items.ts";
import { setTheme } from "../backend/lib/user-preferences.ts";

const baseURL = "http://localhost:3000";

async function setup() {
  const client = new PGlite();
  const files = (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const file of files) await client.exec((await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8"))
    .replaceAll("--> statement-breakpoint", ""));
  const database = drizzle(client, { schema });
  const auth = createMoneyfeedAuth(database, { secret: "test-only-secret-not-used-outside-this-isolated-test",
    baseURL, sendEmail: async () => {} });
  const api = createAccountExportApi({ database, expectedOrigin: baseURL,
    now: () => new Date("2026-12-11T00:00:00Z"), resolveUser: async (request) => {
      const session = await auth.api.getSession({ headers: request.headers });
      return session ? { userId: session.user.id } : { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
    } });
  return { client, database, auth, api };
}

async function signUp(auth, email) {
  const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, { method: "POST",
    headers: { origin: baseURL, "content-type": "application/json", "x-forwarded-for": "203.0.113.20" },
    body: JSON.stringify({ email, name: "Export Owner", password: "Correct-Horse-Battery-12!" }) }));
  assert.equal(response.status, 200);
  const cookie = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
  return { id: session.user.id, cookie };
}

const request = (cookie, origin = baseURL) => new Request(`${baseURL}/api/account/export`, {
  method: "POST", headers: { cookie, origin },
});

test("account export includes only the signed-in owner's entered financial records", async (t) => {
  const { client, database, auth, api } = await setup();
  t.after(() => client.close());
  const owner = await signUp(auth, "export-owner@example.test");
  const other = await signUp(auth, "export-other@example.test");
  const ownerWatchlist = await createWatchlist(database, owner.id, "Owner research");
  await createWatchlistItem(database, owner.id, ownerWatchlist.id,
    { isin: "INE002A01018", issuerLabel: "Owner issuer" });
  const otherWatchlist = await createWatchlist(database, other.id, "Other research");
  await createWatchlistItem(database, other.id, otherWatchlist.id,
    { isin: "INE002A01018", issuerLabel: "Other private issuer" });
  const ownerPortfolio = await createPortfolio(database, owner.id, "Owner investments");
  const lot = await createPortfolioLot(database, owner.id, ownerPortfolio.id, {
    isin: "INE002A01018", issuerLabel: "Owner issuer", acquiredOn: "2025-04-01",
    quantity: 10, unitCostRupees: "120.50",
  });
  assert.equal((await createPortfolioSale(database, owner.id, ownerPortfolio.id, {
    lotId: lot.id, soldOn: "2026-04-01", quantity: 2,
    unitSalePriceRupees: "150.00", transferExpensesRupees: "1.00",
  })).status, "created");
  await createPortfolio(database, other.id, "Other private portfolio");
  await setTheme(database, owner.id, "dark");

  assert.equal((await api.POST(request(""))).status, 401);
  assert.equal((await api.POST(request(owner.cookie, "https://attacker.example"))).status, 403);
  const response = await api.POST(request(owner.cookie));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("content-disposition"), /attachment/);
  const raw = await response.text();
  assert.ok(!raw.includes("Other private"));
  assert.ok(!raw.includes("Correct-Horse-Battery"));
  const result = JSON.parse(raw);
  assert.equal(result.format, "moneyfeed-user-records-v1");
  assert.equal(result.exportedAt, "2026-12-11T00:00:00.000Z");
  assert.equal(result.preferences.theme, "dark");
  assert.deepEqual(result.watchlists.map((list) => list.name), ["Owner research"]);
  assert.equal(result.watchlists[0].items[0].isin, "INE002A01018");
  assert.deepEqual(result.portfolios.map((entry) => entry.name), ["Owner investments"]);
  assert.equal(result.portfolios[0].lots[0].unitCostRupees, "120.50");
  assert.equal(result.portfolios[0].sales[0].unitSalePriceRupees, "150.00");
  assert.equal(result.portfolios[0].sales[0].lotId, lot.id);
});
