export type AuthMode = 'key' | 'sign_in' | 'server_login' | 'keyless';

export type ApiProtocol =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'cohere'
  | 'search'
  | 'custom';

export type ComposerMode =
  | 'chat'
  | 'plan'
  | 'agent-pipeline'
  | 'clone-app'
  | 'fix-code'
  | 'push-github';

export type ThemeCategory =
  | 'pro-dark'
  | 'neon-gamer'
  | 'cute-pastel'
  | 'royal'
  | 'light-minimal';

export type ThemePreset =
  | 'obsidian-pro'
  | 'matrix-terminal'
  | 'midnight-slate'
  | 'graphite-ember'
  | 'cyberpunk-2077'
  | 'electric-violet'
  | 'lava-crimson'
  | 'arctic-frost'
  | 'blossom-pink'
  | 'lavender-dream'
  | 'peach-sunset'
  | 'mint-matcha'
  | 'royal-gold'
  | 'emerald-velvet'
  | 'sapphire-luxe'
  | 'pure-snow'
  | 'warm-cream'
  | 'rose-quartz-light'
  | 'porcelain'
  | 'lavender'
  | 'mountain-mist'
  | 'neon-city'
  | 'aurora'
  | 'nord'
  | 'dracula'
  | 'velvet'
  | 'deep-ocean'
  | 'ember'
  | 'custom';

export type AppLanguage = 'en' | 'hi' | 'hinglish';

export interface ClarificationOption {
  id: string;
  title: string;
  subtitle: string;
  expandedPromptDetail: string;
}

export interface ClarificationQuestionCard {
  question: string;
  originalPrompt: string;
  options: ClarificationOption[];
  selectedOptionId?: string;
  selectedLabel?: string;
}

export interface CustomThemeConfig {
  canvas: string;
  accent: string;
  bubble: string;
  panel?: string;
  borderSubtle?: string;
  accentSecondary?: string;
  textPrimary?: string;
  textMuted?: string;
}

export interface AppBlueprint {
  fileName: string;
  sizeBytes: number;
  entryCount: number;
  detectedStack: string;
  packageId?: string;
  appName?: string;
  permissions: string[];
  activities: string[];
  screens: string[];
  assets: string[];
  paletteColors: string[];
  manifestSummary: string;
  sourceHighlights: Array<{ path: string; excerpt: string }>;
  /** Split APK names/sizes when a bundle was inspected in metadata-only mode. */
  splits?: string[];
  /** True when the archive was inspected without loading it fully into memory. */
  metadataOnly?: boolean;
}

export type TargetStack = 'flutter' | 'capacitor' | 'html5';

/** Flutter APK generation config set from the composer's Flutter mode card. */
export interface FlutterProjectConfig {
  appName: string;
  packageId: string;
  iconEmoji: string;
  iconColor: string;
  /** Flutter build number format: `1.0.0+1` (versionName+versionCode). */
  version: string;
  presetId: string;
}

export type ThinkingLevel = 'high' | 'normal' | 'off';

export type AgentProfileMode = 'chat' | 'coder' | 'architect' | 'reviewer' | 'autonomous';

export type EffortLevel = 'fast' | 'balanced' | 'thorough';

/** Composer speed mode: instant single-lane, the classic 11-agent build, or the dynamic N-agent collaborative pipeline. */
export type SpeedMode = 'turbo' | 'standard' | 'auto-pipeline';

/** How much live reasoning the dynamic pipeline requests from each model. */
export type ThinkingEffort = 'low' | 'medium' | 'high' | 'extra-high';

/** Timeline card flavour rendered in the live agent execution UI. */
export type AgentStepKind =
  | 'agent'
  | 'plan'
  | 'build'
  | 'verify'
  | 'thought'
  | 'file'
  | 'command';

export type CompanionPetState = 'idle' | 'thinking' | 'building' | 'error' | 'done';

export type McpToolId =
  | 'browser-automation'
  | 'terminal-console'
  | 'android-bridge'
  | 'notes-todos'
  | 'theme-studio'
  | 'jarvis-voice'
  | 'i18n-manager'
  | 'network-interceptor'
  | 'ai-companion'
  | 'stitch-composer'
  | 'rea-assistant'
  | 'plugin-developer'
  | 'mini-app-developer'
  | 'custom-plugin-loader';

export interface McpToolDefinition {
  id: McpToolId;
  name: string;
  shortLabel: string;
  category: 'runtime' | 'productivity' | 'design' | 'extensibility';
  description: string;
  defaultEnabled: boolean;
  promptHint: string;
}

