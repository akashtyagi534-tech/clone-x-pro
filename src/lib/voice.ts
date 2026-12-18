import { Capacitor, registerPlugin } from '@capacitor/core';

interface NativeSpeechPlugin {
  startListening(options: { language?: string }): Promise<{ text: string; cancelled?: boolean }>;
  synthesizeEdgeTts(options: {
    text: string;
    voice?: string;
    rate?: string;
  }): Promise<{ audioBase64: string; mimeType: string; engine: string }>;
  speakFallback(options: { text: string; language?: string }): Promise<{ spoken?: boolean }>;
  stopSpeaking(): Promise<void>;
  addListener(
    eventName: 'ttsStart' | 'ttsDone',
    listener: () => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeSpeech = registerPlugin<NativeSpeechPlugin>('NativeSpeech');

export const NEURAL_SPEECH_RATE = 0.96;
export const NATURAL_CLAUSE_PAUSE_MS = 300;
const EDGE_TRUSTED_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_SEC_MS_GEC_VERSION = '1-130.0.2849.68';
const WIN_EPOCH_OFFSET_SEC = 11644473600;

/** Clamps the user's voice speed setting to the supported 0.85x-1.2x range. */
export function resolveSpeechRate(speed?: number): number {
  const value = Number(speed);
  if (!Number.isFinite(value) || value <= 0) return NEURAL_SPEECH_RATE;
  return Math.min(1.2, Math.max(0.85, value));
}

export interface NeuralVoiceContext {
  googleApiKey?: string;
  googleOAuthToken?: string;
  openaiApiKey?: string;
  elevenLabsApiKey?: string;
  preferredGender?: 'female' | 'male';
  appLanguage?: 'en' | 'hi' | 'hinglish';
  /** Speaking speed 0.85x-1.2x (Settings voice slider). */
  speed?: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function stripMarkdownForSpeech(markdown: string): string {
  if (!markdown) return '';
  let text = markdown;

  // Fenced code blocks are not read aloud - just announce them.
  text = text.replace(/```[\s\S]*?```/g, ' Yahan code diya gaya hai. ');
  // Inline code keeps the words, drops the backticks.
  text = text.replace(/`([^`]+)`/g, '$1');
  // Images / links -> label only.
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
  // Bare URLs and emails should never be spelled out.
  text = text.replace(/\bhttps?:\/\/\S+/gi, ' ');
  text = text.replace(/\bwww\.\S+/gi, ' ');
  text = text.replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, ' ');
  // Raw HTML tags.
  text = text.replace(/<\/?[a-z][^>]*>/gi, ' ');
  // Headings, quotes, horizontal rules, tables.
  text = text.replace(/^#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');
  text = text.replace(/^\s*[-*_]{3,}\s*$/gm, '. ');
  text = text.replace(/\s*\|\s*/g, ', ');
  // Bullets and numbered lists become sentence breaks so the voice pauses naturally.
  text = text.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/gm, '. ');
  // Bold / italic / strikethrough markers.
  text = text.replace(/[*_~]{1,3}/g, '');
  // Emojis & pictographs.
  text = text.replace(
    /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2B00}-\u{2BFF}]/gu,
    ''
  );
  // Tidy punctuation so it reads like speech, not markup.
  text = text.replace(/\.{3,}/g, '…');
  text = text.replace(/\s+([.,;:!?।])/g, '$1');
  text = text.replace(/([.,;:!?।])\1+/g, '$1');
  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function formatElapsedDuration(ms?: number): string {
  if (ms === undefined || ms < 0) return '0.0s';
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1)}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.round(totalSec % 60);
  return `${mins}m ${secs}s`;
}

export function splitSpeechIntoNaturalChunks(cleanText: string, maxChunkLen = 220): string[] {
  const normalized = cleanText.replace(/\r/g, '').trim();
  if (!normalized) return [];

  // Split first at major boundaries (full stop not between digits, Hindi danda, ?, !, semicolon, newlines),
  // then split longer sentences at commas (,) so every clause breathes with a natural pause.
  const majorParts = normalized
    .split(/(?:(?<!\d)\.(?!\d)|[।?!;\n]+)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of majorParts) {
    if (sentence.length <= 120) {
      chunks.push(sentence);
      continue;
    }
    const commaParts = sentence
      .split(/,\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    let current = '';
    for (const part of commaParts) {
      if (!current) {
        current = part;
      } else if (`${current}, ${part}`.length <= Math.min(maxChunkLen, 140)) {
        current = `${current}, ${part}`;
      } else {
        chunks.push(current);
        current = part;
      }
    }
    if (current) {
      if (current.length <= maxChunkLen) {
        chunks.push(current);
      } else {
        const words = current.split(/\s+/);
        let slice = '';
        for (const w of words) {
          if (slice && `${slice} ${w}`.length > maxChunkLen) {
            chunks.push(slice);
            slice = w;
          } else {
            slice = slice ? `${slice} ${w}` : w;
          }
        }
        if (slice) chunks.push(slice);
      }
    }
  }
  return chunks.filter((c) => /[a-zA-Z0-9\u0900-\u097F]/.test(c));
}

export function selectNeuralVoiceForChunk(
  chunk: string,
  gender: 'female' | 'male' = 'female',
  appLanguage?: 'en' | 'hi' | 'hinglish'
): {
  languageCode: 'hi-IN' | 'en-IN';
  googleNeural2Voice: string;
  edgeNeuralVoice: string;
} {
  const hasDevanagari = /[\u0900-\u097F]/.test(chunk);
  const hasHinglishCue =
    /\b(hai|hain|karo|karein|banao|banaye|kya|kaise|aur|mein|nahi|haan|theek|samajh|batao|dekho|bhai|apne|pehle|baad|chalu|yahan)\b/i.test(
      chunk
    );
  const useHindi = hasDevanagari || hasHinglishCue || appLanguage === 'hi';

  if (useHindi) {
    return {
      languageCode: 'hi-IN',
      googleNeural2Voice: gender === 'male' ? 'hi-IN-Neural2-B' : 'hi-IN-Neural2-A',
      edgeNeuralVoice: gender === 'male' ? 'hi-IN-MadhurNeural' : 'hi-IN-SwaraNeural',
    };
  }
  return {
    languageCode: 'en-IN',
    googleNeural2Voice: gender === 'male' ? 'en-IN-Neural2-B' : 'en-IN-Neural2-A',
    edgeNeuralVoice: gender === 'male' ? 'en-IN-PrabhatNeural' : 'en-IN-NeerjaNeural',
  };
}

let activeSpeechAbort: AbortController | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
const activeObjectUrls = new Set<string>();

function pauseWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function computeWebSecMsGec(): Promise<string> {
  const ticks =
    Math.floor(Date.now() / 1000 + WIN_EPOCH_OFFSET_SEC) -
    (Math.floor(Date.now() / 1000 + WIN_EPOCH_OFFSET_SEC) % 300);
  const winTicks = ticks * 10_000_000;
  const payload = `${winTicks}${EDGE_TRUSTED_TOKEN}`;
  const data = new TextEncoder().encode(payload);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
}

async function synthesizeGoogleNeural2(
  text: string,
  languageCode: string,
  voiceName: string,
  ctx: NeuralVoiceContext,
  signal: AbortSignal
): Promise<string | null> {
  const apiKey = ctx.googleApiKey?.trim();
  const oauth = ctx.googleOAuthToken?.trim();
  if (!apiKey && !oauth) return null;

  const url = apiKey
    ? `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`
    : 'https://texttospeech.googleapis.com/v1/text:synthesize';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!apiKey && oauth) {
    headers.Authorization = `Bearer ${oauth}`;
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        input: { text },
        voice: { languageCode, name: voiceName },
        audioConfig: {
          audioEncoding: 'MP3',
          speakingRate: resolveSpeechRate(ctx.speed),
          pitch: 0,
        },
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { audioContent?: string };
    return json.audioContent ? `data:audio/mpeg;base64,${json.audioContent}` : null;
  } catch {
    return null;
  }
}

async function synthesizeElevenLabsNeural(
  text: string,
  ctx: NeuralVoiceContext,
  signal: AbortSignal
): Promise<string | null> {
  const key = ctx.elevenLabsApiKey?.trim();
  if (!key) return null;
  try {
    const voiceId = 'EXAVITQu4vr4xnSDxMaL';
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': key,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        signal,
        body: JSON.stringify({
          text,
          model_id: 'eleven_multilingual_v2',
          voice_settings: { stability: 0.48, similarity_boost: 0.78 },
        }),
      }
    );
    if (!res.ok) return null;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    activeObjectUrls.add(url);
    return url;
  } catch {
    return null;
  }
}

async function synthesizeOpenAiNeural(
  text: string,
  ctx: NeuralVoiceContext,
  signal: AbortSignal
): Promise<string | null> {
  const key = ctx.openaiApiKey?.trim();
  if (!key) return null;
  try {
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      signal,
      body: JSON.stringify({
        model: 'tts-1',
        voice: ctx.preferredGender === 'male' ? 'onyx' : 'nova',
        input: text,
        speed: resolveSpeechRate(ctx.speed),
        response_format: 'mp3',
      }),
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    activeObjectUrls.add(url);
    return url;
  } catch {
    return null;
  }
}

function escapeXml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

async function synthesizeBrowserEdgeNeural(
  text: string,
  edgeVoice: string,
  signal: AbortSignal,
  ratePercent = '-4%'
): Promise<string | null> {
  if (typeof WebSocket === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  try {
    const secMsGec = await computeWebSecMsGec();
    const connId = (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/-/g, '');
    const wsUrl = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${EDGE_TRUSTED_TOKEN}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}&ConnectionId=${connId}`;

    return await new Promise<string | null>((resolve) => {
      let settled = false;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      const chunks: BlobPart[] = [];
      const finish = (val: string | null) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        try {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close();
          }
        } catch {
          // Ignore close errors
        }
        resolve(val);
      };
      const onAbort = () => finish(null);
      signal.addEventListener('abort', onAbort, { once: true });
      const timeout = setTimeout(() => finish(null), 12_000);

      ws.onopen = () => {
        ws.send(
          'Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n' +
            JSON.stringify({
              context: {
                synthesis: {
                  audio: {
                    metadataoptions: {
                      sentenceBoundaryEnabled: 'false',
                      wordBoundaryEnabled: 'false',
                    },
                    outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
                  },
                },
              },
            })
        );
        const reqId = (crypto.randomUUID?.() || `${Date.now()}`).replace(/-/g, '');
        const lang = edgeVoice.slice(0, 5) || 'hi-IN';
        const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${lang}'><voice name='${edgeVoice}'><prosody pitch='+0Hz' rate='${ratePercent}' volume='+0%'>${escapeXml(text)}</prosody></voice></speak>`;
        ws.send(`X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n${ssml}`);
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          if (ev.data.includes('Path:turn.end')) {
            clearTimeout(timeout);
            if (chunks.length === 0) {
              finish(null);
              return;
            }
            const blob = new Blob(chunks, { type: 'audio/mpeg' });
            const url = URL.createObjectURL(blob);
            activeObjectUrls.add(url);
            finish(url);
          }
        } else if (ev.data instanceof ArrayBuffer && ev.data.byteLength >= 2) {
          const view = new DataView(ev.data);
          const headerLen = view.getUint16(0, false);
          const offset = 2 + headerLen;
          if (offset < ev.data.byteLength) {
            chunks.push(ev.data.slice(offset));
          }
        }
      };

      ws.onerror = () => {
        clearTimeout(timeout);
        finish(null);
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        finish(null);
      };
    });
  } catch {
    return null;
  }
}

