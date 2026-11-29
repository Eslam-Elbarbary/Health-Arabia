"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import styles from "./pages.module.css";
import { passwordPolicyError } from "@/lib/password-policy";
import { PasswordRules } from "./PasswordRules";

type Result = { ok: boolean; message: string };

async function post(path: string, body: unknown): Promise<Result> {
  try {
    const res = await fetch(`/api/auth/password-reset/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, message: data.message || (res.ok ? "Done." : "Something went wrong. Please try again.") };
  } catch {
    return { ok: false, message: "Network error. Please try again." };
  }
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes("@")) {
      setResult({ ok: false, message: "Please enter a valid email address." });
      return;
    }
    setLoading(true);
    setResult(await post("request", { email: email.trim() }));
    setLoading(false);
  };

  return (
    <div className={styles.authCard}>
      <h1 className={styles.authTitle}>Forgot password</h1>
      <p className={styles.authSubtitle}>Enter your account email. We will send a link to choose a new password.</p>
      {result && <div className={result.ok ? styles.authSuccessBanner : styles.authErrorBanner} role="status">{result.message}</div>}
      {!result?.ok && (
        <form onSubmit={submit} className={styles.authForm}>
          <div className={styles.authField}>
            <label htmlFor="reset-email" className={styles.authLabel}>Email</label>
            <input id="reset-email" type="email" className={styles.authInput} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" disabled={loading} required />
          </div>
          <button type="submit" className={`${styles.authSubmitBtn} ${styles.authSubmitBtn_dark}`} disabled={loading}>
            {loading ? "Sending..." : "Send reset link"}
          </button>
        </form>
      )}
      <p className={styles.authFooterText}>
        <Link href="/login/doctor" className={styles.authFooterLink}>Doctor login</Link> · <Link href="/login/facility" className={styles.authFooterLink}>Hospital login</Link>
      </p>
    </div>
  );
}

export function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const weak = passwordPolicyError(password);
    if (weak) return setResult({ ok: false, message: weak });
    if (password !== confirm) return setResult({ ok: false, message: "Passwords do not match." });
    setLoading(true);
    setResult(await post("confirm", { token, newPassword: password }));
    setLoading(false);
  };

  return (
    <div className={styles.authCard}>
      <h1 className={styles.authTitle}>Choose a new password</h1>
      {!token && <div className={styles.authErrorBanner}>This reset link is invalid or has expired.</div>}
      {result && <div className={result.ok ? styles.authSuccessBanner : styles.authErrorBanner} role="status">{result.message}</div>}
      {token && !result?.ok && (
        <form onSubmit={submit} className={styles.authForm}>
          <div className={styles.authField}>
            <label htmlFor="new-password" className={styles.authLabel}>New password</label>
            <input id="new-password" type="password" className={styles.authInput} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" disabled={loading} required />
            <PasswordRules value={password} />
          </div>
          <div className={styles.authField}>
            <label htmlFor="confirm-password" className={styles.authLabel}>Confirm password</label>
            <input id="confirm-password" type="password" className={styles.authInput} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" disabled={loading} required />
          </div>
          <button type="submit" className={`${styles.authSubmitBtn} ${styles.authSubmitBtn_dark}`} disabled={loading}>
            {loading ? "Saving..." : "Update password"}
          </button>
        </form>
      )}
      <p className={styles.authFooterText}>
        {result?.ok ? "Now " : ""}<Link href="/login/doctor" className={styles.authFooterLink}>Doctor login</Link> · <Link href="/login/facility" className={styles.authFooterLink}>Hospital login</Link>
      </p>
    </div>
  );
}
