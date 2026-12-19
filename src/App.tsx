import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Brain,
  ChevronDown,
  CheckCircle2,
  Clock,
  Cloud,
  Code2,
  CopyPlus,
  Cpu,
  Download,
  Eye,
  FileCode2,
  FolderKanban,
  GitBranch,
  Globe,
  HelpCircle,
  History,
  Layers,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  MessageSquarePlus,
  Mic,
  MicOff,
  Palette,
  Play,
  Plug,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Square,
  Terminal,
  Upload,
  Users,
  Volume2,
  Wrench,
  Zap,
} from 'lucide-react';
import { AccountsModal } from './components/AccountsModal';
import {
  AnnotateScreenshotModal,
  AttachmentPreviewStrip,
  AttachmentTriggerMenu,
} from './components/AttachmentBar';
import { ChatMessageView } from './components/ChatMessageView';
import { CloneAppModal } from './components/CloneAppModal';
import { CodeEditorModal } from './components/CodeEditorModal';
import { EasyModeToggle, EasyModeVoiceHero } from './components/EasyModeToggle';
import { FlutterBuilderModal } from './components/FlutterBuilderModal';
import { ExecutionLog } from './components/ExecutionLog';
import { GoogleGeminiModal } from './components/GoogleGeminiModal';
import { HistoryDrawer } from './components/HistoryDrawer';
import { IdeToolsModal, type IdeWorkbenchTab } from './components/IdeToolsModal';
import { ImageStudioModal } from './components/ImageStudioModal';
import { LiveFilesDrawer } from './components/LiveFilesDrawer';
import { ModelPickerModal, type ModelChip } from './components/ModelPickerModal';
import { ProviderDrawer } from './components/ProviderDrawer';
import { SettingsModal } from './components/SettingsModal';
import { ThemeModal } from './components/ThemeModal';
import { UpdateModal } from './components/UpdateModal';
import {
  extractGeneratedFiles,
  runDynamicNAgentPipeline,
  runElevenAgentPipeline,
} from './lib/agentPipeline';
import { exportFilesAsZipBlob } from './lib/devopsTools';
import {
  AiKeepAlive,
  buildDirectChatQaSystemPrompt,
  clearAllRouteCooldowns,
  clearProviderSessionBlocked,
  clearRouteCooldown,
  executeWithAutoFailover,
  getRecommendedDefaultModelId,
  getRouteCooldownRemainingMs,
  isDirectChatQaPrompt,
  lookupWebDocsSnippet,
  selectSmartRouteTarget,
  testProviderConnection,
} from './lib/aiClient';
import {
  analyzeAppArchive,
  createScreenshotClonePrompt,
  formatBlueprintForAgents,
} from './lib/appCloner';
import {
  BOOTSTRAP_PROVIDERS,
  customDefinitionToProvider,
  isProviderConnected,
  loadInitialCatalog,
  syncLiveModelsDevCatalog,
} from './lib/catalog';
import { RateLimitCooldownError, sanitizeUserFacingError } from './lib/cooldown';
import {
  checkAppOtaUpdate,
  connectGitHubAccount,
  fetchFailedActionsJobLogs,
  pushLiveFilesToGitHub,
  type OtaReleaseInfo,
} from './lib/githubClient';
import {
  appendActivityLog,
  clearActivityLogs,
  enqueueOfflineJob,
  loadActivityLogs,
  loadJobQueue,
  updateQueuedJob,
} from './lib/jobQueue';
import {
  applyThemeToDocument,
  loadThemeWallpaperId,
  loadWallpaperMode,
  saveThemeWallpaperId,
  saveWallpaperMode,
  type WallpaperMode,
} from './lib/themes';
import {
  AGENT_PROFILES,
  EFFORT_LEVEL_CONFIGS,
  buildSelfAwarenessSystemPrompt,
  composeUnifiedAgentSystemPrompt,
} from './lib/aiTeams';
import {
  buildMcpActiveSystemContext,
  computeCompanionPetState,
  loadCustomToolPlugins,
  loadEnabledMcpTools,
  saveCustomToolPlugins,
  toggleMcpToolId,
} from './lib/mcpTools';
import {
  convertPrivateEntryToEnvVar,
  sanitizePromptAgainstPrivateSpace,
} from './lib/privateSpace';
import {
  buildTutorSystemPrompt,
  buildVideoTimelinePromptAddon,
  detectAmbiguousBuildPrompt,
  detectPipelineChooser,
  expandBeginnerIdeaToBuildPrompt,
  extractVideoKeyFrames,
  fileToImageAttachment,
  isHowToQuestion,
  isImageEditRequest,
  looksLikeAppBuildRequest,
  mapAgentStepToFriendlyStage,
  parseGuideStepsFromReply,
  pickBestVisionProvider,
  readDocumentAttachment,
  submitClarificationSelection,
} from './lib/mediaAnalyzer';
import {
  discoverLivePollinationsModels,
  pickHealthyPollinationsModel,
} from './lib/pollinationsDiscovery';
import {
  NORMAL_USER_NO_PAT_MESSAGE,
  detectSelfUpgradeIntent,
  extractCustomThemeFromPrompt,
  maskSecretTokens,
  resetAppThemeAndBackground,
  resolveSelfUpgradeTargetRepo,
  runChatSelfUpgradePipeline,
  buildCompactDiffs,
  setAppBackgroundFromImage,
  validateThemeCssVars,
} from './lib/selfUpgrade';
import {
  connectFreeGeminiForAccount,
  isGeminiReady,
  loadGoogleAccount,
  saveGoogleAccount,
  signInWithGoogleOAuth,
} from './lib/googleAuth';
import {
  deployToActiveTarget,
  getDeployTargetMeta,
  isDeployTargetConfigured,
  offloadBuildJobToRailwayWorker,
  pollRailwayWorkerJob,
  resolveRailwayWorkerEndpoint,
} from './lib/railwayClient';
import {
  buildPlanModeSystemPrompt,
  parseSlashAction,
  verifyWorkspaceCodeFiles,
} from './lib/codeVerifier';
import {
  buildMemoryGuidedHistory,
  extractProjectMemoryContent,
  syncProjectMemoryFile,
} from './lib/projectMemory';
import { healProviderModelSelection } from './lib/modelHealing';
import { buildFlutterProjectPrompt } from './lib/flutterScaffold';
import { researchAppForRebuild, type AppResearchReport } from './lib/appResearch';
import { runReplicaSkillPipeline } from './lib/replicaPipeline';
import { detectReplicaIntent, detectReplicaSlashCommand } from './skills/replicaLoader';
import { validateBuildOutput } from './lib/buildGate';
import {
  MemoryVfsBackend,
  VfsStore,
  createIndexedDbVfsBackend,
} from './lib/vfs';
import {
  executionStore,
  type ExecutionEvent,
  type ExecutionPhase,
} from './lib/executionStore';
import { truncateAtWord } from './lib/textUtils';
import {
  abortTermuxRun,
  isSafeTermuxCommand,
  loadTermuxConfig,
  runTermuxCommand,
  saveTermuxConfig,
  shouldAskBeforeRun,
  type TermuxConfig,
} from './lib/termuxBridge';
import {
  DEFAULT_FLUTTER_CONFIG,
  createNewWorkspace,
  loadActiveSelection,
  loadActiveWorkspaceId,
  loadCustomProviders,
  loadGitHubConfig,
  loadLiveFiles,
  loadPromptSnippets,
  loadProviderConfigs,
  loadSettings,
  loadThreads,
  loadWorkspaces,
  saveActiveSelection,
  saveActiveWorkspaceId,
  saveCustomProviders,
  saveGitHubConfig,
  saveLiveFiles,
  savePromptSnippets,
  saveProviderConfigs,
  saveSettings,
  saveThreads,
  saveWorkspaces,
  type WorkspaceBackupFile,
} from './lib/storage';
import {
  speakMessageAloud,
  startVoiceDictation,
  stopSpeakingAloud,
} from './lib/voice';
import { APP_BUILD_NUMBER, APP_FULL_VERSION_LABEL, APP_VERSION } from './version';
import type {
  ActivityLogEntry,
  AgentProfileMode,
  AgentStepRecord,
  AiTeamMember,
  AppBlueprint,
  AppSettings,
  CatalogProvider,
  ChatMessage,
  ChatThread,
  ComposerMode,
  CustomProviderDefinition,
  CustomToolPlugin,
  DocumentAttachment,
  EffortLevel,
  FlutterProjectConfig,
  GeneratedFile,
  GitHubConfig,
  GoogleAccountProfile,
  ImageAttachment,
  McpToolId,
  PrivateSpaceEntry,
  ProjectNoteItem,
  PromptSnippet,
  ProviderConfig,
  QueuedJob,
  SecretEnvVar,
  SpeedMode,
  TargetStack,
  TermuxExecCard,
  ThinkingEffort,
  ThinkingLevel,
  UiExperienceMode,
  VideoAttachment,
  WorkspaceCheckpoint,
  WorkspaceProject,
} from './types/ai';

const STARTER_PROMPTS: Array<{
  title: string;
  desc: string;
  mode: ComposerMode;
  prompt: string;
}> = [
  {
    title: '11-Agent Build: Task Tracker APK',
    desc: 'Run all 11 autonomous agents from spec → UI → QA → GitHub CI workflow.',
    mode: 'agent-pipeline',
    prompt:
      'Build a dark-themed offline-first Android Task & Pomodoro Tracker app with Capacitor, React, localStorage persistence, and a GitHub Actions APK workflow.',
  },
  {
    title: '11-Agent Build: Expense Manager',
    desc: 'Full architecture, security audit, and generated Live Files ready to push.',
    mode: 'agent-pipeline',
    prompt:
      'Create a minimalist dark-mode Expense & Budget Splitter mobile app with TypeScript charts, CSV export, and Capacitor Android manifest.',
  },
  {
    title: 'Kotlin / Capacitor SSE Bridge',
    desc: 'Quick Pro IDE chat answer with syntax-highlighted runnable code.',
    mode: 'chat',
    prompt:
      'Write a clean Capacitor Android Java plugin pattern using ExecutorService to stream SSE chunks safely to the WebView without blocking the main UI thread.',
  },
  {
    title: 'Compare Free Coding Models',
    desc: 'Compare keyless Pollinations, Gemini Flash, Groq, and OpenRouter :free.',
    mode: 'chat',
    prompt:
      'Compare Pollinations keyless, Gemini 2.5 Flash free tier, Groq Llama 3.3 70B, and OpenRouter :free models for mobile coding workflows.',
  },
];

export interface AppProps {
  initialUiMode?: UiExperienceMode;
}

