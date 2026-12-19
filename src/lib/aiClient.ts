import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { resolveProviderBaseUrl } from './catalog';
import {
  RateLimitCooldownError,
  isRateLimitLikeMessage,
  resolveFreeCooldownMs,
  sanitizeUserFacingError,
  sleepWithAbort,
} from './cooldown';
import {
  applyKeyRateLimit,
  applyKeySuccess,
  getHealthyKeys,
  selectNextApiKey,
} from './keyRotation';
import { splitThinkingBlocks } from './markdown';
import { isBlockedForCodeGeneration } from './modelRouter';
import { executionStore } from './executionStore';
import {
  healProviderModelSelection,
  isChatCapableModelId,
  isModelUnavailableError,
  parseModelsPayload,
  pickCodingModel,
  withModelError,
  withVerifiedModel,
} from './modelHealing';
import {
  clearInvalidPollinationsModels,
  discoverLivePollinationsModels,
  isInvalidModelError,
  isPollinationsModelInvalid,
  markPollinationsModelInvalid,
  pickHealthyPollinationsModel,
} from './pollinationsDiscovery';
import { appendActivityLog } from './jobQueue';
import {
  DEFAULT_POLLINATIONS_MODEL,
  RECOMMENDED_DEFAULT_MODELS,
  migrateDeadPollinationsAlias,
  recordProviderQuotaUsage,
} from './storage';
import type {
  AppLanguage,
  AppSettings,
  CatalogModel,
  CatalogProvider,
  ChatMessage,
  ComposerMode,
  ImageAttachment,
  ProviderConfig,
  ThinkingEffort,
  TokenUsageStats,
} from '../types/ai';

interface NativeStreamEvent {
  requestId: string;
  chunk?: string;
  status?: number;
  headers?: Record<string, string>;
  error?: string;
}

