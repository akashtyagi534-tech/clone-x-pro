import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CopyPlus,
  Cpu,
  Download,
  FileCode2,
  FolderKanban,
  LayoutGrid,
  MessageSquarePlus,
  Palette,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { resolveThemeDisplayName } from '../lib/themes';
import type { ChatThread, ThemePreset, WorkspaceProject } from '../types/ai';

interface HistoryDrawerProps {
  open: boolean;
  workspaces: WorkspaceProject[];
  activeWorkspaceId: string;
  threads: ChatThread[];
  activeThreadId: string | null;
  connectedCount: number;
  totalProviders: number;
  themePreset: ThemePreset;
  liveFilesCount: number;
  onClose: () => void;
  onSwitchWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (name: string) => void;
  onNewChat: () => void;
  onSelectThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  onOpenConnect: () => void;
  onOpenSettings: () => void;
  onOpenThemeStudio: () => void;
  onOpenLiveFiles: () => void;
  onOpenWorkbench: () => void;
  onStartAgentBuild: () => void;
  onStartCloneApp: () => void;
  onOpenAccounts: () => void;
}

export function HistoryDrawer({
  open,
  workspaces,
  activeWorkspaceId,
  threads,
  activeThreadId,
  connectedCount,
  totalProviders,
  themePreset,
  liveFilesCount,
  onClose,
  onSwitchWorkspace,
  onCreateWorkspace,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onOpenConnect,
  onOpenSettings,
  onOpenThemeStudio,
  onOpenLiveFiles,
  onOpenWorkbench,
  onStartAgentBuild,
  onStartCloneApp,
  onOpenAccounts,
}: HistoryDrawerProps) {
  const [search, setSearch] = useState('');
  const [gridOpen, setGridOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [generalOpen, setGeneralOpen] = useState(true);

  if (!open) return null;

  const filtered = threads.filter((t) =>
    t.title.toLowerCase().includes(search.trim().toLowerCase())
  );

  const projectThreads = filtered.filter(
    (t) =>
      t.title.startsWith('11-Agent:') ||
      t.title.startsWith('Clone:') ||
      t.title.startsWith('Fix:') ||
      t.messages.some((m) => m.mode === 'agent-pipeline' || m.mode === 'clone-app' || Boolean(m.agentSteps?.length))
  );
  const projectIds = new Set(projectThreads.map((t) => t.id));
  const generalThreads = filtered.filter((t) => !projectIds.has(t.id));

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
            <span style={{ fontWeight: 700, fontSize: 15 }}>Workspaces</span>
            <span className="cx-badge connected cx-mono">v6.7</span>
          </div>
          <button type="button" className="cx-icon-btn" onClick={onClose} aria-label="Close drawer">
            <X size={16} />
          </button>
        </div>

        {/* Multi-Project Workspace Switcher */}
        <div
          style={{
            padding: '10px 12px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            background: 'rgba(255, 255, 255, 0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>
            <FolderKanban size={12} color="var(--accent-primary)" /> Project Workspace
          </div>
          <select
            className="cx-input"
            style={{ padding: '6px 8px', fontSize: 12 }}
            value={activeWorkspaceId}
            onChange={(e) => onSwitchWorkspace(e.target.value)}
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name} ({Object.keys(ws.liveFiles).length} files · {ws.threads.length} chats)
              </option>
            ))}
          </select>
          <div style={{ display: 'flex', gap: 5 }}>
            <input
              className="cx-input"
              style={{ padding: '5px 8px', fontSize: 11.5 }}
              placeholder="New isolated project name..."
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
            />
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ padding: '5px 9px', fontSize: 11.5 }}
              disabled={!newWsName.trim()}
              onClick={() => {
                onCreateWorkspace(newWsName.trim());
                setNewWsName('');
              }}
            >
              <Plus size={12} />
            </button>
          </div>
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
            <>
              {projectThreads.length > 0 && (
                <div style={{ marginBottom: 6 }}>
                  <button
                    type="button"
                    className="cx-section-toggle"
                    onClick={() => setProjectsOpen((v) => !v)}
                  >
                    <span>{`projects (${projectThreads.length})`}</span>
                    {projectsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  {projectsOpen &&
                    projectThreads.map((thread) => {
                      const active = thread.id === activeThreadId;
                      return (
                        <div
                          key={thread.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '8px 10px',
                            borderRadius: 10,
                            marginBottom: 4,
                            background: active ? 'var(--accent-soft)' : 'transparent',
                            border: active ? '1px solid var(--accent-soft-border)' : '1px solid transparent',
                            cursor: 'pointer',
                          }}
                          onClick={() => {
                            onSelectThread(thread.id);
                            onClose();
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: active ? 600 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
                    })}
                </div>
              )}

              <div>
                <button
                  type="button"
                  className="cx-section-toggle"
                  onClick={() => setGeneralOpen((v) => !v)}
                >
                  <span>{`General (${generalThreads.length})`}</span>
                  {generalOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>
                {generalOpen &&
                  generalThreads.map((thread) => {
                    const active = thread.id === activeThreadId;
                    return (
                      <div
                        key={thread.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '8px 10px',
                          borderRadius: 10,
                          marginBottom: 4,
                          background: active ? 'var(--accent-soft)' : 'transparent',
                          border: active ? '1px solid var(--accent-soft-border)' : '1px solid transparent',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          onSelectThread(thread.id);
                          onClose();
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: active ? 600 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
                  })}
              </div>
            </>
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
                onOpenWorkbench();
              }}
            >
              <Zap size={13} color="#fbbf24" /> IDE Studio
            </button>
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ fontSize: 11.5, padding: '7px 8px', gridColumn: 'span 2' }}
              onClick={() => {
                setGridOpen(false);
                onClose();
                onOpenConnect();
              }}
            >
              <Zap size={13} color="var(--free-green-text)" /> {totalProviders} AI Catalog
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
