import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import {
  excludeQuickSetupDuplicates,
  filterProviders,
  isProviderConnected,
  resolveProviderBaseUrl,
  type ProviderFilterTab,
} from '../lib/catalog';
import { testProviderConnection } from '../lib/aiClient';
import { detectProviderCandidatesForKey } from '../lib/modelHealing';
import { isChatCapableModelId, isModelUnavailableError, pickBestModelFromLiveList } from '../lib/modelHealing';
import { formatRemainingCooldown } from '../lib/keyRotation';
import { DEFAULT_POLLINATIONS_MODEL } from '../lib/storage';
import type {
  ApiKeyEntry,
  ApiProtocol,
  AuthMode,
  CatalogModel,
  CatalogProvider,
  CustomProviderDefinition,
  ProviderConfig,
} from '../types/ai';

interface ProviderDrawerProps {
  open: boolean;
  initialProviderId?: string | null;
  providers: CatalogProvider[];
  configs: Record<string, ProviderConfig>;
  activeProviderId: string;
  activeModelId: string;
  useFreeBuiltInMode: boolean;
  catalogSource: 'bundled' | 'live';
  onClose: () => void;
  onSelectModel: (providerId: string, modelId: string) => void;
  onSaveConfig: (providerId: string, config: ProviderConfig) => void;
  onAddCustomProvider: (def: CustomProviderDefinition, initialKey?: string) => void;
  onDeleteCustomProvider: (providerId: string) => void;
  onToggleFreeBuiltInMode: (val: boolean) => void;
  onSyncModelsDev: () => Promise<void>;
}

const DEFAULT_CONFIG = (provider: CatalogProvider): ProviderConfig => ({
  providerId: provider.id,
  authMode: provider.authModes[0] || 'key',
  keys: [],
  rotationMode: 'failover',
  roundRobinIndex: 0,
  selectedModelId:
    provider.models.find((m) => m.free)?.id || provider.models[0]?.id || '',
  allowKeyless: provider.authModes.includes('keyless'),
});

const FREE_TIER_QUICK_SETUP = [
  {
    providerId: 'google',
    title: 'Gemini AI Studio',
    summary: 'Free Gemini 2.5 Flash / Pro API tier',
    signupUrl: 'https://aistudio.google.com/apikey',
    defaultFreeModel: 'gemini-4-hydrogen',
  },
  {
    providerId: 'groq',
    title: 'Groq Cloud',
    summary: 'Free ultra-fast Llama & Qwen LPU tier',
    signupUrl: 'https://console.groq.com/keys',
    defaultFreeModel: 'llama-3.3-70b-versatile',
  },
  {
    providerId: 'openrouter',
    title: 'OpenRouter (:free)',
    summary: '30+ free DeepSeek, Llama & Qwen models',
    signupUrl: 'https://openrouter.ai/keys',
    defaultFreeModel: 'deepseek/deepseek-r1-0528:free',
  },
  {
    providerId: 'cerebras',
    title: 'Cerebras',
    summary: 'Free fast Wafer-Scale inference tier',
    signupUrl: 'https://cloud.cerebras.ai/',
    defaultFreeModel: 'llama-3.3-70b',
  },
  {
    providerId: 'mistral',
    title: 'Mistral AI',
    summary: 'Free Experiment tier & Codestral access',
    signupUrl: 'https://console.mistral.ai/api-keys/',
    defaultFreeModel: 'mistral-small-latest',
  },
] as const;

function maskKey(key: string): string {
  const t = key.trim();
  if (t.length <= 10) return '••••••••';
  return `${t.slice(0, 6)}••••${t.slice(-4)}`;
}

function providerColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash);
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 65%, 58%)`;
}

export function ProviderDrawer({
  open,
  initialProviderId,
  providers,
  configs,
  activeProviderId,
  activeModelId,
  useFreeBuiltInMode,
  catalogSource,
  onClose,
  onSelectModel,
  onSaveConfig,
  onAddCustomProvider,
  onDeleteCustomProvider,
  onToggleFreeBuiltInMode,
  onSyncModelsDev,
}: ProviderDrawerProps) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<ProviderFilterTab>('all');
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCustomForm, setShowCustomForm] = useState(false);

  useEffect(() => {
    if (open && initialProviderId) {
      setSelectedId(initialProviderId);
      setShowCustomForm(false);
    } else if (!open) {
      setSelectedId(null);
      setShowCustomForm(false);
    }
  }, [open, initialProviderId]);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Detail view state
  const [newKeyInput, setNewKeyInput] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [bulkKeysOpen, setBulkKeysOpen] = useState(false);
  const [bulkKeysText, setBulkKeysText] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const [customModelId, setCustomModelId] = useState('');
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testing, setTesting] = useState(false);
  const [quickPasteTargetId, setQuickPasteTargetId] = useState<string | null>(null);
  const [quickPasteValue, setQuickPasteValue] = useState('');
  const [quickSetupToast, setQuickSetupToast] = useState<string | null>(null);

  // Custom OpenAI-compatible provider form
  const [customName, setCustomName] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState('https://');
  const [customApiKey, setCustomApiKey] = useState('');
  const [customDefaultModel, setCustomDefaultModel] = useState('');
  const [customProtocol, setCustomProtocol] = useState<ApiProtocol>('openai');
  const [customKeyless, setCustomKeyless] = useState(false);

  const filteredProviders = useMemo(
    () => filterProviders(providers, search, tab, configs),
    [providers, search, tab, configs]
  );

  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === selectedId) || null,
    [providers, selectedId]
  );

  if (!open) return null;

  const activeConfig = selectedProvider
    ? configs[selectedProvider.id] || DEFAULT_CONFIG(selectedProvider)
    : null;

  const updateActiveConfig = (patch: Partial<ProviderConfig>) => {
    if (!selectedProvider || !activeConfig) return;
    onSaveConfig(selectedProvider.id, { ...activeConfig, ...patch });
  };

  // Smart paste: route a key to the provider its prefix belongs to (single hub, no duplicates).
  const resolveKeyTarget = (rawKey: string): string => {
    if (!selectedProvider) return '';
    const detected = detectProviderCandidatesForKey(rawKey);
    if (detected.length === 0 || detected.includes(selectedProvider.id)) {
      return selectedProvider.id;
    }
    return (
      detected.find((id) => configs[id]?.keys?.some((k) => k.enabled && k.key.trim())) ||
      detected.find((id) => id === activeProviderId) ||
      detected[0]
    );
  };

  const saveKeyToProvider = (targetProviderId: string, entry: ApiKeyEntry) => {
    const targetProvider = providers.find((p) => p.id === targetProviderId);
    if (!targetProvider) return;
    const existing = configs[targetProviderId] || DEFAULT_CONFIG(targetProvider);
    onSaveConfig(targetProviderId, { ...existing, keys: [...existing.keys, entry] });
  };

  const handleAddSingleKey = () => {
    if (!activeConfig || !newKeyInput.trim()) return;
    const targetId = resolveKeyTarget(newKeyInput);
    const entry: ApiKeyEntry = {
      id: `k_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: newKeyLabel.trim() || `Key #${activeConfig.keys.length + 1}`,
      key: newKeyInput.trim(),
      enabled: true,
      requestsCount: 0,
    };
    if (targetId && targetId !== selectedProvider?.id) {
      saveKeyToProvider(targetId, entry);
      setSelectedId(targetId);
      setTestResult({ ok: true, message: `Key auto-routed to ${targetId} by prefix ✓` });
    } else {
      updateActiveConfig({ keys: [...activeConfig.keys, entry] });
    }
    setNewKeyInput('');
    setNewKeyLabel('');
  };

  const handleAddBulkKeys = () => {
    if (!activeConfig) return;
    const lines = bulkKeysText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const existingCount = activeConfig.keys.length;
    let routedCount = 0;
    lines.forEach((k, idx) => {
      const targetId = resolveKeyTarget(k);
      const entry: ApiKeyEntry = {
        id: `k_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        label: `Key #${existingCount + idx + 1}`,
        key: k,
        enabled: true,
        requestsCount: 0,
      };
      if (targetId && targetId !== selectedProvider?.id) {
        saveKeyToProvider(targetId, entry);
        routedCount += 1;
      } else {
        updateActiveConfig({ keys: [...(configs[selectedProvider?.id || '']?.keys || activeConfig.keys), entry] });
      }
    });
    if (routedCount > 0) {
      setTestResult({ ok: true, message: `${routedCount} key(s) auto-routed by prefix ✓` });
    }
    setBulkKeysText('');
    setBulkKeysOpen(false);
  };

  const handleRunTest = async () => {
    if (!selectedProvider || !activeConfig) return;
    setTesting(true);
    setTestResult(null);
    const res = await testProviderConnection(selectedProvider, activeConfig);
    setTesting(false);
    setTestResult({ ok: res.ok, message: res.message });
    if (res.ok && res.models?.length) {
      // Auto-heal: if the saved model is stale, persist the best live model immediately.
      const best = pickBestModelFromLiveList({
        providerId: selectedProvider.id,
        models: res.models,
        currentModelId: activeConfig.selectedModelId,
      });
      const selectedIsLive =
        Boolean(activeConfig.selectedModelId) &&
        isChatCapableModelId(activeConfig.selectedModelId!) &&
        res.models.some((m) => m.id === activeConfig.selectedModelId);
      updateActiveConfig({
        discoveredModels: res.models,
        lastModelError: undefined,
        ...(best && (!selectedIsLive || !activeConfig.selectedModelId)
          ? { selectedModelId: best, verifiedModelId: undefined }
          : {}),
      });
      if (best && (!selectedIsLive || !activeConfig.selectedModelId)) {
        onSelectModel(selectedProvider.id, best);
      }
    } else if (!res.ok) {
      const status = Number(/HTTP (\d{3})/.exec(res.message)?.[1] || 0);
      if (isModelUnavailableError(status, res.message)) {
        updateActiveConfig({
          lastModelError: res.message.slice(0, 240),
          verifiedModelId: undefined,
        });
      }
    }
  };

  const handleSyncCatalog = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      await onSyncModelsDev();
      setSyncMessage('Synced latest models.dev catalog');
    } catch (err) {
      setSyncMessage((err as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveCustomProvider = () => {
    if (!customName.trim() || !customBaseUrl.trim() || !customDefaultModel.trim()) return;
    const def: CustomProviderDefinition = {
      id: `custom-${Date.now().toString(36)}`,
      name: customName.trim(),
      api: customBaseUrl.trim().replace(/\/+$/, ''),
      protocol: customProtocol,
      modelId: customDefaultModel.trim(),
      allowKeyless: customKeyless,
    };
    onAddCustomProvider(def, customApiKey.trim() || undefined);
    setCustomName('');
    setCustomBaseUrl('https://');
    setCustomApiKey('');
    setCustomDefaultModel('');
    setCustomKeyless(false);
    setShowCustomForm(false);
    setSelectedId(def.id);
  };

  const saveQuickKeyForProvider = (
    providerId: string,
    rawKey: string,
    defaultFreeModel: string
  ) => {
    const cleanKey = rawKey.trim();
    if (!cleanKey) return;
    const target = providers.find((p) => p.id === providerId);
    const existing = configs[providerId] || (target ? DEFAULT_CONFIG(target) : null);
    if (!existing) return;

    const alreadyHas = existing.keys.some((k) => k.key.trim() === cleanKey);
    const nextKeys: ApiKeyEntry[] = alreadyHas
      ? existing.keys
      : [
          ...existing.keys,
          {
            id: `k_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            label: `Free Key #${existing.keys.length + 1}`,
            key: cleanKey,
            enabled: true,
            requestsCount: 0,
          },
        ];
    const modelId =
      existing.selectedModelId ||
      target?.models.find((m) => m.id === defaultFreeModel)?.id ||
      target?.models.find((m) => m.free)?.id ||
      target?.models[0]?.id ||
      defaultFreeModel;

    onSaveConfig(providerId, {
      ...existing,
      authMode: 'key',
      keys: nextKeys,
      selectedModelId: modelId,
    });
    onSelectModel(providerId, modelId);
    setQuickPasteTargetId(null);
    setQuickPasteValue('');
    setQuickSetupToast(`Connected ${target?.name || providerId} (${modelId})`);
    setTimeout(() => setQuickSetupToast(null), 2600);
  };

  const handleOneTapClipboardPaste = async (providerId: string, defaultFreeModel: string) => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim().length >= 8) {
        saveQuickKeyForProvider(providerId, text, defaultFreeModel);
        return;
      }
    } catch {
      // Clipboard API blocked in WebView; fall back to inline paste input
    }
    setQuickPasteTargetId((cur) => (cur === providerId ? null : providerId));
    setQuickPasteValue('');
  };

  const combinedModels: CatalogModel[] = selectedProvider
    ? [
        ...(activeConfig?.discoveredModels || []),
        ...selectedProvider.models.filter(
          (m) => !(activeConfig?.discoveredModels || []).some((dm) => dm.id === m.id)
        ),
      ]
    : [];

  const filteredModels = combinedModels.filter((m) => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return true;
    return m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
  });

  const freeCount = providers.filter((p) => p.freeTier).length;
  // One clean card per provider: the ones shown in the Free Tier quick-setup section are
  // removed from the directory list below (no duplicate Gemini/Groq boxes).
  const freeQuickIds = new Set<string>(FREE_TIER_QUICK_SETUP.map((item) => item.providerId));
  const showFreeSection = !search.trim() && (tab === 'all' || tab === 'free');
  const directoryProviders = excludeQuickSetupDuplicates(
    filteredProviders,
    freeQuickIds,
    showFreeSection
  );
  const connectedCount = providers.filter((p) => isProviderConnected(p, configs[p.id])).length;

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div className="cx-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cx-sheet-handle" />

        {/* Header */}
        <div className="cx-sheet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {(selectedProvider || showCustomForm) && (
              <button
                type="button"
                className="cx-icon-btn"
                style={{ width: 32, height: 32 }}
                onClick={() => {
                  setSelectedId(null);
                  setShowCustomForm(false);
                  setTestResult(null);
                }}
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div>
              <h2 className="cx-sheet-title">
                {showCustomForm
                  ? 'Add Custom Provider'
                  : selectedProvider
                    ? selectedProvider.name
                    : 'Connect a provider'}
              </h2>
              {!selectedProvider && !showCustomForm && (
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {providers.length} providers · {freeCount} free-tier · {catalogSource}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {!selectedProvider && !showCustomForm && (
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={handleSyncCatalog}
                disabled={syncing}
                style={{ padding: '6px 10px', fontSize: 11.5 }}
                title="Sync live models.dev directory"
              >
                <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
                {syncing ? 'Syncing…' : 'Sync'}
              </button>
            )}
            <button type="button" className="cx-icon-btn" onClick={onClose} style={{ width: 32, height: 32 }}>
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Custom Provider Form */}
        {showCustomForm && (
          <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Add any OpenAI-compatible, Anthropic, or Gemini-compatible endpoint (local tunnel, self-hosted vLLM, LiteLLM, or private gateway).
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>Provider Display Name</span>
              <input
                className="cx-input"
                placeholder="e.g. My LiteLLM Gateway"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>API Base URL</span>
              <input
                className="cx-input"
                placeholder="https://api.example.com/v1"
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>Protocol</span>
              <select
                className="cx-input"
                value={customProtocol}
                onChange={(e) => setCustomProtocol(e.target.value as ApiProtocol)}
              >
                <option value="openai">OpenAI-Compatible (/chat/completions)</option>
                <option value="anthropic">Anthropic Messages (/messages)</option>
                <option value="gemini">Google Gemini REST</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>Default Model ID</span>
              <input
                className="cx-input"
                placeholder="e.g. gpt-4o-mini or deepseek-r1"
                value={customDefaultModel}
                onChange={(e) => setCustomDefaultModel(e.target.value)}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>API Key (optional if Keyless)</span>
              <input
                className="cx-input"
                type="password"
                placeholder="sk-..."
                value={customApiKey}
                onChange={(e) => setCustomApiKey(e.target.value)}
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={customKeyless}
                onChange={(e) => setCustomKeyless(e.target.checked)}
              />
              <span>Allow requests without an API key (Keyless / Local Server)</span>
            </label>

            <button
              type="button"
              className="cx-primary-btn"
              onClick={handleSaveCustomProvider}
              disabled={!customName.trim() || !customBaseUrl.trim() || !customDefaultModel.trim()}
            >
              <Plus size={15} /> Save Custom Provider
            </button>
          </div>
        )}

        {/* Provider Detail & Key Rotation Manager */}
        {selectedProvider && activeConfig && !showCustomForm && (
          <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              {selectedProvider.authBadges.map((b) => (
                <span key={b} className="cx-badge">
                  {b}
                </span>
              ))}
              {selectedProvider.freeTier && (
                <span className="cx-badge free">
                  <Zap size={11} /> Free Tier
                </span>
              )}
              <span className="cx-badge">{selectedProvider.protocol}</span>
              {selectedProvider.isCustom && (
                <button
                  type="button"
                  className="cx-badge danger"
                  style={{ cursor: 'pointer', marginLeft: 'auto' }}
                  onClick={() => {
                    onDeleteCustomProvider(selectedProvider.id);
                    setSelectedId(null);
                  }}
                >
                  <Trash2 size={11} /> Remove Custom
                </button>
              )}
            </div>

            {selectedProvider.freeNote && (
              <div
                style={{
                  fontSize: 12,
                  color: '#6ee7b7',
                  background: 'rgba(16, 185, 129, 0.08)',
                  border: '1px solid rgba(16, 185, 129, 0.25)',
                  borderRadius: 10,
                  padding: '8px 10px',
                }}
              >
                {selectedProvider.freeNote}
              </div>
            )}

            {/* Auth Mode Selector */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(['key', 'sign_in', 'server_login', 'keyless'] as AuthMode[])
                .filter(
                  (m) =>
                    selectedProvider.authModes.includes(m) ||
                    m === 'server_login' ||
                    m === 'keyless'
                )
                .map((mode) => {
                  const active = activeConfig.authMode === mode;
                  const label =
                    mode === 'key'
                      ? 'API Key'
                      : mode === 'sign_in'
                        ? 'OAuth / Sign In'
                        : mode === 'server_login'
                          ? 'Server Login'
                          : 'Keyless';
                  return (
                    <button
                      key={mode}
                      type="button"
                      className={`cx-chip ${active ? 'active' : ''}`}
                      onClick={() =>
                        updateActiveConfig({
                          authMode: mode,
                          allowKeyless: mode === 'keyless' ? true : activeConfig.allowKeyless,
                        })
                      }
                    >
                      {mode === 'key' && <KeyRound size={12} />}
                      {mode === 'sign_in' && <UserCheck size={12} />}
                      {mode === 'server_login' && <Server size={12} />}
                      {mode === 'keyless' && <Sparkles size={12} />}
                      {label}
                    </button>
                  );
                })}
            </div>

            {/* Base URL + Template Params */}
            <div
              style={{
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 12,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Endpoint Base URL
                </span>
                {activeConfig.customBaseUrl && (
                  <button
                    type="button"
                    className="cx-copy-btn"
                    onClick={() => updateActiveConfig({ customBaseUrl: '' })}
                  >
                    Reset default
                  </button>
                )}
              </div>
              <input
                className="cx-input"
                value={activeConfig.customBaseUrl ?? selectedProvider.api}
                onChange={(e) => updateActiveConfig({ customBaseUrl: e.target.value })}
                placeholder="https://api.provider.com/v1"
              />
              {selectedProvider.requiresUrlFields?.map((field) => (
                <label
                  key={field}
                  style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5 }}
                >
                  <span style={{ color: 'var(--text-secondary)' }}>Required field: {field}</span>
                  <input
                    className="cx-input"
                    placeholder={`Enter ${field}`}
                    value={activeConfig.serverParams?.[field] || ''}
                    onChange={(e) =>
                      updateActiveConfig({
                        serverParams: {
                          ...(activeConfig.serverParams || {}),
                          [field]: e.target.value,
                        },
                      })
                    }
                  />
                </label>
              ))}
              <div style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                Resolved: {resolveProviderBaseUrl(selectedProvider, activeConfig) || 'Missing URL'}
              </div>
            </div>

            {/* Sign-in / OAuth Token Input */}
            {activeConfig.authMode === 'sign_in' && (
              <div
                style={{
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 12,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                  OAuth / Session Bearer Token
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Paste your OAuth access token or Personal Access Token for {selectedProvider.name}.
                </div>
                <input
                  className="cx-input"
                  type="password"
                  placeholder="Paste OAuth / Bearer token..."
                  value={activeConfig.oauthToken || ''}
                  onChange={(e) => updateActiveConfig({ oauthToken: e.target.value })}
                />
              </div>
            )}

            {/* Multi-Key Rotation Manager */}
            {activeConfig.authMode !== 'sign_in' && activeConfig.authMode !== 'keyless' && (
              <div
                style={{
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 12,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                    API Keys & Rotation ({activeConfig.keys.length})
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className={`cx-chip ${activeConfig.rotationMode === 'failover' ? 'active' : ''}`}
                      onClick={() => updateActiveConfig({ rotationMode: 'failover' })}
                    >
                      Failover
                    </button>
                    <button
                      type="button"
                      className={`cx-chip ${activeConfig.rotationMode === 'round-robin' ? 'active' : ''}`}
                      onClick={() => updateActiveConfig({ rotationMode: 'round-robin' })}
                    >
                      Round-Robin
                    </button>
                  </div>
                </div>

                {selectedProvider.env.length > 0 && (
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Env convention: {selectedProvider.env.join(', ')}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="cx-input"
                    style={{ width: '32%' }}
                    placeholder="Label"
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                  />
                  <input
                    className="cx-input"
                    type="password"
                    placeholder="Paste API key..."
                    value={newKeyInput}
                    onChange={(e) => setNewKeyInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddSingleKey();
                    }}
                  />
                  <button
                    type="button"
                    className="cx-primary-btn"
                    onClick={handleAddSingleKey}
                    disabled={!newKeyInput.trim()}
                  >
                    <Plus size={15} />
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="cx-copy-btn"
                    onClick={() => setBulkKeysOpen((o) => !o)}
                  >
                    {bulkKeysOpen ? 'Hide Bulk Import' : '+ Bulk Paste Multiple Keys'}
                  </button>
                  <label
                    style={{
                      marginLeft: 'auto',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 11.5,
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(activeConfig.allowKeyless)}
                      onChange={(e) => updateActiveConfig({ allowKeyless: e.target.checked })}
                    />
                    Allow keyless
                  </label>
                </div>

                {bulkKeysOpen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <textarea
                      className="cx-input"
                      rows={3}
                      placeholder="Paste one API key per line for automatic 429 fallback..."
                      value={bulkKeysText}
                      onChange={(e) => setBulkKeysText(e.target.value)}
                    />
                    <button type="button" className="cx-secondary-btn" onClick={handleAddBulkKeys}>
                      Import Keys
                    </button>
                  </div>
                )}

                {activeConfig.keys.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {activeConfig.keys.map((entry) => {
                      const remaining = formatRemainingCooldown(entry.cooldownUntil);
                      return (
                        <div
                          key={entry.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '7px 9px',
                            borderRadius: 9,
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={entry.enabled}
                            onChange={(e) =>
                              updateActiveConfig({
                                keys: activeConfig.keys.map((k) =>
                                  k.id === entry.id ? { ...k, enabled: e.target.checked } : k
                                ),
                              })
                            }
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                              {entry.label}{' '}
                              <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>
                                {maskKey(entry.key)}
                              </span>
                            </div>
                            <div style={{ display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                                {entry.requestsCount} reqs
                              </span>
                              {remaining ? (
                                <span className="cx-badge warn">429 Cooldown {remaining}</span>
                              ) : entry.lastError ? (
                                <span className="cx-badge danger">Error</span>
                              ) : activeConfig.lastModelError ? (
                                <span className="cx-badge warn" title={activeConfig.lastModelError}>
                                  Model issue
                                </span>
                              ) : (
                                <span className="cx-badge free">Ready</span>
                              )}
                            </div>
                          </div>
                          {remaining && (
                            <button
                              type="button"
                              className="cx-copy-btn"
                              onClick={() =>
                                updateActiveConfig({
                                  keys: activeConfig.keys.map((k) =>
                                    k.id === entry.id
                                      ? { ...k, cooldownUntil: undefined, lastError: undefined }
                                      : k
                                  ),
                                })
                              }
                            >
                              Reset
                            </button>
                          )}
                          <button
                            type="button"
                            className="cx-icon-btn"
                            style={{ width: 28, height: 28, color: '#f87171' }}
                            onClick={() =>
                              updateActiveConfig({
                                keys: activeConfig.keys.filter((k) => k.id !== entry.id),
                              })
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Test Connection */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={handleRunTest}
                disabled={testing}
              >
                <Wifi size={14} />
                {testing ? 'Testing…' : 'Test Connection & Fetch Models'}
              </button>
              {activeConfig.lastModelError && (
                <span
                  className="cx-badge warn"
                  title="The saved model stopped responding. It will be auto-healed on the next request or Test."
                >
                  Model issue · auto-heal pending
                </span>
              )}
              {testResult && (
                <span className={`cx-badge ${testResult.ok ? 'free' : 'danger'}`}>
                  {testResult.message}
                </span>
              )}
            </div>

            {/* Model Picker inside Provider */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                <span>Models ({combinedModels.length})</span>
                {activeConfig.verifiedModelId ? (
                  <span
                    className="cx-badge free cx-mono"
                    style={{ fontWeight: 500 }}
                    title="Last model that answered successfully (persisted working pair)"
                  >
                    Verified: {activeConfig.verifiedModelId}
                  </span>
                ) : activeConfig.lastModelError ? (
                  <span className="cx-badge warn" style={{ fontWeight: 500 }}>
                    Stale selection
                  </span>
                ) : null}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="cx-input"
                  placeholder="Enter custom model ID or filter below..."
                  value={customModelId || modelSearch}
                  onChange={(e) => {
                    setModelSearch(e.target.value);
                    setCustomModelId(e.target.value);
                  }}
                />
                {customModelId.trim() && (
                  <button
                    type="button"
                    className="cx-primary-btn"
                    onClick={() => {
                      updateActiveConfig({ selectedModelId: customModelId.trim() });
                      onSelectModel(selectedProvider.id, customModelId.trim());
                      onClose();
                    }}
                  >
                    Use
                  </button>
                )}
              </div>

              <div
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 12,
                  overflow: 'hidden',
                }}
              >
                {filteredModels.slice(0, 80).map((m) => {
                  const isActive =
                    activeProviderId === selectedProvider.id && activeModelId === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className="cx-provider-row"
                      style={{
                        background: isActive ? 'rgba(124, 140, 255, 0.12)' : undefined,
                      }}
                      onClick={() => {
                        updateActiveConfig({ selectedModelId: m.id });
                        onSelectModel(selectedProvider.id, m.id);
                        onClose();
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {m.name}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-muted)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {m.id}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexShrink: 0 }}>
                        {m.free && <span className="cx-badge free">FREE</span>}
                        {m.reasoning && <span className="cx-badge">Think</span>}
                        {m.vision && <span className="cx-badge">Vision</span>}
                        {m.ctx ? <span className="cx-badge">{Math.round(m.ctx / 1000)}K</span> : null}
                        {isActive && <CheckCircle2 size={15} color="#7c8cff" />}
                      </div>
                    </button>
                  );
                })}
                {filteredModels.length === 0 && (
                  <div style={{ padding: 14, fontSize: 12.5, color: 'var(--text-muted)' }}>
                    No preset models matched. Type a model ID above and tap Use.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Main 340+ Provider Directory */}
        {!selectedProvider && !showCustomForm && (
          <>
            <div style={{ padding: '10px 14px 4px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ position: 'relative' }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 11,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }}
                />
                <input
                  className="cx-input"
                  placeholder="Search 340 providers"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setVisibleLimit(80);
                  }}
                  style={{ paddingLeft: 34 }}
                />
              </div>

              {syncMessage && (
                <div style={{ fontSize: 11.5, color: '#38bdf8' }}>{syncMessage}</div>
              )}

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: useFreeBuiltInMode
                    ? 'rgba(16, 185, 129, 0.1)'
                    : 'var(--bg-primary)',
                  border: useFreeBuiltInMode
                    ? '1px solid rgba(16, 185, 129, 0.35)'
                    : '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: 12 }}>
                  <div style={{ fontWeight: 600 }}>Use without an account / Free Built-in Endpoints</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Routes fallback to your configured keyless/local endpoints
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={useFreeBuiltInMode}
                  onChange={(e) => onToggleFreeBuiltInMode(e.target.checked)}
                />
              </div>
            </div>

            <div className="cx-chips-row">
              <button
                type="button"
                className={`cx-chip ${tab === 'all' ? 'active' : ''}`}
                onClick={() => setTab('all')}
              >
                All ({providers.length})
              </button>
              <button
                type="button"
                className={`cx-chip ${tab === 'free' ? 'free-active' : ''}`}
                onClick={() => setTab('free')}
              >
                <Zap size={12} /> Free / Ready-to-Use ({freeCount})
              </button>
              <button
                type="button"
                className={`cx-chip ${tab === 'connected' ? 'active' : ''}`}
                onClick={() => setTab('connected')}
              >
                <ShieldCheck size={12} /> Connected ({connectedCount})
              </button>
              <button
                type="button"
                className={`cx-chip ${tab === 'key' ? 'active' : ''}`}
                onClick={() => setTab('key')}
              >
                key
              </button>
              <button
                type="button"
                className={`cx-chip ${tab === 'sign_in' ? 'active' : ''}`}
                onClick={() => setTab('sign_in')}
              >
                sign in
              </button>
              <button
                type="button"
                className={`cx-chip ${tab === 'server_login' ? 'active' : ''}`}
                onClick={() => setTab('server_login')}
              >
                server login
              </button>
            </div>

            <div
              style={{ flex: 1, overflowY: 'auto' }}
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollTop + el.clientHeight >= el.scrollHeight - 180) {
                  setVisibleLimit((prev) =>
                    prev < directoryProviders.length ? prev + 80 : prev
                  );
                }
              }}
            >
              {/* Free Tier (1-Click Setup) Section */}
              {showFreeSection && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderBottom: '1px solid var(--border-subtle)',
                    background: 'rgba(16, 185, 129, 0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#6ee7b7' }}>
                      <Zap size={14} /> Free Tier (1-Click Setup)
                    </div>
                    <button
                      type="button"
                      className="cx-badge free"
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        onSelectModel('pollinations', DEFAULT_POLLINATIONS_MODEL);
                        onClose();
                      }}
                    >
                      Use Keyless Now
                    </button>
                  </div>

                  {quickSetupToast && (
                    <div className="cx-badge free" style={{ width: 'fit-content' }}>
                      {quickSetupToast}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {FREE_TIER_QUICK_SETUP.map((item) => {
                      const p = providers.find((x) => x.id === item.providerId);
                      const connected = p ? isProviderConnected(p, configs[item.providerId]) : false;
                      const showInline = quickPasteTargetId === item.providerId;

                      return (
                        <div
                          key={item.providerId}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 10,
                            background: 'var(--bg-primary)',
                            border: connected
                              ? '1px solid rgba(16, 185, 129, 0.4)'
                              : '1px solid var(--border-subtle)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <button
                              type="button"
                              style={{
                                background: 'transparent',
                                border: 'none',
                                padding: 0,
                                textAlign: 'left',
                                cursor: 'pointer',
                                minWidth: 0,
                                flex: 1,
                              }}
                              onClick={() => {
                                setSelectedId(item.providerId);
                                setModelSearch('');
                                setCustomModelId('');
                                setTestResult(null);
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span style={{ fontSize: 12.5, fontWeight: 600 }}>{item.title}</span>
                                {connected && <span className="cx-badge free">ready</span>}
                              </div>
                              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                                {item.summary}
                              </div>
                            </button>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                              <a
                                href={item.signupUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="cx-copy-btn"
                                style={{
                                  textDecoration: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                Get Key <ExternalLink size={11} />
                              </a>
                              <button
                                type="button"
                                className="cx-primary-btn"
                                style={{ padding: '4px 9px', fontSize: 11 }}
                                onClick={() =>
                                  void handleOneTapClipboardPaste(
                                    item.providerId,
                                    item.defaultFreeModel
                                  )
                                }
                              >
                                <ClipboardPaste size={12} /> Paste Key
                              </button>
                            </div>
                          </div>

                          {showInline && (
                            <div style={{ display: 'flex', gap: 6 }}>
                              <input
                                className="cx-input"
                                type="password"
                                placeholder={`Paste ${item.title} key...`}
                                value={quickPasteValue}
                                onChange={(e) => setQuickPasteValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    saveQuickKeyForProvider(
                                      item.providerId,
                                      quickPasteValue,
                                      item.defaultFreeModel
                                    );
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="cx-primary-btn"
                                style={{ padding: '6px 12px', fontSize: 12 }}
                                disabled={!quickPasteValue.trim()}
                                onClick={() =>
                                  saveQuickKeyForProvider(
                                    item.providerId,
                                    quickPasteValue,
                                    item.defaultFreeModel
                                  )
                                }
                              >
                                Save
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Pinned Custom OpenAI-Compatible Provider Entry */}
              <button
                type="button"
                className="cx-provider-row"
                style={{ background: 'rgba(124, 140, 255, 0.05)' }}
                onClick={() => setShowCustomForm(true)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      background: 'rgba(124, 140, 255, 0.16)',
                      border: '1px solid rgba(124, 140, 255, 0.35)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Plus size={15} color="#a5b4fc" />
                  </div>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                      Custom OpenAI-Compatible Provider
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      Add any OpenAI-compatible API
                    </div>
                  </div>
                </div>
                <span className="cx-badge connected">custom</span>
              </button>

              {directoryProviders.slice(0, visibleLimit).map((p) => {
                const cfg = configs[p.id];
                const connected = isProviderConnected(p, cfg);
                const enabledKeysCount = cfg?.keys.filter((k) => k.enabled && k.key.trim()).length || 0;

                return (
                  <button
                    key={p.id}
                    type="button"
                    className="cx-provider-row"
                    onClick={() => {
                      setSelectedId(p.id);
                      setModelSearch('');
                      setCustomModelId('');
                      setTestResult(null);
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 8,
                          background: 'var(--bg-elevated)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 12,
                          fontWeight: 700,
                          color: providerColor(p.id),
                          flexShrink: 0,
                        }}
                      >
                        {p.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {p.name}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-muted)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {p.models.length} models · {p.api || 'Custom endpoint'}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                      {p.authModes[0] === 'keyless' ? (
                        <span className="cx-free-glow">
                          <Zap size={10} /> FREE • No Key
                        </span>
                      ) : p.freeTier ? (
                        <span className="cx-badge free">FREE</span>
                      ) : null}
                      {connected && (
                        <span className="cx-badge connected">
                          {enabledKeysCount > 1 ? `${enabledKeysCount} keys` : 'connected'}
                        </span>
                      )}
                      <span className="cx-badge">{p.authBadges.join(' · ')}</span>
                    </div>
                  </button>
                );
              })}

              {directoryProviders.length === 0 && (
                <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  No providers match "{search}". Try adding a Custom OpenAI-Compatible Provider above.
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
