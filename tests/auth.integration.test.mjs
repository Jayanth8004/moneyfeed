import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../backend/db/schema.ts";
import { createMoneyfeedAuth } from "../backend/lib/create-auth.ts";

const baseURL = "http://localhost:3000";
const secret = "test-only-secret-not-used-outside-this-isolated-test";

async function createTestAuth(sendEmail = async () => {}) {
  const client = new PGlite();
  const migration = await readFile(new URL("../drizzle/0000_brief_solo.sql", import.meta.url), "utf8");
  await client.exec(migration.replaceAll("--> statement-breakpoint", ""));
  const database = drizzle(client, { schema });
  const auth = createMoneyfeedAuth(database, { secret, baseURL, sendEmail });
  return { client, auth };
}

async function signUp(auth, email, name) {
  return auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL, "x-forwarded-for": "203.0.113.10" },
    body: JSON.stringify({ email, name, password: "Correct-Horse-Battery-12!" }),
  }));
}

async function readSession(auth, response) {
  const cookie = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const result = await auth.handler(new Request(`${baseURL}/api/auth/get-session`, {
    headers: { cookie, origin: baseURL, "x-forwarded-for": "203.0.113.10" },
  }));
  assert.equal(result.status, 200);
  return result.json();
}

test("email/password auth creates separate users and sessions", async (t) => {
  const { client, auth } = await createTestAuth();
  t.after(() => client.close());

  const first = await signUp(auth, "first@example.test", "First User");
  const second = await signUp(auth, "second@example.test", "Second User");
  assert.equal(first.status, 200, await first.clone().text());
  assert.equal(second.status, 200, await second.clone().text());

  const firstSession = await readSession(auth, first);
  const secondSession = await readSession(auth, second);
  assert.equal(firstSession.user.email, "first@example.test");
  assert.equal(secondSession.user.email, "second@example.test");
  assert.notEqual(firstSession.user.id, secondSession.user.id);
});

test("sign-in rejects an incorrect password without exposing internal details", async (t) => {
  const { client, auth } = await createTestAuth();
  t.after(() => client.close());
  const registration = await signUp(auth, "person@example.test", "Person");
  assert.equal(registration.status, 200, await registration.clone().text());

  const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL, "x-forwarded-for": "203.0.113.11" },
    body: JSON.stringify({ email: "person@example.test", password: "incorrect-password" }),
  }));
  assert.ok(response.status >= 400);
  const body = await response.text();
  assert.doesNotMatch(body, /stack|node_modules|\\src\\|password hash/i);
});

test("sign-out revokes the current session", async (t) => {
  const { client, auth } = await createTestAuth();
  t.after(() => client.close());
  const registration = await signUp(auth, "logout@example.test", "Logout User");
  assert.equal(registration.status, 200, await registration.clone().text());
  const cookie = registration.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const signOut = await auth.handler(new Request(`${baseURL}/api/auth/sign-out`, {
    method: "POST",
    headers: { cookie, origin: baseURL, "x-forwarded-for": "203.0.113.14" },
  }));
  assert.equal(signOut.status, 200, await signOut.clone().text());
  const session = await auth.handler(new Request(`${baseURL}/api/auth/get-session`, {
    headers: { cookie, origin: baseURL, "x-forwarded-for": "203.0.113.14" },
  }));
  assert.equal(await session.json(), null);
});

test("password recovery resets the password and revokes the previous session", async (t) => {
  let recoveryEmail;
  const { client, auth } = await createTestAuth(async (to, subject, text) => {
    recoveryEmail = { to, subject, text };
  });
  t.after(() => client.close());

  const registration = await signUp(auth, "reset@example.test", "Reset User");
  assert.equal(registration.status, 200, await registration.clone().text());
  const oldCookie = registration.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const requestReset = await auth.handler(new Request(`${baseURL}/api/auth/request-password-reset`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL, "x-forwarded-for": "203.0.113.12" },
    body: JSON.stringify({ email: "reset@example.test", redirectTo: `${baseURL}/reset-password` }),
  }));
  assert.equal(requestReset.status, 200, await requestReset.clone().text());
  assert.equal(recoveryEmail.to, "reset@example.test");
  assert.equal(recoveryEmail.subject, "Reset your Moneyfeed password");

  const resetURL = recoveryEmail.text.match(/secure link to choose a new password: (\S+)/)?.[1];
  assert.ok(resetURL);
  const verifiedLink = await auth.handler(new Request(resetURL, {
    headers: { origin: baseURL, "x-forwarded-for": "203.0.113.12" },
  }));
  assert.ok([302, 303, 307, 308].includes(verifiedLink.status));
  const callbackURL = new URL(verifiedLink.headers.get("location"));
  const token = callbackURL.searchParams.get("token");
  assert.ok(token, `Reset callback query keys: ${Array.from(callbackURL.searchParams.keys()).join(", ")}`);
  const reset = await auth.handler(new Request(`${baseURL}/api/auth/reset-password`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL, "x-forwarded-for": "203.0.113.12" },
    body: JSON.stringify({ token, newPassword: "New-Correct-Horse-18!" }),
  }));
  assert.equal(reset.status, 200, await reset.clone().text());

  const oldSession = await auth.handler(new Request(`${baseURL}/api/auth/get-session`, {
    headers: { cookie: oldCookie, origin: baseURL, "x-forwarded-for": "203.0.113.10" },
  }));
  assert.equal(await oldSession.json(), null);

  const newSignIn = await auth.handler(new Request(`${baseURL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL, "x-forwarded-for": "203.0.113.13" },
    body: JSON.stringify({ email: "reset@example.test", password: "New-Correct-Horse-18!" }),
  }));
  assert.equal(newSignIn.status, 200, await newSignIn.clone().text());
});
