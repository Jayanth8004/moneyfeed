import assert from "node:assert/strict";
import { test } from "node:test";
import { assessDeploymentConfiguration } from "../scripts/deployment-readiness.mjs";

const configured = {
  DATABASE_URL: "postgresql://service:private@example.db/moneyfeed?sslmode=require",
  BETTER_AUTH_URL: "https://moneyfeed.example",
  BETTER_AUTH_SECRET: "a-private-random-secret-over-32-characters",
  AUTH_CLIENT_IP_HEADER: "CF-Connecting-IP",
  RESEND_API_KEY: "private-key",
  AUTH_EMAIL_FROM: "login@moneyfeed.example",
  MAINTENANCE_CRON_SECRET: "a-private-maintenance-secret-over-32-characters",
};

test("deployment preflight checks configuration without disclosing values", () => {
  const checks = assessDeploymentConfiguration(configured, "22.15.0");
  assert.ok(checks.every((check) => check.passed));
  assert.ok(!JSON.stringify(checks).includes("private-key"));
  assert.ok(!JSON.stringify(checks).includes("private@example.db"));
});

test("deployment preflight refuses missing secrets, local URL, old Node, and absent mail delivery", () => {
  const checks = assessDeploymentConfiguration({ ...configured, BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "short", AUTH_CLIENT_IP_HEADER: "", RESEND_API_KEY: "", AUTH_EMAIL_FROM: "",
    MAINTENANCE_CRON_SECRET: "short" }, "20.8.0");
  assert.deepEqual(checks.filter((check) => !check.passed).map((check) => check.name),
    ["Node.js", "BETTER_AUTH_URL", "BETTER_AUTH_SECRET", "AUTH_CLIENT_IP_HEADER", "RESEND_API_KEY", "AUTH_EMAIL_FROM", "MAINTENANCE_CRON_SECRET"]);
});
