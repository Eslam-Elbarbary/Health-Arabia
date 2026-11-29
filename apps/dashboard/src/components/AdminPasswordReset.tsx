import { useState, type FormEvent } from "react";
import { tr } from "../i18n";
import { confirmPasswordReset, requestPasswordReset } from "../api";

// Forgot-password (mode "request") and set-new-password (mode "confirm", token from the emailed link). Reuses the login card styles.
export function AdminPasswordReset({ mode, onBackToLogin }: { mode: "request" | "confirm"; onBackToLogin: () => void }) {
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === "request") {
      if (!email.includes("@")) return setError(tr("Please enter a valid email address format."));
    } else {
      if (password.length < 8 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/d/.test(password) || !/[^A-Za-z0-9]/.test(password)) return setError(tr("Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number and a symbol."));
      if (password !== confirm) return setError(tr("Passwords do not match."));
    }
    setLoading(true);
    try {
      setDone(mode === "request" ? await requestPasswordReset(email.trim()) : await confirmPasswordReset(token, password));
    } catch (err: any) {
      setError(err.message || tr("Something went wrong. Please try again."));
    }
    setLoading(false);
  };

  return (
    <div className="loginPageContainer">
      <div className="loginBackgroundGlow" />
      <div className="loginCardWrapper">
        <div className="loginCard">
          <div className="loginHeader">
            <div className="loginLogoRow">
              <img src="/brand/health-arabia-logo.png" alt={tr("Health Arabia Logo")} className="loginBrandLogo" />
              <span className="adminConsolePill">{tr("Platform Admin")}</span>
            </div>
            <h1 className="loginTitle">{mode === "request" ? tr("Forgot password") : tr("Choose a new password")}</h1>
            {mode === "request" && <p className="loginSubtitle">{tr("Enter your administrator email. We will send a link to choose a new password.")}</p>}
          </div>
          {mode === "confirm" && !token && <div className="loginAlertError" role="alert"><div className="loginAlertContent"><span>{tr("This reset link is invalid or has expired.")}</span></div></div>}
          {error && <div className="loginAlertError" role="alert"><div className="loginAlertContent"><span>{error}</span></div></div>}
          {done && <div className="loginAlertSuccess" role="status"><div className="loginAlertContent"><span>{done}</span></div></div>}
          {!done && (mode === "request" || token) && (
            <form onSubmit={submit} className="loginForm" noValidate>
              {mode === "request" ? (
                <div className="loginField">
                  <label htmlFor="reset-email" className="loginLabel">{tr("Administrator Email")}</label>
                  <input id="reset-email" name="email" type="email" className="loginInput" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" disabled={loading} />
                </div>
              ) : (
                <>
                  <div className="loginField">
                    <label htmlFor="new-password" className="loginLabel">{tr("New password")}</label>
                    <input id="new-password" type="password" className="loginInput" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" disabled={loading} />
                  </div>
                  <div className="loginField">
                    <label htmlFor="confirm-password" className="loginLabel">{tr("Confirm password")}</label>
                    <input id="confirm-password" type="password" className="loginInput" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" disabled={loading} />
                  </div>
                </>
              )}
              <button type="submit" className="loginSubmitBtn" disabled={loading}>
                {loading ? tr("Please wait...") : mode === "request" ? tr("Send reset link") : tr("Update password")}
              </button>
            </form>
          )}
          <p className="loginSubtitle" style={{ marginTop: 16 }}>
            <a href="/login" onClick={(e) => { e.preventDefault(); onBackToLogin(); }}>{tr("Back to sign in")}</a>
          </p>
        </div>
      </div>
    </div>
  );
}
