import type { CatalogModel } from '../types/ai';

const CACHE_KEY = 'clonex_pro_pollinations_models_v1';
const CACHE_TTL_MS = 15 * 60 * 1000;

interface CachedPollinationsModels {
  fetchedAt: number;
  models: CatalogModel[];
  rankedCandidates: string[];
}

const sessionInvalidModels = new Set<string>();

export function markPollinationsModelInvalid(modelId: string): void {
  if (modelId.trim()) sessionInvalidModels.add(modelId.trim());
}

export function isPollinationsModelInvalid(modelId: string): boolean {
  return sessionInvalidModels.has(modelId.trim());
}

export function clearInvalidPollinationsModels(): void {
  sessionInvalidModels.clear();
}

export function isInvalidModelError(status: number, message: string): boolean {
  const lower = (message || '').toLowerCase();
  if (
    lower.includes('invalid model') ||
    lower.includes('model or alias') ||
    lower.includes('model not found') ||
    lower.includes('unknown model') ||
    lower.includes('does not exist')
  ) {
    return true;
  }
  return status === 404 || status === 400 || status >= 500;
}

const PREFERRED_ORDER = ['openai', 'mistral', 'llama', 'qwen', 'deepseek', 'gpt-oss', 'gpt-oss-20b'];

export function parsePollinationsModelsResponse(payload: unknown): {
  models: CatalogModel[];
  rankedCandidates: string[];
} {
  const discovered: CatalogModel[] = [];
  const candidatePool = new Set<string>();

  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as {
        name?: string;
        description?: string;
        reasoning?: boolean;
        tools?: boolean;
        vision?: boolean;
        tier?: string;
        aliases?: string[];
        output_modalities?: string[];
      };
      if (!entry.name) continue;
      if (
        Array.isArray(entry.output_modalities) &&
        !entry.output_modalities.includes('text')
      ) {
        continue;
      }

      // Prefer canonical alias ('openai') if listed in aliases, otherwise entry.name
      const preferredAlias = entry.aliases?.find((a) => PREFERRED_ORDER.includes(a));
      const primaryId = preferredAlias || entry.name;
      if (!discovered.some((m) => m.id === primaryId)) {
        discovered.push({
          id: primaryId,
          name: entry.description ? `${primaryId} — ${entry.description}` : primaryId,
          free: true,
          reasoning: Boolean(entry.reasoning),
          tools: Boolean(entry.tools),
          vision: Boolean(entry.vision),
          ctx: 128000,
          out: 8192,
        });
      }

      if (preferredAlias) candidatePool.add(preferredAlias);
      candidatePool.add(entry.name);
      for (const alias of entry.aliases || []) {
        if (alias && alias.trim()) candidatePool.add(alias.trim());
      }
    }
  } else if (payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown[] }).data)) {
    const list = (payload as { data: Array<{ id?: string }> }).data;
    for (const item of list) {
      if (!item?.id) continue;
      discovered.push({
        id: item.id,
        name: item.id,
        free: true,
        ctx: 128000,
        out: 8192,
      });
      candidatePool.add(item.id);
    }
  }

  // Always include 'openai' as top canonical fallback if endpoint returned aliases
  const ranked = Array.from(candidatePool).sort((a, b) => {
    const ai = PREFERRED_ORDER.indexOf(a);
    const bi = PREFERRED_ORDER.indexOf(b);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.localeCompare(b);
  });

  if (ranked.length === 0) {
    ranked.push('openai');
  }
  if (discovered.length === 0) {
    discovered.push({
      id: ranked[0],
      name: `${ranked[0]} (Pollinations Keyless)`,
      free: true,
      reasoning: true,
      tools: true,
      ctx: 128000,
      out: 8192,
    });
  }

  return { models: discovered, rankedCandidates: ranked };
}

export function getCachedPollinationsModels(): CachedPollinationsModels | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPollinationsModels;
    if (Array.isArray(parsed.rankedCandidates) && parsed.rankedCandidates.length > 0) {
      return parsed;
    }
  } catch {
    // Ignore storage parse error
  }
  return null;
}

export async function discoverLivePollinationsModels(
  forceRefresh = false
): Promise<CachedPollinationsModels> {
  const cached = getCachedPollinationsModels();
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached;
  }

  const endpoints = [
    'https://text.pollinations.ai/models',
    'https://text.pollinations.ai/openai/models',
  ];

  for (const url of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(url, { method: 'GET', signal: controller.signal });
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      const parsed = parsePollinationsModelsResponse(json);
      const record: CachedPollinationsModels = {
        fetchedAt: Date.now(),
        models: parsed.models,
        rankedCandidates: parsed.rankedCandidates,
      };
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(record));
      } catch {
        // Ignore storage quota error
      }
      return record;
    } catch {
      // Try next discovery endpoint or cached fallback quickly
    } finally {
      clearTimeout(timer);
    }
  }

  if (cached) return cached;
  return {
    fetchedAt: Date.now(),
    models: [
      {
        id: 'openai',
        name: 'openai (Pollinations Keyless)',
        free: true,
        reasoning: true,
        tools: true,
        ctx: 128000,
        out: 8192,
      },
    ],
    rankedCandidates: ['openai'],
  };
}

export function pickHealthyPollinationsModel(
  preferredModelId: string | undefined,
  rankedCandidates: string[]
): string {
  const normalizedPreferred =
    preferredModelId && preferredModelId !== 'openai-fast' ? preferredModelId : undefined;
  if (normalizedPreferred && !isPollinationsModelInvalid(normalizedPreferred)) {
    return normalizedPreferred;
  }
  const healthy = rankedCandidates.find((id) => !isPollinationsModelInvalid(id));
  return healthy || rankedCandidates[0] || 'openai';
}
