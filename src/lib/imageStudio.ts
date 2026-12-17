import { isProviderConnected } from './catalog';
import type {
  CatalogProvider,
  GeneratedImageAsset,
  ImagePresetKind,
  ProviderConfig,
} from '../types/ai';

export interface ImageStudioPresetSpec {
  id: ImagePresetKind;
  label: string;
  width: number;
  height: number;
  promptSuffix: string;
}

export const IMAGE_STUDIO_PRESETS: ImageStudioPresetSpec[] = [
  {
    id: 'sprite',
    label: 'Game Sprite / Character',
    width: 512,
    height: 512,
    promptSuffix: 'clean centered 2D mobile game sprite, crisp edges, vibrant colors, dark backdrop',
  },
  {
    id: 'icon',
    label: 'App Icon (Square)',
    width: 512,
    height: 512,
    promptSuffix: 'minimalist modern mobile app icon, vector geometric symbol, dark obsidian & cyan-emerald lighting',
  },
  {
    id: 'banner',
    label: 'Play Store Banner / UI Header',
    width: 1024,
    height: 500,
    promptSuffix: 'sleek wide feature graphic banner for Android Play Store, high contrast, modern gradient',
  },
  {
    id: 'thumbnail',
    label: 'YouTube Thumbnail',
    width: 1024,
    height: 576,
    promptSuffix: 'bold high-CTR YouTube tech app showcase thumbnail composition, vibrant glow, dramatic depth',
  },
  {
    id: 'illustration',
    label: 'Tutorial Walkthrough Diagram',
    width: 800,
    height: 500,
    promptSuffix: 'clean isometric educational UI illustration with clear buttons and pointer highlights',
  },
  {
    id: 'custom',
    label: 'Freeform Artwork',
    width: 768,
    height: 768,
    promptSuffix: 'sharp detailed digital artwork',
  },
];

export function buildAssetTargetPath(
  prompt: string,
  preset: ImagePresetKind,
  ext: 'png' | 'jpg' | 'svg' = 'png'
): string {
  const slug = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'asset';
  const shortId = Math.random().toString(36).slice(2, 6);
  return `assets/images/${preset}_${slug}_${shortId}.${ext}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function renderDeterministicStudioSvgDataUrl(
  prompt: string,
  preset: ImagePresetKind,
  width: number,
  height: number
): string {
  const cleanTitle = (prompt.trim() || 'Clone X Asset')
    .replace(/[<>&"]/g, '')
    .slice(0, 32);
  const badge = preset.toUpperCase();
  const hueA = preset === 'sprite' ? '#f472b6' : preset === 'thumbnail' ? '#ef4444' : '#38bdf8';
  const hueB = preset === 'icon' ? '#10b981' : '#818cf8';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b0d12"/>
      <stop offset="100%" stop-color="#171f33"/>
    </linearGradient>
    <linearGradient id="glow" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${hueA}"/>
      <stop offset="100%" stop-color="${hueB}"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" rx="${Math.round(Math.min(width, height) * 0.08)}" fill="url(#bg)"/>
  <circle cx="${Math.round(width * 0.5)}" cy="${Math.round(height * 0.44)}" r="${Math.round(Math.min(width, height) * 0.25)}" fill="url(#glow)" opacity="0.24"/>
  <circle cx="${Math.round(width * 0.5)}" cy="${Math.round(height * 0.44)}" r="${Math.round(Math.min(width, height) * 0.16)}" fill="none" stroke="url(#glow)" stroke-width="5"/>
  <path d="M${Math.round(width * 0.43)} ${Math.round(height * 0.36)} L${Math.round(width * 0.57)} ${Math.round(height * 0.52)} M${Math.round(width * 0.57)} ${Math.round(height * 0.36)} L${Math.round(width * 0.43)} ${Math.round(height * 0.52)}" stroke="#f8fafc" stroke-width="7" stroke-linecap="round"/>
  <rect x="${Math.round(width * 0.2)}" y="${Math.round(height * 0.72)}" width="${Math.round(width * 0.6)}" height="36" rx="18" fill="#12161f" stroke="${hueA}" stroke-opacity="0.65"/>
  <text x="${Math.round(width * 0.5)}" y="${Math.round(height * 0.72 + 23)}" text-anchor="middle" fill="#e2e8f0" font-size="15" font-weight="700" font-family="system-ui,sans-serif">${cleanTitle}</text>
  <text x="${Math.round(width * 0.5)}" y="${Math.round(height * 0.12)}" text-anchor="middle" fill="${hueA}" font-size="13" font-weight="700" font-family="monospace">${badge} • CLONE X STUDIO</text>
</svg>`;
  const encoded = bytesToBase64(new TextEncoder().encode(svg));
  return `data:image/svg+xml;base64,${encoded}`;
}

