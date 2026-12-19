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
  excludeQuickSetupDuplicates,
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
import {
  buildAutoFailoverCandidates,
  buildRequestSpec,
  clearAllRouteCooldowns,
  executeWithAutoFailover,
  formatNonStreamJsonResponse,
  parseSsePayloadLine,
  pruneConversationHistory,
  trimMessagesForPollinationsClassic,
} from '../src/lib/aiClient';
import { ChatMessageView } from '../src/components/ChatMessageView';
import { EasyProgressCard } from '../src/components/EasyModeToggle';
import { ThemeModal } from '../src/components/ThemeModal';
import { VisualGuideCard } from '../src/components/VisualGuideCard';
import {
  analyzeApkOptimization,
  computeLineDiff,
  exportFilesAsZipBlob,
  generateGrowthLaunchKit,
  validateProjectDependencies,
} from '../src/lib/devopsTools';
import {
  compareSemverVersions,
  fetchFailedActionsJobLogs,
} from '../src/lib/githubClient';
import { buildAssetTargetPath, generateAiImageAsset } from '../src/lib/imageStudio';
import {
  computeFrameTimestamps,
  expandBeginnerIdeaToBuildPrompt,
  isHowToQuestion,
  isImageEditRequest,
  looksLikeAppBuildRequest,
  mapAgentStepToFriendlyStage,
  parseGuideStepsFromReply,
  pickBestVisionProvider,
  readDocumentAttachment,
} from '../src/lib/mediaAnalyzer';
import { generateQrMatrix, renderQrSvg } from '../src/lib/qrCode';
import { deployProjectToRailway } from '../src/lib/railwayClient';
import {
  THEME_CATEGORIES,
  THEME_GALLERY,
  normalizeThemeId,
  resolveThemeCssVars,
} from '../src/lib/themes';
import {
  ELEVEN_AGENT_DEFINITIONS,
  extractGeneratedFiles,
  getStackAgentDefinitions,
  runElevenAgentPipeline,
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
import {
  NEURAL_SPEECH_RATE,
  formatElapsedDuration,
  resolveSpeechRate,
  stripMarkdownForSpeech,
} from '../src/lib/voice';
import { APP_VERSION } from '../src/version';
import {
  DEFAULT_PROVIDER_CONFIGS,
  DEFAULT_SETTINGS,
  buildWorkspaceBackupPayload,
  createNewWorkspace,
  migrateDeadPollinationsAlias,
} from '../src/lib/storage';
import type { AppSettings, CatalogProvider, ProviderConfig } from '../src/types/ai';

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

    // Single source of truth: a provider shown in Free Tier quick-setup is not repeated below.
    const freeQuickIds = ['google', 'groq'];
    expect(
      excludeQuickSetupDuplicates(
        [{ id: 'google' }, { id: 'groq' }, { id: 'openrouter' }],
        freeQuickIds,
        true
      ).map((p) => p.id)
    ).toEqual(['openrouter']);
    expect(
      excludeQuickSetupDuplicates([{ id: 'google' }], freeQuickIds, false).map((p) => p.id)
    ).toEqual(['google']);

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
      modelId: 'gemini-4-hydrogen',
      messages: [{ role: 'user', content: 'hi' }],
      systemPrompt: 'sys',
      temperature: 0.2,
      maxTokens: 1024,
      authToken: 'AIzaTest',
      stream: true,
    });
    expect(gemSpec.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(gemSpec.url).not.toContain('key=');
    expect(gemSpec.headers['x-goog-api-key']).toBe('AIzaTest');
    const gemBody = JSON.parse(gemSpec.body) as { model: string; input: string };
    expect(gemBody.model).toBe('gemini-4-hydrogen');
    expect(gemBody.input).toContain('hi');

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
  it('renders Beginner Easy Mode by default and full Pro IDE on toggle without crashing', () => {
    const easyHtml = renderToString(createElement(App));
    expect(easyHtml).toContain('Easy');
    expect(easyHtml).toContain('Pro IDE');
    expect(easyHtml).toContain('बोलकर ऐप बनाओ');
    expect(easyHtml).toContain('+ Attach');
    expect(easyHtml).toContain('Generate Image');
    expect(easyHtml).toContain('Clone App');
    expect(easyHtml).toContain('Step Guide');

    const proHtml = renderToString(createElement(App, { initialUiMode: 'pro' }));
    expect(proHtml).toContain(`Clone X Pro v${APP_VERSION} IDE`);
    expect(proHtml).toContain('openai');
    expect(proHtml).toContain('11-Agent Build');
    expect(proHtml).toContain('Push to GitHub');
    expect(proHtml).toContain('FREE • No Key Needed');
    expect(proHtml).toContain('Turbo');
    expect(proHtml).toContain('Thinking');
    expect(proHtml).toContain('Context');
    expect(proHtml).toContain('Stack:');
    expect(proHtml).toContain('Start voice input');
    expect(proHtml).toContain('Clone App');
    expect(proHtml).toContain('Accounts');
    expect(proHtml).toContain('Preview');
    expect(proHtml).toContain('Diff/Edit');
    expect(proHtml).toContain('Checkpoints');
    expect(proHtml).toContain('Terminal');
    expect(proHtml).toContain('API Tester');
    expect(proHtml).toContain('Workspaces');
    expect(proHtml).toContain('Launch Kit');
    expect(proHtml).toContain('HF Hub Models');
    expect(proHtml).toContain('Deploy to Railway');
    expect(proHtml).toContain('Web Lookup');
    expect(proHtml).toContain('+ Attach');
    expect(proHtml).toContain('Generate Image');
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
    expect(clean).toContain('Yahan code diya gaya hai.');
    expect(clean).not.toContain('```');

    const natural = stripMarkdownForSpeech(
      '**Bhai** 🚀 dekho https://example.com/demo aur mail karo a@b.com\n- pehla point\n- dusra point'
    );
    expect(natural).not.toContain('**');
    expect(natural).not.toContain('🚀');
    expect(natural).not.toContain('https://');
    expect(natural).not.toContain('a@b.com');
    expect(natural).toContain('pehla point');
    expect(natural).toContain('dusra point');

    expect(resolveSpeechRate(0.5)).toBe(0.85);
    expect(resolveSpeechRate(1.5)).toBe(1.2);
    expect(resolveSpeechRate(1.05)).toBe(1.05);
    expect(resolveSpeechRate(undefined)).toBe(NEURAL_SPEECH_RATE);
  });

  it('parses the new Gemini Interactions response format and keeps legacy candidates', () => {
    const interactions = formatNonStreamJsonResponse(
      JSON.stringify({ output_text: 'Hello from interactions' }),
      'gemini'
    );
    expect(interactions.content).toBe('Hello from interactions');

    const nested = formatNonStreamJsonResponse(
      JSON.stringify({
        outputs: [
          { type: 'message', content: [{ type: 'text', text: 'Nested output' }] },
          { type: 'thought', text: 'internal reasoning' },
        ],
      }),
      'gemini'
    );
    expect(nested.content).toContain('Nested output');

    const legacy = formatNonStreamJsonResponse(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Legacy gemini' }] } }] }),
      'gemini'
    );
    expect(legacy.content).toBe('Legacy gemini');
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

describe('Instant Multi-Provider Auto-Failover Router', () => {
  it('orders active provider -> configured API key providers -> keyless backups', () => {
    const providersById: Record<string, CatalogProvider> = {
      pollinations: {
        id: 'pollinations',
        name: 'Pollinations (Free Keyless)',
        api: 'https://text.pollinations.ai/openai',
        exactChatEndpoint: true,
        protocol: 'openai',
        authBadges: ['keyless'],
        authModes: ['keyless'],
        env: [],
        doc: '',
        freeTier: true,
        models: [{ id: 'openai', name: 'openai', free: true }],
      },
      google: {
        id: 'google',
        name: 'Google Gemini',
        api: 'https://generativelanguage.googleapis.com/v1beta',
        protocol: 'gemini',
        authBadges: ['key'],
        authModes: ['key'],
        env: ['GEMINI_API_KEY'],
        doc: '',
        freeTier: true,
        models: [{ id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', free: true }],
      },
    };

    const configs: Record<string, ProviderConfig> = {
      ...DEFAULT_PROVIDER_CONFIGS,
      google: {
        providerId: 'google',
        authMode: 'key',
        keys: [
          {
            id: 'g1',
            label: 'Gemini Key',
            key: 'AIzaTestKey123',
            enabled: true,
            requestsCount: 0,
          },
        ],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'gemini-2.5-flash',
      },
    };

    const chain = buildAutoFailoverCandidates({
      providersById,
      configs,
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'pollinations',
      primaryModelId: 'openai',
      rankedPollinations: ['openai', 'gpt-oss'],
    });

    expect(chain[0].provider.id).toBe('pollinations');
    expect(chain[1].provider.id).toBe('google');
    expect(chain.slice(2).some((c) => c.modelId === 'gpt-oss')).toBe(true);
  });

  it('switches in <1s on 429/empty responses and skips cooled-down routes cleanly', async () => {
    clearAllRouteCooldowns();
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    const progressEvents: Array<{ providerId: string; switchBadge?: string }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      if (url.includes('pollinations.ai/models')) {
        return new Response(
          JSON.stringify([{ name: 'openai', output_modalities: ['text'], aliases: ['openai'] }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('text.pollinations.ai/openai')) {
        return new Response('{"error":"Rate limit reached"}', { status: 429 });
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Instant Gemini fallback OK' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('', { status: 502 });
    }) as typeof fetch;

    try {
      const providersById: Record<string, CatalogProvider> = {
        pollinations: catalogData.providers.find((p) => p.id === 'pollinations')!,
        google: catalogData.providers.find((p) => p.id === 'google')!,
      };
      const configs: Record<string, ProviderConfig> = {
        ...DEFAULT_PROVIDER_CONFIGS,
        google: {
          providerId: 'google',
          authMode: 'key',
          keys: [{ id: 'g1', label: 'Primary', key: 'AIzaMockKey', enabled: true, requestsCount: 0 }],
          rotationMode: 'failover',
          roundRobinIndex: 0,
          selectedModelId: 'gemini-2.5-flash',
        },
      };

      const res = await executeWithAutoFailover({
        providersById,
        configs,
        settings: DEFAULT_SETTINGS,
        primaryProviderId: 'pollinations',
        primaryModelId: 'openai',
        messages: [{ id: 'u1', role: 'user', content: 'hi', createdAt: 1 }],
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onProgress: (p) => progressEvents.push({ providerId: p.providerId, switchBadge: p.switchBadge }),
      });

      expect(res.providerId).toBe('google');
      expect(res.content).toContain('Instant Gemini fallback OK');
      expect(res.switchBadge).toContain('Switched: Pollinations → Gemini (Free)');
      expect(
        progressEvents.some((e) => e.switchBadge?.includes('Switched: Pollinations → Gemini (Free)'))
      ).toBe(true);

      // Next request must skip cooled-down Pollinations immediately (no extra fetch to pollinations)
      calls.length = 0;
      const res2 = await executeWithAutoFailover({
        providersById,
        configs,
        settings: DEFAULT_SETTINGS,
        primaryProviderId: 'pollinations',
        primaryModelId: 'openai',
        messages: [{ id: 'u2', role: 'user', content: 'hi again', createdAt: 2 }],
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onProgress: () => {},
      });
      expect(res2.providerId).toBe('google');
      expect(calls.some((u) => u.includes('text.pollinations.ai/openai'))).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
      clearAllRouteCooldowns();
    }
  });

  it('throws RateLimitCooldownError only when ALL Ready providers are on cooldown & renders header pill', async () => {
    clearAllRouteCooldowns();
    const originalFetch = globalThis.fetch;

    globalThis.fetch = (async () => {
      return new Response('{"error":"Rate limit"}', {
        status: 429,
        headers: { 'Retry-After': '14' },
      });
    }) as typeof fetch;

    try {
      const providersById: Record<string, CatalogProvider> = {
        pollinations: catalogData.providers.find((p) => p.id === 'pollinations')!,
      };
      await expect(
        executeWithAutoFailover({
          providersById,
          configs: DEFAULT_PROVIDER_CONFIGS,
          settings: { ...DEFAULT_SETTINGS, useFreeBuiltInMode: false, autoFallbackProviders: false },
          primaryProviderId: 'pollinations',
          primaryModelId: 'openai',
          messages: [{ id: 'u1', role: 'user', content: 'test', createdAt: 1 }],
          signal: new AbortController().signal,
          onUpdateConfig: () => {},
          onProgress: () => {},
        })
      ).rejects.toBeInstanceOf(RateLimitCooldownError);
    } finally {
      globalThis.fetch = originalFetch;
      clearAllRouteCooldowns();
    }

    const msgHtml = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'm1',
          role: 'assistant',
          content: 'Recovered seamlessly',
          createdAt: Date.now(),
          providerName: 'Google Gemini',
          modelId: 'gemini-2.5-flash',
          isFree: true,
          switchBadge: 'Switched: Pollinations → Gemini (Free)',
        },
      })
    );
    expect(msgHtml).toContain('Switched: Pollinations → Gemini (Free)');
  });

  it('keeps multi-step agent pipeline running seamlessly across mid-run 429 failover', async () => {
    clearAllRouteCooldowns();
    const originalFetch = globalThis.fetch;
    let polCalls = 0;
    let gemCalls = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('pollinations.ai/models')) {
        return new Response(
          JSON.stringify([{ name: 'openai', output_modalities: ['text'], aliases: ['openai'] }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('text.pollinations.ai/openai')) {
        polCalls++;
        if (polCalls === 1) {
          return new Response(
            JSON.stringify({ choices: [{ message: { content: 'QA check ok' } }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('{"error":"busy"}', { status: 429 });
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        gemCalls++;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: 'Patched cleanly\n<<<FILE path="lib/main.dart">>>\nvoid main(){}\n<<<END_FILE>>>',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('', { status: 500 });
    }) as typeof fetch;

    try {
      const providersById: Record<string, CatalogProvider> = {
        pollinations: catalogData.providers.find((p) => p.id === 'pollinations')!,
        google: catalogData.providers.find((p) => p.id === 'google')!,
      };
      const configs: Record<string, ProviderConfig> = {
        ...DEFAULT_PROVIDER_CONFIGS,
        google: {
          providerId: 'google',
          authMode: 'key',
          keys: [{ id: 'g1', label: 'Primary', key: 'AIzaMockKey', enabled: true, requestsCount: 0 }],
          rotationMode: 'failover',
          roundRobinIndex: 0,
          selectedModelId: 'gemini-2.5-flash',
        },
      };

      const started = Date.now();
      const pipelineRes = await runElevenAgentPipeline({
        userPrompt: 'Fix null bug',
        mode: 'fix-code',
        targetStack: 'flutter',
        existingFiles: {},
        providersById,
        configs,
        settings: DEFAULT_SETTINGS,
        primaryProviderId: 'pollinations',
        primaryModelId: 'openai',
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onStepsUpdate: () => {},
        onFilesProduced: () => {},
      });

      expect(Date.now() - started).toBeLessThan(2000);
      expect(polCalls).toBe(2); // Step 1 succeeded, Step 2 hit 429 and immediately switched; Step 3 stayed on Gemini
      expect(gemCalls).toBe(2); // Step 2 + Step 3
      expect(pipelineRes.providerId).toBe('google');
      expect(pipelineRes.switchBadge).toContain('Switched: Pollinations → Gemini (Free)');
      expect(pipelineRes.steps.every((s) => s.status === 'done' || s.status === 'passed')).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
      clearAllRouteCooldowns();
    }
  });

  it('fails over immediately when a provider returns HTTP 200 with empty content or 502', async () => {
    clearAllRouteCooldowns();
    const originalFetch = globalThis.fetch;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('pollinations.ai/models')) {
        return new Response(
          JSON.stringify([{ name: 'openai', output_modalities: ['text'], aliases: ['openai'] }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('text.pollinations.ai/openai')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '   ' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Recovered from empty response' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('', { status: 502 });
    }) as typeof fetch;

    try {
      const providersById: Record<string, CatalogProvider> = {
        pollinations: catalogData.providers.find((p) => p.id === 'pollinations')!,
        google: catalogData.providers.find((p) => p.id === 'google')!,
      };
      const configs: Record<string, ProviderConfig> = {
        ...DEFAULT_PROVIDER_CONFIGS,
        google: {
          providerId: 'google',
          authMode: 'key',
          keys: [{ id: 'g1', label: 'Primary', key: 'AIzaMockKey', enabled: true, requestsCount: 0 }],
          rotationMode: 'failover',
          roundRobinIndex: 0,
          selectedModelId: 'gemini-2.5-flash',
        },
      };

      const res = await executeWithAutoFailover({
        providersById,
        configs,
        settings: DEFAULT_SETTINGS,
        primaryProviderId: 'pollinations',
        primaryModelId: 'openai',
        messages: [{ id: 'u1', role: 'user', content: 'test empty', createdAt: 1 }],
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onProgress: () => {},
      });

      expect(res.providerId).toBe('google');
      expect(res.content).toBe('Recovered from empty response');
      expect(res.switchBadge).toContain('Switched: Pollinations → Gemini (Free)');
    } finally {
      globalThis.fetch = originalFetch;
      clearAllRouteCooldowns();
    }
  });
});

describe('Theme Studio & 18-Theme Gallery', () => {
  it('defines all 18 curated themes across 5 categories plus legacy normalization', () => {
    expect(THEME_GALLERY.length).toBe(18);
    expect(THEME_CATEGORIES.map((c) => c.label)).toEqual([
      'All',
      'Pro Dark',
      'Neon / Gamer',
      'Cute / Pastel',
      'Royal',
      'Light / Minimal',
    ]);

    expect(THEME_GALLERY.filter((t) => t.category === 'pro-dark').length).toBe(4);
    expect(THEME_GALLERY.filter((t) => t.category === 'neon-gamer').length).toBe(4);
    expect(THEME_GALLERY.filter((t) => t.category === 'cute-pastel').length).toBe(4);
    expect(THEME_GALLERY.filter((t) => t.category === 'royal').length).toBe(3);
    expect(THEME_GALLERY.filter((t) => t.category === 'light-minimal').length).toBe(3);

    expect(normalizeThemeId('obsidian')).toBe('obsidian-pro');
    expect(normalizeThemeId('midnight-purple')).toBe('electric-violet');
    expect(normalizeThemeId('neon-cyan')).toBe('arctic-frost');
    expect(normalizeThemeId('custom')).toBe('custom');

    const snow = resolveThemeCssVars('pure-snow');
    expect(snow.isLight).toBe(true);
    expect(snow.vars['--bg-canvas']).toBe('#f8fafc');
    expect(snow.vars['--bg-panel']).toBe('#ffffff');
    expect(snow.vars['--accent-primary']).toBe('#2563eb');
    expect(snow.vars['--text-primary']).toBe('#0f172a');

    const cyber = resolveThemeCssVars('cyberpunk-2077');
    expect(cyber.isLight).toBe(false);
    expect(cyber.vars['--bg-canvas']).toBe('#090612');
    expect(cyber.vars['--accent-primary']).toBe('#ff007f');
    expect(cyber.vars['--accent-secondary']).toBe('#00f0ff');

    const customLight = resolveThemeCssVars('custom', {
      canvas: '#fff0f5',
      accent: '#d946ef',
      bubble: '#1f1229',
    });
    expect(customLight.vars['--bg-canvas']).toBe('#fff0f5');
    expect(customLight.vars['--accent-primary']).toBe('#d946ef');
    expect(customLight.vars['--user-bubble-bg']).toBe('#1f1229');
    expect(customLight.vars['--text-primary']).toBe('#0f172a');
    expect(customLight.vars['--user-bubble-text']).toBe('#f8fafc');
  });

  it('renders ThemeModal with all 18 cards, filter tabs, and My Custom Theme color pickers', () => {
    const html = renderToString(
      createElement(ThemeModal, {
        open: true,
        activeTheme: 'obsidian-pro',
        onClose: () => {},
        onSelectTheme: () => {},
        onUpdateCustomTheme: () => {},
      })
    );

    expect(html).toContain('Theme Studio');
    expect(html).toContain('Obsidian Pro');
    expect(html).toContain('Cyberpunk 2077');
    expect(html).toContain('Blossom Pink');
    expect(html).toContain('Royal Gold');
    expect(html).toContain('Rose Quartz Light');
    expect(html).toContain('My Custom Theme');
    expect(html).toContain('Background');
    expect(html).toContain('Accent');
    expect(html).toContain('Bubble');
  });
});

describe('v6.7.0 Ultra Pro IDE Modules (QR, Diff/ZIP, Deps, Railway, HF, Backup)', () => {
  it('generates a valid QR matrix and SVG markup natively', () => {
    const matrix = generateQrMatrix('https://github.com/akashtyagi534-tech/clone-x-pro/releases');
    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect(matrix[0].length).toBe(matrix.length);

    const svg = renderQrSvg('https://example.com/CloneXPro-v6.7.0.apk', 180);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).toContain('<path');
  });

  it('computes line diffs, validates project manifests, analyzes APK size, and exports readable ZIP', async () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nb2\nc\nd');
    expect(diff.some((l) => l.type === 'remove' && l.text === 'b')).toBe(true);
    expect(diff.some((l) => l.type === 'add' && l.text === 'b2')).toBe(true);
    expect(diff.some((l) => l.type === 'add' && l.text === 'd')).toBe(true);

    const badCheck = validateProjectDependencies({
      'package.json': {
        path: 'package.json',
        content: '{"dependencies":{"react":"19.0.0","react-dom":"18.2.0"}}',
        updatedAt: 1,
        agentName: 'QA',
      },
      'pubspec.yaml': {
        path: 'pubspec.yaml',
        content: 'name: broken_app\n\tdependencies:\n',
        updatedAt: 1,
        agentName: 'QA',
      },
    });
    expect(badCheck.ok).toBe(false);
    expect(badCheck.issues.some((i) => i.file === 'pubspec.yaml' && i.severity === 'error')).toBe(
      true
    );

    const validFiles = {
      'pubspec.yaml': {
        path: 'pubspec.yaml',
        content: 'name: good_app\ndependencies:\n  flutter:\n    sdk: flutter\n',
        updatedAt: 1,
        agentName: 'Architect',
      },
      'lib/main.dart': {
        path: 'lib/main.dart',
        content: 'void main() {}',
        updatedAt: 1,
        agentName: 'Engineer',
      },
    };
    expect(validateProjectDependencies(validFiles).ok).toBe(true);

    const opt = analyzeApkOptimization(validFiles, true);
    expect(opt.proguardEnabled).toBe(true);
    expect(opt.estimatedSplitApkMB).toBeLessThan(opt.estimatedUniversalApkMB);

    const kit = generateGrowthLaunchKit({
      appName: 'CloneX Demo',
      stackLabel: 'Flutter',
      apkUrl: 'https://github.com/akashtyagi534-tech/clone-x-pro/releases',
    });
    expect(kit.reelsScriptHiEn).toContain('CloneX Demo');
    expect(kit.youtubeTitle).toContain('CloneX Demo');
    expect(kit.whatsappShareUrl).toContain('https://wa.me/?text=');

    const blob = await exportFilesAsZipBlob(validFiles);
    const ab = await blob.arrayBuffer();
    const loaded = await JSZip.loadAsync(ab);
    expect(Object.keys(loaded.files)).toContain('pubspec.yaml');
    expect(Object.keys(loaded.files)).toContain('lib/main.dart');
  });

  it('routes Hugging Face Inference Providers with X-HF-Session-Id and prunes long histories', () => {
    const hf = catalogData.providers.find((p) => p.id === 'huggingface')!;
    const spec = buildRequestSpec({
      provider: hf,
      modelId: 'Qwen/Qwen2.5-Coder-32B-Instruct:fastest',
      messages: [{ role: 'user', content: 'Write Dart hello world' }],
      systemPrompt: 'Be concise.',
      temperature: 0.2,
      maxTokens: 1024,
      authToken: 'hf_test_token',
      stream: true,
    });
    expect(spec.url).toBe('https://router.huggingface.co/v1/chat/completions');
    expect(spec.headers.Authorization).toBe('Bearer hf_test_token');
    expect(spec.headers['X-HF-Session-Id']).toBeTruthy();

    const longTurns = Array.from({ length: 10 }, (_, idx) => ({
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: 'x'.repeat(2500),
    }));
    const pruned = pruneConversationHistory(longTurns, 12_000);
    expect(pruned.length).toBe(5);
    expect(pruned[0].content).toContain('[Context Summary of 6 earlier turns]');
  });

  it('supports Railway GraphQL deployment, GitHub CI log healing, semver OTA check & secret redaction', async () => {
    expect(compareSemverVersions('v6.7.0', '1.6.0')).toBeGreaterThan(0);
    expect(compareSemverVersions('v6.7.0', '6.7.0')).toBe(0);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('backboard.railway.com/graphql/v2')) {
        const body = String(init?.body || '');
        if (body.includes('project(')) {
          return new Response(
            JSON.stringify({
              data: {
                project: {
                  id: 'proj_1',
                  name: 'demo-api',
                  environments: { edges: [{ node: { id: 'env_1', name: 'production' } }] },
                  services: { edges: [{ node: { id: 'srv_1', name: 'api' } }] },
                },
              },
            }),
            { status: 200 }
          );
        }
        if (body.includes('serviceInstanceRedeploy')) {
          return new Response(
            JSON.stringify({ data: { serviceInstanceRedeploy: true } }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              domains: {
                serviceDomains: [{ domain: 'demo-api.up.railway.app' }],
              },
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes('/actions/runs/777/jobs')) {
        return new Response(
          JSON.stringify({
            jobs: [{ id: 888, name: 'build-apk', conclusion: 'failure', steps: [] }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/actions/jobs/888/logs')) {
        return new Response('line 1\nFAILURE: Build failed with an exception.\n', { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    try {
      const rw = await deployProjectToRailway({
        config: {
          token: 'rw_mock',
          projectId: 'proj_1',
          environmentId: '',
          serviceId: '',
        },
      });
      expect(rw.status).toBe('Online');
      expect(rw.liveUrl).toBe('https://demo-api.up.railway.app');

      const logTail = await fetchFailedActionsJobLogs(
        { username: 'u', repo: 'r', branch: 'main', token: 'ghp_test' },
        777
      );
      expect(logTail).toContain('Build failed with an exception');
    } finally {
      globalThis.fetch = originalFetch;
    }

    const ws = createNewWorkspace({ name: 'VaultApp' });
    ws.envVars = [{ id: 'e1', key: 'STRIPE_SECRET', value: 'sk_live_secret_123' }];
    const redactedJson = buildWorkspaceBackupPayload({
      workspaces: [ws],
      snippets: [],
      settings: DEFAULT_SETTINGS,
      includeSecrets: false,
    });
    expect(redactedJson).toContain('[REDACTED]');
    expect(redactedJson).not.toContain('sk_live_secret_123');
  });
});

describe('Multimodal Vision, Video Frames, Easy Mode, Visual Guide & Image Studio', () => {
  it('computes evenly spaced video key-frame timestamps and expands beginner Hinglish ideas', () => {
    const stamps = computeFrameTimestamps(30, 6);
    expect(stamps.length).toBe(6);
    expect(stamps[0].timestampLabel).toMatch(/^00:\d{2}$/);
    expect(stamps[5].seconds).toBeGreaterThan(stamps[0].seconds);

    const shop = expandBeginnerIdeaToBuildPrompt('Mujhe ek dukan ka bill app chahiye', 'flutter');
    expect(shop.appTitle).toBe('Dukan Bill Book');
    expect(shop.resolvedStack).toBe('flutter');
    expect(shop.expandedPrompt).toContain('Customer Khata');

    const racing = expandBeginnerIdeaToBuildPrompt('Ek chhota car racing game banao', 'flutter');
    expect(racing.resolvedStack).toBe('html5');
    expect(racing.appTitle).toBe('Turbo Mini Game');

    expect(mapAgentStepToFriendlyStage(1, 11, false).label).toBe('Planning & reading project…');
    expect(mapAgentStepToFriendlyStage(4, 11, false).label).toBe(
      'Generating core files…'
    );
    expect(mapAgentStepToFriendlyStage(8, 11, false).label).toBe(
      'Wiring screens & logic…'
    );
    expect(mapAgentStepToFriendlyStage(11, 11, true).label).toBe('Build complete · files ready');
  });

  it('detects how-to questions, parses step guide cards with diagrams & links, and reads docs', async () => {
    expect(isHowToQuestion('PAT token kahan se milega?')).toBe(true);
    expect(isHowToQuestion('GitHub account kaise banaye?')).toBe(true);

    const reply = `
### Step 1: GitHub Token Page Kholein
Apne account mein login karke https://github.com/settings/tokens par jaayein aur Generate new token (classic) dabao.

### Step 2: Repo Scopes Select Karein
Permission list mein \`repo\` aur \`workflow\` tick karke token copy kar lein.
`;
    const steps = parseGuideStepsFromReply(reply, 'PAT token kahan se milega?');
    expect(steps.length).toBe(2);
    expect(steps[0].actionUrl).toBe('https://github.com/settings/tokens');
    expect(steps[0].visualDiagramSvg).toContain('<svg');
    expect(steps[1].copyCommand).toBe('repo');

    const fakeDoc = {
      name: 'error_log.txt',
      type: 'text/plain',
      size: 42,
      arrayBuffer: async () => new TextEncoder().encode('TypeError: undefined').buffer,
      text: async () => 'TypeError: undefined in Home.tsx',
    };
    const parsedDoc = await readDocumentAttachment(fakeDoc);
    expect(parsedDoc.textExcerpt).toContain('TypeError: undefined');

    const guideHtml = renderToString(createElement(VisualGuideCard, { steps }));
    expect(guideHtml).toContain('Step-by-Step Visual Guide');
    expect(guideHtml).toContain('Open GitHub Tokens');
    expect(guideHtml).toContain('Next Step →');

    const easyFinishHtml = renderToString(
      createElement(EasyProgressCard, {
        status: mapAgentStepToFriendlyStage(11, 11, true, 'Dukan Bill Book'),
        generatedFilesCount: 5,
        githubPush: {
          owner: 'akashtyagi534-tech',
          repo: 'demo',
          branch: 'main',
          commitSha: '1234567890',
          commitUrl: 'https://github.com/a/b/commit/1',
          actionsUrl: 'https://github.com/a/b/actions',
          apkUrl: 'https://example.com/app.apk',
          fileCount: 5,
        },
        onPreviewApp: () => {},
      })
    );
    expect(easyFinishHtml).toContain('Build complete · files ready');
    expect(easyFinishHtml).toContain('Play / Preview App');
    expect(easyFinishHtml).toContain('Download APK');
    expect(easyFinishHtml).toContain('Share on WhatsApp');
  });

  it('selects Gemini/OpenRouter vision provider automatically and generates studio images', async () => {
    const providersById: Record<string, CatalogProvider> = {
      pollinations: catalogData.providers.find((p) => p.id === 'pollinations')!,
      google: catalogData.providers.find((p) => p.id === 'google')!,
      groq: catalogData.providers.find((p) => p.id === 'groq')!,
    };
    const configs: Record<string, ProviderConfig> = {
      ...DEFAULT_PROVIDER_CONFIGS,
      google: {
        providerId: 'google',
        authMode: 'key',
        keys: [{ id: 'g1', label: 'Gem', key: 'AIzaMock', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'gemini-2.5-flash',
      },
      groq: {
        providerId: 'groq',
        authMode: 'key',
        keys: [{ id: 'q1', label: 'Groq', key: 'gsk_mock', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'llama-3.3-70b-versatile',
      },
    };

    const best = pickBestVisionProvider({
      providersById,
      configs,
      primaryProviderId: 'pollinations',
      primaryModelId: 'openai',
    });
    expect(best.providerId).toBe('google');

    const textOnlyProvider: CatalogProvider = {
      id: 'text-only-api',
      name: 'Text Only API',
      api: 'https://text-only.example.com/v1',
      protocol: 'openai',
      authBadges: ['key'],
      authModes: ['key'],
      env: [],
      doc: '',
      freeTier: true,
      models: [{ id: 'classic-text-8b', name: 'Classic Text 8B', free: true, vision: false }],
    };

    const providersByIdWithVision: Record<string, CatalogProvider> = {
      ...providersById,
      openrouter: catalogData.providers.find((p) => p.id === 'openrouter')!,
      huggingface: catalogData.providers.find((p) => p.id === 'huggingface')!,
      'text-only-api': textOnlyProvider,
    };
    const configsWithVision: Record<string, ProviderConfig> = {
      ...configs,
      openrouter: {
        providerId: 'openrouter',
        authMode: 'key',
        keys: [{ id: 'or1', label: 'OR', key: 'sk-or-mock', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'qwen/qwen3-coder:free',
      },
      huggingface: {
        providerId: 'huggingface',
        authMode: 'key',
        keys: [{ id: 'hf1', label: 'HF', key: 'hf_mock', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'Qwen/Qwen2.5-Coder-32B-Instruct:fastest',
      },
      'text-only-api': {
        providerId: 'text-only-api',
        authMode: 'key',
        keys: [{ id: 't1', label: 'T1', key: 'sk-text-mock', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'classic-text-8b',
      },
    };

    const visionCands = buildAutoFailoverCandidates({
      providersById: providersByIdWithVision,
      configs: configsWithVision,
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'pollinations',
      primaryModelId: 'ovh-reasoning',
      preferVision: true,
    });
    const gemIdx = visionCands.findIndex((c) => c.provider.id === 'google');
    const orIdx = visionCands.findIndex((c) => c.provider.id === 'openrouter');
    const hfIdx = visionCands.findIndex((c) => c.provider.id === 'huggingface');
    const textOnlyIdx = visionCands.findIndex((c) => c.provider.id === 'text-only-api');
    const polIdx = visionCands.findIndex(
      (c) => c.provider.id === 'pollinations' || c.provider.api.includes('text.pollinations.ai')
    );

    expect(gemIdx).toBe(0);
    expect(orIdx).toBe(1);
    expect(hfIdx).toBe(2);
    expect(textOnlyIdx).toBe(-1); // non-vision text-only provider excluded on image prompts
    expect(polIdx).toBe(-1); // Pollinations Classic excluded on image prompts
    expect(visionCands[hfIdx].modelId).toContain('VL');
    const groqCand = visionCands.find((c) => c.provider.id === 'groq');
    if (groqCand) {
      expect(groqCand.modelId).not.toBe('llama-3.3-70b-versatile');
    }

    // When zero vision keys are connected, image prompts give an actionable guide instead of 16k error
    await expect(
      executeWithAutoFailover({
        providersById,
        configs: DEFAULT_PROVIDER_CONFIGS,
        settings: DEFAULT_SETTINGS,
        primaryProviderId: 'pollinations',
        primaryModelId: 'ovh-reasoning',
        messages: [
          {
            id: 'u_img',
            role: 'user',
            content: 'isko ache se bano',
            imageAttachments: [
              {
                id: 'img1',
                name: 'photo.jpg',
                mimeType: 'image/jpeg',
                base64: 'A'.repeat(25_000),
                dataUrl: `data:image/jpeg;base64,${'A'.repeat(25_000)}`,
              },
            ],
            createdAt: 1,
          },
        ],
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onProgress: () => {},
      })
    ).rejects.toThrow(/No Vision API key connected/i);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...new Array(120).fill(1)]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })) as typeof fetch;

    try {
      const pngAsset = await generateAiImageAsset({
        prompt: 'Neon race car sprite',
        preset: 'sprite',
        providersById,
        configs: DEFAULT_PROVIDER_CONFIGS,
      });
      expect(pngAsset.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
      expect(pngAsset.assetPath).toMatch(/^assets\/images\/sprite_neon_race_car_sprite_[a-z0-9]+\.png$/);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Verify deterministic SVG fallback when network fails
    const offlineFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    try {
      const svgAsset = await generateAiImageAsset({
        prompt: 'Shop logo icon',
        preset: 'icon',
        providersById,
        configs: DEFAULT_PROVIDER_CONFIGS,
      });
      expect(svgAsset.dataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
      expect(svgAsset.providerUsed).toBe('Vector Studio Offline Engine');
      expect(buildAssetTargetPath('Shop logo!', 'icon', 'svg')).toMatch(
        /^assets\/images\/icon_shop_logo_[a-z0-9]+\.svg$/
      );
    } finally {
      globalThis.fetch = offlineFetch;
    }
  });

  it('auto-trims Pollinations Classic payloads under 14k chars & detects image-edit intent safely', () => {
    const hugeMessages = Array.from({ length: 12 }, (_, idx) => ({
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `${idx}:${'M'.repeat(4000)}`,
      imageAttachments: [
        {
          id: `i_${idx}`,
          name: 'big.jpg',
          mimeType: 'image/jpeg',
          base64: 'B'.repeat(40_000),
          dataUrl: `data:image/jpeg;base64,${'B'.repeat(40_000)}`,
        },
      ],
    }));

    const trimmed = trimMessagesForPollinationsClassic({
      messages: hugeMessages,
      systemPrompt: 'S'.repeat(5000),
    });
    expect(trimmed.systemPrompt.length).toBeLessThanOrEqual(750);
    expect(trimmed.messages.length).toBeLessThanOrEqual(4);

    const polProvider = catalogData.providers.find((p) => p.id === 'pollinations')!;
    const spec = buildRequestSpec({
      provider: polProvider,
      modelId: 'ovh-reasoning',
      messages: hugeMessages,
      systemPrompt: 'S'.repeat(5000),
      temperature: 0.4,
      maxTokens: 4096,
      stream: false,
    });
    expect(spec.body.length).toBeLessThan(14_000);
    expect(spec.body).not.toContain('data:image/jpeg;base64');

    // "isko ache se bano" on an attached photo must NOT trigger 11-agent App Builder
    expect(isImageEditRequest('isko ache se bano', true)).toBe(true);
    expect(isImageEditRequest('fix this image', true)).toBe(true);
    expect(isImageEditRequest('isko ache se bano', false)).toBe(false);
    expect(looksLikeAppBuildRequest('isko ache se bano')).toBe(false);

    const msgHtml = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'err_vis',
          role: 'assistant',
          content: '',
          error:
            'No Vision API key connected for photo/video analysis. Tap Generate Image to enhance artwork.',
          imageStudioPromptHint: 'isko ache se bano',
          createdAt: 1,
        },
        onOpenImageStudioWithPrompt: () => {},
      })
    );
    expect(msgHtml).toContain('Regenerate with Image Studio');
  });

  it('excludes localhost / 127.0.0.1 / ollama-local on mobile auto-failover and switches cleanly on Gemini 403 Permission denied', async () => {
    clearAllRouteCooldowns();
    const google = catalogData.providers.find((p) => p.id === 'google')!;
    const openrouter = catalogData.providers.find((p) => p.id === 'openrouter')!;
    const huggingface = catalogData.providers.find((p) => p.id === 'huggingface')!;
    const groq = catalogData.providers.find((p) => p.id === 'groq')!;
    const pollinations = catalogData.providers.find((p) => p.id === 'pollinations')!;
    const ollamaLocal = catalogData.providers.find((p) => p.id === 'ollama-local')!;
    const lmstudio = catalogData.providers.find((p) => p.id === 'lmstudio')!;

    const providersById: Record<string, CatalogProvider> = {
      google,
      openrouter,
      huggingface,
      groq,
      pollinations,
      'ollama-local': ollamaLocal,
      lmstudio,
    };

    const configs: Record<string, ProviderConfig> = {
      ...DEFAULT_PROVIDER_CONFIGS,
      google: {
        providerId: 'google',
        authMode: 'key',
        keys: [{ id: 'g1', label: 'Gem1', key: 'AIzaTest403', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'gemini-2.5-flash',
      },
      openrouter: {
        providerId: 'openrouter',
        authMode: 'key',
        keys: [{ id: 'or1', label: 'OR1', key: 'sk-or-test', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'openrouter/free',
      },
      huggingface: {
        providerId: 'huggingface',
        authMode: 'key',
        keys: [{ id: 'hf1', label: 'HF1', key: 'hf_test', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'Qwen/Qwen2.5-Coder-32B-Instruct:fastest',
      },
      groq: {
        providerId: 'groq',
        authMode: 'key',
        keys: [{ id: 'gq1', label: 'Groq1', key: 'gsk_test', enabled: true, requestsCount: 0 }],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'llama-3.3-70b-versatile',
      },
      'ollama-local': {
        providerId: 'ollama-local',
        authMode: 'keyless',
        allowKeyless: true,
        keys: [],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: 'deepseek-r1:8b',
      },
    };

    const mobileSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      freeEndpointPresets: DEFAULT_SETTINGS.freeEndpointPresets.map((p) =>
        p.id === 'local-ollama' ? { ...p, enabled: true } : p
      ),
    };
    const cands = buildAutoFailoverCandidates({
      providersById,
      configs,
      settings: mobileSettings,
      primaryProviderId: 'google',
      primaryModelId: 'gemini-2.5-flash',
      isMobileBuild: true,
    });
    expect(
      cands.some((c) => c.provider.api.includes('127.0.0.1') || c.provider.id.includes('ollama-local'))
    ).toBe(false);
    expect(cands.map((c) => c.provider.id).slice(0, 4)).toEqual([
      'google',
      'openrouter',
      'groq',
      'huggingface',
    ]);

    const explicitCands = buildAutoFailoverCandidates({
      providersById,
      configs,
      settings: mobileSettings,
      primaryProviderId: 'ollama-local',
      primaryModelId: 'deepseek-r1:8b',
      isMobileBuild: true,
    });
    expect(explicitCands[0]?.provider.id).toBe('ollama-local');

    const calledUrls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('text.pollinations.ai/models')) {
        return new Response(JSON.stringify([{ name: 'gpt-oss' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({ error: { message: 'Permission denied on the service' } }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (
        url.includes('openrouter.ai') ||
        url.includes('router.huggingface.co') ||
        url.includes('groq.com')
      ) {
        return new Response(JSON.stringify({ error: { message: 'Temporarily overloaded' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('text.pollinations.ai/openai')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Cloud failover succeeded safely!' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL called: ${url}`);
    }) as typeof fetch;

    try {
      const res = await executeWithAutoFailover({
        providersById,
        configs,
        settings: DEFAULT_SETTINGS,
        primaryProviderId: 'google',
        primaryModelId: 'gemini-2.5-flash',
        messages: [{ id: 'u1', role: 'user', content: 'Build app', createdAt: 1 }],
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onProgress: () => {},
      });
      expect(res.content).toBe('Cloud failover succeeded safely!');
      expect(res.providerId).toContain('pollinations');
      expect(calledUrls.some((u) => u.includes('127.0.0.1') || u.includes('localhost'))).toBe(false);
      const chatCalls = calledUrls.filter((u) => !u.endsWith('/models'));
      expect(chatCalls[0]).toContain('generativelanguage.googleapis.com');
      // 403 par header auth ke baad ?key= fallback ek baar retry hota hai, phir agla provider
      expect(chatCalls[1]).toContain('generativelanguage.googleapis.com');
      expect(chatCalls[1]).toContain('key=');
      expect(chatCalls[2]).toContain('openrouter.ai');
      expect(chatCalls[3]).toContain('groq.com');
      expect(chatCalls[4]).toContain('router.huggingface.co');
      expect(chatCalls[5]).toContain('text.pollinations.ai');

      // Sequential step must immediately skip the unhealthy 403 Gemini route without stalling
      const beforeSecondCount = calledUrls.length;
      const res2 = await executeWithAutoFailover({
        providersById,
        configs,
        settings: DEFAULT_SETTINGS,
        primaryProviderId: 'google',
        primaryModelId: 'gemini-2.5-flash',
        messages: [{ id: 'u2', role: 'user', content: 'Continue step 2', createdAt: 2 }],
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onProgress: () => {},
      });
      expect(res2.content).toBe('Cloud failover succeeded safely!');
      expect(calledUrls.slice(beforeSecondCount).some((u) => u.includes('generativelanguage.googleapis.com'))).toBe(
        false
      );
    } finally {
      globalThis.fetch = originalFetch;
      clearAllRouteCooldowns();
    }
  });
});
