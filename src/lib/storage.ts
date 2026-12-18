import { createDefaultTeamMembers } from './aiTeams';
import { DEFAULT_CUSTOM_THEME, normalizeThemeId } from './themes';
import type {
  AppSettings,
  BuildPreferences,
  ChatThread,
  CustomProviderDefinition,
  CustomToolPlugin,
  DeployTargetsConfig,
  FlutterProjectConfig,
  GeneratedFile,
  GitHubConfig,
  KeystoreConfig,
  McpToolId,
  PromptSnippet,
  ProviderConfig,
  ProviderDailyUsage,
  RailwayConfig,
  WorkspaceProject,
} from '../types/ai';

const KEYS = {
  PROVIDERS: 'clonex_pro_providers_v1',
  CUSTOM_PROVIDERS: 'clonex_pro_custom_providers_v1',
  SETTINGS: 'clonex_pro_settings_v1',
  THREADS: 'clonex_pro_threads_v1',
  ACTIVE: 'clonex_pro_active_v1',
  LIVE_FILES: 'clonex_pro_live_files_v1',
  GITHUB: 'clonex_pro_github_v1',
  WORKSPACES: 'clonex_pro_workspaces_v1',
  ACTIVE_WORKSPACE: 'clonex_pro_active_ws_v1',
  SNIPPETS: 'clonex_pro_snippets_v1',
  QUOTA_USAGE: 'clonex_pro_quota_v1',
  GOOGLE_ACCOUNT: 'clonex_pro_google_account_v1',
} as const;

export const SYSTEM_PROMPT_PRESETS: Array<{ id: string; label: string; prompt: string }> = [
  {
    id: 'coding',
    label: 'Coding Assistant',
    prompt:
      'You are Clone X Pro, a senior full-stack and mobile software engineer. Give clear, concise, production-ready answers with complete runnable code blocks and sharp debugging insight.',
  },
  {
    id: 'android',
    label: 'Android Architect',
    prompt:
      'You are an Android & Capacitor/Kotlin systems architect. Focus on clean mobile UX, coroutine/async safety, Gradle compatibility, and minimal battery/network overhead.',
  },
  {
    id: 'terse',
    label: 'Ultra Concise',
    prompt: 'Answer directly with minimal filler. Prefer bullet points and clean code snippets.',
  },
];

export const DEFAULT_POLLINATIONS_MODEL = 'openai';

export const DEFAULT_PROVIDER_CONFIGS: Record<string, ProviderConfig> = {
  pollinations: {
    providerId: 'pollinations',
    authMode: 'keyless',
    allowKeyless: true,
    keys: [],
    rotationMode: 'failover',
    roundRobinIndex: 0,
    selectedModelId: DEFAULT_POLLINATIONS_MODEL,
  },
};

export const UNIFIED_CLOUD_PROVIDER_IDS = [
  'google',
  'deepseek',
  'openrouter',
  'groq',
  'huggingface',
] as const;

export const RECOMMENDED_DEFAULT_MODELS: Record<string, string> = {
  google: 'gemini-2.5-flash',
  deepseek: 'deepseek-chat',
  openrouter: 'openrouter/free',
  groq: 'llama-3.3-70b-versatile',
  huggingface: 'Qwen/Qwen2.5-72B-Instruct:fastest',
  pollinations: DEFAULT_POLLINATIONS_MODEL,
};

export const DEFAULT_RAILWAY_CONFIG: RailwayConfig = {
  token: '',
  projectId: '',
  environmentId: '',
  serviceId: '',
  liveUrl: '',
  workerOffloadUrl: '',
  offloadBuildsToRailway: false,
};

export const DEFAULT_DEPLOY_TARGETS_CONFIG: DeployTargetsConfig = {
  activeTarget: 'railway',
  githubPagesBranch: 'gh-pages',
  renderApiKey: '',
  renderServiceId: '',
  renderDeployHookUrl: '',
  vercelToken: '',
  vercelProjectId: '',
  vercelDeployHookUrl: '',
  netlifyToken: '',
  netlifySiteId: '',
  netlifyBuildHookUrl: '',
  customHookUrl: '',
  customAuthToken: '',
};

