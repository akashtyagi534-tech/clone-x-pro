import { useState } from 'react';
import { Check, Image as ImageIcon, Palette, RotateCcw, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { fileToImageAttachment } from '../lib/mediaAnalyzer';
import { setAppBackgroundFromImage } from '../lib/selfUpgrade';
import {
  ALL_THEME_GALLERY,
  DEFAULT_CUSTOM_THEME,
  THEME_CATEGORIES,
  THEME_WALLPAPERS,
  applyThemeToDocument,
  clearSavedBgImage,
  isLightHex,
  loadSavedBgImage,
  loadThemeWallpaperId,
  loadWallpaperMode,
  mixHex,
  normalizeThemeId,
  saveThemeWallpaperId,
  saveWallpaperMode,
  type WallpaperMode,
} from '../lib/themes';
import type { CustomThemeConfig, ThemeCategory, ThemePreset } from '../types/ai';

interface ThemeModalProps {
  open: boolean;
  activeTheme: ThemePreset;
  customTheme?: CustomThemeConfig;
  wallpaperMode?: WallpaperMode;
  themeWallpaperId?: string;
  onSelectWallpaperMode?: (mode: WallpaperMode) => void;
  onSelectThemeWallpaper?: (wallpaperId: string) => void;
  onWallpaperChanged?: () => void;
  onClose: () => void;
  onSelectTheme: (themeId: ThemePreset) => void;
  onUpdateCustomTheme: (custom: CustomThemeConfig) => void;
}

const CATEGORY_LABELS: Record<ThemeCategory, string> = {
  'pro-dark': 'Pro Dark',
  'neon-gamer': 'Neon',
  'cute-pastel': 'Pastel',
  royal: 'Royal',
  'light-minimal': 'Light',
};

export function ThemeModal({
  open,
  activeTheme,
  customTheme,
  wallpaperMode: wallpaperModeProp,
  themeWallpaperId: themeWallpaperIdProp,
  onSelectWallpaperMode,
  onSelectThemeWallpaper,
  onWallpaperChanged,
  onClose,
  onSelectTheme,
  onUpdateCustomTheme,
}: ThemeModalProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | ThemeCategory>('all');
  const [localMode, setLocalMode] = useState<WallpaperMode>(() => loadWallpaperMode());
  const [localWallId, setLocalWallId] = useState<string>(() => loadThemeWallpaperId());
  const [savedPicUrl, setSavedPicUrl] = useState<string>(() => loadSavedBgImage());
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  if (!open) return null;

  const activeWallpaperMode = wallpaperModeProp ?? localMode;
  const activeWallpaperId = themeWallpaperIdProp ?? localWallId;

  const handleSetMode = (mode: WallpaperMode) => {
    saveWallpaperMode(mode);
    setLocalMode(mode);
    onSelectWallpaperMode?.(mode);
    applyThemeToDocument(activeTheme, customTheme, mode, activeWallpaperId);
    onWallpaperChanged?.();
  };

  const handlePickWallpaperPreset = (wallpaperId: string) => {
    saveThemeWallpaperId(wallpaperId);
    saveWallpaperMode('theme');
    setLocalWallId(wallpaperId);
    setLocalMode('theme');
    onSelectThemeWallpaper?.(wallpaperId);
    onSelectWallpaperMode?.('theme');
    applyThemeToDocument(activeTheme, customTheme, 'theme', wallpaperId);
    onWallpaperChanged?.();
  };

  const normalizedActive = normalizeThemeId(activeTheme);
  const currentCustom: CustomThemeConfig = {
    canvas: customTheme?.canvas || DEFAULT_CUSTOM_THEME.canvas,
    accent: customTheme?.accent || DEFAULT_CUSTOM_THEME.accent,
    bubble: customTheme?.bubble || DEFAULT_CUSTOM_THEME.bubble,
  };

  const visibleThemes =
    categoryFilter === 'all'
      ? ALL_THEME_GALLERY
      : ALL_THEME_GALLERY.filter((t) => t.category === categoryFilter);

  return (
    <div className="cx-center-backdrop" onClick={onClose}>
      <div className="cx-theme-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px 12px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-panel)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: 'var(--accent-soft)',
                border: '1px solid var(--accent-soft-border)',
                color: 'var(--accent-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Palette size={17} />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                Theme Studio
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {ALL_THEME_GALLERY.length} curated light &amp; dark palettes + wallpapers + custom colors
              </div>
            </div>
          </div>

          <button
            type="button"
            className="cx-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
            aria-label="Close Theme Studio"
          >
            <X size={16} />
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="cx-chips-row" style={{ flexShrink: 0, padding: '8px 14px' }}>
          {THEME_CATEGORIES.map((cat) => {
            const count =
              cat.id === 'all'
                ? ALL_THEME_GALLERY.length
                : ALL_THEME_GALLERY.filter((t) => t.category === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                className={`cx-chip ${categoryFilter === cat.id ? 'active' : ''}`}
                onClick={() => setCategoryFilter(cat.id)}
              >
                <span>{cat.label}</span>
                <span className="cx-mono" style={{ fontSize: 10, opacity: 0.78 }}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Scrollable 2-Column Live Preview Grid + Wallpaper Mode + Customizer */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {/* Chat Wallpaper Mode Segmented Selector: Theme's | None | My picture */}
          <div className="cx-custom-theme-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <ImageIcon size={15} color="var(--accent-primary)" />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    Chat &amp; Sidebar Wallpaper
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Visible behind both main chat &amp; sidebar drawer
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 4, background: 'var(--bg-canvas)', padding: 3, borderRadius: 10, border: '1px solid var(--border-subtle)' }}>
                {(
                  [
                    { id: 'theme', label: "Theme's" },
                    { id: 'none', label: 'None' },
                    { id: 'picture', label: 'My picture' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`cx-chip ${activeWallpaperMode === opt.id ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: 11.5 }}
                    onClick={() => handleSetMode(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {activeWallpaperMode === 'theme' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {THEME_WALLPAPERS.map((wp) => {
                  const picked = activeWallpaperId === wp.id;
                  return (
                    <button
                      key={wp.id}
                      type="button"
                      onClick={() => handlePickWallpaperPreset(wp.id)}
                      style={{
                        textAlign: 'left',
                        padding: 8,
                        borderRadius: 10,
                        border: picked ? '2px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                        background: wp.previewGradient,
                        color: '#ffffff',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        minHeight: 54,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>
                        <span>{wp.name}</span>
                        {picked && <Check size={13} />}
                      </div>
                      <span style={{ fontSize: 10, opacity: 0.85 }}>{wp.subtitle}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {activeWallpaperMode === 'picture' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                {savedPicUrl && (
                  <img
                    src={savedPicUrl}
                    alt="Active wallpaper"
                    style={{ width: 48, height: 48, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border-strong)' }}
                  />
                )}
                <label className="cx-secondary-btn" style={{ cursor: 'pointer', fontSize: 12, padding: '6px 11px' }}>
                  <Upload size={13} /> {savedPicUrl ? 'Change Picture' : 'Choose Picture'}
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      void (async () => {
                        try {
                          const img = await fileToImageAttachment(file);
                          const res = await setAppBackgroundFromImage({
                            imageDataUrl: img.dataUrl,
                            imageName: img.name,
                            currentThemeId: activeTheme,
                            currentCustomTheme: customTheme,
                          });
                          if (!res.ok) {
                            setUploadMsg(res.error || 'Could not apply picture.');
                            return;
                          }
                          setSavedPicUrl(res.dataUrl);
                          setLocalMode('picture');
                          onSelectWallpaperMode?.('picture');
                          onWallpaperChanged?.();
                          setUploadMsg(`Picture applied live (${res.approxKb} KB)!`);
                        } catch (err) {
                          setUploadMsg((err as Error).message);
                        }
                      })();
                    }}
                  />
                </label>
                {savedPicUrl && (
                  <button
                    type="button"
                    className="cx-copy-btn"
                    style={{ color: '#f87171', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    onClick={() => {
                      clearSavedBgImage();
                      setSavedPicUrl('');
                      handleSetMode('none');
                      setUploadMsg('Removed picture wallpaper.');
                    }}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                )}
                {uploadMsg && <span className="cx-badge connected">{uploadMsg}</span>}
              </div>
            )}
          </div>

          <div className="cx-theme-grid">
            {visibleThemes.map((theme) => {
              const selected = normalizedActive === theme.id;
              const cardText =
                theme.textPrimary || (theme.isLight ? '#0f172a' : '#f8fafc');
              const cardMuted = theme.isLight
                ? mixHex(cardText, theme.panel, 0.45)
                : mixHex('#94a3b8', theme.panel, 0.25);
              const accentText = isLightHex(theme.accentPrimary) ? '#0f172a' : '#ffffff';
              const cardBorder = selected
                ? theme.accentPrimary
                : theme.isLight
                  ? mixHex(theme.canvas, '#0f172a', 0.16)
                  : mixHex(theme.panel, '#ffffff', 0.14);

              return (
                <button
                  key={theme.id}
                  type="button"
                  className={`cx-theme-card ${selected ? 'selected' : ''}`}
                  onClick={() => onSelectTheme(theme.id)}
                  style={{
                    background: theme.canvas,
                    borderColor: cardBorder,
                    boxShadow: selected
                      ? `0 0 0 2px ${theme.accentPrimary}38, 0 8px 20px rgba(0,0,0,0.22)`
                      : undefined,
                  }}
                >
                  {/* Live Mini IDE Surface Preview */}
                  <div
                    style={{
                      width: '100%',
                      borderRadius: 9,
                      background: theme.panel,
                      border: `1px solid ${cardBorder}`,
                      padding: 8,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: theme.accentPrimary,
                          }}
                        />
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: theme.accentSecondary,
                          }}
                        />
                      </div>
                      <span
                        style={{
                          padding: '1px 6px',
                          borderRadius: 999,
                          fontSize: 9.5,
                          fontWeight: 700,
                          background: theme.accentPrimary,
                          color: accentText,
                        }}
                      >
                        {CATEGORY_LABELS[theme.category]}
                      </span>
                    </div>

                    {/* Mini Sample Chat Bar + Pill */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          height: 7,
                          flex: 1,
                          borderRadius: 4,
                          background: theme.isLight ? '#e2e8f0' : 'rgba(255,255,255,0.12)',
                        }}
                      />
                      <span
                        style={{
                          padding: '2px 7px',
                          borderRadius: 999,
                          fontSize: 9,
                          fontWeight: 600,
                          border: `1px solid ${theme.accentSecondary}88`,
                          color: theme.isLight ? theme.accentSecondary : theme.accentSecondary,
                          background: `${theme.accentSecondary}1a`,
                        }}
                      >
                        FREE
                      </span>
                    </div>
                  </div>

                  {/* Card Footer Name & Active Check */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      width: '100%',
                    }}
                  >
                    <div style={{ minWidth: 0, textAlign: 'left' }}>
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: cardText,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {theme.name}
                      </div>
                      <div
                        style={{
                          fontSize: 10.5,
                          color: cardMuted,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {theme.subtitle}
                      </div>
                    </div>

                    {selected && (
                      <span
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          background: theme.accentPrimary,
                          color: accentText,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Bonus Customizer: My Custom Theme */}
          <div className={`cx-custom-theme-box ${normalizedActive === 'custom' ? 'active' : ''}`}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Sparkles size={15} color="var(--accent-primary)" />
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                    My Custom Theme
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Pick Background, Accent & Bubble colors — auto-saves permanently
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="cx-copy-btn"
                  title="Reset custom colors"
                  onClick={() => onUpdateCustomTheme(DEFAULT_CUSTOM_THEME)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <RotateCcw size={11} /> Reset
                </button>
                <button
                  type="button"
                  className={normalizedActive === 'custom' ? 'cx-primary-btn' : 'cx-secondary-btn'}
                  style={{ padding: '5px 10px', fontSize: 11.5 }}
                  onClick={() => onSelectTheme('custom')}
                >
                  {normalizedActive === 'custom' ? 'Active' : 'Use Custom'}
                </button>
              </div>
            </div>

            <div className="cx-custom-pickers-row">
              <label className="cx-color-picker-tile">
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Background
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="color"
                    value={currentCustom.canvas}
                    onChange={(e) =>
                      onUpdateCustomTheme({ ...currentCustom, canvas: e.target.value })
                    }
                    className="cx-color-input"
                  />
                  <span className="cx-mono" style={{ fontSize: 11, color: 'var(--text-primary)' }}>
                    {currentCustom.canvas}
                  </span>
                </div>
              </label>

              <label className="cx-color-picker-tile">
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Accent
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="color"
                    value={currentCustom.accent}
                    onChange={(e) =>
                      onUpdateCustomTheme({ ...currentCustom, accent: e.target.value })
                    }
                    className="cx-color-input"
                  />
                  <span className="cx-mono" style={{ fontSize: 11, color: 'var(--text-primary)' }}>
                    {currentCustom.accent}
                  </span>
                </div>
              </label>

              <label className="cx-color-picker-tile">
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Bubble
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="color"
                    value={currentCustom.bubble}
                    onChange={(e) =>
                      onUpdateCustomTheme({ ...currentCustom, bubble: e.target.value })
                    }
                    className="cx-color-input"
                  />
                  <span className="cx-mono" style={{ fontSize: 11, color: 'var(--text-primary)' }}>
                    {currentCustom.bubble}
                  </span>
                </div>
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
