import type { CustomThemeConfig, ThemeCategory, ThemePreset } from '../types/ai';

export interface ThemeDefinition {
  id: Exclude<ThemePreset, 'custom'>;
  name: string;
  subtitle: string;
  category: ThemeCategory;
  canvas: string;
  panel: string;
  accentPrimary: string;
  accentSecondary: string;
  isLight?: boolean;
  textPrimary?: string;
}

export const THEME_CATEGORIES: Array<{ id: 'all' | ThemeCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pro-dark', label: 'Pro Dark' },
  { id: 'neon-gamer', label: 'Neon / Gamer' },
  { id: 'cute-pastel', label: 'Cute / Pastel' },
  { id: 'royal', label: 'Royal' },
  { id: 'light-minimal', label: 'Light / Minimal' },
];

export const DEFAULT_CUSTOM_THEME: CustomThemeConfig = {
  canvas: '#0b0d12',
  accent: '#38bdf8',
  bubble: '#172033',
};

export const THEME_GALLERY: ThemeDefinition[] = [
  // Pro Dark & Coder (4)
  {
    id: 'obsidian-pro',
    name: 'Obsidian Pro',
    subtitle: 'Default Antigravity',
    category: 'pro-dark',
    canvas: '#0b0d12',
    panel: '#12161f',
    accentPrimary: '#38bdf8',
    accentSecondary: '#10b981',
  },
  {
    id: 'matrix-terminal',
    name: 'Matrix Terminal',
    subtitle: 'Phosphor Hacker Green',
    category: 'pro-dark',
    canvas: '#050b07',
    panel: '#0c1710',
    accentPrimary: '#22c55e',
    accentSecondary: '#4ade80',
  },
  {
    id: 'midnight-slate',
    name: 'Midnight Slate',
    subtitle: 'Tailwind Indigo Navy',
    category: 'pro-dark',
    canvas: '#0f172a',
    panel: '#1e293b',
    accentPrimary: '#60a5fa',
    accentSecondary: '#818cf8',
  },
  {
    id: 'graphite-ember',
    name: 'Graphite Ember',
    subtitle: 'Carbon & Molten Amber',
    category: 'pro-dark',
    canvas: '#111111',
    panel: '#1c1c1c',
    accentPrimary: '#f97316',
    accentSecondary: '#fb923c',
  },

  // Neon & Gaming (4)
  {
    id: 'cyberpunk-2077',
    name: 'Cyberpunk 2077',
    subtitle: 'Night City Neon Magenta',
    category: 'neon-gamer',
    canvas: '#090612',
    panel: '#160f29',
    accentPrimary: '#ff007f',
    accentSecondary: '#00f0ff',
  },
  {
    id: 'electric-violet',
    name: 'Electric Violet',
    subtitle: 'Synthwave Pulse',
    category: 'neon-gamer',
    canvas: '#0d0918',
    panel: '#191130',
    accentPrimary: '#a855f7',
    accentSecondary: '#ec4899',
  },
  {
    id: 'lava-crimson',
    name: 'Lava Crimson',
    subtitle: 'Esports Turbo Red',
    category: 'neon-gamer',
    canvas: '#120608',
    panel: '#210c10',
    accentPrimary: '#ef4444',
    accentSecondary: '#f59e0b',
  },
  {
    id: 'arctic-frost',
    name: 'Arctic Frost',
    subtitle: 'Sub-Zero RGB Ice',
    category: 'neon-gamer',
    canvas: '#07131a',
    panel: '#0f2430',
    accentPrimary: '#06b6d4',
    accentSecondary: '#38bdf8',
  },

  // Cute, Pastel & Aesthetic (4)
  {
    id: 'blossom-pink',
    name: 'Blossom Pink',
    subtitle: 'Sakura Night Petals',
    category: 'cute-pastel',
    canvas: '#1a0d14',
    panel: '#291420',
    accentPrimary: '#f472b6',
    accentSecondary: '#fbcfe8',
  },
  {
    id: 'lavender-dream',
    name: 'Lavender Dream',
    subtitle: 'Soft Lilac Cloud',
    category: 'cute-pastel',
    canvas: '#130f1f',
    panel: '#211a36',
    accentPrimary: '#c084fc',
    accentSecondary: '#f0abfc',
  },
  {
    id: 'peach-sunset',
    name: 'Peach Sunset',
    subtitle: 'Warm Coral Glow',
    category: 'cute-pastel',
    canvas: '#1c100d',
    panel: '#2e1a15',
    accentPrimary: '#fb7185',
    accentSecondary: '#fdba74',
  },
  {
    id: 'mint-matcha',
    name: 'Mint Matcha',
    subtitle: 'Cozy Botanical Mist',
    category: 'cute-pastel',
    canvas: '#0c1714',
    panel: '#152621',
    accentPrimary: '#34d399',
    accentSecondary: '#a7f3d0',
  },

  // Royal & Luxury (3)
  {
    id: 'royal-gold',
    name: 'Royal Gold',
    subtitle: 'Sovereign Bullion',
    category: 'royal',
    canvas: '#0d0b08',
    panel: '#1a160f',
    accentPrimary: '#eab308',
    accentSecondary: '#fde047',
  },
  {
    id: 'emerald-velvet',
    name: 'Emerald Velvet',
    subtitle: 'Jewel Box Jade',
    category: 'royal',
    canvas: '#061410',
    panel: '#0d261f',
    accentPrimary: '#10b981',
    accentSecondary: '#fbbf24',
  },
  {
    id: 'sapphire-luxe',
    name: 'Sapphire Luxe',
    subtitle: 'Cobalt Velvet Suite',
    category: 'royal',
    canvas: '#070d1f',
    panel: '#0f1a3b',
    accentPrimary: '#3b82f6',
    accentSecondary: '#38bdf8',
  },

  // Light & Minimal (3)
  {
    id: 'pure-snow',
    name: 'Pure Snow',
    subtitle: 'Daylight Minimal',
    category: 'light-minimal',
    canvas: '#f8fafc',
    panel: '#ffffff',
    accentPrimary: '#2563eb',
    accentSecondary: '#0f172a',
    isLight: true,
    textPrimary: '#0f172a',
  },
  {
    id: 'warm-cream',
    name: 'Warm Cream',
    subtitle: 'Paper Editorial',
    category: 'light-minimal',
    canvas: '#faf7f2',
    panel: '#ffffff',
    accentPrimary: '#d97706',
    accentSecondary: '#292524',
    isLight: true,
    textPrimary: '#292524',
  },
  {
    id: 'rose-quartz-light',
    name: 'Rose Quartz Light',
    subtitle: 'Blush Minimal',
    category: 'light-minimal',
    canvas: '#fff5f7',
    panel: '#ffffff',
    accentPrimary: '#e11d48',
    accentSecondary: '#4c0519',
    isLight: true,
    textPrimary: '#4c0519',
  },
];

