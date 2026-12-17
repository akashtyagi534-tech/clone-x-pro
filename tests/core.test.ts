import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import App from '../src/App';
import { analyzeAppArchive, formatBlueprintForAgents } from '../src/lib/appCloner';
import {
  customDefinitionToProvider,
  filterProviders,
  isProviderConnected,
  resolveProviderBaseUrl,
} from '../src/lib/catalog';
import {
  applyKeyRateLimit,
  applyKeySuccess,
  parseRetryAfterMs,
  selectNextApiKey,
} from '../src/lib/keyRotation';
import { buildRequestSpec, parseSsePayloadLine } from '../src/lib/aiClient';
import {
  ELEVEN_AGENT_DEFINITIONS,
  extractGeneratedFiles,
  getStackAgentDefinitions,
} from '../src/lib/agentPipeline';
import {
  RateLimitCooldownError,
  resolveFreeCooldownMs,
  sanitizeUserFacingError,
} from '../src/lib/cooldown';
import { splitThinkingBlocks } from '../src/lib/markdown';
import {
  clearInvalidPollinationsModels,
  isInvalidModelError,
  markPollinationsModelInvalid,
  parsePollinationsModelsResponse,
  pickHealthyPollinationsModel,
} from '../src/lib/pollinationsDiscovery';
import { formatElapsedDuration, stripMarkdownForSpeech } from '../src/lib/voice';
import {
  DEFAULT_PROVIDER_CONFIGS,
  DEFAULT_SETTINGS,
  migrateDeadPollinationsAlias,
} from '../src/lib/storage';
import type { CatalogProvider, ProviderConfig } from '../src/types/ai';

const catalogPath = path.resolve(process.cwd(), 'public/catalog.json');
const catalogData = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
  providerCount: number;
  providers: CatalogProvider[];
};