export async function synthesizeNeuralSpeechAudio(
  chunk: string,
  ctx: NeuralVoiceContext,
  signal: AbortSignal
): Promise<{ src: string; engine: string } | null> {
  if (signal.aborted || !chunk.trim()) return null;
  const profile = selectNeuralVoiceForChunk(chunk, ctx.preferredGender, ctx.appLanguage);
  const speechRate = resolveSpeechRate(ctx.speed);
  const edgeRatePercent = `${Math.round((speechRate - 1) * 100)}%`;

  // 1. PRIMARY: keyless Edge Neural TTS via the native Android WebSocket bridge
  //    (hi-IN-SwaraNeural female / hi-IN-MadhurNeural male, selectable in Settings).
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSpeech')) {
    try {
      const nativeRes = await NativeSpeech.synthesizeEdgeTts({
        text: chunk,
        voice: profile.edgeNeuralVoice,
        rate: edgeRatePercent,
      });
      if (nativeRes.audioBase64) {
        return {
          src: `data:${nativeRes.mimeType || 'audio/mpeg'};base64,${nativeRes.audioBase64}`,
          engine: nativeRes.engine || 'edge-neural',
        };
      }
    } catch {
      // Fall through to the next neural engine
    }
  }

  // 2. Gemini Neural Audio / Google Cloud Neural2 (only when a Gemini key is connected).
  const googleSrc = await synthesizeGoogleNeural2(
    chunk,
    profile.languageCode,
    profile.googleNeural2Voice,
    { ...ctx, speed: speechRate },
    signal
  );
  if (googleSrc) return { src: googleSrc, engine: 'google-neural2' };

  // 3. Web Edge Neural TTS (browser preview).
  const browserEdgeSrc = await synthesizeBrowserEdgeNeural(
    chunk,
    profile.edgeNeuralVoice,
    signal,
    edgeRatePercent
  );
  if (browserEdgeSrc) return { src: browserEdgeSrc, engine: 'edge-neural-web' };

  // 4. ElevenLabs Neural Multilingual v2 (if key configured)
  const elevenSrc = await synthesizeElevenLabsNeural(chunk, ctx, signal);
  if (elevenSrc) return { src: elevenSrc, engine: 'elevenlabs-neural' };

  // 5. OpenAI Neural TTS (if key configured)
  const oaiSrc = await synthesizeOpenAiNeural(chunk, ctx, signal);
  if (oaiSrc) return { src: oaiSrc, engine: 'openai-neural' };

  return null;
}

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let sharedAudioEl: HTMLAudioElement | null = null;

