import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Menu,
  MessageSquarePlus,
  Plug,
  Send,
  Settings,
  Square,
  Zap,
} from 'lucide-react';
import { ChatMessageView } from './components/ChatMessageView';
import { HistoryDrawer } from './components/HistoryDrawer';
import { ModelPickerModal } from './components/ModelPickerModal';
import { ProviderDrawer } from './components/ProviderDrawer';
import { SettingsModal } from './components/SettingsModal';
import { sendChatWithRotation } from './lib/aiClient';
import {
  BOOTSTRAP_PROVIDERS,
  customDefinitionToProvider,
  isProviderConnected,
  loadInitialCatalog,
  syncLiveModelsDevCatalog,
} from './lib/catalog';
import {
  loadActiveSelection,
  loadCustomProviders,
  loadProviderConfigs,
  loadSettings,
  loadThreads,
  saveActiveSelection,
  saveCustomProviders,
  saveProviderConfigs,
  saveSettings,
  saveThreads,
} from './lib/storage';
import type {
  AppSettings,
  CatalogProvider,
  ChatMessage,
  ChatThread,
  CustomProviderDefinition,
  ProviderConfig,
} from './types/ai';

const STARTER_PROMPTS = [
  {
    title: 'Debug Kotlin / Capacitor',
    desc: 'Inspect an Android WebView bridge issue and propose a coroutine-safe fix.',
    prompt:
      'Write a clean Capacitor Android Java plugin pattern using ExecutorService to stream SSE chunks safely to the WebView without blocking the main UI thread.',
  },
  {
    title: 'Multi-Key Rate Limit Pattern',
    desc: 'Design an exponential backoff and 429 key-rotation handler in TypeScript.',
    prompt:
      'Write a concise TypeScript function that rotates through an array of API keys whenever a provider returns HTTP 429 with Retry-After.',
  },
  {
    title: 'Compare Free Coding Models',
    desc: 'Which free-tier models work best for coding and architecture right now?',
    prompt:
      'Compare OpenRouter free-tier coding models, Gemini Flash free tier, Groq Llama 3.3 70B, and local Ollama Qwen 2.5 Coder for mobile dev workflows.',
  },
  {
    title: 'Refactor React Hooks',
    desc: 'Clean up streaming state updates and abort controllers without race conditions.',
    prompt:
      'Show best practices for handling AbortController cleanup and streaming token batching in React 19 without stale closures.',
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
  const [threads, setThreads] = useState<ChatThread[]>(() => loadThreads());
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const existing = loadThreads();
    return existing[0]?.id || null;
  });
  const [selection, setSelection] = useState(() => loadActiveSelection());

  const [input, setInput] = useState('');
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    loadInitialCatalog()
      .then((res) => {
        setBaseProviders(res.providers);
        setCatalogSource(res.source);
      })
      .catch(() => {
        // Catalog load error surfaced cleanly if empty
      });
  }, []);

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
  const activeReady =
    (activeProvider ? isProviderConnected(activeProvider, activeConfig) : false) ||
    settings.useFreeBuiltInMode;

  const connectedCount = useMemo(
    () => allProviders.filter((p) => isProviderConnected(p, configs[p.id])).length,
    [allProviders, configs]
  );

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || null,
    [threads, activeThreadId]
  );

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
    setConfigs((prev) => ({ ...prev, [providerId]: config }));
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

  const handleAddCustomProvider = (def: CustomProviderDefinition, initialKey?: string) => {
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

  const runPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || streamingMsgId) return;

    let targetThreadId = activeThreadId;
    const now = Date.now();
    const userMsg: ChatMessage = {
      id: `m_u_${now}`,
      role: 'user',
      content: trimmed,
      createdAt: now,
    };
    const assistantMsgId = `m_a_${now + 1}`;
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      reasoning: '',
      createdAt: now + 1,
      providerId: selection.providerId,
      providerName: activeProvider?.name || selection.providerId,
      modelId: selection.modelId,
    };

    let historyForRequest: ChatMessage[] = [];

    if (!targetThreadId) {
      targetThreadId = `t_${now}`;
      const newThread: ChatThread = {
        id: targetThreadId,
        title: trimmed.slice(0, 48),
        createdAt: now,
        updatedAt: now,
        messages: [userMsg, placeholderAssistant],
      };
      historyForRequest = [userMsg];
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(targetThreadId);
    } else {
      const existing = threads.find((t) => t.id === targetThreadId);
      historyForRequest = [...(existing?.messages || []), userMsg];
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                updatedAt: now,
                title: t.messages.length === 0 ? trimmed.slice(0, 48) : t.title,
                messages: [...t.messages, userMsg, placeholderAssistant],
              }
            : t
        )
      );
    }

    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setStreamingMsgId(assistantMsgId);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await sendChatWithRotation({
        providersById,
        configs,
        settings,
        primaryProviderId: selection.providerId,
        primaryModelId: selection.modelId,
        messages: historyForRequest,
        signal: controller.signal,
        onUpdateConfig: handleUpdateConfig,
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
        content: result.content || '_(Empty response returned)_',
        reasoning: result.reasoning,
        providerId: result.providerId,
        providerName: result.providerName,
        modelId: result.modelId,
        keyLabel: result.keyLabel,
        latencyMs: result.latencyMs,
        fallbackNotices: result.fallbackNotices,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          fallbackNotices: ['Generation stopped by user'],
        });
      } else {
        createOrUpdateThreadMessage(targetThreadId, assistantMsgId, {
          error: (err as Error).message || 'Unknown error',
        });
      }
    } finally {
      abortRef.current = null;
      setStreamingMsgId(null);
    }
  };

  const handleNewChat = () => {
    if (abortRef.current) abortRef.current.abort();
    setActiveThreadId(null);
    setStreamingMsgId(null);
  };

  const handleRetryLast = () => {
    if (!activeThread || streamingMsgId) return;
    const lastUser = [...activeThread.messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? { ...t, messages: t.messages.slice(0, -2) }
          : t
      )
    );
    void runPrompt(lastUser.content);
  };

  return (
    <div className="cx-app">
      {/* Top Bar */}
      <header className="cx-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="cx-icon-btn"
            onClick={() => setHistoryOpen(true)}
            aria-label="Open chat history"
          >
            <Menu size={18} />
          </button>
          <button
            type="button"
            className="cx-icon-btn"
            onClick={handleNewChat}
            aria-label="New chat"
            title="New Chat"
          >
            <MessageSquarePlus size={17} />
          </button>
        </div>

        {/* Top Model Switcher Pill */}
        <button
          type="button"
          className="cx-model-pill"
          onClick={() => setModelPickerOpen(true)}
          title="Switch model or filter Free / Ready-to-Use"
        >
          <span className={`cx-status-dot ${activeReady ? 'ready' : 'missing'}`} />
          <div className="cx-model-pill-text">
            <span className="cx-model-pill-provider">
              {activeProvider?.name || selection.providerId}
              {settings.useFreeBuiltInMode &&
              !(activeProvider ? isProviderConnected(activeProvider, activeConfig) : false)
                ? ' · Free Endpoint'
                : ''}
            </span>
            <span className="cx-model-pill-name">{selection.modelId}</span>
          </div>
          <ChevronDown size={15} color="#9ca3af" style={{ flexShrink: 0 }} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="cx-icon-btn"
            onClick={() => setProvidersOpen(true)}
            aria-label="Connect a provider"
            title="Connect a provider (340+)"
            style={{
              width: 'auto',
              padding: '0 10px',
              gap: 5,
              borderColor: connectedCount > 0 ? 'rgba(16, 185, 129, 0.35)' : undefined,
            }}
          >
            <Plug size={15} color={connectedCount > 0 ? '#34d399' : '#9ca3af'} />
            <span style={{ fontSize: 12, fontWeight: 600, color: '#e5e7eb' }}>
              {connectedCount}
            </span>
          </button>
          <button
            type="button"
            className="cx-icon-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      {/* Main Chat Feed */}
      <main className="cx-chat-scroll" ref={scrollRef}>
        {!activeThread || activeThread.messages.length === 0 ? (
          <div className="cx-empty-hero">
            <div className="cx-brand-mark">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <defs>
                  <linearGradient id="cxLogoGrad" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#38BDF8" />
                    <stop offset="1" stopColor="#818CF8" />
                  </linearGradient>
                </defs>
                <path
                  d="M7 7L14.5 16L7 25M25 7L17.5 16L25 25"
                  stroke="url(#cxLogoGrad)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="16" cy="16" r="2.2" fill="#E0E7FF" />
              </svg>
            </div>

            <h1 className="cx-hero-title">Clone X Pro</h1>
            <p className="cx-hero-sub">
              Multi-AI aggregator & mobile coding studio. Connect any of{' '}
              <strong>{allProviders.length}</strong> providers with automatic 429 key rotation,
              free-tier filtering, and streaming markdown.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
              <button
                type="button"
                className="cx-primary-btn"
                onClick={() => setProvidersOpen(true)}
              >
                <Plug size={15} /> Connect a Provider ({allProviders.length})
              </button>
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={() => setModelPickerOpen(true)}
              >
                <Zap size={15} color="#34d399" /> Free / Ready-to-Use
              </button>
            </div>

            <div className="cx-quick-grid">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  className="cx-quick-card"
                  onClick={() => void runPrompt(item.prompt)}
                >
                  <div className="cx-quick-card-title">{item.title}</div>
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
              onRetry={msg.error ? handleRetryLast : undefined}
            />
          ))
        )}
      </main>

      {/* Bottom Prompt Bar */}
      <footer className="cx-composer-shell">
        <div className="cx-composer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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
              {settings.useFreeBuiltInMode ? 'Free Endpoints: ON' : 'Free Endpoints: OFF'}
            </button>
            <button
              type="button"
              className="cx-chip"
              onClick={() => setSettingsOpen(true)}
            >
              System Prompt
            </button>
            {!activeReady && (
              <button
                type="button"
                className="cx-chip"
                style={{ borderColor: 'rgba(245, 158, 11, 0.45)', color: '#fbbf24' }}
                onClick={() => setProvidersOpen(true)}
              >
                Add key for {activeProvider?.name || selection.providerId} →
              </button>
            )}
          </div>

          <div className="cx-composer-box">
            <textarea
              ref={textareaRef}
              className="cx-composer-textarea"
              rows={1}
              placeholder={`Message ${selection.modelId}...`}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 150)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void runPrompt(input);
                }
              }}
            />

            {streamingMsgId ? (
              <button
                type="button"
                className="cx-send-btn stop"
                onClick={() => abortRef.current?.abort()}
                aria-label="Stop generating"
              >
                <Square size={15} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className="cx-send-btn"
                disabled={!input.trim()}
                onClick={() => void runPrompt(input)}
                aria-label="Send message"
              >
                <Send size={16} />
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
        onClose={() => setHistoryOpen(false)}
        onNewChat={handleNewChat}
        onSelectThread={(id) => setActiveThreadId(id)}
        onDeleteThread={(id) => {
          setThreads((prev) => prev.filter((t) => t.id !== id));
          if (activeThreadId === id) setActiveThreadId(null);
        }}
        onOpenConnect={() => setProvidersOpen(true)}
      />

      <ProviderDrawer
        open={providersOpen}
        providers={allProviders}
        configs={configs}
        activeProviderId={selection.providerId}
        activeModelId={selection.modelId}
        useFreeBuiltInMode={settings.useFreeBuiltInMode}
        catalogSource={catalogSource}
        onClose={() => setProvidersOpen(false)}
        onSelectModel={(providerId, modelId) => setSelection({ providerId, modelId })}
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
        onSelect={(providerId, modelId) => setSelection({ providerId, modelId })}
        onOpenConnect={() => setProvidersOpen(true)}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={setSettings}
        onClearAllThreads={() => {
          setThreads([]);
          setActiveThreadId(null);
        }}
      />
    </div>
  );
}
export default App;
