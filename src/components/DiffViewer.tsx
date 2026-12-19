import { Check, RotateCcw } from 'lucide-react';
import type { SelfUpgradeFileDiff } from '../types/ai';

interface DiffViewerProps {
  diffs: SelfUpgradeFileDiff[];
  onAcceptFile?: (path: string) => void;
  onRevertFile?: (path: string) => void;
  onAcceptAll?: () => void;
}

/** Line-level unified diff with one-click Accept All / Accept File / Revert File. */
export function DiffViewer({ diffs, onAcceptFile, onRevertFile, onAcceptAll }: DiffViewerProps) {
  if (!diffs || diffs.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {onAcceptAll && (
        <button
          type="button"
          className="cx-primary-btn"
          style={{ alignSelf: 'flex-start', fontSize: 11.5, padding: '5px 10px' }}
          onClick={onAcceptAll}
        >
          <Check size={12} /> Accept All
        </button>
      )}
      {diffs.map((diff) => (
        <div
          key={diff.path}
          style={{
            borderRadius: 8,
            overflow: 'hidden',
            border: '1px solid var(--border-subtle)',
            background: '#06090f',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              padding: '4px 8px',
              fontSize: 11,
              background: 'var(--code-header-bg)',
              borderBottom: '1px solid var(--border-subtle)',
              flexWrap: 'wrap',
            }}
          >
            <span className="cx-mono" style={{ color: 'var(--accent-primary)' }}>
              {diff.path}
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              {onAcceptFile && (
                <button
                  type="button"
                  className="cx-chip"
                  style={{ fontSize: 10, padding: '1px 6px' }}
                  onClick={() => onAcceptFile(diff.path)}
                >
                  <Check size={10} /> Accept
                </button>
              )}
              {onRevertFile && (
                <button
                  type="button"
                  className="cx-chip"
                  style={{ fontSize: 10, padding: '1px 6px', color: '#f87171' }}
                  onClick={() => onRevertFile(diff.path)}
                >
                  <RotateCcw size={10} /> Revert
                </button>
              )}
            </div>
          </div>
          <div className="cx-mono" style={{ maxHeight: 170, overflowY: 'auto', fontSize: 10.5 }}>
            {diff.lines.map((line, idx) => (
              <div
                key={idx}
                style={{
                  padding: '1px 8px',
                  whiteSpace: 'pre',
                  overflowX: 'auto',
                  background:
                    line.type === 'add'
                      ? 'rgba(16, 185, 129, 0.16)'
                      : line.type === 'remove'
                        ? 'rgba(239, 68, 68, 0.16)'
                        : 'transparent',
                  color:
                    line.type === 'add'
                      ? '#6ee7b7'
                      : line.type === 'remove'
                        ? '#fca5a5'
                        : '#94a3b8',
                }}
              >
                {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
                {line.text}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
