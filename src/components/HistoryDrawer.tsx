import { useState } from 'react';
import {
  CopyPlus,
  Cpu,
  Download,
  FileCode2,
  LayoutGrid,
  MessageSquarePlus,
  Palette,
  Search,
  Settings,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { resolveThemeDisplayName } from '../lib/themes';
import type { ChatThread, ThemePreset } from '../types/ai';

interface HistoryDrawerProps {
  open: boolean;
  threads: ChatThread[];
  activeThreadId: string | null;
  connectedCount: number;
  totalProviders: number;
  themePreset: ThemePreset;
  liveFilesCount: number;
  onClose: () => void;
  onNewChat: () => void;
  onSelectThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  onOpenConnect: () => void;
  onOpenSettings: () => void;
  onOpenThemeStudio: () => void;
  onOpenLiveFiles: () => void;
  onStartAgentBuild: () => void;
  onStartCloneApp: () => void;
  onOpenAccounts: () => void;
}

export function HistoryDrawer({
  open,
  threads,
  activeThreadId,
  connectedCount,
  totalProviders,
  themePreset,
  liveFilesCount,
  onClose,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onOpenConnect,
  onOpenSettings,
  onOpenThemeStudio,
  onOpenLiveFiles,
  onStartAgentBuild,
  onStartCloneApp,
  onOpenAccounts,
}: HistoryDrawerProps) {
  const [search, setSearch] = useState('');
  const [gridOpen, setGridOpen] = useState(false);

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

  const themeLabel = resolveThemeDisplayName(themePreset);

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
            <span style={{ fontWeight: 700, fontSize: 15 }}>Sessions</span>
            <span className="cx-badge connected cx-mono">v1.6</span>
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
            <MessageSquarePlus size={16} /> New Session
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
              placeholder="Search local sessions..."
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
              No saved sessions yet. Conversations are persisted locally on device.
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
                    title="Delete session"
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

        {/* Grid Launcher Popover inside Drawer */}
        {gridOpen && (
          <div
            style={{
              margin: '0 10px 8px',
              padding: 10,
              borderRadius: 12,
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-strong)',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
            }}
          >
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ fontSize: 11.5, padding: '7px 8px' }}
              onClick={() => {
                setGridOpen(false);
                onClose();
                onStartAgentBuild();
              }}
            >
              <Cpu size={13} color="#38bdf8" /> 11-Agent
            </button>
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ fontSize: 11.5, padding: '7px 8px' }}
              onClick={() => {
                setGridOpen(false);
                onClose();
                onStartCloneApp();
              }}
            >
              <CopyPlus size={13} color="#a78bfa" /> Clone App
            </button>
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ fontSize: 11.5, padding: '7px 8px' }}
              onClick={() => {
                setGridOpen(false);
                onClose();
                onOpenLiveFiles();
              }}
            >
              <FileCode2 size={13} color="#34d399" /> Files ({liveFilesCount})
            </button>
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ fontSize: 11.5, padding: '7px 8px' }}
              onClick={() => {
                setGridOpen(false);
                onClose();
                onOpenConnect();
              }}
            >
              <Zap size={13} color="#fbbf24" /> {totalProviders} AI
            </button>
          </div>
        )}

        {/* Bottom Quick-Dock Bar (Gear · Palette · Grid · Avatars + Accounts) */}
        <div
          style={{
            padding: '10px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', padding: '0 4px' }}>
            <span>Theme: {themeLabel}</span>
            <span>{connectedCount} ready</span>
          </div>

          <div className="cx-dock-bar">
            <button
              type="button"
              className="cx-dock-icon"
              title="Settings & GitHub PAT"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
            >
              <Settings size={16} />
            </button>
            <button
              type="button"
              className="cx-dock-icon"
              title={`Theme Studio (${themeLabel})`}
              aria-label="Open Theme Studio"
              onClick={() => {
                onClose();
                onOpenThemeStudio();
              }}
            >
              <Palette size={16} color="var(--accent-primary)" />
            </button>
            <button
              type="button"
              className={`cx-dock-icon ${gridOpen ? 'active' : ''}`}
              title="11-Agent Pipeline, Clone App & Live Files"
              onClick={() => setGridOpen((g) => !g)}
            >
              <LayoutGrid size={16} />
            </button>

            <button
              type="button"
              className="cx-accounts-pill"
              onClick={() => {
                onClose();
                onOpenAccounts();
              }}
            >
              <span className="cx-avatar-stack">
                <span className="cx-mini-avatar" style={{ background: '#10b981' }}>P</span>
                <span className="cx-mini-avatar" style={{ background: '#38bdf8' }}>G</span>
                <span className="cx-mini-avatar" style={{ background: '#818cf8' }}>O</span>
              </span>
              <span>Accounts</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
