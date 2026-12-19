import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { resolveProviderBaseUrl } from './catalog';
import { selectNextApiKey } from './keyRotation';
import type { CatalogModel, CatalogProvider, ProviderConfig } from '../types/ai';

const CACHE_KEY = 'clonex_pro_live_provider_models_v1';
const CACHE_TTL_MS = 10 * 60 * 1000;
const MODELS_FETCH_TIMEOUT_MS = 8_000;

interface LiveModelsCacheEntry {
  fetchedAt: number;
  models: CatalogModel[];
}

type LiveModelsCache = Record<string, LiveModelsCacheEntry>;

function readCache(): LiveModelsCache {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as LiveModelsCache) : {};
  } catch {
    return {};
  }
}

function writeCache(cache: LiveModelsCache): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore quota / private mode storage errors
  }
}

export function getCachedLiveModels(providerId: string): CatalogModel[] | null {
  const entry = readCache()[providerId];
  if (!entry || !Array.isArray(entry.models)) return null;
  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS * 6) return null;
  return entry.models;
}

export function setCachedLiveModels(providerId: string, models: CatalogModel[]): void {
  if (!providerId || models.length === 0) return;
  const cache = readCache();
  cache[providerId] = { fetchedAt: Date.now(), models };
  writeCache(cache);
}

export function clearLiveModelsCache(providerId?: string): void {
  if (!providerId) {
    writeCache({});
    return;
  }
  const cache = readCache();
  delete cache[providerId];
  writeCache(cache);
}

