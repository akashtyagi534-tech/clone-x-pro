import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { FlutterBuilderModal } from '../src/components/FlutterBuilderModal';
import {
  FLUTTER_BUILD_PRESETS,
  applyFlutterScaffold,
  buildFlutterProjectPrompt,
  generateFlutterCiWorkflow,
  getFlutterPreset,
} from '../src/lib/flutterScaffold';
import type { FlutterProjectConfig, GeneratedFile } from '../src/types/ai';

const CONFIG: FlutterProjectConfig = {
  appName: 'Mera Smart App',
  packageId: 'com.mera.smartapp',
  iconEmoji: '🚀',
  iconColor: '#38bdf8',
  version: '1.2.3+4',
  presetId: 'bottom-nav',
};

describe('Flutter App Generation Scaffold', () => {
  it('ships 5 quick-start presets and resolves unknown ids to the first', () => {
    expect(FLUTTER_BUILD_PRESETS).toHaveLength(5);
    expect(FLUTTER_BUILD_PRESETS.map((p) => p.id)).toEqual([
      'blank-material3',
      'bottom-nav',
      'api-dashboard',
      'local-crud',
      'firebase-ready',
    ]);
    expect(getFlutterPreset('bottom-nav').title).toBe('Bottom Nav App');
    expect(getFlutterPreset('does-not-exist').id).toBe('blank-material3');
  });

  it('builds a production prompt with app identity, preset and file requirements', () => {
    const prompt = buildFlutterProjectPrompt(CONFIG);
    expect(prompt).toContain('Mera Smart App');
    expect(prompt).toContain('com.mera.smartapp');
    expect(prompt).toContain('1.2.3+4');
    expect(prompt).toContain('Bottom Nav App');
    expect(prompt).toContain('lib/theme/app_theme.dart');
    expect(prompt).toContain('AndroidManifest.xml');
    expect(prompt).toContain('analysis_options.yaml');
    expect(prompt).toContain('build_flutter_apk.yml');
  });

  it('generates a CI workflow with caches, split-per-abi + universal APK, signing and release upload', () => {
    const wf = generateFlutterCiWorkflow(CONFIG);
    expect(wf.path).toBe('.github/workflows/build_flutter_apk.yml');
    expect(wf.content).toContain('subosito/flutter-action@v2');
    expect(wf.content).toContain('Cache pub packages');
    expect(wf.content).toContain('Cache Gradle');
    expect(wf.content).toContain('flutter pub get');
    expect(wf.content).toContain('flutter analyze --no-fatal-infos');
    expect(wf.content).toContain('flutter build apk --release --split-per-abi');
    expect(wf.content).toContain('flutter build apk --release');
    expect(wf.content).toContain('FLUTTER_KEYSTORE_BASE64');
    expect(wf.content).toContain('upload-artifact@v4');
    expect(wf.content).toContain('gh release create');
    expect(wf.content).toContain('sha256sum');
  });

  it('injects workflow/manifest/gradle/lint files while keeping AI-generated content', () => {
    const existingManifest: GeneratedFile = {
      path: 'android/app/src/main/AndroidManifest.xml',
      content:
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="Old Name"></application></manifest>',
      updatedAt: 1,
      agentName: 'AI',
    };
    const existingMain: GeneratedFile = {
      path: 'lib/main.dart',
      content: 'void main() {}',
      updatedAt: 1,
      agentName: 'AI',
    };
    const files: Record<string, GeneratedFile> = {
      [existingManifest.path]: existingManifest,
      [existingMain.path]: existingMain,
    };

    const produced = applyFlutterScaffold(files, CONFIG);
    const paths = produced.map((f) => f.path);

    expect(paths).toContain('.github/workflows/build_flutter_apk.yml');
    expect(paths).toContain('analysis_options.yaml');
    expect(paths).toContain('android/app/build.gradle');
    expect(paths).toContain('pubspec.yaml');
    expect(paths).toContain('android/key.properties.example');
    expect(paths).toContain('android/app/src/main/AndroidManifest.xml');

    // Existing AI file is untouched.
    expect(files['lib/main.dart'].content).toBe('void main() {}');

    const manifest = files['android/app/src/main/AndroidManifest.xml'].content;
    expect(manifest).toContain('android:label="Mera Smart App"');
    expect(manifest).toContain('android.permission.INTERNET');
    expect(manifest).not.toContain('Old Name');

    const gradle = files['android/app/build.gradle'].content;
    expect(gradle).toContain('com.mera.smartapp');
    expect(gradle).toContain('key.properties');
    expect(gradle).toContain('signingConfigs');

    const pubspec = files['pubspec.yaml'].content;
    expect(pubspec).toContain('version: 1.2.3+4');
    expect(pubspec).toContain('environment:');

    // Re-running keeps a single workflow entry and does not duplicate files.
    const secondRunPaths = applyFlutterScaffold(files, CONFIG).map((f) => f.path);
    expect(secondRunPaths).toEqual(['.github/workflows/build_flutter_apk.yml']);
  });

  it('renders the builder modal with the Web/Flutter toggle, presets and identity fields', () => {
    const html = renderToString(
      createElement(FlutterBuilderModal, {
        open: true,
        initialConfig: CONFIG,
        onClose: () => {},
        onStart: () => {},
      })
    );
    expect(html).toContain('Web / HTML');
    expect(html).toContain('Flutter App');
    expect(html).toContain('Mera Smart App');
    expect(html).toContain('Web App Banao');
    // Flutter-only fields and presets appear once Flutter is selected (state starts on Web).
    expect(html).not.toContain('com.mera.smartapp');
    expect(html).not.toContain('Blank Material 3');
  });
});
