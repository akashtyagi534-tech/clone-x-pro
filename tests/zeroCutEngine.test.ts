import { describe, expect, it } from 'vitest';
import {
  CONTINUE_PROMPT,
  ZERO_FILE_RETRY_PROMPT,
  createStreamParseState,
  detectTruncatedOutput,
  feedStreamChunk,
  finishStream,
  parseStreamFiles,
} from '../src/lib/streamFileParser';
import {
  buildCodeModelQueue,
  createModelRotationState,
  createRouterHealth,
  getSkillModelTier,
  isBlockedForCodeGeneration,
  markAuthFailure,
  markModelRateLimit,
  markModelUnavailable,
  markRateLimit,
  parseModelParamBillions,
  selectModelForSkill,
} from '../src/lib/modelRouter';
import { MemoryVfsBackend, VfsStore } from '../src/lib/vfs';
import {
  buildProjectIndex,
  extractSymbols,
  parseAtFileMentions,
  retrieveRelevantFiles,
} from '../src/lib/contextIndexer';
import { bundlePreviewHtml, parseRuntimeEvent } from '../src/lib/previewBundler';
import {
  buildGameRequirementsChecklist,
  generateWebAudioEngine,
  isGamePrompt,
} from '../src/lib/gameRequirements';
import { validateBuildOutput } from '../src/lib/buildGate';
import { ExecutionStore, filterExecutionEvents } from '../src/lib/executionStore';
import {
  buildRequirementChecklist,
  verifyRequirementsAgainstFiles,
} from '../src/lib/deepPlanner';
import { createToolRegistry } from '../src/lib/toolRegistry';
import type { CatalogProvider, GeneratedFile } from '../src/types/ai';

function file(path: string, content: string): GeneratedFile {
  return { path, content, updatedAt: 1, agentName: 'test' };
}

function makeProvider(id: string): CatalogProvider {
  return {
    id,
    name: id,
    api: `https://api.${id}.example.com/v1`,
    protocol: 'openai',
    authBadges: ['key'],
    authModes: ['key'],
    env: [],
    doc: '',
    freeTier: false,
    models: [{ id: `${id}-model`, name: `${id}-model`, free: false }],
  };
}

describe('streamFileParser', () => {
  it('parses multiple files from chunks and recovers a truncated tail', () => {
    let state = createStreamParseState();
    const first = feedStreamChunk(
      state,
      'Here is the plan...\n<<<FILE: index.html>>>\n<html><body>Hello'
    );
    state = first.state;
    expect(first.events.filter((e) => e.type === 'file-complete')).toHaveLength(0);

    const second = feedStreamChunk(
      state,
      '</body></html>\n<<<END_FILE>>>\n<<<FILE: app.js>>>\nconsole.log(1);'
    );
    state = second.state;
    const completed = second.events.filter((e) => e.type === 'file-complete');
    expect(completed).toHaveLength(1);
    expect(completed[0].type === 'file-complete' && completed[0].file.path).toBe('index.html');

    const finished = finishStream(state);
    expect(finished.events[0].type).toBe('file-truncated');
    expect(finished.events[0].type === 'file-truncated' && finished.events[0].content).toContain(
      'console.log(1);'
    );
  });

  it('returns zero files for an explanation-only reply and detects truncation', () => {
    const parsed = parseStreamFiles('I will build the app in 3 steps. Step 1: plan...');
    expect(parsed.files).toEqual([]);
    expect(detectTruncatedOutput('<<<FILE: a.html>>>\n<html>', 'stop')).toBe(true);
    expect(detectTruncatedOutput('<html><body>ok</body></html>')).toBe(false);
    expect(detectTruncatedOutput('partial', 'length')).toBe(true);
    expect(CONTINUE_PROMPT).toContain('Continue EXACTLY');
    expect(ZERO_FILE_RETRY_PROMPT).toContain('0 files');
  });
});

