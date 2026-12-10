"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { validTheme, type ThemePreference } from "@/lib/theme-preference";

export default function SettingsPage() {
  const { data: session, isPending } = authClient.useSession();
  const [theme, setTheme] = useState<ThemePreference>("system");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  useEffect(() => {
    if (!session?.user.id) return;
    let active = true;
    void fetch("/api/preferences", { cache: "no-store" }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      return body;
    }).then((body) => { if (active && validTheme(body.theme)) setTheme(body.theme); })
      .catch(() => { if (active) setNotice("Preferences are temporarily unavailable."); });
    return () => { active = false; };
  }, [session?.user.id]);

  async function choose(value: ThemePreference) {
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch("/api/preferences", {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ theme: value }),
      });
      if (!response.ok) throw new Error("Could not save your theme.");
      setTheme(value);
      window.dispatchEvent(new CustomEvent("moneyfeed-theme", { detail: value }));
      setNotice("Theme saved to your account.");
    } catch { setNotice("Could not save your theme. Try again."); }
    finally { setSaving(false); }
  }

  async function downloadRecords() {
    setExporting(true);
    setNotice("");
    try {
      const response = await fetch("/api/account/export", { method: "POST", cache: "no-store" });
      if (!response.ok) throw new Error("Export unavailable");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "moneyfeed-records.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setNotice("Your Moneyfeed records were downloaded. Keep the file private.");
    } catch { setNotice("Could not export your records. Try again."); }
    finally { setExporting(false); }
  }

  return <main className="settings-page">
    <Link className="text-link" href="/">← Moneyfeed Home</Link>
    <div className="settings-card">
      <p className="eyebrow">YOUR ACCOUNT</p><h1>Settings</h1>
      {isPending ? <p>Loading account…</p> : !session ? <p><Link className="text-link" href="/login">Sign in to save your preferences</Link></p> : <>
        <p>Choose how Moneyfeed looks. This preference is saved to your account.</p>
        <fieldset className="theme-options" disabled={saving}><legend>Appearance</legend>
          {(["light", "dark", "system"] as const).map((value) => <label key={value}>
            <input type="radio" name="theme" checked={theme === value} onChange={() => void choose(value)} />
            <span>{value === "system" ? "Use device setting" : `${value[0].toUpperCase()}${value.slice(1)}`}</span>
          </label>)}
        </fieldset>
        <section className="settings-export"><h2>Your records</h2><p>Download your Moneyfeed watchlists, purchase lots, recorded sales, and appearance preference as JSON. This includes amounts you entered; it is not a broker statement or tax return.</p><button type="button" className="button-secondary" disabled={exporting} onClick={() => void downloadRecords()}>{exporting ? "Preparing…" : "Download my records"}</button></section>
        {notice && <p role="status">{notice}</p>}
      </>}
    </div>
  </main>;
}
