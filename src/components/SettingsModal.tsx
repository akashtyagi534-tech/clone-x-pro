import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  Globe,
  KeyRound,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  Rocket,
  Shield,
  Terminal,
  Trash2,
  Unlock,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import { connectGitHubAccount, testGitHubConnection } from '../lib/githubClient';
import { detectProviderCandidatesForKey } from '../lib/modelHealing';
import {
  TERMUX_SETUP_COMMAND,
  testTermuxConnection,
  type TermuxConfig,
} from '../lib/termuxBridge';
import {
  clearPrivateSpaceVault,
  hasPrivateSpaceVault,
  savePrivateSpaceEntries,
  unlockPrivateSpaceEntries,
} from '../lib/privateSpace';
import {
  DEPLOY_PLATFORM_META,
  resolveDeployTargetsConfig,
  testActiveDeployTarget,
} from '../lib/railwayClient';
import {
  RECOMMENDED_DEFAULT_MODELS,
  SYSTEM_PROMPT_PRESETS,
} from '../lib/storage';
import { resolveThemeDisplayName } from '../lib/themes';
import type {
  AppLanguage,
  AppSettings,
  DeployTargetId,
  DeployTargetsConfig,
  GitHubConfig,
  PrivateSpaceEntry,
  ProviderConfig,
} from '../types/ai';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  githubConfig: GitHubConfig;
  configs?: Record<string, ProviderConfig>;
  activeProviderId?: string;
  activeModelId?: string;
  focusSection?: 'api-keys' | null;
  privateEntries?: PrivateSpaceEntry[];
  onUpdatePrivateEntries?: (next: PrivateSpaceEntry[]) => void;
  onInjectPrivateToEnv?: (entry: PrivateSpaceEntry) => void;
  onOpenMcpTools?: () => void;
  onUpdateProviderKey?: (providerId: string, apiKey: string) => void;
  onSelectActiveProvider?: (providerId: string, modelId: string) => void;
  onTestVoice?: () => void;
  onCheckForUpdates?: () => void;
  checkingUpdates?: boolean;
  appVersionLabel?: string;
  appBuildNumber?: string;
  termuxConfig?: TermuxConfig;
  onSaveTermuxConfig?: (next: TermuxConfig) => void;
  onClose: () => void;
  onSave: (next: AppSettings) => void;
  onSaveGitHub: (next: GitHubConfig) => void;
  onOpenThemeStudio: () => void;
  onClearAllThreads: () => void;
}

const UNIFIED_API_KEY_ROWS: Array<{
  providerId: string;
  label: string;
  placeholder: string;
  defaultModel: string;
  keyUrl: string;
}> = [
  {
    providerId: 'google',
    label: 'Google Gemini',
    placeholder: 'AIza… or AQ.…',
    defaultModel: RECOMMENDED_DEFAULT_MODELS.google,
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    providerId: 'deepseek',
    label: 'DeepSeek',
    placeholder: 'sk-...',
    defaultModel: RECOMMENDED_DEFAULT_MODELS.deepseek,
    keyUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    providerId: 'openrouter',
    label: 'OpenRouter',
    placeholder: 'sk-or-...',
    defaultModel: RECOMMENDED_DEFAULT_MODELS.openrouter,
    keyUrl: 'https://openrouter.ai/keys',
  },
  {
    providerId: 'groq',
    label: 'Groq',
    placeholder: 'gsk_...',
    defaultModel: RECOMMENDED_DEFAULT_MODELS.groq,
    keyUrl: 'https://console.groq.com/keys',
  },
  {
    providerId: 'huggingface',
    label: 'Hugging Face Router',
    placeholder: 'hf_...',
    defaultModel: RECOMMENDED_DEFAULT_MODELS.huggingface,
    keyUrl: 'https://huggingface.co/settings/tokens',
  },
];