interface NativeAiHttpPlugin {
  startStream(options: {
    requestId: string;
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string;
  }): Promise<{ status: number; headers?: Record<string, string> }>;
  abortStream(options: { requestId: string }): Promise<void>;
  addListener(
    eventName: 'streamChunk' | 'streamDone' | 'streamError',
    listenerFunc: (event: NativeStreamEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeAiHttp = registerPlugin<NativeAiHttpPlugin>('NativeAiHttp');

interface AiKeepAlivePlugin {
  startKeepAlive(options?: { label?: string }): Promise<{ active: boolean }>;
  stopKeepAlive(): Promise<{ active: boolean }>;
  addListener(
    eventName: 'appResumed',
    listenerFunc: (event: { timestamp: number }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export const AiKeepAlive = registerPlugin<AiKeepAlivePlugin>('AiKeepAlive');

let keepAliveRefCount = 0;

export async function startNativeAiKeepAlive(label = 'Clone X Pro AI task running…'): Promise<void> {
  keepAliveRefCount += 1;
  if (
    keepAliveRefCount === 1 &&
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable('AiKeepAlive')
  ) {
    await AiKeepAlive.startKeepAlive({ label }).catch(() => {});
  }
}

export async function stopNativeAiKeepAlive(): Promise<void> {
  keepAliveRefCount = Math.max(0, keepAliveRefCount - 1);
  if (
    keepAliveRefCount === 0 &&
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable('AiKeepAlive')
  ) {
    await AiKeepAlive.stopKeepAlive().catch(() => {});
  }
}

export interface RequestSpec {
  url: string;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  body: string;
  protocol: CatalogProvider['protocol'];
}

export class HttpStatusError extends Error {
  status: number;
  retryAfter: string | null;
  responseBody: string;
  /** Gemini diagnostics: which auth form was used and which key/model failed. */
  authMode?: 'header' | 'query' | 'oauth';
  keyPrefix?: string;
  modelId?: string;

  constructor(status: number, message: string, retryAfter: string | null, responseBody = '') {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
    this.responseBody = responseBody;
  }
}

/** Masks an API key for diagnostics: keeps the prefix and last 4 chars only. */
export function maskApiKeyForDiagnostics(key: string): string {
  const clean = (key || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return `${clean.slice(0, 2)}…`;
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

/** Extracts Google's structured error.code / error.status / error.message from a response. */
export function parseGoogleApiErrorDetail(rawMessage: string): string {
  const text = rawMessage || '';
  const jsonStart = text.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(text.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      const e = parsed.error;
      if (e) {
        return [e.code ? String(e.code) : '', e.status || '', e.message || '']
          .filter(Boolean)
          .join(' · ')
          .slice(0, 200);
      }
    } catch {
      // Not JSON, fall through
    }
  }
  return sanitizeUserFacingError(text).slice(0, 140);
}

export class RequestTimeoutError extends Error {
  constructor(providerName: string, timeoutMs: number) {
    super(`${providerName} timed out after ${Math.round(timeoutMs / 1000)}s`);
    this.name = 'RequestTimeoutError';
  }
}

export class EmptyResponseError extends Error {
  constructor(providerName: string) {
    super(`${providerName} returned an empty response`);
    this.name = 'EmptyResponseError';
  }
}

export const DEFAULT_FAILOVER_COOLDOWN_MS = 60_000;
export const FIRST_RESPONSE_TIMEOUT_MS = 25_000;
export const TOTAL_REQUEST_TIMEOUT_MS = 60_000;
export const STREAM_IDLE_TIMEOUT_MS = 20_000;

export interface RouteCooldownEntry {
  until: number;
  kind: 'rate_limit' | 'unhealthy';
  providerName: string;
  reason: string;
}

const routeCooldownMap = new Map<string, RouteCooldownEntry>();

// Providers that returned 401/403 this session are skipped as primary routes until a key
// is saved again or the app restarts (prevents repeated Gemini 403 confusion).
const sessionBlockedProviders = new Set<string>();

export function markProviderSessionBlocked(providerId: string): void {
  if (providerId) sessionBlockedProviders.add(providerId);
}

export function isProviderSessionBlocked(providerId: string): boolean {
  return sessionBlockedProviders.has(providerId);
}

export function clearProviderSessionBlocked(providerId?: string): void {
  if (providerId) sessionBlockedProviders.delete(providerId);
  else sessionBlockedProviders.clear();
}

export function markRouteCooldown(
  key: string,
  durationMs: number,
  providerName: string,
  reason: string,
  kind: 'rate_limit' | 'unhealthy' = 'rate_limit',
  now = Date.now()
): void {
  const safeMs = Math.max(1_000, durationMs);
  const existing = routeCooldownMap.get(key);
  const nextUntil = now + safeMs;
  if (!existing || nextUntil > existing.until || existing.kind !== 'rate_limit') {
    routeCooldownMap.set(key, {
      until: nextUntil,
      kind,
      providerName,
      reason,
    });
  }
}

export function getRouteCooldownEntry(
  key: string,
  now = Date.now()
): RouteCooldownEntry | null {
  const entry = routeCooldownMap.get(key);
  if (!entry) return null;
  if (entry.until <= now) {
    routeCooldownMap.delete(key);
    return null;
  }
  return entry;
}

export function getRouteCooldownRemainingMs(key: string, now = Date.now()): number {
  const entry = getRouteCooldownEntry(key, now);
  return entry ? Math.max(0, entry.until - now) : 0;
}

export function clearRouteCooldown(providerId: string): void {
  routeCooldownMap.delete(`provider:${providerId}`);
  if (providerId === 'pollinations' || providerId === 'free-preset:pollinations-free') {
    routeCooldownMap.delete('endpoint:pollinations');
  }
}

export function clearAllRouteCooldowns(): void {
  routeCooldownMap.clear();
}

export function formatShortProviderName(name: string): string {
  const cleaned = name
    .replace(/\s*\(Free Keyless\)/gi, '')
    .replace(/\s*Free\s*\(Keyless\)/gi, '')
    .replace(/\s*\(Keyless Public\)/gi, '')
    .replace(/\s*\(Keyless\)/gi, '')
    .replace(/\s*API key/gi, '')
    .replace(/^Google(?:\s+Gemini|\s+AI\s+Studio)?$/i, 'Gemini')
    .trim();
  return cleaned || name;
}

export function buildSwitchBadge(params: {
  fromProviderName: string;
  toProviderName: string;
  toModelId: string;
  toIsFree: boolean;
}): string {
  const fromShort = formatShortProviderName(params.fromProviderName);
  const toShort = formatShortProviderName(params.toProviderName);
  const freeSuffix =
    params.toIsFree && !toShort.toLowerCase().includes('free') ? ' (Free)' : '';
  if (fromShort.toLowerCase() === toShort.toLowerCase()) {
    return `Switched: ${toShort} · ${params.toModelId}${freeSuffix}`;
  }
  return `Switched: ${fromShort} → ${toShort}${freeSuffix}`;
}

export const HF_SESSION_ID = `cx_${Date.now().toString(36)}`;

export const HF_HUB_CURATED_MODELS: Array<{
  id: string;
  name: string;
  role: 'coding' | 'vision' | 'reasoning';
}> = [
  { id: 'Qwen/Qwen2.5-Coder-32B-Instruct:fastest', name: 'Qwen 2.5 Coder 32B (:fastest)', role: 'coding' },
  { id: 'deepseek-ai/DeepSeek-R1:cheapest', name: 'DeepSeek R1 (:cheapest)', role: 'reasoning' },
  { id: 'meta-llama/Llama-3.3-70B-Instruct:fastest', name: 'Llama 3.3 70B (:fastest)', role: 'coding' },
  { id: 'Qwen/Qwen2.5-VL-7B-Instruct:fastest', name: 'Qwen 2.5 VL 7B Vision (:fastest)', role: 'vision' },
  { id: 'mistralai/Mistral-Small-24B-Instruct-2501:cheapest', name: 'Mistral Small 24B (:cheapest)', role: 'coding' },
];

export const OPENROUTER_FREE_POOL: string[] = [
  'deepseek/deepseek-r1-0528:free',
  'deepseek/deepseek-chat-v3-0324:free',
  'google/gemini-2.0-flash-exp:free',
  'qwen/qwen3-coder:free',
  'qwen/qwen-2.5-72b-instruct:free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'mistralai/mistral-small-3.1-24b-instruct:free',
  'nvidia/llama-3.1-nemotron-ultra-253b-v1:free',
];

export interface MultimodalChatEntry {
  role: 'user' | 'assistant' | 'system';
  content: string;
  imageAttachments?: ImageAttachment[];
}

export function pruneConversationHistory(
  messages: MultimodalChatEntry[],
  maxTotalChars = 18_000
): MultimodalChatEntry[] {
  const totalChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  if (totalChars <= maxTotalChars || messages.length <= 6) return messages;

  const keepRecentCount = 4;
  const older = messages.slice(0, messages.length - keepRecentCount);
  const recent = messages.slice(-keepRecentCount);

  const summaryLines = older
    .slice(-8)
    .map((m) => `- ${m.role}: ${m.content.replace(/\s+/g, ' ').slice(0, 160)}`)
    .join('\n');

  const summaryMsg: MultimodalChatEntry = {
    role: 'user',
    content: `[Context Summary of ${older.length} earlier turns]\n${summaryLines}`,
  };

  return [summaryMsg, ...recent];
}

export async function lookupWebDocsSnippet(query: string): Promise<string> {
  const q = query.trim();
  if (!q) return '';
  const pkgCandidate = q
    .toLowerCase()
    .replace(/[^a-z0-9@/_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .find((tok) => tok.length >= 3 && !['the', 'and', 'for', 'how', 'fix', 'use'].includes(tok));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    if (pkgCandidate) {
      const [npmRes, pubRes] = await Promise.allSettled([
        fetch(`https://registry.npmjs.org/${encodeURIComponent(pkgCandidate)}/latest`, {
          signal: controller.signal,
        }),
        fetch(`https://pub.dev/api/packages/${encodeURIComponent(pkgCandidate)}`, {
          signal: controller.signal,
        }),
      ]);

      const snippets: string[] = [];
      if (npmRes.status === 'fulfilled' && npmRes.value.ok) {
        const d = (await npmRes.value.json()) as {
          name?: string;
          version?: string;
          description?: string;
        };
        if (d.name) {
          snippets.push(`[npm] ${d.name}@${d.version || 'latest'}: ${d.description || ''}`);
        }
      }
      if (pubRes.status === 'fulfilled' && pubRes.value.ok) {
        const d = (await pubRes.value.json()) as {
          name?: string;
          latest?: { version?: string; pubspec?: { description?: string } };
        };
        if (d.name) {
          snippets.push(
            `[pub.dev] ${d.name} ${d.latest?.version || ''}: ${d.latest?.pubspec?.description || ''}`
          );
        }
      }
      if (snippets.length > 0) return snippets.join('\n');
    }

    const ddg = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`,
      { signal: controller.signal }
    );
    if (ddg.ok) {
      const data = (await ddg.json()) as { AbstractText?: string; Heading?: string };
      if (data.AbstractText) {
        return `[Web Docs · ${data.Heading || q}]: ${data.AbstractText.slice(0, 500)}`;
      }
    }
  } catch {
    // Web lookup optional if offline
  } finally {
    clearTimeout(timer);
  }
  return '';
}

export function isPollinationsClassicEndpoint(
  provider: CatalogProvider,
  config?: ProviderConfig
): boolean {
  const baseUrl = (config?.customBaseUrl || provider.api || '').toLowerCase();
  return (
    provider.id === 'pollinations' ||
    provider.id === 'free-preset:pollinations-free' ||
    baseUrl.includes('text.pollinations.ai')
  );
}

export function isVisionCapableProviderModel(
  provider: CatalogProvider,
  modelId: string,
  config?: ProviderConfig
): boolean {
  // Never route image/video vision prompts through Pollinations Classic 16k text endpoints
  if (isPollinationsClassicEndpoint(provider, config)) return false;

  const modelMeta = provider.models.find((m) => m.id === modelId);
  if (modelMeta?.vision) return true;
  if (provider.id === 'google' || provider.id === 'anthropic' || provider.id === 'openai') {
    return true;
  }
  if (
    provider.id === 'openrouter' &&
    (/gemini|vl|vision|gpt-4o|claude|llama-4|pixtral/i.test(modelId) ||
      Boolean(modelMeta?.vision))
  ) {
    return true;
  }
  if (
    provider.id === 'huggingface' &&
    (/vl|vision/i.test(modelId) || Boolean(modelMeta?.vision))
  ) {
    return true;
  }
  return /gemini|vl|vision|gpt-4o|claude-3|claude-4|llama-4/i.test(modelId);
}

export function trimMessagesForPollinationsClassic(params: {
  messages: MultimodalChatEntry[];
  systemPrompt: string;
  maxPayloadChars?: number;
}): {
  systemPrompt: string;
  messages: Array<{ role: string; content: string }>;
} {
  const maxBudget = Math.min(13_800, params.maxPayloadChars ?? 13_200);
  const sysTrimmed = params.systemPrompt.trim().slice(0, 750);
  let remaining = Math.max(1_000, maxBudget - sysTrimmed.length - 400);

  // Keep only non-system turns with text content only (strip inline image base64 completely)
  const textTurns = params.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role,
      content: m.content.trim() || (m.imageAttachments?.length ? '[Image attached]' : ''),
    }))
    .filter((m) => m.content.length > 0);

  const keptReverse: Array<{ role: string; content: string }> = [];
  for (let i = textTurns.length - 1; i >= 0; i--) {
    const turn = textTurns[i];
    const isLatest = i === textTurns.length - 1;
    if (isLatest) {
      const cap = Math.max(400, remaining);
      const sliced =
        turn.content.length > cap
          ? `${turn.content.slice(0, Math.floor(cap * 0.6))}\n...\n${turn.content.slice(-Math.floor(cap * 0.35))}`
          : turn.content;
      keptReverse.push({ role: turn.role, content: sliced });
      remaining = Math.max(0, remaining - sliced.length - 40);
    } else if (turn.content.length + 40 <= remaining && keptReverse.length < 4) {
      keptReverse.push(turn);
      remaining -= turn.content.length + 40;
    } else {
      break;
    }
  }

  return {
    systemPrompt: sysTrimmed,
    messages: keptReverse.reverse(),
  };
}

export function buildRequestSpec(params: {
  provider: CatalogProvider;
  config?: ProviderConfig;
  modelId: string;
  messages: MultimodalChatEntry[];
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  authToken?: string;
  stream: boolean;
  includeGeminiThoughts?: boolean;
}): RequestSpec {
  const {
    provider,
    config,
    modelId,
    messages,
    systemPrompt,
    temperature,
    maxTokens,
    authToken,
    stream,
  } = params;

  const baseUrl = resolveProviderBaseUrl(provider, config);
  if (!baseUrl) {
    throw new Error(`No API base URL configured for ${provider.name}.`);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(config?.customHeaders || {}),
  };

  if (provider.protocol === 'anthropic') {
    const url = baseUrl.endsWith('/messages') ? baseUrl : `${baseUrl}/messages`;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    if (authToken) {
      if (config?.authMode === 'sign_in' || authToken.startsWith('Bearer ')) {
        headers.Authorization = authToken.startsWith('Bearer ')
          ? authToken
          : `Bearer ${authToken}`;
      } else {
        headers['x-api-key'] = authToken;
      }
    }
    const cleanMessages = messages
      .filter((m) => m.role !== 'system')
      .map((m) => {
        if (m.imageAttachments?.length) {
          return {
            role: m.role,
            content: [
              { type: 'text', text: m.content },
              ...m.imageAttachments.map((img) => ({
                type: 'image',
                source: { type: 'base64', media_type: img.mimeType, data: img.base64 },
              })),
            ],
          };
        }
        return { role: m.role, content: m.content };
      });
    return {
      url,
      method: 'POST',
      headers,
      protocol: 'anthropic',
      body: JSON.stringify({
        model: modelId,
        max_tokens: maxTokens,
        temperature,
        stream,
        ...(systemPrompt.trim() ? { system: systemPrompt.trim() } : {}),
        messages: cleanMessages,
      }),
    };
  }

  if (provider.protocol === 'gemini') {
    // New Gemini Interactions API (v1beta): POST /interactions with model + input.
    const url = `${baseUrl}/interactions`;
    if (authToken) {
      if (config?.authMode === 'sign_in') {
        headers.Authorization = `Bearer ${authToken}`;
      } else {
        // AI Studio keys (AIza… and AQ.…): header only, never a duplicate ?key=.
        headers['x-goog-api-key'] = authToken;
      }
    }
    const inputText = [
      systemPrompt.trim() ? `System instructions: ${systemPrompt.trim()}` : '',
      ...messages
        .filter((m) => m.role !== 'system')
        .map((m) => {
          const speaker = m.role === 'assistant' ? 'Assistant' : 'User';
          const images = m.imageAttachments?.length
            ? ` [${m.imageAttachments.length} image attachment(s)]`
            : '';
          return `${speaker}: ${m.content}${images}`;
        }),
    ]
      .filter(Boolean)
      .join('\n\n');

    return {
      url,
      method: 'POST',
      headers,
      protocol: 'gemini',
      body: JSON.stringify({ model: modelId, input: inputText }),
    };
  }

  if (provider.protocol === 'search') {
    const latestUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const url = baseUrl.endsWith('/search') ? baseUrl : `${baseUrl}/search`;
    if (provider.id === 'tavily') {
      return {
        url,
        method: 'POST',
        headers,
        protocol: 'search',
        body: JSON.stringify({
          api_key: authToken || '',
          query: latestUser,
          search_depth: modelId.includes('advanced') ? 'advanced' : 'basic',
          include_answer: true,
          max_results: 6,
        }),
      };
    }
    if (provider.id === 'exa') {
      if (authToken) headers['x-api-key'] = authToken;
      return {
        url,
        method: 'POST',
        headers,
        protocol: 'search',
        body: JSON.stringify({
          query: latestUser,
          numResults: 6,
          contents: { text: { maxCharacters: 900 } },
        }),
      };
    }
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return {
      url,
      method: 'POST',
      headers,
      protocol: 'search',
      body: JSON.stringify({ query: latestUser, limit: 6 }),
    };
  }

  // Standard OpenAI-compatible protocol (OpenRouter, Groq, DeepSeek, Cerebras, OpenAI, Ollama, Pollinations, etc.)
  const isExact = Boolean(
    provider.exactChatEndpoint ||
      baseUrl.endsWith('/chat/completions') ||
      baseUrl === 'https://text.pollinations.ai/openai'
  );
  const url = isExact ? baseUrl : `${baseUrl}/chat/completions`;
  if (authToken) {
    headers.Authorization = authToken.startsWith('Bearer ') ? authToken : `Bearer ${authToken}`;
  }
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/akashtyagi534-tech/clone-x-pro';
    headers['X-Title'] = 'Clone X Pro';
  }
  if (provider.id === 'huggingface' || baseUrl.includes('router.huggingface.co')) {
    headers['X-HF-Session-Id'] = HF_SESSION_ID;
  }

  const isPollinations =
    provider.id === 'pollinations' ||
    url.includes('text.pollinations.ai') ||
    baseUrl.includes('text.pollinations.ai');

  const chatMessages: Array<{
    role: string;
    content: string | Array<Record<string, unknown>>;
  }> = [];

  if (isPollinations) {
    // Pollinations Classic API enforces ~16,000 chars total: strip images & old turns, keep < 14,000 chars
    const safePol = trimMessagesForPollinationsClassic({
      messages,
      systemPrompt,
      maxPayloadChars: 13_000,
    });
    if (safePol.systemPrompt) {
      chatMessages.push({ role: 'system', content: safePol.systemPrompt });
    }
    for (const m of safePol.messages) {
      chatMessages.push({ role: m.role, content: m.content });
    }
  } else {
    if (systemPrompt.trim()) {
      chatMessages.push({ role: 'system', content: systemPrompt.trim() });
    }
    for (const m of messages) {
      if (m.role !== 'system') {
        if (m.imageAttachments?.length) {
          chatMessages.push({
            role: m.role,
            content: [
              { type: 'text', text: m.content },
              ...m.imageAttachments.map((img) => ({
                type: 'image_url',
                image_url: { url: img.dataUrl },
              })),
            ],
          });
        } else {
          chatMessages.push({ role: m.role, content: m.content });
        }
      }
    }
  }

  const payload: Record<string, unknown> = {
    model: modelId,
    messages: chatMessages,
    temperature,
    stream: isPollinations ? false : stream,
  };
  if (!isPollinations) {
    payload.max_tokens = maxTokens;
  }

  return {
    url,
    method: 'POST',
    headers,
    protocol: 'openai',
    body: JSON.stringify(payload),
  };
}

export interface ParsedDelta {
  text: string;
  reasoning: string;
  done?: boolean;
  usage?: { inputTokens: number; outputTokens: number };
}

export function parseSsePayloadLine(
  line: string,
  protocol: CatalogProvider['protocol']
): ParsedDelta | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith(':')) return null;

  let jsonStr = trimmed;
  if (trimmed.startsWith('data:')) {
    jsonStr = trimmed.slice(5).trim();
  } else if (trimmed.startsWith('event:')) {
    return null;
  }

  if (jsonStr === '[DONE]') {
    return { text: '', reasoning: '', done: true };
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (protocol === 'anthropic') {
    const type = data.type as string | undefined;
    if (type === 'content_block_delta') {
      const delta = data.delta as Record<string, unknown> | undefined;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
        return { text: delta.text, reasoning: '' };
      }
      if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        return { text: '', reasoning: delta.thinking };
      }
    }
    if (type === 'message_stop') return { text: '', reasoning: '', done: true };
    if (type === 'message_delta' || type === 'message_start') {
      const msgUsage = ((data.message as Record<string, unknown> | undefined)?.usage ||
        data.usage) as { input_tokens?: number; output_tokens?: number } | undefined;
      if (msgUsage && (msgUsage.input_tokens || msgUsage.output_tokens)) {
        return {
          text: '',
          reasoning: '',
          usage: {
            inputTokens: msgUsage.input_tokens || 0,
            outputTokens: msgUsage.output_tokens || 0,
          },
        };
      }
    }
    return null;
  }

  if (protocol === 'gemini') {
    const candidates = data.candidates as Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }> | undefined;
    const parts = candidates?.[0]?.content?.parts || [];
    let text = '';
    let reasoning = '';
    for (const part of parts) {
      if (typeof part.text !== 'string') continue;
      if (part.thought) reasoning += part.text;
      else text += part.text;
    }
    const um = data.usageMetadata as
      | { promptTokenCount?: number; candidatesTokenCount?: number }
      | undefined;
    const usage = um
      ? {
          inputTokens: um.promptTokenCount || 0,
          outputTokens: um.candidatesTokenCount || 0,
        }
      : undefined;
    if (text || reasoning || usage) {
      return usage ? { text, reasoning, usage } : { text, reasoning };
    }
    // New Interactions stream deltas (tolerant variants).
    const deltaRec =
      data.delta && typeof data.delta === 'object'
        ? (data.delta as Record<string, unknown>)
        : data;
    const deltaText =
      typeof deltaRec.text === 'string'
        ? deltaRec.text
        : typeof data.output_text === 'string'
          ? data.output_text
          : typeof data.content === 'string'
            ? data.content
            : '';
    if (deltaText) {
      const isThought = /thought|reason/i.test(String(data.type || ''));
      return { text: isThought ? '' : deltaText, reasoning: isThought ? deltaText : '' };
    }
    if (/completed|done|turn\.end/i.test(String(data.type || ''))) {
      return { text: '', reasoning: '', done: true };
    }
    return null;
  }

  // OpenAI-compatible SSE delta
  const choices = data.choices as Array<{
    delta?: { content?: string; reasoning_content?: string; reasoning?: string };
    message?: { content?: string; reasoning_content?: string; reasoning?: string };
  }> | undefined;
  const oaiUsage = data.usage as
    | { prompt_tokens?: number; completion_tokens?: number }
    | undefined;
  const first = choices?.[0];
  const delta = first?.delta || first?.message;
  if (!delta && !oaiUsage) return null;

  const result: ParsedDelta = {
    text: typeof delta?.content === 'string' ? delta.content : '',
    reasoning:
      typeof delta?.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta?.reasoning === 'string'
          ? delta.reasoning
          : '',
  };
  if (oaiUsage && (oaiUsage.prompt_tokens || oaiUsage.completion_tokens)) {
    result.usage = {
      inputTokens: oaiUsage.prompt_tokens || 0,
      outputTokens: oaiUsage.completion_tokens || 0,
    };
  }
  return result;
}

/** Extracts text from the new Gemini Interactions response shape (tolerant to variants). */
export function extractInteractionsResponse(data: Record<string, unknown>): {
  content: string;
  reasoning: string;
} {
  const texts: string[] = [];
  const reasoning: string[] = [];
  const seen = new Set<string>();

  const push = (value: unknown, bucket: string[] = texts) => {
    if (typeof value !== 'string') return;
    const clean = value.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    bucket.push(clean);
  };

  const visit = (node: unknown, depth = 0) => {
    if (depth > 4 || node == null) return;
    if (typeof node === 'string') {
      push(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    const rec = node as Record<string, unknown>;
    const type = typeof rec.type === 'string' ? rec.type : '';
    const isThought = /thought|reason/i.test(type);
    for (const key of ['text', 'output_text', 'delta', 'content', 'response', 'output']) {
      const value = rec[key];
      if (typeof value === 'string') {
        push(value, isThought ? reasoning : texts);
      } else if (value && typeof value === 'object') {
        visit(value, depth + 1);
      }
    }
    if (Array.isArray(rec.outputs)) visit(rec.outputs, depth + 1);
    if (Array.isArray(rec.content)) visit(rec.content, depth + 1);
    if (Array.isArray(rec.steps)) visit(rec.steps, depth + 1);
    if (rec.output && typeof rec.output === 'object') visit(rec.output, depth + 1);
  };

  visit(data);
  return { content: texts.join('\n').trim(), reasoning: reasoning.join('\n').trim() };
}

/** Returns a readable API error when a body actually contains an error object (no silent OK). */
export function extractApiErrorFromBody(
  rawBody: string
): { status: number; message: string } | null {
  if (!rawBody || !rawBody.trim().startsWith('{')) return null;
  try {
    const data = JSON.parse(rawBody) as {
      error?: { code?: number; status?: string; message?: string } | string;
      message?: string;
    };
    if (!data || !data.error) return null;
    if (typeof data.error === 'string') return { status: 400, message: data.error };
    const status = Number(data.error.code) || 400;
    const message =
      [data.error.status, data.error.message].filter(Boolean).join(' · ') || 'API error';
    return { status, message };
  } catch {
    return null;
  }
}

export function formatNonStreamJsonResponse(
  rawBody: string,
  protocol: CatalogProvider['protocol']
): { content: string; reasoning: string } {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return { content: rawBody, reasoning: '' };
  }

  if (protocol === 'anthropic') {
    const blocks = (data.content as Array<{ type?: string; text?: string; thinking?: string }>) || [];
    let content = '';
    let reasoning = '';
    for (const b of blocks) {
      if (b.type === 'thinking' && b.thinking) reasoning += b.thinking;
      if (b.type === 'text' && b.text) content += b.text;
    }
    return { content, reasoning };
  }

  if (protocol === 'gemini') {
    // 1) New Interactions API shape (tolerant).
    const interactions = extractInteractionsResponse(data);
    if (interactions.content || interactions.reasoning) {
      return interactions;
    }
    // 2) Legacy generateContent shape kept for compatibility.
    const candidates = data.candidates as Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }> | undefined;
    const parts = candidates?.[0]?.content?.parts || [];
    let content = '';
    let reasoning = '';
    for (const p of parts) {
      if (!p.text) continue;
      if (p.thought) reasoning += p.text;
      else content += p.text;
    }
    return { content, reasoning };
  }

  if (protocol === 'search') {
    const answer = typeof data.answer === 'string' ? `${data.answer}\n\n` : '';
    const results = (data.results || data.data || []) as Array<{
      title?: string;
      url?: string;
      content?: string;
      text?: string;
      description?: string;
    }>;
    const formatted = results
      .map((r, i) => {
        const title = r.title || r.url || `Result ${i + 1}`;
        const snippet = r.content || r.text || r.description || '';
        return `### ${i + 1}. [${title}](${r.url || '#'})\n${snippet.slice(0, 420)}`;
      })
      .join('\n\n');
    return { content: `${answer}${formatted || rawBody}`.trim(), reasoning: '' };
  }

  const choices = data.choices as Array<{
    message?: { content?: string; reasoning_content?: string };
  }> | undefined;
  const msg = choices?.[0]?.message;
  const content = msg?.content || '';
  const reasoning = msg?.reasoning_content || '';
  return { content, reasoning };
}

function shouldRotateOrFallbackStatus(status: number): boolean {
  return status === 429 || status === 402 || status === 503 || status === 529;
}

export function isPermissionOrAuthError(status: number, message: string): boolean {
  if (status === 401 || status === 403) return true;
  return /\b(permission\s+denied|PERMISSION_DENIED|access\s+denied|forbidden|not\s+authorized|service\s+disabled|service\s+is\s+disabled|api[_ ]key[_ ]?(invalid|not[_ ]valid|blocked|expired)|consumer.*suspended)\b/i.test(
    message
  );
}

export function isNetworkConnectionError(err: unknown, message: string): boolean {
  if (err instanceof TypeError) return true;
  return /\b(unable to resolve host|unknownhostexception|software caused connection abort|socketexception|sockettimeoutexception|connection reset|broken pipe|eofexception|failed to connect|failed to fetch|load failed|econnrefused|econnreset|econnaborted|enotfound|etimedout|err_network_changed|err_internet_disconnected|err_connection_aborted|network\s*(error|request failed)|socket hang up)\b/i.test(
    message
  );
}

export function isMobileOrNonDesktopRuntime(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile|wv\b/i.test(ua)) return true;
  }
  return false;
}

export function isLocalhostOrLocalOllamaEndpoint(
  provider: CatalogProvider,
  config?: ProviderConfig,
  directUrl?: string
): boolean {
  const url = (directUrl || config?.customBaseUrl || provider.api || '').trim().toLowerCase();
  const id = provider.id.toLowerCase();
  const isExplicitLocalProvider =
    id === 'ollama-local' ||
    id === 'local-ollama' ||
    id === 'free-preset:local-ollama' ||
    id === 'lmstudio' ||
    id === 'local-lmstudio' ||
    id === 'free-preset:local-lmstudio';
  if (isExplicitLocalProvider) return true;
  if (!url) return false;
  if (/(^|\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])([:/]|$)/i.test(url)) return true;
  if (/:(11434|1234)\b/.test(url)) return true;
  if (/\bollama\b/i.test(id) && !id.includes('cloud') && !url.includes('ollama.com')) return true;
  return false;
}

function extractReadableError(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      error?: { message?: string } | string;
      message?: string;
      detail?: string;
    };
    const msg =
      (typeof parsed.error === 'object' ? parsed.error?.message : parsed.error) ||
      parsed.message ||
      parsed.detail;
    if (msg) return `HTTP ${status}: ${msg}`;
  } catch {
    // Plain text error body
  }
  return `HTTP ${status}: ${body.slice(0, 200) || 'Request failed'}`;
}

async function executeStreamingTransport(
  spec: RequestSpec,
  signal: AbortSignal,
  onDelta: (delta: ParsedDelta) => void,
  providerName = 'AI Provider',
  timeoutMs = FIRST_RESPONSE_TIMEOUT_MS
): Promise<void> {
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const attemptController = new AbortController();
  let timedOut = false;
  let receivedFirstActivity = false;
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  let nativeAbortHandle: (() => void) | null = null;

  const armWatchdog = (ms: number) => {
    if (watchdogTimer) clearTimeout(watchdogTimer);
    watchdogTimer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
      nativeAbortHandle?.();
    }, ms);
  };

  const markActivity = () => {
    receivedFirstActivity = true;
    armWatchdog(STREAM_IDLE_TIMEOUT_MS);
  };

  const onParentAbort = () => {
    attemptController.abort();
    nativeAbortHandle?.();
  };
  signal.addEventListener('abort', onParentAbort, { once: true });
  armWatchdog(timeoutMs);

  const cleanupTransportTimers = () => {
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
    signal.removeEventListener('abort', onParentAbort);
  };

  try {
    // 1. Native Android streaming plugin when inside APK (zero WebView CORS limits + live SSE)
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeAiHttp')) {
      const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      let buffer = '';
      let settled = false;

      await new Promise<void>((resolve, reject) => {
        const cleanups: Array<() => void> = [];
        const cleanup = () => {
          for (const fn of cleanups) fn();
        };

        nativeAbortHandle = () => {
          NativeAiHttp.abortStream({ requestId }).catch(() => {});
          if (!settled) {
            settled = true;
            cleanup();
            reject(
              timedOut && !signal.aborted
                ? new RequestTimeoutError(providerName, timeoutMs)
                : new DOMException('Aborted', 'AbortError')
            );
          }
        };

        attemptController.signal.addEventListener('abort', nativeAbortHandle, { once: true });
        cleanups.push(() => attemptController.signal.removeEventListener('abort', nativeAbortHandle!));

        Promise.all([
          NativeAiHttp.addListener('streamChunk', (ev) => {
            if (ev.requestId !== requestId || !ev.chunk) return;
            markActivity();
            buffer += ev.chunk;
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              const parsed = parseSsePayloadLine(line, spec.protocol);
              if (parsed) onDelta(parsed);
            }
          }),
          NativeAiHttp.addListener('streamDone', (ev) => {
            if (ev.requestId !== requestId || settled) return;
            settled = true;
            if (buffer.trim()) {
              const apiError = extractApiErrorFromBody(buffer);
              if (apiError) {
                cleanup();
                reject(
                  new HttpStatusError(
                    apiError.status,
                    `HTTP ${apiError.status}: ${apiError.message}`,
                    null,
                    buffer
                  )
                );
                return;
              }
              const parsed = parseSsePayloadLine(buffer, spec.protocol);
              if (parsed) {
                onDelta(parsed);
              } else if (!buffer.trim().startsWith('data:')) {
                const single = formatNonStreamJsonResponse(buffer, spec.protocol);
                onDelta({ text: single.content, reasoning: single.reasoning, done: true });
              }
            }
            cleanup();
            resolve();
          }),
          NativeAiHttp.addListener('streamError', (ev) => {
            if (ev.requestId !== requestId || settled) return;
            settled = true;
            cleanup();
            if (timedOut && !signal.aborted) {
              reject(new RequestTimeoutError(providerName, timeoutMs));
              return;
            }
            const status = ev.status || 500;
            const retryAfter = ev.headers?.['retry-after'] || ev.headers?.['Retry-After'] || null;
            reject(
              new HttpStatusError(
                status,
                extractReadableError(status, ev.error || ''),
                retryAfter,
                ev.error || ''
              )
            );
          }),
        ])
          .then((handles) => {
            for (const h of handles) cleanups.push(() => h.remove().catch(() => {}));
            return NativeAiHttp.startStream({
              requestId,
              url: spec.url,
              method: spec.method,
              headers: spec.headers,
              body: spec.body,
            });
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              cleanup();
              reject(err);
            }
          });
      });
      return;
    }

    // 2. Standard browser fetch + ReadableStream SSE with 9.5s first-byte timeout
    try {
      const response = await fetch(spec.url, {
        method: spec.method,
        headers: spec.headers,
        body: spec.method === 'POST' ? spec.body : undefined,
        signal: attemptController.signal,
      });

      markActivity();

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new HttpStatusError(
          response.status,
          extractReadableError(response.status, errorText),
          response.headers.get('retry-after'),
          errorText
        );
      }

      const contentType = response.headers.get('content-type') || '';
      if (!response.body || (!contentType.includes('text/event-stream') && spec.protocol === 'search')) {
        const raw = await response.text();
        const parsed = formatNonStreamJsonResponse(raw, spec.protocol);
        onDelta({ text: parsed.content, reasoning: parsed.reasoning, done: true });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let gotSseData = false;
      let rawFallback = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        markActivity();
        const chunk = decoder.decode(value, { stream: true });
        rawFallback += chunk;
        buffer += chunk;

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim().startsWith('data:')) gotSseData = true;
          const parsed = parseSsePayloadLine(line, spec.protocol);
          if (parsed) onDelta(parsed);
        }
      }

      if (buffer.trim()) {
        const parsed = parseSsePayloadLine(buffer, spec.protocol);
        if (parsed) {
          gotSseData = true;
          onDelta(parsed);
        }
      }

      if (!gotSseData && rawFallback.trim()) {
        const apiError = extractApiErrorFromBody(rawFallback);
        if (apiError) {
          throw new HttpStatusError(
            apiError.status,
            `HTTP ${apiError.status}: ${apiError.message}`,
            null,
            rawFallback
          );
        }
        const single = formatNonStreamJsonResponse(rawFallback, spec.protocol);
        if (single.content || single.reasoning) {
          onDelta({ text: single.content, reasoning: single.reasoning, done: true });
        }
      }
    } catch (err) {
      if (timedOut && !signal.aborted) {
        throw new RequestTimeoutError(
          providerName,
          receivedFirstActivity ? STREAM_IDLE_TIMEOUT_MS : timeoutMs
        );
      }
      // 3. Native CapacitorHttp fallback if native fetch hit CORS without NativeAiHttp
      if (
        Capacitor.isNativePlatform() &&
        !(err instanceof HttpStatusError) &&
        !(err instanceof RequestTimeoutError) &&
        !signal.aborted &&
        (err as Error).name !== 'AbortError'
      ) {
        const nonStreamBody = JSON.parse(spec.body) as Record<string, unknown>;
        if ('stream' in nonStreamBody) nonStreamBody.stream = false;
        const urlWithoutSse = spec.url.replace(':streamGenerateContent?alt=sse', ':generateContent');
        armWatchdog(timeoutMs);
        const res = await Promise.race([
          CapacitorHttp.request({
            url: urlWithoutSse,
            method: spec.method,
            headers: spec.headers,
            data: nonStreamBody,
            connectTimeout: timeoutMs,
            readTimeout: timeoutMs,
          }),
          new Promise<never>((_, reject) => {
            attemptController.signal.addEventListener(
              'abort',
              () =>
                reject(
                  timedOut && !signal.aborted
                    ? new RequestTimeoutError(providerName, timeoutMs)
                    : new DOMException('Aborted', 'AbortError')
                ),
              { once: true }
            );
          }),
        ]);
        if (res.status >= 400) {
          const bodyStr = typeof res.data === 'string' ? res.data : JSON.stringify(res.data || {});
          throw new HttpStatusError(
            res.status,
            extractReadableError(res.status, bodyStr),
            res.headers?.['retry-after'] || res.headers?.['Retry-After'] || null,
            bodyStr
          );
        }
        const raw = typeof res.data === 'string' ? res.data : JSON.stringify(res.data || {});
        const apiError = extractApiErrorFromBody(raw);
        if (apiError) {
          throw new HttpStatusError(
            apiError.status,
            `HTTP ${apiError.status}: ${apiError.message}`,
            null,
            raw
          );
        }
        const parsed = formatNonStreamJsonResponse(raw, spec.protocol);
        onDelta({ text: parsed.content, reasoning: parsed.reasoning, done: true });
        return;
      }
      throw err;
    }
  } finally {
    cleanupTransportTimers();
  }
}

