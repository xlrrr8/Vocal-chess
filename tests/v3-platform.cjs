// Automated tests for Vocal Chess 3.0 Platform Core:
//   - RBAC permissions & role hierarchy
//   - Supabase service_role JWT blocker
//   - Local Web Crypto PBKDF2 auth (register/login/reject/reset/admin-only roles/no email leaks)
//   - Idempotent guest-to-account migration (zero duplicate inflation)
//   - Offline sync queue retries & flushing
//   - Cross-session AI memory & privacy-safe telemetry
//   - PostgreSQL RLS migration & PWA Service Worker security rules

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");

const REPO_ROOT = path.resolve(__dirname, "..");
process.env.NODE_PATH = [path.join(REPO_ROOT, "node_modules"), process.env.NODE_PATH || ""]
  .filter(Boolean)
  .join(path.delimiter);
Module._initPaths();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v3-"));

function compileTs(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  let source = fs.readFileSync(fullPath, "utf8");
  source = source
    .replace(/typeof\s+import\.meta/g, '"undefined"')
    .replace(/import\.meta/g, "({})");
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const relJs = relPath.replace(/^src[\\/]/, "").replace(/\.ts$/, ".js");
  const outPath = path.join(outDir, relJs);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, result.outputText, "utf8");
  return outPath;
}

for (const file of [
  "src/gameModes.ts",
  "src/engine/types.ts",
  "src/gamePersistence.ts",
  "src/learning/learningProfile.ts",
  "src/platform/auth/types.ts",
  "src/platform/auth/supabaseRestClient.ts",
  "src/platform/auth/localAccountStore.ts",
  "src/platform/sync/migrationService.ts",
  "src/platform/sync/syncEngine.ts",
  "src/platform/memory/accountMemory.ts",
  "src/platform/admin/telemetry.ts",
]) {
  compileTs(file);
}

const authTypes = require(path.join(outDir, "platform/auth/types.js"));
const supa = require(path.join(outDir, "platform/auth/supabaseRestClient.js"));
const local = require(path.join(outDir, "platform/auth/localAccountStore.js"));
const mig = require(path.join(outDir, "platform/sync/migrationService.js"));
const sync = require(path.join(outDir, "platform/sync/syncEngine.js"));
const mem = require(path.join(outDir, "platform/memory/accountMemory.js"));
const tel = require(path.join(outDir, "platform/admin/telemetry.js"));
const lp = require(path.join(outDir, "learning/learningProfile.js"));

process.on("exit", () => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
});

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
  };
}

describe("Vocal Chess 3.0 — Auth, RBAC & Supabase Security", () => {
  it("enforces RBAC permissions and role hierarchy strictly", () => {
    assert.equal(authTypes.hasPermission("guest", "play:game"), true);
    assert.equal(authTypes.hasPermission("guest", "read:own_data"), false);
    assert.equal(authTypes.hasPermission("user", "read:own_data"), true);
    assert.equal(authTypes.hasPermission("user", "read:admin_stats"), false);
    assert.equal(authTypes.hasPermission("admin", "manage:roles"), true);
    assert.equal(authTypes.isAtLeastRole("coach", "user"), true);
    assert.equal(authTypes.isAtLeastRole("user", "admin"), false);
  });

  it("blocks Supabase service_role JWTs from frontend initialization", () => {
    const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url");
    const srPayload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
    const anonPayload = Buffer.from(JSON.stringify({ role: "anon" })).toString("base64url");
    assert.equal(supa.isServiceRoleKey(`${header}.${srPayload}.sig`), true);
    assert.equal(supa.isServiceRoleKey(`${header}.${anonPayload}.sig`), false);
    assert.throws(() => new supa.SupabaseRestAuthClient({ url: "https://x.supabase.co", anonKey: `${header}.${srPayload}.sig` }));
  });

  it("hashes local passwords with PBKDF2-SHA256 and protects admin user summaries", async () => {
    const storage = createMemoryStorage();
    const r1 = await local.registerLocalAccount("alice@example.com", "StrongPass!1", "Alice", storage);
    assert.equal(r1.ok, true);
    assert.equal(r1.session.user.role, "admin");

    // Verify plaintext password is never stored anywhere
    const rawAccounts = storage.getItem("vocal-chess.v3.local-accounts");
    assert.equal(rawAccounts.includes("StrongPass!1"), false);

    // Wrong password rejected
    const bad = await local.loginLocalAccount("alice@example.com", "WrongPass!", storage);
    assert.equal(bad.ok, false);

    // Correct password succeeds
    const good = await local.loginLocalAccount("alice@example.com", "StrongPass!1", storage);
    assert.equal(good.ok, true);

    // Second user gets standard 'user' role and cannot mutate roles
    const r2 = await local.registerLocalAccount("bob@example.com", "StrongPass!2", "Bob", storage);
    assert.equal(r2.session.user.role, "user");
    assert.equal(local.updateLocalUserRole("user", r2.session.user.id, "admin", storage).ok, false);
    assert.equal(local.updateLocalUserRole("admin", r2.session.user.id, "coach", storage).ok, true);

    // Summaries must omit emails and hashes
    const summaries = local.listLocalUserSummaries(storage);
    const json = JSON.stringify(summaries);
    assert.equal(json.includes("alice@example.com"), false);
    assert.equal(json.includes("passwordHash"), false);
    assert.equal(summaries.length, 2);
  });
});

