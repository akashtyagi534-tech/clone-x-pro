import { useMemo, useState } from 'react';
import {
  Check,
  Cloud,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  GitBranch,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import hljs from 'highlight.js/lib/common';
import { exportFilesAsZipBlob } from '../lib/devopsTools';
import type { GeneratedFile, GitHubConfig } from '../types/ai';

interface LiveFilesDrawerProps {
  open: boolean;
  files: Record<string, GeneratedFile>;
  githubConfig: GitHubConfig;
  pushing: boolean;
  pushStatus: string | null;
  onClose: () => void;
  onDeleteFile: (path: string) => void;
  onClearAll: () => void;
  onPushToGitHub: () => void;
  onOpenGitHubSettings: () => void;
  onOpenEditor: (path: string) => void;
  onOpenPreview: () => void;
  onOpenRailwayDeploy: () => void;
}

function detectLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    json: 'json',
    css: 'css',
    html: 'xml',
    xml: 'xml',
    yml: 'yaml',
    yaml: 'yaml',
    md: 'markdown',
    java: 'java',
    kt: 'kotlin',
    dart: 'dart',
    gradle: 'groovy',
    sh: 'bash',
    properties: 'properties',
  };
  return map[ext] || '';
}

export function LiveFilesDrawer({
  open,
  files,
  githubConfig,
  pushing,
  pushStatus,
  onClose,
  onDeleteFile,
  onClearAll,
  onPushToGitHub,
  onOpenGitHubSettings,
  onOpenEditor,
  onOpenPreview,
  onOpenRailwayDeploy,
}: LiveFilesDrawerProps) {
  const fileList = useMemo(
    () => Object.values(files).sort((a, b) => a.path.localeCompare(b.path)),
    [files]
  );
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [fileFilter, setFileFilter] = useState('');

  const visibleFiles = useMemo(() => {
    const query = fileFilter.trim().toLowerCase();
    if (!query) return fileList;
    return fileList.filter((f) => f.path.toLowerCase().includes(query));
  }, [fileList, fileFilter]);

  const activeFile = useMemo(() => {
    if (selectedPath && files[selectedPath]) return files[selectedPath];
    return fileList[0] || null;
  }, [selectedPath, files, fileList]);

  const highlightedHtml = useMemo(() => {
    if (!activeFile) return '';
    const lang = detectLanguage(activeFile.path);
    try {
      return lang && hljs.getLanguage(lang)
        ? hljs.highlight(activeFile.content, { language: lang }).value
        : hljs.highlightAuto(activeFile.content).value;
    } catch {
      return activeFile.content
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
    }
  }, [activeFile]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadFile = (file: GeneratedFile) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.path.split('/').pop() || 'file.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    const blob = await exportFilesAsZipBlob(files);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${githubConfig.repo || 'clone-x-pro'}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const githubReady = Boolean(
    githubConfig.username.trim() && githubConfig.repo.trim() && githubConfig.token.trim()
  );

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div className="cx-sheet cx-sheet--full" onClick={(e) => e.stopPropagation()}>
        <div className="cx-sheet-handle" />
        <div className="cx-sheet-header">
          <div>
            <h2 className="cx-sheet-title">Live Files ({fileList.length})</h2>
            <div className="cx-mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {githubConfig.username || 'owner'}/{githubConfig.repo || 'repo'} ·{' '}
              {githubConfig.branch || 'main'}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {githubReady ? (
              <button
                type="button"
                className="cx-primary-btn"
                style={{ padding: '6px 10px', fontSize: 11.5 }}
                disabled={pushing || fileList.length === 0}
                onClick={onPushToGitHub}
              >
                <UploadCloud size={14} />
                {pushing ? 'Pushing…' : 'Push to GitHub'}
              </button>
            ) : (
              <button
                type="button"
                className="cx-secondary-btn"
                style={{ padding: '6px 10px', fontSize: 11.5 }}
                onClick={() => {
                  onClose();
                  onOpenGitHubSettings();
                }}
              >
                <GitBranch size={13} /> Connect GitHub
              </button>
            )}
            <button
              type="button"
              className="cx-icon-btn"
              style={{ width: 32, height: 32 }}
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {pushStatus && (
          <div
            className="cx-mono"
            style={{
              padding: '7px 14px',
              fontSize: 11.5,
              color: '#38bdf8',
              background: 'rgba(56, 189, 248, 0.08)',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            {pushStatus}
          </div>
        )}

        {fileList.length === 0 ? (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 28,
              textAlign: 'center',
              gap: 10,
              color: 'var(--text-secondary)',
            }}
          >
            <FileCode2 size={32} color="#38bdf8" />
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
              No generated files in workspace yet
            </div>
            <div style={{ fontSize: 12.5, maxWidth: 360 }}>
              Switch the composer chip to <strong>11-Agent Build</strong> and describe an app to
              generate real code, Android config, CI workflows, and push directly to GitHub.
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Horizontal file tabs + bundle actions */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 12px',
                overflowX: 'auto',
                borderBottom: '1px solid var(--border-subtle)',
                background: 'var(--bg-elevated)',
              }}
            >
              <input
                className="cx-input"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Search files…"
                style={{ minWidth: 130, maxWidth: 180, padding: '5px 8px', fontSize: 11.5 }}
              />
              {visibleFiles.map((file) => {
                const isActive = activeFile?.path === file.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    className={`cx-chip cx-mono ${isActive ? 'active' : ''}`}
                    onClick={() => setSelectedPath(file.path)}
                  >
                    <FileCode2 size={11} />
                    <span>{file.path}</span>
                  </button>
                );
              })}
            </div>

            {activeFile && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 12px',
                    borderBottom: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      className="cx-mono"
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {activeFile.path}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {activeFile.agentName} · {activeFile.content.length} chars
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="cx-copy-btn"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      onClick={() => {
                        onClose();
                        onOpenEditor(activeFile.path);
                      }}
                    >
                      <Code2 size={12} /> Edit / Diff
                    </button>
                    <button type="button" className="cx-copy-btn" onClick={handleCopy}>
                      {copied ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                    <button
                      type="button"
                      className="cx-copy-btn"
                      onClick={() => handleDownloadFile(activeFile)}
                      title="Download file"
                    >
                      <Download size={12} />
                    </button>
                    <button
                      type="button"
                      className="cx-copy-btn"
                      style={{ color: '#f87171' }}
                      onClick={() => onDeleteFile(activeFile.path)}
                      title="Remove file"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                <pre
                  style={{
                    flex: 1,
                    margin: 0,
                    padding: 12,
                    overflow: 'auto',
                    background: 'var(--code-bg)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 12,
                    lineHeight: 1.55,
                  }}
                >
                  <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
                </pre>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                flexWrap: 'wrap',
                padding: '8px 12px',
                borderTop: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
              }}
            >
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="cx-secondary-btn"
                  style={{ padding: '6px 10px', fontSize: 11.5 }}
                  onClick={() => void handleDownloadZip()}
                >
                  <Download size={13} /> Download ZIP
                </button>
                <button
                  type="button"
                  className="cx-secondary-btn"
                  style={{ padding: '6px 10px', fontSize: 11.5 }}
                  onClick={() => {
                    onClose();
                    onOpenPreview();
                  }}
                >
                  <Eye size={13} /> Live Preview
                </button>
                <button
                  type="button"
                  className="cx-secondary-btn"
                  style={{ padding: '6px 10px', fontSize: 11.5 }}
                  onClick={() => {
                    onClose();
                    onOpenRailwayDeploy();
                  }}
                >
                  <Cloud size={13} /> Railway
                </button>
              </div>
              <button
                type="button"
                className="cx-secondary-btn"
                style={{ padding: '6px 10px', fontSize: 11.5, color: '#f87171' }}
                onClick={onClearAll}
              >
                <Trash2 size={13} /> Clear
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
