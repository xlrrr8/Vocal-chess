import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { AuthResult, AuthSession, AuthUser, Permission, UserRole } from "./types";
import { hasPermission, isAtLeastRole } from "./types";
import { SupabaseRestAuthClient, getSupabaseConfig } from "./supabaseRestClient";
import {
  loadStoredSession,
  loginLocalAccount,
  registerLocalAccount,
  requestLocalPasswordReset,
  saveStoredSession,
  updateLocalDisplayName,
} from "./localAccountStore";
import { hasPendingGuestData, migrateGuestDataToAccount } from "../sync/migrationService";
import type { MigrationResult } from "../sync/migrationService";
import { recordTelemetryEvent } from "../admin/telemetry";

const GUEST_USER: AuthUser = {
  id: "guest",
  email: "",
  displayName: "Guest Player",
  role: "guest",
  emailVerified: false,
  provider: "guest",
  createdAt: new Date(0).toISOString(),
};

interface AuthContextValue {
  user: AuthUser;
  session: AuthSession | null;
  isAuthenticated: boolean;
  authBackend: "supabase" | "local";
  hasGuestDataToMigrate: boolean;
  login: (email: string, password: string) => Promise<AuthResult>;
  register: (email: string, password: string, displayName: string) => Promise<AuthResult>;
  recoverPassword: (email: string) => Promise<AuthResult>;
  startGoogleOAuth: () => string | null;
  logout: () => Promise<void>;
  updateDisplayName: (nextName: string) => boolean;
  migrateGuestData: (clearGuestAfter?: boolean) => MigrationResult;
  can: (permission: Permission) => boolean;
  hasMinRole: (role: UserRole) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const supabaseConfig = useMemo(() => {
    try {
      return getSupabaseConfig();
    } catch {
      return null;
    }
  }, []);

  const supabaseClient = useMemo(
    () => (supabaseConfig ? new SupabaseRestAuthClient(supabaseConfig) : null),
    [supabaseConfig]
  );

  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [guestDataVersion, setGuestDataVersion] = useState(0);

  const authBackend: "supabase" | "local" = supabaseClient ? "supabase" : "local";
  const user = session?.user ?? GUEST_USER;
  const isAuthenticated = Boolean(session?.user);

  const hasGuestDataToMigrate = useMemo(
    () => isAuthenticated && hasPendingGuestData(),
    [isAuthenticated, guestDataVersion]
  );

  useEffect(() => {
    recordTelemetryEvent("page_view", "info", "Application session initialized");
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      const res = supabaseClient
        ? await supabaseClient.signInWithPassword(email, password)
        : await loginLocalAccount(email, password);
      if (res.ok && res.session) {
        setSession(res.session);
        saveStoredSession(res.session);
        setGuestDataVersion((v) => v + 1);
        recordTelemetryEvent("auth_login", "info", `Login succeeded (${res.session.mode})`);
      } else {
        recordTelemetryEvent("auth_login_failed", "warn", res.error || "Login failed");
      }
      return res;
    },
    [supabaseClient]
  );

  const register = useCallback(
    async (email: string, password: string, displayName: string): Promise<AuthResult> => {
      const res = supabaseClient
        ? await supabaseClient.signUp(email, password, displayName)
        : await registerLocalAccount(email, password, displayName);
      if (res.ok && res.session) {
        setSession(res.session);
        saveStoredSession(res.session);
        setGuestDataVersion((v) => v + 1);
        recordTelemetryEvent("auth_register", "info", `Account registered (${res.session.mode})`);
      }
      return res;
    },
    [supabaseClient]
  );

  const recoverPassword = useCallback(
    async (email: string): Promise<AuthResult> => {
      const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/#/auth` : "";
      if (supabaseClient) {
        return supabaseClient.sendPasswordRecovery(email, redirectTo);
      }
      return requestLocalPasswordReset(email);
    },
    [supabaseClient]
  );

  const startGoogleOAuth = useCallback((): string | null => {
    if (!supabaseClient || typeof window === "undefined") return null;
    return supabaseClient.getGoogleOAuthUrl(`${window.location.origin}/#/dashboard`);
  }, [supabaseClient]);

  const logout = useCallback(async () => {
    if (supabaseClient && session?.accessToken) {
      await supabaseClient.signOut(session.accessToken);
    }
    setSession(null);
    saveStoredSession(null);
    recordTelemetryEvent("auth_logout", "info", "User signed out");
  }, [supabaseClient, session]);

  const updateDisplayName = useCallback(
    (nextName: string): boolean => {
      if (!session) return false;
      if (session.mode === "local") {
        const updated = updateLocalDisplayName(session.user.id, nextName);
        if (!updated) return false;
        setSession({ ...session, user: updated });
        return true;
      }
      const clean = nextName.trim().slice(0, 80);
      if (!clean) return false;
      const updatedSession: AuthSession = { ...session, user: { ...session.user, displayName: clean } };
      setSession(updatedSession);
      saveStoredSession(updatedSession);
      return true;
    },
    [session]
  );

  const migrateGuestData = useCallback(
    (clearGuestAfter = false): MigrationResult => {
      if (!session) {
        return { migrated: false, gamesMigrated: 0, exercisesMerged: 0, mistakesMerged: 0, reason: "Not signed in" };
      }
      const result = migrateGuestDataToAccount(session.user.id, { clearGuestAfter });
      if (result.migrated) {
        recordTelemetryEvent("guest_migration", "info", `Migrated guest data (${result.gamesMigrated} game)`);
      }
      setGuestDataVersion((v) => v + 1);
      return result;
    },
    [session]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      isAuthenticated,
      authBackend,
      hasGuestDataToMigrate,
      login,
      register,
      recoverPassword,
      startGoogleOAuth,
      logout,
      updateDisplayName,
      migrateGuestData,
      can: (permission) => hasPermission(user.role, permission),
      hasMinRole: (role) => isAtLeastRole(user.role, role),
    }),
    [
      user,
      session,
      isAuthenticated,
      authBackend,
      hasGuestDataToMigrate,
      login,
      register,
      recoverPassword,
      startGoogleOAuth,
      logout,
      updateDisplayName,
      migrateGuestData,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