describe("Vocal Chess 3.0 — Guest Migration, Sync Queue & AI Memory", () => {
  it("migrates guest learning data idempotently without double counting", () => {
    const storage = createMemoryStorage();
    const guest = lp.createEmptyLearningProfile();
    guest.gamesPlayed = 2;
    guest.completedExercises = ["ex-1"];
    guest.savedMistakes = [
      { id: "m1", beforeFen: "fen", playedSan: "f3", bestMoveSan: "e4", centipawnLoss: 200, classification: "blunder", recordedAt: "2026-12-31T00:00:00Z" },
    ];
    lp.saveLearningProfile(guest, storage);

    const first = mig.migrateGuestDataToAccount("u1", { clearGuestAfter: false }, storage);
    assert.equal(first.migrated, true);

    const second = mig.migrateGuestDataToAccount("u1", { clearGuestAfter: true }, storage);
    assert.equal(second.exercisesMerged, 0);
    assert.equal(second.mistakesMerged, 0);
    const acct = mig.loadAccountData("u1", storage);
    assert.equal(acct.learningProfile.gamesPlayed, 2);
    assert.equal(acct.learningProfile.completedExercises.length, 1);
  });

  it("flushes offline sync queue and drops items after retry ceiling", async () => {
    const storage = createMemoryStorage();
    sync.enqueueSyncItem({ id: "i1", userId: "u1", entity: "learning", payload: { a: 1 }, updatedAt: "2026-12-31" }, storage);
    sync.enqueueSyncItem({ id: "i2", userId: "u1", entity: "game", payload: { b: 2 }, updatedAt: "2026-12-31" }, storage);

    const r1 = await sync.flushSyncQueue(async (item) => item.id === "i1", storage);
    assert.equal(r1.synced, 1);
    assert.equal(r1.remaining, 1);

    await sync.flushSyncQueue(async () => false, storage);
    const r3 = await sync.flushSyncQueue(async () => false, storage);
    assert.equal(r3.dropped, 1);
    assert.equal(r3.remaining, 0);
  });

  it("stores deduplicated account memory and redacts telemetry secrets/emails", () => {
    const storage = createMemoryStorage();
    mem.recordAccountMemory("u1", { topic: "Opening", summary: "Prefers e4", sourceKind: "game_analysis" }, storage);
    mem.recordAccountMemory("u1", { topic: "Opening", summary: "Prefers e4", sourceKind: "game_analysis" }, storage);
    const entries = mem.loadAccountMemory("u1", storage);
    assert.equal(entries.length, 1);
    assert.match(mem.summarizeMemoryForAgent(entries)[0], /Opening: Prefers e4/);

    tel.recordTelemetryEvent("auth_login_failed", "error", "Failed for user@example.com with gsk_1234567890abcdef", storage);
    const evts = tel.loadTelemetryEvents(storage);
    assert.equal(evts[0].summary.includes("user@example.com"), false);
    assert.equal(evts[0].summary.includes("gsk_"), false);
  });
});

describe("Vocal Chess 3.0 — SQL RLS Migration & PWA Security Rules", () => {
  it("enables RLS on all 11 PostgreSQL tables and defines ownership policies", () => {
    const sql = fs.readFileSync(path.join(REPO_ROOT, "supabase/migrations/001_vocal_chess_v3.sql"), "utf8");
    const rlsCount = (sql.match(/enable row level security/gi) || []).length;
    assert.equal(rlsCount, 11);
    assert.match(sql, /auth\.uid\(\) = user_id/);
    assert.match(sql, /public\.is_admin\(auth\.uid\(\)\)/);
  });

  it("excludes auth, API, and Authorization requests from PWA service worker cache", () => {
    const sw = fs.readFileSync(path.join(REPO_ROOT, "public/sw.js"), "utf8");
    const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "public/manifest.webmanifest"), "utf8"));
    assert.match(sw, /authorization/i);
    assert.match(sw, /\/api\//);
    assert.match(sw, /\/auth\//);
    assert.match(sw, /\/rest\//);
    assert.equal(manifest.display, "standalone");
    assert.match(manifest.name, /^Vocal Chess/);
  });
});

describe("Release candidate — account-scoped workspace storage", () => {
  it("isolates guest and account learning and saved games, preserving explicit migration", () => {
    const storage = createMemoryStorage();
    const gp = require(path.join(outDir, "gamePersistence.js"));
    const { Chess } = require("chess.js");
    const guest = lp.createEmptyLearningProfile();
    guest.gamesPlayed = 7;
    lp.saveLearningProfile(guest, storage);
    const a = mig.workspaceStorage("account-a", storage);
    const b = mig.workspaceStorage("account-b", storage);
    assert.equal(lp.loadLearningProfile(a).gamesPlayed, 0);
    assert.equal(lp.loadLearningProfile(b).gamesPlayed, 0);
    const profile = lp.createEmptyLearningProfile();
    profile.gamesPlayed = 3;
    lp.saveLearningProfile(profile, a);
    const chess = new Chess();
    chess.move("e4");
    gp.saveGame(chess, "beginner", { isAiMode: false, playerColor: "w", difficulty: "easy", paused: false }, a);
    assert.equal(lp.loadLearningProfile(a).gamesPlayed, 3);
    assert.equal(gp.loadSavedGame(a).moveCount, 1);
    assert.equal(gp.loadSavedGame(b), null);
    assert.equal(gp.loadSavedGame(storage), null);
    assert.equal(lp.loadLearningProfile(b).gamesPlayed, 0);
    gp.clearSavedGame(a);
    assert.equal(gp.loadSavedGame(a), null);
    assert.equal(lp.loadLearningProfile(a).gamesPlayed, 3);
    assert.equal(lp.loadLearningProfile(storage).gamesPlayed, 7);
    mig.migrateGuestDataToAccount("account-b", {}, storage);
    assert.equal(lp.loadLearningProfile(b).gamesPlayed, 7);
    assert.equal(lp.loadLearningProfile(a).gamesPlayed, 3);
  });
});
