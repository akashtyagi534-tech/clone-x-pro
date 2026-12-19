/// <reference types="vite/client" />

/**
 * Dynamic Replica skill loader.
 * Reads the ACTUAL imported files from `skills/replica/<skill>/` (SKILL.md, prompts,
 * rules, checklists, scripts) instead of guessing from folder names.
 */

export const REPLICA_SKILL_IDS = [
  'replica-recon',
  'replica-architect',
  'replica-design',
  'replica-build',
  'replica-backend',
  'replica-diff',
  'replica-test',
  'replica-entrepreneur',
  'replica-brand',
  'replica-launch',
  'replica-deploy',
] as const;

export type ReplicaSkillId = (typeof REPLICA_SKILL_IDS)[number];

export interface ReplicaSkill {
  id: ReplicaSkillId;
  folder: string;
  files: Record<string, string>;
  /** SKILL.md + supporting markdown rules, ready to inject into a system prompt. */
  instructions: string;
  charCount: number;
}

const SKILLS_PREFIX = 'skills/replica/';
const MAX_INSTRUCTIONS_CHARS = 12_000;

const rawSkillFiles = import.meta.glob('../../skills/replica/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function normalizeGlobPath(key: string): string {
  const idx = key.indexOf(SKILLS_PREFIX);
  if (idx !== -1) return key.slice(idx + SKILLS_PREFIX.length);
  return key.replace(/^(\.\.\/)+/, '');
}

function buildInstructions(fileMap: Record<string, string>): string {
  const textFiles = Object.keys(fileMap)
    .filter((p) => /\.(md|txt)$/i.test(p))
    .sort((a, b) => {
      if (a === 'SKILL.md') return -1;
      if (b === 'SKILL.md') return 1;
      return a.localeCompare(b);
    });
  const sections: string[] = [];
  let used = 0;
  for (const path of textFiles) {
    const content = fileMap[path].trim();
    if (!content) continue;
    const header = `\n\n## File: ${path}\n`;
    const remaining = MAX_INSTRUCTIONS_CHARS - used - header.length;
    if (remaining <= 200) break;
    const body =
      content.length > remaining
        ? `${content.slice(0, remaining)}\n…[trimmed to fit prompt budget]`
        : content;
    sections.push(`${header}${body}`);
    used += header.length + body.length;
  }
  return sections.join('').trim();
}

let cachedSkills: ReplicaSkill[] | null = null;

export function loadReplicaSkills(): ReplicaSkill[] {
  if (cachedSkills) return cachedSkills;

  const bySkill: Record<string, Record<string, string>> = {};
  for (const [globPath, content] of Object.entries(rawSkillFiles)) {
    const rel = normalizeGlobPath(globPath);
    const [folder, ...rest] = rel.split('/');
    if (!folder || !folder.startsWith('replica-') || rest.length === 0) continue;
    if (!(REPLICA_SKILL_IDS as readonly string[]).includes(folder)) continue;
    if (!bySkill[folder]) bySkill[folder] = {};
    bySkill[folder][rest.join('/')] = content;
  }

  cachedSkills = REPLICA_SKILL_IDS.map((id) => {
    const files = bySkill[id] || {};
    const instructions = buildInstructions(files);
    return {
      id,
      folder: `${SKILLS_PREFIX}${id}`,
      files,
      instructions,
      charCount: instructions.length,
    };
  });

  return cachedSkills;
}

export function getReplicaSkill(id: ReplicaSkillId): ReplicaSkill | undefined {
  return loadReplicaSkills().find((skill) => skill.id === id);
}

export function listReplicaSkillFiles(id: ReplicaSkillId): string[] {
  return Object.keys(getReplicaSkill(id)?.files || {}).sort();
}

/** `/replica` (all) or `/replica-recon …` slash shortcuts typed in the chat input. */
export function detectReplicaSlashCommand(
  text: string
): { skillId: ReplicaSkillId | 'all'; cleanPrompt: string } | null {
  const match = /^\/replica(?:-([a-z0-9-]+))?\s*([\s\S]*)$/i.exec((text || '').trim());
  if (!match) return null;
  const suffix = (match[1] || '').toLowerCase();
  const candidate = `replica-${suffix}` as ReplicaSkillId;
  const skillId: ReplicaSkillId | 'all' =
    suffix && (REPLICA_SKILL_IDS as readonly string[]).includes(candidate) ? candidate : 'all';
  return { skillId, cleanPrompt: (match[2] || '').trim() };
}

/**
 * Chat-first auto trigger: clone/copy phrasing, a pasted link, or dropped app/ZIP/screenshot.
 * Plain "make an app" prompts are NOT hijacked.
 */
export function detectReplicaIntent(text: string, attachedMediaCount = 0): boolean {
  const lower = (text || '').toLowerCase();
  const cloneWords =
    /\b(copy|clone|replica|recreate|same app|jaisa app|ka copy|iska clone|isi tarah banao)\b/;
  const copyingCode = /\bcopy\s+(this|the)\s+(code|text|output|error|message|log)\b/;
  const urlPresent = /https?:\/\/[^\s]+|play\.google\.com|github\.com\/[\w.-]+\/[\w.-]+/.test(
    lower
  );
  const appContext = /\b(app|game|application|website|ui|screen|apk|tool)\b/.test(lower);

  if (cloneWords.test(lower) && !copyingCode.test(lower)) return true;
  if (urlPresent && (appContext || attachedMediaCount > 0)) return true;
  if (attachedMediaCount > 0 && (!lower.trim() || appContext)) return true;
  return false;
}

/** System prompt for one Replica skill step, with the exact imported instructions. */
export function buildReplicaSkillSystemPrompt(params: {
  skill: ReplicaSkill;
  stepNumber: number;
  totalSteps: number;
  projectMemory?: string;
  previousOutputs?: string;
}): string {
  const { skill, stepNumber, totalSteps, projectMemory, previousOutputs } = params;
  return [
    `You are executing Replica skill ${stepNumber}/${totalSteps}: "${skill.id}".`,
    `Follow these EXACT imported skill instructions (from ${skill.folder}):`,
    '---',
    skill.instructions || '(SKILL.md missing)',
    '---',
    projectMemory?.trim()
      ? `\n[PROJECT_MEMORY.md]\n${projectMemory.trim().slice(0, 2200)}`
      : '',
    previousOutputs?.trim()
      ? `\n[Previous skill results]\n${previousOutputs.trim().slice(0, 2200)}`
      : '',
    `\nComplete this skill's deliverables. Emit code files with <<<FILE path="...">>> ... <<<END_FILE>>> markers when the skill produces code, otherwise return a short structured report.`,
  ]
    .filter(Boolean)
    .join('\n');
}
