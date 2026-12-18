import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ChatMessageView } from '../src/components/ChatMessageView';
import { composeUnifiedAgentSystemPrompt } from '../src/lib/aiTeams';
import { detectPipelineChooser } from '../src/lib/mediaAnalyzer';
import { truncateAtWord } from '../src/lib/textUtils';
import {
  detectSelfUpgradeIntent,
  resolveSelfUpgradeTargetRepo,
  runChatSelfUpgradePipeline,
} from '../src/lib/selfUpgrade';
import { DEFAULT_SETTINGS } from '../src/lib/storage';
import type { GitHubConfig } from '../src/types/ai';

const EMPTY_GITHUB: GitHubConfig = { username: '', repo: '', branch: 'main', token: '' };

describe('Self-upgrading AI app setup guide', () => {
  it('never pre-fills a personal GitHub repo by default', () => {
    expect(resolveSelfUpgradeTargetRepo(EMPTY_GITHUB).slug).toBe('');
    // A user's own project repo is used when configured.
    expect(
      resolveSelfUpgradeTargetRepo({ ...EMPTY_GITHUB, username: 'clientuser', repo: 'my-app' })
        .slug
    ).toBe('clientuser/my-app');
    expect(
      resolveSelfUpgradeTargetRepo({ ...EMPTY_GITHUB, repo: 'my-fork/clone-x-pro' }).slug
    ).toBe('my-fork/clone-x-pro');
    // Explicit self-upgrade repo setting wins over the push repo.
    expect(
      resolveSelfUpgradeTargetRepo(
        { ...EMPTY_GITHUB, username: 'pushowner', repo: 'pushrepo' },
        'selfowner/selfrepo'
      ).slug
    ).toBe('selfowner/selfrepo');
  });

  it('detects self-upgrade intent for natural Hinglish and English phrasings', () => {
    expect(detectSelfUpgradeIntent('app ko khud upgrade karo').isSelfUpgrade).toBe(true);
    expect(detectSelfUpgradeIntent('add a new feature to Clone X Pro').isSelfUpgrade).toBe(true);
    expect(detectSelfUpgradeIntent('Clone X Pro me ek setting add karo').isSelfUpgrade).toBe(true);
    expect(detectSelfUpgradeIntent('khud ko improve karo').isSelfUpgrade).toBe(true);
    expect(detectSelfUpgradeIntent('weather app banao').isSelfUpgrade).toBe(false);
    expect(detectSelfUpgradeIntent('hello kaise ho').isSelfUpgrade).toBe(false);
  });

  it('shows the Web / Flutter / Guide choice card only for ambiguous build ideas', () => {
    const gameCard = detectPipelineChooser('koi mini game banao');
    expect(gameCard).not.toBeNull();
    expect(gameCard!.options.map((o) => o.id)).toEqual(['route:web', 'route:flutter', 'route:guide']);
    expect(gameCard!.options[0].title).toContain('Web App');
    expect(gameCard!.options[1].title).toContain('Flutter App');
    expect(gameCard!.options[2].title).toContain('Step Guide');

    const ideaCard = detectPipelineChooser('ek app idea');
    expect(ideaCard).not.toBeNull();

    // Specific domains or long descriptions skip the chooser.
    expect(detectPipelineChooser('weather app banao')).toBeNull();
    expect(
      detectPipelineChooser(
        'ek dark theme security guard app banao jisme incident list aur filters hon'
      )
    ).toBeNull();
    expect(detectPipelineChooser('hello kaise ho')).toBeNull();
  });

  it('truncates thread titles at word boundaries instead of cutting mid-word', () => {
    const title = truncateAtWord('Ek clean dark-theme Security Guard app banao with alerts', 28);
    expect(title.endsWith('…')).toBe(true);
    expect(title).not.toMatch(/\s…$/);
    expect('Ek clean dark-theme Security Guard'.startsWith(title.replace('…', '').trimEnd())).toBe(
      true
    );
    expect(truncateAtWord('Short title', 48)).toBe('Short title');
  });

  it('returns a needs-pat status (no raw error) when no GitHub PAT is configured', async () => {
    const status = await runChatSelfUpgradePipeline({
      userPrompt: 'fix the 429 failover bug in aiClient.ts',
      githubConfig: EMPTY_GITHUB,
      providersById: {},
      configs: {},
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'pollinations',
      primaryModelId: 'openai',
      signal: new AbortController().signal,
      onUpdateConfig: () => {},
      onStatusUpdate: () => {},
    });
    expect(status.stage).toBe('needs-pat');
    expect(status.kind).toBe('code');
    expect(status.repoSlug).toBe('');
  });

  it('renders the interactive Setup Guide Card with token link, 3 steps and PAT input', () => {
    const html = renderToString(
      createElement(ChatMessageView, {
        message: {
          id: 'm1',
          role: 'assistant',
          content:
            'Code upgrade ke liye GitHub PAT chahiye. Settings → GitHub Auto-Push me token jodein.',
          createdAt: Date.now(),
          selfUpgrade: {
            kind: 'code',
            stage: 'needs-pat',
            stageLabel: 'Personal GitHub PAT needed',
            repoSlug: 'akashtyagi534-tech/clone-x-pro',
          },
        },
        onSaveGitHubPat: () => {},
      })
    );
    expect(html).toContain('https://github.com/settings/tokens');
    expect(html).toContain('Generate new token (classic)');
    expect(html).toContain('repo');
    expect(html).toContain('workflow');
    expect(html).toContain('type="password"');
    expect(html).toContain('Save PAT');
    expect(html).toContain('akashtyagi534-tech/clone-x-pro');
  });

  it('injects self-awareness rules so replies use Clone X Pro architecture, not generic tutorials', () => {
    const prompt = composeUnifiedAgentSystemPrompt({
      baseSystemPrompt: 'You are a helpful assistant.',
      agentProfile: 'chat',
      effortLevel: 'balanced',
      thinkingLevel: 'normal',
      appLanguage: 'en',
    });
    expect(prompt).toContain('App Self-Awareness');
    expect(prompt).toContain('src/lib/aiClient.ts');
    expect(prompt).toContain('src/lib/modelHealing.ts');
    expect(prompt).toContain('Provider Drawer');
    expect(prompt).toContain('repo + workflow');
    expect(prompt).toContain('NEVER answer with generic Python/Node.js/Cloud Console tutorials');
  });
});
