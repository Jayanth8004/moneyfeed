"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { Activity, ArrowLeft } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export function PasswordRecovery({ mode }: { mode: "request" | "reset" }) {
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const token = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("token");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    const form = new FormData(event.currentTarget);

    try {
      if (mode === "request") {
        const result = await authClient.requestPasswordReset({ email: String(form.get("email") ?? "").trim(), redirectTo: `${window.location.origin}/reset-password` });
        if (result.error) setError("Password recovery is temporarily unavailable. Please try again later.");
        else setMessage("If the address is registered, a recovery link will be sent when email delivery is configured.");
      } else {
        const password = String(form.get("password") ?? "");
        const confirmation = String(form.get("confirmation") ?? "");
        if (password !== confirmation) setError("Those passwords do not match.");
        else if (!token) setError("This recovery link is missing or has expired. Request a new one.");
        else {
          const result = await authClient.resetPassword({ newPassword: password, token });
          if (result.error) setError("This recovery link is invalid or expired. Request a new one.");
          else setMessage("Your password has been updated. You can now sign in.");
        }
      }
    } catch {
      setError("Password recovery is temporarily unavailable. Please try again later.");
    } finally {
      setLoading(false);
    }
  }

  return <main className="auth-wrap"><section className="auth-card"><Link href="/" className="brand" style={{ padding: 0 }}><div className="brand-mark"><Activity size={19} /></div><div className="brand-name">money<span>feed</span></div></Link><h1>{mode === "request" ? "Reset your password" : "Choose a new password"}</h1><p>{mode === "request" ? "Enter your account email and we’ll send a secure recovery link if email delivery is available." : "Choose a new password with at least 12 characters."}</p><form className="auth-form" onSubmit={submit}>{mode === "request" ? <label className="field-label">Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label> : <><label className="field-label">New password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label><label className="field-label">Confirm new password<input name="confirmation" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label></>}{error && <div role="alert" className="form-error">{error}</div>}{message && <div role="status" className="data-note">{message}</div>}<button className="auth-submit" disabled={loading}>{loading ? "Please wait…" : mode === "request" ? "Send recovery link" : "Update password"}</button></form><div className="auth-foot"><Link href="/login" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><ArrowLeft size={12} />Back to sign in</Link></div></section></main>;
}
