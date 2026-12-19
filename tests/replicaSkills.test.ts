import { afterEach, describe, expect, it } from 'vitest';
import { clearAllRouteCooldowns } from '../src/lib/aiClient';
import { runReplicaSkillPipeline } from '../src/lib/replicaPipeline';
import {
  REPLICA_SKILL_IDS,
  buildReplicaSkillSystemPrompt,
  detectReplicaIntent,
  detectReplicaSlashCommand,
  getReplicaSkill,
  listReplicaSkillFiles,
  loadReplicaSkills,
} from '../src/skills/replicaLoader';
import { DEFAULT_SETTINGS } from '../src/lib/storage';
import type { CatalogProvider, ProviderConfig } from '../src/types/ai';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearAllRouteCooldowns();
});

describe('Replica skill pack (imported from akashtyagi534-tech/replica-skill)', () => {
  it('loads all 11 imported skill folders with their real files', () => {
    const skills = loadReplicaSkills();
    expect(skills.map((s) => s.id)).toEqual([...REPLICA_SKILL_IDS]);
    for (const skill of skills) {
      expect(skill.files['SKILL.md'], `${skill.id} SKILL.md`).toBeTruthy();
      expect(skill.instructions.length).toBeGreaterThan(100);
      expect(skill.folder).toBe(`skills/replica/${skill.id}`);
    }
    expect(listReplicaSkillFiles('replica-brand')).toContain('sweep.py');
    expect(Object.keys(getReplicaSkill('replica-recon')!.files)).toContain('features.csv');
    expect(Object.keys(getReplicaSkill('replica-design')!.files)).toContain('tokens.json');
  });

  it('parses /replica-* shortcuts and auto-detects clone/url/attachment intents', () => {
    expect(detectReplicaSlashCommand('/replica-recon chess clone karo')).toEqual({
      skillId: 'replica-recon',
      cleanPrompt: 'chess clone karo',
    });
    expect(detectReplicaSlashCommand('/replica')).toEqual({ skillId: 'all', cleanPrompt: '' });
    expect(detectReplicaSlashCommand('normal message')).toBeNull();

    expect(detectReplicaIntent('Chess ka copy banao')).toBe(true);
    expect(detectReplicaIntent('iska clone bana do')).toBe(true);
    expect(
      detectReplicaIntent(
        'https://play.google.com/store/apps/details?id=com.chess ye app banao'
      )
    ).toBe(true);
    expect(detectReplicaIntent('ye app dekho', 1)).toBe(true);
    expect(detectReplicaIntent('', 1)).toBe(true);
    expect(detectReplicaIntent('is screenshot me kya bug hai', 1)).toBe(false);
    expect(detectReplicaIntent('hello')).toBe(false);
    expect(detectReplicaIntent('fix this bug')).toBe(false);
    expect(detectReplicaIntent('copy this code')).toBe(false);
  });

  it('builds a per-skill system prompt with exact SKILL.md instructions + memory', () => {
    const skill = getReplicaSkill('replica-build')!;
    const prompt = buildReplicaSkillSystemPrompt({
      skill,
      stepNumber: 4,
      totalSteps: 11,
      projectMemory: '# memory',
      previousOutputs: 'recon done',
    });
    expect(prompt).toContain('replica-build');
    expect(prompt).toContain('skills/replica/replica-build');
    expect(prompt).toContain('PROJECT_MEMORY.md');
    expect(prompt).toContain('recon done');
    expect(prompt).toContain(skill.instructions.slice(0, 80));
  });

  it('reports Failed (0/11) and pauses at step 1 on an invalid key', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('pollinations.ai/models')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const provider: CatalogProvider = {
      id: 'testai',
      name: 'Test AI',
      api: 'https://api.testai.example/v1',
      protocol: 'openai',
      authBadges: ['key'],
      authModes: ['key'],
      env: [],
      doc: '',
      freeTier: false,
      models: [{ id: 'test-model', name: 'Test Model', free: false }],
    };
    const config: ProviderConfig = {
      providerId: 'testai',
      authMode: 'key',
      keys: [{ id: 'k1', label: 'Key 1', key: 'sk_invalid', enabled: true, requestsCount: 0 }],
      rotationMode: 'failover',
      roundRobinIndex: 0,
      selectedModelId: 'test-model',
    };

    const result = await runReplicaSkillPipeline({
      userPrompt: 'Chess ka copy banao',
      existingFiles: {},
      providersById: { testai: provider },
      configs: { testai: config },
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'testai',
      primaryModelId: 'test-model',
      signal: new AbortController().signal,
      pacingDelayMs: 0,
      onUpdateConfig: () => {},
      onStepsUpdate: () => {},
      onFilesProduced: () => {},
    });

    expect(result.needsKeyResume).toBe(true);
    expect(result.summary).toContain('Replica Pipeline Failed (0/11 skills)');
    expect(result.summary).toContain('Invalid/Expired API key');
    // Step 1 par pause: baaki 10 skills blind loop me nahi chale.
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].status).toBe('error');
  });

  it('runs all 11 skills sequentially, saves memory and collects generated files', async () => {
    let callCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('pollinations.ai/models')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.testai.example')) {
        callCount += 1;
        const content =
          callCount === 1
            ? [
                'Recon report: chess clone with board, moves and local persistence.',
                '<<<FILE path="index.html">>>',
                `<html><body><h1>Chess</h1><p>${'x'.repeat(150)}</p></body></html>`,
                '<<<END_FILE>>>',
              ].join('\\n')
            : `Skill ${callCount} report done with structured findings.`;
        return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('', { status: 502 });
    }) as typeof fetch;

    const provider: CatalogProvider = {
      id: 'testai',
      name: 'Test AI',
      api: 'https://api.testai.example/v1',
      protocol: 'openai',
      authBadges: ['key'],
      authModes: ['key'],
      env: [],
      doc: '',
      freeTier: false,
      models: [{ id: 'test-model', name: 'Test Model', free: false }],
    };
    const config: ProviderConfig = {
      providerId: 'testai',
      authMode: 'key',
      keys: [{ id: 'k1', label: 'Key 1', key: 'sk_test_live', enabled: true, requestsCount: 0 }],
      rotationMode: 'failover',
      roundRobinIndex: 0,
      selectedModelId: 'test-model',
    };

    const stepNames: string[] = [];
    const produced: string[] = [];
    const result = await runReplicaSkillPipeline({
      userPrompt: 'Chess ka copy banao',
      existingFiles: {},
      providersById: { testai: provider },
      configs: { testai: config },
      settings: DEFAULT_SETTINGS,
      primaryProviderId: 'testai',
      primaryModelId: 'test-model',
      signal: new AbortController().signal,
      pacingDelayMs: 0,
      onUpdateConfig: () => {},
      onStepsUpdate: (steps) => {
        stepNames.length = 0;
        stepNames.push(...steps.map((s) => s.name));
      },
      onFilesProduced: (files) => produced.push(...files.map((f) => f.path)),
    });

    expect(result.steps).toHaveLength(11);
    expect(result.steps.every((st) => st.status === 'done')).toBe(true);
    expect(produced).toContain('index.html');
    expect(produced).toContain('PROJECT_MEMORY.md');
    expect(result.memoryFile.content).toContain('### replica-recon');
    expect(result.memoryFile.content).toContain('### replica-deploy');
    expect(stepNames.join(' ')).toContain('replica-recon');
    expect(stepNames.join(' ')).toContain('replica-deploy');
    expect(callCount).toBe(11);
  }, 30_000);
});
