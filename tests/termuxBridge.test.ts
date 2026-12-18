import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ChatMessageView } from '../src/components/ChatMessageView';
import {
  DEFAULT_TERMUX_CONFIG,
  isDangerousTermuxCommand,
  isSafeTermuxCommand,
  loadTermuxConfig,
  runTermuxCommand,
  saveTermuxConfig,
  shouldAskBeforeRun,
  type TermuxStreamEvent,
} from '../src/lib/termuxBridge';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function makeSseResponse(blocks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const block of blocks) controller.enqueue(encoder.encode(block));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

describe('Termux Bridge v2.0', () => {
  it('classifies safe and dangerous commands for ask-first / auto-run', () => {
    expect(isSafeTermuxCommand('git status')).toBe(true);
    expect(isSafeTermuxCommand('pnpm test')).toBe(true);
    expect(isSafeTermuxCommand('ls -la')).toBe(true);
    expect(isSafeTermuxCommand('rm -rf build')).toBe(false);
    expect(isDangerousTermuxCommand('rm -rf /')).toBe(true);
    expect(isDangerousTermuxCommand('mkfs.ext4 /dev/block')).toBe(true);

    expect(shouldAskBeforeRun('npm install left-pad', DEFAULT_TERMUX_CONFIG)).toBe(true);
    expect(shouldAskBeforeRun('ls', { ...DEFAULT_TERMUX_CONFIG, autoRunSafe: true })).toBe(false);
    expect(
      shouldAskBeforeRun('rm -rf build', { ...DEFAULT_TERMUX_CONFIG, autoRunSafe: true })
    ).toBe(true);
  });

  it('loads defaults and saves config without crashing when storage is unavailable', () => {
    const loaded = loadTermuxConfig();
    expect(loaded.url).toBe('http://127.0.0.1:4321');
    expect(loaded.askFirst).toBe(true);
    expect(() =>
      saveTermuxConfig({ url: 'http://127.0.0.1:4321', token: 'cxp_x', askFirst: false, autoRunSafe: true })
    ).not.toThrow();
  });

  it('streams SSE stdout/stderr and resolves the exit code', async () => {
    const events: TermuxStreamEvent[] = [];
    let seenAuth = '';
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenAuth = String((init?.headers as Record<string, string>)?.Authorization || '');
      return makeSseResponse([
        'event: start\ndata: {"runId":"r1","safe":true}\n\n',
        'event: stdout\ndata: {"chunk":"hello "}\n\n',
        'event: stderr\ndata: {"chunk":"warn\\n"}\n\n',
        'event: done\ndata: {"runId":"r1","exitCode":0,"durationMs":42}\n\n',
      ]);
    }) as typeof fetch;

    const result = await runTermuxCommand(
      { ...DEFAULT_TERMUX_CONFIG, token: 'cxp_test' },
      'echo hello',
      (ev) => events.push(ev)
    );

    expect(seenAuth).toBe('Bearer cxp_test');
    expect(events.map((e) => e.type)).toEqual(['start', 'stdout', 'stderr', 'done']);
    expect(result.exitCode).toBe(0);
    expect(result.output).toBe('hello warn\n');
    expect(events.find((e) => e.type === 'done')?.durationMs).toBe(42);
  });

  it('emits an error event when the bridge rejects the request', async () => {
    const events: TermuxStreamEvent[] = [];
    globalThis.fetch = (async () =>
      new Response('Invalid or missing bridge token', { status: 401 })) as typeof fetch;

    const result = await runTermuxCommand(
      DEFAULT_TERMUX_CONFIG,
      'ls',
      (ev) => events.push(ev)
    );
    expect(result.exitCode).toBe(-1);
    expect(events[0].type).toBe('error');
    expect(events[0].message).toContain('401');
  });

  it('renders the collapsible Termux execution card with command, output and controls', () => {
    const html = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'm1',
          role: 'assistant',
          content: '',
          createdAt: Date.now(),
          termuxExec: {
            runId: 'r1',
            command: 'pnpm test',
            status: 'running',
            output: 'RUN v3.2.7\n✓ 71 tests passed',
            startedAt: Date.now() - 3200,
            safe: true,
          },
        },
        onTermuxAbort: () => {},
      })
    );
    expect(html).toContain('Executing in Termux');
    expect(html).toContain('pnpm test');
    expect(html).toContain('71 tests passed');
    expect(html).toContain('Stop / Abort');
    expect(html).toContain('safe command');
  });

  it('shows Run/Cancel buttons while a command is awaiting approval', () => {
    const html = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'm2',
          role: 'assistant',
          content: '',
          createdAt: Date.now(),
          termuxExec: {
            runId: 'pending',
            command: 'rm -rf build',
            status: 'pending',
            output: '',
            startedAt: 0,
          },
        },
        onTermuxRun: () => {},
        onTermuxAbort: () => {},
      })
    );
    expect(html).toContain('Awaiting approval');
    expect(html).toContain('Run Command');
    expect(html).toContain('Cancel');
    expect(html).toContain('Ask-first mode');
  });
});