export interface CustomToolPlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  commandHint: string;
  entryCode: string;
  enabled: boolean;
  createdAt: number;
}

export interface ProjectNoteItem {
  id: string;
  title: string;
  body: string;
  isTodo: boolean;
  done: boolean;
  updatedAt: number;
}

export interface AiTeamMember {
  id: string;
  name: string;
  role: string;
  accentColor: string;
  instructions: string;
  memoryNotes: string;
  activeTask?: string;
  updatedAt: number;
}

export interface InterceptedNetworkRequest {
  id: string;
  timestamp: number;
  source: 'api-tester' | 'preview' | 'ai-router';
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  status: number;
  latencyMs: number;
  responsePreview: string;
}

export interface PrivateSpaceEntry {
  id: string;
  key: string;
  value: string;
  category: 'api_key' | 'password' | 'secret_config';
  updatedAt: number;
}

export type StepStatus =
  | 'pending'
  | 'running'
  | 'passed'
  | 'retrying'
  | 'done'
  | 'blocked'
  | 'error';

export interface TokenUsageStats {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  contextLimit: number;
  contextPercent: number;
  estimated?: boolean;
}

export interface CatalogModel {
  id: string;
  name: string;
  free: boolean;
  reasoning?: boolean;
  tools?: boolean;
  vision?: boolean;
  ctx?: number;
  out?: number;
}

export interface CatalogProvider {
  id: string;
  name: string;
  aliases?: string[];
  api: string;
  protocol: ApiProtocol;
  authBadges: string[];
  authModes: AuthMode[];
  env: string[];
  doc: string;
  freeTier: boolean;
  freeNote?: string;
  featuredOrder?: number;
  requiresUrlFields?: string[];
  exactChatEndpoint?: boolean;
  isCustom?: boolean;
  models: CatalogModel[];
}

export interface ApiKeyEntry {
  id: string;
  label: string;
  key: string;
  enabled: boolean;
  requestsCount: number;
  lastUsedAt?: number;
  lastError?: string;
  cooldownUntil?: number;
}

export interface ProviderConfig {
  providerId: string;
  customName?: string;
  customBaseUrl?: string;
  authMode: AuthMode;
  oauthToken?: string;
  serverParams?: Record<string, string>;
  customHeaders?: Record<string, string>;
  keys: ApiKeyEntry[];
  rotationMode: 'failover' | 'round-robin';
  roundRobinIndex: number;
  selectedModelId?: string;
  discoveredModels?: CatalogModel[];
  allowKeyless?: boolean;
  /** Last model that actually answered successfully (persisted working pair). */
  verifiedModelId?: string;
  verifiedAt?: number;
  /** Last "Model Unavailable"-style failure so the Ready badge never lies. */
  lastModelError?: string;
}

export interface CustomProviderDefinition {
  id: string;
  name: string;
  api: string;
  protocol: ApiProtocol;
  modelId: string;
  allowKeyless?: boolean;
}

export interface PipelineRunMeta {
  startedAt: number;
  elapsedMs?: number;
  toolCalls: number;
  thoughts: number;
  statusLabel?: string;
  agentCount?: number;
  speedMode?: SpeedMode;
  finished?: boolean;
}

export interface AgentStepRecord {
  id: number;
  name: string;
  role: string;
  status: StepStatus;
  summary: string;
  thought?: string;
  filesProduced: string[];
  durationMs?: number;
  cooldownRemainingSec?: number;
  kind?: AgentStepKind;
  phaseLabel?: string;
  providerName?: string;
  modelId?: string;
  filePath?: string;
  lineStart?: number;
  lineEnd?: number;
  exitCode?: number;
  toolCalls?: number;
  startedAt?: number;
  preview?: string;
}

export interface GeneratedFile {
  path: string;
  content: string;
  updatedAt: number;
  agentName: string;
}

export interface GitHubPushSummary {
  owner: string;
  repo: string;
  branch: string;
  commitSha: string;
  commitUrl: string;
  actionsUrl: string;
  releaseUrl?: string;
  apkUrl?: string;
  fileCount: number;
}

export interface ImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  base64: string;
  dataUrl: string;
  sizeBytes?: number;
  annotated?: boolean;
}

export interface VideoFrameAttachment extends ImageAttachment {
  timestampLabel: string;
  seconds: number;
}

export interface VideoAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  previewUrl?: string;
  frames: VideoFrameAttachment[];
}

export interface DocumentAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  textExcerpt: string;
  isArchive?: boolean;
}

export type UiExperienceMode = 'easy' | 'pro';

export interface EasyStageStatus {
  currentStage: 1 | 2 | 3 | 4;
  label: string;
  done?: boolean;
  /** Terminal failure/pause: never shows an active 22% progress bar. */
  failed?: boolean;
  appTitle?: string;
}

