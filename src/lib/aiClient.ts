import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { resolveProviderBaseUrl } from './catalog';
import {
  RateLimitCooldownError,
  isRateLimitLikeMessage,
  resolveFreeCooldownMs,
  sanitizeUserFacingError,
} from './cooldown';
import {
  applyKeyRateLimit,
  applyKeySuccess,
  parseRetryAfterMs,
  selectNextApiKey,
} from './keyRotation';
import { splitThinkingBlocks } from './markdown';
import {
  discoverLivePollinationsModels,
  isInvalidModelError,
  markPollinationsModelInvalid,
  pickHealthyPollinationsModel,
} from './pollinationsDiscovery';
import type {
  AppSettings,
  CatalogModel,
  CatalogProvider,
  ChatMessage,
  ProviderConfig,
  TokenUsageStats,
} from '../types/ai';

interface NativeStreamEvent {
  requestId: string;
  chunk?: string;
  status?: number;
  headers?: Record<string, string>;
  error?: string;
}

interface NativeAiHttpPlugin {
  startStream(options: {
    requestId: string;
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string;
  }): Promise<{ status: number; headers?: Record<string, string> }>;
  abortStream(options: { requestId: string }): Promise<void>;
  addListener(
    eventName: 'streamChunk' | 'streamDone' | 'streamError',
    listenerFunc: (event: NativeStreamEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeAiHttp = registerPlugin<NativeAiHttpPlugin>('NativeAiHttp');

export interface RequestSpec {
  url: string;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  body: string;
  protocol: CatalogProvider['protocol'];
}

export class HttpStatusError extends Error {
  status: number;
  retryAfter: string | null;
  responseBody: string;

  constructor(status: number, message: string, retryAfter: string | null, responseBody = '') {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
    this.responseBody = responseBody;
  }
}

export function buildRequestSpec(params: {
  provider: CatalogProvider;
  config?: ProviderConfig;
  modelId: string;
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  authToken?: string;
  stream: boolean;
}): RequestSpec {
  const {
    provider,
    config,
    modelId,
    messages,
    systemPrompt,
    temperature,
    maxTokens,
    authToken,
    stream,
  } = params;

  const baseUrl = resolveProviderBaseUrl(provider, config);
  if (!baseUrl) {
    throw new Error(`No API base URL configured for ${provider.name}.`);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(config?.customHeaders || {}),
  };

  if (provider.protocol === 'anthropic') {
    const url = baseUrl.endsWith('/messages') ? baseUrl : `${baseUrl}/messages`;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    if (authToken) {
      if (config?.authMode === 'sign_in' || authToken.startsWith('Bearer ')) {
        headers.Authorization = authToken.startsWith('Bearer ')
          ? authToken
          : `Bearer ${authToken}`;
      } else {
        headers['x-api-key'] = authToken;
      }
    }
    const cleanMessages = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));
    return {
      url,
      method: 'POST',
      headers,
      protocol: 'anthropic',
      body: JSON.stringify({
        model: modelId,
        max_tokens: maxTokens,
        temperature,
        stream,
        ...(systemPrompt.trim() ? { system: systemPrompt.trim() } : {}),
        messages: cleanMessages,
      }),
    };
  }

  if (provider.protocol === 'gemini') {
    const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    let url = `${baseUrl}/models/${encodeURIComponent(modelId)}:${action}`;
    if (authToken) {
      if (config?.authMode === 'sign_in') {
        headers.Authorization = `Bearer ${authToken}`;
      } else {
        url += (url.includes('?') ? '&' : '?') + `key=${encodeURIComponent(authToken)}`;
      }
    }
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
    return {
      url,
      method: 'POST',
      headers,
      protocol: 'gemini',
      body: JSON.stringify({
        ...(systemPrompt.trim()
          ? { systemInstruction: { parts: [{ text: systemPrompt.trim() }] } }
          : {}),
        contents,
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
        },
      }),
    };
  }

  if (provider.protocol === 'search') {
    const latestUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const url = baseUrl.endsWith('/search') ? baseUrl : `${baseUrl}/search`;
    if (provider.id === 'tavily') {
      return {
        url,
        method: 'POST',
        headers,
        protocol: 'search',
        body: JSON.stringify({
          api_key: authToken || '',
          query: latestUser,
          search_depth: modelId.includes('advanced') ? 'advanced' : 'basic',
          include_answer: true,
          max_results: 6,
        }),
      };
    }
    if (provider.id === 'exa') {
      if (authToken) headers['x-api-key'] = authToken;
      return {
        url,
        method: 'POST',
        headers,
        protocol: 'search',
        body: JSON.stringify({
          query: latestUser,
          numResults: 6,
          contents: { text: { maxCharacters: 900 } },
        }),
      };
    }
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return {
      url,
      method: 'POST',
      headers,
      protocol: 'search',
      body: JSON.stringify({ query: latestUser, limit: 6 }),
    };
  }

