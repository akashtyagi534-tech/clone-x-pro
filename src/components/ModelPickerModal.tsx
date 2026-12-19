import { useEffect, useMemo, useState } from 'react';
import { Check, Search, ShieldCheck, Sparkles, X, Zap } from 'lucide-react';
import { HF_HUB_CURATED_MODELS, OPENROUTER_FREE_POOL } from '../lib/aiClient';
import { isProviderConnected } from '../lib/catalog';
import { formatProviderQuotaBadge, loadAllProviderUsage } from '../lib/storage';
import type { CatalogModel, CatalogProvider, ProviderConfig, ProviderDailyUsage } from '../types/ai';

interface ModelPickerModalProps {
  open: boolean;
  providers: CatalogProvider[];
  configs: Record<string, ProviderConfig>;
  usageByProvider?: Record<string, ProviderDailyUsage>;
  activeProviderId: string;
  activeModelId: string;
  initialTab?: ModelChip;
  onClose: () => void;
  onSelect: (providerId: string, modelId: string) => void;
  onOpenConnect: () => void;
}

export type ModelChip = 'free' | 'hf-hub' | 'connected' | 'all';

const FLAGSHIP_HUB_IDS = new Set([
  'pollinations',
  'huggingface',
  'openrouter',
  'google',
  'groq',
  'mistral',
  'nvidia',
]);

interface FlattenedModel {
  provider: CatalogProvider;
  model: CatalogModel;
  connected: boolean;
}