/** Parses OpenAI-style `{ data: [...] }` and Gemini-style `{ models: [...] }` payloads. */
export function parseModelsPayload(payload: unknown): CatalogModel[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as {
    data?: Array<{ id?: string; name?: string; display_name?: string }>;
    models?: Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  };

  if (Array.isArray(obj.data)) {
    return obj.data
      .filter((m) => typeof m.id === 'string' && m.id.trim().length > 0)
      .slice(0, 400)
      .map((m) => ({
        id: m.id!,
        name: m.display_name || m.name || m.id!,
        free: /:free\b/i.test(m.id!),
      }));
  }

  if (Array.isArray(obj.models)) {
    return obj.models
      .filter((m) => typeof m.name === 'string' && m.name.trim().length > 0)
      .filter(
        (m) =>
          !Array.isArray(m.supportedGenerationMethods) ||
          m.supportedGenerationMethods.includes('generateContent')
      )
      .slice(0, 400)
      .map((m) => {
        const cleanId = m.name!.replace(/^models\//, '');
        return {
          id: cleanId,
          name: m.displayName || cleanId,
          free: false,
        };
      });
  }

  return [];
}

const NON_CHAT_MODEL_HINTS =
  /(embedding|embed-|whisper|(?:^|[-_/])tts(?:$|[-_/])|text-to-speech|speech-|native-audio|(?:^|[-_/])audio(?:$|[-_/])|(?:^|[-_/])live(?:$|[-_/])|realtime|moderation|dall-e|gpt-image|(?:^|[-_/])imagen(?:$|[-_/])|stable-diffusion|(?:^|[-_/])image(?:$|[-_/])|(?:^|[-_/])veo(?:$|[-_/])|(?:^|[-_/])video(?:$|[-_/])|rerank|guard|aqa|sora|computer-use|robotics|orpheus|playai|playht|cartesia|sonic-|deepgram|assemblyai|transcribe|eleven_|eleven-)/i;

export function isChatCapableModelId(modelId: string): boolean {
  return Boolean(modelId && modelId.trim()) && !NON_CHAT_MODEL_HINTS.test(modelId);
}

/**
 * Preferred coding model per provider - a unified auto-fallback pool that never drops to a
 * tiny chat-only model for code/app generation.
 */
const CODING_MODEL_PREFERENCES: Record<string, string[]> = {
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  openrouter: [
    'deepseek/deepseek-chat:free',
    'qwen/qwen-2.5-coder-32b-instruct:free',
    'meta-llama/llama-3.3-70b-instruct:free',
    'deepseek/deepseek-chat-v3-0324:free',
    'qwen/qwen3-coder:free',
  ],
  google: ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  huggingface: ['Qwen/Qwen2.5-Coder-32B-Instruct:fastest', 'Qwen/Qwen2.5-72B-Instruct:fastest'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
};

const TINY_CHAT_ONLY_MODEL_RE =
  /allam|tinyllama|gemma-[23]?-(?:2b|3b)|gemma-(?:2b|3b)|phi-(?:2|3)-mini|qwen2\.5-(?:0\.5b|1\.5b|3b)|llama-?3\.2-(?:1b|3b)|smollm/i;

/** True for small chat-only models that must never be used for code generation. */
export function isTinyChatOnlyModel(modelId: string): boolean {
  return TINY_CHAT_ONLY_MODEL_RE.test((modelId || '').trim());
}

/**
 * Picks the strongest coding model for a provider from its live/catalog list.
 * Falls back to the current model only when it is not a tiny chat-only one.
 */
export function pickCodingModel(params: {
  providerId: string;
  models?: CatalogModel[];
  currentModelId?: string;
}): string | null {
  const ids = new Set((params.models || []).map((m) => m.id));
  const prefs = CODING_MODEL_PREFERENCES[params.providerId] || [];
  for (const pref of prefs) {
    if (ids.size === 0 || ids.has(pref)) return pref;
  }
  const current = params.currentModelId?.trim();
  if (current && !isTinyChatOnlyModel(current)) return current;
  const candidate = (params.models || []).find(
    (m) => isChatCapableModelId(m.id) && !isTinyChatOnlyModel(m.id)
  );
  return candidate?.id || current || null;
}

/**
 * Smart-paste: detects the provider from an API key prefix so a key pasted into the wrong
 * box still lands on the right provider. Returns candidate provider ids (preference order).
 */
export function detectProviderCandidatesForKey(rawKey: string): string[] {
  const key = (rawKey || '').trim();
  if (!key) return [];
  if (/^(AIza|AQ\.)/.test(key)) return ['google'];
  if (/^sk-or-v1-/.test(key)) return ['openrouter'];
  if (/^gsk_/.test(key)) return ['groq'];
  if (/^hf_/.test(key)) return ['huggingface'];
  if (/^sk-/.test(key)) return ['openai', 'deepseek'];
  return [];
}

/** Best-known chat/coding model per provider, tried in order against the live list. */
const PREFERRED_CHAT_MODELS: Record<string, string[]> = {
  google: [
    'gemini-4-hydrogen',
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-2.0-flash',
    'gemini-flash-latest',
  ],
  groq: [
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant',
    'qwen/qwen3-32b',
    'moonshotai/kimi-k2-instruct',
  ],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  openrouter: [
    'openrouter/free',
    'deepseek/deepseek-chat-v3-0324:free',
    'qwen/qwen3-coder:free',
    'google/gemini-2.0-flash-exp:free',
    'meta-llama/llama-3.3-70b-instruct:free',
  ],
  huggingface: [
    'Qwen/Qwen2.5-72B-Instruct:fastest',
    'Qwen/Qwen2.5-Coder-32B-Instruct:fastest',
    'meta-llama/Llama-3.3-70B-Instruct:fastest',
  ],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  anthropic: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
};

/**
 * Picks the healthiest chat model:
 * 1. Keeps the user's current model when it exists in the live list (and isn't the failed one).
 * 2. Otherwise uses the provider's preferred coding model.
 * 3. Otherwise the first chat-capable model.
 */
export function pickBestModelFromLiveList(params: {
  providerId: string;
  models: CatalogModel[];
  currentModelId?: string;
  excludeModelId?: string;
}): string | null {
  const { providerId, models, currentModelId, excludeModelId } = params;
  const usable = models.filter(
    (m) => m.id && isChatCapableModelId(m.id) && m.id !== excludeModelId
  );
  if (usable.length === 0) return null;

  if (currentModelId && currentModelId !== excludeModelId) {
    const exact = usable.find((m) => m.id === currentModelId);
    if (exact) return exact.id;
  }

  const prefs = PREFERRED_CHAT_MODELS[providerId] || [];
  for (const pref of prefs) {
    if (pref === excludeModelId) continue;
    const hit = usable.find(
      (m) => m.id === pref || m.id.endsWith(`/${pref}`) || m.id.startsWith(pref)
    );
    if (hit) return hit.id;
  }

  const smart = usable.find((m) =>
    /(chat|instruct|flash|versatile|coder|sonnet|70b|32b|gpt-4o)/i.test(m.id)
  );
  return (smart || usable[0]).id;
}

function collectAuthTokens(config?: ProviderConfig): Array<string | undefined> {
  if (!config) return [undefined];
  if (config.authMode === 'sign_in' && config.oauthToken?.trim()) {
    return [config.oauthToken.trim()];
  }
  const enabledKeys = (config.keys || [])
    .filter((k) => k.enabled && k.key.trim())
    .sort((a, b) => (a.cooldownUntil || 0) - (b.cooldownUntil || 0))
    .map((k) => k.key.trim());
  if (enabledKeys.length > 0) return Array.from(new Set(enabledKeys)).slice(0, 3);
  const selected = selectNextApiKey(config).entry?.key?.trim();
  if (selected) return [selected];
  return [undefined];
}

/**
 * Queries a provider's live `/models` endpoint (CapacitorHttp inside the APK, fetch on web)
 * with a short timeout and persistent cache. Returns [] when the provider has no list endpoint.
 */
export async function fetchProviderLiveModels(
  provider: CatalogProvider,
  config?: ProviderConfig,
  forceRefresh = false
): Promise<CatalogModel[]> {
  const cached = getCachedLiveModels(provider.id);
  const cachedEntry = readCache()[provider.id];
  if (
    !forceRefresh &&
    cached &&
    cachedEntry &&
    Date.now() - cachedEntry.fetchedAt < CACHE_TTL_MS
  ) {
    return cached;
  }

  const baseUrl = resolveProviderBaseUrl(provider, config);
  if (!baseUrl) return cached || [];

  const tokens = collectAuthTokens(config);
  for (const token of tokens) {
    const headers: Record<string, string> = { ...(config?.customHeaders || {}) };
    const url = `${baseUrl}/models`;

    if (provider.protocol === 'gemini') {
      if (config?.authMode === 'sign_in' && token) {
        headers.Authorization = `Bearer ${token}`;
      } else if (token) {
        // Modern AI Studio auth (AIza… and AQ.… keys): header first, query fallback below.
        headers['x-goog-api-key'] = token;
      }
    } else if (provider.protocol === 'anthropic') {
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      if (token) headers['x-api-key'] = token;
    } else if (token) {
      headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
    }

    try {
      let payload: unknown = null;
      let status = 0;

      if (Capacitor.isNativePlatform()) {
        const res = await CapacitorHttp.get({
          url,
          headers,
          connectTimeout: MODELS_FETCH_TIMEOUT_MS,
          readTimeout: MODELS_FETCH_TIMEOUT_MS,
        });
        status = res.status;
        if (res.status < 400) payload = res.data;
      } else {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), MODELS_FETCH_TIMEOUT_MS);
        try {
          const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
          status = res.status;
          if (res.ok) payload = await res.json().catch(() => null);
        } finally {
          clearTimeout(timer);
        }
      }

      // Gemini auth fallback: some keys only accept ?key= instead of the header.
      if (
        payload == null &&
        provider.protocol === 'gemini' &&
        token &&
        config?.authMode !== 'sign_in' &&
        (status === 401 || status === 403)
      ) {
        const retryUrl = `${baseUrl}/models?key=${encodeURIComponent(token)}`;
        const retryHeaders = { ...headers };
        delete retryHeaders['x-goog-api-key'];
        if (Capacitor.isNativePlatform()) {
          const res2 = await CapacitorHttp.get({
            url: retryUrl,
            headers: retryHeaders,
            connectTimeout: MODELS_FETCH_TIMEOUT_MS,
            readTimeout: MODELS_FETCH_TIMEOUT_MS,
          });
          if (res2.status < 400) payload = res2.data;
        } else {
          const res2 = await fetch(retryUrl, { method: 'GET', headers: retryHeaders });
          if (res2.ok) payload = await res2.json().catch(() => null);
        }
      }

      const models = parseModelsPayload(payload);
      if (models.length > 0) {
        setCachedLiveModels(provider.id, models);
        return models;
      }
    } catch {
      // Try next key or fall back to cache/catalog
    }
  }

  return cached || [];
}

