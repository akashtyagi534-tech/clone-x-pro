import { DEFAULT_CUSTOM_THEME, normalizeThemeId } from './themes';
import type {
  AppSettings,
  ChatThread,
  CustomProviderDefinition,
  GeneratedFile,
  GitHubConfig,
  ProviderConfig,
} from '../types/ai';

const KEYS = {
  PROVIDERS: 'clonex_pro_providers_v1',
  CUSTOM_PROVIDERS: 'clonex_pro_custom_providers_v1',
  SETTINGS: 'clonex_pro_settings_v1',
  THREADS: 'clonex_pro_threads_v1',
  ACTIVE: 'clonex_pro_active_v1',
  LIVE_FILES: 'clonex_pro_live_files_v1',
  GITHUB: 'clonex_pro_github_v1',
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

export const DEFAULT_SETTINGS: AppSettings = {
  systemPrompt: SYSTEM_PROMPT_PRESETS[0].prompt,
  temperature: 0.4,
  maxTokens: 4096,
  useFreeBuiltInMode: true,
  autoFallbackProviders: true,
  autoRetryAfterCooldown: false,
  turboMode: false,
  thinkingLevel: 'high',
  targetStack: 'flutter',
  themePreset: 'obsidian-pro',
  customTheme: { ...DEFAULT_CUSTOM_THEME },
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
    themePreset: normalizeThemeId(stored.themePreset),
    customTheme: stored.customTheme
      ? { ...DEFAULT_CUSTOM_THEME, ...stored.customTheme }
      : { ...DEFAULT_CUSTOM_THEME },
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