describe('modelRouter', () => {
  it('blocks tiny/chat-only models and never routes them', () => {
    expect(isBlockedForCodeGeneration('allam-2-7b')).toBe(true);
    expect(isBlockedForCodeGeneration('llama-guard-4-12b')).toBe(true);
    expect(isBlockedForCodeGeneration('whisper-large-v3')).toBe(true);
    expect(isBlockedForCodeGeneration('playai-tts')).toBe(true);
    expect(isBlockedForCodeGeneration('qwen2.5-coder-3b')).toBe(true);
    expect(isBlockedForCodeGeneration('llama-3.3-70b-versatile')).toBe(false);
    expect(isBlockedForCodeGeneration('llama-3.1-8b-instant')).toBe(false);
    expect(parseModelParamBillions('llama-3.3-70b-versatile')).toBe(70);
  });

  it('orders the fallback pool and applies session/cooldown circuit breakers', () => {
    const providersById = {
      groq: makeProvider('groq'),
      openrouter: makeProvider('openrouter'),
      google: makeProvider('google'),
    };
    const config = (id: string) => ({
      providerId: id,
      authMode: 'key' as const,
      keys: [{ id: 'k', label: 'K', key: 'sk_live_key', enabled: true, requestsCount: 0 }],
      rotationMode: 'failover' as const,
      roundRobinIndex: 0,
    });
    const configs = {
      groq: config('groq'),
      openrouter: config('openrouter'),
      google: config('google'),
    };
    const health = createRouterHealth();

    const queue = buildCodeModelQueue({ providersById, configs, health });
    expect(queue[0].providerId).toBe('groq');
    expect(queue[0].modelId).toBe('llama-3.3-70b-versatile');
    expect(queue.findIndex((t) => t.providerId === 'openrouter')).toBeLessThan(
      queue.findIndex((t) => t.providerId === 'google')
    );

    markAuthFailure(health, 'groq');
    expect(buildCodeModelQueue({ providersById, configs, health }).some((t) => t.providerId === 'groq')).toBe(false);

    expect(markRateLimit(health, 'openrouter')).toBe(30_000);
    expect(markRateLimit(health, 'openrouter')).toBe(60_000);
    expect(markRateLimit(health, 'openrouter')).toBe(120_000);
    expect(markRateLimit(health, 'openrouter')).toBe(120_000);
    expect(
      buildCodeModelQueue({ providersById, configs, health }).some((t) => t.providerId === 'openrouter')
    ).toBe(false);
  });
});

describe('multi-model free rotation', () => {
  it('rotates models per provider, splits light/heavy tasks and applies cooldowns', () => {
    const providersById = {
      groq: makeProvider('groq'),
      openrouter: makeProvider('openrouter'),
      google: makeProvider('google'),
    };
    const cfg = (id: string) => ({
      providerId: id,
      authMode: 'key' as const,
      keys: [{ id: 'k', label: 'K', key: 'sk_live', enabled: true, requestsCount: 0 }],
      rotationMode: 'failover' as const,
      roundRobinIndex: 0,
    });
    const configs = {
      groq: cfg('groq'),
      openrouter: cfg('openrouter'),
      google: cfg('google'),
    };
    const state = createModelRotationState();

    expect(getSkillModelTier('replica-recon')).toBe('light');
    expect(getSkillModelTier('replica-build')).toBe('heavy');

    const picks: string[] = [];
    for (let i = 0; i < 4; i++) {
      picks.push(
        selectModelForSkill({ skillId: 'replica-build', providersById, configs, state })!.modelId
      );
    }
    // Round-robin: the same model is never hammered repeatedly.
    expect(new Set(picks).size).toBeGreaterThanOrEqual(2);

    // 429 -> only that model cools down, next model of the SAME provider is used.
    markModelRateLimit(state, 'groq', picks[0]);
    const after429 = selectModelForSkill({ skillId: 'replica-build', providersById, configs, state })!;
    expect(after429.providerId).toBe('groq');
    expect(after429.modelId).not.toBe(picks[0]);

    // 401/403 -> the whole provider is paused for the session, next provider is used.
    markAuthFailure(state, 'groq');
    const afterAuth = selectModelForSkill({ skillId: 'replica-build', providersById, configs, state })!;
    expect(afterAuth.providerId).toBe('openrouter');

    // 404 -> that model is skipped forever.
    markModelUnavailable(state, 'openrouter', afterAuth.modelId);
    const after404 = selectModelForSkill({ skillId: 'replica-build', providersById, configs, state })!;
    expect(after404.modelId).not.toBe(afterAuth.modelId);
  });
});

