import { parseRetryAfterMs } from './keyRotation';

export const FREE_DEFAULT_COOLDOWN_MS = 18_000;

export class RateLimitCooldownError extends Error {
  cooldownMs: number;
  cooldownSeconds: number;
  providerName: string;
  providerSummary?: string;

  constructor(providerName: string, cooldownMs: number, providerSummary?: string) {
    const seconds = Math.max(1, Math.ceil(cooldownMs / 1000));
    super(
      providerSummary ||
        `Free lane is busy on ${providerName} — next message ready in ${seconds}s`
    );
    this.name = 'RateLimitCooldownError';
    this.providerName = providerName;
    this.cooldownMs = cooldownMs;
    this.cooldownSeconds = seconds;
    this.providerSummary = providerSummary;
  }
}

export function isRateLimitLikeMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('rate-limit') ||
    lower.includes('rate_limited') ||
    lower.includes('too many requests') ||
    lower.includes('free_limit') ||
    lower.includes('free limit reached') ||
    lower.includes('previous request is still running') ||
    lower.includes('quota') ||
    lower.includes('freeusagelimit') ||
    lower.includes('capacity')
  );
}

export function resolveFreeCooldownMs(
  retryAfterHeader: string | null | undefined,
  errorBody?: string,
  fallbackMs = FREE_DEFAULT_COOLDOWN_MS
): number {
  if (retryAfterHeader) return parseRetryAfterMs(retryAfterHeader);
  if (errorBody) {
    const match = errorBody.match(/retry\s+after\s+(\d+)\s*s/i);
    if (match) {
      const sec = Number(match[1]);
      if (Number.isFinite(sec) && sec > 0) {
        return Math.min(Math.max(sec * 1000, 3_000), 180_000);
      }
    }
  }
  return fallbackMs;
}

export function sanitizeUserFacingError(rawMessage: string): string {
  const trimmed = (rawMessage || '').trim();
  if (!trimmed) return 'Unable to complete request right now. Please try again.';

  // Preserve structured multi-provider failure breakdowns (e.g. "Gemini: Invalid/Restricted Key (403) · Pollinations: Busy")
  if (trimmed.includes('·') || /Invalid\/Restricted Key/i.test(trimmed)) {
    return trimmed;
  }

  if (isRateLimitLikeMessage(trimmed)) {
    return 'Free lane is temporarily busy. Please wait for the countdown timer to unlock.';
  }

  const withoutHttp = trimmed.replace(/^HTTP\s+\d{3}:\s*/i, '');
  if (withoutHttp.startsWith('{') || withoutHttp.startsWith('[')) {
    try {
      const parsed = JSON.parse(withoutHttp) as {
        error?: { message?: string } | string;
        message?: string;
        detail?: string;
      };
      const clean =
        (typeof parsed.error === 'object' ? parsed.error?.message : parsed.error) ||
        parsed.message ||
        parsed.detail;
      if (clean && !isRateLimitLikeMessage(clean)) {
        return clean;
      }
      return 'Provider rejected the request. Check your provider settings or switch to a free endpoint.';
    } catch {
      // Fall through cleanly
    }
  }
  return withoutHttp;
}

export function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
