import { analyzeAppArchive, formatBlueprintForAgents } from './appCloner';
import { isProviderConnected } from './catalog';
import type {
  CatalogProvider,
  ChatThread,
  ClarificationOption,
  ClarificationQuestionCard,
  DocumentAttachment,
  EasyStageStatus,
  GuideStep,
  ImageAttachment,
  ProviderConfig,
  TargetStack,
  VideoAttachment,
  VideoFrameAttachment,
} from '../types/ai';

export function formatBytesCompact(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '0 KB';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatTimestampLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeFrameTimestamps(
  durationSec: number,
  targetCount = 6
): Array<{ seconds: number; timestampLabel: string }> {
  const clampedCount = Math.max(1, Math.min(8, Math.round(targetCount)));
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 4;
  if (clampedCount === 1 || safeDuration <= 0.4) {
    const sec = Number((safeDuration * 0.5).toFixed(2));
    return [{ seconds: sec, timestampLabel: formatTimestampLabel(sec) }];
  }

  const start = safeDuration * 0.08;
  const end = safeDuration * 0.92;
  const span = Math.max(0.2, end - start);
  const out: Array<{ seconds: number; timestampLabel: string }> = [];

  for (let i = 0; i < clampedCount; i++) {
    const ratio = i / (clampedCount - 1);
    const sec = Number((start + span * ratio).toFixed(2));
    out.push({
      seconds: sec,
      timestampLabel: formatTimestampLabel(sec),
    });
  }
  return out;
}

export function compressDataUrlWithCanvas(
  rawDataUrl: string,
  maxEdge = 768,
  quality = 0.7
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const base64 = rawDataUrl.includes(',') ? rawDataUrl.split(',')[1] : '';
    const mimeMatch = rawDataUrl.match(/^data:([^;]+);/);
    return Promise.resolve({
      dataUrl: rawDataUrl,
      base64,
      mimeType: mimeMatch?.[1] || 'image/jpeg',
    });
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || maxEdge;
        const h = img.naturalHeight || img.height || maxEdge;
        const scale = Math.min(1, maxEdge / Math.max(w, h));
        const targetW = Math.max(32, Math.round(w * scale));
        const targetH = Math.max(32, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.fillStyle = '#0b0d12';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressedUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = compressedUrl.includes(',') ? compressedUrl.split(',')[1] : '';
        resolve({
          dataUrl: compressedUrl,
          base64,
          mimeType: 'image/jpeg',
        });
      } catch {
        const base64 = rawDataUrl.includes(',') ? rawDataUrl.split(',')[1] : '';
        const mimeMatch = rawDataUrl.match(/^data:([^;]+);/);
        resolve({
          dataUrl: rawDataUrl,
          base64,
          mimeType: mimeMatch?.[1] || 'image/jpeg',
        });
      }
    };
    img.onerror = () => {
      const base64 = rawDataUrl.includes(',') ? rawDataUrl.split(',')[1] : '';
      const mimeMatch = rawDataUrl.match(/^data:([^;]+);/);
      resolve({
        dataUrl: rawDataUrl,
        base64,
        mimeType: mimeMatch?.[1] || 'image/jpeg',
      });
    };
    img.src = rawDataUrl;
  });
}

export function fileToImageAttachment(file: File, annotated = false): Promise<ImageAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const rawDataUrl = String(reader.result || '');
      if (!rawDataUrl) {
        reject(new Error(`Unable to read ${file.name}`));
        return;
      }
      const compressed = await compressDataUrlWithCanvas(rawDataUrl, 768, 0.7);
      resolve({
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name || 'image.jpg',
        mimeType: compressed.mimeType,
        base64: compressed.base64,
        dataUrl: compressed.dataUrl,
        sizeBytes: Math.round(compressed.base64.length * 0.75) || file.size,
        annotated,
      });
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function captureCanvasFrameFromVideo(
  video: HTMLVideoElement,
  second: number,
  fileName: string,
  index: number
): VideoFrameAttachment {
  const rawW = video.videoWidth || 640;
  const rawH = video.videoHeight || 360;
  const maxEdge = 768;
  const scale = Math.min(1, maxEdge / Math.max(rawW, rawH));
  const width = Math.max(160, Math.round(rawW * scale));
  const height = Math.max(90, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(video, 0, 0, width, height);
  }
  const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
  const timestampLabel = formatTimestampLabel(second);

  return {
    id: `vf_${Date.now()}_${index}`,
    name: `${fileName} [${timestampLabel}]`,
    mimeType: 'image/jpeg',
    base64,
    dataUrl,
    seconds: second,
    timestampLabel,
  };
}

