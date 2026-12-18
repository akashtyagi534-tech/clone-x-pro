import type { FlutterProjectConfig, GeneratedFile } from '../types/ai';

export interface FlutterBuildPreset {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  promptHint: string;
}

export const FLUTTER_BUILD_PRESETS: FlutterBuildPreset[] = [
  {
    id: 'blank-material3',
    title: 'Blank Material 3',
    subtitle: 'Clean starter · theme + home screen',
    emoji: '🎨',
    promptHint:
      'A clean Material 3 starter app with a centered welcome screen, light/dark ThemeMode support and a reusable app theme.',
  },
  {
    id: 'bottom-nav',
    title: 'Bottom Nav App',
    subtitle: '3 tabs · Home · Explore · Profile',
    emoji: '🧭',
    promptHint:
      'A 3-tab bottom navigation app (Home, Explore, Profile) using an IndexedStack and a Material 3 NavigationBar.',
  },
  {
    id: 'api-dashboard',
    title: 'API Dashboard',
    subtitle: 'HTTP client + loading/error states',
    emoji: '📊',
    promptHint:
      'An API dashboard that fetches JSON over HTTPS through a service class, showing loading, error, empty and refresh states.',
  },
  {
    id: 'local-crud',
    title: 'Local CRUD / Notes',
    subtitle: 'Offline notes with persistence',
    emoji: '📝',
    promptHint:
      'An offline-first notes app with create/read/update/delete, local persistence (JSON via shared_preferences) and empty states.',
  },
  {
    id: 'firebase-ready',
    title: 'Firebase-Ready',
    subtitle: 'Firebase hooks pre-wired',
    emoji: '🔥',
    promptHint:
      'A Firebase-ready app shell with firebase_core/auth/firestore initialization guarded by a try/catch, plus a polished sign-in screen UI.',
  },
];

