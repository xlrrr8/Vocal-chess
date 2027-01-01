// Domain-agnostic Authentication & RBAC contracts (zero React/chess coupling).
// Directly reusable in the AI Personalized Learning & Career Development Ecosystem.

export type UserRole = "guest" | "user" | "coach" | "admin";

export type Permission =
  | "play:game"
  | "use:coach"
  | "read:own_data"
  | "write:own_data"
  | "author:exercises"
  | "read:admin_stats"
  | "manage:roles";

const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  guest: ["play:game", "use:coach"],
  user: ["play:game", "use:coach", "read:own_data", "write:own_data"],
  coach: ["play:game", "use:coach", "read:own_data", "write:own_data", "author:exercises"],
  admin: [
    "play:game",
    "use:coach",
    "read:own_data",
    "write:own_data",
    "author:exercises",
    "read:admin_stats",
    "manage:roles",
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function isAtLeastRole(role: UserRole, minimum: UserRole): boolean {
  const rank: Record<UserRole, number> = { guest: 0, user: 1, coach: 2, admin: 3 };
  return rank[role] >= rank[minimum];
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  emailVerified: boolean;
  provider: "guest" | "local" | "supabase" | "google";
  createdAt: string;
}

export interface AuthSession {
  user: AuthUser;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  mode: "guest" | "local" | "supabase";
}

export interface AuthResult {
  ok: boolean;
  session?: AuthSession;
  message?: string;
  error?: string;
  needsEmailVerification?: boolean;
}

export interface UserSummaryRow {
  id: string;
  displayName: string;
  role: UserRole;
  emailVerified: boolean;
  createdAt: string;
  provider: AuthUser["provider"];
}
