import { useState } from 'react';
import { Cloud, GitBranch, KeyRound, Palette, Plus, Trash2, Wifi, X } from 'lucide-react';
import { testGitHubConnection } from '../lib/githubClient';
import { testRailwayConnection } from '../lib/railwayClient';
import { SYSTEM_PROMPT_PRESETS } from '../lib/storage';
import { resolveThemeDisplayName } from '../lib/themes';
import type { AppSettings, GitHubConfig } from '../types/ai';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  githubConfig: GitHubConfig;
  onClose: () => void;
  onSave: (next: AppSettings) => void;
  onSaveGitHub: (next: GitHubConfig) => void;
  onOpenThemeStudio: () => void;
  onClearAllThreads: () => void;
}

export function SettingsModal({
  open,
  settings,
  githubConfig,
  onClose,
  onSave,
  onSaveGitHub,
  onOpenThemeStudio,
  onClearAllThreads,
}: SettingsModalProps) {
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('http://127.0.0.1:11434/v1');
  const [newModel, setNewModel] = useState('');
  const [ghTesting, setGhTesting] = useState(false);
  const [ghTestMsg, setGhTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rwTesting, setRwTesting] = useState(false);
  const [rwTestMsg, setRwTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!open) return null;

  const update = (patch: Partial<AppSettings>) => onSave({ ...settings, ...patch });
  const updateGh = (patch: Partial<GitHubConfig>) =>
    onSaveGitHub({ ...githubConfig, ...patch });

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

  const handleTestGitHub = async () => {
    setGhTesting(true);
    setGhTestMsg(null);
    const res = await testGitHubConnection(githubConfig);
    setGhTesting(false);
    setGhTestMsg({ ok: res.ok, text: res.message });
  };

  const handleTestRailway = async () => {
    setRwTesting(true);
    setRwTestMsg(null);
    const res = await testRailwayConnection(settings.railway);
    setRwTesting(false);
    setRwTestMsg({ ok: res.ok, text: res.message });
  };

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div className="cx-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cx-sheet-handle" />
        <div className="cx-sheet-header">
          <h2 className="cx-sheet-title">IDE Settings, GitHub & System Prompt</h2>
          <button
            type="button"
            className="cx-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          {/* Appearance & Theme Studio Launcher */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <Palette size={17} color="var(--accent-primary)" />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  Appearance: {resolveThemeDisplayName(settings.themePreset)}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  18 curated themes + My Custom Theme color studio
                </div>
              </div>
            </div>
            <button
              type="button"
              className="cx-primary-btn"
              style={{ padding: '7px 12px', fontSize: 12 }}
              onClick={() => {
                onClose();
                onOpenThemeStudio();
              }}
            >
              <Palette size={13} /> Customize
            </button>
          </div>

          {/* GitHub Push & CI/CD Credentials */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <GitBranch size={15} color="#38bdf8" />
              <span>GitHub Push & CI/CD Integration</span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Stored locally on your device only. Used by the <strong>Push to GitHub</strong> action
              for files created in 11-Agent Build mode.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input
                className="cx-input"
                placeholder="GitHub Username"
                value={githubConfig.username}
                onChange={(e) => updateGh({ username: e.target.value })}
              />
              <input
                className="cx-input"
                placeholder="Repository Name"
                value={githubConfig.repo}
                onChange={(e) => updateGh({ repo: e.target.value })}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
              <input
                className="cx-input"
                placeholder="Branch (main)"
                value={githubConfig.branch}
                onChange={(e) => updateGh({ branch: e.target.value })}
              />
              <input
                className="cx-input"
                type="password"
                placeholder="GitHub PAT (repo + workflow scopes)"
                value={githubConfig.token}
                onChange={(e) => updateGh({ token: e.target.value })}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={handleTestGitHub}
                disabled={ghTesting}
              >
                <Wifi size={13} />
                {ghTesting ? 'Checking…' : 'Test GitHub Token'}
              </button>
              {ghTestMsg && (
                <span className={`cx-badge ${ghTestMsg.ok ? 'free' : 'danger'}`}>
                  {ghTestMsg.text}
                </span>
              )}
            </div>
          </div>

          {/* One-Tap Railway Auto-Deploy Config */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <Cloud size={15} color="#a78bfa" />
              <span>Railway Auto-Deploy</span>
            </div>
            <input
              className="cx-input"
              type="password"
              placeholder="Railway API Token"
              value={settings.railway.token}
              onChange={(e) =>
                update({ railway: { ...settings.railway, token: e.target.value } })
              }
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input
                className="cx-input"
                placeholder="Project ID"
                value={settings.railway.projectId}
                onChange={(e) =>
                  update({ railway: { ...settings.railway, projectId: e.target.value } })
                }
              />
              <input
                className="cx-input"
                placeholder="Service ID (optional)"
                value={settings.railway.serviceId}
                onChange={(e) =>
                  update({ railway: { ...settings.railway, serviceId: e.target.value } })
                }
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={handleTestRailway}
                disabled={rwTesting}
              >
                <Wifi size={13} /> {rwTesting ? 'Checking…' : 'Test Railway'}
              </button>
              {rwTestMsg && (
                <span className={`cx-badge ${rwTestMsg.ok ? 'free' : 'danger'}`}>
                  {rwTestMsg.text}
                </span>
              )}
            </div>
          </div>

          {/* Signed Release Keystore Manager */}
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <KeyRound size={15} color="#fbbf24" />
              <span>Signed Release Keystore Manager (.jks / .p12)</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Stored locally for CI signing secrets (`CXP_KEYSTORE_BASE64`, alias &amp; passwords). Never embedded in generated app files.
            </div>
            <textarea
              className="cx-input cx-mono"
              rows={2}
              placeholder="Base64 Keystore (.jks / .p12)"
              value={settings.keystore.keystoreBase64}
              onChange={(e) =>
                update({ keystore: { ...settings.keystore, keystoreBase64: e.target.value } })
              }
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
              <input
                className="cx-input"
                placeholder="Key Alias"
                value={settings.keystore.keyAlias}
                onChange={(e) =>
                  update({ keystore: { ...settings.keystore, keyAlias: e.target.value } })
                }
              />
              <input
                className="cx-input"
                type="password"
                placeholder="Store Pass"
                value={settings.keystore.keystorePassword}
                onChange={(e) =>
                  update({ keystore: { ...settings.keystore, keystorePassword: e.target.value } })
                }
              />
              <input
                className="cx-input"
                type="password"
                placeholder="Key Pass"
                value={settings.keystore.keyPassword}
                onChange={(e) =>
                  update({ keystore: { ...settings.keystore, keyPassword: e.target.value } })
                }
              />
            </div>
          </div>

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
              rows={3}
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
                onChange={(e) =>
                  update({ maxTokens: Math.max(256, Number(e.target.value) || 4096) })
                }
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
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  Use without an account / Free Built-in Endpoints
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Routes requests safely through free keyless & local endpoints
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.useFreeBuiltInMode}
                onChange={(e) => update({ useFreeBuiltInMode: e.target.checked })}
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  Auto-Fallback Across Connected Providers
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Automatically switch provider if all keys enter cooldown
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoFallbackProviders}
                onChange={(e) => update({ autoFallbackProviders: e.target.checked })}
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  Auto-Send After Cooldown Countdown
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Automatically resend queued prompt when free countdown reaches 0s
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoRetryAfterCooldown}
                onChange={(e) => update({ autoRetryAfterCooldown: e.target.checked })}
              />
            </label>

            <div
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                Configured Keyless / Free Endpoints
              </div>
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
                    <div
                      className="cx-mono"
                      style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}
                    >
                      {ep.baseUrl} · {ep.modelId}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cx-icon-btn"
                    style={{ width: 28, height: 28, color: '#f87171' }}
                    onClick={() =>
                      update({
                        freeEndpointPresets: settings.freeEndpointPresets.filter(
                          (item) => item.id !== ep.id
                        ),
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
