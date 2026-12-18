import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ChatMessageView } from '../src/components/ChatMessageView';
import {
  DYNAMIC_AGENT_ROLE_LABELS,
  assignDynamicAgentRoles,
  detectActiveAgentEngines,
  type DynamicAgentEngine,
} from '../src/lib/agentPipeline';
import { getThinkingEffortDirective } from '../src/lib/aiClient';
import type { CatalogProvider, ProviderConfig } from '../src/types/ai';

function makeProvider(id: string, name: string): CatalogProvider {
  return {
    id,
    name,
    api: `https://api.${id}.example.com/v1`,
    protocol: 'openai',
    authBadges: ['API key'],
    authModes: ['key'],
    env: [],
    doc: '',
    freeTier: false,
    models: [{ id: `${id}-model`, name: `${id} model`, free: false }],
  };
}

function makeConfig(id: string, keys: string[]): ProviderConfig {
  return {
    providerId: id,
    authMode: 'key',
    keys: keys.map((key, idx) => ({
      id: `${id}-k${idx}`,
      label: `Key ${idx + 1}`,
      key,
      enabled: true,
      requestsCount: 0,
    })),
    rotationMode: 'failover',
    roundRobinIndex: 0,
    selectedModelId: `${id}-model`,
  };
}

function blankEngines(count: number): DynamicAgentEngine[] {
  return Array.from({ length: count }, (_, idx) => ({
    slot: idx + 1,
    providerId: `p${idx}`,
    providerName: `P${idx}`,
    modelId: 'm',
    role: 'backup' as const,
    roleLabel: '',
    isFree: true,
    keyCount: 1,
  }));
}

describe('Dynamic N-Agent Collaborative Pipeline', () => {
  it('assigns specialist roles for 1, 2, 3, 4 and 5+ active engines', () => {
    expect(assignDynamicAgentRoles(blankEngines(1)).map((e) => e.role)).toEqual(['solo']);
    expect(assignDynamicAgentRoles(blankEngines(2)).map((e) => e.role)).toEqual([
      'architect',
      'reviewer',
    ]);
    expect(assignDynamicAgentRoles(blankEngines(3)).map((e) => e.role)).toEqual([
      'architect',
      'coder',
      'reviewer',
    ]);
    expect(assignDynamicAgentRoles(blankEngines(4)).map((e) => e.role)).toEqual([
      'architect',
      'coder',
      'auditor',
      'verifier',
    ]);
    expect(assignDynamicAgentRoles(blankEngines(6)).map((e) => e.role)).toEqual([
      'architect',
      'coder',
      'auditor',
      'verifier',
      'backup',
      'backup',
    ]);
    expect(DYNAMIC_AGENT_ROLE_LABELS.architect).toContain('Architect');
    expect(assignDynamicAgentRoles(blankEngines(2))[0].slot).toBe(1);
    expect(assignDynamicAgentRoles(blankEngines(2))[1].slot).toBe(2);
  });

  it('detects keyed providers by strength priority and falls back to the primary selection', () => {
    const providersById = {
      google: makeProvider('google', 'Google Gemini'),
      groq: makeProvider('groq', 'Groq'),
      openrouter: makeProvider('openrouter', 'OpenRouter'),
    };
    const configs = {
      groq: makeConfig('groq', ['gsk_live']),
      google: makeConfig('google', ['AIza_live']),
      openrouter: makeConfig('openrouter', []),
    };

    const engines = detectActiveAgentEngines({
      providersById,
      configs,
      primaryProviderId: 'groq',
      primaryModelId: 'groq-model',
    });
    expect(engines.map((e) => e.providerId)).toEqual(['google', 'groq']);
    expect(engines[0].role).toBe('architect');
    expect(engines[1].role).toBe('reviewer');

    const cooledGoogle = {
      ...configs,
      google: {
        ...configs.google,
        keys: configs.google.keys.map((k) => ({ ...k, cooldownUntil: Date.now() + 60_000 })),
      },
    };
    const afterCooldown = detectActiveAgentEngines({
      providersById,
      configs: cooledGoogle,
      primaryProviderId: 'pollinations',
      primaryModelId: 'openai',
    });
    expect(afterCooldown.map((e) => e.providerId)).toEqual(['groq']);
    expect(afterCooldown[0].role).toBe('solo');

    const solo = detectActiveAgentEngines({
      providersById,
      configs: {},
      primaryProviderId: 'pollinations',
      primaryModelId: 'openai',
    });
    expect(solo).toHaveLength(1);
    expect(solo[0].role).toBe('solo');
    expect(solo[0].providerId).toBe('pollinations');
  });

  it('caps engines for Turbo mode while keeping the strongest provider first', () => {
    const providersById = {
      google: makeProvider('google', 'Google Gemini'),
      deepseek: makeProvider('deepseek', 'DeepSeek'),
      groq: makeProvider('groq', 'Groq'),
    };
    const configs = {
      google: makeConfig('google', ['AIza_live']),
      deepseek: makeConfig('deepseek', ['sk-deepseek']),
      groq: makeConfig('groq', ['gsk_live']),
    };
    const engines = detectActiveAgentEngines({
      providersById,
      configs,
      primaryProviderId: 'groq',
      primaryModelId: 'groq-model',
      maxEngines: 1,
    });
    expect(engines).toHaveLength(1);
    expect(engines[0].providerId).toBe('google');
    expect(engines[0].role).toBe('solo');
  });

  it('maps thinking effort levels to distinct reasoning directives', () => {
    expect(getThinkingEffortDirective('low')).toContain('LOW');
    expect(getThinkingEffortDirective('medium')).toContain('MEDIUM');
    expect(getThinkingEffortDirective('high')).toContain('HIGH');
    expect(getThinkingEffortDirective('extra-high')).toContain('EXTRA HIGH');
    expect(getThinkingEffortDirective(undefined)).toBe('');
  });

  it('renders the live execution header and timeline cards without crashing', () => {
    const html = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'm1',
          role: 'assistant',
          content: '',
          createdAt: Date.now(),
          pipelineMeta: {
            startedAt: Date.now() - 23_000,
            toolCalls: 6,
            thoughts: 1,
            statusLabel: 'Writing complete code…',
            agentCount: 3,
            speedMode: 'auto-pipeline',
            finished: false,
          },
          agentSteps: [
            {
              id: 1,
              name: 'Agent 1: Architect & Planner',
              role: 'Plan',
              status: 'done',
              summary: 'Plan complete',
              filesProduced: [],
              kind: 'plan',
              durationMs: 3400,
              providerName: 'Google Gemini',
              modelId: 'gemini-2.5-flash',
              phaseLabel: 'Planning changes',
              thought: 'Mapped 3 files',
            },
            {
              id: 2,
              name: 'Write src/App.tsx',
              role: 'File',
              status: 'done',
              summary: 'Wrote 240 lines',
              filesProduced: ['src/App.tsx'],
              kind: 'file',
              filePath: 'src/App.tsx',
              lineStart: 1,
              lineEnd: 240,
              durationMs: 420,
              preview: 'export const x = 1;',
            },
          ],
        },
        isStreaming: true,
      })
    );
    expect(html).toContain('Working');
    expect(html).toContain('Writing complete code');
    expect(html).toContain('Architect &amp; Planner');
    expect(html).toContain('Write src/App.tsx');
    expect(html).toContain('Plan');
    expect(html).toContain('File');
  });
});