  // Standard OpenAI-compatible protocol (OpenRouter, Groq, DeepSeek, Cerebras, OpenAI, Ollama, Pollinations, etc.)
  const isExact = Boolean(
    provider.exactChatEndpoint ||
      baseUrl.endsWith('/chat/completions') ||
      baseUrl === 'https://text.pollinations.ai/openai'
  );
  const url = isExact ? baseUrl : `${baseUrl}/chat/completions`;
  if (authToken) {
    headers.Authorization = authToken.startsWith('Bearer ') ? authToken : `Bearer ${authToken}`;
  }
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/akashtyagi534-tech/clone-x-pro';
    headers['X-Title'] = 'Clone X Pro';
  }

  const chatMessages: Array<{ role: string; content: string }> = [];
  if (systemPrompt.trim()) {
    chatMessages.push({ role: 'system', content: systemPrompt.trim() });
  }
  for (const m of messages) {
    if (m.role !== 'system') {
      chatMessages.push({ role: m.role, content: m.content });
    }
  }

  const isPollinations =
    provider.id === 'pollinations' || url.includes('text.pollinations.ai');
  const payload: Record<string, unknown> = {
    model: modelId,
    messages: chatMessages,
    temperature,
    stream: isPollinations ? false : stream,
  };
  if (!isPollinations) {
    payload.max_tokens = maxTokens;
  }

  return {
    url,
    method: 'POST',
    headers,
    protocol: 'openai',
    body: JSON.stringify(payload),
  };
}

export interface ParsedDelta {
  text: string;
  reasoning: string;
  done?: boolean;
  usage?: { inputTokens: number; outputTokens: number };
}

export function parseSsePayloadLine(
  line: string,
  protocol: CatalogProvider['protocol']
): ParsedDelta | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith(':')) return null;

  let jsonStr = trimmed;
  if (trimmed.startsWith('data:')) {
    jsonStr = trimmed.slice(5).trim();
  } else if (trimmed.startsWith('event:')) {
    return null;
  }

  if (jsonStr === '[DONE]') {
    return { text: '', reasoning: '', done: true };
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (protocol === 'anthropic') {
    const type = data.type as string | undefined;
    if (type === 'content_block_delta') {
      const delta = data.delta as Record<string, unknown> | undefined;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
        return { text: delta.text, reasoning: '' };
      }
      if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        return { text: '', reasoning: delta.thinking };
      }
    }
    if (type === 'message_stop') return { text: '', reasoning: '', done: true };
    if (type === 'message_delta' || type === 'message_start') {
      const msgUsage = ((data.message as Record<string, unknown> | undefined)?.usage ||
        data.usage) as { input_tokens?: number; output_tokens?: number } | undefined;
      if (msgUsage && (msgUsage.input_tokens || msgUsage.output_tokens)) {
        return {
          text: '',
          reasoning: '',
          usage: {
            inputTokens: msgUsage.input_tokens || 0,
            outputTokens: msgUsage.output_tokens || 0,
          },
        };
      }
    }
    return null;
  }

  if (protocol === 'gemini') {
    const candidates = data.candidates as Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }> | undefined;
    const parts = candidates?.[0]?.content?.parts || [];
    let text = '';
    let reasoning = '';
    for (const part of parts) {
      if (typeof part.text !== 'string') continue;
      if (part.thought) reasoning += part.text;
      else text += part.text;
    }
    const um = data.usageMetadata as
      | { promptTokenCount?: number; candidatesTokenCount?: number }
      | undefined;
    const usage = um
      ? {
          inputTokens: um.promptTokenCount || 0,
          outputTokens: um.candidatesTokenCount || 0,
        }
      : undefined;
    if (!text && !reasoning && !usage) return null;
    return usage ? { text, reasoning, usage } : { text, reasoning };
  }

  // OpenAI-compatible SSE delta
  const choices = data.choices as Array<{
    delta?: { content?: string; reasoning_content?: string; reasoning?: string };
    message?: { content?: string; reasoning_content?: string; reasoning?: string };
  }> | undefined;
  const oaiUsage = data.usage as
    | { prompt_tokens?: number; completion_tokens?: number }
    | undefined;
  const first = choices?.[0];
  const delta = first?.delta || first?.message;
  if (!delta && !oaiUsage) return null;

  const result: ParsedDelta = {
    text: typeof delta?.content === 'string' ? delta.content : '',
    reasoning:
      typeof delta?.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta?.reasoning === 'string'
          ? delta.reasoning
          : '',
  };
  if (oaiUsage && (oaiUsage.prompt_tokens || oaiUsage.completion_tokens)) {
    result.usage = {
      inputTokens: oaiUsage.prompt_tokens || 0,
      outputTokens: oaiUsage.completion_tokens || 0,
    };
  }
  return result;
}