export function isDirectChatQaPrompt(
  promptText: string,
  mode: ComposerMode,
  hasCodeOrWorkspaceRequest = false
): boolean {
  if (mode !== 'chat') return false;
  const clean = promptText.trim();
  if (!clean) return false;
  if (hasCodeOrWorkspaceRequest) return false;
  if (/<<<FILE\s+path=|\b(refactor codebase|multi-?file|create repository|generate apk)\b/i.test(clean)) {
    return false;
  }
  return true;
}

export function buildDirectChatQaSystemPrompt(
  appLanguage: AppLanguage = 'hinglish',
  translateRepliesWithAi = true
): string {
  const langLine =
    translateRepliesWithAi !== false && appLanguage === 'hi'
      ? 'Reply clearly and naturally in simple Hindi (Devanagari).'
      : translateRepliesWithAi !== false && appLanguage === 'hinglish'
        ? 'Reply clearly and naturally in conversational Hinglish (or match the user language if pure English).'
        : 'Reply clearly and directly in concise English.';

  return [
    'You are Clone X Pro, a helpful, fast, accurate AI assistant.',
    'Answer normal questions directly in plain text/markdown without IDE boilerplate or 11-agent file templates.',
    langLine,
    'Speak like a friendly human: conversational, warm and crisp Hinglish/Hindi (bolchaal ki bhasha, never robotic or kitabi Hindi). Lead with the main answer in the first line, then keep details short.',
  ].join(' ');
}

