import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ChatMessageView } from '../src/components/ChatMessageView';
import { GoogleGeminiModal } from '../src/components/GoogleGeminiModal';
import { HistoryDrawer } from '../src/components/HistoryDrawer';
import { IdeToolsModal } from '../src/components/IdeToolsModal';
import { ModelPickerModal } from '../src/components/ModelPickerModal';
import { SettingsModal } from '../src/components/SettingsModal';
import { ThemeModal } from '../src/components/ThemeModal';
import {
  buildAutoFailoverCandidates,
  buildDirectChatQaSystemPrompt,
  buildRequestSpec,
  clearAllRouteCooldowns,
  executeWithAutoFailover,
  isDirectChatQaPrompt,
} from '../src/lib/aiClient';
import {
  runElevenAgentPipeline,
  validateGeneratedProjectSyntax,
} from '../src/lib/agentPipeline';
import {
  AGENT_PROFILES,
  composeUnifiedAgentSystemPrompt,
  createDefaultTeamMembers,
} from '../src/lib/aiTeams';
import {
  detectAmbiguousBuildPrompt,
  expandBeginnerIdeaToBuildPrompt,
  looksLikeAppBuildRequest,
  submitClarificationSelection,
} from '../src/lib/mediaAnalyzer';
import {
  connectFreeGeminiForAccount,
  isGeminiReady,
  loadGoogleAccount,
  saveGoogleAccount,
  testGeminiOAuthScope,
} from '../src/lib/googleAuth';
import { detectSelfUpgradeIntent } from '../src/lib/selfUpgrade';
import { ALL_THEME_GALLERY, THEME_GALLERY } from '../src/lib/themes';
import {
  exportFullWorkspaceBackupZipBlob,
  extractBackupJsonFromFile,
} from '../src/lib/devopsTools';
import {
  BUILT_IN_MCP_TOOLS,
  buildMcpActiveSystemContext,
  computeCompanionPetState,
  generateI18nScaffoldFile,
  generateStitchWireframeFiles,
  getDefaultEnabledMcpToolIds,
  parseAndRegisterCustomPlugin,
  toggleMcpToolId,
} from '../src/lib/mcpTools';
import {
  PRIVATE_SPACE_STORAGE_KEY,
  clearPrivateSpaceVault,
  convertPrivateEntryToEnvVar,
  hasPrivateSpaceVault,
  sanitizePromptAgainstPrivateSpace,
  savePrivateSpaceEntries,
  unlockPrivateSpaceEntries,
} from '../src/lib/privateSpace';
import {
  DEFAULT_GITHUB_CONFIG,
  DEFAULT_PROVIDER_CONFIGS,
  DEFAULT_SETTINGS,
  buildWorkspaceBackupPayload,
  createNewWorkspace,
  formatProviderQuotaBadge,
  loadAllProviderUsage,
  loadSettings,
  parseWorkspaceBackupPayload,
  recordProviderQuotaUsage,
  saveSettings,
} from '../src/lib/storage';
import { deployToActiveTarget } from '../src/lib/railwayClient';
import type { CatalogProvider, PrivateSpaceEntry } from '../src/types/ai';

const catalogPath = path.resolve(process.cwd(), 'public/catalog.json');
const catalogData = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
  providers: CatalogProvider[];
};

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const orig = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  return {
    store,
    restore: () => {
      (globalThis as { localStorage?: Storage }).localStorage = orig;
    },
  };
}

