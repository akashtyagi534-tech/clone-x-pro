import { executeWithAutoFailover } from './aiClient';
import { sanitizeUserFacingError, sleepWithAbort } from './cooldown';
import { computeLineDiff } from './devopsTools';
import { fetchFailedActionsJobLogs } from './githubClient';
import { appendActivityLog } from './jobQueue';
import { executionStore, type ExecutionPhase } from './executionStore';
import { compressDataUrlWithCanvas } from './mediaAnalyzer';
import {
  DEFAULT_CUSTOM_THEME,
  ALL_THEME_GALLERY,
  applyThemeToDocument,
  clearSavedBgImage,
  resolveThemeCssVars,
  saveBgImageSafely,
  saveWallpaperMode,
  type WallpaperMode,
} from './themes';
import type {
  AppSettings,
  CatalogProvider,
  CustomThemeConfig,
  GeneratedFile,
  GitHubConfig,
  ProviderConfig,
  SelfUpgradeFileDiff,
  SelfUpgradeStage,
  SelfUpgradeStatus,
} from '../types/ai';

export const NORMAL_USER_NO_PAT_MESSAGE =
  'Code upgrade aur naya APK build karne ke liye Settings → GitHub Auto-Push mein apna khud ka GitHub PAT aur apna forked repo (`owner/repo`) jodein. Theme aur background aap bina PAT ke yahin badal ya delete kar sakte hain.';

export function maskSecretTokens(text: string): string {
  if (!text) return text;
  return text
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{4,}/gi, 'ghp_****')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{4,}/gi, 'ghp_****')
    .replace(/\bBearer\s+[A-Za-z0-9_\-.=:+/]{8,}/gi, 'Bearer ghp_****')
    .replace(/\b(AIza|AQ\.|sk-|gsk_|hf_)[A-Za-z0-9_-]{8,}/g, '$1****');
}