export async function generateAiImageAsset(params: {
  prompt: string;
  preset: ImagePresetKind;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  signal?: AbortSignal;
}): Promise<GeneratedImageAsset> {
  const { prompt, preset, providersById, configs, signal } = params;
  const spec = IMAGE_STUDIO_PRESETS.find((p) => p.id === preset) || IMAGE_STUDIO_PRESETS[0];
  const fullPrompt = `${prompt.trim()}, ${spec.promptSuffix}`;

  // 1. Try Hugging Face Inference FLUX.1-schnell if token configured
  const hfCfg = configs.huggingface;
  const hfKey = hfCfg?.keys?.find((k) => k.enabled && k.key.trim())?.key?.trim();
  if (hfKey && isProviderConnected(providersById.huggingface, hfCfg)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 16_000);
      if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });
      const res = await fetch(
        'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${hfKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ inputs: fullPrompt }),
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (res.ok) {
        const ct = res.headers.get('content-type') || 'image/jpeg';
        if (ct.startsWith('image/')) {
          const bytes = new Uint8Array(await res.arrayBuffer());
          const ext = ct.includes('png') ? 'png' : 'jpg';
          return {
            id: `img_gen_${Date.now()}`,
            prompt: prompt.trim(),
            preset,
            dataUrl: `data:${ct};base64,${bytesToBase64(bytes)}`,
            assetPath: buildAssetTargetPath(prompt, preset, ext),
            width: spec.width,
            height: spec.height,
            providerUsed: 'HF FLUX.1-schnell',
          };
        }
      }
    } catch {
      // Fall through cleanly to keyless Pollinations image generator
    }
  }

  // 2. Try Pollinations free keyless image generator
  try {
    const seed = Math.floor(Math.random() * 999999);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16_000);
    if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

    const polUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
      fullPrompt
    )}?width=${spec.width}&height=${spec.height}&nologo=true&seed=${seed}`;

    const res = await fetch(polUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const ct = res.headers.get('content-type') || 'image/jpeg';
      if (ct.startsWith('image/') || !ct.includes('text')) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length > 100) {
          const mime = ct.startsWith('image/') ? ct : 'image/jpeg';
          const ext = mime.includes('png') ? 'png' : 'jpg';
          return {
            id: `img_gen_${Date.now()}`,
            prompt: prompt.trim(),
            preset,
            dataUrl: `data:${mime};base64,${bytesToBase64(bytes)}`,
            assetPath: buildAssetTargetPath(prompt, preset, ext),
            width: spec.width,
            height: spec.height,
            providerUsed: 'Pollinations Image (FREE)',
          };
        }
      }
    }
  } catch {
    // Offline or busy — deterministic SVG fallback guarantees usable asset
  }

  // 3. Offline / guaranteed vector fallback asset
  return {
    id: `img_gen_${Date.now()}`,
    prompt: prompt.trim(),
    preset,
    dataUrl: renderDeterministicStudioSvgDataUrl(prompt, preset, spec.width, spec.height),
    assetPath: buildAssetTargetPath(prompt, preset, 'svg'),
    width: spec.width,
    height: spec.height,
    providerUsed: 'Vector Studio Offline Engine',
  };
}