export function App({ initialUiMode }: AppProps) {
  const [baseProviders, setBaseProviders] = useState<CatalogProvider[]>(() => BOOTSTRAP_PROVIDERS);
  const [catalogSource, setCatalogSource] = useState<'bundled' | 'live'>('bundled');
  const [customProviders, setCustomProviders] = useState<CustomProviderDefinition[]>(() =>
    loadCustomProviders()
  );
  const [configs, setConfigs] = useState<Record<string, ProviderConfig>>(() =>
    loadProviderConfigs()
  );
  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadSettings();
    return initialUiMode ? { ...loaded, uiMode: initialUiMode } : loaded;
  });
  const [githubConfig, setGithubConfig] = useState<GitHubConfig>(() => loadGitHubConfig());
  const [workspaces, setWorkspaces] = useState<WorkspaceProject[]>(() => loadWorkspaces());
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() => loadActiveWorkspaceId());
  const [liveFiles, setLiveFiles] = useState<Record<string, GeneratedFile>>(() => {
    const wss = loadWorkspaces();
    const id = loadActiveWorkspaceId();
    return wss.find((w) => w.id === id)?.liveFiles || loadLiveFiles();
  });
  const [threads, setThreads] = useState<ChatThread[]>(() => {
    const wss = loadWorkspaces();
    const id = loadActiveWorkspaceId();
    return wss.find((w) => w.id === id)?.threads || loadThreads();
  });
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const wss = loadWorkspaces();
    const id = loadActiveWorkspaceId();
    const active = wss.find((w) => w.id === id);
    if (active) return active.activeThreadId ?? active.threads[0]?.id ?? null;
    const existing = loadThreads();
    return existing[0]?.id || null;
  });
  const [snippets, setSnippets] = useState<PromptSnippet[]>(() => loadPromptSnippets());
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(() => loadActivityLogs());
  const [queuedJobs, setQueuedJobs] = useState<QueuedJob[]>(() => loadJobQueue());
  const [enabledMcpTools, setEnabledMcpTools] = useState<McpToolId[]>(() => loadEnabledMcpTools());
  const [customPlugins, setCustomPlugins] = useState<CustomToolPlugin[]>(() => loadCustomToolPlugins());
  const [privateEntries, setPrivateEntries] = useState<PrivateSpaceEntry[]>([]);
  const [lastCompletedAt, setLastCompletedAt] = useState<number | undefined>(undefined);
  const [askFirstMode, setAskFirstMode] = useState(false);
  const [wallpaperMode, setWallpaperMode] = useState<WallpaperMode>(() => loadWallpaperMode());
  const [themeWallpaperId, setThemeWallpaperId] = useState<string>(() => loadThemeWallpaperId());
  const [otaUpdate, setOtaUpdate] = useState<OtaReleaseInfo | null>(null);
  const [otaDismissed, setOtaDismissed] = useState(false);
  const [otaModalOpen, setOtaModalOpen] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const [selection, setSelection] = useState(() => loadActiveSelection());
  const [composerMode, setComposerMode] = useState<ComposerMode>('chat');

  const [input, setInput] = useState('');
  const [pendingScreenshot, setPendingScreenshot] = useState<ImageAttachment | null>(null);
  const [pendingImages, setPendingImages] = useState<ImageAttachment[]>([]);
  const [pendingVideos, setPendingVideos] = useState<VideoAttachment[]>([]);
  const [pendingDocs, setPendingDocs] = useState<DocumentAttachment[]>([]);
  const [annotatingImage, setAnnotatingImage] = useState<ImageAttachment | null>(null);
  const [imageStudioOpen, setImageStudioOpen] = useState(false);
  const [imageStudioInitialPrompt, setImageStudioInitialPrompt] = useState('');
  const [easyGuideIntent, setEasyGuideIntent] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [cooldownProviderName, setCooldownProviderName] = useState('');
  const [pendingCooldownPrompt, setPendingCooldownPrompt] = useState<{
    prompt: string;
    mode: ComposerMode;
    assistantMsgId?: string;
  } | null>(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [providerDrawerInitialId, setProviderDrawerInitialId] = useState<string | null>(null);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelPickerTab, setModelPickerTab] = useState<ModelChip>('free');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [googleAccount, setGoogleAccount] = useState<GoogleAccountProfile | null>(() =>
    loadGoogleAccount()
  );
  const [googleModalOpen, setGoogleModalOpen] = useState(false);
  const [googleModalView, setGoogleModalView] = useState<'account' | 'gemini'>('account');
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [googleAuthMsg, setGoogleAuthMsg] = useState<string | null>(null);
  const [googleAuthErr, setGoogleAuthErr] = useState<string | null>(null);
  const [liveFilesOpen, setLiveFilesOpen] = useState(false);
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [flutterBuilderOpen, setFlutterBuilderOpen] = useState(false);
  const [headerToolsOpen, setHeaderToolsOpen] = useState(false);
  const [termuxConfig, setTermuxConfig] = useState<TermuxConfig>(() => loadTermuxConfig());
  const [editorState, setEditorState] = useState<{ open: boolean; path: string | null }>({
    open: false,
    path: null,
  });
  const [ideWorkbench, setIdeWorkbench] = useState<{ open: boolean; tab: IdeWorkbenchTab }>({
    open: false,
    tab: 'preview',
  });
  const [pushingGitHub, setPushingGitHub] = useState(false);
  const [pushGitHubStatus, setPushGitHubStatus] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceToast, setVoiceToast] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [cloneBlueprint, setCloneBlueprint] = useState<AppBlueprint | null>(null);
  const [analyzingArchive, setAnalyzingArchive] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const isSendingRef = useRef(false);
  const speechStopRef = useRef<(() => void) | null>(null);
  const cloneFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const healedModelSignaturesRef = useRef<Map<string, string>>(new Map());
  const modelHealingInFlightRef = useRef<Set<string>>(new Set());
  const pendingSelfUpgradeRef = useRef<{
    prompt: string;
    assistantMsgId: string;
    threadId: string;
  } | null>(null);
  const vfsRef = useRef<VfsStore | null>(null);
  const vfsSyncedRef = useRef<Map<string, string>>(new Map());
  const [vfsHistory, setVfsHistory] = useState({ canUndo: false, canRedo: false });

  const [execLogOpen, setExecLogOpen] = useState(false);
  const [execEvents, setExecEvents] = useState<ExecutionEvent[]>(() =>
    executionStore.getAllEvents()
  );
  const execEmittedRef = useRef<Set<string>>(new Set());

  useEffect(() => executionStore.subscribe(setExecEvents), []);

  const phaseForStepKind = (kind?: AgentStepRecord['kind']): ExecutionPhase =>
    kind === 'plan'
      ? 'PLAN'
      : kind === 'build'
        ? 'STREAM'
        : kind === 'verify'
          ? 'VERIFY'
          : kind === 'file'
            ? 'WRITE'
            : kind === 'thought'
              ? 'RESEARCH'
              : 'ROUTE';
  const selfUpgradeConfirmRef = useRef<((approved: boolean) => void) | null>(null);
  const termuxAbortRef = useRef<AbortController | null>(null);
  const activeTermuxRunRef = useRef<{
    runId: string;
    threadId: string;
    assistantMsgId: string;
  } | null>(null);

  const uiMode: UiExperienceMode = settings.uiMode === 'pro' ? 'pro' : 'easy';
  const isEasyMode = uiMode === 'easy';

  useEffect(() => {
    applyThemeToDocument(
      settings.themePreset,
      settings.customTheme,
      wallpaperMode,
      themeWallpaperId
    );
  }, [settings.themePreset, settings.customTheme, wallpaperMode, themeWallpaperId]);

  useEffect(() => {
    loadInitialCatalog()
      .then((res) => {
        setBaseProviders(res.providers);
        setCatalogSource(res.source);
      })
      .catch(() => {
        // Bootstrapped providers already available
      });

    discoverLivePollinationsModels()
      .then((discovered) => {
        if (discovered.models.length > 0) {
          setBaseProviders((prev) =>
            prev.map((p) => (p.id === 'pollinations' ? { ...p, models: discovered.models } : p))
          );
        }
        if (discovered.rankedCandidates.length > 0) {
          setSelection((prev) => {
            if (prev.providerId !== 'pollinations') return prev;
            const preferred = discovered.rankedCandidates.includes(prev.modelId)
              ? prev.modelId
              : undefined;
            const nextModel = pickHealthyPollinationsModel(preferred, discovered.rankedCandidates);
            return nextModel !== prev.modelId ? { ...prev, modelId: nextModel } : prev;
          });
          setConfigs((prev) => {
            const pol = prev.pollinations;
            if (!pol) return prev;
            const preferred =
              pol.selectedModelId && discovered.rankedCandidates.includes(pol.selectedModelId)
                ? pol.selectedModelId
                : undefined;
            const nextModel = pickHealthyPollinationsModel(preferred, discovered.rankedCandidates);
            if (nextModel === pol.selectedModelId) return prev;
            return { ...prev, pollinations: { ...pol, selectedModelId: nextModel } };
          });
        }
      })
      .catch(() => {
        // Bundled fallback remains active
      });
  }, []);

  // Live 1-second cooldown countdown timer
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  // Auto-send queued prompt when countdown reaches 0s (if enabled)
  useEffect(() => {
    if (
      cooldownSeconds === 0 &&
      pendingCooldownPrompt &&
      settings.autoRetryAfterCooldown &&
      !streamingMsgId &&
      !isSendingRef.current
    ) {
      const queued = pendingCooldownPrompt;
      setPendingCooldownPrompt(null);
      void runPrompt(
        queued.prompt,
        queued.mode,
        queued.assistantMsgId
          ? { replaceAssistantMsgId: queued.assistantMsgId, skipClarification: true }
          : { skipClarification: true }
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cooldownSeconds, pendingCooldownPrompt, settings.autoRetryAfterCooldown, streamingMsgId]);

  const allProviders = useMemo(() => {
    const customList = customProviders.map(customDefinitionToProvider);
    return [...customList, ...baseProviders];
  }, [customProviders, baseProviders]);

  const providersById = useMemo(() => {
    const map: Record<string, CatalogProvider> = {};
    for (const p of allProviders) map[p.id] = p;
    return map;
  }, [allProviders]);

  // Auto-fetch & self-heal: on startup and whenever a key / OAuth token changes, query the
  // provider's live /models list and persist the best working model. Stale IDs never survive.
  useEffect(() => {
    let cancelled = false;
    const runModelHealing = async () => {
      for (const provider of allProviders) {
        if (cancelled) return;
        const cfg = configs[provider.id];
        if (!cfg || !isProviderConnected(provider, cfg)) continue;
        const hasRealAuth =
          (cfg.keys || []).some((k) => k.enabled && k.key.trim()) ||
          Boolean(cfg.oauthToken?.trim()) ||
          cfg.authMode === 'sign_in';
        if (!hasRealAuth) continue;

        const authSignature = [
          (cfg.keys || [])
            .filter((k) => k.enabled && k.key.trim())
            .map((k) => `${k.id}:${k.key.slice(-8)}`)
            .join(','),
          cfg.oauthToken?.slice(-8) || '',
          cfg.customBaseUrl || '',
        ].join('|');
        if (healedModelSignaturesRef.current.get(provider.id) === authSignature) continue;
        if (modelHealingInFlightRef.current.has(provider.id)) continue;

        modelHealingInFlightRef.current.add(provider.id);
        try {
          const heal = await healProviderModelSelection({ provider, config: cfg });
          healedModelSignaturesRef.current.set(provider.id, authSignature);
          if (heal.models.length > 0) {
            handleUpdateConfig(provider.id, (prev) => ({
              ...prev,
              discoveredModels: heal.models,
              lastModelError: undefined,
              ...(heal.changed && heal.modelId
                ? {
                    selectedModelId: heal.modelId,
                    verifiedModelId: undefined,
                  }
                : {}),
            }));
          } else if (
            provider.id === 'google' &&
            (typeof navigator === 'undefined' || navigator.onLine !== false)
          ) {
            // Quick connection check so a bad/restricted Gemini key shows the exact reason.
            const test = await testProviderConnection(provider, cfg);
            handleUpdateConfig(provider.id, (prev) => ({
              ...prev,
              ...(test.ok
                ? { lastModelError: undefined }
                : { lastModelError: test.message.slice(0, 240), verifiedModelId: undefined }),
            }));
            if (!test.ok) {
              handleAppendLog('AI', 'warn', `Gemini check: ${test.message}`);
            }
          }
          if (heal.changed && heal.modelId) {
            handleModelAutoSwitched(provider.id, heal.modelId);
            handleAppendLog('AI', 'info', `${provider.name}: ${heal.reason}`);
          }
        } catch {
          // Offline or no /models endpoint: keep the current selection untouched.
        } finally {
          modelHealingInFlightRef.current.delete(provider.id);
        }
      }
    };
    void runModelHealing();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configs, allProviders]);

  const activeProvider = providersById[selection.providerId] || allProviders[0];
  const activeConfig = activeProvider ? configs[activeProvider.id] : undefined;
  const activeModelMeta = activeProvider?.models.find((m) => m.id === selection.modelId);
  const activeIsFree = Boolean(
    activeProvider?.authModes[0] === 'keyless' ||
      activeProvider?.freeTier ||
      activeModelMeta?.free ||
      activeConfig?.authMode === 'keyless'
  );
  const activeIsKeyless = Boolean(
    activeProvider?.authModes[0] === 'keyless' || activeConfig?.authMode === 'keyless'
  );
  const activeReady =
    (activeProvider ? isProviderConnected(activeProvider, activeConfig) : false) ||
    settings.useFreeBuiltInMode;

  const connectedCount = useMemo(
    () => allProviders.filter((p) => isProviderConnected(p, configs[p.id])).length,
    [allProviders, configs]
  );

  const liveFilesCount = useMemo(() => Object.keys(liveFiles).length, [liveFiles]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || null,
    [threads, activeThreadId]
  );

  const threadContextPercent = useMemo(() => {
    const limit = activeModelMeta?.ctx || 128_000;
    const conversationChars = (activeThread?.messages || []).reduce(
      (sum, m) => sum + m.content.length,
      0
    );
    // Active project memory: compact PROJECT_MEMORY.md + a small per-file manifest estimate.
    const projectMemoryChars = Object.keys(liveFiles).length
      ? Math.min(
          12_000,
          (liveFiles['PROJECT_MEMORY.md']?.content.length || 0) + Object.keys(liveFiles).length * 120
        )
      : 0;
    const totalChars = settings.systemPrompt.length + conversationChars + projectMemoryChars;
    const estTokens = Math.ceil(totalChars / 4);
    return Math.min(100, Math.max(0, Math.round((estTokens / limit) * 100)));
  }, [activeThread, activeModelMeta, settings.systemPrompt, liveFiles]);

  const previewGate = useMemo(() => validateBuildOutput(liveFiles), [liveFiles]);

  useEffect(() => {
    saveProviderConfigs(configs);
  }, [configs]);

  useEffect(() => {
    saveCustomProviders(customProviders);
  }, [customProviders]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveGitHubConfig(githubConfig);
  }, [githubConfig]);

  useEffect(() => {
    saveLiveFiles(liveFiles);
  }, [liveFiles]);

  // VFS mirror: IndexedDB-backed virtual file system (memory fallback in tests/web).
  useEffect(() => {
    if (!vfsRef.current) {
      vfsRef.current = new VfsStore(createIndexedDbVfsBackend() || new MemoryVfsBackend());
    }
  }, []);

  useEffect(() => {
    const vfs = vfsRef.current;
    if (!vfs) return;
    let cancelled = false;
    void (async () => {
      const prev = vfsSyncedRef.current;
      const next = new Map<string, string>();
      for (const [path, file] of Object.entries(liveFiles)) {
        next.set(path, file.content);
        if (prev.get(path) !== file.content) await vfs.writeFile(path, file.content);
      }
      for (const path of prev.keys()) {
        if (!next.has(path)) await vfs.deleteFile(path);
      }
      if (!cancelled) vfsSyncedRef.current = next;
    })();
    return () => {
      cancelled = true;
    };
  }, [liveFiles]);

  useEffect(() => {
    saveThreads(threads);
  }, [threads]);

  useEffect(() => {
    saveActiveSelection(selection);
  }, [selection]);

  useEffect(() => {
    savePromptSnippets(snippets);
  }, [snippets]);

  useEffect(() => {
    saveActiveWorkspaceId(activeWorkspaceId);
  }, [activeWorkspaceId]);

  // Mirror active workspace threads & liveFiles into isolated workspaces array cleanly
  useEffect(() => {
    setWorkspaces((prev) =>
      prev.map((ws) =>
        ws.id === activeWorkspaceId
          ? {
              ...ws,
              threads,
              activeThreadId,
              liveFiles,
              updatedAt: Date.now(),
            }
          : ws
      )
    );
  }, [threads, activeThreadId, liveFiles, activeWorkspaceId]);

  useEffect(() => {
    saveWorkspaces(workspaces);
  }, [workspaces]);

  const handleCheckForUpdates = async (manual = false) => {
    if (checkingUpdates) return;
    setCheckingUpdates(true);
    try {
      const res = await checkAppOtaUpdate(APP_VERSION);
      if (res?.hasUpdate) {
        setOtaUpdate(res);
        setOtaDismissed(false);
        setOtaModalOpen(true);
      } else if (manual) {
        setVoiceToast(`You're on the latest version (v${APP_VERSION}).`);
        setTimeout(() => setVoiceToast(null), 2600);
      }
    } catch {
      if (manual) {
        setVoiceToast('Update check failed — check your internet connection.');
        setTimeout(() => setVoiceToast(null), 2600);
      }
    } finally {
      setCheckingUpdates(false);
    }
  };

  // One-tap install of a freshly self-upgraded APK using the existing updater/installer flow.
  const handleInstallSelfUpgradeApk = (apkUrl: string) => {
    setOtaUpdate({
      hasUpdate: true,
      latestVersion: `v${APP_VERSION} (self-upgrade)`,
      releaseUrl: apkUrl,
      apkUrl,
      releaseNotes:
        'Self-upgraded build ready. Download & install to update in place — aapka data safe rahega.',
    });
    setOtaDismissed(false);
    setOtaModalOpen(true);
  };

  // Fetches the failed Actions logs and re-runs the build pipeline with them as context.
  const handleAutoFixBuildError = async (actionsUrl: string) => {
    const runId = Number(actionsUrl.match(/\/runs\/(\d+)/)?.[1] || 0);
    if (!runId) {
      setVoiceToast('Actions run ID nahi mila — build link khol kar dobara try karein.');
      setTimeout(() => setVoiceToast(null), 3000);
      return;
    }
    setVoiceToast(`Build logs fetch ho rahe hain (run ${runId})…`);
    try {
      const logs = await fetchFailedActionsJobLogs(githubConfig, runId);
      setVoiceToast(null);
      await runPrompt(
        [
          `GitHub Actions build fail ho gaya (run ${runId}). Neeche failed logs hain.`,
          `Project files fix karo, phir rebuild ke liye push karo. Har file complete rakho (no // TODO, no skipped files).`,
          `\n--- FAILED BUILD LOGS ---\n${logs.slice(0, 14_000)}`,
        ].join('\n'),
        'agent-pipeline'
      );
    } catch (err) {
      setVoiceToast(`Logs fetch failed: ${(err as Error).message}`);
      setTimeout(() => setVoiceToast(null), 3200);
    }
  };

  // Startup OTA check against the latest GitHub release (opens the update dialog once)
  useEffect(() => {
    void handleCheckForUpdates(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resume pending offline jobs when connectivity returns
  useEffect(() => {
    const onOnline = () => {
      handleResumeJobQueue();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the app returns from background (kept alive by the foreground service), drop stale
  // route cooldowns and resume any queued work so network drops never strand a build.
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AiKeepAlive')) {
      return;
    }
    let handle: { remove: () => Promise<void> } | null = null;
    let disposed = false;
    AiKeepAlive.addListener('appResumed', () => {
      clearAllRouteCooldowns();
      handleResumeJobQueue();
    })
      .then((h) => {
        if (disposed) {
          h.remove().catch(() => {});
        } else {
          handle = h;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      handle?.remove().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [activeThread?.messages.length, streamingMsgId]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0],
    [workspaces, activeWorkspaceId]
  );

  const activeTeammate = useMemo(
    () =>
      activeWorkspace?.teamMembers?.find((m) => m.id === activeWorkspace.activeTeamMemberId) ||
      null,
    [activeWorkspace]
  );

  const activeProfileMeta = useMemo(
    () =>
      AGENT_PROFILES.find((p) => p.id === (settings.agentProfile || 'chat')) ||
      AGENT_PROFILES[0],
    [settings.agentProfile]
  );

  const companionPet = useMemo(
    () =>
      enabledMcpTools.includes('ai-companion')
        ? computeCompanionPetState({
            isStreaming: Boolean(streamingMsgId),
            isPipelineRunning: Boolean(
              streamingMsgId && (composerMode === 'agent-pipeline' || composerMode === 'clone-app')
            ),
            hasError: false,
            cooldownSeconds,
            lastCompletedAt,
          })
        : null,
    [enabledMcpTools, streamingMsgId, composerMode, cooldownSeconds, lastCompletedAt]
  );

  const handleUpdateNotes = (nextNotes: ProjectNoteItem[]) => {
    setWorkspaces((prev) =>
      prev.map((ws) => (ws.id === activeWorkspaceId ? { ...ws, notes: nextNotes } : ws))
    );
  };

  const handleUpdateTeamMembers = (nextMembers: AiTeamMember[]) => {
    setWorkspaces((prev) =>
      prev.map((ws) => (ws.id === activeWorkspaceId ? { ...ws, teamMembers: nextMembers } : ws))
    );
  };

  const handleSelectActiveTeammate = (memberId: string | null) => {
    setWorkspaces((prev) =>
      prev.map((ws) =>
        ws.id === activeWorkspaceId ? { ...ws, activeTeamMemberId: memberId } : ws
      )
    );
  };

  const handleInjectPrivateToEnv = (entry: PrivateSpaceEntry) => {
    const envVar = convertPrivateEntryToEnvVar(entry);
    const currentVars = activeWorkspace?.envVars || [];
    const nextVars = [
      ...currentVars.filter((v) => v.key !== envVar.key),
      envVar,
    ];
    handleUpdateEnvVars(nextVars);
    handleAppendLog('Queue', 'info', `Injected encrypted key "${envVar.key}" into workspace .env Vault.`);
  };

  const handleAppendLog = (
    source: ActivityLogEntry['source'],
    level: ActivityLogEntry['level'],
    message: string
  ) => {
    setActivityLogs(appendActivityLog(source, level, maskSecretTokens(message)));
  };

  const handleSwitchWorkspace = (nextId: string) => {
    const target = workspaces.find((w) => w.id === nextId);
    if (!target || nextId === activeWorkspaceId) return;
    setActiveWorkspaceId(nextId);
    setThreads(target.threads || []);
    setActiveThreadId(target.activeThreadId ?? target.threads[0]?.id ?? null);
    setLiveFiles(target.liveFiles || {});
    setGithubConfig((prev) => ({ ...prev, repo: target.githubRepo || prev.repo }));
    handleAppendLog('Queue', 'info', `Switched workspace → ${target.name}`);
  };

  const handleCreateWorkspace = (name: string) => {
    const created = createNewWorkspace({
      name,
      targetStack: settings.targetStack,
      githubRepo: name.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
    });
    setWorkspaces((prev) => [created, ...prev]);
    setActiveWorkspaceId(created.id);
    setThreads([]);
    setActiveThreadId(null);
    setLiveFiles({});
    setGithubConfig((prev) => ({ ...prev, repo: created.githubRepo }));
    handleAppendLog('Queue', 'success', `Created workspace "${created.name}"`);
  };

  const handleSaveCheckpoint = (
    label: string,
    snapshotFiles?: Record<string, GeneratedFile>,
    isAuto = false
  ) => {
    const targetFiles = snapshotFiles || liveFiles;
    const count = Object.keys(targetFiles).length;
    if (count === 0) return;
    const cp: WorkspaceCheckpoint = {
      id: `cp_${Date.now()}`,
      label,
      createdAt: Date.now(),
      fileCount: count,
      auto: isAuto,
      files: { ...targetFiles },
    };
    setWorkspaces((prev) =>
      prev.map((ws) =>
        ws.id === activeWorkspaceId
          ? { ...ws, checkpoints: [cp, ...(ws.checkpoints || [])].slice(0, 20) }
          : ws
      )
    );
    if (!isAuto) {
      handleAppendLog('APK', 'info', `Saved checkpoint: ${label} (${count} files)`);
    }
    void vfsRef.current?.saveCheckpoint(label).then(() => refreshVfsHistory());
  };

  const handleRestoreCheckpoint = (checkpointId: string) => {
    const cp = activeWorkspace?.checkpoints.find((c) => c.id === checkpointId);
    if (!cp) return;
    setLiveFiles({ ...cp.files });
    handleAppendLog('APK', 'success', `Restored checkpoint "${cp.label}" (${cp.fileCount} files)`);
  };

  const handleUndoLastCheckpoint = () => {
    const cps = activeWorkspace?.checkpoints || [];
    if (cps.length === 0) {
      setVoiceToast('No earlier checkpoint available to undo yet.');
      setTimeout(() => setVoiceToast(null), 2400);
      return;
    }
    const target = cps[0];
    setLiveFiles({ ...target.files });
    handleAppendLog('APK', 'success', `Checkpoint Undo: restored "${target.label}" (${target.fileCount} files)`);
    setVoiceToast(`Restored checkpoint (${target.fileCount} files)`);
    setTimeout(() => setVoiceToast(null), 2500);
  };

  const refreshVfsHistory = () => {
    const vfs = vfsRef.current;
    setVfsHistory({
      canUndo: Boolean(vfs?.canUndo()),
      canRedo: Boolean(vfs?.canRedo()),
    });
  };

  const restoreFromVfs = async (checkpointLabel: string) => {
    const vfs = vfsRef.current;
    if (!vfs) return;
    const restored: Record<string, GeneratedFile> = {};
    for (const meta of await vfs.listFiles()) {
      restored[meta.path] = {
        path: meta.path,
        content: await vfs.readText(meta.path),
        updatedAt: Date.now(),
        agentName: 'VFS Restore',
      };
    }
    vfsSyncedRef.current = new Map(
      Object.entries(restored).map(([path, file]) => [path, file.content])
    );
    setLiveFiles(restored);
    refreshVfsHistory();
    handleAppendLog('APK', 'success', `VFS restore: ${checkpointLabel}`);
    setVoiceToast(`VFS restore ✓ ${checkpointLabel}`);
    setTimeout(() => setVoiceToast(null), 2500);
  };

  const handleVfsUndo = async () => {
    const checkpoint = await vfsRef.current?.undo();
    if (!checkpoint) {
      setVoiceToast('Koi VFS checkpoint nahi mila.');
      setTimeout(() => setVoiceToast(null), 2200);
      return;
    }
    await restoreFromVfs(`Undo → ${checkpoint.label}`);
  };

  const handleVfsRedo = async () => {
    const checkpoint = await vfsRef.current?.redo();
    if (!checkpoint) {
      setVoiceToast('Redo karne ke liye kuch nahi hai.');
      setTimeout(() => setVoiceToast(null), 2200);
      return;
    }
    await restoreFromVfs(`Redo → ${checkpoint.label}`);
  };

  const handleDownloadLiveFilesZip = async () => {
    const fileList = Object.values(liveFiles);
    if (fileList.length === 0) {
      setVoiceToast('Generate or clone an app first before exporting.');
      setTimeout(() => setVoiceToast(null), 2400);
      return;
    }
    const blob = await exportFilesAsZipBlob(liveFiles);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeWorkspace?.name || 'clone-x-pro-app').replace(/[^a-z0-9-_]+/gi, '_')}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    handleAppendLog('APK', 'success', `Exported ${fileList.length} live workspace file(s) as ZIP.`);
    setVoiceToast(`Exported ${fileList.length} files (.zip)`);
    setTimeout(() => setVoiceToast(null), 2400);
  };

  const handleAutoFixPreviewError = async (consoleError: string): Promise<boolean> => {
    const previewFile =
      liveFiles['www/index.html'] ||
      liveFiles['index.html'] ||
      liveFiles['src/App.tsx'] ||
      liveFiles['lib/main.dart'];
    if (!previewFile) return false;
    try {
      const fixRes = await executeWithAutoFailover({
        providersById,
        configs,
        settings,
        primaryProviderId: selection.providerId,
        primaryModelId: selection.modelId,
        messages: [
          {
            id: `preview_autofix_${Date.now()}`,
            role: 'user',
            content: [
              `Fix this runtime Preview console error in "${previewFile.path}" immediately and return ONLY the complete runnable file using:`,
              `<<<FILE path="${previewFile.path}">>>`,
              `<complete corrected code>`,
              `<<<END_FILE>>>`,
              `\nRuntime Error: ${consoleError}`,
              `\nCurrent "${previewFile.path}":\n${previewFile.content.slice(0, 12000)}`,
            ].join('\n'),
            createdAt: Date.now(),
          },
        ],
        signal: new AbortController().signal,
        onUpdateConfig: handleUpdateConfig,
        onModelAutoSwitched: handleModelAutoSwitched,
        onProgress: () => {},
      });
      const extracted = extractGeneratedFiles(fixRes.content, 'Auto-Fixer (Preview)');
      if (extracted.length > 0) {
        handleAddFiles(extracted);
        handleAppendLog('AI', 'success', `Auto-fixed Preview runtime error across ${extracted.length} file(s).`);
        return true;
      }
    } catch (err) {
      handleAppendLog('AI', 'warn', `Preview auto-fix attempt skipped: ${sanitizeUserFacingError((err as Error).message)}`);
    }
    return false;
  };

  // Resume an incomplete generation from the Preview tab: re-run the last user prompt.
  const handleRetryLastPrompt = () => {
    if (isSendingRef.current || streamingMsgId) {
      setVoiceToast('Ek task abhi chal raha hai — complete hone ka wait karein.');
      setTimeout(() => setVoiceToast(null), 2600);
      return;
    }
    const lastUser = [...(activeThread?.messages || [])]
      .reverse()
      .find((m) => m.role === 'user' && m.content.trim());
    if (!lastUser) {
      setVoiceToast('Koi pichla prompt nahi mila — chat me app ka idea likhein.');
      setTimeout(() => setVoiceToast(null), 2800);
      return;
    }
    setIdeWorkbench({ open: false, tab: 'preview' });
    void runPrompt(
      lastUser.content,
      lastUser.mode === 'fix-code' ? 'fix-code' : 'agent-pipeline'
    );
  };

  // Resume a failed pipeline: generated files are already in the workspace, so the rerun
  // skips them and continues from the step that stopped.
  const handleResumePipeline = (msg: ChatMessage, stepNumber: number) => {
    if (isSendingRef.current || streamingMsgId) return;
    const prompt = msg.pipelinePrompt?.trim();
    if (!prompt) return;
    handleAppendLog('AI', 'info', `Resuming pipeline from step ${stepNumber}…`);
    void runPrompt(
      prompt,
      msg.mode && ['agent-pipeline', 'clone-app', 'fix-code'].includes(msg.mode)
        ? msg.mode
        : 'agent-pipeline',
      { replaceAssistantMsgId: msg.id, skipClarification: true }
    );
  };

  const handleResolveDiffReview = (
    msg: ChatMessage,
    action: 'accept-all' | 'accept-file' | 'revert-file',
    path?: string
  ) => {
    const review = msg.diffReview;
    if (!review) return;
    if (action === 'revert-file' && path) {
      const original = review.originals[path];
      if (original !== undefined) {
        setLiveFiles((prev) =>
          prev[path]
            ? { ...prev, [path]: { ...prev[path], content: original, updatedAt: Date.now() } }
            : prev
        );
      }
    }
    const nextDiffs =
      action === 'accept-all' ? [] : review.diffs.filter((d) => d.path !== path);
    const nextOriginals = { ...review.originals };
    if (action === 'accept-all') {
      for (const key of Object.keys(nextOriginals)) delete nextOriginals[key];
    } else if (path) {
      delete nextOriginals[path];
    }
    const threadId = activeThreadId;
    if (threadId) {
      createOrUpdateThreadMessage(threadId, msg.id, {
        diffReview:
          nextDiffs.length > 0
            ? { diffs: nextDiffs, originals: nextOriginals }
            : undefined,
      });
    }
    handleAppendLog(
      'AI',
      'info',
      action === 'revert-file'
        ? `Reverted AI edit: ${path}`
        : `Accepted AI edit: ${path || 'all files'}`
    );
  };

  const handleUpdateEnvVars = (nextVars: SecretEnvVar[]) => {    setWorkspaces((prev) =>
      prev.map((ws) => (ws.id === activeWorkspaceId ? { ...ws, envVars: nextVars } : ws))
    );
  };

  const handleAddFiles = (newFiles: GeneratedFile[]) => {
    setLiveFiles((prev) => {
      const next = { ...prev };
      for (const f of newFiles) next[f.path] = f;
      return next;
    });
  };

  const handleImportBackup = (backup: WorkspaceBackupFile) => {
    setWorkspaces(backup.workspaces);
    const first = backup.workspaces[0];
    if (first) {
      setActiveWorkspaceId(first.id);
      setThreads(first.threads || []);
      setActiveThreadId(first.activeThreadId ?? first.threads[0]?.id ?? null);
      setLiveFiles(first.liveFiles || {});
    }
    if (backup.snippets?.length) setSnippets(backup.snippets);
    if (backup.mcpToolsEnabled?.length) {
      setEnabledMcpTools(backup.mcpToolsEnabled);
    }
    if (backup.customPlugins?.length) {
      setCustomPlugins(backup.customPlugins);
      saveCustomToolPlugins(backup.customPlugins);
    }
    handleAppendLog('Queue', 'success', `Imported ${backup.workspaces.length} workspace backup.`);
  };

  const handleQuickRailwayDeploy = async () => {
    const deployMeta = getDeployTargetMeta(settings.deployTargets?.activeTarget);
    handleAppendLog('Railway', 'info', `Launching 1-tap ${deployMeta.label} deployment…`);
    if (!isDeployTargetConfigured(settings, githubConfig)) {
      setSettingsOpen(true);
      setVoiceToast(`Configure ${deployMeta.label} token / hook in Settings first.`);
      setTimeout(() => setVoiceToast(null), 2600);
      return;
    }
    try {
      const repoSlug =
        githubConfig.username && githubConfig.repo
          ? `${githubConfig.username}/${githubConfig.repo}`
          : undefined;
      const res = await deployToActiveTarget({
        settings,
        githubConfig,
        files: liveFiles,
        repoSlug,
        onStatus: (phase, detail) => handleAppendLog('Railway', 'info', `${phase}: ${detail}`),
      });
      setWorkspaces((prev) =>
        prev.map((ws) =>
          ws.id === activeWorkspaceId ? { ...ws, railwayLiveUrl: res.liveUrl } : ws
        )
      );
      setIdeWorkbench({ open: true, tab: 'preview' });
    } catch (err) {
      handleAppendLog('Railway', 'error', (err as Error).message);
      setIdeWorkbench({ open: true, tab: 'terminal' });
    }
  };

  const handleResumeJobQueue = () => {
    const list = loadJobQueue();
    for (const j of list) {
      if (j.status !== 'pending') continue;
      updateQueuedJob(j.id, { status: 'running' });
      if (j.kind === 'github-push') {
        void handlePushLiveFilesToGitHub(String(j.payload.commitMessage || 'feat: queued push'));
        updateQueuedJob(j.id, { status: 'completed' });
      } else {
        updateQueuedJob(j.id, { status: 'completed' });
      }
    }
    setQueuedJobs(loadJobQueue());
    handleAppendLog('Queue', 'success', 'Processed pending offline build queue.');
  };

  const handleSaveConfig = (providerId: string, config: ProviderConfig) => {
    clearProviderSessionBlocked(providerId);
    clearRouteCooldown(providerId);
    setCooldownSeconds(0);
    setConfigs((prev) => ({ ...prev, [providerId]: config }));
  };

  const handleSwitchActiveEngine = (providerId: string, modelId: string) => {
    clearProviderSessionBlocked(providerId);
    setSelection({ providerId, modelId });
    // Keep the top bar, the active API call and persisted config in sync immediately.
    setConfigs((prev) => {
      const existing = prev[providerId];
      if (!existing || (existing.selectedModelId === modelId && !existing.lastModelError)) {
        return prev;
      }
      return {
        ...prev,
        [providerId]: {
          ...existing,
          selectedModelId: modelId,
          lastModelError: undefined,
        },
      };
    });
    const key = providerId === 'pollinations' ? 'endpoint:pollinations' : `provider:${providerId}`;
    if (getRouteCooldownRemainingMs(key) === 0) {
      setCooldownSeconds(0);
      setPendingCooldownPrompt(null);
    }
  };

  // Starts a Web (instant preview) or Flutter (APK via GitHub Actions) project from the builder card.
  // Play Store review & competitor research used by the App Cloner Studio.
  const handleResearchApp = (input: {
    appName: string;
    packageName?: string;
    notes?: string;
  }): Promise<AppResearchReport> =>
    researchAppForRebuild({
      ...input,
      providersById,
      configs,
      settings,
      primaryProviderId: selection.providerId,
      primaryModelId: selection.modelId,
      onUpdateConfig: handleUpdateConfig,
      onModelAutoSwitched: handleModelAutoSwitched,
    });

  const handleStartProjectBuild = (
    config: FlutterProjectConfig,
    stack: 'html5' | 'flutter'
  ) => {
    setSettings((prev) => ({ ...prev, targetStack: stack, flutterConfig: config }));
    setFlutterBuilderOpen(false);
    setComposerMode('agent-pipeline');
    const prompt =
      stack === 'flutter'
        ? buildFlutterProjectPrompt(config)
        : `${config.appName} ke liye ek clean, responsive web app banao (HTML + CSS + vanilla JS, mobile-first, modern dark UI). App name: ${config.appName}.`;
    void runPrompt(prompt, 'agent-pipeline', { targetStackOverride: stack });
  };

  const handleUpdateUnifiedApiKey = (providerId: string, rawKey: string) => {
    const clean = rawKey.trim();
    clearRouteCooldown(`provider:${providerId}`);
    setCooldownSeconds(0);
    setConfigs((prev) => {
      const existing = prev[providerId];
      const defaultModel =
        existing?.selectedModelId ||
        getRecommendedDefaultModelId(providerId, providersById[providerId]);
      return {
        ...prev,
        [providerId]: {
          ...(existing || {
            providerId,
            authMode: 'key' as const,
            rotationMode: 'failover' as const,
            roundRobinIndex: 0,
          }),
          providerId,
          authMode: 'key' as const,
          selectedModelId: defaultModel,
          keys: clean
            ? [
                {
                  id: existing?.keys?.[0]?.id || 'primary',
                  label: existing?.keys?.[0]?.label || 'Primary Key',
                  key: clean,
                  enabled: true,
                  requestsCount: existing?.keys?.[0]?.requestsCount || 0,
                },
                ...(existing?.keys?.slice(1) || []),
              ]
            : existing?.keys?.slice(1) || [],
        },
      };
    });
  };

  const handleOpenSettingsApiKeys = () => {
    // Single API-key hub: everything lives in the Connect Provider drawer now.
    setProvidersOpen(true);
  };

  const geminiReady = isGeminiReady(configs.google, googleAccount);

  const handleSignInGoogle = async (includeGeminiScope = true) => {
    setGoogleSigningIn(true);
    setGoogleAuthErr(null);
    setGoogleAuthMsg(null);
    try {
      const res = await signInWithGoogleOAuth({
        oauthClientId: settings.googleOAuthClientId,
        includeGeminiScope,
        loginHint: googleAccount?.email,
      });
      setGoogleAccount(res.profile);
      if (res.geminiOAuthReady && res.profile.accessToken) {
        clearRouteCooldown('provider:google');
        setConfigs((prev) => ({
          ...prev,
          google: {
            ...(prev.google || {
              providerId: 'google',
              keys: [],
              rotationMode: 'failover' as const,
              roundRobinIndex: 0,
            }),
            providerId: 'google',
            authMode: 'sign_in' as const,
            oauthToken: res.profile.accessToken,
            selectedModelId: 'gemini-4-hydrogen',
          },
        }));
        setSelection({ providerId: 'google', modelId: 'gemini-4-hydrogen' });
        setGoogleAuthMsg(`Signed in as ${res.profile.email} ✓ Gemini scope connected`);
      } else {
        setGoogleAuthMsg(`Signed in as ${res.profile.email}. Tap "Connect Free Gemini" below.`);
      }
    } catch (err) {
      const msg = (err as Error).message || 'Google Sign-In failed.';
      if (msg === 'GOOGLE_CLIENT_ID_REQUIRED') {
        setGoogleAuthErr(
          'On desktop/web browsers, enter a Google OAuth Client ID (optional) OR tap "Connect Free Gemini" below to paste a free AI Studio key.'
        );
      } else {
        setGoogleAuthErr(msg);
      }
      setGoogleModalView('account');
      setGoogleModalOpen(true);
    } finally {
      setGoogleSigningIn(false);
    }
  };

  const handleSignOutGoogle = () => {
    saveGoogleAccount(null);
    setGoogleAccount(null);
    setGoogleAuthMsg(null);
    setGoogleAuthErr(null);
    setConfigs((prev) => {
      const g = prev.google;
      if (!g || g.authMode !== 'sign_in') return prev;
      return {
        ...prev,
        google: {
          ...g,
          authMode: g.keys.length > 0 ? 'key' : 'keyless',
          oauthToken: '',
        },
      };
    });
  };

  const handleConnectFreeGemini = async () => {
    setGoogleAuthErr(null);
    const res = await connectFreeGeminiForAccount({
      account: googleAccount,
      googleConfig: configs.google,
      onActivateExistingKey: () => {
        clearRouteCooldown('provider:google');
        setSelection({
          providerId: 'google',
          modelId: configs.google?.selectedModelId || 'gemini-4-hydrogen',
        });
      },
      onActivateOAuthToken: (accessToken) => {
        clearRouteCooldown('provider:google');
        setConfigs((prev) => ({
          ...prev,
          google: {
            ...(prev.google || {
              providerId: 'google',
              keys: [],
              rotationMode: 'failover' as const,
              roundRobinIndex: 0,
            }),
            providerId: 'google',
            authMode: 'sign_in' as const,
            oauthToken: accessToken,
            selectedModelId: configs.google?.selectedModelId || 'gemini-4-hydrogen',
          },
        }));
        setSelection({
          providerId: 'google',
          modelId: configs.google?.selectedModelId || 'gemini-4-hydrogen',
        });
      },
    });
    setGoogleAuthMsg(res.message);
    if (res.connected) {
      setVoiceToast(res.message);
      setTimeout(() => setVoiceToast(null), 2600);
    } else {
      setGoogleModalView('gemini');
      setGoogleModalOpen(true);
    }
  };

  const handleSaveGeminiKeyFromModal = (apiKey: string) => {
    handleUpdateUnifiedApiKey('google', apiKey);
    handleSwitchActiveEngine(
      'google',
      configs.google?.selectedModelId || 'gemini-4-hydrogen'
    );
    setGoogleAuthMsg('Gemini key saved ✓ Auto-validating the best working model…');
  };

  const handleUpdateConfig = (
    providerId: string,
    updater: (prev: ProviderConfig) => ProviderConfig
  ) => {
    setConfigs((prev) => {
      const existing = prev[providerId] || {
        providerId,
        authMode: 'key' as const,
        keys: [],
        rotationMode: 'failover' as const,
        roundRobinIndex: 0,
      };
      return { ...prev, [providerId]: updater(existing) };
    });
  };

  const handleModelAutoSwitched = (providerId: string, modelId: string) => {
    setSelection((prev) =>
      prev.providerId === providerId && prev.modelId !== modelId
        ? { ...prev, modelId }
        : prev
    );
    setConfigs((prev) => {
      const existing = prev[providerId];
      if (!existing || existing.selectedModelId === modelId) return prev;
      return {
        ...prev,
        [providerId]: { ...existing, selectedModelId: modelId },
      };
    });
  };

  // Save a GitHub PAT pasted directly inside the chat Setup Guide Card.
  const handleSaveGitHubPatFromCard = (token: string) => {
    const clean = token.trim();
    if (!clean) return;
    void (async () => {
      const account = await connectGitHubAccount(clean).catch(() => null);
      setGithubConfig((prev) => ({
        ...prev,
        token: clean,
        ...(account?.ok && account.username ? { username: account.username } : {}),
      }));
      handleAppendLog(
        'GitHub',
        'success',
        account?.ok && account.username
          ? `GitHub PAT saved · connected as @${account.username}.`
          : 'GitHub PAT saved from chat Setup Guide Card.'
      );
    })();
  };

  const handleSaveTermuxConfig = (next: TermuxConfig) => {
    setTermuxConfig(next);
    saveTermuxConfig(next);
  };

  const patchTermuxExec = (
    threadId: string,
    assistantMsgId: string,
    next: TermuxExecCard
  ) => {
    createOrUpdateThreadMessage(threadId, assistantMsgId, { termuxExec: next });
  };

  const runTermuxInCard = async (
    threadId: string,
    assistantMsgId: string,
    command: string,
    safe = false
  ) => {
    const controller = new AbortController();
    termuxAbortRef.current = controller;
    const startedAt = Date.now();
    let output = '';
    let liveRunId = '';
    activeTermuxRunRef.current = { runId: '', threadId, assistantMsgId };

    patchTermuxExec(threadId, assistantMsgId, {
      runId: 'starting',
      command,
      status: 'running',
      output: '',
      startedAt,
      safe,
    });

    try {
      await runTermuxCommand(
        termuxConfig,
        command,
        (ev) => {
          if (ev.runId) {
            liveRunId = ev.runId;
            activeTermuxRunRef.current = { runId: ev.runId, threadId, assistantMsgId };
          }
          if (ev.type === 'stdout' || ev.type === 'stderr') {
            output = (output + (ev.chunk || '')).slice(-24000);
            patchTermuxExec(threadId, assistantMsgId, {
              runId: liveRunId || 'live',
              command,
              status: 'running',
              output,
              startedAt,
              safe,
            });
          } else if (ev.type === 'done') {
            patchTermuxExec(threadId, assistantMsgId, {
              runId: liveRunId || 'done',
              command,
              status: 'done',
              output,
              exitCode: ev.exitCode,
              durationMs: ev.durationMs,
              startedAt,
              safe,
            });
          } else if (ev.type === 'error') {
            patchTermuxExec(threadId, assistantMsgId, {
              runId: liveRunId || 'error',
              command,
              status: 'error',
              output: `${output}\n${ev.message || 'Bridge error'}`.trim(),
              startedAt,
              safe,
            });
          }
        },
        { signal: controller.signal }
      );
    } catch (err) {
      const aborted = (err as Error).name === 'AbortError' || controller.signal.aborted;
      patchTermuxExec(threadId, assistantMsgId, {
        runId: liveRunId || 'aborted',
        command,
        status: aborted ? 'aborted' : 'error',
        output: `${output}\n${aborted ? '[Stopped by user]' : (err as Error).message}`.trim(),
        startedAt,
        safe,
      });
    } finally {
      if (termuxAbortRef.current === controller) termuxAbortRef.current = null;
      if (activeTermuxRunRef.current?.assistantMsgId === assistantMsgId) {
        activeTermuxRunRef.current = null;
      }
    }
  };

  const handleTermuxAbort = (message: ChatMessage) => {
    const active = activeTermuxRunRef.current;
    termuxAbortRef.current?.abort();
    if (active?.runId) void abortTermuxRun(termuxConfig, active.runId);
    const threadId = active?.threadId || activeThreadId;
    if (threadId && message.termuxExec) {
      patchTermuxExec(threadId, message.id, {
        ...message.termuxExec,
        status: 'aborted',
        output: `${message.termuxExec.output}\n[Stopped by user]`.trim(),
        durationMs:
          message.termuxExec.startedAt > 0
            ? Date.now() - message.termuxExec.startedAt
            : message.termuxExec.durationMs,
      });
    }
  };

  const startTermuxPrompt = (command: string) => {
    const now = Date.now();
    const threadId = activeThreadId || `t_${now}`;
    const userMsg: ChatMessage = {
      id: `m_u_${now}`,
      role: 'user',
      content: `$ ${command}`,
      createdAt: now,
    };
    const assistantMsgId = `m_a_${now + 1}`;
    const ask = shouldAskBeforeRun(command, termuxConfig);
    const safe = isSafeTermuxCommand(command);
    const cardMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: now + 1,
      providerName: 'Termux Bridge',
      modelId: 'local-shell',
      termuxExec: {
        runId: 'pending',
        command,
        status: ask ? 'pending' : 'running',
        output: '',
        startedAt: ask ? 0 : now,
        safe,
      },
    };
    const existing = threads.find((t) => t.id === threadId);
    if (existing) {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? { ...t, updatedAt: now, messages: [...t.messages, userMsg, cardMsg] }
            : t
        )
      );
    } else {
      setThreads((prev) => [
        {
          id: threadId,
          title: `Termux: ${command.slice(0, 32)}`,
          createdAt: now,
          updatedAt: now,
          messages: [userMsg, cardMsg],
        },
        ...prev,
      ]);
      setActiveThreadId(threadId);
    }
    if (!ask) {
      void runTermuxInCard(threadId, assistantMsgId, command, safe);
    }
  };

  // Resolves the human-in-the-loop gate before a self-upgrade pushes to GitHub.
  const handleConfirmSelfUpgradePush = (confirmed: boolean) => {
    const resolver = selfUpgradeConfirmRef.current;
    selfUpgradeConfirmRef.current = null;
    resolver?.(confirmed);
  };

  // Resume the interrupted self-upgrade as soon as a PAT is saved.
  useEffect(() => {
    const pending = pendingSelfUpgradeRef.current;
    if (!pending || !githubConfig.token.trim()) return;
    if (pending.threadId !== activeThreadId) return;
    pendingSelfUpgradeRef.current = null;
    void runPrompt(pending.prompt, undefined, {
      replaceAssistantMsgId: pending.assistantMsgId,
      skipClarification: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [githubConfig.token, activeThreadId]);

  const handleAddCustomProvider = (def: CustomProviderDefinition, initialKey?: string) => {
    clearRouteCooldown(def.id);
    setCooldownSeconds(0);
    setCustomProviders((prev) => [def, ...prev]);
    setConfigs((prev) => ({
      ...prev,
      [def.id]: {
        providerId: def.id,
        customBaseUrl: def.api,
        authMode: def.allowKeyless && !initialKey ? 'keyless' : 'key',
        allowKeyless: Boolean(def.allowKeyless),
        keys: initialKey
          ? [
              {
                id: `k_${Date.now()}`,
                label: 'Primary Key',
                key: initialKey,
                enabled: true,
                requestsCount: 0,
              },
            ]
          : [],
        rotationMode: 'failover',
        roundRobinIndex: 0,
        selectedModelId: def.modelId,
      },
    }));
    setSelection({ providerId: def.id, modelId: def.modelId });
  };

  const handleDeleteCustomProvider = (providerId: string) => {
    setCustomProviders((prev) => prev.filter((c) => c.id !== providerId));
    setConfigs((prev) => {
      const next = { ...prev };
      delete next[providerId];
      return next;
    });
  };

  const handleSyncModelsDev = async () => {
    const synced = await syncLiveModelsDevCatalog();
    setBaseProviders(synced.providers);
    setCatalogSource(synced.source);
  };

  const createOrUpdateThreadMessage = (
    threadId: string,
    messageId: string,
    patch: Partial<ChatMessage>
  ) => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              updatedAt: Date.now(),
              messages: t.messages.map((m) =>
                m.id === messageId ? { ...m, ...patch } : m
              ),
            }
          : t
      )
    );
  };

  const handlePushLiveFilesToGitHub = async (customCommitMsg?: string) => {
    if (liveFilesCount === 0) {
      setLiveFilesOpen(true);
      return;
    }
    const derivedRepo =
      githubConfig.repo.trim() ||
      (activeWorkspace?.name || 'clone-x-app')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '') ||
      'clone-x-app';
    if (!githubConfig.token.trim() || !githubConfig.username.trim()) {
      setSettingsOpen(true);
      return;
    }
    const effectiveGithub = { ...githubConfig, repo: derivedRepo };
    if (!githubConfig.repo.trim()) {
      // Auto-name the repo from the workspace so the first push creates it in the user's account.
      setGithubConfig((prev) => ({ ...prev, repo: derivedRepo }));
    }
    setPushingGitHub(true);
    setPushGitHubStatus('Connecting to GitHub REST API…');

    const now = Date.now();
    const msgId = `m_gh_${now}`;
    let targetThreadId = activeThreadId;
    const statusMsg: ChatMessage = {
      id: msgId,
      role: 'assistant',
      content: `Pushing ${liveFilesCount} generated files to \`${effectiveGithub.username}/${effectiveGithub.repo}\` (${effectiveGithub.branch})…`,
      createdAt: now,
      providerName: 'Git & CI/CD Engineer',
      modelId: 'github-rest-v3',
    };

    if (!targetThreadId) {
      targetThreadId = `t_${now}`;
      setThreads((prev) => [
        {
          id: targetThreadId!,
          title: `Push ${effectiveGithub.repo}`,
          createdAt: now,
          updatedAt: now,
          messages: [statusMsg],
        },
        ...prev,
      ]);
      setActiveThreadId(targetThreadId);
    } else {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? { ...t, updatedAt: now, messages: [...t.messages, statusMsg] }
            : t
        )
      );
    }

    try {
      const summary = await pushLiveFilesToGitHub({
        config: effectiveGithub,
        files: liveFiles,
        commitMessage:
          customCommitMsg || `feat: push ${liveFilesCount} generated files via Clone X Pro`,
        onStatus: (s) => setPushGitHubStatus(s),
      });
      setPushGitHubStatus(`Pushed commit ${summary.commitSha.slice(0, 8)} to ${summary.branch}`);
      createOrUpdateThreadMessage(targetThreadId, msgId, {
        content: `Successfully pushed **${summary.fileCount} files** to \`${summary.owner}/${summary.repo}\` on branch \`${summary.branch}\`. GitHub Actions APK compilation will run automatically if \`.github/workflows/build-apk.yml\` is included.`,
        githubPush: summary,
      });
    } catch (err) {
      const cleanErr = sanitizeUserFacingError((err as Error).message);
      setPushGitHubStatus(cleanErr);
      createOrUpdateThreadMessage(targetThreadId, msgId, {
        content: '',
        error: cleanErr,
      });
    } finally {
      setPushingGitHub(false);
    }
  };

  const runPrompt = async (
    promptText: string,
    overrideMode?: ComposerMode,
    options?: {
      replaceAssistantMsgId?: string;
      explicitBlueprint?: AppBlueprint | null;
      explicitScreenshot?: ImageAttachment | null;
      skipClarification?: boolean;
      initialAssistantContent?: string;
      targetStackOverride?: TargetStack;
    }
  ) => {
    const activeBp =
      options?.explicitBlueprint !== undefined ? options.explicitBlueprint : cloneBlueprint;
    const activeShot =
      options?.explicitScreenshot !== undefined ? options.explicitScreenshot : pendingScreenshot;
    const attachedImgs = [
      ...pendingImages,
      ...(activeShot ? [activeShot] : []),
      ...pendingVideos.flatMap((v) => v.frames),
    ];
    const hasAttachedMedia =
      attachedImgs.length > 0 || pendingVideos.length > 0 || pendingDocs.length > 0;

    const slashAction = parseSlashAction(promptText);
    const trimmedInput = slashAction.cleanPrompt.trim();
    let modeToRun = overrideMode ?? composerMode;
    if (slashAction.command === 'undo') {
      if (vfsRef.current?.canUndo()) void handleVfsUndo();
      else handleUndoLastCheckpoint();
      return;
    }
    if (slashAction.command === 'redo') {
      void handleVfsRedo();
      return;
    }
    if (slashAction.command === 'plan') {
      modeToRun = 'plan';
    } else if (slashAction.command === 'build') {
      modeToRun = 'agent-pipeline';
    }

    // Typed follow-up to an unanswered Web/Flutter/Guide choice card ("ha flutter me banao").
    let followUpContextPrompt = '';
    if (!options?.replaceAssistantMsgId && activeThread) {
      const pendingChoiceMsg = [...activeThread.messages]
        .reverse()
        .find((m) => m.clarificationCard && !m.clarificationCard.selectedOptionId);
      if (pendingChoiceMsg?.clarificationCard) {
        const lowerInput = trimmedInput.toLowerCase();
        const wantsFlutter = /\b(flutter|apk|android app|dart)\b/.test(lowerInput);
        const wantsWeb = /\b(web|html|browser|preview)\b/.test(lowerInput);
        const wantsGuide =
          !wantsFlutter && !wantsWeb && /\b(guide|steps?|samjha|explain|sirf|code only|plan)\b/.test(lowerInput);
        if (wantsFlutter || wantsWeb || wantsGuide) {
          followUpContextPrompt = pendingChoiceMsg.clarificationCard.originalPrompt;
          modeToRun = wantsGuide ? 'chat' : 'agent-pipeline';
          options = {
            ...(options || {}),
            replaceAssistantMsgId: pendingChoiceMsg.id,
            skipClarification: true,
            targetStackOverride: wantsFlutter ? 'flutter' : 'html5',
          };
          createOrUpdateThreadMessage(activeThread.id, pendingChoiceMsg.id, {
            clarificationCard: {
              ...pendingChoiceMsg.clarificationCard,
              selectedOptionId: wantsFlutter ? 'route:flutter' : wantsWeb ? 'route:web' : 'route:guide',
              selectedLabel: wantsFlutter
                ? 'Flutter App (typed)'
                : wantsWeb
                  ? 'Web App (typed)'
                  : 'Step Guide (typed)',
            },
          });
        }
      }
    }
    // Chat-box Termux execution: `$ ls`, `! pnpm test`, `/run …`, `/termux …`
    const termuxMatch = /^(?:\$|!|\/run|\/termux)\s+([\s\S]+)$/i.exec(trimmedInput);
    if (termuxMatch && termuxConfig.token.trim() && !isSendingRef.current && !streamingMsgId) {
      const command = termuxMatch[1].trim();
      if (command) {
        setInput('');
        startTermuxPrompt(command);
        return;
      }
    }

    // AntiGem-style secure token setup: paste a GitHub PAT or Railway token straight in chat.
    const githubTokenMatch =
      /(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/.exec(trimmedInput);
    const uuidMatch =
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.exec(trimmedInput);
    const railwayToken =
      uuidMatch && (/railway/i.test(trimmedInput) || trimmedInput.trim() === uuidMatch[0])
        ? uuidMatch[0]
        : null;
    if ((githubTokenMatch || railwayToken) && !isSendingRef.current && !streamingMsgId) {
      const maskToken = (tok: string) => `${tok.slice(0, 4)}••••${tok.slice(-4)}`;
      const nowTok = Date.now();
      const tid = activeThreadId || `t_${nowTok}`;
      const savedLines: string[] = [];
      if (githubTokenMatch) {
        const pat = githubTokenMatch[1];
        setGithubConfig((prev) => ({ ...prev, token: pat }));
        const ghAccount = await connectGitHubAccount(pat).catch(() => null);
        if (ghAccount?.ok && ghAccount.username) {
          setGithubConfig((prev) => ({ ...prev, username: ghAccount.username! }));
        }
        savedLines.push(
          `- ✅ **GitHub PAT saved** · \`${maskToken(pat)}\`${
            ghAccount?.username ? ` · connected as @${ghAccount.username}` : ''
          }`
        );
      }
      if (railwayToken) {
        setSettings((prev) => ({
          ...prev,
          railway: { ...prev.railway, token: railwayToken },
        }));
        savedLines.push(`- ✅ **Railway Token saved** · \`${maskToken(railwayToken)}\``);
      }
      const userMsg: ChatMessage = {
        id: `m_u_${nowTok}`,
        role: 'user',
        content: `🔑 Token pasted: ${maskToken(githubTokenMatch?.[1] || railwayToken || '')}`,
        createdAt: nowTok,
      };
      const confirmMsg: ChatMessage = {
        id: `m_a_${nowTok + 1}`,
        role: 'assistant',
        content: [
          '### Secure Token Setup',
          ...savedLines,
          '',
          'Token chat history me **masked** rakha gaya hai. Ab GitHub push/build ya Railway deploy commands chat se chala sakte hain.',
        ].join('\n'),
        createdAt: nowTok + 1,
        providerName: 'Secure Vault',
        modelId: 'local-storage',
      };
      const existingTokThread = threads.find((t) => t.id === tid);
      if (existingTokThread) {
        setThreads((prev) =>
          prev.map((t) =>
            t.id === tid
              ? { ...t, updatedAt: nowTok, messages: [...t.messages, userMsg, confirmMsg] }
              : t
          )
        );
      } else {
        setThreads((prev) => [
          {
            id: tid,
            title: 'Secure token setup',
            createdAt: nowTok,
            updatedAt: nowTok,
            messages: [userMsg, confirmMsg],
          },
          ...prev,
        ]);
        setActiveThreadId(tid);
      }
      setInput('');
      return;
    }

    if (modeToRun === 'push-github') {
      await handlePushLiveFilesToGitHub(trimmedInput || undefined);
      return;
    }

    // Replica skill pack auto-trigger (chat-first, zero buttons) + /replica-* shortcuts.
    const replicaSlash = detectReplicaSlashCommand(promptText);
    const replicaIntent =
      Boolean(replicaSlash) ||
      detectReplicaIntent(
        trimmedInput,
        attachedImgs.length + pendingVideos.length + pendingDocs.length
      );
    const replicaOnlySkill =
      replicaSlash && replicaSlash.skillId !== 'all' ? replicaSlash.skillId : undefined;
    const replicaPrompt = replicaSlash?.cleanPrompt || trimmedInput;

    const selfIntent = detectSelfUpgradeIntent(trimmedInput, attachedImgs.length > 0);

    const imageEditDetected = attachedImgs.length > 0 && isImageEditRequest(trimmedInput, true);
    if (
      !selfIntent.isSelfUpgrade &&
      attachedImgs.length > 0 &&
      overrideMode !== 'clone-app' &&
      composerMode !== 'clone-app' &&
      (imageEditDetected || (modeToRun === 'agent-pipeline' && !looksLikeAppBuildRequest(trimmedInput)))
    ) {
      modeToRun = 'chat';
      handleAppendLog(
        'AI',
        'info',
        'Image edit prompt detected — routing to Vision Analysis / Image Studio instead of 11-Agent Builder.'
      );
    }

    if (
      !selfIntent.isSelfUpgrade &&
      overrideMode === undefined &&
      isEasyMode &&
      composerMode === 'chat' &&
      !easyGuideIntent &&
      !hasAttachedMedia &&
      looksLikeAppBuildRequest(trimmedInput)
    ) {
      modeToRun = 'agent-pipeline';
    }

    // Interactive Clarification Card for ambiguous short app/game prompts (e.g., "mini game bamo")
    const clarificationCard =
      !options?.skipClarification &&
      !options?.replaceAssistantMsgId &&
      !selfIntent.isSelfUpgrade &&
      !hasAttachedMedia &&
      (modeToRun === 'agent-pipeline' || (!easyGuideIntent && looksLikeAppBuildRequest(trimmedInput)))
        ? detectPipelineChooser(trimmedInput) || detectAmbiguousBuildPrompt(trimmedInput, askFirstMode)
        : null;

    if (clarificationCard && !isSendingRef.current && !streamingMsgId) {
      const qNow = Date.now();
      const targetTid = activeThreadId || `t_${qNow}`;
      const existingQThread = threads.find((t) => t.id === targetTid);
      const qUserMsg: ChatMessage = {
        id: `m_u_${qNow}`,
        role: 'user',
        content: trimmedInput,
        createdAt: qNow,
        mode: 'agent-pipeline',
      };
      const qAssistantMsg: ChatMessage = {
        id: `m_a_${qNow + 1}`,
        role: 'assistant',
        content: 'Bas ek option choose karein — select karte hi build turant shuru ho jayega!',
        createdAt: qNow + 1,
        mode: 'agent-pipeline',
        providerId: selection.providerId,
        providerName: activeProvider?.name || selection.providerId,
        modelId: selection.modelId,
        isFree: activeIsFree,
        clarificationCard,
      };
      if (existingQThread) {
        setThreads((prev) =>
          prev.map((t) =>
            t.id === targetTid
              ? { ...t, updatedAt: qNow, messages: [...t.messages, qUserMsg, qAssistantMsg] }
              : t
          )
        );
      } else {
        setThreads((prev) => [
          {
            id: targetTid,
            title: truncateAtWord(trimmedInput, 48),
            createdAt: qNow,
            updatedAt: qNow,
            messages: [qUserMsg, qAssistantMsg],
          },
          ...prev,
        ]);
        setActiveThreadId(targetTid);
      }
      setInput('');
      return;
    }

    const imageStudioHint =
      !selfIntent.isSelfUpgrade && attachedImgs.length > 0
        ? trimmedInput || 'Enhanced artistic illustration'
        : undefined;

    const isEasyBuildRun = isEasyMode && modeToRun === 'agent-pipeline';
    const expandedEasy = isEasyBuildRun
      ? expandBeginnerIdeaToBuildPrompt(trimmedInput || 'My Smart App', settings.targetStack)
      : null;

    const videoAddon = buildVideoTimelinePromptAddon(pendingVideos);
    const docsAddon =
      pendingDocs.length > 0
        ? `\n\n${pendingDocs
            .map((d) => `[Attached Document: ${d.name}]\n${d.textExcerpt}`)
            .join('\n\n')}`
        : '';

    const effectiveUserPrompt =
      modeToRun === 'clone-app' && activeBp
        ? `${formatBlueprintForAgents(activeBp, settings.targetStack)}\n\nUser Notes: ${
            trimmedInput ||
            'Rebuild this application cleanly with dark obsidian UI and responsive navigation.'
          }${videoAddon}${docsAddon}`
        : modeToRun === 'clone-app' && activeShot
          ? `${createScreenshotClonePrompt(activeShot.name, trimmedInput, settings.targetStack)}${videoAddon}${docsAddon}`
          : expandedEasy
            ? `${expandedEasy.expandedPrompt}${videoAddon}${docsAddon}`
            : `${followUpContextPrompt ? `${followUpContextPrompt}\n\nFollow-up: ` : ''}${trimmedInput}${hasAttachedMedia && !trimmedInput ? 'Please analyze the attached media carefully and provide clear fixes or next steps.' : ''}${videoAddon}${docsAddon}`;

    const trimmed = effectiveUserPrompt.trim();
    if (!trimmed || isSendingRef.current || streamingMsgId) return;
    if (!options?.replaceAssistantMsgId && cooldownSeconds > 0) return;

    const isLocalSelfThemeAction =
      selfIntent.isSelfUpgrade &&
      (selfIntent.kind === 'theme' ||
        selfIntent.kind === 'set-bg' ||
        selfIntent.kind === 'reset-theme');

    if (!isLocalSelfThemeAction && typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueOfflineJob('build-pipeline', trimmed.slice(0, 48), { prompt: trimmed, mode: modeToRun });
      setQueuedJobs(loadJobQueue());
      handleAppendLog('Queue', 'warn', `Offline detected — queued "${trimmed.slice(0, 40)}" for auto-resume.`);
      setVoiceToast('Offline: queued task in Background Build Queue.');
      setTimeout(() => setVoiceToast(null), 3000);
      return;
    }

    isSendingRef.current = true;
    const filesBeforeRun = liveFiles;
    const now = Date.now();
    const displayUserContent =
      modeToRun === 'clone-app' && activeBp
        ? `[Clone App: ${activeBp.fileName} (${activeBp.detectedStack})]\n${
            trimmedInput || 'Rebuild clean-room app and push to GitHub'
          }`
        : expandedEasy
          ? trimmedInput
          : trimmedInput ||
            (pendingVideos.length > 0
              ? `Analyze uploaded video (${pendingVideos.map((v) => v.name).join(', ')})`
              : activeShot || pendingImages.length > 0
                ? 'Analyze attached image / screenshot'
                : `Analyze attached file (${pendingDocs.map((d) => d.name).join(', ')})`);

    const msgImages = attachedImgs.length > 0 ? attachedImgs : undefined;
    const msgVideos =
      pendingVideos.length > 0
        ? pendingVideos.map((v) => ({
            id: v.id,
            name: v.name,
            sizeBytes: v.sizeBytes,
            durationSec: v.durationSec,
            frameCount: v.frames.length,
          }))
        : undefined;
    const msgDocs =
      pendingDocs.length > 0
        ? pendingDocs.map((d) => ({
            id: d.id,
            name: d.name,
            sizeBytes: d.sizeBytes,
            mimeType: d.mimeType,
          }))
        : undefined;

    const existingThread = activeThreadId
      ? threads.find((t) => t.id === activeThreadId)
      : undefined;
    const targetThreadId: string = existingThread ? existingThread.id : `t_${now}`;
    let assistantMsgId = options?.replaceAssistantMsgId || `m_a_${now + 1}`;
    let historyForRequest: ChatMessage[] = [];

    // Also reuse an expired cooldown card in place if user re-submits the exact same prompt manually
    const lastMsg = existingThread?.messages[existingThread.messages.length - 1];
    const prevUserMsg = existingThread?.messages[existingThread.messages.length - 2];
    const shouldReuseExpiredCooldownTurn =
      !options?.replaceAssistantMsgId &&
      Boolean(existingThread && lastMsg?.role === 'assistant' && lastMsg.cooldownInfo) &&
      prevUserMsg?.role === 'user' &&
      prevUserMsg.content === displayUserContent;

    const targetReplaceId =
      options?.replaceAssistantMsgId ||
      (shouldReuseExpiredCooldownTurn ? lastMsg!.id : undefined);

    if (existingThread && targetReplaceId) {
      assistantMsgId = targetReplaceId;
      const replaceIdx = existingThread.messages.findIndex((m) => m.id === targetReplaceId);
      historyForRequest =
        replaceIdx > 0
          ? existingThread.messages.slice(0, replaceIdx).filter((m) => !m.error && !m.cooldownInfo)
          : [];
      setThreads((prev) =>
        prev.map((t) =>
          t.id === existingThread.id
            ? {
                ...t,
                updatedAt: now,
                messages: t.messages.map((m) =>
                  m.id === targetReplaceId
                    ? {
                        ...m,
                        content: options?.initialAssistantContent || '',
                        reasoning: '',
                        error: undefined,
                        cooldownInfo: undefined,
                        switchBadge: undefined,
                        fallbackNotices: undefined,
                        agentSteps: undefined,
                        githubPush: undefined,
                        easyProgress: expandedEasy
                          ? mapAgentStepToFriendlyStage(0, 11, false, expandedEasy.appTitle)
                          : undefined,
                        providerId: selection.providerId,
                        providerName: activeProvider?.name || selection.providerId,
                        modelId: selection.modelId,
                        isFree: activeIsFree,
                      }
                    : m
                ),
              }
            : t
        )
      );
    } else if (!existingThread) {
      const userMsg: ChatMessage = {
        id: `m_u_${now}`,
        role: 'user',
        content: displayUserContent,
        imageAttachments: msgImages,
        videoAttachments: msgVideos,
        docAttachments: msgDocs,
        createdAt: now,
        mode: modeToRun,
      };
      const placeholderAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        reasoning: '',
        createdAt: now + 1,
        mode: modeToRun,
        providerId: selection.providerId,
        providerName: activeProvider?.name || selection.providerId,
        modelId: selection.modelId,
        isFree: activeIsFree,
        imageStudioPromptHint: imageStudioHint,
        easyProgress: expandedEasy
          ? mapAgentStepToFriendlyStage(0, 11, false, expandedEasy.appTitle)
          : undefined,
      };
      const newThread: ChatThread = {
        id: targetThreadId,
        title:
          modeToRun === 'clone-app'
            ? `Clone: ${truncateAtWord(cloneBlueprint?.appName || trimmedInput || 'App', 36)}`
            : modeToRun === 'agent-pipeline'
              ? `Build: ${truncateAtWord(trimmed, 40)}`
              : modeToRun === 'fix-code'
                ? `Fix: ${truncateAtWord(trimmed, 40)}`
                : truncateAtWord(trimmed, 48),
        createdAt: now,
        updatedAt: now,
        messages: [userMsg, placeholderAssistant],
      };
      historyForRequest = [{ ...userMsg, content: trimmed }];
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(targetThreadId);
    } else {
      const userMsg: ChatMessage = {
        id: `m_u_${now}`,
        role: 'user',
        content: displayUserContent,
        imageAttachments: msgImages,
        videoAttachments: msgVideos,
        docAttachments: msgDocs,
        createdAt: now,
        mode: modeToRun,
      };
      const placeholderAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        reasoning: '',
        createdAt: now + 1,
        mode: modeToRun,
        providerId: selection.providerId,
        providerName: activeProvider?.name || selection.providerId,
        modelId: selection.modelId,
        isFree: activeIsFree,
        imageStudioPromptHint: imageStudioHint,
        easyProgress: expandedEasy
          ? mapAgentStepToFriendlyStage(0, 11, false, expandedEasy.appTitle)
          : undefined,
      };
      historyForRequest = [
        ...existingThread.messages.filter((m) => !m.error && !m.cooldownInfo),
        { ...userMsg, content: trimmed },
      ];
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                updatedAt: now,
                title: t.messages.length === 0 ? truncateAtWord(displayUserContent, 48) : t.title,
                messages: [...t.messages, userMsg, placeholderAssistant],
              }
            : t
        )
      );
    }

    setInput('');
    setPendingScreenshot(null);
    setPendingImages([]);
    setPendingVideos([]);
    setPendingDocs([]);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    // A new task starts: stop old speech and clear any stale (stuck) progress card.
    stopSpeakingAloud();
    setSpeakingMsgId(null);
    setThreads((prev) =>
      prev.map((t) =>
        t.id === targetThreadId
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id !== assistantMsgId &&
                m.easyProgress &&
                !m.easyProgress.done &&
                !m.error &&
                !m.cooldownInfo
                  ? { ...m, easyProgress: undefined }
                  : m
              ),
            }
          : t
      )
    );
    setStreamingMsgId(assistantMsgId);
    setPendingCooldownPrompt(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // Auto-checkpoint Live Files before every AI message turn for 1-tap rollback
      if (!isLocalSelfThemeAction && Object.keys(liveFiles).length > 0) {
        handleSaveCheckpoint(`Auto (${new Date().toLocaleTimeString()})`, liveFiles, true);
      }

      if (selfIntent.isSelfUpgrade) {
        const targetRepoSlug = resolveSelfUpgradeTargetRepo(
          githubConfig,
          settings.selfUpgradeRepo
        ).slug;
        if (selfIntent.kind === 'set-bg' && attachedImgs.length > 0) {
          const targetImg = attachedImgs[0];
          const bgRes = await setAppBackgroundFromImage({
            imageDataUrl: targetImg.dataUrl,
            imageName: targetImg.name,
            currentThemeId: settings.themePreset,
            currentCustomTheme: settings.customTheme,
          });
          if (!bgRes.ok) {
            throw new Error(bgRes.error || 'Could not save background image to device storage.');
          }
          setWallpaperMode('picture');
          handleAppendLog(
            'AI',
            'success',
            `[Self-Upgrade] Applied attached image "${targetImg.name || 'wallpaper'}" as background (${bgRes.approxKb} KB, local, zero PAT/Vision).`
          );
          createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
            content: `Attached photo app background mein set ho gaya hai (${bgRes.approxKb} KB${bgRes.usedFallbackCompression ? ', storage-optimized' : ''}) with dark readability overlay — saved locally on your device without needing an API key or GitHub PAT.`,
            selfUpgrade: {
              kind: 'set-bg',
              stage: 'bg-applied',
              stageLabel: 'Applied attached photo as live background (--bg-image)',
              repoSlug: targetRepoSlug,
              appliedThemeSummary: `${bgRes.approxKb} KB JPEG + rgba(8, 10, 15, 0.72) overlay`,
            },
          });
        } else if (selfIntent.kind === 'reset-theme') {
          const resetRes = resetAppThemeAndBackground();
          setWallpaperMode('none');
          setSettings((prev) => ({
            ...prev,
            themePreset: resetRes.defaultPreset,
            customTheme: resetRes.defaultCustomTheme,
          }));
          handleAppendLog(
            'AI',
            'success',
            '[Self-Upgrade] Cleared saved wallpaper & custom theme and restored Obsidian Pro default locally.'
          );
          createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
            content:
              'Saved background aur custom theme delete kar diya gaya hai! Default **Obsidian Pro** dark theme live restore ho gaya hai.',
            selfUpgrade: {
              kind: 'reset-theme',
              stage: 'theme-reset',
              stageLabel: 'Background & custom theme cleared — default Obsidian Pro restored',
              repoSlug: targetRepoSlug,
              appliedThemeSummary: 'Obsidian Pro (#0b0d12 / #38bdf8)',
            },
          });
        } else if (selfIntent.kind === 'theme') {
          const extracted = extractCustomThemeFromPrompt(trimmedInput);
          const validated = validateThemeCssVars(extracted.cssVars);
          if (!validated.ok) {
            throw new Error(validated.error || 'Unable to validate custom theme hex tokens.');
          }
          setSettings((prev) => ({
            ...prev,
            themePreset: 'custom',
            customTheme: extracted.customTheme,
          }));
          applyThemeToDocument('custom', extracted.customTheme, wallpaperMode, themeWallpaperId);
          handleAppendLog(
            'AI',
            'success',
            `[Self-Upgrade] Hot-applied "${extracted.label}" (${validated.normalized['--accent-primary']}) with zero APK rebuild.`
          );
          const tokenLines = Object.entries(validated.normalized)
            .map(([k, v]) => `- \`${k}\`: \`${v}\``)
            .join('\n');
          createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
            content: `Applied **"${extracted.label}"** live right now — saved persistently without rebuilding the APK:\n${tokenLines}`,
            selfUpgrade: {
              kind: 'theme',
              stage: 'theme-applied',
              stageLabel: `Applied "${extracted.label}" live & saved persistently`,
              repoSlug: targetRepoSlug,
              appliedThemeSummary: `${validated.normalized['--bg-canvas']} / ${validated.normalized['--accent-primary']}`,
            },
          });
        } else {
          // Keep the original prompt so the card's Retry button can resume after a timeout.
          createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
            pipelinePrompt: trimmedInput,
          });
          const suStatus = await runChatSelfUpgradePipeline({
            userPrompt: trimmedInput,
            githubConfig,
            providersById,
            configs,
            settings,
            primaryProviderId: selection.providerId,
            primaryModelId: selection.modelId,
            signal: controller.signal,
            onUpdateConfig: handleUpdateConfig,
            onModelAutoSwitched: handleModelAutoSwitched,
            onSaveCheckpoint: (label, snapFiles) => handleSaveCheckpoint(label, snapFiles),
            onLog: (level, msg) => handleAppendLog('GitHub', level, msg),
            requestPushConfirmation: (info) =>
              new Promise<boolean>((resolve) => {
                let settled = false;
                let timer: ReturnType<typeof setTimeout> | undefined;
                const onAbort = () => finish(false);
                const finish = (approved: boolean) => {
                  if (settled) return;
                  settled = true;
                  if (timer) clearTimeout(timer);
                  controller.signal.removeEventListener('abort', onAbort);
                  if (selfUpgradeConfirmRef.current === finish) {
                    selfUpgradeConfirmRef.current = null;
                  }
                  resolve(approved);
                };
                timer = setTimeout(() => finish(false), 5 * 60_000);
                selfUpgradeConfirmRef.current = finish;
                controller.signal.addEventListener('abort', onAbort, { once: true });
                handleAppendLog(
                  'GitHub',
                  'info',
                  `Confirm push: ${info.changedFiles.length} file(s) → ${info.repoSlug} (${info.branchName})`
                );
              }),
            onStatusUpdate: (selfUpgrade, contentMd) => {
              if (selfUpgrade.apkDownloadUrl && selfUpgrade.stage === 'done') {
                setOtaUpdate({
                  hasUpdate: true,
                  latestVersion: `v${APP_VERSION} (self-upgrade)`,
                  releaseUrl: selfUpgrade.ciRunUrl || selfUpgrade.apkDownloadUrl,
                  apkUrl: selfUpgrade.apkDownloadUrl,
                  releaseNotes:
                    'Clone X Pro self-upgrade build ready. Tap Update to install in place.',
                });
                setOtaDismissed(false);
              }
              createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
                selfUpgrade,
                ...(contentMd ? { content: contentMd } : {}),
              });
            },
          });
          if (suStatus.stage === 'needs-pat') {
            pendingSelfUpgradeRef.current = {
              prompt: trimmedInput,
              assistantMsgId,
              threadId: targetThreadId,
            };
          } else {
            pendingSelfUpgradeRef.current = null;
          }
        }
      } else if (replicaIntent) {
        const replicaStarted = Date.now();
        const replicaRoute = selectSmartRouteTarget({
          providersById,
          configs,
          settings,
          primaryProviderId: selection.providerId,
          primaryModelId: selection.modelId,
          promptText: replicaPrompt || trimmedInput,
          mode: 'agent-pipeline',
          attachedImagesCount: attachedImgs.length,
        });
        if (replicaRoute.routeLabel) {
          handleAppendLog('AI', 'info', replicaRoute.routeLabel);
        }
        const replicaResult = await runReplicaSkillPipeline({
          userPrompt: replicaPrompt || trimmedInput,
          existingFiles: liveFiles,
          projectMemoryMd: extractProjectMemoryContent(liveFiles),
          imageAttachments: msgImages,
          documentContext: pendingDocs
            .map((d) => `[${d.name}]\n${d.textExcerpt}`)
            .join('\n\n'),
          onlySkill: replicaOnlySkill,
          providersById,
          configs,
          settings,
          primaryProviderId: replicaRoute.providerId,
          primaryModelId: replicaRoute.modelId,
          signal: controller.signal,
          onUpdateConfig: handleUpdateConfig,
          onModelAutoSwitched: handleModelAutoSwitched,
          onStepsUpdate: (steps, summaryMd) => {
            createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
              content: summaryMd,
              agentSteps: steps,
            });
          },
          onFilesProduced: (files) => handleAddFiles(files),
          onEngineStatus: (patch) =>
            createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, patch),
        });

        const replicaGate = validateBuildOutput({
          ...liveFiles,
          ...Object.fromEntries(replicaResult.files.map((f) => [f.path, f])),
        });
        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          content: replicaResult.summary,
          agentSteps: replicaResult.steps,
          generatedFilesCount: replicaResult.files.length,
          buildGateOk: replicaGate.ok,
          pipelinePrompt: replicaPrompt || trimmedInput,
          pipelineNeedsKey: replicaResult.needsKeyResume,
          usage: replicaResult.usage,
          providerId: replicaResult.providerId,
          providerName: replicaResult.providerName,
          modelId: replicaResult.modelId,
          isFree: replicaResult.isFree,
          latencyMs: Date.now() - replicaStarted,
        });
        executionStore.emit({
          phase: 'DONE',
          status: 'ok',
          message: `Replica pipeline complete · ${replicaResult.steps.length} skills`,
        });
      } else if (modeToRun === 'agent-pipeline' || modeToRun === 'clone-app' || modeToRun === 'fix-code') {
        const safePipelinePrompt = sanitizePromptAgainstPrivateSpace(trimmed, privateEntries);
        const pipeStarted = Date.now();
        const pipelineStack =
          options?.targetStackOverride ||
          (expandedEasy ? expandedEasy.resolvedStack : settings.targetStack);
        const projectMemoryMd = extractProjectMemoryContent(liveFiles);
        const pipelineGithubRepo =
          githubConfig.username && githubConfig.repo
            ? `${githubConfig.username}/${githubConfig.repo}`
            : undefined;

        // Keep the workspace memory index fresh so the AI sees stack/files/decisions without old chat logs.
        const finalizeProducedFiles = (produced: GeneratedFile[]) => {
          const producedMap = Object.fromEntries(produced.map((f) => [f.path, f]));
          const mergedFiles = { ...liveFiles, ...producedMap };
          const memoryFile = syncProjectMemoryFile({
            workspaceName: activeWorkspace?.name || 'Clone X Pro Project',
            targetStack: pipelineStack,
            githubRepo: pipelineGithubRepo,
            files: mergedFiles,
            recentActionSummary: `${modeToRun}: ${trimmed.slice(0, 120)}`,
            agentName: 'Project Memory',
          });
          handleAddFiles([memoryFile]);
          if (produced.length === 0) return undefined;
          const verification = verifyWorkspaceCodeFiles(
            mergedFiles,
            produced.map((f) => f.path)
          );
          return {
            ok: verification.ok,
            filesChecked: verification.filesChecked,
            issues: verification.issues.slice(0, 10),
          };
        };

        // Optional: offload the heavy multi-file build to a Railway worker backend.
        if (
          settings.railway.offloadBuildsToRailway &&
          resolveRailwayWorkerEndpoint(settings.railway)
        ) {
          try {
            createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
              content: '☁️ Offloading build to Railway worker…',
            });
            const offload = await offloadBuildJobToRailwayWorker({
              railway: settings.railway,
              prompt: safePipelinePrompt,
              targetStack: pipelineStack,
              workspaceName: activeWorkspace?.name || 'Clone X Pro Project',
              projectMemoryMd,
              existingFiles: liveFiles,
              githubConfig,
            });
            let workerFiles: GeneratedFile[] = [];
            let workerSummary = '';
            let workerPhase = '';
            for (let attempt = 0; attempt < 120; attempt += 1) {
              if (controller.signal.aborted) {
                const abortErr = new Error('Aborted');
                abortErr.name = 'AbortError';
                throw abortErr;
              }
              const job = await pollRailwayWorkerJob({
                pollUrl: offload.pollUrl,
                railway: settings.railway,
                signal: controller.signal,
              });
              const phaseText = `${job.phase || job.status}${
                job.progressPercent !== undefined ? ` (${job.progressPercent}%)` : ''
              }`;
              if (phaseText !== workerPhase) {
                workerPhase = phaseText;
                createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
                  content: `☁️ Railway worker: ${phaseText}`,
                });
              }
              if (job.status === 'completed') {
                workerFiles = (job.files || []).map((f) => ({
                  path: f.path,
                  content: f.content,
                  updatedAt: Date.now(),
                  agentName: 'Railway Worker',
                }));
                workerSummary = job.summary || '';
                break;
              }
              if (job.status === 'failed') {
                throw new Error(job.error || 'Railway worker build failed');
              }
              await new Promise((resolve) => setTimeout(resolve, 2500));
            }
            if (workerFiles.length === 0) {
              throw new Error('Railway worker completed without files');
            }
            handleAddFiles(workerFiles);
            const workerVerification = finalizeProducedFiles(workerFiles);
            createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
              content:
                workerSummary ||
                `Build completed on Railway worker (${workerFiles.length} files saved live).`,
              generatedFilesCount: workerFiles.length,
              latencyMs: Date.now() - pipeStarted,
              verificationSummary: workerVerification,
            });
            return;
          } catch (workerErr) {
            if ((workerErr as Error).name === 'AbortError') throw workerErr;
            handleAppendLog(
              'AI',
              'warn',
              `Railway worker fallback: ${(workerErr as Error).message}`
            );
            createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
              content: 'Railway worker unavailable — continuing with on-device build…',
            });
          }
        }

        const producedPipelineFiles: GeneratedFile[] = [];
        const pipelineRoute = selectSmartRouteTarget({
          providersById,
          configs,
          settings,
          primaryProviderId: selection.providerId,
          primaryModelId: selection.modelId,
          promptText: trimmedInput,
          mode: modeToRun,
          attachedImagesCount: attachedImgs.length,
        });
        if (pipelineRoute.routeLabel) {
          handleAppendLog('AI', 'info', pipelineRoute.routeLabel);
        }

        const activeSpeedMode: SpeedMode = settings.speedMode || 'auto-pipeline';
        const useDynamicPipeline =
          modeToRun === 'agent-pipeline' && activeSpeedMode !== 'standard';

        // Live execution header state (elapsed timer, tool calls, thoughts, status label)
        createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
          pipelinePrompt: safePipelinePrompt,
          pipelineMeta: {
            startedAt: pipeStarted,
            toolCalls: 0,
            thoughts: 0,
            statusLabel: useDynamicPipeline
              ? 'Detecting active agent engines…'
              : 'Starting 11-agent pipeline…',
            agentCount: useDynamicPipeline ? 0 : 11,
            speedMode: activeSpeedMode,
            finished: false,
          },
        });

        const buildDiffReview = (produced: GeneratedFile[]) => {
          const originalMap: Record<string, string> = {};
          for (const [path, file] of Object.entries(filesBeforeRun)) {
            originalMap[path] = file.content;
          }
          const updatedMap: Record<string, string> = { ...originalMap };
          const originals: Record<string, string> = {};
          for (const file of produced) {
            if (updatedMap[file.path] !== file.content) {
              if (originalMap[file.path] !== undefined) {
                originals[file.path] = originalMap[file.path];
              }
              updatedMap[file.path] = file.content;
            }
          }
          const changedPaths = Object.keys(originals);
          if (changedPaths.length === 0) return undefined;
          const diffs = buildCompactDiffs(originalMap, updatedMap, changedPaths);
          return diffs.length > 0 ? { diffs, originals } : undefined;
        };

        const sharedStepsUpdate = (steps: AgentStepRecord[], summaryMd: string) => {
          const doneCount = steps.filter(
            (s) => s.status === 'done' || s.status === 'passed'
          ).length;
          const runningStep = steps.find((s) => s.status === 'running');

          // Real-time execution log: one event per step transition (no fake timers).
          if (runningStep) {
            const key = `${assistantMsgId}:${runningStep.id}:running`;
            if (!execEmittedRef.current.has(key)) {
              execEmittedRef.current.add(key);
              executionStore.emit({
                phase: phaseForStepKind(runningStep.kind),
                status: 'running',
                message: runningStep.summary || runningStep.name,
                provider: runningStep.providerName,
                model: runningStep.modelId,
                meta: runningStep.filePath ? { filePath: runningStep.filePath } : undefined,
              });
            }
          }
          for (const errored of steps.filter((st) => st.status === 'error')) {
            const key = `${assistantMsgId}:${errored.id}:error`;
            if (!execEmittedRef.current.has(key)) {
              execEmittedRef.current.add(key);
              executionStore.emit({
                phase: 'ERROR',
                status: 'error',
                message: errored.summary,
                provider: errored.providerName,
                model: errored.modelId,
              });
            }
          }

          createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
            content: expandedEasy
              ? `Building ${expandedEasy.appTitle} · ${doneCount}/${steps.length} steps complete${
                  runningStep ? ` · ${runningStep.summary}` : ''
                }`
              : summaryMd,
            agentSteps: steps,
            easyProgress: expandedEasy
              ? mapAgentStepToFriendlyStage(doneCount, steps.length, false, expandedEasy.appTitle)
              : undefined,
          });
        };

        const sharedCooldownTick = (sec: number, pName: string) => {
          setCooldownSeconds(sec);
          setCooldownProviderName(pName);
          if (expandedEasy && targetThreadId) {
            createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
              content:
                sec > 0
                  ? `Building ${expandedEasy.appTitle}... (Free lane busy — auto-resuming in ${sec}s)`
                  : `Building ${expandedEasy.appTitle}...`,
              easyProgress: {
                ...mapAgentStepToFriendlyStage(1, 11, false, expandedEasy.appTitle),
                label:
                  sec > 0
                    ? `Free lane busy (${sec}s) — auto-resuming…`
                    : 'Planning & reading project…',
              },
            });
          }
        };

        if (useDynamicPipeline) {
          const dynamicResult = await runDynamicNAgentPipeline({
            userPrompt: safePipelinePrompt,
            mode: modeToRun,
            targetStack: pipelineStack,
            existingFiles: liveFiles,
            projectMemoryMd,
            imageAttachments: msgImages,
            flutterConfig: settings.flutterConfig || DEFAULT_FLUTTER_CONFIG,
            buildPrefs: settings.buildPrefs,
            envVars: activeWorkspace?.envVars,
            githubConfig,
            providersById,
            configs,
            settings,
            primaryProviderId: pipelineRoute.providerId,
            primaryModelId: pipelineRoute.modelId,
            maxEngines: activeSpeedMode === 'turbo' ? 1 : undefined,
            signal: controller.signal,
            onUpdateConfig: handleUpdateConfig,
            onModelAutoSwitched: handleModelAutoSwitched,
            onBeforeBuildCheckpoint: (label, snapFiles) =>
              handleSaveCheckpoint(label, snapFiles),
            onEngineStatus: (patch) => {
              createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, patch);
            },
            onMetaUpdate: (meta) => {
              createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
                pipelineMeta: meta,
              });
            },
            onStepsUpdate: sharedStepsUpdate,
            onFilesProduced: (produced) => {
              producedPipelineFiles.push(...produced);
              handleAddFiles(produced);
            },
            onCooldownTick: sharedCooldownTick,
            onGitHubPushUpdate: (summary) => {
              createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
                githubPush: summary,
              });
            },
          });

          const pipelineVerification = finalizeProducedFiles(producedPipelineFiles);
          const dynamicGate = validateBuildOutput({
            ...liveFiles,
            ...Object.fromEntries(producedPipelineFiles.map((f) => [f.path, f])),
          });
          const dynamicSucceeded = dynamicGate.ok;

          createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
            buildGateOk: dynamicGate.ok,
            content: !dynamicSucceeded
              ? `⚠️ Build incomplete: ${dynamicGate.reasons.join(' · ')}. **Resume from Step** dabayein ya model/provider switch karke dobara try karein.`
              : expandedEasy
                ? `Badhai ho! **${expandedEasy.appTitle}** ready ho gaya hai — neeche **Play / Preview App** dabakar abhi chalakar dekhein!`
                : dynamicResult.summary,
            agentSteps: dynamicResult.steps,
            generatedFilesCount: dynamicResult.filesProducedCount,
            githubPush: dynamicResult.githubPush,
            usage: dynamicResult.usage,
            providerId: dynamicResult.providerId,
            providerName: dynamicResult.providerName,
            modelId: dynamicResult.modelId,
            isFree: dynamicResult.isFree,
            switchBadge: dynamicResult.switchBadge,
            planOutline: dynamicResult.planOutline,
            latencyMs: Date.now() - pipeStarted,
            verificationSummary: pipelineVerification,
            pipelineMeta: {
              startedAt: pipeStarted,
              elapsedMs: Date.now() - pipeStarted,
              toolCalls: dynamicResult.steps.reduce(
                (sum, s) => sum + (s.toolCalls || 0) + s.filesProduced.length,
                0
              ),
              thoughts: dynamicResult.steps.filter((s) => (s.thought || '').trim()).length,
              statusLabel: 'Complete',
              agentCount: dynamicResult.engines.length,
              speedMode: activeSpeedMode,
              finished: true,
            },
            targetStack: pipelineStack,
            diffReview: buildDiffReview(producedPipelineFiles),
            easyProgress: expandedEasy
              ? dynamicSucceeded
                ? mapAgentStepToFriendlyStage(11, 11, true, expandedEasy.appTitle)
                : {
                    currentStage: 1,
                    label: 'Paused · No file generated',
                    done: false,
                    failed: true,
                    appTitle: expandedEasy.appTitle,
                  }
              : undefined,
          });
          executionStore.emit({
            phase: 'DONE',
            status: dynamicGate.ok ? 'ok' : 'warn',
            message: dynamicGate.ok
              ? `Build complete · ${dynamicGate.filesCount} file(s) · entry ${dynamicGate.entryPath}`
              : `Build incomplete: ${dynamicGate.reasons.join(' · ')}`,
          });
        } else {
          const result = await runElevenAgentPipeline({
            userPrompt: safePipelinePrompt,
            mode: modeToRun,
            targetStack: pipelineStack,
            existingFiles: liveFiles,
            imageAttachments: msgImages,
            flutterConfig: settings.flutterConfig || DEFAULT_FLUTTER_CONFIG,
            buildPrefs: settings.buildPrefs,
            envVars: activeWorkspace?.envVars,
            githubConfig,
            providersById,
            configs,
            settings,
            projectMemoryMd,
            primaryProviderId: pipelineRoute.providerId,
            primaryModelId: pipelineRoute.modelId,
            signal: controller.signal,
            onUpdateConfig: handleUpdateConfig,
            onModelAutoSwitched: handleModelAutoSwitched,
            onBeforeBuildCheckpoint: (label, snapFiles) =>
              handleSaveCheckpoint(label, snapFiles),
            onEngineStatus: (patch) => {
              createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, patch);
            },
            onStepsUpdate: sharedStepsUpdate,
            onFilesProduced: (produced) => {
              producedPipelineFiles.push(...produced);
              handleAddFiles(produced);
            },
            onCooldownTick: sharedCooldownTick,
            onGitHubPushUpdate: (summary) => {
              createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
                githubPush: summary,
              });
            },
          });

          const pipelineVerification = finalizeProducedFiles(producedPipelineFiles);
          const classicGate = validateBuildOutput({
            ...liveFiles,
            ...Object.fromEntries(producedPipelineFiles.map((f) => [f.path, f])),
          });
          const classicSucceeded = classicGate.ok;

          createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
            buildGateOk: classicGate.ok,
            content: !classicSucceeded
              ? `⚠️ Build incomplete: ${classicGate.reasons.join(' · ')}. **Resume from Step** dabayein ya model/provider switch karke dobara try karein.`
              : expandedEasy
                ? `Badhai ho! **${expandedEasy.appTitle}** ready ho gaya hai — neeche **Play / Preview App** dabakar abhi chalakar dekhein!`
                : result.summary,
            agentSteps: result.steps,
            generatedFilesCount: result.filesProducedCount,
            githubPush: result.githubPush,
            usage: result.usage,
            providerId: result.providerId,
            providerName: result.providerName,
            modelId: result.modelId,
            isFree: result.isFree,
            switchBadge: result.switchBadge,
            latencyMs: Date.now() - pipeStarted,
            verificationSummary: pipelineVerification,
            pipelineMeta: {
              startedAt: pipeStarted,
              elapsedMs: Date.now() - pipeStarted,
              toolCalls: result.steps.reduce(
                (sum, s) => sum + (s.toolCalls || 0) + s.filesProduced.length,
                0
              ),
              thoughts: result.steps.filter((s) => (s.thought || '').trim()).length,
              statusLabel: 'Complete',
              agentCount: result.steps.length,
              speedMode: activeSpeedMode,
              finished: true,
            },
            targetStack: pipelineStack,
            diffReview: buildDiffReview(producedPipelineFiles),
            easyProgress: expandedEasy
              ? classicSucceeded
                ? mapAgentStepToFriendlyStage(11, 11, true, expandedEasy.appTitle)
                : {
                    currentStage: 1,
                    label: 'Paused · No file generated',
                    done: false,
                    failed: true,
                    appTitle: expandedEasy.appTitle,
                  }
              : undefined,
          });
          executionStore.emit({
            phase: 'DONE',
            status: classicGate.ok ? 'ok' : 'warn',
            message: classicGate.ok
              ? `Build complete · ${classicGate.filesCount} file(s) · entry ${classicGate.entryPath}`
              : `Build incomplete: ${classicGate.reasons.join(' · ')}`,
          });
        }
      } else {
        const isPlanMode = modeToRun === 'plan';
        // Replace bloated older turns with compact PROJECT_MEMORY.md context + latest messages.
        const memoryAwareHistory: ChatMessage[] =
          historyForRequest.length > 6
            ? buildMemoryGuidedHistory(
                historyForRequest,
                liveFiles,
                activeWorkspace?.name || 'Workspace',
                settings.targetStack
              ).map((m, idx) => ({
                id: `memory_${idx}_${Date.now()}`,
                role: m.role as ChatMessage['role'],
                content: m.content,
                createdAt: Date.now(),
                ...(m.imageAttachments?.length ? { imageAttachments: m.imageAttachments } : {}),
              }))
            : historyForRequest;
        let requestMessages = memoryAwareHistory;
        if (settings.buildPrefs.webLookupEnabled) {
          const snippet = await lookupWebDocsSnippet(trimmedInput || trimmed).catch(() => '');
          if (snippet) {
            requestMessages = memoryAwareHistory.map((m, idx) =>
              idx === memoryAwareHistory.length - 1
                ? { ...m, content: `${m.content}\n\n[Live Docs Lookup]\n${snippet}` }
                : m
            );
          }
        }
        const isGuideRequest = easyGuideIntent || isHowToQuestion(trimmedInput);
        const safeMessages = requestMessages.map((m) => ({
          ...m,
          content: sanitizePromptAgainstPrivateSpace(m.content, privateEntries),
        }));
        const useDirectQa =
          !isPlanMode &&
          !isGuideRequest &&
          !askFirstMode &&
          isDirectChatQaPrompt(trimmedInput, modeToRun, hasAttachedMedia || pendingDocs.length > 0);
        const composedSystem = useDirectQa
          ? `${buildDirectChatQaSystemPrompt(
              settings.appLanguage,
              settings.translateRepliesWithAi
            )}\n\n${buildSelfAwarenessSystemPrompt()}`
          : isPlanMode
            ? buildPlanModeSystemPrompt(
                settings.targetStack,
                extractProjectMemoryContent(liveFiles)
              )
            : sanitizePromptAgainstPrivateSpace(
              composeUnifiedAgentSystemPrompt({
                baseSystemPrompt: `${isGuideRequest ? buildTutorSystemPrompt() : settings.systemPrompt}${
                  askFirstMode
                    ? '\n\nMode: Ask first — if the request has key ambiguities or layout choices, ask 2-4 crisp clarifying questions first before generating full code.'
                    : ''
                }`,
                agentProfile: settings.agentProfile,
                effortLevel: settings.effortLevel,
                thinkingLevel: settings.thinkingLevel,
                appLanguage: settings.appLanguage,
                translateRepliesWithAi: settings.translateRepliesWithAi,
                activeTeammate,
                mcpContext: buildMcpActiveSystemContext(
                  enabledMcpTools,
                  customPlugins,
                  activeWorkspace?.notes?.length || 0
                ),
              }),
              privateEntries
            );
        const effortCfg = EFFORT_LEVEL_CONFIGS[settings.effortLevel || 'balanced'];
        const effectiveSettings: AppSettings = useDirectQa
          ? {
              ...settings,
              thinkingLevel: 'off',
            }
          : {
              ...settings,
              temperature: Number((settings.temperature * effortCfg.temperatureScale).toFixed(2)),
              maxTokens: Math.max(settings.maxTokens, effortCfg.maxTokensFloor),
            };
        const routeTarget: { providerId: string; modelId: string; routeLabel?: string } =
          attachedImgs.length > 0
            ? pickBestVisionProvider({
                providersById,
                configs,
                primaryProviderId: selection.providerId,
                primaryModelId: selection.modelId,
              })
            : selectSmartRouteTarget({
                providersById,
                configs,
                settings,
                primaryProviderId: selection.providerId,
                primaryModelId: selection.modelId,
                promptText: trimmedInput,
                mode: modeToRun,
                attachedImagesCount: attachedImgs.length,
              });
        if (routeTarget.routeLabel) {
          handleAppendLog('AI', 'info', routeTarget.routeLabel);
        }

        const result = await executeWithAutoFailover({
          providersById,
          configs,
          settings: effectiveSettings,
          primaryProviderId: routeTarget.providerId,
          primaryModelId: routeTarget.modelId,
          messages: safeMessages,
          systemPromptOverride: composedSystem,
          directChatQa: useDirectQa,
          signal: controller.signal,
          onUpdateConfig: handleUpdateConfig,
          onModelAutoSwitched: handleModelAutoSwitched,
          onProgress: (patch) => {
            createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, patch);
            if (scrollRef.current) {
              const el = scrollRef.current;
              const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
              if (nearBottom) el.scrollTop = el.scrollHeight;
            }
          },
        });
        setLastCompletedAt(Date.now());

        const guideSteps = isGuideRequest
          ? parseGuideStepsFromReply(result.content, trimmedInput)
          : undefined;

        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          content: result.content,
          reasoning: result.reasoning,
          providerId: result.providerId,
          providerName: result.providerName,
          modelId: result.modelId,
          isFree: result.isFree,
          keyLabel: result.keyLabel,
          switchBadge: result.switchBadge,
          latencyMs: result.latencyMs,
          usage: result.usage,
          fallbackNotices: result.fallbackNotices,
          guideSteps: guideSteps && guideSteps.length > 0 ? guideSteps : undefined,
          planOutline: isPlanMode && result.content.trim() ? result.content : undefined,
        });
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          fallbackNotices: ['Stopped by user'],
        });
      } else if (err instanceof RateLimitCooldownError) {
        setCooldownSeconds(err.cooldownSeconds);
        setCooldownProviderName(err.providerName);
        setPendingCooldownPrompt({
          prompt: trimmed,
          mode: modeToRun,
          assistantMsgId,
        });
        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          content: '',
          reasoning: '',
          easyProgress: undefined,
          switchBadge: undefined,
          fallbackNotices: undefined,
          cooldownInfo: {
            seconds: err.cooldownSeconds,
            providerName: err.providerName,
            pendingPrompt: trimmed,
            providerSummary: err.providerSummary,
          },
        });
      } else if (
        selfIntent.isSelfUpgrade &&
        /(github\s*pat|token|scope|permission|unauthorized|forbidden|\brepo\b)/i.test(
          (err as Error).message
        )
      ) {
        // Invalid / under-scoped PAT: guide the user instead of dumping a raw error.
        pendingSelfUpgradeRef.current = {
          prompt: trimmedInput,
          assistantMsgId,
          threadId: targetThreadId,
        };
        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          content: NORMAL_USER_NO_PAT_MESSAGE,
          error: undefined,
          selfUpgrade: {
            kind: 'code',
            stage: 'needs-pat',
            stageLabel:
              'GitHub PAT invalid ya permissions missing hain — neeche naya token paste karke Save karein',
            repoSlug: resolveSelfUpgradeTargetRepo(githubConfig, settings.selfUpgradeRepo).slug,
          },
        });
      } else {
        const safeError = sanitizeUserFacingError(maskSecretTokens((err as Error).message));
        executionStore.emit({ phase: 'ERROR', status: 'error', message: safeError });
        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          error: safeError,
        });
      }
    } finally {
      isSendingRef.current = false;
      abortRef.current = null;
      setStreamingMsgId(null);
    }
  };

  const handleNewChat = () => {
    if (abortRef.current) abortRef.current.abort();
    stopSpeakingAloud();
    setSpeakingMsgId(null);
    setActiveThreadId(null);
    setStreamingMsgId(null);
  };

  const getNeuralVoiceContext = () => {
    const firstKey = (providerId: string) =>
      configs[providerId]?.keys?.find((k) => k.enabled && k.key.trim())?.key;
    return {
      googleApiKey: firstKey('google'),
      googleOAuthToken: configs.google?.oauthToken,
      openaiApiKey: firstKey('openai'),
      elevenLabsApiKey: firstKey('elevenlabs'),
      appLanguage: settings.appLanguage,
      preferredGender: settings.voiceGender === 'male' ? ('male' as const) : ('female' as const),
      speed: settings.voiceSpeed ?? 0.96,
    };
  };

  const handleVoiceError = (reason: string) => {
    setVoiceToast(`Voice failed: ${reason}`);
    setTimeout(() => setVoiceToast(null), 3200);
  };

  const handleToggleSpeak = (msg: ChatMessage) => {
    if (speakingMsgId === msg.id) {
      stopSpeakingAloud();
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msg.id);
    void speakMessageAloud(
      msg.content,
      () => {
        setSpeakingMsgId((cur) => (cur === msg.id ? null : cur));
      },
      getNeuralVoiceContext(),
      handleVoiceError
    );
  };

  const handleComposerSpeaker = () => {
    if (speakingMsgId) {
      stopSpeakingAloud();
      setSpeakingMsgId(null);
      return;
    }
    const latestAssistant = [...(activeThread?.messages || [])]
      .reverse()
      .find((m) => m.role === 'assistant' && m.content.trim().length > 0);
    if (!latestAssistant) {
      setVoiceToast('No assistant reply to read aloud yet.');
      setTimeout(() => setVoiceToast(null), 2000);
      return;
    }
    handleToggleSpeak(latestAssistant);
  };

  const handleToggleMic = (autoSubmitEasyBuild = false) => {
    if (listening) {
      speechStopRef.current?.();
      setListening(false);
      return;
    }
    setVoiceToast(null);
    setListening(true);
    const controller = startVoiceDictation({
      language: 'en-IN',
      onInterim: (interim) => {
        if (interim) setVoiceToast(`Hearing: "${interim}"`);
      },
      onFinal: (transcript) => {
        setVoiceToast(null);
        if (!transcript) return;
        if (autoSubmitEasyBuild) {
          void runPrompt(transcript, 'agent-pipeline');
          return;
        }
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
      },
      onError: (errMsg) => {
        setVoiceToast(errMsg);
        setTimeout(() => setVoiceToast(null), 3000);
      },
      onEnd: () => {
        setListening(false);
      },
    });
    speechStopRef.current = controller.stop;
  };

  const handleAttachImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setVoiceToast('Reading photo/screenshot…');
    try {
      const parsed = await Promise.all(
        Array.from(files)
          .slice(0, 4)
          .map((f) => fileToImageAttachment(f))
      );
      setPendingImages((prev) => [...prev, ...parsed].slice(0, 6));
      setVoiceToast(`Attached ${parsed.length} image(s). Tap Mark to circle any area!`);
      setTimeout(() => setVoiceToast(null), 3000);
    } catch (err) {
      setVoiceToast((err as Error).message);
      setTimeout(() => setVoiceToast(null), 3000);
    }
  };

  const handleAttachVideo = async (file: File | undefined) => {
    if (!file) return;
    setVoiceToast(`Extracting key frames from ${file.name}…`);
    try {
      const vid = await extractVideoKeyFrames(file, 6);
      setPendingVideos((prev) => [...prev, vid].slice(0, 2));
      handleAppendLog(
        'Preview',
        'success',
        `Extracted ${vid.frames.length} video key frames (${vid.durationSec}s)`
      );
      setVoiceToast(`Extracted ${vid.frames.length} frames from ${file.name}`);
      setTimeout(() => setVoiceToast(null), 3200);
    } catch (err) {
      setVoiceToast((err as Error).message);
      setTimeout(() => setVoiceToast(null), 3200);
    }
  };

  const handleAttachDocs = async (files: FileList | null) => {
    if (!files?.length) return;
    setVoiceToast('Reading attached file(s)…');
    try {
      const docs = await Promise.all(
        Array.from(files)
          .slice(0, 3)
          .map((f) => readDocumentAttachment(f))
      );
      setPendingDocs((prev) => [...prev, ...docs].slice(0, 4));
      setVoiceToast(`Attached ${docs.length} document(s)`);
      setTimeout(() => setVoiceToast(null), 2500);
    } catch (err) {
      setVoiceToast((err as Error).message);
      setTimeout(() => setVoiceToast(null), 3000);
    }
  };

  const cycleThinkingLevel = () => {
    const order: ThinkingLevel[] = ['high', 'normal', 'off'];
    const next = order[(order.indexOf(settings.thinkingLevel) + 1) % order.length];
    setSettings((prev) => ({ ...prev, thinkingLevel: next }));
  };

  const cycleSpeedMode = () => {
    const order: SpeedMode[] = ['auto-pipeline', 'standard', 'turbo'];
    const cur = settings.speedMode || 'auto-pipeline';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    setSettings((prev) => ({ ...prev, speedMode: next }));
  };

  const cycleThinkingEffort = () => {
    const order: ThinkingEffort[] = ['low', 'medium', 'high', 'extra-high'];
    const cur = settings.thinkingEffort || 'high';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    setSettings((prev) => ({ ...prev, thinkingEffort: next }));
  };

  const cycleAgentProfile = () => {
    const order: AgentProfileMode[] = ['chat', 'coder', 'architect', 'reviewer', 'autonomous'];
    const cur = settings.agentProfile || 'chat';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    setSettings((prev) => ({ ...prev, agentProfile: next }));
    if (next === 'autonomous') {
      setComposerMode('agent-pipeline');
    } else if (composerMode === 'agent-pipeline') {
      setComposerMode('chat');
    }
  };

  const cycleEffortLevel = () => {
    const order: EffortLevel[] = ['fast', 'balanced', 'thorough'];
    const cur = settings.effortLevel || 'balanced';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    setSettings((prev) => ({ ...prev, effortLevel: next }));
  };

  const cycleTargetStack = () => {
    const order: TargetStack[] = ['flutter', 'capacitor', 'html5'];
    const next = order[(order.indexOf(settings.targetStack) + 1) % order.length];
    setSettings((prev) => ({ ...prev, targetStack: next }));
  };

  const handleAnalyzeCloneFile = async (file: File | undefined) => {
    if (!file) return;
    setAnalyzingArchive(true);
    setVoiceToast(`Analyzing ${file.name}…`);
    try {
      const bp = await analyzeAppArchive(file, file.name);
      setCloneBlueprint(bp);
      setComposerMode('clone-app');
      handleAppendLog('APK', 'success', `Unpacked ${bp.fileName} (${bp.entryCount} entries)`);
      setVoiceToast(
        `Analyzed ${bp.fileName}: ${bp.detectedStack} (${bp.entryCount} entries)`
      );
      setTimeout(() => setVoiceToast(null), 3500);
    } catch (err) {
      setVoiceToast(`Archive error: ${(err as Error).message}`);
      setTimeout(() => setVoiceToast(null), 3500);
    } finally {
      setAnalyzingArchive(false);
    }
  };

  const handleRetryMessage = (targetAssistantMsg: ChatMessage) => {
    if (!activeThread || streamingMsgId || cooldownSeconds > 0 || isSendingRef.current) return;
    const msgIdx = activeThread.messages.findIndex((m) => m.id === targetAssistantMsg.id);
    if (msgIdx === -1) return;
    const precedingUser = [...activeThread.messages.slice(0, msgIdx)]
      .reverse()
      .find((m) => m.role === 'user');
    const promptToRetry =
      targetAssistantMsg.cooldownInfo?.pendingPrompt || precedingUser?.content;
    if (!promptToRetry) return;
    void runPrompt(
      promptToRetry,
      precedingUser?.mode || targetAssistantMsg.mode || composerMode,
      { replaceAssistantMsgId: targetAssistantMsg.id }
    );
  };

  const latestApkUrl = useMemo(() => {
    const msgs = activeThread?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const gh = msgs[i].githubPush;
      if (gh?.apkUrl) return gh.apkUrl;
      if (gh?.releaseUrl) return gh.releaseUrl;
    }
    return undefined;
  }, [activeThread?.messages]);

  return (
    <div className="cx-app">
      {/* Fixed Wallpaper Backdrop behind BOTH main chat & sidebar drawer */}
      <div className="cx-wallpaper-layer" aria-hidden="true" />
      {/* Compact Top Header Bar with Brand Logo, Gmail Account & Gemini Ready Pill */}
      <header className="cx-header">
        <div className="cx-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <button
              type="button"
              className="cx-icon-btn"
              onClick={() => setHistoryOpen(true)}
              aria-label="Open chat history"
              title="Chats & Workspaces"
            >
              <Menu size={17} />
            </button>
            <img
              src="./logo.png"
              alt="Clone X Pro"
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                objectFit: 'cover',
                flexShrink: 0,
              }}
            />
            <EasyModeToggle
              uiMode={uiMode}
              onChange={(nextMode) =>
                setSettings((prev) => ({ ...prev, uiMode: nextMode }))
              }
            />
            {!isEasyMode && headerToolsOpen && (
              <button
                type="button"
                className="cx-icon-btn"
                onClick={() => setHistoryOpen(true)}
                aria-label="Workspaces"
                title={`Workspace: ${activeWorkspace?.name || 'Workspaces'}`}
                style={{ width: 'auto', padding: '0 8px', gap: 4 }}
              >
                <FolderKanban size={14} color="#38bdf8" />
                <span style={{ fontSize: 11, fontWeight: 600 }}>Workspaces</span>
              </button>
            )}
            <button
              type="button"
              className="cx-icon-btn"
              onClick={handleNewChat}
              aria-label="New chat"
              title="New Chat"
            >
              <MessageSquarePlus size={16} />
            </button>
          </div>

          {/* Project / Model Switcher Pill */}
          <button
            type="button"
            className="cx-model-pill"
            onClick={() => {
              setModelPickerTab('free');
              setModelPickerOpen(true);
            }}
            title="Switch model or filter Free / Ready-to-Use"
          >
            <span className={`cx-status-dot ${activeReady ? 'ready' : 'missing'}`} />
            <div className="cx-model-pill-text">
              <span className="cx-model-pill-provider">
                <span>{activeProvider?.name || selection.providerId}</span>
                {activeIsKeyless && (
                  <span style={{ color: 'var(--free-green-text)', fontWeight: 700 }}>• FREE</span>
                )}
              </span>
              <span className="cx-model-pill-name cx-mono">{selection.modelId}</span>
            </div>
            <ChevronDown size={14} color="#94a3b8" style={{ flexShrink: 0 }} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <button
              type="button"
              className={`cx-icon-btn ${headerToolsOpen ? 'active-cyan' : ''}`}
              onClick={() => setHeaderToolsOpen((v) => !v)}
              aria-label={headerToolsOpen ? 'Hide extra tools' : 'Show extra tools'}
              title={headerToolsOpen ? 'Hide extra tools' : 'More tools'}
            >
              <ChevronDown
                size={15}
                style={{
                  transform: headerToolsOpen ? 'rotate(180deg)' : undefined,
                  transition: 'transform 0.15s ease',
                }}
              />
            </button>

            {!isEasyMode && headerToolsOpen && (
              <button
                type="button"
                className={`cx-icon-btn ${composerMode === 'clone-app' ? 'active-cyan' : ''}`}
                onClick={() => setCloneModalOpen(true)}
                title="Clone App (Installed APKs / ZIP / Screenshot)"
                style={{ width: 'auto', padding: '0 8px', gap: 4 }}
              >
                <CopyPlus size={14} color="#c084fc" />
                <span style={{ fontSize: 11, fontWeight: 600 }}>Clone App</span>
              </button>
            )}

            {/* Live Preview Shortcut (strict gate: needs a valid entry file) */}
            <button
              type="button"
              className="cx-icon-btn"
              disabled={!previewGate.ok}
              onClick={() => setIdeWorkbench({ open: true, tab: 'preview' })}
              title={
                previewGate.ok
                  ? 'Live Sandboxed App Preview'
                  : `Preview locked: ${previewGate.reasons.join(' · ')}`
              }
              style={{ width: 'auto', padding: '0 8px', gap: 4, opacity: previewGate.ok ? 1 : 0.45 }}
            >
              <Eye size={14} color="#34d399" />
              <span style={{ fontSize: 11, fontWeight: 600 }}>Preview</span>
            </button>

            {/* Live Files Drawer Button */}
            <button
              type="button"
              className={`cx-icon-btn ${liveFilesCount > 0 ? 'active-cyan' : ''}`}
              onClick={() => setLiveFilesOpen(true)}
              title="Live Files & Push to GitHub"
              style={{ width: 'auto', padding: '0 8px', gap: 4 }}
            >
              <FileCode2 size={15} />
              <span className="cx-mono" style={{ fontSize: 11.5, fontWeight: 700 }}>
                {liveFilesCount}
              </span>
            </button>

            {!isEasyMode && headerToolsOpen && (
              <>
                <button
                  type="button"
                  className={`cx-icon-btn ${composerMode === 'agent-pipeline' ? 'active-cyan' : ''}`}
                  onClick={() =>
                    setComposerMode((m) => (m === 'agent-pipeline' ? 'chat' : 'agent-pipeline'))
                  }
                  title="Toggle 11-Agent Autonomous Pipeline"
                >
                  <Cpu size={16} />
                </button>

                <button
                  type="button"
                  className="cx-icon-btn"
                  onClick={() => setProvidersOpen(true)}
                  aria-label="Connect a provider"
                  title="Connect a provider (344)"
                  style={{
                    width: 'auto',
                    padding: '0 8px',
                    gap: 4,
                    borderColor: connectedCount > 0 ? 'rgba(16, 185, 129, 0.35)' : undefined,
                  }}
                >
                  <Plug size={14} color={connectedCount > 0 ? '#34d399' : '#94a3b8'} />
                  <span className="cx-mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                    {connectedCount}
                  </span>
                </button>
              </>
            )}

            <span
              className="cx-mono"
              style={{
                fontSize: 9.5,
                color: 'var(--text-muted)',
                padding: '2px 5px',
                border: '1px solid var(--border-subtle)',
                borderRadius: 6,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
              title={`Installed ${APP_FULL_VERSION_LABEL}`}
            >
              v{APP_VERSION}
              {APP_BUILD_NUMBER !== '0' ? ` · #${APP_BUILD_NUMBER}` : ''}
            </span>

            <button
              type="button"
              className={`cx-chip ${otaUpdate?.hasUpdate ? 'active' : ''}`}
              onClick={() => void handleCheckForUpdates(true)}
              aria-label="Check for updates"
              title={`Check for updates (current ${APP_FULL_VERSION_LABEL})`}
              disabled={checkingUpdates}
              style={{ gap: 4 }}
            >
              <RefreshCw size={13} className={checkingUpdates ? 'cx-spin' : undefined} />
              <span style={{ fontSize: 11, fontWeight: 600 }}>
                {checkingUpdates ? 'Checking…' : otaUpdate?.hasUpdate ? 'Update!' : 'Update'}
              </span>
            </button>

            <button
              type="button"
              className="cx-icon-btn"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings"
            >
              <Settings size={16} />
            </button>
          </div>
        </div>

        {/* Visible Gmail Account & 1-Tap Gemini Free Status Bar */}
        <div className="cx-header-account-bar">
          {googleAccount ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
              <button
                type="button"
                className="cx-chip"
                onClick={() => {
                  setGoogleModalView('account');
                  setGoogleModalOpen(true);
                }}
                aria-label="Google account"
                title="Switch or sign out Google account"
                style={{ maxWidth: 230, overflow: 'hidden', gap: 6 }}
              >
                {googleAccount.avatarUrl ? (
                  <img
                    src={googleAccount.avatarUrl}
                    alt={googleAccount.email}
                    style={{ width: 16, height: 16, borderRadius: '50%', flexShrink: 0 }}
                  />
                ) : (
                  <span
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: '50%',
                      background: 'linear-gradient(135deg, #38bdf8, #10b981)',
                      color: '#05080d',
                      fontSize: 10,
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {googleAccount.email.charAt(0).toUpperCase()}
                  </span>
                )}
                <span
                  className="cx-mono"
                  style={{
                    fontSize: 11,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {googleAccount.email}
                </span>
              </button>

              {headerToolsOpen && (
                <button
                  type="button"
                  className="cx-copy-btn"
                  onClick={handleSignOutGoogle}
                  style={{ padding: '2px 7px', fontSize: 10.5 }}
                  title="Sign Out"
                >
                  <LogOut size={10} /> Sign Out
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cx-chip"
                onClick={() => void handleSignInGoogle(true)}
                disabled={googleSigningIn}
                style={{ gap: 5 }}
              >
                <LogIn size={11} color="#38bdf8" />
                <span>{googleSigningIn ? 'Signing in…' : 'Sign in with Gmail'}</span>
              </button>
            </div>
          )}

          {/* Single source of truth: ONE Gemini status indicator for the whole header */}
          <button
            type="button"
            className={`cx-badge ${geminiReady ? 'free' : 'warn'}`}
            onClick={() => void handleConnectFreeGemini()}
            style={{
              cursor: 'pointer',
              gap: 4,
              border: geminiReady
                ? '1px solid rgba(16, 185, 129, 0.45)'
                : '1px solid rgba(245, 158, 11, 0.45)',
            }}
            title={
              geminiReady
                ? 'Gemini connected · tap to switch/verify model'
                : '1-Tap Free Gemini Connect'
            }
          >
            {geminiReady ? <CheckCircle2 size={11} /> : <Sparkles size={11} />}
            <span>{geminiReady ? 'Gemini Ready ✓' : 'Connect Gemini'}</span>
          </button>
        </div>
      </header>

      {/* In-App OTA Update Checker Banner */}
      {otaUpdate?.hasUpdate && !otaDismissed && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '7px 14px',
            background: 'rgba(16, 185, 129, 0.12)',
            borderBottom: '1px solid rgba(16, 185, 129, 0.35)',
            fontSize: 12,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#6ee7b7' }}>
            <Download size={14} />
            <strong>New Update Available: v{otaUpdate.latestVersion}</strong>
          </span>
          {otaUpdate.releaseNotes && (
            <span
              style={{
                flex: '1 1 100%',
                order: 3,
                fontSize: 10.5,
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {otaUpdate.releaseNotes
                .replace(/[#*`>_\-]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 140)}
            </span>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="cx-primary-btn"
              style={{ padding: '4px 10px', fontSize: 11 }}
              onClick={() => setOtaModalOpen(true)}
            >
              Update Now
            </button>
            <button
              type="button"
              className="cx-copy-btn"
              onClick={() => setOtaDismissed(true)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Chat & IDE Canvas */}
      <main className="cx-chat-scroll" ref={scrollRef}>
        {!activeThread || activeThread.messages.length === 0 ? (
          isEasyMode ? (
            <EasyModeVoiceHero
              listening={listening}
              liveFilesCount={liveFilesCount}
              onToggleVoiceBuild={() => handleToggleMic(true)}
              onQuickBuildIdea={(idea) => void runPrompt(idea, 'agent-pipeline')}
              onQuickHowTo={(q) => {
                setEasyGuideIntent(true);
                void runPrompt(q, 'chat');
              }}
              onOpenPreview={() => setIdeWorkbench({ open: true, tab: 'preview' })}
              onOpenImageStudio={() => setImageStudioOpen(true)}
              onOpenCloneApp={() => setCloneModalOpen(true)}
              onSwitchToPro={() => setSettings((prev) => ({ ...prev, uiMode: 'pro' }))}
            />
          ) : (
            <div className="cx-empty-hero">
            <div className="cx-brand-mark" style={{ padding: 0, overflow: 'hidden' }}>
              <img
                src="./logo.png"
                alt="Clone X Pro"
                style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 14 }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <h1 className="cx-hero-title">{`Clone X Pro v${APP_VERSION} IDE`}</h1>
              {activeIsKeyless ? (
                <span className="cx-free-glow">
                  <Zap size={11} /> FREE • No Key Needed Active ({selection.modelId})
                </span>
              ) : activeIsFree ? (
                <span className="cx-badge free">
                  <Zap size={11} /> Free tier · {selection.modelId}
                </span>
              ) : null}
            </div>

            <p className="cx-hero-sub">
              Ultra Pro Mobile AI IDE with an <strong>11-Agent Autonomous Pipeline</strong>,{' '}
              <strong>Native Android App Cloner</strong>, <strong>{allProviders.length}</strong>{' '}
              providers, Live Preview, Diff Editor, Railway Deploy &amp; GitHub APK builds.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
              <button
                type="button"
                className="cx-primary-btn"
                onClick={() => setComposerMode('agent-pipeline')}
              >
                <Cpu size={15} /> 11-Agent Build Mode
              </button>
              <button
                type="button"
                className="cx-violet-btn"
                onClick={() => setCloneModalOpen(true)}
              >
                <CopyPlus size={14} /> Clone App (APK / UI)
              </button>
              <button
                type="button"
                className="cx-secondary-btn"
                disabled={!previewGate.ok}
                title={previewGate.ok ? undefined : `Preview locked: ${previewGate.reasons.join(' · ')}`}
                onClick={() => setIdeWorkbench({ open: true, tab: 'preview' })}
              >
                <Eye size={14} color="#34d399" /> Preview &amp; Tools
              </button>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={() => void handleQuickRailwayDeploy()}
              >
                <Cloud size={14} color="#c084fc" /> {getDeployTargetMeta(settings.deployTargets?.activeTarget).buttonLabel}
              </button>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={() => setProvidersOpen(true)}
              >
                <Plug size={14} color="#34d399" /> Providers ({allProviders.length})
              </button>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={() => setLiveFilesOpen(true)}
              >
                <FileCode2 size={14} color="#38bdf8" /> Live Files ({liveFilesCount})
              </button>
            </div>

            <div className="cx-quick-grid">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  className="cx-quick-card"
                  onClick={() => {
                    setComposerMode(item.mode);
                    void runPrompt(item.prompt, item.mode);
                  }}
                >
                  <div className="cx-quick-card-title">
                    {item.mode === 'agent-pipeline' ? (
                      <Cpu size={13} color="#38bdf8" />
                    ) : (
                      <Sparkles size={13} color="#34d399" />
                    )}
                    <span>{item.title}</span>
                  </div>
                  <div className="cx-quick-card-desc">{item.desc}</div>
                </button>
              ))}
            </div>
          </div>
          )
        ) : (
          activeThread.messages.map((msg) => (
            <ChatMessageView
              key={msg.id}
              message={msg}
              isStreaming={msg.id === streamingMsgId}
              isSpeaking={msg.id === speakingMsgId}
              activeCooldownSeconds={msg.cooldownInfo ? cooldownSeconds : 0}
              autoRetryAfterCooldown={settings.autoRetryAfterCooldown}
              onToggleAutoRetry={(val) =>
                setSettings((prev) => ({ ...prev, autoRetryAfterCooldown: val }))
              }
              onToggleSpeak={handleToggleSpeak}
              onRetry={
                msg.role === 'assistant' && !streamingMsgId
                  ? () => handleRetryMessage(msg)
                  : undefined
              }
              onOpenLiveFiles={() => setLiveFilesOpen(true)}
              onOpenPreviewApp={() => setIdeWorkbench({ open: true, tab: 'preview' })}
              onPushApk={() => void handlePushLiveFilesToGitHub()}
              onExportZip={() => void handleDownloadLiveFilesZip()}
              onUndoCheckpoint={handleUndoLastCheckpoint}
              onOpenApiKeys={handleOpenSettingsApiKeys}
              onSelectClarification={(messageId, option) => {
                if (isSendingRef.current || streamingMsgId) return;
                const { nextThreads, buildPrompt } = submitClarificationSelection(
                  threads,
                  messageId,
                  option
                );
                if (!buildPrompt) return;
                setThreads(nextThreads);
                const isGuide = option.id === 'route:guide';
                const stackOverride: TargetStack | undefined =
                  option.id === 'route:flutter'
                    ? 'flutter'
                    : option.id === 'route:web'
                      ? 'html5'
                      : undefined;
                void runPrompt(buildPrompt, isGuide ? 'chat' : 'agent-pipeline', {
                  replaceAssistantMsgId: messageId,
                  skipClarification: true,
                  targetStackOverride: stackOverride,
                  initialAssistantContent: isGuide
                    ? `Preparing guide: ${option.title}...`
                    : `Building ${option.title}...`,
                });
              }}
              onInjectGeneratedImage={(file) => {
                handleAddFiles([file]);
                setVoiceToast(`Added ${file.path} to assets/`);
                setTimeout(() => setVoiceToast(null), 2500);
              }}
              onOpenImageStudioWithPrompt={(p) => {
                setImageStudioInitialPrompt(p);
                setImageStudioOpen(true);
              }}
              onBuildPlan={(plan) => {
                if (isSendingRef.current || streamingMsgId) return;
                void runPrompt(plan, 'agent-pipeline');
              }}
              onSaveGitHubPat={handleSaveGitHubPatFromCard}
              onInstallSelfUpgradeApk={handleInstallSelfUpgradeApk}
              onAutoFixBuildError={(actionsUrl) => void handleAutoFixBuildError(actionsUrl)}
              onResumePipeline={handleResumePipeline}
              onResolveDiffReview={handleResolveDiffReview}
              onConfirmSelfUpgradePush={handleConfirmSelfUpgradePush}
              onTermuxRun={(msg) => {
                if (msg.termuxExec && activeThreadId) {
                  void runTermuxInCard(
                    activeThreadId,
                    msg.id,
                    msg.termuxExec.command,
                    msg.termuxExec.safe
                  );
                }
              }}
              onTermuxAbort={handleTermuxAbort}
            />
          ))
        )}
      </main>

      {/* Bottom Pro IDE / Easy Voice Composer */}
      <footer className="cx-composer-shell">
        <ExecutionLog
          open={execLogOpen}
          onToggle={() => setExecLogOpen((v) => !v)}
          events={execEvents}
          onClear={() => executionStore.clear()}
        />
        <div className="cx-composer-inner">
          {isEasyMode ? (
            <div className="cx-mode-row">
              <button
                type="button"
                className={`cx-chip ${composerMode === 'chat' && !easyGuideIntent ? 'active' : ''}`}
                onClick={() => {
                  setComposerMode('chat');
                  setEasyGuideIntent(false);
                }}
              >
                <Sparkles size={11} /> Auto Smart
              </button>
              <button
                type="button"
                className={`cx-chip ${composerMode === 'agent-pipeline' ? 'active' : ''}`}
                onClick={() => {
                  setEasyGuideIntent(false);
                  setComposerMode('agent-pipeline');
                }}
              >
                <Play size={11} /> App Banao
              </button>
              <button
                type="button"
                className={`cx-chip ${easyGuideIntent ? 'active' : ''}`}
                onClick={() => {
                  setComposerMode('chat');
                  setEasyGuideIntent((v) => !v);
                }}
              >
                <HelpCircle size={11} /> Step Guide
              </button>
              <button
                type="button"
                className="cx-chip"
                onClick={() => setImageStudioOpen(true)}
              >
                <Palette size={11} /> Generate Image
              </button>
              <button
                type="button"
                className="cx-chip"
                onClick={() => setFlutterBuilderOpen(true)}
              >
                <Layers size={11} /> Web / Flutter
              </button>
              <button
                type="button"
                className="cx-chip"
                onClick={() => setCloneModalOpen(true)}
              >
                <CopyPlus size={11} /> Clone App
              </button>
              <button
                type="button"
                className="cx-chip"
                disabled={!previewGate.ok}
                title={previewGate.ok ? undefined : `Preview locked: ${previewGate.reasons.join(' · ')}`}
                onClick={() => setIdeWorkbench({ open: true, tab: 'preview' })}
              >
                <Eye size={11} /> Preview
              </button>
            </div>
          ) : (
            <>
              {/* Pro Status Pills + Mode Chips (Turbo, Thinking, Context%, Stack, Modes) */}
              <div className="cx-mode-row">
            <button
              type="button"
              className={`cx-chip ${composerMode === 'agent-pipeline' ? 'active' : ''}`}
              onClick={() =>
                setComposerMode((m) => (m === 'agent-pipeline' ? 'chat' : 'agent-pipeline'))
              }
            >
              <Cpu size={11} /> Build
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setFlutterBuilderOpen(true)}
              title="New App Builder: choose Web/HTML (instant preview) or Flutter (Android APK)"
            >
              <Sparkles size={11} /> New App
            </button>
            <button type="button" className="cx-chip" onClick={() => setComposerMode('agent-pipeline')}>
              <Cpu size={11} /> Build App
            </button>
            <button type="button" className="cx-chip" onClick={() => setComposerMode('fix-code')}>
              <RefreshCw size={11} /> Fix Errors
            </button>
            <button type="button" className="cx-chip" onClick={() => setEditorState({ open: true, path: null })}>
              <GitBranch size={11} /> Diff Review
            </button>
            <button type="button" className="cx-chip" onClick={() => setIdeWorkbench({ open: true, tab: 'preview' })}>
              <Eye size={11} /> Audit UI
            </button>
            <button type="button" className="cx-chip" onClick={() => void handleDownloadLiveFilesZip()}>
              <Download size={11} /> Export ZIP
            </button>
            <button type="button" className="cx-chip" onClick={() => void handlePushLiveFilesToGitHub()}>
              <Upload size={11} /> Push GitHub
            </button>
            <button
              type="button"
              className="cx-chip"
              disabled={!vfsHistory.canUndo}
              onClick={() => void handleVfsUndo()}
              title="VFS Undo: restore the last checkpoint"
            >
              <RotateCcw size={11} /> Undo
            </button>
            <button
              type="button"
              className="cx-chip"
              disabled={!vfsHistory.canRedo}
              onClick={() => void handleVfsRedo()}
              title="VFS Redo"
            >
              <RefreshCw size={11} /> Redo
            </button>
            <button
              type="button"
              className={`cx-chip ${composerMode === 'plan' ? 'active' : ''}`}
              onClick={() => setComposerMode((m) => (m === 'plan' ? 'chat' : 'plan'))}
              title="Plan architecture first, then tap Build to execute (/plan)"
            >
              <FileCode2 size={11} /> Plan
            </button>
            <button
              type="button"
              className={`cx-chip ${askFirstMode ? 'active' : ''}`}
              onClick={() => setAskFirstMode((v) => !v)}
              title="Clarify requirements before building"
            >
              <HelpCircle size={11} /> Ask first
            </button>
            <button
              type="button"
              className={`cx-chip ${settings.turboMode ? 'free-active' : ''}`}
              onClick={() =>
                setSettings((prev) => ({ ...prev, turboMode: !prev.turboMode }))
              }
            >
              <Zap size={11} /> Turbo
            </button>
            <button
              type="button"
              className={`cx-chip ${settings.agentProfile && settings.agentProfile !== 'chat' ? 'active' : ''}`}
              onClick={cycleAgentProfile}
              title="Switch 5-mode agent profile mid-chat without losing context"
            >
              <Cpu size={11} /> Agent: {activeProfileMeta.shortLabel}
            </button>
            <button
              type="button"
              className={`cx-chip ${settings.effortLevel && settings.effortLevel !== 'balanced' ? 'active' : ''}`}
              onClick={cycleEffortLevel}
              title="Switch reasoning & token effort mid-chat"
            >
              Effort: {EFFORT_LEVEL_CONFIGS[settings.effortLevel || 'balanced'].label}
            </button>
            <button
              type="button"
              className={`cx-chip ${settings.thinkingLevel !== 'off' ? 'active' : ''}`}
              onClick={cycleThinkingLevel}
            >
              Thinking · {settings.thinkingLevel === 'high' ? 'High' : settings.thinkingLevel === 'normal' ? 'Normal' : 'Off'}
            </button>
            <button
              type="button"
              className={`cx-chip ${(settings.speedMode || 'auto-pipeline') !== 'standard' ? 'active' : ''}`}
              onClick={cycleSpeedMode}
              title="Turbo = fastest single lane · Standard = classic 11-agent build · Auto = dynamic N-agent collaborative pipeline across all active keys"
            >
              <Zap size={11} /> Speed:{' '}
              {settings.speedMode === 'turbo'
                ? 'Turbo'
                : settings.speedMode === 'standard'
                  ? 'Standard'
                  : 'Auto N-Agent'}
            </button>
            <button
              type="button"
              className={`cx-chip ${settings.thinkingEffort && settings.thinkingEffort !== 'medium' ? 'active' : ''}`}
              onClick={cycleThinkingEffort}
              title="Reasoning depth each model spends before answering (Low / Medium / High / Extra High)"
            >
              <Brain size={11} /> Think:{' '}
              {settings.thinkingEffort === 'low'
                ? 'Low'
                : settings.thinkingEffort === 'medium'
                  ? 'Medium'
                  : settings.thinkingEffort === 'extra-high'
                    ? 'X-High'
                    : 'High'}
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setIdeWorkbench({ open: true, tab: 'mcp-tools' })}
              title="Open 14 Built-in MCP Tool Modules"
            >
              <Wrench size={11} /> MCP ({enabledMcpTools.length}/14)
            </button>
            <button
              type="button"
              className={`cx-chip ${activeTeammate ? 'free-active' : ''}`}
              onClick={() => setIdeWorkbench({ open: true, tab: 'teams' })}
              title="AI Teams: Manage colleague personas & memory notes"
            >
              <Users size={11} /> {activeTeammate ? `${activeTeammate.name} (${activeTeammate.role})` : 'AI Teams'}
            </button>
            {companionPet && (
              <span
                className={`cx-chip cx-mono ${
                  companionPet.state === 'building' || companionPet.state === 'thinking'
                    ? 'active'
                    : companionPet.state === 'done'
                      ? 'free-active'
                      : ''
                }`}
                title="AI Companion Status Pet"
              >
                {companionPet.emoji} {companionPet.label}
              </span>
            )}
            <span className="cx-chip cx-mono">
              Context {threadContextPercent}%
            </span>
            <button
              type="button"
              className="cx-chip active"
              onClick={cycleTargetStack}
              title="Target stack for 11-Agent Build"
            >
              <Layers size={11} />
              Stack:{' '}
              {settings.targetStack === 'flutter'
                ? 'Flutter'
                : settings.targetStack === 'html5'
                  ? 'HTML5 Game'
                  : 'Capacitor'}
            </button>
            <button
              type="button"
              className={`cx-chip ${composerMode === 'chat' ? 'active' : ''}`}
              onClick={() => setComposerMode('chat')}
            >
              <Sparkles size={11} /> Chat
            </button>
            <button
              type="button"
              className={`cx-chip ${composerMode === 'agent-pipeline' ? 'active' : ''}`}
              onClick={() => setComposerMode('agent-pipeline')}
            >
              <Cpu size={11} /> 11-Agent Build
            </button>
            <button
              type="button"
              className={`cx-chip ${composerMode === 'clone-app' ? 'active' : ''}`}
              onClick={() => {
                setComposerMode('clone-app');
                setCloneModalOpen(true);
              }}
            >
              <CopyPlus size={11} /> Clone App
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setIdeWorkbench({ open: true, tab: 'preview' })}
            >
              <Eye size={11} /> Preview
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() =>
                setEditorState({ open: true, path: Object.keys(liveFiles)[0] || null })
              }
            >
              <Code2 size={11} /> Diff/Edit
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setIdeWorkbench({ open: true, tab: 'checkpoints' })}
            >
              <History size={11} /> Checkpoints
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setIdeWorkbench({ open: true, tab: 'terminal' })}
            >
              <Terminal size={11} /> Terminal
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setIdeWorkbench({ open: true, tab: 'api-tester' })}
            >
              <Globe size={11} /> API Tester
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setHistoryOpen(true)}
            >
              <FolderKanban size={11} /> Workspaces
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setIdeWorkbench({ open: true, tab: 'launch-kit' })}
            >
              <Megaphone size={11} /> Launch Kit
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => {
                setModelPickerTab('hf-hub');
                setModelPickerOpen(true);
              }}
            >
              <Sparkles size={11} /> HF Hub Models
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => void handleQuickRailwayDeploy()}
            >
              <Cloud size={11} /> {getDeployTargetMeta(settings.deployTargets?.activeTarget).buttonLabel}
            </button>
            <button
              type="button"
              className={`cx-chip ${settings.buildPrefs.webLookupEnabled ? 'active' : ''}`}
              onClick={() =>
                setSettings((prev) => ({
                  ...prev,
                  buildPrefs: {
                    ...prev.buildPrefs,
                    webLookupEnabled: !prev.buildPrefs.webLookupEnabled,
                  },
                }))
              }
            >
              <Globe size={11} /> Web Lookup
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setAccountsOpen(true)}
            >
              <Users size={11} /> Accounts
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setThemeModalOpen(true)}
            >
              <Palette size={11} /> Themes
            </button>
            <button
              type="button"
              className={`cx-chip ${composerMode === 'fix-code' ? 'active' : ''}`}
              onClick={() => setComposerMode('fix-code')}
            >
              <Wrench size={11} /> Fix Code
            </button>
            <button
              type="button"
              className={`cx-chip ${pushingGitHub ? 'active' : ''}`}
              onClick={() => void handlePushLiveFilesToGitHub()}
              disabled={pushingGitHub}
            >
              <GitBranch size={11} /> Push to GitHub ({liveFilesCount})
            </button>
            <button
              type="button"
              className={`cx-chip ${settings.useFreeBuiltInMode ? 'free-active' : ''}`}
              onClick={() =>
                setSettings((prev) => ({
                  ...prev,
                  useFreeBuiltInMode: !prev.useFreeBuiltInMode,
                }))
              }
            >
              <Zap size={11} />
              {settings.useFreeBuiltInMode ? 'Free: ON' : 'Free: OFF'}
            </button>
          </div>
          </>
          )}

          {voiceToast && (
            <div className="cx-badge connected" style={{ width: 'fit-content' }}>
              {voiceToast}
            </div>
          )}

          {/* Clone App Analyzer Bar */}
          {composerMode === 'clone-app' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
                padding: '9px 11px',
                borderRadius: 11,
                background: 'rgba(124, 58, 237, 0.08)',
                border: '1px solid rgba(139, 92, 246, 0.35)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#ddd6fe' }}>
                  {cloneBlueprint
                    ? `Blueprint Ready: ${cloneBlueprint.fileName} (${cloneBlueprint.detectedStack})`
                    : 'Clean-Room App Cloner — Upload .apk, .zip, or source file'}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    ref={cloneFileInputRef}
                    type="file"
                    accept=".apk,.zip,.aab,.html,.dart,.tsx,.ts,.js,.json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleAnalyzeCloneFile(f);
                    }}
                  />
                  <button
                    type="button"
                    className="cx-violet-btn"
                    disabled={analyzingArchive}
                    onClick={() => cloneFileInputRef.current?.click()}
                  >
                    <Upload size={12} />
                    {analyzingArchive ? 'Scanning…' : cloneBlueprint ? 'Change File' : 'Upload APK/ZIP'}
                  </button>
                  {cloneBlueprint && (
                    <button
                      type="button"
                      className="cx-copy-btn"
                      onClick={() => setCloneBlueprint(null)}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {cloneBlueprint && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 11 }}>
                  <span className="cx-badge connected cx-mono">
                    {cloneBlueprint.entryCount} files
                  </span>
                  <span className="cx-badge">
                    {cloneBlueprint.screens.length} screens
                  </span>
                  <span className="cx-badge">
                    {cloneBlueprint.permissions.length} perms
                  </span>
                  {cloneBlueprint.paletteColors.slice(0, 5).map((hex) => (
                    <span
                      key={hex}
                      className="cx-badge cx-mono"
                      style={{ gap: 4 }}
                    >
                      <span
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: 3,
                          background: hex,
                          border: '1px solid rgba(255,255,255,0.25)',
                        }}
                      />
                      {hex}
                    </span>
                  ))}
                  <button
                    type="button"
                    className="cx-primary-btn"
                    style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: 11 }}
                    disabled={Boolean(streamingMsgId) || cooldownSeconds > 0}
                    onClick={() => void runPrompt(input, 'clone-app')}
                  >
                    Rebuild & Push
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Live Cooldown Status Strip */}
          {cooldownSeconds > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '6px 10px',
                borderRadius: 9,
                background: 'rgba(16, 185, 129, 0.08)',
                border: '1px solid rgba(16, 185, 129, 0.34)',
                fontSize: 11.5,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--free-green-text)' }}>
                <Clock size={13} />
                Free lane busy ({cooldownProviderName || 'Free'}) — ready in{' '}
                <strong className="cx-mono">{cooldownSeconds}s</strong>
              </span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.autoRetryAfterCooldown}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      autoRetryAfterCooldown: e.target.checked,
                    }))
                  }
                />
                <span>Auto-send</span>
              </label>
            </div>
          )}

          {/* Reusable Prompt Snippets Strip (Pro IDE) */}
          {!isEasyMode && snippets.length > 0 && (
            <div className="cx-mode-row" style={{ marginTop: -2 }}>
              {snippets.map((sn) => (
                <button
                  key={sn.id}
                  type="button"
                  className="cx-chip"
                  style={{ fontSize: 10.5, padding: '3px 8px' }}
                  onClick={() =>
                    setInput((prev) => (prev.trim() ? `${prev.trim()}\n${sn.prompt}` : sn.prompt))
                  }
                  title={sn.prompt}
                >
                  <Sparkles size={10} /> {sn.label}
                </button>
              ))}
            </div>
          )}

          {(pendingImages.length > 0 || Boolean(pendingScreenshot)) &&
            isImageEditRequest(input, true) && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '6px 10px',
                  borderRadius: 9,
                  background: 'rgba(244, 114, 182, 0.1)',
                  border: '1px solid rgba(244, 114, 182, 0.35)',
                  fontSize: 11.5,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ color: '#fbcfe8' }}>
                  Smart Mode: using <strong>Vision Analysis / Image Studio</strong> instead of App Builder.
                </span>
                <button
                  type="button"
                  className="cx-primary-btn"
                  style={{ padding: '4px 9px', fontSize: 11 }}
                  onClick={() => {
                    setImageStudioInitialPrompt(input.trim() || 'Enhanced vibrant artwork');
                    setImageStudioOpen(true);
                  }}
                >
                  <Palette size={11} /> Regenerate with Image Studio
                </button>
              </div>
            )}

          <AttachmentPreviewStrip
            images={pendingScreenshot ? [pendingScreenshot, ...pendingImages] : pendingImages}
            videos={pendingVideos}
            docs={pendingDocs}
            onRemoveImage={(id) => {
              if (pendingScreenshot?.id === id) setPendingScreenshot(null);
              else setPendingImages((prev) => prev.filter((img) => img.id !== id));
            }}
            onAnnotateImage={(img) => setAnnotatingImage(img)}
            onRemoveVideo={(id) =>
              setPendingVideos((prev) => prev.filter((v) => v.id !== id))
            }
            onRemoveDoc={(id) =>
              setPendingDocs((prev) => prev.filter((d) => d.id !== id))
            }
          />

          <div className="cx-composer-box">
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                const fl = e.target.files;
                void handleAttachImages(fl).finally(() => {
                  e.target.value = '';
                });
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={(e) => {
                const fl = e.target.files;
                void handleAttachImages(fl).finally(() => {
                  e.target.value = '';
                });
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                void handleAttachVideo(f);
              }}
            />
            <input
              ref={docInputRef}
              type="file"
              accept=".pdf,.txt,.md,.json,.csv,.yaml,.dart,.ts,.tsx,.js,.html,.xml,.apk,.zip,.aab"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                const fl = e.target.files;
                void handleAttachDocs(fl).finally(() => {
                  e.target.value = '';
                });
              }}
            />

            <AttachmentTriggerMenu
              busy={Boolean(streamingMsgId)}
              onPickImages={() => galleryInputRef.current?.click()}
              onTakePhoto={() => cameraInputRef.current?.click()}
              onPickVideo={() => videoInputRef.current?.click()}
              onPickDocs={() => docInputRef.current?.click()}
            />

            <textarea
              ref={textareaRef}
              className="cx-composer-textarea"
              rows={1}
              placeholder={
                isEasyMode
                  ? easyGuideIntent
                    ? 'Puchhein koi bhi tutorial sawaal (e.g. GitHub PAT kaise banaye)...'
                    : 'Bolein ya likhein kya app banana hai (Hindi / Hinglish / English)...'
                  : composerMode === 'agent-pipeline'
                    ? `Describe a ${settings.targetStack} app for autonomous 11-Agent Build...`
                    : composerMode === 'clone-app'
                      ? 'Describe customizations or attach APK/Screenshot to rebuild...'
                      : composerMode === 'fix-code'
                        ? 'Describe the bug to patch in Live Files...'
                        : `Message ${selection.modelId}...`
              }
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void runPrompt(input);
                }
              }}
            />

            <button
              type="button"
              className="cx-mic-btn"
              onClick={() => setImageStudioOpen(true)}
              title="AI Image & Game Sprite Studio (Generate Image)"
              aria-label="Generate Image"
            >
              <Palette size={15} color="#f472b6" />
            </button>

            <button
              type="button"
              className={`cx-mic-btn ${speakingMsgId ? 'speaking' : ''}`}
              onClick={handleComposerSpeaker}
              title={speakingMsgId ? 'Stop reading aloud' : 'Listen to latest reply'}
              aria-label={speakingMsgId ? 'Stop speaker' : 'Listen to latest reply'}
            >
              {speakingMsgId ? <Square size={14} /> : <Volume2 size={16} />}
            </button>

            <button
              type="button"
              className={`cx-mic-btn ${listening ? 'listening' : ''}`}
              onClick={() => handleToggleMic(false)}
              title={listening ? 'Stop voice dictation' : 'Speak prompt (Hindi/Hinglish/English)'}
              aria-label={listening ? 'Stop microphone' : 'Start voice input'}
            >
              {listening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>

            {streamingMsgId ? (
              <button
                type="button"
                className="cx-send-btn stop"
                onClick={() => abortRef.current?.abort()}
                aria-label="Stop generating"
              >
                <Square size={15} fill="currentColor" />
              </button>
            ) : cooldownSeconds > 0 ? (
              <button
                type="button"
                className="cx-send-btn cooldown"
                disabled
                aria-label="Waiting for free lane cooldown"
              >
                <Clock size={13} /> Wait {cooldownSeconds}s...
              </button>
            ) : (
              <button
                type="button"
                className="cx-send-btn"
                disabled={
                  !input.trim() &&
                  !pendingScreenshot &&
                  pendingImages.length === 0 &&
                  pendingVideos.length === 0 &&
                  pendingDocs.length === 0 &&
                  !(composerMode === 'clone-app' && cloneBlueprint)
                }
                onClick={() => void runPrompt(input)}
                aria-label="Send message"
              >
                <Send size={15} />
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Modals & Drawers */}
      <HistoryDrawer
        open={historyOpen}
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        threads={threads}
        activeThreadId={activeThreadId}
        connectedCount={connectedCount}
        totalProviders={allProviders.length}
        themePreset={settings.themePreset || 'obsidian-pro'}
        liveFilesCount={liveFilesCount}
        onClose={() => setHistoryOpen(false)}
        onSwitchWorkspace={handleSwitchWorkspace}
        onCreateWorkspace={handleCreateWorkspace}
        onNewChat={handleNewChat}
        onSelectThread={(id) => setActiveThreadId(id)}
        onDeleteThread={(id) => {
          setThreads((prev) => prev.filter((t) => t.id !== id));
          if (activeThreadId === id) setActiveThreadId(null);
        }}
        onOpenConnect={() => {
          setProviderDrawerInitialId(null);
          setProvidersOpen(true);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenThemeStudio={() => setThemeModalOpen(true)}
        onOpenLiveFiles={() => setLiveFilesOpen(true)}
        onOpenWorkbench={() => setIdeWorkbench({ open: true, tab: 'preview' })}
        onStartAgentBuild={() => setComposerMode('agent-pipeline')}
        onStartCloneApp={() => {
          setComposerMode('clone-app');
          setCloneModalOpen(true);
        }}
        onOpenAccounts={() => setAccountsOpen(true)}
        googleAccount={googleAccount}
        geminiReady={geminiReady}
        onOpenGoogleAuth={() => {
          setGoogleModalView('account');
          setGoogleModalOpen(true);
        }}
        onConnectFreeGemini={() => void handleConnectFreeGemini()}
        onSignOutGoogle={handleSignOutGoogle}
      />

      <AccountsModal
        open={accountsOpen}
        providersById={providersById}
        configs={configs}
        activeProviderId={selection.providerId}
        activeModelId={selection.modelId}
        autoFallbackProviders={settings.autoFallbackProviders}
        githubConfig={githubConfig}
        railwayConfig={settings.railway}
        googleAccount={googleAccount}
        onOpenGoogleAuth={() => {
          setGoogleModalView('account');
          setGoogleModalOpen(true);
        }}
        onClose={() => setAccountsOpen(false)}
        onSwitchEngine={handleSwitchActiveEngine}
        onOpenProviderSettings={(providerId) => {
          setProviderDrawerInitialId(providerId);
          setProvidersOpen(true);
        }}
        onSignOutProvider={(providerId) => {
          setConfigs((prev) => {
            const cur = prev[providerId];
            if (!cur) return prev;
            return {
              ...prev,
              [providerId]: { ...cur, keys: [], oauthToken: '' },
            };
          });
        }}
        onToggleAutoFallback={(val) =>
          setSettings((prev) => ({ ...prev, autoFallbackProviders: val }))
        }
        onOpenGitHubSettings={() => setSettingsOpen(true)}
        onOpenHfHubBrowser={() => {
          setModelPickerTab('hf-hub');
          setModelPickerOpen(true);
        }}
      />

      <ProviderDrawer
        open={providersOpen}
        initialProviderId={providerDrawerInitialId}
        providers={allProviders}
        configs={configs}
        activeProviderId={selection.providerId}
        activeModelId={selection.modelId}
        useFreeBuiltInMode={settings.useFreeBuiltInMode}
        catalogSource={catalogSource}
        onClose={() => {
          setProvidersOpen(false);
          setProviderDrawerInitialId(null);
        }}
        onSelectModel={handleSwitchActiveEngine}
        onSaveConfig={handleSaveConfig}
        onAddCustomProvider={handleAddCustomProvider}
        onDeleteCustomProvider={handleDeleteCustomProvider}
        onToggleFreeBuiltInMode={(val) =>
          setSettings((prev) => ({ ...prev, useFreeBuiltInMode: val }))
        }
        onSyncModelsDev={handleSyncModelsDev}
      />

      <ModelPickerModal
        open={modelPickerOpen}
        providers={allProviders}
        configs={configs}
        activeProviderId={selection.providerId}
        activeModelId={selection.modelId}
        initialTab={modelPickerTab}
        onClose={() => setModelPickerOpen(false)}
        onSelect={handleSwitchActiveEngine}
        onOpenConnect={() => setProvidersOpen(true)}
      />

      <UpdateModal
        open={otaModalOpen && Boolean(otaUpdate)}
        currentVersion={APP_VERSION}
        release={otaUpdate}
        onClose={() => setOtaModalOpen(false)}
        onDismissForever={() => {
          setOtaModalOpen(false);
          setOtaDismissed(true);
        }}
      />

      <LiveFilesDrawer
        open={liveFilesOpen}
        files={liveFiles}
        githubConfig={githubConfig}
        pushing={pushingGitHub}
        pushStatus={pushGitHubStatus}
        onClose={() => setLiveFilesOpen(false)}
        onDeleteFile={(path) =>
          setLiveFiles((prev) => {
            const next = { ...prev };
            delete next[path];
            return next;
          })
        }
        onClearAll={() => setLiveFiles({})}
        onPushToGitHub={() => void handlePushLiveFilesToGitHub()}
        onOpenGitHubSettings={() => setSettingsOpen(true)}
        onOpenEditor={(filePath) => {
          setLiveFilesOpen(false);
          setEditorState({ open: true, path: filePath });
        }}
        onOpenPreview={() => {
          setLiveFilesOpen(false);
          setIdeWorkbench({ open: true, tab: 'preview' });
        }}
        onOpenRailwayDeploy={() => {
          setLiveFilesOpen(false);
          void handleQuickRailwayDeploy();
        }}
      />

      <CloneAppModal
        open={cloneModalOpen}
        targetStack={settings.targetStack}
        onResearchApp={handleResearchApp}
        initialBlueprint={cloneBlueprint}
        initialScreenshot={pendingScreenshot}
        onClose={() => setCloneModalOpen(false)}
        onCycleStack={cycleTargetStack}
        onBlueprintReady={(bp) => {
          setCloneBlueprint(bp);
          setComposerMode('clone-app');
          handleAppendLog('APK', 'success', `Blueprint extracted: ${bp.fileName}`);
        }}
        onScreenshotReady={(img) => {
          setPendingScreenshot(img);
          setComposerMode('clone-app');
        }}
        onStartRebuild={({ blueprint, screenshot, notes }) => {
          setCloneModalOpen(false);
          setComposerMode('clone-app');
          if (blueprint) setCloneBlueprint(blueprint);
          if (screenshot) setPendingScreenshot(screenshot);
          void runPrompt(notes, 'clone-app', {
            explicitBlueprint: blueprint,
            explicitScreenshot: screenshot,
          });
        }}
      />

      <FlutterBuilderModal
        open={flutterBuilderOpen}
        initialConfig={settings.flutterConfig || DEFAULT_FLUTTER_CONFIG}
        onClose={() => setFlutterBuilderOpen(false)}
        onStart={handleStartProjectBuild}
      />

      <CodeEditorModal
        open={editorState.open}
        files={liveFiles}
        initialPath={editorState.path}
        baselineFiles={activeWorkspace?.checkpoints?.[0]?.files || {}}
        onClose={() => setEditorState({ open: false, path: null })}
        onSaveFile={(filePath, nextContent) => {
          setLiveFiles((prev) => ({
            ...prev,
            [filePath]: {
              path: filePath,
              content: nextContent,
              updatedAt: Date.now(),
              agentName: prev[filePath]?.agentName || 'Code Editor',
            },
          }));
          handleAppendLog('APK', 'success', `Saved file edit: ${filePath}`);
        }}
      />

      <IdeToolsModal
        open={ideWorkbench.open}
        initialTab={ideWorkbench.tab}
        appName={activeWorkspace?.name || 'Clone X Pro App'}
        files={liveFiles}
        checkpoints={activeWorkspace?.checkpoints || []}
        envVars={activeWorkspace?.envVars || []}
        buildPrefs={settings.buildPrefs}
        logs={activityLogs}
        queuedJobs={queuedJobs}
        settings={settings}
        githubConfig={githubConfig}
        workspaces={workspaces}
        snippets={snippets}
        apkDownloadUrl={latestApkUrl}
        railwayLiveUrl={activeWorkspace?.railwayLiveUrl}
        enabledMcpTools={enabledMcpTools}
        customPlugins={customPlugins}
        notes={activeWorkspace?.notes || []}
        teamMembers={activeWorkspace?.teamMembers || []}
        activeTeamMemberId={activeWorkspace?.activeTeamMemberId ?? null}
        onClose={() => setIdeWorkbench((prev) => ({ ...prev, open: false }))}
        onToggleMcpTool={(toolId) => setEnabledMcpTools((prev) => toggleMcpToolId(prev, toolId))}
        onUpdateCustomPlugins={(next) => {
          setCustomPlugins(next);
          saveCustomToolPlugins(next);
        }}
        onUpdateNotes={handleUpdateNotes}
        onUpdateTeamMembers={handleUpdateTeamMembers}
        onSelectActiveTeammate={handleSelectActiveTeammate}
        onOpenThemeStudio={() => setThemeModalOpen(true)}
        onOpenCloneModal={() => setCloneModalOpen(true)}
        onAddFiles={handleAddFiles}
        onSaveCheckpoint={(lbl) => handleSaveCheckpoint(lbl)}
        onRestoreCheckpoint={handleRestoreCheckpoint}
        onUpdateEnvVars={handleUpdateEnvVars}
        onUpdateBuildPrefs={(patch) =>
          setSettings((prev) => ({
            ...prev,
            buildPrefs: { ...prev.buildPrefs, ...patch },
          }))
        }
        onSendErrorToFix={(consoleErr) => {
          setIdeWorkbench((prev) => ({ ...prev, open: false }));
          setComposerMode('fix-code');
          const fixPrompt = `Fix runtime console error in generated app:\n${consoleErr}`;
          setInput(fixPrompt);
          void runPrompt(fixPrompt, 'fix-code');
        }}
        onAutoFixPreviewError={handleAutoFixPreviewError}
        onRetryPreview={handleRetryLastPrompt}
        onClearLogs={() => {
          clearActivityLogs();
          setActivityLogs([]);
        }}
        onResumeJobQueue={handleResumeJobQueue}
        onRailwayLiveUrl={(url) =>
          setWorkspaces((prev) =>
            prev.map((ws) =>
              ws.id === activeWorkspaceId ? { ...ws, railwayLiveUrl: url } : ws
            )
          )
        }
        onAppendLog={handleAppendLog}
        onImportBackup={handleImportBackup}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenImageStudio={() => setImageStudioOpen(true)}
      />

      <AnnotateScreenshotModal
        image={annotatingImage}
        onClose={() => setAnnotatingImage(null)}
        onSaveAnnotated={(updated) => {
          if (pendingScreenshot?.id === updated.id) {
            setPendingScreenshot(updated);
          } else {
            setPendingImages((prev) =>
              prev.map((img) => (img.id === updated.id ? updated : img))
            );
          }
          setAnnotatingImage(null);
        }}
      />

      <ImageStudioModal
        open={imageStudioOpen}
        initialPrompt={imageStudioInitialPrompt}
        providersById={providersById}
        configs={configs}
        onClose={() => setImageStudioOpen(false)}
        onInjectToAssets={(file) => {
          handleAddFiles([file]);
          handleAppendLog('APK', 'success', `Injected generated asset: ${file.path}`);
          setVoiceToast(`Added ${file.path} to assets/`);
          setTimeout(() => setVoiceToast(null), 2600);
        }}
        onShareToChat={(asset) => {
          const now = Date.now();
          const msg: ChatMessage = {
            id: `m_img_${now}`,
            role: 'assistant',
            content: `Generated **${asset.preset}** artwork for \`${asset.prompt}\` — tap **Inject to assets/** below or download directly.`,
            generatedImages: [asset],
            providerName: asset.providerUsed,
            isFree: true,
            createdAt: now,
          };
          if (!activeThreadId) {
            const tid = `t_${now}`;
            setThreads((prev) => [
              {
                id: tid,
                title: `Image: ${asset.prompt.slice(0, 32)}`,
                createdAt: now,
                updatedAt: now,
                messages: [msg],
              },
              ...prev,
            ]);
            setActiveThreadId(tid);
          } else {
            setThreads((prev) =>
              prev.map((t) =>
                t.id === activeThreadId
                  ? { ...t, updatedAt: now, messages: [...t.messages, msg] }
                  : t
              )
            );
          }
        }}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        githubConfig={githubConfig}
        privateEntries={privateEntries}
        onUpdatePrivateEntries={setPrivateEntries}
        onInjectPrivateToEnv={handleInjectPrivateToEnv}
        onOpenMcpTools={() => setIdeWorkbench({ open: true, tab: 'mcp-tools' })}
        onOpenProviders={() => {
          setSettingsOpen(false);
          setProvidersOpen(true);
        }}
        onTestVoice={() =>
          void speakMessageAloud(
            'Namaste! Main Clone X Pro hoon. Aapki awaaz ab natural neural voice me sunai degi.',
            undefined,
            getNeuralVoiceContext(),
            handleVoiceError
          )
        }
        onCheckForUpdates={() => void handleCheckForUpdates(true)}
        checkingUpdates={checkingUpdates}
        appVersionLabel={`v${APP_VERSION}`}
        appBuildNumber={APP_BUILD_NUMBER}
        termuxConfig={termuxConfig}
        onSaveTermuxConfig={handleSaveTermuxConfig}
        onClose={() => {
          setSettingsOpen(false);
        }}
        onSave={setSettings}
        onSaveGitHub={setGithubConfig}
        onOpenThemeStudio={() => setThemeModalOpen(true)}
        onClearAllThreads={() => {
          setThreads([]);
          setActiveThreadId(null);
        }}
      />

      <ThemeModal
        open={themeModalOpen}
        activeTheme={settings.themePreset || 'obsidian-pro'}
        customTheme={settings.customTheme}
        wallpaperMode={wallpaperMode}
        themeWallpaperId={themeWallpaperId}
        onSelectWallpaperMode={(mode) => {
          saveWallpaperMode(mode);
          setWallpaperMode(mode);
          applyThemeToDocument(settings.themePreset, settings.customTheme, mode, themeWallpaperId);
        }}
        onSelectThemeWallpaper={(id) => {
          saveThemeWallpaperId(id);
          saveWallpaperMode('theme');
          setThemeWallpaperId(id);
          setWallpaperMode('theme');
          applyThemeToDocument(settings.themePreset, settings.customTheme, 'theme', id);
        }}
        onWallpaperChanged={() => {
          setWallpaperMode(loadWallpaperMode());
          setThemeWallpaperId(loadThemeWallpaperId());
        }}
        onClose={() => setThemeModalOpen(false)}
        onSelectTheme={(themeId) => {
          applyThemeToDocument(themeId, settings.customTheme, wallpaperMode, themeWallpaperId);
          setSettings((prev) => ({ ...prev, themePreset: themeId }));
        }}
        onUpdateCustomTheme={(custom) => {
          applyThemeToDocument('custom', custom, wallpaperMode, themeWallpaperId);
          setSettings((prev) => ({
            ...prev,
            themePreset: 'custom',
            customTheme: custom,
          }));
        }}
      />

      <GoogleGeminiModal
        open={googleModalOpen}
        initialView={googleModalView}
        googleAccount={googleAccount}
        geminiReady={geminiReady}
        oauthClientId={settings.googleOAuthClientId || ''}
        signingIn={googleSigningIn}
        authMessage={googleAuthMsg}
        authError={googleAuthErr}
        onUpdateOAuthClientId={(clientId) =>
          setSettings((prev) => ({ ...prev, googleOAuthClientId: clientId }))
        }
        onSignInGoogle={(withScope) => void handleSignInGoogle(withScope)}
        onSignOutGoogle={handleSignOutGoogle}
        onConnectFreeGemini={() => void handleConnectFreeGemini()}
        onSaveGeminiKey={handleSaveGeminiKeyFromModal}
        onUseGeminiPrimary={() => handleSwitchActiveEngine('google', 'gemini-4-hydrogen')}
        onClose={() => setGoogleModalOpen(false)}
      />
    </div>
  );
}

export default App;