export async function extractVideoFrameAtTimestamp(
  file: File,
  second: number
): Promise<VideoFrameAttachment> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('Video frame extraction requires a DOM environment.');
  }
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error(`Cannot decode video ${file.name}`));
      setTimeout(() => reject(new Error('Video load timed out')), 8000);
    });

    const clamped = Math.max(0, Math.min(video.duration || second, second));
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
      video.currentTime = clamped;
      setTimeout(resolve, 1200);
    });

    return captureCanvasFrameFromVideo(video, clamped, file.name, 99);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function extractVideoKeyFrames(
  file: File,
  frameCount = 6
): Promise<VideoAttachment> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return {
      id: `vid_${Date.now()}`,
      name: file.name,
      mimeType: file.type || 'video/mp4',
      sizeBytes: file.size,
      durationSec: 0,
      frames: [],
    };
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error(`Unable to read video ${file.name}`));
      setTimeout(() => reject(new Error('Timed out reading video metadata')), 10_000);
    });

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 4;
    const targets = computeFrameTimestamps(durationSec, frameCount);
    const frames: VideoFrameAttachment[] = [];

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        try {
          video.currentTime = Math.min(durationSec, Math.max(0, target.seconds));
        } catch {
          resolve();
        }
        setTimeout(resolve, 1100);
      });
      frames.push(captureCanvasFrameFromVideo(video, target.seconds, file.name, i));
    }

    return {
      id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      mimeType: file.type || 'video/mp4',
      sizeBytes: file.size,
      durationSec: Number(durationSec.toFixed(1)),
      frames,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function readDocumentAttachment(file: File | { name: string; type?: string; size?: number; arrayBuffer: () => Promise<ArrayBuffer>; text?: () => Promise<string> }): Promise<DocumentAttachment> {
  const lower = file.name.toLowerCase();
  const sizeBytes = file.size ?? 0;

  if (lower.endsWith('.apk') || lower.endsWith('.zip') || lower.endsWith('.aab')) {
    try {
      const bp = await analyzeAppArchive(file as File, file.name);
      const excerpt = formatBlueprintForAgents(bp, 'flutter').slice(0, 6000);
      return {
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type || 'application/zip',
        sizeBytes,
        textExcerpt: excerpt,
        isArchive: true,
      };
    } catch (err) {
      return {
        id: `doc_${Date.now()}`,
        name: file.name,
        mimeType: file.type || 'application/zip',
        sizeBytes,
        textExcerpt: `[Archive ${file.name} (${formatBytesCompact(sizeBytes)}): ${(err as Error).message}]`,
        isArchive: true,
      };
    }
  }

  if (lower.endsWith('.pdf')) {
    const ab = await file.arrayBuffer();
    const decoder = new TextDecoder('latin1');
    const raw = decoder.decode(new Uint8Array(ab.slice(0, 120_000)));
    const printableChunks = raw.match(/\(([^()\\]{3,80})\)/g) || [];
    const extracted = printableChunks
      .map((s) => s.slice(1, -1))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 4000);
    return {
      id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      mimeType: file.type || 'application/pdf',
      sizeBytes,
      textExcerpt:
        extracted ||
        `[PDF Document attached: ${file.name}, size ${formatBytesCompact(sizeBytes)}]`,
    };
  }

  const rawText = file.text
    ? await file.text()
    : new TextDecoder().decode(new Uint8Array(await file.arrayBuffer()));

  return {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: file.name,
    mimeType: file.type || 'text/plain',
    sizeBytes,
    textExcerpt: rawText.slice(0, 8000),
  };
}

export function inferEasyStackForIdea(ideaText: string, fallback: TargetStack): TargetStack {
  const lower = ideaText.toLowerCase();
  if (
    /\b(game|racing|car|runner|puzzle|shooter|arcade|ludo|snake|tetris|chess|flappy|3d)\b/.test(
      lower
    )
  ) {
    return 'html5';
  }
  return fallback;
}

