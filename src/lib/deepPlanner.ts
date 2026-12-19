import type { GeneratedFile } from '../types/ai';
import { isGamePrompt } from './gameRequirements';
import { validateBuildOutput } from './buildGate';

/**
 * "Deep Brain" planner: turns a request into a concrete requirement checklist and
 * verifies afterwards that the generated files actually satisfy it.
 */

export type RequirementCategory =
  | 'screen'
  | 'data'
  | 'ux'
  | 'audio'
  | 'edge'
  | 'persistence';

export interface RequirementItem {
  id: string;
  label: string;
  category: RequirementCategory;
}

export interface RequirementCheck extends RequirementItem {
  ok: boolean;
  evidence: string;
}

export function buildRequirementChecklist(prompt: string): RequirementItem[] {
  const text = prompt || '';
  const items: RequirementItem[] = [
    { id: 'entry', label: 'Entry file exists and is complete', category: 'screen' },
    { id: 'states', label: 'Empty / loading / error states', category: 'ux' },
    { id: 'persistence', label: 'Persistence (localStorage / IndexedDB / shared_preferences)', category: 'persistence' },
    { id: 'responsive', label: 'Responsive mobile-first layout', category: 'ux' },
    { id: 'no-dead-buttons', label: 'No dead buttons or placeholder handlers', category: 'ux' },
    { id: 'no-todos', label: 'No TODO / omitted code stubs', category: 'edge' },
  ];

  if (isGamePrompt(text)) {
    items.push(
      { id: 'audio', label: 'Web Audio SFX engine (unlocked on tap)', category: 'audio' },
      { id: 'mute', label: 'Persistent mute / unmute toggle', category: 'audio' },
      { id: 'game-loop', label: 'requestAnimationFrame loop with dt clamp', category: 'screen' },
      { id: 'game-states', label: 'MENU / PLAYING / PAUSED / GAME_OVER states', category: 'screen' },
      { id: 'achievements', label: 'Achievements / badges system', category: 'data' },
      { id: 'high-score', label: 'Best score persistence', category: 'persistence' }
    );
  }
  if (/\b(login|sign\s?in|auth|account)\b/i.test(text)) {
    items.push({ id: 'auth', label: 'Login / auth screen', category: 'screen' });
  }
  if (/\b(api|fetch|dashboard|server)\b/i.test(text)) {
    items.push({ id: 'api', label: 'API service with error handling', category: 'data' });
  }
  if (/\b(chat|message)\b/i.test(text)) {
    items.push({ id: 'chat', label: 'Chat message list + input', category: 'screen' });
  }
  return items;
}

const CHECKS: Record<string, (files: Record<string, GeneratedFile>, all: string) => RequirementCheck['ok']> =
  {
    entry: (files) => validateBuildOutput(files).ok,
    states: (_, all) => /loading|isLoading|error|empty[- ]?state|CircularProgressIndicator/i.test(all),
    persistence: (_, all) =>
      /localStorage|indexedDB|shared_preferences|sqflite|hive/i.test(all),
    responsive: (_, all) =>
      /@media|responsive|MediaQuery|LayoutBuilder|safe-area-inset|flex-wrap/i.test(all),
    'no-dead-buttons': (_, all) =>
      !/onClick=\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}|onPressed:\s*\(\)\s*\{\s*\}/i.test(all),
    'no-todos': (_, all) => !/\/\/\s*TODO|\/\*\s*TODO|\.\.\.\s*existing\s+code/i.test(all),
    audio: (_, all) => /AudioContext|CXAudio/.test(all),
    mute: (_, all) => /toggleMute|isMuted|cx_sound_muted/.test(all),
    'game-loop': (_, all) => /requestAnimationFrame/.test(all) && /Math\.min\(\s*0\.05/.test(all),
    'game-states': (_, all) => /GAME_OVER|gameOver/i.test(all) && /PAUSED|paused/i.test(all),
    achievements: (_, all) => /achievement|badge/i.test(all),
    'high-score': (_, all) => /best[-_ ]?score|highScore/i.test(all),
    auth: (_, all) => /login|signIn|auth/i.test(all),
    api: (_, all) => /fetch\(|http\.|axios|dio\./i.test(all),
    chat: (_, all) => /message|chat/i.test(all),
  };

/** Post-generation requirement verification (no stubs, no missing handlers). */
export function verifyRequirementsAgainstFiles(
  items: RequirementItem[],
  files: Record<string, GeneratedFile>
): { ok: boolean; checks: RequirementCheck[]; missing: string[] } {
  const all = Object.values(files)
    .map((f) => f.content || '')
    .join('\n');
  const checks: RequirementCheck[] = items.map((item) => {
    const check = CHECKS[item.id];
    let ok = true;
    if (check) {
      try {
        ok = check(files, all);
      } catch {
        ok = false;
      }
    }
    return { ...item, ok, evidence: ok ? 'found' : 'missing' };
  });
  const missing = checks.filter((c) => !c.ok).map((c) => c.label);
  return { ok: missing.length === 0, checks, missing };
}

/** Compact checklist block injected into planning prompts. */
export function formatChecklistForPrompt(items: RequirementItem[]): string {
  return [
    '## Requirement Checklist (verify every item before finishing)',
    ...items.map((item, idx) => `${idx + 1}. [${item.category}] ${item.label}`),
  ].join('\n');
}
