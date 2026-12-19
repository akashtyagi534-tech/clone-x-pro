import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  LargeArchiveError,
  MAX_IN_MEMORY_ARCHIVE_BYTES,
  analyzeAppArchive,
  buildLightweightBlueprintFromInstalledMetadata,
  inspectArchiveMetadataStreaming,
} from '../src/lib/appCloner';

describe('App Cloner large-APK safety', () => {
  it('refuses to load a >24MB archive into memory', async () => {
    const big = new File(
      [new ArrayBuffer(MAX_IN_MEMORY_ARCHIVE_BYTES + 1024)],
      'huge.apk'
    );
    await expect(analyzeAppArchive(big, 'huge.apk')).rejects.toBeInstanceOf(LargeArchiveError);
  });

  it('streams the central directory + manifest without loading the whole archive', async () => {
    const zip = new JSZip();
    zip.file(
      'AndroidManifest.xml',
      '<manifest package="com.demo.stream"><uses-permission android:name="android.permission.INTERNET"/><application><activity android:name=".MainActivity"/></application></manifest>'
    );
    zip.file('pubspec.yaml', 'name: demo\nversion: 1.0.0+1\n');
    zip.file('lib/main.dart', 'void main() { runApp(const App()); }');
    zip.file('assets/public/index.html', '<html><body>#112233</body></html>');
    zip.file('res/mipmap-hdpi/ic_launcher.png', new Uint8Array([137, 80, 78, 71]));

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const file = new File([bytes as unknown as BlobPart], 'demo.apk');

    const bp = await inspectArchiveMetadataStreaming(file);
    expect(bp.metadataOnly).toBe(true);
    expect(bp.packageId).toBe('com.demo.stream');
    expect(bp.permissions).toContain('android.permission.INTERNET');
    expect(bp.activities).toContain('.MainActivity');
    expect(bp.entryCount).toBeGreaterThanOrEqual(4);
    expect(bp.detectedStack).toBe('Flutter');
    expect(bp.assets.some((a) => a.includes('ic_launcher'))).toBe(true);
    expect(bp.manifestSummary).toContain('streaming metadata-only');
  });

  it('builds a metadata blueprint for installed apps without reading APK bytes', () => {
    const bp = buildLightweightBlueprintFromInstalledMetadata({
      packageName: 'com.example.bigapp',
      appName: 'Big App',
      versionName: '2.1.0',
      versionCode: 21,
      sizeBytes: 80 * 1024 * 1024,
      totalSizeBytes: 120 * 1024 * 1024,
      permissions: ['android.permission.INTERNET'],
      activities: ['com.example.bigapp.MainActivity'],
      splits: [{ name: 'config.arm64_v8a.apk', sizeBytes: 40 * 1024 * 1024 }],
      iconBase64: 'AAAA',
    });
    expect(bp.metadataOnly).toBe(true);
    expect(bp.packageId).toBe('com.example.bigapp');
    expect(bp.appName).toBe('Big App');
    expect(bp.sizeBytes).toBe(120 * 1024 * 1024);
    expect(bp.splits?.[0]).toContain('config.arm64_v8a.apk');
    expect(bp.manifestSummary).toContain('PackageManager metadata');
  });
});