export function expandBeginnerIdeaToBuildPrompt(
  rawIdea: string,
  targetStack: TargetStack
): {
  appTitle: string;
  expandedPrompt: string;
  resolvedStack: TargetStack;
} {
  const idea = rawIdea.trim();
  const resolvedStack = inferEasyStackForIdea(idea, targetStack);
  const lower = idea.toLowerCase();

  const selectedOptMatch = idea.match(/Selected Option:\s*([^\n—-]+)/i);
  let domainHint =
    '3–4 complete mobile screens, warm dark obsidian palette (#0b0d12 / #38bdf8 / #10b981), clean icons, realistic sample seed data, and responsive touch buttons';
  let suggestedTitle = 'My Smart App';

  if (selectedOptMatch?.[1]?.trim()) {
    suggestedTitle = selectedOptMatch[1].trim().slice(0, 36);
  }
  if (/(bill|dukan|shop|store|invoice|khata|hisab|kirana|pos|gst)/i.test(lower)) {
    if (!selectedOptMatch?.[1]) suggestedTitle = 'Dukan Bill Book';
    domainHint =
      'Quick Bill Calculator screen with item cart + GST toggle, Customer Khata/Udhar list, Daily Sales Summary dashboard with mock items in INR, Save/Print Receipt button, and WhatsApp bill text share';
  } else if (/(game|racing|car|runner|arcade|puzzle|snake|flappy|ludo|shooter|space)/i.test(lower)) {
    if (!selectedOptMatch?.[1]) suggestedTitle = 'Turbo Mini Game';
    domainHint =
      'HTML5 Canvas 60fps playable game right inside index.html with responsive left/right/jump/drag touch controls for mobile screens, live score + high score localStorage persistence, sound effects toggle, pause overlay, and instant Restart button';
  } else if (/(expense|budget|money|wallet|finance|kharcha)/i.test(lower)) {
    if (!selectedOptMatch?.[1]) suggestedTitle = 'Budget & Kharcha Tracker';
    domainHint =
      'Monthly Budget Ring, Add Income/Expense sheet with categories, Transaction History with search, and CSV summary card pre-filled with realistic sample entries';
  } else if (/(study|note|quiz|exam|school|coaching|student|todo|habit|task)/i.test(lower)) {
    if (!selectedOptMatch?.[1]) suggestedTitle = 'Smart Study & Habit App';
    domainHint =
      'Daily Checklist & Pomodoro Timer, interactive Progress Bar, Flashcard/Notes tab with localStorage save, and motivating Streak counter';
  } else if (!selectedOptMatch?.[1] && idea.length > 0) {
    suggestedTitle = idea.replace(/^(mujhe|ek|make|build|create|bana[oa]?)\s+/i, '').slice(0, 32) || 'My Smart App';
  }

  const expandedPrompt = [
    `[Beginner Auto-Expanded App Blueprint — Zero Technical Jargon]`,
    `User's 1-line idea: "${idea}"`,
    `App Name: ${suggestedTitle}`,
    `Target Stack: ${resolvedStack}`,
    `Auto-designed Architecture & UX:`,
    `- Layout: Clean dark modern mobile-first UI with oversized friendly tap targets and bottom tab navigation.`,
    `- Key Features & Seed Data: ${domainHint}.`,
    `- Completeness: Include working local persistence (localStorage/SharedPreferences), realistic mock items so Preview works immediately with zero empty screens, and a complete GitHub Actions APK build workflow.`,
    `- Language Match: Mirror Hindi/Hinglish/English labels warmly to match "${idea}".`,
  ].join('\n');

  return { appTitle: suggestedTitle, expandedPrompt, resolvedStack };
}

export function mapAgentStepToFriendlyStage(
  completedSteps: number,
  totalSteps: number,
  allDone: boolean,
  appTitle?: string
): EasyStageStatus {
  if (allDone || completedSteps >= totalSteps) {
    return {
      currentStage: 4,
      label: 'Aapka app ready hai!',
      done: true,
      appTitle,
    };
  }
  if (completedSteps <= 2) {
    return {
      currentStage: 1,
      label: 'Idea samajh rahe hain...',
      done: false,
      appTitle,
    };
  }
  if (completedSteps <= 5) {
    return {
      currentStage: 2,
      label: 'Design aur colors ban rahe hain...',
      done: false,
      appTitle,
    };
  }
  return {
    currentStage: 3,
    label: 'Buttons aur screens lag rahe hain...',
    done: false,
    appTitle,
  };
}

