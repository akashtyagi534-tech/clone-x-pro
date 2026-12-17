import type { ApiKeyEntry, ProviderConfig } from '../types/ai';

export const DEFAULT_COOLDOWN_MS = 60_000;

export function parseRetryAfterMs(retryAfterHeader: string | null | undefined): number {
  if (!retryAfterHeader) return DEFAULT_COOLDOWN_MS;
  const trimmed = retryAfterHeader.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.max(seconds * 1000, 5_000), 15 * 60_000);
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isFinite(timestamp)) {
    const delta = timestamp - Date.now();
    if (delta > 0) return Math.min(Math.max(delta, 5_000), 15 * 60_000);
  }
  return DEFAULT_COOLDOWN_MS;
}

export function getHealthyKeys(
  keys: ApiKeyEntry[],
  now = Date.now()
): ApiKeyEntry[] {
  return keys.filter(
    (k) => k.enabled && k.key.trim().length > 0 && (!k.cooldownUntil || k.cooldownUntil <= now)
  );
}

export interface KeySelectionResult {
  entry: ApiKeyEntry | null;
  nextRoundRobinIndex: number;
  usedFallbackCooldownKey: boolean;
}

export function selectNextApiKey(
  config: ProviderConfig,
  excludeKeyIds: Set<string> = new Set(),
  now = Date.now()
): KeySelectionResult {
  const enabled = config.keys.filter(
    (k) => k.enabled && k.key.trim().length > 0 && !excludeKeyIds.has(k.id)
  );
  if (enabled.length === 0) {
    return {
      entry: null,
      nextRoundRobinIndex: config.roundRobinIndex || 0,
      usedFallbackCooldownKey: false,
    };
  }

  const healthy = enabled.filter((k) => !k.cooldownUntil || k.cooldownUntil <= now);
  if (healthy.length === 0) {
    // Every remaining enabled key is currently in cooldown: pick the one whose cooldown expires earliest.
    const earliest = [...enabled].sort(
      (a, b) => (a.cooldownUntil || 0) - (b.cooldownUntil || 0)
    )[0];
    return {
      entry: earliest,
      nextRoundRobinIndex: config.roundRobinIndex || 0,
      usedFallbackCooldownKey: true,
    };
  }

  if (config.rotationMode === 'round-robin') {
    const idx = (config.roundRobinIndex || 0) % healthy.length;
    return {
      entry: healthy[idx],
      nextRoundRobinIndex: (idx + 1) % healthy.length,
      usedFallbackCooldownKey: false,
    };
  }

  return {
    entry: healthy[0],
    nextRoundRobinIndex: config.roundRobinIndex || 0,
    usedFallbackCooldownKey: false,
  };
}

export function applyKeyRateLimit(
  keys: ApiKeyEntry[],
  keyId: string,
  errorMessage: string,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  now = Date.now()
): ApiKeyEntry[] {
  return keys.map((k) =>
    k.id === keyId
      ? {
          ...k,
          lastError: errorMessage,
          cooldownUntil: now + cooldownMs,
        }
      : k
  );
}

export function applyKeySuccess(
  keys: ApiKeyEntry[],
  keyId: string,
  now = Date.now()
): ApiKeyEntry[] {
  return keys.map((k) =>
    k.id === keyId
      ? {
          ...k,
          requestsCount: (k.requestsCount || 0) + 1,
          lastUsedAt: now,
          lastError: undefined,
          cooldownUntil: undefined,
        }
      : k
  );
}

export function formatRemainingCooldown(cooldownUntil?: number, now = Date.now()): string | null {
  if (!cooldownUntil || cooldownUntil <= now) return null;
  const secs = Math.ceil((cooldownUntil - now) / 1000);
  if (secs >= 60) return `${Math.ceil(secs / 60)}m`;
  return `${secs}s`;
}
