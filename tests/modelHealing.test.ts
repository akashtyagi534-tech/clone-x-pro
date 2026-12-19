import { afterEach, describe, expect, it } from 'vitest';
import {
  clearLiveModelsCache,
  detectProviderCandidatesForKey,
  healProviderModelSelection,
  isChatCapableModelId,
  isModelUnavailableError,
  isTinyChatOnlyModel,
  pickCodingModel,
  parseModelsPayload,
  pickBestModelFromLiveList,
  withModelError,
  withVerifiedModel,
} from '../src/lib/modelHealing';
import {
  buildAutoFailoverCandidates,
  clearAllRouteCooldowns,
  maskApiKeyForDiagnostics,
  parseGoogleApiErrorDetail,
  selectSmartRouteTarget,
} from '../src/lib/aiClient';
import { isGeminiReady } from '../src/lib/googleAuth';
import { DEFAULT_SETTINGS } from '../src/lib/storage';
import type { CatalogProvider, ProviderConfig } from '../src/types/ai';

function makeProvider(
  id: string,
  protocol: CatalogProvider['protocol'] = 'openai',
  models: string[] = ['default-model']
): CatalogProvider {
  return {
    id,
    name: `${id} provider`,
    api: `https://api.${id}.example.com/v1`,
    protocol,
    authBadges: ['API key'],
    authModes: ['key'],
    env: [],
    doc: '',
    freeTier: false,
    models: models.map((m) => ({ id: m, name: m, free: false })),
  };
}

function makeConfig(providerId: string, selectedModelId: string): ProviderConfig {
  return {
    providerId,
    authMode: 'key',
    keys: [
      {
        id: `${providerId}-k1`,
        label: 'Key 1',
        key: `sk_${providerId}_live`,
        enabled: true,
        requestsCount: 0,
      },
    ],
    rotationMode: 'failover',
    roundRobinIndex: 0,
    selectedModelId,
  };
}

afterEach(() => {
  clearLiveModelsCache();
  clearAllRouteCooldowns();
});

