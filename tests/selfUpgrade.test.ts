import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ChatMessageView } from '../src/components/ChatMessageView';
import { clearAllRouteCooldowns } from '../src/lib/aiClient';
import {
  applySurgicalSearchReplacePatches,
  detectSelfUpgradeIntent,
  extractCustomThemeFromPrompt,
  parseSearchReplaceBlocks,
  runChatSelfUpgradePipeline,
  selectRelevantRepoFiles,
  validateThemeCssVars,
} from '../src/lib/selfUpgrade';
import { DEFAULT_PROVIDER_CONFIGS, DEFAULT_SETTINGS } from '../src/lib/storage';
import type { CatalogProvider, ProviderConfig, SelfUpgradeStatus } from '../src/types/ai';

const catalogPath = path.resolve(process.cwd(), 'public/catalog.json');
const catalogData = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
  providers: CatalogProvider[];
};

function toBase64Utf8(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

describe('Chat-Driven Self-Upgrade Engine', () => {
  it('detects Hinglish & English self-upgrade intents accurately for both theme and code', () => {
    expect(detectSelfUpgradeIntent('apne andar dark crimson theme add karo')).toEqual({
      isSelfUpgrade: true,
      kind: 'theme',
    });
    expect(detectSelfUpgradeIntent('khud ke andar voice equalizer feature add karo')).toEqual({
      isSelfUpgrade: true,
      kind: 'code',
    });
    expect(detectSelfUpgradeIntent('khud ko update karo and apna code fix karo')).toEqual({
      isSelfUpgrade: true,
      kind: 'code',
    });
    expect(detectSelfUpgradeIntent('add this theme to yourself #090612 #ff007f')).toEqual({
      isSelfUpgrade: true,
      kind: 'theme',
    });
    expect(detectSelfUpgradeIntent('modify yourself to update your own UI footer')).toEqual({
      isSelfUpgrade: true,
      kind: 'code',
    });
    expect(detectSelfUpgradeIntent('Mujhe ek dukan ka bill app chahiye').isSelfUpgrade).toBe(false);
    expect(detectSelfUpgradeIntent('GitHub account kaise banaye?').isSelfUpgrade).toBe(false);
  });

  it('extracts and strictly validates CSS variables for zero-rebuild theme hot-apply', () => {
    const pinkTheme = extractCustomThemeFromPrompt('khud ke andar gulabi pink theme lagao');
    const pinkValid = validateThemeCssVars(pinkTheme.cssVars);
    expect(pinkValid.ok).toBe(true);
    expect(pinkValid.normalized['--bg-canvas']).toMatch(/^#[0-9a-f]{6}$/);
    expect(pinkValid.normalized['--bg-panel']).toMatch(/^#[0-9a-f]{6}$/);
    expect(pinkValid.normalized['--border-subtle']).toMatch(/^#[0-9a-f]{6}$/);
    expect(pinkValid.normalized['--accent-primary']).toBe('#f472b6');
    expect(pinkValid.normalized['--accent-secondary']).toMatch(/^#[0-9a-f]{6}$/);
    expect(pinkValid.normalized['--text-primary']).toMatch(/^#[0-9a-f]{6}$/);
    expect(pinkValid.normalized['--text-muted']).toMatch(/^#[0-9a-f]{6}$/);

    const hexTheme = extractCustomThemeFromPrompt(
      'add this theme to yourself --bg-canvas: #090612 --accent-primary: #ff007f'
    );
    expect(hexTheme.cssVars['--bg-canvas']).toBe('#090612');
    expect(hexTheme.cssVars['--accent-primary']).toBe('#ff007f');

    const invalidCheck = validateThemeCssVars({
      '--bg-canvas': 'not-a-color',
      '--bg-panel': '#12161f',
      '--border-subtle': '#1e2433',
      '--accent-primary': '#38bdf8',
      '--accent-secondary': '#10b981',
      '--text-primary': '#f8fafc',
      '--text-muted': '#64748b',
    });
    expect(invalidCheck.ok).toBe(false);
    expect(invalidCheck.error).toContain('--bg-canvas');
  }, 15_000);

  it('applies valid surgical SEARCH/REPLACE patches and rejects non-matching or wiping patches', () => {
    const sampleFiles: Record<string, string> = {
      'src/App.tsx': [
        "import { useState } from 'react';",
        'export function App() {',
        '  const version = "6.7.0";',
        '  return <div>{version}</div>;',
        '}',
        '// ' + 'x'.repeat(700),
      ].join('\n'),
    };

    const validReply = `Here is the surgical patch:
FILE: src/App.tsx
<<<<<<< SEARCH
  const version = "6.7.0";
=======
  const version = "6.7.0-self";
>>>>>>> REPLACE
`;
    const blocks = parseSearchReplaceBlocks(validReply);
    expect(blocks.length).toBe(1);
    const applied = applySurgicalSearchReplacePatches({
      originalFiles: sampleFiles,
      blocks,
    });
    expect(applied.updatedFiles['src/App.tsx']).toContain('6.7.0-self');
    expect(applied.diffs[0].path).toBe('src/App.tsx');
    expect(applied.diffs[0].lines.some((l) => l.type === 'remove')).toBe(true);
    expect(applied.diffs[0].lines.some((l) => l.type === 'add')).toBe(true);

    // Reject non-matching verbatim SEARCH block
    expect(() =>
      applySurgicalSearchReplacePatches({
        originalFiles: sampleFiles,
        blocks: [{ filePath: 'src/App.tsx', search: 'nonExistentLine()', replace: 'x()' }],
      })
    ).toThrow(/did not match/i);

    // Reject empty SEARCH block
    expect(() =>
      applySurgicalSearchReplacePatches({
        originalFiles: sampleFiles,
        blocks: [{ filePath: 'src/App.tsx', search: '   ', replace: 'x()' }],
      })
    ).toThrow(/empty SEARCH/i);

    // Reject unknown files outside fetched repo context
    expect(() =>
      applySurgicalSearchReplacePatches({
        originalFiles: sampleFiles,
        blocks: [{ filePath: 'src/Unknown.tsx', search: 'a', replace: 'b' }],
      })
    ).toThrow(/not in fetched repository context/i);

    // Anti-wipe guardrail (>80% deletion rejected)
    expect(() =>
      applySurgicalSearchReplacePatches({
        originalFiles: sampleFiles,
        blocks: [{ filePath: 'src/App.tsx', search: sampleFiles['src/App.tsx'], replace: '' }],
      })
    ).toThrow(/anti-wipe guardrail/i);
  }, 15_000);

  it('rejects missing PAT or missing repo/workflow PAT scopes during pre-flight', async () => {
    const providersById: Record<string, CatalogProvider> = {
      google: catalogData.providers.find((p) => p.id === 'google')!,
    };

    // 1. Missing token
    await expect(
      runChatSelfUpgradePipeline({
        userPrompt: 'khud ko update karo',
        githubConfig: { username: 'akashtyagi534-tech', repo: 'clone-x-pro', branch: 'main', token: '' },
        providersById,
        configs: DEFAULT_PROVIDER_CONFIGS,
        settings: { ...DEFAULT_SETTINGS, useFreeBuiltInMode: false },
        primaryProviderId: 'google',
        primaryModelId: 'gemini-2.5-flash',
        signal: new AbortController().signal,
        onUpdateConfig: () => {},
        onStatusUpdate: () => {},
      })
    ).rejects.toThrow(/GitHub PAT missing/i);

    // 2. Token missing workflow scope
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ login: 'akashtyagi534-tech' }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'x-oauth-scopes': 'repo',
        },
      })) as typeof fetch;

    try {
      await expect(
        runChatSelfUpgradePipeline({
          userPrompt: 'khud ko update karo',
          githubConfig: {
            username: 'akashtyagi534-tech',
            repo: 'clone-x-pro',
            branch: 'main',
            token: 'ghp_only_repo',
          },
          providersById,
          configs: DEFAULT_PROVIDER_CONFIGS,
          settings: { ...DEFAULT_SETTINGS, useFreeBuiltInMode: false },
          primaryProviderId: 'google',
          primaryModelId: 'gemini-2.5-flash',
          signal: new AbortController().signal,
          onUpdateConfig: () => {},
          onStatusUpdate: () => {},
        })
      ).rejects.toThrow(/missing required scopes \(workflow\)/i);
    } finally {
      globalThis.fetch = originalFetch;
    }
  }, 15_000);

  it('executes full branch -> commit -> failing CI -> auto-heal -> passing CI -> merge -> APK release flow', async () => {
    clearAllRouteCooldowns();
    const originalFetch = globalThis.fetch;

    const repoFileContent = [
      'export const BANNER_TITLE = "Clone X Pro";',
      'export function bannerText() {',
      '  return BANNER_TITLE;',
      '}',
    ].join('\n');

    let aiCallCount = 0;
    let branchCommitCount = 0;
    let dispatchCount = 0;
    let createdBranchRef = '';
    let mergeBase = '';
    const savedCheckpoints: string[] = [];
    const seenStages: SelfUpgradeStatus['stage'][] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();

      if (url.includes('pollinations.ai/models')) {
        return new Response(
          JSON.stringify([{ name: 'openai', output_modalities: ['text'], aliases: ['openai'] }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Gemini AI endpoint mock: call #1 introduces TS typo fixed in heal #2
      if (url.includes('generativelanguage.googleapis.com')) {
        aiCallCount++;
        const patchText =
          aiCallCount === 1
            ? `FILE: src/App.tsx
<<<<<<< SEARCH
  return BANNER_TITLE;
=======
  return BANNER_TYPO_MISSING;
>>>>>>> REPLACE`
            : `FILE: src/App.tsx
<<<<<<< SEARCH
  return BANNER_TYPO_MISSING;
=======
  return "Clone X Pro Upgraded";
>>>>>>> REPLACE`;
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: patchText }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/user')) {
        return new Response(JSON.stringify({ login: 'akashtyagi534-tech' }), {
          status: 200,
          headers: { 'x-oauth-scopes': 'repo, workflow' },
        });
      }
      if (url.endsWith('/repos/akashtyagi534-tech/clone-x-pro')) {
        return new Response(
          JSON.stringify({
            full_name: 'akashtyagi534-tech/clone-x-pro',
            permissions: { push: true },
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/actions/workflows/build-apk.yml')) {
        return new Response(JSON.stringify({ id: 999 }), { status: 200 });
      }
      if (url.includes('/git/trees/main?recursive=1')) {
        return new Response(
          JSON.stringify({
            sha: 'tree_main_0',
            tree: [
              { path: 'src/App.tsx', type: 'blob' },
              { path: 'src/lib/themes.ts', type: 'blob' },
              { path: '.github/workflows/build-apk.yml', type: 'blob' },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'sha_main_head' } }), { status: 200 });
      }
      if (url.includes('/git/commits/sha_main_head')) {
        return new Response(JSON.stringify({ tree: { sha: 'tree_main_0' } }), { status: 200 });
      }
      if (url.includes('/contents/src/App.tsx')) {
        return new Response(
          JSON.stringify({ content: toBase64Utf8(repoFileContent), encoding: 'base64' }),
          { status: 200 }
        );
      }
      if (url.endsWith('/git/refs') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as { ref: string };
        createdBranchRef = body.ref;
        return new Response(JSON.stringify({ ref: body.ref }), { status: 201 });
      }
      if (url.endsWith('/git/blobs') && method === 'POST') {
        return new Response(JSON.stringify({ sha: `blob_${branchCommitCount}` }), { status: 201 });
      }
      if (url.endsWith('/git/trees') && method === 'POST') {
        return new Response(JSON.stringify({ sha: `tree_${branchCommitCount + 1}` }), { status: 201 });
      }
      if (url.endsWith('/git/commits') && method === 'POST') {
        branchCommitCount++;
        return new Response(JSON.stringify({ sha: `sha_branch_${branchCommitCount}` }), { status: 201 });
      }
      if (url.includes('/git/refs/heads/self-upgrade') && method === 'PATCH') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith('/dispatches') && method === 'POST') {
        dispatchCount++;
        return new Response(null, { status: 204 });
      }
      if (url.includes('/actions/runs?branch=')) {
        const isFirstRun = dispatchCount === 1;
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: isFirstRun ? 1001 : 1002,
                status: 'completed',
                conclusion: isFirstRun ? 'failure' : 'success',
                head_sha: `sha_branch_${branchCommitCount}`,
                html_url: `https://github.com/akashtyagi534-tech/clone-x-pro/actions/runs/${isFirstRun ? 1001 : 1002}`,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/actions/runs/1001/jobs')) {
        return new Response(
          JSON.stringify({
            jobs: [{ id: 2001, name: 'build-apk', conclusion: 'failure', steps: [] }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/actions/jobs/2001/logs')) {
        return new Response('src/App.tsx(3,10): error TS2304: Cannot find name BANNER_TYPO_MISSING', {
          status: 200,
        });
      }
      if (url.endsWith('/merges') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as { base?: string };
        mergeBase = body.base || '';
        return new Response(JSON.stringify({ sha: 'sha_merged_main_99' }), { status: 201 });
      }
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            assets: [
              {
                name: 'CloneXPro-v6.7.0.apk',
                browser_download_url:
                  'https://github.com/akashtyagi534-tech/clone-x-pro/releases/download/v6.7.0/CloneXPro-v6.7.0.apk',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    try {
      const providersById: Record<string, CatalogProvider> = {
        google: catalogData.providers.find((p) => p.id === 'google')!,
      };
      const configs: Record<string, ProviderConfig> = {
        google: {
          providerId: 'google',
          authMode: 'key',
          keys: [{ id: 'g1', label: 'Gem', key: 'AIzaMock', enabled: true, requestsCount: 0 }],
          rotationMode: 'failover',
          roundRobinIndex: 0,
          selectedModelId: 'gemini-2.5-flash',
        },
      };

      const selected = selectRelevantRepoFiles(
        ['src/App.tsx', 'src/lib/themes.ts', 'src/lib/voice.ts'],
        'apna code update karo in App banner',
        2
      );
      expect(selected).toContain('src/App.tsx');

      const finalStatus = await runChatSelfUpgradePipeline({
        userPrompt: 'khud ke andar banner text update karo',
        githubConfig: {
          username: 'akashtyagi534-tech',
          repo: 'clone-x-pro',
          branch: 'main',
          token: 'ghp_valid_repo_workflow',
        },
        providersById,
        configs,
        settings: { ...DEFAULT_SETTINGS, useFreeBuiltInMode: false },
        primaryProviderId: 'google',
        primaryModelId: 'gemini-2.5-flash',
        signal: new AbortController().signal,
        pollIntervalMs: 1,
        maxPollCycles: 3,
        onUpdateConfig: () => {},
        onSaveCheckpoint: (lbl) => savedCheckpoints.push(lbl),
        onStatusUpdate: (st) => {
          seenStages.push(st.stage);
        },
      });

      expect(createdBranchRef).toMatch(/^refs\/heads\/self-upgrade\//);
      expect(branchCommitCount).toBe(2); // Initial patch + 1 auto-heal commit
      expect(dispatchCount).toBe(2); // First failed CI + re-triggered CI after heal
      expect(savedCheckpoints.length).toBe(1);
      expect(mergeBase).toBe('main');
      expect(finalStatus.stage).toBe('done');
      expect(finalStatus.mergeCommitSha).toBe('sha_merged_main_99');
      expect(finalStatus.apkDownloadUrl).toContain('CloneXPro-v6.7.0.apk');
      expect(seenStages).toContain('healing');

      // Render inline chat bubble diff & download link cleanly
      const html = renderToString(
        createElement(ChatMessageView, {
          message: {
            id: 'su_msg',
            role: 'assistant',
            content: 'Self-upgrade done.',
            selfUpgrade: finalStatus,
            createdAt: 1,
          },
        })
      );
      expect(html).toContain('Self-Upgrade Pipeline');
      expect(html).toContain('Checkpoint saved');
      expect(html).toContain('Download Self-Upgraded APK');
      expect(html).toContain('Clone X Pro Upgraded');
    } finally {
      globalThis.fetch = originalFetch;
      clearAllRouteCooldowns();
    }
  }, 15_000);
});