export interface GuideStep {
  stepNumber: number;
  title: string;
  instruction: string;
  actionUrl?: string;
  actionLabel?: string;
  copyCommand?: string;
  visualDiagramSvg?: string;
  done?: boolean;
}

export type ImagePresetKind =
  | 'icon'
  | 'sprite'
  | 'banner'
  | 'thumbnail'
  | 'illustration'
  | 'custom';

export interface GeneratedImageAsset {
  id: string;
  prompt: string;
  preset: ImagePresetKind;
  dataUrl: string;
  assetPath: string;
  width: number;
  height: number;
  providerUsed: string;
}

export type SelfUpgradeStage =
  | 'preflight'
  | 'tree'
  | 'patching'
  | 'awaiting-confirm'
  | 'branch'
  | 'ci'
  | 'healing'
  | 'merging'
  | 'done'
  | 'cancelled'
  | 'theme-applied'
  | 'bg-applied'
  | 'theme-reset'
  | 'needs-pat'
  | 'error';

export interface SelfUpgradeFileDiff {
  path: string;
  lines: Array<{ type: 'same' | 'add' | 'remove'; text: string }>;
}

export interface TermuxExecCard {
  runId: string;
  command: string;
  status: 'pending' | 'running' | 'done' | 'error' | 'aborted';
  output: string;
  exitCode?: number;
  durationMs?: number;
  startedAt: number;
  safe?: boolean;
}

export interface SelfUpgradeStatus {
  kind: 'theme' | 'set-bg' | 'reset-theme' | 'code';
  stage: SelfUpgradeStage;
  stageLabel: string;
  repoSlug: string;
  branchName?: string;
  checkpointNote?: string;
  selectedFiles?: string[];
  diffs?: SelfUpgradeFileDiff[];
  ciStatus?: string;
  ciRunUrl?: string;
  apkDownloadUrl?: string;
  mergeCommitSha?: string;
  appliedThemeSummary?: string;
  healedAttempted?: boolean;
  error?: string;
  /** Live per-step timing for the pipeline card. */
  stageStartedAt?: number;
  stageDurationsMs?: Record<string, number>;
  totalElapsedMs?: number;
}

export interface VerificationSummary {
  ok: boolean;
  filesChecked: number;
  issues: string[];
  autoFixed?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoning?: string;
  statusPhase?: string;
  verificationSummary?: VerificationSummary;
  planOutline?: string;
  imageAttachments?: ImageAttachment[];
  videoAttachments?: Array<{
    id: string;
    name: string;
    sizeBytes: number;
    durationSec: number;
    frameCount: number;
  }>;
  docAttachments?: Array<{
    id: string;
    name: string;
    sizeBytes: number;
    mimeType: string;
  }>;
  easyProgress?: EasyStageStatus;
  guideSteps?: GuideStep[];
  generatedImages?: GeneratedImageAsset[];
  imageStudioPromptHint?: string;
  selfUpgrade?: SelfUpgradeStatus;
  termuxExec?: TermuxExecCard;
  clarificationCard?: ClarificationQuestionCard;
  createdAt: number;
  mode?: ComposerMode;
  targetStack?: TargetStack;
  /** Original prompt kept so a failed pipeline can resume without losing generated files. */
  pipelinePrompt?: string;
  /** True when the pipeline paused on an invalid key: the resume CTA updates the key first. */
  pipelineNeedsKey?: boolean;
  providerId?: string;
  providerName?: string;
  modelId?: string;
  isFree?: boolean;
  keyLabel?: string;
  latencyMs?: number;
  usage?: TokenUsageStats;
  switchBadge?: string;
  fallbackNotices?: string[];
  agentSteps?: AgentStepRecord[];
  /** Strict build gate result: preview/ready actions stay disabled when false. */
  buildGateOk?: boolean;
  /** Pending red/green review for files modified by AI (accept or revert). */
  diffReview?: {
    diffs: SelfUpgradeFileDiff[];
    originals: Record<string, string>;
  };
  pipelineMeta?: PipelineRunMeta;
  generatedFilesCount?: number;
  githubPush?: GitHubPushSummary;
  cooldownInfo?: {
    seconds: number;
    providerName: string;
    pendingPrompt?: string;
    providerSummary?: string;
  };
  error?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  systemPrompt?: string;
  messages: ChatThreadMessage[];
}

export type ChatThreadMessage = ChatMessage;

export interface GitHubConfig {
  username: string;
  repo: string;
  branch: string;
  token: string;
}

