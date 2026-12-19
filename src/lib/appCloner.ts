import JSZip from 'jszip';
import type { AppBlueprint, TargetStack } from '../types/ai';

/** Anything bigger is inspected as a stream (central directory + selected entries only). */
export const MAX_IN_MEMORY_ARCHIVE_BYTES = 24 * 1024 * 1024;

/** Thrown instead of loading a 24MB+ APK fully into RAM. */
export class LargeArchiveError extends Error {
  fileName: string;
  sizeBytes: number;
  limitBytes: number;

  constructor(fileName: string, sizeBytes: number, limitBytes = MAX_IN_MEMORY_ARCHIVE_BYTES) {
    super(
      `${fileName} is ${(sizeBytes / (1024 * 1024)).toFixed(
        1
      )}MB (safe in-memory limit ${(limitBytes / (1024 * 1024)).toFixed(
        0
      )}MB). Choose a lightweight blueprint or a smaller split APK.`
    );
    this.name = 'LargeArchiveError';
    this.fileName = fileName;
    this.sizeBytes = sizeBytes;
    this.limitBytes = limitBytes;
  }
}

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
  const sizeBytes =
    input instanceof File ? input.size : input.byteLength;

  // Never pull a huge APK into RAM: callers offer the streaming / metadata route instead.
  if (sizeBytes > MAX_IN_MEMORY_ARCHIVE_BYTES) {
    throw new LargeArchiveError(fileName, sizeBytes);
  }

  const rawBuffer =
    input instanceof File
      ? await input.arrayBuffer()
      : input instanceof Uint8Array
        ? input
        : input;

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

async function readFileSlice(file: File, start: number, end: number): Promise<Uint8Array> {
  const safeEnd = Math.min(end, file.size);
  if (start >= safeEnd) return new Uint8Array(0);
  return new Uint8Array(await file.slice(start, safeEnd).arrayBuffer());
}

