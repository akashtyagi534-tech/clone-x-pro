import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Clock,
  CopyPlus,
  Cpu,
  FileCode2,
  GitBranch,
  Layers,
  Menu,
  MessageSquarePlus,
  Mic,
  MicOff,
  Palette,
  Plug,
  Send,
  Settings,
  Sparkles,
  Square,
  Upload,
  Users,
  Volume2,
  Wrench,
  Zap,
} from 'lucide-react';
import { AccountsModal } from './components/AccountsModal';
import { ChatMessageView } from './components/ChatMessageView';
import { HistoryDrawer } from './components/HistoryDrawer';
import { LiveFilesDrawer } from './components/LiveFilesDrawer';
import { ModelPickerModal } from './components/ModelPickerModal';
import { ProviderDrawer } from './components/ProviderDrawer';
import { SettingsModal } from './components/SettingsModal';
import { ThemeModal } from './components/ThemeModal';
import { runElevenAgentPipeline } from './lib/agentPipeline';
import {
  clearRouteCooldown,
  executeWithAutoFailover,
  getRouteCooldownRemainingMs,
} from './lib/aiClient';
import { analyzeAppArchive, formatBlueprintForAgents } from './lib/appCloner';
import {
  BOOTSTRAP_PROVIDERS,
  customDefinitionToProvider,
  isProviderConnected,
  loadInitialCatalog,
  syncLiveModelsDevCatalog,
} from './lib/catalog';
import { RateLimitCooldownError, sanitizeUserFacingError } from './lib/cooldown';
import { pushLiveFilesToGitHub } from './lib/githubClient';
import { applyThemeToDocument } from './lib/themes';
import {
  discoverLivePollinationsModels,
  pickHealthyPollinationsModel,
} from './lib/pollinationsDiscovery';
import {
  loadActiveSelection,
  loadCustomProviders,
  loadGitHubConfig,
  loadLiveFiles,
  loadProviderConfigs,
  loadSettings,
  loadThreads,
  saveActiveSelection,
  saveCustomProviders,
  saveGitHubConfig,
  saveLiveFiles,
  saveProviderConfigs,
  saveSettings,
  saveThreads,
} from './lib/storage';
import {
  speakMessageAloud,
  startVoiceDictation,
  stopSpeakingAloud,
} from './lib/voice';
import type {
  AppBlueprint,
  AppSettings,
  CatalogProvider,
  ChatMessage,
  ChatThread,
  ComposerMode,
  CustomProviderDefinition,
  GeneratedFile,
  GitHubConfig,
  ProviderConfig,
  TargetStack,
  ThinkingLevel,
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

export function App() {
  const [baseProviders, setBaseProviders] = useState<CatalogProvider[]>(() => BOOTSTRAP_PROVIDERS);
  const [catalogSource, setCatalogSource] = useState<'bundled' | 'live'>('bundled');
  const [customProviders, setCustomProviders] = useState<CustomProviderDefinition[]>(() =>
    loadCustomProviders()
  );
  const [configs, setConfigs] = useState<Record<string, ProviderConfig>>(() =>
    loadProviderConfigs()
  );
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [githubConfig, setGithubConfig] = useState<GitHubConfig>(() => loadGitHubConfig());
  const [liveFiles, setLiveFiles] = useState<Record<string, GeneratedFile>>(() =>
    loadLiveFiles()
  );
  const [threads, setThreads] = useState<ChatThread[]>(() => loadThreads());
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const existing = loadThreads();
    return existing[0]?.id || null;
  });
  const [selection, setSelection] = useState(() => loadActiveSelection());
  const [composerMode, setComposerMode] = useState<ComposerMode>('chat');

  const [input, setInput] = useState('');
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [liveFilesOpen, setLiveFilesOpen] = useState(false);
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    applyThemeToDocument(settings.themePreset, settings.customTheme);
  }, [settings.themePreset, settings.customTheme]);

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
        queued.assistantMsgId ? { replaceAssistantMsgId: queued.assistantMsgId } : undefined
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
    const totalChars =
      settings.systemPrompt.length +
      (activeThread?.messages || []).reduce((sum, m) => sum + m.content.length, 0);
    const estTokens = Math.ceil(totalChars / 4);
    return Math.min(100, Math.max(0, Math.round((estTokens / limit) * 100)));
  }, [activeThread, activeModelMeta, settings.systemPrompt]);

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

  useEffect(() => {
    saveThreads(threads);
  }, [threads]);

  useEffect(() => {
    saveActiveSelection(selection);
  }, [selection]);

  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [activeThread?.messages.length, streamingMsgId]);

  const handleSaveConfig = (providerId: string, config: ProviderConfig) => {
    clearRouteCooldown(providerId);
    setCooldownSeconds(0);
    setConfigs((prev) => ({ ...prev, [providerId]: config }));
  };

  const handleSwitchActiveEngine = (providerId: string, modelId: string) => {
    setSelection({ providerId, modelId });
    const key = providerId === 'pollinations' ? 'endpoint:pollinations' : `provider:${providerId}`;
    if (getRouteCooldownRemainingMs(key) === 0) {
      setCooldownSeconds(0);
      setPendingCooldownPrompt(null);
    }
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
    if (!githubConfig.token.trim() || !githubConfig.username.trim() || !githubConfig.repo.trim()) {
      setSettingsOpen(true);
      return;
    }
    setPushingGitHub(true);
    setPushGitHubStatus('Connecting to GitHub REST API…');

    const now = Date.now();
    const msgId = `m_gh_${now}`;
    let targetThreadId = activeThreadId;
    const statusMsg: ChatMessage = {
      id: msgId,
      role: 'assistant',
      content: `Pushing ${liveFilesCount} generated files to \`${githubConfig.username}/${githubConfig.repo}\` (${githubConfig.branch})…`,
      createdAt: now,
      providerName: 'Git & CI/CD Engineer',
      modelId: 'github-rest-v3',
    };

    if (!targetThreadId) {
      targetThreadId = `t_${now}`;
      setThreads((prev) => [
        {
          id: targetThreadId!,
          title: `Push ${githubConfig.repo}`,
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
        config: githubConfig,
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
    options?: { replaceAssistantMsgId?: string }
  ) => {
    const modeToRun = overrideMode ?? composerMode;
    if (modeToRun === 'push-github') {
      await handlePushLiveFilesToGitHub(promptText.trim() || undefined);
      return;
    }

    const trimmedInput = promptText.trim();
    const effectiveUserPrompt =
      modeToRun === 'clone-app' && cloneBlueprint
        ? `${formatBlueprintForAgents(cloneBlueprint, settings.targetStack)}\n\nUser Notes: ${
            trimmedInput || 'Rebuild this application cleanly with dark obsidian UI and responsive navigation.'
          }`
        : trimmedInput;
    const trimmed = effectiveUserPrompt.trim();
    if (!trimmed || isSendingRef.current || streamingMsgId) return;
    if (!options?.replaceAssistantMsgId && cooldownSeconds > 0) return;

    isSendingRef.current = true;
    const now = Date.now();
    const displayUserContent =
      modeToRun === 'clone-app' && cloneBlueprint
        ? `[Clone App: ${cloneBlueprint.fileName} (${cloneBlueprint.detectedStack})]\n${
            trimmedInput || 'Rebuild clean-room app and push to GitHub'
          }`
        : trimmed;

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
                        content: '',
                        reasoning: '',
                        error: undefined,
                        cooldownInfo: undefined,
                        switchBadge: undefined,
                        fallbackNotices: undefined,
                        agentSteps: undefined,
                        githubPush: undefined,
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
      };
      const newThread: ChatThread = {
        id: targetThreadId,
        title:
          modeToRun === 'clone-app'
            ? `Clone: ${(cloneBlueprint?.appName || trimmedInput || 'App').slice(0, 36)}`
            : modeToRun === 'agent-pipeline'
              ? `11-Agent: ${trimmed.slice(0, 36)}`
              : modeToRun === 'fix-code'
                ? `Fix: ${trimmed.slice(0, 40)}`
                : trimmed.slice(0, 48),
        createdAt: now,
        updatedAt: now,
        messages: [userMsg, placeholderAssistant],
      };
      historyForRequest = [userMsg];
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(targetThreadId);
    } else {
      const userMsg: ChatMessage = {
        id: `m_u_${now}`,
        role: 'user',
        content: displayUserContent,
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
      };
      historyForRequest = [
        ...existingThread.messages.filter((m) => !m.error && !m.cooldownInfo),
        userMsg,
      ];
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                updatedAt: now,
                title: t.messages.length === 0 ? displayUserContent.slice(0, 48) : t.title,
                messages: [...t.messages, userMsg, placeholderAssistant],
              }
            : t
        )
      );
    }

    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setStreamingMsgId(assistantMsgId);
    setPendingCooldownPrompt(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (modeToRun === 'agent-pipeline' || modeToRun === 'clone-app' || modeToRun === 'fix-code') {
        const pipeStarted = Date.now();
        const result = await runElevenAgentPipeline({
          userPrompt: trimmed,
          mode: modeToRun,
          targetStack: settings.targetStack,
          existingFiles: liveFiles,
          githubConfig,
          providersById,
          configs,
          settings,
          primaryProviderId: selection.providerId,
          primaryModelId: selection.modelId,
          signal: controller.signal,
          onUpdateConfig: handleUpdateConfig,
          onModelAutoSwitched: handleModelAutoSwitched,
          onEngineStatus: (patch) => {
            createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, patch);
          },
          onStepsUpdate: (steps, summaryMd) => {
            createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
              content: summaryMd,
              agentSteps: steps,
            });
          },
          onFilesProduced: (produced) => {
            setLiveFiles((prev) => {
              const next = { ...prev };
              for (const f of produced) next[f.path] = f;
              return next;
            });
          },
          onCooldownTick: (sec, pName) => {
            setCooldownSeconds(sec);
            setCooldownProviderName(pName);
          },
          onGitHubPushUpdate: (summary) => {
            createOrUpdateThreadMessage(targetThreadId!, assistantMsgId, {
              githubPush: summary,
            });
          },
        });

        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          content: result.summary,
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
        });
      } else {
        const result = await executeWithAutoFailover({
          providersById,
          configs,
          settings,
          primaryProviderId: selection.providerId,
          primaryModelId: selection.modelId,
          messages: historyForRequest,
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
          switchBadge: undefined,
          fallbackNotices: undefined,
          cooldownInfo: {
            seconds: err.cooldownSeconds,
            providerName: err.providerName,
            pendingPrompt: trimmed,
          },
        });
      } else {
        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          error: sanitizeUserFacingError((err as Error).message),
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

  const handleToggleSpeak = (msg: ChatMessage) => {
    if (speakingMsgId === msg.id) {
      stopSpeakingAloud();
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msg.id);
    void speakMessageAloud(msg.content, () => {
      setSpeakingMsgId((cur) => (cur === msg.id ? null : cur));
    });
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

  const handleToggleMic = () => {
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

  const cycleThinkingLevel = () => {
    const order: ThinkingLevel[] = ['high', 'normal', 'off'];
    const next = order[(order.indexOf(settings.thinkingLevel) + 1) % order.length];
    setSettings((prev) => ({ ...prev, thinkingLevel: next }));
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

  return (
    <div className="cx-app">
      {/* Antigravity Compact Top Workspace Bar */}
      <header className="cx-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            className="cx-icon-btn"
            onClick={() => setHistoryOpen(true)}
            aria-label="Open chat history"
          >
            <Menu size={17} />
          </button>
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
          onClick={() => setModelPickerOpen(true)}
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

          {/* 11-Agent Mode Toggle */}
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

          {/* Connect Provider (344) */}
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

          <button
            type="button"
            className="cx-icon-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      {/* Main Chat & IDE Canvas */}
      <main className="cx-chat-scroll" ref={scrollRef}>
        {!activeThread || activeThread.messages.length === 0 ? (
          <div className="cx-empty-hero">
            <div className="cx-brand-mark">
              <svg width="30" height="30" viewBox="0 0 32 32" fill="none">
                <defs>
                  <linearGradient
                    id="cxLogoGrad"
                    x1="4"
                    y1="4"
                    x2="28"
                    y2="28"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor="#38BDF8" />
                    <stop offset="1" stopColor="#10B981" />
                  </linearGradient>
                </defs>
                <path
                  d="M7 7L14.5 16L7 25M25 7L17.5 16L25 25"
                  stroke="url(#cxLogoGrad)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="16" cy="16" r="2.2" fill="#E0F2FE" />
              </svg>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <h1 className="cx-hero-title">Clone X Pro IDE</h1>
              {activeIsFree && (
                <span className="cx-free-glow">
                  <Zap size={11} /> FREE • No Key Needed Active ({selection.modelId})
                </span>
              )}
            </div>

            <p className="cx-hero-sub">
              Antigravity-inspired mobile IDE with an <strong>11-Agent Autonomous Pipeline</strong>,{' '}
              <strong>{allProviders.length}</strong> AI providers, smart key rotation, Live Files,
              and direct GitHub APK pushes.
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
            />
          ))
        )}
      </main>

      {/* Bottom Pro IDE Composer */}
      <footer className="cx-composer-shell">
        <div className="cx-composer-inner">
          {/* Pro Status Pills + Mode Chips (Turbo, Thinking, Context%, Stack, Modes) */}
          <div className="cx-mode-row">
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
              className={`cx-chip ${settings.thinkingLevel !== 'off' ? 'active' : ''}`}
              onClick={cycleThinkingLevel}
            >
              Thinking · {settings.thinkingLevel === 'high' ? 'High' : settings.thinkingLevel === 'normal' ? 'Normal' : 'Off'}
            </button>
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
              onClick={() => setComposerMode('clone-app')}
            >
              <CopyPlus size={11} /> Clone App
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

          <div className="cx-composer-box">
            <textarea
              ref={textareaRef}
              className="cx-composer-textarea"
              rows={1}
              placeholder={
                composerMode === 'agent-pipeline'
                  ? `Describe a ${settings.targetStack} app for autonomous 11-Agent Build...`
                  : composerMode === 'fix-code'
                    ? 'Describe the bug to patch in Live Files...'
                    : `Message ${selection.modelId}...`
              }
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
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
              onClick={handleToggleMic}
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
                disabled={!input.trim() && !(composerMode === 'clone-app' && cloneBlueprint)}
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
        threads={threads}
        activeThreadId={activeThreadId}
        connectedCount={connectedCount}
        totalProviders={allProviders.length}
        themePreset={settings.themePreset || 'obsidian-pro'}
        liveFilesCount={liveFilesCount}
        onClose={() => setHistoryOpen(false)}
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
        onStartAgentBuild={() => setComposerMode('agent-pipeline')}
        onStartCloneApp={() => setComposerMode('clone-app')}
        onOpenAccounts={() => setAccountsOpen(true)}
      />

      <AccountsModal
        open={accountsOpen}
        providersById={providersById}
        configs={configs}
        activeProviderId={selection.providerId}
        activeModelId={selection.modelId}
        autoFallbackProviders={settings.autoFallbackProviders}
        githubConfig={githubConfig}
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
        onClose={() => setModelPickerOpen(false)}
        onSelect={handleSwitchActiveEngine}
        onOpenConnect={() => setProvidersOpen(true)}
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
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        githubConfig={githubConfig}
        onClose={() => setSettingsOpen(false)}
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
        onClose={() => setThemeModalOpen(false)}
        onSelectTheme={(themeId) =>
          setSettings((prev) => ({ ...prev, themePreset: themeId }))
        }
        onUpdateCustomTheme={(custom) =>
          setSettings((prev) => ({
            ...prev,
            themePreset: 'custom',
            customTheme: custom,
          }))
        }
      />
    </div>
  );
}

export default App;