export const DEFAULT_KEYSTORE_CONFIG: KeystoreConfig = {
  keystoreBase64: '',
  keystorePassword: '',
  keyAlias: 'clonexpro',
  keyPassword: '',
};

export const DEFAULT_BUILD_PREFS: BuildPreferences = {
  injectFirebase: false,
  injectAdMob: false,
  injectI18n: false,
  injectCrashLogger: false,
  enableProguardOptimization: true,
  webLookupEnabled: false,
};

export const DEFAULT_FLUTTER_CONFIG: FlutterProjectConfig = {
  appName: 'Clone X App',
  packageId: 'com.clonex.app',
  iconEmoji: '🚀',
  iconColor: '#38bdf8',
  version: '1.0.0+1',
  presetId: 'blank-material3',
};

export const DEFAULT_SETTINGS: AppSettings = {
  uiMode: 'easy',
  agentProfile: 'chat',
  effortLevel: 'balanced',
  speedMode: 'auto-pipeline',
  thinkingEffort: 'high',
  smartRoutingEnabled: true,
  allowLocalhostFailover: false,
  systemPrompt: SYSTEM_PROMPT_PRESETS[0].prompt,
  temperature: 0.4,
  maxTokens: 4096,
  googleOAuthClientId: '',
  useFreeBuiltInMode: true,
  autoFallbackProviders: true,
  autoRetryAfterCooldown: true,
  turboMode: false,
  thinkingLevel: 'high',
  targetStack: 'html5',
  flutterConfig: { ...DEFAULT_FLUTTER_CONFIG },
  selfUpgradeRepo: 'akashtyagi534-tech/clone-x-pro',
  voiceGender: 'female',
  voiceSpeed: 0.96,
  appLanguage: 'hinglish',
  translateRepliesWithAi: true,
  themePreset: 'obsidian-pro',
  customTheme: { ...DEFAULT_CUSTOM_THEME },
  railway: { ...DEFAULT_RAILWAY_CONFIG },
  deployTargets: { ...DEFAULT_DEPLOY_TARGETS_CONFIG },
  keystore: { ...DEFAULT_KEYSTORE_CONFIG },
  buildPrefs: { ...DEFAULT_BUILD_PREFS },
  freeEndpointPresets: [
    {
      id: 'pollinations-free',
      name: 'Pollinations Free (Keyless Public)',
      baseUrl: 'https://text.pollinations.ai/openai',
      modelId: DEFAULT_POLLINATIONS_MODEL,
      apiKey: '',
      enabled: true,
    },
    {
      id: 'local-ollama',
      name: 'Local Ollama (Device / LAN)',
      baseUrl: 'http://127.0.0.1:11434/v1',
      modelId: 'qwen2.5-coder:7b',
      apiKey: '',
      enabled: false,
    },
    {
      id: 'local-lmstudio',
      name: 'LM Studio Local Server',
      baseUrl: 'http://127.0.0.1:1234/v1',
      modelId: 'local-model',
      apiKey: '',
      enabled: false,
    },
  ],
};

export const DEFAULT_GITHUB_CONFIG: GitHubConfig = {
  username: 'akashtyagi534-tech',
  repo: 'clone-x-pro-generated',
  branch: 'main',
  token: '',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota overflow gracefully.
  }
}

export function migrateDeadPollinationsAlias(modelId?: string): string {
  if (!modelId || modelId === 'openai-fast') return DEFAULT_POLLINATIONS_MODEL;
  return modelId;
}

export function loadProviderConfigs(): Record<string, ProviderConfig> {
  const configs = readJson<Record<string, ProviderConfig>>(KEYS.PROVIDERS, DEFAULT_PROVIDER_CONFIGS);
  if (configs.pollinations?.selectedModelId === 'openai-fast') {
    configs.pollinations = {
      ...configs.pollinations,
      selectedModelId: DEFAULT_POLLINATIONS_MODEL,
    };
  }
  return configs;
}

export function saveProviderConfigs(configs: Record<string, ProviderConfig>): void {
  writeJson(KEYS.PROVIDERS, configs);
}

export function loadCustomProviders(): CustomProviderDefinition[] {
  return readJson<CustomProviderDefinition[]>(KEYS.CUSTOM_PROVIDERS, []);
}

export function saveCustomProviders(list: CustomProviderDefinition[]): void {
  writeJson(KEYS.CUSTOM_PROVIDERS, list);
}

