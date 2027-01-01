import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../platform/auth/AuthContext";
import { usePreferences } from "../platform/preferences/PreferencesContext";
import { getAvatarSpec, loadProfileExtras } from "../platform/profile/userProfileExtras";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface AppShellProps {
  title: string;
  subtitle?: string;
  hideHeader?: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: "/", label: "Home", icon: "⌂" },
  { to: "/modes", label: "Play Modes", icon: "♟" },
  { to: "/dashboard", label: "Dashboard", icon: "◫" },
  { to: "/assistant", label: "AI Assistant", icon: "✦" },
  { to: "/history", label: "History & Stats", icon: "◴" },
  { to: "/settings", label: "Settings & Voice", icon: "◈" },
];

const AppShell: React.FC<AppShellProps> = ({ title, subtitle, hideHeader = false, children }) => {
  const { pathname } = useLocation();
  const { isAuthenticated, user, hasMinRole } = useAuth();
  const { effectiveTheme, updateAppearance } = usePreferences();
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [navOpen, setNavOpen] = useState(false);

  const avatar = getAvatarSpec(loadProfileExtras(user.id).avatarId);
  useEffect(() => {
    setNavOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice.catch(() => undefined);
    setInstallPrompt(null);
  };

  return (
    <div className="vc-layout">
      <aside className={`vc-sidebar ${navOpen ? "vc-sidebar-open" : ""}`} aria-label="Workspace navigation">
        <div className="vc-brand">
          <Link to="/" className="vc-brand-mark" style={{ textDecoration: "none" }} aria-label="Vocal Chess Home">
            V
          </Link>
          <div>
            <strong>Vocal Chess</strong>
            <span className="vc-version-pill">4.0</span>
          </div>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm vc-nav-toggle"
            aria-expanded={navOpen}
            aria-controls="vc-navigation-links"
            aria-label="Toggle navigation menu"
            onClick={() => setNavOpen((v) => !v)}
          >
            ☰
          </button>
        </div>

        <nav id="vc-navigation-links" className="vc-nav-list" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`vc-nav-item ${active ? "vc-nav-active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={() => setNavOpen(false)}
              >
                <span aria-hidden="true" className="vc-nav-icon">{item.icon}</span>
                <span>{item.label}</span>
              </Link>
            );
          })}
          {hasMinRole("admin") && (
            <Link
              to="/admin"
              className={`vc-nav-item ${pathname === "/admin" ? "vc-nav-active" : ""}`}
              aria-current={pathname === "/admin" ? "page" : undefined}
              onClick={() => setNavOpen(false)}
            >
              <span aria-hidden="true" className="vc-nav-icon">⚙</span>
              <span>Admin Console</span>
            </Link>
          )}
        </nav>

        <div className="vc-sidebar-footer">
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm"
            style={{ width: "100%" }}
            onClick={() => updateAppearance({ uiTheme: effectiveTheme === "dark" ? "light" : "dark" })}
          >
            {effectiveTheme === "dark" ? "☀ Light Theme" : "☾ Dark Theme"}
          </button>
          {installPrompt && (
            <button type="button" className="ds-btn ds-btn-primary ds-btn-sm" style={{ width: "100%" }} onClick={() => void handleInstall()}>
              Install App
            </button>
          )}
          <Link to={isAuthenticated ? "/dashboard" : "/auth"} className="vc-account-card" onClick={() => setNavOpen(false)}>
            <span
              className="vc-avatar"
              aria-hidden="true"
              style={{ background: avatar.bg, color: avatar.accent, border: `1px solid ${avatar.accent}55` }}
            >
              {isAuthenticated ? avatar.glyph : "G"}
            </span>
            <div className="vc-account-meta">
              <strong>{isAuthenticated ? user.displayName : "Guest Player"}</strong>
              <span>{isAuthenticated ? user.role : "Sign in for sync"}</span>
            </div>
          </Link>
        </div>
      </aside>

      <main id="main-content" className="vc-content" tabIndex={-1}>
        {!hideHeader && (
          <header className="vc-page-header">
            <div>
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {pathname !== "/settings" && <Link to="/settings" className="ds-btn ds-btn-secondary">Customize</Link>}
              {pathname !== "/modes" && <Link to="/modes" className="ds-btn ds-btn-primary">Play Chess →</Link>}
            </div>
          </header>
        )}
        {children}
      </main>
    </div>
  );
};

export default AppShell;
