#!/usr/bin/env node
/**
 * Clone X Pro — Termux Bridge Daemon v2.0 (Pro Edition)
 * Run inside Termux on the same phone, from your home directory:
 *   pkg install -y nodejs && node ~/termux-bridge.js
 * Keep it outside the clone-x-pro folder (that package is ESM) or rename it to .cjs.
 *
 * Features:
 * - Zero external dependencies (pure Node.js built-ins)
 * - Bearer Token Authentication + timing-safe compare
 * - Real-time SSE (Server-Sent Events) stdout/stderr streaming
 * - Session-persistent working directory (cwd)
 * - Safe Command Classifier (auto-run whitelist + dangerous blocklist)
 * - Abort/Kill running process by runId
 * - Auto-timeout protection
 */

const http = require("http");
const { spawn } = require("child_process");
const crypto = require("crypto");
const os = require("os");
const path = require("path");
const fs = require("fs");

const PORT = parseInt(process.env.TERMUX_BRIDGE_PORT || "4321", 10);
const HOST = "127.0.0.1";
const CONFIG_DIR = path.join(os.homedir(), ".clonex-bridge");
const TOKEN_FILE = path.join(CONFIG_DIR, "token");

// Ensure config dir & persistent token
fs.mkdirSync(CONFIG_DIR, { recursive: true });
let AUTH_TOKEN = process.env.TERMUX_BRIDGE_TOKEN;
if (!AUTH_TOKEN) {
  if (fs.existsSync(TOKEN_FILE)) {
    AUTH_TOKEN = fs.readFileSync(TOKEN_FILE, "utf8").trim();
  } else {
    AUTH_TOKEN = "cxp_" + crypto.randomBytes(20).toString("hex");
    fs.writeFileSync(TOKEN_FILE, AUTH_TOKEN, { mode: 0o600 });
  }
}

const activeProcesses = new Map();
let defaultCwd = process.env.TERMUX_BRIDGE_CWD || os.homedir();

// Dangerous command blocklist (always ask / block)
const BLOCKED_PATTERNS = [
  /\brm\s+-rf\s+\/(?!\w)/i,
  /\bdd\s+if=/i,
  /\bmkfs\b/i,
  /:\(\)\{\s*:\|:&\s*\};:/,
  /\bchmod\s+-R\s+777\s+\//i,
];

// Safe read-only / verification commands (for Auto-run safe mode)
const SAFE_PREFIXES = [
  "ls", "pwd", "whoami", "echo", "cat ", "head ", "tail ", "find ",
  "git status", "git diff", "git log", "git branch",
  "pnpm typecheck", "pnpm test", "pnpm build",
  "npm test", "npm run build", "node -v", "pnpm -v", "gh run list",
];

function isSafeCommand(cmd) {
  const c = cmd.trim();
  if (BLOCKED_PATTERNS.some((re) => re.test(c))) return false;
  return SAFE_PREFIXES.some((p) => c === p.trim() || c.startsWith(p));
}

function isBlocked(cmd) {
  return BLOCKED_PATTERNS.some((re) => re.test(cmd));
}

function timingSafeAuth(req) {
  const header = req.headers["authorization"] || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length !== AUTH_TOKEN.length) return false;
  return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(AUTH_TOKEN));
}

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function sendJson(res, code, data) {
  setCors(res);
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  setCors(res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  // Health check (unauthenticated basic ping)
  if (req.method === "GET" && req.url === "/health") {
    return sendJson(res, 200, {
      ok: true,
      service: "clonex-termux-bridge",
      version: "2.0.0",
      cwd: defaultCwd,
      activeRuns: activeProcesses.size,
      platform: process.platform,
    });
  }

  // All other routes require Bearer token
  if (!timingSafeAuth(req)) {
    return sendJson(res, 401, { ok: false, error: "Invalid or missing bridge token" });
  }

  // POST /exec — Live SSE Streaming Execution
  if (req.method === "POST" && req.url === "/exec") {
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: "Invalid JSON body" });
    }

    const command = String(body.command || "").trim();
    const cwd = body.cwd && fs.existsSync(body.cwd) ? body.cwd : defaultCwd;
    const timeoutMs = Math.min(Math.max(Number(body.timeoutMs) || 120000, 5000), 600000);
    const runId = body.runId || crypto.randomUUID();

    if (!command) {
      return sendJson(res, 400, { ok: false, error: "Command is required" });
    }
    if (isBlocked(command)) {
      return sendJson(res, 403, { ok: false, error: "Command blocked for safety" });
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Run-Id": runId,
    });

    const emit = (event, payload) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const startTime = Date.now();
    emit("start", {
      runId,
      command,
      cwd,
      safe: isSafeCommand(command),
      startedAt: startTime,
    });

    const child = spawn("bash", ["-lc", command], {
      cwd,
      env: { ...process.env, TERM: "dumb", NO_COLOR: "1" },
    });

    activeProcesses.set(runId, child);

    const timer = setTimeout(() => {
      if (activeProcesses.has(runId)) {
        emit("stderr", { chunk: `\n[Timeout after ${timeoutMs / 1000}s — terminating process]\n` });
        child.kill("SIGKILL");
      }
    }, timeoutMs);

    child.stdout.on("data", (data) => {
      emit("stdout", { chunk: data.toString("utf8") });
    });

    child.stderr.on("data", (data) => {
      emit("stderr", { chunk: data.toString("utf8") });
    });

    child.on("close", (code, signal) => {
      clearTimeout(timer);
      activeProcesses.delete(runId);
      const durationMs = Date.now() - startTime;
      emit("done", { runId, exitCode: code ?? -1, signal, durationMs });
      res.end();
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      activeProcesses.delete(runId);
      emit("error", { message: err.message });
      res.end();
    });

    req.on("close", () => {
      if (activeProcesses.has(runId)) {
        clearTimeout(timer);
        child.kill("SIGTERM");
        activeProcesses.delete(runId);
      }
    });
    return;
  }

  // POST /abort — Stop a running command
  if (req.method === "POST" && req.url === "/abort") {
    const body = await readBody(req).catch(() => ({}));
    const child = activeProcesses.get(body.runId);
    if (!child) return sendJson(res, 404, { ok: false, error: "Run not found" });
    child.kill("SIGTERM");
    activeProcesses.delete(body.runId);
    return sendJson(res, 200, { ok: true, aborted: body.runId });
  }

  // POST /cwd — Change default working directory
  if (req.method === "POST" && req.url === "/cwd") {
    const body = await readBody(req).catch(() => ({}));
    const nextDir = String(body.cwd || "").trim();
    if (!nextDir || !fs.existsSync(nextDir)) {
      return sendJson(res, 400, { ok: false, error: "Directory does not exist" });
    }
    defaultCwd = path.resolve(nextDir);
    return sendJson(res, 200, { ok: true, cwd: defaultCwd });
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
});

server.listen(PORT, HOST, () => {
  console.log("\n==========================================");
  console.log("  Clone X Pro — Termux Bridge v2.0 LIVE");
  console.log("==========================================");
  console.log(`  URL   : http://${HOST}:${PORT}`);
  console.log(`  TOKEN : ${AUTH_TOKEN}`);
  console.log(`  CWD   : ${defaultCwd}`);
  console.log("==========================================\n");
});
