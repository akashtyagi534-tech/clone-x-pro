import type { GeneratedFile } from '../types/ai';

/**
 * Metadata-only Replica baseline.
 * When the user only gives an installed-app package (e.g. com.chess.apk) or a short app
 * name - no URL, screenshots or source ZIP - recon still gets a clean-room baseline so
 * Steps 2-11 (architect/design/build/backend/diff) are never blocked.
 */

export interface MetadataOnlyInput {
  userPrompt: string;
  attachedMediaCount: number;
  hasDocumentContext: boolean;
}

export function isMetadataOnlyRequest(input: MetadataOnlyInput): boolean {
  const text = (input.userPrompt || '').trim();
  if (!text) return false;
  if (input.attachedMediaCount > 0 || input.hasDocumentContext) return false;
  if (/https?:\/\//i.test(text)) return false;
  if (/play\.google\.com|github\.com\/|apps\.apple\.com/i.test(text)) return false;
  const hasPackageName = /\b[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}\b/i.test(text);
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return hasPackageName || wordCount <= 8;
}

export function extractAppIdentity(userPrompt: string): {
  packageName?: string;
  appName: string;
} {
  const withoutArchiveExt = (userPrompt || '').replace(
    /\.(apk|aab|zip|xapk|apks)\b/gi,
    ' '
  );
  const pkg = /\b([a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+)\b/i.exec(withoutArchiveExt)?.[1];
  const cleaned = userPrompt
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\.apk\b/gi, ' ')
    .replace(/\b(ka|ki|ko|copy|clone|banao|bana|do|app|application|please|kar)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const appName =
    (pkg ? pkg.split('.').pop() : '') ||
    (cleaned ? cleaned.split(' ').slice(0, 3).join(' ') : 'My App');
  return { packageName: pkg, appName: appName.replace(/^\w/, (c) => c.toUpperCase()) };
}

const DOMAIN_FEATURES: Array<{ test: RegExp; features: Array<[string, string, string]> }> = [
  {
    test: /chess|shatranj/i,
    features: [
      ['Play vs computer', 'game', 'must'],
      ['Online multiplayer', 'game', 'should'],
      ['Puzzles & lessons', 'learning', 'should'],
      ['Move history & undo', 'game', 'must'],
      ['Rating & stats profile', 'profile', 'should'],
      ['Board themes / skins', 'customization', 'could'],
      ['Offline mode', 'core', 'must'],
      ['Ad-free clean UI', 'ux', 'must'],
    ],
  },
  {
    test: /note|notes|todo|task|reminder/i,
    features: [
      ['Create / edit / delete notes', 'core', 'must'],
      ['Local offline persistence', 'core', 'must'],
      ['Search & filter', 'core', 'should'],
      ['Reminders', 'productivity', 'should'],
      ['Dark / light theme', 'ux', 'should'],
      ['Export / backup', 'data', 'could'],
    ],
  },
  {
    test: /weather/i,
    features: [
      ['Current weather', 'core', 'must'],
      ['Hourly & 7-day forecast', 'core', 'must'],
      ['Location search', 'core', 'must'],
      ['Offline last-known cache', 'data', 'should'],
      ['Clean dark UI', 'ux', 'must'],
    ],
  },
  {
    test: /chat|message/i,
    features: [
      ['Conversation list', 'core', 'must'],
      ['Send / receive messages', 'core', 'must'],
      ['Offline queue', 'data', 'should'],
      ['Dark mode', 'ux', 'should'],
    ],
  },
  {
    test: /game|khel|runner|shooter|puzzle|2048|snake/i,
    features: [
      ['Menu / Playing / Paused / Game Over states', 'game', 'must'],
      ['Touch + keyboard controls', 'game', 'must'],
      ['Score & best score persistence', 'data', 'must'],
      ['Sound effects + mute toggle', 'audio', 'should'],
      ['Achievements / badges', 'game', 'could'],
      ['60FPS responsive canvas', 'performance', 'must'],
    ],
  },
];

const GENERIC_FEATURES: Array<[string, string, string]> = [
  ['Onboarding / first-run screen', 'core', 'should'],
  ['Home dashboard', 'core', 'must'],
  ['Primary action flow', 'core', 'must'],
  ['Settings screen', 'core', 'should'],
  ['Search', 'core', 'could'],
  ['Offline persistence', 'data', 'should'],
  ['Empty / loading / error states', 'ux', 'must'],
  ['Responsive mobile layout', 'ux', 'must'],
];

export function generateReconMarkdown(appName: string, packageName?: string): string {
  const matched = DOMAIN_FEATURES.find((d) => d.test.test(`${appName} ${packageName || ''}`));
  const features = matched ? matched.features : GENERIC_FEATURES;
  const stackGuess = /chess|game|khel/i.test(`${appName} ${packageName || ''}`)
    ? 'Native engine + board UI (clean-room rebuild suggested: Web/Flutter)'
    : 'Native Android (clean-room rebuild suggested: Web/Flutter)';
  return [
    `# Replica Recon · ${appName}`,
    ``,
    `## Identity`,
    `- App: ${appName}`,
    ...(packageName ? [`- Package: \`${packageName}\``] : []),
    `- Source: metadata-only (clean-room public knowledge, no APK bytes read)`,
    ``,
    `## Detected Stack`,
    `- ${stackGuess}`,
    ``,
    `## Core Screens`,
    `- Launch / home`,
    `- Main ${matched ? matched.features[0][0] : 'primary'} screen`,
    `- Result / detail view`,
    `- Settings (theme, sound, data)`,
    ``,
    `## Core Features`,
    ...features.map(([name, category, priority], idx) => `${idx + 1}. ${name} (${category} · ${priority})`),
    ``,
    `## Data & Persistence`,
    `- Local settings + best/last state (localStorage / shared_preferences)`,
    `- Optional cloud sync behind an auth screen`,
    ``,
    `## Clean-Room Notes`,
    `- Do NOT copy the original brand, assets or strings.`,
    `- Rebuild the same UX with an original dark/neon design system.`,
    `- Keep it ad-free, fast, offline-friendly.`,
    ``,
  ].join('\n');
}

export function generateFeaturesCsv(appName: string): string {
  const matched = DOMAIN_FEATURES.find((d) => d.test.test(appName));
  const features = matched ? matched.features : GENERIC_FEATURES;
  const rows = features.map(([feature, category, priority]) => {
    const clean = feature.replace(/,/g, ';');
    return `${clean},${category},${priority},planned,auto-baseline`;
  });
  return ['feature,category,priority,status,notes', ...rows, ''].join('\n');
}

/** Creates `replica/recon.md` + `replica/features.csv` for metadata-only requests. */
export function buildMetadataBaselineFiles(userPrompt: string): GeneratedFile[] {
  const { appName, packageName } = extractAppIdentity(userPrompt);
  const now = Date.now();
  return [
    {
      path: 'replica/recon.md',
      content: generateReconMarkdown(appName, packageName),
      updatedAt: now,
      agentName: 'Replica Recon Baseline',
    },
    {
      path: 'replica/features.csv',
      content: generateFeaturesCsv(`${appName} ${packageName || ''}`),
      updatedAt: now,
      agentName: 'Replica Recon Baseline',
    },
  ];
}
