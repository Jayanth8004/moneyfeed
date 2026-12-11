import assert from "node:assert/strict";
import { test } from "node:test";
import { sendAuthEmail } from "../backend/lib/email.mjs";

test("password recovery email fails closed when delivery is not configured", async () => {
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.AUTH_EMAIL_FROM;
  delete process.env.RESEND_API_KEY;
  delete process.env.AUTH_EMAIL_FROM;

  try {
    await assert.rejects(
      sendAuthEmail("person@example.test", "Reset", "Recovery link"),
      /email delivery is not configured/,
    );
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.AUTH_EMAIL_FROM;
    else process.env.AUTH_EMAIL_FROM = oldFrom;
  }
});