/**
 * Must be called synchronously inside the user's click handler: a muted silent play()
 * unlocks later async playback of synthesized neural audio inside Android WebView.
 */
function unlockAudioPlayback(): void {
  if (typeof Audio === 'undefined') return;
  try {
    if (!sharedAudioEl) {
      sharedAudioEl = new Audio();
      sharedAudioEl.preload = 'auto';
    }
    sharedAudioEl.muted = true;
    sharedAudioEl.src = SILENT_WAV_DATA_URI;
    const playPromise = sharedAudioEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {});
    }
  } catch {
    // Autoplay unlock is best-effort
  }
}

function playAudioSource(src: string, signal: AbortSignal, rate = NEURAL_SPEECH_RATE): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || typeof Audio === 'undefined') {
      resolve();
      return;
    }
    const audio = sharedAudioEl || new Audio();
    sharedAudioEl = null;
    audio.muted = false;
    audio.src = src;
    activeAudioEl = audio;
    audio.playbackRate = rate;
    (audio as unknown as { preservesPitch?: boolean }).preservesPitch = true;

    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', onAbort);
      audio.onended = null;
      audio.onerror = null;
      if (activeAudioEl === audio) activeAudioEl = null;
      if (src.startsWith('blob:')) {
        URL.revokeObjectURL(src);
        activeObjectUrls.delete(src);
      }
      resolve();
    };
    const onAbort = () => {
      try {
        audio.pause();
        audio.src = '';
      } catch {
        // Ignore stop error
      }
      cleanup();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    audio.onended = cleanup;
    audio.onerror = cleanup;
    void audio.play().catch(cleanup);
  });
}