export function formatNonStreamJsonResponse(
  rawBody: string,
  protocol: CatalogProvider['protocol']
): { content: string; reasoning: string } {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return { content: rawBody, reasoning: '' };
  }

  if (protocol === 'anthropic') {
    const blocks = (data.content as Array<{ type?: string; text?: string; thinking?: string }>) || [];
    let content = '';
    let reasoning = '';
    for (const b of blocks) {
      if (b.type === 'thinking' && b.thinking) reasoning += b.thinking;
      if (b.type === 'text' && b.text) content += b.text;
    }
    return { content, reasoning };
  }

  if (protocol === 'gemini') {
    const candidates = data.candidates as Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }> | undefined;
    const parts = candidates?.[0]?.content?.parts || [];
    let content = '';
    let reasoning = '';
    for (const p of parts) {
      if (!p.text) continue;
      if (p.thought) reasoning += p.text;
      else content += p.text;
    }
    return { content, reasoning };
  }

  if (protocol === 'search') {
    const answer = typeof data.answer === 'string' ? `${data.answer}\n\n` : '';
    const results = (data.results || data.data || []) as Array<{
      title?: string;
      url?: string;
      content?: string;
      text?: string;
      description?: string;
    }>;
    const formatted = results
      .map((r, i) => {
        const title = r.title || r.url || `Result ${i + 1}`;
        const snippet = r.content || r.text || r.description || '';
        return `### ${i + 1}. [${title}](${r.url || '#'})\n${snippet.slice(0, 420)}`;
      })
      .join('\n\n');
    return { content: `${answer}${formatted || rawBody}`.trim(), reasoning: '' };
  }

  const choices = data.choices as Array<{
    message?: { content?: string; reasoning_content?: string };
  }> | undefined;
  const msg = choices?.[0]?.message;
  const content = msg?.content || '';
  const reasoning = msg?.reasoning_content || '';
  return { content, reasoning };
}

function shouldRotateOrFallbackStatus(status: number): boolean {
  return status === 429 || status === 402 || status === 503 || status === 529;
}

function extractReadableError(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      error?: { message?: string } | string;
      message?: string;
      detail?: string;
    };
    const msg =
      (typeof parsed.error === 'object' ? parsed.error?.message : parsed.error) ||
      parsed.message ||
      parsed.detail;
    if (msg) return `HTTP ${status}: ${msg}`;
  } catch {
    // Plain text error body
  }
  return `HTTP ${status}: ${body.slice(0, 200) || 'Request failed'}`;
}

