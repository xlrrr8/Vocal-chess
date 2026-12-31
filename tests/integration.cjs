// Zero-dependency integration tests for Vocal Chess 2.0 services:
//   1. Express Groq proxy security, headers, validation, limits, rate limiting
//   2. Offline Vosk WebSocket server handshake, ping/reset, PCM & malformed JSON
//   3. Static hygiene checks (VoiceController Fast Refresh exports, favicon)
// Uses ephemeral localhost ports (3099, 3098) and never calls the live Groq API.

const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { describe, it } = require("node:test");

const REPO_ROOT = path.resolve(__dirname, "..");
const API_PORT = 3099;
const VOSK_PORT = 3098;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stopProcess(proc) {
  if (!proc || proc.exitCode !== null || proc.killed) return;
  try {
    if (process.platform === "win32" && proc.pid) {
      execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        stdio: "ignore",
        timeout: 5000,
      });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    try {
      proc.kill("SIGKILL");
    } catch {
      // Already exited.
    }
  }
}

async function waitForHttp(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return true;
    } catch {
      // Retry.
    }
    await sleep(150);
  }
  return false;
}

function isPortOpen(host, port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const s = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(timeoutMs);
    s.once("connect", () => finish(true));
    s.once("timeout", () => finish(false));
    s.once("error", () => finish(false));
    s.connect(port, host);
  });
}

async function waitForTcp(host, port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen(host, port)) return true;
    await sleep(250);
  }
  return false;
}

function findVoskPython() {
  const candidates = [];
  if (process.env.VOSK_PYTHON) candidates.push(process.env.VOSK_PYTHON);
  for (const venv of [
    path.join(REPO_ROOT, "voice-server", ".venv"),
    path.join(REPO_ROOT, "..", "Vocal-Chess-Voice-Test", ".venv"),
  ]) {
    candidates.push(
      process.platform === "win32"
        ? path.join(venv, "Scripts", "python.exe")
        : path.join(venv, "bin", "python3")
    );
  }
  return candidates.find((p) => fs.existsSync(p)) || null;
}

describe("Express Backend Proxy integration & security", () => {
  it("enforces headers, origin policy, upload validation, limits, and rate limiting", async () => {
    const proc = spawn(process.execPath, [path.join(REPO_ROOT, "api", "server.cjs")], {
      cwd: REPO_ROOT,
      env: { ...process.env, HOST: "127.0.0.1", PORT: String(API_PORT) },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    try {
      const base = `http://127.0.0.1:${API_PORT}`;
      assert.equal(await waitForHttp(`${base}/api/health`), true, "API did not become ready");

      const health = await fetch(`${base}/api/health`);
      assert.equal(health.status, 200);
      assert.equal(health.headers.get("x-content-type-options"), "nosniff");
      assert.equal(health.headers.get("x-frame-options"), "DENY");
      assert.equal(health.headers.get("referrer-policy"), "no-referrer");
      assert.equal(health.headers.get("cross-origin-resource-policy"), "same-origin");
      assert.equal(health.headers.get("cache-control"), "no-store");
      assert.equal(health.headers.get("x-powered-by"), null);
      assert.ok(health.headers.get("x-request-id"));
      const hJson = await health.json();
      assert.equal(hJson.status, "ok");
      assert.equal(hJson.processing, false);
      assert.equal(typeof hJson.configured, "boolean");

      const badOrigin = await fetch(`${base}/api/health`, {
        headers: { Origin: "https://evil.example" },
      });
      assert.equal(badOrigin.status, 403);
      assert.equal((await badOrigin.json()).code, "FORBIDDEN_ORIGIN");

      const goodOrigin = await fetch(`${base}/api/health`, {
        headers: { Origin: "http://localhost:5173" },
      });
      assert.equal(goodOrigin.status, 200);
      assert.equal(goodOrigin.headers.get("access-control-allow-origin"), "http://localhost:5173");

      const notFound = await fetch(`${base}/api/does-not-exist`);
      assert.equal(notFound.status, 404);
      assert.equal((await notFound.json()).code, "NOT_FOUND");

      const opt = await fetch(`${base}/api/transcribe`, {
        method: "OPTIONS",
        headers: { Origin: "http://127.0.0.1:5173" },
      });
      assert.equal(opt.status, 204);

      // Verify /api/coach health flag and strict input validation (never calls Groq)
      assert.equal(typeof hJson.coachConfigured, "boolean");
      assert.equal(typeof hJson.coachRemainingToday, "number");

      if (hJson.coachConfigured) {
        const badTask = await fetch(`${base}/api/coach`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ task: "exec_shell", groundedFacts: ["e4"] }),
        });
        assert.equal(badTask.status, 400);

        const noFacts = await fetch(`${base}/api/coach`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ task: "explain", userInput: "why?", groundedFacts: [] }),
        });
        assert.equal(noFacts.status, 400);

        const badJson = await fetch(`${base}/api/coach`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{malformed",
        });
        assert.equal(badJson.status, 400);

        const tooBig = await fetch(`${base}/api/coach`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ task: "explain", groundedFacts: ["x".repeat(9500)] }),
        });
        assert.equal(tooBig.status, 413);
      }

      if (hJson.configured) {
        const noFile = await fetch(`${base}/api/transcribe`, { method: "POST" });
        assert.equal(noFile.status, 400);
        assert.equal((await noFile.json()).code, "INVALID_AUDIO");

        const fdHtml = new FormData();
        fdHtml.append("file", new Blob(["<html>x</html>"], { type: "text/html" }), "evil.html");
        const badMime = await fetch(`${base}/api/transcribe`, { method: "POST", body: fdHtml });
        assert.equal(badMime.status, 400);
        assert.equal((await badMime.json()).code, "INVALID_AUDIO_TYPE");

        const fdSpoof = new FormData();
        fdSpoof.append("file", new Blob(["not webm bytes!"], { type: "audio/webm" }), "audio.webm");
        const spoof = await fetch(`${base}/api/transcribe`, { method: "POST", body: fdSpoof });
        assert.equal(spoof.status, 400);
        assert.equal((await spoof.json()).code, "INVALID_AUDIO_TYPE");

        const fdExtra = new FormData();
        fdExtra.append("note", "unexpected");
        fdExtra.append("file", new Blob(["not webm"], { type: "audio/webm" }), "audio.webm");
        const extra = await fetch(`${base}/api/transcribe`, { method: "POST", body: fdExtra });
        assert.equal(extra.status, 400);

        const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 512, 0);
        bigBuf[0] = 0x1a; bigBuf[1] = 0x45; bigBuf[2] = 0xdf; bigBuf[3] = 0xa3;
        const fdBig = new FormData();
        fdBig.append("file", new Blob([bigBuf], { type: "audio/webm" }), "big.webm");
        const big = await fetch(`${base}/api/transcribe`, { method: "POST", body: fdBig });
        assert.equal(big.status, 413);
        assert.equal((await big.json()).code, "PAYLOAD_TOO_LARGE");

        const afterHealth = await (await fetch(`${base}/api/health`)).json();
        assert.equal(afterHealth.processing, false);

        let saw429 = false;
        for (let i = 0; i < 20; i++) {
          const r = await fetch(`${base}/api/transcribe`, { method: "POST" });
          if (r.status === 429) {
            saw429 = true;
            assert.ok(Number(r.headers.get("retry-after")) >= 1);
            break;
          }
        }
        assert.equal(saw429, true, "Expected per-IP rate limit 429");
      }
    } finally {
      stopProcess(proc);
    }
  });
});

