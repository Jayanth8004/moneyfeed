import "server-only";
import { db } from "@backend/db";
import { sendAuthEmail } from "@backend/lib/email.mjs";
import { createMoneyfeedAuth } from "@backend/lib/create-auth";

export function getAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  const clientIpHeader = process.env.AUTH_CLIENT_IP_HEADER;

  if (!db || !secret || !baseURL || (process.env.NODE_ENV === "production" && !clientIpHeader)) {
    return null;
  }

  const trustedProxies = process.env.AUTH_TRUSTED_PROXIES
    ?.split(",")
    .map((proxy) => proxy.trim())
    .filter(Boolean);

  return createMoneyfeedAuth(db, {
    secret,
    baseURL,
    sendEmail: sendAuthEmail,
    clientIpHeader,
    trustedProxies,
  });
}
