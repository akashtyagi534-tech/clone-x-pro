import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { SYSTEM_PROMPT_PRESETS } from '../lib/storage';
import type { AppSettings } from '../types/ai';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (next: AppSettings) => void;
  onClearAllThreads: () => void;
}

export function SettingsModal({
  open,
  settings,
  onClose,
  onSave,
  onClearAllThreads,
}: SettingsModalProps) {
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('http://127.0.0.1:11434/v1');
  const [newModel, setNewModel] = useState('');

  if (!open) return null;

  const update = (patch: Partial<AppSettings>) => onSave({ ...settings, ...patch });

  const addPreset = () => {
    if (!newName.trim() || !newUrl.trim() || !newModel.trim()) return;
    update({
      freeEndpointPresets: [
        ...settings.freeEndpointPresets,
        {
          id: `ep_${Date.now().toString(36)}`,
          name: newName.trim(),
          baseUrl: newUrl.trim().replace(/\/+$/, ''),
          modelId: newModel.trim(),
          apiKey: '',
          enabled: true,
        },
      ],
    });
    setNewName('');
    setNewModel('');
  };

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div className="cx-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cx-sheet-handle" />
        <div className="cx-sheet-header">
          <h2 className="cx-sheet-title">Settings & System Prompt</h2>
          <button type="button" className="cx-icon-btn" style={{ width: 32, height: 32 }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* System Prompt Presets */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>System Prompt</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {SYSTEM_PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`cx-chip ${settings.systemPrompt === preset.prompt ? 'active' : ''}`}
                  onClick={() => update({ systemPrompt: preset.prompt })}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <textarea
              className="cx-input"
              rows={4}
              value={settings.systemPrompt}
              onChange={(e) => update({ systemPrompt: e.target.value })}
              placeholder="Custom system instructions..."
            />
          </div>

          {/* Sampling parameters */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>Temperature ({settings.temperature.toFixed(1)})</span>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.1"
                value={settings.temperature}
                onChange={(e) => update({ temperature: Number(e.target.value) })}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>Max Tokens</span>
              <input
                className="cx-input"
                type="number"
                min={256}
                max={65536}
                step={256}
                value={settings.maxTokens}
                onChange={(e) => update({ maxTokens: Math.max(256, Number(e.target.value) || 4096) })}
              />
            </label>
          </div>

          {/* Free & Fallback Toggles */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, cursor: 'pointer' }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Use without an account / Free Built-in Endpoints</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Include user-configured keyless endpoints in request routing
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.useFreeBuiltInMode}
                onChange={(e) => update({ useFreeBuiltInMode: e.target.checked })}
              />
            </label>

            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, cursor: 'pointer' }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Auto-Fallback Across Connected Providers</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Automatically switch provider if all keys hit 429 rate limits
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoFallbackProviders}
                onChange={(e) => update({ autoFallbackProviders: e.target.checked })}
              />
            </label>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>Configured Keyless / Free Endpoints</div>
              {settings.freeEndpointPresets.map((ep) => (
                <div
                  key={ep.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 9,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={ep.enabled}
                    onChange={(e) =>
                      update({
                        freeEndpointPresets: settings.freeEndpointPresets.map((item) =>
                          item.id === ep.id ? { ...item, enabled: e.target.checked } : item
                        ),
                      })
                    }
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>{ep.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                      {ep.baseUrl} · {ep.modelId}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cx-icon-btn"
                    style={{ width: 28, height: 28, color: '#f87171' }}
                    onClick={() =>
                      update({
                        freeEndpointPresets: settings.freeEndpointPresets.filter((item) => item.id !== ep.id),
                      })
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                <input
                  className="cx-input"
                  placeholder="Endpoint label (e.g. Termux Ollama)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="cx-input"
                    placeholder="Base URL (http://127.0.0.1:11434/v1)"
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                  />
                  <input
                    className="cx-input"
                    style={{ width: '42%' }}
                    placeholder="Model ID"
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="cx-secondary-btn"
                  onClick={addPreset}
                  disabled={!newName.trim() || !newUrl.trim() || !newModel.trim()}
                >
                  <Plus size={14} /> Add Free / Local Endpoint
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="cx-secondary-btn"
            style={{ color: '#f87171', borderColor: 'rgba(239, 68, 68, 0.35)' }}
            onClick={() => {
              onClearAllThreads();
              onClose();
            }}
          >
            <Trash2 size={14} /> Clear All Chat History
          </button>
        </div>
      </div>
    </div>
  );
}