export type DeployTargetId =
  | 'railway'
  | 'github-pages'
  | 'render'
  | 'vercel'
  | 'netlify'
  | 'custom';

export interface DeployTargetsConfig {
  activeTarget: DeployTargetId;
  githubPagesBranch?: string;
  renderApiKey: string;
  renderServiceId: string;
  renderDeployHookUrl: string;
  vercelToken: string;
  vercelProjectId: string;
  vercelDeployHookUrl: string;
  netlifyToken: string;
  netlifySiteId: string;
  netlifyBuildHookUrl: string;
  customHookUrl: string;
  customAuthToken: string;
}

export interface RailwayConfig {
  token: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  liveUrl?: string;
  workerOffloadUrl?: string;
  offloadBuildsToRailway?: boolean;
}

export interface KeystoreConfig {
  keystoreBase64: string;
  keystorePassword: string;
  keyAlias: string;
  keyPassword: string;
}

export interface BuildPreferences {
  injectFirebase: boolean;
  injectAdMob: boolean;
  injectI18n: boolean;
  injectCrashLogger: boolean;
  enableProguardOptimization: boolean;
  webLookupEnabled: boolean;
}

export interface SecretEnvVar {
  id: string;
  key: string;
  value: string;
}

export interface WorkspaceCheckpoint {
  id: string;
  label: string;
  createdAt: number;
  fileCount: number;
  auto?: boolean;
  files: Record<string, GeneratedFile>;
}

export interface WorkspaceProject {
  id: string;
  name: string;
  targetStack: TargetStack;
  githubRepo: string;
  createdAt: number;
  updatedAt: number;
  threads: ChatThread[];
  activeThreadId: string | null;
  liveFiles: Record<string, GeneratedFile>;
  checkpoints: WorkspaceCheckpoint[];
  envVars: SecretEnvVar[];
  notes?: ProjectNoteItem[];
  teamMembers?: AiTeamMember[];
  activeTeamMemberId?: string | null;
  buildPrefs: BuildPreferences;
  railwayLiveUrl?: string;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'success' | 'warn' | 'error';
  source: 'AI' | 'APK' | 'GitHub' | 'Railway' | 'Queue' | 'Preview';
  message: string;
}

export interface QueuedJob {
  id: string;
  kind: 'build-pipeline' | 'github-push' | 'railway-deploy';
  title: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'running' | 'completed' | 'failed';
  createdAt: number;
  error?: string;
}

export interface ProviderDailyUsage {
  date: string;
  requests: number;
  tokens: number;
  fiveHourWindowStart?: number;
  fiveHourRequests?: number;
}

export interface PromptSnippet {
  id: string;
  label: string;
  prompt: string;
}

export interface InstalledAppInfo {
  appName: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  sourceDir: string;
  sizeBytes: number;
  isSystem: boolean;
  iconBase64?: string;
}

export interface GoogleAccountProfile {
  email: string;
  name?: string;
  avatarUrl?: string;
  accessToken?: string;
  expiresAt?: number;
  hasGeminiOAuthScope?: boolean;
  oauthClientId?: string;
  signedInAt: number;
  authMethod: 'oauth2' | 'android-account' | 'web-gis';
}

export interface AppSettings {
  uiMode?: UiExperienceMode;
  appLanguage?: AppLanguage;
  translateRepliesWithAi?: boolean;
  googleOAuthClientId?: string;
  agentProfile?: AgentProfileMode;
  effortLevel?: EffortLevel;
  speedMode?: SpeedMode;
  thinkingEffort?: ThinkingEffort;
  smartRoutingEnabled?: boolean;
  allowLocalhostFailover?: boolean;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  useFreeBuiltInMode: boolean;
  autoFallbackProviders: boolean;
  autoRetryAfterCooldown: boolean;
  turboMode: boolean;
  thinkingLevel: ThinkingLevel;
  targetStack: TargetStack;
  flutterConfig?: FlutterProjectConfig;
  /** Self-upgrade patches this repo (defaults to Clone X Pro itself). */
  selfUpgradeRepo?: string;
  /** Neural voice gender + speaking speed used by the Listen button. */
  voiceGender?: 'female' | 'male';
  voiceSpeed?: number;
  themePreset: ThemePreset;
  customTheme?: CustomThemeConfig;
  railway: RailwayConfig;
  deployTargets?: DeployTargetsConfig;
  keystore: KeystoreConfig;
  buildPrefs: BuildPreferences;
  freeEndpointPresets: Array<{
    id: string;
    name: string;
    baseUrl: string;
    modelId: string;
    apiKey?: string;
    enabled: boolean;
  }>;
}
