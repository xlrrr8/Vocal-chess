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
import { hasPendingGuestData, loadAccountData, migrateGuestDataToAccount } from "../sync/migrationService";
import type { MigrationResult } from "../sync/migrationService";
import { enqueueSyncItem, flushSyncQueue, clearSyncQueueForUser } from "../sync/syncEngine";
import {
  dispatchQueuedSyncItem,
  pushLearningProfileToCloud,
  pushMemoryEntryToCloud,
  pushSavedGameToCloud,
} from "../sync/supabaseCloudSync";
import type { LearningProfile } from "../../learning/learningProfile";
import type { SavedGameRecord } from "../../gamePersistence";
import type { MemoryEntry } from "../memory/accountMemory";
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
  supabaseClient: SupabaseRestAuthClient | null;
  hasGuestDataToMigrate: boolean;
  syncNotice: string;
  login: (email: string, password: string) => Promise<AuthResult>;
  register: (email: string, password: string, displayName: string) => Promise<AuthResult>;
  recoverPassword: (email: string) => Promise<AuthResult>;
  startGoogleOAuth: () => string | null;
  logout: () => Promise<void>;
  updateDisplayName: (nextName: string) => boolean;
  migrateGuestData: (clearGuestAfter?: boolean) => MigrationResult;
  syncLearning: (profile: LearningProfile) => Promise<void>;
  syncGame: (record: SavedGameRecord) => Promise<void>;
  syncMemory: (entry: Omit<MemoryEntry, "id" | "userId" | "updatedAt">) => Promise<void>;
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
  const [syncNotice, setSyncNotice] = useState("");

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

  // Refresh expiring Supabase session & flush offline sync queue on reconnect.
  useEffect(() => {
    if (!supabaseClient || !session || session.mode !== "supabase") return;
    const maybeRefresh = async () => {
      if (session.refreshToken && session.expiresAt && Date.now() > session.expiresAt - 5 * 60_000) {
        const refreshed = await supabaseClient.refreshSession(session.refreshToken);
        if (refreshed.ok && refreshed.session) {
          setSession(refreshed.session);
          saveStoredSession(refreshed.session);
        }
      }
      if (session.accessToken) {
        const r = await flushSyncQueue(
          (item) => dispatchQueuedSyncItem(supabaseClient, session.accessToken!, item),
          undefined,
          session.user.id
        );
        if (r.synced > 0) setSyncNotice(`Synced ${r.synced} queued update(s) to Supabase.`);
      }
    };
    void maybeRefresh();
    const onOnline = () => { void maybeRefresh(); };
    window.addEventListener("online", onOnline);
    // Long online chess games may outlast the original access token.
    const refreshTimer = window.setInterval(() => {
      if (session.refreshToken && session.expiresAt && Date.now() > session.expiresAt - 5 * 60_000) void maybeRefresh();
    }, 60_000);
    return () => { window.removeEventListener("online", onOnline); window.clearInterval(refreshTimer); };
  }, [supabaseClient, session?.user.id, session?.accessToken]);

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
    const prevUserId = session?.user.id;
    if (supabaseClient && session?.accessToken) {
      await supabaseClient.signOut(session.accessToken);
    }
    if (prevUserId) {
      clearSyncQueueForUser(prevUserId);
    }
    setSession(null);
    setSyncNotice("");
    saveStoredSession(null);
    setGuestDataVersion((v) => v + 1);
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
      if (session.mode === "supabase" && supabaseClient && session.accessToken) {
        void supabaseClient.updateDisplayName(session.user.id, clean, session.accessToken);
      }
      const updatedSession: AuthSession = { ...session, user: { ...session.user, displayName: clean } };
      setSession(updatedSession);
      saveStoredSession(updatedSession);
      return true;
    },
    [session, supabaseClient]
  );

  const syncLearning = useCallback(
    async (profile: LearningProfile) => {
      if (!supabaseClient || !session || session.mode !== "supabase" || !session.accessToken) return;
      const res = await pushLearningProfileToCloud(supabaseClient, session.user.id, session.accessToken, profile);
      if (res.ok) {
        setSyncNotice("Synced learning progress to cloud.");
      } else if (res.notMigrated) {
        setSyncNotice("Cloud tables not migrated yet — saved locally.");
      } else {
        enqueueSyncItem({
          id: `learning_${session.user.id}`,
          userId: session.user.id,
          entity: "learning",
          payload: profile as unknown as Record<string, unknown>,
          updatedAt: new Date().toISOString(),
        });
        setSyncNotice("Offline — learning progress queued for sync.");
      }
    },
    [supabaseClient, session]
  );

  const syncGame = useCallback(
    async (record: SavedGameRecord) => {
      if (!supabaseClient || !session || session.mode !== "supabase" || !session.accessToken) return;
      const res = await pushSavedGameToCloud(supabaseClient, session.user.id, session.accessToken, record);
      if (!res.ok && !res.notMigrated) {
        enqueueSyncItem({
          id: `game_${record.mode}_${session.user.id}`,
          userId: session.user.id,
          entity: "game",
          payload: record as unknown as Record<string, unknown>,
          updatedAt: new Date().toISOString(),
        });
      }
    },
    [supabaseClient, session]
  );

  const syncMemory = useCallback(
    async (entry: Omit<MemoryEntry, "id" | "userId" | "updatedAt">) => {
      if (!supabaseClient || !session || session.mode !== "supabase" || !session.accessToken) return;
      const res = await pushMemoryEntryToCloud(supabaseClient, session.user.id, session.accessToken, entry);
      if (!res.ok && !res.notMigrated) {
        enqueueSyncItem({
          id: `memory_${Date.now()}`,
          userId: session.user.id,
          entity: "memory",
          payload: entry as unknown as Record<string, unknown>,
          updatedAt: new Date().toISOString(),
        });
      }
    },
    [supabaseClient, session]
  );

  const migrateGuestData = useCallback(
    (clearGuestAfter = false): MigrationResult => {
      if (!session) {
        return { migrated: false, gamesMigrated: 0, exercisesMerged: 0, mistakesMerged: 0, reason: "Not signed in" };
      }
      const result = migrateGuestDataToAccount(session.user.id, { clearGuestAfter });
      if (result.migrated) {
        recordTelemetryEvent("guest_migration", "info", `Migrated guest data (${result.gamesMigrated} game)`);
        if (session.mode === "supabase" && supabaseClient && session.accessToken) {
          const bundle = loadAccountData(session.user.id);
          if (bundle) {
            void pushLearningProfileToCloud(supabaseClient, session.user.id, session.accessToken, bundle.learningProfile);
            if (bundle.savedGame) {
              void pushSavedGameToCloud(supabaseClient, session.user.id, session.accessToken, bundle.savedGame);
            }
          }
        }
      }
      setGuestDataVersion((v) => v + 1);
      return result;
    },
    [session, supabaseClient]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      isAuthenticated,
      authBackend,
      supabaseClient,
      hasGuestDataToMigrate,
      syncNotice,
      login,
      register,
      recoverPassword,
      startGoogleOAuth,
      logout,
      updateDisplayName,
      migrateGuestData,
      syncLearning,
      syncGame,
      syncMemory,
      can: (permission) => hasPermission(user.role, permission),
      hasMinRole: (role) => isAtLeastRole(user.role, role),
    }),
    [
      user,
      session,
      isAuthenticated,
      authBackend,
      supabaseClient,
      hasGuestDataToMigrate,
      syncNotice,
      login,
      register,
      recoverPassword,
      startGoogleOAuth,
      logout,
      updateDisplayName,
      migrateGuestData,
      syncLearning,
      syncGame,
      syncMemory,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

