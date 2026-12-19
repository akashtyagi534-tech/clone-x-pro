import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  CopyPlus,
  FileArchive,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import {
  LargeArchiveError,
  analyzeAppArchive,
  buildLightweightBlueprintFromInstalledMetadata,
  inspectArchiveMetadataStreaming,
} from '../lib/appCloner';
import {
  isNativeInstalledAppsAvailable,
  listDeviceInstalledApps,
  loadInstalledAppApk,
  type InstalledApkMetadata,
  type InstalledApkSplit,
} from '../lib/installedApps';
import type {
  AppBlueprint,
  ImageAttachment,
  InstalledAppInfo,
  TargetStack,
} from '../types/ai';
import {
  formatEntryFlowInstruction,
  formatResearchForBuild,
  type AppResearchReport,
} from '../lib/appResearch';

interface CloneAppModalProps {
  open: boolean;
  targetStack: TargetStack;
  initialBlueprint: AppBlueprint | null;
  initialScreenshot: ImageAttachment | null;
  onClose: () => void;
  onCycleStack: () => void;
  onBlueprintReady: (bp: AppBlueprint) => void;
  onScreenshotReady: (img: ImageAttachment | null) => void;
  onResearchApp?: (input: {
    appName: string;
    packageName?: string;
    notes?: string;
  }) => Promise<AppResearchReport>;
  onStartRebuild: (params: {
    blueprint: AppBlueprint | null;
    screenshot: ImageAttachment | null;
    notes: string;
  }) => void;
}

type ClonerTab = 'installed' | 'upload' | 'screenshot';

