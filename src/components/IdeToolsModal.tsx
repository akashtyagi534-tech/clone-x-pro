import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  Eye,
  FileCheck2,
  History,
  KeyRound,
  Megaphone,
  Monitor,
  Palette,
  Play,
  Plus,
  QrCode,
  Rocket,
  RotateCcw,
  Send,
  Share2,
  Shield,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  analyzeApkOptimization,
  buildSandboxedPreviewHtml,
  exportFilesAsZipBlob,
  generateBrandAssets,
  generateEnvExampleFile,
  generateGrowthLaunchKit,
  generateMockSeedFiles,
  generateProguardGradleSnippet,
  scaffoldEcosystemAddons,
  validateProjectDependencies,
  type SeedPresetType,
} from '../lib/devopsTools';
import { renderQrSvg } from '../lib/qrCode';
import { deployProjectToRailway } from '../lib/railwayClient';
import {
  buildWorkspaceBackupPayload,
  parseWorkspaceBackupPayload,
  type WorkspaceBackupFile,
} from '../lib/storage';
import type {
  ActivityLogEntry,
  AppSettings,
  BuildPreferences,
  GeneratedFile,
  GitHubConfig,
  PromptSnippet,
  QueuedJob,
  SecretEnvVar,
  WorkspaceCheckpoint,
  WorkspaceProject,
} from '../types/ai';

export type IdeWorkbenchTab =
  | 'preview'
  | 'checkpoints'
  | 'terminal'
  | 'api-tester'
  | 'launch-kit'
  | 'assets-vault';

interface IdeToolsModalProps {
  open: boolean;
  initialTab?: IdeWorkbenchTab;
  appName: string;
  files: Record<string, GeneratedFile>;
  checkpoints: WorkspaceCheckpoint[];
  envVars: SecretEnvVar[];
  buildPrefs: BuildPreferences;
  logs: ActivityLogEntry[];
  queuedJobs: QueuedJob[];
  settings: AppSettings;
  githubConfig: GitHubConfig;
  workspaces: WorkspaceProject[];
  snippets: PromptSnippet[];
  apkDownloadUrl?: string;
  railwayLiveUrl?: string;
  onClose: () => void;
  onAddFiles: (newFiles: GeneratedFile[]) => void;
  onSaveCheckpoint: (label: string) => void;
  onRestoreCheckpoint: (checkpointId: string) => void;
  onUpdateEnvVars: (next: SecretEnvVar[]) => void;
  onUpdateBuildPrefs: (patch: Partial<BuildPreferences>) => void;
  onSendErrorToFix: (consoleError: string) => void;
  onClearLogs: () => void;
  onResumeJobQueue: () => void;
  onRailwayLiveUrl: (url: string) => void;
  onAppendLog: (
    source: ActivityLogEntry['source'],
    level: ActivityLogEntry['level'],
    message: string
  ) => void;
  onImportBackup: (backup: WorkspaceBackupFile) => void;
  onOpenSettings: () => void;
  onOpenImageStudio?: () => void;
}