export function getFlutterPreset(id: string): FlutterBuildPreset {
  return FLUTTER_BUILD_PRESETS.find((p) => p.id === id) || FLUTTER_BUILD_PRESETS[0];
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** Exact instructions for the AI so Flutter mode yields a complete clean-architecture project. */
export function buildFlutterProjectPrompt(config: FlutterProjectConfig): string {
  const preset = getFlutterPreset(config.presetId);
  return [
    `Build a production-ready Flutter Android app named "${config.appName}" (package ${config.packageId}, version ${config.version}, launcher icon emoji ${config.iconEmoji} on ${config.iconColor}).`,
    `Preset: ${preset.title} — ${preset.promptHint}`,
    `Generate a COMPLETE clean-architecture Flutter project with real, runnable code:`,
    `• pubspec.yaml (compatible Dart/Flutter SDK constraint, verified package versions, version: ${config.version})`,
    `• lib/main.dart, lib/theme/app_theme.dart (Material 3 light + dark), lib/screens/, lib/widgets/, lib/services/`,
    `• android/app/src/main/AndroidManifest.xml (INTERNET permission, android:label="${config.appName}")`,
    `• analysis_options.yaml focused on an error-free build`,
    `• android/app/build.gradle reading android/key.properties for release signing with a debug fallback`,
    `• .github/workflows/build_flutter_apk.yml (Gradle+Pub cache, flutter analyze --no-fatal-infos, split-per-abi + universal APK, release upload)`,
    `Every file must be complete: no // TODO, no "...existing code", no skipped imports.`,
  ].join('\n');
}

export function generateFlutterCiWorkflow(config: FlutterProjectConfig): GeneratedFile {
  const content = `name: Build Flutter APK

on:
  push:
    branches: [main]
    paths:
      - 'lib/**'
      - 'android/**'
      - 'pubspec.yaml'
      - 'analysis_options.yaml'
      - '.github/workflows/build_flutter_apk.yml'
  workflow_dispatch:

permissions:
  contents: write

concurrency:
  group: flutter-apk-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  build-apk:
    name: Flutter analyze & build release APK
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Cache pub packages
        uses: actions/cache@v4
        with:
          path: ~/.pub-cache
          key: pub-\${{ runner.os }}-\${{ hashFiles('pubspec.yaml') }}
          restore-keys: pub-\${{ runner.os }}-

      - name: Cache Gradle
        uses: actions/cache@v4
        with:
          path: |
            ~/.gradle/caches
            ~/.gradle/wrapper
          key: gradle-\${{ runner.os }}-\${{ hashFiles('android/**/*.gradle*', 'android/gradle/wrapper/gradle-wrapper.properties') }}
          restore-keys: gradle-\${{ runner.os }}-

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Set up Flutter (stable)
        uses: subosito/flutter-action@v2
        with:
          channel: stable
          cache: true

      - name: Install dependencies
        run: flutter pub get

      - name: Analyze (infos are non-fatal)
        run: flutter analyze --no-fatal-infos

      - name: Configure release signing (optional)
        env:
          FLUTTER_KEYSTORE_BASE64: \${{ secrets.FLUTTER_KEYSTORE_BASE64 }}
          FLUTTER_KEYSTORE_PASSWORD: \${{ secrets.FLUTTER_KEYSTORE_PASSWORD }}
          FLUTTER_KEY_ALIAS: \${{ secrets.FLUTTER_KEY_ALIAS }}
          FLUTTER_KEY_PASSWORD: \${{ secrets.FLUTTER_KEY_PASSWORD }}
        run: |
          set -euo pipefail
          if [ -n "\${FLUTTER_KEYSTORE_BASE64:-}" ]; then
            mkdir -p android/app/keystore
            printf '%s' "$FLUTTER_KEYSTORE_BASE64" | tr -d '\\n\\r ' | base64 --decode > android/app/keystore/release.jks
            {
              echo "storePassword=\${FLUTTER_KEYSTORE_PASSWORD}"
              echo "keyPassword=\${FLUTTER_KEY_PASSWORD:-\${FLUTTER_KEYSTORE_PASSWORD}}"
              echo "keyAlias=\${FLUTTER_KEY_ALIAS:-release}"
              echo "storeFile=keystore/release.jks"
            } > android/key.properties
            echo "Release signing configured from FLUTTER_* secrets."
          else
            echo "::warning::FLUTTER_KEYSTORE_BASE64 missing - APK will be signed with the debug key and cannot update an installed release app."
          fi

      - name: Build split-per-abi release APKs
        run: flutter build apk --release --split-per-abi

      - name: Build universal release APK (fallback)
        run: flutter build apk --release

      - name: Collect artifacts & checksums
        run: |
          set -euo pipefail
          mkdir -p artifacts
          cp build/app/outputs/flutter-apk/app-*-release.apk artifacts/ 2>/dev/null || true
          cp build/app/outputs/flutter-apk/app-release.apk artifacts/ 2>/dev/null || true
          test -n "$(ls -A artifacts)" || { echo "::error::No APK produced"; exit 1; }
          (cd artifacts && sha256sum *.apk > SHA256SUMS.txt && ls -lh)

      - name: Upload APK artifacts
        uses: actions/upload-artifact@v4
        with:
          name: flutter-apk-\${{ github.run_number }}
          path: artifacts/*
          if-no-files-found: error

      - name: Publish GitHub Release
        if: github.ref == 'refs/heads/main'
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          set -euo pipefail
          VERSION="$(grep '^version:' pubspec.yaml | awk '{print \$2}' | cut -d+ -f1)"
          TAG="v\${VERSION}"
          if gh release view "$TAG" >/dev/null 2>&1; then
            gh release upload "$TAG" artifacts/* --clobber
          else
            gh release create "$TAG" artifacts/* \\
              --target "$GITHUB_SHA" \\
              --title "${config.appName} v\${VERSION}" \\
              --notes "Automated Flutter release build for ${config.appName} (\${config.packageId})." \\
              --latest
          fi
`;

  return {
    path: '.github/workflows/build_flutter_apk.yml',
    content,
    updatedAt: Date.now(),
    agentName: 'Flutter Scaffold',
  };
}

export function generateFlutterManifest(config: FlutterProjectConfig): GeneratedFile {
  const content = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <application
        android:label="${escapeXml(config.appName)}"
        android:name="\${applicationName}"
        android:icon="@mipmap/ic_launcher">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:taskAffinity=""
            android:theme="@style/LaunchTheme"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|locale|layoutDirection|fontScale|screenLayout|density|uiMode"
            android:hardwareAccelerated="true"
            android:windowSoftInputMode="adjustResize">
            <meta-data
                android:name="io.flutter.embedding.android.NormalTheme"
                android:resource="@style/NormalTheme" />
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <meta-data
            android:name="flutterEmbedding"
            android:value="2" />
    </application>

    <queries>
        <intent>
            <action android:name="android.intent.action.PROCESS_TEXT" />
            <data android:mimeType="text/plain" />
        </intent>
    </queries>
</manifest>
`;
  return {
    path: 'android/app/src/main/AndroidManifest.xml',
    content,
    updatedAt: Date.now(),
    agentName: 'Flutter Scaffold',
  };
}

export function generateFlutterAnalysisOptions(): GeneratedFile {
  const content = `include: package:flutter_lints/flutter.yaml

analyzer:
  errors:
    invalid_annotation_target: ignore
  exclude:
    - "**/*.g.dart"
    - "**/*.freezed.dart"

linter:
  rules:
    avoid_print: false
    prefer_const_constructors: true
    use_key_in_widget_constructors: true
`;
  return {
    path: 'analysis_options.yaml',
    content,
    updatedAt: Date.now(),
    agentName: 'Flutter Scaffold',
  };
}

export function generateFlutterAppGradle(config: FlutterProjectConfig): GeneratedFile {
  const content = `plugins {
    id "com.android.application"
    id "kotlin-android"
    id "dev.flutter.flutter-gradle-plugin"
}

def localProperties = new Properties()
def localPropertiesFile = rootProject.file("local.properties")
if (localPropertiesFile.exists()) {
    localPropertiesFile.withInputStream { localProperties.load(it) }
}

def keystoreProperties = new Properties()
def keystorePropertiesFile = rootProject.file("key.properties")
if (keystorePropertiesFile.exists()) {
    keystorePropertiesFile.withInputStream { keystoreProperties.load(it) }
}

android {
    namespace = "${config.packageId}"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    defaultConfig {
        applicationId = "${config.packageId}"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        release {
            if (keystorePropertiesFile.exists()) {
                keyAlias = keystoreProperties["keyAlias"]
                keyPassword = keystoreProperties["keyPassword"]
                storeFile = keystoreProperties["storeFile"] ? file(keystoreProperties["storeFile"]) : null
                storePassword = keystoreProperties["storePassword"]
            }
        }
    }

    buildTypes {
        release {
            signingConfig = keystorePropertiesFile.exists() ? signingConfigs.release : signingConfigs.debug
            minifyEnabled false
            shrinkResources false
        }
    }
}

flutter {
    source = "../.."
}
`;
  return {
    path: 'android/app/build.gradle',
    content,
    updatedAt: Date.now(),
    agentName: 'Flutter Scaffold',
  };
}

export function generateFlutterPubspec(config: FlutterProjectConfig): GeneratedFile {
  const slug =
    config.appName
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'clone_x_app';
  const content = `name: ${slug}
description: "Generated by Clone X Pro - ${config.appName}."
publish_to: 'none'
version: ${config.version}

environment:
  sdk: '>=3.3.0 <4.0.0'
  flutter: '>=3.19.0'

dependencies:
  flutter:
    sdk: flutter
  cupertino_icons: ^1.0.8

dev_dependencies:
  flutter_test:
    sdk: flutter
  flutter_lints: ^4.0.0

flutter:
  uses-material-design: true
`;
  return {
    path: 'pubspec.yaml',
    content,
    updatedAt: Date.now(),
    agentName: 'Flutter Scaffold',
  };
}

export function generateFlutterKeyPropertiesExample(): GeneratedFile {
  return {
    path: 'android/key.properties.example',
    content: `# Copy to android/key.properties for local release builds.
# In GitHub Actions these values are written automatically from FLUTTER_* secrets.
storePassword=YOUR_STORE_PASSWORD
keyPassword=YOUR_KEY_PASSWORD
keyAlias=release
storeFile=keystore/release.jks
`,
    updatedAt: Date.now(),
    agentName: 'Flutter Scaffold',
  };
}

/**
 * Injects the deterministic Flutter build files (CI workflow, manifest, analysis options,
 * gradle signing, pubspec fallback) into a generated project without deleting AI output.
 * The dedicated Flutter workflow is always refreshed; other files are only created when
 * missing (with light in-place fixes for manifest label / INTERNET permission).
 */
export function applyFlutterScaffold(
  files: Record<string, GeneratedFile>,
  config: FlutterProjectConfig
): GeneratedFile[] {
  const produced: GeneratedFile[] = [];
  const put = (file: GeneratedFile, force = false) => {
    if (!force && files[file.path]) return;
    files[file.path] = file;
    produced.push(file);
  };

  put(generateFlutterCiWorkflow(config), true);
  put(generateFlutterAnalysisOptions());
  put(generateFlutterAppGradle(config));
  put(generateFlutterPubspec(config));
  put(generateFlutterKeyPropertiesExample());

  const manifestPath = 'android/app/src/main/AndroidManifest.xml';
  const existingManifest = files[manifestPath];
  if (!existingManifest) {
    put(generateFlutterManifest(config));
  } else {
    let next = existingManifest.content;
    if (!/android:label=/i.test(next)) {
      next = next.replace(
        /<application\b/i,
        `<application\n        android:label="${escapeXml(config.appName)}"`
      );
    } else {
      next = next.replace(
        /android:label="[^"]*"/i,
        `android:label="${escapeXml(config.appName)}"`
      );
    }
    if (!/android\.permission\.INTERNET/i.test(next)) {
      next = next.replace(
        /<manifest\b[^>]*>/i,
        (match) =>
          `${match}\n    <uses-permission android:name="android.permission.INTERNET" />`
      );
    }
    if (next !== existingManifest.content) {
      const updated = { ...existingManifest, content: next, updatedAt: Date.now() };
      files[manifestPath] = updated;
      produced.push(updated);
    }
  }

  return produced;
}
