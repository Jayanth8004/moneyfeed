"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@frontend/lib/auth-client";
import { validTheme, type ThemePreference } from "@backend/lib/theme-preference";

export default function SettingsPage() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const [theme, setTheme] = useState<ThemePreference>("system");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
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

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleteConfirmation !== "DELETE" || !deletePassword) return;
    setDeleting(true);
    setNotice("");
    try {
      const result = await authClient.deleteUser({ password: deletePassword });
      if (result.error || !result.data?.success) throw new Error("Deletion failed");
      setDeletePassword("");
      router.replace("/");
      router.refresh();
    } catch {
      setDeletePassword("");
      setNotice("Could not delete your account. Check your password and try again.");
      setDeleting(false);
    }
  }

  return <main className="settings-page">
    <Link className="text-link" href="/">← MoneyFeed Home</Link>
    <div className="settings-card">
      <p className="eyebrow">YOUR ACCOUNT</p><h1>Settings</h1>
      {isPending ? <p>Loading account…</p> : !session ? <p><Link className="text-link" href="/login">Sign in to save your preferences</Link></p> : <>
        <p>Choose how MoneyFeed looks. This preference is saved to your account.</p>
        <fieldset className="theme-options" disabled={saving}><legend>Appearance</legend>
          {(["light", "dark", "system"] as const).map((value) => <label key={value}>
            <input type="radio" name="theme" checked={theme === value} onChange={() => void choose(value)} />
            <span>{value === "system" ? "Use device setting" : `${value[0].toUpperCase()}${value.slice(1)}`}</span>
          </label>)}
        </fieldset>
        <section className="settings-export"><h2>Your records</h2><p>Download your Moneyfeed watchlists, purchase lots, recorded sales, and appearance preference as JSON. This includes amounts you entered; it is not a broker statement or tax return.</p><button type="button" className="button-secondary" disabled={exporting} onClick={() => void downloadRecords()}>{exporting ? "Preparing…" : "Download my records"}</button></section>
        <section className="settings-delete"><h2>Delete your account</h2><p>This permanently removes your Moneyfeed account, sessions, watchlists, purchase lots, sales, and saved preference. Download your records first if you want a copy.</p>
          <form onSubmit={deleteAccount}><label className="field-label">Type DELETE to confirm<input autoComplete="off" value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} /></label><label className="field-label">Your password<input type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} /></label><button className="button-danger" type="submit" disabled={deleting || deleteConfirmation !== "DELETE" || !deletePassword}>{deleting ? "Deleting…" : "Delete account permanently"}</button></form>
        </section>
        {notice && <p role="status">{notice}</p>}
      </>}
    </div>
  </main>;
}
