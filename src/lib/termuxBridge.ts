export interface TermuxConfig {
  url: string;
  token: string;
  /** Ask before every command (default). */
  askFirst: boolean;
  /** Skip the confirmation for read-only / verification commands. */
  autoRunSafe: boolean;
}

export interface TermuxStreamEvent {
  type: 'start' | 'stdout' | 'stderr' | 'done' | 'error';
  runId?: string;
  chunk?: string;
  exitCode?: number;
  durationMs?: number;
  message?: string;
  safe?: boolean;
}

const STORAGE_KEY = 'clonex_termux_bridge_v2';

export const DEFAULT_TERMUX_CONFIG: TermuxConfig = {
  url: 'http://127.0.0.1:4321',
  token: '',
  askFirst: true,
  autoRunSafe: false,
};

export const TERMUX_SETUP_COMMAND = 'pkg install -y nodejs && node ~/termux-bridge.js';

// Mirrors the daemon's safe classifier so the UI can decide when to auto-run.
const SAFE_PREFIXES = [
  'ls',
  'pwd',
  'whoami',
  'echo',
  'cat ',
  'head ',
  'tail ',
  'find ',
  'git status',
  'git diff',
  'git log',
  'git branch',
  'pnpm typecheck',
  'pnpm test',
  'pnpm build',
  'npm test',
  'npm run build',
  'node -v',
  'pnpm -v',
  'gh run list',
];

const DANGEROUS_PATTERNS = [
  /\brm\s+-rf\s+\/(?!\w)/i,
  /\bdd\s+if=/i,
  /\bmkfs\b/i,
  /:\(\)\{\s*:\|:&\s*\};:/,
  /\bchmod\s+-R\s+777\s+\//i,
];

export function isSafeTermuxCommand(command: string): boolean {
  const clean = command.trim();
  if (!clean) return false;
  if (DANGEROUS_PATTERNS.some((re) => re.test(clean))) return false;
  return SAFE_PREFIXES.some((prefix) => clean === prefix.trim() || clean.startsWith(prefix));
}

export function isDangerousTermuxCommand(command: string): boolean {
  return DANGEROUS_PATTERNS.some((re) => re.test(command));
}

/** Ask-first unless the command is provably safe and auto-run is enabled. */
export function shouldAskBeforeRun(command: string, config: TermuxConfig): boolean {
  if (!config.askFirst) return false;
  if (config.autoRunSafe && isSafeTermuxCommand(command)) return false;
  return true;
}

export function loadTermuxConfig(): TermuxConfig {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_TERMUX_CONFIG;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_TERMUX_CONFIG;
    const parsed = JSON.parse(raw) as Partial<TermuxConfig>;
    return {
      ...DEFAULT_TERMUX_CONFIG,
      ...parsed,
      askFirst: parsed.askFirst !== undefined ? parsed.askFirst : true,
    };
  } catch {
    return DEFAULT_TERMUX_CONFIG;
  }
}

export function saveTermuxConfig(config: TermuxConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function makeRunId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to timestamp id
  }
  return `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function testTermuxConnection(
  config: TermuxConfig
): Promise<{ ok: boolean; message: string; cwd?: string }> {
  const base = config.url.replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/health`, { method: 'GET' });
    if (!res.ok) return { ok: false, message: `Bridge returned HTTP ${res.status}` };
    const data = (await res.json()) as { version?: string; cwd?: string };
    return {
      ok: true,
      message: `Connected ✓ (v${data.version || '2.0'}, cwd: ${data.cwd || '~'})`,
      cwd: data.cwd,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Not reachable: ${(err as Error)?.message || 'Bridge off in Termux'}`,
    };
  }
}

/**
 * Executes a command through the Termux Bridge daemon and streams stdout/stderr
 * live via SSE. Returns the exit code and the full captured output.
 */
export async function runTermuxCommand(
  config: TermuxConfig,
  command: string,
  onEvent: (ev: TermuxStreamEvent) => void,
  options?: { cwd?: string; timeoutMs?: number; signal?: AbortSignal }
): Promise<{ runId: string; exitCode: number; output: string }> {
  const base = config.url.replace(/\/+$/, '');
  const runId = makeRunId();
  let output = '';
  let exitCode = -1;

  const res = await fetch(`${base}/exec`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.token.trim()}`,
    },
    body: JSON.stringify({
      runId,
      command,
      cwd: options?.cwd,
      timeoutMs: options?.timeoutMs ?? 120000,
    }),
    signal: options?.signal,
  });

  if (!res.ok || !res.body) {
    const rawErr = await res.text().catch(() => '');
    const errText = `HTTP ${res.status}${rawErr ? `: ${rawErr.slice(0, 180)}` : ''}`;
    onEvent({ type: 'error', message: errText });
    return { runId, exitCode: -1, output: errText };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const lines = block.split('\n');
      const eventLine = lines.find((l) => l.startsWith('event:'));
      const dataLine = lines.find((l) => l.startsWith('data:'));
      if (!eventLine || !dataLine) continue;

      const event = eventLine.slice(6).trim() as TermuxStreamEvent['type'];
      try {
        const data = JSON.parse(dataLine.slice(5).trim()) as {
          chunk?: string;
          runId?: string;
          exitCode?: number;
          durationMs?: number;
          message?: string;
          safe?: boolean;
        };
        if (event === 'stdout' || event === 'stderr') {
          output += data.chunk || '';
          onEvent({ type: event, chunk: data.chunk, runId });
        } else if (event === 'start') {
          onEvent({ type: 'start', runId, safe: data.safe });
        } else if (event === 'done') {
          exitCode = data.exitCode ?? -1;
          onEvent({ type: 'done', runId, exitCode, durationMs: data.durationMs });
        } else if (event === 'error') {
          onEvent({ type: 'error', message: data.message });
        }
      } catch {
        // Ignore malformed chunk
      }
    }
  }

  return { runId, exitCode, output };
}

export async function abortTermuxRun(config: TermuxConfig, runId: string): Promise<void> {
  const base = config.url.replace(/\/+$/, '');
  await fetch(`${base}/abort`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.token.trim()}`,
    },
    body: JSON.stringify({ runId }),
  }).catch(() => {});
}

export async function changeTermuxCwd(config: TermuxConfig, cwd: string): Promise<boolean> {
  const base = config.url.replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/cwd`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token.trim()}`,
      },
      body: JSON.stringify({ cwd }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
