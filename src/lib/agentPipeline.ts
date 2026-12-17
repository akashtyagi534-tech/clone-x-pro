import { sendChatWithRotation, type SendChatParams } from './aiClient';
import { RateLimitCooldownError, sleepWithAbort } from './cooldown';
import type {
  AgentStepRecord,
  AppSettings,
  CatalogProvider,
  GeneratedFile,
  ProviderConfig,
} from '../types/ai';

export interface AgentDefinition {
  id: number;
  name: string;
  role: string;
  objective: string;
  suggestedFiles: string[];
}

export const ELEVEN_AGENT_DEFINITIONS: AgentDefinition[] = [
  {
    id: 1,
    name: 'Product Planner',
    role: 'Specs, user flows & MVP scope',
    objective:
      'Define concise product requirements, core user flows, screens, and MVP scope.',
    suggestedFiles: ['docs/01-product-spec.md'],
  },
  {
    id: 2,
    name: 'System Architect',
    role: 'Folder tree, stack & dependencies',
    objective:
      'Design the repository directory structure, tech stack, and package manifest.',
    suggestedFiles: ['docs/02-architecture.md', 'package.json'],
  },
  {
    id: 3,
    name: 'UI/UX Designer',
    role: 'Theme tokens, responsive layout & components',
    objective:
      'Author dark obsidian theme CSS tokens, typography scale, and mobile-first layout styles.',
    suggestedFiles: ['src/theme/tokens.css'],
  },
  {
    id: 4,
    name: 'Core Frontend Engineer',
    role: 'Screens, state management & interactions',
    objective:
      'Implement the primary UI screens, interactive state, and component layout cleanly.',
    suggestedFiles: ['src/App.tsx'],
  },
  {
    id: 5,
    name: 'Logic & API Engineer',
    role: 'Integrations, storage & streaming handlers',
    objective:
      'Implement API clients, local persistence, rate-limit handling, and core business logic.',
    suggestedFiles: ['src/lib/apiClient.ts'],
  },
  {
    id: 6,
    name: 'Android / Capacitor Engineer',
    role: 'Manifest, Gradle, permissions & native bridge',
    objective:
      'Produce mobile config, Android manifest permissions, and Capacitor WebView settings.',
    suggestedFiles: ['capacitor.config.ts', 'android/app/src/main/AndroidManifest.xml'],
  },
  {
    id: 7,
    name: 'Security & Compliance Auditor',
    role: 'Cleartext, exported components & secret scan',
    objective:
      'Audit generated code for cleartext hazards, exported Android components, XSS, and leaked secrets.',
    suggestedFiles: ['docs/07-security-audit.md'],
  },
  {
    id: 8,
    name: 'QA & Static Analyzer',
    role: 'Bug hunt, missing imports & type checks',
    objective:
      'Inspect all generated files for broken imports, undefined dereferences, and edge-case bugs.',
    suggestedFiles: ['docs/08-qa-report.md'],
  },
  {
    id: 9,
    name: 'Auto-Fixer',
    role: 'Patch issues flagged by QA & Security',
    objective:
      'Apply concrete code patches resolving every issue raised by Security and QA.',
    suggestedFiles: ['src/App.tsx'],
  },
  {
    id: 10,
    name: 'Git & CI/CD Engineer',
    role: 'GitHub Actions APK workflow & commit prep',
    objective:
      'Generate a complete `.github/workflows/build-apk.yml` pipeline to test and build the APK.',
    suggestedFiles: ['.github/workflows/build-apk.yml'],
  },
  {
    id: 11,
    name: 'Release Reporter',
    role: 'Change summary, file inventory & build status',
    objective:
      'Summarize the built architecture, list every generated file, and outline release verification steps.',
    suggestedFiles: ['README.md'],
  },
];