export interface ModelHealResult {
  modelId: string | null;
  changed: boolean;
  models: CatalogModel[];
  reason: string;
}

/**
 * Self-heals a provider's selected model: fetches the live list, keeps the current model when
 * valid, otherwise picks the best working one. Callers persist `modelId`/`models` to the config.
 */
export async function healProviderModelSelection(params: {
  provider: CatalogProvider;
  config?: ProviderConfig;
  failedModelId?: string;
  forceRefresh?: boolean;
}): Promise<ModelHealResult> {
  const { provider, config, failedModelId, forceRefresh } = params;
  const current = config?.selectedModelId;

  let models = await fetchProviderLiveModels(provider, config, forceRefresh);
  let source = 'live';
  if (models.length === 0) {
    if (!failedModelId) {
      return {
        modelId: current || null,
        changed: false,
        models: [],
        reason: 'live model list unavailable',
      };
    }
    // The bundled catalog may itself be stale (that is why we are here), so never claim a
    // "heal" from it. Report the failure so the caller can mark the provider honestly.
    return {
      modelId: null,
      changed: false,
      models: [],
      reason: 'live model list unavailable (check API key / network)',
    };
  }

  const picked = pickBestModelFromLiveList({
    providerId: provider.id,
    models,
    currentModelId: current,
    excludeModelId: failedModelId,
  });
  const changed = Boolean(picked && picked !== current);

  return {
    modelId: picked,
    changed,
    models,
    reason: picked
      ? `${changed ? 'switched' : 'kept'} ${current || 'none'} → ${picked} (${source})`
      : 'no usable model found',
  };
}

