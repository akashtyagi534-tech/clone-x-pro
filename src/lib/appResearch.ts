import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { executeWithAutoFailover } from './aiClient';
import type { AppSettings, CatalogProvider, ProviderConfig } from '../types/ai';

export interface AppResearchReport {
  appName: string;
  packageName?: string;
  listingTitle?: string;
  listingSummary?: string;
  coreFeatures: string[];
  complaints: string[];
  wishlist: string[];
  betterBlueprint: string[];
  sources: string[];
  aiImproved: boolean;
}

const LISTING_TIMEOUT_MS = 6_000;

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function fetchPublicText(url: string): Promise<string> {
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.get({
        url,
        connectTimeout: LISTING_TIMEOUT_MS,
        readTimeout: LISTING_TIMEOUT_MS,
        headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) CloneXPro/Research' },
      });
      return res.status < 400 && typeof res.data === 'string' ? res.data : '';
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LISTING_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal });
      return res.ok ? await res.text() : '';
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return '';
  }
}

function extractListingInfo(html: string): { title?: string; summary?: string } {
  if (!html) return {};
  const title =
    /<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i.exec(html)?.[1] ||
    /<title>([^<]+)<\/title>/i.exec(html)?.[1];
  const summary =
    /<meta[^>]+(?:property|name)="(?:og|twitter):description"[^>]+content="([^"]+)"/i.exec(
      html
    )?.[1] ||
    /<meta[^>]+name="description"[^>]+content="([^"]+)"/i.exec(html)?.[1];
  return {
    title: title ? decodeEntities(title).trim() : undefined,
    summary: summary ? decodeEntities(summary).trim() : undefined,
  };
}

function parseResearchJson(raw: string): Partial<AppResearchReport> | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Partial<AppResearchReport>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function cleanList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const list = value
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().slice(0, 180))
    .slice(0, 6);
  return list.length > 0 ? list : fallback;
}

/**
 * "Play Store Research & Review Intelligence" agent.
 * Tries the public Play Store listing, then an AI research pass over the model's knowledge,
 * and always returns a usable Better App Blueprint so the rebuild pipeline never stops.
 */