const THEME_BY_ID: Record<string, ThemeDefinition> = Object.fromEntries(
  THEME_GALLERY.map((t) => [t.id, t])
);

const LEGACY_THEME_MAP: Record<string, ThemePreset> = {
  obsidian: 'obsidian-pro',
  'midnight-purple': 'electric-violet',
  'neon-cyan': 'arctic-frost',
};

export function normalizeThemeId(raw?: string): ThemePreset {
  if (!raw) return 'obsidian-pro';
  if (raw === 'custom') return 'custom';
  if (raw in THEME_BY_ID) return raw as ThemePreset;
  if (raw in LEGACY_THEME_MAP) return LEGACY_THEME_MAP[raw];
  return 'obsidian-pro';
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return [11, 13, 18];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = parseHex(hexA);
  const [r2, g2, b2] = parseHex(hexB);
  const t = Math.max(0, Math.min(1, weightB));
  return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function isLightHex(hex: string): boolean {
  const [r, g, b] = parseHex(hex).map((v) => v / 255);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.56;
}

export function resolveThemeDisplayName(themeId?: string): string {
  const normalized = normalizeThemeId(themeId);
  if (normalized === 'custom') return 'My Custom Theme';
  return THEME_BY_ID[normalized]?.name || 'Obsidian Pro';
}

export function resolveThemeCssVars(
  themeId?: string,
  customTheme?: CustomThemeConfig
): {
  id: ThemePreset;
  isLight: boolean;
  canvas: string;
  vars: Record<string, string>;
} {
  const id = normalizeThemeId(themeId);

  let canvas: string;
  let panel: string;
  let accentPrimary: string;
  let accentSecondary: string;
  let textPrimary: string;
  let isLight: boolean;
  let userBubbleBg: string;

  let explicitBorderSubtle: string | undefined;
  let explicitTextMuted: string | undefined;

  if (id === 'custom') {
    const custom = customTheme || DEFAULT_CUSTOM_THEME;
    canvas = custom.canvas || DEFAULT_CUSTOM_THEME.canvas;
    accentPrimary = custom.accent || DEFAULT_CUSTOM_THEME.accent;
    userBubbleBg = custom.bubble || DEFAULT_CUSTOM_THEME.bubble;
    isLight = isLightHex(canvas);
    panel = custom.panel || (isLight ? '#ffffff' : mixHex(canvas, '#ffffff', 0.045));
    accentSecondary =
      custom.accentSecondary || mixHex(accentPrimary, isLight ? '#0f172a' : '#34d399', 0.35);
    textPrimary = custom.textPrimary || (isLight ? '#0f172a' : '#f8fafc');
    explicitBorderSubtle = custom.borderSubtle;
    explicitTextMuted = custom.textMuted;
  } else {
    const def = THEME_BY_ID[id] || THEME_GALLERY[0];
    canvas = def.canvas;
    panel = def.panel;
    accentPrimary = def.accentPrimary;
    accentSecondary = def.accentSecondary;
    isLight = Boolean(def.isLight || isLightHex(canvas));
    textPrimary = def.textPrimary || (isLight ? '#0f172a' : '#f8fafc');
    userBubbleBg = isLight
      ? mixHex(panel, accentPrimary, 0.11)
      : mixHex(panel, accentPrimary, 0.16);
  }

  const elevated = isLight ? mixHex(panel, canvas, 0.55) : mixHex(panel, '#ffffff', 0.04);
  const hover = isLight ? mixHex(panel, accentPrimary, 0.08) : mixHex(panel, '#ffffff', 0.08);
  const borderSubtle =
    explicitBorderSubtle ||
    (isLight ? mixHex(canvas, textPrimary, 0.12) : mixHex(panel, '#ffffff', 0.09));
  const borderStrong = isLight
    ? mixHex(canvas, textPrimary, 0.24)
    : mixHex(panel, '#ffffff', 0.18);
  const textSecondary = isLight
    ? mixHex(textPrimary, panel, 0.28)
    : mixHex('#94a3b8', '#ffffff', 0.1);
  const textMuted =
    explicitTextMuted ||
    (isLight ? mixHex(textPrimary, panel, 0.48) : mixHex('#64748b', textPrimary, 0.12));

  const userBubbleIsLight = isLightHex(userBubbleBg);
  const userBubbleText = userBubbleIsLight ? '#0f172a' : '#f8fafc';
  const userBubbleBorder = isLight
    ? mixHex(userBubbleBg, accentPrimary, 0.35)
    : mixHex(userBubbleBg, accentPrimary, 0.28);

  const accentContrastText = isLightHex(accentPrimary) ? '#0f172a' : '#ffffff';

  const vars: Record<string, string> = {
    '--bg-canvas': canvas,
    '--bg-panel': panel,
    '--border-subtle': borderSubtle,
    '--accent-primary': accentPrimary,
    '--accent-secondary': accentSecondary,
    '--text-primary': textPrimary,
    '--text-muted': textMuted,

    // Semantic component tokens derived from the 7 core tokens
    '--bg-primary': canvas,
    '--bg-surface': panel,
    '--bg-elevated': elevated,
    '--bg-hover': hover,
    '--border-strong': borderStrong,
    '--text-secondary': textSecondary,
    '--accent': accentPrimary,
    '--accent-cyan': accentPrimary,
    '--accent-indigo': accentSecondary,
    '--accent-contrast': accentContrastText,
    '--accent-soft': hexToRgba(accentPrimary, isLight ? 0.12 : 0.15),
    '--accent-soft-border': hexToRgba(accentPrimary, isLight ? 0.38 : 0.44),
    '--header-bg': hexToRgba(canvas, 0.94),
    '--composer-bg': hexToRgba(canvas, 0.97),
    '--modal-bg': hexToRgba(panel, 0.97),
    '--user-bubble-bg': userBubbleBg,
    '--user-bubble-border': userBubbleBorder,
    '--user-bubble-text': userBubbleText,
    '--code-bg': isLight ? '#0f172a' : mixHex(canvas, '#000000', 0.32),
    '--code-header-bg': isLight ? '#1e293b' : mixHex(panel, '#000000', 0.12),
    '--inline-code-bg': isLight ? hexToRgba(accentPrimary, 0.1) : elevated,
    '--inline-code-text': isLight ? accentPrimary : mixHex(accentPrimary, '#ffffff', 0.38),
    '--badge-bg': isLight ? mixHex(canvas, panel, 0.5) : elevated,
    '--badge-text': textSecondary,
    '--free-green': '#10b981',
    '--free-green-text': isLight ? '#047857' : '#34d399',
  };

  return { id, isLight, canvas, vars };
}

export const SELF_BG_IMAGE_STORAGE_KEY = 'clonex_pro_bg_image_v1';

export function loadSavedBgImage(): string {
  try {
    return localStorage.getItem(SELF_BG_IMAGE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveBgImageSafely(dataUrl: string): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(SELF_BG_IMAGE_STORAGE_KEY, dataUrl);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message || 'QuotaExceededError' };
  }
}

export function clearSavedBgImage(): void {
  try {
    localStorage.removeItem(SELF_BG_IMAGE_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup error
  }
}

export function applyThemeToDocument(
  themeId?: string,
  customTheme?: CustomThemeConfig
): void {
  if (typeof document === 'undefined') return;
  const resolved = resolveThemeCssVars(themeId, customTheme);
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved.id);
  root.setAttribute('data-color-scheme', resolved.isLight ? 'light' : 'dark');
  for (const [prop, value] of Object.entries(resolved.vars)) {
    root.style.setProperty(prop, value);
  }

  const savedBg = loadSavedBgImage();
  if (savedBg && savedBg.startsWith('data:image/')) {
    root.style.setProperty('--bg-image', `url("${savedBg}")`);
    root.setAttribute('data-has-bg-image', 'true');
  } else {
    root.style.removeProperty('--bg-image');
    root.setAttribute('data-has-bg-image', 'false');
  }

  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute('content', resolved.canvas);
  }
}