export function loadSettings(): AppSettings {
  const stored = readJson<Partial<AppSettings>>(KEYS.SETTINGS, {});
  let migratedAutoRetry = stored.autoRetryAfterCooldown;
  try {
    const migFlag = 'clonex_pro_autoretry_v67_migrated';
    if (localStorage.getItem(migFlag) !== '1') {
      migratedAutoRetry = true;
      localStorage.setItem(migFlag, '1');
    }
  } catch {
    // Ignore storage unavailable
  }
  const presets = stored.freeEndpointPresets?.length
    ? stored.freeEndpointPresets.map((ep) =>
        ep.id === 'pollinations-free' || ep.baseUrl.includes('text.pollinations.ai')
          ? { ...ep, modelId: migrateDeadPollinationsAlias(ep.modelId) }
          : ep
      )
    : DEFAULT_SETTINGS.freeEndpointPresets;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    flutterConfig: { ...DEFAULT_FLUTTER_CONFIG, ...(stored.flutterConfig || {}) },
    voiceSpeed: Math.min(1.2, Math.max(0.85, Number(stored.voiceSpeed) || 0.96)),
    smartRoutingEnabled:
      stored.smartRoutingEnabled !== undefined ? stored.smartRoutingEnabled : true,
    autoRetryAfterCooldown:
      migratedAutoRetry !== undefined ? migratedAutoRetry : true,
    appLanguage: stored.appLanguage || 'hinglish',
    translateRepliesWithAi:
      stored.translateRepliesWithAi !== undefined ? stored.translateRepliesWithAi : true,
    themePreset: normalizeThemeId(stored.themePreset),
    customTheme: stored.customTheme
      ? { ...DEFAULT_CUSTOM_THEME, ...stored.customTheme }
      : { ...DEFAULT_CUSTOM_THEME },
    railway: { ...DEFAULT_RAILWAY_CONFIG, ...(stored.railway || {}) },
    deployTargets: {
      ...DEFAULT_DEPLOY_TARGETS_CONFIG,
      ...(stored.deployTargets || {}),
    },
    keystore: { ...DEFAULT_KEYSTORE_CONFIG, ...(stored.keystore || {}) },
    buildPrefs: { ...DEFAULT_BUILD_PREFS, ...(stored.buildPrefs || {}) },
    freeEndpointPresets: presets,
  };
}

export function saveSettings(settings: AppSettings): void {
  writeJson(KEYS.SETTINGS, settings);
}

export function loadThreads(): ChatThread[] {
  return readJson<ChatThread[]>(KEYS.THREADS, []);
}

export function saveThreads(threads: ChatThread[]): void {
  writeJson(KEYS.THREADS, threads);
}

export interface ActiveSelection {
  providerId: string;
  modelId: string;
}

export function loadActiveSelection(): ActiveSelection {
  const raw = readJson<ActiveSelection>(KEYS.ACTIVE, {
    providerId: 'pollinations',
    modelId: DEFAULT_POLLINATIONS_MODEL,
  });
  if (raw.providerId === 'pollinations') {
    return {
      ...raw,
      modelId: migrateDeadPollinationsAlias(raw.modelId),
    };
  }
  return raw;
}

export function saveActiveSelection(sel: ActiveSelection): void {
  writeJson(KEYS.ACTIVE, sel);
}

export function loadLiveFiles(): Record<string, GeneratedFile> {
  return readJson<Record<string, GeneratedFile>>(KEYS.LIVE_FILES, {});
}

export function saveLiveFiles(files: Record<string, GeneratedFile>): void {
  writeJson(KEYS.LIVE_FILES, files);
}

export function loadGitHubConfig(): GitHubConfig {
  const stored = readJson<Partial<GitHubConfig>>(KEYS.GITHUB, {});
  return { ...DEFAULT_GITHUB_CONFIG, ...stored };
}

export function saveGitHubConfig(cfg: GitHubConfig): void {
  writeJson(KEYS.GITHUB, cfg);
}