describe('AntiGem v2.0.9 Flagship Parity', () => {
  it('isolates Private Space vault cleanly: encrypts with passphrase, blocks wrong passphrase, redacts from AI prompts, and exports explicitly to .env', async () => {
    const mock = installMockLocalStorage();
    try {
      expect(hasPrivateSpaceVault()).toBe(false);
      const secrets: PrivateSpaceEntry[] = [
        {
          id: 'ps_1',
          key: 'STRIPE_LIVE_KEY',
          value: 'sk_live_very_secret_987654',
          category: 'api_key',
          updatedAt: Date.now(),
        },
      ];

      await savePrivateSpaceEntries(secrets, 'pass-1234');
      expect(hasPrivateSpaceVault()).toBe(true);
      const rawStored = mock.store.get(PRIVATE_SPACE_STORAGE_KEY) || '';
      expect(rawStored).not.toContain('sk_live_very_secret_987654');

      await expect(unlockPrivateSpaceEntries('wrong-pass')).rejects.toThrow(/Incorrect/i);

      const unlocked = await unlockPrivateSpaceEntries('pass-1234');
      expect(unlocked).toHaveLength(1);
      expect(unlocked[0].value).toBe('sk_live_very_secret_987654');

      // Security guardrail: scrub Private Space values before sending any AI prompt
      const scrubbed = sanitizePromptAgainstPrivateSpace(
        'Please deploy using sk_live_very_secret_987654 to backend',
        unlocked
      );
      expect(scrubbed).not.toContain('sk_live_very_secret_987654');
      expect(scrubbed).toContain('[PRIVATE_VAULT_REDACTED:STRIPE_LIVE_KEY]');

      // Explicit user-initiated injection into workspace .env SecretEnvVar
      const envVar = convertPrivateEntryToEnvVar(unlocked[0]);
      expect(envVar.key).toBe('STRIPE_LIVE_KEY');
      expect(envVar.value).toBe('sk_live_very_secret_987654');

      clearPrivateSpaceVault();
      expect(hasPrivateSpaceVault()).toBe(false);
    } finally {
      mock.restore();
    }
  });

  it('registers all 14 MCP tool modules, toggles tools cleanly, parses plugins, and generates Stitch/i18n/Companion states', () => {
    expect(BUILT_IN_MCP_TOOLS).toHaveLength(14);
    const ids = new Set(BUILT_IN_MCP_TOOLS.map((t) => t.id));
    expect(ids.size).toBe(14);
    expect(ids.has('browser-automation')).toBe(true);
    expect(ids.has('network-interceptor')).toBe(true);
    expect(ids.has('ai-companion')).toBe(true);
    expect(ids.has('stitch-composer')).toBe(true);
    expect(ids.has('rea-assistant')).toBe(true);
    expect(ids.has('custom-plugin-loader')).toBe(true);

    const mock = installMockLocalStorage();
    try {
      const defaults = getDefaultEnabledMcpToolIds();
      const toggledOff = toggleMcpToolId(defaults, 'browser-automation');
      expect(toggledOff.includes('browser-automation')).toBe(false);
      const toggledOn = toggleMcpToolId(toggledOff, 'jarvis-voice');
      expect(toggledOn.includes('jarvis-voice')).toBe(true);

      const plugin = parseAndRegisterCustomPlugin(
        JSON.stringify({
          name: 'Gradle Guard',
          description: 'Checks ProGuard rules',
          commandHint: 'Audit release APK flags',
        })
      );
      expect(plugin.id).toBe('gradle-guard');
      expect(plugin.enabled).toBe(true);
      expect(() => parseAndRegisterCustomPlugin('{}')).toThrow(/name/i);

      const stitchFlutter = generateStitchWireframeFiles('Home, Wallet, Orders', 'flutter');
      expect(stitchFlutter[0].path).toBe('lib/stitch_wireframe.dart');
      expect(stitchFlutter[0].content).toContain('Wallet');

      const i18n = generateI18nScaffoldFile();
      expect(i18n.path).toBe('assets/i18n/translations.json');
      expect(i18n.content).toContain('hinglish');

      expect(
        computeCompanionPetState({
          isStreaming: true,
          isPipelineRunning: true,
          hasError: false,
          cooldownSeconds: 0,
        }).state
      ).toBe('building');
      expect(
        computeCompanionPetState({
          isStreaming: false,
          isPipelineRunning: false,
          hasError: true,
          cooldownSeconds: 0,
        }).state
      ).toBe('error');

      const ctx = buildMcpActiveSystemContext(toggledOn, [plugin], 2);
      expect(ctx).toContain('Gradle Guard');
      expect(ctx).toContain('2 project notes');
    } finally {
      mock.restore();
    }
  });

  it('supports 5-mode agent switcher, effort levels, AI Teams colleagues & memory notes, quota tracking, and ZIP backups', async () => {
    expect(AGENT_PROFILES).toHaveLength(5);
    const colleagues = createDefaultTeamMembers();
    expect(colleagues.map((c) => c.role)).toEqual([
      'Architect',
      'UI Designer',
      'Debugger',
      'Marketer',
    ]);

    const composed = composeUnifiedAgentSystemPrompt({
      baseSystemPrompt: 'Base prompt',
      agentProfile: 'architect',
      effortLevel: 'thorough',
      thinkingLevel: 'high',
      activeTeammate: colleagues[0],
      mcpContext: 'Active IDE MCP Modules (13/14)',
    });
    expect(composed).toContain('System Architect');
    expect(composed).toContain('Effort Mode (Deep)');
    expect(composed).toContain('Aria (Architect)');
    expect(composed).toContain('Active IDE MCP Modules');

    const mock = installMockLocalStorage();
    try {
      recordProviderQuotaUsage('openrouter', 250);
      recordProviderQuotaUsage('openrouter', 350);
      const usage = loadAllProviderUsage();
      expect(formatProviderQuotaBadge(usage.openrouter)).toBe('5h: 2 · 24h: 2 req');

      const ws = createNewWorkspace({
        name: 'Shop Pro',
        targetStack: 'flutter',
        githubRepo: 'shop-pro',
      });
      const jsonBackup = buildWorkspaceBackupPayload({
        workspaces: [ws],
        snippets: [],
        settings: DEFAULT_SETTINGS,
        includeSecrets: false,
        mcpToolsEnabled: getDefaultEnabledMcpToolIds(),
      });
      const zipBlob = await exportFullWorkspaceBackupZipBlob(jsonBackup, [ws]);
      const zipFile = new File([zipBlob], 'backup.zip', { type: 'application/zip' });
      const extractedJson = await extractBackupJsonFromFile(zipFile);
      const parsed = parseWorkspaceBackupPayload(extractedJson);
      expect(parsed.workspaces[0].name).toBe('Shop Pro');
      expect(parsed.workspaces[0].teamMembers?.length).toBe(4);
    } finally {
      mock.restore();
    }
  });

  it('enforces localhost failover guardrail on desktop/mobile unless explicitly enabled and renders MCP Tools / Teams / Vault UIs', () => {
    const google = catalogData.providers.find((p) => p.id === 'google')!;
    const ollamaLocal = catalogData.providers.find((p) => p.id === 'ollama-local')!;
    const pollinations = catalogData.providers.find((p) => p.id === 'pollinations')!;

    const defaultCands = buildAutoFailoverCandidates({
      providersById: { google, 'ollama-local': ollamaLocal, pollinations },
      configs: {
        ...DEFAULT_PROVIDER_CONFIGS,
        'ollama-local': {
          providerId: 'ollama-local',
          authMode: 'keyless',
          allowKeyless: true,
          keys: [],
          rotationMode: 'failover',
          roundRobinIndex: 0,
          selectedModelId: 'deepseek-r1:8b',
        },
      },
      settings: { ...DEFAULT_SETTINGS, allowLocalhostFailover: false },
      primaryProviderId: 'google',
      primaryModelId: 'gemini-2.5-flash',
      isMobileBuild: false,
    });
    expect(defaultCands.some((c) => c.provider.api.includes('127.0.0.1'))).toBe(false);

    // UI smoke renders for ModelPickerModal, SettingsModal (Private Space), and IdeToolsModal (MCP & AI Teams)
    const hubProviders = ['pollinations', 'openrouter', 'google', 'groq', 'huggingface', 'mistral', 'nvidia']
      .map((id) => catalogData.providers.find((p) => p.id === id))
      .filter((p): p is CatalogProvider => Boolean(p));
    const pickerHtml = renderToString(
      createElement(ModelPickerModal, {
        open: true,
        providers: hubProviders,
        configs: DEFAULT_PROVIDER_CONFIGS,
        usageByProvider: {
          google: { date: '2026-12-17', requests: 7, tokens: 1200, fiveHourRequests: 4 },
        },
        activeProviderId: 'pollinations',
        activeModelId: 'gpt-oss',
        onClose: () => {},
        onSelect: () => {},
        onOpenConnect: () => {},
      })
    );
    expect(pickerHtml).toContain('5h: 4');
    expect(pickerHtml).toContain('24h: 7 req');

    const settingsHtml = renderToString(
      createElement(SettingsModal, {
        open: true,
        settings: DEFAULT_SETTINGS,
        githubConfig: DEFAULT_GITHUB_CONFIG,
        onClose: () => {},
        onSave: () => {},
        onSaveGitHub: () => {},
        onOpenThemeStudio: () => {},
        onClearAllThreads: () => {},
      })
    );
    expect(settingsHtml).toContain('Private Space (Encrypted Vault)');
    expect(settingsHtml).toContain('Allow Localhost / Ollama Failover');

    const ws = createNewWorkspace({ name: 'Parity WS' });
    const ideHtml = renderToString(
      createElement(IdeToolsModal, {
        open: true,
        initialTab: 'mcp-tools',
        appName: 'Parity WS',
        files: {},
        checkpoints: [],
        envVars: [],
        buildPrefs: DEFAULT_SETTINGS.buildPrefs,
        logs: [],
        queuedJobs: [],
        settings: DEFAULT_SETTINGS,
        githubConfig: DEFAULT_GITHUB_CONFIG,
        workspaces: [ws],
        snippets: [],
        teamMembers: ws.teamMembers,
        onClose: () => {},
        onAddFiles: () => {},
        onSaveCheckpoint: () => {},
        onRestoreCheckpoint: () => {},
        onUpdateEnvVars: () => {},
        onUpdateBuildPrefs: () => {},
        onSendErrorToFix: () => {},
        onClearLogs: () => {},
        onResumeJobQueue: () => {},
        onRailwayLiveUrl: () => {},
        onAppendLog: () => {},
        onImportBackup: () => {},
        onOpenSettings: () => {},
      })
    );
    expect(ideHtml).toContain('14 Built-In MCP Tool Modules');
    expect(ideHtml).toContain('Network Interceptor');
    expect(ideHtml).toContain('Plugin Developer');

    const themeHtml = renderToString(
      createElement(ThemeModal, {
        open: true,
        activeTheme: 'obsidian-pro',
        wallpaperMode: 'theme',
        themeWallpaperId: 'twilight-peaks',
        onClose: () => {},
        onSelectTheme: () => {},
        onUpdateCustomTheme: () => {},
      })
    );
    expect(themeHtml).toContain("Theme&#x27;s");
    expect(themeHtml).toContain('My picture');
    expect(themeHtml).toContain('Twilight Peaks');
    expect(themeHtml).toContain('Winter Night');

    const drawerHtml = renderToString(
      createElement(HistoryDrawer, {
        open: true,
        workspaces: [ws],
        activeWorkspaceId: ws.id,
        threads: [
          {
            id: 't_proj',
            title: '11-Agent: Shop App',
            createdAt: 1,
            updatedAt: 1,
            messages: [],
          },
          {
            id: 't_gen',
            title: 'Quick CSS question',
            createdAt: 2,
            updatedAt: 2,
            messages: [],
          },
        ],
        activeThreadId: 't_proj',
        connectedCount: 2,
        totalProviders: 344,
        themePreset: 'obsidian-pro',
        liveFilesCount: 0,
        onClose: () => {},
        onSwitchWorkspace: () => {},
        onCreateWorkspace: () => {},
        onNewChat: () => {},
        onSelectThread: () => {},
        onDeleteThread: () => {},
        onOpenConnect: () => {},
        onOpenSettings: () => {},
        onOpenThemeStudio: () => {},
        onOpenLiveFiles: () => {},
        onOpenWorkbench: () => {},
        onStartAgentBuild: () => {},
        onStartCloneApp: () => {},
        onOpenAccounts: () => {},
      })
    );
    expect(drawerHtml).toContain('projects (1)');
    expect(drawerHtml).toContain('General (1)');
  });

  it('prevents theme regex from hijacking app-build prompts and detects ambiguous vs specific builds cleanly', () => {
    expect(detectSelfUpgradeIntent('ek calculator app banao', false)).toEqual({
      isSelfUpgrade: false,
      kind: 'code',
    });
    expect(detectSelfUpgradeIntent('neon racing game banao', false)).toEqual({
      isSelfUpgrade: false,
      kind: 'code',
    });
    expect(detectSelfUpgradeIntent('mini game bamo', false)).toEqual({
      isSelfUpgrade: false,
      kind: 'code',
    });
    expect(detectSelfUpgradeIntent('red neon theam add karo', false)).toEqual({
      isSelfUpgrade: true,
      kind: 'theme',
    });

    expect(looksLikeAppBuildRequest('ek calculator app banao')).toBe(true);
    expect(looksLikeAppBuildRequest('mini game bamo')).toBe(true);

    const card = detectAmbiguousBuildPrompt('mini game bamo');
    expect(card).not.toBeNull();
    expect(card?.options).toHaveLength(3);
    expect(detectAmbiguousBuildPrompt('ek calculator app banao')).toBeNull();
  });

  it('excludes localhost 127.0.0.1 Ollama on mobile and fails over immediately on HTTP 403 Permission denied', async () => {
    const providersById = Object.fromEntries(catalogData.providers.map((p) => [p.id, p]));
    const origFetch = globalThis.fetch;
    const calledUrls: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calledUrls.push(url);
      if (url.includes('generativelanguage.googleapis.com') || url.includes('gemini')) {
        return new Response(JSON.stringify({ error: { message: 'Permission denied on the service' } }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Recovered cloud response' } }],
          usage: { prompt_tokens: 12, completion_tokens: 6 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const configsForTest = {
        gemini: {
          providerId: 'gemini',
          authMode: 'key' as const,
          keys: [
            {
              id: 'k1',
              label: 'k1',
              key: 'AIzaTestKey123456',
              enabled: true,
              requestsCount: 0,
            },
          ],
          rotationMode: 'failover' as const,
          roundRobinIndex: 0,
        },
        openrouter: {
          providerId: 'openrouter',
          authMode: 'key' as const,
          keys: [
            {
              id: 'k2',
              label: 'k2',
              key: 'sk-or-test-123',
              enabled: true,
              requestsCount: 0,
            },
          ],
          rotationMode: 'failover' as const,
          roundRobinIndex: 0,
        },
      };

      const settingsForTest = {
        ...DEFAULT_SETTINGS,
        allowLocalhostFailover: false,
        freeEndpointPresets: [
          ...DEFAULT_SETTINGS.freeEndpointPresets,
          {
            id: 'local-ollama-test',
            name: 'Local Ollama',
            baseUrl: 'http://127.0.0.1:11434/v1',
            modelId: 'deepseek-r1:8b',
            apiKey: '',
            enabled: true,
          },
        ],
      };

      const cands = buildAutoFailoverCandidates({
        providersById,
        configs: configsForTest,
        settings: settingsForTest,
        primaryProviderId: 'gemini',
        primaryModelId: 'gemini-2.5-flash',
        isMobileBuild: true,
      });
      expect(cands.some((c) => c.provider.api.includes('127.0.0.1'))).toBe(false);

      const res = await executeWithAutoFailover({
        providersById,
        configs: configsForTest,
        settings: settingsForTest,
        primaryProviderId: 'gemini',
        primaryModelId: 'gemini-2.5-flash',
        messages: [{ id: 'm1', role: 'user', content: 'Say hi', createdAt: 1 }],
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onProgress: () => {},
      });

      expect(res.content).toContain('Recovered cloud response');
      expect(res.providerId).not.toBe('gemini');
      expect(calledUrls.some((u) => u.includes('127.0.0.1') || u.includes('localhost'))).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('validates generated code syntax/placeholders cleanly and runs automatic syntax self-fix inside 11-agent pipeline', async () => {
    const brokenCheck = validateGeneratedProjectSyntax({
      'lib/main.dart': {
        path: 'lib/main.dart',
        content: 'void main() {\n  // TODO: implement app\n}\n',
        updatedAt: 1,
        agentName: 'Core',
      },
      'www/index.html': {
        path: 'www/index.html',
        content: '<html><body><script>function broken( { return 1; }</script>',
        updatedAt: 1,
        agentName: 'Core',
      },
    });
    expect(brokenCheck.ok).toBe(false);
    expect(brokenCheck.targetPaths).toContain('lib/main.dart');
    expect(brokenCheck.targetPaths).toContain('www/index.html');

    const cleanCheck = validateGeneratedProjectSyntax({
      'www/index.html': {
        path: 'www/index.html',
        content:
          '<!doctype html><html><body><h1>Calc</h1><script>function add(a, b) { return a + b; }</script></body></html>',
        updatedAt: 2,
        agentName: 'Core',
      },
    });
    expect(cleanCheck.ok).toBe(true);

    const providersById = Object.fromEntries(catalogData.providers.map((p) => [p.id, p]));
    const origFetch = globalThis.fetch;
    let callCount = 0;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      callCount += 1;
      const bodyStr = String(init?.body || '');
      let reply = 'Agent step completed cleanly.';

      if (bodyStr.includes('Agent #4:') || bodyStr.includes('"id":4') || callCount === 4) {
        reply = [
          '<<<FILE path="www/index.html">>>',
          '<!doctype html><html><body><h1>Calc</h1><script>function broken( {</script>',
          '<<<END_FILE>>>',
        ].join('\n');
      } else if (bodyStr.includes('Fix every syntax error')) {
        reply = [
          '<<<FILE path="www/index.html">>>',
          '<!doctype html><html><body><h1>Calc Ready</h1><script>function add(a, b) { return a + b; }</script></body></html>',
          '<<<END_FILE>>>',
        ].join('\n');
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: reply } }],
          usage: { prompt_tokens: 20, completion_tokens: 15 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const produced: Record<string, string> = {};
      const res = await runElevenAgentPipeline({
        userPrompt: 'ek calculator app banao',
        mode: 'agent-pipeline',
        targetStack: 'html5',
        existingFiles: {},
        providersById,
        configs: {
          openrouter: {
            providerId: 'openrouter',
            authMode: 'key',
            keys: [
              {
                id: 'k2',
                label: 'k2',
                key: 'sk-or-test-123',
                enabled: true,
                requestsCount: 0,
              },
            ],
            rotationMode: 'failover',
            roundRobinIndex: 0,
          },
        },
        settings: { ...DEFAULT_SETTINGS, appLanguage: 'hinglish' },
        primaryProviderId: 'openrouter',
        primaryModelId: 'meta-llama/llama-3.3-70b-instruct:free',
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onEngineStatus: () => {},
        onStepsUpdate: () => {},
        onFilesProduced: (files) => {
          for (const f of files) produced[f.path] = f.content;
        },
        onCooldownTick: () => {},
      });

      expect(res.steps).toHaveLength(11);
      expect(produced['www/index.html']).toContain('Calc Ready');
      expect(produced['www/index.html']).not.toContain('function broken(');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('renders interactive Clarification Card, Finish Card actions, 10 extended themes, and App Language settings cleanly', () => {
    expect(THEME_GALLERY).toHaveLength(18);
    expect(ALL_THEME_GALLERY).toHaveLength(28);
    for (const expectedName of [
      'Porcelain',
      'Lavender',
      'Mountain Mist',
      'Neon City',
      'Aurora',
      'Nord',
      'Dracula',
      'Velvet',
      'Deep Ocean',
      'Ember',
    ]) {
      expect(ALL_THEME_GALLERY.some((t) => t.name === expectedName)).toBe(true);
    }

    const themeHtml = renderToString(
      createElement(ThemeModal, {
        open: true,
        activeTheme: 'porcelain',
        wallpaperMode: 'none',
        onClose: () => {},
        onSelectTheme: () => {},
        onUpdateCustomTheme: () => {},
      })
    );
    expect(themeHtml).toContain('Porcelain');
    expect(themeHtml).toContain('Neon City');
    expect(themeHtml).toContain('Deep Ocean');

    const settingsHtml = renderToString(
      createElement(SettingsModal, {
        open: true,
        settings: { ...DEFAULT_SETTINGS, appLanguage: 'hi', translateRepliesWithAi: true },
        githubConfig: DEFAULT_GITHUB_CONFIG,
        onClose: () => {},
        onSave: () => {},
        onSaveGitHub: () => {},
        onOpenThemeStudio: () => {},
        onClearAllThreads: () => {},
      })
    );
    expect(settingsHtml).toContain('App language');
    expect(settingsHtml).toContain('Translate with AI');
    expect(settingsHtml).toContain('Hinglish');
    expect(settingsHtml).toContain('Hindi (हिंदी)');

    const hiPrompt = composeUnifiedAgentSystemPrompt({
      baseSystemPrompt: 'Base prompt.',
      appLanguage: 'hi',
      translateRepliesWithAi: true,
    });
    expect(hiPrompt).toContain('Hindi');

    const card = detectAmbiguousBuildPrompt('mini game bamo')!;
    const msgPendingHtml = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'm_q1',
          role: 'assistant',
          content: 'Choose one:',
          createdAt: 1,
          clarificationCard: card,
          easyProgress: {
            appTitle: 'Mini Game',
            currentStage: 4,
            label: 'Ready',
            done: true,
          },
          generatedFilesCount: 3,
        },
        onOpenPreviewApp: () => {},
        onExportZip: () => {},
        onUndoCheckpoint: () => {},
      })
    );
    expect(msgPendingHtml).toContain('Space Shooter');
    expect(msgPendingHtml).toContain('Neon Runner');
    expect(msgPendingHtml).toContain('Play / Preview App');
    expect(msgPendingHtml).toContain('Download / Export');
    expect(msgPendingHtml).toContain('Checkpoint Undo');

    const msgSubmittedHtml = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'm_q2',
          role: 'assistant',
          content: 'Building now:',
          createdAt: 2,
          clarificationCard: {
            ...card,
            selectedOptionId: card.options[0].id,
            selectedLabel: card.options[0].title,
          },
          agentSteps: [
            {
              id: 1,
              name: 'Product Planner',
              role: 'Specs',
              status: 'done',
              summary: 'Ready',
              filesProduced: ['www/index.html'],
            },
          ],
        },
        onOpenPreviewApp: () => {},
        onExportZip: () => {},
        onUndoCheckpoint: () => {},
      })
    );
    expect(msgSubmittedHtml).toContain('Preferences Submitted');
    expect(msgSubmittedHtml).toContain('Play / Preview App');
    expect(msgSubmittedHtml).toContain('Download / Export');
    expect(msgSubmittedHtml).toContain('Checkpoint Undo');
  });

  it('handles normal Chat Q&A directly, follows strict cloud failover order (Gemini -> Groq -> DeepSeek -> OpenRouter -> HF -> Pollinations), avoids Gemma 400 systemInstruction, and surfaces Open API Keys on total failure', async () => {
    expect(isDirectChatQaPrompt('kal mausam kaisa rahega?', 'chat', false)).toBe(true);
    expect(isDirectChatQaPrompt('Explain closures in Hinglish', 'chat', false)).toBe(true);
    expect(isDirectChatQaPrompt('ek calculator app banao', 'agent-pipeline', false)).toBe(false);

    const qaPrompt = buildDirectChatQaSystemPrompt('hinglish', true);
    expect(qaPrompt).toContain('Hinglish');
    expect(qaPrompt).not.toContain('<<<FILE');

    const providersById = Object.fromEntries(catalogData.providers.map((p) => [p.id, p]));
    const googleProvider = providersById.google;
    const gemmaSpec = buildRequestSpec({
      provider: googleProvider,
      modelId: 'gemma-4-26b-a4b-it',
      messages: [{ role: 'user', content: 'Namaste' }],
      systemPrompt: 'Answer politely.',
      temperature: 0.4,
      maxTokens: 1024,
      authToken: 'AIzaTestKey',
      stream: true,
    });
    expect(JSON.parse(gemmaSpec.body).systemInstruction).toBeUndefined();
    expect(JSON.stringify(JSON.parse(gemmaSpec.body).contents)).toContain('Answer politely.');

    const geminiSpec = buildRequestSpec({
      provider: googleProvider,
      modelId: 'gemini-2.5-flash',
      messages: [{ role: 'user', content: 'Namaste' }],
      systemPrompt: 'Answer politely.',
      temperature: 0.4,
      maxTokens: 1024,
      authToken: 'AIzaTestKey',
      stream: true,
    });
    expect(JSON.parse(geminiSpec.body).systemInstruction).toBeDefined();

    const makeCfg = (providerId: string, key: string) => ({
      providerId,
      authMode: 'key' as const,
      keys: [{ id: `k_${providerId}`, label: 'Primary', key, enabled: true, requestsCount: 0 }],
      rotationMode: 'failover' as const,
      roundRobinIndex: 0,
    });

    const configsAll = {
      google: makeCfg('google', 'AIzaTest'),
      deepseek: makeCfg('deepseek', 'sk-deepseek-test'),
      openrouter: makeCfg('openrouter', 'sk-or-test'),
      groq: makeCfg('groq', 'gsk_test'),
      huggingface: makeCfg('huggingface', 'hf_test'),
      'ollama-local': {
        providerId: 'ollama-local',
        customBaseUrl: 'http://127.0.0.1:11434/v1',
        authMode: 'keyless' as const,
        allowKeyless: true,
        keys: [],
        rotationMode: 'failover' as const,
        roundRobinIndex: 0,
      },
    };

    const strictOrder = buildAutoFailoverCandidates({
      providersById: {
        ...providersById,
        'ollama-local': {
          id: 'ollama-local',
          name: 'Local Ollama',
          api: 'http://127.0.0.1:11434/v1',
          protocol: 'openai',
          authBadges: ['keyless'],
          authModes: ['keyless'],
          env: [],
          doc: '',
          freeTier: true,
          models: [{ id: 'deepseek-r1:8b', name: 'DeepSeek Local', free: true }],
        },
      },
      configs: configsAll,
      settings: { ...DEFAULT_SETTINGS, allowLocalhostFailover: false },
      primaryProviderId: 'google',
      primaryModelId: 'gemini-2.5-flash',
      isMobileBuild: true,
    });
    expect(strictOrder.map((c) => c.provider.id).slice(0, 5)).toEqual([
      'google',
      'groq',
      'deepseek',
      'openrouter',
      'huggingface',
    ]);
    expect(strictOrder.some((c) => c.provider.api.includes('127.0.0.1'))).toBe(false);

    clearAllRouteCooldowns();
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({ error: { message: 'Permission denied on the service' } }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.deepseek.com')) {
        return new Response(JSON.stringify({ error: { message: 'Unauthorized key' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('openrouter.ai') || url.includes('groq.com') || url.includes('router.huggingface.co')) {
        return new Response(JSON.stringify({ error: { message: 'Server overloaded' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: { message: 'Too many requests' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '15' },
      });
    }) as typeof fetch;

    try {
      await expect(
        executeWithAutoFailover({
          providersById,
          configs: configsAll,
          settings: DEFAULT_SETTINGS,
          primaryProviderId: 'google',
          primaryModelId: 'gemini-2.5-flash',
          messages: [{ id: 'q1', role: 'user', content: 'Hi', createdAt: 1 }],
          directChatQa: true,
          signal: new AbortController().signal,
          onUpdateConfig: () => {},
          onProgress: () => {},
        })
      ).rejects.toThrow(/Invalid\/Restricted Key \(403\)/);
    } finally {
      globalThis.fetch = origFetch;
      clearAllRouteCooldowns();
    }

    const errCardHtml = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'm_err',
          role: 'assistant',
          content: '',
          createdAt: 1,
          error: 'Gemini: Invalid/Restricted Key (403) · Pollinations: Busy (429)',
        },
        onOpenApiKeys: () => {},
        onRetry: () => {},
      })
    );
    expect(errCardHtml).toContain('Open API Keys');
    expect(errCardHtml).toContain('Invalid/Restricted Key (403)');
  });

  it('persists multi-platform deploy tokens independently and renders Unified AI API Keys & Deploy Target in SettingsModal', async () => {
    const mock = installMockLocalStorage();
    const origFetch = globalThis.fetch;
    try {
      const updatedSettings = {
        ...DEFAULT_SETTINGS,
        railway: { ...DEFAULT_SETTINGS.railway, token: 'rw_secret_tok', projectId: 'rw_proj_1' },
        deployTargets: {
          ...DEFAULT_SETTINGS.deployTargets!,
          activeTarget: 'vercel' as const,
          renderApiKey: 'rnd_key_123',
          renderServiceId: 'srv_abc',
          vercelToken: 'vcl_tok_999',
          vercelProjectId: 'clone-x-web',
          netlifyToken: 'ntl_tok_555',
          netlifySiteId: 'site_xyz',
          customHookUrl: 'https://hooks.example.com/deploy',
        },
      };
      saveSettings(updatedSettings);
      // Switch active target to render and verify vercel & netlify tokens remain saved independently
      saveSettings({
        ...updatedSettings,
        deployTargets: {
          ...updatedSettings.deployTargets,
          activeTarget: 'render',
        },
      });
      const reloaded = loadSettings();
      expect(reloaded.deployTargets?.activeTarget).toBe('render');
      expect(reloaded.deployTargets?.vercelToken).toBe('vcl_tok_999');
      expect(reloaded.deployTargets?.netlifyToken).toBe('ntl_tok_555');
      expect(reloaded.deployTargets?.renderApiKey).toBe('rnd_key_123');
      expect(reloaded.railway.token).toBe('rw_secret_tok');

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('api.vercel.com')) {
          return new Response(JSON.stringify({ id: 'dep_vcl', url: 'clone-x-web.vercel.app' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ html_url: 'https://demo.github.io/app/' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const vclRes = await deployToActiveTarget({
        settings: updatedSettings,
        githubConfig: DEFAULT_GITHUB_CONFIG,
        files: {
          'www/index.html': {
            path: 'www/index.html',
            content: '<html><body>OK</body></html>',
            updatedAt: 1,
            agentName: 'Core',
          },
        },
      });
      expect(vclRes.liveUrl).toBe('https://clone-x-web.vercel.app');

      const modalHtml = renderToString(
        createElement(SettingsModal, {
          open: true,
          settings: updatedSettings,
          githubConfig: DEFAULT_GITHUB_CONFIG,
          configs: {
            google: {
              providerId: 'google',
              authMode: 'key',
              keys: [{ id: 'k1', label: 'Primary', key: 'AIzaTestSaved123', enabled: true, requestsCount: 0 }],
              rotationMode: 'failover',
              roundRobinIndex: 0,
            },
          },
          activeProviderId: 'google',
          activeModelId: 'gemini-2.5-flash',
          onUpdateProviderKey: () => {},
          onSelectActiveProvider: () => {},
          onClose: () => {},
          onSave: () => {},
          onSaveGitHub: () => {},
          onOpenThemeStudio: () => {},
          onClearAllThreads: () => {},
        })
      );
      expect(modalHtml).toContain('Deploy Target');
      expect(modalHtml).toContain('GitHub Pages');
      expect(modalHtml).toContain('Render');
      expect(modalHtml).toContain('Vercel');
      expect(modalHtml).toContain('Netlify');
      expect(modalHtml).toContain('AI API Keys &amp; Active Model');
      expect(modalHtml).toContain('Google Gemini');
      expect(modalHtml).toContain('DeepSeek');
      expect(modalHtml).toContain('OpenRouter');
      expect(modalHtml).toContain('Groq');
      expect(modalHtml).toContain('Hugging Face Router');
      expect(modalHtml).toContain('Saved ✓');
      expect(modalHtml).toContain('Active');
    } finally {
      globalThis.fetch = origFetch;
      mock.restore();
    }
  });

  it('includes Clone X Pro brand logo/mipmap/splash assets and renders Gmail Header/Drawer Sign-In & 1-Tap Free Gemini Connect', async () => {
    for (const rel of [
      'scripts/brand-logo.png',
      'public/favicon.png',
      'public/logo.png',
      'public/icon-192.png',
      'public/icon-512.png',
      'public/manifest.webmanifest',
      'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
      'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png',
      'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png',
      'android/app/src/main/res/drawable-port-xxxhdpi/splash.png',
      'android/app/src/main/java/com/clonex/pro/GoogleAuthPlugin.java',
    ]) {
      const abs = path.resolve(process.cwd(), rel);
      expect(fs.existsSync(abs)).toBe(true);
      expect(fs.statSync(abs).size).toBeGreaterThan(200);
    }

    const mock = installMockLocalStorage();
    const origFetch = globalThis.fetch;
    try {
      const acct = {
        email: 'akash.dev@gmail.com',
        name: 'Akash Dev',
        accessToken: 'ya29.test_oauth_tok',
        expiresAt: Date.now() + 3600_000,
        signedInAt: Date.now(),
        authMethod: 'oauth2' as const,
      };
      saveGoogleAccount(acct);
      expect(loadGoogleAccount()?.email).toBe('akash.dev@gmail.com');
      expect(isGeminiReady(undefined, acct)).toBe(false);

      // OAuth scope enabled -> activates cleanly
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;

      expect(await testGeminiOAuthScope('ya29.test_oauth_tok')).toBe(true);
      let activatedOAuth = false;
      const oauthConnectRes = await connectFreeGeminiForAccount({
        account: acct,
        googleConfig: undefined,
        onActivateOAuthToken: () => {
          activatedOAuth = true;
        },
        onActivateExistingKey: () => {},
      });
      expect(oauthConnectRes.connected).toBe(true);
      expect(oauthConnectRes.method).toBe('oauth');
      expect(activatedOAuth).toBe(true);

      // OAuth scope unavailable -> cleanly prompts 1-tap AI Studio key flow (never scraps keys)
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }), {
          status: 403,
        })) as typeof fetch;
      const fallbackRes = await connectFreeGeminiForAccount({
        account: acct,
        googleConfig: undefined,
        onActivateOAuthToken: () => {},
        onActivateExistingKey: () => {},
      });
      expect(fallbackRes.connected).toBe(false);
      expect(fallbackRes.needsApiKeyPrompt).toBe(true);

      const modalHtml = renderToString(
        createElement(GoogleGeminiModal, {
          open: true,
          initialView: 'gemini',
          googleAccount: acct,
          geminiReady: false,
          oauthClientId: '',
          onUpdateOAuthClientId: () => {},
          onSignInGoogle: () => {},
          onSignOutGoogle: () => {},
          onConnectFreeGemini: () => {},
          onSaveGeminiKey: () => {},
          onUseGeminiPrimary: () => {},
          onClose: () => {},
        })
      );
      expect(modalHtml).toContain('akash.dev@gmail.com');
      expect(modalHtml).toContain('Get Free Gemini Key (1-Tap)');
      expect(modalHtml).toContain('https://aistudio.google.com/apikey');
      expect(modalHtml).toContain('Paste &amp; Save');

      const ws = createNewWorkspace({ name: 'Gmail WS' });
      const drawerHtml = renderToString(
        createElement(HistoryDrawer, {
          open: true,
          workspaces: [ws],
          activeWorkspaceId: ws.id,
          threads: [],
          activeThreadId: null,
          connectedCount: 2,
          totalProviders: 344,
          themePreset: 'obsidian-pro',
          liveFilesCount: 0,
          googleAccount: acct,
          geminiReady: true,
          onOpenGoogleAuth: () => {},
          onConnectFreeGemini: () => {},
          onSignOutGoogle: () => {},
          onClose: () => {},
          onSwitchWorkspace: () => {},
          onCreateWorkspace: () => {},
          onNewChat: () => {},
          onSelectThread: () => {},
          onDeleteThread: () => {},
          onOpenConnect: () => {},
          onOpenSettings: () => {},
          onOpenThemeStudio: () => {},
          onOpenLiveFiles: () => {},
          onOpenWorkbench: () => {},
          onStartAgentBuild: () => {},
          onStartCloneApp: () => {},
          onOpenAccounts: () => {},
        })
      );
      expect(drawerHtml).toContain('akash.dev@gmail.com');
      expect(drawerHtml).toContain('Gemini Ready ✓');
      expect(drawerHtml).toContain('Sign Out Google account');
    } finally {
      globalThis.fetch = origFetch;
      mock.restore();
    }
  });

  it('replaces clarification prompt text cleanly on Space Shooter selection, enables auto-retry by default, and hides stale 22% bar during cooldown', () => {
    expect(DEFAULT_SETTINGS.autoRetryAfterCooldown).toBe(true);

    const mock = installMockLocalStorage();
    try {
      // Simulate upgrading an earlier install that had stored autoRetryAfterCooldown: false
      mock.store.set(
        'clonex_pro_settings_v1',
        JSON.stringify({ autoRetryAfterCooldown: false })
      );
      expect(loadSettings().autoRetryAfterCooldown).toBe(true);
    } finally {
      mock.restore();
    }

    const card = detectAmbiguousBuildPrompt('Koi Mili game Banakar batao')!;
    expect(card).not.toBeNull();
    const spaceOpt = card.options.find((o) => o.title === 'Space Shooter')!;
    expect(spaceOpt).toBeDefined();

    const initialThreads = [
      {
        id: 't_game',
        title: 'Koi Mili game Banakar batao',
        createdAt: 1,
        updatedAt: 1,
        messages: [
          {
            id: 'm_u1',
            role: 'user' as const,
            content: 'Koi Mili game Banakar batao',
            createdAt: 1,
          },
          {
            id: 'm_a1',
            role: 'assistant' as const,
            content: 'Bas ek option choose karein — select karte hi 11-Agent Builder turant app banana shuru kar dega!',
            createdAt: 2,
            clarificationCard: card,
          },
        ],
      },
    ];

    const submitted = submitClarificationSelection(initialThreads, 'm_a1', spaceOpt);
    expect(submitted.buildPrompt).toContain('Space Shooter');
    const updatedMsg = submitted.nextThreads[0].messages[1];
    expect(updatedMsg.content).toBe('Building Space Shooter...');
    expect(updatedMsg.content).not.toContain('Bas ek option choose karein');
    expect(updatedMsg.clarificationCard?.selectedLabel).toBe('Space Shooter');

    // Duplicate selection click must not re-fire
    const duplicateClick = submitClarificationSelection(submitted.nextThreads, 'm_a1', spaceOpt);
    expect(duplicateClick.buildPrompt).toBeNull();

    const expanded = expandBeginnerIdeaToBuildPrompt(submitted.buildPrompt!, 'flutter');
    expect(expanded.appTitle).toBe('Space Shooter');

    const submittedHtml = renderToString(
      createElement(ChatMessageView, {
        message: updatedMsg,
      })
    );
    expect(submittedHtml).toContain('Preferences Submitted');
    expect(submittedHtml).toContain('Building Space Shooter...');
    expect(submittedHtml).not.toContain('Bas ek option choose karein');

    // During RateLimitCooldownError recovery, stale 22% bar must not remain stuck alongside cooldown countdown
    const cooldownHtml = renderToString(
      createElement(ChatMessageView, {
        message: {
          ...updatedMsg,
          content: '',
          easyProgress: { currentStage: 1, label: 'Idea samajh rahe hain...', done: false, appTitle: 'Space Shooter' },
          cooldownInfo: { seconds: 41, providerName: 'Pollinations Free (Keyless)' },
        },
        activeCooldownSeconds: 41,
        autoRetryAfterCooldown: true,
        onToggleAutoRetry: () => {},
      })
    );
    expect(cooldownHtml).toContain('41s');
    expect(cooldownHtml).not.toContain('Idea samajh rahe hain');
  });
});
