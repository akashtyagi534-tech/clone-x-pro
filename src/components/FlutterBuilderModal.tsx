import { useEffect, useState } from 'react';
import { Code2, Smartphone, Sparkles, X } from 'lucide-react';
import { FLUTTER_BUILD_PRESETS } from '../lib/flutterScaffold';
import type { FlutterProjectConfig } from '../types/ai';

interface FlutterBuilderModalProps {
  open: boolean;
  initialConfig: FlutterProjectConfig;
  onClose: () => void;
  onStart: (config: FlutterProjectConfig, stack: 'html5' | 'flutter') => void;
}

const PACKAGE_ID_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export function FlutterBuilderModal({
  open,
  initialConfig,
  onClose,
  onStart,
}: FlutterBuilderModalProps) {
  const [stack, setStack] = useState<'html5' | 'flutter'>('html5');
  const [config, setConfig] = useState<FlutterProjectConfig>(initialConfig);

  useEffect(() => {
    if (open) setConfig(initialConfig);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const patch = (next: Partial<FlutterProjectConfig>) =>
    setConfig((prev) => ({ ...prev, ...next }));

  const packageValid = PACKAGE_ID_RE.test(config.packageId.trim());
  const canStart = config.appName.trim().length > 0 && (stack === 'html5' || packageValid);

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div
        className="cx-sheet"
        style={{ maxHeight: '92vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cx-sheet-handle" />
        <div className="cx-sheet-header">
          <div>
            <h2 className="cx-sheet-title">New App Builder</h2>
            <div className="cx-mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Web/HTML live preview · Flutter APK via GitHub Actions
            </div>
          </div>
          <button type="button" className="cx-icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '4px 14px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Web vs Flutter toggle */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              className={stack === 'html5' ? 'cx-primary-btn' : 'cx-secondary-btn'}
              style={{ justifyContent: 'center', flexDirection: 'column', gap: 3, padding: '11px 8px' }}
              onClick={() => setStack('html5')}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                <Code2 size={14} /> Web / HTML
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 400, opacity: 0.8 }}>
                Instant in-app preview
              </span>
            </button>
            <button
              type="button"
              className={stack === 'flutter' ? 'cx-primary-btn' : 'cx-secondary-btn'}
              style={{ justifyContent: 'center', flexDirection: 'column', gap: 3, padding: '11px 8px' }}
              onClick={() => setStack('flutter')}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                <Smartphone size={14} /> Flutter App
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 400, opacity: 0.8 }}>
                Android APK via CI
              </span>
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              App Name
            </label>
            <input
              className="cx-input"
              value={config.appName}
              placeholder="Mera Smart App"
              onChange={(e) => patch({ appName: e.target.value })}
            />
          </div>

          {stack === 'flutter' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Quick Start Preset
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                  {FLUTTER_BUILD_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`cx-chip ${config.presetId === preset.id ? 'active' : ''}`}
                      style={{
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 2,
                        padding: '8px 9px',
                        textAlign: 'left',
                        whiteSpace: 'normal',
                      }}
                      onClick={() => patch({ presetId: preset.id })}
                    >
                      <span style={{ fontWeight: 700, fontSize: 11.5 }}>
                        {preset.emoji} {preset.title}
                      </span>
                      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        {preset.subtitle}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Package ID
                  </label>
                  <input
                    className="cx-input cx-mono"
                    value={config.packageId}
                    placeholder="com.example.app"
                    onChange={(e) => patch({ packageId: e.target.value.trim() })}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Version (name+code)
                  </label>
                  <input
                    className="cx-input cx-mono"
                    value={config.version}
                    placeholder="1.0.0+1"
                    onChange={(e) => patch({ version: e.target.value.trim() })}
                  />
                </div>
              </div>
              {!packageValid && (
                <div className="cx-mono" style={{ fontSize: 10.5, color: '#fbbf24' }}>
                  Package ID format: com.example.app (lowercase, dot-separated)
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr', gap: 8 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Icon
                  </label>
                  <input
                    className="cx-input"
                    value={config.iconEmoji}
                    maxLength={2}
                    placeholder="🚀"
                    style={{ textAlign: 'center', fontSize: 16 }}
                    onChange={(e) => patch({ iconEmoji: e.target.value })}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Icon Color
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="color"
                      value={config.iconColor}
                      onChange={(e) => patch({ iconColor: e.target.value })}
                      style={{
                        width: 42,
                        height: 34,
                        borderRadius: 8,
                        border: '1px solid var(--border-strong)',
                        background: 'var(--bg-primary)',
                      }}
                    />
                    <span className="cx-mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {config.iconColor}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          <button
            type="button"
            className="cx-primary-btn"
            disabled={!canStart}
            style={{ justifyContent: 'center', padding: '11px 12px', marginTop: 2 }}
            onClick={() => onStart(config, stack)}
          >
            <Sparkles size={14} />
            {stack === 'flutter'
              ? 'Flutter Project Generate Karo →'
              : 'Web App Banao (Instant Preview) →'}
          </button>
        </div>
      </div>
    </div>
  );
}
