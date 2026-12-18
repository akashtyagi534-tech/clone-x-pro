import JSZip from 'jszip';
import type { GeneratedFile, SecretEnvVar, TargetStack, WorkspaceProject } from '../types/ai';

export interface DiffLine {
  type: 'same' | 'add' | 'remove';
  text: string;
}

export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.split('\n');
  const b = afterText.split('\n');
  const m = a.length;
  const n = b.length;

  // Fallback gracefully on very large files to avoid excessive memory allocation
  if (m * n > 250_000) {
    return [
      ...a.map((text) => ({ type: 'remove' as const, text })),
      ...b.map((text) => ({ type: 'add' as const, text })),
    ];
  }

  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'remove', text: a[i] });
      i++;
    } else {
      out.push({ type: 'add', text: b[j] });
      j++;
    }
  }
  while (i < m) out.push({ type: 'remove', text: a[i++] });
  while (j < n) out.push({ type: 'add', text: b[j++] });
  return out;
}

export async function exportFilesAsZipBlob(files: Record<string, GeneratedFile>): Promise<Blob> {
  const zip = new JSZip();
  for (const file of Object.values(files)) {
    const clean = file.path.replace(/^\/+/, '');
    if (!clean || clean.includes('..')) continue;
    zip.file(clean, file.content);
  }
  return zip.generateAsync({ type: 'blob' });
}

export interface DependencyHealthIssue {
  file: string;
  severity: 'error' | 'warn';
  message: string;
}

