import JSZip from 'jszip';
import type { AppBlueprint, TargetStack } from '../types/ai';

const SECRET_REDACTION_PATTERNS = [
  /\b(sk-[a-zA-Z0-9_-]{16,})\b/g,
  /\b(ghp_[a-zA-Z0-9]{20,})\b/g,
  /\b(gho_[a-zA-Z0-9]{20,})\b/g,
  /\b(AIza[0-9A-Za-z_-]{25,}|AQ\.[0-9A-Za-z._-]{20,})\b/g,
  /\b(gsk_[a-zA-Z0-9]{20,})\b/g,
  /\b(xai-[a-zA-Z0-9_-]{20,})\b/g,
];

function redactPotentialSecrets(text: string): string {
  let out = text;
  for (const re of SECRET_REDACTION_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  return out;
}

function extractReadableStringsFromBinary(bytes: Uint8Array): string[] {
  const strings = new Set<string>();
  // ASCII pass
  let asciiBuf = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      asciiBuf += String.fromCharCode(b);
    } else {
      if (asciiBuf.length >= 4) strings.add(asciiBuf);
      asciiBuf = '';
    }
  }
  if (asciiBuf.length >= 4) strings.add(asciiBuf);

  // UTF-16LE pass (Android AXML string pool)
  let u16Buf = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const lo = bytes[i];
    const hi = bytes[i + 1];
    if (hi === 0 && lo >= 32 && lo <= 126) {
      u16Buf += String.fromCharCode(lo);
    } else {
      if (u16Buf.length >= 4) strings.add(u16Buf);
      u16Buf = '';
    }
  }
  if (u16Buf.length >= 4) strings.add(u16Buf);

  return Array.from(strings);
}

function detectStack(paths: string[]): string {
  const joined = paths.join('\n').toLowerCase();
  if (
    joined.includes('flutter_assets') ||
    joined.includes('libflutter.so') ||
    joined.includes('libapp.so') ||
    paths.some((p) => p.endsWith('pubspec.yaml'))
  ) {
    return 'Flutter';
  }
  if (
    joined.includes('assets/public/') ||
    joined.includes('capacitor.config') ||
    joined.includes('com/getcapacitor')
  ) {
    return 'Capacitor + Web';
  }
  if (joined.includes('index.android.bundle') || joined.includes('libreactnativejni.so')) {
    return 'React Native';
  }
  if (joined.includes('assets/www/cordova.js') || joined.includes('cordova')) {
    return 'Cordova WebView';
  }
  if (paths.some((p) => p.endsWith('.tsx') || p.endsWith('.jsx') || p.endsWith('package.json'))) {
    return 'React / TypeScript Web';
  }
  if (paths.some((p) => p.endsWith('classes.dex') || p.endsWith('androidmanifest.xml'))) {
    return 'Native Android (Java/Kotlin)';
  }
  if (paths.some((p) => p.endsWith('.html'))) {
    return 'HTML5 Web App';
  }
  return 'Generic App Bundle';
}

function parseTextManifest(xmlText: string): {
  packageId?: string;
  permissions: string[];
  activities: string[];
} {
  const pkgMatch = xmlText.match(/package=["']([^"']+)["']/);
  const permissions: string[] = [];
  const activities: string[] = [];

  const permRe = /<uses-permission[^>]*android:name=["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = permRe.exec(xmlText)) !== null) {
    permissions.push(m[1]);
  }

  const actRe = /<activity[^>]*android:name=["']([^"']+)["']/g;
  while ((m = actRe.exec(xmlText)) !== null) {
    activities.push(m[1]);
  }

  return {
    packageId: pkgMatch?.[1],
    permissions: Array.from(new Set(permissions)),
    activities: Array.from(new Set(activities)),
  };
}

function parseBinaryManifestStrings(strings: string[]): {
  packageId?: string;
  permissions: string[];
  activities: string[];
} {
  const permissions = strings
    .filter((s) => s.startsWith('android.permission.'))
    .slice(0, 25);
  const packageId = strings.find(
    (s) =>
      /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){2,}$/.test(s) &&
      !s.startsWith('android.') &&
      !s.startsWith('androidx.') &&
      !s.startsWith('com.android.') &&
      !s.startsWith('http')
  );
  const activities = strings
    .filter((s) => /(MainActivity|Activity)$/.test(s) && s.length < 120)
    .slice(0, 12);

  return {
    packageId,
    permissions: Array.from(new Set(permissions)),
    activities: Array.from(new Set(activities)),
  };
}

