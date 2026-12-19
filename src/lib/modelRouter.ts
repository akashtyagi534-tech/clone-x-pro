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
  { providerId: 'google', models: ['gemini-2.5-flash'] },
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