describe('340+ Provider Catalog', () => {
  it('contains 340+ providers and valid endpoints for key platforms', () => {
    expect(catalogData.providerCount).toBeGreaterThanOrEqual(340);
    expect(catalogData.providers.length).toBe(catalogData.providerCount);

    const requiredIds = [
      'pollinations',
      'openrouter',
      'google',
      'groq',
      'deepseek',
      'anthropic',
      'openai',
      'cerebras',
      'fireworks-ai',
      'huggingface',
      'mistral',
      'perplexity',
      'perplexity-agent',
      'xai',
      'cohere',
      'novita-ai',
      'nvidia',
      'togetherai',
      'siliconflow',
      'sambanova',
      'scaleway',
      'vultr',
      'alibaba',
      'github-copilot',
      'gitlab',
      'claude-agent',
      'amazon-bedrock',
      'digitalocean',
      'poe',
      'github-models',
      'cloudflare-workers-ai',
      'lmstudio',
      'ollama-cloud',
      'ollama-local',
      'akijo',
      'butler',
      'decision-models',
      'kein',
      'turion',
    ];

    const ids = new Set(catalogData.providers.map((p) => p.id));
    for (const req of requiredIds) {
      expect(ids.has(req), `Missing required provider ${req}`).toBe(true);
    }
  });

  it('filters by search aliases, free chip, sign-in chip, and connected state', () => {
    const configs: Record<string, ProviderConfig> = {
      groq: {
        providerId: 'groq',
        authMode: 'key',
        keys: [{ id: 'k1', label: 'Primary', key: 'gsk_123456', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
      },
    };

    const geminiMatches = filterProviders(catalogData.providers, 'gemini', 'all', configs);
    expect(geminiMatches.some((p) => p.id === 'google')).toBe(true);

    const freeMatches = filterProviders(catalogData.providers, '', 'free', configs);
    expect(freeMatches.length).toBeGreaterThanOrEqual(20);
    expect(freeMatches.every((p) => p.freeTier)).toBe(true);

    const signInMatches = filterProviders(catalogData.providers, '', 'sign_in', configs);
    expect(signInMatches.some((p) => p.id === 'github-copilot')).toBe(true);
    expect(signInMatches.some((p) => p.id === 'gitlab')).toBe(true);

    const connectedMatches = filterProviders(catalogData.providers, '', 'connected', configs);
    expect(connectedMatches.map((p) => p.id)).toEqual(['pollinations', 'groq']);

    const custom = customDefinitionToProvider({
      id: 'custom-local',
      name: 'My Local vLLM',
      api: 'http://192.168.1.10:8000/v1',
      protocol: 'openai',
      modelId: 'qwen-coder',
      allowKeyless: true,
    });
    expect(isProviderConnected(custom, { providerId: 'custom-local', authMode: 'keyless', allowKeyless: true, keys: [], rotationMode: 'failover', roundRobinIndex: 0 })).toBe(true);
  });

  it('resolves template parameters in server base URLs', () => {
    const cf = catalogData.providers.find((p) => p.id === 'cloudflare-workers-ai')!;
    const resolved = resolveProviderBaseUrl(cf, {
      providerId: cf.id,
      authMode: 'server_login',
      keys: [],
      rotationMode: 'failover',
      roundRobinIndex: 0,
      serverParams: { accountId: 'acc_999' },
    });
    expect(resolved).toBe('https://api.cloudflare.com/client/v4/accounts/acc_999/ai/v1');
  });
});

describe('Multi-Key Rotation & 429 Fallback', () => {
  const baseConfig: ProviderConfig = {
    providerId: 'openrouter',
    authMode: 'key',
    rotationMode: 'failover',
    roundRobinIndex: 0,
    keys: [
      { id: 'k1', label: 'Key 1', key: 'sk-1', enabled: true, requestsCount: 0 },
      { id: 'k2', label: 'Key 2', key: 'sk-2', enabled: true, requestsCount: 0 },
      { id: 'k3', label: 'Key 3', key: 'sk-3', enabled: false, requestsCount: 0 },
    ],
  };

  it('rotates away from 429 cooldown keys and respects round-robin', () => {
    const now = 1_000_000;
    const first = selectNextApiKey(baseConfig, new Set(), now);
    expect(first.entry?.id).toBe('k1');

    const cooledKeys = applyKeyRateLimit(baseConfig.keys, 'k1', 'HTTP 429', 30_000, now);
    const second = selectNextApiKey({ ...baseConfig, keys: cooledKeys }, new Set(), now + 1000);
    expect(second.entry?.id).toBe('k2');
    expect(second.usedFallbackCooldownKey).toBe(false);

    // Recovers after cooldown expires and clears error on success
    const recovered = selectNextApiKey({ ...baseConfig, keys: cooledKeys }, new Set(), now + 35_000);
    expect(recovered.entry?.id).toBe('k1');

    const afterSuccess = applyKeySuccess(cooledKeys, 'k1', now + 35_000);
    expect(afterSuccess[0].cooldownUntil).toBeUndefined();
    expect(afterSuccess[0].requestsCount).toBe(1);

    const rrConfig: ProviderConfig = { ...baseConfig, rotationMode: 'round-robin', roundRobinIndex: 1 };
    const rrPick = selectNextApiKey(rrConfig, new Set(), now);
    expect(rrPick.entry?.id).toBe('k2');
    expect(rrPick.nextRoundRobinIndex).toBe(0);
  });

  it('parses Retry-After seconds cleanly', () => {
    expect(parseRetryAfterMs('12')).toBe(12_000);
    expect(parseRetryAfterMs(null)).toBe(60_000);
  });
});

describe('Protocol Builders, SSE Parsing & Thinking Extraction', () => {
  it('builds OpenAI, Anthropic, and Gemini requests accurately', () => {
    const openai = catalogData.providers.find((p) => p.id === 'openrouter')!;
    const oaiSpec = buildRequestSpec({
      provider: openai,
      modelId: 'deepseek/deepseek-r1:free',
      messages: [{ role: 'user', content: 'hi' }],
      systemPrompt: 'sys',
      temperature: 0.2,
      maxTokens: 1024,
      authToken: 'sk-or-test',
      stream: true,
    });
    expect(oaiSpec.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(oaiSpec.headers.Authorization).toBe('Bearer sk-or-test');

    const anthropic = catalogData.providers.find((p) => p.id === 'anthropic')!;
    const antSpec = buildRequestSpec({
      provider: anthropic,
      modelId: 'claude-sonnet-4-5',
      messages: [{ role: 'user', content: 'hi' }],
      systemPrompt: 'sys',
      temperature: 0.2,
      maxTokens: 1024,
      authToken: 'sk-ant-test',
      stream: true,
    });
    expect(antSpec.url).toBe('https://api.anthropic.com/v1/messages');
    expect(antSpec.headers['x-api-key']).toBe('sk-ant-test');

    const gemini = catalogData.providers.find((p) => p.id === 'google')!;
    const gemSpec = buildRequestSpec({
      provider: gemini,
      modelId: 'gemini-2.5-flash',
      messages: [{ role: 'user', content: 'hi' }],
      systemPrompt: 'sys',
      temperature: 0.2,
      maxTokens: 1024,
      authToken: 'AIzaTest',
      stream: true,
    });
    expect(gemSpec.url).toContain('models/gemini-2.5-flash:streamGenerateContent?alt=sse&key=AIzaTest');

    const pollinations = catalogData.providers.find((p) => p.id === 'pollinations')!;
    expect(pollinations.exactChatEndpoint).toBe(true);
    expect(isProviderConnected(pollinations)).toBe(true);
    const polSpec = buildRequestSpec({
      provider: pollinations,
      modelId: 'openai-fast',
      messages: [{ role: 'user', content: 'hi' }],
      systemPrompt: 'sys',
      temperature: 0.2,
      maxTokens: 1024,
      stream: true,
    });
    expect(polSpec.url).toBe('https://text.pollinations.ai/openai');
    expect(polSpec.headers.Authorization).toBeUndefined();
    expect(DEFAULT_SETTINGS.useFreeBuiltInMode).toBe(true);
    expect(DEFAULT_PROVIDER_CONFIGS.pollinations.keys).toEqual([]);
  });

  it('parses SSE deltas and splits <think> tags', () => {
    const oaiDelta = parseSsePayloadLine(
      'data: {"choices":[{"delta":{"content":"Hello","reasoning_content":"Step 1"}}]}',
      'openai'
    );
    expect(oaiDelta).toEqual({ text: 'Hello', reasoning: 'Step 1' });

    const antDelta = parseSsePayloadLine(
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"World"}}',
      'anthropic'
    );
    expect(antDelta).toEqual({ text: 'World', reasoning: '' });

    const split = splitThinkingBlocks('<think>Analyzing bug</think>Fixed code here.');
    expect(split.reasoning).toBe('Analyzing bug');
    expect(split.content).toBe('Fixed code here.');
  });
});

describe('Initial App Render Smoke Test', () => {
  it('renders Antigravity IDE App safely without localStorage or fetched catalog', () => {
    const html = renderToString(createElement(App));
    expect(html).toContain('Clone X Pro');
    expect(html).toContain('openai');
    expect(html).toContain('11-Agent Build');
    expect(html).toContain('Push to GitHub');
    expect(html).toContain('FREE • No Key Needed');
    expect(html).toContain('Turbo');
    expect(html).toContain('Thinking');
    expect(html).toContain('Context');
    expect(html).toContain('Stack:');
    expect(html).toContain('Start voice input');
    expect(html).toContain('Clone App');
    expect(html).toContain('Accounts');
  });
});

describe('Clean-Room App Cloner (JSZip Analyzer)', () => {
  it('unpacks an app archive, detects stack/colors/manifest, and redacts secrets', async () => {
    const zip = new JSZip();
    zip.file(
      'android/app/src/main/AndroidManifest.xml',
      '<manifest package="com.example.demo"><uses-permission android:name="android.permission.INTERNET"/><application><activity android:name=".MainActivity"/></application></manifest>'
    );
    zip.file('pubspec.yaml', 'name: demo_flutter\ndependencies:\n  flutter:\n    sdk: flutter\n');
    zip.file(
      'lib/main.dart',
      'const primary = "#38bdf8"; const bg = "#0b0d12"; const leaked = "sk-1234567890abcdefghij";'
    );
    zip.file('assets/logo.png', new Uint8Array([137, 80, 78, 71]));

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const bp = await analyzeAppArchive(bytes, 'demo-app.apk');

    expect(bp.detectedStack).toBe('Flutter');
    expect(bp.packageId).toBe('com.example.demo');
    expect(bp.permissions).toContain('android.permission.INTERNET');
    expect(bp.paletteColors).toContain('#38bdf8');
    expect(bp.assets).toContain('assets/logo.png');

    const promptText = formatBlueprintForAgents(bp, 'flutter');
    expect(promptText).toContain('Clean-Room App Blueprint');
    expect(promptText).not.toContain('sk-1234567890abcdefghij');
  });
});

describe('11-Agent Pipeline, Flutter Stack, Voice & Cooldown Helpers', () => {
  it('defines all 11 sequential specialist agents and Flutter stack files', () => {
    expect(ELEVEN_AGENT_DEFINITIONS.length).toBe(11);
    expect(ELEVEN_AGENT_DEFINITIONS[0].name).toBe('Product Planner');
    expect(ELEVEN_AGENT_DEFINITIONS[10].name).toBe('Release Reporter');

    const flutterDefs = getStackAgentDefinitions('flutter');
    expect(flutterDefs[1].suggestedFiles).toContain('pubspec.yaml');
    expect(flutterDefs[3].suggestedFiles).toContain('lib/main.dart');

    const capDefs = getStackAgentDefinitions('capacitor');
    expect(capDefs[3].suggestedFiles).toContain('src/App.tsx');
  });

  it('formats elapsed durations and cleans markdown for TTS', () => {
    expect(formatElapsedDuration(32_400)).toBe('32.4s');
    expect(formatElapsedDuration(134_000)).toBe('2m 14s');
    const clean = stripMarkdownForSpeech('## Hello\nUse `flutter run` ```dart\nvoid main(){}\n```');
    expect(clean).toContain('Hello');
    expect(clean).toContain('Code snippet included.');
    expect(clean).not.toContain('```');
  });

  it('extracts <<<FILE>>> blocks and rejects path traversal', () => {
    const sample = [
      '<<<FILE path="src/App.tsx">>>',
      'export const App = () => null;',
      '<<<END_FILE>>>',
      '<<<FILE path="../../etc/passwd">>>',
      'bad',
      '<<<END_FILE>>>',
    ].join('\n');

    const files = extractGeneratedFiles(sample, 'Core Frontend Engineer');
    expect(files.length).toBe(1);
    expect(files[0].path).toBe('src/App.tsx');
    expect(files[0].content).toBe('export const App = () => null;');
  });

  it('sanitizes raw HTTP 429 and JSON errors cleanly', () => {
    const err = new RateLimitCooldownError('Pollinations', 18_000);
    expect(err.cooldownSeconds).toBe(18);
    expect(err.message).not.toContain('429');

    const clean = sanitizeUserFacingError('HTTP 429: {"error":{"message":"Too many requests"}}');
    expect(clean).not.toContain('HTTP 429');
    expect(clean).toContain('Free lane');
  });
});

describe('Self-Healing Pollinations Discovery & Fallback', () => {
  it('parses live /models alias arrays and OpenAI list objects cleanly', () => {
    const parsedAlias = parsePollinationsModelsResponse([
      {
        name: 'openai-fast',
        description: 'GPT-6 Luna',
        reasoning: true,
        tools: true,
        output_modalities: ['text'],
        aliases: ['openai', 'gpt-oss', 'ovh-reasoning'],
      },
      {
        name: 'flux-image',
        output_modalities: ['image'],
      },
    ]);

    expect(parsedAlias.models.map((m) => m.id)).toEqual(['openai']);
    expect(parsedAlias.rankedCandidates[0]).toBe('openai');
    expect(parsedAlias.rankedCandidates).toContain('gpt-oss');

    const parsedOpenAi = parsePollinationsModelsResponse({
      object: 'list',
      data: [{ id: 'mistral' }, { id: 'qwen' }],
    });
    expect(parsedOpenAi.rankedCandidates).toEqual(['mistral', 'qwen']);
  });

  it('skips dead/invalid aliases, migrates openai-fast, and parses Retry after seconds', () => {
    clearInvalidPollinationsModels();
    expect(migrateDeadPollinationsAlias('openai-fast')).toBe('openai');
    expect(migrateDeadPollinationsAlias('mistral')).toBe('mistral');

    expect(
      isInvalidModelError(
        400,
        'Invalid model or alias: "openai/gpt-6-luna:classic". Must be a valid model name or alias.'
      )
    ).toBe(true);
    expect(isInvalidModelError(404, 'Not found')).toBe(true);
    expect(isInvalidModelError(402, 'Free limit reached')).toBe(false);

    markPollinationsModelInvalid('openai');
    expect(pickHealthyPollinationsModel('openai', ['openai', 'gpt-oss', 'mistral'])).toBe(
      'gpt-oss'
    );
    clearInvalidPollinationsModels();

    const ms = resolveFreeCooldownMs(
      null,
      '{"error":"Free limit reached: 1 reply every 45 seconds per network. Retry after 23s"}'
    );
    expect(ms).toBe(23_000);
  });
});
