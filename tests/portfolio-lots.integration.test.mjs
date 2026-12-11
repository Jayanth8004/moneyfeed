import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../backend/db/schema.ts";
import { createMoneyfeedAuth } from "../backend/lib/create-auth.ts";
import { createPortfolio, createWatchlist } from "../backend/lib/user-collections.ts";
import { userPreference, watchlistItem } from "../backend/db/schema.ts";
import { createPortfolioLotApi } from "../backend/lib/portfolio-lot-api.ts";
import { createPortfolioSaleApi } from "../backend/lib/portfolio-sale-api.ts";
import { createPortfolioLotImportApi } from "../backend/lib/portfolio-lot-import-api.ts";
import { prefillFromPortfolioSale } from "../backend/tax/portfolio-sale-prefill.ts";
import { createTaxRecordsApi } from "../backend/lib/tax-records-api.ts";

const baseURL = "http://localhost:3000";

async function setup() {
  const client = new PGlite();
  const files = (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const file of files) await client.exec((await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8")).replaceAll("--> statement-breakpoint", ""));
  const database = drizzle(client, { schema });
  const auth = createMoneyfeedAuth(database, { secret: "test-only-secret-not-used-outside-this-isolated-test", baseURL, sendEmail: async () => {} });
  const api = createPortfolioLotApi({
    database, expectedOrigin: baseURL, today: () => "2026-12-10",
    resolveUser: async (request) => {
      const session = await auth.api.getSession({ headers: request.headers });
      return session ? { userId: session.user.id } : { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
    },
  });
  const salesApi = createPortfolioSaleApi({
    database, expectedOrigin: baseURL, today: () => "2026-12-10",
    resolveUser: async (request) => {
      const session = await auth.api.getSession({ headers: request.headers });
      return session ? { userId: session.user.id } : { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
    },
  });
  const importApi = createPortfolioLotImportApi({
    database, expectedOrigin: baseURL, today: () => "2026-12-10",
    resolveUser: async (request) => {
      const session = await auth.api.getSession({ headers: request.headers });
      return session ? { userId: session.user.id } : { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
    },
  });
  return { client, database, auth, api, salesApi, importApi };
}

async function signUp(auth, email) {
  const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
    method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-forwarded-for": "203.0.113.20" },
    body: JSON.stringify({ email, name: "Test Owner", password: "Correct-Horse-Battery-12!" }),
  }));
  assert.equal(response.status, 200);
  const cookie = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
  return { id: session.user.id, cookie };
}

const lot = { isin: "INE002A01018", issuerLabel: "User-entered issuer", acquiredOn: "2025-04-01", quantity: 10, unitCostRupees: "120.50" };
const request = (method, cookie, body, origin = baseURL) => new Request(`${baseURL}/api/portfolios/lots`, {
  method, headers: { cookie, origin, "content-type": "application/json" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

test("portfolio lots are private to the owner and can be removed only by the owner", async (t) => {
  const { client, database, auth, api } = await setup();
  t.after(() => client.close());
  const first = await signUp(auth, "lot-owner@example.test");
  const second = await signUp(auth, "lot-other@example.test");
  const firstPortfolio = await createPortfolio(database, first.id, "My shares");
  const secondPortfolio = await createPortfolio(database, second.id, "My shares");

  const created = await api.POST(request("POST", first.cookie, lot), firstPortfolio.id);
  assert.equal(created.status, 201, await created.clone().text());
  const saved = (await created.json()).lot;
  assert.equal(saved.isin, lot.isin);
  assert.equal(saved.unitCostRupees, lot.unitCostRupees);
  assert.equal((await (await api.GET(request("GET", first.cookie), firstPortfolio.id)).json()).lots.length, 1);
  assert.equal((await api.GET(request("GET", second.cookie), firstPortfolio.id)).status, 404);
  assert.deepEqual((await (await api.GET(request("GET", second.cookie), secondPortfolio.id)).json()).lots, []);
  assert.equal((await api.DELETE(request("DELETE", second.cookie, { lotId: saved.id }), firstPortfolio.id)).status, 404);
  assert.equal((await api.DELETE(request("DELETE", first.cookie, { lotId: saved.id }), firstPortfolio.id)).status, 200);
  assert.deepEqual((await (await api.GET(request("GET", first.cookie), firstPortfolio.id)).json()).lots, []);
});

test("lot entry rejects anonymous, cross-origin, future-dated and invalid ISIN input", async (t) => {
  const { client, database, auth, api } = await setup();
  t.after(() => client.close());
  const owner = await signUp(auth, "lot-guard@example.test");
  const portfolio = await createPortfolio(database, owner.id, "Guarded");
  assert.equal((await api.GET(request("GET", ""), portfolio.id)).status, 401);
  assert.equal((await api.POST(request("POST", owner.cookie, lot, "https://attacker.example"), portfolio.id)).status, 403);
  assert.equal((await api.POST(request("POST", owner.cookie, { ...lot, isin: "INE002A01019" }), portfolio.id)).status, 400);
  assert.equal((await api.POST(request("POST", owner.cookie, { ...lot, acquiredOn: "2027-01-01" }), portfolio.id)).status, 400);
  assert.equal((await api.POST(request("POST", owner.cookie, { ...lot, quantity: 0 }), portfolio.id)).status, 400);
  assert.deepEqual((await (await api.GET(request("GET", owner.cookie), portfolio.id)).json()).lots, []);
});

test("recorded sales use a locked lot, cannot oversell, and remain owner-scoped", async (t) => {
  const { client, database, auth, api, salesApi } = await setup();
  t.after(() => client.close());
  const owner = await signUp(auth, "sale-owner@example.test");
  const other = await signUp(auth, "sale-other@example.test");
  const portfolio = await createPortfolio(database, owner.id, "Sales");
  const otherPortfolio = await createPortfolio(database, other.id, "Sales");
  const savedLot = (await (await api.POST(request("POST", owner.cookie, lot), portfolio.id)).json()).lot;
  const sale = { lotId: savedLot.id, soldOn: "2026-04-01", quantity: 4,
    unitSalePriceRupees: "150.00", transferExpensesRupees: "10.00" };
  assert.equal((await salesApi.POST(request("POST", other.cookie, sale), portfolio.id)).status, 404);
  assert.equal((await salesApi.POST(request("POST", owner.cookie, sale, "https://attacker.example"), portfolio.id)).status, 403);
  assert.equal((await salesApi.POST(request("POST", owner.cookie, { ...sale, soldOn: "2025-03-31" }), portfolio.id)).status, 400);
  const first = await salesApi.POST(request("POST", owner.cookie, sale), portfolio.id);
  assert.equal(first.status, 201, await first.clone().text());
  const saleId = (await first.json()).saleId;
  const loss = await salesApi.POST(request("POST", owner.cookie, { ...sale, soldOn: "2026-05-01", quantity: 2,
    unitSalePriceRupees: "100.00", transferExpensesRupees: "0.00" }), portfolio.id);
  assert.equal(loss.status, 201, await loss.clone().text());
  const lossId = (await loss.json()).saleId;
  const recordsApi = createTaxRecordsApi({ database, resolveUser: async (incoming) => {
    const session = await auth.api.getSession({ headers: incoming.headers });
    return session ? { userId: session.user.id } : { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
  } });
  assert.equal((await recordsApi.GET(request("GET", ""))).status, 401);
  assert.deepEqual((await (await recordsApi.GET(request("GET", other.cookie))).json()).years, []);
  assert.deepEqual((await (await recordsApi.GET(request("GET", owner.cookie))).json()).years, [{
    yearLabel: "Tax Year 2026-27", saleCount: 2, grossGainsRupees: "108.00",
    grossLossesRupees: "41.00", netGainOrLossRupees: "67.00",
    shortTerm: { saleCount: 1, grossGainsRupees: "108.00", grossLossesRupees: "0.00" },
    longTerm: { saleCount: 1, grossGainsRupees: "0.00", grossLossesRupees: "41.00" },
  }]);
  const secondPortfolio = await createPortfolio(database, owner.id, "Other account");
  const secondLot = (await (await api.POST(request("POST", owner.cookie, lot), secondPortfolio.id)).json()).lot;
  assert.equal((await salesApi.POST(request("POST", owner.cookie, { ...sale, lotId: secondLot.id }), secondPortfolio.id)).status, 201);
  assert.deepEqual((await (await recordsApi.GET(request("GET", owner.cookie))).json()).years, [{
    yearLabel: "Tax Year 2026-27", saleCount: 3, grossGainsRupees: "216.00",
    grossLossesRupees: "41.00", netGainOrLossRupees: "175.00",
    shortTerm: { saleCount: 2, grossGainsRupees: "216.00", grossLossesRupees: "0.00" },
    longTerm: { saleCount: 1, grossGainsRupees: "0.00", grossLossesRupees: "41.00" },
  }]);
  assert.equal((await salesApi.POST(request("POST", owner.cookie, { ...sale, quantity: 7 }), portfolio.id)).status, 400);
  const listed = await salesApi.GET(request("GET", owner.cookie), portfolio.id);
  assert.equal(listed.status, 200);
  const listedSales = (await listed.json()).sales;
  assert.deepEqual(listedSales.map((item) => item.gainBeforeTaxRupees), ["108.00", "-41.00"]);
  assert.deepEqual(prefillFromPortfolioSale(listedSales[0]), {
    acquiredOn: "2025-04-01", transferredOn: "2026-04-01", acquisitionCostRupees: "482.00",
    saleProceedsRupees: "600.00", transferExpensesRupees: "10.00",
  });
  assert.equal((await salesApi.GET(request("GET", other.cookie), portfolio.id)).status, 404);
  assert.deepEqual((await (await salesApi.GET(request("GET", other.cookie), otherPortfolio.id)).json()).sales, []);
  assert.equal((await api.DELETE(request("DELETE", owner.cookie, { lotId: savedLot.id }), portfolio.id)).status, 409);
  assert.equal((await salesApi.DELETE(request("DELETE", other.cookie, { saleId }), portfolio.id)).status, 404);
  assert.equal((await salesApi.DELETE(request("DELETE", owner.cookie, { saleId }), portfolio.id)).status, 200);
  assert.equal((await salesApi.DELETE(request("DELETE", owner.cookie, { saleId: lossId }), portfolio.id)).status, 200);
  assert.equal((await api.DELETE(request("DELETE", owner.cookie, { lotId: savedLot.id }), portfolio.id)).status, 200);
});

test("password-confirmed account deletion revokes its session and cascades private records", async (t) => {
  const { client, database, auth, api, salesApi } = await setup();
  t.after(() => client.close());
  const owner = await signUp(auth, "sale-delete@example.test");
  const portfolio = await createPortfolio(database, owner.id, "Close account");
  const savedWatchlist = await createWatchlist(database, owner.id, "Close account");
  await database.insert(watchlistItem).values({ id: crypto.randomUUID(), ownerUserId: owner.id,
    watchlistId: savedWatchlist.id, isin: "INE002A01018", issuerLabel: "User-entered issuer" });
  await database.insert(userPreference).values({ userId: owner.id, theme: "dark" });
  const savedLot = (await (await api.POST(request("POST", owner.cookie, lot), portfolio.id)).json()).lot;
  const sale = { lotId: savedLot.id, soldOn: "2026-04-01", quantity: 2,
    unitSalePriceRupees: "150.00", transferExpensesRupees: "0.00" };
  assert.equal((await salesApi.POST(request("POST", owner.cookie, sale), portfolio.id)).status, 201);
  const deleteRequest = (password) => new Request(`${baseURL}/api/auth/delete-user`, {
    method: "POST", headers: { cookie: owner.cookie, origin: baseURL, "content-type": "application/json",
      "x-forwarded-for": "203.0.113.30" }, body: JSON.stringify({ password }),
  });
  const wrongPassword = await auth.handler(deleteRequest("wrong-password"));
  assert.ok(wrongPassword.status >= 400);
  assert.equal((await client.query('SELECT count(*) AS count FROM "user" WHERE id = $1', [owner.id])).rows[0].count, 1);
  const deleted = await auth.handler(deleteRequest("Correct-Horse-Battery-12!"));
  assert.equal(deleted.status, 200, await deleted.clone().text());
  assert.equal((await deleted.json()).success, true);
  assert.equal((await client.query('SELECT count(*) AS count FROM "user" WHERE id = $1', [owner.id])).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*) AS count FROM portfolio_lot_sale')).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*) AS count FROM portfolio_lot')).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*) AS count FROM portfolio')).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*) AS count FROM watchlist')).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*) AS count FROM watchlist_item')).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*) AS count FROM user_preference')).rows[0].count, 0);
  const oldSession = await auth.handler(new Request(`${baseURL}/api/auth/get-session`, {
    headers: { cookie: owner.cookie, origin: baseURL, "x-forwarded-for": "203.0.113.30" },
  }));
  assert.equal(await oldSession.json(), null);
});