/**
 * Strict check for "model gone" errors (404 / deprecated / unsupported / unknown model).
 * Unlike the broad Pollinations check, plain 5xx and generic 400s are NOT treated as model errors.
 */
export function isModelUnavailableError(status: number, message: string): boolean {
  const lower = (message || '').toLowerCase();
  if (
    /(model[_ ]?not[_ ]?found|unknown model|invalid model|model .* (?:not|un)supported|does not exist|decommissioned|deprecated|no longer available|model [`'"]?[a-z0-9._/-]+[`'"]? not found|requires terms acceptance|terms of service|model .* requires .* accept|not available in your (?:region|country)|model .* is not available)/i.test(
      lower
    )
  ) {
    return true;
  }
  return status === 404;
}

/** Marks a provider+model pair as known-good in the persisted config. */
export function withVerifiedModel(
  config: ProviderConfig,
  modelId: string
): ProviderConfig {
  return {
    ...config,
    selectedModelId: modelId,
    verifiedModelId: modelId,
    verifiedAt: Date.now(),
    lastModelError: undefined,
  };
}

/** Marks a provider's selected model as known-bad so the Ready badge stays accurate. */
export function withModelError(config: ProviderConfig, errorMessage: string): ProviderConfig {
  return {
    ...config,
    lastModelError: errorMessage.slice(0, 240),
    verifiedModelId: undefined,
  };
}
