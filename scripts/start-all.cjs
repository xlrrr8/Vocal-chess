// Cross-platform unified launcher for Vocal Chess 2.0
// Starts:
//   1. Express Groq API proxy       (http://127.0.0.1:3001)
//   2. Offline Vosk speech server   (ws://127.0.0.1:3002)
//   3. Vite React frontend          (http://localhost:5173)
//
// Features:
//   - Windows-first Python/venv resolution without duplicating models/venvs
//   - Port-availability checks before spawning
//   - Service readiness polling with clear status banner
//   - Graceful shutdown across Windows and POSIX
//   - Never prints or logs secret environment variable values

const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { copyStockfishAssets } = require("./copy-stockfish.cjs");

const REPO_ROOT = path.resolve(__dirname, "..");
const ARGS = new Set(process.argv.slice(2));
const VOSK_ONLY = ARGS.has("--vosk-only");
const NO_VOSK = ARGS.has("--no-vosk");

const API_HOST = String(process.env.HOST || "127.0.0.1").trim() || "127.0.0.1";
const API_PORT = parsePort(process.env.PORT, 3001);
const VOSK_HOST = String(process.env.VOSK_HOST || "127.0.0.1").trim() || "127.0.0.1";
const VOSK_PORT = parsePort(process.env.VOSK_PORT, 3002);
const WEB_PORT = parsePort(process.env.VITE_PORT, 5173);

const COLORS = {
  api: "\x1b[32m",
  vosk: "\x1b[35m",
  web: "\x1b[36m",
  sys: "\x1b[33m",
  err: "\x1b[31m",
  reset: "\x1b[0m",
};

function parsePort(raw, fallback) {
  const value = Number.parseInt(String(raw || ""), 10);
  return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : fallback;
}

function log(tag, message, isError = false) {
  const color = isError ? COLORS.err : COLORS[tag] || COLORS.sys;
  const line = `${color}[${tag}]${COLORS.reset} ${message}`;
  if (isError) process.stderr.write(line + "\n");
  else process.stdout.write(line + "\n");
}

function pipeStream(stream, tag, isError = false) {
  if (!stream) return;
  let remainder = "";
  stream.on("data", (chunk) => {
    remainder += chunk.toString();
    const lines = remainder.split(/\r?\n/);
    remainder = lines.pop() || "";
    for (const line of lines) {
      if (line.trim().length > 0) {
        log(tag, line, isError);
      }
    }
  });
  stream.on("end", () => {
    if (remainder.trim().length > 0) {
      log(tag, remainder, isError);
    }
  });
}

function isPortOpen(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.connect(port, host);
  });
}

async function waitForHttpAny(urls, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !shuttingDown) {
    for (const url of urls) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
        if (res.ok) return { ok: true, status: res.status, url };
      } catch {
        // Try next URL / retry until timeout.
      }
    }
    await sleep(300);
  }
  return { ok: false, status: 0, url: urls[0] };
}

