import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

type EmailSender = (to: string, subject: string, text: string) => Promise<void>;

export function createMoneyfeedAuth(
  database: object,
  options: {
    secret: string;
    baseURL: string;
    sendEmail: EmailSender;
    clientIpHeader?: string;
    trustedProxies?: string[];
  },
) {
  return betterAuth({
    secret: options.secret,
    baseURL: options.baseURL,
    database: drizzleAdapter(database as Parameters<typeof drizzleAdapter>[0], { provider: "pg" }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await options.sendEmail(user.email, "Reset your Moneyfeed password", `Use this secure link to choose a new password: ${url}\n\nIf you did not request this, you can ignore this email.`);
      },
    },
    user: { deleteUser: { enabled: true } },
    session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
    trustedOrigins: (() => {
      const origins = new Set([options.baseURL]);
      try {
        const parsed = new URL(options.baseURL);
        if (parsed.hostname === "localhost") {
          origins.add(`${parsed.protocol}//127.0.0.1${parsed.port ? `:${parsed.port}` : ""}`);
        } else if (parsed.hostname === "127.0.0.1") {
          origins.add(`${parsed.protocol}//localhost${parsed.port ? `:${parsed.port}` : ""}`);
        }
      } catch {
        // Keep baseURL only.
      }
      return [...origins];
    })(),
    advanced: {
      ipAddress: {
        ipAddressHeaders: options.clientIpHeader ? [options.clientIpHeader] : undefined,
        trustedProxies: options.trustedProxies,
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 3600, max: 5 },
        "/request-password-reset": { window: 300, max: 3 },
        "/delete-user": { window: 3600, max: 3 },
      },
    },
  });
}