export const DEFAULT_PROMPT_SNIPPETS: PromptSnippet[] = [
  { id: 'auth', label: 'Add Auth', prompt: 'Add Firebase / Google Sign-In authentication screen and local session guard.' },
  { id: 'ui', label: 'Optimize UI', prompt: 'Polish spacing, responsive mobile typography, glass borders, and loading skeletons across all screens.' },
  { id: 'dark', label: 'Add Dark Mode', prompt: 'Add an interactive Dark / Light / AMOLED theme toggle saved in local preferences.' },
  { id: 'fix', label: 'Fix Build', prompt: 'Audit pubspec.yaml / package.json imports, fix compile issues, and update GitHub Actions APK workflow.' },
  { id: 'pay', label: 'Add Payment', prompt: 'Add clean UPI / Razorpay / Stripe checkout flow screen with receipt validation and order status state.' },
];

export function loadPromptSnippets(): PromptSnippet[] {
  const list = readJson<PromptSnippet[]>(KEYS.SNIPPETS, DEFAULT_PROMPT_SNIPPETS);
  return list.length > 0 ? list : DEFAULT_PROMPT_SNIPPETS;
}

export function savePromptSnippets(snippets: PromptSnippet[]): void {
  writeJson(KEYS.SNIPPETS, snippets);
}

export function createNewWorkspace(params: {
  id?: string;
  name: string;
  targetStack?: AppSettings['targetStack'];
  githubRepo?: string;
  threads?: ChatThread[];
  activeThreadId?: string | null;
  liveFiles?: Record<string, GeneratedFile>;
}): WorkspaceProject {
  const now = Date.now();
  return {
    id: params.id || `ws_${now}_${Math.random().toString(36).slice(2, 6)}`,
    name: params.name.trim() || 'Default IDE Workspace',
    targetStack: params.targetStack || 'flutter',
    githubRepo: params.githubRepo || DEFAULT_GITHUB_CONFIG.repo,
    createdAt: now,
    updatedAt: now,
    threads: params.threads || [],
    activeThreadId: params.activeThreadId ?? null,
    liveFiles: params.liveFiles || {},
    checkpoints: [],
    envVars: [],
    notes: [],
    teamMembers: createDefaultTeamMembers(now),
    activeTeamMemberId: null,
    buildPrefs: { ...DEFAULT_BUILD_PREFS },
  };
}

export function loadWorkspaces(): WorkspaceProject[] {
  const stored = readJson<WorkspaceProject[]>(KEYS.WORKSPACES, []);
  if (stored.length > 0) return stored;

  // Migrate existing threads, liveFiles & repo seamlessly into primary workspace
  const legacyThreads = loadThreads();
  const legacyFiles = loadLiveFiles();
  const legacyGh = loadGitHubConfig();
  const legacySettings = loadSettings();
  const initialWs = createNewWorkspace({
    id: 'ws_default',
    name: legacyGh.repo || 'Clone X Workspace',
    targetStack: legacySettings.targetStack,
    githubRepo: legacyGh.repo,
    threads: legacyThreads,
    activeThreadId: legacyThreads[0]?.id || null,
    liveFiles: legacyFiles,
  });
  return [initialWs];
}

export function saveWorkspaces(workspaces: WorkspaceProject[]): void {
  writeJson(KEYS.WORKSPACES, workspaces.slice(0, 20));
}

export function loadActiveWorkspaceId(): string {
  try {
    return localStorage.getItem(KEYS.ACTIVE_WORKSPACE) || 'ws_default';
  } catch {
    return 'ws_default';
  }
}

export function saveActiveWorkspaceId(id: string): void {
  try {
    localStorage.setItem(KEYS.ACTIVE_WORKSPACE, id);
  } catch {
    // Ignore storage quota
  }
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;

export function loadAllProviderUsage(): Record<string, ProviderDailyUsage> {
  const raw = readJson<Record<string, ProviderDailyUsage>>(KEYS.QUOTA_USAGE, {});
  const today = todayIsoDate();
  const now = Date.now();
  const fresh: Record<string, ProviderDailyUsage> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v) continue;
    const withinFiveHours =
      typeof v.fiveHourWindowStart === 'number' && now - v.fiveHourWindowStart < FIVE_HOURS_MS;
    if (v.date === today || withinFiveHours) {
      fresh[k] = {
        date: v.date === today ? v.date : today,
        requests: v.date === today ? v.requests : 0,
        tokens: v.date === today ? v.tokens : 0,
        fiveHourWindowStart: withinFiveHours ? v.fiveHourWindowStart : now,
        fiveHourRequests: withinFiveHours ? v.fiveHourRequests || 0 : 0,
      };
    }
  }
  return fresh;
}

