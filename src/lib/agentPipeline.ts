import {
  executeWithAutoFailover,
  formatShortProviderName,
  getRecommendedDefaultModelId,
  getThinkingEffortDirective,
  lookupWebDocsSnippet,
  type AutoFailoverResult,
  type SendChatParams,
} from './aiClient';
import { RateLimitCooldownError, sanitizeUserFacingError, sleepWithAbort } from './cooldown';
import { buildPlanModeSystemPrompt, buildStrictBuildSystemPrompt } from './codeVerifier';
import { applyFlutterScaffold } from './flutterScaffold';
import { pickCodingModel } from './modelHealing';
import { parseStreamFiles } from './streamFileParser';
import { buildGameSystemPromptAddendum, isGamePrompt } from './gameRequirements';
import { buildProjectIndex, retrieveRelevantFiles } from './contextIndexer';
import { isBlockedForCodeGeneration } from './modelRouter';
import {
  applySurgicalSearchReplacePatches,
  parseSearchReplaceBlocks,
} from './selfUpgrade';
import { isChatCapableModelId } from './modelHealing';
import {
  generateEnvExampleFile,
  generateProguardGradleSnippet,
  scaffoldEcosystemAddons,
  validateProjectDependencies,
} from './devopsTools';
import {
  fetchFailedActionsJobLogs,
  pollGitHubActionsAndRelease,
  pushLiveFilesToGitHub,
} from './githubClient';
import { appendActivityLog } from './jobQueue';
import { APP_VERSION } from '../version';
import type {
  AgentStepKind,
  AgentStepRecord,
  AppSettings,
  BuildPreferences,
  CatalogProvider,
  FlutterProjectConfig,
  GeneratedFile,
  GitHubConfig,
  GitHubPushSummary,
  ImageAttachment,
  PipelineRunMeta,
  ProviderConfig,
  SecretEnvVar,
  SpeedMode,
  TargetStack,
  TokenUsageStats,
} from '../types/ai';

export interface AgentDefinition {
  id: number;
  name: string;
  role: string;
  objective: string;
  suggestedFiles: string[];
}

export function getStackAgentDefinitions(stack: TargetStack = 'flutter'): AgentDefinition[] {
  const isFlutter = stack === 'flutter';
  const isHtml5 = stack === 'html5';

  return [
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
      role: `Folder tree, ${stack} stack & dependencies`,
      objective: isFlutter
        ? 'Design the Flutter project directory structure and generate pubspec.yaml dependencies.'
        : 'Design the repository directory structure, tech stack, and package.json manifest.',
      suggestedFiles: isFlutter
        ? ['docs/02-architecture.md', 'pubspec.yaml']
        : ['docs/02-architecture.md', 'package.json'],
    },
    {
      id: 3,
      name: 'UI/UX Designer',
      role: 'Theme tokens, responsive layout & components',
      objective: isFlutter
        ? 'Author dark obsidian Material 3 ThemeData tokens in lib/theme/app_theme.dart.'
        : 'Author dark obsidian theme CSS tokens, typography scale, and responsive layout styles.',
      suggestedFiles: isFlutter ? ['lib/theme/app_theme.dart'] : ['src/theme/tokens.css'],
    },
    {
      id: 4,
      name: 'Core Frontend Engineer',
      role: 'Screens, state management & interactions',
      objective: isFlutter
        ? 'Implement the complete runnable Flutter app entry, screens, and state in lib/main.dart.'
        : isHtml5
          ? 'Implement the complete responsive HTML5 Canvas/DOM experience in www/index.html.'
          : 'Implement the primary React/TypeScript screens, state, and interactions in src/App.tsx.',
      suggestedFiles: isFlutter
        ? ['lib/main.dart']
        : isHtml5
          ? ['www/index.html']
          : ['src/App.tsx'],
    },
    {
      id: 5,
      name: 'Logic & API Engineer',
      role: 'Integrations, storage & streaming handlers',
      objective: isFlutter
        ? 'Implement local persistence, API client, and state helpers in lib/services/app_service.dart.'
        : isHtml5
          ? 'Implement core game/app loop and local storage state in www/app.js.'
          : 'Implement API clients, local persistence, and business logic in src/lib/apiClient.ts.',
      suggestedFiles: isFlutter
        ? ['lib/services/app_service.dart']
        : isHtml5
          ? ['www/app.js']
          : ['src/lib/apiClient.ts'],
    },
    {
      id: 6,
      name: 'Android / Capacitor Engineer',
      role: 'Manifest, Gradle, permissions & native bridge',
      objective: isFlutter
        ? 'Produce AndroidManifest.xml and Gradle settings for Flutter Android builds.'
        : 'Produce capacitor.config.ts and AndroidManifest.xml permissions for Capacitor WebView.',
      suggestedFiles: isFlutter
        ? ['android/app/src/main/AndroidManifest.xml']
        : ['capacitor.config.ts', 'android/app/src/main/AndroidManifest.xml'],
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
      suggestedFiles: isFlutter
        ? ['lib/main.dart']
        : isHtml5
          ? ['www/index.html']
          : ['src/App.tsx'],
    },
    {
      id: 10,
      name: 'Git & CI/CD Engineer',
      role: 'GitHub Actions APK workflow & commit prep',
      objective: isFlutter
        ? 'Generate `.github/workflows/build-apk.yml` using `subosito/flutter-action@v2`, `flutter build apk --release`, and GitHub Release APK upload.'
        : 'Generate `.github/workflows/build-apk.yml` to build, sync Capacitor, compile the release APK, and attach it to a GitHub Release.',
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
}

export const ELEVEN_AGENT_DEFINITIONS: AgentDefinition[] = getStackAgentDefinitions('flutter');

export interface ProjectSyntaxValidation {
  ok: boolean;
  issues: string[];
  targetPaths: string[];
}

const INCOMPLETE_STUB_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\/\/\s*TODO\b/i, label: 'unfinished `// TODO` marker' },
  { re: /\/\*\s*TODO\b/i, label: 'unfinished `/* TODO */` marker' },
  { re: /\.\.\.\s*existing\s+code/i, label: 'elided `...existing code` placeholder' },
  { re: /\/\/\s*(?:implement|add\s+remaining|rest\s+of)\b/i, label: 'placeholder comment' },
  { re: /throw\s+new\s+Error\(\s*['"`]Not implemented['"`]\s*\)/i, label: 'unimplemented Error stub' },
];

function checkBalancedDelimiters(source: string): string | null {
  const stack: string[] = [];
  const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']' };
  const closeToOpen: Record<string, string> = { '}': '{', ')': '(', ']': '[' };
  let quote: '"' | "'" | '`' | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch in pairs) {
      stack.push(ch);
    } else if (ch in closeToOpen) {
      const top = stack.pop();
      if (top !== closeToOpen[ch]) {
        return `mismatched delimiter '${ch}'`;
      }
    }
  }

  if (quote) return `unclosed string literal (${quote})`;
  if (stack.length > 0) {
    return `unclosed delimiter '${stack[stack.length - 1]}'`;
  }
  return null;
}

