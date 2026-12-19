import type { CatalogProvider, ProviderConfig } from '../types/ai';

/**
 * Strong-models-only routing for coding work.
 * - Hard blocklist for tiny / chat-only / non-code models.
 * - Unified fallback pool built from whichever providers have a saved key.
 * - Circuit breaker: 403 blocks a provider for the session, 429 backs off 30s -> 60s -> 120s.
 */

export const CODE_MODEL_POOL: Array<{ providerId: string; models: string[] }> = [
  { providerId: 'groq', models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'] },
  {
    providerId: 'openrouter',
    models: [
      'qwen/qwen-2.5-coder-32b-instruct:free',
      'deepseek/deepseek-chat:free',
      'meta-llama/llama-3.3-70b-instruct:free',
    ],
  },
  { providerId: 'google', models: ['gemini-4-hydrogen'] },
  { providerId: 'deepseek', models: ['deepseek-chat', 'deepseek-reasoner'] },
  {
    providerId: 'huggingface',
    models: ['Qwen/Qwen2.5-Coder-32B-Instruct:fastest', 'Qwen/Qwen2.5-72B-Instruct:fastest'],
  },
];

const HARD_BLOCK_PATTERNS = [
  /allam/i,
  /llama-guard/i,
  /whisper/i,
  /playai/i,
  /(?:^|[-_/])tts(?:$|[-_/])/i,
  /text-to-speech/i,
  /embedding/i,
  /moderation/i,
  /(?:^|[-_/])(?:audio|image|live|realtime)(?:$|[-_/])/i,
];

/** Reads the parameter size (e.g. 70 from llama-3.3-70b) if present. */
export function parseModelParamBillions(modelId: string): number | null {
  const match = /(?:^|[-_/])(\d+(?:\.\d+)?)b(?:$|[-_/])/i.exec(modelId || '');
  return match ? Number(match[1]) : null;
}

/** True for models that must never be used to generate a full app. */
export function isBlockedForCodeGeneration(modelId: string): boolean {
  const id = (modelId || '').trim();
  if (!id) return true;
  if (HARD_BLOCK_PATTERNS.some((re) => re.test(id))) return true;
  const params = parseModelParamBillions(id);
  if (params !== null && params < 8) return true;
  return false;
}

export interface RouterHealth {
  /** Providers blocked for the whole session after 401/403. */
  sessionBlocked: Set<string>;
  /** Provider id -> cooldown end timestamp (429 / 5xx). */
  cooldownUntil: Map<string, number>;
  /** Provider id -> current exponential backoff in ms. */
  backoffMs: Map<string, number>;
}

export function createRouterHealth(): RouterHealth {
  return {
    sessionBlocked: new Set<string>(),
    cooldownUntil: new Map<string, number>(),
    backoffMs: new Map<string, number>(),
  };
}

export function markAuthFailure(health: RouterHealth, providerId: string): void {
  health.sessionBlocked.add(providerId);
}

/** 30s -> 60s -> 120s exponential backoff. Returns the applied delay. */
export function markRateLimit(
  health: RouterHealth,
  providerId: string,
  now = Date.now()
): number {
  const previous = health.backoffMs.get(providerId) || 15_000;
  const next = Math.min(120_000, previous * 2);
  health.backoffMs.set(providerId, next);
  health.cooldownUntil.set(providerId, now + next);
  return next;
}

export function markServerError(health: RouterHealth, providerId: string, now = Date.now()): void {
  health.cooldownUntil.set(providerId, now + 15_000);
}

export function markProviderHealthy(health: RouterHealth, providerId: string): void {
  health.sessionBlocked.delete(providerId);
  health.cooldownUntil.delete(providerId);
  health.backoffMs.delete(providerId);
}

export function isProviderAvailable(
  health: RouterHealth,
  providerId: string,
  now = Date.now()
): boolean {
  if (health.sessionBlocked.has(providerId)) return false;
  const until = health.cooldownUntil.get(providerId) || 0;
  return until <= now;
}

export interface CodeModelTarget {
  providerId: string;
  providerName: string;
  modelId: string;
  keyCount: number;
  isUserSelectedPaid?: boolean;
}

/**
 * Builds the ordered auto-fallback queue from the saved keys.
 * Providers without credentials, blocked for the session, or cooling down are skipped.
 */
export function buildCodeModelQueue(params: {
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  health?: RouterHealth;
  now?: number;
}): CodeModelTarget[] {
  const { providersById, configs, health = createRouterHealth(), now = Date.now() } = params;
  const queue: CodeModelTarget[] = [];
  const seen = new Set<string>();

  const push = (target: CodeModelTarget) => {
    const dedupeKey = `${target.providerId}::${target.modelId}`;
    if (seen.has(dedupeKey)) return;
    if (isBlockedForCodeGeneration(target.modelId)) return;
    seen.add(dedupeKey);
    queue.push(target);
  };

  for (const entry of CODE_MODEL_POOL) {
    const provider = providersById[entry.providerId];
    const config = configs[entry.providerId];
    if (!provider || !config) continue;
    if (!isProviderAvailable(health, provider.id, now)) continue;
    const keyCount = (config.keys || []).filter((k) => k.enabled && k.key.trim()).length;
    const hasOAuth = config.authMode === 'sign_in' && Boolean(config.oauthToken?.trim());
    if (keyCount === 0 && !hasOAuth) continue;

    const liveIds = new Set([
      ...(config.discoveredModels || []).map((m) => m.id),
      ...provider.models.map((m) => m.id),
    ]);
    const ordered = [
      ...(entry.models || []).filter((m) => liveIds.size === 0 || liveIds.has(m)),
      ...(entry.models || []).filter((m) => liveIds.size > 0 && !liveIds.has(m)),
    ];
    for (const modelId of ordered.slice(0, 2)) {
      push({
        providerId: provider.id,
        providerName: provider.name,
        modelId,
        keyCount: keyCount || (hasOAuth ? 1 : 0),
      });
    }

    // User-selected OpenRouter paid model (when credits exist) comes after the free coders.
    const selected = config.selectedModelId?.trim();
    if (
      provider.id === 'openrouter' &&
      selected &&
      !selected.endsWith(':free') &&
      !isBlockedForCodeGeneration(selected)
    ) {
      push({
        providerId: provider.id,
        providerName: provider.name,
        modelId: selected,
        keyCount,
        isUserSelectedPaid: true,
      });
    }
  }

  return queue;
}

// ---------------------------------------------------------------------------------------------
// Per-provider free model pools with round-robin rotation (one key, many models).
// ---------------------------------------------------------------------------------------------

export const PROVIDER_MODEL_POOLS: Record<string, string[]> = {
  groq: [
    'llama-3.3-70b-versatile',
    'openai/gpt-oss-120b',
    'llama-3.1-8b-instant',
    'qwen/qwen3-32b',
  ],
  openrouter: [
    'qwen/qwen-2.5-coder-32b-instruct:free',
    'deepseek/deepseek-chat:free',
    'meta-llama/llama-3.3-70b-instruct:free',
    'google/gemma-3-27b-it:free',
    'mistralai/mistral-small-3.1-24b-instruct:free',
  ],
  google: ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  huggingface: ['Qwen/Qwen2.5-Coder-32B-Instruct:fastest', 'Qwen/Qwen2.5-72B-Instruct:fastest'],
};

export const LIGHT_SKILL_IDS = [
  'replica-recon',
  'replica-entrepreneur',
  'replica-brand',
  'replica-launch',
];

export type SkillModelTier = 'light' | 'heavy';

export function getSkillModelTier(skillId: string): SkillModelTier {
  return LIGHT_SKILL_IDS.includes(skillId) ? 'light' : 'heavy';
}

const FAST_MODEL_HINTS = [/8b-instant/i, /gemini-2\.0-flash/i, /mistral-small/i, /gemma/i];
const HEAVY_MODEL_HINTS = [
  /70b/i,
  /coder/i,
  /deepseek-chat/i,
  /gpt-oss-120b/i,
  /qwen3-32b/i,
  /gemini-2\.5-flash/i,
];

export interface ModelRotationState extends RouterHealth {
  /** providerId -> next model index (round robin). */
  roundRobin: Map<string, number>;
  /** providerId::modelId -> cooldown end (429). */
  modelCooldownUntil: Map<string, number>;
  /** providerId::modelId that returned 404 / model_not_found. */
  unavailableModels: Set<string>;
}

export function createModelRotationState(): ModelRotationState {
  return {
    ...createRouterHealth(),
    roundRobin: new Map(),
    modelCooldownUntil: new Map(),
    unavailableModels: new Set(),
  };
}

export function markModelRateLimit(
  state: ModelRotationState,
  providerId: string,
  modelId: string,
  now = Date.now(),
  cooldownMs = 60_000
): void {
  state.modelCooldownUntil.set(`${providerId}::${modelId}`, now + cooldownMs);
}

export function markModelUnavailable(
  state: ModelRotationState,
  providerId: string,
  modelId: string
): void {
  state.unavailableModels.add(`${providerId}::${modelId}`);
}

export function isModelAvailable(
  state: ModelRotationState,
  providerId: string,
  modelId: string,
  now = Date.now()
): boolean {
  const key = `${providerId}::${modelId}`;
  if (state.unavailableModels.has(key)) return false;
  return (state.modelCooldownUntil.get(key) || 0) <= now;
}

const ROTATION_PROVIDER_ORDER = ['groq', 'openrouter', 'google', 'deepseek', 'huggingface'];

/**
 * Selects the next provider+model for one skill step:
 * - provider must not be session-blocked / cooled down,
 * - model must be in the provider pool and not cooling down / unavailable,
 * - light skills prefer fast models, heavy skills prefer strong coding models,
 * - round-robin inside the provider so one key spreads across its free models.
 */
export function selectModelForSkill(params: {
  skillId: string;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  state: ModelRotationState;
  now?: number;
}): CodeModelTarget | null {
  const { skillId, providersById, configs, state, now = Date.now() } = params;
  const tier = getSkillModelTier(skillId);
  const hints = tier === 'light' ? FAST_MODEL_HINTS : HEAVY_MODEL_HINTS;

  for (const providerId of ROTATION_PROVIDER_ORDER) {
    const provider = providersById[providerId];
    const config = configs[providerId];
    if (!provider || !config) continue;
    if (!isProviderAvailable(state, providerId, now)) continue;

    const keyCount = (config.keys || []).filter((k) => k.enabled && k.key.trim()).length;
    const hasOAuth = config.authMode === 'sign_in' && Boolean(config.oauthToken?.trim());
    if (keyCount === 0 && !hasOAuth) continue;

    const pool = (PROVIDER_MODEL_POOLS[providerId] || []).filter(
      (modelId) =>
        !isBlockedForCodeGeneration(modelId) &&
        isModelAvailable(state, providerId, modelId, now)
    );
    if (pool.length === 0) continue;

    const preferred = pool.filter((modelId) => hints.some((re) => re.test(modelId)));
    const usable = preferred.length > 0 ? preferred : pool;
    const index = (state.roundRobin.get(providerId) || 0) % usable.length;
    state.roundRobin.set(providerId, index + 1);

    return {
      providerId,
      providerName: provider.name,
      modelId: usable[index],
      keyCount: keyCount || (hasOAuth ? 1 : 0),
    };
  }
  return null;
}