export function IdeToolsModal({
  open,
  initialTab = 'preview',
  appName,
  files,
  checkpoints,
  envVars,
  buildPrefs,
  logs,
  queuedJobs,
  settings,
  githubConfig,
  workspaces,
  snippets,
  apkDownloadUrl,
  railwayLiveUrl,
  onClose,
  onAddFiles,
  onSaveCheckpoint,
  onRestoreCheckpoint,
  onUpdateEnvVars,
  onUpdateBuildPrefs,
  onSendErrorToFix,
  onClearLogs,
  onResumeJobQueue,
  onRailwayLiveUrl,
  onAppendLog,
  onImportBackup,
  onOpenSettings,
  onOpenImageStudio,
}: IdeToolsModalProps) {
  const [tab, setTab] = useState<IdeWorkbenchTab>(initialTab);
  const [viewport, setViewport] = useState<'mobile' | 'tablet' | 'desktop'>('mobile');
  const [consoleLines, setConsoleLines] = useState<Array<{ level: string; text: string }>>([]);
  const [railwayStatus, setRailwayStatus] = useState<string>('');
  const [deployingRailway, setDeployingRailway] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // API Tester state
  const [apiMethod, setApiMethod] = useState<'GET' | 'POST' | 'PUT' | 'DELETE'>('GET');
  const [apiUrl, setApiUrl] = useState(railwayLiveUrl || 'https://httpbin.org/get');
  const [apiHeaders, setApiHeaders] = useState('{\n  "Content-Type": "application/json"\n}');
  const [apiBody, setApiBody] = useState('{\n  "ping": "clone-x-pro"\n}');
  const [apiResponse, setApiResponse] = useState<{ status: number; ms: number; body: string } | null>(null);
  const [apiLoading, setApiLoading] = useState(false);

  // Assets & Secret Vault inputs
  const [assetBg, setAssetBg] = useState('#0b0d12');
  const [assetAccent, setAssetAccent] = useState('#38bdf8');
  const [assetMono, setAssetMono] = useState(appName.slice(0, 2).toUpperCase() || 'CX');
  const [envKey, setEnvKey] = useState('');
  const [envVal, setEnvVal] = useState('');
  const [includeBackupSecrets, setIncludeBackupSecrets] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (railwayLiveUrl && apiUrl === 'https://httpbin.org/get') {
      setApiUrl(railwayLiveUrl);
    }
  }, [railwayLiveUrl, apiUrl]);

  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (ev.data && typeof ev.data === 'object' && ev.data.type === 'cx-preview-log') {
        setConsoleLines((prev) => [
          ...prev.slice(-24),
          { level: String(ev.data.level || 'info'), text: String(ev.data.text || '') },
        ]);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const previewHtml = useMemo(() => buildSandboxedPreviewHtml(files, appName), [files, appName]);
  const depHealth = useMemo(() => validateProjectDependencies(files), [files]);
  const apkReport = useMemo(
    () => analyzeApkOptimization(files, buildPrefs.enableProguardOptimization),
    [files, buildPrefs.enableProguardOptimization]
  );

  const launchKit = useMemo(
    () =>
      generateGrowthLaunchKit({
        appName,
        stackLabel: settings.targetStack,
        apkUrl: apkDownloadUrl,
        liveUrl: railwayLiveUrl,
      }),
    [appName, settings.targetStack, apkDownloadUrl, railwayLiveUrl]
  );

  const qrSvgMarkup = useMemo(() => {
    const url =
      apkDownloadUrl ||
      railwayLiveUrl ||
      (githubConfig.username && githubConfig.repo
        ? `https://github.com/${githubConfig.username}/${githubConfig.repo}/releases`
        : 'https://github.com/akashtyagi534-tech/clone-x-pro/releases');
    return { url, svg: renderQrSvg(url, 152) };
  }, [apkDownloadUrl, railwayLiveUrl, githubConfig.username, githubConfig.repo]);

  if (!open) return null;

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(id);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadZip = async () => {
    const blob = await exportFilesAsZipBlob(files);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(appName || 'clone-x-project').replace(/[^a-z0-9-_]+/gi, '_')}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    onAppendLog('APK', 'success', `Exported ${Object.keys(files).length} files as ZIP archive.`);
  };

  const handleDeployRailway = async () => {
    setDeployingRailway(true);
    setRailwayStatus('Starting Railway deployment…');
    try {
      const repoSlug =
        githubConfig.username.trim() && githubConfig.repo.trim()
          ? `${githubConfig.username.trim()}/${githubConfig.repo.trim()}`
          : undefined;
      const res = await deployProjectToRailway({
        config: settings.railway,
        repoSlug,
        onStatus: (phase, detail) => {
          const msg = `${phase}: ${detail}`;
          setRailwayStatus(msg);
          onAppendLog('Railway', 'info', msg);
        },
      });
      onRailwayLiveUrl(res.liveUrl);
      setRailwayStatus(`Online: ${res.liveUrl}`);
      onAppendLog('Railway', 'success', `Deployed live to ${res.liveUrl}`);
    } catch (err) {
      const msg = (err as Error).message || 'Railway deploy failed';
      setRailwayStatus(msg);
      onAppendLog('Railway', 'error', msg);
    } finally {
      setDeployingRailway(false);
    }
  };

  const handleSendApiRequest = async () => {
    setApiLoading(true);
    const t0 = Date.now();
    try {
      const parsedHeaders = JSON.parse(apiHeaders || '{}') as Record<string, string>;
      const res = await fetch(apiUrl.trim(), {
        method: apiMethod,
        headers: parsedHeaders,
        body: apiMethod !== 'GET' && apiMethod !== 'DELETE' ? apiBody : undefined,
      });
      const text = await res.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // Plain text response
      }
      setApiResponse({ status: res.status, ms: Date.now() - t0, body: formatted.slice(0, 6000) });
    } catch (err) {
      setApiResponse({
        status: 0,
        ms: Date.now() - t0,
        body: (err as Error).message || 'Request failed',
      });
    } finally {
      setApiLoading(false);
    }
  };

  const latestErrorLine = [...consoleLines].reverse().find((l) => l.level === 'error');

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div
        className="cx-sheet"
        style={{ height: 'min(92dvh, 840px)', maxWidth: 820 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cx-sheet-handle" />
        <div className="cx-sheet-header">
          <div>
            <h2 className="cx-sheet-title">IDE Workbench · Preview, Deploy &amp; Growth</h2>
            <div className="cx-mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {appName} · {Object.keys(files).length} files · {checkpoints.length} checkpoints
            </div>
          </div>
          <button
            type="button"
            className="cx-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
            aria-label="Close IDE Workbench"
          >
            <X size={16} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="cx-chips-row">
          {(
            [
              { id: 'preview', label: 'Preview', icon: Eye },
              { id: 'checkpoints', label: 'Checkpoints', icon: History },
              { id: 'terminal', label: 'Terminal', icon: Terminal },
              { id: 'api-tester', label: 'API Tester', icon: Send },
              { id: 'launch-kit', label: 'Launch Kit', icon: Megaphone },
              { id: 'assets-vault', label: 'Assets & Vault', icon: Shield },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`cx-chip ${tab === item.id ? 'active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                <Icon size={12} /> {item.label}
              </button>
            );
          })}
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
          {/* TAB 1: SANDBOXED LIVE PREVIEW + RAILWAY + QR */}
          {tab === 'preview' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    className={`cx-chip ${viewport === 'mobile' ? 'active' : ''}`}
                    onClick={() => setViewport('mobile')}
                  >
                    <Smartphone size={11} /> Mobile
                  </button>
                  <button
                    type="button"
                    className={`cx-chip ${viewport === 'tablet' ? 'active' : ''}`}
                    onClick={() => setViewport('tablet')}
                  >
                    <Tablet size={11} /> Tablet
                  </button>
                  <button
                    type="button"
                    className={`cx-chip ${viewport === 'desktop' ? 'active' : ''}`}
                    onClick={() => setViewport('desktop')}
                  >
                    <Monitor size={11} /> Desktop
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    style={{ padding: '5px 9px', fontSize: 11.5 }}
                    onClick={() => void handleDownloadZip()}
                    disabled={Object.keys(files).length === 0}
                  >
                    <Download size={12} /> Download ZIP
                  </button>
                  <button
                    type="button"
                    className="cx-primary-btn"
                    style={{ padding: '5px 10px', fontSize: 11.5 }}
                    disabled={deployingRailway}
                    onClick={() => void handleDeployRailway()}
                  >
                    <Cloud size={12} /> {deployingRailway ? 'Deploying…' : 'Deploy to Railway'}
                  </button>
                </div>
              </div>

              {railwayStatus && (
                <div
                  className="cx-badge connected"
                  style={{ whiteSpace: 'normal', padding: '6px 10px', justifyContent: 'space-between' }}
                >
                  <span>{railwayStatus}</span>
                  {!settings.railway.token && (
                    <button type="button" className="cx-copy-btn" onClick={onOpenSettings}>
                      Railway Token
                    </button>
                  )}
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 12,
                  padding: 10,
                  minHeight: 330,
                }}
              >
                <iframe
                  title="Clone X Pro Sandboxed Preview"
                  sandbox="allow-scripts allow-forms"
                  srcDoc={previewHtml}
                  style={{
                    width:
                      viewport === 'mobile' ? 350 : viewport === 'tablet' ? 620 : '100%',
                    maxWidth: '100%',
                    height: 360,
                    border: '1px solid var(--border-strong)',
                    borderRadius: viewport === 'mobile' ? 20 : 10,
                    background: '#0b0d12',
                  }}
                />
              </div>

              {/* Console Catcher Bar */}
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div className="cx-mono" style={{ fontSize: 11, color: latestErrorLine ? '#f87171' : 'var(--text-secondary)', flex: 1 }}>
                  {latestErrorLine
                    ? `Console Error: ${latestErrorLine.text}`
                    : consoleLines[consoleLines.length - 1]?.text || 'Console catcher clean (0 errors)'}
                </div>
                {latestErrorLine && (
                  <button
                    type="button"
                    className="cx-primary-btn"
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={() => {
                      onClose();
                      onSendErrorToFix(latestErrorLine.text);
                    }}
                  >
                    <Wrench size={11} /> Send Error to Fix
                  </button>
                )}
              </div>
            </>
          )}

          {/* TAB 2: CHECKPOINTS & WORKSPACE JSON BACKUP */}
          {tab === 'checkpoints' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  Auto-Checkpoints &amp; 1-Tap Rollback
                </div>
                <button
                  type="button"
                  className="cx-primary-btn"
                  style={{ padding: '6px 11px', fontSize: 12 }}
                  onClick={() => onSaveCheckpoint(`Manual checkpoint (${new Date().toLocaleTimeString()})`)}
                  disabled={Object.keys(files).length === 0}
                >
                  <Plus size={13} /> Save Snapshot Now
                </button>
              </div>

              {checkpoints.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5, background: 'var(--bg-canvas)', borderRadius: 10 }}>
                  Snapshots are captured automatically before every 11-Agent / Clone rebuild so you can rollback in one tap.
                </div>
              ) : (
                checkpoints.map((cp) => (
                  <div
                    key={cp.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: 10,
                      borderRadius: 10,
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 600 }}>{cp.label}</div>
                      <div className="cx-mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {cp.fileCount} files · {new Date(cp.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="cx-secondary-btn"
                      style={{ padding: '5px 10px', fontSize: 11.5 }}
                      onClick={() => onRestoreCheckpoint(cp.id)}
                    >
                      <RotateCcw size={12} /> Rollback
                    </button>
                  </div>
                ))
              )}

              {/* One-Tap Full Workspace Backup (.json) */}
              <div
                style={{
                  marginTop: 6,
                  padding: 12,
                  borderRadius: 12,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 9,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  Full Workspace Backup (.json Export / Import)
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={includeBackupSecrets}
                    onChange={(e) => setIncludeBackupSecrets(e.target.checked)}
                  />
                  <span>Include API keys / Vault secrets in export (off = redacted safely)</span>
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    onClick={() => {
                      const json = buildWorkspaceBackupPayload({
                        workspaces,
                        snippets,
                        settings,
                        includeSecrets: includeBackupSecrets,
                      });
                      const blob = new Blob([json], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `clonex-pro-backup-${new Date().toISOString().slice(0, 10)}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setBackupMessage('Exported complete workspace JSON backup cleanly.');
                    }}
                  >
                    <Download size={13} /> Export Full Backup
                  </button>

                  <label className="cx-secondary-btn" style={{ cursor: 'pointer' }}>
                    <Upload size={13} /> Import Backup JSON
                    <input
                      type="file"
                      accept=".json"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        void file.text().then((txt) => {
                          try {
                            const parsed = parseWorkspaceBackupPayload(txt);
                            onImportBackup(parsed);
                            setBackupMessage(`Imported ${parsed.workspaces.length} workspace(s)!`);
                          } catch (err) {
                            setBackupMessage((err as Error).message);
                          }
                        });
                      }}
                    />
                  </label>
                </div>
                {backupMessage && <div className="cx-badge connected">{backupMessage}</div>}
              </div>
            </>
          )}

          {/* TAB 3: LIVE ACTIVITY TERMINAL & OFFLINE BUILD QUEUE */}
          {tab === 'terminal' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Activity size={14} color="var(--accent-primary)" /> Live IDE Activity &amp; Job Queue
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    style={{ padding: '5px 9px', fontSize: 11.5 }}
                    onClick={onResumeJobQueue}
                  >
                    <Play size={12} /> Resume Queue ({queuedJobs.filter((j) => j.status === 'pending').length})
                  </button>
                  <button
                    type="button"
                    className="cx-copy-btn"
                    onClick={() =>
                      void copyText(
                        'logs',
                        logs
                          .map((l) => `[${new Date(l.timestamp).toLocaleTimeString()}] [${l.source}] ${l.message}`)
                          .join('\n')
                      )
                    }
                  >
                    {copiedKey === 'logs' ? <Check size={12} /> : <Copy size={12} />} Copy Logs
                  </button>
                  <button type="button" className="cx-copy-btn" onClick={onClearLogs}>
                    Clear
                  </button>
                </div>
              </div>

              {queuedJobs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Offline-First Job Queue
                  </div>
                  {queuedJobs.slice(0, 5).map((job) => (
                    <div
                      key={job.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '7px 10px',
                        borderRadius: 9,
                        background: 'var(--bg-canvas)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: 11.5,
                      }}
                    >
                      <span>{job.title}</span>
                      <span className="cx-pill pending">{job.status}</span>
                    </div>
                  ))}
                </div>
              )}

              <div
                className="cx-mono"
                style={{
                  flex: 1,
                  minHeight: 240,
                  maxHeight: 380,
                  overflowY: 'auto',
                  padding: 10,
                  borderRadius: 10,
                  background: 'var(--code-bg)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 11.5,
                  lineHeight: 1.55,
                  color: '#cbd5e1',
                }}
              >
                {logs.length === 0 ? (
                  <div style={{ color: '#64748b' }}>
                    [IDE] Waiting for AI failover, APK unpack, GitHub push, or Railway events…
                  </div>
                ) : (
                  logs.map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        color:
                          entry.level === 'error'
                            ? '#f87171'
                            : entry.level === 'warn'
                              ? '#fbbf24'
                              : entry.level === 'success'
                                ? '#34d399'
                                : '#cbd5e1',
                      }}
                    >
                      [{new Date(entry.timestamp).toLocaleTimeString()}] [{entry.source}] {entry.message}
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {/* TAB 4: BUILT-IN REST API TESTER (MINI POSTMAN) */}
          {tab === 'api-tester' && (
            <>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  className="cx-input cx-mono"
                  style={{ width: 98 }}
                  value={apiMethod}
                  onChange={(e) => setApiMethod(e.target.value as typeof apiMethod)}
                >
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="DELETE">DELETE</option>
                </select>
                <input
                  className="cx-input cx-mono"
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  placeholder="https://your-railway-service.up.railway.app/api/health"
                />
                <button
                  type="button"
                  className="cx-primary-btn"
                  disabled={apiLoading || !apiUrl.trim()}
                  onClick={() => void handleSendApiRequest()}
                >
                  <Send size={13} /> {apiLoading ? '…' : 'Send'}
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Headers JSON</span>
                  <textarea
                    className="cx-input cx-mono"
                    rows={4}
                    value={apiHeaders}
                    onChange={(e) => setApiHeaders(e.target.value)}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Body JSON</span>
                  <textarea
                    className="cx-input cx-mono"
                    rows={4}
                    value={apiBody}
                    onChange={(e) => setApiBody(e.target.value)}
                  />
                </label>
              </div>

              {apiResponse && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <span className={`cx-badge ${apiResponse.status >= 200 && apiResponse.status < 400 ? 'free' : 'danger'}`}>
                      HTTP {apiResponse.status}
                    </span>
                    <span className="cx-badge cx-mono">{apiResponse.ms} ms</span>
                  </div>
                  <pre
                    className="cx-mono"
                    style={{
                      margin: 0,
                      padding: 10,
                      borderRadius: 10,
                      background: 'var(--code-bg)',
                      border: '1px solid var(--border-subtle)',
                      color: '#e2e8f0',
                      fontSize: 11.5,
                      maxHeight: 240,
                      overflow: 'auto',
                    }}
                  >
                    {apiResponse.body}
                  </pre>
                </div>
              )}
            </>
          )}

          {/* TAB 5: YOUTUBE & REELS LAUNCH KIT + QR + PLAY STORE ASO */}
          {tab === 'launch-kit' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: 12,
                  borderRadius: 12,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{ borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border-strong)', background: '#fff' }}
                  dangerouslySetInnerHTML={{ __html: qrSvgMarkup.svg }}
                />
                <div style={{ flex: 1, minWidth: 180, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: 700 }}>
                    <QrCode size={15} color="var(--accent-primary)" /> APK / Preview QR Share
                  </div>
                  <div className="cx-mono" style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                    {qrSvgMarkup.url}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <a
                      href={launchKit.whatsappShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="cx-primary-btn"
                      style={{ textDecoration: 'none', padding: '6px 11px', fontSize: 11.5 }}
                    >
                      <Share2 size={12} /> Share to WhatsApp
                    </a>
                    <button
                      type="button"
                      className="cx-secondary-btn"
                      style={{ padding: '6px 10px', fontSize: 11.5 }}
                      onClick={() => void copyText('qrurl', qrSvgMarkup.url)}
                    >
                      {copiedKey === 'qrurl' ? <Check size={12} /> : <Copy size={12} />} Copy Link
                    </button>
                  </div>
                </div>
              </div>

              <div className="cx-ide-card">
                <div className="cx-ide-card-header">
                  <span>30s YouTube Shorts / Reels Script (Hindi / Hinglish / EN)</span>
                  <button
                    type="button"
                    className="cx-copy-btn"
                    onClick={() => void copyText('reels', launchKit.reelsScriptHiEn)}
                  >
                    {copiedKey === 'reels' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="cx-ide-card-body">{launchKit.reelsScriptHiEn}</div>
              </div>

              <div className="cx-ide-card">
                <div className="cx-ide-card-header">
                  <span>YouTube SEO + Thumbnail + Instagram Kit</span>
                  <button
                    type="button"
                    className="cx-copy-btn"
                    onClick={() =>
                      void copyText(
                        'yt',
                        `Title: ${launchKit.youtubeTitle}\n\n${launchKit.youtubeDescription}\n\nTags: ${launchKit.youtubeTags.join(', ')}\n\nThumbnail: ${launchKit.thumbnailConcept}\n\nInstagram:\n${launchKit.instagramCaption}`
                      )
                    }
                  >
                    {copiedKey === 'yt' ? 'Copied' : 'Copy All'}
                  </button>
                </div>
                <div className="cx-ide-card-body">
                  {`Title: ${launchKit.youtubeTitle}\nThumbnail: ${launchKit.thumbnailConcept}\nTags: ${launchKit.youtubeTags.join(', ')}\n\nIG Caption:\n${launchKit.instagramCaption}`}
                </div>
              </div>

              <div className="cx-ide-card">
                <div className="cx-ide-card-header">
                  <span>Play Store ASO Pack &amp; Data Safety Checklist</span>
                  <button
                    type="button"
                    className="cx-copy-btn"
                    onClick={() =>
                      void copyText(
                        'aso',
                        `App Title: ${launchKit.playStoreTitle}\nShort Desc: ${launchKit.playStoreShortDesc}\n\nFull Description:\n${launchKit.playStoreFullDesc}\n\nData Safety:\n- ${launchKit.dataSafetyChecklist.join('\n- ')}`
                      )
                    }
                  >
                    {copiedKey === 'aso' ? 'Copied' : 'Copy ASO'}
                  </button>
                </div>
                <div className="cx-ide-card-body">
                  {`Title (<=30): ${launchKit.playStoreTitle}\nShort (<=80): ${launchKit.playStoreShortDesc}\n\n${launchKit.playStoreFullDesc}\n\nData Safety:\n• ${launchKit.dataSafetyChecklist.join('\n• ')}`}
                </div>
              </div>
            </>
          )}

          {/* TAB 6: ASSETS STUDIO, VAULT, HEALTH CHECKER, APK ADVISOR & SEED DATA */}
          {tab === 'assets-vault' && (
            <>
              {/* Dependency Health & APK Optimization Advisor */}
              <div
                style={{
                  padding: 11,
                  borderRadius: 11,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <FileCheck2 size={14} color="var(--free-green-text)" /> Package Health &amp; APK Size Advisor
                  </span>
                  <span className={`cx-badge ${depHealth.ok ? 'free' : 'danger'}`}>
                    {depHealth.ok ? 'Deps Valid' : `${depHealth.issues.length} Issue(s)`}
                  </span>
                </div>
                <div className="cx-mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Source: {apkReport.totalSourceKB} KB · Est Universal APK: ~{apkReport.estimatedUniversalApkMB} MB → R8 Split: ~{apkReport.estimatedSplitApkMB} MB
                </div>
                {depHealth.issues.slice(0, 3).map((iss, idx) => (
                  <div key={idx} className={`cx-badge ${iss.severity === 'error' ? 'danger' : 'warn'}`} style={{ whiteSpace: 'normal' }}>
                    {iss.file}: {iss.message}
                  </div>
                ))}
                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`cx-chip ${buildPrefs.enableProguardOptimization ? 'free-active' : ''}`}
                    onClick={() => {
                      const nextVal = !buildPrefs.enableProguardOptimization;
                      onUpdateBuildPrefs({ enableProguardOptimization: nextVal });
                      if (nextVal) {
                        onAddFiles(generateProguardGradleSnippet(files));
                        onAppendLog('APK', 'success', 'Enabled R8/ProGuard shrinking & ABI split hints in build.gradle.');
                      }
                    }}
                  >
                    <Rocket size={11} /> ProGuard/R8 + ABI Splits: {buildPrefs.enableProguardOptimization ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Ecosystem Toggles: Firebase, AdMob, i18n, Crash Logger */}
              <div
                style={{
                  padding: 11,
                  borderRadius: 11,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>
                    Google / Growth / Safety Scaffold Injectors
                  </span>
                  <button
                    type="button"
                    className="cx-primary-btn"
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={() => {
                      const injected = scaffoldEcosystemAddons({
                        stack: settings.targetStack,
                        appName,
                        injectFirebase: true,
                        injectAdMob: true,
                        injectI18n: true,
                        injectCrashLogger: true,
                      });
                      onAddFiles(injected);
                      onAppendLog('APK', 'success', `Injected ${injected.length} ecosystem files.`);
                    }}
                  >
                    Inject Selected Now
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {(
                    [
                      { key: 'injectFirebase', label: 'Google / Firebase Auth+Firestore' },
                      { key: 'injectAdMob', label: 'AdMob + Privacy Policy' },
                      { key: 'injectI18n', label: 'EN / Hindi / Hinglish i18n' },
                      { key: 'injectCrashLogger', label: 'Client Crash Logger Hook' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`cx-chip ${buildPrefs[item.key] ? 'active' : ''}`}
                      onClick={() =>
                        onUpdateBuildPrefs({ [item.key]: !buildPrefs[item.key] })
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Asset Studio + Mock Seed Data */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div
                  style={{
                    padding: 10,
                    borderRadius: 11,
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Palette size={13} color="var(--accent-primary)" /> Asset Studio
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input type="color" value={assetBg} onChange={(e) => setAssetBg(e.target.value)} className="cx-color-input" />
                    <input type="color" value={assetAccent} onChange={(e) => setAssetAccent(e.target.value)} className="cx-color-input" />
                    <input
                      className="cx-input cx-mono"
                      style={{ padding: '4px 6px', fontSize: 11.5 }}
                      maxLength={3}
                      value={assetMono}
                      onChange={(e) => setAssetMono(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    style={{ fontSize: 11, padding: '6px 8px' }}
                    onClick={() => {
                      const generated = generateBrandAssets({
                        appName,
                        bgColor: assetBg,
                        accentColor: assetAccent,
                        monogram: assetMono,
                      });
                      onAddFiles(generated);
                      onAppendLog('APK', 'success', 'Generated icon.svg, splash.html & adaptive XML into workspace.');
                    }}
                  >
                    Generate Icon &amp; Splash
                  </button>
                  {onOpenImageStudio && (
                    <button
                      type="button"
                      className="cx-primary-btn"
                      style={{ fontSize: 11, padding: '6px 8px' }}
                      onClick={() => {
                        onClose();
                        onOpenImageStudio();
                      }}
                    >
                      Generate AI Image / Sprite
                    </button>
                  )}
                </div>

                <div
                  style={{
                    padding: 10,
                    borderRadius: 11,
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Database size={13} color="var(--free-green-text)" /> Mock Seed Data
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {(['ecommerce', 'dashboard', 'chat', 'directory'] as SeedPresetType[]).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="cx-chip"
                        style={{ padding: '3px 7px', fontSize: 10.5 }}
                        onClick={() => {
                          onAddFiles(generateMockSeedFiles(preset));
                          onAppendLog('APK', 'success', `Injected assets/seed_data.json (${preset}).`);
                        }}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Project Secret Vault (.env) */}
              <div
                style={{
                  padding: 11,
                  borderRadius: 11,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <KeyRound size={13} color="#fbbf24" /> Project Secret Vault (.env)
                  </span>
                  <button
                    type="button"
                    className="cx-copy-btn"
                    onClick={() => {
                      onAddFiles([generateEnvExampleFile(envVars)]);
                      onAppendLog('APK', 'success', 'Generated safe .env.example (secrets never hardcoded).');
                    }}
                  >
                    Emit .env.example
                  </button>
                </div>

                {envVars.map((v) => (
                  <div key={v.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11.5 }}>
                    <span className="cx-mono" style={{ fontWeight: 600 }}>{v.key}</span>
                    <span className="cx-mono" style={{ color: 'var(--text-muted)' }}>••••••••</span>
                    <button
                      type="button"
                      className="cx-icon-btn"
                      style={{ width: 26, height: 26, color: '#f87171' }}
                      onClick={() => onUpdateEnvVars(envVars.filter((item) => item.id !== v.id))}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}

                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="cx-input cx-mono"
                    placeholder="KEY (e.g. RAZORPAY_KEY)"
                    value={envKey}
                    onChange={(e) => setEnvKey(e.target.value)}
                  />
                  <input
                    className="cx-input cx-mono"
                    type="password"
                    placeholder="Secret Value"
                    value={envVal}
                    onChange={(e) => setEnvVal(e.target.value)}
                  />
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    onClick={() => {
                      if (!envKey.trim() || !envVal.trim()) return;
                      onUpdateEnvVars([
                        ...envVars,
                        { id: `env_${Date.now()}`, key: envKey.trim().toUpperCase(), value: envVal.trim() },
                      ]);
                      setEnvKey('');
                      setEnvVal('');
                    }}
                  >
                    Add
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