function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function selfGhRequest<T>(
  path: string,
  token: string,
  init: RequestInit = {}
): Promise<{ status: number; data: T; headers: Headers }> {
  const started = Date.now();
  const method = (init.method || 'GET').toUpperCase();
  executionStore.emit({
    phase: 'ROUTE',
    status: 'running',
    message: `GitHub API ${method} ${path}`,
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await fetch(`https://api.github.com${path}`, {
      ...init,
      signal: init.signal || controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token.trim()}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
    const text = await res.text();
    let data: T;
    try {
      data = JSON.parse(text) as T;
    } catch {
      data = {} as T;
    }
    executionStore.emit({
      phase: 'ROUTE',
      status: res.ok ? 'ok' : 'error',
      message: `GitHub API ${method} ${path} → ${res.status} (${text.length} bytes, ${Date.now() - started}ms)`,
      meta: { httpStatus: res.status, bytes: text.length, durationMs: Date.now() - started },
    });
    return { status: res.status, data, headers: res.headers };
  } catch (err) {
    const aborted = (err as Error).name === 'AbortError';
    executionStore.emit({
      phase: 'ERROR',
      status: 'error',
      message: `GitHub API ${method} ${path} failed: ${
        aborted ? 'timeout after 90s' : (err as Error).message
      }`,
      meta: { durationMs: Date.now() - started },
    });
    throw new Error(
      aborted
        ? `GitHub API timeout (90s): ${method} ${path}`
        : `GitHub API error: ${(err as Error).message}`
    );
  } finally {
    clearTimeout(timeout);
  }
}

export function detectSelfUpgradeIntent(
  rawText: string,
  hasAttachedImages = false
): {
  isSelfUpgrade: boolean;
  kind: 'theme' | 'set-bg' | 'reset-theme' | 'code';
} {
  const text = rawText.trim().toLowerCase();
  if (!text) return { isSelfUpgrade: false, kind: 'code' };

  const selfPhrases = [
    /apne\s+(andar|aap\s*ko|ui|code|theme|app)/,
    /khud\s+(ke\s+andar|ko\s+(update|upgrade|modify|fix|change)|mein)/,
    /apn[ia]\s+(theme|rang|color|ui|code)\s+(badl|change|update|fix|add|karo)/,
    /\b(to|in|into|on)\s+yourself\b/,
    /\b(modify|upgrade|update|fix|patch|customize|change)\s+yourself\b/,
    /\byour\s+own\s+(ui|code|theme|colors|features|interface|app)\b/,
    /\bclone\s*x\s*pro\s+(ke\s+andar|mein|ko)\b/,
    /\bclone\s*x\s*pro\s+(me|par|ke\s+liye)\b/,
    /khud\s+(ko\s+)?(update|upgrade|modify|fix|change|improve)/,
    /\b(add|implement|new)\b.*\b(feature|screen|setting)\b.*\b(to|in)\b.*\b(clone\s*x\s*pro|yourself)\b/,
    /\bself[- ]?upgrade\b/,
  ];

  const isSelfScoped = selfPhrases.some((re) => re.test(text));
  const separateAppIntent =
    !isSelfScoped &&
    /\b(app|game|website|calculator|tracker|racing|shooter|puzzle|quiz|store|khata|billing|tool|apk|component|page)\b.*\b(banao|bamo|bnao|bnado|banado|banani|build|create|make|generate|chahiye)\b|\b(build|create|make|banao|bamo|bnao|banado|generate)\b.*\b(app|game|website|calculator|tracker|racing|shooter|puzzle|quiz|store|khata|billing|tool|apk|component|page)\b/i.test(
      text
    );

  // 1. Delete / reset background or custom theme (no PAT, no network needed)
  const resetTarget =
    /\b(th[ei]{1,2}a?m[es]*|theem|backgr[ou]*nd|backround|baground|wal+p[ae]p[ea]r|walpepar|backdrop|custom\s+theme|bg)\b/i;
  const resetAction =
    /\b(hata\s*do|hatao|hatado|hata\s*de|mitao|mita\s*do|remove|delete|clear|reset|restore|disable|wapas|default\s+karo)\b/i;
  if (!separateAppIntent && resetTarget.test(text) && resetAction.test(text)) {
    return { isSelfUpgrade: true, kind: 'reset-theme' };
  }

  // Never let app/game build requests without an attached image get hijacked by theme keywords (e.g., "neon racing game banao", "ek calculator app banao")
  if (!hasAttachedImages && separateAppIntent) {
    return { isSelfUpgrade: false, kind: 'code' };
  }

  // 2. Direct Image-to-Background / Wallpaper / App Theme when an image is attached (fuzzy Hinglish/typo aware)
  if (hasAttachedImages) {
    const bgExplicit =
      /\b(apn[aeio]?\s*(?:theme|theam|thim|background|backround|wallpaper|app)?\s*mein\s*(?:dalo|daalo|dallo|lagao|lgao|laga\s*do|rakh|rakho|set|uplod|upload)|(?:upn[ae]|amn[ae]|hamn[ae]|apn[aeio])\s*(?:ke\s*)?(?:mein|me|m|andar)\s*(?:da+l+o+|l[ae]?ga+o+|rakh[o]?|upl[oa]+d|set)|background\s+mein\s+(?:lagao|lgao|laga\s*do|dalo|daalo|dallo|set)|set\s+(?:it\s+|this\s+)?as\s+(?:my\s+|app\s+|a\s+)?(?:background|wallpaper|theme|theam)|(?:wallpaper|wallpepar)\s+(?:banao|bano|bana\s*do|lagao|lgao|laga\s*do|set))\b/i;
    const bgTarget =
      /\b(th[ei]{1,2}a?m[es]*|theem|backgr[ou]*nd|backround|baground|wal+p[ae]p[ea]r|walpepar|backdrop|bg)\b/i;
    const bgSelfRef =
      /\b(apn[aeio]|upn[ae]|amn[ae]|hamn[ae]|apni|khud)\s*(?:ke\s*)?(?:app\s*)?(?:mein|me|m|andar|pe|par)\b/i;
    const bgApplyVerb =
      /\b(da+l+o+|l[ae]?ga+o+|lga\s*do|laga\s*do|set|use|apply|mak[eo]|bana+o*|bano+|bna+o*|add|put|rakh[o]?|upl[oa]+d|kar[o]?|kro)\b/i;
    const bgUploadVerb = /\b(da+l+o+|l[ae]?ga+o+|lga\s*do|laga\s*do|upl[oa]+d|set|apply|rakh[o]?)\b/i;
    const nonBgCodeWords =
      /\.(ts|tsx|css|java|yml|yaml|json|dart)\b|\b(component|flutter|react|html|clone|button|code|apk)\b/i;

    if (
      !nonBgCodeWords.test(text) &&
      (bgExplicit.test(text) ||
        (bgTarget.test(text) && (bgApplyVerb.test(text) || bgSelfRef.test(text))) ||
        (bgSelfRef.test(text) && bgUploadVerb.test(text)))
    ) {
      return { isSelfUpgrade: true, kind: 'set-bg' };
    }
    return { isSelfUpgrade: false, kind: 'code' };
  }

  const explicitCodeWords =
    /\.(ts|tsx|css|java|yml|yaml|json)\b|\b(component|modal|hook|gradle|workflow|github|button|feature|logic|function|bug|crash|api)\b/.test(
      text
    );
  const themeWords =
    /\b(th[ei]{1,2}a?m[es]*|theem|color|colors|colour|colours|rang|palette|accent|background|backround|wallpaper|walpepar|dark mode|light mode|neon|cyberpunk|pink|gulabi|red|lal|blue|neela|green|hara|purple|violet|gold|golden|pastel|obsidian)\b/.test(
      text
    );
  const directThemeAction =
    /\b(add|apply|set|enable|use|switch|change|badl|lagao|lgao|dalo|daalo|dallo|banao|bano|bna|karo|kro|chahiye)\b/.test(
      text
    );

  // Text-only theme / color request (e.g., "red neon theam add karo") applies locally with zero PAT
  if (!separateAppIntent && !explicitCodeWords && /\b(th[ei]{1,2}a?m[es]*|theem|palette|dark mode|light mode|wallpaper|walpepar)\b/.test(text) && directThemeAction) {
    return { isSelfUpgrade: true, kind: 'theme' };
  }

  if (!isSelfScoped) return { isSelfUpgrade: false, kind: 'code' };

  return {
    isSelfUpgrade: true,
    kind: themeWords && !explicitCodeWords ? 'theme' : 'code',
  };
}

function normalizeHexColor(raw: string): string | null {
  const clean = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toLowerCase();
  const shortMatch = clean.match(/^#([0-9a-fA-F]{3})$/);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

const CORE_THEME_VAR_KEYS = [
  '--bg-canvas',
  '--bg-panel',
  '--border-subtle',
  '--accent-primary',
  '--accent-secondary',
  '--text-primary',
  '--text-muted',
] as const;

export function validateThemeCssVars(vars: Record<string, string>): {
  ok: boolean;
  error?: string;
  normalized: Record<string, string>;
} {
  const normalized: Record<string, string> = {};
  for (const key of CORE_THEME_VAR_KEYS) {
    const val = vars[key];
    const hex = typeof val === 'string' ? normalizeHexColor(val) : null;
    if (!hex) {
      return {
        ok: false,
        error: `Invalid or missing hex color for ${key}: "${String(val || '')}"`,
        normalized: {},
      };
    }
    normalized[key] = hex;
  }
  return { ok: true, normalized };
}

const NAMED_PALETTES: Array<{ test: RegExp; custom: CustomThemeConfig; label: string }> = [
  {
    test: /\b(lal|red|crimson|fire|lava)\b/i,
    label: 'Crimson Dark',
    custom: {
      canvas: '#120608',
      panel: '#210c10',
      borderSubtle: '#3f1720',
      accent: '#ef4444',
      accentSecondary: '#f59e0b',
      bubble: '#2b1016',
      textPrimary: '#fef2f2',
      textMuted: '#fca5a5',
    },
  },
  {
    test: /\b(pink|gulabi|rose|blossom|sakura)\b/i,
    label: 'Sakura Rose',
    custom: {
      canvas: '#1a0d14',
      panel: '#291420',
      borderSubtle: '#4a2439',
      accent: '#f472b6',
      accentSecondary: '#fbcfe8',
      bubble: '#36192a',
      textPrimary: '#fdf2f8',
      textMuted: '#f9a8d4',
    },
  },
  {
    test: /\b(green|hara|emerald|matrix|hacker)\b/i,
    label: 'Emerald Matrix',
    custom: {
      canvas: '#050b07',
      panel: '#0c1710',
      borderSubtle: '#1a3323',
      accent: '#22c55e',
      accentSecondary: '#4ade80',
      bubble: '#0f2417',
      textPrimary: '#ecfdf5',
      textMuted: '#86efac',
    },
  },
  {
    test: /\b(purple|violet|baingani|lavender)\b/i,
    label: 'Electric Violet',
    custom: {
      canvas: '#0d0918',
      panel: '#191130',
      borderSubtle: '#2f2056',
      accent: '#a855f7',
      accentSecondary: '#ec4899',
      bubble: '#231742',
      textPrimary: '#faf5ff',
      textMuted: '#d8b4fe',
    },
  },
  {
    test: /\b(gold|golden|royal|luxury|sunehra)\b/i,
    label: 'Royal Gold',
    custom: {
      canvas: '#0d0b08',
      panel: '#1a160f',
      borderSubtle: '#362d1e',
      accent: '#eab308',
      accentSecondary: '#fde047',
      bubble: '#262015',
      textPrimary: '#fefce8',
      textMuted: '#fde047',
    },
  },
  {
    test: /\b(light|white|safed|snow|day)\b/i,
    label: 'Pure Light Studio',
    custom: {
      canvas: '#f8fafc',
      panel: '#ffffff',
      borderSubtle: '#cbd5e1',
      accent: '#2563eb',
      accentSecondary: '#0f172a',
      bubble: '#e2e8f0',
      textPrimary: '#0f172a',
      textMuted: '#64748b',
    },
  },
  {
    test: /\b(cyber|cyberpunk|neon|blue|neela|cyan|arctic)\b/i,
    label: 'Neon Cyan Pro',
    custom: {
      canvas: '#07131a',
      panel: '#0f2430',
      borderSubtle: '#1d4054',
      accent: '#06b6d4',
      accentSecondary: '#38bdf8',
      bubble: '#122f40',
      textPrimary: '#f0f9ff',
      textMuted: '#7dd3fc',
    },
  },
];

export function extractCustomThemeFromPrompt(promptText: string): {
  label: string;
  customTheme: CustomThemeConfig;
  cssVars: Record<string, string>;
} {
  const lower = promptText.toLowerCase();

  // 1. Check named gallery theme exact/partial match
  const matchedGallery = ALL_THEME_GALLERY.find((t) => lower.includes(t.name.toLowerCase()));
  if (matchedGallery) {
    const custom: CustomThemeConfig = {
      canvas: matchedGallery.canvas,
      panel: matchedGallery.panel,
      borderSubtle: matchedGallery.isLight ? '#cbd5e1' : '#263147',
      accent: matchedGallery.accentPrimary,
      accentSecondary: matchedGallery.accentSecondary,
      bubble: matchedGallery.isLight ? '#e2e8f0' : '#172033',
      textPrimary: matchedGallery.textPrimary || (matchedGallery.isLight ? '#0f172a' : '#f8fafc'),
      textMuted: matchedGallery.isLight ? '#64748b' : '#94a3b8',
    };
    const resolved = resolveThemeCssVars('custom', custom);
    return { label: matchedGallery.name, customTheme: custom, cssVars: resolved.vars };
  }

  // 2. Check explicit CSS variable assignments or raw hexes in prompt
  const hexes = (promptText.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) || [])
    .map((h) => normalizeHexColor(h))
    .filter((h): h is string => Boolean(h));

  const explicitVar = (name: string): string | null => {
    const m = promptText.match(new RegExp(`${name}\\s*[:=]\\s*(#[0-9a-fA-F]{3,6})`, 'i'));
    return m ? normalizeHexColor(m[1]) : null;
  };

  if (hexes.length > 0 || explicitVar('--bg-canvas')) {
    const canvas = explicitVar('--bg-canvas') || hexes[0] || '#0b0d12';
    const isLight =
      parseInt(canvas.slice(1, 3), 16) * 0.299 +
        parseInt(canvas.slice(3, 5), 16) * 0.587 +
        parseInt(canvas.slice(5, 7), 16) * 0.114 >
      165;
    const accent = explicitVar('--accent-primary') || hexes[1] || '#38bdf8';
    const panel =
      explicitVar('--bg-panel') || hexes[2] || (isLight ? '#ffffff' : '#12161f');
    const custom: CustomThemeConfig = {
      canvas,
      panel,
      borderSubtle: explicitVar('--border-subtle') || (isLight ? '#cbd5e1' : '#242e42'),
      accent,
      accentSecondary: explicitVar('--accent-secondary') || hexes[3] || accent,
      bubble: isLight ? '#e2e8f0' : '#172033',
      textPrimary: explicitVar('--text-primary') || (isLight ? '#0f172a' : '#f8fafc'),
      textMuted: explicitVar('--text-muted') || (isLight ? '#64748b' : '#94a3b8'),
    };
    const resolved = resolveThemeCssVars('custom', custom);
    return { label: 'Custom Hex Theme', customTheme: custom, cssVars: resolved.vars };
  }

  // 3. Named Hindi/Hinglish/English color keyword matching
  const named = NAMED_PALETTES.find((p) => p.test.test(promptText));
  const picked = named || NAMED_PALETTES[6];
  const resolved = resolveThemeCssVars('custom', picked.custom);
  return { label: picked.label, customTheme: picked.custom, cssVars: resolved.vars };
}

export async function setAppBackgroundFromImage(params: {
  imageDataUrl: string;
  imageName?: string;
  currentThemeId?: string;
  currentCustomTheme?: CustomThemeConfig;
  compressFn?: (
    rawDataUrl: string,
    maxEdge: number,
    quality: number
  ) => Promise<{ dataUrl: string; base64: string; mimeType: string }>;
  saveBgFn?: (dataUrl: string) => { ok: boolean; error?: string };
  applyThemeFn?: (
    themeId?: string,
    customTheme?: CustomThemeConfig,
    wallpaperModeOverride?: WallpaperMode
  ) => void;
}): Promise<{
  ok: boolean;
  dataUrl: string;
  approxKb: number;
  usedFallbackCompression: boolean;
  error?: string;
}> {
  const {
    imageDataUrl,
    currentThemeId,
    currentCustomTheme,
    compressFn = compressDataUrlWithCanvas,
    saveBgFn = saveBgImageSafely,
    applyThemeFn = applyThemeToDocument,
  } = params;

  const primaryPass = await compressFn(imageDataUrl, 1024, 0.72);
  let finalDataUrl = primaryPass.dataUrl || imageDataUrl;
  let usedFallbackCompression = false;

  const firstSave = saveBgFn(finalDataUrl);
  if (!firstSave.ok) {
    // Quota fallback: re-compress smaller & lighter before storing in localStorage
    const fallbackPass = await compressFn(imageDataUrl, 768, 0.58);
    finalDataUrl = fallbackPass.dataUrl || finalDataUrl;
    usedFallbackCompression = true;
    const secondSave = saveBgFn(finalDataUrl);
    if (!secondSave.ok) {
      return {
        ok: false,
        dataUrl: '',
        approxKb: 0,
        usedFallbackCompression: true,
        error: secondSave.error || 'Image is too large for device storage even after compression.',
      };
    }
  }

  saveWallpaperMode('picture');
  applyThemeFn(currentThemeId, currentCustomTheme, 'picture');
  const approxKb = Math.max(1, Math.round((finalDataUrl.length * 3) / 4 / 1024));
  return {
    ok: true,
    dataUrl: finalDataUrl,
    approxKb,
    usedFallbackCompression,
  };
}

export function resetAppThemeAndBackground(
  applyThemeFn: (
    themeId?: string,
    customTheme?: CustomThemeConfig,
    wallpaperModeOverride?: WallpaperMode
  ) => void = applyThemeToDocument
): {
  defaultPreset: 'obsidian-pro';
  defaultCustomTheme: CustomThemeConfig;
} {
  clearSavedBgImage();
  saveWallpaperMode('none');
  applyThemeFn('obsidian-pro', DEFAULT_CUSTOM_THEME, 'none');
  return {
    defaultPreset: 'obsidian-pro',
    defaultCustomTheme: { ...DEFAULT_CUSTOM_THEME },
  };
}

export function resolveSelfUpgradeTargetRepo(
  githubConfig: GitHubConfig,
  selfRepo?: string
): {
  owner: string;
  repo: string;
  slug: string;
} {
  const rawSelf = (selfRepo || '').trim();
  if (rawSelf.includes('/')) {
    const [selfOwner, selfName] = rawSelf.split('/').map((s) => s.trim());
    if (selfOwner && selfName) {
      return { owner: selfOwner, repo: selfName, slug: `${selfOwner}/${selfName}` };
    }
  }

  const rawUser = githubConfig.username.trim();
  const rawRepo = githubConfig.repo.trim();

  if (rawRepo.includes('/')) {
    const [o, r] = rawRepo.split('/').map((s) => s.trim());
    if (o && r) {
      return { owner: o, repo: r, slug: `${o}/${r}` };
    }
  }

  const owner = rawUser;
  const repo = rawRepo && rawRepo !== 'clone-x-pro-generated' ? rawRepo : '';
  return { owner, repo, slug: owner && repo ? `${owner}/${repo}` : '' };
}

export interface SearchReplacePatchBlock {
  filePath: string;
  search: string;
  replace: string;
}

export function parseSearchReplaceBlocks(
  rawReply: string,
  fallbackFilePath?: string
): SearchReplacePatchBlock[] {
  const blocks: SearchReplacePatchBlock[] = [];
  const regex =
    /(?:(?:^|\n)(?:FILE|Path)\s*:\s*([^\n]+)\s*\n+)?<<<<<<<\s*SEARCH\r?\n([\s\S]*?)\r?\n=======\r?\n([\s\S]*?)\r?\n>>>>>>>\s*REPLACE/gi;

  let m: RegExpExecArray | null;
  while ((m = regex.exec(rawReply)) !== null) {
    const rawPath = (m[1] || fallbackFilePath || '').trim().replace(/^["'`]|["'`]$/g, '');
    const cleanPath = rawPath.replace(/^\/+/, '');
    if (!cleanPath || cleanPath.includes('..')) continue;
    blocks.push({
      filePath: cleanPath,
      search: m[2],
      replace: m[3],
    });
  }
  return blocks;
}

export function applySurgicalSearchReplacePatches(params: {
  originalFiles: Record<string, string>;
  blocks: SearchReplacePatchBlock[];
}): {
  updatedFiles: Record<string, string>;
  diffs: SelfUpgradeFileDiff[];
} {
  const { originalFiles, blocks } = params;
  if (blocks.length === 0) {
    throw new Error(
      'Surgical patch rejected: AI did not return any valid <<<<<<< SEARCH / >>>>>>> REPLACE blocks.'
    );
  }

  const working: Record<string, string> = { ...originalFiles };
  const touchedPaths = new Set<string>();

  for (const blk of blocks) {
    const existing = working[blk.filePath];
    if (existing === undefined) {
      throw new Error(`Surgical patch rejected: file "${blk.filePath}" was not in fetched repository context.`);
    }
    if (!blk.search.trim()) {
      throw new Error(`Surgical patch rejected: empty SEARCH block for "${blk.filePath}".`);
    }

    const matchIdx = existing.indexOf(blk.search);
    if (matchIdx === -1) {
      throw new Error(
        `Surgical patch rejected: SEARCH block did not match "${blk.filePath}" verbatim (${blk.search.slice(0, 60).replace(/\s+/g, ' ')}…).`
      );
    }

    // Anti-wipe guardrail: forbid deleting >80% of a substantial file
    const nextContent =
      existing.slice(0, matchIdx) + blk.replace + existing.slice(matchIdx + blk.search.length);
    if (existing.length > 600 && nextContent.length < existing.length * 0.2) {
      throw new Error(
        `Surgical patch rejected (anti-wipe guardrail): patch would erase >80% of "${blk.filePath}".`
      );
    }

    working[blk.filePath] = nextContent;
    touchedPaths.add(blk.filePath);
  }

  const diffs = buildCompactDiffs(originalFiles, working, touchedPaths);
  return { updatedFiles: working, diffs };
}

export function buildCompactDiffs(
  originalFiles: Record<string, string>,
  updatedFiles: Record<string, string>,
  onlyPaths?: Iterable<string>
): SelfUpgradeFileDiff[] {
  const paths = onlyPaths
    ? [...onlyPaths]
    : Object.keys(updatedFiles).filter((p) => originalFiles[p] !== updatedFiles[p]);
  const diffs: SelfUpgradeFileDiff[] = [];
  for (const filePath of paths) {
    const before = originalFiles[filePath] ?? '';
    const after = updatedFiles[filePath] ?? '';
    if (before === after) continue;
    const rawDiff = computeLineDiff(before, after);
    const compact: SelfUpgradeFileDiff['lines'] = [];
    for (let i = 0; i < rawDiff.length; i++) {
      const prevChanged = i > 0 && rawDiff[i - 1].type !== 'same';
      const nextChanged = i + 1 < rawDiff.length && rawDiff[i + 1].type !== 'same';
      if (rawDiff[i].type !== 'same' || prevChanged || nextChanged) {
        compact.push(rawDiff[i]);
      }
      if (compact.length >= 60) break;
    }
    diffs.push({
      path: filePath,
      lines: compact.length > 0 ? compact : rawDiff.slice(0, 30),
    });
  }
  return diffs;
}

export function selectRelevantRepoFiles(
  treePaths: string[],
  userPrompt: string,
  maxFiles = 3
): string[] {
  const q = userPrompt.toLowerCase();
  const eligible = treePaths.filter(
    (p) =>
      (p.startsWith('src/') || p.startsWith('.github/workflows/') || p === 'package.json') &&
      /\.(ts|tsx|css|yml|json)$/.test(p)
  );

  const scorePath = (p: string): number => {
    let score = 0;
    const pl = p.toLowerCase();
    if (/theme|color|style|css/.test(q) && (pl.includes('themes.ts') || pl.includes('index.css'))) {
      score += 20;
    }
    if (/voice|mic|speech|tts/.test(q) && pl.includes('voice.ts')) score += 20;
    if (/agent|pipeline/.test(q) && pl.includes('agentpipeline.ts')) score += 20;
    if (/failover|provider|model|vision|router/.test(q) && pl.includes('aiclient.ts')) score += 20;
    if (/clone|apk/.test(q) && (pl.includes('appcloner.ts') || pl.includes('cloneappmodal'))) score += 20;
    if (/chat|bubble|markdown|guide/.test(q) && pl.includes('chatmessageview')) score += 18;
    if (/setting|keystore|railway/.test(q) && pl.includes('settingsmodal')) score += 16;
    if (/workflow|ci|action|build/.test(q) && pl.includes('build-apk.yml')) score += 18;
    if (/media|video|image|studio/.test(q) && (pl.includes('mediaanalyzer') || pl.includes('imagestudio'))) {
      score += 18;
    }
    if (pl === 'src/app.tsx') score += 5;
    if (pl === 'src/index.css') score += 3;
    return score;
  };

  const ranked = [...eligible]
    .map((path) => ({ path, score: scorePath(path) }))
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const picked = ranked.filter((r) => r.score > 0).slice(0, maxFiles).map((r) => r.path);
  if (picked.length > 0) return picked;
  return eligible.includes('src/App.tsx') ? ['src/App.tsx'] : eligible.slice(0, Math.min(2, maxFiles));
}

export interface SelfUpgradeRunParams {
  userPrompt: string;
  githubConfig: GitHubConfig;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  signal: AbortSignal;
  pollIntervalMs?: number;
  maxPollCycles?: number;
  onUpdateConfig: (providerId: string, updater: (prev: ProviderConfig) => ProviderConfig) => void;
  onModelAutoSwitched?: (providerId: string, modelId: string) => void;
  onSaveCheckpoint?: (label: string, filesSnapshot: Record<string, GeneratedFile>) => void;
  onLog?: (level: 'info' | 'success' | 'warn' | 'error', msg: string) => void;
  onStatusUpdate: (status: SelfUpgradeStatus, contentMd?: string) => void;
  /** Optional human-in-the-loop gate before any commit/push happens. */
  requestPushConfirmation?: (info: {
    repoSlug: string;
    branchName: string;
    changedFiles: string[];
    summaryMarkdown: string;
  }) => Promise<boolean>;
}

export async function verifySelfUpgradePreFlight(params: {
  owner: string;
  repo: string;
  token: string;
}): Promise<{ treePaths: string[]; baseSha: string; baseTreeSha: string }> {
  const { owner, repo, token } = params;
  if (!token.trim()) {
    throw new Error(
      'GitHub PAT missing. Open Settings → GitHub Auto-Push and add a PAT with `repo` and `workflow` scopes so Clone X Pro can upgrade itself safely.'
    );
  }

  const userRes = await selfGhRequest<{ login?: string; message?: string }>('/user', token);
  if (userRes.status >= 400 || !userRes.data.login) {
    throw new Error(
      `GitHub PAT check failed (${userRes.data.message || `HTTP ${userRes.status}`}). Update your PAT in Settings with repo + workflow scopes.`
    );
  }

  const scopeHeader = userRes.headers.get('x-oauth-scopes');
  if (scopeHeader && scopeHeader.trim().length > 0) {
    const scopes = scopeHeader.split(',').map((s) => s.trim().toLowerCase());
    const missing: string[] = [];
    if (!scopes.includes('repo')) missing.push('repo');
    if (!scopes.includes('workflow')) missing.push('workflow');
    if (missing.length > 0) {
      throw new Error(
        `GitHub PAT is missing required scopes (${missing.join(', ')}). Update Settings with a token granting repo + workflow access.`
      );
    }
  }

  const repoRes = await selfGhRequest<{ default_branch?: string; permissions?: { push?: boolean }; message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    token
  );
  if (repoRes.status >= 400) {
    throw new Error(
      `Cannot access ${owner}/${repo} (${repoRes.data.message || `HTTP ${repoRes.status}`}). Verify repo & workflow permissions on your PAT.`
    );
  }
  if (repoRes.data.permissions && repoRes.data.permissions.push === false) {
    throw new Error(`Your GitHub PAT has read-only access to ${owner}/${repo}. Grant push/repo + workflow permissions.`);
  }

  const wfRes = await selfGhRequest<{ id?: number; message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/build-apk.yml`,
    token
  );
  if (wfRes.status === 403) {
    throw new Error(
      `GitHub PAT lacks GitHub Actions workflow permission (HTTP 403 on build-apk.yml). Grant 'workflow' scope.`
    );
  }

  const treeRes = await selfGhRequest<{
    sha?: string;
    tree?: Array<{ path: string; type: string }>;
    message?: string;
  }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/main?recursive=1`,
    token
  );
  if (treeRes.status >= 400 || !treeRes.data.tree) {
    throw new Error(treeRes.data.message || `Failed to read main git tree (${treeRes.status})`);
  }

  const mainRefRes = await selfGhRequest<{ object?: { sha: string }; message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/main`,
    token
  );
  const baseSha = mainRefRes.data.object?.sha;
  if (!baseSha) {
    throw new Error(mainRefRes.data.message || 'Unable to resolve main branch HEAD SHA.');
  }

  const commitRes = await selfGhRequest<{ tree?: { sha: string } }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits/${baseSha}`,
    token
  );
  const baseTreeSha = commitRes.data.tree?.sha || treeRes.data.sha || '';

  const treePaths = treeRes.data.tree
    .filter((entry) => entry.type === 'blob' && entry.path)
    .map((entry) => entry.path);

  return { treePaths, baseSha, baseTreeSha };
}

async function fetchRepoFilesByPath(params: {
  owner: string;
  repo: string;
  token: string;
  paths: string[];
  ref?: string;
}): Promise<Record<string, string>> {
  const { owner, repo, token, paths, ref = 'main' } = params;
  const out: Record<string, string> = {};
  for (const p of paths) {
    const res = await selfGhRequest<{ content?: string; encoding?: string; message?: string }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${p
        .split('/')
        .map(encodeURIComponent)
        .join('/')}?ref=${encodeURIComponent(ref)}`,
      token
    );
    if (res.status >= 400 || typeof res.data.content !== 'string') {
      throw new Error(`Failed to fetch ${p} (${res.data.message || res.status})`);
    }
    out[p] = decodeBase64Utf8(res.data.content);
  }
  return out;
}

async function commitPatchedFilesToBranch(params: {
  owner: string;
  repo: string;
  token: string;
  branchName: string;
  parentSha: string;
  baseTreeSha: string;
  changedFiles: Record<string, string>;
  commitMessage: string;
}): Promise<{ commitSha: string; treeSha: string }> {
  const {
    owner,
    repo,
    token,
    branchName,
    parentSha,
    baseTreeSha,
    changedFiles,
    commitMessage,
  } = params;

  const treeEntries: Array<{ path: string; mode: string; type: string; sha: string }> = [];
  for (const [filePath, content] of Object.entries(changedFiles)) {
    const blobRes = await selfGhRequest<{ sha?: string; message?: string }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          content: encodeBase64Utf8(content),
          encoding: 'base64',
        }),
      }
    );
    if (!blobRes.data.sha) {
      throw new Error(blobRes.data.message || `Blob creation failed for ${filePath}`);
    }
    treeEntries.push({
      path: filePath,
      mode: '100644',
      type: 'blob',
      sha: blobRes.data.sha,
    });
  }

  const treeRes = await selfGhRequest<{ sha?: string; message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeEntries,
      }),
    }
  );
  if (!treeRes.data.sha) {
    throw new Error(treeRes.data.message || 'Tree creation failed');
  }

  const commitRes = await selfGhRequest<{ sha?: string; message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        message: commitMessage,
        tree: treeRes.data.sha,
        parents: [parentSha],
      }),
    }
  );
  if (!commitRes.data.sha) {
    throw new Error(commitRes.data.message || 'Commit creation failed');
  }

  const updateRes = await selfGhRequest<{ message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/heads/${encodeURIComponent(branchName)}`,
    token,
    {
      method: 'PATCH',
      body: JSON.stringify({ sha: commitRes.data.sha, force: false }),
    }
  );
  if (updateRes.status >= 400) {
    throw new Error(updateRes.data.message || `Failed to advance branch ${branchName}`);
  }

  return { commitSha: commitRes.data.sha, treeSha: treeRes.data.sha };
}

async function dispatchAndPollBranchCi(params: {
  owner: string;
  repo: string;
  token: string;
  branchName: string;
  commitSha: string;
  signal: AbortSignal;
  pollIntervalMs: number;
  maxPollCycles: number;
  onTick: (statusText: string, runUrl?: string) => void;
}): Promise<{ runId?: number; conclusion: string; htmlUrl: string }> {
  const {
    owner,
    repo,
    token,
    branchName,
    commitSha,
    signal,
    pollIntervalMs,
    maxPollCycles,
    onTick,
  } = params;

  const dispatchRes = await selfGhRequest<{ message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/build-apk.yml/dispatches`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ ref: branchName }),
    }
  );
  if (dispatchRes.status >= 400) {
    throw new Error(
      `Failed to trigger build-apk.yml on ${branchName}: ${dispatchRes.data.message || `HTTP ${dispatchRes.status}`}`
    );
  }

  let runUrl = `https://github.com/${owner}/${repo}/actions`;
  let runId: number | undefined;
  let conclusion = 'timed_out';

  for (let i = 0; i < maxPollCycles; i++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    await sleepWithAbort(pollIntervalMs, signal);

    const runsRes = await selfGhRequest<{
      workflow_runs?: Array<{
        id: number;
        status: string;
        conclusion: string | null;
        head_sha: string;
        html_url: string;
      }>;
    }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?branch=${encodeURIComponent(branchName)}&per_page=5`,
      token
    );

    const matched =
      runsRes.data.workflow_runs?.find((r) => r.head_sha === commitSha) ||
      runsRes.data.workflow_runs?.[0];

    if (!matched) {
      onTick('queued (waiting for GitHub runner)', runUrl);
      continue;
    }

    runId = matched.id;
    runUrl = matched.html_url;
    if (matched.status === 'completed') {
      conclusion = matched.conclusion || 'failure';
      onTick(`completed (${conclusion})`, runUrl);
      return { runId, conclusion, htmlUrl: runUrl };
    }
    onTick(matched.status || 'in_progress', runUrl);
  }

  return { runId, conclusion, htmlUrl: runUrl };
}

/** Parses `<<<FILE path="...">>> ... <<<END_FILE>>>` complete-file blocks. */
export function parseFullFileBlocks(rawReply: string): Record<string, string> {
  const out: Record<string, string> = {};
  const regex =
    /<<<FILE\s*(?::\s*|\s+path=["']?)([^"'>\n]+)["']?\s*>>>\s*([\s\S]*?)<<<END_FILE>>>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawReply)) !== null) {
    const path = match[1].trim().replace(/^\/+/, '');
    if (!path || path.includes('..')) continue;
    let body = match[2].replace(/^\r?\n/, '').replace(/\r?\n$/, '');
    const fence = body.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
    if (fence) body = fence[1];
    if (body.trim()) out[path] = body;
  }
  return out;
}

export async function runChatSelfUpgradePipeline(
  params: SelfUpgradeRunParams
): Promise<SelfUpgradeStatus> {
  const {
    userPrompt,
    githubConfig,
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    signal,
    pollIntervalMs = 8_000,
    maxPollCycles = 24,
    onUpdateConfig,
    onModelAutoSwitched,
    onSaveCheckpoint,
    onLog,
    onStatusUpdate,
    requestPushConfirmation,
  } = params;

  const { owner, repo, slug: repoSlug } = resolveSelfUpgradeTargetRepo(
    githubConfig,
    settings.selfUpgradeRepo
  );
  const token = githubConfig.token.trim();

  const log = (level: 'info' | 'success' | 'warn' | 'error', msg: string) => {
    const safeMsg = `[Self-Upgrade] ${maskSecretTokens(msg)}`;
    if (onLog) {
      onLog(level, safeMsg);
    } else {
      appendActivityLog('GitHub', level, safeMsg);
    }
  };

  const pipelineStartedAt = Date.now();
  let activeStage: SelfUpgradeStage | null = null;
  let activeStageStartedAt = pipelineStartedAt;
  const stageDurationsMs: Record<string, number> = {};

  const terminalStages: SelfUpgradeStage[] = [
    'done',
    'error',
    'cancelled',
    'needs-pat',
    'theme-applied',
    'bg-applied',
    'theme-reset',
  ];

  const phaseForStage = (stage: SelfUpgradeStage): ExecutionPhase => {
    if (stage === 'preflight' || stage === 'awaiting-confirm') return 'ROUTE';
    if (stage === 'tree') return 'INDEX';
    if (stage === 'patching') return 'STREAM';
    if (stage === 'branch') return 'WRITE';
    if (stage === 'ci') return 'VERIFY';
    if (stage === 'healing') return 'AUTOFIX';
    if (stage === 'merging') return 'DEPLOY';
    if (stage === 'done') return 'DONE';
    if (stage === 'error') return 'ERROR';
    return 'ROUTE';
  };

  const emitStatus = (status: SelfUpgradeStatus, contentMd?: string) => {
    const now = Date.now();
    if (activeStage !== status.stage) {
      if (activeStage) stageDurationsMs[activeStage] = now - activeStageStartedAt;
      activeStage = status.stage;
      activeStageStartedAt = now;
    }
    const totalElapsedMs = now - pipelineStartedAt;
    const isTerminal = terminalStages.includes(status.stage);

    executionStore.emit({
      phase: phaseForStage(status.stage),
      status: status.stage === 'error' ? 'error' : isTerminal ? 'ok' : 'running',
      message: `[${status.stage}] ${maskSecretTokens(status.stageLabel)}`,
      meta: {
        repoSlug: status.repoSlug,
        stageElapsedMs: now - activeStageStartedAt,
        totalElapsedMs,
      },
    });

    const maskedDiffs = status.diffs?.map((d) => ({
      ...d,
      lines: d.lines.map((ln) => ({ ...ln, text: maskSecretTokens(ln.text) })),
    }));
    onStatusUpdate(
      {
        ...status,
        stageLabel: maskSecretTokens(status.stageLabel),
        ...(status.error ? { error: maskSecretTokens(status.error) } : {}),
        ...(maskedDiffs ? { diffs: maskedDiffs } : {}),
        stageStartedAt: activeStageStartedAt,
        stageDurationsMs: { ...stageDurationsMs },
        totalElapsedMs,
      },
      contentMd ? maskSecretTokens(contentMd) : undefined
    );
  };

  let healedAttempted = false;

  // 1. Pre-flight check & Owner vs Normal User safe separation
  emitStatus({
    kind: 'code',
    stage: 'preflight',
    stageLabel: 'Pre-flight: verifying GitHub PAT & repo permissions…',
    repoSlug,
  });

  if (!token) {
    log('warn', 'No GitHub PAT configured in Settings — returning user setup instructions.');
    const noPatStatus: SelfUpgradeStatus = {
      kind: 'code',
      stage: 'needs-pat',
      stageLabel: 'Personal GitHub PAT needed for code self-upgrade (themes/backgrounds stay free & local)',
      repoSlug,
    };
    emitStatus(noPatStatus, NORMAL_USER_NO_PAT_MESSAGE);
    return noPatStatus;
  }

  if (!owner || !repo) {
    const missingRepoStatus: SelfUpgradeStatus = {
      kind: 'code',
      stage: 'error',
      stageLabel: 'Self-Upgrade target repo set nahi hai',
      repoSlug: '',
    };
    emitStatus(
      missingRepoStatus,
      'Settings → GitHub section me **Developer / Advanced** kholo aur **Self-Upgrade Target Repo** (`owner/repo`) set karo (ya GitHub account connect karke apna project repo configure karo), phir dobara try karein.'
    );
    return missingRepoStatus;
  }

  log('info', `Pre-flight check on ${repoSlug}…`);

  const { treePaths, baseSha, baseTreeSha } = await verifySelfUpgradePreFlight({
    owner,
    repo,
    token,
  });

  // 2. Selective context fetch (only 1-3 relevant files)
  const targetPaths = selectRelevantRepoFiles(treePaths, userPrompt, 3);
  emitStatus({
    kind: 'code',
    stage: 'tree',
    stageLabel: `Reading ${targetPaths.length} target file(s) from ${repoSlug}…`,
    repoSlug,
    selectedFiles: targetPaths,
  });
  log('info', `Fetching target files: ${targetPaths.join(', ')}`);

  const originalFiles = await fetchRepoFilesByPath({
    owner,
    repo,
    token,
    paths: targetPaths,
    ref: 'main',
  });

  // Save pre-upgrade checkpoint snapshot
  const snapshotMap: Record<string, GeneratedFile> = {};
  for (const [p, content] of Object.entries(originalFiles)) {
    snapshotMap[p] = {
      path: p,
      content,
      updatedAt: Date.now(),
      agentName: 'Self-Upgrade Checkpoint',
    };
  }
  const checkpointNote = `Checkpoint saved (${Object.keys(snapshotMap).length} files prior to self-upgrade)`;
  onSaveCheckpoint?.(`Pre-Self-Upgrade (${targetPaths[0] || 'main'})`, snapshotMap);
  log('info', checkpointNote);

  // 3. Strict SEARCH / REPLACE surgical patch generation
  emitStatus({
    kind: 'code',
    stage: 'patching',
    stageLabel: 'Generating surgical SEARCH / REPLACE patch & Red/Green diff…',
    repoSlug,
    selectedFiles: targetPaths,
    checkpointNote,
  });
  log('info', 'Generating surgical SEARCH / REPLACE patch via AI auto-failover…');

  const fileBundle = Object.entries(originalFiles)
    .map(([p, content]) => `=== FILE: ${p} ===\n${content.slice(0, 12_000)}`)
    .join('\n\n');

  const patchPrompt = [
    `Upgrade Clone X Pro (${repoSlug}) cleanly for this user request:`,
    `"${userPrompt}"`,
    ``,
    `Return ONLY surgical SEARCH / REPLACE patch blocks using this EXACT syntax (never output full files):`,
    `FILE: <exact file path>`,
    `<<<<<<< SEARCH`,
    `<exact verbatim lines copied from the file below>`,
    `=======`,
    `<replacement lines>`,
    `>>>>>>> REPLACE`,
    ``,
    `Source files:`,
    fileBundle,
  ].join('\n');

  // Hard 90s timeout: an LLM call must never leave the card spinning forever.
  const patchStartedAt = Date.now();
  const patchAbort = new AbortController();
  const onParentAbort = () => patchAbort.abort();
  signal.addEventListener('abort', onParentAbort, { once: true });
  let patchTimedOut = false;
  const patchTimeout = setTimeout(() => {
    patchTimedOut = true;
    patchAbort.abort();
  }, 90_000);

  executionStore.emit({
    phase: 'STREAM',
    status: 'running',
    message: `Sending patch request to ${primaryProviderId} / ${primaryModelId} (${patchPrompt.length} chars)`,
  });

  let patchReply;
  try {
    patchReply = await executeWithAutoFailover({
      providersById,
      configs,
      settings,
      primaryProviderId,
      primaryModelId,
      messages: [{ id: `su_${Date.now()}`, role: 'user', content: patchPrompt, createdAt: Date.now() }],
      systemPromptOverride:
        'You are an exact code-patching assistant. Emit ONLY FILE: + <<<<<<< SEARCH / ======= / >>>>>>> REPLACE blocks matching the provided files character-for-character.',
      signal: patchAbort.signal,
      onUpdateConfig,
      onModelAutoSwitched,
      onProgress: (progress) => {
        executionStore.emit({
          phase: 'STREAM',
          status: 'running',
          message: `Patch stream · ${progress.providerName} ${progress.modelId} · ${progress.content.length} chars`,
          meta: { chars: progress.content.length },
        });
      },
    });
    executionStore.emit({
      phase: 'STREAM',
      status: 'ok',
      message: `Patch response received: ${patchReply.content.length} chars in ${
        Date.now() - patchStartedAt
      }ms`,
      meta: { chars: patchReply.content.length, durationMs: Date.now() - patchStartedAt },
    });
  } catch (patchErr) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const reason = patchTimedOut
      ? 'Failed (timeout): patch generation 90s me complete nahi hua. Model slow ya network issue hai — Retry karein.'
      : `Failed: ${sanitizeUserFacingError((patchErr as Error).message)}`;
    executionStore.emit({ phase: 'ERROR', status: 'error', message: reason });
    const failedStatus: SelfUpgradeStatus = {
      kind: 'code',
      stage: 'error',
      stageLabel: reason,
      repoSlug,
      selectedFiles: targetPaths,
      checkpointNote,
    };
    emitStatus(failedStatus, reason);
    return failedStatus;
  } finally {
    clearTimeout(patchTimeout);
    signal.removeEventListener('abort', onParentAbort);
  }

  const blocks = parseSearchReplaceBlocks(patchReply.content, targetPaths[0]);
  let updatedFiles: Record<string, string> = { ...originalFiles };
  let diffs: SelfUpgradeFileDiff[] = [];

  // Mode 1: surgical SEARCH / REPLACE.
  if (blocks.length > 0) {
    try {
      const applied = applySurgicalSearchReplacePatches({ originalFiles, blocks });
      updatedFiles = applied.updatedFiles;
      diffs = applied.diffs;
    } catch (patchErr) {
      executionStore.emit({
        phase: 'AUTOFIX',
        status: 'warn',
        message: `SEARCH/REPLACE rejected: ${(patchErr as Error).message} → switching to FULL_FILE_REPLACE`,
      });
    }
  } else {
    executionStore.emit({
      phase: 'AUTOFIX',
      status: 'warn',
      message: '0 valid SEARCH/REPLACE blocks → switching to FULL_FILE_REPLACE',
    });
  }

  // Mode 2: FULL_FILE_REPLACE fallback. Flash/small models often break the patch markers,
  // so instead of rejecting the build we ask for complete files and overwrite directly.
  const hasSurgicalChanges = Object.keys(originalFiles).some(
    (path) => originalFiles[path] !== (updatedFiles[path] ?? originalFiles[path])
  );
  if (!hasSurgicalChanges) {
    emitStatus({
      kind: 'code',
      stage: 'patching',
      stageLabel: 'Patch format invalid → FULL_FILE_REPLACE mode (complete file rewrite)…',
      repoSlug,
      selectedFiles: targetPaths,
    });

    const fullFilePrompt = [
      `Rewrite the following file(s) COMPLETELY with the requested changes.`,
      `User request:\n${userPrompt}`,
      `Return every file as:`,
      `<<<FILE path="exact/path">>>`,
      `<complete updated file contents>`,
      `<<<END_FILE>>>`,
      `No explanations. Each file must be complete and runnable.`,
      ...Object.entries(originalFiles).map(
        ([path, content]) =>
          `<<<FILE path="${path}">>>\n${content.slice(0, 14_000)}\n<<<END_FILE>>>`
      ),
    ].join('\n\n');

    const fullAbort = new AbortController();
    const onFullAbort = () => fullAbort.abort();
    signal.addEventListener('abort', onFullAbort, { once: true });
    const fullTimeout = setTimeout(() => fullAbort.abort(), 90_000);
    try {
      const fullRes = await executeWithAutoFailover({
        providersById,
        configs,
        settings,
        primaryProviderId,
        primaryModelId,
        messages: [
          {
            id: `su_full_${Date.now()}`,
            role: 'user',
            content: fullFilePrompt,
            createdAt: Date.now(),
          },
        ],
        systemPromptOverride:
          'You rewrite complete files. Emit every file with <<<FILE path="...">>> ... <<<END_FILE>>>. No partial diffs, no explanations.',
        signal: fullAbort.signal,
        onUpdateConfig,
        onModelAutoSwitched,
        onProgress: (progress) => {
          executionStore.emit({
            phase: 'STREAM',
            status: 'running',
            message: `FULL_FILE_REPLACE stream · ${progress.providerName}/${progress.modelId} · ${progress.content.length} chars`,
          });
        },
      });

      const fullFiles = parseFullFileBlocks(fullRes.content);
      const acceptedPaths = Object.keys(fullFiles).filter((path) => originalFiles[path] !== undefined);
      for (const path of acceptedPaths) {
        updatedFiles[path] = fullFiles[path];
      }
      diffs = buildCompactDiffs(originalFiles, updatedFiles, acceptedPaths);
      executionStore.emit({
        phase: 'WRITE',
        status: acceptedPaths.length > 0 ? 'ok' : 'error',
        message: `FULL_FILE_REPLACE produced ${acceptedPaths.length} file(s)`,
      });
      if (acceptedPaths.length === 0) {
        throw new Error('FULL_FILE_REPLACE returned no valid <<<FILE>>> blocks');
      }
    } catch (fullErr) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const reason = `Patch failed in both modes: ${sanitizeUserFacingError(
        (fullErr as Error).message
      )}`;
      executionStore.emit({ phase: 'ERROR', status: 'error', message: reason });
      const failedStatus: SelfUpgradeStatus = {
        kind: 'code',
        stage: 'error',
        stageLabel: reason,
        repoSlug,
        selectedFiles: targetPaths,
        checkpointNote,
      };
      emitStatus(failedStatus, reason);
      return failedStatus;
    } finally {
      clearTimeout(fullTimeout);
      signal.removeEventListener('abort', onFullAbort);
    }
  }

  let currentFiles: Record<string, string> = { ...updatedFiles };

  let changedOnly: Record<string, string> = {};
  for (const [p, content] of Object.entries(currentFiles)) {
    if (originalFiles[p] !== content) changedOnly[p] = content;
  }

  // 4. Human confirmation gate: show changed files before any commit/push.
  const branchName = `self-upgrade/${Date.now()}`;
  if (requestPushConfirmation) {
    emitStatus({
      kind: 'code',
      stage: 'awaiting-confirm',
      stageLabel: 'Ready to push: review the changed files and confirm',
      repoSlug,
      branchName,
      selectedFiles: targetPaths,
      checkpointNote,
      diffs,
    });
    const changedFiles = Object.keys(changedOnly);
    const summaryMarkdown = [
      ...diffs.map(
        (d) =>
          `- \`${d.path}\` (+${d.lines.filter((l) => l.type === 'add').length} / -${
            d.lines.filter((l) => l.type === 'remove').length
          })`
      ),
      `**${changedFiles.length} file(s) changed** → \`${repoSlug}\` (${branchName})`,
    ].join('\n');
    const approved = await requestPushConfirmation({
      repoSlug,
      branchName,
      changedFiles,
      summaryMarkdown,
    });
    if (!approved) {
      const cancelled: SelfUpgradeStatus = {
        kind: 'code',
        stage: 'cancelled',
        stageLabel: 'Push cancelled by user — nothing was changed on GitHub',
        repoSlug,
        branchName,
        selectedFiles: targetPaths,
        checkpointNote,
        diffs,
      };
      emitStatus(cancelled);
      return cancelled;
    }
  }

  // 5. Create isolated temp branch self-upgrade/<timestamp> from main
  emitStatus({
    kind: 'code',
    stage: 'branch',
    stageLabel: `Creating safe branch ${branchName} & committing surgical patch…`,
    repoSlug,
    branchName,
    selectedFiles: targetPaths,
    checkpointNote,
    diffs,
  });
  log('info', `Creating isolated branch ${branchName} from main (${baseSha.slice(0, 7)})`);

  const createRefRes = await selfGhRequest<{ message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        ref: `refs/heads/${branchName}`,
        sha: baseSha,
      }),
    }
  );
  if (createRefRes.status >= 400) {
    throw new Error(
      `Failed to create branch ${branchName}: ${createRefRes.data.message || `HTTP ${createRefRes.status}`}`
    );
  }

  let committed = await commitPatchedFilesToBranch({
    owner,
    repo,
    token,
    branchName,
    parentSha: baseSha,
    baseTreeSha,
    changedFiles: changedOnly,
    commitMessage: `feat(self-upgrade): ${userPrompt.slice(0, 60)}`,
  });

  // 5. Branch CI Gate + Max 2 Auto-Heal Retries
  let ciResult = await dispatchAndPollBranchCi({
    owner,
    repo,
    token,
    branchName,
    commitSha: committed.commitSha,
    signal,
    pollIntervalMs,
    maxPollCycles,
    onTick: (statusText, runUrl) => {
      emitStatus({
        kind: 'code',
        stage: 'ci',
        stageLabel: `Running GitHub Actions APK build on ${branchName} (${statusText})…`,
        repoSlug,
        branchName,
        selectedFiles: targetPaths,
        checkpointNote,
        diffs,
        ciStatus: statusText,
        ciRunUrl: runUrl,
        healedAttempted,
      });
      log('info', `CI ${branchName}: ${statusText}`);
    },
  });

  for (let healAttempt = 1; healAttempt <= 2 && ciResult.conclusion !== 'success'; healAttempt++) {
    if (!ciResult.runId) break;
    healedAttempted = true;
    log('warn', `CI failed (${ciResult.conclusion}) — auto-heal attempt ${healAttempt}/2`);
    emitStatus({
      kind: 'code',
      stage: 'healing',
      stageLabel: `CI failed — auto-healing build (${healAttempt}/2)…`,
      repoSlug,
      branchName,
      selectedFiles: targetPaths,
      checkpointNote,
      diffs,
      ciStatus: `healing (${healAttempt}/2)`,
      ciRunUrl: ciResult.htmlUrl,
      healedAttempted: true,
    });

    const errLogs = await fetchFailedActionsJobLogs(
      { username: owner, repo, branch: branchName, token },
      ciResult.runId
    );
    const healBundle = Object.entries(changedOnly)
      .map(([p, content]) => `=== FILE: ${p} ===\n${content.slice(0, 12_000)}`)
      .join('\n\n');

    const healReply = await executeWithAutoFailover({
      providersById,
      configs,
      settings,
      primaryProviderId,
      primaryModelId,
      messages: [
        {
          id: `su_heal_${Date.now()}`,
          role: 'user',
          content: [
            `CI build on branch ${branchName} failed with:`,
            errLogs || `Conclusion: ${ciResult.conclusion}`,
            ``,
            `Fix this using strict FILE: + <<<<<<< SEARCH / ======= / >>>>>>> REPLACE blocks ONLY:`,
            healBundle,
          ].join('\n'),
          createdAt: Date.now(),
        },
      ],
      systemPromptOverride:
        'Fix the failing TypeScript/Vitest/Gradle CI error using exact SEARCH / REPLACE blocks only.',
      signal,
      onUpdateConfig,
      onModelAutoSwitched,
      onProgress: () => {},
    });

    const healBlocks = parseSearchReplaceBlocks(healReply.content, Object.keys(changedOnly)[0]);
    const healed = applySurgicalSearchReplacePatches({
      originalFiles: currentFiles,
      blocks: healBlocks,
    });
    currentFiles = healed.updatedFiles;
    diffs = buildCompactDiffs(originalFiles, currentFiles);

    changedOnly = {};
    for (const [p, content] of Object.entries(currentFiles)) {
      if (originalFiles[p] !== content) changedOnly[p] = content;
    }

    committed = await commitPatchedFilesToBranch({
      owner,
      repo,
      token,
      branchName,
      parentSha: committed.commitSha,
      baseTreeSha: committed.treeSha,
      changedFiles: changedOnly,
      commitMessage: `fix(self-upgrade): auto-heal attempt ${healAttempt}`,
    });

    ciResult = await dispatchAndPollBranchCi({
      owner,
      repo,
      token,
      branchName,
      commitSha: committed.commitSha,
      signal,
      pollIntervalMs,
      maxPollCycles,
      onTick: (statusText, runUrl) => {
        emitStatus({
          kind: 'code',
          stage: 'ci',
          stageLabel: `Re-running CI after auto-heal #${healAttempt} (${statusText})…`,
          repoSlug,
          branchName,
          selectedFiles: targetPaths,
          checkpointNote,
          diffs,
          ciStatus: statusText,
          ciRunUrl: runUrl,
          healedAttempted: true,
        });
      },
    });
  }

  if (ciResult.conclusion !== 'success') {
    log('error', `CI did not pass on ${branchName} (${ciResult.conclusion}). Main left untouched.`);
    throw new Error(
      `Self-upgrade stopped cleanly before merging to main because CI reported "${ciResult.conclusion}". Inspect logs: ${ciResult.htmlUrl}`
    );
  }

  // 6. Merge verified branch into main
  emitStatus({
    kind: 'code',
    stage: 'merging',
    stageLabel: `CI passed! Merging ${branchName} → main & fetching APK…`,
    repoSlug,
    branchName,
    selectedFiles: targetPaths,
    checkpointNote,
    diffs,
    ciStatus: 'success',
    ciRunUrl: ciResult.htmlUrl,
    healedAttempted,
  });
  log('success', `Branch CI passed! Merging ${branchName} → main`);

  const mergeRes = await selfGhRequest<{ sha?: string; message?: string }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/merges`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        base: 'main',
        head: branchName,
        commit_message: `chore(self-upgrade): merge verified upgrade ${branchName}`,
      }),
    }
  );
  if (mergeRes.status >= 400 || !mergeRes.data.sha) {
    throw new Error(
      `Failed to merge ${branchName} into main: ${mergeRes.data.message || `HTTP ${mergeRes.status}`}`
    );
  }

  // 7. Fetch latest release APK asset URL
  let apkDownloadUrl: string | undefined;
  try {
    const rel = await selfGhRequest<{
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`,
      token
    );
    apkDownloadUrl = rel.data.assets?.find((a) => a.name?.endsWith('.apk'))?.browser_download_url;
  } catch {
    // Release link falls back to repo releases URL below
  }

  const finalApkUrl =
    apkDownloadUrl || `https://github.com/${owner}/${repo}/releases/latest`;
  log('success', `Merged to main (${mergeRes.data.sha.slice(0, 7)}). APK: ${finalApkUrl}`);

  const finalStatus: SelfUpgradeStatus = {
    kind: 'code',
    stage: 'done',
    stageLabel: 'Merged to main & APK Ready!',
    repoSlug,
    branchName,
    selectedFiles: targetPaths,
    checkpointNote,
    diffs,
    ciStatus: 'success',
    ciRunUrl: ciResult.htmlUrl,
    mergeCommitSha: mergeRes.data.sha,
    apkDownloadUrl: finalApkUrl,
    healedAttempted,
  };
  emitStatus(
    finalStatus,
    `Self-upgrade complete! Verified on branch \`${branchName}\` via GitHub Actions and merged cleanly to \`main\` (\`${mergeRes.data.sha.slice(0, 7)}\`).`
  );
  return finalStatus;
}