describe('Model self-healing & live validation', () => {
  it('parses OpenAI-style and Gemini-style model payloads and filters non-chat models', () => {
    const openAi = parseModelsPayload({
      data: [
        { id: 'llama-3.3-70b-versatile' },
        { id: 'whisper-large-v3' },
        { id: 'openai/gpt-4o-mini', name: 'GPT-4o mini' },
      ],
    });
    expect(openAi.map((m) => m.id)).toEqual([
      'llama-3.3-70b-versatile',
      'whisper-large-v3',
      'openai/gpt-4o-mini',
    ]);
    expect(isChatCapableModelId('whisper-large-v3')).toBe(false);
    expect(isChatCapableModelId('text-embedding-004')).toBe(false);
    expect(isChatCapableModelId('gemini-2.5-pro-preview-tts')).toBe(false);
    expect(isChatCapableModelId('gpt-4o-mini-tts')).toBe(false);
    expect(isChatCapableModelId('gemini-2.5-flash-image')).toBe(false);
    expect(isChatCapableModelId('gemini-2.0-flash-live-001')).toBe(false);
    expect(isChatCapableModelId('gemini-2.5-flash-preview-native-audio-dialog')).toBe(false);
    expect(isChatCapableModelId('veo-3.1-generate-preview')).toBe(false);
    expect(isChatCapableModelId('imagen-4.0-generate-001')).toBe(false);
    expect(isChatCapableModelId('gemini-2.5-flash')).toBe(true);
    expect(isChatCapableModelId('llama-3.3-70b-versatile')).toBe(true);
    expect(isChatCapableModelId('Qwen/Qwen2.5-VL-7B-Instruct:fastest')).toBe(true);
    expect(isChatCapableModelId('canopylabs/orpheus-v1-english')).toBe(false);

    const gemini = parseModelsPayload({
      models: [
        { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      ],
    });
    expect(gemini.map((m) => m.id)).toEqual(['gemini-2.5-flash']);
  });

  it('keeps a valid current model, otherwise picks the provider-preferred working model', () => {
    const live = [
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', free: false },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', free: false },
    ];
    expect(
      pickBestModelFromLiveList({ providerId: 'google', models: live, currentModelId: 'gemini-2.5-pro' })
    ).toBe('gemini-2.5-pro');
    expect(
      pickBestModelFromLiveList({ providerId: 'google', models: live, currentModelId: 'gemini-0.1-dead' })
    ).toBe('gemini-2.5-flash');
    expect(
      pickBestModelFromLiveList({
        providerId: 'google',
        models: [
          { id: 'gemini-2.5-pro-preview-tts', name: 'TTS', free: false },
          { id: 'gemini-2.5-flash', name: 'Flash', free: false },
        ],
        currentModelId: 'gemini-2.5-pro-preview-tts',
      })
    ).toBe('gemini-2.5-flash');
    expect(
      pickBestModelFromLiveList({
        providerId: 'google',
        models: live,
        currentModelId: 'gemini-2.5-flash',
        excludeModelId: 'gemini-2.5-flash',
      })
    ).toBe('gemini-2.5-pro');
    expect(pickBestModelFromLiveList({ providerId: 'google', models: [] })).toBeNull();
  });

  it('parses Google structured errors and masks diagnostic key prefixes', () => {
    const detail = parseGoogleApiErrorDetail(
      'HTTP 403: {"error":{"code":403,"status":"PERMISSION_DENIED","message":"Generative Language API has not been used in project 123 before or it is disabled."}}'
    );
    expect(detail).toContain('403');
    expect(detail).toContain('PERMISSION_DENIED');
    expect(detail).toContain('Generative Language API');

    expect(maskApiKeyForDiagnostics('AQ.Ab8RN6xyz1234')).toBe('AQ.A…1234');
    expect(maskApiKeyForDiagnostics('  AIzaSyabcdefgh1234  ')).toBe('AIza…1234');
    expect(maskApiKeyForDiagnostics('')).toBe('');
  });

  it('never routes a chat to the keyless proxy while a saved Gemini key is ready', () => {
    const route = selectSmartRouteTarget({
      providersById: {
        pollinations: makeProvider('pollinations'),
        google: makeProvider('google', 'gemini', ['gemini-2.5-flash']),
      },
      configs: { google: makeConfig('google', 'gemini-2.5-flash') },
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'pollinations',
      primaryModelId: 'openai',
      promptText: 'hello',
      mode: 'chat',
    });
    expect(route.providerId).toBe('google');
    expect(route.modelId).toBe('gemini-2.5-flash');
    expect(route.routeLabel).toContain('Gemini');
  });

  it('picks strong coding models and never falls back to tiny chat-only ones', () => {
    expect(
      pickCodingModel({
        providerId: 'groq',
        models: [
          { id: 'allam-2-7b', name: 'Allam 2 7B', free: true },
          { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B', free: false },
        ],
      })
    ).toBe('llama-3.3-70b-versatile');
    expect(
      pickCodingModel({
        providerId: 'openrouter',
        models: [
          { id: 'deepseek/deepseek-chat:free', name: 'DeepSeek Chat', free: true },
          { id: 'qwen/qwen-2.5-coder-32b-instruct:free', name: 'Qwen Coder', free: true },
        ],
      })
    ).toBe('deepseek/deepseek-chat:free');
    expect(isTinyChatOnlyModel('allam-2-7b')).toBe(true);
    expect(isTinyChatOnlyModel('llama-3.3-70b-versatile')).toBe(false);
    // A tiny current model is replaced by the first usable chat model.
    expect(
      pickCodingModel({
        providerId: 'unknown-provider',
        models: [
          { id: 'allam-2-7b', name: 'Allam', free: true },
          { id: 'qwen3-32b', name: 'Qwen 32B', free: false },
        ],
        currentModelId: 'allam-2-7b',
      })
    ).toBe('qwen3-32b');
  });

  it('detects providers from pasted key prefixes (smart paste)', () => {
    expect(detectProviderCandidatesForKey('AIzaSyExample123')).toEqual(['google']);
    expect(detectProviderCandidatesForKey('  AQ.Ab8RN6Example  ')).toEqual(['google']);
    expect(detectProviderCandidatesForKey('sk-or-v1-abc123')).toEqual(['openrouter']);
    expect(detectProviderCandidatesForKey('gsk_abc123')).toEqual(['groq']);
    expect(detectProviderCandidatesForKey('hf_abc123')).toEqual(['huggingface']);
    expect(detectProviderCandidatesForKey('sk-proj-abc123')).toEqual(['openai', 'deepseek']);
    expect(detectProviderCandidatesForKey('')).toEqual([]);
  });

  it('classifies model-unavailable errors strictly (404 / deprecated), not generic 5xx', () => {
    expect(isModelUnavailableError(404, 'HTTP 404: model not found')).toBe(true);
    expect(isModelUnavailableError(400, 'The model `gemini-1.0-pro` is deprecated')).toBe(true);
    expect(isModelUnavailableError(400, 'unknown model: foo')).toBe(true);
    expect(
      isModelUnavailableError(
        400,
        'The model `canopylabs/orpheus-v1-english` requires terms acceptance. Please have the org admin accept the term'
      )
    ).toBe(true);
    expect(isModelUnavailableError(500, 'internal server error')).toBe(false);
    expect(isModelUnavailableError(400, 'invalid request body')).toBe(false);
  });

  it('persists verified working pairs and clears them on model errors', () => {
    const base = makeConfig('google', 'gemini-2.5-flash');
    const verified = withVerifiedModel(base, 'gemini-2.5-flash');
    expect(verified.verifiedModelId).toBe('gemini-2.5-flash');
    expect(verified.verifiedAt).toBeGreaterThan(0);
    expect(verified.lastModelError).toBeUndefined();

    const broken = withModelError(verified, 'HTTP 404: model not found');
    expect(broken.lastModelError).toContain('404');
    expect(broken.verifiedModelId).toBeUndefined();
  });

  it('heals a stale selected model to the best live model from the provider', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          data: [
            { id: 'gemini-2.5-pro' },
            { id: 'gemini-2.5-flash' },
            { id: 'text-embedding-004' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;
    try {
      const provider = makeProvider('google', 'openai', ['gemini-2.5-flash']);
      const heal = await healProviderModelSelection({
        provider,
        config: makeConfig('google', 'gemini-1.0-dead'),
        failedModelId: 'gemini-1.0-dead',
        forceRefresh: true,
      });
      expect(heal.changed).toBe(true);
      expect(heal.modelId).toBe('gemini-2.5-flash');
      expect(heal.models.map((m) => m.id)).toContain('gemini-2.5-pro');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('never pretends to heal from the stale catalog when the live model list fails', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'unavailable' }), { status: 503 })) as typeof fetch;
    try {
      const provider = makeProvider('google', 'openai', [
        'gemini-2.5-flash',
        'gemini-2.5-pro',
      ]);
      const heal = await healProviderModelSelection({
        provider,
        config: makeConfig('google', 'gemini-1.0-dead'),
        failedModelId: 'gemini-1.0-dead',
        forceRefresh: true,
      });
      expect(heal.modelId).toBeNull();
      expect(heal.changed).toBe(false);
      expect(heal.models).toEqual([]);
      expect(heal.reason).toContain('unavailable');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('keeps the Gemini Ready badge honest for stale or known-bad models', () => {
    const config = makeConfig('google', 'gemini-2.5-flash');
    expect(isGeminiReady(config, null)).toBe(true);
    expect(isGeminiReady(withModelError(config, 'Model unavailable (404)'), null)).toBe(false);
    expect(
      isGeminiReady(
        {
          ...config,
          discoveredModels: [{ id: 'gemini-2.0-flash', name: 'gemini-2.0-flash', free: true }],
        },
        null
      )
    ).toBe(false);
    expect(
      isGeminiReady(
        {
          ...config,
          discoveredModels: [{ id: 'gemini-2.5-flash', name: 'gemini-2.5-flash', free: true }],
        },
        null
      )
    ).toBe(true);
  });

  it('prioritizes configured keyed providers Google → OpenRouter → Groq → DeepSeek → Hugging Face before keyless Pollinations', () => {
    const ids = ['pollinations', 'google', 'groq', 'deepseek', 'openrouter', 'huggingface'];
    const providersById: Record<string, CatalogProvider> = {};
    for (const id of ids) {
      const p = makeProvider(id, id === 'pollinations' ? 'openai' : 'openai');
      if (id === 'pollinations') {
        p.authModes = ['keyless'];
        p.freeTier = true;
        p.api = 'https://text.pollinations.ai/openai';
      }
      providersById[id] = p;
    }

    const configs: Record<string, ProviderConfig> = {};
    for (const id of ['google', 'groq', 'deepseek', 'openrouter', 'huggingface']) {
      configs[id] = makeConfig(id, `${id}-model`);
    }

    const chain = buildAutoFailoverCandidates({
      providersById,
      configs,
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'pollinations',
      primaryModelId: 'openai',
      rankedPollinations: ['openai'],
      isMobileBuild: false,
    });

    expect(chain[0].provider.id).toBe('pollinations');
    expect(chain.slice(1, 6).map((c) => c.provider.id)).toEqual([
      'google',
      'openrouter',
      'groq',
      'deepseek',
      'huggingface',
    ]);
  });
});
