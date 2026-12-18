import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ChatMessageView } from '../src/components/ChatMessageView';
import { composeUnifiedAgentSystemPrompt } from '../src/lib/aiTeams';
import {
  resolveSelfUpgradeTargetRepo,
  runChatSelfUpgradePipeline,
} from '../src/lib/selfUpgrade';
import { DEFAULT_SETTINGS } from '../src/lib/storage';
import type { GitHubConfig } from '../src/types/ai';

const EMPTY_GITHUB: GitHubConfig = { username: '', repo: '', branch: 'main', token: '' };

describe('Self-upgrading AI app setup guide', () => {
  it('defaults the self-upgrade target repo to akashtyagi534-tech/clone-x-pro', () => {
    expect(resolveSelfUpgradeTargetRepo(EMPTY_GITHUB).slug).toBe(
      'akashtyagi534-tech/clone-x-pro'
    );
    expect(
      resolveSelfUpgradeTargetRepo({ ...EMPTY_GITHUB, repo: 'my-fork/clone-x-pro' }).slug
    ).toBe('my-fork/clone-x-pro');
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
    expect(status.repoSlug).toBe('akashtyagi534-tech/clone-x-pro');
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
