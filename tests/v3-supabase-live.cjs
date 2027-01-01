// Vocal Chess 3.0 — Live Supabase Connectivity & Publishable-Key Security Tests
// Uses ONLY the public publishable key from .env (zero service_role, zero test user spam).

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-supa-"));

function compileTs(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  let source = fs.readFileSync(fullPath, "utf8");
  source = source.replace(/typeof\s+import\.meta/g, '"undefined"').replace(/import\.meta/g, "({})");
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

compileTs("src/platform/auth/types.ts");
const supa = require(compileTs("src/platform/auth/supabaseRestClient.ts"));
const cloud = require(compileTs("src/platform/sync/supabaseCloudSync.ts"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

function readEnv() {
  const envPath = path.join(REPO_ROOT, ".env");
  if (!fs.existsSync(envPath)) return {};
  const txt = fs.readFileSync(envPath, "utf8");
  const url = (txt.match(/^VITE_SUPABASE_URL=(.+)$/m) || [])[1]?.trim();
  const anonKey = (txt.match(/^VITE_SUPABASE_ANON_KEY=(.+)$/m) || [])[1]?.trim();
  return { url, anonKey };
}

describe("Supabase Publishable Keys & Cloud Sync Security", () => {
  it("accepts modern sb_publishable_ keys and blocks sb_secret_ keys", () => {
    assert.equal(supa.isPublishableKeyFormat("sb_publishable_AbCdEfGhIjKlMnOpQrStUv"), true);
    assert.equal(supa.isPrivilegedSupabaseKey("sb_publishable_AbCdEfGhIjKlMnOpQrStUv"), false);
    assert.equal(supa.isPrivilegedSupabaseKey("sb_secret_AbCdEfGhIjKlMnOpQrStUv"), true);
    assert.throws(() => new supa.SupabaseRestAuthClient({ url: "https://x.supabase.co", anonKey: "sb_secret_1234567890" }));
  });

  it("handles PGRST205 (unmigrated schema) gracefully without crashing", async () => {
    const origFetch = global.fetch;
    try {
      global.fetch = async () =>
        new Response(JSON.stringify({ code: "PGRST205", message: "Table not found" }), { status: 404 });
      const client = new supa.SupabaseRestAuthClient({
        url: "https://example.supabase.co",
        anonKey: "sb_publishable_TestKeyForMock12345",
      });
      const res = await cloud.pushLearningProfileToCloud(client, "u1", "tok", {
        version: 1,
        enabled: true,
        gamesPlayed: 0,
        commonMistakes: { blunder: 0, mistake: 0, inaccuracy: 0 },
        recurringWeaknesses: {},
        openingHabits: {},
        missedOpportunities: 0,
        savedMistakes: [],
        completedExercises: [],
        preferences: { coachingDifficulty: "easy", preferredMode: null, verbosity: "normal" },
        updatedAt: new Date().toISOString(),
      });
      assert.equal(res.ok, false);
      assert.equal(res.notMigrated, true);
    } finally {
      global.fetch = origFetch;
    }
  });

  it("refreshes session tokens cleanly via mocked GoTrue endpoint", async () => {
    const origFetch = global.fetch;
    try {
      global.fetch = async (url) => {
        if (String(url).includes("grant_type=refresh_token")) {
          return new Response(
            JSON.stringify({
              access_token: "new-tok",
              refresh_token: "new-ref",
              expires_in: 3600,
              user: { id: "u1", email: "a@b.com", email_confirmed_at: "2027-01-01T00:00:00Z", user_metadata: { display_name: "Alice" } },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([{ role: "user" }]), { status: 200 });
      };
      const client = new supa.SupabaseRestAuthClient({
        url: "https://example.supabase.co",
        anonKey: "sb_publishable_TestKeyForMock12345",
      });
      const r = await client.refreshSession("old-ref");
      assert.equal(r.ok, true);
      assert.equal(r.session.accessToken, "new-tok");
      assert.equal(r.session.user.role, "user");
    } finally {
      global.fetch = origFetch;
    }
  });

  it("verifies live Supabase Auth health if .env is configured (read-only)", async () => {
    const { url, anonKey } = readEnv();
    if (!url || !anonKey) return;
    const client = new supa.SupabaseRestAuthClient({ url, anonKey });
    const h = await client.checkHealth();
    assert.equal(h.ok, true, "Supabase /auth/v1/health should return HTTP 200");
    assert.equal(h.emailEnabled, true);
  });

  it("verifies SQL migration includes explicit least-privilege API grants", () => {
    const sql = fs.readFileSync(path.join(REPO_ROOT, "supabase/migrations/001_vocal_chess_v3.sql"), "utf8");
    assert.match(sql, /grant usage on schema public to anon, authenticated/i);
    assert.match(sql, /revoke all on public\.user_roles from anon/i);
    assert.match(sql, /revoke execute on function public\.is_admin\(uuid\) from anon/i);
    assert.match(sql, /grant select on public\.practice_exercises to anon, authenticated/i);
  });
});