function extractHexColors(text: string): string[] {
  const matches = text.match(/#[0-9a-fA-F]{6}\b/g) || [];
  const freq = new Map<string, number>();
  for (const hex of matches) {
    const norm = hex.toLowerCase();
    freq.set(norm, (freq.get(norm) || 0) + 1);
  }
  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([c]) => c);
}

export async function analyzeAppArchive(
  input: File | ArrayBuffer | Uint8Array,
  explicitFileName?: string
): Promise<AppBlueprint> {
  const fileName =
    explicitFileName || (input instanceof File ? input.name : 'uploaded-app.zip');
  const rawBuffer =
    input instanceof File
      ? await input.arrayBuffer()
      : input instanceof Uint8Array
        ? input
        : input;
  const sizeBytes =
    input instanceof File
      ? input.size
      : rawBuffer instanceof ArrayBuffer
        ? rawBuffer.byteLength
        : rawBuffer.byteLength;

  const lowerName = fileName.toLowerCase();

  // Direct single-source-file inspection (.html, .dart, .tsx, .ts, .json)
  if (!lowerName.endsWith('.apk') && !lowerName.endsWith('.zip') && !lowerName.endsWith('.aab')) {
    const text = redactPotentialSecrets(new TextDecoder().decode(rawBuffer));
    const paletteColors = extractHexColors(text);
    return {
      fileName,
      sizeBytes,
      entryCount: 1,
      detectedStack: lowerName.endsWith('.dart')
        ? 'Flutter'
        : lowerName.endsWith('.html')
          ? 'HTML5 Web App'
          : 'React / TypeScript',
      permissions: [],
      activities: [],
      screens: [fileName],
      assets: [],
      paletteColors,
      manifestSummary: `Single source file (${fileName}, ${sizeBytes} bytes)`,
      sourceHighlights: [{ path: fileName, excerpt: text.slice(0, 1800) }],
    };
  }

  const zip = await JSZip.loadAsync(rawBuffer);
  const paths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);
  const detectedStack = detectStack(paths);

  let packageId: string | undefined;
  let permissions: string[] = [];
  let activities: string[] = [];
  let manifestSummary = 'No AndroidManifest.xml found';

  const manifestEntry =
    zip.file('AndroidManifest.xml') ||
    zip.file('android/app/src/main/AndroidManifest.xml') ||
    paths.find((p) => p.endsWith('AndroidManifest.xml'))
      ? zip.file(
          paths.find((p) => p.endsWith('AndroidManifest.xml')) || 'AndroidManifest.xml'
        )
      : null;

  if (manifestEntry) {
    const manifestBytes = await manifestEntry.async('uint8array');
    const asText = new TextDecoder('utf-8', { fatal: false }).decode(manifestBytes);
    if (asText.includes('<manifest')) {
      const parsed = parseTextManifest(asText);
      packageId = parsed.packageId;
      permissions = parsed.permissions;
      activities = parsed.activities;
      manifestSummary = `XML Manifest (${permissions.length} permissions, ${activities.length} activities)`;
    } else {
      const strings = extractReadableStringsFromBinary(manifestBytes);
      const parsed = parseBinaryManifestStrings(strings);
      packageId = parsed.packageId;
      permissions = parsed.permissions;
      activities = parsed.activities;
      manifestSummary = `Compiled Binary AXML (${permissions.length} permissions, ${activities.length} activities)`;
    }
  }

  const assets = paths
    .filter((p) =>
      /\.(png|jpg|jpeg|webp|svg|ico|ttf|otf|woff2|mp3|wav)$/i.test(p)
    )
    .slice(0, 30);

  const screens = paths
    .filter(
      (p) =>
        /(res\/layout\/.*\.xml|lib\/(screens|pages)\/.*\.dart|src\/(pages|screens|components)\/.*\.(tsx|jsx)|assets\/(public|www)\/.*\.html)$/i.test(
          p
        ) ||
        p === 'assets/public/index.html' ||
        p === 'assets/www/index.html' ||
        p === 'lib/main.dart' ||
        p === 'src/App.tsx'
    )
    .slice(0, 25);

  const inspectablePaths = paths
    .filter((p) =>
      /(pubspec\.yaml|package\.json|capacitor\.config\.(json|ts)|colors\.xml|styles\.xml|index\.html|main\.dart|App\.tsx|\.css)$/i.test(
        p
      )
    )
    .slice(0, 8);

  const colorChunks: string[] = [];
  const sourceHighlights: Array<{ path: string; excerpt: string }> = [];

  for (const p of inspectablePaths) {
    const entry = zip.file(p);
    if (!entry) continue;
    try {
      const txt = redactPotentialSecrets(await entry.async('string'));
      colorChunks.push(txt.slice(0, 8000));
      sourceHighlights.push({ path: p, excerpt: txt.slice(0, 900) });
    } catch {
      // Skip binary entries cleanly
    }
  }

  const paletteColors = extractHexColors(colorChunks.join('\n'));

  return {
    fileName,
    sizeBytes,
    entryCount: paths.length,
    detectedStack,
    packageId,
    appName: packageId ? packageId.split('.').pop() : fileName.replace(/\.(apk|zip|aab)$/i, ''),
    permissions,
    activities,
    screens,
    assets,
    paletteColors,
    manifestSummary,
    sourceHighlights,
  };
}

