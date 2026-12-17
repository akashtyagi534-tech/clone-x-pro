export type AuthMode = 'key' | 'sign_in' | 'server_login' | 'keyless';

export type ApiProtocol =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'cohere'
  | 'search'
  | 'custom';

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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoning?: string;
  createdAt: number;
  providerId?: string;
  providerName?: string;
  modelId?: string;
  keyLabel?: string;
  latencyMs?: number;
  fallbackNotices?: string[];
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

export interface AppSettings {
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  useFreeBuiltInMode: boolean;
  autoFallbackProviders: boolean;
  freeEndpointPresets: Array<{
    id: string;
    name: string;
    baseUrl: string;
    modelId: string;
    apiKey?: string;
    enabled: boolean;
  }>;
}
