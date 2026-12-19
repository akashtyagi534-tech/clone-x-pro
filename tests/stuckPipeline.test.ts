import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { EasyProgressCard } from '../src/components/EasyModeToggle';
import { clearAllRouteCooldowns } from '../src/lib/aiClient';
import { runReplicaSkillPipeline } from '../src/lib/replicaPipeline';
import { DEFAULT_SETTINGS } from '../src/lib/storage';
import type { CatalogProvider, ProviderConfig } from '../src/types/ai';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearAllRouteCooldowns();
});

describe('Replica pipeline stall fixes', () => {
  it('renders a terminal Paused state instead of a fake 22% active card', () => {
    const paused = renderToString(
      createElement(EasyProgressCard, {
        status: {
          currentStage: 1,
          label: 'Paused · No file generated',
          done: false,
          failed: true,
          appTitle: 'Chess',
        },
      })
    );
    expect(paused).toContain('Paused');
    expect(paused).not.toContain('22%');
    expect(paused).toContain('Paused · No file generated');

    const active = renderToString(
      createElement(EasyProgressCard, {
        status: { currentStage: 1, label: 'Planning', done: false },
      })
    );
    expect(active).toContain('22%');
  });

  it('retries the next strong model when a skill returns plan-only text', async () => {
    const models: string[] = [];
    let callCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('pollinations.ai/models')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      callCount += 1;
      try {
        const body = JSON.parse(String(init?.body || '{}')) as { model?: string };
        if (body.model) models.push(body.model);
      } catch {
        // ignore
      }
      const content =
        callCount === 1
          ? 'I will start by planning the whole app first.'
          : 'Recon report complete: the app has a board, move history and persistence. '.repeat(2);
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const provider: CatalogProvider = {
      id: 'groq',
      name: 'Groq',
      api: 'https://api.groq.com/openai/v1',
      protocol: 'openai',
      authBadges: ['key'],
      authModes: ['key'],
      env: [],
      doc: '',
      freeTier: true,
      models: [
        { id: 'llama-3.3-70b-versatile', name: 'Llama 70B', free: false },
        { id: 'openai/gpt-oss-120b', name: 'GPT OSS', free: false },
        { id: 'qwen/qwen3-32b', name: 'Qwen3', free: false },
      ],
    };
    const config: ProviderConfig = {
      providerId: 'groq',
      authMode: 'key',
      keys: [{ id: 'k1', label: 'Key 1', key: 'gsk_live', enabled: true, requestsCount: 0 }],
      rotationMode: 'failover',
      roundRobinIndex: 0,
      selectedModelId: 'llama-3.3-70b-versatile',
    };

    const result = await runReplicaSkillPipeline({
      userPrompt: 'Chess ka copy banao',
      existingFiles: {},
      providersById: { groq: provider },
      configs: { groq: config },
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'groq',
      primaryModelId: 'llama-3.3-70b-versatile',
      signal: new AbortController().signal,
      pacingDelayMs: 0,
      onUpdateConfig: () => {},
      onStepsUpdate: () => {},
      onFilesProduced: () => {},
    });

    expect(result.steps[0].status).toBe('done');
    expect(callCount).toBeGreaterThanOrEqual(2);
    // A different model was tried after the plan-only reply.
    expect(new Set(models).size).toBeGreaterThanOrEqual(2);
  }, 30_000);
});
