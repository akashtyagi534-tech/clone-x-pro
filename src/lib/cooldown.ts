import { parseRetryAfterMs } from './keyRotation';

export const FREE_DEFAULT_COOLDOWN_MS = 18_000;

export class RateLimitCooldownError extends Error {
  cooldownMs: number;
  cooldownSeconds: number;
  providerName: string;

  constructor(providerName: string, cooldownMs: number) {
    const seconds = Math.max(1, Math.ceil(cooldownMs / 1000));
    super(`Free lane is busy on ${providerName} — next message ready in ${seconds}s`);
    this.name = 'RateLimitCooldownError';
    this.providerName = providerName;
    this.cooldownMs = cooldownMs;
    this.cooldownSeconds = seconds;
  }
}

export function isRateLimitLikeMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('rate-limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota') ||
    lower.includes('freeusagelimit') ||
    lower.includes('capacity')
  );
}

export function resolveFreeCooldownMs(retryAfterHeader: string | null | undefined): number {
  if (!retryAfterHeader) return FREE_DEFAULT_COOLDOWN_MS;
  return parseRetryAfterMs(retryAfterHeader);
}

export function sanitizeUserFacingError(rawMessage: string): string {
  const trimmed = (rawMessage || '').trim();
  if (!trimmed) return 'Unable to complete request right now. Please try again.';

  if (isRateLimitLikeMessage(trimmed)) {
    return 'Free lane is temporarily busy. Please wait for the countdown timer to unlock.';
  }

  // Strip raw JSON payloads or HTTP status prefixes from user-visible error cards.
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