async function waitForTcp(host, port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !shuttingDown) {
    if (await isPortOpen(host, port, 400)) return true;
    await sleep(350);
  }
  return false;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveVoskPython() {
  const candidates = [];
  const envPy = String(process.env.VOSK_PYTHON || "").trim();
  if (envPy) candidates.push(envPy);

  const localVenv = path.join(REPO_ROOT, "voice-server", ".venv");
  const siblingVenv = path.join(REPO_ROOT, "..", "Vocal-Chess-Voice-Test", ".venv");

  for (const venv of [localVenv, siblingVenv]) {
    if (process.platform === "win32") {
      candidates.push(path.join(venv, "Scripts", "python.exe"));
    } else {
      candidates.push(path.join(venv, "bin", "python3"));
      candidates.push(path.join(venv, "bin", "python"));
    }
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  // Fallback to system Python if vosk + websockets are installed globally.
  for (const cmd of process.platform === "win32" ? ["python", "python3"] : ["python3", "python"]) {
    try {
      execFileSync(cmd, ["-c", "import vosk, websockets"], {
        stdio: "ignore",
        timeout: 5000,
      });
      return cmd;
    } catch {
      // Continue searching.
    }
  }

  return null;
}

function resolveViteBin() {
  const viteJs = path.join(REPO_ROOT, "node_modules", "vite", "bin", "vite.js");
  if (fs.existsSync(viteJs)) {
    return {
      cmd: process.execPath,
      args: [viteJs, "--port", String(WEB_PORT), "--strictPort"],
    };
  }
  return null;
}

const children = [];
let shuttingDown = false;

function stopChild(entry) {
  const proc = entry.proc;
  if (!proc || proc.exitCode !== null || proc.killed) return;
  try {
    if (process.platform === "win32" && proc.pid) {
      // Terminate child process tree cleanly on Windows.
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
      // Process already exited.
    }
  }
}

function shutdown(exitCode = 0, reason = "") {
  if (shuttingDown) return;
  shuttingDown = true;
  if (reason) log("sys", `Shutting down (${reason})...`);
  for (const entry of children) {
    stopChild(entry);
  }
  setTimeout(() => process.exit(exitCode), 250).unref();
}

process.on("SIGINT", () => shutdown(0, "SIGINT"));
process.on("SIGTERM", () => shutdown(0, "SIGTERM"));

function spawnService(tag, command, args, extraEnv = {}, fatalOnExit = true) {
  const proc = spawn(command, args, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  pipeStream(proc.stdout, tag, false);
  pipeStream(proc.stderr, tag, true);

  const entry = { tag, proc };
  children.push(entry);

  proc.on("error", (err) => {
    log(tag, `Failed to start: ${err.message}`, true);
    if (fatalOnExit && !shuttingDown) {
      shutdown(1, `${tag} spawn error`);
    }
  });

  proc.on("exit", (code, signal) => {
    if (shuttingDown) return;
    const desc = signal ? `signal ${signal}` : `code ${code}`;
    log(tag, `Exited unexpectedly with ${desc}.`, true);
    if (fatalOnExit) {
      shutdown(code || 1, `${tag} exited`);
    }
  });

  return proc;
}

async function main() {
  log("sys", "Starting Vocal Chess 2.0...");
  try {
    copyStockfishAssets();
  } catch (err) {
    log("sys", `Stockfish asset sync warning: ${err.message}`);
  }

  const started = [];

  if (!VOSK_ONLY) {
    if (await isPortOpen(API_HOST, API_PORT)) {
      log("api", `Port ${API_PORT} is already in use. Stop the existing process or set PORT.`, true);
      shutdown(1, "api port busy");
      return;
    }
    if ((await isPortOpen("127.0.0.1", WEB_PORT)) || (await isPortOpen("::1", WEB_PORT))) {
      log("web", `Port ${WEB_PORT} is already in use. Stop the existing process or set VITE_PORT.`, true);
      shutdown(1, "web port busy");
      return;
    }

    const vite = resolveViteBin();
    if (!vite) {
      log("web", "Vite binary not found in node_modules. Run npm install first.", true);
      shutdown(1, "missing vite");
      return;
    }

    spawnService(
      "api",
      process.execPath,
      [path.join(REPO_ROOT, "api", "server.cjs")],
      { HOST: API_HOST, PORT: String(API_PORT) },
      true
    );
    started.push("api");

    spawnService("web", vite.cmd, vite.args, {}, true);
    started.push("web");
  }

  let voskAttempted = false;
  if (!NO_VOSK) {
    const voskScript = path.join(REPO_ROOT, "voice-server", "speech_server.py");
    if (await isPortOpen(VOSK_HOST, VOSK_PORT)) {
      log("vosk", `Port ${VOSK_PORT} is already in use. Reusing or stop it before starting a new instance.`);
      if (VOSK_ONLY) {
        shutdown(1, "vosk port busy");
        return;
      }
    } else if (!fs.existsSync(voskScript)) {
      log("vosk", "voice-server/speech_server.py not found; continuing without offline Vosk.", true);
      if (VOSK_ONLY) {
        shutdown(1, "missing vosk script");
        return;
      }
    } else {
      const py = resolveVoskPython();
      if (!py) {
        log(
          "vosk",
          "Python environment with vosk + websockets not found. Set VOSK_PYTHON or create voice-server/.venv. Continuing with Browser Speech / Groq fallback."
        );
        if (VOSK_ONLY) {
          shutdown(1, "missing vosk python");
          return;
        }
      } else {
        voskAttempted = true;
        log("vosk", `Using Python: ${py}`);
        spawnService(
          "vosk",
          py,
          [voskScript],
          {
            VOSK_HOST,
            VOSK_PORT: String(VOSK_PORT),
            PYTHONUNBUFFERED: "1",
          },
          VOSK_ONLY
        );
        started.push("vosk");
      }
    }
  }

  // Wait for service readiness
  const checks = [];
  if (started.includes("api")) {
    checks.push(
      waitForHttpAny([`http://${API_HOST}:${API_PORT}/api/health`], 15000).then((r) => ({
        name: "Backend API",
        url: `http://${API_HOST}:${API_PORT}/api/health`,
        ready: r.ok,
        required: true,
      }))
    );
  }
  if (started.includes("web")) {
    checks.push(
      waitForHttpAny(
        [`http://localhost:${WEB_PORT}/`, `http://127.0.0.1:${WEB_PORT}/`],
        20000
      ).then((r) => ({
        name: "Frontend Web",
        url: `http://localhost:${WEB_PORT}`,
        ready: r.ok,
        required: true,
      }))
    );
  }
  if (voskAttempted) {
    checks.push(
      waitForTcp(VOSK_HOST, VOSK_PORT, 35000).then((ok) => ({
        name: "Offline Vosk",
        url: `ws://${VOSK_HOST}:${VOSK_PORT}`,
        ready: ok,
        required: VOSK_ONLY,
      }))
    );
  }

  const results = await Promise.all(checks);
  if (shuttingDown) return;

  console.log("\n========================================");
  console.log("Vocal Chess 2.0 — Service Readiness");
  for (const item of results) {
    const badge = item.ready ? "READY " : "FAILED";
    console.log(`  [${badge}] ${item.name.padEnd(14)} ${item.url}`);
  }
  if (!NO_VOSK && !VOSK_ONLY && !voskAttempted) {
    console.log("  [SKIP  ] Offline Vosk   (not configured; fallback active)");
  }
  console.log("Press Ctrl+C to stop all services cleanly.");
  console.log("========================================\n");

  const failedRequired = results.filter((r) => r.required && !r.ready);
  if (failedRequired.length > 0) {
    log("sys", `Required service(s) failed to become ready: ${failedRequired.map((f) => f.name).join(", ")}`, true);
    shutdown(1, "readiness failure");
  }
}

main().catch((err) => {
  log("sys", `Launcher error: ${err.message}`, true);
  shutdown(1, "fatal error");
});