export function formatBlueprintForAgents(
  bp: AppBlueprint,
  targetStack: TargetStack
): string {
  const stackName =
    targetStack === 'flutter'
      ? 'Flutter'
      : targetStack === 'html5'
        ? 'HTML5 Game'
        : 'Capacitor + React';

  return [
    `## Clean-Room App Blueprint (Source: ${bp.fileName})`,
    `- **Detected Source Stack:** ${bp.detectedStack}`,
    `- **Target Rebuild Stack:** ${stackName}`,
    `- **Archive Stats:** ${bp.entryCount} files (${(bp.sizeBytes / 1024).toFixed(1)} KB)`,
    bp.packageId ? `- **Original Package Ref:** ${bp.packageId}` : '',
    `- **Manifest Summary:** ${bp.manifestSummary}`,
    bp.permissions.length
      ? `- **Permissions:** ${bp.permissions.slice(0, 12).join(', ')}`
      : '',
    bp.activities.length ? `- **Activities:** ${bp.activities.join(', ')}` : '',
    bp.paletteColors.length
      ? `- **Detected Color Palette:** ${bp.paletteColors.join(', ')}`
      : '',
    bp.screens.length ? `- **Detected Screens/Layouts:** ${bp.screens.join(', ')}` : '',
    bp.assets.length ? `- **Sample Assets (${bp.assets.length}):** ${bp.assets.slice(0, 10).join(', ')}` : '',
    bp.sourceHighlights.length
      ? `\n### Structural Excerpts (Redacted)\n${bp.sourceHighlights
          .slice(0, 4)
          .map((h) => `#### ${h.path}\n\`\`\`\n${h.excerpt}\n\`\`\``)
          .join('\n\n')}`
      : '',
    `\nBuild a fresh, clean-room ${stackName} project implementing this UI structure, navigation, theme palette, and features with zero hardcoded secrets.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function createScreenshotClonePrompt(
  screenshotName: string,
  userNotes: string,
  targetStack: TargetStack
): string {
  const stackName =
    targetStack === 'flutter'
      ? 'Flutter (Material 3)'
      : targetStack === 'html5'
        ? 'HTML5 Mobile App'
        : 'Capacitor + React + TypeScript';
  return [
    `## Screenshot-to-UI Visual Clone (${screenshotName})`,
    `Inspect the attached UI screenshot carefully:`,
    `1. Extract exact background/surface/accent hex palette, card hierarchy, typography, and spacing.`,
    `2. Reconstruct all visible controls, header actions, bottom tabs, charts/cards, and lists.`,
    `3. Output complete, clean-room ${stackName} files matching the visual layout cleanly.`,
    userNotes.trim() ? `\nExtra user instructions: ${userNotes.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