export function getRecommendedDefaultModelId(
  providerId: string,
  provider?: CatalogProvider
): string {
  const rec = RECOMMENDED_DEFAULT_MODELS[providerId];
  if (rec) {
    if (!provider || provider.id === 'pollinations' || providerId === 'deepseek') {
      return rec;
    }
    if (provider.models.some((m) => m.id === rec)) {
      return rec;
    }
  }
  return provider?.models.find((m) => m.free)?.id || provider?.models[0]?.id || rec || 'openai';
}

export type TaskComplexityClass = 'fast' | 'complex';

export function classifyTaskComplexity(
  promptText: string,
  mode: ComposerMode = 'chat',
  attachedImagesCount = 0
): TaskComplexityClass {
  if (
    mode === 'agent-pipeline' ||
    mode === 'clone-app' ||
    mode === 'plan' ||
    mode === 'fix-code' ||
    attachedImagesCount > 0
  ) {
    return 'complex';
  }
  const clean = promptText.trim();
  if (clean.length > 340) return 'complex';
  if (
    /(\b(architect|architecture|multi-?file|full[- ]?stack|refactor|deep debug|build app|create app|flutter|capacitor|android|database|schema|migration|ci\/cd|pipeline|stack trace|<<<FILE)\b|\b(app banao|game banao|clone karo)\b)/i.test(
      clean
    )
  ) {
    return 'complex';
  }
  return 'fast';
}

function isProviderHealthyForSmartRoute(
  provider: CatalogProvider | undefined,
  config: ProviderConfig | undefined
): boolean {
  if (!provider) return false;
  if (isProviderSessionBlocked(provider.id)) return false;
  const cd = getRouteCooldownEntry(`provider:${provider.id}`);
  if (cd) return false;
  if (config?.authMode === 'sign_in' && config.oauthToken?.trim()) return true;
  const keys = (config?.keys || []).filter((k) => k.enabled && k.key.trim());
  if (keys.length === 0) return false;
  return getHealthyKeys(keys).length > 0;
}

/**
 * Task-based Smart Router:
 * - Fast chat / quick edits / explanations -> Groq (llama-3.3-70b-versatile) when configured
 * - Complex architecture / multi-file builds / debugging -> Gemini 2.5 Flash or DeepSeek when configured
 * Falls back cleanly to the active primary selection if specialized providers aren't connected.
 */
export function selectSmartRouteTarget(params: {
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  promptText: string;
  mode?: ComposerMode;
  attachedImagesCount?: number;
}): {
  providerId: string;
  modelId: string;
  taskClass: TaskComplexityClass;
  routeLabel?: string;
} {
  const {
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    promptText,
    mode = 'chat',
    attachedImagesCount = 0,
  } = params;

  const taskClass = classifyTaskComplexity(promptText, mode, attachedImagesCount);
  if (settings.smartRoutingEnabled === false) {
    return { providerId: primaryProviderId, modelId: primaryModelId, taskClass };
  }

  // Code/app generation pool: strong coding models only (Groq -> OpenRouter -> Gemini -> ...),
  // never a tiny chat-only model.
  if (mode === 'agent-pipeline' || mode === 'clone-app' || mode === 'fix-code') {
    const codingOrder = ['groq', 'openrouter', 'google', 'deepseek', 'huggingface'];
    for (const providerId of codingOrder) {
      const provider = providersById[providerId];
      const cfg = configs[providerId];
      if (!isProviderHealthyForSmartRoute(provider, cfg)) continue;
      const modelId =
        pickCodingModel({
          providerId,
          models: [...(cfg?.discoveredModels || []), ...(provider?.models || [])],
          currentModelId: cfg?.selectedModelId,
        }) || cfg?.selectedModelId;
      if (modelId && !isBlockedForCodeGeneration(modelId)) {
        return {
          providerId,
          modelId,
          taskClass,
          routeLabel: `Coding Pool → ${provider!.name} · ${modelId}`,
        };
      }
    }
  }

  if (taskClass === 'fast') {
    const groqProvider = providersById.groq;
    const groqConfig = configs.groq;
    if (isProviderHealthyForSmartRoute(groqProvider, groqConfig)) {
      const configured = groqConfig?.selectedModelId;
      const modelId =
        configured && isChatCapableModelId(configured)
          ? configured
          : 'llama-3.3-70b-versatile';
      return {
        providerId: 'groq',
        modelId,
        taskClass,
        routeLabel: 'Smart Route → Groq Instant',
      };
    }
  } else {
    const geminiProvider = providersById.google;
    const geminiConfig = configs.google;
    if (isProviderHealthyForSmartRoute(geminiProvider, geminiConfig)) {
      const chosen = geminiConfig?.selectedModelId;
      const modelId =
        chosen && /gemini-2\.5|gemini-3/i.test(chosen) && isChatCapableModelId(chosen)
          ? chosen
          : 'gemini-4-hydrogen';
      return {
        providerId: 'google',
        modelId,
        taskClass,
        routeLabel: 'Smart Route → Gemini 2.5 Architect',
      };
    }

    const deepseekProvider = providersById.deepseek;
    const deepseekConfig = configs.deepseek;
    if (isProviderHealthyForSmartRoute(deepseekProvider, deepseekConfig)) {
      const chosen = deepseekConfig?.selectedModelId;
      const modelId =
        settings.thinkingLevel === 'high' && mode === 'plan'
          ? 'deepseek-reasoner'
          : chosen && isChatCapableModelId(chosen)
            ? chosen
            : 'deepseek-chat';
      return {
        providerId: 'deepseek',
        modelId,
        taskClass,
        routeLabel: 'Smart Route → DeepSeek Architect',
      };
    }
  }

  // A saved Gemini key must never be bypassed by the keyless free proxy.
  if (primaryProviderId === 'pollinations') {
    const geminiProvider = providersById.google;
    const geminiConfig = configs.google;
    if (isProviderHealthyForSmartRoute(geminiProvider, geminiConfig)) {
      const chosen = geminiConfig?.selectedModelId;
      const modelId =
        chosen && /gemini-(2\.5|3|4)/i.test(chosen)
          ? chosen
          : 'gemini-4-hydrogen';
      return {
        providerId: 'google',
        modelId,
        taskClass,
        routeLabel: 'Smart Route → Gemini (saved key)',
      };
    }
  }

  return { providerId: primaryProviderId, modelId: primaryModelId, taskClass };
}