export function validateProjectDependencies(
  files: Record<string, GeneratedFile>
): { ok: boolean; issues: DependencyHealthIssue[] } {
  const issues: DependencyHealthIssue[] = [];

  const pkgFile = files['package.json'];
  if (pkgFile) {
    try {
      const parsed = JSON.parse(pkgFile.content) as {
        name?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      if (!parsed.name) {
        issues.push({ file: 'package.json', severity: 'warn', message: 'Missing "name" field.' });
      }
      const deps = { ...(parsed.dependencies || {}), ...(parsed.devDependencies || {}) };
      if (deps.react && deps['react-dom'] && deps.react !== deps['react-dom']) {
        issues.push({
          file: 'package.json',
          severity: 'warn',
          message: `react (${deps.react}) and react-dom (${deps['react-dom']}) major versions should match.`,
        });
      }
      if (!parsed.scripts?.build && !Object.keys(deps).some((d) => d.includes('vite'))) {
        issues.push({
          file: 'package.json',
          severity: 'warn',
          message: 'No "build" script defined in package.json.',
        });
      }
    } catch (err) {
      issues.push({
        file: 'package.json',
        severity: 'error',
        message: `Invalid JSON syntax: ${(err as Error).message}`,
      });
    }
  }

  const pubspec = files['pubspec.yaml'];
  if (pubspec) {
    if (pubspec.content.includes('\t')) {
      issues.push({
        file: 'pubspec.yaml',
        severity: 'error',
        message: 'YAML cannot contain literal tab characters (use 2 spaces instead).',
      });
    }
    if (!/^name:\s*[a-z0-9_]+/m.test(pubspec.content)) {
      issues.push({
        file: 'pubspec.yaml',
        severity: 'error',
        message: 'Missing valid snake_case "name:" key in pubspec.yaml.',
      });
    }
    if (!pubspec.content.includes('sdk: flutter')) {
      issues.push({
        file: 'pubspec.yaml',
        severity: 'warn',
        message: 'Flutter SDK dependency ("sdk: flutter") was not detected.',
      });
    }
  }

  if (Object.keys(files).length === 0) {
    issues.push({
      file: 'workspace',
      severity: 'warn',
      message: 'No generated files yet — run 11-Agent Build first.',
    });
  }

  return {
    ok: issues.every((i) => i.severity !== 'error'),
    issues,
  };
}

export interface ApkOptimizationReport {
  totalSourceKB: number;
  estimatedUniversalApkMB: number;
  estimatedSplitApkMB: number;
  proguardEnabled: boolean;
  abiSplitsEnabled: boolean;
  heavyFiles: Array<{ path: string; sizeKB: number }>;
  recommendations: string[];
}

export function analyzeApkOptimization(
  files: Record<string, GeneratedFile>,
  preferProguard: boolean
): ApkOptimizationReport {
  const list = Object.values(files);
  const totalBytes = list.reduce((sum, f) => sum + f.content.length, 0);
  const totalSourceKB = Math.round(totalBytes / 1024);

  const gradleContent = files['android/app/build.gradle']?.content || '';
  const proguardEnabled =
    preferProguard || /minifyEnabled\s+true/.test(gradleContent);
  const abiSplitsEnabled =
    preferProguard || /splits\s*\{[\s\S]*abi\s*\{[\s\S]*enable\s+true/.test(gradleContent);

  const heavyFiles = list
    .filter((f) => f.content.length > 60_000)
    .map((f) => ({ path: f.path, sizeKB: Math.round(f.content.length / 1024) }));

  const isFlutter = Boolean(files['pubspec.yaml']);
  const baseOverheadMB = isFlutter ? 18.5 : 3.2;
  const estimatedUniversalApkMB = Number(
    (baseOverheadMB + totalBytes / (1024 * 1024 * 2)).toFixed(1)
  );
  const estimatedSplitApkMB = Number(
    (estimatedUniversalApkMB * (proguardEnabled ? 0.54 : 0.72)).toFixed(1)
  );

  const recommendations: string[] = [];
  if (!proguardEnabled) {
    recommendations.push('Enable ProGuard/R8 shrinking (`minifyEnabled true`) to trim unused bytecode.');
  }
  if (!abiSplitsEnabled) {
    recommendations.push('Enable ABI splits (`arm64-v8a`, `armeabi-v7a`) or `--split-per-abi` to cut binary size ~40%.');
  }
  if (heavyFiles.length > 0) {
    recommendations.push(`Compress or externalize ${heavyFiles.length} large inline files (>60 KB).`);
  }
  if (recommendations.length === 0) {
    recommendations.push('R8 shrinking and ABI split hints look well-optimized.');
  }

  return {
    totalSourceKB,
    estimatedUniversalApkMB,
    estimatedSplitApkMB,
    proguardEnabled,
    abiSplitsEnabled,
    heavyFiles,
    recommendations,
  };
}

export function generateProguardGradleSnippet(files: Record<string, GeneratedFile>): GeneratedFile[] {
  const existing = files['android/app/build.gradle'];
  const content = existing
    ? existing.content.replace(/minifyEnabled\s+false/g, 'minifyEnabled true')
    : [
        'android {',
        '    buildTypes {',
        '        release {',
        '            minifyEnabled true',
        '            shrinkResources true',
        '            proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"',
        '        }',
        '    }',
        '    splits {',
        '        abi {',
        '            enable true',
        '            reset()',
        '            include "armeabi-v7a", "arm64-v8a", "x86_64"',
        '            universalApk true',
        '        }',
        '    }',
        '}',
      ].join('\n');

  return [
    {
      path: 'android/app/build.gradle',
      content,
      updatedAt: Date.now(),
      agentName: 'APK Advisor',
    },
  ];
}

export function generateBrandAssets(params: {
  appName: string;
  bgColor: string;
  accentColor: string;
  monogram?: string;
}): GeneratedFile[] {
  const now = Date.now();
  const mono = (params.monogram || params.appName.slice(0, 2) || 'CX').toUpperCase();
  const safeName = params.appName.replace(/[<>]/g, '');

  const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${params.bgColor}" />
      <stop offset="100%" stop-color="${params.accentColor}" stop-opacity="0.35" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)" />
  <rect x="20" y="20" width="472" height="472" rx="96" fill="none" stroke="${params.accentColor}" stroke-width="10" stroke-opacity="0.55" />
  <text x="256" y="294" text-anchor="middle" font-family="system-ui, sans-serif" font-size="184" font-weight="800" fill="#ffffff">${mono}</text>
</svg>`;

  const splashHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:${params.bgColor};color:#f8fafc;font-family:system-ui,sans-serif">
  <div style="width:96px;height:96px;border-radius:24px;background:${params.accentColor};display:flex;align-items:center;justify-content:center;font-size:38px;font-weight:800;box-shadow:0 16px 40px rgba(0,0,0,0.4)">${mono}</div>
  <h2 style="margin:18px 0 6px;font-size:22px">${safeName}</h2>
  <p style="margin:0;font-size:13px;opacity:0.75">Powered by Clone X Pro</p>
</body>
</html>`;

  const vectorDrawable = `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path android:fillColor="${params.bgColor}" android:pathData="M0,0h108v108h-108z"/>
    <path android:fillColor="${params.accentColor}" android:pathData="M30,36 L54,54 L30,72 M78,36 L54,54 L78,72"/>
</vector>`;

  return [
    { path: 'assets/icon.svg', content: iconSvg, updatedAt: now, agentName: 'Asset Studio' },
    { path: 'assets/splash.html', content: splashHtml, updatedAt: now, agentName: 'Asset Studio' },
    {
      path: 'android/app/src/main/res/drawable/ic_launcher_vector.xml',
      content: vectorDrawable,
      updatedAt: now,
      agentName: 'Asset Studio',
    },
  ];
}

export function generateEnvExampleFile(vars: SecretEnvVar[]): GeneratedFile {
  const keys =
    vars.length > 0
      ? vars.map((v) => `${v.key.trim().toUpperCase()}=your_${v.key.trim().toLowerCase()}_here`)
      : [
          'API_BASE_URL=https://api.example.com',
          'FIREBASE_API_KEY=your_firebase_key',
          'ADMOB_APP_ID=ca-app-pub-3940256099942544~3347511713',
        ];
  return {
    path: '.env.example',
    content: `# Clone X Pro Secret Vault Template (never commit real secrets)\n${keys.join('\n')}\n`,
    updatedAt: Date.now(),
    agentName: 'Secret Vault',
  };
}

export function scaffoldEcosystemAddons(params: {
  stack: TargetStack;
  appName: string;
  injectFirebase: boolean;
  injectAdMob: boolean;
  injectI18n: boolean;
  injectCrashLogger: boolean;
}): GeneratedFile[] {
  const { stack, appName, injectFirebase, injectAdMob, injectI18n, injectCrashLogger } = params;
  const now = Date.now();
  const out: GeneratedFile[] = [];
  const isFlutter = stack === 'flutter';

  if (injectFirebase) {
    out.push({
      path: isFlutter ? 'lib/services/firebase_service.dart' : 'src/services/firebaseService.ts',
      content: isFlutter
        ? `// Google Sign-In, Firestore CRUD & FCM Hooks (configure via .env / google-services.json)\nclass FirebaseAppService {\n  static Future<Map<String, dynamic>> signInWithGoogle() async {\n    return {'provider': 'google.com', 'status': 'ready_for_sdk_wiring'};\n  }\n  static Future<void> saveDocument(String collection, String docId, Map<String, dynamic> data) async {}\n  static Future<String?> registerFcmToken() async => null;\n}\n`
        : `// Google Sign-In, Firestore CRUD & FCM Push Hooks (configure keys in Secret Vault)\nexport const firebaseConfig = {\n  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',\n  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',\n};\nexport async function signInWithGoogle() {\n  return { provider: 'google.com', configured: Boolean(firebaseConfig.apiKey) };\n}\nexport async function saveFirestoreDoc(collection: string, id: string, data: Record<string, unknown>) {\n  return { collection, id, data };\n}\nexport function registerFcmPushHandler() {\n  return { fcmReady: true };\n}\n`,
      updatedAt: now,
      agentName: 'Firebase Injector',
    });
  }

  if (injectAdMob) {
    out.push({
      path: isFlutter ? 'lib/services/admob_helper.dart' : 'src/services/admobHelper.ts',
      content: isFlutter
        ? `class AdMobConfig {\n  // Google Sample Test IDs — replace with live AdMob IDs before Play Store submission\n  static const String androidAppId = 'ca-app-pub-3940256099942544~3347511713';\n  static const String bannerUnitId = 'ca-app-pub-3940256099942544/6300978111';\n  static const String interstitialUnitId = 'ca-app-pub-3940256099942544/1033173712';\n}\n`
        : `export const ADMOB_TEST_IDS = {\n  appId: 'ca-app-pub-3940256099942544~3347511713',\n  bannerUnitId: 'ca-app-pub-3940256099942544/6300978111',\n  interstitialUnitId: 'ca-app-pub-3940256099942544/1033173712',\n};\n`,
      updatedAt: now,
      agentName: 'AdMob Injector',
    });
    out.push({
      path: 'docs/PRIVACY_POLICY.md',
      content: `# Privacy Policy for ${appName}\n\nEffective Date: 2026-12-17\n\n${appName} stores user preferences locally on-device. Any optional cloud sign-in or AdMob ad units use standard HTTPS transport and respect user consent choices.\n`,
      updatedAt: now,
      agentName: 'Release Compliance',
    });
  }

  if (injectI18n) {
    out.push({
      path: isFlutter ? 'lib/l10n/app_strings.dart' : 'src/lib/i18n.ts',
      content: isFlutter
        ? `class AppLocales {\n  static const Map<String, Map<String, String>> strings = {\n    'en': {'welcome': 'Welcome', 'start': 'Get Started', 'settings': 'Settings'},\n    'hi': {'welcome': 'स्वागत है', 'start': 'शुरू करें', 'settings': 'सेटिंग्स'},\n    'hinglish': {'welcome': 'Swagat Hai', 'start': 'Shuru Karein', 'settings': 'Settings'},\n  };\n  static String t(String lang, String key) => strings[lang]?[key] ?? strings['en']![key] ?? key;\n}\n`
        : `export type AppLang = 'en' | 'hi' | 'hinglish';\nexport const I18N_DICTIONARY: Record<AppLang, Record<string, string>> = {\n  en: { welcome: 'Welcome', start: 'Get Started', settings: 'Settings' },\n  hi: { welcome: 'स्वागत है', start: 'शुरू करें', settings: 'सेटिंग्स' },\n  hinglish: { welcome: 'Swagat Hai', start: 'Shuru Karein', settings: 'Settings' },\n};\nexport const t = (lang: AppLang, key: string) => I18N_DICTIONARY[lang]?.[key] || key;\n`,
      updatedAt: now,
      agentName: 'i18n Injector',
    });
  }

  if (injectCrashLogger) {
    out.push({
      path: isFlutter ? 'lib/services/crash_logger.dart' : 'src/lib/crashLogger.ts',
      content: isFlutter
        ? `// Lightweight client crash reporter hook targeting GitHub Issues / Railway webhook\nclass CrashLogger {\n  static Future<void> report(Object error, StackTrace stack, {String webhookUrl = ''}) async {\n    if (webhookUrl.isEmpty) return;\n  }\n}\n`
        : `export function installCrashLogger(webhookUrl = '') {\n  if (typeof window === 'undefined') return;\n  window.addEventListener('error', (ev) => {\n    if (!webhookUrl) return;\n    fetch(webhookUrl, {\n      method: 'POST',\n      headers: { 'Content-Type': 'application/json' },\n      body: JSON.stringify({ message: ev.message, file: ev.filename, line: ev.lineno }),\n    }).catch(() => {});\n  });\n}\n`,
      updatedAt: now,
      agentName: 'Crash Logger',
    });
  }

  return out;
}

export type SeedPresetType = 'ecommerce' | 'dashboard' | 'chat' | 'directory';

export function generateMockSeedFiles(preset: SeedPresetType): GeneratedFile[] {
  const datasets: Record<SeedPresetType, unknown> = {
    ecommerce: {
      currency: 'INR',
      products: [
        { id: 'p1', name: 'Pulse ANC Earbuds', price: 2499, rating: 4.8, inStock: true },
        { id: 'p2', name: 'Aero Carbon Backpack', price: 1899, rating: 4.6, inStock: true },
        { id: 'p3', name: 'Nano MagSafe Stand', price: 999, rating: 4.9, inStock: false },
      ],
    },
    dashboard: {
      kpis: [
        { label: 'Active Users', value: '14,820', delta: '+18.4%' },
        { label: 'Monthly Revenue', value: '$12,450', delta: '+24.1%' },
        { label: 'Crash-Free Sessions', value: '99.8%', delta: '+0.3%' },
      ],
      series: [42, 58, 63, 74, 89, 104, 128],
    },
    chat: {
      rooms: [
        { id: 'r1', title: 'Core Devs', unread: 2, lastMessage: 'Build v6.7.0 APK is green!' },
        { id: 'r2', title: 'Design Feedback', unread: 0, lastMessage: 'Updated bottom tabs palette.' },
      ],
    },
    directory: {
      entries: [
        { id: 'd1', name: 'Dr. Kavya Sharma', role: 'Cardiologist', city: 'Jaipur', verified: true },
        { id: 'd2', name: 'Rohan Mehta', role: 'Flutter Lead', city: 'Bengaluru', verified: true },
      ],
    },
  };

  return [
    {
      path: 'assets/seed_data.json',
      content: JSON.stringify(datasets[preset], null, 2),
      updatedAt: Date.now(),
      agentName: 'Mock Data Generator',
    },
  ];
}

export function buildSandboxedPreviewHtml(
  files: Record<string, GeneratedFile>,
  appName = 'Clone X Pro App',
  options?: { enableBrowserAudit?: boolean; enableNetworkInterceptor?: boolean }
): string {
  const htmlFile =
    files['www/index.html'] ||
    files['public/index.html'] ||
    files['index.html'];

  const consoleBridge = `<script>
    (function(){
      var send = function(level, text){
        try { window.parent.postMessage({ type: 'cx-preview-log', level: level, text: String(text || '') }, '*'); } catch(e){}
      };
      var origErr = console.error;
      console.error = function(){
        send('error', Array.prototype.slice.call(arguments).join(' '));
        return origErr.apply(console, arguments);
      };
      window.addEventListener('error', function(ev){ send('error', ev.message + ' (line ' + (ev.lineno||0) + ')'); });
      window.addEventListener('unhandledrejection', function(ev){ send('error', ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason)); });
      ${
        options?.enableNetworkInterceptor
          ? `if (window.fetch) {
        var origFetch = window.fetch;
        window.fetch = function(input, init) {
          var t0 = Date.now();
          var reqUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
          var reqMethod = (init && init.method) || 'GET';
          return origFetch.apply(this, arguments).then(function(res) {
            try {
              res.clone().text().then(function(txt) {
                window.parent.postMessage({
                  type: 'cx-preview-net',
                  method: reqMethod,
                  url: reqUrl,
                  status: res.status,
                  latencyMs: Date.now() - t0,
                  responsePreview: String(txt || '').slice(0, 600)
                }, '*');
              }).catch(function(){});
            } catch(e){}
            return res;
          });
        };
      }`
          : ''
      }
      ${
        options?.enableBrowserAudit
          ? `window.addEventListener('DOMContentLoaded', function() {
        try {
          var nodes = document.querySelectorAll('*').length;
          var btns = document.querySelectorAll('button,a').length;
          var imgs = document.querySelectorAll('img');
          var brokenImgs = 0;
          imgs.forEach(function(img){ if (!img.complete || img.naturalWidth === 0) brokenImgs++; });
          var overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
          send('info', '[Browser Audit] nodes=' + nodes + ' interactive=' + btns + ' overflow=' + overflow + ' brokenImgs=' + brokenImgs);
        } catch(e){}
      });`
          : ''
      }
      send('info', 'Preview runtime ready');
    })();
  </script>`;

  if (htmlFile) {
    let raw = htmlFile.content;
    const cssFile = files['src/index.css'] || files['src/theme/tokens.css'] || files['www/style.css'];
    const jsFile = files['www/app.js'] || files['app.js'];
    if (cssFile && !raw.includes(cssFile.content.slice(0, 24))) {
      raw = raw.replace('</head>', `<style>${cssFile.content}</style></head>`);
    }
    if (jsFile && !raw.includes(jsFile.content.slice(0, 24))) {
      raw = raw.replace('</body>', `<script>${jsFile.content}</script></body>`);
    }
    return raw.includes('<head>')
      ? raw.replace('<head>', `<head>${consoleBridge}`)
      : `${consoleBridge}${raw}`;
  }

  // Synthesize rich interactive preview for Flutter (`lib/main.dart`) or React (`src/App.tsx`) code
  const mainDart = files['lib/main.dart']?.content || '';
  const appTsx = files['src/App.tsx']?.content || '';

  // Never fake a demo app: if nothing real has been generated yet, show an honest
  // "incomplete" panel with a Resume / Retry button wired to the chat.
  if (!mainDart && !appTsx) {
    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  ${consoleBridge}
  <style>
    body { margin:0; background:#0b0d12; color:#f8fafc; font-family:system-ui,sans-serif; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:18px; box-sizing:border-box; }
    .panel { max-width:340px; text-align:center; padding:20px 16px; border-radius:14px; background:#12161f; border:1px solid #1e2433; }
    .emoji { font-size:28px; margin-bottom:8px; }
    h2 { font-size:15px; margin:0 0 6px; }
    p { font-size:12px; color:#94a3b8; line-height:1.5; margin:0 0 14px; }
    button { width:100%; padding:10px 12px; border-radius:10px; border:1px solid rgba(56,189,248,0.45); background:rgba(56,189,248,0.12); color:#7dd3fc; font-weight:700; font-size:12.5px; }
  </style>
</head>
<body>
  <div class="panel">
    <div class="emoji">🛠️</div>
    <h2>Preview abhi ready nahi hai</h2>
    <p>Abhi tak koi generated app file (index.html / main.dart / App.tsx) nahi mili. Generation adhura ho sakta hai.</p>
    <button id="cx-resume">Resume / Retry Build</button>
  </div>
  <script>
    document.getElementById('cx-resume').addEventListener('click', function () {
      try { window.parent.postMessage({ type: 'cx-preview-retry' }, '*'); } catch (e) {}
    });
  </script>
</body>
</html>`;
  }

  const sourceCode = mainDart || appTsx;
  const seedFile = files['assets/seed_data.json']?.content || '';
  const stackLabel = mainDart ? 'Flutter Material 3 UI' : appTsx ? 'React + Capacitor UI' : 'Workspace Starter';

  const hexMatches = sourceCode.match(/#[0-9a-fA-F]{6}/g) || [];
  const accent = hexMatches[0] || '#38bdf8';
  const stringLiterals = (sourceCode.match(/['"]([^'"\n]{3,38})['"]/g) || [])
    .map((s) => s.slice(1, -1))
    .filter((s) => !s.includes('/') && !s.startsWith('#') && !s.includes('import'))
    .slice(0, 6);

  const cardsHtml =
    stringLiterals.length > 0
      ? stringLiterals
          .map(
            (txt, i) =>
              `<div class="card"><div class="dot" style="background:${i % 2 === 0 ? accent : '#10b981'}"></div><div><div class="ct">${txt.replace(/</g, '&lt;')}</div><div class="cs">Component #${i + 1} · ${stackLabel}</div></div></div>`
          )
          .join('')
      : `<div class="card"><div class="dot"></div><div><div class="ct">${appName}</div><div class="cs">Generate files or write HTML/Flutter code to preview UI interactively</div></div></div>`;

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  ${consoleBridge}
  <style>
    body { margin: 0; background: #0b0d12; color: #f8fafc; font-family: system-ui, sans-serif; padding: 14px; }
    .topbar { display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-radius:12px; background:#12161f; border:1px solid #1e2433; margin-bottom:12px; }
    .pill { font-size:11px; padding:3px 9px; border-radius:999px; background:${accent}22; color:${accent}; border:1px solid ${accent}55; font-weight:600; }
    .card { display:flex; align-items:center; gap:10px; padding:11px 12px; border-radius:12px; background:#12161f; border:1px solid #1e2433; margin-bottom:8px; }
    .dot { width:10px; height:10px; border-radius:50%; background:${accent}; flex-shrink:0; }
    .ct { font-size:13.5px; font-weight:600; }
    .cs { font-size:11px; color:#94a3b8; margin-top:2px; }
    pre { background:#080a0f; border:1px solid #1e2433; border-radius:10px; padding:10px; font-size:11px; color:#94a3b8; overflow:auto; max-height:140px; }
  </style>
</head>
<body>
  <div class="topbar">
    <strong>${appName.replace(/</g, '&lt;')}</strong>
    <span class="pill">${stackLabel}</span>
  </div>
  ${cardsHtml}
  ${seedFile ? `<pre>${seedFile.slice(0, 600).replace(/</g, '&lt;')}</pre>` : ''}
</body>
</html>`;
}

export interface GrowthLaunchKit {
  reelsScriptHiEn: string;
  youtubeTitle: string;
  youtubeDescription: string;
  youtubeTags: string[];
  thumbnailConcept: string;
  instagramCaption: string;
  hashtags: string[];
  playStoreTitle: string;
  playStoreShortDesc: string;
  playStoreFullDesc: string;
  dataSafetyChecklist: string[];
  whatsappShareUrl: string;
}

export function generateGrowthLaunchKit(params: {
  appName: string;
  stackLabel: string;
  apkUrl?: string;
  liveUrl?: string;
}): GrowthLaunchKit {
  const cleanName = (params.appName.trim() || 'Clone X App').slice(0, 28);
  const link = params.apkUrl || params.liveUrl || 'https://github.com/akashtyagi534-tech/clone-x-pro/releases';

  const reelsScriptHiEn = [
    `[0-5s Hook]: "Kya aapne kabhi socha hai ${cleanName} jaisa Pro app apne phone se build karna?"`,
    `[5-15s Demo]: "Dekho ${cleanName} (${params.stackLabel}) — blazing fast dark UI, zero lag, aur instant offline support!"`,
    `[15-24s Proof]: "Built end-to-end autonomously inside Clone X Pro IDE with signed release APK!"`,
    `[24-30s CTA]: "Comment 'APP' or link in bio se free APK download karo abhi! 🚀"`,
  ].join('\n');

  const youtubeTitle = `${cleanName} — Fast Dark Pro Android App (${params.stackLabel}) | Free APK Download 2026`;
  const youtubeDescription = [
    `Meet ${cleanName} — built with ${params.stackLabel} for speed, clean dark-mode ergonomics, and smooth mobile workflows.`,
    ``,
    `Download Link: ${link}`,
    ``,
    `Features:`,
    `- Modern dark obsidian UI`,
    `- Fast offline-first storage & responsive gestures`,
    `- Privacy-friendly architecture`,
  ].join('\n');

  const youtubeTags = [
    cleanName.toLowerCase(),
    'android app',
    params.stackLabel.toLowerCase(),
    'clone x pro',
    'ai app builder',
    'mobile dev 2026',
    'free android apk',
    'indie developer india',
  ];

  const thumbnailConcept = `Split bold glowing phone frame on #0b0d12 background, neon arrow pointing to "${cleanName}", crisp yellow badge "FREE APK", high-contrast 3-word text: "PHONE SE BANAYA!"`;
  const hashtags = [
    '#CloneXPro',
    '#AndroidDev',
    '#FlutterDev',
    '#AIAppBuilder',
    '#TechIndia',
    '#AppLaunch',
    '#ReelsIndia',
    '#IndieDev',
  ];
  const instagramCaption = `Just launched ${cleanName} straight from Android! ⚡\n\nClean UI, ultra-fast workflows & direct APK ready to test.\nLink: ${link}\n\n${hashtags.join(' ')}`;

  const playStoreTitle = `${cleanName}`.slice(0, 30);
  const playStoreShortDesc = `${cleanName}: Fast, clean, dark-mode mobile assistant built with ${params.stackLabel}.`.slice(
    0,
    80
  );
  const playStoreFullDesc = `${cleanName} brings a fast, distraction-free dark interface crafted with ${params.stackLabel}.\n\nKey Highlights:\n• Instant startup and responsive mobile controls\n• Offline local storage for chats, preferences, and user data\n• Privacy-first permissions with encrypted HTTPS connections`;

  const dataSafetyChecklist = [
    'All API keys & secrets stored encrypted locally (no hardcoded tokens)',
    'Uses HTTPS / TLS for all cloud requests',
    'Explicit user privacy policy screen included (docs/PRIVACY_POLICY.md)',
    'Minimal Android permissions audited cleanly',
  ];

  const shareText = `Check out ${cleanName}! Download or preview here: ${link}`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  return {
    reelsScriptHiEn,
    youtubeTitle,
    youtubeDescription,
    youtubeTags,
    thumbnailConcept,
    instagramCaption,
    hashtags,
    playStoreTitle,
    playStoreShortDesc,
    playStoreFullDesc,
    dataSafetyChecklist,
    whatsappShareUrl,
  };
}

export async function exportFullWorkspaceBackupZipBlob(
  backupJsonText: string,
  workspaces: WorkspaceProject[]
): Promise<Blob> {
  const zip = new JSZip();
  zip.file('clone-x-pro-backup.json', backupJsonText);
  for (const ws of workspaces) {
    const safeWsDir = (ws.name || ws.id).replace(/[^a-z0-9-_]+/gi, '_').slice(0, 32) || ws.id;
    for (const file of Object.values(ws.liveFiles || {})) {
      const cleanPath = file.path.replace(/^\/+/, '');
      if (cleanPath && !cleanPath.includes('..')) {
        zip.file(`workspaces/${safeWsDir}/${cleanPath}`, file.content);
      }
    }
  }
  return zip.generateAsync({ type: 'blob' });
}

export async function extractBackupJsonFromFile(file: File | Blob): Promise<string> {
  const name = 'name' in file ? String(file.name).toLowerCase() : '';
  if (name.endsWith('.zip')) {
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const jsonEntry =
      zip.file('clone-x-pro-backup.json') ||
      zip.file(/backup\.json$/i)[0];
    if (!jsonEntry) {
      throw new Error('ZIP archive does not contain clone-x-pro-backup.json.');
    }
    return jsonEntry.async('text');
  }
  return file.text();
}