export function isHowToQuestion(text: string): boolean {
  const clean = text.trim().toLowerCase();
  if (!clean) return false;
  return /\b(how to|how do i|kaise|kahan se|kya kare|step by step|tutorial|guide|explain|what is|kahan milega|banaye|banao sikhao|samjhao)\b/.test(
    clean
  );
}

export function isImageEditRequest(promptText: string, hasAttachedImages: boolean): boolean {
  if (!hasAttachedImages) return false;
  const clean = promptText.trim().toLowerCase();
  if (!clean) return false;
  if (/\b(apk|flutter|capacitor|html5|react app|build an app|create an app|app bana[oo]?|code)\b/.test(clean)) {
    return false;
  }
  return /(isko|ise|is photo|is image|this image|this photo|pic|picture).*(ach|achh|ache|better|sundar|fix|edit|clean|clear|bnao|banao|improve|enhance|polish|restyle)|(\b(fix this image|edit this image|enhance image|upscale|restyle|remove background|make it better|colorize)\b)/i.test(
    clean
  );
}

export function looksLikeAppBuildRequest(text: string): boolean {
  const clean = text.trim().toLowerCase();
  if (!clean) return false;
  if (
    isHowToQuestion(clean) &&
    !/\b(app|game|website|apk|tool)\s+(banao|bamo|bnao|bnado|banado|build|create|make)\b/.test(clean)
  ) {
    return false;
  }
  if (/\b(photo|image|pic|picture|tasveer|selfie)\b/.test(clean) && !/\b(app|game|apk)\b/.test(clean)) {
    return false;
  }
  return /\b(app|game|apk|tracker|calculator|dukan|bill|billing|invoice|store|quiz|dashboard|racing|shooter|puzzle|ludo|snake|flappy|chat app|create an app|build an app|make a game|app chahiye|game chahiye)\b/.test(
    clean
  );
}

const SPECIFIC_APP_DOMAIN_RE =
  /\b(calculator|racing|car|bike|shooter|space|snake|ludo|chess|sudoku|2048|flappy|runner|puzzle|quiz|flashcard|dukan|bill|billing|khata|gst|invoice|expense|budget|todo|notes|timer|pomodoro|weather|chat|music|player|camera|scanner|clone|crm|store|shop|fitness|habit)\b/i;

function hasSpecificAppDomain(lower: string): boolean {
  return SPECIFIC_APP_DOMAIN_RE.test(lower);
}

/**
 * Returns an interactive 3-option Clarification Card when an app/game build request is too vague
 * (e.g., "mini game bamo", "app banao", "game banao"), or when Ask-First mode is enabled.
 */
export function detectAmbiguousBuildPrompt(
  promptText: string,
  forceAskFirst = false
): ClarificationQuestionCard | null {
  const clean = promptText.trim();
  const lower = clean.toLowerCase();
  if (!clean || !looksLikeAppBuildRequest(clean)) return null;

  // Specific nouns/mechanics already indicate what the user wants — skip clarification unless forced
  const hasSpecificDomain = hasSpecificAppDomain(lower);
  const words = lower.split(/\s+/).filter(Boolean);
  if (!forceAskFirst && (hasSpecificDomain || words.length >= 6)) {
    return null;
  }

  const isGame = /\b(game|khel|gaming)\b/i.test(lower);
  if (isGame) {
    return {
      question:
        words.length <= 4
          ? `"${clean}" kis style ka game banayein? Ek option chunein:`
          : 'Game ka control aur style chunein:',
      originalPrompt: clean,
      options: [
        {
          id: 'arcade-shooter',
          title: 'Space Shooter',
          subtitle: 'Dodge meteors, fire lasers, score & levels',
          expandedPromptDetail:
            'Style: Space Shooter arcade game with smooth touch/mouse drag spaceship, auto-fire laser bolts, enemy asteroids, score + high-score persistence, wave speed-up, and instant Replay button.',
        },
        {
          id: 'endless-runner',
          title: 'Neon Runner',
          subtitle: 'Tap to jump obstacles & collect coins',
          expandedPromptDetail:
            'Style: Endless Neon Runner canvas game with 1-tap jump/double-jump physics, glowing obstacles, collectible coins, speed ramp, sound effect toggle, and Game Over restart overlay.',
        },
        {
          id: 'puzzle-2048',
          title: 'Neon 2048 Puzzle',
          subtitle: 'Swipe tiles to reach 2048 + Undo move',
          expandedPromptDetail:
            'Style: Sleek Neon 2048 sliding tile puzzle supporting swipe/arrow buttons, animations, best score in localStorage, Undo move button, and New Game reset.',
        },
      ],
    };
  }

  return {
    question: `"${clean}" ke liye kaunsa ready app template banayein?`,
    originalPrompt: clean,
    options: [
      {
        id: 'dukan-bill',
        title: 'Dukan Bill & Khata',
        subtitle: 'Item cart, GST total & WhatsApp receipt',
        expandedPromptDetail:
          'App Type: Shop Billing & Khata register with item add/edit, GST toggle, customer khata ledger persisted in localStorage, and 1-tap WhatsApp bill summary share.',
      },
      {
        id: 'expense-tracker',
        title: 'Smart Expense Tracker',
        subtitle: 'Daily income/spend log + visual chart',
        expandedPromptDetail:
          'App Type: Personal Finance & Expense Tracker with Income/Expense toggle, category breakdown bars, monthly filter, search, and localStorage persistence.',
      },
      {
        id: 'quiz-study',
        title: 'Smart Quiz & Timer',
        subtitle: 'Timed MCQs, live score & answer review',
        expandedPromptDetail:
          'App Type: Interactive Quiz & Study app with countdown timer per question, progress bar, instant explanation feedback, high score tracking, and Play Again.',
      },
    ],
  };
}

