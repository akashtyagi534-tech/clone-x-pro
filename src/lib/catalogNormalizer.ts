import type { ApiProtocol, AuthMode, CatalogModel, CatalogProvider } from '../types/ai.ts';

export interface ProviderOverride {
  name?: string;
  aliases?: string[];
  api?: string;
  protocol?: ApiProtocol;
  authBadges?: string[];
  authModes?: AuthMode[];
  freeTier?: boolean;
  freeNote?: string;
  featuredOrder?: number;
  requiresUrlFields?: string[];
  exactChatEndpoint?: boolean;
}

export interface ProviderMetadataFile {
  overrides: Record<string, ProviderOverride>;
  extraProviders: CatalogProvider[];
}

interface RawModelsDevModel {
  id?: string;
  name?: string;
  cost?: { input?: number; output?: number };
  reasoning?: boolean;
  tool_call?: boolean;
  attachment?: boolean;
  limit?: { context?: number; output?: number };
}

interface RawModelsDevProvider {
  id?: string;
  name?: string;
  api?: string;
  npm?: string;
  env?: string[];
  doc?: string;
  models?: Record<string, RawModelsDevModel>;
}

function inferProtocol(npmPackage: string | undefined, override?: ProviderOverride): ApiProtocol {
  if (override?.protocol) return override.protocol;
  if (!npmPackage) return 'openai';
  if (npmPackage.includes('anthropic')) return 'anthropic';
  if (npmPackage === '@ai-sdk/google') return 'gemini';
  return 'openai';
}

function normalizeModel(raw: RawModelsDevModel, fallbackId: string): CatalogModel {
  const id = raw.id || fallbackId;
  const isZeroCost =
    Boolean(raw.cost && raw.cost.input === 0 && raw.cost.output === 0) ||
    id.toLowerCase().includes(':free') ||
    id.toLowerCase().endsWith('/free');

  const model: CatalogModel = {
    id,
    name: raw.name || id,
    free: isZeroCost,
  };
  if (raw.reasoning) model.reasoning = true;
  if (raw.tool_call) model.tools = true;
  if (raw.attachment) model.vision = true;
  if (raw.limit?.context) model.ctx = raw.limit.context;
  if (raw.limit?.output) model.out = raw.limit.output;
  return model;
}

function sanitizeModels(models: CatalogModel[]): CatalogModel[] {
  return [...models].sort((a, b) => {
    if (a.free !== b.free) return a.free ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function normalizeModelsDevCatalog(
  rawCatalog: Record<string, unknown>,
  metadata: ProviderMetadataFile
): CatalogProvider[] {
  const providers: CatalogProvider[] = [];
  const seenIds = new Set<string>();

  for (const [key, value] of Object.entries(rawCatalog)) {
    if (!value || typeof value !== 'object') continue;
    const raw = value as RawModelsDevProvider;
    const id = raw.id || key;
    seenIds.add(id);

    const override = metadata.overrides[id];
    const models = sanitizeModels(
      Object.entries(raw.models || {}).map(([mKey, mVal]) => normalizeModel(mVal, mKey))
    );

    const hasFreeModel = models.some((m) => m.free);
    const authModes: AuthMode[] = override?.authModes ?? ['key'];
    const authBadges = override?.authBadges ?? ['key'];
    const freeTier = Boolean(override?.freeTier || hasFreeModel || authModes.includes('keyless'));

    const entry: CatalogProvider = {
      id,
      name: override?.name || raw.name || id,
      api: override?.api || raw.api || '',
      protocol: inferProtocol(raw.npm, override),
      authBadges,
      authModes,
      env: Array.isArray(raw.env) ? raw.env : [],
      doc: raw.doc || '',
      freeTier,
      models,
    };

    if (override?.aliases?.length) entry.aliases = override.aliases;
    if (override?.freeNote) entry.freeNote = override.freeNote;
    else if (hasFreeModel) entry.freeNote = 'Includes zero-cost / free-tier models in catalog';
    if (override?.featuredOrder !== undefined) entry.featuredOrder = override.featuredOrder;
    if (override?.requiresUrlFields?.length) entry.requiresUrlFields = override.requiresUrlFields;
    if (override?.exactChatEndpoint) entry.exactChatEndpoint = true;

    providers.push(entry);
  }

  for (const extra of metadata.extraProviders) {
    if (seenIds.has(extra.id)) continue;
    seenIds.add(extra.id);
    providers.push({
      ...extra,
      models: sanitizeModels(extra.models),
    });
  }

  return providers.sort((a, b) => {
    const aOrder = a.featuredOrder ?? Number.MAX_SAFE_INTEGER;
    const bOrder = b.featuredOrder ?? Number.MAX_SAFE_INTEGER;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return a.name.localeCompare(b.name);
  });
}
