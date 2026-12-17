import { useEffect, useMemo, useState } from 'react';
import { Check, Code2, GitCompare, RotateCcw, X } from 'lucide-react';
import { computeLineDiff } from '../lib/devopsTools';
import type { GeneratedFile } from '../types/ai';

interface CodeEditorModalProps {
  open: boolean;
  files: Record<string, GeneratedFile>;
  initialPath: string | null;
  baselineFiles?: Record<string, GeneratedFile>;
  onClose: () => void;
  onSaveFile: (path: string, nextContent: string) => void;
}

export function CodeEditorModal({
  open,
  files,
  initialPath,
  baselineFiles = {},
  onClose,
  onSaveFile,
}: CodeEditorModalProps) {
  const filePaths = useMemo(() => Object.keys(files).sort(), [files]);
  const [selectedPath, setSelectedPath] = useState<string>(initialPath || filePaths[0] || '');
  const [mode, setMode] = useState<'edit' | 'diff'>('edit');
  const [draft, setDraft] = useState('');

  useEffect(() => {
    const target = (initialPath && files[initialPath] ? initialPath : filePaths[0]) || '';
    setSelectedPath(target);
    setDraft(files[target]?.content ?? '');
  }, [open, initialPath, files, filePaths]);

  const activeFile = selectedPath ? files[selectedPath] : undefined;
  const baselineContent =
    (selectedPath && baselineFiles[selectedPath]?.content) ??
    activeFile?.content ??
    '';

  const diffRows = useMemo(
    () => computeLineDiff(baselineContent, draft),
    [baselineContent, draft]
  );

  if (!open) return null;

  return (
    <div className="cx-center-backdrop" onClick={onClose}>
      <div
        className="cx-theme-modal"
        style={{ maxWidth: 680, height: 'min(90dvh, 800px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 15px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Code2 size={17} color="var(--accent-primary)" />
            <span style={{ fontWeight: 700, fontSize: 14.5 }}>
              In-App Code Editor &amp; Diff View
            </span>
          </div>
          <button
            type="button"
            className="cx-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
            aria-label="Close Editor"
          >
            <X size={16} />
          </button>
        </div>

        {/* File selector + Mode tabs */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 14px',
            borderBottom: '1px solid var(--border-subtle)',
            flexWrap: 'wrap',
          }}
        >
          <select
            className="cx-input cx-mono"
            style={{ flex: 1, minWidth: 160, padding: '6px 9px', fontSize: 12 }}
            value={selectedPath}
            onChange={(e) => {
              const p = e.target.value;
              setSelectedPath(p);
              setDraft(files[p]?.content ?? '');
            }}
          >
            {filePaths.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`cx-chip ${mode === 'edit' ? 'active' : ''}`}
              onClick={() => setMode('edit')}
            >
              <Code2 size={12} /> Edit
            </button>
            <button
              type="button"
              className={`cx-chip ${mode === 'diff' ? 'active' : ''}`}
              onClick={() => setMode('diff')}
            >
              <GitCompare size={12} /> Diff View
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: 'auto', padding: 12, background: 'var(--code-bg)' }}>
          {!activeFile ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
              No files in workspace yet. Run the 11-Agent Build first.
            </div>
          ) : mode === 'edit' ? (
            <textarea
              className="cx-mono"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false}
              style={{
                width: '100%',
                height: '100%',
                minHeight: 360,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: '#e2e8f0',
                fontSize: 12,
                lineHeight: 1.55,
                resize: 'none',
              }}
            />
          ) : (
            <div className="cx-mono" style={{ fontSize: 11.5, lineHeight: 1.55 }}>
              {diffRows.map((row, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '1px 6px',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                    background:
                      row.type === 'add'
                        ? 'rgba(16, 185, 129, 0.16)'
                        : row.type === 'remove'
                          ? 'rgba(239, 68, 68, 0.18)'
                          : 'transparent',
                    color:
                      row.type === 'add'
                        ? '#6ee7b7'
                        : row.type === 'remove'
                          ? '#fca5a5'
                          : '#94a3b8',
                  }}
                >
                  {row.type === 'add' ? '+ ' : row.type === 'remove' ? '- ' : '  '}
                  {row.text}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Accept / Reject */}
        {activeFile && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '10px 14px',
              borderTop: '1px solid var(--border-subtle)',
              background: 'var(--bg-panel)',
            }}
          >
            <button
              type="button"
              className="cx-secondary-btn"
              onClick={() => {
                setDraft(baselineContent);
                onSaveFile(activeFile.path, baselineContent);
              }}
            >
              <RotateCcw size={13} /> Reject Changes
            </button>
            <button
              type="button"
              className="cx-primary-btn"
              onClick={() => {
                onSaveFile(activeFile.path, draft);
                onClose();
              }}
            >
              <Check size={14} /> Accept &amp; Save
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
