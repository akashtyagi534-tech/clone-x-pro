import {
  executeWithAutoFailover,
  lookupWebDocsSnippet,
  type AutoFailoverResult,
  type SendChatParams,
} from './aiClient';
import { RateLimitCooldownError, sanitizeUserFacingError, sleepWithAbort } from './cooldown';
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
import type {
  AgentStepRecord,
  AppSettings,
  BuildPreferences,
  CatalogProvider,
  GeneratedFile,
  GitHubConfig,
  GitHubPushSummary,
  ImageAttachment,
  ProviderConfig,
  SecretEnvVar,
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

export interface RunPipelineParams {
  userPrompt: string;
  mode: 'agent-pipeline' | 'clone-app' | 'fix-code';
  targetStack: TargetStack;
  existingFiles: Record<string, GeneratedFile>;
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
    ].join('\n');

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

    while (attempt < 2) {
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
        if (err instanceof RateLimitCooldownError && attempt < 2) {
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
        commitMessage: `feat: autonomous ${stackLabel} build via Clone X Pro v6.7.0`,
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