async function executeStreamingTransport(
  spec: RequestSpec,
  signal: AbortSignal,
  onDelta: (delta: ParsedDelta) => void
): Promise<void> {
  // 1. Native Android streaming plugin when inside APK (zero WebView CORS limits + live SSE)
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeAiHttp')) {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let buffer = '';
    let settled = false;

    await new Promise<void>((resolve, reject) => {
      const cleanups: Array<() => void> = [];
      const cleanup = () => {
        for (const fn of cleanups) fn();
      };

      const onAbort = () => {
        NativeAiHttp.abortStream({ requestId }).catch(() => {});
        if (!settled) {
          settled = true;
          cleanup();
          reject(new DOMException('Aborted', 'AbortError'));
        }
      };
      signal.addEventListener('abort', onAbort, { once: true });
      cleanups.push(() => signal.removeEventListener('abort', onAbort));

      Promise.all([
        NativeAiHttp.addListener('streamChunk', (ev) => {
          if (ev.requestId !== requestId || !ev.chunk) return;
          buffer += ev.chunk;
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const parsed = parseSsePayloadLine(line, spec.protocol);
            if (parsed) onDelta(parsed);
          }
        }),
        NativeAiHttp.addListener('streamDone', (ev) => {
          if (ev.requestId !== requestId || settled) return;
          settled = true;
          if (buffer.trim()) {
            const parsed = parseSsePayloadLine(buffer, spec.protocol);
            if (parsed) {
              onDelta(parsed);
            } else if (!buffer.trim().startsWith('data:')) {
              const single = formatNonStreamJsonResponse(buffer, spec.protocol);
              onDelta({ text: single.content, reasoning: single.reasoning, done: true });
            }
          }
          cleanup();
          resolve();
        }),
        NativeAiHttp.addListener('streamError', (ev) => {
          if (ev.requestId !== requestId || settled) return;
          settled = true;
          cleanup();
          const status = ev.status || 500;
          const retryAfter = ev.headers?.['retry-after'] || ev.headers?.['Retry-After'] || null;
          reject(
            new HttpStatusError(
              status,
              extractReadableError(status, ev.error || ''),
              retryAfter,
              ev.error || ''
            )
          );
        }),
      ]).then((handles) => {
        for (const h of handles) cleanups.push(() => h.remove().catch(() => {}));
        return NativeAiHttp.startStream({
          requestId,
          url: spec.url,
          method: spec.method,
          headers: spec.headers,
          body: spec.body,
        });
      }).catch((err) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      });
    });
    return;
  }

  // 2. Standard browser fetch + ReadableStream SSE
  try {
    const response = await fetch(spec.url, {
      method: spec.method,
      headers: spec.headers,
      body: spec.method === 'POST' ? spec.body : undefined,
      signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new HttpStatusError(
        response.status,
        extractReadableError(response.status, errorText),
        response.headers.get('retry-after'),
        errorText
      );
    }

    const contentType = response.headers.get('content-type') || '';
    if (!response.body || (!contentType.includes('text/event-stream') && spec.protocol === 'search')) {
      const raw = await response.text();
      const parsed = formatNonStreamJsonResponse(raw, spec.protocol);
      onDelta({ text: parsed.content, reasoning: parsed.reasoning, done: true });
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let gotSseData = false;
    let rawFallback = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      rawFallback += chunk;
      buffer += chunk;

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim().startsWith('data:')) gotSseData = true;
        const parsed = parseSsePayloadLine(line, spec.protocol);
        if (parsed) onDelta(parsed);
      }
    }

    if (buffer.trim()) {
      const parsed = parseSsePayloadLine(buffer, spec.protocol);
      if (parsed) {
        gotSseData = true;
        onDelta(parsed);
      }
    }

    if (!gotSseData && rawFallback.trim()) {
      const single = formatNonStreamJsonResponse(rawFallback, spec.protocol);
      if (single.content || single.reasoning) {
        onDelta({ text: single.content, reasoning: single.reasoning, done: true });
      }
    }
  } catch (err) {
    // 3. Native CapacitorHttp fallback if native fetch hit CORS without NativeAiHttp
    if (
      Capacitor.isNativePlatform() &&
      !(err instanceof HttpStatusError) &&
      (err as Error).name !== 'AbortError'
    ) {
      const nonStreamBody = JSON.parse(spec.body) as Record<string, unknown>;
      if ('stream' in nonStreamBody) nonStreamBody.stream = false;
      const urlWithoutSse = spec.url.replace(':streamGenerateContent?alt=sse', ':generateContent');
      const res = await CapacitorHttp.request({
        url: urlWithoutSse,
        method: spec.method,
        headers: spec.headers,
        data: nonStreamBody,
      });
      if (res.status >= 400) {
        const bodyStr = typeof res.data === 'string' ? res.data : JSON.stringify(res.data || {});
        throw new HttpStatusError(
          res.status,
          extractReadableError(res.status, bodyStr),
          res.headers?.['retry-after'] || res.headers?.['Retry-After'] || null,
          bodyStr
        );
      }
      const raw = typeof res.data === 'string' ? res.data : JSON.stringify(res.data || {});
      const parsed = formatNonStreamJsonResponse(raw, spec.protocol);
      onDelta({ text: parsed.content, reasoning: parsed.reasoning, done: true });
      return;
    }
    throw err;
  }
}

export interface SendChatParams {
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  messages: ChatMessage[];
  systemPromptOverride?: string;
  signal: AbortSignal;
  onModelAutoSwitched?: (providerId: string, modelId: string) => void;
  onUpdateConfig: (providerId: string, updater: (prev: ProviderConfig) => ProviderConfig) => void;
  onProgress: (patch: {
    content: string;
    reasoning: string;
    providerId: string;
    providerName: string;
    modelId: string;
    isFree?: boolean;
    keyLabel?: string;
    fallbackNotices: string[];
  }) => void;
}

let requestQueueTail: Promise<void> = Promise.resolve();

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = requestQueueTail.then(fn, fn);
  requestQueueTail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function sendChatWithRotation(params: SendChatParams): Promise<{
  content: string;
  reasoning: string;
  providerId: string;
  providerName: string;
  modelId: string;
  isFree: boolean;
  keyLabel?: string;
  latencyMs: number;
  usage: TokenUsageStats;
  fallbackNotices: string[];
}> {
  return runSerialized(() => sendChatWithRotationInternal(params));
}

