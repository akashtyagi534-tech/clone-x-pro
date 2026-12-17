export type AuthMode = 'key' | 'sign_in' | 'server_login' | 'keyless';

export type ApiProtocol =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'cohere'
  | 'search'
  | 'custom';

export type ComposerMode =
  | 'chat'
  | 'agent-pipeline'
  | 'clone-app'
  | 'fix-code'
  | 'push-github';

export type ThemeCategory =
  | 'pro-dark'
  | 'neon-gamer'
  | 'cute-pastel'
  | 'royal'
  | 'light-minimal';

export type ThemePreset =
  | 'obsidian-pro'
  | 'matrix-terminal'
  | 'midnight-slate'
  | 'graphite-ember'
  | 'cyberpunk-2077'
  | 'electric-violet'
  | 'lava-crimson'
  | 'arctic-frost'
  | 'blossom-pink'
  | 'lavender-dream'
  | 'peach-sunset'
  | 'mint-matcha'
  | 'royal-gold'
  | 'emerald-velvet'
  | 'sapphire-luxe'
  | 'pure-snow'
  | 'warm-cream'
  | 'rose-quartz-light'
  | 'custom';

export interface CustomThemeConfig {
  canvas: string;
  accent: string;
  bubble: string;
}

export interface AppBlueprint {
  fileName: string;
  sizeBytes: number;
  entryCount: number;
  detectedStack: string;
  packageId?: string;
  appName?: string;
  permissions: string[];
  activities: string[];
  screens: string[];
  assets: string[];
  paletteColors: string[];
  manifestSummary: string;
  sourceHighlights: Array<{ path: string; excerpt: string }>;
}

export type TargetStack = 'flutter' | 'capacitor' | 'html5';

export type ThinkingLevel = 'high' | 'normal' | 'off';

export type StepStatus = 'pending' | 'running' | 'passed' | 'retrying' | 'done' | 'error';

export interface TokenUsageStats {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  contextLimit: number;
  contextPercent: number;
  estimated?: boolean;
}

export interface CatalogModel {
  id: string;
  name: string;
  free: boolean;
  reasoning?: boolean;
  tools?: boolean;
  vision?: boolean;
  ctx?: number;
  out?: number;
}

export interface CatalogProvider {
  id: string;
  name: string;
  aliases?: string[];
  api: string;
  protocol: ApiProtocol;
  authBadges: string[];
  authModes: AuthMode[];
  env: string[];
  doc: string;
  freeTier: boolean;
  freeNote?: string;
  featuredOrder?: number;
  requiresUrlFields?: string[];
  exactChatEndpoint?: boolean;
  isCustom?: boolean;
  models: CatalogModel[];
}

export interface ApiKeyEntry {
  id: string;
  label: string;
  key: string;
  enabled: boolean;
  requestsCount: number;
  lastUsedAt?: number;
  lastError?: string;
  cooldownUntil?: number;
}

export interface ProviderConfig {
  providerId: string;
  customName?: string;
  customBaseUrl?: string;
  authMode: AuthMode;
  oauthToken?: string;
  serverParams?: Record<string, string>;
  customHeaders?: Record<string, string>;
  keys: ApiKeyEntry[];
  rotationMode: 'failover' | 'round-robin';
  roundRobinIndex: number;
  selectedModelId?: string;
  discoveredModels?: CatalogModel[];
  allowKeyless?: boolean;
}

export interface CustomProviderDefinition {
  id: string;
  name: string;
  api: string;
  protocol: ApiProtocol;
  modelId: string;
  allowKeyless?: boolean;
}

export interface AgentStepRecord {
  id: number;
  name: string;
  role: string;
  status: StepStatus;
  summary: string;
  thought?: string;
  filesProduced: string[];
  durationMs?: number;
  cooldownRemainingSec?: number;
}

export interface GeneratedFile {
  path: string;
  content: string;
  updatedAt: number;
  agentName: string;
}

export interface GitHubPushSummary {
  owner: string;
  repo: string;
  branch: string;
  commitSha: string;
  commitUrl: string;
  actionsUrl: string;
  releaseUrl?: string;
  apkUrl?: string;
  fileCount: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoning?: string;
  createdAt: number;
  mode?: ComposerMode;
  providerId?: string;
  providerName?: string;
  modelId?: string;
  isFree?: boolean;
  keyLabel?: string;
  latencyMs?: number;
  usage?: TokenUsageStats;
  switchBadge?: string;
  fallbackNotices?: string[];
  agentSteps?: AgentStepRecord[];
  generatedFilesCount?: number;
  githubPush?: GitHubPushSummary;
  cooldownInfo?: {
    seconds: number;
    providerName: string;
    pendingPrompt?: string;
  };
  error?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  systemPrompt?: string;
  messages: ChatThreadMessage[];
}

export type ChatThreadMessage = ChatMessage;

export interface GitHubConfig {
  username: string;
  repo: string;
  branch: string;
  token: string;
}

export interface AppSettings {
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  useFreeBuiltInMode: boolean;
  autoFallbackProviders: boolean;
  autoRetryAfterCooldown: boolean;
  turboMode: boolean;
  thinkingLevel: ThinkingLevel;
  targetStack: TargetStack;
  themePreset: ThemePreset;
  customTheme?: CustomThemeConfig;
  freeEndpointPresets: Array<{
    id: string;
    name: string;
    baseUrl: string;
    modelId: string;
    apiKey?: string;
    enabled: boolean;
  }>;
}
