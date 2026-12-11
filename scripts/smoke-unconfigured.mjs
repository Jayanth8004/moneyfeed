import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const port = await freePort();
const env = { ...process.env, PORT: String(port), HOSTNAME: "127.0.0.1" };
for (const key of [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "RESEND_API_KEY",
  "MARKET_DATA_PROVIDER",
  "MARKET_DATA_API_KEY",
  "NEWS_API_PROVIDER",
  "NEWS_API_KEY",
  "GEMINI_API_KEY",
  "OPENAI_API_KEY",
]) {
  env[key] = "";
}

const child = spawn(process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", String(port), "-H", "127.0.0.1"],
  { env, stdio: "ignore", windowsHide: true });

const origin = `http://127.0.0.1:${port}`;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(path) {
  const response = await fetch(`${origin}${path}`, { signal: AbortSignal.timeout(2500) });
  return { status: response.status, body: await response.text() };
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}).`);
    try {
      const home = await request("/");
      if (home.status === 200) { ready = true; break; }
    } catch { /* The production server is still starting. */ }
    await delay(500);
  }
  assert.ok(ready, "Production server did not become ready.");

  const market = await request("/markets?q=TESTCO");
  assert.equal(market.status, 200);
  assert.match(market.body, /Not available/);
  assert.match(market.body, /Security search is not configured yet/);

  for (const path of ["/watchlist", "/portfolio", "/tax"]) {
    const page = await request(path);
    assert.equal(page.status, 200, `${path} should render without a database`);
  }

  const search = await request("/api/markets/search?q=TESTCO");
  assert.equal(search.status, 503);
  assert.deepEqual(JSON.parse(search.body), {
    status: "unavailable", reason: "Security search is not configured yet.",
  });
  console.log("Unconfigured production smoke check passed: pages render and market data fails closed.");
} finally {
  child.kill();
}