/**
 * Interactive Smart-Router choice card for short/ambiguous build ideas:
 * lets the user pick Web (instant preview), Flutter (APK) or a text-only guide.
 */
export function detectPipelineChooser(promptText: string): ClarificationQuestionCard | null {
  const clean = promptText.trim();
  if (!clean || !looksLikeAppBuildRequest(clean)) return null;
  const lower = clean.toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);
  if (hasSpecificAppDomain(lower) || words.length >= 7) return null;

  return {
    question: `"${clean}" ke liye kya banayein? Ek option chunein:`,
    originalPrompt: clean,
    options: [
      {
        id: 'route:web',
        title: '🌐 Web App (Instant Preview)',
        subtitle: 'HTML + CSS + JS · turant in-app preview',
        expandedPromptDetail: `Build a polished, responsive Web/HTML app for: ${clean}. Produce a complete index.html (plus styles.css/app.js if useful), mobile-first dark UI, working interactions, zero placeholder code.`,
      },
      {
        id: 'route:flutter',
        title: '📱 Flutter App (Android APK)',
        subtitle: 'Material 3 Dart app · GitHub Actions APK',
        expandedPromptDetail: `Build a complete Flutter Material 3 Android app for: ${clean}. Include pubspec.yaml, lib/main.dart, theme, screens/widgets/services, AndroidManifest with INTERNET permission and a Flutter APK workflow.`,
      },
      {
        id: 'route:guide',
        title: '📖 Sirf Step Guide / Code',
        subtitle: 'No build · concise explanation + snippets',
        expandedPromptDetail: `Give a concise step-by-step implementation guide with key code snippets (no full project) for: ${clean}.`,
      },
    ],
  };
}

/**
 * Synchronously marks a clarification card as submitted (`Preferences Submitted`),
 * replaces its placeholder prompt text with `Building <option>...`, and returns the exact
 * resolved build prompt so React batching can never drop or delay launching the builder.
 */
export function submitClarificationSelection(
  threads: ChatThread[],
  messageId: string,
  option: ClarificationOption
): {
  nextThreads: ChatThread[];
  buildPrompt: string | null;
} {
  let buildPrompt: string | null = null;
  for (const t of threads) {
    const targetMsg = t.messages.find((m) => m.id === messageId);
    if (targetMsg?.clarificationCard) {
      if (targetMsg.clarificationCard.selectedOptionId) {
        return { nextThreads: threads, buildPrompt: null };
      }
      buildPrompt = `${targetMsg.clarificationCard.originalPrompt}\n\nSelected Option: ${option.title} — ${option.expandedPromptDetail}`;
      break;
    }
  }

  if (!buildPrompt) {
    return { nextThreads: threads, buildPrompt: null };
  }

  const nextThreads = threads.map((t) => ({
    ...t,
    messages: t.messages.map((m) =>
      m.id === messageId && m.clarificationCard
        ? {
            ...m,
            content: `Building ${option.title}...`,
            clarificationCard: {
              ...m.clarificationCard,
              selectedOptionId: option.id,
              selectedLabel: option.title,
            },
          }
        : m
    ),
  }));

  return { nextThreads, buildPrompt };
}

