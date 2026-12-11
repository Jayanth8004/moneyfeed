import test from "node:test";
import assert from "node:assert/strict";
import { authorizedScheduledJob } from "../backend/lib/scheduled-job-auth.ts";

const secret = "this-is-a-test-only-retention-secret-123456";
const request = (header) => new Request("https://moneyfeed.example/api/internal/maintenance", {
  method: "POST", headers: header ? { authorization: header } : {},
});

test("scheduled maintenance requires a configured strong secret and matching bearer token", () => {
  assert.equal(authorizedScheduledJob(request(`Bearer ${secret}`), secret), true);
  assert.equal(authorizedScheduledJob(request(`Bearer ${secret}`), undefined), false);
  assert.equal(authorizedScheduledJob(request(`Bearer ${secret}`), "short"), false);
  assert.equal(authorizedScheduledJob(request(), secret), false);
  assert.equal(authorizedScheduledJob(request("Basic abc"), secret), false);
  assert.equal(authorizedScheduledJob(request("Bearer wrong"), secret), false);
});
