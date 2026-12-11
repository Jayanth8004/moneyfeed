import { eq } from "drizzle-orm";
import type { db } from "@backend/db";
import { userPreference } from "@backend/db/schema";
import { validTheme, type ThemePreference } from "./theme-preference";

type Database = NonNullable<typeof db>;
export async function getTheme(database: Database, userId: string): Promise<ThemePreference> {
  const [record] = await database.select({ theme: userPreference.theme }).from(userPreference)
    .where(eq(userPreference.userId, userId)).limit(1);
  return validTheme(record?.theme) ? record.theme : "system";
}

export async function setTheme(database: Database, userId: string, theme: ThemePreference): Promise<void> {
  await database.insert(userPreference).values({ userId, theme, updatedAt: new Date() })
    .onConflictDoUpdate({ target: userPreference.userId, set: { theme, updatedAt: new Date() } });
}
