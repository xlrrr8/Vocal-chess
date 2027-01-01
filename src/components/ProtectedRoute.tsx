import React from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../platform/auth/AuthContext";
import type { UserRole } from "../platform/auth/types";

interface ProtectedRouteProps {
  children: React.ReactElement;
  minRole?: UserRole;
}

/**
 * Reusable RBAC-aware route guard.
 * Unauthenticated users redirect to /auth; insufficient roles get an honest 403 panel.
 */
const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, minRole = "user" }) => {
  const { isAuthenticated, hasMinRole, user } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/auth" replace />;
  }

  if (!hasMinRole(minRole)) {
    return (
      <div className="mode-page">
        <main id="main-content" className="mode-shell" tabIndex={-1}>
          <section className="card pgn-card" style={{ maxWidth: 560, margin: "40px auto", textAlign: "center" }}>
            <h1>Access Restricted</h1>
            <p className="result-text">
              This page requires <strong>{minRole}</strong> permission. Your current role is <strong>{user.role}</strong>.
            </p>
            <div className="assistance-actions" style={{ justifyContent: "center" }}>
              <Link to="/dashboard" className="primary-btn" style={{ textDecoration: "none" }}>
                Go to Dashboard
              </Link>
              <Link to="/modes" className="ghost-btn">
                Play Chess
              </Link>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return children;
};

export default ProtectedRoute;
