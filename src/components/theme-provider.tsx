"use client";

import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";
import { validTheme, type ThemePreference } from "@/lib/theme-preference";

function applyTheme(preference: ThemePreference) {
  document.documentElement.dataset.themePreference = preference;
  const dark = preference === "dark" || (preference === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = authClient.useSession();
  const userId = session?.user.id;
  useEffect(() => {
    let active = true;
    applyTheme("system");
    if (userId) {
      void fetch("/api/preferences", { cache: "no-store" }).then((response) => response.ok ? response.json() : null)
        .then((value) => { if (active && validTheme(value?.theme)) applyTheme(value.theme); }).catch(() => {});
    }
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = () => { if (document.documentElement.dataset.themePreference !== "light" && document.documentElement.dataset.themePreference !== "dark") applyTheme("system"); };
    const onSaved = (event: Event) => {
      const preference = (event as CustomEvent<ThemePreference>).detail;
      if (validTheme(preference)) applyTheme(preference);
    };
    system.addEventListener("change", onSystemChange);
    window.addEventListener("moneyfeed-theme", onSaved);
    return () => { active = false; system.removeEventListener("change", onSystemChange); window.removeEventListener("moneyfeed-theme", onSaved); };
  }, [userId]);
  return children;
}
