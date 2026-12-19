import { afterEach, describe, expect, it } from 'vitest';
import { extractBareCodeBlockFile, runDynamicNAgentPipeline } from '../src/lib/agentPipeline';
import { clearAllRouteCooldowns } from '../src/lib/aiClient';
import { buildSandboxedPreviewHtml } from '../src/lib/devopsTools';
import { DEFAULT_SETTINGS } from '../src/lib/storage';
import type { CatalogProvider, GeneratedFile, ProviderConfig } from '../src/types/ai';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearAllRouteCooldowns();
});

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Antigravity-style chunked generation engine', () => {
  it('splits one app build into Plan → 2-3 file batches → Verify with trimmed context', async () => {
    const chatBodies: string[] = [];
    let chatCallCount = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('pollinations.ai/models')) {
        return jsonResponse([]);
      }
      if (url.includes('api.testai.example')) {
        chatCallCount += 1;
        chatBodies.push(String(init?.body || ''));
        if (chatCallCount === 1) {
          // Plan step: compact architecture JSON
          return jsonResponse({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    stack: 'web',
                    files: [
                      { path: 'index.html', purpose: 'entry layout' },
                      { path: 'src/app.js', purpose: 'logic' },
                    ],
                    flow: 'render then wire events',
                    edgeCases: ['empty state'],
                  }),
                },
              },
            ],
          });
        }
        // Build batches: exactly one small file per reply, each with a unique marker.
        return jsonResponse({
          choices: [
            {
              message: {
                content: `Batch ${chatCallCount}\n<<<FILE path="batch${chatCallCount}.html">>>\n<html><body>UNIQUE_MARKER_${chatCallCount}</body></html>\n<<<END_FILE>>>`,
              },
            },
          ],
        });
      }
      return new Response('', { status: 502 });
    }) as typeof fetch;

    const provider: CatalogProvider = {
      id: 'testai',
      name: 'Test AI',
      api: 'https://api.testai.example/v1',
      protocol: 'openai',
      authBadges: ['key'],
      authModes: ['key'],
      env: [],
      doc: '',
      freeTier: false,
      models: [{ id: 'test-model', name: 'Test Model', free: false }],
    };
    const config: ProviderConfig = {
      providerId: 'testai',
      authMode: 'key',
      keys: [{ id: 'k1', label: 'Key 1', key: 'sk_test_live', enabled: true, requestsCount: 0 }],
      rotationMode: 'failover',
      roundRobinIndex: 0,
      selectedModelId: 'test-model',
    };

    const produced: GeneratedFile[] = [];
    const stepNames: string[] = [];
    const result = await runDynamicNAgentPipeline({
      userPrompt: 'ek chhota todo app banao',
      mode: 'agent-pipeline',
      targetStack: 'html5',
      existingFiles: {},
      providersById: { testai: provider },
      configs: { testai: config },
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'testai',
      primaryModelId: 'test-model',
      pacingDelayMs: 0,
      signal: new AbortController().signal,
      onUpdateConfig: () => {},
      onStepsUpdate: (steps) => {
        stepNames.length = 0;
        stepNames.push(...steps.map((s) => s.name));
      },
      onFilesProduced: (files) => produced.push(...files),
    });

    expect(result.engines).toHaveLength(1);
    expect(result.engines[0].role).toBe('solo');

    // Plan + 3 build batches (the 3rd batch has no new content and stops the loop).
    expect(chatCallCount).toBeGreaterThanOrEqual(4);
    expect(produced.length).toBeGreaterThanOrEqual(2);

    // Live step progress labels are visible in the chat card.
    expect(stepNames.some((n) => n.includes('Step 1/4 · Plan'))).toBe(true);
    expect(stepNames.some((n) => n.includes('Step 2/4 · Core Files'))).toBe(true);
    expect(stepNames.some((n) => n.includes('Step 3/4 · Features & Logic'))).toBe(true);
    expect(stepNames.some((n) => n.includes('Done · Verify & Repair'))).toBe(true);

    // Step 1 is capped to a compact plan budget.
    const planPayload = JSON.parse(chatBodies[0]);
    expect(planPayload.max_tokens).toBe(900);

    // Build batches are capped (1-2 files per call) and never resend the whole codebase:
    // the last call may include at most 2 previously written file contents as edit targets.
    const lastPayload = JSON.parse(chatBodies[chatBodies.length - 1]);
    const lastText = JSON.stringify(lastPayload);
    const markerMatches = lastText.match(/UNIQUE_MARKER_\d+/g) || [];
    expect(new Set(markerMatches).size).toBeLessThanOrEqual(2);
    expect(lastPayload.max_tokens).toBeLessThanOrEqual(2600);
  });

  it('parses a bare code block from a strict retry into a runnable file', () => {
    const html = extractBareCodeBlockFile(
      'Here you go:\n```html\n<!doctype html><html><body><h1>Hi</h1></body></html>\n```',
      'index.html',
      'Strict'
    );
    expect(html).toHaveLength(1);
    expect(html[0].path).toBe('index.html');
    expect(html[0].content).toContain('<h1>Hi</h1>');

    const dart = extractBareCodeBlockFile(
      '```dart\nvoid main() => runApp(const MyApp());\n```',
      'index.html',
      'Strict'
    );
    expect(dart[0].path).toBe('lib/main.dart');

    expect(extractBareCodeBlockFile('no code here', 'index.html', 'Strict')).toEqual([]);
  });

  it('preview never fakes a demo app and offers Resume/Retry when generation is incomplete', () => {
    const empty = buildSandboxedPreviewHtml({}, 'Incomplete App');
    expect(empty).toContain('cx-preview-retry');
    expect(empty).toContain('Resume / Retry Build');
    expect(empty).not.toContain('TAP ME');

    const real = buildSandboxedPreviewHtml(
      {
        'index.html': {
          path: 'index.html',
          content: '<html><head></head><body><h1>Real Generated App</h1></body></html>',
          updatedAt: 1,
          agentName: 'AI',
        },
      },
      'Real App'
    );
    expect(real).toContain('Real Generated App');
    expect(real).not.toContain('cx-preview-retry');
  });
});
