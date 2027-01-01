// Live Authenticated Supabase Security, Atomic Quota & Two-Account Isolation Test
// Usage:
//   1. Execute supabase/migrations/002_atomic_ai_quota.sql in Supabase SQL Editor.
//   2. Anonymous checks run automatically with ZERO credentials:
//        npm run verify:live
//   3. Full authenticated & two-account isolation checks (never prints tokens/passwords!):
//        $env:LIVE_TEST_EMAIL_A="admin@example.com"
//        $env:LIVE_TEST_PASS_A="..."
//        $env:LIVE_TEST_EMAIL_B="user@example.com"
//        $env:LIVE_TEST_PASS_B="..."
//        npm run verify:live

import fs from "node:fs";
import path from "node:path";

function loadSupabaseEnv() {
  const envPath = path.resolve(".env");
  const txt = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
  const url = (process.env.VITE_SUPABASE_URL || (txt.match(/^VITE_SUPABASE_URL=(.+)$/m) || [])[1] || "").trim().replace(/\/+$/, "");
  const pubKey = (process.env.VITE_SUPABASE_ANON_KEY || (txt.match(/^VITE_SUPABASE_ANON_KEY=(.+)$/m) || [])[1] || "").trim();
  if (!url || !pubKey) throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env");
  if (/^sb_secret_/i.test(pubKey)) throw new Error("Refusing to run with privileged sb_secret_ key!");
  return { url, pubKey };
}