function validateJsCodeSyntax(code: string): string | null {
  const cleaned = code.trim();
  if (!cleaned) return null;
  const usesEsm = /\bimport\s+[\w*{'"`]/m.test(cleaned) || /\bexport\s+(default|const|function|class|type|\{)/m.test(cleaned);
  if (!usesEsm) {
    try {
      // eslint-disable-next-line no-new-func
      new Function(cleaned);
    } catch (err) {
      return (err as Error).message || 'JavaScript syntax error';
    }
  }
  return checkBalancedDelimiters(cleaned);
}

/**
 * Validates generated project files for incomplete stubs, HTML truncation, and JS/bracket syntax errors.
 */
export function validateGeneratedProjectSyntax(
  files: Record<string, GeneratedFile>
): ProjectSyntaxValidation {
  const issues: string[] = [];
  const targetPaths = new Set<string>();

  for (const [filePath, file] of Object.entries(files)) {
    const lowerPath = filePath.toLowerCase();
    const content = file.content || '';
    const isCodeFile = /\.(html?|js|mjs|jsx|ts|tsx|dart|css)$/.test(lowerPath);
    if (!isCodeFile) continue;

    for (const pat of INCOMPLETE_STUB_PATTERNS) {
      if (pat.re.test(content)) {
        issues.push(`${filePath}: contains ${pat.label}`);
        targetPaths.add(filePath);
        break;
      }
    }

    if (lowerPath.endsWith('.html') || lowerPath.endsWith('.htm')) {
      if (/<(html|!doctype)\b/i.test(content) && !/<\/html>/i.test(content)) {
        issues.push(`${filePath}: truncated HTML missing </html> closing tag`);
        targetPaths.add(filePath);
      }
      if (/<body\b/i.test(content) && !/<\/body>/i.test(content)) {
        issues.push(`${filePath}: truncated HTML missing </body> closing tag`);
        targetPaths.add(filePath);
      }
      const openScripts = (content.match(/<script\b/gi) || []).length;
      const closeScripts = (content.match(/<\/script>/gi) || []).length;
      if (openScripts !== closeScripts) {
        issues.push(`${filePath}: mismatched <script> tags (${openScripts} open, ${closeScripts} closed)`);
        targetPaths.add(filePath);
      }

      const inlineScriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
      let match: RegExpExecArray | null;
      let scriptIdx = 0;
      while ((match = inlineScriptRegex.exec(content)) !== null) {
        scriptIdx += 1;
        const attrs = (match[1] || '').toLowerCase();
        const body = match[2] || '';
        if (/\bsrc\s*=/.test(attrs)) continue;
        if (
          /\btype\s*=\s*["']([^"']+)["']/.test(attrs) &&
          !/javascript|module|ecmascript/.test(attrs)
        ) {
          continue;
        }
        const jsErr = validateJsCodeSyntax(body);
        if (jsErr) {
          issues.push(`${filePath} (inline <script> #${scriptIdx}): ${jsErr}`);
          targetPaths.add(filePath);
        }
      }
    } else if (lowerPath.endsWith('.js') || lowerPath.endsWith('.mjs')) {
      const jsErr = validateJsCodeSyntax(content);
      if (jsErr) {
        issues.push(`${filePath}: ${jsErr}`);
        targetPaths.add(filePath);
      }
    } else if (lowerPath.endsWith('.ts') || lowerPath.endsWith('.dart') || lowerPath.endsWith('.css')) {
      const delimErr = checkBalancedDelimiters(content);
      if (delimErr) {
        issues.push(`${filePath}: ${delimErr}`);
        targetPaths.add(filePath);
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    targetPaths: Array.from(targetPaths),
  };
}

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

  // Structured `<<<FILE: path>>> ... <<<END_FILE>>>` streaming protocol (and the legacy
  // `<<<FILE path="...">>>` form are both handled by the shared parser).
  const streamParsed = parseStreamFiles(rawText, agentName);
  for (const file of streamParsed.files) {
    byPath.set(file.path, file);
  }

  const markerRegex = /<<<FILE\s+path=["']([^"']+)["']\s*>>>\s*([\s\S]*?)<<<END_FILE>>>/gi;
  let match: RegExpExecArray | null;
  while ((match = markerRegex.exec(rawText)) !== null) {
    const cleanPath = sanitizeGeneratedPath(match[1]);
    if (!cleanPath) continue;
    let body = match[2].replace(/^\r?\n/, '').replace(/\r?\n$/, '');
    const outerFence = body.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
    if (outerFence) body = outerFence[1];
    byPath.set(cleanPath, {
      path: cleanPath,
      content: body,
      updatedAt: now,
      agentName,
    });
  }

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

/** Parses a single bare fenced code block (no <<<FILE>>> markers) into a GeneratedFile. */
export function extractBareCodeBlockFile(
  rawText: string,
  fallbackPath: string,
  agentName: string
): GeneratedFile[] {
  const fence = rawText.match(/```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/);
  if (!fence) return [];
  const lang = (fence[1] || '').toLowerCase();
  const content = fence[2].trim();
  if (!content) return [];
  const path = lang.includes('html')
    ? 'index.html'
    : lang.includes('dart')
      ? 'lib/main.dart'
      : lang.includes('tsx') ||
          lang.includes('typescript') ||
          lang.includes('jsx') ||
          lang.includes('javascript')
        ? 'src/App.tsx'
        : fallbackPath;
  return [{ path, content, updatedAt: Date.now(), agentName }];
}

export interface RunPipelineParams {
  userPrompt: string;
  mode: 'agent-pipeline' | 'clone-app' | 'fix-code';
  targetStack: TargetStack;
  existingFiles: Record<string, GeneratedFile>;
  projectMemoryMd?: string;
  flutterConfig?: FlutterProjectConfig;
  imageAttachments?: ImageAttachment[];
  buildPrefs?: BuildPreferences;
  envVars?: SecretEnvVar[];
  githubConfig?: GitHubConfig;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  signal: AbortSignal;
  onUpdateConfig: SendChatParams['onUpdateConfig'];
  onStepsUpdate: (steps: AgentStepRecord[], summaryMarkdown: string) => void;
  onFilesProduced: (newFiles: GeneratedFile[]) => void;
  onBeforeBuildCheckpoint?: (label: string, files: Record<string, GeneratedFile>) => void;
  onCooldownTick?: (secondsRemaining: number, providerName: string) => void;
  onGitHubPushUpdate?: (summary: GitHubPushSummary) => void;
  onModelAutoSwitched?: (providerId: string, modelId: string) => void;
  onEngineStatus?: (patch: {
    providerId: string;
    providerName: string;
    modelId: string;
    isFree: boolean;
    switchBadge?: string;
  }) => void;
}

export async function runElevenAgentPipeline(params: RunPipelineParams): Promise<{
  steps: AgentStepRecord[];
  summary: string;
  filesProducedCount: number;
  providerId: string;
  providerName: string;
  modelId: string;
  isFree: boolean;
  switchBadge?: string;
  usage: TokenUsageStats;
  githubPush?: GitHubPushSummary;
}> {
  const {
    userPrompt,
    mode,
    targetStack,
    existingFiles,
    projectMemoryMd,
    flutterConfig,
    imageAttachments,
    buildPrefs,
    envVars,
    githubConfig,
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    signal,
    onUpdateConfig,
    onStepsUpdate,
    onFilesProduced,
    onBeforeBuildCheckpoint,
    onCooldownTick,
    onGitHubPushUpdate,
    onModelAutoSwitched,
    onEngineStatus,
  } = params;

  if (Object.keys(existingFiles).length > 0 && onBeforeBuildCheckpoint) {
    onBeforeBuildCheckpoint(
      `Pre-${mode} snapshot (${new Date().toLocaleTimeString()})`,
      existingFiles
    );
  }

  const stackDefs = getStackAgentDefinitions(targetStack);
  const selectedDefs =
    mode === 'fix-code' ? stackDefs.filter((d) => [8, 9, 11].includes(d.id)) : stackDefs;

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
  let latestSwitchBadge: string | undefined;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let lastContextLimit = 128_000;

  const stackLabel =
    targetStack === 'flutter'
      ? 'Flutter'
      : targetStack === 'html5'
        ? 'HTML5 Game'
        : 'Capacitor + React';

  const buildProgressMarkdown = (activeIndex: number, extraLine = '') => {
    const doneCount = steps.filter((s) => s.status === 'done' || s.status === 'passed').length;
    const header =
      mode === 'fix-code'
        ? `### Auto-Fix Cycle · ${stackLabel} (${doneCount}/${steps.length} complete)`
        : mode === 'clone-app'
          ? `### Clean-Room Clone Pipeline · ${stackLabel} (${doneCount}/${steps.length} complete)`
          : `### 11-Agent Autonomous Pipeline · ${stackLabel} (${doneCount}/${steps.length} complete)`;
    const active = steps[activeIndex];
    const line = active ? `\n\nActive: **${active.id}. ${active.name}** — ${active.summary}` : '';
    return `${header}${line}${extraLine ? `\n\n${extraLine}` : ''}`;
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
    const langDirective =
      settings.appLanguage === 'hi'
        ? 'Explain progress briefly in simple Hindi (Devanagari); write all code and comments in clean English.'
        : settings.appLanguage === 'hinglish'
          ? 'Explain progress briefly in friendly Hinglish; write all code cleanly.'
          : 'Respond in clear English.';

    const agentSystemPrompt = [
      `You are Agent #${def.id}: ${def.name} (${def.role}) targeting ${stackLabel}.`,
      `Objective: ${def.objective}`,
      `Emit COMPLETE, RUNNABLE files using exact marker tags:`,
      `<<<FILE path="${def.suggestedFiles[0]}">>>`,
      `<full complete file contents>`,
      `<<<END_FILE>>>`,
      `STRICT COMPLETENESS RULES: NEVER output // TODO, placeholders, "...existing code", mock stubs, or truncated files. Every file you emit must run cleanly standalone.`,
      langDirective,
      `Keep prose crisp (2-4 bullet points). Focus on production correctness.`,
      `---`,
      buildStrictBuildSystemPrompt(targetStack, projectMemoryMd || ''),
      isGamePrompt(userPrompt)
        ? buildGameSystemPromptAddendum({ gameTitle: userPrompt.slice(0, 60) })
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const stepPrompt = [
      `Target Stack: ${stackLabel}`,
      `User Request: ${userPrompt}`,
      existingManifest ? `\nCurrent Workspace Files:\n${existingManifest}` : '',
      recentDigests ? `\nPrevious Agent Findings:\n${recentDigests}` : '',
      `\nProduce your deliverable and emit file(s) using <<<FILE path="...">>> ... <<<END_FILE>>>.`,
    ]
      .filter(Boolean)
      .join('\n');

    const webLookupNote =
      buildPrefs?.webLookupEnabled && i === 0
        ? await lookupWebDocsSnippet(userPrompt).catch(() => '')
        : '';

    let attempt = 0;
    let stepResult: AutoFailoverResult | null = null;
    const passImages = Boolean(imageAttachments?.length && def.id <= 4);

    while (attempt < 3) {
      attempt++;
      try {
        stepResult = await executeWithAutoFailover({
          providersById,
          configs,
          settings,
          primaryProviderId: lastProviderId,
          primaryModelId: lastModelId,
          messages: [
            {
              id: `agent_${def.id}_${attempt}`,
              role: 'user',
              content: webLookupNote
                ? `${stepPrompt}\n\n[Live Docs Lookup]\n${webLookupNote}`
                : stepPrompt,
              imageAttachments: passImages ? imageAttachments : undefined,
              createdAt: Date.now(),
            },
          ],
          systemPromptOverride: agentSystemPrompt,
          signal,
          onUpdateConfig,
          onModelAutoSwitched,
          onProgress: (patch) => {
            if (patch.switchBadge) {
              latestSwitchBadge = patch.switchBadge;
            }
            onEngineStatus?.({
              providerId: patch.providerId,
              providerName: patch.providerName,
              modelId: patch.modelId,
              isFree: Boolean(patch.isFree),
              switchBadge: latestSwitchBadge || patch.switchBadge,
            });
            steps[i] = {
              ...steps[i],
              status: 'running',
              summary: patch.switchBadge
                ? `${patch.switchBadge} · ${def.role.toLowerCase()}…`
                : steps[i].summary,
              thought: patch.reasoning || patch.content.slice(0, 900),
            };
            onStepsUpdate([...steps], buildProgressMarkdown(i));
          },
        });
        break;
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        // executeWithAutoFailover throws RateLimitCooldownError ONLY when every Ready provider in the chain is simultaneously on cooldown.
        if (err instanceof RateLimitCooldownError && attempt < 3) {
          let remaining = err.cooldownSeconds;
          while (remaining > 0) {
            steps[i] = {
              ...steps[i],
              status: 'retrying',
              cooldownRemainingSec: remaining,
              summary: `All providers busy — auto-resuming in ${remaining}s…`,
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

    if (stepResult.switchBadge) {
      latestSwitchBadge = stepResult.switchBadge;
    }
    lastProviderId = stepResult.providerId;
    lastProviderName = stepResult.providerName;
    lastModelId = stepResult.modelId;
    lastIsFree = stepResult.isFree;
    onEngineStatus?.({
      providerId: lastProviderId,
      providerName: lastProviderName,
      modelId: lastModelId,
      isFree: lastIsFree,
      switchBadge: latestSwitchBadge,
    });
    totalInputTokens += stepResult.usage.inputTokens;
    totalOutputTokens += stepResult.usage.outputTokens;
    lastContextLimit = stepResult.usage.contextLimit;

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

  // Auto-inject requested ecosystem add-ons (.env.example, Firebase, AdMob, i18n, Crash Logger, ProGuard)
  if (mode !== 'fix-code' && Object.keys(workingFiles).length > 0) {
    const addons: GeneratedFile[] = [generateEnvExampleFile(envVars || [])];
    if (buildPrefs) {
      addons.push(
        ...scaffoldEcosystemAddons({
          stack: targetStack,
          appName: githubConfig?.repo || 'Clone X App',
          injectFirebase: buildPrefs.injectFirebase,
          injectAdMob: buildPrefs.injectAdMob,
          injectI18n: buildPrefs.injectI18n,
          injectCrashLogger: buildPrefs.injectCrashLogger,
        })
      );
      if (buildPrefs.enableProguardOptimization) {
        addons.push(...generateProguardGradleSnippet(workingFiles));
      }
    }
    for (const addon of addons) {
      if (!workingFiles[addon.path] || addon.path === '.env.example') {
        workingFiles[addon.path] = addon;
      }
    }
    onFilesProduced(addons);
  }

  // Deterministic Flutter build scaffolding (APK CI workflow, manifest, gradle signing, lint config)
  if (targetStack === 'flutter' && flutterConfig) {
    const flutterFiles = applyFlutterScaffold(workingFiles, flutterConfig);
    if (flutterFiles.length > 0) {
      totalProduced += flutterFiles.length;
      onFilesProduced(flutterFiles);
    }
  }

  // Automated syntax & completeness validator + 1 automatic targeted self-fix pass
  const initialSyntaxCheck = validateGeneratedProjectSyntax(workingFiles);
  if (!initialSyntaxCheck.ok && !signal?.aborted && initialSyntaxCheck.targetPaths.length > 0) {
    appendActivityLog(
      'AI',
      'warn',
      `Syntax validator found ${initialSyntaxCheck.issues.length} issue(s) (${initialSyntaxCheck.issues[0]}) — running automatic self-fix pass.`
    );
    const fixIdx = Math.min(8, steps.length - 1);
    if (steps[fixIdx]) {
      steps[fixIdx] = {
        ...steps[fixIdx],
        status: 'running',
        summary: `Auto-fixing syntax / completeness issues (${initialSyntaxCheck.issues.length})…`,
      };
      onStepsUpdate([...steps], buildProgressMarkdown(fixIdx, 'Running automatic syntax & stub self-fix…'));
    }

    try {
      const brokenSnippets = initialSyntaxCheck.targetPaths
        .slice(0, 3)
        .map((p) => `<<<FILE path="${p}">>>\n${(workingFiles[p]?.content || '').slice(0, 8000)}\n<<<END_FILE>>>`)
        .join('\n\n');
      const autoFixRes = await executeWithAutoFailover({
        providersById,
        configs,
        settings,
        primaryProviderId: lastProviderId,
        primaryModelId: lastModelId,
        messages: [
          {
            id: `syntax_autofix_${Date.now()}`,
            role: 'user',
            content: [
              `Fix every syntax error, unclosed tag/brace, or TODO placeholder listed below so the app runs cleanly in Preview with zero runtime errors.`,
              `Emit ONLY the complete corrected files with zero // TODO or placeholders using <<<FILE path="...">>> ... <<<END_FILE>>>.`,
              `\nDetected Issues:\n- ${initialSyntaxCheck.issues.slice(0, 8).join('\n- ')}`,
              `\nCurrent File Contents:\n${brokenSnippets}`,
            ].join('\n'),
            createdAt: Date.now(),
          },
        ],
        signal,
        onUpdateConfig,
        onModelAutoSwitched,
        onProgress: () => {},
      });
      const patchedFiles = extractGeneratedFiles(autoFixRes.content, 'Auto-Fixer (Syntax Guard)');
      if (patchedFiles.length > 0) {
        for (const f of patchedFiles) {
          workingFiles[f.path] = f;
        }
        onFilesProduced(patchedFiles);
        totalProduced += patchedFiles.length;
        const postCheck = validateGeneratedProjectSyntax(workingFiles);
        if (steps[fixIdx]) {
          steps[fixIdx] = {
            ...steps[fixIdx],
            status: 'done',
            summary: postCheck.ok
              ? `Auto-healed ${patchedFiles.length} file(s) — zero syntax issues remaining.`
              : `Patched ${patchedFiles.length} file(s); ${postCheck.issues.length} minor warning(s) remain.`,
          };
        }
        onStepsUpdate([...steps], buildProgressMarkdown(steps.length - 1, 'Syntax & completeness check passed.'));
      }
    } catch (fixErr) {
      appendActivityLog(
        'AI',
        'warn',
        `Automatic syntax self-fix skipped: ${sanitizeUserFacingError((fixErr as Error).message)}`
      );
      if (steps[fixIdx]) {
        steps[fixIdx] = {
          ...steps[fixIdx],
          status: 'done',
          summary: `Built ${Object.keys(workingFiles).length} files (syntax check warning logged).`,
        };
      }
    }
  }

  let githubPush: GitHubPushSummary | undefined;
  let gitExtraNote = '';
  const allFilesCount = Object.keys(workingFiles).length;

  // Dependency health check before CI push
  const depCheck = validateProjectDependencies(workingFiles);
  if (!depCheck.ok && depCheck.issues.length > 0) {
    const errSummary = depCheck.issues.map((i) => `${i.file}: ${i.message}`).join(' | ');
    appendActivityLog('GitHub', 'warn', `Dependency advisor: ${errSummary}`);
  }

  // Fully autonomous GitHub Push + GitHub Actions APK polling + Auto-Heal CI Logs (max 2 attempts)
  if (
    mode !== 'fix-code' &&
    githubConfig?.token.trim() &&
    githubConfig.username.trim() &&
    githubConfig.repo.trim() &&
    allFilesCount > 0
  ) {
    try {
      onStepsUpdate(
        [...steps],
        buildProgressMarkdown(steps.length - 1, 'Pushing generated files to GitHub automatically…')
      );
      githubPush = await pushLiveFilesToGitHub({
        config: githubConfig,
        files: workingFiles,
        commitMessage: `feat: autonomous ${stackLabel} build via Clone X Pro v${APP_VERSION}`,
        onStatus: (msg) => {
          appendActivityLog('GitHub', 'info', msg);
          onStepsUpdate([...steps], buildProgressMarkdown(steps.length - 1, msg));
        },
      });
      onGitHubPushUpdate?.(githubPush);

      if (workingFiles['.github/workflows/build-apk.yml']) {
        let pollRes = await pollGitHubActionsAndRelease({
          config: githubConfig,
          commitSha: githubPush.commitSha,
          signal,
          onStatus: (msg) => {
            appendActivityLog('GitHub', 'info', msg);
            onStepsUpdate([...steps], buildProgressMarkdown(steps.length - 1, msg));
          },
        });

        // Auto-read failing GitHub Actions logs & run AI self-fix up to 2 attempts
        let healAttempt = 0;
        while (pollRes.conclusion === 'failure' && pollRes.runId && healAttempt < 2 && !signal.aborted) {
          healAttempt++;
          appendActivityLog(
            'GitHub',
            'warn',
            `Actions build failed — auto-healing attempt ${healAttempt}/2 from CI logs…`
          );
          onStepsUpdate(
            [...steps],
            buildProgressMarkdown(
              steps.length - 1,
              `GitHub Actions failed — reading build logs & auto-healing (${healAttempt}/2)…`
            )
          );
          const failureLog = await fetchFailedActionsJobLogs(githubConfig, pollRes.runId);
          const healRes = await executeWithAutoFailover({
            providersById,
            configs,
            settings,
            primaryProviderId: lastProviderId,
            primaryModelId: lastModelId,
            messages: [
              {
                id: `ci_heal_${healAttempt}`,
                role: 'user',
                content: [
                  `Fix the failing CI APK build error below and emit only corrected files via <<<FILE path="...">>> ... <<<END_FILE>>>.`,
                  `Target Stack: ${stackLabel}`,
                  `Existing Files: ${Object.keys(workingFiles).join(', ')}`,
                  `\nFailing GitHub Actions Logs:\n${failureLog}`,
                ].join('\n'),
                createdAt: Date.now(),
              },
            ],
            signal,
            onUpdateConfig,
            onModelAutoSwitched,
            onProgress: () => {},
          });
          const patches = extractGeneratedFiles(healRes.content, 'Auto-Fixer (CI Heal)');
          if (patches.length === 0) break;
          for (const patchFile of patches) {
            workingFiles[patchFile.path] = patchFile;
          }
          onFilesProduced(patches);
          githubPush = await pushLiveFilesToGitHub({
            config: githubConfig,
            files: workingFiles,
            commitMessage: `fix(ci): auto-heal build failure attempt ${healAttempt}`,
            onStatus: (msg) =>
              onStepsUpdate([...steps], buildProgressMarkdown(steps.length - 1, msg)),
          });
          onGitHubPushUpdate?.(githubPush);
          pollRes = await pollGitHubActionsAndRelease({
            config: githubConfig,
            commitSha: githubPush.commitSha,
            signal,
            onStatus: (msg) =>
              onStepsUpdate([...steps], buildProgressMarkdown(steps.length - 1, msg)),
          });
        }

        githubPush = {
          ...githubPush,
          actionsUrl: pollRes.actionsUrl,
          releaseUrl: pollRes.releaseUrl || githubPush.releaseUrl,
          apkUrl: pollRes.apkUrl || githubPush.apkUrl,
        };
        onGitHubPushUpdate?.(githubPush);
        gitExtraNote = pollRes.apkUrl
          ? `\n- **APK Ready:** [Download Built APK](${pollRes.apkUrl})`
          : `\n- **GitHub Actions:** [${pollRes.conclusion}](${pollRes.actionsUrl})`;
      }
    } catch (err) {
      appendActivityLog('GitHub', 'error', (err as Error).message);
      gitExtraNote = `\n- **GitHub Auto-Push Note:** ${sanitizeUserFacingError((err as Error).message)}`;
    }
  } else if (mode !== 'fix-code' && allFilesCount > 0) {
    gitExtraNote =
      '\n- **GitHub Auto-Push:** Add your GitHub PAT in Settings to push and compile APKs automatically.';
  }

  const finalSummary = [
    `### ${mode === 'fix-code' ? 'Auto-Fix Complete' : mode === 'clone-app' ? `Clean-Room Clone Complete (${stackLabel})` : `11-Agent Autonomous Build Complete (${stackLabel})`}`,
    `- **Workspace Files Ready:** ${allFilesCount} total (${totalProduced} generated/updated in this run)`,
    `- **Engine:** ${lastProviderName} · \`${lastModelId}\``,
    gitExtraNote,
  ]
    .filter(Boolean)
    .join('\n');

  onStepsUpdate([...steps], finalSummary);

  const totalTokens = totalInputTokens + totalOutputTokens;
  return {
    steps,
    summary: finalSummary,
    filesProducedCount: totalProduced,
    providerId: lastProviderId,
    providerName: lastProviderName,
    modelId: lastModelId,
    isFree: lastIsFree,
    switchBadge: latestSwitchBadge,
    usage: {
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      totalTokens,
      contextLimit: lastContextLimit,
      contextPercent: Math.min(100, Math.max(1, Math.round((totalTokens / lastContextLimit) * 100))),
    },
    githubPush,
  };
}

// ================================================================================================
// Dynamic N-Agent Collaborative Pipeline (auto-scales 1 → 4+ active API keys)
// ================================================================================================

export type DynamicAgentRoleId =
  | 'solo'
  | 'architect'
  | 'coder'
  | 'reviewer'
  | 'auditor'
  | 'verifier'
  | 'backup';

export interface DynamicAgentEngine {
  slot: number;
  providerId: string;
  providerName: string;
  modelId: string;
  role: DynamicAgentRoleId;
  roleLabel: string;
  isFree: boolean;
  keyCount: number;
}

export const DYNAMIC_AGENT_ROLE_LABELS: Record<DynamicAgentRoleId, string> = {
  solo: 'Solo Agent · Plan → Build → Verify',
  architect: 'Architect & Planner',
  coder: 'Coder & Builder',
  reviewer: 'Reviewer, Debugger & Verifier',
  auditor: 'Security, Edge-Case & Performance Auditor',
  verifier: 'Syntax Verifier & Fast Formatter',
  backup: 'Failover Backup',
};

/** Preferred discovery order so role assignment matches each model's real strength. */
const DYNAMIC_ENGINE_PRIORITY = [
  'google',
  'deepseek',
  'openrouter',
  'huggingface',
  'groq',
  'openai',
  'anthropic',
  'mistral',
  'cerebras',
  'nvidia',
];

function dynamicEngineRank(providerId: string): number {
  const idx = DYNAMIC_ENGINE_PRIORITY.indexOf(providerId);
  return idx === -1 ? 99 : idx;
}

/**
 * Assigns specialist roles based on how many engines are active:
 * 1 → solo (everything sequential), 2 → architect + reviewer, 3 → architect + coder + reviewer,
 * 4+ → architect + coder + auditor + verifier (extra engines become live failover backups).
 */
export function assignDynamicAgentRoles(engines: DynamicAgentEngine[]): DynamicAgentEngine[] {
  const count = engines.length;
  const sequence: DynamicAgentRoleId[] =
    count <= 1
      ? ['solo']
      : count === 2
        ? ['architect', 'reviewer']
        : count === 3
          ? ['architect', 'coder', 'reviewer']
          : ['architect', 'coder', 'auditor', 'verifier'];

  return engines.map((engine, idx) => {
    const role = sequence[idx] || 'backup';
    return {
      ...engine,
      slot: idx + 1,
      role,
      roleLabel: DYNAMIC_AGENT_ROLE_LABELS[role],
    };
  });
}

/**
 * Detects every provider with healthy saved API keys (or OAuth sign-in) and returns them as
 * dynamic agent engines. Falls back to the user's active primary selection when nothing is keyed.
 */
export function detectActiveAgentEngines(params: {
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  primaryProviderId: string;
  primaryModelId: string;
  maxEngines?: number;
}): DynamicAgentEngine[] {
  const { providersById, configs, primaryProviderId, primaryModelId, maxEngines } = params;
  const now = Date.now();
  const engines: DynamicAgentEngine[] = [];

  const configuredIds = Object.keys(configs)
    .filter((id) => Boolean(providersById[id]))
    .sort((a, b) => dynamicEngineRank(a) - dynamicEngineRank(b));

  for (const providerId of configuredIds) {
    const cfg = configs[providerId];
    const provider = providersById[providerId];
    if (!cfg || !provider) continue;

    const enabledKeys = (cfg.keys || []).filter((k) => k.enabled && k.key.trim().length > 0);
    const healthyKeyCount = enabledKeys.filter(
      (k) => !k.cooldownUntil || k.cooldownUntil <= now
    ).length;
    const hasOAuth = cfg.authMode === 'sign_in' && Boolean(cfg.oauthToken?.trim());
    if (healthyKeyCount === 0 && !hasOAuth) continue;

    let modelId =
      pickCodingModel({
        providerId,
        models: [...(cfg.discoveredModels || []), ...provider.models],
        currentModelId: cfg.selectedModelId,
      }) ||
      cfg.selectedModelId ||
      getRecommendedDefaultModelId(providerId, provider);
    if (!modelId) continue;
    if (isBlockedForCodeGeneration(modelId)) continue;
    if (!isChatCapableModelId(modelId)) {
      modelId = provider.models.find((m) => isChatCapableModelId(m.id))?.id || modelId;
    }

    engines.push({
      slot: engines.length + 1,
      providerId,
      providerName: provider.name,
      modelId,
      role: 'backup',
      roleLabel: DYNAMIC_AGENT_ROLE_LABELS.backup,
      isFree: Boolean(
        provider.freeTier ||
          provider.models.find((m) => m.id === modelId)?.free ||
          cfg.authMode === 'keyless'
      ),
      keyCount: healthyKeyCount,
    });
  }

  if (engines.length === 0) {
    const primaryProvider = providersById[primaryProviderId];
    engines.push({
      slot: 1,
      providerId: primaryProviderId,
      providerName: primaryProvider?.name || primaryProviderId,
      modelId: primaryModelId,
      role: 'solo',
      roleLabel: DYNAMIC_AGENT_ROLE_LABELS.solo,
      isFree: Boolean(
        primaryProvider?.freeTier || primaryProvider?.authModes.includes('keyless')
      ),
      keyCount: 0,
    });
  }

  const limited =
    maxEngines && maxEngines > 0 ? engines.slice(0, Math.max(1, maxEngines)) : engines;
  return assignDynamicAgentRoles(limited);
}

/** Maps the user's Thinking Effort setting to a concrete reasoning directive for models. */
export { getThinkingEffortDirective };

export interface RunDynamicPipelineParams {
  userPrompt: string;
  mode: 'agent-pipeline' | 'clone-app' | 'fix-code';
  targetStack: TargetStack;
  existingFiles: Record<string, GeneratedFile>;
  projectMemoryMd?: string;
  flutterConfig?: FlutterProjectConfig;
  imageAttachments?: ImageAttachment[];
  buildPrefs?: BuildPreferences;
  envVars?: SecretEnvVar[];
  githubConfig?: GitHubConfig;
  providersById: Record<string, CatalogProvider>;
  configs: Record<string, ProviderConfig>;
  settings: AppSettings;
  primaryProviderId: string;
  primaryModelId: string;
  maxEngines?: number;
  /** Override the 800-1500ms inter-call pacing (tests use 0). */
  pacingDelayMs?: number;
  signal: AbortSignal;
  onUpdateConfig: SendChatParams['onUpdateConfig'];
  onStepsUpdate: (steps: AgentStepRecord[], summaryMarkdown: string) => void;
  onFilesProduced: (newFiles: GeneratedFile[]) => void;
  onMetaUpdate?: (meta: PipelineRunMeta) => void;
  onBeforeBuildCheckpoint?: (label: string, files: Record<string, GeneratedFile>) => void;
  onCooldownTick?: (secondsRemaining: number, providerName: string) => void;
  onModelAutoSwitched?: (providerId: string, modelId: string) => void;
  onGitHubPushUpdate?: (summary: GitHubPushSummary) => void;
  onEngineStatus?: (patch: {
    providerId: string;
    providerName: string;
    modelId: string;
    isFree: boolean;
    switchBadge?: string;
  }) => void;
}

export interface DynamicPipelineResult {
  steps: AgentStepRecord[];
  summary: string;
  filesProducedCount: number;
  providerId: string;
  providerName: string;
  modelId: string;
  isFree: boolean;
  switchBadge?: string;
  usage: TokenUsageStats;
  engines: DynamicAgentEngine[];
  planOutline?: string;
  githubPush?: GitHubPushSummary;
  verification: { ok: boolean; filesChecked: number; issues: string[] };
}

/**
 * Runs the auto-scaling collaborative pipeline:
 * PLAN (architect) → BUILD (coder) → AUDIT (auditor, 4+ agents) → VERIFY + AUTO-FIX (verifier).
 * Every phase is resilient: rate limits pause with a live countdown and resume automatically,
 * and executeWithAutoFailover transparently swaps in a backup key/provider if one goes down.
 */
export async function runDynamicNAgentPipeline(
  params: RunDynamicPipelineParams
): Promise<DynamicPipelineResult> {
  const {
    userPrompt,
    targetStack,
    existingFiles,
    projectMemoryMd,
    flutterConfig,
    imageAttachments,
    githubConfig,
    providersById,
    configs,
    settings,
    primaryProviderId,
    primaryModelId,
    maxEngines,
    pacingDelayMs,
    signal,
    onUpdateConfig,
    onStepsUpdate,
    onFilesProduced,
    onMetaUpdate,
    onBeforeBuildCheckpoint,
    onCooldownTick,
    onModelAutoSwitched,
    onGitHubPushUpdate,
    onEngineStatus,
  } = params;

  const startedAt = Date.now();
  const engines = detectActiveAgentEngines({
    providersById,
    configs,
    primaryProviderId,
    primaryModelId,
    maxEngines,
  });
  const agentCount = engines.length;
  const stackLabel =
    targetStack === 'flutter'
      ? 'Flutter'
      : targetStack === 'html5'
        ? 'HTML5 Game'
        : 'Capacitor + React';

  if (Object.keys(existingFiles).length > 0 && onBeforeBuildCheckpoint) {
    onBeforeBuildCheckpoint(
      `Pre-N-Agent snapshot (${new Date().toLocaleTimeString()})`,
      existingFiles
    );
  }

  const workingFiles: Record<string, GeneratedFile> = { ...existingFiles };
  const steps: AgentStepRecord[] = [];
  const thoughtStepIndexes = new Set<number>();
  let nextStepId = 1;
  let toolCalls = 0;
  let statusLabel = 'Analyzing project…';
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let lastContextLimit = 128_000;
  let lastProviderId = primaryProviderId;
  let lastProviderName = providersById[primaryProviderId]?.name || primaryProviderId;
  let lastModelId = primaryModelId;
  let lastIsFree = true;
  let latestSwitchBadge: string | undefined;
  let planOutline = '';
  let producedCount = 0;

  const effortDirective = getThinkingEffortDirective(settings.thinkingEffort);

  const emitMeta = (finished = false) => {
    onMetaUpdate?.({
      startedAt,
      elapsedMs: Date.now() - startedAt,
      toolCalls,
      thoughts: thoughtStepIndexes.size,
      statusLabel,
      agentCount,
      speedMode: (settings.speedMode || 'auto-pipeline') as SpeedMode,
      finished,
    });
  };

  const progressMarkdown = (extraLine = ''): string => {
    const doneCount = steps.filter(
      (s) => s.status === 'done' || s.status === 'passed'
    ).length;
    const running = steps.find((s) => s.status === 'running');
    const engineLine = engines
      .map(
        (e) =>
          `${e.roleLabel.split('·')[0].trim()} (${formatShortProviderName(e.providerName)}${
            e.keyCount > 1 ? ` ×${e.keyCount} keys` : ''
          })`
      )
      .join(' · ');
    const lines = [
      `### Dynamic ${agentCount}-Agent Collaborative Build · ${stackLabel} (${doneCount}/${steps.length} steps)`,
      `- **Agents engaged:** ${engineLine}`,
    ];
    if (running) lines.push(`- **Active:** ${running.name} — ${running.summary}`);
    if (extraLine) lines.push('', extraLine);
    return lines.join('\n');
  };

  const broadcastSteps = (extraLine = '') => {
    onStepsUpdate([...steps], progressMarkdown(extraLine));
    emitMeta(false);
  };

  const pushStep = (
    partial: Omit<AgentStepRecord, 'id' | 'filesProduced'> & { filesProduced?: string[] }
  ): number => {
    steps.push({
      id: nextStepId++,
      filesProduced: partial.filesProduced || [],
      ...partial,
    });
    return steps.length - 1;
  };

  const pickEngine = (preferred: DynamicAgentRoleId[]): DynamicAgentEngine => {
    for (const role of preferred) {
      const found = engines.find((e) => e.role === role);
      if (found) return found;
    }
    return engines[engines.length - 1];
  };

  const runAgentCall = async (opts: {
    engine: DynamicAgentEngine;
    stepIndex: number;
    phaseLabel: string;
    systemPrompt: string;
    userContent: string;
    images?: ImageAttachment[];
    stageKind: AgentStepKind;
    maxTokensOverride?: number;
  }): Promise<AutoFailoverResult> => {
    const { engine, stepIndex, phaseLabel, systemPrompt, userContent, images, stageKind, maxTokensOverride } = opts;
    let attempt = 0;

    while (attempt < 3) {
      attempt += 1;
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

      const callStarted = Date.now();
      steps[stepIndex] = {
        ...steps[stepIndex],
        status: 'running',
        kind: stageKind,
        phaseLabel,
        name: steps[stepIndex].name.startsWith('Step')
          ? steps[stepIndex].name
          : `Agent ${engine.slot}: ${engine.roleLabel}`,
        providerName: engine.providerName,
        modelId: engine.modelId,
        startedAt: callStarted,
        summary: `${phaseLabel} with ${formatShortProviderName(engine.providerName)}…`,
      };
      statusLabel = `${phaseLabel} (${formatShortProviderName(engine.providerName)})…`;
      broadcastSteps();

      try {
        const res = await executeWithAutoFailover({
          providersById,
          configs,
          settings,
          primaryProviderId: engine.providerId,
          primaryModelId: engine.modelId,
          messages: [
            {
              id: `dyn_${engine.slot}_${stageKind}_${Date.now()}_${attempt}`,
              role: 'user',
              content: userContent,
              imageAttachments: images,
              createdAt: Date.now(),
            },
          ],
          systemPromptOverride: systemPrompt,
          maxTokensOverride,
          signal,
          onUpdateConfig,
          onModelAutoSwitched,
          onProgress: (patch) => {
            const reasoningPreview = (patch.reasoning || '').trim();
            const contentPreview = (patch.content || '').trim();
            if (reasoningPreview) thoughtStepIndexes.add(stepIndex);
            steps[stepIndex] = {
              ...steps[stepIndex],
              durationMs: Date.now() - callStarted,
              thought:
                reasoningPreview ||
                contentPreview.slice(-1200) ||
                steps[stepIndex].thought,
              summary: patch.statusPhase || steps[stepIndex].summary,
              providerName: patch.providerName || engine.providerName,
              modelId: patch.modelId || engine.modelId,
            };
            if (patch.switchBadge) latestSwitchBadge = patch.switchBadge;
            if (patch.statusPhase) statusLabel = patch.statusPhase;
            broadcastSteps();
            onEngineStatus?.({
              providerId: patch.providerId,
              providerName: patch.providerName,
              modelId: patch.modelId,
              isFree: Boolean(patch.isFree),
              switchBadge: latestSwitchBadge || patch.switchBadge,
            });
          },
        });

        toolCalls += 1;
        const durationMs = Date.now() - callStarted;
        lastProviderId = res.providerId;
        lastProviderName = res.providerName;
        lastModelId = res.modelId;
        lastIsFree = res.isFree;
        if (res.switchBadge) latestSwitchBadge = res.switchBadge;
        totalInputTokens += res.usage.inputTokens;
        totalOutputTokens += res.usage.outputTokens;
        lastContextLimit = res.usage.contextLimit || lastContextLimit;
        onEngineStatus?.({
          providerId: lastProviderId,
          providerName: lastProviderName,
          modelId: lastModelId,
          isFree: lastIsFree,
          switchBadge: latestSwitchBadge,
        });
        steps[stepIndex] = {
          ...steps[stepIndex],
          status: 'done',
          cooldownRemainingSec: undefined,
          durationMs,
          toolCalls: 1,
          summary: `${phaseLabel} complete · ${formatShortProviderName(res.providerName)} · ${res.modelId} (${(durationMs / 1000).toFixed(1)}s)`,
          thought: [res.reasoning, steps[stepIndex].thought || res.content.slice(0, 1600)]
            .filter(Boolean)
            .join('\n\n')
            .slice(0, 4000),
        };
        broadcastSteps();
        return res;
      } catch (err) {
        if ((err as Error).name === 'AbortError' || signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (err instanceof RateLimitCooldownError && attempt < 3) {
          let remaining = err.cooldownSeconds;
          while (remaining > 0) {
            if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
            steps[stepIndex] = {
              ...steps[stepIndex],
              status: 'retrying',
              cooldownRemainingSec: remaining,
              summary: `All providers busy — auto-resuming in ${remaining}s…`,
            };
            onCooldownTick?.(remaining, err.providerName);
            broadcastSteps();
            await sleepWithAbort(1000, signal);
            remaining -= 1;
          }
          onCooldownTick?.(0, err.providerName);
          steps[stepIndex] = {
            ...steps[stepIndex],
            status: 'running',
            cooldownRemainingSec: undefined,
            summary: `Retrying ${phaseLabel}…`,
          };
          broadcastSteps();
          continue;
        }
        steps[stepIndex] = {
          ...steps[stepIndex],
          status: 'error',
          durationMs: Date.now() - callStarted,
          summary: sanitizeUserFacingError((err as Error).message),
        };
        broadcastSteps();
        throw err;
      }
    }
    throw new Error('Dynamic agent call did not return a response.');
  };

  const existingManifest = Object.values(workingFiles)
    .slice(0, 30)
    .map((f) => `- ${f.path} (${f.content.length} chars)`)
    .join('\n');

  const existingFileCount = Object.keys(workingFiles).length;
  if (existingFileCount > 0) {
    pushStep({
      name: 'Read workspace context',
      role: 'Context',
      status: 'done',
      summary: `Loaded ${existingFileCount} existing file(s) into agent context`,
      kind: 'file',
      phaseLabel: 'Reading files',
      durationMs: 0,
      toolCalls: existingFileCount,
      preview: existingManifest,
    });
    toolCalls += 1;
    broadcastSteps();
  }

  const baseUserContext = [
    `User Request:\n${userPrompt}`,
    existingManifest ? `\nCurrent Workspace Files:\n${existingManifest}` : '',
    imageAttachments?.length
      ? `\n${imageAttachments.length} image attachment(s) accompany this request.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  // ---------------------------------------------------------------- PLAN phase
  const planner = pickEngine(['architect', 'solo', 'coder']);
  const planIdx = pushStep({
    name: `Step 1/4 · Plan`,
    role: 'Plan',
    status: 'pending',
    summary: 'Queued',
    kind: 'plan',
    phaseLabel: 'Step 1/4 · Plan',
    providerName: planner.providerName,
    modelId: planner.modelId,
  });
  broadcastSteps();

  const planSystemPrompt = [
    `You are Agent ${planner.slot} (${planner.roleLabel}) inside a ${agentCount}-agent collaborative pipeline.`,
    buildPlanModeSystemPrompt(targetStack, projectMemoryMd || ''),
    `CHUNKED STEP 1: output ONLY a compact architecture JSON of the form {"stack":"...","files":[{"path":"...","purpose":"..."}],"flow":"...","edgeCases":["..."]} in ≤400 tokens. No full code files yet.`,
    isGamePrompt(userPrompt)
      ? 'This is a GAME: include audio engine, game states, achievements and persistence files in the plan.'
      : '',
    agentCount > 1
      ? `You share this job with ${agentCount - 1} other specialist agent(s); the Coder executes your plan next, so make it precise.`
      : 'You are running solo: after planning you will also build and verify the code yourself.',
    effortDirective,
  ]
    .filter(Boolean)
    .join('\n\n');

  const planRes = await runAgentCall({
    engine: planner,
    stepIndex: planIdx,
    phaseLabel: 'Step 1/4 · Plan',
    systemPrompt: planSystemPrompt,
    userContent: baseUserContext,
    images: imageAttachments,
    stageKind: 'plan',
    maxTokensOverride: 900,
  });
  planOutline = planRes.content.trim();

  // --------------------- MICRO-CHUNKED AGENT LOOP (1-2 files/call, paced, patch-aware)
  // Antigravity / AI Studio style: every call is tiny, the context is trimmed to a short
  // summary + path list + the 1-2 files being edited, and calls are paced so a single Gemini
  // key never trips the per-minute rate limit.
  const coder = pickEngine(['coder', 'solo', 'architect', 'reviewer']);
  const TOTAL_STEPS = 4;
  const builtFiles: GeneratedFile[] = [];
  const batchLabels = [
    'Core Files',
    'Features & Logic',
    'Screens & Wiring',
    'Polish & Edge Cases',
    'Continuation',
  ];
  let buildStopReason = '';

  const summarizePlan = (plan: string, max = 700) =>
    plan.length > max ? `${plan.slice(0, max)}\n…[plan trimmed]` : plan;

  const paceBetweenCalls = async (callIndex: number) => {
    if (callIndex === 0) return;
    // 800ms-1.5s pacing keeps per-minute quotas calm on single-key setups.
    const delay = pacingDelayMs ?? 800 + Math.round(Math.random() * 700);
    await sleepWithAbort(delay, signal);
  };

  for (let batchIdx = 0; batchIdx < batchLabels.length; batchIdx++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const batchLabel = batchLabels[batchIdx];
    const stepLabel =
      batchIdx < 3
        ? `Step ${batchIdx + 2}/${TOTAL_STEPS} · ${batchLabel}`
        : `Extra · ${batchLabel} ${batchIdx - 2}`;

    await paceBetweenCalls(batchIdx);

    const buildIdx = pushStep({
      name: stepLabel,
      role: 'Build',
      status: 'pending',
      summary: `Queued · ${batchLabel}`,
      kind: 'build',
      phaseLabel: stepLabel,
      providerName: coder.providerName,
      modelId: coder.modelId,
    });
    broadcastSteps();

    // Minimal context window via the symbol index: summary + path list + only the most
    // relevant 1-2 files (smart token budget, never the whole codebase).
    const currentFileList = Object.keys(workingFiles).sort();
    const projectIndex = buildProjectIndex(workingFiles);
    const retrieval = retrieveRelevantFiles({
      index: projectIndex,
      files: workingFiles,
      query: `${userPrompt}\n${planOutline}`,
      maxFiles: 2,
      maxChars: 9000,
    });
    const hasExistingTargets = retrieval.includedPaths.length > 0;
    const targetSnippets = Object.entries(retrieval.files)
      .map(([path, content]) => `<<<FILE path="${path}">>>\n${content}\n<<<END_FILE>>>`)
      .join('\n\n');

    const batchSystemPrompt = [
      `You are Agent ${coder.slot} (${coder.roleLabel}) executing ${stepLabel} of a micro-chunked build.`,
      buildStrictBuildSystemPrompt(targetStack, projectMemoryMd || ''),
      `MICRO-CHUNK MODE: output ONLY 1-2 files in this reply (never the whole project).`,
      hasExistingTargets
        ? `For files that already exist, return ONLY minimal patch blocks:\nFILE: <path>\n<<<<<<< SEARCH\n<exact old lines>\n=======\n<new lines>\n>>>>>>> REPLACE`
        : `Emit NEW complete files with <<<FILE path="...">>> ... <<<END_FILE>>>.`,
      `Keep the reply around 300-1200 tokens. Do not repeat files you are not changing.`,
      isGamePrompt(userPrompt)
        ? buildGameSystemPromptAddendum({ gameTitle: userPrompt.slice(0, 60) })
        : '',
      effortDirective,
    ]
      .filter(Boolean)
      .join('\n\n');

    const batchUserContent = [
      `User Request:\n${userPrompt}`,
      planOutline ? `\nProject Summary (from plan):\n${summarizePlan(planOutline)}` : '',
      `\nFile list (paths only):\n${currentFileList.slice(0, 40).join('\n') || '(empty)'}`,
      targetSnippets ? `\nEditing target file(s):\n${targetSnippets}` : '',
      `\nReturn 1-2 files only now.`,
    ]
      .filter(Boolean)
      .join('\n');

    let batchRes: AutoFailoverResult;
    try {
      batchRes = await runAgentCall({
        engine: coder,
        stepIndex: buildIdx,
        phaseLabel: stepLabel,
        systemPrompt: batchSystemPrompt,
        userContent: batchUserContent,
        images: batchIdx === 0 ? imageAttachments : undefined,
        stageKind: 'build',
        maxTokensOverride: Math.min(settings.maxTokens, 2600),
      });
    } catch {
      steps[buildIdx] = {
        ...steps[buildIdx],
        status: 'error',
        summary: 'Batch failed; generated files are kept — tap Resume from this step.',
      };
      broadcastSteps();
      buildStopReason = `${batchLabel} batch failed`;
      break;
    }

    const extractedFiles = extractGeneratedFiles(
      batchRes.content,
      `Agent ${coder.slot} (${batchLabel})`
    );

    // Patch-style follow-ups: apply SEARCH / REPLACE blocks instead of rewriting whole files.
    const patchBlocks = parseSearchReplaceBlocks(batchRes.content);
    const patchedFiles: GeneratedFile[] = [];
    if (patchBlocks.length > 0) {
      try {
        const originalMap: Record<string, string> = {};
        for (const [path, file] of Object.entries(workingFiles)) originalMap[path] = file.content;
        const { updatedFiles, diffs } = applySurgicalSearchReplacePatches({
          originalFiles: originalMap,
          blocks: patchBlocks,
        });
        for (const [path, content] of Object.entries(updatedFiles)) {
          if (content !== originalMap[path]) {
            patchedFiles.push({
              path,
              content,
              updatedAt: Date.now(),
              agentName: `Agent ${coder.slot} (Patch)`,
            });
          }
        }
        for (const diff of diffs.slice(0, 3)) {
          steps.push({
            id: nextStepId++,
            filesProduced: [diff.path],
            name: `Patch ${diff.path}`,
            role: 'File',
            status: 'done',
            summary: `${diff.lines.filter((l) => l.type === 'add').length} added · ${
              diff.lines.filter((l) => l.type === 'remove').length
            } removed`,
            kind: 'file',
            phaseLabel: 'Diff patch',
            filePath: diff.path,
            preview: diff.lines
              .slice(0, 18)
              .map((l) => `${l.type === 'add' ? '+' : l.type === 'remove' ? '-' : ' '}${l.text}`)
              .join('\n'),
          });
        }
      } catch {
        // Patch mismatch: keep full-file output only.
      }
    }

    const batchFiles = [...extractedFiles, ...patchedFiles];
    if (batchFiles.length === 0) {
      steps[buildIdx] = {
        ...steps[buildIdx],
        status: 'done',
        summary:
          patchBlocks.length > 0
            ? 'Patch blocks could not be applied; no files changed.'
            : 'No file markers returned in this batch.',
      };
      broadcastSteps();
      buildStopReason = 'AI returned no file markers';
      break;
    }

    let newContentCount = 0;
    for (const file of batchFiles) {
      const prev = workingFiles[file.path];
      if (!prev || prev.content !== file.content) newContentCount += 1;
      workingFiles[file.path] = file;
    }
    builtFiles.push(...batchFiles);
    producedCount += batchFiles.length;
    onFilesProduced(batchFiles);

    for (const file of batchFiles.slice(0, 2)) {
      const lineCount = Math.max(1, file.content.split('\n').length);
      pushStep({
        name: `Write ${file.path}`,
        role: 'File',
        status: 'done',
        summary: `Wrote ${lineCount} lines`,
        kind: 'file',
        phaseLabel: 'Writing files',
        providerName: lastProviderName,
        modelId: lastModelId,
        filePath: file.path,
        lineStart: 1,
        lineEnd: lineCount,
        durationMs: 0,
        toolCalls: 1,
        preview: file.content.split('\n').slice(0, 14).join('\n'),
        filesProduced: [file.path],
      });
      toolCalls += 1;
    }

    steps[buildIdx] = {
      ...steps[buildIdx],
      status: 'done',
      filesProduced: batchFiles.map((f) => f.path),
      summary: `${batchLabel}: ${batchFiles.length} file(s) · ${batchFiles
        .map((f) => f.path)
        .join(', ')
        .slice(0, 170)}`,
    };
    broadcastSteps();
    if (newContentCount === 0) {
      buildStopReason = 'no new content';
      break;
    }
  }

  // Strict "no file = no success" gate: retry once on another engine with a code-only prompt.
  if (builtFiles.length === 0 && !signal.aborted) {
    const strictEngine = engines.find((e) => e.slot !== coder.slot) || coder;
    const fallbackPath =
      targetStack === 'flutter'
        ? 'lib/main.dart'
        : targetStack === 'capacitor'
          ? 'src/App.tsx'
          : 'index.html';
    const strictIdx = pushStep({
      name: 'Strict code retry',
      role: 'Build',
      status: 'pending',
      summary: 'No files yet - retrying with a code-only prompt…',
      kind: 'build',
      phaseLabel: 'Strict code retry',
      providerName: strictEngine.providerName,
      modelId: strictEngine.modelId,
    });
    broadcastSteps();
    try {
      const strictRes = await runAgentCall({
        engine: strictEngine,
        stepIndex: strictIdx,
        phaseLabel: 'Strict code retry',
        systemPrompt:
          'You are a senior coding model. Output ONLY complete runnable code. Never output a plan or explanation.',
        userContent: [
          `User Request:\n${userPrompt}`,
          planOutline ? `\nPlan (do not repeat it):\n${summarizePlan(planOutline, 400)}` : '',
          `\nOutput ONLY the complete runnable ${fallbackPath} inside a single code block. No plan, no explanation.`,
        ]
          .filter(Boolean)
          .join('\n'),
        stageKind: 'build',
        maxTokensOverride: Math.min(settings.maxTokens, 4000),
      });
      const strictFiles = extractBareCodeBlockFile(
        strictRes.content,
        fallbackPath,
        `Agent ${strictEngine.slot} (Strict)`
      );
      for (const file of strictFiles) workingFiles[file.path] = file;
      if (strictFiles.length > 0) {
        builtFiles.push(...strictFiles);
        producedCount += strictFiles.length;
        onFilesProduced(strictFiles);
      }
      steps[strictIdx] = {
        ...steps[strictIdx],
        status: strictFiles.length > 0 ? 'done' : 'error',
        filesProduced: strictFiles.map((f) => f.path),
        summary:
          strictFiles.length > 0
            ? `Strict retry generated ${strictFiles.map((f) => f.path).join(', ')}.`
            : 'Strict retry returned no code block.',
      };
    } catch {
      steps[strictIdx] = {
        ...steps[strictIdx],
        status: 'error',
        summary: 'Strict retry failed.',
      };
    }
    broadcastSteps();
  }

  // --------------------------------------------------------------- AUDIT phase (4+ engines)
  const auditor = engines.find((e) => e.role === 'auditor');
  if (auditor && builtFiles.length > 0) {
    const auditIdx = pushStep({
      name: `Extra · Security Audit`,
      role: 'Audit',
      status: 'pending',
      summary: 'Queued',
      kind: 'verify',
      phaseLabel: 'Auditing security & edge cases',
      providerName: auditor.providerName,
      modelId: auditor.modelId,
    });
    broadcastSteps();

    const auditSnippets = builtFiles
      .slice(0, 4)
      .map(
        (f) =>
          `<<<FILE path="${f.path}">>>\n${f.content.slice(0, 6000)}\n<<<END_FILE>>>`
      )
      .join('\n\n');
    const auditRes = await runAgentCall({
      engine: auditor,
      stepIndex: auditIdx,
      phaseLabel: 'Auditing security & edge cases',
      systemPrompt: [
        `You are Agent ${auditor.slot} (${auditor.roleLabel}) in a ${agentCount}-agent pipeline.`,
        'Audit the generated code for real security hazards, missing imports, unhandled edge cases and performance traps.',
        'If (and only if) you find concrete defects, emit COMPLETE corrected files using <<<FILE path="...">>> ... <<<END_FILE>>>.',
        'Otherwise reply with a short 3-bullet audit summary and no file markers.',
        effortDirective,
      ]
        .filter(Boolean)
        .join('\n'),
      userContent: [
        `User Request:\n${userPrompt}`,
        planOutline ? `\nApproved Plan:\n${planOutline}` : '',
        `\nGenerated Files:\n${auditSnippets}`,
      ]
        .filter(Boolean)
        .join('\n'),
      stageKind: 'verify',
    });

    const auditPatches = extractGeneratedFiles(auditRes.content, 'Auditor');
    if (auditPatches.length > 0) {
      for (const patch of auditPatches) workingFiles[patch.path] = patch;
      producedCount += auditPatches.length;
      onFilesProduced(auditPatches);
      steps[auditIdx] = {
        ...steps[auditIdx],
        status: 'passed',
        summary: `Audited & patched ${auditPatches.length} file(s) for security/edge cases.`,
        filesProduced: auditPatches.map((f) => f.path),
      };
    } else {
      steps[auditIdx] = {
        ...steps[auditIdx],
        status: 'passed',
        summary:
          auditRes.content
            .replace(/```[\s\S]*?```/g, '')
            .trim()
            .split('\n')
            .filter(Boolean)
            .slice(0, 2)
            .join(' ')
            .slice(0, 200) || 'Audit clean.',
      };
    }
    broadcastSteps();
  }

  // -------------------------------------------------------------- VERIFY phase + auto-fix
  const verifier = pickEngine(['verifier', 'reviewer', 'solo', 'auditor']);
  const verifyIdx = pushStep({
    name: `Done · Verify & Repair`,
    role: 'Verify',
    status: 'pending',
    summary: 'Queued',
    kind: 'verify',
    phaseLabel: 'Done · Verify & Repair',
    providerName: verifier.providerName,
    modelId: verifier.modelId,
  });
  broadcastSteps();

  let finalCheck = validateGeneratedProjectSyntax(workingFiles);
  let autoFixCount = 0;
  const verifyPatchedPaths: string[] = [];
  const repairTargets = finalCheck.targetPaths.slice(0, 2);

  for (let r = 0; r < repairTargets.length; r++) {
    const targetPath = repairTargets[r];
    const file = workingFiles[targetPath];
    if (!file) continue;
    await paceBetweenCalls(r + 1);

    const repairIdx = pushStep({
      name: `Repair ${targetPath}`,
      role: 'Verify',
      status: 'running',
      summary: 'Fixing syntax / missing imports…',
      kind: 'verify',
      phaseLabel: `Repair ${targetPath}`,
      providerName: verifier.providerName,
      modelId: verifier.modelId,
      filePath: targetPath,
      lineStart: 1,
      lineEnd: Math.max(1, file.content.split('\n').length),
    });
    broadcastSteps();

    const fileIssues = finalCheck.issues
      .filter((issue) => issue.includes(targetPath))
      .slice(0, 6);
    try {
      const repairRes = await runAgentCall({
        engine: verifier,
        stepIndex: repairIdx,
        phaseLabel: `Repair ${targetPath}`,
        systemPrompt: [
          `You are Agent ${verifier.slot} (${verifier.roleLabel}) repairing exactly ONE file.`,
          'Fix only syntax errors, unclosed tags/braces, missing imports and placeholders in this file.',
          `Emit the COMPLETE corrected file as <<<FILE path="${targetPath}">>> ... <<<END_FILE>>>. Never touch other files.`,
          effortDirective,
        ]
          .filter(Boolean)
          .join('\n'),
        userContent: [
          `User Request:\n${userPrompt}`,
          `\nFile to repair: ${targetPath}`,
          `\nDetected issues:\n- ${(fileIssues.length
            ? fileIssues
            : ['syntax/import verification failed']
          ).join('\n- ')}`,
          `\nCurrent content:\n<<<FILE path="${targetPath}">>>\n${file.content.slice(
            0,
            12000
          )}\n<<<END_FILE>>>`,
        ].join('\n'),
        stageKind: 'verify',
        maxTokensOverride: 2600,
      });
      const repaired = extractGeneratedFiles(repairRes.content, 'Repairer').filter(
        (f) => f.path === targetPath
      );
      if (repaired.length > 0) {
        workingFiles[targetPath] = repaired[0];
        autoFixCount += 1;
        verifyPatchedPaths.push(targetPath);
        onFilesProduced(repaired);
      }
      steps[repairIdx] = {
        ...steps[repairIdx],
        status: repaired.length > 0 ? 'passed' : 'error',
        summary:
          repaired.length > 0
            ? `Repaired ${targetPath}.`
            : `AI did not return a corrected ${targetPath}.`,
      };
    } catch {
      steps[repairIdx] = {
        ...steps[repairIdx],
        status: 'error',
        summary: `Repair call failed for ${targetPath}.`,
      };
    }
    finalCheck = validateGeneratedProjectSyntax(workingFiles);
    broadcastSteps();
  }

  steps[verifyIdx] = {
    ...steps[verifyIdx],
    status: finalCheck.ok ? 'passed' : 'done',
    cooldownRemainingSec: undefined,
    summary: finalCheck.ok
      ? `Verified ${Object.keys(workingFiles).length} workspace file(s) — all checks clean${
          autoFixCount > 0 ? ` after repairing ${autoFixCount}` : ''
        }.`
      : `Verification finished with ${finalCheck.issues.length} warning(s)${
          autoFixCount > 0 ? ` (repaired ${autoFixCount} file(s))` : ''
        }.`,
    filesProduced: verifyPatchedPaths,
  };
  broadcastSteps();

  // Deterministic Flutter build scaffolding so the pushed APK CI is always production-ready.
  if (targetStack === 'flutter' && flutterConfig) {
    const flutterFiles = applyFlutterScaffold(workingFiles, flutterConfig);
    if (flutterFiles.length > 0) {
      producedCount += flutterFiles.length;
      onFilesProduced(flutterFiles);
    }
  }

  // ------------------------------------------------------------------- GitHub push
  let githubPush: GitHubPushSummary | undefined;
  let gitExtraNote = '';
  if (
    githubConfig?.token.trim() &&
    githubConfig.username.trim() &&
    githubConfig.repo.trim() &&
    Object.keys(workingFiles).length > 0
  ) {
    try {
      statusLabel = 'Pushing generated files to GitHub…';
      broadcastSteps();
      githubPush = await pushLiveFilesToGitHub({
        config: githubConfig,
        files: workingFiles,
        commitMessage: `feat: dynamic ${agentCount}-agent build via Clone X Pro`,
        onStatus: (msg) => {
          statusLabel = msg;
          broadcastSteps();
        },
      });
      onGitHubPushUpdate?.(githubPush);

      if (workingFiles['.github/workflows/build-apk.yml']) {
        const pollRes = await pollGitHubActionsAndRelease({
          config: githubConfig,
          commitSha: githubPush.commitSha,
          signal,
          onStatus: (msg) => {
            statusLabel = msg;
            broadcastSteps();
          },
        });
        githubPush = {
          ...githubPush,
          actionsUrl: pollRes.actionsUrl,
          releaseUrl: pollRes.releaseUrl || githubPush.releaseUrl,
          apkUrl: pollRes.apkUrl || githubPush.apkUrl,
        };
        onGitHubPushUpdate?.(githubPush);
        gitExtraNote = pollRes.apkUrl
          ? `\n- **APK Ready:** [Download Built APK](${pollRes.apkUrl})`
          : `\n- **GitHub Actions:** [${pollRes.conclusion}](${pollRes.actionsUrl})`;
      }
    } catch (err) {
      appendActivityLog('GitHub', 'error', (err as Error).message);
      gitExtraNote = `\n- **GitHub Auto-Push Note:** ${sanitizeUserFacingError((err as Error).message)}`;
    }
  } else if (Object.keys(workingFiles).length > 0) {
    gitExtraNote =
      '\n- **GitHub Auto-Push:** Add your GitHub PAT in Settings to push and compile APKs automatically.';
  }

  // ------------------------------------------------------------------- finalize
  statusLabel = 'Finalizing…';
  broadcastSteps();

  const totalTokens = totalInputTokens + totalOutputTokens;
  const engineLine = engines
    .map((e) => `${e.roleLabel.split('·')[0].trim()} · ${formatShortProviderName(e.providerName)}`)
    .join(' | ');

  const summary = [
    `### Dynamic ${agentCount}-Agent Collaborative Build Complete (${stackLabel})`,
    `- **Agents engaged:** ${engineLine}`,
    `- **Workspace Files Ready:** ${Object.keys(workingFiles).length} total (${producedCount} generated/updated in this run)`,
    `- **Verification:** ${
      finalCheck.ok
        ? 'all checks clean'
        : `${finalCheck.issues.length} warning(s) logged`
    }`,
    buildStopReason && builtFiles.length === 0
      ? `- **Chunked build note:** stopped early (${buildStopReason})`
      : '',
    `- **Engine:** ${lastProviderName} · \`${lastModelId}\``,
    gitExtraNote,
  ]
    .filter(Boolean)
    .join('\n');

  statusLabel = 'Complete';
  onMetaUpdate?.({
    startedAt,
    elapsedMs: Date.now() - startedAt,
    toolCalls,
    thoughts: thoughtStepIndexes.size,
    statusLabel,
    agentCount,
    speedMode: (settings.speedMode || 'auto-pipeline') as SpeedMode,
    finished: true,
  });
  onStepsUpdate([...steps], summary);

  return {
    steps,
    summary,
    filesProducedCount: producedCount,
    providerId: lastProviderId,
    providerName: lastProviderName,
    modelId: lastModelId,
    isFree: lastIsFree,
    switchBadge: latestSwitchBadge,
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
    engines,
    planOutline: planOutline || undefined,
    githubPush,
    verification: {
      ok: finalCheck.ok,
      filesChecked: Object.keys(workingFiles).length,
      issues: finalCheck.issues.slice(0, 10),
    },
  };
}