describe('vfs', () => {
  it('stores files in chunks, snapshots checkpoints and supports undo/redo', async () => {
    const vfs = new VfsStore(new MemoryVfsBackend(), { chunkSize: 8 });
    const meta = await vfs.writeFile('src/app.txt', 'hello world!!');
    expect(meta.sizeBytes).toBe(13);
    expect(meta.chunks).toBe(2);
    expect(await vfs.readText('src/app.txt')).toBe('hello world!!');

    await vfs.saveCheckpoint('Before edit', 'user asked for edit');
    await vfs.writeFile('src/app.txt', 'changed content');
    expect(await vfs.readText('src/app.txt')).toBe('changed content');

    const undone = await vfs.undo();
    expect(undone?.label).toBe('Before edit');
    expect(await vfs.readText('src/app.txt')).toBe('hello world!!');

    const redone = await vfs.redo();
    expect(redone).not.toBeNull();
    expect(await vfs.readText('src/app.txt')).toBe('changed content');

    const checkpoints = await vfs.listCheckpoints();
    expect(checkpoints.length).toBeGreaterThanOrEqual(1);
  });
});

describe('contextIndexer', () => {
  it('extracts symbols and retrieves only relevant files within a budget', () => {
    const files = {
      'src/App.tsx': file('src/App.tsx', 'export function App() { return null; }\nimport { formatDate } from "./date";'),
      'src/date.ts': file('src/date.ts', 'export function formatDate(d: Date) { return d.toISOString(); }'),
      'index.html': file('index.html', '<html><body><div id="root"></div></body></html>'),
    };
    const extracted = extractSymbols(files['src/date.ts'].content, 'src/date.ts');
    expect(extracted.symbols).toContain('formatDate');

    const index = buildProjectIndex(files);
    const result = retrieveRelevantFiles({
      index,
      files,
      query: 'formatDate output is wrong',
      maxFiles: 2,
      maxChars: 5000,
    });
    expect(result.includedPaths).toContain('src/date.ts');
    expect(result.symbolHits).toContain('formatDate');

    const mentions = parseAtFileMentions('@index.html fix the button', Object.keys(files));
    expect(mentions.pinnedPaths).toEqual(['index.html']);
    expect(mentions.cleanText).not.toContain('@index.html');
  });
});

describe('previewBundler', () => {
  it('inlines local css/js, injects telemetry and parses runtime events', () => {
    const files = {
      'index.html': file(
        'index.html',
        '<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Hi</h1><script src="app.js"></script></body></html>'
      ),
      'style.css': file('style.css', 'h1 { color: #38bdf8; }'),
      'app.js': file('app.js', 'console.log("app ready");'),
    };
    const bundle = bundlePreviewHtml(files);
    expect(bundle.entryPath).toBe('index.html');
    expect(bundle.bundledAssets).toBe(2);
    expect(bundle.html).toContain('h1 { color: #38bdf8; }');
    expect(bundle.html).toContain('console.log("app ready");');
    expect(bundle.html).toContain('CLONEX_RUNTIME_EVENT');

    const event = parseRuntimeEvent({
      type: 'CLONEX_RUNTIME_EVENT',
      payload: { type: 'error', level: 'error', message: 'boom', line: 4, file: 'app.js' },
    });
    expect(event?.type).toBe('error');
    expect(event?.message).toBe('boom');
    expect(event?.line).toBe(4);
    expect(parseRuntimeEvent({ type: 'other' })).toBeNull();
  });
});