export function recordProviderQuotaUsage(providerId: string, tokensUsed: number): void {
  const today = todayIsoDate();
  const now = Date.now();
  const all = loadAllProviderUsage();
  const prev = all[providerId] || {
    date: today,
    requests: 0,
    tokens: 0,
    fiveHourWindowStart: now,
    fiveHourRequests: 0,
  };
  const windowValid =
    typeof prev.fiveHourWindowStart === 'number' && now - prev.fiveHourWindowStart < FIVE_HOURS_MS;
  all[providerId] = {
    date: today,
    requests: prev.requests + 1,
    tokens: prev.tokens + Math.max(1, tokensUsed),
    fiveHourWindowStart: windowValid ? prev.fiveHourWindowStart : now,
    fiveHourRequests: (windowValid ? prev.fiveHourRequests || 0 : 0) + 1,
  };
  writeJson(KEYS.QUOTA_USAGE, all);
}

export function formatProviderQuotaBadge(usage?: ProviderDailyUsage): string {
  if (!usage) return '5h: 0 · 24h: 0 req';
  const fiveH = usage.fiveHourRequests ?? usage.requests;
  return `5h: ${fiveH} · 24h: ${usage.requests} req`;
}

export interface WorkspaceBackupFile {
  version: string;
  exportedAt: string;
  includesSecrets: boolean;
  workspaces: WorkspaceProject[];
  snippets: PromptSnippet[];
  mcpToolsEnabled?: McpToolId[];
  customPlugins?: CustomToolPlugin[];
  settings?: Partial<AppSettings>;
}

export function buildWorkspaceBackupPayload(params: {
  workspaces: WorkspaceProject[];
  snippets: PromptSnippet[];
  settings: AppSettings;
  includeSecrets: boolean;
  mcpToolsEnabled?: McpToolId[];
  customPlugins?: CustomToolPlugin[];
}): string {
  const sanitizedWorkspaces = params.workspaces.map((ws) => ({
    ...ws,
    envVars: params.includeSecrets
      ? ws.envVars
      : ws.envVars.map((v) => ({ ...v, value: v.value ? '[REDACTED]' : '' })),
  }));
  const payload: WorkspaceBackupFile = {
    version: '6.7.0',
    exportedAt: new Date().toISOString(),
    includesSecrets: params.includeSecrets,
    workspaces: sanitizedWorkspaces,
    snippets: params.snippets,
    ...(params.mcpToolsEnabled ? { mcpToolsEnabled: params.mcpToolsEnabled } : {}),
    ...(params.customPlugins ? { customPlugins: params.customPlugins } : {}),
    settings: params.includeSecrets
      ? params.settings
      : {
          systemPrompt: params.settings.systemPrompt,
          targetStack: params.settings.targetStack,
          themePreset: params.settings.themePreset,
          customTheme: params.settings.customTheme,
          buildPrefs: params.settings.buildPrefs,
          agentProfile: params.settings.agentProfile,
          effortLevel: params.settings.effortLevel,
        },
  };
  return JSON.stringify(payload, null, 2);
}

export function parseWorkspaceBackupPayload(jsonText: string): WorkspaceBackupFile {
  const parsed = JSON.parse(jsonText) as Partial<WorkspaceBackupFile>;
  if (!parsed || !Array.isArray(parsed.workspaces) || parsed.workspaces.length === 0) {
    throw new Error('Invalid backup JSON: missing workspaces array.');
  }
  return {
    version: parsed.version || '6.7.0',
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    includesSecrets: Boolean(parsed.includesSecrets),
    workspaces: parsed.workspaces,
    snippets: Array.isArray(parsed.snippets) ? parsed.snippets : DEFAULT_PROMPT_SNIPPETS,
    mcpToolsEnabled: Array.isArray(parsed.mcpToolsEnabled) ? parsed.mcpToolsEnabled : undefined,
    customPlugins: Array.isArray(parsed.customPlugins) ? parsed.customPlugins : undefined,
    settings: parsed.settings,
  };
}
