import { Capacitor, registerPlugin } from '@capacitor/core';

interface NativeSpeechPlugin {
  startListening(options: { language?: string }): Promise<{ text: string; cancelled?: boolean }>;
  speak(options: { text: string; language?: string }): Promise<void>;
  stopSpeaking(): Promise<void>;
  addListener(
    eventName: 'ttsStart' | 'ttsDone',
    listener: () => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeSpeech = registerPlugin<NativeSpeechPlugin>('NativeSpeech');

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
  return markdown
    .replace(/```[\s\S]*?```/g, ' Code snippet included. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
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

export async function speakMessageAloud(
  rawText: string,
  onDone?: () => void
): Promise<void> {
  const clean = stripMarkdownForSpeech(rawText);
  if (!clean) {
    onDone?.();
    return;
  }

  stopSpeakingAloud();

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSpeech')) {
    const handle = await NativeSpeech.addListener('ttsDone', () => {
      handle.remove().catch(() => {});
      onDone?.();
    });
    await NativeSpeech.speak({ text: clean.slice(0, 3800), language: 'en-IN' });
    return;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(clean.slice(0, 3800));
    utterance.lang = 'en-IN';
    utterance.rate = 1.02;
    utterance.onend = () => onDone?.();
    utterance.onerror = () => onDone?.();
    synth.speak(utterance);
    return;
  }

  onDone?.();
}

export function stopSpeakingAloud(): void {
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
