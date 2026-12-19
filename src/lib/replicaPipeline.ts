import {
  HttpStatusError,
  executeWithAutoFailover,
  type AutoFailoverResult,
} from './aiClient';
import { sanitizeUserFacingError, sleepWithAbort } from './cooldown';
import { extractGeneratedFiles } from './agentPipeline';
import { executionStore } from './executionStore';
import { PROJECT_MEMORY_FILENAME } from './projectMemory';
import {
  buildMetadataBaselineFiles,
  isMetadataOnlyRequest,
} from './replicaBaseline';
import {
  createModelRotationState,
  markAuthFailure,
  markModelRateLimit,
  markModelUnavailable,
  selectModelForSkill,
} from './modelRouter';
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
  /** True when step 1 hit an auth error and the remaining skills were paused. */
  needsKeyResume: boolean;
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

  // Metadata-only requests (installed app package / short app name, no URL/screenshots/ZIP)
  // get a clean-room recon.md + features.csv baseline so skills 2-11 never block.
  const metadataOnly = isMetadataOnlyRequest({
    userPrompt,
    attachedMediaCount: imageAttachments?.length || 0,
    hasDocumentContext: Boolean(documentContext?.trim()),
  });
  if (metadataOnly) {
    for (const file of buildMetadataBaselineFiles(userPrompt)) {
      workingFiles[file.path] = file;
      onFilesProduced([file]);
      memorySections.push(
        `### ${file.path} (metadata-only baseline)\n${file.content.slice(0, 900)}`
      );
    }
  }

  const previousOutputs: string[] = [];
  const steps: AgentStepRecord[] = [];
  let blockedAt: string | null = null;
  const producedFiles: GeneratedFile[] = [];
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let lastContextLimit = 128_000;
  let lastProviderId = primaryProviderId;
  let lastProviderName = providersById[primaryProviderId]?.name || primaryProviderId;
  let lastModelId = primaryModelId;
  let lastIsFree = false;
  const rotationState = createModelRotationState();
  let authPaused = false;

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

    // Per-provider free model pool: rotate models inside the same key/provider.
    const rotationTarget = selectModelForSkill({
      skillId,
      providersById,
      configs,
      state: rotationState,
    });
    if (rotationTarget) {
      lastProviderId = rotationTarget.providerId;
      lastModelId = rotationTarget.modelId;
      lastProviderName = rotationTarget.providerName;
    }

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
      providerName: lastProviderName,
      modelId: lastModelId,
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
      let res: AutoFailoverResult | null = null;
      let attempt = 0;
      let attemptFailureReason = '';

      // Retry the step on the next strong model when the reply is empty / plan-only or when
      // no delta arrives for 20s - the pipeline must never wait forever at 0/11.
      while (attempt < 3 && res === null) {
        attempt += 1;
        const attemptController = new AbortController();
        const onParentAbort = () => attemptController.abort();
        signal.addEventListener('abort', onParentAbort, { once: true });
        let watchdog: ReturnType<typeof setTimeout> | null = null;
        let timedOut = false;
        const armWatchdog = () => {
          if (watchdog) clearTimeout(watchdog);
          watchdog = setTimeout(() => {
            timedOut = true;
            attemptController.abort();
          }, 20_000);
        };
        armWatchdog();

        try {
          res = await executeWithAutoFailover({
            providersById,
            configs,
            settings,
            primaryProviderId: lastProviderId,
            primaryModelId: lastModelId,
            messages: [
              {
                id: `replica_${skillId}_${Date.now()}_${attempt}`,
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
                  imageAttachments &&
                  ['replica-recon', 'replica-design', 'replica-build'].includes(skillId)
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
            signal: attemptController.signal,
            onUpdateConfig,
            onModelAutoSwitched,
            onProgress: (patch) => {
              armWatchdog();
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

          const replyText = res.content.trim();
          const planOnly =
            !/<<<FILE/i.test(res.content) &&
            /^(i (will|am going to)|let me|planning|here'?s? (the|my) plan|first,? i)/i.test(
              replyText
            ) &&
            replyText.length < 900;
          const tooShort = replyText.length < 40;
          if ((planOnly || tooShort) && attempt < 3) {
            const reason = tooShort ? 'empty response' : 'plan-only text (no files)';
            executionStore.emit({
              phase: 'AUTOFIX',
              status: 'warn',
              message: `${skillId}: ${lastModelId} returned ${reason} - retrying next strong model`,
              provider: lastProviderName,
              model: lastModelId,
            });
            markModelUnavailable(rotationState, lastProviderId, lastModelId);
            const next = selectModelForSkill({
              skillId,
              providersById,
              configs,
              state: rotationState,
            });
            if (next) {
              lastProviderId = next.providerId;
              lastProviderName = next.providerName;
              lastModelId = next.modelId;
            }
            res = null;
          }
        } catch (attemptErr) {
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          attemptFailureReason = timedOut
            ? '20s no-output timeout'
            : sanitizeUserFacingError((attemptErr as Error).message);
          const status =
            attemptErr instanceof HttpStatusError
              ? attemptErr.status
              : Number(/\((\d{3})\)/.exec(attemptFailureReason)?.[1] || 0);
          if (status === 429) {
            markModelRateLimit(rotationState, lastProviderId, lastModelId);
          } else {
            markModelUnavailable(rotationState, lastProviderId, lastModelId);
          }
          executionStore.emit({
            phase: 'AUTOFIX',
            status: 'warn',
            message: `${skillId}: attempt ${attempt} failed (${attemptFailureReason}) on ${lastModelId} - retrying next strong model`,
            provider: lastProviderName,
            model: lastModelId,
            meta: status ? { httpStatus: status } : undefined,
          });
          if (attempt < 3) {
            const next = selectModelForSkill({
              skillId,
              providersById,
              configs,
              state: rotationState,
            });
            if (next) {
              lastProviderId = next.providerId;
              lastProviderName = next.providerName;
              lastModelId = next.modelId;
            }
          }
        } finally {
          if (watchdog) clearTimeout(watchdog);
          signal.removeEventListener('abort', onParentAbort);
        }
      }

      if (!res) {
        throw new Error(attemptFailureReason || 'No model produced a usable response');
      }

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

      // A skill that reports BLOCKED / missing prerequisites is NOT a green success:
      // show an amber BLOCKED step and pause the pipeline here.
      if (/\bBLOCKED\b|missing prerequisites/i.test(res.content)) {
        blockedAt = skillId;
        steps[i] = {
          ...steps[i],
          status: 'blocked',
          durationMs: Date.now() - started,
          filesProduced: files.map((f) => f.path),
          summary: `BLOCKED: ${reportText.slice(0, 160) || 'missing prerequisites'}`,
          thought: reportText.slice(0, 1200),
          providerName: res.providerName,
          modelId: res.modelId,
          toolCalls: 1,
        };
        memorySections.push(
          `### ${skillId}\nBLOCKED: ${reportText.slice(0, 800) || 'missing prerequisites'}`
        );
        executionStore.emit({
          phase: 'ERROR',
          status: 'warn',
          message: `${skillId} BLOCKED — pipeline paused`,
          provider: res.providerName,
          model: res.modelId,
        });
        broadcast(i);
        break;
      }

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
      const status =
        err instanceof HttpStatusError
          ? err.status
          : Number(/\((\d{3})\)/.exec(reason)?.[1] || 0);
      const isAuth =
        status === 401 ||
        status === 403 ||
        /invalid\/restricted key|permission|unauthorized|api key|expired|forbidden/i.test(reason);
      const isRate = status === 429 || /429|rate limit|busy|quota/i.test(reason);
      const isGone =
        status === 404 || /model unavailable|model not found|not found|deprecated/i.test(reason);

      if (isAuth) {
        markAuthFailure(rotationState, lastProviderId);
      } else if (isRate) {
        markModelRateLimit(rotationState, lastProviderId, lastModelId);
      } else if (isGone) {
        markModelUnavailable(rotationState, lastProviderId, lastModelId);
      }

      if (i === 0 && isAuth) {
        // No point blindly failing the remaining 10 skills on a dead key.
        authPaused = true;
        steps[i] = {
          ...steps[i],
          status: 'error',
          durationMs: Date.now() - started,
          summary:
            'Invalid/Expired API key — Settings -> Connect Provider me fresh key save karein, phir "Update Key & Resume" dabayein.',
        };
        memorySections.push(`### ${skillId}\nFAILED (paused): ${reason}`);
        broadcast(i);
        break;
      }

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

  const completedSkills = steps.filter((s) => s.status === 'done').length;
  const hasAuthIssue =
    authPaused ||
    steps.some(
      (s) => s.status === 'error' && /key|auth|permission|401|403|forbidden/i.test(s.summary)
    );

  const summary = [
    completedSkills === totalSteps
      ? `### Replica Pipeline Complete (${completedSkills}/${totalSteps} skills)`
      : completedSkills === 0
        ? `### Replica Pipeline Failed (0/${totalSteps} skills)`
        : `### Replica Pipeline Partial (${completedSkills}/${totalSteps} skills)`,
    hasAuthIssue
      ? `- **Action needed:** Invalid/Expired API key — Settings -> Connect Provider me fresh key save karein, phir "Update Key & Resume" dabayein.`
      : '',
    blockedAt
      ? `- **Blocked at:** \`${blockedAt}\` — prerequisites missing. Baseline \`replica/recon.md\` + \`replica/features.csv\` VFS me saved hain; Resume se aage badh sakte hain.`
      : '',
    `- **Imported from:** \`skills/replica/\` (${REPLICA_SKILL_IDS.length} skills)`,
    `- **Files in workspace:** ${Object.keys(workingFiles).length}`,
    `- **Engine:** ${lastProviderName} · \`${lastModelId}\``,
    `- Memory saved to \`${PROJECT_MEMORY_FILENAME}\` for the next skill.`,
  ]
    .filter(Boolean)
    .join('\n');

  executionStore.emit({ phase: 'DONE', status: 'ok', message: summary.split('\n')[0] });

  const totalTokens = totalInputTokens + totalOutputTokens;
  return {
    needsKeyResume: hasAuthIssue,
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