function sanitizeGeneratedPath(rawPath: string): string | null {
  const cleaned = rawPath
    .trim()
    .replace(/^['"`]+|['"`]+$/g, '')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.length > 180) return null;
  return cleaned;
}

export function extractGeneratedFiles(
  rawText: string,
  agentName: string
): GeneratedFile[] {
  const byPath = new Map<string, GeneratedFile>();
  const now = Date.now();

  // Pattern 1: Explicit <<<FILE path="...">>> ... <<<END_FILE>>>
  const markerRegex = /<<<FILE\s+path=["']([^"']+)["']\s*>>>\s*([\s\S]*?)<<<END_FILE>>>/gi;
  let match: RegExpExecArray | null;
  while ((match = markerRegex.exec(rawText)) !== null) {
    const cleanPath = sanitizeGeneratedPath(match[1]);
    if (!cleanPath) continue;
    let body = match[2].replace(/^\r?\n/, '').replace(/\r?\n$/, '');
    // Unwrap accidental outer markdown fence if model wrapped content inside <<<FILE>>>
    const outerFence = body.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
    if (outerFence) body = outerFence[1];
    byPath.set(cleanPath, {
      path: cleanPath,
      content: body,
      updatedAt: now,
      agentName,
    });
  }

  // Pattern 2 fallback: Heading/label with path immediately followed by fenced code block
  if (byPath.size === 0) {
    const mdFileRegex =
      /(?:^|\n)(?:#{1,4}\s+|(?:\*\*|`)?)([a-zA-Z0-9._/-]+\.[a-zA-Z0-9]{1,8})(?:\*\*|`)?:?\s*\n+```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/g;
    while ((match = mdFileRegex.exec(rawText)) !== null) {
      const cleanPath = sanitizeGeneratedPath(match[1]);
      if (!cleanPath || !cleanPath.includes('/')) continue;
      byPath.set(cleanPath, {
        path: cleanPath,
        content: match[2].replace(/\r?\n$/, ''),
        updatedAt: now,
        agentName,
      });
    }
  }

  return Array.from(byPath.values());
}

export interface RunPipelineParams {
  userPrompt: string;
  mode: 'agent-pipeline' | 'fix-code';
  existingFiles: Record<string, GeneratedFile>;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  signal: AbortSignal;
  onUpdateConfig: SendChatParams['onUpdateConfig'];
  onStepsUpdate: (steps: AgentStepRecord[], summaryMarkdown: string) => void;
  onFilesProduced: (newFiles: GeneratedFile[]) => void;
  onCooldownTick?: (secondsRemaining: number, providerName: string) => void;
}

export async function runElevenAgentPipeline(params: RunPipelineParams): Promise<{
  steps: AgentStepRecord[];
  summary: string;
  filesProducedCount: number;
  providerId: string;
  providerName: string;
  modelId: string;
  isFree: boolean;
}> {
  const {
    userPrompt,
    mode,
    existingFiles,
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    signal,
    onUpdateConfig,
    onStepsUpdate,
    onFilesProduced,
    onCooldownTick,
  } = params;

  const selectedDefs =
    mode === 'fix-code'
      ? ELEVEN_AGENT_DEFINITIONS.filter((d) => [8, 9, 11].includes(d.id))
      : ELEVEN_AGENT_DEFINITIONS;

  const steps: AgentStepRecord[] = selectedDefs.map((def) => ({
    id: def.id,
    name: def.name,
    role: def.role,
    status: 'pending',
    summary: 'Queued',
    filesProduced: [],
  }));

  const workingFiles: Record<string, GeneratedFile> = { ...existingFiles };
  const stepDigests: string[] = [];
  let totalProduced = 0;
  let lastProviderId = primaryProviderId;
  let lastProviderName = providersById[primaryProviderId]?.name || primaryProviderId;
  let lastModelId = primaryModelId;
  let lastIsFree = true;

  const buildProgressMarkdown = (activeIndex: number) => {
    const doneCount = steps.filter((s) => s.status === 'done' || s.status === 'passed').length;
    const header =
      mode === 'fix-code'
        ? `### Auto-Fix Cycle (${doneCount}/${steps.length} agents complete)`
        : `### 11-Agent Autonomous Pipeline (${doneCount}/${steps.length} agents complete)`;
    const active = steps[activeIndex];
    const line = active
      ? `\n\nActive: **${active.id}. ${active.name}** — ${active.summary}`
      : '';
    return `${header}${line}`;
  };

  onStepsUpdate([...steps], buildProgressMarkdown(0));

  for (let i = 0; i < selectedDefs.length; i++) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const def = selectedDefs[i];
    const stepStarted = Date.now();
    steps[i] = {
      ...steps[i],
      status: 'running',
      summary: `Executing ${def.role.toLowerCase()}…`,
    };
    onStepsUpdate([...steps], buildProgressMarkdown(i));

    const existingManifest = Object.values(workingFiles)
      .slice(0, 25)
      .map((f) => `- ${f.path} (${f.content.length} chars)`)
      .join('\n');

    const recentDigests = stepDigests.slice(-4).join('\n\n');
    const agentSystemPrompt = [
      `You are Agent #${def.id}: ${def.name} (${def.role}) inside Clone X Pro.`,
      `Objective: ${def.objective}`,
      `Emit concrete files using exact marker tags:`,
      `<<<FILE path="${def.suggestedFiles[0]}">>>`,
      `<file contents>`,
      `<<<END_FILE>>>`,
      `Keep prose crisp (2-4 bullet points). Focus on production correctness.`,
    ].join('\n');

    const stepPrompt = [
      `User Request: ${userPrompt}`,
      existingManifest ? `\nCurrent Workspace Files:\n${existingManifest}` : '',
      recentDigests ? `\nPrevious Agent Findings:\n${recentDigests}` : '',
      `\nProduce your deliverable and emit file(s) using <<<FILE path="...">>> ... <<<END_FILE>>>.`,
    ]
      .filter(Boolean)
      .join('\n');

    let attempt = 0;
    let stepResult: Awaited<ReturnType<typeof sendChatWithRotation>> | null = null;

    while (attempt < 4) {
      attempt++;
      try {
        stepResult = await sendChatWithRotation({
          providersById,
          configs,
          settings,
          primaryProviderId,
          primaryModelId,
          messages: [
            {
              id: `agent_${def.id}_${attempt}`,
              role: 'user',
              content: stepPrompt,
              createdAt: Date.now(),
            },
          ],
          systemPromptOverride: agentSystemPrompt,
          signal,
          onUpdateConfig,
          onProgress: (patch) => {
            steps[i] = {
              ...steps[i],
              status: 'running',
              thought: patch.reasoning || patch.content.slice(0, 900),
            };
            onStepsUpdate([...steps], buildProgressMarkdown(i));
          },
        });
        break;
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        if (err instanceof RateLimitCooldownError && attempt < 4) {
          let remaining = err.cooldownSeconds;
          while (remaining > 0) {
            steps[i] = {
              ...steps[i],
              status: 'retrying',
              cooldownRemainingSec: remaining,
              summary: `Free lane busy — auto-resuming in ${remaining}s…`,
            };
            onCooldownTick?.(remaining, err.providerName);
            onStepsUpdate([...steps], buildProgressMarkdown(i));
            await sleepWithAbort(1000, signal);
            remaining -= 1;
          }
          onCooldownTick?.(0, err.providerName);
          steps[i] = {
            ...steps[i],
            status: 'running',
            cooldownRemainingSec: undefined,
            summary: `Retrying ${def.name}…`,
          };
          onStepsUpdate([...steps], buildProgressMarkdown(i));
          continue;
        }
        throw err;
      }
    }

    if (!stepResult) {
      throw new Error(`Agent ${def.name} did not return a response.`);
    }

    lastProviderId = stepResult.providerId;
    lastProviderName = stepResult.providerName;
    lastModelId = stepResult.modelId;
    lastIsFree = stepResult.isFree;

    const extracted = extractGeneratedFiles(stepResult.content, def.name);
    for (const file of extracted) {
      workingFiles[file.path] = file;
    }
    if (extracted.length > 0) {
      totalProduced += extracted.length;
      onFilesProduced(extracted);
    }

    const cleanSummary = stepResult.content
      .replace(/<<<FILE[\s\S]*?<<<END_FILE>>>/gi, '')
      .replace(/```[\s\S]*?```/g, '')
      .trim()
      .split('\n')
      .filter((l) => l.trim())
      .slice(0, 3)
      .join(' ')
      .slice(0, 220);

    const isAudit = def.id === 7 || def.id === 8;
    steps[i] = {
      ...steps[i],
      status: isAudit ? 'passed' : 'done',
      cooldownRemainingSec: undefined,
      durationMs: Date.now() - stepStarted,
      filesProduced: extracted.map((f) => f.path),
      summary:
        cleanSummary ||
        (extracted.length > 0
          ? `Generated ${extracted.map((f) => f.path).join(', ')}`
          : `Completed ${def.name}`),
      thought: [stepResult.reasoning, stepResult.content.slice(0, 1400)]
        .filter(Boolean)
        .join('\n\n'),
    };
    stepDigests.push(`### ${def.id}. ${def.name}\n${steps[i].summary}`);
    onStepsUpdate([...steps], buildProgressMarkdown(i));
  }

  const allFilePaths = Object.keys(workingFiles);
  const finalSummary = [
    `### ${mode === 'fix-code' ? 'Auto-Fix Complete' : '11-Agent Autonomous Build Complete'}`,
    `- **Workspace Files Ready:** ${allFilePaths.length} total (${totalProduced} generated/updated in this run)`,
    `- **Engine:** ${lastProviderName} · \`${lastModelId}\``,
    allFilePaths.length > 0
      ? `\nOpen **Live Files** in the top bar to inspect, copy, or **Push to GitHub**.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  onStepsUpdate([...steps], finalSummary);

  return {
    steps,
    summary: finalSummary,
    filesProducedCount: totalProduced,
    providerId: lastProviderId,
    providerName: lastProviderName,
    modelId: lastModelId,
    isFree: lastIsFree,
  };
}
