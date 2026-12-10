CREATE TABLE "user_preference" (
  "user_id" text PRIMARY KEY NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "theme" text NOT NULL DEFAULT 'system' CHECK ("theme" IN ('light', 'dark', 'system')),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
