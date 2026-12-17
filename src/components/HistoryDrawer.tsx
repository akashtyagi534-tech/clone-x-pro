import { useState } from 'react';
import {
  Download,
  MessageSquarePlus,
  Search,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { ChatThread } from '../types/ai';

interface HistoryDrawerProps {
  open: boolean;
  threads: ChatThread[];
  activeThreadId: string | null;
  connectedCount: number;
  totalProviders: number;
  onClose: () => void;
  onNewChat: () => void;
  onSelectThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  onOpenConnect: () => void;
}

export function HistoryDrawer({
  open,
  threads,
  activeThreadId,
  connectedCount,
  totalProviders,
  onClose,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onOpenConnect,
}: HistoryDrawerProps) {
  const [search, setSearch] = useState('');

  if (!open) return null;

  const filtered = threads.filter((t) =>
    t.title.toLowerCase().includes(search.trim().toLowerCase())
  );

  const exportThreadMarkdown = (thread: ChatThread) => {
    const md = thread.messages
      .map((m) => `### ${m.role === 'user' ? 'You' : m.providerName || 'Clone X Pro'}\n\n${m.content}`)
      .join('\n\n---\n\n');
    const blob = new Blob([`# ${thread.title}\n\n${md}`], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${thread.title.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40) || 'chat'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="cx-drawer-backdrop" onClick={onClose}>
      <aside className="cx-drawer" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 14px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 15 }}>Clone X Pro</span>
            <span className="cx-badge connected">v1.0</span>
          </div>
          <button type="button" className="cx-icon-btn" onClick={onClose} aria-label="Close drawer">
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className="cx-primary-btn"
            onClick={() => {
              onNewChat();
              onClose();
            }}
            style={{ width: '100%' }}
          >
            <MessageSquarePlus size={16} /> New Chat
          </button>

          <div style={{ position: 'relative' }}>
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
              placeholder="Search local history..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ paddingLeft: 32 }}
            />
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '4px 8px' }}>
          {filtered.length === 0 ? (
            <div
              style={{
                padding: '24px 12px',
                textAlign: 'center',
                color: 'var(--text-muted)',
                fontSize: 12.5,
              }}
            >
              No saved chats yet. Your conversations stay stored locally on device.
            </div>
          ) : (
            filtered.map((thread) => {
              const active = thread.id === activeThreadId;
              return (
                <div
                  key={thread.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '9px 10px',
                    borderRadius: 10,
                    marginBottom: 4,
                    background: active ? 'var(--bg-elevated)' : 'transparent',
                    border: active
                      ? '1px solid var(--border-strong)'
                      : '1px solid transparent',
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    onSelectThread(thread.id);
                    onClose();
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: active ? 600 : 500,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {thread.title}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {thread.messages.length} msgs
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cx-icon-btn"
                    style={{ width: 28, height: 28 }}
                    title="Export Markdown"
                    onClick={(e) => {
                      e.stopPropagation();
                      exportThreadMarkdown(thread);
                    }}
                  >
                    <Download size={13} />
                  </button>
                  <button
                    type="button"
                    className="cx-icon-btn"
                    style={{ width: 28, height: 28, color: '#f87171' }}
                    title="Delete chat"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteThread(thread.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div
          style={{
            padding: '12px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <button
            type="button"
            className="cx-secondary-btn"
            style={{ width: '100%', justifyContent: 'space-between' }}
            onClick={() => {
              onClose();
              onOpenConnect();
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Zap size={14} color="#34d399" /> Providers
            </span>
            <span className="cx-badge connected">
              {connectedCount} / {totalProviders}
            </span>
          </button>
        </div>
      </aside>
    </div>
  );
}