async function sendChatWithRotationInternal(params: SendChatParams): Promise<{
  content: string;
  reasoning: string;
  providerId: string;
  providerName: string;
  modelId: string;
  isFree: boolean;
  keyLabel?: string;
  latencyMs: number;
  usage: TokenUsageStats;
  fallbackNotices: string[];
}> {
  const {
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    messages,
    systemPromptOverride,
    signal,
    onModelAutoSwitched,
    onUpdateConfig,
    onProgress,
  } = params;

  const startedAt = Date.now();
  const notices: string[] = [];

  // Build ordered candidate targets: primary provider first, then free presets or fallback providers.
  interface CandidateTarget {
    provider: CatalogProvider;
    config?: ProviderConfig;
    modelId: string;
    directKey?: string;
  }

  const candidates: CandidateTarget[] = [];

  const primaryProvider = providersById[primaryProviderId];
  if (primaryProvider) {
    candidates.push({
      provider: primaryProvider,
      config: configs[primaryProvider.id],
      modelId: primaryModelId,
    });
  }

  if (settings.useFreeBuiltInMode) {
    for (const preset of settings.freeEndpointPresets) {
      if (!preset.enabled || !preset.baseUrl.trim()) continue;
      candidates.push({
        provider: {
          id: `free-preset:${preset.id}`,
          name: preset.name,
          api: preset.baseUrl.trim(),
          exactChatEndpoint: preset.baseUrl.includes('text.pollinations.ai/openai'),
          protocol: 'openai',
          authBadges: ['server login'],
          authModes: ['keyless', 'server_login'],
          env: [],
          doc: '',
          freeTier: true,
          models: [{ id: preset.modelId, name: preset.modelId, free: true }],
        },
        config: {
          providerId: `free-preset:${preset.id}`,
          customBaseUrl: preset.baseUrl.trim(),
          authMode: preset.apiKey ? 'key' : 'keyless',
          keys: [],
          rotationMode: 'failover',
          roundRobinIndex: 0,
          allowKeyless: !preset.apiKey,
        },
        modelId: preset.modelId,
        directKey: preset.apiKey?.trim(),
      });
    }
  }

  if (settings.autoFallbackProviders) {
    for (const cfg of Object.values(configs)) {
      if (cfg.providerId === primaryProviderId) continue;
      const p = providersById[cfg.providerId];
      if (!p) continue;
      const hasValidAuth =
        cfg.allowKeyless ||
        cfg.authMode === 'keyless' ||
        Boolean(cfg.oauthToken?.trim()) ||
        cfg.keys.some((k) => k.enabled && k.key.trim());
      if (!hasValidAuth) continue;
      const fallbackModel =
        cfg.selectedModelId ||
        p.models.find((m) => m.free)?.id ||
        p.models[0]?.id;
      if (!fallbackModel) continue;
      candidates.push({ provider: p, config: cfg, modelId: fallbackModel });
    }
  }

  const chatHistory = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  let lastError: Error | null = null;
  let lastRateLimitError: RateLimitCooldownError | null = null;
  const seenRoutes = new Set<string>();

  for (const target of candidates) {
    const { provider, config, modelId } = target;
    const routeKey = `${provider.api}::${modelId}`;
    if (seenRoutes.has(routeKey)) continue;
    seenRoutes.add(routeKey);

    const isFree =
      Boolean(provider.freeTier) ||
      Boolean(provider.models.find((m) => m.id === modelId)?.free) ||
      config?.authMode === 'keyless';
    const isKeyless =
      Boolean(target.directKey === '' && config?.allowKeyless) ||
      config?.authMode === 'keyless' ||
      Boolean(config?.allowKeyless) ||
      (!config && provider.authModes.includes('keyless'));
    const usesOAuth = config?.authMode === 'sign_in' && Boolean(config?.oauthToken?.trim());

    if (usesOAuth || isKeyless || target.directKey) {
      const token = target.directKey || (usesOAuth ? config?.oauthToken?.trim() : undefined);
      const label = usesOAuth
        ? 'OAuth Sign-In'
        : isKeyless
          ? 'FREE • No Key Needed'
          : 'Preset Key';

      const isPollinationsRoute =
        provider.id === 'pollinations' ||
        provider.id === 'free-preset:pollinations-free' ||
        provider.api.includes('text.pollinations.ai');

      if (isPollinationsRoute && !token) {
        let discovery = await discoverLivePollinationsModels(false);
        const initialCandidate = pickHealthyPollinationsModel(modelId, discovery.rankedCandidates);
        const queue = Array.from(
          new Set([initialCandidate, ...discovery.rankedCandidates])
        );
        let refreshedLive = false;

        for (let qi = 0; qi < queue.length; qi++) {
          const candidateModel = queue[qi];
          try {
            const result = await streamSingleAttempt({
              provider,
              config,
              modelId: candidateModel,
              chatHistory,
              systemPrompt: systemPromptOverride ?? settings.systemPrompt,
              settings,
              authToken: undefined,
              keyLabel: label,
              isFree,
              notices,
              signal,
              onProgress,
            });
            if (candidateModel !== primaryModelId) {
              onModelAutoSwitched?.('pollinations', candidateModel);
            }
            return {
              ...result,
              providerId: provider.id,
              providerName: provider.name,
              modelId: candidateModel,
              isFree,
              keyLabel: label,
              latencyMs: Date.now() - startedAt,
              fallbackNotices: notices,
            };
          } catch (err) {
            if ((err as Error).name === 'AbortError') throw err;
            lastError = err as Error;
            const errStatus = err instanceof HttpStatusError ? err.status : 0;
            const errBody = err instanceof HttpStatusError ? err.responseBody : lastError.message;

            if (
              errStatus === 429 ||
              errStatus === 402 ||
              isRateLimitLikeMessage(`${lastError.message} ${errBody}`)
            ) {
              const retryMs = resolveFreeCooldownMs(
                err instanceof HttpStatusError ? err.retryAfter : null,
                errBody || lastError.message
              );
              lastRateLimitError = new RateLimitCooldownError(provider.name, retryMs);
              notices.push(`${provider.name} free lane is busy → checking next route…`);
              break;
            }

            if (isInvalidModelError(errStatus, `${lastError.message} ${errBody}`)) {
              markPollinationsModelInvalid(candidateModel);
              if (!refreshedLive) {
                refreshedLive = true;
                discovery = await discoverLivePollinationsModels(true);
                for (const m of discovery.rankedCandidates) {
                  if (!queue.includes(m)) queue.push(m);
                }
              }
              continue;
            }

            notices.push(`${provider.name} unavailable → checking next fallback…`);
            break;
          }
        }
        continue;
      }

      try {
        const result = await streamSingleAttempt({
          provider,
          config,
          modelId,
          chatHistory,
          systemPrompt: systemPromptOverride ?? settings.systemPrompt,
          settings,
          authToken: token,
          keyLabel: label,
          isFree,
          notices,
          signal,
          onProgress,
        });
        return {
          ...result,
          providerId: provider.id,
          providerName: provider.name,
          modelId,
          isFree,
          keyLabel: label,
          latencyMs: Date.now() - startedAt,
          fallbackNotices: notices,
        };
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        lastError = err as Error;
        const errStatus = err instanceof HttpStatusError ? err.status : 0;
        const errBody = err instanceof HttpStatusError ? err.responseBody : lastError.message;
        if (
          errStatus === 429 ||
          errStatus === 402 ||
          isRateLimitLikeMessage(`${lastError.message} ${errBody}`)
        ) {
          const retryMs = resolveFreeCooldownMs(
            err instanceof HttpStatusError ? err.retryAfter : null,
            errBody || lastError.message
          );
          lastRateLimitError = new RateLimitCooldownError(provider.name, retryMs);
          notices.push(`${provider.name} free lane is busy → checking next route…`);
        } else {
          notices.push(`${provider.name} unavailable → checking next fallback…`);
        }
        continue;
      }
    }

    const enabledKeys = (config?.keys || []).filter((k) => k.enabled && k.key.trim());
    if (enabledKeys.length === 0) {
      lastError = new Error(
        `No API key configured for ${provider.name}. Open "Connect a provider" or enable Free Endpoints.`
      );
      continue;
    }

    const triedKeyIds = new Set<string>();
    let currentConfig = config!;

    while (triedKeyIds.size < enabledKeys.length) {
      const selection = selectNextApiKey(currentConfig, triedKeyIds);
      if (!selection.entry) break;

      const keyEntry = selection.entry;
      triedKeyIds.add(keyEntry.id);

      if (currentConfig.rotationMode === 'round-robin') {
        onUpdateConfig(provider.id, (prev) => ({
          ...prev,
          roundRobinIndex: selection.nextRoundRobinIndex,
        }));
      }

      try {
        const result = await streamSingleAttempt({
          provider,
          config: currentConfig,
          modelId,
          chatHistory,
          systemPrompt: systemPromptOverride ?? settings.systemPrompt,
          settings,
          authToken: keyEntry.key.trim(),
          keyLabel: keyEntry.label || `Key #${triedKeyIds.size}`,
          isFree,
          notices,
          signal,
          onProgress,
        });

        onUpdateConfig(provider.id, (prev) => ({
          ...prev,
          keys: applyKeySuccess(prev.keys, keyEntry.id),
        }));

        return {
          ...result,
          providerId: provider.id,
          providerName: provider.name,
          modelId,
          isFree,
          keyLabel: keyEntry.label,
          latencyMs: Date.now() - startedAt,
          fallbackNotices: notices,
        };
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        lastError = err as Error;

        if (
          (err instanceof HttpStatusError && shouldRotateOrFallbackStatus(err.status)) ||
          isRateLimitLikeMessage(lastError.message)
        ) {
          const retryHeader = err instanceof HttpStatusError ? err.retryAfter : null;
          const cooldownMs = parseRetryAfterMs(retryHeader);
          const cleanReason = 'Rate limit cooldown';
          const updatedKeys = applyKeyRateLimit(
            currentConfig.keys,
            keyEntry.id,
            cleanReason,
            cooldownMs
          );
          currentConfig = { ...currentConfig, keys: updatedKeys };
          onUpdateConfig(provider.id, (prev) => ({
            ...prev,
            keys: applyKeyRateLimit(prev.keys, keyEntry.id, cleanReason, cooldownMs),
          }));

          lastRateLimitError = new RateLimitCooldownError(
            provider.name,
            resolveFreeCooldownMs(retryHeader)
          );
          notices.push(
            `${provider.name} [${keyEntry.label}] is cooling down → rotating to next key…`
          );
          continue;
        }

        onUpdateConfig(provider.id, (prev) => ({
          ...prev,
          keys: prev.keys.map((k) =>
            k.id === keyEntry.id
              ? { ...k, lastError: sanitizeUserFacingError((err as Error).message) }
              : k
          ),
        }));
        notices.push(`${provider.name} [${keyEntry.label}] unavailable → trying next key…`);
      }
    }

    if (candidates.length > 1) {
      notices.push(`${provider.name} busy → switching to next configured provider…`);
    }
  }

  if (lastRateLimitError) {
    throw lastRateLimitError;
  }
  if (lastError) {
    throw new Error(sanitizeUserFacingError(lastError.message));
  }
  throw new Error('No ready AI provider or API key configured.');
}