export function buildTutorSystemPrompt(): string {
  return [
    'You are Clone X Pro AI Mentor — a warm, patient ChatGPT/Gemini-style teacher.',
    'Reply in the exact language & tone of the user (Hindi, Hinglish, or English).',
    'Format EVERY step-by-step guide clearly with numbered headings like:',
    '### Step 1: <Short Action Title>',
    '<1-2 simple friendly sentences explaining what to tap or type>',
    'Link: https://... (when an official webpage helps)',
    'Command: `exact command or value` (when a command or text needs copying)',
    'Avoid scary jargon without explaining it simply.',
  ].join('\n');
}

export function buildVideoTimelinePromptAddon(videos: VideoAttachment[]): string {
  if (!videos.length) return '';
  const summary = videos
    .map((v) => {
      const stampList = v.frames.map((f) => `[${f.timestampLabel}]`).join(', ');
      return `Video "${v.name}" (${v.durationSec}s, ${v.frames.length} key frames at ${stampList})`;
    })
    .join('; ');

  return `\n[Video Analysis Instructions]\nAttached media includes extracted timestamped video frames: ${summary}.\nProvide:\n1. Timeline breakdown using [MM:SS] timestamps showing what happens in each segment.\n2. Exact screen/UI or runtime error spotted.\n3. Clear next steps or ready-to-apply code fix.`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildGuideStepDiagramSvg(params: {
  stepNumber: number;
  title: string;
  actionUrl?: string;
  copyCommand?: string;
}): string {
  const shortTitle = escapeXml(params.title.slice(0, 34));
  const actionLabel = escapeXml(
    params.actionUrl
      ? params.actionUrl.replace(/^https?:\/\//, '').slice(0, 30)
      : params.copyCommand
        ? params.copyCommand.slice(0, 28)
        : `Tap "${params.title.slice(0, 18)}"`
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 116" width="100%" height="116" role="img" aria-label="Step ${params.stepNumber} visual diagram">
  <rect x="2" y="2" width="356" height="112" rx="12" fill="#0d1320" stroke="#24324d" stroke-width="1.5"/>
  <rect x="14" y="12" width="56" height="20" rx="10" fill="#10b981" fill-opacity="0.18" stroke="#10b981" stroke-opacity="0.5"/>
  <text x="42" y="26" text-anchor="middle" fill="#34d399" font-size="10.5" font-weight="700" font-family="system-ui,sans-serif">STEP ${params.stepNumber}</text>
  <text x="80" y="26" fill="#e2e8f0" font-size="11.5" font-weight="600" font-family="system-ui,sans-serif">${shortTitle}</text>
  <rect x="14" y="44" width="214" height="54" rx="9" fill="#141d2e" stroke="#334155"/>
  <circle cx="28" cy="56" r="3" fill="#ef4444"/><circle cx="38" cy="56" r="3" fill="#f59e0b"/><circle cx="48" cy="56" r="3" fill="#10b981"/>
  <rect x="24" y="67" width="194" height="22" rx="6" fill="#090d16" stroke="#38bdf8" stroke-opacity="0.5"/>
  <text x="32" y="81" fill="#7dd3fc" font-size="10" font-family="monospace">${actionLabel}</text>
  <path d="M236 74 L268 74 M262 68 L270 74 L262 80" stroke="#38bdf8" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="276" y="54" width="70" height="38" rx="9" fill="#38bdf8"/>
  <text x="311" y="77" text-anchor="middle" fill="#08101c" font-size="11" font-weight="800" font-family="system-ui,sans-serif">TAP / DO</text>
</svg>`;
}

export function parseGuideStepsFromReply(replyText: string, originalQuestion: string): GuideStep[] {
  const clean = replyText.trim();
  if (!clean) return [];

  const headingMatches = [
    ...clean.matchAll(/(?:^|\n)(?:#{1,4}\s*|\*{0,2})Step\s*(\d+)\s*[:.-]\s*([^\n*]+)\*{0,2}/gi),
  ];

  const blocks: Array<{ num: number; title: string; body: string }> = [];
  if (headingMatches.length > 0) {
    for (let i = 0; i < headingMatches.length; i++) {
      const m = headingMatches[i];
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < headingMatches.length ? headingMatches[i + 1].index ?? clean.length : clean.length;
      blocks.push({
        num: parseInt(m[1], 10) || i + 1,
        title: m[2].trim(),
        body: clean.slice(start, end).trim(),
      });
    }
  } else {
    // Parse standard numbered lists (1. ..., 2. ...)
    const numbered = clean
      .split(/\n(?=\d+\.\s+)/)
      .map((s) => s.trim())
      .filter((s) => /^\d+\.\s+/.test(s));
    if (numbered.length >= 2) {
      numbered.slice(0, 7).forEach((chunk, idx) => {
        const firstLineEnd = chunk.indexOf('\n');
        const firstLine = (firstLineEnd === -1 ? chunk : chunk.slice(0, firstLineEnd)).replace(
          /^\d+\.\s*/,
          ''
        );
        const rest = firstLineEnd === -1 ? '' : chunk.slice(firstLineEnd + 1).trim();
        blocks.push({
          num: idx + 1,
          title: firstLine.replace(/\*\*/g, '').slice(0, 64),
          body: rest || firstLine,
        });
      });
    }
  }

  // Known quick-link fallbacks when user asks about common setup tasks
  const knownLinks: Array<{ test: RegExp; url: string; label: string }> = [
    { test: /github\.com\/signup|github account|sign up/, url: 'https://github.com/signup', label: 'Open GitHub Signup' },
    { test: /pat|personal access token|settings\/tokens/, url: 'https://github.com/settings/tokens', label: 'Open GitHub Tokens' },
    { test: /railway\.app|railway deploy/, url: 'https://railway.app/new', label: 'Open Railway Dashboard' },
    { test: /play console|play\.google\.com|play store/, url: 'https://play.google.com/console', label: 'Open Play Console' },
    { test: /aistudio\.google|gemini api/, url: 'https://aistudio.google.com/apikey', label: 'Open AI Studio Keys' },
  ];

  return blocks.slice(0, 8).map((b, idx) => {
    const urlMatch = b.body.match(/https?:\/\/[^\s)>"'`]+/i);
    const searchSpace =
      idx === 0
        ? `${b.title} ${b.body} ${originalQuestion}`.toLowerCase()
        : `${b.title} ${b.body}`.toLowerCase();
    const matchedKnown = knownLinks.find((k) => k.test.test(searchSpace));
    const actionUrl = urlMatch?.[0] || matchedKnown?.url;
    const actionLabel = matchedKnown?.label || (actionUrl ? 'Open Link' : undefined);
    const codeMatch = b.body.match(/`([^`\n]{3,90})`/);
    const copyCommand = codeMatch?.[1];
    const instruction = b.body
      .replace(/https?:\/\/[^\s)>"'`]+/gi, '')
      .replace(/\*\*/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);

    return {
      stepNumber: b.num,
      title: b.title,
      instruction: instruction || b.title,
      actionUrl,
      actionLabel,
      copyCommand,
      visualDiagramSvg: buildGuideStepDiagramSvg({
        stepNumber: b.num,
        title: b.title,
        actionUrl,
        copyCommand,
      }),
      done: false,
    };
  });
}