export async function researchAppForRebuild(params: {
  appName: string;
  packageName?: string;
  notes?: string;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  onUpdateConfig: (providerId: string, updater: (prev: ProviderConfig) => ProviderConfig) => void;
  onModelAutoSwitched?: (providerId: string, modelId: string) => void;
  signal?: AbortSignal;
}): Promise<AppResearchReport> {
  const { appName, packageName, notes } = params;
  const sources: string[] = [];

  let listingTitle: string | undefined;
  let listingSummary: string | undefined;
  if (packageName?.trim()) {
    const html = await fetchPublicText(
      `https://play.google.com/store/apps/details?id=${encodeURIComponent(
        packageName.trim()
      )}&hl=en&gl=US`
    );
    const info = extractListingInfo(html);
    listingTitle = info.title;
    listingSummary = info.summary;
    if (listingTitle || listingSummary) sources.push('Play Store listing');
    else sources.push('Play Store listing blocked → AI knowledge');
  } else {
    sources.push('AI knowledge');
  }

  const aiPrompt = [
    `App: ${appName}${packageName ? ` (package ${packageName})` : ''}`,
    listingTitle ? `Play Store title: ${listingTitle}` : '',
    listingSummary ? `Play Store summary: ${listingSummary}` : '',
    notes?.trim() ? `User notes: ${notes.trim().slice(0, 600)}` : '',
    '',
    'Research this app as a product analyst:',
    '1. coreFeatures: what the app must do.',
    '2. complaints: the most common 1-3 star review complaints (ads, slow UI, paywall, lag, confusion...).',
    '3. wishlist: features users keep asking for.',
    '4. betterBlueprint: concrete improvements a rebuilt version should ship that directly fix the complaints (e.g., ad-free clean UI, fast offline mode, modern dark/neon theme).',
    '',
    'Return ONLY strict JSON:',
    '{"coreFeatures":["..."],"complaints":["..."],"wishlist":["..."],"betterBlueprint":["..."]}',
    'Each array: 3-6 short items, no markdown, no code fences.',
  ]
    .filter(Boolean)
    .join('\n');

  let coreFeatures: string[] = [];
  let complaints: string[] = [];
  let wishlist: string[] = [];
  let betterBlueprint: string[] = [];
  let aiImproved = false;

  try {
    const aiRes = await executeWithAutoFailover({
      providersById: params.providersById,
      configs: params.configs,
      settings: params.settings,
      primaryProviderId: params.primaryProviderId,
      primaryModelId: params.primaryModelId,
      messages: [
        {
          id: `research_${Date.now()}`,
          role: 'user',
          content: aiPrompt,
          createdAt: Date.now(),
        },
      ],
      systemPromptOverride:
        'You are a Play Store product researcher. Be concrete and concise. Output strict JSON only.',
      signal: params.signal || new AbortController().signal,
      onUpdateConfig: params.onUpdateConfig,
      onModelAutoSwitched: params.onModelAutoSwitched,
      onProgress: () => {},
    });
    const parsed = parseResearchJson(aiRes.content);
    if (parsed) {
      coreFeatures = cleanList(parsed.coreFeatures, []);
      complaints = cleanList(parsed.complaints, []);
      wishlist = cleanList(parsed.wishlist, []);
      betterBlueprint = cleanList(parsed.betterBlueprint, []);
      aiImproved =
        coreFeatures.length + complaints.length + wishlist.length + betterBlueprint.length > 0;
      if (aiImproved) sources.push('AI review synthesis');
    }
  } catch {
    sources.push('AI research busy → heuristic blueprint');
  }

  // Never stop the pipeline: fill anything the AI could not provide.
  coreFeatures =
    coreFeatures.length > 0
      ? coreFeatures
      : [listingSummary?.slice(0, 150) || `${appName} ke core user flows`];
  complaints =
    complaints.length > 0
      ? complaints
      : ['Ads / clutter', 'Slow UI or lag', 'Paywall confusion'];
  wishlist =
    wishlist.length > 0 ? wishlist : ['Ad-free experience', 'Offline mode', 'Modern theme'];
  betterBlueprint =
    betterBlueprint.length > 0
      ? betterBlueprint
      : ['Ad-free clean UI', 'Fast offline-first mode', 'Modern dark/neon theme'];

  return {
    appName,
    packageName,
    listingTitle,
    listingSummary,
    coreFeatures,
    complaints,
    wishlist,
    betterBlueprint,
    sources,
    aiImproved,
  };
}

/** Formats the research into an instruction block for the rebuild pipeline. */
export function formatResearchForBuild(report: AppResearchReport): string {
  return [
    `## Better App Blueprint (researched from ${report.sources.join(' + ')})`,
    report.packageName ? `- Original package: ${report.packageName}` : '',
    report.listingSummary ? `- Play Store summary: ${report.listingSummary}` : '',
    `- Core features: ${report.coreFeatures.join('; ')}`,
    `- Top user complaints to SOLVE: ${report.complaints.join('; ')}`,
    `- User wishlist to ADD: ${report.wishlist.join('; ')}`,
    `- Ship these improvements: ${report.betterBlueprint.join('; ')}`,
    `Build a better, cleaner, faster version that fixes every complaint above.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Instruction block for skipping intro/onboarding/splash screens. */
export function formatEntryFlowInstruction(instruction: string): string {
  const clean = instruction.trim();
  if (!clean) return '';
  return [
    `## Entry Flow Modifier (MUST follow)`,
    `- User instruction: "${clean}"`,
    `- Inspect the routing/entry files (index.html, App.tsx, main.dart, routes files).`,
    `- Remove or bypass the unwanted splash / onboarding / gate screen and set the initial route to the requested screen (Login or Home).`,
    `- Clean up broken imports, unused event listeners and dead buttons so the app opens directly on the target screen with zero errors.`,
  ].join('\n');
}