async function streamSingleAttempt(params: {
  provider: CatalogProvider;
  config?: ProviderConfig;
  modelId: string;
  chatHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  systemPrompt: string;
  settings: AppSettings;
  authToken?: string;
  keyLabel?: string;
  isFree?: boolean;
  notices: string[];
  signal: AbortSignal;
  onProgress: SendChatParams['onProgress'];
}): Promise<{ content: string; reasoning: string; usage: TokenUsageStats }> {
  const {
    provider,
    config,
    modelId,
    chatHistory,
    systemPrompt,
    settings,
    authToken,
    keyLabel,
    isFree,
    notices,
    signal,
    onProgress,
  } = params;

  const thinkingInstruction =
    settings.thinkingLevel === 'high'
      ? '\nThink step-by-step carefully before finalizing code or architectural decisions.'
      : settings.thinkingLevel === 'off'
        ? '\nRespond concisely and directly without long preambles.'
        : '';
  const turboInstruction = settings.turboMode
    ? '\n[Turbo Mode] Prioritize concise, direct answers.'
    : '';
  const finalSystemPrompt = `${systemPrompt}${thinkingInstruction}${turboInstruction}`.trim();
  const effectiveTemp = settings.turboMode ? Math.min(settings.temperature, 0.25) : settings.temperature;
  const effectiveMaxTokens = settings.turboMode
    ? Math.min(settings.maxTokens, 2048)
    : settings.maxTokens;

  const spec = buildRequestSpec({
    provider,
    config,
    modelId,
    messages: chatHistory,
    systemPrompt: finalSystemPrompt,
    temperature: effectiveTemp,
    maxTokens: effectiveMaxTokens,
    authToken,
    stream: provider.protocol !== 'search',
  });

  let rawContent = '';
  let explicitReasoning = '';
  let reportedInputTokens = 0;
  let reportedOutputTokens = 0;

  await executeStreamingTransport(spec, signal, (delta) => {
    if (delta.text) rawContent += delta.text;
    if (delta.reasoning) explicitReasoning += delta.reasoning;
    if (delta.usage) {
      if (delta.usage.inputTokens > 0) reportedInputTokens = delta.usage.inputTokens;
      if (delta.usage.outputTokens > 0) reportedOutputTokens = delta.usage.outputTokens;
    }

    const split = splitThinkingBlocks(rawContent);
    const combinedReasoning = [explicitReasoning, split.reasoning].filter(Boolean).join('\n\n');

    onProgress({
      content: split.content,
      reasoning: combinedReasoning,
      providerId: provider.id,
      providerName: provider.name,
      modelId,
      isFree,
      keyLabel,
      fallbackNotices: [...notices],
    });
  });

  const split = splitThinkingBlocks(rawContent);
  const fullReasoning = [explicitReasoning, split.reasoning].filter(Boolean).join('\n\n');
  const inputChars =
    finalSystemPrompt.length + chatHistory.reduce((sum, m) => sum + m.content.length, 0);
  const outputChars = split.content.length + fullReasoning.length;

  const estimated = reportedInputTokens === 0 && reportedOutputTokens === 0;
  const inputTokens = reportedInputTokens || Math.max(1, Math.ceil(inputChars / 4));
  const outputTokens = reportedOutputTokens || Math.max(1, Math.ceil(outputChars / 4));
  const totalTokens = inputTokens + outputTokens;
  const contextLimit =
    provider.models.find((m) => m.id === modelId)?.ctx || 128_000;
  const contextPercent = Math.min(
    100,
    Math.max(1, Math.round((totalTokens / contextLimit) * 100))
  );

  return {
    content: split.content,
    reasoning: fullReasoning,
    usage: {
      inputTokens,
      outputTokens,
      totalTokens,
      contextLimit,
      contextPercent,
      estimated,
    },
  };
}