describe("Offline Vosk WebSocket server integration", () => {
  it("completes start/ready, ping/pong, reset, PCM silence, and malformed JSON checks", async (t) => {
    const py = findVoskPython();
    if (!py) {
      t.skip("Vosk Python environment not found locally");
      return;
    }

    const script = path.join(REPO_ROOT, "voice-server", "speech_server.py");
    const proc = spawn(py, [script], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        VOSK_HOST: "127.0.0.1",
        VOSK_PORT: String(VOSK_PORT),
        PYTHONUNBUFFERED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    try {
      const ready = await waitForTcp("127.0.0.1", VOSK_PORT, 35000);
      assert.equal(ready, true, "Vosk server did not open TCP port in time");

      const messages = [];
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${VOSK_PORT}`, {
          headers: { Origin: "http://localhost:5173" },
        });
        const timer = setTimeout(() => {
          ws.close();
          reject(new Error("WebSocket test timed out"));
        }, 15000);

        const waitForType = (expected) =>
          new Promise((res, rej) => {
            const check = () => {
              const idx = messages.findIndex((m) => m.type === expected);
              if (idx >= 0) {
                const [found] = messages.splice(idx, 1);
                res(found);
                return;
              }
              setTimeout(check, 25);
            };
            check();
          });

        ws.addEventListener("error", (err) => {
          clearTimeout(timer);
          reject(new Error(err.message || "WebSocket error"));
        });

        ws.addEventListener("message", (event) => {
          try {
            messages.push(JSON.parse(String(event.data)));
          } catch {
            // Ignore unexpected non-JSON message.
          }
        });

        ws.addEventListener("open", async () => {
          try {
            ws.send(JSON.stringify({ type: "start", sampleRate: 16000 }));
            const readyMsg = await waitForType("ready");
            assert.equal(readyMsg.engine, "vosk");

            ws.send(JSON.stringify({ type: "ping" }));
            await waitForType("pong");

            ws.send(JSON.stringify({ type: "reset" }));
            await waitForType("reset");

            // Send 0.25s of silent signed 16-bit LE mono PCM
            ws.send(Buffer.alloc(8000, 0));

            // Malformed JSON control message should yield an error, not crash
            ws.send("{not-valid-json");
            const errMsg = await waitForType("error");
            assert.match(String(errMsg.message || ""), /malformed/i);

            // Confirm connection is still alive after malformed control frame
            ws.send(JSON.stringify({ type: "ping" }));
            await waitForType("pong");

            clearTimeout(timer);
            ws.close();
            resolve();
          } catch (e) {
            clearTimeout(timer);
            ws.close();
            reject(e);
          }
        });
      });
    } finally {
      stopProcess(proc);
    }
  });
});

describe("Frontend hygiene checks", () => {
  it("keeps VoiceController.tsx component-only for React Fast Refresh", () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, "src", "VoiceController.tsx"), "utf8");
    const nonDefaultExports = src.match(/^\s*export\s+(?!default\b)/gm);
    assert.equal(nonDefaultExports, null, "VoiceController.tsx should only have a default component export");
  });

  it("includes favicon asset and HTML link", () => {
    const favPath = path.join(REPO_ROOT, "public", "favicon.svg");
    const html = fs.readFileSync(path.join(REPO_ROOT, "index.html"), "utf8");
    assert.equal(fs.existsSync(favPath), true, "public/favicon.svg is missing");
    assert.match(html, /rel="icon"/i);
    assert.match(html, /favicon\.svg/i);
  });
});