test("CSV batch import is owner-scoped, atomic, and rejects repeat imports", async (t) => {
  const { client, database, auth, api, importApi } = await setup();
  t.after(() => client.close());
  const owner = await signUp(auth, "import-owner@example.test");
  const other = await signUp(auth, "import-other@example.test");
  const portfolio = await createPortfolio(database, owner.id, "Imported");
  const second = { ...lot, acquiredOn: "2025-05-01", quantity: 5 };
  const importRequest = (cookie, rows, origin = baseURL) => request("POST", cookie, { rows }, origin);

  assert.equal((await importApi.POST(importRequest("", [lot]), portfolio.id)).status, 401);
  assert.equal((await importApi.POST(importRequest(other.cookie, [lot]), portfolio.id)).status, 404);
  assert.equal((await importApi.POST(importRequest(owner.cookie, [lot], "https://attacker.example"), portfolio.id)).status, 403);
  assert.equal((await importApi.POST(importRequest(owner.cookie, [lot, { ...second, quantity: 0 }]), portfolio.id)).status, 400);
  assert.deepEqual((await (await api.GET(request("GET", owner.cookie), portfolio.id)).json()).lots, []);

  const saved = await importApi.POST(importRequest(owner.cookie, [lot, second]), portfolio.id);
  assert.equal(saved.status, 201, await saved.clone().text());
  assert.equal((await saved.json()).imported, 2);
  assert.equal((await (await api.GET(request("GET", owner.cookie), portfolio.id)).json()).lots.length, 2);
  assert.equal((await importApi.POST(importRequest(owner.cookie, [lot]), portfolio.id)).status, 409);
  assert.equal((await importApi.POST(importRequest(owner.cookie, [{ ...lot, unitCostRupees: "120.5" }]), portfolio.id)).status, 409);
  assert.equal((await (await api.GET(request("GET", owner.cookie), portfolio.id)).json()).lots.length, 2);
});
