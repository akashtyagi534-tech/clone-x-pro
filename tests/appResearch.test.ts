import { afterEach, describe, expect, it } from 'vitest';
import {
  formatEntryFlowInstruction,
  formatResearchForBuild,
  researchAppForRebuild,
} from '../src/lib/appResearch';
import { clearAllRouteCooldowns } from '../src/lib/aiClient';
import { DEFAULT_SETTINGS } from '../src/lib/storage';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearAllRouteCooldowns();
});

describe('Play Store Research & Review Intelligence', () => {
  it('formats the researched blueprint for the rebuild prompt', () => {
    const text = formatResearchForBuild({
      appName: 'Chess',
      packageName: 'com.chess',
      coreFeatures: ['Play chess online', 'Puzzles'],
      complaints: ['Too many ads', 'Laggy board'],
      wishlist: ['Offline mode', 'Dark theme'],
      betterBlueprint: ['Ad-free clean UI', 'Offline-first engine'],
      sources: ['AI knowledge'],
      aiImproved: true,
    });
    expect(text).toContain('Better App Blueprint');
    expect(text).toContain('com.chess');
    expect(text).toContain('Too many ads');
    expect(text).toContain('Offline-first engine');
  });

  it('formats entry-flow instructions and ignores empty ones', () => {
    expect(formatEntryFlowInstruction('   ')).toBe('');
    const text = formatEntryFlowInstruction('splash hata do, seedha Login se start karo');
    expect(text).toContain('Entry Flow Modifier');
    expect(text).toContain('splash hata do');
    expect(text).toContain('Login');
    expect(text).toContain('dead buttons');
  });

  it('never stops the pipeline: returns a complete heuristic blueprint when AI/network fail', async () => {
    globalThis.fetch = (async () => new Response('', { status: 503 })) as typeof fetch;
    const report = await researchAppForRebuild({
      appName: 'Chess',
      packageName: 'com.chess',
      providersById: {},
      configs: {},
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'pollinations',
      primaryModelId: 'openai',
      onUpdateConfig: () => {},
    });
    expect(report.appName).toBe('Chess');
    expect(report.packageName).toBe('com.chess');
    expect(report.coreFeatures.length).toBeGreaterThan(0);
    expect(report.complaints.length).toBeGreaterThan(0);
    expect(report.wishlist.length).toBeGreaterThan(0);
    expect(report.betterBlueprint.length).toBeGreaterThan(0);
    expect(report.sources.length).toBeGreaterThan(0);
  });
});