export function pickBestVisionProvider(params: {
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  primaryProviderId: string;
  primaryModelId: string;
}): { providerId: string; modelId: string } {
  const { providersById, configs, primaryProviderId, primaryModelId } = params;

  const primary = providersById[primaryProviderId];
  const primaryModelMeta = primary?.models.find((m) => m.id === primaryModelId);
  if (primaryModelMeta?.vision || /gemini|vl|vision|gpt-4o|claude-3|claude-4|llama-4/i.test(primaryModelId)) {
    return { providerId: primaryProviderId, modelId: primaryModelId };
  }

  // Vision failover priority: Gemini -> OpenRouter Free Vision -> Hugging Face Router VL
  const visionPriority: Array<{ id: string; preferredModel: string }> = [
    { id: 'google', preferredModel: 'gemini-2.5-flash' },
    { id: 'openrouter', preferredModel: 'google/gemini-2.0-flash-exp:free' },
    { id: 'huggingface', preferredModel: 'Qwen/Qwen2.5-VL-7B-Instruct:fastest' },
  ];

  for (const item of visionPriority) {
    const provider = providersById[item.id];
    const cfg = configs[item.id];
    if (provider && isProviderConnected(provider, cfg)) {
      const visionModel =
        provider.models.find((m) => m.vision)?.id || item.preferredModel;
      return { providerId: item.id, modelId: visionModel };
    }
  }

  return { providerId: primaryProviderId, modelId: primaryModelId };
}