export function computeLiveStatusPhase(params: {
  rawContent: string;
  reasoning: string;
  retryingNetworkAttempt?: number;
  isCodeTask?: boolean;
}): string {
  const { rawContent, reasoning, retryingNetworkAttempt, isCodeTask } = params;
  if (retryingNetworkAttempt && retryingNetworkAttempt > 0) {
    return `Reconnecting network (retry ${retryingNetworkAttempt}/2)…`;
  }
  if (!rawContent && !reasoning) {
    return isCodeTask ? 'Analyzing project…' : 'Analyzing request…';
  }
  if (reasoning && !rawContent) {
    return 'Planning changes…';
  }
  if (/<<<END_FILE>>>/i.test(rawContent)) {
    return 'Verifying files & imports…';
  }
  if (/<<<FILE|```/i.test(rawContent)) {
    return 'Writing complete code…';
  }
  return isCodeTask ? 'Drafting architecture…' : 'Streaming response…';
}

/** Maps the user's Thinking Effort setting to a concrete reasoning directive for models. */
export function getThinkingEffortDirective(effort?: ThinkingEffort): string {
  switch (effort) {
    case 'low':
      return 'Thinking effort: LOW. Answer directly and briefly; skip deep exploration.';
    case 'medium':
      return 'Thinking effort: MEDIUM. Reason briefly before answering; keep explanations tight.';
    case 'high':
      return 'Thinking effort: HIGH. Think step-by-step: inspect edge cases, imports and failure modes before finalizing.';
    case 'extra-high':
      return 'Thinking effort: EXTRA HIGH. Exhaustively reason through architecture, edge cases, security and performance; self-check every file before emitting it.';
    default:
      return '';
  }
}

export interface SendChatParams {
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  messages: ChatMessage[];
  systemPromptOverride?: string;
  directChatQa?: boolean;
  /** Optional hard cap for this call (used by chunked plan/build steps). */
  maxTokensOverride?: number;
  signal: AbortSignal;
  onModelAutoSwitched?: (providerId: string, modelId: string) => void;
  onUpdateConfig: (providerId: string, updater: (prev: ProviderConfig) => ProviderConfig) => void;
  onProgress: (patch: {
    content: string;
    reasoning: string;
    statusPhase?: string;
    providerId: string;
    providerName: string;
    modelId: string;
    isFree?: boolean;
    keyLabel?: string;
    switchBadge?: string;
    fallbackNotices: string[];
  }) => void;
}

export type AutoFailoverRequest = SendChatParams;

export interface AutoFailoverResult {
  content: string;
  reasoning: string;
  providerId: string;
  providerName: string;
  modelId: string;
  isFree: boolean;
  keyLabel?: string;
  switchBadge?: string;
  latencyMs: number;
  usage: TokenUsageStats;
  fallbackNotices: string[];
}

let requestQueueTail: Promise<void> = Promise.resolve();

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = requestQueueTail.then(fn, fn);
  requestQueueTail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

interface FailoverCandidate {
  provider: CatalogProvider;
  config?: ProviderConfig;
  modelId: string;
  directKey?: string;
  tier: 'primary' | 'configured' | 'keyless_preset';
  cooldownKey: string;
  isFree: boolean;
  isKeyless: boolean;
  usesOAuth: boolean;
  isPollinationsKeyless: boolean;
}

function createFailoverCandidate(params: {
  provider: CatalogProvider;
  config?: ProviderConfig;
  modelId: string;
  directKey?: string;
  tier: FailoverCandidate['tier'];
}): FailoverCandidate {
  const { provider, config, modelId, directKey, tier } = params;
  const isFree =
    Boolean(provider.freeTier) ||
    Boolean(provider.models.find((m) => m.id === modelId)?.free) ||
    config?.authMode === 'keyless';
  const usesOAuth = config?.authMode === 'sign_in' && Boolean(config?.oauthToken?.trim());
  const hasKey = Boolean(config?.keys?.some((k) => k.enabled && k.key.trim()));
  const isKeyless =
    !directKey &&
    !usesOAuth &&
    (config?.authMode === 'keyless' ||
      Boolean(config?.allowKeyless) ||
      (!config && !hasKey && provider.authModes.includes('keyless')));
  const isPollinationsRoute =
    provider.id === 'pollinations' ||
    provider.id === 'free-preset:pollinations-free' ||
    provider.api.includes('text.pollinations.ai');
  const isPollinationsKeyless = isPollinationsRoute && isKeyless && !hasKey;
  const cooldownKey = isPollinationsKeyless ? 'endpoint:pollinations' : `provider:${provider.id}`;

  return {
    provider,
    config,
    modelId,
    directKey,
    tier,
    cooldownKey,
    isFree,
    isKeyless,
    usesOAuth,
    isPollinationsKeyless,
  };
}

export function buildAutoFailoverCandidates(params: {
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  rankedPollinations?: string[];
  preferVision?: boolean;
  isMobileBuild?: boolean;
}): FailoverCandidate[] {
  const {
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    rankedPollinations = [DEFAULT_POLLINATIONS_MODEL],
    preferVision = false,
    isMobileBuild = isMobileOrNonDesktopRuntime(),
  } = params;

  const candidates: FailoverCandidate[] = [];
  const seenRoutes = new Set<string>();

  const pushUnique = (cand: FailoverCandidate) => {
    // Never auto-failover to localhost / 127.0.0.1 / local Ollama unless explicitly selected as primary OR explicitly enabled
    if (
      cand.tier !== 'primary' &&
      isLocalhostOrLocalOllamaEndpoint(cand.provider, cand.config) &&
      (isMobileBuild ||
        !settings.allowLocalhostFailover ||
        cand.tier === 'keyless_preset' ||
        !cand.provider.api.toLowerCase().startsWith('https://'))
    ) {
      return;
    }
    const key = `${cand.provider.api || cand.provider.id}::${cand.modelId}`;
    if (seenRoutes.has(key)) return;
    seenRoutes.add(key);
    candidates.push(cand);
  };

  // 1. Primary active user-selected provider (skip non-vision / Pollinations Classic when prompt carries images)
  const primaryProvider = providersById[primaryProviderId];
  if (primaryProvider) {
    const primaryCfg = configs[primaryProvider.id];
    const resolvedPrimaryModel =
      primaryProvider.id === 'pollinations'
        ? pickHealthyPollinationsModel(primaryModelId, rankedPollinations)
        : primaryModelId;
    if (!preferVision || isVisionCapableProviderModel(primaryProvider, resolvedPrimaryModel, primaryCfg)) {
      pushUnique(
        createFailoverCandidate({
          provider: primaryProvider,
          config: primaryCfg,
          modelId: resolvedPrimaryModel,
          tier: 'primary',
        })
      );
    }
  }

  // 2. All other configured & Ready API-key / OAuth / custom providers
  if (settings.autoFallbackProviders !== false) {
    const ecosystemPriority: Record<string, number> = preferVision
      ? {
          google: 10,
          openrouter: 9,
          huggingface: 8,
          groq: 7,
          openai: 6,
          anthropic: 5,
        }
      : {
          google: 100,
          openrouter: 90,
          groq: 80,
          deepseek: 70,
          huggingface: 60,
          mistral: 50,
          nvidia: 40,
          cerebras: 30,
        };

    const configuredEntries = Object.values(configs)
      .filter((cfg) => preferVision || cfg.providerId !== primaryProviderId)
      .map((cfg) => ({ cfg, provider: providersById[cfg.providerId] }))
      .filter((item): item is { cfg: ProviderConfig; provider: CatalogProvider } =>
        Boolean(item.provider)
      )
      .map(({ cfg, provider }) => {
        const enabledKeys = (cfg.keys || []).filter((k) => k.enabled && k.key.trim().length > 0);
        const healthyKeyCount = getHealthyKeys(enabledKeys).length;
        const hasOAuth = cfg.authMode === 'sign_in' && Boolean(cfg.oauthToken?.trim());
        const isUnkeyedPollinations =
          provider.id === 'pollinations' && enabledKeys.length === 0 && !hasOAuth;
        const hasCustomKeyless =
          (cfg.allowKeyless || cfg.authMode === 'keyless') && !isUnkeyedPollinations;
        const readyScore =
          healthyKeyCount > 0 ? 3 : enabledKeys.length > 0 || hasOAuth ? 2 : hasCustomKeyless ? 1 : 0;
        const ecoScore = ecosystemPriority[provider.id] || 0;
        return { cfg, provider, readyScore, ecoScore };
      })
      .filter((item) => item.readyScore > 0)
      .sort((a, b) => b.readyScore - a.readyScore || b.ecoScore - a.ecoScore);

    for (const { cfg, provider } of configuredEntries) {
      if (isLocalhostOrLocalOllamaEndpoint(provider, cfg) && isMobileBuild) continue;
      const visionFallback = preferVision
        ? (provider.id === 'huggingface' ? 'Qwen/Qwen2.5-VL-7B-Instruct:fastest' : undefined) ||
          (provider.id === 'openrouter' ? 'google/gemini-2.0-flash-exp:free' : undefined) ||
          (provider.id === 'groq' ? 'meta-llama/llama-4-scout-17b-16e-instruct' : undefined) ||
          (provider.id === 'google' ? 'gemini-2.5-flash' : undefined) ||
          provider.models.find((m) => m.vision && m.free)?.id ||
          provider.models.find((m) => m.vision)?.id
        : undefined;
      const rawFallbackModel =
        visionFallback ||
        cfg.selectedModelId ||
        getRecommendedDefaultModelId(provider.id, provider);
      if (!rawFallbackModel) continue;
      if (preferVision && !isVisionCapableProviderModel(provider, rawFallbackModel, cfg)) {
        continue;
      }
      const fallbackModel =
        provider.id === 'pollinations'
          ? pickHealthyPollinationsModel(rawFallbackModel, rankedPollinations)
          : rawFallbackModel;
      pushUnique(
        createFailoverCandidate({
          provider,
          config: cfg,
          modelId: fallbackModel,
          tier: 'configured',
        })
      );
    }
  }

  // 3. Other live keyless / free presets & discovered /models candidates (never route images to Pollinations Classic)
  if (!preferVision && (settings.useFreeBuiltInMode || primaryProviderId === 'pollinations')) {
    if (settings.useFreeBuiltInMode) {
      for (const preset of settings.freeEndpointPresets) {
        if (!preset.enabled || !preset.baseUrl.trim()) continue;
        const isPolPreset =
          preset.id === 'pollinations-free' || preset.baseUrl.includes('text.pollinations.ai');
        const presetModel = isPolPreset
          ? pickHealthyPollinationsModel(migrateDeadPollinationsAlias(preset.modelId), rankedPollinations)
          : preset.modelId;
        pushUnique(
          createFailoverCandidate({
            provider: {
              id: `free-preset:${preset.id}`,
              name: preset.name,
              api: preset.baseUrl.trim(),
              exactChatEndpoint: preset.baseUrl.includes('text.pollinations.ai/openai'),
              protocol: 'openai',
              authBadges: ['server login'],
              authModes: ['keyless', 'server_login'],
              env: [],
              doc: '',
              freeTier: true,
              models: [{ id: presetModel, name: presetModel, free: true }],
            },
            config: {
              providerId: `free-preset:${preset.id}`,
              customBaseUrl: preset.baseUrl.trim(),
              authMode: preset.apiKey ? 'key' : 'keyless',
              keys: [],
              rotationMode: 'failover',
              roundRobinIndex: 0,
              allowKeyless: !preset.apiKey,
            },
            modelId: presetModel,
            directKey: preset.apiKey?.trim(),
            tier: 'keyless_preset',
          })
        );
      }
    }

    const polProvider = providersById.pollinations;
    if (polProvider) {
      for (const aliasModel of rankedPollinations) {
        if (!aliasModel || isPollinationsModelInvalid(aliasModel)) continue;
        pushUnique(
          createFailoverCandidate({
            provider: polProvider,
            config: configs.pollinations,
            modelId: aliasModel,
            tier: 'keyless_preset',
          })
        );
      }
    }

    if (settings.autoFallbackProviders !== false && settings.useFreeBuiltInMode) {
      for (const p of Object.values(providersById)) {
        if (p.id === 'pollinations' || p.id === primaryProviderId) continue;
        if (!p.authModes.includes('keyless') || !p.api.trim()) continue;
        if (isLocalhostOrLocalOllamaEndpoint(p, configs[p.id])) continue;
        const m = p.models.find((item) => item.free)?.id || p.models[0]?.id;
        if (!m) continue;
        pushUnique(
          createFailoverCandidate({
            provider: p,
            config: configs[p.id],
            modelId: m,
            tier: 'keyless_preset',
          })
        );
      }
    }
  } else if (preferVision && settings.autoFallbackProviders !== false && settings.useFreeBuiltInMode) {
    // Only allow non-Pollinations presets that explicitly run vision models
    for (const preset of settings.freeEndpointPresets) {
      if (!preset.enabled || !preset.baseUrl.trim()) continue;
      if (preset.baseUrl.includes('text.pollinations.ai') || preset.id === 'pollinations-free') continue;
      if (!/gemini|vl|vision|gpt-4o|claude|llama-4/i.test(preset.modelId)) continue;
      pushUnique(
        createFailoverCandidate({
          provider: {
            id: `free-preset:${preset.id}`,
            name: preset.name,
            api: preset.baseUrl.trim(),
            protocol: 'openai',
            authBadges: ['server login'],
            authModes: ['keyless', 'server_login'],
            env: [],
            doc: '',
            freeTier: true,
            models: [{ id: preset.modelId, name: preset.modelId, free: true, vision: true }],
          },
          config: {
            providerId: `free-preset:${preset.id}`,
            customBaseUrl: preset.baseUrl.trim(),
            authMode: preset.apiKey ? 'key' : 'keyless',
            keys: [],
            rotationMode: 'failover',
            roundRobinIndex: 0,
            allowKeyless: !preset.apiKey,
          },
          modelId: preset.modelId,
          directKey: preset.apiKey?.trim(),
          tier: 'keyless_preset',
        })
      );
    }
  }

  return candidates;
}

export function executeWithAutoFailover(
  request: AutoFailoverRequest
): Promise<AutoFailoverResult> {
  return runSerialized(() => executeWithAutoFailoverInternal(request));
}

export function sendChatWithRotation(params: SendChatParams): Promise<AutoFailoverResult> {
  return executeWithAutoFailover(params);
}

async function executeWithAutoFailoverInternal(
  request: AutoFailoverRequest
): Promise<AutoFailoverResult> {
  const {
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    messages,
    systemPromptOverride,
    directChatQa,
    maxTokensOverride,
    signal,
    onModelAutoSwitched,
    onUpdateConfig,
    onProgress,
  } = request;

  const startedAt = Date.now();
  const notices: string[] = [];
  const primaryProvider = providersById[primaryProviderId];
  const primaryDisplayName = primaryProvider?.name || primaryProviderId;

  const embeddedSystemMemory = messages
    .filter((m) => m.role === 'system' && m.content.trim())
    .map((m) => m.content.trim())
    .join('\n\n');
  const mergedSystemPrompt = [systemPromptOverride ?? settings.systemPrompt, embeddedSystemMemory]
    .filter(Boolean)
    .join('\n\n');

  const rawHistory: MultimodalChatEntry[] = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
      imageAttachments: m.imageAttachments,
    }));
  const chatHistory = pruneConversationHistory(rawHistory);
  const preferVision = rawHistory.some((m) => (m.imageAttachments?.length || 0) > 0);

  await startNativeAiKeepAlive(`Clone X Pro • ${primaryDisplayName}`);
  try {

  const needsDiscovery =
    !preferVision &&
    (primaryProviderId === 'pollinations' ||
      settings.useFreeBuiltInMode ||
      Boolean(configs.pollinations));
  const discovery = needsDiscovery
    ? await discoverLivePollinationsModels(false).catch(() => ({
        fetchedAt: Date.now(),
        models: [],
        rankedCandidates: [DEFAULT_POLLINATIONS_MODEL],
      }))
    : { fetchedAt: Date.now(), models: [], rankedCandidates: [DEFAULT_POLLINATIONS_MODEL] };

  const candidates = buildAutoFailoverCandidates({
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    rankedPollinations: discovery.rankedCandidates,
    preferVision,
  });

  if (preferVision && candidates.length === 0) {
    throw new Error(
      'No Vision API key connected for photo/video analysis. Connect a free Gemini AI Studio, OpenRouter (:free), or Hugging Face token in Accounts — or tap "Generate Image" to recreate or enhance artwork.'
    );
  }

  if (candidates.length === 0) {
    throw new Error(
      'No AI provider is ready. Connect a provider in Accounts (or enable Free Endpoints) and tap Retry.'
    );
  }

  let lastError: Error | null = null;
  let refreshedLivePollinations = false;
  const healedProviders = new Set<string>();
  let nonRateLimitFailureCount = 0;
  const rateLimitEntries: Array<{ providerName: string; remainingMs: number }> = [];
  const providerFailureReasons = new Map<string, string>();
  const recordProviderFailure = (pName: string, shortReason: string) => {
    const shortName = formatShortProviderName(pName);
    if (!providerFailureReasons.has(shortName)) {
      providerFailureReasons.set(shortName, shortReason);
    }
  };
  const summarizeAttemptError = (err: unknown, status: number, combinedMsg: string): string => {
    if (isPermissionOrAuthError(status, combinedMsg)) {
      const detail = parseGoogleApiErrorDetail(combinedMsg);
      const meta =
        err instanceof HttpStatusError
          ? [
              err.modelId ? `model ${err.modelId}` : '',
              err.authMode ? `auth ${err.authMode}` : '',
              err.keyPrefix ? `key ${err.keyPrefix}` : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : '';
      return `Key/Auth error (${status || 403})${meta ? ` · ${meta}` : ''}${
        detail ? ` · ${detail}` : ''
      } · Tip: key check karein, Generative Language API enable ho, ya OpenRouter try karein`;
    }
    if (status === 429 || status === 402 || isRateLimitLikeMessage(combinedMsg)) {
      return 'Busy (429)';
    }
    if (isModelUnavailableError(status, combinedMsg)) {
      return `Model Unavailable${status ? ` (${status})` : ''}`;
    }
    if (err instanceof RequestTimeoutError) {
      return 'Timed Out';
    }
    if (isNetworkConnectionError(err, combinedMsg)) {
      return 'Network Error';
    }
    const detail = sanitizeUserFacingError(combinedMsg || (err as Error)?.message || '')
      .replace(/^HTTP \d{3}:\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 110);
    return status ? `HTTP ${status}${detail ? ` · ${detail}` : ''}` : detail || 'Failed';
  };

  for (let ci = 0; ci < candidates.length; ci++) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const target = candidates[ci];
    const { provider, config, modelId, cooldownKey, isFree, isKeyless, usesOAuth } = target;

    if (target.isPollinationsKeyless && isPollinationsModelInvalid(modelId)) {
      recordProviderFailure(provider.name, 'No live model');
      if (!refreshedLivePollinations) {
        refreshedLivePollinations = true;
        const fresh = await discoverLivePollinationsModels(true).catch(() => null);
        if (fresh) {
          let addedCount = 0;
          for (const m of fresh.rankedCandidates) {
            if (
              m &&
              !isPollinationsModelInvalid(m) &&
              !candidates.some((c) => c.isPollinationsKeyless && c.modelId === m)
            ) {
              candidates.push(
                createFailoverCandidate({
                  provider,
                  config,
                  modelId: m,
                  tier: 'keyless_preset',
                })
              );
              addedCount += 1;
            }
          }
          if (addedCount === 0) {
            // Every alias was marked bad this session: reset the marks once and give the
            // top-ranked live aliases a fresh chance instead of declaring "No live model".
            clearInvalidPollinationsModels();
            for (const m of fresh.rankedCandidates.slice(0, 2)) {
              if (m && !candidates.some((c) => c.isPollinationsKeyless && c.modelId === m)) {
                candidates.push(
                  createFailoverCandidate({
                    provider,
                    config,
                    modelId: m,
                    tier: 'keyless_preset',
                  })
                );
              }
            }
          }
        }
      }
      continue;
    }

    // Immediate (<1ms) skip if this provider/route is already cooling down in memory
    const activeCooldown = getRouteCooldownEntry(cooldownKey);
    if (activeCooldown) {
      const remMs = Math.max(1_000, activeCooldown.until - Date.now());
      if (activeCooldown.kind === 'rate_limit') {
        rateLimitEntries.push({ providerName: provider.name, remainingMs: remMs });
        recordProviderFailure(provider.name, 'Busy (429)');
      } else {
        nonRateLimitFailureCount++;
        recordProviderFailure(
          provider.name,
          /permission|denied/i.test(activeCooldown.reason)
            ? 'Invalid/Restricted Key (403)'
            : activeCooldown.reason
        );
      }
      continue;
    }

    const switchedFromPrimary =
      provider.id !== primaryProviderId || modelId !== primaryModelId;
    const baseSwitchBadge = switchedFromPrimary
      ? buildSwitchBadge({
          fromProviderName: primaryDisplayName,
          toProviderName: provider.name,
          toModelId: modelId,
          toIsFree: isFree,
        })
      : undefined;
    const lastFailureReason = Array.from(providerFailureReasons.values()).slice(-1)[0];
    const switchBadge =
      baseSwitchBadge && lastFailureReason
        ? `${baseSwitchBadge} · ${lastFailureReason.slice(0, 48)}`
        : baseSwitchBadge;
    if (switchBadge) {
      executionStore.emit({
        phase: 'ROUTE',
        status: 'warn',
        message: `Switch → ${provider.name} · ${modelId} · reason: ${
          lastFailureReason || 'failover'
        }`,
        provider: provider.name,
        model: modelId,
        meta: { from: primaryDisplayName, reason: lastFailureReason || 'failover' },
      });
    }

    if (usesOAuth || isKeyless || target.directKey) {
      const token = target.directKey || (usesOAuth ? config?.oauthToken?.trim() : undefined);
      const label = usesOAuth
        ? 'OAuth Sign-In'
        : isKeyless
          ? 'FREE • No Key Needed'
          : 'Preset Key';

      if (switchedFromPrimary) {
        onProgress({
          content: '',
          reasoning: '',
          providerId: provider.id,
          providerName: provider.name,
          modelId,
          isFree,
          keyLabel: label,
          switchBadge,
          fallbackNotices: [...notices],
        });
      }

      try {
        const result = await streamSingleAttempt({
          provider,
          config,
          modelId,
          chatHistory,
          systemPrompt: mergedSystemPrompt,
          settings,
          maxTokensOverride,
          authToken: token,
          keyLabel: label,
          isFree,
          switchBadge,
          notices,
          directChatQa,
          signal,
          onProgress,
        });

        if (provider.id === primaryProviderId && modelId !== primaryModelId) {
          onModelAutoSwitched?.(provider.id, modelId);
        } else if (provider.id === 'pollinations' && primaryProviderId === 'pollinations' && modelId !== primaryModelId) {
          onModelAutoSwitched?.('pollinations', modelId);
        }

        clearProviderSessionBlocked(provider.id);
        recordProviderQuotaUsage(provider.id, result.usage.totalTokens);
        if (config) {
          onUpdateConfig(provider.id, (prev) => withVerifiedModel(prev, modelId));
        }
        if (switchBadge) appendActivityLog('AI', 'warn', switchBadge);

        return {
          ...result,
          providerId: provider.id,
          providerName: provider.name,
          modelId,
          isFree,
          keyLabel: label,
          switchBadge,
          latencyMs: Date.now() - startedAt,
          fallbackNotices: notices,
        };
      } catch (err) {
        if ((err as Error).name === 'AbortError' || signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        lastError = err as Error;
        const errStatus = err instanceof HttpStatusError ? err.status : 0;
        const errBody = err instanceof HttpStatusError ? err.responseBody : lastError.message;
        const combinedMsg = `${lastError.message} ${errBody}`;

        if (
          errStatus === 429 ||
          errStatus === 402 ||
          isRateLimitLikeMessage(combinedMsg)
        ) {
          recordProviderFailure(provider.name, 'Busy (429)');
          const retryMs = resolveFreeCooldownMs(
            err instanceof HttpStatusError ? err.retryAfter : null,
            errBody || lastError.message,
            DEFAULT_FAILOVER_COOLDOWN_MS
          );
          markRouteCooldown(cooldownKey, retryMs, provider.name, 'Rate limit', 'rate_limit');
          rateLimitEntries.push({ providerName: provider.name, remainingMs: retryMs });
          notices.push(`${formatShortProviderName(provider.name)} busy → switched immediately`);
          continue;
        }

        if (isInvalidModelError(errStatus, combinedMsg)) {
          if (target.isPollinationsKeyless) {
            markPollinationsModelInvalid(modelId);
            if (!refreshedLivePollinations) {
              refreshedLivePollinations = true;
              const fresh = await discoverLivePollinationsModels(true).catch(() => null);
              if (fresh) {
                for (const m of fresh.rankedCandidates) {
                  if (
                    m &&
                    !isPollinationsModelInvalid(m) &&
                    !candidates.some((c) => c.isPollinationsKeyless && c.modelId === m)
                  ) {
                    candidates.push(
                      createFailoverCandidate({
                        provider,
                        config,
                        modelId: m,
                        tier: 'keyless_preset',
                      })
                    );
                  }
                }
              }
            }
          } else {
            // Self-heal: the selected model is gone/deprecated. Fetch the provider's live model
            // list, persist the best working model, and retry the same provider immediately.
            let healedModelId: string | null = null;
            if (isModelUnavailableError(errStatus, combinedMsg) && !healedProviders.has(provider.id)) {
              healedProviders.add(provider.id);
              try {
                const heal = await healProviderModelSelection({
                  provider,
                  config,
                  failedModelId: modelId,
                  forceRefresh: true,
                });
                if (heal.modelId && heal.modelId !== modelId) {
                  healedModelId = heal.modelId;
                  onUpdateConfig(provider.id, (prev) => ({
                    ...prev,
                    selectedModelId: heal.modelId!,
                    discoveredModels: heal.models.length ? heal.models : prev.discoveredModels,
                    verifiedModelId: undefined,
                    lastModelError: undefined,
                  }));
                  onModelAutoSwitched?.(provider.id, heal.modelId);
                  candidates.splice(
                    ci + 1,
                    0,
                    createFailoverCandidate({
                      provider,
                      config: config
                        ? { ...config, selectedModelId: heal.modelId }
                        : config,
                      modelId: heal.modelId,
                      tier: target.tier,
                    })
                  );
                } else if (config) {
                  onUpdateConfig(provider.id, (prev) =>
                    withModelError(
                      prev,
                      `${heal.reason || `Model ${modelId} unavailable`}${
                        errStatus ? ` (HTTP ${errStatus})` : ''
                      }`
                    )
                  );
                }
              } catch {
                // Discovery failed (offline) — fall through to normal failover
              }
            }
            if (
              isModelUnavailableError(errStatus, combinedMsg) &&
              healedProviders.has(provider.id)
            ) {
              // Healed once already and still unavailable: keep the Ready badge honest.
              onUpdateConfig(provider.id, (prev) =>
                withModelError(
                  prev,
                  `No working model found${errStatus ? ` (last HTTP ${errStatus})` : ''}`
                )
              );
            }
            if (healedModelId) {
              notices.push(
                `${formatShortProviderName(provider.name)} model ${modelId} → ${healedModelId} (auto-healed)`
              );
              continue;
            }
            markRouteCooldown(
              cooldownKey,
              DEFAULT_FAILOVER_COOLDOWN_MS,
              provider.name,
              'Invalid model',
              'unhealthy'
            );
            nonRateLimitFailureCount++;
          }
          notices.push(`${formatShortProviderName(provider.name)} model unavailable → auto-switching`);
          continue;
        }

        const isPermDenied = isPermissionOrAuthError(errStatus, combinedMsg);
        if (isPermDenied && (errStatus === 401 || errStatus === 403)) {
          markProviderSessionBlocked(provider.id);
        }
        if (
          isPermDenied ||
          err instanceof RequestTimeoutError ||
          err instanceof EmptyResponseError ||
          errStatus >= 500 ||
          errStatus === 408 ||
          errStatus === 425 ||
          isNetworkConnectionError(err, combinedMsg)
        ) {
          markRouteCooldown(
            cooldownKey,
            DEFAULT_FAILOVER_COOLDOWN_MS,
            provider.name,
            isPermDenied ? 'Permission denied on service' : sanitizeUserFacingError(lastError.message),
            'unhealthy'
          );
        }
        nonRateLimitFailureCount++;
        recordProviderFailure(provider.name, summarizeAttemptError(err, errStatus, combinedMsg));
        notices.push(
          isPermDenied
            ? `${formatShortProviderName(provider.name)} permission denied → auto-switching`
            : `${formatShortProviderName(provider.name)} unavailable → checking next provider`
        );
        continue;
      }
    }

    // Keyed provider with multi-key rotation inside the same provider before hopping providers
    const enabledKeys = (config?.keys || []).filter((k) => k.enabled && k.key.trim());
    if (enabledKeys.length === 0) {
      lastError = new Error(
        `No API key configured for ${provider.name}. Open "Connect a provider" or enable Free Endpoints.`
      );
      nonRateLimitFailureCount++;
      continue;
    }

    const healthyKeys = getHealthyKeys(enabledKeys);
    if (healthyKeys.length === 0) {
      const earliestKeyUntil = Math.min(
        ...enabledKeys.map((k) => k.cooldownUntil || Date.now() + DEFAULT_FAILOVER_COOLDOWN_MS)
      );
      const remMs = Math.max(1_000, earliestKeyUntil - Date.now());
      markRouteCooldown(cooldownKey, remMs, provider.name, 'All keys cooling down', 'rate_limit');
      rateLimitEntries.push({ providerName: provider.name, remainingMs: remMs });
      recordProviderFailure(provider.name, 'Busy (429)');
      continue;
    }

    if (switchedFromPrimary) {
      onProgress({
        content: '',
        reasoning: '',
        providerId: provider.id,
        providerName: provider.name,
        modelId,
        isFree,
        keyLabel: healthyKeys[0]?.label,
        switchBadge,
        fallbackNotices: [...notices],
      });
    }

    const triedKeyIds = new Set<string>();
    let currentConfig = config!;
    let providerRateLimitedAllKeys = true;
    let healedThisProvider = false;

    while (triedKeyIds.size < healthyKeys.length) {
      const keySelection = selectNextApiKey(currentConfig, triedKeyIds);
      if (!keySelection.entry || keySelection.usedFallbackCooldownKey) break;

      const keyEntry = keySelection.entry;
      triedKeyIds.add(keyEntry.id);

      if (currentConfig.rotationMode === 'round-robin') {
        onUpdateConfig(provider.id, (prev) => ({
          ...prev,
          roundRobinIndex: keySelection.nextRoundRobinIndex,
        }));
      }

      try {
        const result = await streamSingleAttempt({
          provider,
          config: currentConfig,
          modelId,
          chatHistory,
          systemPrompt: mergedSystemPrompt,
          settings,
          maxTokensOverride,
          authToken: keyEntry.key.trim(),
          keyLabel: keyEntry.label || `Key #${triedKeyIds.size}`,
          isFree,
          switchBadge,
          notices,
          directChatQa,
          signal,
          onProgress,
        });

        onUpdateConfig(provider.id, (prev) =>
          withVerifiedModel(
            { ...prev, keys: applyKeySuccess(prev.keys, keyEntry.id) },
            modelId
          )
        );

        clearProviderSessionBlocked(provider.id);
        recordProviderQuotaUsage(provider.id, result.usage.totalTokens);
        if (switchBadge) appendActivityLog('AI', 'warn', switchBadge);

        return {
          ...result,
          providerId: provider.id,
          providerName: provider.name,
          modelId,
          isFree,
          keyLabel: keyEntry.label,
          switchBadge,
          latencyMs: Date.now() - startedAt,
          fallbackNotices: notices,
        };
      } catch (err) {
        if ((err as Error).name === 'AbortError' || signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        lastError = err as Error;
        const errStatus = err instanceof HttpStatusError ? err.status : 0;
        const errBody = err instanceof HttpStatusError ? err.responseBody : lastError.message;

        const combinedKeyMsg = `${lastError.message} ${errBody}`;
        const isPermDenied = isPermissionOrAuthError(errStatus, combinedKeyMsg);
        if (isPermDenied && (errStatus === 401 || errStatus === 403)) {
          markProviderSessionBlocked(provider.id);
        }

        if (
          (err instanceof HttpStatusError && shouldRotateOrFallbackStatus(errStatus)) ||
          isRateLimitLikeMessage(combinedKeyMsg)
        ) {
          recordProviderFailure(provider.name, 'Busy (429)');
          const retryHeader = err instanceof HttpStatusError ? err.retryAfter : null;
          const cooldownMs = resolveFreeCooldownMs(
            retryHeader,
            errBody || lastError.message,
            DEFAULT_FAILOVER_COOLDOWN_MS
          );
          const updatedKeys = applyKeyRateLimit(
            currentConfig.keys,
            keyEntry.id,
            'Rate limit cooldown',
            cooldownMs
          );
          currentConfig = { ...currentConfig, keys: updatedKeys };
          onUpdateConfig(provider.id, (prev) => ({
            ...prev,
            keys: applyKeyRateLimit(prev.keys, keyEntry.id, 'Rate limit cooldown', cooldownMs),
          }));
          notices.push(`${formatShortProviderName(provider.name)} [${keyEntry.label}] busy → rotating`);
          continue;
        }

        providerRateLimitedAllKeys = false;
        recordProviderFailure(provider.name, summarizeAttemptError(err, errStatus, combinedKeyMsg));

        // Self-heal a dead/deprecated model for keyed providers too: fetch the live list,
        // persist the best working model, and retry it immediately instead of burning every key.
        if (isModelUnavailableError(errStatus, combinedKeyMsg)) {
          let healedAndRequeued = false;
          const persistModelError = (msg: string) => {
            onUpdateConfig(provider.id, (prev) => withModelError(prev, msg));
          };
          if (!healedProviders.has(provider.id)) {
            healedProviders.add(provider.id);
            try {
              const heal = await healProviderModelSelection({
                provider,
                config: currentConfig,
                failedModelId: modelId,
                forceRefresh: true,
              });
              if (heal.modelId && heal.modelId !== modelId) {
                onUpdateConfig(provider.id, (prev) => ({
                  ...prev,
                  selectedModelId: heal.modelId!,
                  discoveredModels: heal.models.length ? heal.models : prev.discoveredModels,
                  verifiedModelId: undefined,
                  lastModelError: undefined,
                }));
                onModelAutoSwitched?.(provider.id, heal.modelId);
                candidates.splice(
                  ci + 1,
                  0,
                  createFailoverCandidate({
                    provider,
                    config: { ...currentConfig, selectedModelId: heal.modelId },
                    modelId: heal.modelId,
                    tier: target.tier,
                  })
                );
                notices.push(
                  `${formatShortProviderName(provider.name)} model ${modelId} → ${heal.modelId} (auto-healed)`
                );
                healedAndRequeued = true;
              } else {
                persistModelError(
                  `${heal.reason || `Model ${modelId} unavailable`}${
                    errStatus ? ` (HTTP ${errStatus})` : ''
                  }`
                );
              }
            } catch {
              persistModelError(
                `Model ${modelId} unavailable${errStatus ? ` (HTTP ${errStatus})` : ''}`
              );
            }
          } else {
            // Already healed once in this request and the replacement failed too: stop
            // cycling through dead models, persist the failure and fail over to another provider.
            persistModelError(
              `No working model found${errStatus ? ` (last HTTP ${errStatus})` : ''}`
            );
          }

          if (healedAndRequeued) {
            healedThisProvider = true;
            break;
          }

          markRouteCooldown(
            cooldownKey,
            DEFAULT_FAILOVER_COOLDOWN_MS,
            provider.name,
            'No working model',
            'unhealthy'
          );
          notices.push(
            `${formatShortProviderName(provider.name)} model unavailable → switching provider`
          );
          break;
        }

        onUpdateConfig(provider.id, (prev) => ({
          ...prev,
          keys: prev.keys.map((k) =>
            k.id === keyEntry.id
              ? {
                  ...k,
                  lastError: sanitizeUserFacingError(lastError!.message),
                  ...(isPermDenied ? { cooldownUntil: Date.now() + DEFAULT_FAILOVER_COOLDOWN_MS } : {}),
                }
              : k
          ),
        }));

        if (
          isPermDenied ||
          err instanceof RequestTimeoutError ||
          err instanceof EmptyResponseError ||
          errStatus >= 500 ||
          errStatus === 408 ||
          isNetworkConnectionError(err, combinedKeyMsg)
        ) {
          markRouteCooldown(
            cooldownKey,
            DEFAULT_FAILOVER_COOLDOWN_MS,
            provider.name,
            isPermDenied ? 'Permission denied on service' : sanitizeUserFacingError(lastError.message),
            'unhealthy'
          );
          notices.push(
            isPermDenied
              ? `${formatShortProviderName(provider.name)} permission denied → auto-switching`
              : `${formatShortProviderName(provider.name)} unavailable → switching`
          );
          if (!isPermDenied || triedKeyIds.size >= healthyKeys.length) {
            break;
          }
          continue;
        }
      }
    }

    if (healedThisProvider) {
      // A healed model candidate was queued right after this provider index; retry it instantly.
      continue;
    }

    if (providerRateLimitedAllKeys) {
      markRouteCooldown(
        cooldownKey,
        DEFAULT_FAILOVER_COOLDOWN_MS,
        provider.name,
        'Rate limit',
        'rate_limit'
      );
      rateLimitEntries.push({
        providerName: provider.name,
        remainingMs: getRouteCooldownRemainingMs(cooldownKey) || DEFAULT_FAILOVER_COOLDOWN_MS,
      });
    } else {
      nonRateLimitFailureCount++;
    }
  }

  const failureSummary = Array.from(providerFailureReasons.entries())
    .slice(0, 3)
    .map(([name, reason]) => `${name}: ${reason}`)
    .join(' · ');

  // Only surface countdown timer when every Ready provider in the chain is simultaneously on rate-limit cooldown
  if (rateLimitEntries.length > 0 && nonRateLimitFailureCount === 0) {
    const earliest = [...rateLimitEntries].sort((a, b) => a.remainingMs - b.remainingMs)[0];
    throw new RateLimitCooldownError(
      earliest.providerName,
      earliest.remainingMs,
      failureSummary || undefined
    );
  }

  if (failureSummary) {
    throw new Error(failureSummary);
  }
  if (lastError) {
    throw new Error(sanitizeUserFacingError(lastError.message));
  }
  throw new Error(
    'No AI provider is ready. Connect a provider in Accounts (or enable Free Endpoints) and tap Retry.'
  );
  } finally {
    await stopNativeAiKeepAlive();
  }
}