describe('gameRequirements', () => {
  it('injects a complete game brain with a safe Web Audio engine', () => {
    expect(isGamePrompt('ek snake game banao')).toBe(true);
    expect(isGamePrompt('calculator app banao')).toBe(false);

    const checklist = buildGameRequirementsChecklist({ gameTitle: 'Snake' });
    expect(checklist.join(' ')).toContain('Achievements');
    expect(checklist.join(' ')).toContain('deltaTime');

    const engine = generateWebAudioEngine();
    expect(engine).toContain('AudioContext');
    expect(engine).toContain('ctx.resume()');
    expect(engine).toContain('cx_sound_muted');
    expect(engine).toContain('localStorage.setItem');
    expect(engine).toContain('toggleMute');
    expect(engine).not.toMatch(/https?:\/\//);
  });
});

describe('buildGate', () => {
  it('requires a real, complete entry file before the build counts as ready', () => {
    const tiny = { 'index.html': file('index.html', '<html></html>') };
    expect(validateBuildOutput(tiny).ok).toBe(false);

    const unclosed = {
      'index.html': file(
        'index.html',
        `<html><head><style>body{color:red}</style></head><body>${'<p>hello</p>'.repeat(
          20
        )}<script>console.log('x')</script></body>`
      ),
    };
    const unclosedResult = validateBuildOutput(unclosed);
    expect(unclosedResult.ok).toBe(false);
    expect(unclosedResult.reasons.join(' ')).toContain('</html>');

    const valid = {
      'index.html': file(
        'index.html',
        `<html><head><style>body{color:red}</style></head><body>${'<p>hello world</p>'.repeat(
          20
        )}<script>console.log('ok')</script></body></html>`
      ),
    };
    const result = validateBuildOutput(valid);
    expect(result.ok).toBe(true);
    expect(result.entryPath).toBe('index.html');
    expect(result.filesCount).toBe(1);
  });
});

describe('executionStore', () => {
  it('records structured events and filters them', () => {
    const store = new ExecutionStore();
    store.emit({ phase: 'PLAN', status: 'running', message: 'Planning', provider: 'Groq', model: 'llama-3.3-70b-versatile' });
    store.emit({ phase: 'WRITE', status: 'ok', message: 'Wrote index.html', meta: { filePath: 'index.html', linesAdded: 42 } });
    store.emit({ phase: 'ERROR', status: 'error', message: '429 from OpenRouter', meta: { httpStatus: 429 } });

    expect(store.getEvents()).toHaveLength(3);
    expect(filterExecutionEvents(store.getAllEvents(), 'errors').map((e) => e.phase)).toEqual(['ERROR']);
    expect(filterExecutionEvents(store.getAllEvents(), 'files').map((e) => e.phase)).toEqual(['WRITE']);
    expect(filterExecutionEvents(store.getAllEvents(), 'network')).toHaveLength(1);
    expect(store.exportText('all')).toContain('PLAN');
    expect(store.getAllEvents()[0].timestamp).toBeGreaterThan(0);
  });
});

describe('deepPlanner', () => {
  it('builds a game checklist and verifies requirements against generated files', () => {
    const items = buildRequirementChecklist('make a snake game with score');
    expect(items.some((i) => i.id === 'audio')).toBe(true);
    expect(items.some((i) => i.id === 'achievements')).toBe(true);

    const missing = verifyRequirementsAgainstFiles(items, {
      'index.html': file('index.html', '<html><body><canvas id="c"></canvas></body></html>'),
    });
    expect(missing.ok).toBe(false);
    expect(missing.missing.join(' ')).toContain('Web Audio');

    const good = verifyRequirementsAgainstFiles(items, {
      'index.html': file(
        'index.html',
        `<html><head><meta name="viewport" content="width=device-width"><style>
@media (max-width: 600px) { canvas { width: 100vw; } }
canvas { touch-action: none; }
</style></head><body><canvas id="c"></canvas><div class="loading">Loading…</div>
<button onclick="CXAudio.toggleMute()">Mute</button>
<script>
var ctx = new AudioContext(); ctx.resume();
var muted = localStorage.getItem('cx_sound_muted');
function loop(dt){ dt = Math.min(0.05, dt); requestAnimationFrame(loop); }
var state = 'PAUSED'; // GAME_OVER handled too
var achievements = ['First Win'];
var bestScore = 0;
var error = null; // error state handled
</script></body></html>`
      ),
    });
    expect(good.ok).toBe(true);
  });
});

describe('toolRegistry', () => {
  it('exposes VFS-backed agent tools with logged calls', async () => {
    const vfs = new VfsStore(new MemoryVfsBackend(), { chunkSize: 16 });
    const tools = createToolRegistry({ vfs });
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

    const write = await byName.write_file.run({ path: 'notes.txt', content: 'hello vfs tools' });
    expect(write.ok).toBe(true);
    expect(write.output).toContain('notes.txt');

    const read = await byName.read_file.run({ path: 'notes.txt' });
    expect(read.output).toBe('hello vfs tools');

    const search = await byName.search_code.run({ query: 'vfs' });
    expect(search.output).toContain('notes.txt:1');

    const list = await byName.list_files.run({});
    expect(list.output).toContain('notes.txt');

    const del = await byName.delete_file.run({ path: 'notes.txt' });
    expect(del.ok).toBe(true);
    expect((await vfs.listFiles()).length).toBe(0);
  });
});