export function SettingsModal({
  open,
  settings,
  githubConfig,
  configs = {},
  activeProviderId = 'pollinations',
  activeModelId,
  focusSection = null,
  privateEntries = [],
  onUpdatePrivateEntries,
  onInjectPrivateToEnv,
  onOpenMcpTools,
  onUpdateProviderKey,
  onSelectActiveProvider,
  onTestVoice,
  onCheckForUpdates,
  checkingUpdates = false,
  appVersionLabel,
  appBuildNumber,
  termuxConfig,
  onSaveTermuxConfig,
  onClose,
  onSave,
  onSaveGitHub,
  onOpenThemeStudio,
  onClearAllThreads,
}: SettingsModalProps) {
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('http://127.0.0.1:11434/v1');
  const [newModel, setNewModel] = useState('');
  const [ghTesting, setGhTesting] = useState(false);
  const [ghTestMsg, setGhTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [advancedSelfUpgradeOpen, setAdvancedSelfUpgradeOpen] = useState(false);
  const [rwTesting, setRwTesting] = useState(false);
  const [rwTestMsg, setRwTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [visibleKeys, setVisibleKeys] = useState<Record<string, boolean>>({});
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});
  const [saveAllNotice, setSaveAllNotice] = useState<string | null>(null);
  const [termuxTesting, setTermuxTesting] = useState(false);
  const [termuxTestMsg, setTermuxTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [termuxCopied, setTermuxCopied] = useState(false);

  const effectiveTermuxConfig: TermuxConfig = termuxConfig || {
    url: 'http://127.0.0.1:4321',
    token: '',
    askFirst: true,
    autoRunSafe: false,
  };
  const patchTermux = (patch: Partial<TermuxConfig>) =>
    onSaveTermuxConfig?.({ ...effectiveTermuxConfig, ...patch });

  const handleCopyTermuxSetup = async () => {
    try {
      await navigator.clipboard.writeText(TERMUX_SETUP_COMMAND);
      setTermuxCopied(true);
      setTimeout(() => setTermuxCopied(false), 1600);
    } catch {
      setTermuxTestMsg({ ok: false, text: 'Clipboard unavailable' });
    }
  };

  const handleTestTermux = async () => {
    setTermuxTesting(true);
    setTermuxTestMsg(null);
    const res = await testTermuxConnection(effectiveTermuxConfig);
    setTermuxTesting(false);
    setTermuxTestMsg({ ok: res.ok, text: res.message });
  };

  const handleSaveAllKeys = () => {
    let savedCount = 0;
    const routed: string[] = [];
    for (const row of UNIFIED_API_KEY_ROWS) {
      const savedKey =
        configs[row.providerId]?.keys?.find((k) => k.enabled && k.key.trim())?.key || '';
      const draft = draftKeys[row.providerId];
      const value = (draft !== undefined ? draft : savedKey).trim();
      if (!value) continue;

      // Smart paste: a key typed into the wrong box is routed by its prefix.
      const detected = detectProviderCandidatesForKey(value);
      const targetId =
        detected.length === 0 || detected.includes(row.providerId)
          ? row.providerId
          : detected.find((id) => configs[id]?.keys?.some((k) => k.enabled && k.key.trim())) ||
            (detected.includes(activeProviderId) ? activeProviderId : detected[0]);

      if (value !== savedKey || targetId !== row.providerId) {
        onUpdateProviderKey?.(targetId, value);
        savedCount += 1;
        if (targetId !== row.providerId) routed.push(`${row.label} → ${targetId}`);
      }
    }
    if (savedCount === 0) {
      setSaveAllNotice('Koi naya key nahi likha gaya.');
      setTimeout(() => setSaveAllNotice(null), 2200);
      return;
    }
    setDraftKeys({});
    setSaveAllNotice(
      `${savedCount} provider key(s) trimmed & saved ✓${
        routed.length ? ` · auto-routed: ${routed.join(', ')}` : ''
      }`
    );
    setTimeout(() => setSaveAllNotice(null), 3200);
  };

  // Private Space (Encrypted Vault) UI state
  const [vaultPass, setVaultPass] = useState('');
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [vaultStatus, setVaultStatus] = useState<string | null>(null);
  const [psKey, setPsKey] = useState('');
  const [psVal, setPsVal] = useState('');
  const [psCat, setPsCat] = useState<PrivateSpaceEntry['category']>('api_key');

  useEffect(() => {
    if (open && focusSection === 'api-keys' && typeof document !== 'undefined') {
      const el = document.getElementById('settings-ai-api-keys');
      el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  }, [open, focusSection]);

  if (!open) return null;

  const update = (patch: Partial<AppSettings>) => onSave({ ...settings, ...patch });
  const updateGh = (patch: Partial<GitHubConfig>) =>
    onSaveGitHub({ ...githubConfig, ...patch });
  const deployTargets = resolveDeployTargetsConfig(settings);
  const updateDeployTargets = (patch: Partial<DeployTargetsConfig>) =>
    update({
      deployTargets: {
        ...deployTargets,
        ...patch,
      },
    });

  const addPreset = () => {
    if (!newName.trim() || !newUrl.trim() || !newModel.trim()) return;
    update({
      freeEndpointPresets: [
        ...settings.freeEndpointPresets,
        {
          id: `ep_${Date.now().toString(36)}`,
          name: newName.trim(),
          baseUrl: newUrl.trim().replace(/\/+$/, ''),
          modelId: newModel.trim(),
          apiKey: '',
          enabled: true,
        },
      ],
    });
    setNewName('');
    setNewModel('');
  };

  const handleTestGitHub = async () => {
    setGhTesting(true);
    setGhTestMsg(null);
    const res = await testGitHubConnection(githubConfig);
    setGhTesting(false);
    setGhTestMsg({ ok: res.ok, text: res.message });
  };

  // One-click connect: validates the PAT and fills the username automatically.
  const handleConnectGitHub = async () => {
    setGhTesting(true);
    setGhTestMsg(null);
    const res = await connectGitHubAccount(githubConfig.token);
    setGhTesting(false);
    if (res.ok && res.username) {
      updateGh({ username: res.username });
      setGhTestMsg({ ok: true, text: res.message });
    } else {
      setGhTestMsg({ ok: false, text: res.message });
    }
  };

  const handleDisconnectGitHub = () => {
    onSaveGitHub({ username: '', repo: '', branch: 'main', token: '' });
    setGhTestMsg(null);
  };

  const handleTestDeployTarget = async () => {
    setRwTesting(true);
    setRwTestMsg(null);
    const res = await testActiveDeployTarget({ settings, githubConfig });
    setRwTesting(false);
    setRwTestMsg({ ok: res.ok, text: res.message });
  };

  const activeDeployMeta =
    DEPLOY_PLATFORM_META.find((p) => p.id === deployTargets.activeTarget) || DEPLOY_PLATFORM_META[1];

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div className="cx-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cx-sheet-handle" />
        <div className="cx-sheet-header">
          <h2 className="cx-sheet-title">IDE Settings, GitHub & System Prompt</h2>
          <button
            type="button"
            className="cx-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          {/* 1. GitHub Push & CI/CD Credentials */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, flexWrap: 'wrap' }}>
              <GitBranch size={15} color="#38bdf8" />
              <span>GitHub Push &amp; CI/CD Integration</span>
              {githubConfig.username.trim() ? (
                <span className="cx-badge free">@{githubConfig.username.trim()}</span>
              ) : (
                <span className="cx-badge">Not connected</span>
              )}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Stored locally on your device only. Used for <strong>Push to GitHub</strong>, APK CI builds, and zero-key GitHub Pages deploy.
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cx-primary-btn"
                style={{ fontSize: 12, padding: '6px 10px' }}
                onClick={() => void handleConnectGitHub()}
                disabled={ghTesting}
              >
                <GitBranch size={13} />
                {ghTesting
                  ? 'Connecting…'
                  : githubConfig.username.trim()
                    ? 'Reconnect GitHub'
                    : 'Connect GitHub →'}
              </button>
              <a
                href="https://github.com/settings/tokens"
                target="_blank"
                rel="noopener noreferrer"
                className="cx-secondary-btn"
                style={{ fontSize: 12, padding: '6px 10px', textDecoration: 'none' }}
              >
                Get PAT ↗
              </a>
              {(githubConfig.token.trim() || githubConfig.username.trim()) && (
                <button
                  type="button"
                  className="cx-secondary-btn"
                  style={{ fontSize: 12, padding: '6px 10px', color: '#f87171' }}
                  onClick={handleDisconnectGitHub}
                >
                  Disconnect GitHub
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
              <input
                className="cx-input"
                placeholder="GitHub Username"
                value={githubConfig.username}
                onChange={(e) => updateGh({ username: e.target.value })}
              />
              <input
                className="cx-input"
                placeholder="Repository Name"
                value={githubConfig.repo}
                onChange={(e) => updateGh({ repo: e.target.value })}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
              <input
                className="cx-input"
                placeholder="Branch (main)"
                value={githubConfig.branch}
                onChange={(e) => updateGh({ branch: e.target.value })}
              />
              <input
                className="cx-input"
                type="password"
                placeholder="GitHub PAT (repo + workflow scopes)"
                value={githubConfig.token}
                onChange={(e) => updateGh({ token: e.target.value })}
              />
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                cursor: 'pointer',
                fontSize: 11.5,
                color: 'var(--text-secondary)',
              }}
            >
              <input
                type="checkbox"
                checked={advancedSelfUpgradeOpen}
                onChange={(e) => setAdvancedSelfUpgradeOpen(e.target.checked)}
              />
              <span>Developer / Advanced · Self-Upgrade Target Repo</span>
            </label>
            {advancedSelfUpgradeOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <input
                  className="cx-input cx-mono"
                  placeholder="Target Repo: owner/repo"
                  value={settings.selfUpgradeRepo || ''}
                  onChange={(e) => update({ selfUpgradeRepo: e.target.value.trim() })}
                />
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Optional. Set karne par chat se self-upgrade is repo par patch karega (same GitHub
                  PAT). Push se pehle chat me Confirm button aata hai.
                </div>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={handleTestGitHub}
                disabled={ghTesting}
              >
                <Wifi size={13} />
                {ghTesting ? 'Checking…' : 'Test GitHub Token'}
              </button>
              {ghTestMsg && (
                <span className={`cx-badge ${ghTestMsg.ok ? 'free' : 'danger'}`}>
                  {ghTestMsg.text}
                </span>
              )}
            </div>
          </div>

          {/* 2. Multi-Platform Deploy Target Selector */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                <Rocket size={15} color="#a78bfa" />
                <span>Deploy Target</span>
              </div>
              <span className="cx-badge connected cx-mono">{activeDeployMeta.label}</span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {DEPLOY_PLATFORM_META.map((plat) => {
                const active = deployTargets.activeTarget === plat.id;
                return (
                  <button
                    key={plat.id}
                    type="button"
                    aria-pressed={active}
                    className={`cx-chip ${active ? 'active' : ''}`}
                    onClick={() => {
                      updateDeployTargets({ activeTarget: plat.id as DeployTargetId });
                      setRwTestMsg(null);
                    }}
                  >
                    {plat.label}
                  </button>
                );
              })}
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              {activeDeployMeta.id === 'github-pages' && !githubConfig.token.trim()
                ? 'PAT Not Set — GitHub token required for Pages deploy'
                : activeDeployMeta.shortNote}{' '}
              (all platform keys are saved separately).
            </div>

            {deployTargets.activeTarget === 'github-pages' && (
              <div className="cx-badge free" style={{ justifyContent: 'flex-start', padding: '7px 10px' }}>
                {githubConfig.token.trim() && githubConfig.username.trim() && githubConfig.repo.trim()
                  ? `Ready to deploy to https://${githubConfig.username.trim()}.github.io/${githubConfig.repo.trim()}/`
                  : 'PAT Not Set — upar GitHub PAT & Repo add karein (ya chat me PAT paste karein).'}
              </div>
            )}

            {deployTargets.activeTarget === 'railway' && (
              <>
                <input
                  className="cx-input"
                  type="password"
                  placeholder="Railway API Token"
                  value={settings.railway.token}
                  onChange={(e) =>
                    update({ railway: { ...settings.railway, token: e.target.value } })
                  }
                />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                  <input
                    className="cx-input"
                    placeholder="Railway Project ID"
                    value={settings.railway.projectId}
                    onChange={(e) =>
                      update({ railway: { ...settings.railway, projectId: e.target.value } })
                    }
                  />
                  <input
                    className="cx-input"
                    placeholder="Service ID (optional)"
                    value={settings.railway.serviceId}
                    onChange={(e) =>
                      update({ railway: { ...settings.railway, serviceId: e.target.value } })
                    }
                  />
                </div>
                <input
                  className="cx-input"
                  placeholder="Build Worker URL (optional, e.g. https://worker.up.railway.app)"
                  value={settings.railway.workerOffloadUrl || ''}
                  onChange={(e) =>
                    update({ railway: { ...settings.railway, workerOffloadUrl: e.target.value } })
                  }
                />
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                      Offload Heavy Builds to Railway Worker
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Keeps multi-file builds running even when the app is backgrounded
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.railway.offloadBuildsToRailway)}
                    onChange={(e) =>
                      update({
                        railway: { ...settings.railway, offloadBuildsToRailway: e.target.checked },
                      })
                    }
                  />
                </label>
              </>
            )}

            {deployTargets.activeTarget === 'render' && (
              <>
                <input
                  className="cx-input"
                  type="password"
                  placeholder="Render API Key (rnd_...)"
                  value={deployTargets.renderApiKey}
                  onChange={(e) => updateDeployTargets({ renderApiKey: e.target.value })}
                />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                  <input
                    className="cx-input"
                    placeholder="Render Service ID (srv-...)"
                    value={deployTargets.renderServiceId}
                    onChange={(e) => updateDeployTargets({ renderServiceId: e.target.value })}
                  />
                  <input
                    className="cx-input"
                    placeholder="Or Render Deploy Hook URL"
                    value={deployTargets.renderDeployHookUrl}
                    onChange={(e) => updateDeployTargets({ renderDeployHookUrl: e.target.value })}
                  />
                </div>
              </>
            )}

            {deployTargets.activeTarget === 'vercel' && (
              <>
                <input
                  className="cx-input"
                  type="password"
                  placeholder="Vercel Access Token"
                  value={deployTargets.vercelToken}
                  onChange={(e) => updateDeployTargets({ vercelToken: e.target.value })}
                />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                  <input
                    className="cx-input"
                    placeholder="Vercel Project Name / ID"
                    value={deployTargets.vercelProjectId}
                    onChange={(e) => updateDeployTargets({ vercelProjectId: e.target.value })}
                  />
                  <input
                    className="cx-input"
                    placeholder="Or Vercel Deploy Hook URL"
                    value={deployTargets.vercelDeployHookUrl}
                    onChange={(e) => updateDeployTargets({ vercelDeployHookUrl: e.target.value })}
                  />
                </div>
              </>
            )}

            {deployTargets.activeTarget === 'netlify' && (
              <>
                <input
                  className="cx-input"
                  type="password"
                  placeholder="Netlify Personal Access Token"
                  value={deployTargets.netlifyToken}
                  onChange={(e) => updateDeployTargets({ netlifyToken: e.target.value })}
                />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                  <input
                    className="cx-input"
                    placeholder="Netlify Site ID"
                    value={deployTargets.netlifySiteId}
                    onChange={(e) => updateDeployTargets({ netlifySiteId: e.target.value })}
                  />
                  <input
                    className="cx-input"
                    placeholder="Or Netlify Build Hook URL"
                    value={deployTargets.netlifyBuildHookUrl}
                    onChange={(e) => updateDeployTargets({ netlifyBuildHookUrl: e.target.value })}
                  />
                </div>
              </>
            )}

            {deployTargets.activeTarget === 'custom' && (
              <>
                <input
                  className="cx-input"
                  placeholder="Custom Deploy Hook URL (https://...)"
                  value={deployTargets.customHookUrl}
                  onChange={(e) => updateDeployTargets({ customHookUrl: e.target.value })}
                />
                <input
                  className="cx-input"
                  type="password"
                  placeholder="Optional Bearer / Webhook Token"
                  value={deployTargets.customAuthToken}
                  onChange={(e) => updateDeployTargets({ customAuthToken: e.target.value })}
                />
              </>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={handleTestDeployTarget}
                disabled={rwTesting}
              >
                <Wifi size={13} /> {rwTesting ? 'Checking…' : `Test ${activeDeployMeta.label}`}
              </button>
              {rwTestMsg && (
                <span className={`cx-badge ${rwTestMsg.ok ? 'free' : 'danger'}`}>
                  {rwTestMsg.text}
                </span>
              )}
            </div>
          </div>

          {/* 3. Unified AI API Keys & Active Model Selector */}
          <div
            id="settings-ai-api-keys"
            style={{
              background: 'var(--bg-primary)',
              border:
                focusSection === 'api-keys'
                  ? '1px solid var(--accent-primary)'
                  : '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                <KeyRound size={15} color="#10b981" />
                <span>AI API Keys &amp; Active Model</span>
              </div>
              <button
                type="button"
                className={`cx-chip ${activeProviderId === 'pollinations' ? 'active' : ''}`}
                style={{ fontSize: 11 }}
                onClick={() => onSelectActiveProvider?.('pollinations', 'openai')}
              >
                <Cloud size={11} /> {activeProviderId === 'pollinations' ? 'Pollinations Free Active ✓' : 'Use Pollinations Free'}
              </button>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Paste your keys once below and choose your Primary Active Provider. On any failure or 429, Clone X Pro auto-fails over across all saved keys.
            </div>

            {UNIFIED_API_KEY_ROWS.map((row) => {
              const cfg = configs[row.providerId];
              const savedKey =
                draftKeys[row.providerId] !== undefined
                  ? draftKeys[row.providerId]
                  : cfg?.keys?.find((k) => k.enabled && k.key.trim())?.key || '';
              const isSaved = savedKey.trim().length > 0;
              const hasCredential = isSaved || Boolean(cfg?.oauthToken?.trim());
              const isActive = activeProviderId === row.providerId && hasCredential;
              const modelLabel = cfg?.selectedModelId || row.defaultModel;
              const revealed = Boolean(visibleKeys[row.providerId]);

              return (
                <div
                  key={row.providerId}
                  style={{
                    padding: 9,
                    borderRadius: 10,
                    background: 'var(--bg-surface)',
                    border: isActive
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700 }}>{row.label}</span>
                      <span className={`cx-badge ${isSaved ? 'free' : 'muted'}`} style={{ fontSize: 10.5 }}>
                        {isSaved ? 'Saved ✓' : 'Not Set'}
                      </span>
                      <span className="cx-mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        {isActive && activeModelId ? activeModelId : modelLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      className={isActive ? 'cx-primary-btn' : 'cx-secondary-btn'}
                      style={{ padding: '4px 9px', fontSize: 11 }}
                      disabled={!hasCredential}
                      title={!hasCredential ? 'Pehle API key save karein' : undefined}
                      onClick={() => onSelectActiveProvider?.(row.providerId, modelLabel)}
                    >
                      {isActive ? (
                        <>
                          <Check size={11} /> Active
                        </>
                      ) : (
                        'Set Primary'
                      )}
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      className="cx-input cx-mono"
                      type={revealed ? 'text' : 'password'}
                      placeholder={row.placeholder}
                      value={savedKey}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftKeys((prev) => ({ ...prev, [row.providerId]: val }));
                      }}
                    />
                    <a
                      href={row.keyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="cx-icon-btn"
                      aria-label={`Open ${row.label} API key page`}
                      title={`Get ${row.label} key ↗`}
                      style={{ width: 32, height: 32, flexShrink: 0, textDecoration: 'none' }}
                    >
                      <ExternalLink size={14} />
                    </a>
                    <button
                      type="button"
                      aria-label={revealed ? `Hide ${row.label} key` : `Show ${row.label} key`}
                      className="cx-icon-btn"
                      style={{ width: 32, height: 32, flexShrink: 0 }}
                      onClick={() =>
                        setVisibleKeys((prev) => ({ ...prev, [row.providerId]: !revealed }))
                      }
                    >
                      {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              className="cx-primary-btn"
              style={{
                position: 'sticky',
                bottom: 0,
                justifyContent: 'center',
                padding: '10px 12px',
                marginTop: 4,
                zIndex: 2,
              }}
              onClick={handleSaveAllKeys}
            >
              <KeyRound size={14} /> Save All Keys
            </button>
            {saveAllNotice && (
              <div className="cx-mono" style={{ fontSize: 11, color: '#34d399', textAlign: 'center' }}>
                {saveAllNotice}
              </div>
            )}
          </div>

          {/* Termux Bridge v2.0 Connection */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <Terminal size={15} color="#fb923c" />
              <span>Termux Connection (Bridge v2.0)</span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Phone ke Termux me bridge daemon chalayein, phir yahan se commands live stream karein.
            </div>
            <input
              className="cx-input cx-mono"
              placeholder="http://127.0.0.1:4321"
              value={effectiveTermuxConfig.url}
              onChange={(e) => patchTermux({ url: e.target.value })}
            />
            <input
              className="cx-input cx-mono"
              type="password"
              placeholder="Bridge Token (cxp_…)"
              value={effectiveTermuxConfig.token}
              onChange={(e) => patchTermux({ token: e.target.value })}
            />
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>Ask-first mode</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Har command chalane se pehle approval maange
                </div>
              </div>
              <input
                type="checkbox"
                checked={effectiveTermuxConfig.askFirst}
                onChange={(e) => patchTermux({ askFirst: e.target.checked })}
              />
            </label>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>Auto-run safe commands</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Read-only / test commands bina puche chalayein
                </div>
              </div>
              <input
                type="checkbox"
                checked={effectiveTermuxConfig.autoRunSafe}
                onChange={(e) => patchTermux({ autoRunSafe: e.target.checked })}
              />
            </label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cx-secondary-btn"
                style={{ fontSize: 11.5 }}
                onClick={() => void handleCopyTermuxSetup()}
              >
                <Copy size={13} /> {termuxCopied ? 'Copied ✓' : 'Copy Setup Command'}
              </button>
              <button
                type="button"
                className="cx-secondary-btn"
                style={{ fontSize: 11.5 }}
                disabled={termuxTesting}
                onClick={() => void handleTestTermux()}
              >
                <Wifi size={13} /> {termuxTesting ? 'Testing…' : 'Test Connection'}
              </button>
            </div>
            {termuxTestMsg && (
              <span className={`cx-badge ${termuxTestMsg.ok ? 'free' : 'danger'}`}>
                {termuxTestMsg.text}
              </span>
            )}
          </div>

          {/* 4. Appearance & Theme Studio Launcher */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <Palette size={17} color="var(--accent-primary)" />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  Appearance: {resolveThemeDisplayName(settings.themePreset)}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  28 curated Light &amp; Dark themes + My Custom Theme color studio
                </div>
              </div>
            </div>
            <button
              type="button"
              className="cx-primary-btn"
              style={{ padding: '7px 12px', fontSize: 12 }}
              onClick={() => {
                onClose();
                onOpenThemeStudio();
              }}
            >
              <Palette size={13} /> Customize
            </button>
          </div>

          {/* App Language & AI Replies (AntiGem-style i18n) */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <Globe size={15} color="var(--accent-primary)" />
              <span>App language &amp; AI Replies</span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Choose your preferred language for quick controls and AI explanations.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {(
                [
                  { id: 'hinglish', label: 'Hinglish' },
                  { id: 'hi', label: 'Hindi (हिंदी)' },
                  { id: 'en', label: 'English' },
                ] as Array<{ id: AppLanguage; label: string }>
              ).map((langOpt) => {
                const active = (settings.appLanguage || 'hinglish') === langOpt.id;
                return (
                  <button
                    key={langOpt.id}
                    type="button"
                    aria-pressed={active}
                    className={active ? 'cx-primary-btn' : 'cx-secondary-btn'}
                    style={{ justifyContent: 'center', fontSize: 12, padding: '7px 8px' }}
                    onClick={() => update({ appLanguage: langOpt.id })}
                  >
                    {langOpt.label}
                  </button>
                );
              })}
            </div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
                marginTop: 2,
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>Translate with AI</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Automatically respond &amp; explain build steps in your selected App language
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.translateRepliesWithAi !== false}
                onChange={(e) => update({ translateRepliesWithAi: e.target.checked })}
              />
            </label>
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ alignSelf: 'flex-start', fontSize: 12, padding: '6px 10px' }}
              onClick={onTestVoice}
              disabled={!onTestVoice}
            >
              🔊 Test Voice
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>Voice</span>
              <button
                type="button"
                className={settings.voiceGender === 'male' ? 'cx-secondary-btn' : 'cx-primary-btn'}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={() => update({ voiceGender: 'female' })}
              >
                👩 Female
              </button>
              <button
                type="button"
                className={settings.voiceGender === 'male' ? 'cx-primary-btn' : 'cx-secondary-btn'}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={() => update({ voiceGender: 'male' })}
              >
                👨 Male
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, flexShrink: 0 }}>Speed</span>
              <input
                type="range"
                min={0.85}
                max={1.2}
                step={0.01}
                value={settings.voiceSpeed ?? 0.96}
                onChange={(e) => update({ voiceSpeed: Number(e.target.value) })}
                style={{ flex: 1, minWidth: 0 }}
              />
              <span
                className="cx-mono"
                style={{ fontSize: 11, width: 42, textAlign: 'right', flexShrink: 0 }}
              >
                {(settings.voiceSpeed ?? 0.96).toFixed(2)}x
              </span>
            </div>
          </div>

          {/* Signed Release Keystore Manager */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <KeyRound size={15} color="#fbbf24" />
              <span>Signed Release Keystore Manager (.jks / .p12)</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Stored locally for CI signing secrets (`CXP_KEYSTORE_BASE64`, alias &amp; passwords). Never embedded in generated app files.
            </div>
            <textarea
              className="cx-input cx-mono"
              rows={2}
              placeholder="Base64 Keystore (.jks / .p12)"
              value={settings.keystore.keystoreBase64}
              onChange={(e) =>
                update({ keystore: { ...settings.keystore, keystoreBase64: e.target.value } })
              }
            />
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: 6,
              }}
            >
              <input
                className="cx-input"
                placeholder="Key Alias"
                value={settings.keystore.keyAlias}
                onChange={(e) =>
                  update({ keystore: { ...settings.keystore, keyAlias: e.target.value } })
                }
              />
              <input
                className="cx-input"
                type="password"
                placeholder="Store Pass"
                value={settings.keystore.keystorePassword}
                onChange={(e) =>
                  update({ keystore: { ...settings.keystore, keystorePassword: e.target.value } })
                }
              />
              <input
                className="cx-input"
                type="password"
                placeholder="Key Pass"
                value={settings.keystore.keyPassword}
                onChange={(e) =>
                  update({ keystore: { ...settings.keystore, keyPassword: e.target.value } })
                }
              />
            </div>
          </div>

          {/* System Prompt Presets */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>System Prompt</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {SYSTEM_PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`cx-chip ${settings.systemPrompt === preset.prompt ? 'active' : ''}`}
                  onClick={() => update({ systemPrompt: preset.prompt })}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <textarea
              className="cx-input"
              rows={3}
              value={settings.systemPrompt}
              onChange={(e) => update({ systemPrompt: e.target.value })}
              placeholder="Custom system instructions..."
            />
          </div>

          {/* Sampling parameters */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>Temperature ({settings.temperature.toFixed(1)})</span>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.1"
                value={settings.temperature}
                onChange={(e) => update({ temperature: Number(e.target.value) })}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
              <span>Max Tokens</span>
              <input
                className="cx-input"
                type="number"
                min={256}
                max={65536}
                step={256}
                value={settings.maxTokens}
                onChange={(e) =>
                  update({ maxTokens: Math.max(256, Number(e.target.value) || 4096) })
                }
              />
            </label>
          </div>

          {/* Free & Fallback Toggles + Local Ollama (Collapsed below main AI API Keys) */}
          <details
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
            }}
          >
            <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700, listStyle: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>Advanced: Free Built-in Endpoints &amp; Local Ollama</span>
              <span className="cx-badge muted" style={{ fontSize: 10.5 }}>Optional</span>
            </summary>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                marginTop: 10,
              }}
            >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  Use without an account / Free Built-in Endpoints
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Routes requests safely through free keyless & local endpoints
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.useFreeBuiltInMode}
                onChange={(e) => update({ useFreeBuiltInMode: e.target.checked })}
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  Auto-Fallback Across Connected Providers
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Automatically switch provider if all keys enter cooldown
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoFallbackProviders}
                onChange={(e) => update({ autoFallbackProviders: e.target.checked })}
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  Auto-Send After Cooldown Countdown
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Automatically resend queued prompt when free countdown reaches 0s
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoRetryAfterCooldown}
                onChange={(e) => update({ autoRetryAfterCooldown: e.target.checked })}
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Smart Task Routing</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Fast chat → Groq instant, complex builds/plans → Gemini / DeepSeek architect
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.smartRoutingEnabled !== false}
                onChange={(e) => update({ smartRoutingEnabled: e.target.checked })}
              />
            </label>

            <div
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                Configured Keyless / Free Endpoints
              </div>
              {settings.freeEndpointPresets.map((ep) => (
                <div
                  key={ep.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 9,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={ep.enabled}
                    onChange={(e) =>
                      update({
                        freeEndpointPresets: settings.freeEndpointPresets.map((item) =>
                          item.id === ep.id ? { ...item, enabled: e.target.checked } : item
                        ),
                      })
                    }
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>{ep.name}</div>
                    <div
                      className="cx-mono"
                      style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}
                    >
                      {ep.baseUrl} · {ep.modelId}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cx-icon-btn"
                    style={{ width: 28, height: 28, color: '#f87171' }}
                    onClick={() =>
                      update({
                        freeEndpointPresets: settings.freeEndpointPresets.filter(
                          (item) => item.id !== ep.id
                        ),
                      })
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                <label className="cx-toggle-row" style={{ marginBottom: 4 }}>
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                      Allow Localhost / Ollama Failover
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Off by default on Android to prevent 127.0.0.1 connection errors. Turn on only if running Termux Ollama locally.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.allowLocalhostFailover)}
                    onChange={(e) => update({ allowLocalhostFailover: e.target.checked })}
                  />
                </label>

                <input
                  className="cx-input"
                  placeholder="Endpoint label (e.g. Termux Ollama)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="cx-input"
                    placeholder="Base URL (http://127.0.0.1:11434/v1)"
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                  />
                  <input
                    className="cx-input"
                    style={{ width: '42%' }}
                    placeholder="Model ID"
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="cx-secondary-btn"
                  onClick={addPreset}
                  disabled={!newName.trim() || !newUrl.trim() || !newModel.trim()}
                >
                  <Plus size={14} /> Add Free / Local Endpoint
                </button>
              </div>
            </div>
            </div>
          </details>

          {/* Private Space (Encrypted Vault — Collapsed below main AI Keys) */}
          <details className="cx-section-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <summary style={{ cursor: 'pointer', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, listStyle: 'none' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Shield size={14} color="#34d399" /> Private Space (Encrypted Vault)
              </span>
              {onOpenMcpTools && (
                <button
                  type="button"
                  className="cx-secondary-btn"
                  style={{ padding: '4px 9px', fontSize: 11.5 }}
                  onClick={() => {
                    onClose();
                    onOpenMcpTools();
                  }}
                >
                  <Wrench size={12} /> 14 MCP Tools
                </button>
              )}
            </summary>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Stored encrypted locally and <strong>strictly isolated</strong> — never sent inside AI agent prompts. Inject into workspace <code>.env</code> manually only when needed.
            </div>

            {!vaultUnlocked ? (
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="cx-input cx-mono"
                  type="password"
                  placeholder={hasPrivateSpaceVault() ? 'Enter vault passphrase to unlock…' : 'Create new vault passphrase…'}
                  value={vaultPass}
                  onChange={(e) => setVaultPass(e.target.value)}
                />
                <button
                  type="button"
                  className="cx-primary-btn"
                  disabled={!vaultPass.trim()}
                  onClick={() => {
                    void (async () => {
                      try {
                        if (hasPrivateSpaceVault()) {
                          const unlocked = await unlockPrivateSpaceEntries(vaultPass);
                          onUpdatePrivateEntries?.(unlocked);
                          setVaultUnlocked(true);
                          setVaultStatus(`Unlocked (${unlocked.length} encrypted entries)`);
                        } else {
                          await savePrivateSpaceEntries([], vaultPass);
                          onUpdatePrivateEntries?.([]);
                          setVaultUnlocked(true);
                          setVaultStatus('Created new encrypted Private Space vault.');
                        }
                      } catch (err) {
                        setVaultStatus((err as Error).message);
                      }
                    })();
                  }}
                >
                  <Unlock size={13} /> {hasPrivateSpaceVault() ? 'Unlock' : 'Create'}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5 }}>
                  <span className="cx-badge connected">Vault Unlocked ({privateEntries.length})</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="cx-copy-btn"
                      onClick={() => {
                        setVaultUnlocked(false);
                        setVaultPass('');
                        onUpdatePrivateEntries?.([]);
                        setVaultStatus('Vault locked.');
                      }}
                    >
                      <Lock size={11} /> Lock
                    </button>
                    <button
                      type="button"
                      className="cx-copy-btn"
                      style={{ color: '#f87171' }}
                      onClick={() => {
                        clearPrivateSpaceVault();
                        onUpdatePrivateEntries?.([]);
                        setVaultUnlocked(false);
                        setVaultStatus('Cleared encrypted vault.');
                      }}
                    >
                      Wipe
                    </button>
                  </div>
                </div>

                {privateEntries.map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      padding: '6px 8px',
                      borderRadius: 8,
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="cx-mono" style={{ fontWeight: 700 }}>{entry.key}</div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        {entry.category} · ••••••••
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {onInjectPrivateToEnv && (
                        <button
                          type="button"
                          className="cx-copy-btn"
                          onClick={() => {
                            onInjectPrivateToEnv(entry);
                            setVaultStatus(`Injected ${entry.key} into workspace .env Vault.`);
                          }}
                        >
                          Inject .env
                        </button>
                      )}
                      <button
                        type="button"
                        className="cx-icon-btn"
                        style={{ width: 26, height: 26, color: '#f87171' }}
                        onClick={() => {
                          const next = privateEntries.filter((i) => i.id !== entry.id);
                          onUpdatePrivateEntries?.(next);
                          void savePrivateSpaceEntries(next, vaultPass);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <input
                    className="cx-input cx-mono"
                    style={{ flex: 1, minWidth: 110 }}
                    placeholder="SECRET_NAME"
                    value={psKey}
                    onChange={(e) => setPsKey(e.target.value)}
                  />
                  <select
                    className="cx-input"
                    style={{ width: 110 }}
                    value={psCat}
                    onChange={(e) => setPsCat(e.target.value as PrivateSpaceEntry['category'])}
                  >
                    <option value="api_key">API Key</option>
                    <option value="password">Password</option>
                    <option value="secret_config">Config</option>
                  </select>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="cx-input cx-mono"
                    type="password"
                    placeholder="Secret Value (encrypted cleanly)"
                    value={psVal}
                    onChange={(e) => setPsVal(e.target.value)}
                  />
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    disabled={!psKey.trim() || !psVal.trim()}
                    onClick={() => {
                      const entry: PrivateSpaceEntry = {
                        id: `ps_${Date.now()}`,
                        key: psKey.trim().toUpperCase(),
                        value: psVal.trim(),
                        category: psCat,
                        updatedAt: Date.now(),
                      };
                      const next = [...privateEntries, entry];
                      onUpdatePrivateEntries?.(next);
                      void savePrivateSpaceEntries(next, vaultPass);
                      setPsKey('');
                      setPsVal('');
                      setVaultStatus(`Encrypted & saved ${entry.key} in Private Space.`);
                    }}
                  >
                    Save
                  </button>
                </div>
              </div>
            )}
            {vaultStatus && <div className="cx-badge connected">{vaultStatus}</div>}
          </details>

          {/* System Updates: visible version + manual check */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <Rocket size={15} color="#34d399" />
              <span>App Updates</span>
            </div>
            <div className="cx-mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Installed: {appVersionLabel || 'v?'}
              {appBuildNumber ? ` (Build #${appBuildNumber})` : ''}
            </div>
            <button
              type="button"
              className="cx-secondary-btn"
              style={{ alignSelf: 'flex-start' }}
              disabled={checkingUpdates || !onCheckForUpdates}
              onClick={onCheckForUpdates}
            >
              <RefreshCw size={13} className={checkingUpdates ? 'cx-spin' : undefined} />
              {checkingUpdates ? 'Checking…' : 'Check for Updates'}
            </button>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Naya APK milne par update dialog download progress aur one-tap install ke saath khulega.
            </div>
          </div>

          <button
            type="button"
            className="cx-secondary-btn"
            style={{ color: '#f87171', borderColor: 'rgba(239, 68, 68, 0.35)' }}
            onClick={() => {
              onClearAllThreads();
              onClose();
            }}
          >
            <Trash2 size={14} /> Clear All Chat History
          </button>
        </div>
      </div>
    </div>
  );
}