export async function testProviderConnection(
  provider: CatalogProvider,
  config?: ProviderConfig
): Promise<{ ok: boolean; latencyMs: number; message: string; models?: CatalogModel[] }> {
  const started = Date.now();
  const baseUrl = resolveProviderBaseUrl(provider, config);
  if (!baseUrl) {
    return { ok: false, latencyMs: 0, message: 'Base URL is empty.' };
  }

  const keySelection = config ? selectNextApiKey(config) : null;
  const authToken =
    config?.authMode === 'sign_in'
      ? config.oauthToken?.trim()
      : keySelection?.entry?.key?.trim();

  if (!authToken && !config?.allowKeyless && config?.authMode !== 'keyless') {
    return { ok: false, latencyMs: 0, message: 'Add at least one API key or enable Keyless mode.' };
  }

  try {
    let url = `${baseUrl}/models`;
    const headers: Record<string, string> = { ...(config?.customHeaders || {}) };

    if (provider.protocol === 'gemini') {
      url = authToken
        ? `${baseUrl}/models?key=${encodeURIComponent(authToken)}`
        : `${baseUrl}/models`;
    } else if (provider.protocol === 'anthropic') {
      url = `${baseUrl}/models`;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      if (authToken) headers['x-api-key'] = authToken;
    } else if (authToken) {
      headers.Authorization = authToken.startsWith('Bearer ') ? authToken : `Bearer ${authToken}`;
    }

    let status = 0;
    let payload: unknown = null;

    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.get({ url, headers });
      status = res.status;
      payload = res.data;
    } else {
      const res = await fetch(url, { method: 'GET', headers });
      status = res.status;
      payload = await res.json().catch(() => null);
    }

    const latencyMs = Date.now() - started;
    if (status >= 400) {
      return {
        ok: false,
        latencyMs,
        message: `HTTP ${status} from ${url}`,
      };
    }

    const discovered = extractModelsFromListPayload(payload);
    return {
      ok: true,
      latencyMs,
      message: discovered.length
        ? `Connected (${latencyMs}ms) — found ${discovered.length} live models`
        : `Connected (${latencyMs}ms)`,
      models: discovered.length ? discovered : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: (err as Error).message || 'Connection failed',
    };
  }
}

function extractModelsFromListPayload(payload: unknown): CatalogModel[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as {
    data?: Array<{ id?: string; name?: string; display_name?: string }>;
    models?: Array<{ name?: string; displayName?: string }>;
  };

  if (Array.isArray(obj.data)) {
    return obj.data
      .filter((m) => typeof m.id === 'string')
      .slice(0, 200)
      .map((m) => ({
        id: m.id!,
        name: m.display_name || m.name || m.id!,
        free: m.id!.toLowerCase().includes(':free'),
      }));
  }

  if (Array.isArray(obj.models)) {
    return obj.models
      .filter((m) => typeof m.name === 'string')
      .slice(0, 200)
      .map((m) => {
        const cleanId = m.name!.replace(/^models\//, '');
        return {
          id: cleanId,
          name: m.displayName || cleanId,
          free: false,
        };
      });
  }

  return [];
}