function record(results, name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} - ${detail}`);
}

function formatPgError(body, fallbackStatus) {
  if (!body || typeof body !== "object") return `HTTP ${fallbackStatus}`;
  const parts = [];
  if (body.code) parts.push(`code=${body.code}`);
  if (body.message) parts.push(`msg=${String(body.message).replace(/\s+/g, " ").slice(0, 140)}`);
  if (body.details) parts.push(`details=${String(body.details).replace(/\s+/g, " ").slice(0, 100)}`);
  if (body.hint) parts.push(`hint=${String(body.hint).replace(/\s+/g, " ").slice(0, 100)}`);
  return parts.length ? parts.join(" | ") : `HTTP ${fallbackStatus}`;
}

async function signIn(url, pubKey, email, password) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: pubKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`Sign-in failed (HTTP ${res.status})`);
  }
  const data = await res.json();
  return { token: data.access_token, userId: data.user?.id };
}

async function run() {
  const { url, pubKey } = loadSupabaseEnv();
  const results = [];

  // --- A. Anonymous lockdown checks (always safe to run!) ---
  for (const tbl of ["ai_quota_policy", "ai_quota_buckets", "ai_concurrency_leases"]) {
    const r = await fetch(`${url}/rest/v1/${tbl}?select=*&limit=1`, {
      headers: { apikey: pubKey },
    });
    record(results, `anon denied SELECT ${tbl}`, r.status === 401 || r.status === 403, `HTTP ${r.status}`);
  }

  for (const rpc of [
    { name: "acquire_ai_quota_lease", body: {} },
    { name: "release_ai_quota_lease", body: { p_lease_id: "00000000-0000-0000-0000-000000000000" } },
    { name: "get_ai_quota_summary", body: {} },
  ]) {
    const r = await fetch(`${url}/rest/v1/rpc/${rpc.name}`, {
      method: "POST",
      headers: { apikey: pubKey, "Content-Type": "application/json" },
      body: JSON.stringify(rpc.body),
    });
    record(results, `anon denied RPC ${rpc.name}`, r.status === 401 || r.status === 403, `HTTP ${r.status}`);
  }

  // Ensure old parameterized bypass overload does NOT exist!
  const bypassAnon = await fetch(`${url}/rest/v1/rpc/acquire_ai_quota_lease`, {
    method: "POST",
    headers: { apikey: pubKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_user_hourly_limit: 999999,
      p_user_daily_limit: 999999,
      p_global_daily_limit: 999999,
      p_max_global_inflight: 99,
      p_lease_seconds: 5,
      p_require_admin: false,
    }),
  });
  record(
    results,
    "old 6-arg bypass overload removed",
    bypassAnon.status === 404 || bypassAnon.status === 401 || bypassAnon.status === 403,
    `HTTP ${bypassAnon.status}`
  );

  // --- B. Authenticated & Two-Account Checks (only when env vars provided) ---
  const emailA = process.env.LIVE_TEST_EMAIL_A;
  const passA = process.env.LIVE_TEST_PASS_A;
  const emailB = process.env.LIVE_TEST_EMAIL_B;
  const passB = process.env.LIVE_TEST_PASS_B;

  if (!emailA || !passA || !emailB || !passB) {
    console.log("\nSkipped authenticated two-account checks (set LIVE_TEST_EMAIL_A/PASS_A and LIVE_TEST_EMAIL_B/PASS_B to run).");
  } else {
    const a = await signIn(url, pubKey, emailA, passA);
    const b = await signIn(url, pubKey, emailB, passB);
    const hdrA = { apikey: pubKey, Authorization: `Bearer ${a.token}`, "Content-Type": "application/json" };
    const hdrB = { apikey: pubKey, Authorization: `Bearer ${b.token}`, "Content-Type": "application/json" };

    // 1. Direct table access denied even for authenticated users
    for (const tbl of ["ai_quota_policy", "ai_quota_buckets", "ai_concurrency_leases"]) {
      const r = await fetch(`${url}/rest/v1/${tbl}?select=*&limit=1`, { headers: hdrB });
      record(results, `auth denied direct SELECT ${tbl}`, r.status === 401 || r.status === 403, `HTTP ${r.status}`);
    }

    // 2. User B cannot pass policy overrides
    const overrideRes = await fetch(`${url}/rest/v1/rpc/acquire_ai_quota_lease`, {
      method: "POST",
      headers: hdrB,
      body: JSON.stringify({
        p_user_hourly_limit: 999999,
        p_user_daily_limit: 999999,
        p_global_daily_limit: 999999,
        p_max_global_inflight: 99,
        p_lease_seconds: 5,
        p_require_admin: false,
      }),
    });
    record(results, "non-admin override args rejected", overrideRes.status === 404 || overrideRes.status === 400, `HTTP ${overrideRes.status}`);

    // 3. Non-admin zero-arg lease denied with ADMIN_REQUIRED
    const bLeaseRes = await fetch(`${url}/rest/v1/rpc/acquire_ai_quota_lease`, {
      method: "POST",
      headers: hdrB,
      body: JSON.stringify({}),
    });
    const bLeaseBody = await bLeaseRes.json().catch(() => ({}));
    record(results, "non-admin acquire denied (ADMIN_REQUIRED)", bLeaseBody.allowed === false && bLeaseBody.code === "ADMIN_REQUIRED", `code=${bLeaseBody.code || bLeaseRes.status}`);

    // 4. Non-admin summary denied (42501)
    const bSumRes = await fetch(`${url}/rest/v1/rpc/get_ai_quota_summary`, {
      method: "POST",
      headers: hdrB,
      body: JSON.stringify({}),
    });
    record(results, "non-admin summary denied", bSumRes.status === 403 || bSumRes.status === 401, `HTTP ${bSumRes.status}`);

    // 4b. Non-admin self privilege escalation prevented (PATCH user_roles -> admin)
    const escRes = await fetch(`${url}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(b.userId)}`, {
      method: "PATCH",
      headers: { ...hdrB, Prefer: "return=representation" },
      body: JSON.stringify({ role: "admin" }),
    });
    const escRows = await escRes.json().catch(() => []);
    const bRoleCheck = await fetch(`${url}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(b.userId)}&select=role`, {
      headers: hdrB,
    });
    const bRoleRows = await bRoleCheck.json().catch(() => []);
    const stillNotAdmin = Array.isArray(bRoleRows) && bRoleRows[0]?.role !== "admin";
    record(
      results,
      "non-admin self privilege escalation blocked",
      stillNotAdmin && (escRes.status === 403 || escRes.status === 401 || (Array.isArray(escRows) && escRows.length === 0)),
      `HTTP ${escRes.status} role=${bRoleRows[0]?.role || "unknown"}`
    );

    // 5. Two-account cloud sync isolation (ai_learning_memory) with guaranteed cleanup
    const marker = `isolation-probe-${Date.now()}`;
    let rowId = null;
    try {
      const insRes = await fetch(`${url}/rest/v1/ai_learning_memory`, {
        method: "POST",
        headers: { ...hdrA, Prefer: "return=representation" },
        body: JSON.stringify({
          user_id: a.userId,
          topic: "Isolation Check",
          summary: marker,
          source_kind: "user_goal",
        }),
      });
      record(results, "user A cloud memory write", insRes.status === 201, `HTTP ${insRes.status}`);
      const insertedRows = await insRes.json().catch(() => []);
      rowId = insertedRows[0]?.id || null;

      const bReadRes = await fetch(`${url}/rest/v1/ai_learning_memory?summary=eq.${encodeURIComponent(marker)}`, {
        headers: hdrB,
      });
      const bRows = await bReadRes.json().catch(() => []);
      record(results, "user B cannot read user A memory", Array.isArray(bRows) && bRows.length === 0, `visibleRows=${bRows.length}`);

      if (rowId) {
        const bDelRes = await fetch(`${url}/rest/v1/ai_learning_memory?id=eq.${encodeURIComponent(rowId)}`, {
          method: "DELETE",
          headers: { ...hdrB, Prefer: "return=representation" },
        });
        const bDelRows = await bDelRes.json().catch(() => []);
        record(
          results,
          "user B cannot delete user A memory",
          bDelRes.status === 403 || bDelRes.status === 401 || (Array.isArray(bDelRows) && bDelRows.length === 0),
          `HTTP ${bDelRes.status} deleted=${Array.isArray(bDelRows) ? bDelRows.length : 0}`
        );
      }
    } finally {
      if (rowId) {
        await fetch(`${url}/rest/v1/ai_learning_memory?id=eq.${encodeURIComponent(rowId)}`, {
          method: "DELETE",
          headers: hdrA,
        }).catch(() => undefined);
      }
    }

    // 5b. Cloud learning_profiles persistence round-trip & cross-account isolation (restored in finally)
    const origLpRes = await fetch(`${url}/rest/v1/learning_profiles?user_id=eq.${encodeURIComponent(a.userId)}&select=verbosity`, {
      headers: hdrA,
    });
    const origLpRows = await origLpRes.json().catch(() => []);
    const origVerbosity = origLpRows[0]?.verbosity || null;
    if (origVerbosity) {
      const probeVerbosity = origVerbosity === "concise" ? "simple" : "concise";
      try {
        const updLpRes = await fetch(`${url}/rest/v1/learning_profiles?user_id=eq.${encodeURIComponent(a.userId)}`, {
          method: "PATCH",
          headers: { ...hdrA, Prefer: "return=representation" },
          body: JSON.stringify({ verbosity: probeVerbosity }),
        });
        const readLpBack = await fetch(`${url}/rest/v1/learning_profiles?user_id=eq.${encodeURIComponent(a.userId)}&select=verbosity`, {
          headers: hdrA,
        });
        const readLpRows = await readLpBack.json().catch(() => []);
        record(
          results,
          "user A cloud learning_profiles round-trip",
          updLpRes.ok && readLpRows[0]?.verbosity === probeVerbosity,
          `HTTP ${updLpRes.status} value=${readLpRows[0]?.verbosity}`
        );

        const bLpRes = await fetch(`${url}/rest/v1/learning_profiles?user_id=eq.${encodeURIComponent(a.userId)}&select=verbosity`, {
          headers: hdrB,
        });
        const bLpRows = await bLpRes.json().catch(() => []);
        record(results, "user B cannot read user A learning_profiles", Array.isArray(bLpRows) && bLpRows.length === 0, `visibleRows=${bLpRows.length}`);
      } finally {
        await fetch(`${url}/rest/v1/learning_profiles?user_id=eq.${encodeURIComponent(a.userId)}`, {
          method: "PATCH",
          headers: hdrA,
          body: JSON.stringify({ verbosity: origVerbosity }),
        }).catch(() => undefined);
      }
    } else {
      record(results, "user A cloud learning_profiles row present", false, "No learning_profiles row returned for user A");
    }

    // 6. Admin lease acquire -> concurrency lock -> release (guaranteed in finally) -> summary
    let acquiredLeaseId = null;
    try {
      const aLease1 = await fetch(`${url}/rest/v1/rpc/acquire_ai_quota_lease`, {
        method: "POST",
        headers: hdrA,
        body: JSON.stringify({}),
      });
      const l1 = await aLease1.json().catch(() => ({}));
      acquiredLeaseId = l1.leaseId || null;
      const l1Detail = l1.allowed === true ? "ok" : formatPgError(l1, aLease1.status);
      record(results, "admin acquire lease #1", l1.allowed === true && Boolean(acquiredLeaseId), l1Detail);

      if (acquiredLeaseId) {
        const aLeaseDup = await fetch(`${url}/rest/v1/rpc/acquire_ai_quota_lease`, {
          method: "POST",
          headers: hdrA,
          body: JSON.stringify({}),
        });
        const dup = await aLeaseDup.json().catch(() => ({}));
        record(results, "admin concurrent lease blocked (USER_BUSY)", dup.allowed === false && dup.code === "USER_BUSY", `code=${dup.code || aLeaseDup.status}`);
      }
    } finally {
      if (acquiredLeaseId) {
        const relRes = await fetch(`${url}/rest/v1/rpc/release_ai_quota_lease`, {
          method: "POST",
          headers: hdrA,
          body: JSON.stringify({ p_lease_id: acquiredLeaseId }),
        });
        record(results, "admin release lease", relRes.ok, `HTTP ${relRes.status}`);
      }
    }

    if (acquiredLeaseId) {
      const aSum = await fetch(`${url}/rest/v1/rpc/get_ai_quota_summary`, {
        method: "POST",
        headers: hdrA,
        body: JSON.stringify({}),
      });
      const sumBody = await aSum.json().catch(() => ({}));
      record(
        results,
        "admin quota summary readable & lease cleared",
        aSum.ok && typeof sumBody.globalUsedToday === "number" && sumBody.activeLeases === 0,
        `used=${sumBody.globalUsedToday} activeLeases=${sumBody.activeLeases} requireAdmin=${sumBody.requireAdmin}`
      );
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length) process.exit(1);
}

run().catch((err) => {
  console.error("Live verification failed:", err.message);
  process.exit(1);
});
