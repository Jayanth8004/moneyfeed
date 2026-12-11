"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { authClient } from "@frontend/lib/auth-client";
import { BrandLogo } from "@frontend/components/brand-logo";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const isSignup = mode === "signup";
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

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
      if (result.error) {
        const msg =
          result.error.status === 503
            ? "Sign-in is not configured on this deployment. Set DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL, and AUTH_CLIENT_IP_HEADER in your host settings, then redeploy."
            : result.error.code === "USER_ALREADY_EXISTS"
              ? "An account with this email already exists. Try signing in instead."
              : "We couldn’t complete that request. Check your email and password (min 12 characters for new accounts).";
        setError(msg);
      } else {
        router.push("/");
        router.refresh();
      }
    } catch {
      setError("Authentication is temporarily unavailable. Please try again later.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-wrap">
      <section className="auth-card">
        <Link href="/" className="brand auth-brand">
          <BrandLogo />
        </Link>
        <h1>{isSignup ? "Create your account" : "Welcome back"}</h1>
        <p>{isSignup ? "Keep your watchlists and recorded portfolios in one secure place." : "Sign in to continue to your private workspace."}</p>
        <form className="auth-form" onSubmit={submit}>
          {isSignup && <label className="field-label">Name<input name="name" placeholder="Your name" autoComplete="name" required minLength={2} maxLength={80} /></label>}
          <label className="field-label">Email address<input name="email" type="email" placeholder="you@example.com" autoComplete="email" required maxLength={254} /></label>
          <label className="field-label">
            <span>Password</span>
            <div className="password-field">
              <input name="password" type={showPassword ? "text" : "password"} placeholder={isSignup ? "At least 12 characters" : "Enter your password"} autoComplete={isSignup ? "new-password" : "current-password"} required minLength={12} maxLength={128} />
              <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
          {error && <div role="alert" className="form-error">{error}</div>}
          <button className="auth-submit" disabled={loading}>{loading ? "Please wait…" : isSignup ? "Create account" : "Sign in"}</button>
        </form>
        <div className="auth-foot">
          {isSignup
            ? <>Already have an account? <Link href="/login">Sign in</Link></>
            : <><Link href="/forgot-password" className="forgot-link">Forgot password?</Link>New to MoneyFeed? <Link href="/signup">Create an account</Link></>}
          <div className="auth-back"><Link href="/"><ArrowLeft size={13} />Back to market overview</Link></div>
        </div>
      </section>
    </main>
  );
}