export function CloneAppModal({
  open,
  targetStack,
  initialBlueprint,
  initialScreenshot,
  onClose,
  onCycleStack,
  onBlueprintReady,
  onScreenshotReady,
  onResearchApp,
  onStartRebuild,
}: CloneAppModalProps) {
  const nativeAvailable = isNativeInstalledAppsAvailable();
  const [tab, setTab] = useState<ClonerTab>(nativeAvailable ? 'installed' : 'upload');
  const [apps, setApps] = useState<InstalledAppInfo[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [largeApp, setLargeApp] = useState<InstalledApkMetadata | null>(null);
  const [largeFile, setLargeFile] = useState<File | null>(null);
  const [largeBusy, setLargeBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [extractingPkg, setExtractingPkg] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [entryInstruction, setEntryInstruction] = useState('');
  const [research, setResearch] = useState<AppResearchReport | null>(null);
  const [researching, setResearching] = useState(false);

  const loadInstalled = async () => {
    setLoadingApps(true);
    setAppsError(null);
    try {
      const res = await listDeviceInstalledApps(false);
      if (!res.native) {
        setAppsError(
          'Native Installed Apps scanner runs inside the Android APK build. Use Upload APK / ZIP or Screenshot-to-UI here.'
        );
        setApps([]);
      } else {
        setApps(res.apps);
      }
    } catch (err) {
      setAppsError((err as Error).message || 'Unable to list installed apps');
    } finally {
      setLoadingApps(false);
    }
  };

  useEffect(() => {
    if (open && tab === 'installed' && apps.length === 0 && !loadingApps) {
      void loadInstalled();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab]);

  if (!open) return null;

  const filteredApps = apps.filter((a) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      a.appName.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q)
    );
  });

  const resetLargeTarget = () => {
    setLargeApp(null);
    setLargeFile(null);
  };

  const finishBlueprint = (bp: AppBlueprint) => {
    onBlueprintReady(bp);
    resetLargeTarget();
  };

  const handlePickInstalledApp = async (app: InstalledAppInfo) => {
    setExtractingPkg(app.packageName);
    setAppsError(null);
    resetLargeTarget();
    try {
      const extracted = await loadInstalledAppApk(app.packageName);
      if (extracted.tooLarge) {
        // No crash, no error dump: offer metadata-only blueprint or a smaller split.
        setLargeApp(extracted.metadata);
        return;
      }
      const bp = await analyzeAppArchive(extracted.bytes, extracted.fileName);
      onBlueprintReady({ ...bp, appName: app.appName || bp.appName });
    } catch (err) {
      setAppsError((err as Error).message || `Failed to inspect ${app.appName}`);
    } finally {
      setExtractingPkg(null);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setAppsError(null);
    resetLargeTarget();
    try {
      const bp = await analyzeAppArchive(file, file.name);
      onBlueprintReady(bp);
    } catch (err) {
      if (err instanceof LargeArchiveError) {
        setLargeFile(file);
      } else {
        setAppsError((err as Error).message || 'Archive parse failed');
      }
    }
  };

  const handleLightweightBlueprint = async () => {
    setLargeBusy(true);
    setAppsError(null);
    try {
      if (largeApp) {
        finishBlueprint(buildLightweightBlueprintFromInstalledMetadata(largeApp));
      } else if (largeFile) {
        finishBlueprint(await inspectArchiveMetadataStreaming(largeFile));
      }
    } catch (err) {
      setAppsError((err as Error).message || 'Metadata inspection failed');
    } finally {
      setLargeBusy(false);
    }
  };

  const handleInspectSplit = async (split: InstalledApkSplit) => {
    if (!largeApp) return;
    setLargeBusy(true);
    setAppsError(null);
    try {
      const res = await loadInstalledAppApk(largeApp.packageName, { splitPath: split.path });
      if (res.tooLarge) {
        setAppsError(
          `${split.name} bhi safe limit se bada hai (${(res.sizeBytes / 1048576).toFixed(
            1
          )}MB) — Lightweight Blueprint use karein.`
        );
        return;
      }
      const bp = await analyzeAppArchive(res.bytes, res.fileName);
      finishBlueprint(bp);
    } catch (err) {
      setAppsError((err as Error).message || 'Split APK inspection failed');
    } finally {
      setLargeBusy(false);
    }
  };

  const handleScreenshotUpload = async (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      onScreenshotReady({
        id: `img_${Date.now()}`,
        name: file.name,
        mimeType: file.type || 'image/png',
        base64,
        dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleRunResearch = async () => {
    if (!onResearchApp) return;
    setResearching(true);
    setAppsError(null);
    try {
      const report = await onResearchApp({
        appName: initialBlueprint?.appName || initialBlueprint?.fileName || 'App',
        packageName: initialBlueprint?.packageId,
        notes,
      });
      setResearch(report);
    } catch (err) {
      setAppsError((err as Error).message || 'Research failed');
    } finally {
      setResearching(false);
    }
  };

  const stackLabel =
    targetStack === 'flutter' ? 'Flutter' : targetStack === 'html5' ? 'HTML5' : 'Capacitor';

  const canRebuild = Boolean(initialBlueprint || initialScreenshot);

  return (
    <div className="cx-center-backdrop" onClick={onClose}>
      <div className="cx-theme-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '13px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-panel)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <CopyPlus size={18} color="var(--accent-primary)" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>App Cloner Studio</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Installed Android APK · Archive Blueprint · Vision Screenshot-to-UI
              </div>
            </div>
          </div>
          <button
            type="button"
            className="cx-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
            aria-label="Close App Cloner"
          >
            <X size={16} />
          </button>
        </div>

        {/* 3 Cloning Input Tabs */}
        <div className="cx-chips-row">
          <button
            type="button"
            className={`cx-chip ${tab === 'installed' ? 'active' : ''}`}
            onClick={() => setTab('installed')}
          >
            <Smartphone size={12} /> Pick Installed App
          </button>
          <button
            type="button"
            className={`cx-chip ${tab === 'upload' ? 'active' : ''}`}
            onClick={() => setTab('upload')}
          >
            <FileArchive size={12} /> Upload APK / ZIP
          </button>
          <button
            type="button"
            className={`cx-chip ${tab === 'screenshot' ? 'active' : ''}`}
            onClick={() => setTab('screenshot')}
          >
            <Camera size={12} /> Screenshot-to-UI (Vision)
          </button>
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {appsError && (
            <div className="cx-badge warn" style={{ whiteSpace: 'normal', padding: '7px 10px' }}>
              {appsError}
            </div>
          )}

          {(largeApp || largeFile) && (
            <div
              style={{
                padding: 10,
                borderRadius: 10,
                background: 'rgba(245, 158, 11, 0.07)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#fbbf24' }}>
                ⚠️{' '}
                {largeApp
                  ? `${largeApp.appName} (${(
                      (largeApp.totalSizeBytes || largeApp.sizeBytes) / 1048576
                    ).toFixed(0)}MB)`
                  : `${largeFile!.name} (${(largeFile!.size / 1048576).toFixed(1)}MB)`}{' '}
                — 24MB safe in-memory limit se bada
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Poora APK memory me load nahi hoga. Metadata-only blueprint ya chhota split chunein.
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="cx-primary-btn"
                  style={{ fontSize: 11.5, padding: '6px 10px' }}
                  disabled={largeBusy}
                  onClick={() => void handleLightweightBlueprint()}
                >
                  {largeBusy ? 'Inspecting…' : 'Lightweight Blueprint (metadata-only)'}
                </button>
                <button
                  type="button"
                  className="cx-secondary-btn"
                  style={{ fontSize: 11.5, padding: '6px 10px' }}
                  disabled={largeBusy}
                  onClick={resetLargeTarget}
                >
                  Cancel
                </button>
              </div>
              {largeApp && largeApp.splits.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600 }}>
                    Split APK Selector ({largeApp.splits.length})
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {largeApp.splits.map((split) => (
                      <button
                        key={split.path}
                        type="button"
                        className="cx-chip"
                        disabled={largeBusy}
                        onClick={() => void handleInspectSplit(split)}
                      >
                        {split.name} · {(split.sizeBytes / 1048576).toFixed(1)}MB
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'installed' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              <div style={{ display: 'flex', gap: 7 }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                    }}
                  />
                  <input
                    className="cx-input"
                    style={{ paddingLeft: 32 }}
                    placeholder="Search installed Android apps or package ID..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="cx-secondary-btn"
                  onClick={() => void loadInstalled()}
                  disabled={loadingApps}
                >
                  <RefreshCw size={13} /> {loadingApps ? 'Scanning…' : 'Refresh'}
                </button>
              </div>

              <div
                style={{
                  maxHeight: 230,
                  overflowY: 'auto',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 11,
                  background: 'var(--bg-canvas)',
                }}
              >
                {loadingApps ? (
                  <div style={{ padding: 20, textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)' }}>
                    <Loader2 size={16} /> Scanning PackageManager…
                  </div>
                ) : filteredApps.length === 0 ? (
                  <div style={{ padding: 18, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                    {apps.length === 0
                      ? 'No installed packages returned in this runtime. Switch to Upload APK / ZIP or Screenshot-to-UI.'
                      : 'No matching apps found.'}
                  </div>
                ) : (
                  filteredApps.slice(0, 80).map((app) => (
                    <button
                      key={app.packageName}
                      type="button"
                      className="cx-provider-row"
                      disabled={extractingPkg === app.packageName}
                      onClick={() => void handlePickInstalledApp(app)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                        {app.iconBase64 ? (
                          <img
                            src={`data:image/png;base64,${app.iconBase64}`}
                            alt=""
                            style={{ width: 32, height: 32, borderRadius: 8, flexShrink: 0 }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 8,
                              background: 'var(--accent-soft)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 12,
                              fontWeight: 700,
                            }}
                          >
                            {app.appName.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>{app.appName}</div>
                          <div
                            className="cx-mono"
                            style={{
                              fontSize: 10.5,
                              color: 'var(--text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {app.packageName} · v{app.versionName || '1.0'} ({(app.sizeBytes / (1024 * 1024)).toFixed(1)} MB)
                          </div>
                        </div>
                      </div>
                      <span className="cx-badge connected">
                        {extractingPkg === app.packageName ? 'Extracting…' : 'Clone'}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <label
              style={{
                border: '1.5px dashed var(--accent-soft-border)',
                borderRadius: 12,
                padding: 20,
                textAlign: 'center',
                background: 'var(--bg-canvas)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Upload size={22} color="var(--accent-primary)" />
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                Select APK, ZIP, AAB, or Source File
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Unpacked 100% locally on-device with JSZip — auto-redacts any API keys
              </div>
              <input
                type="file"
                accept=".apk,.zip,.aab,.dart,.tsx,.ts,.js,.html"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void handleFileUpload(f);
                }}
              />
            </label>
          )}

          {tab === 'screenshot' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label
                style={{
                  border: '1.5px dashed var(--accent-soft-border)',
                  borderRadius: 12,
                  padding: 16,
                  textAlign: 'center',
                  background: 'var(--bg-canvas)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Camera size={22} color="var(--accent-primary)" />
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  {initialScreenshot
                    ? `Selected: ${initialScreenshot.name}`
                    : 'Upload Any App Screenshot (PNG / JPG / WebP)'}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Gemini / HF Qwen-VL / GPT Vision will extract layout, colors & widgets into {stackLabel}
                </div>
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void handleScreenshotUpload(f);
                  }}
                />
              </label>

              {initialScreenshot && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: 8,
                    borderRadius: 10,
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <img
                    src={initialScreenshot.dataUrl}
                    alt={initialScreenshot.name}
                    style={{
                      width: 64,
                      height: 64,
                      objectFit: 'cover',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>{initialScreenshot.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--free-green-text)' }}>
                      Ready for Vision UI Extraction
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cx-copy-btn"
                    onClick={() => onScreenshotReady(null)}
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Extracted App Blueprint Card */}
          {initialBlueprint && (
            <div
              style={{
                padding: 11,
                borderRadius: 12,
                background: 'var(--bg-canvas)',
                border: '1px solid var(--accent-soft-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--free-green-text)' }}>
                  <CheckCircle2 size={15} /> Blueprint Ready: {initialBlueprint.appName || initialBlueprint.fileName}
                </span>
                <span className="cx-badge connected">{initialBlueprint.detectedStack}</span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {initialBlueprint.manifestSummary} · {initialBlueprint.entryCount} entries
                {initialBlueprint.packageId ? ` · ${initialBlueprint.packageId}` : ''}
              </div>
              {initialBlueprint.paletteColors.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {initialBlueprint.paletteColors.map((hex) => (
                    <span key={hex} className="cx-badge cx-mono" style={{ gap: 4 }}>
                      <span
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: 3,
                          background: hex,
                          border: '1px solid rgba(255,255,255,0.25)',
                        }}
                      />
                      {hex}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background: 'rgba(56, 189, 248, 0.05)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#7dd3fc' }}>
                🔎 Better App Blueprint
              </span>
              <button
                type="button"
                className="cx-secondary-btn"
                style={{ fontSize: 11.5, padding: '5px 9px' }}
                disabled={!onResearchApp || researching}
                onClick={() => void handleRunResearch()}
              >
                {researching ? 'Researching…' : research ? 'Re-research' : 'Research Reviews & Improve'}
              </button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Play Store listing + AI review synthesis se complaints solve karne wala blueprint.
            </div>
            {research && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 11.5 }}>
                <div><strong style={{ color: '#6ee7b7' }}>Core:</strong> {research.coreFeatures.join(' · ')}</div>
                <div><strong style={{ color: '#fca5a5' }}>Complaints:</strong> {research.complaints.join(' · ')}</div>
                <div><strong style={{ color: '#fcd34d' }}>Wishlist:</strong> {research.wishlist.join(' · ')}</div>
                <div><strong style={{ color: '#7dd3fc' }}>Blueprint:</strong> {research.betterBlueprint.join(' · ')}</div>
                <div className="cx-mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  Sources: {research.sources.join(' + ')}
                </div>
              </div>
            )}
          </div>

          <textarea
            className="cx-input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Custom rebranding / feature notes (e.g. 'Rename to MyPay Pro, add dark theme & UPI log')..."
          />

          <input
            className="cx-input"
            value={entryInstruction}
            onChange={(e) => setEntryInstruction(e.target.value)}
            placeholder="Entry screen: e.g. 'splash/onboarding hata do, seedha Login ya Home se start karo'"
          />

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="cx-chip active" onClick={onCycleStack}>
              <Layers size={11} /> Target Stack: {stackLabel}
            </button>
            <button
              type="button"
              className="cx-primary-btn"
              disabled={!canRebuild}
              onClick={() => {
                onClose();
                onStartRebuild({
                  blueprint: initialBlueprint,
                  screenshot: initialScreenshot,
                  notes: [
                    formatEntryFlowInstruction(entryInstruction),
                    notes,
                    research ? formatResearchForBuild(research) : '',
                  ]
                    .filter(Boolean)
                    .join('\n\n'),
                });
              }}
            >
              <CopyPlus size={14} /> Rebuild Clone &amp; Push to GitHub
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
