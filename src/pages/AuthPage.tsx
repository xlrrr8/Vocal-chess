import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../platform/auth/AuthContext";

type AuthTab = "login" | "register" | "recover";

const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get("return") || "";
  const returnTo = /^\/online(?:\/[0-9a-f]{16})?$/.test(requested) ? requested : "/dashboard";
  const { authBackend, isAuthenticated, user, login, register, recoverPassword, startGoogleOAuth } = useAuth();
  const [tab, setTab] = useState<AuthTab>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    document.title = "Account | Vocal Chess";
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      if (tab === "login") {
        const res = await login(email, password);
        if (res.ok) {
          navigate(returnTo);
        } else {
          setFeedback({ kind: "error", text: res.error || "Sign in failed." });
        }
      } else if (tab === "register") {
        const res = await register(email, password, displayName);
        if (res.ok) {
          if (res.session) navigate(returnTo);
          else setFeedback({ kind: "ok", text: res.message || "Account created. Verify your email." });
        } else {
          setFeedback({ kind: "error", text: res.error || "Registration failed." });
        }
      } else {
        const res = await recoverPassword(email);
        setFeedback({
          kind: res.ok ? "ok" : "error",
          text: res.ok ? res.message || "Recovery initiated." : res.error || "Could not reset password.",
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const googleUrl = startGoogleOAuth();

  return (
    <div className="mode-page">
      <main id="main-content" className="mode-shell auth-shell" tabIndex={-1} aria-labelledby="auth-title">
        <div className="mode-navigation">
          <Link to="/" className="ghost-btn back-btn">
            <span className="back-arrow" aria-hidden="true">←</span> Back to Home
          </Link>
        </div>

        <section className="card pgn-card auth-card">
          <div className="card-header">
            <h1 id="auth-title" style={{ margin: 0, fontSize: "1.6rem" }}>Vocal Chess Account</h1>
            <span className="badge">
              {authBackend === "supabase" ? "Supabase Auth" : "Local Account Mode"}
            </span>
          </div>

          <p className="assistance-description">
            {authBackend === "supabase"
              ? "Connected to Supabase Free-Tier Auth with Row Level Security."
              : "No cloud project connected yet. Accounts created here are hashed (PBKDF2-SHA256) and stored locally in your browser. Guest play stays fully available."}
          </p>

          {isAuthenticated && (
            <div className="saved-game-banner" role="status" style={{ marginBottom: 14 }}>
              <span>Signed in as <strong>{user.displayName}</strong> ({user.role}).</span>
              <Link to={returnTo} className="ghost-btn">{returnTo === "/dashboard" ? "Open Dashboard" : "Return to online play"}</Link>
            </div>
          )}

          <div className="auth-tabs" role="tablist" aria-label="Account actions">
            <button type="button" role="tab" aria-selected={tab === "login"} className={`ghost-btn ${tab === "login" ? "active-toggle" : ""}`} onClick={() => { setTab("login"); setFeedback(null); }}>
              Sign In
            </button>
            <button type="button" role="tab" aria-selected={tab === "register"} className={`ghost-btn ${tab === "register" ? "active-toggle" : ""}`} onClick={() => { setTab("register"); setFeedback(null); }}>
              Create Account
            </button>
            <button type="button" role="tab" aria-selected={tab === "recover"} className={`ghost-btn ${tab === "recover" ? "active-toggle" : ""}`} onClick={() => { setTab("recover"); setFeedback(null); }}>
              Reset Password
            </button>
          </div>

          <form className="auth-form" onSubmit={(e) => void handleSubmit(e)}>
            {tab === "register" && (
              <label className="auth-field">
                <span>Display name</span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Alex"
                  autoComplete="name"
                />
              </label>
            )}
            <label className="auth-field">
              <span>Email address</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
              />
            </label>
            {tab !== "recover" && (
              <label className="auth-field">
                <span>Password</span>
                <input
                  type="password"
                  required
                  minLength={tab === "register" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === "register" ? "Minimum 8 characters" : "Enter password"}
                  autoComplete={tab === "register" ? "new-password" : "current-password"}
                />
              </label>
            )}

            {feedback && (
              <p className={`pipeline-feedback ${feedback.kind === "error" ? "error" : ""}`} role="status">
                {feedback.text}
              </p>
            )}

            <div className="assistance-actions">
              <button type="submit" className="primary-btn" disabled={busy}>
                {busy ? "Working..." : tab === "login" ? "Sign In" : tab === "register" ? "Create Account" : "Send Reset Link"}
              </button>
              <Link to="/modes" className="ghost-btn">
                Continue as Guest
              </Link>
            </div>
          </form>

          <div className="auth-oauth-row">
            {googleUrl ? (
              <>
                <a href={googleUrl} className="ghost-btn" style={{ width: "100%", justifyContent: "center" }}>
                  Continue with Google (Supabase OAuth)
                </a>
                <p className="analysis-note" style={{ marginTop: 6, marginBottom: 0 }}>
                  Requires Google OAuth provider to be enabled in your Supabase Auth project settings.
                </p>
              </>
            ) : (
              <p className="analysis-note">
                Google OAuth unlocks automatically when free Supabase Auth credentials (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) are configured.
              </p>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};

export default AuthPage;

