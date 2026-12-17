import { useMemo, useState } from 'react';
import { Check, Search, ShieldCheck, X, Zap } from 'lucide-react';
import { isProviderConnected } from '../lib/catalog';
import type { CatalogModel, CatalogProvider, ProviderConfig } from '../types/ai';

interface ModelPickerModalProps {
  open: boolean;
  providers: CatalogProvider[];
  configs: Record<string, ProviderConfig>;
  activeProviderId: string;
  activeModelId: string;
  onClose: () => void;
  onSelect: (providerId: string, modelId: string) => void;
  onOpenConnect: () => void;
}

type ModelChip = 'free' | 'connected' | 'all';

interface FlattenedModel {
  provider: CatalogProvider;
  model: CatalogModel;
  connected: boolean;
}

export function ModelPickerModal({
  open,
  providers,
  configs,
  activeProviderId,
  activeModelId,
  onClose,
  onSelect,
  onOpenConnect,
}: ModelPickerModalProps) {
  const [chip, setChip] = useState<ModelChip>('free');
  const [query, setQuery] = useState('');

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: FlattenedModel[] = [];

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
      ];

      for (const m of models) {
        if (chip === 'free' && !m.free && !p.freeTier) continue;
        if (
          q &&
          !m.id.toLowerCase().includes(q) &&
          !m.name.toLowerCase().includes(q) &&
          !p.name.toLowerCase().includes(q)
        ) {
          continue;
        }
        out.push({ provider: p, model: m, connected });
        if (out.length >= 160) return out;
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
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {model.name}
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

                <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexShrink: 0 }}>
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
