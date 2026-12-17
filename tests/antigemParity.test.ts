import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { HistoryDrawer } from '../src/components/HistoryDrawer';
import { IdeToolsModal } from '../src/components/IdeToolsModal';
import { ModelPickerModal } from '../src/components/ModelPickerModal';
import { SettingsModal } from '../src/components/SettingsModal';
import { ThemeModal } from '../src/components/ThemeModal';
import { buildAutoFailoverCandidates } from '../src/lib/aiClient';
import {
  AGENT_PROFILES,
  composeUnifiedAgentSystemPrompt,
  createDefaultTeamMembers,
} from '../src/lib/aiTeams';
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
  parseWorkspaceBackupPayload,
  recordProviderQuotaUsage,
} from '../src/lib/storage';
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
});
