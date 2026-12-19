import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, Terminal, Trash2 } from 'lucide-react';
import {
  filterExecutionEvents,
  formatExecutionLine,
  type ExecutionEvent,
  type ExecutionFilter,
} from '../lib/executionStore';

interface ExecutionLogProps {
  open: boolean;
  onToggle: () => void;
  events: ExecutionEvent[];
  onClear: () => void;
}

const FILTERS: Array<{ id: ExecutionFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'errors', label: 'Errors' },
  { id: 'files', label: 'Files' },
  { id: 'network', label: 'Network' },
];

const STATUS_COLORS: Record<string, string> = {
  running: '#7dd3fc',
  ok: '#6ee7b7',
  warn: '#fcd34d',
  error: '#fca5a5',
};

/** Full-width live terminal for real execution events (no mock status text). */
export function ExecutionLog({ open, onToggle, events, onClear }: ExecutionLogProps) {
  const [filter, setFilter] = useState<ExecutionFilter>('all');
  const [copied, setCopied] = useState(false);

  const visible = useMemo(() => filterExecutionEvents(events, filter), [events, filter]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(visible.map(formatExecutionLine).join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      style={{
        borderTop: '1px solid var(--border-subtle)',
        background: 'rgba(8, 10, 15, 0.72)',
        fontSize: 11,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 8px',
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          className="cx-mono"
          onClick={onToggle}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            background: 'transparent',
            border: 'none',
            color: '#7dd3fc',
            fontWeight: 700,
            fontSize: 11,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          <Terminal size={12} /> Execution Log ({events.length})
          {open ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        </button>

        {open && (
          <>
            <div style={{ display: 'flex', gap: 4, marginLeft: 'auto', flexWrap: 'wrap' }}>
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`cx-chip ${filter === f.id ? 'active' : ''}`}
                  style={{ fontSize: 10, padding: '2px 7px' }}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
              <button
                type="button"
                className="cx-icon-btn"
                style={{ width: 24, height: 24 }}
                onClick={() => void handleCopy()}
                title="Copy visible log"
              >
                <Copy size={11} />
              </button>
              <button
                type="button"
                className="cx-icon-btn"
                style={{ width: 24, height: 24, color: '#f87171' }}
                onClick={onClear}
                title="Clear log"
              >
                <Trash2 size={11} />
              </button>
            </div>
          </>
        )}
      </div>

      {open && (
        <div
          className="cx-mono"
          style={{
            maxHeight: 170,
            overflowY: 'auto',
            overflowX: 'hidden',
            padding: '4px 8px 8px',
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
          }}
        >
          {visible.length === 0 ? (
            <span style={{ color: 'var(--text-muted)' }}>
              Koi event nahi - build ya chat chalane par real steps yahan aayenge.
            </span>
          ) : (
            visible.map((ev) => (
              <div
                key={ev.id}
                style={{
                  color: STATUS_COLORS[ev.status] || 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={formatExecutionLine(ev)}
              >
                {formatExecutionLine(ev)}
              </div>
            ))
          )}
        </div>
      )}
      {copied && (
        <div className="cx-mono" style={{ padding: '0 8px 5px', color: '#34d399' }}>
          Copied ✓
        </div>
      )}
    </div>
  );
}
