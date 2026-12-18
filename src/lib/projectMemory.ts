import type { ChatMessage, GeneratedFile, TargetStack } from '../types/ai';
import type { MultimodalChatEntry } from './aiClient';

export const PROJECT_MEMORY_FILENAME = 'PROJECT_MEMORY.md';

export function getStackBuildCommand(stack: TargetStack = 'flutter'): string {
  if (stack === 'flutter') return 'flutter pub get && flutter analyze && flutter build apk --release';
  if (stack === 'html5') return 'Serve www/index.html directly or bundle via Capacitor';
  return 'pnpm install && pnpm run build && pnpm run sync:android';
}

/**
 * Generates a compact, token-efficient PROJECT_MEMORY.md index per workspace so the AI
 * understands stack, file tree, entrypoints, and recent decisions without re-sending old chat logs.
 */
export function buildProjectMemoryMarkdown(params: {
  workspaceName: string;
  targetStack: TargetStack;
  githubRepo?: string;
  files: Record<string, GeneratedFile>;
  recentActionSummary?: string;
  conventions?: string[];
}): string {
  const { workspaceName, targetStack, githubRepo, files, recentActionSummary, conventions } = params;
  const allPaths = Object.keys(files)
    .filter((p) => p !== PROJECT_MEMORY_FILENAME)
    .sort((a, b) => a.localeCompare(b));

  const listedFiles = allPaths.slice(0, 40).map((p) => {
    const f = files[p];
    const lineCount = f?.content ? f.content.split('\n').length : 0;
    return `- \`${p}\` (${lineCount} lines)`;
  });
  if (allPaths.length > 40) {
    listedFiles.push(`- ...and ${allPaths.length - 40} more files`);
  }

  const stackLabel =
    targetStack === 'flutter'
      ? 'Flutter (Dart Material 3)'
      : targetStack === 'html5'
        ? 'HTML5 + Vanilla JS Canvas/DOM'
        : 'Capacitor + React + TypeScript';

  const existingMemory = files[PROJECT_MEMORY_FILENAME]?.content || '';
  const prevHistoryLines = existingMemory
    .split('\n')
    .filter((line) => line.startsWith('- [20'))
    .slice(0, 4);

  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const nextHistoryLines = recentActionSummary?.trim()
    ? [`- [${stamp}] ${recentActionSummary.trim().slice(0, 180)}`, ...prevHistoryLines].slice(0, 5)
    : prevHistoryLines;

  const activeConventions =
    conventions && conventions.length > 0
      ? conventions
      : [
          'Always emit complete runnable files (no // TODO or "...existing code" placeholders).',
          'Preserve existing working imports, types, and dark-theme UI contrast.',
          `Target ${stackLabel} compatibility on mobile Android + desktop preview.`,
        ];

  return [
    `# PROJECT_MEMORY.md`,
    ``,
    `## Project Overview`,
    `- **Workspace:** ${workspaceName || 'Clone X Pro Project'}`,
    `- **Stack:** ${stackLabel}`,
    `- **Build Command:** \`${getStackBuildCommand(targetStack)}\``,
    ...(githubRepo ? [`- **GitHub Repo:** \`${githubRepo}\``] : []),
    ``,
    `## File Structure (${allPaths.length} files)`,
    ...(listedFiles.length > 0 ? listedFiles : ['- (Empty workspace — no files generated yet)']),
    ``,
    `## Conventions`,
    ...activeConventions.map((c) => `- ${c}`),
    ...(nextHistoryLines.length > 0
      ? ['', '## Recent Changes', ...nextHistoryLines]
      : []),
    ``,
  ].join('\n');
}

export function extractProjectMemoryContent(files: Record<string, GeneratedFile>): string {
  const mem = files[PROJECT_MEMORY_FILENAME]?.content?.trim();
  return mem ? mem.slice(0, 2600) : '';
}

export function syncProjectMemoryFile(params: {
  workspaceName: string;
  targetStack: TargetStack;
  githubRepo?: string;
  files: Record<string, GeneratedFile>;
  recentActionSummary?: string;
  agentName?: string;
}): GeneratedFile {
  const content = buildProjectMemoryMarkdown(params);
  return {
    path: PROJECT_MEMORY_FILENAME,
    content,
    updatedAt: Date.now(),
    agentName: params.agentName || 'Project Memory',
  };
}

/**
 * Replaces bloated older conversation turns with compact PROJECT_MEMORY.md context
 * + the latest 4 recent messages so inference uses fewer tokens and runs faster.
 */
export function buildMemoryGuidedHistory(
  messages: ChatMessage[],
  files: Record<string, GeneratedFile>,
  workspaceName: string,
  targetStack: TargetStack
): MultimodalChatEntry[] {
  const clean = messages.filter((m) => !m.error && !m.cooldownInfo);
  const memoryMd =
    extractProjectMemoryContent(files) ||
    buildProjectMemoryMarkdown({
      workspaceName,
      targetStack,
      files,
    });

  const recentLimit = 4;
  const trimmedHistory = clean.length <= recentLimit ? clean : clean.slice(-recentLimit);

  const memorySystemContext: MultimodalChatEntry | null =
    memoryMd && clean.length > 0
      ? {
          role: 'system',
          content: `Workspace Memory (${PROJECT_MEMORY_FILENAME}) — use this compact context instead of full history:\n\n${memoryMd}`,
        }
      : null;

  const formatted: MultimodalChatEntry[] = trimmedHistory.map((m, idx) => {
    const isLast = idx === trimmedHistory.length - 1;
    const maxLen = isLast ? 6500 : 1200;
    const text =
      m.content.length > maxLen
        ? `${m.content.slice(0, maxLen)}\n…[trimmed for token speed]`
        : m.content;
    return {
      role: m.role,
      content: text,
      ...(m.imageAttachments?.length ? { imageAttachments: m.imageAttachments } : {}),
    };
  });

  return memorySystemContext ? [memorySystemContext, ...formatted] : formatted;
}