function findZipEocd(bytes: Uint8Array): number {
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

interface ZipEntryMeta {
  path: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

/**
 * Streaming APK / ZIP / AAB inspection: reads only the ZIP central directory and the few
 * entries it actually needs (manifest + small config files). A 100-200MB archive never
 * enters memory, so the app cannot crash on large installed-app APKs or uploads.
 */
export async function inspectArchiveMetadataStreaming(file: File): Promise<AppBlueprint> {
  const tailLen = Math.min(file.size, 66_000);
  const tail = await readFileSlice(file, file.size - tailLen, file.size);
  const eocdIdx = findZipEocd(tail);
  if (eocdIdx === -1) throw new Error(`${file.name} is not a valid ZIP/APK archive.`);

  const eocdView = new DataView(tail.buffer, tail.byteOffset + eocdIdx);
  let totalEntries = eocdView.getUint16(10, true);
  let cdSize = eocdView.getUint32(12, true);
  let cdOffset = eocdView.getUint32(16, true);

  // ZIP64 (large archives / >65535 entries)
  if (totalEntries === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    const locatorAbs = file.size - tailLen + eocdIdx - 20;
    if (locatorAbs >= 0) {
      const locator = await readFileSlice(file, locatorAbs, locatorAbs + 20);
      const lv = new DataView(locator.buffer, locator.byteOffset);
      if (lv.getUint32(0, true) === 0x07064b50) {
        const z64Offset = Number(lv.getBigUint64(8, true));
        const z64 = await readFileSlice(file, z64Offset, z64Offset + 56);
        const zv = new DataView(z64.buffer, z64.byteOffset);
        if (zv.getUint32(0, true) === 0x06064b50) {
          totalEntries = Number(zv.getBigUint64(32, true));
          cdSize = Number(zv.getBigUint64(40, true));
          cdOffset = Number(zv.getBigUint64(48, true));
        }
      }
    }
  }
  if (!cdOffset || !cdSize) throw new Error('Unable to read ZIP central directory.');

  const cd = await readFileSlice(file, cdOffset, cdOffset + cdSize);
  const cdv = new DataView(cd.buffer, cd.byteOffset);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries: ZipEntryMeta[] = [];
  let ptr = 0;
  while (ptr + 46 <= cd.length && entries.length < totalEntries) {
    if (cdv.getUint32(ptr, true) !== 0x02014b50) break;
    const method = cdv.getUint16(ptr + 10, true);
    let compressedSize = cdv.getUint32(ptr + 20, true);
    const nameLen = cdv.getUint16(ptr + 28, true);
    const extraLen = cdv.getUint16(ptr + 30, true);
    const commentLen = cdv.getUint16(ptr + 32, true);
    let localHeaderOffset = cdv.getUint32(ptr + 42, true);
    const path = decoder.decode(cd.subarray(ptr + 46, ptr + 46 + nameLen));

    if (compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      let ep = ptr + 46 + nameLen;
      const epEnd = ep + extraLen;
      while (ep + 4 <= epEnd) {
        const tag = cdv.getUint16(ep, true);
        const size = cdv.getUint16(ep + 2, true);
        if (tag === 0x0001) {
          let f = ep + 4;
          const fEnd = f + size;
          if (cdv.getUint32(ptr + 24, true) === 0xffffffff && f + 8 <= fEnd) f += 8;
          if (compressedSize === 0xffffffff && f + 8 <= fEnd) {
            compressedSize = Number(cdv.getBigUint64(f, true));
            f += 8;
          }
          if (localHeaderOffset === 0xffffffff && f + 8 <= fEnd) {
            localHeaderOffset = Number(cdv.getBigUint64(f, true));
          }
          break;
        }
        ep += 4 + size;
      }
    }
    entries.push({ path, method, compressedSize, localHeaderOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  const canInflate = typeof DecompressionStream !== 'undefined';
  const readEntry = async (
    entry: ZipEntryMeta,
    maxBytes = 2_000_000
  ): Promise<Uint8Array | null> => {
    const header = await readFileSlice(
      file,
      entry.localHeaderOffset,
      entry.localHeaderOffset + 30
    );
    if (header.length < 30) return null;
    const hv = new DataView(header.buffer, header.byteOffset);
    if (hv.getUint32(0, true) !== 0x04034b50) return null;
    const nameLen = hv.getUint16(26, true);
    const extraLen = hv.getUint16(28, true);
    const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
    const raw = await readFileSlice(
      file,
      dataStart,
      dataStart + Math.min(entry.compressedSize, maxBytes)
    );
    if (entry.method === 0) return raw;
    if (entry.method !== 8 || !canInflate) return null;
    try {
      const stream = new Blob([
        raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
      ])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      const out = await new Response(stream).arrayBuffer();
      return new Uint8Array(out).slice(0, maxBytes);
    } catch {
      return null;
    }
  };

  const paths = entries.map((e) => e.path).filter((p) => !p.endsWith('/'));
  const detectedStack = detectStack(paths);
  const splitApks = paths.filter((p) => /\.apk$/i.test(p));

  let packageId: string | undefined;
  let permissions: string[] = [];
  let activities: string[] = [];
  let manifestSummary = 'No AndroidManifest.xml found in archive';
  const sourceHighlights: Array<{ path: string; excerpt: string }> = [];

  const manifestEntry = entries.find((e) => e.path.endsWith('AndroidManifest.xml'));
  if (manifestEntry) {
    const manifestBytes = await readEntry(manifestEntry, 1_500_000);
    if (manifestBytes) {
      const asText = new TextDecoder('utf-8', { fatal: false }).decode(manifestBytes);
      if (asText.includes('<manifest')) {
        const parsed = parseTextManifest(asText);
        packageId = parsed.packageId;
        permissions = parsed.permissions;
        activities = parsed.activities;
        manifestSummary = `Streaming XML Manifest (${permissions.length} permissions, ${activities.length} activities)`;
        sourceHighlights.push({
          path: manifestEntry.path,
          excerpt: redactPotentialSecrets(asText).slice(0, 700),
        });
      } else {
        const strings = extractReadableStringsFromBinary(manifestBytes);
        const parsed = parseBinaryManifestStrings(strings);
        packageId = parsed.packageId;
        permissions = parsed.permissions;
        activities = parsed.activities;
        manifestSummary = `Streaming Binary AXML (${permissions.length} permissions, ${activities.length} activities)`;
        sourceHighlights.push({
          path: manifestEntry.path,
          excerpt: redactPotentialSecrets(strings.slice(0, 40).join(' · ')).slice(0, 900),
        });
      }
    }
  }

  const inspectablePaths = entries
    .filter((e) =>
      /(pubspec\.yaml|package\.json|capacitor\.config\.(json|ts)|index\.html|main\.dart|App\.tsx|\.css)$/i.test(
        e.path
      )
    )
    .slice(0, 4);
  const colorChunks: string[] = [];
  for (const entry of inspectablePaths) {
    const bytes = await readEntry(entry, 120_000);
    if (!bytes) continue;
    const txt = redactPotentialSecrets(new TextDecoder().decode(bytes));
    colorChunks.push(txt.slice(0, 4000));
    sourceHighlights.push({ path: entry.path, excerpt: txt.slice(0, 700) });
  }

  const assets = paths
    .filter((p) => /\.(png|jpg|jpeg|webp|svg|ico|ttf|otf|woff2|mp3|wav)$/i.test(p))
    .slice(0, 30);
  const screens = paths
    .filter(
      (p) =>
        /(res\/layout\/.*\.xml|lib\/(screens|pages)\/.*\.dart|src\/(pages|screens)\/.*\.(tsx|jsx)|assets\/(public|www)\/.*\.html)$/i.test(
          p
        ) ||
        p === 'lib/main.dart' ||
        p === 'src/App.tsx' ||
        p === 'assets/public/index.html' ||
        p === 'assets/www/index.html'
    )
    .slice(0, 25);

  return {
    fileName: file.name,
    sizeBytes: file.size,
    entryCount: paths.length,
    detectedStack,
    packageId,
    appName: packageId
      ? packageId.split('.').pop()
      : file.name.replace(/\.(apk|zip|aab|apks|xapk)$/i, ''),
    permissions,
    activities,
    screens,
    assets,
    paletteColors: extractHexColors(colorChunks.join('\n')),
    manifestSummary: `${manifestSummary} · streaming metadata-only (${entries.length} entries${
      splitApks.length ? `, ${splitApks.length} split APK(s)` : ''
    })`,
    sourceHighlights,
    splits: splitApks.slice(0, 40),
    metadataOnly: true,
  };
}

/** Builds a blueprint from PackageManager metadata without reading a single APK byte. */
export function buildLightweightBlueprintFromInstalledMetadata(meta: {
  packageName: string;
  appName: string;
  versionName?: string;
  versionCode?: number;
  sizeBytes: number;
  totalSizeBytes?: number;
  permissions: string[];
  activities: string[];
  splits: Array<{ name: string; sizeBytes: number }>;
  iconBase64?: string;
}): AppBlueprint {
  const splitLabels = meta.splits.map(
    (split) => `${split.name} (${(split.sizeBytes / (1024 * 1024)).toFixed(1)}MB)`
  );
  return {
    fileName: `${meta.packageName}.apk`,
    sizeBytes: meta.totalSizeBytes || meta.sizeBytes,
    entryCount: 0,
    detectedStack: 'Installed Android App (metadata-only)',
    packageId: meta.packageName,
    appName: meta.appName,
    permissions: meta.permissions,
    activities: meta.activities,
    screens: [],
    assets: meta.iconBase64 ? ['launcher-icon (metadata)'] : [],
    paletteColors: [],
    manifestSummary: `PackageManager metadata · v${meta.versionName || '?'} (${
      meta.versionCode || '?'
    }) · ${meta.permissions.length} permissions · ${meta.activities.length} activities · ${
      meta.splits.length
    } split(s)`,
    sourceHighlights: [],
    splits: splitLabels,
    metadataOnly: true,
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
