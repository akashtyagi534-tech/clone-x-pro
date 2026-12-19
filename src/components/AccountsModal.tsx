import { useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  CheckCircle2,
  Cpu,
  GitBranch,
  LogOut,
  Settings,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import { testProviderConnection } from '../lib/aiClient';
import { isProviderConnected } from '../lib/catalog';
import { testGitHubConnection } from '../lib/githubClient';
import { testRailwayConnection } from '../lib/railwayClient';
import { DEFAULT_POLLINATIONS_MODEL, loadAllProviderUsage } from '../lib/storage';
import type {
  CatalogProvider,
  GitHubConfig,
  GoogleAccountProfile,
  ProviderConfig,
  RailwayConfig,
} from '../types/ai';

interface AccountsModalProps {
  open: boolean;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  activeProviderId: string;
  activeModelId: string;
  autoFallbackProviders: boolean;
  githubConfig: GitHubConfig;
  railwayConfig?: RailwayConfig;
  googleAccount?: GoogleAccountProfile | null;
  onOpenGoogleAuth?: () => void;
  onClose: () => void;
  onSwitchEngine: (providerId: string, modelId: string) => void;
  onOpenProviderSettings: (providerId: string) => void;
  onSignOutProvider: (providerId: string) => void;
  onToggleAutoFallback: (val: boolean) => void;
  onOpenGitHubSettings: () => void;
  onOpenHfHubBrowser?: () => void;
}

interface EngineCardDef {
  id: string;
  title: string;
  subtitle: string;
  defaultModel: string;
  tierLabel: string;
  accent: string;
  avatarText: string;
  icon: 'zap' | 'sparkles' | 'cpu' | 'terminal';
  canSignOut?: boolean;
  connectLabel?: string;
}

export function AccountsModal({
  open,
  providersById,
  configs,
  activeProviderId,
  autoFallbackProviders,
  githubConfig,
  railwayConfig,
  googleAccount = null,
  onOpenGoogleAuth,
  onClose,
  onSwitchEngine,
  onOpenProviderSettings,
  onSignOutProvider,
  onToggleAutoFallback,
  onOpenGitHubSettings,
  onOpenHfHubBrowser,
}: AccountsModalProps) {
  const [pings, setPings] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [routerTab, setRouterTab] = useState<
    'openrouter' | 'groq' | 'huggingface' | 'mistral' | 'nvidia' | 'opencode'
  >('openrouter');
  const [codexTab, setCodexTab] = useState<'openai' | 'github-copilot'>('openai');

  if (!open) return null;

  const dailyUsage = loadAllProviderUsage();

  const cards: EngineCardDef[] = [
    {
      id: 'pollinations',
      title: 'Free Keyless Engine',
      subtitle: 'Pollinations Live Auto • No Key Needed',
      defaultModel: configs.pollinations?.selectedModelId || DEFAULT_POLLINATIONS_MODEL,
      tierLabel: 'FREE',
      accent: '#10b981',
      avatarText: 'P',
      icon: 'zap',
      canSignOut: false,
    },
    {
      id: 'google',
      title: googleAccount ? `Google (${googleAccount.email})` : 'Google AI Studio / Gemini',
      subtitle: configs.google?.keys.length
        ? `${configs.google.keys[0].label || 'Saved Key'} (${configs.google.keys.length} key${configs.google.keys.length > 1 ? 's' : ''})`
        : configs.google?.authMode === 'sign_in' && configs.google?.oauthToken
          ? 'Connected via Google OAuth'
          : 'Gemini 2.5 Flash & Pro API key',
      defaultModel: configs.google?.selectedModelId || 'gemini-4-hydrogen',
      tierLabel: 'Free Tier',
      accent: '#38bdf8',
      avatarText: 'G',
      icon: 'sparkles',
      canSignOut: true,
    },
    {
      id: routerTab,
      title:
        routerTab === 'openrouter'
          ? 'OpenRouter (:free & Pro)'
          : routerTab === 'groq'
            ? 'Groq Cloud LPU'
            : routerTab === 'huggingface'
              ? 'Hugging Face Router (:fastest)'
              : routerTab === 'mistral'
                ? 'Mistral Studio API'
                : routerTab === 'nvidia'
                  ? 'NVIDIA NIM Serverless'
                  : 'OpenCode Zen',
      subtitle:
        configs[routerTab]?.selectedModelId ||
        (routerTab === 'openrouter'
          ? 'deepseek/deepseek-r1-0528:free'
          : routerTab === 'groq'
            ? 'llama-3.3-70b-versatile'
            : routerTab === 'huggingface'
              ? 'Qwen/Qwen2.5-Coder-32B-Instruct:fastest'
              : routerTab === 'mistral'
                ? 'codestral-latest'
                : routerTab === 'nvidia'
                  ? 'meta/llama-3.3-70b-instruct'
                  : 'big-pickle'),
      defaultModel:
        configs[routerTab]?.selectedModelId ||
        (routerTab === 'openrouter'
          ? 'deepseek/deepseek-r1-0528:free'
          : routerTab === 'groq'
            ? 'llama-3.3-70b-versatile'
            : routerTab === 'huggingface'
              ? 'Qwen/Qwen2.5-Coder-32B-Instruct:fastest'
              : routerTab === 'mistral'
                ? 'codestral-latest'
                : routerTab === 'nvidia'
                  ? 'meta/llama-3.3-70b-instruct'
                  : 'big-pickle'),
      tierLabel:
        routerTab === 'openrouter'
          ? ':free + Pro'
          : routerTab === 'huggingface'
            ? 'HF Router v1'
            : 'Free Tier Ready',
      accent: '#818cf8',
      avatarText: routerTab === 'huggingface' ? 'HF' : routerTab === 'mistral' ? 'MS' : 'OR',
      icon: 'cpu',
      canSignOut: true,
    },
    {
      id: codexTab,
      title: codexTab === 'openai' ? 'Codex / OpenAI' : 'GitHub Copilot',
      subtitle:
        codexTab === 'openai'
          ? 'OpenAI / Custom Codex-compatible endpoint'
          : 'GitHub Copilot OAuth / Token',
      defaultModel:
        configs[codexTab]?.selectedModelId ||
        providersById[codexTab]?.models[0]?.id ||
        'gpt-4o-mini',
      tierLabel: 'Pro / OAuth',
      accent: '#a855f7',
      avatarText: codexTab === 'openai' ? 'CX' : 'GH',
      icon: 'terminal',
      canSignOut: true,
      connectLabel: 'Connect / Install',
    },
  ];

  const handlePingProvider = async (providerId: string) => {
    const provider = providersById[providerId];
    if (!provider) return;
    setPingingId(providerId);
    const res = await testProviderConnection(provider, configs[providerId]);
    setPingingId(null);
    setPings((prev) => ({
      ...prev,
      [providerId]: {
        ok: res.ok,
        text: res.ok ? `${res.latencyMs}ms` : 'Offline',
      },
    }));
  };

  const handlePingGitHub = async () => {
    setPingingId('github');
    const started = Date.now();
    const res = await testGitHubConnection(githubConfig);
    setPingingId(null);
    setPings((prev) => ({
      ...prev,
      github: {
        ok: res.ok,
        text: res.ok ? `${Date.now() - started}ms` : 'Not ready',
      },
    }));
  };

  const railwayConnected = Boolean(
    railwayConfig?.token?.trim() && railwayConfig?.projectId?.trim()
  );

  const handlePingRailway = async () => {
    if (!railwayConfig) return;
    setPingingId('railway');
    const t0 = Date.now();
    const res = await testRailwayConnection(railwayConfig);
    setPingingId(null);
    setPings((prev) => ({
      ...prev,
      railway: { ok: res.ok, text: res.ok ? `${Date.now() - t0}ms` : 'Offline' },
    }));
  };

  const githubConnected = Boolean(
    githubConfig.token.trim() && githubConfig.username.trim() && githubConfig.repo.trim()
  );

  return (
    <div className="cx-center-backdrop" onClick={onClose}>
      <div className="cx-accounts-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Accounts & Engines</h2>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              Switch live AI brains or test latency without losing chat history
            </div>
          </div>
          <button
            type="button"
            className="cx-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {/* Auto-Fallback Banner */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'rgba(16, 185, 129, 0.05)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={15} color="#34d399" />
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>Auto-Fallback if Busy</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Silently rotates to next Ready account or starts live countdown
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {onOpenGoogleAuth && (
              <button
                type="button"
                className="cx-secondary-btn"
                style={{ padding: '4px 8px', fontSize: 11 }}
                onClick={() => {
                  onClose();
                  onOpenGoogleAuth();
                }}
              >
                {googleAccount ? 'Gmail Connected ✓' : 'Gmail Sign-In'}
              </button>
            )}
            <input
              type="checkbox"
              checked={autoFallbackProviders}
              onChange={(e) => onToggleAutoFallback(e.target.checked)}
            />
          </div>
        </div>

        {/* Stacked Engine & Account Cards */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {cards.map((card) => {
            const provider = providersById[card.id];
            const cfg = configs[card.id];
            const connected = provider ? isProviderConnected(provider, cfg) : false;
            const modelIssue = connected && Boolean(cfg?.lastModelError);
            const ready = connected && !modelIssue;
            const isActive = activeProviderId === card.id;
            const ping = pings[card.id];

            return (
              <div
                key={card.id}
                className={`cx-account-card ${isActive ? 'active' : ''}`}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ position: 'relative', flexShrink: 0 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        background: 'var(--bg-elevated)',
                        border: `1px solid ${card.accent}55`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 700,
                        fontSize: 12,
                        color: card.accent,
                      }}
                    >
                      {card.icon === 'zap' && <Zap size={16} />}
                      {card.icon === 'sparkles' && <Sparkles size={16} />}
                      {card.icon === 'cpu' && <Cpu size={16} />}
                      {card.icon === 'terminal' && <Terminal size={16} />}
                    </div>
                    <span
                      style={{
                        position: 'absolute',
                        right: -2,
                        bottom: -2,
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        border: '2px solid var(--bg-surface)',
                        background: modelIssue ? '#f59e0b' : ready ? '#10b981' : '#ef4444',
                      }}
                    />
                  </div>

                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{card.title}</span>
                      <span
                        className="cx-mono"
                        style={{
                          fontSize: 11,
                          color: modelIssue ? '#fbbf24' : ready ? '#34d399' : '#f87171',
                          fontWeight: 600,
                        }}
                      >
                        • {modelIssue ? 'Model issue · auto-healing' : ready ? 'Ready' : 'Not connected'}
                      </span>
                      <span className="cx-badge">{card.tierLabel}</span>
                      {dailyUsage[card.id] && (
                        <span className="cx-badge cx-mono" title="Requests & estimated tokens used today">
                          Today: {dailyUsage[card.id].requests} req · {(dailyUsage[card.id].tokens / 1000).toFixed(1)}k tok
                        </span>
                      )}
                      {isActive && ready && (
                        <span className="cx-badge connected">
                          <CheckCircle2 size={10} /> Active
                        </span>
                      )}
                    </div>

                    <div
                      className="cx-mono"
                      style={{
                        fontSize: 11,
                        color: 'var(--text-secondary)',
                        marginTop: 2,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {card.subtitle}
                    </div>
                  </div>
                </div>

                {/* Sub-switcher for OpenRouter/Groq/OpenCode or Codex/Copilot */}
                {(card.id === routerTab || card.id === codexTab) && (
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {card.id === routerTab &&
                      (['openrouter', 'groq', 'huggingface', 'mistral', 'nvidia', 'opencode'] as const).map((id) => (
                        <button
                          key={id}
                          type="button"
                          className={`cx-chip ${routerTab === id ? 'active' : ''}`}
                          style={{ padding: '3px 8px', fontSize: 10.5 }}
                          onClick={() => setRouterTab(id)}
                        >
                          {id === 'openrouter'
                            ? 'OpenRouter'
                            : id === 'groq'
                              ? 'Groq'
                              : id === 'huggingface'
                                ? 'HF Router'
                                : id === 'mistral'
                                  ? 'Mistral'
                                  : id === 'nvidia'
                                    ? 'NVIDIA NIM'
                                    : 'OpenCode'}
                        </button>
                      ))}
                    {card.id === codexTab &&
                      (['openai', 'github-copilot'] as const).map((id) => (
                        <button
                          key={id}
                          type="button"
                          className={`cx-chip ${codexTab === id ? 'active' : ''}`}
                          style={{ padding: '3px 8px', fontSize: 10.5 }}
                          onClick={() => setCodexTab(id)}
                        >
                          {id === 'openai' ? 'Codex / OpenAI' : 'GitHub Copilot'}
                        </button>
                      ))}
                  </div>
                )}

                {/* Card Actions */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {ready ? (
                    <button
                      type="button"
                      className="cx-primary-btn"
                      style={{ padding: '5px 10px', fontSize: 11.5 }}
                      disabled={isActive}
                      onClick={() => {
                        onSwitchEngine(card.id, card.defaultModel);
                        onClose();
                      }}
                    >
                      <ArrowRightLeft size={12} />
                      {isActive ? 'Current Brain' : 'Switch'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cx-violet-btn"
                      onClick={() => {
                        onClose();
                        onOpenProviderSettings(card.id);
                      }}
                    >
                      {card.connectLabel || 'Connect'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="cx-secondary-btn"
                    style={{ padding: '5px 10px', fontSize: 11.5 }}
                    onClick={() => {
                      onClose();
                      onOpenProviderSettings(card.id);
                    }}
                  >
                    <Settings size={12} /> Settings
                  </button>

                  <button
                    type="button"
                    className="cx-copy-btn cx-mono"
                    onClick={() => void handlePingProvider(card.id)}
                    disabled={pingingId === card.id}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    <Activity size={11} />
                    {pingingId === card.id
                      ? 'Ping…'
                      : ping
                        ? ping.text
                        : 'Ping'}
                  </button>

                  {ready && card.canSignOut && (
                    <button
                      type="button"
                      className="cx-copy-btn"
                      style={{ marginLeft: 'auto', color: '#fca5a5' }}
                      onClick={() => onSignOutProvider(card.id)}
                    >
                      <LogOut size={11} /> Sign out
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* GitHub Auto-Push Connected Card */}
          <div className="cx-account-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    background: 'var(--bg-elevated)',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#38bdf8',
                  }}
                >
                  <GitBranch size={17} />
                </div>
                <span
                  style={{
                    position: 'absolute',
                    right: -2,
                    bottom: -2,
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    border: '2px solid var(--bg-surface)',
                    background: githubConnected ? '#10b981' : '#ef4444',
                  }}
                />
              </div>

              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                    GitHub Auto-Push ({githubConfig.username || 'Not set'})
                  </span>
                  <span
                    className="cx-mono"
                    style={{
                      fontSize: 11,
                      color: githubConnected ? '#34d399' : '#f87171',
                      fontWeight: 600,
                    }}
                  >
                    • {githubConnected ? 'Ready' : 'Not connected'}
                  </span>
                </div>
                <div className="cx-mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {githubConfig.username}/{githubConfig.repo} ({githubConfig.branch || 'main'})
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className={githubConnected ? 'cx-secondary-btn' : 'cx-violet-btn'}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={() => {
                  onClose();
                  onOpenGitHubSettings();
                }}
              >
                <Settings size={12} /> {githubConnected ? 'Configure' : 'Connect PAT'}
              </button>
              {onOpenHfHubBrowser && (
                <button
                  type="button"
                  className="cx-secondary-btn"
                  style={{ padding: '5px 10px', fontSize: 11.5 }}
                  onClick={() => {
                    onClose();
                    onOpenHfHubBrowser();
                  }}
                >
                  Browse HF Hub / :free
                </button>
              )}
              <button
                type="button"
                className="cx-copy-btn cx-mono"
                onClick={() => void handlePingGitHub()}
                disabled={pingingId === 'github'}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <Activity size={11} />
                {pingingId === 'github'
                  ? 'Ping…'
                  : pings.github
                    ? pings.github.text
                    : 'Ping'}
              </button>
            </div>
          </div>

          {/* Railway Auto-Deploy Card */}
          <div className="cx-account-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 700 }}>Railway Cloud Deploy</span>
                  <span
                    className="cx-mono"
                    style={{
                      fontSize: 11,
                      color: railwayConnected ? '#34d399' : '#f87171',
                      fontWeight: 600,
                    }}
                  >
                    • {railwayConnected ? 'Ready' : 'Not connected'}
                  </span>
                </div>
                <div className="cx-mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {railwayConfig?.projectId ? `Project: ${railwayConfig.projectId}` : 'Configure Token & Project ID in Settings'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={railwayConnected ? 'cx-secondary-btn' : 'cx-violet-btn'}
                  style={{ padding: '5px 10px', fontSize: 11.5 }}
                  onClick={() => {
                    onClose();
                    onOpenGitHubSettings();
                  }}
                >
                  <Settings size={12} /> {railwayConnected ? 'Configure' : 'Connect'}
                </button>
                <button
                  type="button"
                  className="cx-copy-btn cx-mono"
                  onClick={() => void handlePingRailway()}
                  disabled={pingingId === 'railway' || !railwayConnected}
                >
                  {pingingId === 'railway' ? 'Ping…' : pings.railway ? pings.railway.text : 'Ping'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