export function ModelPickerModal({
  open,
  providers,
  configs,
  usageByProvider,
  activeProviderId,
  activeModelId,
  initialTab = 'free',
  onClose,
  onSelect,
  onOpenConnect,
}: ModelPickerModalProps) {
  const [chip, setChip] = useState<ModelChip>(initialTab);
  const [query, setQuery] = useState('');
  const [hfSuffix, setHfSuffix] = useState<':fastest' | ':cheapest'>(':fastest');

  const resolvedUsage = useMemo(
    () => usageByProvider ?? loadAllProviderUsage(),
    [usageByProvider, open]
  );

  useEffect(() => {
    if (open) setChip(initialTab);
  }, [open, initialTab]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: FlattenedModel[] = [];

    if (chip === 'hf-hub') {
      const hfProvider = providers.find((p) => p.id === 'huggingface');
      const orProvider = providers.find((p) => p.id === 'openrouter');
      if (hfProvider) {
        const hfConnected = isProviderConnected(hfProvider, configs.huggingface);
        for (const m of HF_HUB_CURATED_MODELS) {
          const idWithSuffix = m.id.replace(/:(fastest|cheapest)$/, hfSuffix);
          if (q && !idWithSuffix.toLowerCase().includes(q) && !m.name.toLowerCase().includes(q)) {
            continue;
          }
          out.push({
            provider: hfProvider,
            model: {
              id: idWithSuffix,
              name: `${m.name.replace(/\(.*\)/, '')}(${hfSuffix})`,
              free: true,
              reasoning: m.role === 'reasoning',
              vision: m.role === 'vision',
            },
            connected: hfConnected,
          });
        }
      }
      if (orProvider) {
        const orConnected = isProviderConnected(orProvider, configs.openrouter);
        for (const freeId of OPENROUTER_FREE_POOL) {
          if (q && !freeId.toLowerCase().includes(q)) continue;
          out.push({
            provider: orProvider,
            model: { id: freeId, name: freeId, free: true },
            connected: orConnected,
          });
        }
      }
      return out;
    }

    for (const p of providers) {
      const cfg = configs[p.id];
      const connected = isProviderConnected(p, cfg);
      if (chip === 'connected' && !connected) continue;
      if (chip === 'free' && !p.freeTier && !connected) continue;

      const models = [
        ...(cfg?.discoveredModels || []),
        ...p.models.filter(
          (m) => !(cfg?.discoveredModels || []).some((dm) => dm.id === m.id)
        ),
      ].filter(
        // Image/audio-only models (e.g. gemini-2.5-flash-image) belong to their own studio
        // modes, never to the text chat model list.
        (m) =>
          !/(?:^|[-_/])(image|imagen|dall-e|tts|embedding|whisper|veo|sora)(?:$|[-_/])/i.test(
            m.id
          )
      );

      let addedForProvider = 0;
      const perProviderCap = q ? 80 : 8;
      for (const m of models) {
        if (chip === 'free' && !m.free && !p.authModes.includes('keyless')) continue;
        if (
          q &&
          !m.id.toLowerCase().includes(q) &&
          !m.name.toLowerCase().includes(q) &&
          !p.name.toLowerCase().includes(q)
        ) {
          continue;
        }
        out.push({ provider: p, model: m, connected });
        addedForProvider += 1;
        if (out.length >= 220) return out;
        if (addedForProvider >= perProviderCap) break;
      }
    }
    return out;
  }, [providers, configs, chip, query]);

  if (!open) return null;

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div className="cx-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cx-sheet-handle" />
        <div className="cx-sheet-header">
          <h2 className="cx-sheet-title">Select Model</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => {
                onClose();
                onOpenConnect();
              }}
            >
              + Connect Provider
            </button>
            <button type="button" className="cx-icon-btn" style={{ width: 32, height: 32 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="cx-chips-row">
          <button
            type="button"
            className={`cx-chip ${chip === 'free' ? 'free-active' : ''}`}
            onClick={() => setChip('free')}
          >
            <Zap size={12} /> Free / Ready-to-Use
          </button>
          <button
            type="button"
            className={`cx-chip ${chip === 'hf-hub' ? 'active' : ''}`}
            onClick={() => setChip('hf-hub')}
          >
            <Sparkles size={12} /> HF Hub / :free
          </button>
          <button
            type="button"
            className={`cx-chip ${chip === 'connected' ? 'active' : ''}`}
            onClick={() => setChip('connected')}
          >
            <ShieldCheck size={12} /> Connected Only
          </button>
          <button
            type="button"
            className={`cx-chip ${chip === 'all' ? 'active' : ''}`}
            onClick={() => setChip('all')}
          >
            All Catalog
          </button>
        </div>

        {chip === 'hf-hub' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 14px',
              background: 'var(--bg-canvas)',
              borderBottom: '1px solid var(--border-subtle)',
              fontSize: 11.5,
            }}
          >
            <span style={{ color: 'var(--text-secondary)' }}>HF Router Routing Policy:</span>
            <div style={{ display: 'flex', gap: 5 }}>
              {([':fastest', ':cheapest'] as const).map((sfx) => (
                <button
                  key={sfx}
                  type="button"
                  className={`cx-chip cx-mono ${hfSuffix === sfx ? 'active' : ''}`}
                  style={{ padding: '2px 8px', fontSize: 11 }}
                  onClick={() => setHfSuffix(sfx)}
                >
                  {sfx}
                </button>
              ))}
            </div>
          </div>
        )}

        <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-subtle)' }}>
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
              placeholder="Search models (DeepSeek, Gemini, Llama, Qwen, Claude...)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ paddingLeft: 34 }}
            />
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto' }}>
          {items.map(({ provider, model, connected }) => {
            const active =
              provider.id === activeProviderId && model.id === activeModelId;
            return (
              <button
                key={`${provider.id}:${model.id}`}
                type="button"
                className="cx-provider-row"
                style={{
                  background: active ? 'rgba(124, 140, 255, 0.12)' : undefined,
                }}
                onClick={() => {
                  onSelect(provider.id, model.id);
                  onClose();
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {model.name}
                    </span>
                    {FLAGSHIP_HUB_IDS.has(provider.id) && (
                      <span className="cx-badge cx-mono" style={{ fontSize: 9.5, padding: '1px 5px' }}>
                        HUB
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--text-secondary)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {provider.name} · {model.id}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <span
                    className="cx-badge cx-mono"
                    style={{ fontSize: 9.5, color: 'var(--text-muted)' }}
                    title="Live 5-hour window and 24-hour request count"
                  >
                    {formatProviderQuotaBadge(resolvedUsage[provider.id])}
                  </span>
                  {provider.authModes[0] === 'keyless' ? (
                    <span className="cx-free-glow">
                      <Zap size={10} /> FREE • No Key Needed
                    </span>
                  ) : (model.free || provider.freeTier) ? (
                    <span className="cx-badge free">FREE</span>
                  ) : null}
                  {connected && <span className="cx-badge connected">ready</span>}
                  {active && <Check size={15} color="#38bdf8" />}
                </div>
              </button>
            );
          })}
          {items.length === 0 && (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
              No models match. Switch to All Catalog or connect a provider first.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