async function speakChunkNativeFallback(chunk: string, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return false;
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('NativeSpeech')) {
    return false;
  }
  try {
    await Promise.race([
      NativeSpeech.speakFallback({
        text: chunk,
        language: /[\u0900-\u097F]/.test(chunk) ? 'hi-IN' : 'en-IN',
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 30_000)),
    ]);
    return !signal.aborted;
  } catch {
    return false;
  }
}

async function speakChunkWebNaturalFallback(
  chunk: string,
  signal: AbortSignal,
  rate = NEURAL_SPEECH_RATE
): Promise<boolean> {
  if (
    Capacitor.isNativePlatform() ||
    signal.aborted ||
    typeof window === 'undefined' ||
    !('speechSynthesis' in window)
  ) {
    return false;
  }
  return await new Promise<boolean>((resolve) => {
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(chunk);
    const voices = synth.getVoices?.() || [];
    const naturalVoice = voices.find((v) =>
      /neural|natural|google|microsoft.*online/i.test(v.name) && /en-IN|hi-IN|en-US/i.test(v.lang)
    );
    if (naturalVoice) u.voice = naturalVoice;
    u.lang = /[\u0900-\u097F]/.test(chunk) ? 'hi-IN' : 'en-IN';
    u.rate = rate;
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(ok);
    };
    const onAbort = () => {
      try {
        synth.cancel();
      } catch {
        // Ignore
      }
      done(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    u.onend = () => done(true);
    u.onerror = () => done(false);
    try {
      synth.speak(u);
    } catch {
      done(false);
    }
  });
}

export async function speakMessageAloud(
  rawText: string,
  onDone?: () => void,
  voiceContext: NeuralVoiceContext = {},
  onError?: (reason: string) => void
): Promise<void> {
  const clean = stripMarkdownForSpeech(rawText);
  if (!clean) {
    onDone?.();
    return;
  }

  // Unlock WebView audio playback synchronously inside the user's tap handler.
  unlockAudioPlayback();

  stopSpeakingAloud();
  const controller = new AbortController();
  activeSpeechAbort = controller;

  const chunks = splitSpeechIntoNaturalChunks(clean);
  if (chunks.length === 0) {
    onDone?.();
    return;
  }

  let spokenChunks = 0;
  const failureReasons = new Set<string>();
  const speechRate = resolveSpeechRate(voiceContext.speed);

  try {
    let prefetched = synthesizeNeuralSpeechAudio(chunks[0], voiceContext, controller.signal);

    for (let i = 0; i < chunks.length; i++) {
      if (controller.signal.aborted) break;
      const currentAudio = await prefetched;
      if (i + 1 < chunks.length && !controller.signal.aborted) {
        prefetched = synthesizeNeuralSpeechAudio(chunks[i + 1], voiceContext, controller.signal);
      }

      if (controller.signal.aborted) break;

      if (currentAudio) {
        await playAudioSource(currentAudio.src, controller.signal, speechRate);
        spokenChunks += 1;
      } else {
        const nativeOk = await speakChunkNativeFallback(chunks[i], controller.signal);
        if (nativeOk) {
          spokenChunks += 1;
        } else {
          const webOk = await speakChunkWebNaturalFallback(
            chunks[i],
            controller.signal,
            speechRate
          );
          if (webOk) {
            spokenChunks += 1;
          } else {
            failureReasons.add(
              Capacitor.isNativePlatform()
                ? 'neural voice and Android TTS both failed'
                : 'neural voice and browser speech both failed'
            );
          }
        }
      }

      if (i < chunks.length - 1 && !controller.signal.aborted) {
        await pauseWithAbort(NATURAL_CLAUSE_PAUSE_MS, controller.signal);
      }
    }
  } finally {
    if (activeSpeechAbort === controller) {
      activeSpeechAbort = null;
    }
    if (!controller.signal.aborted && spokenChunks === 0) {
      onError?.(
        failureReasons.size > 0
          ? Array.from(failureReasons).join('; ')
          : 'no speech engine available on this device'
      );
    }
    onDone?.();
  }
}

export function stopSpeakingAloud(): void {
  if (activeSpeechAbort) {
    activeSpeechAbort.abort();
    activeSpeechAbort = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // Ignore audio pause errors
    }
    activeAudioEl = null;
  }
  for (const blobUrl of activeObjectUrls) {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore revoke error
    }
  }
  activeObjectUrls.clear();

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSpeech')) {
    NativeSpeech.stopSpeaking().catch(() => {});
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

