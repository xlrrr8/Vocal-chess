import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AppShell from "../components/AppShell";
import { useAuth } from "../platform/auth/AuthContext";
import { listLocalUserSummaries, updateLocalUserRole } from "../platform/auth/localAccountStore";
import type { UserRole, UserSummaryRow } from "../platform/auth/types";
import { clearTelemetry, loadCounters, loadTelemetryEvents } from "../platform/admin/telemetry";

interface HealthSnapshot {
  status?: string;
  coachConfigured?: boolean;
  publicAiEnabled?: boolean;
  adminOnlyAi?: boolean;
  atomicQuotaMode?: string;
  quotas?: {
    userHourly?: number;
    userDaily?: number;
    globalDaily?: number;
    ipRpm?: number;
    maxOutputTokens?: number;
  };
}

const AdminPage: React.FC = () => {
  const { user, session, authBackend, supabaseClient } = useAuth();
  const [users, setUsers] = useState<UserSummaryRow[]>(() => listLocalUserSummaries());
  const [counters, setCounters] = useState(() => loadCounters());
  const [events, setEvents] = useState(() => loadTelemetryEvents());
  const [healthText, setHealthText] = useState<string>("Checking...");
  const [healthData, setHealthData] = useState<HealthSnapshot | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    document.title = "Admin Console | Vocal Chess";
    void fetch("/api/health", { signal: AbortSignal.timeout(2500) })
      .then((r) => r.json())
      .then((d: HealthSnapshot) => {
        setHealthData(d);
        setHealthText(
          `Proxy: ${d.status ?? "ok"} · Online AI: ${d.coachConfigured ? "Enabled" : "Disabled (Safe)"}`
        );
      })
      .catch(() => setHealthText("Proxy offline (Static / Offline-first mode active)"));

    if (authBackend === "supabase" && supabaseClient && session?.accessToken) {
      void supabaseClient.listUsersAsAdmin(session.accessToken).then((res) => {
        if (res.ok && res.data) setUsers(res.data);
        else if (res.notMigrated) setNotice("Run supabase/migrations/001_vocal_chess_v3.sql in Supabase SQL Editor to enable cloud user management.");
      });
    }
  }, [authBackend, supabaseClient, session?.accessToken]);

  const changeRole = async (targetId: string, nextRole: UserRole) => {
    if (authBackend === "supabase" && supabaseClient && session?.accessToken) {
      const res = await supabaseClient.updateRoleAsAdmin(targetId, nextRole, session.accessToken);
      if (res.ok) {
        const refreshed = await supabaseClient.listUsersAsAdmin(session.accessToken);
        if (refreshed.ok && refreshed.data) setUsers(refreshed.data);
        setNotice(`Updated cloud role to ${nextRole}.`);
      } else {
        setNotice(res.error || "Forbidden or migration pending.");
      }
      return;
    }
    const res = updateLocalUserRole(user.role, targetId, nextRole);
    if (res.ok) {
      setUsers(listLocalUserSummaries());
      setNotice(`Updated role to ${nextRole}.`);
    } else {
      setNotice(res.error || "Could not update role.");
    }
  };

  const handleClearLog = () => {
    clearTelemetry();
    setCounters(loadCounters());
    setEvents(loadTelemetryEvents());
    setNotice("Cleared local telemetry log.");
  };

  return (
    <AppShell
      title="Admin Console"
      subtitle={`Privacy-minimized operational overview (${authBackend === "supabase" ? "Supabase Mode" : "Local Browser Mode"}). Emails, passwords, and private PGNs are never displayed.`}
    >
      <div className="dashboard-toolbar">
        <Link to="/dashboard" className="ghost-btn back-btn">
          <span className="back-arrow" aria-hidden="true">←</span> Back to Dashboard
        </Link>
      </div>

      {notice && <p className="pgn-status" role="status" style={{ marginBottom: 14 }}>{notice}</p>}

      <div className="dashboard-grid">
        <section className="card pgn-card">
          <h2 className="card-title">Service Health</h2>
          <p className="assistance-description">{healthText}</p>
          <p className="analysis-note">Network: {typeof navigator !== "undefined" && navigator.onLine ? "Online" : "Offline"}</p>
        </section>

        <section className="card pgn-card">
          <h2 className="card-title">AI Quota &amp; Guardrail Monitor</h2>
          <div className="vc-quota-pills">
            <span className="badge">Kill Switch: {healthData?.publicAiEnabled ? "OPEN" : "SAFE (OFF)"}</span>
            <span className="badge">Access: {healthData?.adminOnlyAi === false ? "Verified Users" : "Admin Only"}</span>
            <span className="badge">Atomicity: {healthData?.atomicQuotaMode ?? "supabase-rpc"}</span>
          </div>
          <p className="analysis-note" style={{ marginTop: 10 }}>
            Limits: <strong>{healthData?.quotas?.userHourly ?? 5}/hr</strong> per user ·{" "}
            <strong>{healthData?.quotas?.userDaily ?? 10}/day</strong> per user ·{" "}
            <strong>{healthData?.quotas?.globalDaily ?? 80}/day</strong> global ·{" "}
            <strong>{healthData?.quotas?.ipRpm ?? 3} RPM</strong>/IP ·{" "}
            Max output: <strong>{healthData?.quotas?.maxOutputTokens ?? 220} tokens</strong>.
          </p>
        </section>

        <section className="card pgn-card" style={{ gridColumn: "1 / -1" }}>
          <h2 className="card-title">Usage Statistics (Anonymized)</h2>
          <div className="stats-grid" style={{ marginTop: 8 }}>
            <div className="stat-item"><span>{counters.pageViews}</span><label>Sessions</label></div>
            <div className="stat-item"><span>{counters.gamesStarted}</span><label>Games Started</label></div>
            <div className="stat-item"><span>{counters.exercisesCompleted}</span><label>Exercises Solved</label></div>
            <div className="stat-item blunder"><span>{counters.errorsRecorded}</span><label>Errors</label></div>
          </div>
        </section>

        <section className="card pgn-card" style={{ gridColumn: "1 / -1" }}>
          <h2 className="card-title">User Management &amp; Roles</h2>
          {users.length ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Display Name</th>
                    <th>Provider</th>
                    <th>Role</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td><code>{u.id}</code></td>
                      <td>{u.displayName}</td>
                      <td>{u.provider}</td>
                      <td>
                        <select
                          aria-label={`Role for ${u.displayName}`}
                          value={u.role}
                          onChange={(e) => void changeRole(u.id, e.target.value as UserRole)}
                        >
                          <option value="user">user</option>
                          <option value="coach">coach</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="assistance-description">No local registered accounts found yet.</p>
          )}
        </section>

        <section className="card pgn-card" style={{ gridColumn: "1 / -1" }}>
          <div className="card-header">
            <h2 className="card-title">Error &amp; Event Monitor</h2>
            <button type="button" className="ghost-btn danger" onClick={handleClearLog}>Clear Log</button>
          </div>
          {events.length ? (
            <ul className="roadmap-list" style={{ maxHeight: 220, overflowY: "auto" }}>
              {events.map((evt) => (
                <li key={evt.id}>
                  <span>
                    <strong className={`cpl-tag cpl-${evt.severity === "error" ? "blunder" : evt.severity === "warn" ? "mistake" : "inaccuracy"}`}>
                      {evt.severity}
                    </strong>{" "}
                    <code>{evt.eventType}</code> — {evt.summary}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="assistance-description">No events recorded.</p>
          )}
        </section>
      </div>
    </AppShell>
  );
};

export default AdminPage;
