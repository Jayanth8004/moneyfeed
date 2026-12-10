"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, ArrowLeft } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const isSignup = mode === "signup";
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();

    try {
      const result = isSignup
        ? await authClient.signUp.email({ name, email, password })
        : await authClient.signIn.email({ email, password });
      if (result.error) setError("We couldn’t complete that request. Check your details or try again later.");
      else router.push("/");
    } catch {
      setError("Authentication is temporarily unavailable. Please try again later.");
    } finally {
      setLoading(false);
    }
  }

  return <main className="auth-wrap"><section className="auth-card"><Link href="/" className="brand" style={{ padding: 0 }}><div className="brand-mark"><Activity size={19} /></div><div className="brand-name">money<span>feed</span></div></Link><h1>{isSignup ? "Create your account" : "Welcome back"}</h1><p>{isSignup ? "Your watchlists and portfolios, kept securely in one place." : "Sign in to continue to your private workspace."}</p><form className="auth-form" onSubmit={submit}>{isSignup && <label className="field-label">Name<input name="name" autoComplete="name" required minLength={2} maxLength={80} /></label>}<label className="field-label">Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label><label className="field-label">Password<input name="password" type="password" autoComplete={isSignup ? "new-password" : "current-password"} required minLength={12} maxLength={128} /></label>{error && <div role="alert" className="form-error">{error}</div>}<button className="auth-submit" disabled={loading}>{loading ? "Please wait…" : isSignup ? "Create account" : "Sign in"}</button></form><div className="auth-foot">{isSignup ? <>Already have an account? <Link href="/login">Sign in</Link></> : <><Link href="/forgot-password" style={{ display: "block", marginBottom: 13 }}>Forgot password?</Link>New to Moneyfeed? <Link href="/signup">Create an account</Link></>}<div style={{ marginTop: 17 }}><Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "#718078" }}><ArrowLeft size={12} />Back to market overview</Link></div></div></section></main>;
}