export function isVoiceInputSupported(): boolean {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSpeech')) {
    return true;
  }
  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
  }
  return false;
}

export function startVoiceDictation(callbacks: {
  language?: string;
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (msg: string) => void;
  onEnd?: () => void;
}): { stop: () => void } {
  const lang = callbacks.language || 'en-IN';

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSpeech')) {
    NativeSpeech.startListening({ language: lang })
      .then((res) => {
        if (res.text) callbacks.onFinal(res.text);
        callbacks.onEnd?.();
      })
      .catch((err) => {
        callbacks.onError((err as Error).message || 'Voice input failed');
        callbacks.onEnd?.();
      });
    return { stop: () => {} };
  }

  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const RecClass = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!RecClass) {
    callbacks.onError('Voice input is not supported in this browser.');
    callbacks.onEnd?.();
    return { stop: () => {} };
  }

  const recognition = new RecClass();
  recognition.lang = lang;
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onresult = (event) => {
    let transcript = '';
    let isFinal = false;
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
      if (event.results[i].isFinal) isFinal = true;
    }
    if (isFinal) {
      callbacks.onFinal(transcript.trim());
    } else {
      callbacks.onInterim?.(transcript.trim());
    }
  };

  recognition.onerror = (ev) => {
    callbacks.onError(ev.error === 'not-allowed' ? 'Microphone permission denied.' : 'Voice recognition error.');
  };

  recognition.onend = () => {
    callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError('Unable to start microphone.');
    callbacks.onEnd?.();
  }

  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
    },
  };
}
