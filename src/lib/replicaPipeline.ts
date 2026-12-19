import { executeWithAutoFailover } from './aiClient';
import { sanitizeUserFacingError, sleepWithAbort } from './cooldown';
import { extractGeneratedFiles } from './agentPipeline';
import { executionStore } from './executionStore';
import { PROJECT_MEMORY_FILENAME } from './projectMemory';
import {
  REPLICA_SKILL_IDS,
  buildReplicaSkillSystemPrompt,
  getReplicaSkill,
  type ReplicaSkillId,
} from '../skills/replicaLoader';
import type {
  AgentStepRecord,
  AppSettings,
  CatalogProvider,
  GeneratedFile,
  ImageAttachment,
  ProviderConfig,
  TokenUsageStats,
} from '../types/ai';

export interface ReplicaPipelineParams {
  userPrompt: string;
  existingFiles: Record<string, GeneratedFile>;
  projectMemoryMd?: string;
  imageAttachments?: ImageAttachment[];
  documentContext?: string;
  onlySkill?: ReplicaSkillId;
  /** Override inter-skill pacing (tests use 0). */
  pacingDelayMs?: number;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  signal: AbortSignal;
  onUpdateConfig: (providerId: string, updater: (prev: ProviderConfig) => ProviderConfig) => void;
  onModelAutoSwitched?: (providerId: string, modelId: string) => void;
  onStepsUpdate: (steps: AgentStepRecord[], summaryMarkdown: string) => void;
  onFilesProduced: (files: GeneratedFile[]) => void;
  onEngineStatus?: (patch: {
    providerId: string;
    providerName: string;
    modelId: string;
    isFree: boolean;
    switchBadge?: string;
  }) => void;
}

export interface ReplicaPipelineResult {
  steps: AgentStepRecord[];
  files: GeneratedFile[];
  memoryFile: GeneratedFile;
  summary: string;
  providerId: string;
  providerName: string;
  modelId: string;
  isFree: boolean;
  usage: TokenUsageStats;
}

/**
 * Runs the imported Replica skill pack sequentially and fully automatically.
 * Each step injects the exact SKILL.md instructions of the imported folder into the
 * strongest available model, then persists its real output into PROJECT_MEMORY.md so the
 * next skill reads the previous skill's result.
 */
