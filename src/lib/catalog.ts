import { normalizeModelsDevCatalog, type ProviderMetadataFile } from './catalogNormalizer';
import rawMetadata from './providerMetadata.json';
import type { CatalogProvider, CustomProviderDefinition, ProviderConfig } from '../types/ai';

export type ProviderFilterTab =
  | 'all'
  | 'free'
  | 'connected'
  | 'key'
  | 'sign_in'
  | 'server_login';

const LIVE_CATALOG_CACHE_KEY = 'clonex_pro_live_catalog_v1';
const metadata = rawMetadata as ProviderMetadataFile;

export const BOOTSTRAP_PROVIDERS: CatalogProvider[] = metadata.extraProviders.slice(0, 3);

export interface LoadedCatalog {
  providers: CatalogProvider[];
  source: 'bundled' | 'live';
  generatedAt: string;
}

export async function loadInitialCatalog(): Promise<LoadedCatalog> {
  try {
    const cachedRaw = localStorage.getItem(LIVE_CATALOG_CACHE_KEY);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw) as LoadedCatalog;
      if (Array.isArray(parsed.providers) && parsed.providers.length >= 300) {
        return parsed;
      }
    }
  } catch {
    // Ignore malformed cache and load bundled catalog.json
  }

  const res = await fetch('./catalog.json');
  if (!res.ok) {
    throw new Error(`Unable to load provider catalog (${res.status})`);
  }
  const data = (await res.json()) as {
    providers: CatalogProvider[];
    generatedAt?: string;
  };
  return {
    providers: data.providers,
    source: 'bundled',
    generatedAt: data.generatedAt || new Date().toISOString(),
  };
}

export async function syncLiveModelsDevCatalog(): Promise<LoadedCatalog> {
  const res = await fetch('https://models.dev/api.json');
  if (!res.ok) {
    throw new Error(`models.dev sync failed (HTTP ${res.status})`);
  }
  const rawCatalog = (await res.json()) as Record<string, unknown>;
  const providers = normalizeModelsDevCatalog(rawCatalog, metadata);
  const payload: LoadedCatalog = {
    providers,
    source: 'live',
    generatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(LIVE_CATALOG_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota overflow for 1.4MB cache on constrained WebViews
  }
  return payload;
}

export function customDefinitionToProvider(def: CustomProviderDefinition): CatalogProvider {
  return {
    id: def.id,
    name: def.name,
    aliases: ['custom', 'openai-compatible', def.name.toLowerCase()],
    api: def.api,
    protocol: def.protocol,
    authBadges: def.allowKeyless ? ['key', 'server login'] : ['key'],
    authModes: def.allowKeyless ? ['key', 'server_login', 'keyless'] : ['key'],
    env: [],
    doc: '',
    freeTier: Boolean(def.allowKeyless),
    freeNote: def.allowKeyless ? 'Custom keyless / local OpenAI-compatible endpoint' : undefined,
    featuredOrder: -1,
    isCustom: true,
    models: [
      {
        id: def.modelId,
        name: def.modelId,
        free: Boolean(def.allowKeyless),
        tools: true,
      },
    ],
  };
}

export function isProviderConnected(
  provider?: CatalogProvider | null,
  config?: ProviderConfig
): boolean {
  if (!provider) return false;
  if (!config) {
    return provider.authModes[0] === 'keyless' && Boolean(provider.api.trim());
  }
  if (config.authMode === 'keyless' || config.allowKeyless) {
    return Boolean((config.customBaseUrl || provider.api).trim());
  }
  if (config.authMode === 'sign_in' && Boolean(config.oauthToken?.trim())) {
    return true;
  }
  if (config.authMode === 'server_login' && Boolean(config.customBaseUrl?.trim())) {
    return true;
  }
  return config.keys.some((k) => k.enabled && k.key.trim().length > 0);
}

export function resolveProviderBaseUrl(
  provider: CatalogProvider,
  config?: ProviderConfig
): string {
  let url = (config?.customBaseUrl || provider.api || '').trim();
  const params = config?.serverParams || {};
  for (const [k, v] of Object.entries(params)) {
    if (v?.trim()) {
      url = url.replaceAll(`{${k}}`, v.trim());
    }
  }
  return url.replace(/\/+$/, '');
}

export function filterProviders(
  providers: CatalogProvider[],
  query: string,
  tab: ProviderFilterTab,
  configs: Record<string, ProviderConfig>
): CatalogProvider[] {
  const q = query.trim().toLowerCase();

  return providers.filter((p) => {
    if (tab === 'free' && !p.freeTier) return false;
    if (tab === 'connected' && !isProviderConnected(p, configs[p.id])) return false;
    if (tab === 'key' && !p.authModes.includes('key')) return false;
    if (tab === 'sign_in' && !p.authModes.includes('sign_in')) return false;
    if (tab === 'server_login' && !p.authModes.includes('server_login')) return false;

    if (!q) return true;

    if (p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)) return true;
    if (p.aliases?.some((a) => a.toLowerCase().includes(q))) return true;
    if (p.env.some((e) => e.toLowerCase().includes(q))) return true;
    if (p.models.some((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))) {
      return true;
    }
    return false;
  });
}

/**
 * Removes providers already rendered in the Free Tier quick-setup section from the
 * directory list below, so each provider appears as ONE clean card.
 */
export function excludeQuickSetupDuplicates<T extends { id: string }>(
  providers: T[],
  quickSetupIds: Iterable<string>,
  showQuickSetupSection: boolean
): T[] {
  if (!showQuickSetupSection) return providers;
  const ids = new Set(quickSetupIds);
  return providers.filter((provider) => !ids.has(provider.id));
}
