// Local offline-first account store (zero external service required, $0).
// Uses Web Crypto PBKDF2-SHA256 salted hashing — never stores plaintext passwords.
// Clearly labeled as browser-local storage until a free Supabase project is connected.

import type { AuthResult, AuthSession, AuthUser, UserRole, UserSummaryRow } from "./types";

const ACCOUNTS_KEY = "vocal-chess.v3.local-accounts";
const SESSION_KEY = "vocal-chess.v3.session";
const RESET_KEY = "vocal-chess.v3.reset-requests";

interface StoredLocalAccount {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  emailVerified: boolean;
  saltHex: string;
  passwordHashHex: string;
  createdAt: string;
}

function getSafeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomHex(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(buf);
  } else {
    throw new Error("Secure random generator unavailable.");
  }
  return toHex(buf);
}

export async function hashPassword(password: string, saltHex: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto subtle API unavailable in this browser context.");
  }
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const saltBytes = fromHex(saltHex);
  const bits = await subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes.buffer as ArrayBuffer, iterations: 100_000, hash: "SHA-256" },
    baseKey,
    256
  );
  return toHex(new Uint8Array(bits));
}

function readAccounts(storage: Storage | null): StoredLocalAccount[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAccounts(storage: Storage | null, accounts: StoredLocalAccount[]): void {
  if (!storage) return;
  try {
    storage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore storage quota errors.
  }
}

function toAuthUser(acc: StoredLocalAccount): AuthUser {
  return {
    id: acc.id,
    email: acc.email,
    displayName: acc.displayName,
    role: acc.role,
    emailVerified: acc.emailVerified,
    provider: "local",
    createdAt: acc.createdAt,
  };
}

export function loadStoredSession(storage: Storage | null = getSafeStorage()): AuthSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as AuthSession;
    if (!session?.user?.id) return null;
    if (session.expiresAt && Date.now() > session.expiresAt) {
      storage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: AuthSession | null, storage: Storage | null = getSafeStorage()): void {
  if (!storage) return;
  try {
    if (!session) storage.removeItem(SESSION_KEY);
    else storage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors.
  }
}

export async function registerLocalAccount(
  emailRaw: string,
  password: string,
  displayNameRaw: string,
  storage: Storage | null = getSafeStorage()
): Promise<AuthResult> {
  const email = emailRaw.trim().toLowerCase();
  const displayName = displayNameRaw.trim().slice(0, 80);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  if (password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters." };
  }
  if (!displayName) {
    return { ok: false, error: "Display name is required." };
  }

  const accounts = readAccounts(storage);
  if (accounts.some((a) => a.email === email)) {
    return { ok: false, error: "An account with this email already exists locally." };
  }

  const saltHex = randomHex(16);
  const passwordHashHex = await hashPassword(password, saltHex);
  const isFirstLocalUser = accounts.length === 0;
  const account: StoredLocalAccount = {
    id: `local_${randomHex(8)}`,
    email,
    displayName,
    // First local account gets local admin strictly inside this browser for admin console demos.
    role: isFirstLocalUser ? "admin" : "user",
    emailVerified: false,
    saltHex,
    passwordHashHex,
    createdAt: new Date().toISOString(),
  };

  accounts.push(account);
  writeAccounts(storage, accounts);

  const session: AuthSession = {
    mode: "local",
    user: toAuthUser(account),
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  saveStoredSession(session, storage);
  return {
    ok: true,
    session,
    needsEmailVerification: true,
    message: "Local account created. Email verification requires Supabase Auth to send real emails.",
  };
}

export async function loginLocalAccount(
  emailRaw: string,
  password: string,
  storage: Storage | null = getSafeStorage()
): Promise<AuthResult> {
  const email = emailRaw.trim().toLowerCase();
  const accounts = readAccounts(storage);
  const found = accounts.find((a) => a.email === email);
  if (!found) return { ok: false, error: "Invalid email or password." };

  const attempt = await hashPassword(password, found.saltHex);
  if (attempt !== found.passwordHashHex) {
    return { ok: false, error: "Invalid email or password." };
  }

  const session: AuthSession = {
    mode: "local",
    user: toAuthUser(found),
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  saveStoredSession(session, storage);
  return { ok: true, session };
}

export function requestLocalPasswordReset(
  emailRaw: string,
  storage: Storage | null = getSafeStorage()
): AuthResult {
  const email = emailRaw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }
  try {
    storage?.setItem(RESET_KEY, JSON.stringify({ email, requestedAt: new Date().toISOString() }));
  } catch {
    // Ignore.
  }
  return {
    ok: true,
    message: "Password reset recorded locally. Connect Supabase Auth to send real recovery emails.",
  };
}

export function updateLocalDisplayName(
  userId: string,
  displayNameRaw: string,
  storage: Storage | null = getSafeStorage()
): AuthUser | null {
  const clean = displayNameRaw.trim().slice(0, 80);
  if (!clean) return null;
  const accounts = readAccounts(storage);
  const target = accounts.find((a) => a.id === userId);
  if (!target) return null;
  target.displayName = clean;
  writeAccounts(storage, accounts);
  const session = loadStoredSession(storage);
  if (session && session.user.id === userId) {
    session.user.displayName = clean;
    saveStoredSession(session, storage);
  }
  return toAuthUser(target);
}

/** Admin-only anonymized user listing (omits email addresses and password hashes). */
export function listLocalUserSummaries(storage: Storage | null = getSafeStorage()): UserSummaryRow[] {
  return readAccounts(storage).map((a) => ({
    id: a.id,
    displayName: a.displayName,
    role: a.role,
    emailVerified: a.emailVerified,
    createdAt: a.createdAt,
    provider: "local",
  }));
}

export function updateLocalUserRole(
  actorRole: UserRole,
  targetUserId: string,
  nextRole: UserRole,
  storage: Storage | null = getSafeStorage()
): { ok: boolean; error?: string } {
  if (actorRole !== "admin") {
    return { ok: false, error: "Forbidden: admin role required." };
  }
  if (nextRole === "guest") {
    return { ok: false, error: "Cannot assign guest role to a registered account." };
  }
  const accounts = readAccounts(storage);
  const target = accounts.find((a) => a.id === targetUserId);
  if (!target) return { ok: false, error: "Account not found." };
  target.role = nextRole;
  writeAccounts(storage, accounts);
  return { ok: true };
}