async function streamSingleAttempt(params: {
  provider: CatalogProvider;
  config?: ProviderConfig;
  modelId: string;
  chatHistory: MultimodalChatEntry[];
  systemPrompt: string;
  settings: AppSettings;
  maxTokensOverride?: number;
  authToken?: string;
  keyLabel?: string;
  isFree?: boolean;
  switchBadge?: string;
  notices: string[];
  directChatQa?: boolean;
  signal: AbortSignal;
  onProgress: SendChatParams['onProgress'];
}): Promise<{ content: string; reasoning: string; usage: TokenUsageStats }> {
  const {
    provider,
    config,
    modelId,
    chatHistory,
    systemPrompt,
    settings,
    maxTokensOverride,
    authToken,
    keyLabel,
    isFree,
    switchBadge,
    notices,
    directChatQa,
    signal,
    onProgress,
  } = params;

  const turboActive = settings.turboMode || settings.speedMode === 'turbo';
  const thinkingInstruction = directChatQa
    ? ''
    : settings.thinkingLevel === 'high'
      ? '\nThink step-by-step carefully before finalizing code or architectural decisions.'
      : settings.thinkingLevel === 'off'
        ? '\nRespond concisely and directly without long preambles.'
        : '';
  const effortInstruction = getThinkingEffortDirective(settings.thinkingEffort);
  const turboInstruction = turboActive
    ? '\n[Turbo Mode] Prioritize concise, direct answers.'
    : '';
  const finalSystemPrompt = `${systemPrompt}${thinkingInstruction}${
    effortInstruction ? `\n${effortInstruction}` : ''
  }${turboInstruction}`.trim();
  const effectiveTemp = turboActive
    ? Math.min(settings.temperature, 0.25)
    : settings.temperature;
  const effectiveMaxTokens =
    maxTokensOverride ??
    (turboActive ? Math.min(settings.maxTokens, 2048) : settings.maxTokens);

  const spec = buildRequestSpec({
    provider,
    config,
    modelId,
    messages: chatHistory,
    systemPrompt: finalSystemPrompt,
    temperature: effectiveTemp,
    maxTokens: effectiveMaxTokens,
    authToken,
    stream: provider.protocol !== 'search',
    includeGeminiThoughts: settings.thinkingLevel !== 'off' && !directChatQa,
  });

  let rawContent = '';
  let explicitReasoning = '';
  let reportedInputTokens = 0;
  let reportedOutputTokens = 0;

  onProgress({
    content: '',
    reasoning: '',
    statusPhase: computeLiveStatusPhase({
      rawContent: '',
      reasoning: '',
      isCodeTask: !directChatQa,
    }),
    providerId: provider.id,
    providerName: provider.name,
    modelId,
    isFree,
    keyLabel,
    switchBadge,
    fallbackNotices: [...notices],
  });

  const NETWORK_BACKOFF_DELAYS_MS = [2000, 5000];
  let retryCount = 0;
  let rateRetryCount = 0;
  let retriedGeminiWithoutThoughts = false;
  let retriedGeminiQueryKey = false;

  while (true) {
    rawContent = '';
    explicitReasoning = '';
    reportedInputTokens = 0;
    reportedOutputTokens = 0;

    const attemptStartedAt = Date.now();
    executionStore.emit({
      phase: 'STREAM',
      status: 'running',
      message: `→ ${provider.name} · ${modelId} · ${spec.url}`,
      provider: provider.name,
      model: modelId,
      meta: { url: spec.url, method: spec.method },
    });

    let totalTimedOut = false;
    const totalAbort = new AbortController();
    const onParentTotalAbort = () => totalAbort.abort();
    signal.addEventListener('abort', onParentTotalAbort, { once: true });
    const totalTimer = setTimeout(() => {
      totalTimedOut = true;
      totalAbort.abort();
    }, TOTAL_REQUEST_TIMEOUT_MS);

    try {
      await executeStreamingTransport(
        spec,
        totalAbort.signal,
        (delta) => {
          if (delta.text) rawContent += delta.text;
          if (delta.reasoning) explicitReasoning += delta.reasoning;
          if (delta.usage) {
            if (delta.usage.inputTokens > 0) reportedInputTokens = delta.usage.inputTokens;
            if (delta.usage.outputTokens > 0) reportedOutputTokens = delta.usage.outputTokens;
          }

          const split = splitThinkingBlocks(rawContent);
          const combinedReasoning = [explicitReasoning, split.reasoning]
            .filter(Boolean)
            .join('\n\n');

          onProgress({
            content: split.content,
            reasoning: combinedReasoning,
            statusPhase: computeLiveStatusPhase({
              rawContent: split.content,
              reasoning: combinedReasoning,
              isCodeTask: !directChatQa,
            }),
            providerId: provider.id,
            providerName: provider.name,
            modelId,
            isFree,
            keyLabel,
            switchBadge,
            fallbackNotices: [...notices],
          });
        },
        provider.name
      );
      executionStore.emit({
        phase: 'STREAM',
        status: 'ok',
        message: `← ${provider.name} · ${modelId} · HTTP 200 · ${
          Date.now() - attemptStartedAt
        }ms · ${rawContent.length + explicitReasoning.length} chars`,
        provider: provider.name,
        model: modelId,
        meta: {
          httpStatus: 200,
          latencyMs: Date.now() - attemptStartedAt,
          bytes: rawContent.length + explicitReasoning.length,
          url: spec.url,
        },
      });
      break;
    } catch (transportErr) {
      if (totalTimedOut && !signal.aborted) {
        executionStore.emit({
          phase: 'ERROR',
          status: 'error',
          message: `${provider.name} · ${modelId} · total request timeout (${Math.round(
            TOTAL_REQUEST_TIMEOUT_MS / 1000
          )}s) → switching provider`,
          provider: provider.name,
          model: modelId,
          meta: { httpStatus: 0, timeoutMs: TOTAL_REQUEST_TIMEOUT_MS, url: spec.url },
        });
        throw new RequestTimeoutError(provider.name, TOTAL_REQUEST_TIMEOUT_MS);
      }
      if ((transportErr as Error).name === 'AbortError' || signal.aborted) {
        throw transportErr;
      }
      const errStatus = transportErr instanceof HttpStatusError ? transportErr.status : 0;
      const errBody =
        transportErr instanceof HttpStatusError
          ? transportErr.responseBody
          : (transportErr as Error).message;
      const combined = `${(transportErr as Error).message} ${errBody}`;

      executionStore.emit({
        phase: 'ERROR',
        status: 'error',
        message: `${provider.name} HTTP ${errStatus || '?'}: ${(errBody || (transportErr as Error).message)
          .replace(/\s+/g, ' ')
          .slice(0, 260)}`,
        provider: provider.name,
        model: modelId,
        meta: { httpStatus: errStatus },
      });

      // Attach Gemini diagnostics so the final Notice shows model / auth mode / key prefix.
      if (transportErr instanceof HttpStatusError && provider.protocol === 'gemini') {
        transportErr.modelId = modelId;
        transportErr.authMode =
          config?.authMode === 'sign_in'
            ? 'oauth'
            : retriedGeminiQueryKey
              ? 'query'
              : 'header';
        if (authToken) transportErr.keyPrefix = maskApiKeyForDiagnostics(authToken);
      }

      // Gemini can reject the optional thinkingConfig with HTTP 400 on some models/keys.
      // Retry once with the minimal generation config instead of failing the provider.
      if (
        provider.protocol === 'gemini' &&
        transportErr instanceof HttpStatusError &&
        transportErr.status === 400 &&
        !retriedGeminiWithoutThoughts &&
        !isPermissionOrAuthError(errStatus, combined)
      ) {
        try {
          const parsedBody = JSON.parse(spec.body) as {
            generationConfig?: Record<string, unknown>;
          };
          if (parsedBody.generationConfig && 'thinkingConfig' in parsedBody.generationConfig) {
            delete parsedBody.generationConfig.thinkingConfig;
            spec.body = JSON.stringify(parsedBody);
            retriedGeminiWithoutThoughts = true;
            onProgress({
              content: '',
              reasoning: '',
              statusPhase: 'Retrying Gemini with minimal config…',
              providerId: provider.id,
              providerName: provider.name,
              modelId,
              isFree,
              keyLabel,
              switchBadge,
              fallbackNotices: [...notices],
            });
            continue;
          }
        } catch {
          // Malformed request body — fall through to normal error handling.
        }
      }

      // Gemini auth fallback: some keys/endpoints reject the x-goog-api-key header.
      // Retry once with ?key= before treating the provider as failed.
      const isAuthRejected =
        errStatus === 401 || errStatus === 403 || isPermissionOrAuthError(errStatus, combined);
      if (
        provider.protocol === 'gemini' &&
        isAuthRejected &&
        authToken &&
        config?.authMode !== 'sign_in' &&
        !retriedGeminiQueryKey
      ) {
        retriedGeminiQueryKey = true;
        delete spec.headers['x-goog-api-key'];
        spec.url += `${spec.url.includes('?') ? '&' : '?'}key=${encodeURIComponent(authToken)}`;
        onProgress({
          content: '',
          reasoning: '',
          statusPhase: 'Retrying Gemini with query key…',
          providerId: provider.id,
          providerName: provider.name,
          modelId,
          isFree,
          keyLabel,
          switchBadge,
          fallbackNotices: [...notices],
        });
        continue;
      }

      // 429 / busy: retry the same route with 2s → 5s backoff only for SHORT bursts
      // (Retry-After <= 6s). Long quotas fail over immediately so a healthy fallback is never delayed.
      const isRateLimited =
        errStatus === 429 ||
        errStatus === 402 ||
        errStatus === 503 ||
        isRateLimitLikeMessage(combined);
      const isShortRateBurst =
        isRateLimited &&
        resolveFreeCooldownMs(
          transportErr instanceof HttpStatusError ? transportErr.retryAfter : null,
          errBody || (transportErr as Error).message,
          DEFAULT_FAILOVER_COOLDOWN_MS
        ) <= 6_000;
      const isTransientRetryable =
        isShortRateBurst ||
        isNetworkConnectionError(transportErr, combined) ||
        transportErr instanceof RequestTimeoutError ||
        errStatus === 408;

      if (!isTransientRetryable) {
        throw transportErr;
      }
      if (isShortRateBurst) {
        if (rateRetryCount >= NETWORK_BACKOFF_DELAYS_MS.length) throw transportErr;
      } else if (retryCount >= NETWORK_BACKOFF_DELAYS_MS.length) {
        throw transportErr;
      }

      const waitMs = NETWORK_BACKOFF_DELAYS_MS[
        isShortRateBurst ? rateRetryCount : retryCount
      ];
      const attemptNo = (isShortRateBurst ? rateRetryCount : retryCount) + 1;
      if (isShortRateBurst) rateRetryCount += 1;
      else retryCount += 1;
      onProgress({
        content: '',
        reasoning: '',
        statusPhase: `${
          isShortRateBurst ? 'Provider busy' : 'Reconnecting'
        } (${formatShortProviderName(provider.name)} retry ${attemptNo}/${NETWORK_BACKOFF_DELAYS_MS.length})…`,
        providerId: provider.id,
        providerName: provider.name,
        modelId,
        isFree,
        keyLabel,
        switchBadge,
        fallbackNotices: [...notices],
      });
      await sleepWithAbort(waitMs, signal);
    } finally {
      clearTimeout(totalTimer);
      signal.removeEventListener('abort', onParentTotalAbort);
    }
  }

  const split = splitThinkingBlocks(rawContent);
  const fullReasoning = [explicitReasoning, split.reasoning].filter(Boolean).join('\n\n');
  if (!split.content.trim() && !fullReasoning.trim()) {
    throw new EmptyResponseError(provider.name);
  }

  const inputChars =
    finalSystemPrompt.length + chatHistory.reduce((sum, m) => sum + m.content.length, 0);
  const outputChars = split.content.length + fullReasoning.length;

  const estimated = reportedInputTokens === 0 && reportedOutputTokens === 0;
  const inputTokens = reportedInputTokens || Math.max(1, Math.ceil(inputChars / 4));
  const outputTokens = reportedOutputTokens || Math.max(1, Math.ceil(outputChars / 4));
  const totalTokens = inputTokens + outputTokens;
  const contextLimit =
    provider.models.find((m) => m.id === modelId)?.ctx || 128_000;
  const contextPercent = Math.min(
    100,
    Math.max(1, Math.round((totalTokens / contextLimit) * 100))
  );

  return {
    content: split.content,
    reasoning: fullReasoning,
    usage: {
      inputTokens,
      outputTokens,
      totalTokens,
      contextLimit,
      contextPercent,
      estimated,
    },
  };
}