export async function runReplicaSkillPipeline(
  params: ReplicaPipelineParams
): Promise<ReplicaPipelineResult> {
  const {
    userPrompt,
    existingFiles,
    projectMemoryMd,
    imageAttachments,
    documentContext,
    onlySkill,
    pacingDelayMs,
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    signal,
    onUpdateConfig,
    onModelAutoSwitched,
    onStepsUpdate,
    onFilesProduced,
    onEngineStatus,
  } = params;

  const skillsToRun: ReplicaSkillId[] = onlySkill
    ? [onlySkill]
    : [...REPLICA_SKILL_IDS];
  const totalSteps = skillsToRun.length;

  const workingFiles: Record<string, GeneratedFile> = { ...existingFiles };
  const memorySections: string[] = [
    `# ${PROJECT_MEMORY_FILENAME}`,
    `## Replica Build · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    `- Goal: ${userPrompt.slice(0, 220)}`,
    projectMemoryMd?.trim() ? `\n### Existing workspace memory\n${projectMemoryMd.trim().slice(0, 1500)}` : '',
  ].filter(Boolean);

  const previousOutputs: string[] = [];
  const steps: AgentStepRecord[] = [];
  const producedFiles: GeneratedFile[] = [];
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let lastContextLimit = 128_000;
  let lastProviderId = primaryProviderId;
  let lastProviderName = providersById[primaryProviderId]?.name || primaryProviderId;
  let lastModelId = primaryModelId;
  let lastIsFree = true;

  const buildMemoryFile = (): GeneratedFile => ({
    path: PROJECT_MEMORY_FILENAME,
    content: memorySections.join('\n\n'),
    updatedAt: Date.now(),
    agentName: 'Replica Pipeline',
  });

  const progressMarkdown = (activeIndex: number) => {
    const done = steps.filter((s) => s.status === 'done' || s.status === 'passed').length;
    const active = steps[activeIndex];
    return [
      `### Replica 11-Skill Pipeline (${done}/${totalSteps} complete)`,
      active ? `- **Active:** ${active.name} — ${active.summary}` : '',
      'Imported skill pack: `skills/replica/`',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const broadcast = (activeIndex: number) => {
    onStepsUpdate([...steps], progressMarkdown(activeIndex));
  };

  for (let i = 0; i < skillsToRun.length; i++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const skillId = skillsToRun[i];
    const skill = getReplicaSkill(skillId);
    const stepNumber = i + 1;

    const step: AgentStepRecord = {
      id: stepNumber,
      name: `Skill ${stepNumber}/${totalSteps} · ${skillId}`,
      role: 'Replica Skill',
      status: 'running',
      summary: skill
        ? `Loading ${skill.folder} (${Object.keys(skill.files).length} files)…`
        : 'Skill instructions missing',
      filesProduced: [],
      kind: 'agent',
      phaseLabel: `Replica ${skillId}`,
      preview: skill?.folder,
      startedAt: Date.now(),
    };
    steps.push(step);
    broadcast(i);

    executionStore.emit({
      phase: i === 0 ? 'PLAN' : 'ROUTE',
      status: 'running',
      message: `${skillId} · ${skill?.folder || 'missing instructions'}`,
      meta: { skill: skillId, importedFiles: skill ? Object.keys(skill.files).length : 0 },
    });

    if (!skill || !skill.instructions) {
      steps[i] = {
        ...steps[i],
        status: 'error',
        summary: `skills/replica/${skillId} me instructions nahi mile`,
      };
      memorySections.push(`### ${skillId}\nFAILED: instructions missing`);
      broadcast(i);
      continue;
    }

    if (i > 0) {
      // Gentle pacing keeps per-minute quotas calm on single-key setups.
      await sleepWithAbort(pacingDelayMs ?? 700, signal);
    }

    const started = Date.now();
    try {
      const res = await executeWithAutoFailover({
        providersById,
        configs,
        settings,
        primaryProviderId: lastProviderId,
        primaryModelId: lastModelId,
        messages: [
          {
            id: `replica_${skillId}_${Date.now()}`,
            role: 'user',
            content: [
              `User request:\n${userPrompt}`,
              documentContext?.trim()
                ? `\nAttached document context:\n${documentContext.trim().slice(0, 2500)}`
                : '',
              `\nWorkspace files (paths only):\n${
                Object.keys(workingFiles).slice(0, 40).join('\n') || '(empty)'
              }`,
            ]
              .filter(Boolean)
              .join('\n'),
            imageAttachments:
              imageAttachments && ['replica-recon', 'replica-design', 'replica-build'].includes(skillId)
                ? imageAttachments
                : undefined,
            createdAt: Date.now(),
          },
        ],
        systemPromptOverride: buildReplicaSkillSystemPrompt({
          skill,
          stepNumber,
          totalSteps,
          projectMemory: memorySections.join('\n'),
          previousOutputs: previousOutputs.slice(-2).join('\n\n'),
        }),
        signal,
        onUpdateConfig,
        onModelAutoSwitched,
        onProgress: (patch) => {
          if (patch.switchBadge) step.phaseLabel = patch.switchBadge;
          steps[i] = {
            ...steps[i],
            summary: patch.statusPhase || steps[i].summary,
            thought: patch.reasoning || patch.content.slice(-900) || steps[i].thought,
            providerName: patch.providerName || steps[i].providerName,
            modelId: patch.modelId || steps[i].modelId,
          };
          if (patch.switchBadge) {
            onEngineStatus?.({
              providerId: patch.providerId,
              providerName: patch.providerName,
              modelId: patch.modelId,
              isFree: Boolean(patch.isFree),
              switchBadge: patch.switchBadge,
            });
          }
          broadcast(i);
        },
      });

      lastProviderId = res.providerId;
      lastProviderName = res.providerName;
      lastModelId = res.modelId;
      lastIsFree = res.isFree;
      totalInputTokens += res.usage.inputTokens;
      totalOutputTokens += res.usage.outputTokens;
      lastContextLimit = res.usage.contextLimit || lastContextLimit;
      onEngineStatus?.({
        providerId: lastProviderId,
        providerName: lastProviderName,
        modelId: lastModelId,
        isFree: lastIsFree,
        switchBadge: res.switchBadge,
      });

      const files = extractGeneratedFiles(res.content, `Replica ${skillId}`);
      for (const file of files) workingFiles[file.path] = file;
      if (files.length > 0) {
        producedFiles.push(...files);
        onFilesProduced(files);
      }

      const reportText = res.content
        .replace(/<<<FILE[\s\S]*?<<<END_FILE>>>/gi, '')
        .replace(/```[\s\S]*?```/g, '')
        .trim();
      const reportSummary = reportText.slice(0, 1400) || '(no prose report)';
      memorySections.push(
        [
          `### ${skillId}`,
          reportSummary,
          files.length > 0 ? `Files: ${files.map((f) => f.path).join(', ')}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      );
      previousOutputs.push(
        `${skillId}: ${reportText.slice(0, 600)}${
          files.length > 0 ? ` [files: ${files.map((f) => f.path).join(', ')}]` : ''
        }`
      );

      steps[i] = {
        ...steps[i],
        status: 'done',
        durationMs: Date.now() - started,
        filesProduced: files.map((f) => f.path),
        summary: files.length
          ? `${files.length} file(s) · ${files.map((f) => f.path).join(', ').slice(0, 160)}`
          : `Report ready · ${reportText.slice(0, 120) || 'done'}`,
        thought: reportText.slice(0, 1200),
        providerName: res.providerName,
        modelId: res.modelId,
        toolCalls: 1,
      };
      executionStore.emit({
        phase: files.length > 0 ? 'WRITE' : 'VERIFY',
        status: 'ok',
        message: `${skillId} complete · ${files.length} file(s)`,
        provider: res.providerName,
        model: res.modelId,
        meta: { durationMs: Date.now() - started, files: files.map((f) => f.path) },
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError' || signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const reason = sanitizeUserFacingError((err as Error).message);
      steps[i] = {
        ...steps[i],
        status: 'error',
        durationMs: Date.now() - started,
        summary: `${reason} · next skill par ja rahe hain`,
      };
      memorySections.push(`### ${skillId}\nFAILED: ${reason}`);
      executionStore.emit({
        phase: 'ERROR',
        status: 'error',
        message: `${skillId}: ${reason}`,
      });
    }

    // Persist the real output so the next skill reads the previous result.
    const memoryFile = buildMemoryFile();
    workingFiles[PROJECT_MEMORY_FILENAME] = memoryFile;
    onFilesProduced([memoryFile]);
    broadcast(i);
  }

  const memoryFile = buildMemoryFile();
  workingFiles[PROJECT_MEMORY_FILENAME] = memoryFile;

  const summary = [
    `### Replica Pipeline Complete (${steps.filter((s) => s.status === 'done').length}/${totalSteps} skills)`,
    `- **Imported from:** \`skills/replica/\` (${REPLICA_SKILL_IDS.length} skills)`,
    `- **Files in workspace:** ${Object.keys(workingFiles).length}`,
    `- **Engine:** ${lastProviderName} · \`${lastModelId}\``,
    `- Memory saved to \`${PROJECT_MEMORY_FILENAME}\` for the next skill.`,
  ].join('\n');

  executionStore.emit({ phase: 'DONE', status: 'ok', message: summary.split('\n')[0] });

  const totalTokens = totalInputTokens + totalOutputTokens;
  return {
    steps,
    files: producedFiles,
    memoryFile,
    summary,
    providerId: lastProviderId,
    providerName: lastProviderName,
    modelId: lastModelId,
    isFree: lastIsFree,
    usage: {
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      totalTokens,
      contextLimit: lastContextLimit,
      contextPercent: Math.min(
        100,
        Math.max(1, Math.round((totalTokens / lastContextLimit) * 100))
      ),
    },
  };
}
