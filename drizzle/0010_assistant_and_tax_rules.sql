CREATE TABLE "assistant_conversation" (
  "id" text PRIMARY KEY,
  "owner_user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "assistant_conversation_id_owner_unique" UNIQUE ("id", "owner_user_id"),
  CONSTRAINT "assistant_conversation_title_length" CHECK (char_length("title") BETWEEN 1 AND 120)
);

CREATE INDEX "assistant_conversation_owner_idx" ON "assistant_conversation" ("owner_user_id", "updated_at");

CREATE TABLE "assistant_message" (
  "id" text PRIMARY KEY,
  "conversation_id" text NOT NULL,
  "owner_user_id" text NOT NULL,
  "role" text NOT NULL,
  "content" text NOT NULL,
  "citations_json" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "assistant_message_owner_fk" FOREIGN KEY ("conversation_id", "owner_user_id")
    REFERENCES "assistant_conversation" ("id", "owner_user_id") ON DELETE CASCADE,
  CONSTRAINT "assistant_message_role_check" CHECK ("role" IN ('user', 'assistant'))
);

CREATE INDEX "assistant_message_conv_idx" ON "assistant_message" ("conversation_id", "created_at");

CREATE TABLE "tax_rule_snapshot" (
  "id" text PRIMARY KEY,
  "rule_version" text NOT NULL,
  "effective_from" date NOT NULL,
  "reviewed_on" date NOT NULL,
  "status" text NOT NULL,
  "source_checks_json" text NOT NULL,
  "rules_payload_json" text NOT NULL,
  "checked_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tax_rule_snapshot_status_check" CHECK ("status" IN ('verified_match', 'change_detected', 'fetch_error'))
);

CREATE INDEX "tax_rule_snapshot_checked_idx" ON "tax_rule_snapshot" ("checked_at");
