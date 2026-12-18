import { useEffect, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { renderMarkdownHtml } from '../lib/markdown';
import type { OtaReleaseInfo } from '../lib/githubClient';

interface AppUpdaterPlugin {
  downloadAndInstallApk(options: {
    url: string;
    fileName?: string;
  }): Promise<{ status: 'installer_launched' | 'permission_required'; filePath?: string }>;
  installCachedApk(): Promise<{ status: 'installer_launched' | 'permission_required'; filePath?: string }>;
  cancelDownload(): Promise<void>;
  addListener(
    eventName: 'apkDownloadProgress',
    cb: (data: {
      percent: number;
      downloadedBytes: number;
      totalBytes: number;
      phase: 'downloading' | 'verifying' | 'error';
    }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

interface UpdateModalProps {
  open: boolean;
  currentVersion: string;
  release: OtaReleaseInfo | null;
  onClose: () => void;
  onDismissForever: () => void;
}

function formatMb(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal({
  open,
  currentVersion,
  release,
  onClose,
  onDismissForever,
}: UpdateModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [percent, setPercent] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [phase, setPhase] = useState<string>('');
  const [needsPerm, setNeedsPerm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setDownloading(false);
      setPercent(0);
      setErrorMsg(null);
      setNeedsPerm(false);
      setPhase('');
    }
  }, [open]);

  if (!open || !release) return null;

  const isNative = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AppUpdater');
  const cleanNotesHtml = renderMarkdownHtml(
    release.releaseNotes ||
      '- Stability fixes, neural voice upgrade, faster live SSE streaming, and signed APK update.'
  );

  const handleDownloadAndInstall = async () => {
    const apkUrl = release.apkUrl || release.releaseUrl;
    setErrorMsg(null);
    setNeedsPerm(false);

    if (!isNative || !release.apkUrl) {
      window.open(apkUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    setDownloading(true);
    setPercent(1);
    setPhase('Connecting to GitHub Releases…');
    let listener: { remove: () => Promise<void> } | null = null;

    try {
      listener = await AppUpdater.addListener('apkDownloadProgress', (ev) => {
        setPercent(ev.percent || 0);
        setDownloadedBytes(ev.downloadedBytes || 0);
        setTotalBytes(ev.totalBytes || 0);
        if (ev.phase === 'downloading') {
          setPhase(
            ev.totalBytes > 0
              ? `Downloading APK (${formatMb(ev.downloadedBytes)} / ${formatMb(ev.totalBytes)})…`
              : `Downloading APK (${formatMb(ev.downloadedBytes)})…`
          );
        } else if (ev.phase === 'verifying') {
          setPhase('Preparing Android package installer…');
        }
      });

      const res = await AppUpdater.downloadAndInstallApk({
        url: release.apkUrl,
        fileName: release.apkName || `CloneXPro-${release.latestVersion}.apk`,
      });

      if (res.status === 'permission_required') {
        setNeedsPerm(true);
        setPhase(
          'Enable "Allow from this source" in Android Settings, then tap Install Update.'
        );
      } else {
        setPhase('Installer opened — confirm update to keep all app data & projects.');
      }
    } catch (err) {
      setErrorMsg((err as Error).message || 'APK download failed');
    } finally {
      setDownloading(false);
      await listener?.remove().catch(() => {});
    }
  };

  const handleInstallCached = async () => {
    if (!isNative) return;
    setErrorMsg(null);
    try {
      const res = await AppUpdater.installCachedApk();
      if (res.status === 'installer_launched') {
        setNeedsPerm(false);
        setPhase('Android Package Installer opened cleanly.');
      }
    } catch {
      await handleDownloadAndInstall();
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 95,
        background: 'rgba(5, 8, 13, 0.78)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 460,
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-strong)',
          borderRadius: 16,
          overflow: 'hidden',
          boxShadow: '0 22px 64px rgba(0, 0, 0, 0.65)',
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '85vh',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '13px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'rgba(16, 185, 129, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Sparkles size={18} color="#34d399" />
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                Clone X Pro Update Available
              </div>
              <div className="cx-mono" style={{ fontSize: 11, color: '#6ee7b7' }}>
                v{currentVersion.replace(/^v/i, '')} → {release.latestVersion}
                {release.apkSizeBytes ? ` · ${formatMb(release.apkSizeBytes)}` : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="cx-icon-btn"
            onClick={onClose}
            aria-label="Close update dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 11px',
              borderRadius: 10,
              background: 'rgba(56, 189, 248, 0.09)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              fontSize: 11.5,
              color: '#bae6fd',
            }}
          >
            <ShieldCheck size={15} color="#38bdf8" style={{ flexShrink: 0 }} />
            <span>
              Signed update installs over your existing app without losing local chats or projects.
            </span>
          </div>

          <div>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: 'var(--text-secondary)',
                marginBottom: 6,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              What&apos;s New (Changelog)
            </div>
            <div
              className="cx-markdown"
              style={{
                padding: 12,
                borderRadius: 10,
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-subtle)',
                maxHeight: 210,
                overflowY: 'auto',
                fontSize: 12.5,
              }}
              dangerouslySetInnerHTML={{ __html: cleanNotesHtml }}
            />
          </div>

          {(downloading || percent > 0) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {phase || 'Downloading APK…'}
                </span>
                <span className="cx-mono" style={{ color: '#34d399', fontWeight: 700 }}>
                  {percent}%
                </span>
              </div>
              <div
                style={{
                  width: '100%',
                  height: 8,
                  borderRadius: 999,
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-subtle)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.max(4, percent)}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #38bdf8, #10b981)',
                    transition: 'width 0.18s ease',
                  }}
                />
              </div>
              {downloadedBytes > 0 && totalBytes > 0 && (
                <div className="cx-mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  {formatMb(downloadedBytes)} / {formatMb(totalBytes)}
                </div>
              )}
            </div>
          )}

          {needsPerm && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: 10,
                borderRadius: 10,
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                color: '#fcd34d',
                fontSize: 12,
              }}
            >
              <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
              <span>
                Please allow app installs from Clone X Pro in Settings, then tap{' '}
                <strong>Install Update Now</strong>.
              </span>
            </div>
          )}

          {errorMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: 10,
                borderRadius: 10,
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#fca5a5',
                fontSize: 12,
              }}
            >
              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '12px 16px',
            borderTop: '1px solid var(--border-subtle)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="cx-secondary-btn"
              onClick={onDismissForever}
              disabled={downloading}
              style={{ fontSize: 12 }}
            >
              Later
            </button>
            <a
              href={release.releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="cx-secondary-btn"
              style={{ fontSize: 12, textDecoration: 'none' }}
            >
              <ExternalLink size={12} /> Release
            </a>
          </div>

          {needsPerm ? (
            <button
              type="button"
              className="cx-primary-btn"
              onClick={() => void handleInstallCached()}
            >
              <Download size={14} /> Install Update Now
            </button>
          ) : (
            <button
              type="button"
              className="cx-primary-btn"
              disabled={downloading}
              onClick={() => void handleDownloadAndInstall()}
            >
              {downloading ? <RefreshCw size={14} className="cx-spin" /> : <Download size={14} />}
              <span>{downloading ? `Downloading ${percent}%` : 'Update & Install Now'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
