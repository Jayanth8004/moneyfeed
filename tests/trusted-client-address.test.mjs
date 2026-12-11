import assert from "node:assert/strict";
import { test } from "node:test";
import { trustedClientAddress } from "../backend/lib/trusted-client-address.ts";

test("public request identity requires one valid proxy-overwritten address in production", () => {
  const headers = new Headers({ "x-real-ip": "203.0.113.10" });
  assert.equal(trustedClientAddress(headers, "x-real-ip", true), "203.0.113.10");
  assert.equal(trustedClientAddress(headers, undefined, true), null);
  assert.equal(trustedClientAddress(new Headers({ "x-real-ip": "203.0.113.10, 198.51.100.3" }), "x-real-ip", true), null);
  assert.equal(trustedClientAddress(new Headers({ "x-real-ip": "not-an-ip" }), "x-real-ip", true), null);
  assert.equal(trustedClientAddress(new Headers(), undefined, false), "local-development");
});