export async function testProviderConnection(
  provider: CatalogProvider,
  config?: ProviderConfig
): Promise<{ ok: boolean; latencyMs: number; message: string; models?: CatalogModel[] }> {
  const started = Date.now();
  const baseUrl = resolveProviderBaseUrl(provider, config);
  if (!baseUrl) {
    return { ok: false, latencyMs: 0, message: 'Base URL is empty.' };
  }

  const keySelection = config ? selectNextApiKey(config) : null;
  const authToken =
    config?.authMode === 'sign_in'
      ? config.oauthToken?.trim()
      : keySelection?.entry?.key?.trim();

  if (!authToken && !config?.allowKeyless && config?.authMode !== 'keyless') {
    return { ok: false, latencyMs: 0, message: 'Add at least one API key or enable Keyless mode.' };
  }

  try {
    let url = `${baseUrl}/models`;
    const headers: Record<string, string> = { ...(config?.customHeaders || {}) };

    if (provider.protocol === 'gemini') {
      url = `${baseUrl}/models`;
      if (authToken) {
        if (config?.authMode === 'sign_in') {
          headers.Authorization = `Bearer ${authToken}`;
        } else {
          // AI Studio keys (AIza… and AQ.…) are sent as a header first.
          headers['x-goog-api-key'] = authToken;
        }
      }
    } else if (provider.protocol === 'anthropic') {
      url = `${baseUrl}/models`;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      if (authToken) headers['x-api-key'] = authToken;
    } else if (authToken) {
      headers.Authorization = authToken.startsWith('Bearer ') ? authToken : `Bearer ${authToken}`;
    }

    let status = 0;
    let payload: unknown = null;

    const doGet = async (targetUrl: string) => {
      if (Capacitor.isNativePlatform()) {
        const res = await CapacitorHttp.get({ url: targetUrl, headers });
        return { status: res.status, payload: res.data as unknown };
      }
      const res = await fetch(targetUrl, { method: 'GET', headers });
      return { status: res.status, payload: (await res.json().catch(() => null)) as unknown };
    };

    ({ status, payload } = await doGet(url));

    // Gemini auth fallback: retry once with ?key= when the header is rejected.
    if (
      provider.protocol === 'gemini' &&
      authToken &&
      config?.authMode !== 'sign_in' &&
      (status === 401 || status === 403)
    ) {
      const retryHeaders = { ...headers };
      delete retryHeaders['x-goog-api-key'];
      const retry = await (async () => {
        if (Capacitor.isNativePlatform()) {
          const res = await CapacitorHttp.get({
            url: `${baseUrl}/models?key=${encodeURIComponent(authToken)}`,
            headers: retryHeaders,
          });
          return { status: res.status, payload: res.data as unknown };
        }
        const res = await fetch(`${baseUrl}/models?key=${encodeURIComponent(authToken)}`, {
          method: 'GET',
          headers: retryHeaders,
        });
        return { status: res.status, payload: (await res.json().catch(() => null)) as unknown };
      })();
      if (retry.status < 400) {
        status = retry.status;
        payload = retry.payload;
      }
    }

    const latencyMs = Date.now() - started;
    if (status >= 400) {
      return {
        ok: false,
        latencyMs,
        message: `HTTP ${status} from ${url}`,
      };
    }

    const discovered = parseModelsPayload(payload);
    const selectedMissing =
      discovered.length > 0 &&
      Boolean(config?.selectedModelId) &&
      !discovered.some((m) => m.id === config!.selectedModelId);
    return {
      ok: true,
      latencyMs,
      message: discovered.length
        ? selectedMissing
          ? `Connected (${latencyMs}ms) — selected model is stale, ${discovered.length} live models found`
          : `Connected (${latencyMs}ms) — ${discovered.length} live models`
        : `Connected (${latencyMs}ms)`,
      models: discovered.length ? discovered : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: (err as Error).message || 'Connection failed',
    };
  }
}
