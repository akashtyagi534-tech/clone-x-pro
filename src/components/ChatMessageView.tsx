import { useEffect, useState, type MouseEvent } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  Film,
  FolderPlus,
  GitCommit,
  HelpCircle,
  KeyRound,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Terminal,
  Volume2,
  Zap,
} from 'lucide-react';
import { EasyProgressCard } from './EasyModeToggle';
import { VisualGuideCard } from './VisualGuideCard';
import { DiffViewer } from './DiffViewer';
import { LiveThinkingCard } from './LiveThinkingCard';
import { formatBytesCompact } from '../lib/mediaAnalyzer';
import { renderMarkdownHtml, stripInlineMarkdown } from '../lib/markdown';
import { formatElapsedDuration } from '../lib/voice';
import type {
  AgentStepKind,
  AgentStepRecord,
  ChatMessage,
  ClarificationOption,
  GeneratedFile,
  PipelineRunMeta,
  TermuxExecCard,
} from '../types/ai';

interface ChatMessageViewProps {
  message: ChatMessage;
  isStreaming?: boolean;
  isSpeaking?: boolean;
  activeCooldownSeconds?: number;
  autoRetryAfterCooldown?: boolean;
  onToggleAutoRetry?: (val: boolean) => void;
  onToggleSpeak?: (message: ChatMessage) => void;
  onRetry?: () => void;
  onOpenLiveFiles?: () => void;
  onOpenPreviewApp?: () => void;
  onPushApk?: () => void;
  onExportZip?: () => void;
  onUndoCheckpoint?: () => void;
  onSelectClarification?: (messageId: string, option: ClarificationOption) => void;
  onOpenApiKeys?: () => void;
  onInjectGeneratedImage?: (file: GeneratedFile) => void;
  onOpenImageStudioWithPrompt?: (prompt: string) => void;
  onBuildPlan?: (plan: string) => void;
  onSaveGitHubPat?: (token: string) => void;
  onInstallSelfUpgradeApk?: (apkUrl: string) => void;
  onAutoFixBuildError?: (actionsUrl: string) => void;
  onResumePipeline?: (message: ChatMessage, stepNumber: number) => void;
  onResolveDiffReview?: (
    message: ChatMessage,
    action: 'accept-all' | 'accept-file' | 'revert-file',
    path?: string
  ) => void;
  onConfirmSelfUpgradePush?: (confirmed: boolean) => void;
  onTermuxRun?: (message: ChatMessage) => void;
  onTermuxAbort?: (message: ChatMessage) => void;
}

function StepStatusPill({ step }: { step: AgentStepRecord }) {
  const label =
    step.status === 'retrying' && step.cooldownRemainingSec
      ? `Retrying ${step.cooldownRemainingSec}s`
      : step.status === 'passed'
        ? 'Passed'
        : step.status === 'running'
          ? 'Running'
          : step.status === 'done'
            ? 'Done'
            : step.status === 'blocked'
              ? 'Blocked'
              : step.status === 'error'
                ? 'Error'
                : 'Queued';

  return <span className={`cx-pill ${step.status}`}>{label}</span>;
}

const STEP_KIND_META: Record<AgentStepKind, { label: string; color: string }> = {
  agent: { label: 'Agent', color: '#38bdf8' },
  plan: { label: 'Plan', color: '#a78bfa' },
  build: { label: 'Build', color: '#34d399' },
  verify: { label: 'Verify', color: '#fbbf24' },
  thought: { label: 'Thought', color: '#60a5fa' },
  file: { label: 'File', color: '#f472b6' },
  command: { label: 'Command', color: '#fb923c' },
};

function StepKindIcon({ kind, size = 12 }: { kind?: AgentStepKind; size?: number }) {
  switch (kind) {
    case 'plan':
      return <Brain size={size} color={STEP_KIND_META.plan.color} />;
    case 'build':
      return <FileCode2 size={size} color={STEP_KIND_META.build.color} />;
    case 'verify':
      return <Check size={size} color={STEP_KIND_META.verify.color} />;
    case 'thought':
      return <Brain size={size} color={STEP_KIND_META.thought.color} />;
    case 'file':
      return <FileText size={size} color={STEP_KIND_META.file.color} />;
    case 'command':
      return <Terminal size={size} color={STEP_KIND_META.command.color} />;
    default:
      return <Zap size={size} color={STEP_KIND_META.agent.color} />;
  }
}

function formatStepDuration(ms?: number): string {
  if (ms === undefined || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

function FlutterBuildTracker({
  message,
  isStreaming,
}: {
  message: ChatMessage;
  isStreaming: boolean;
}) {
  const pushed = Boolean(message.githubPush);
  const ready = Boolean(message.githubPush?.apkUrl);
  const apkUrl = message.githubPush?.apkUrl;

  const stages: Array<{ label: string; state: 'done' | 'active' | 'pending' }> = [
    {
      label: 'Files generated & queued',
      state: pushed ? 'done' : isStreaming ? 'active' : 'done',
    },
    {
      label: 'Flutter SDK + dependencies installed',
      state: pushed ? 'done' : 'pending',
    },
    {
      label: 'Building release APK (GitHub Actions)',
      state: ready ? 'done' : pushed ? 'active' : 'pending',
    },
    {
      label: 'Ready to Download',
      state: ready ? 'done' : 'pending',
    },
  ];

  return (
    <div
      className="cx-ide-card"
      style={{ padding: 10, marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 6 }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 12,
          fontWeight: 700,
          color: '#7dd3fc',
        }}
      >
        <RefreshCw size={13} className={!ready && pushed ? 'cx-spin' : undefined} />
        Live Build Status · Flutter APK
      </div>
      {stages.map((stage, idx) => (
        <div
          key={stage.label}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            fontSize: 11.5,
            color:
              stage.state === 'done'
                ? '#34d399'
                : stage.state === 'active'
                  ? 'var(--accent-primary)'
                  : 'var(--text-muted)',
            fontWeight: stage.state === 'active' ? 600 : 400,
          }}
        >
          {stage.state === 'done' ? (
            <Check size={12} color="#10b981" />
          ) : stage.state === 'active' ? (
            <RefreshCw size={12} className="cx-spin" />
          ) : (
            <Circle size={9} />
          )}
          <span>
            {idx + 1}. {stage.label}
          </span>
        </div>
      ))}
      {apkUrl && (
        <a
          href={apkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="cx-primary-btn"
          style={{ textDecoration: 'none', justifyContent: 'center', fontSize: 12, padding: '7px 10px' }}
        >
          <Download size={13} /> Download APK
        </a>
      )}
    </div>
  );
}

function TermuxExecCardView({
  card,
  onRun,
  onAbort,
}: {
  card: TermuxExecCard;
  onRun?: () => void;
  onAbort?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (card.status !== 'running') return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [card.status]);

  const elapsedMs =
    card.durationMs ??
    (card.status === 'running' && card.startedAt > 0 ? Math.max(0, now - card.startedAt) : 0);
  const elapsedLabel =
    elapsedMs < 1000 ? `${Math.round(elapsedMs)}ms` : `${(elapsedMs / 1000).toFixed(1)}s`;

  const statusLabel =
    card.status === 'pending'
      ? 'Awaiting approval'
      : card.status === 'running'
        ? 'Executing in Termux...'
        : card.status === 'done'
          ? card.exitCode === 0
            ? '✓ Done'
            : `✗ Exit code ${card.exitCode ?? -1}`
          : card.status === 'aborted'
            ? 'Aborted'
            : 'Bridge error';

  const statusColor =
    card.status === 'running'
      ? '#7dd3fc'
      : card.status === 'done' && card.exitCode === 0
        ? '#34d399'
        : card.status === 'pending'
          ? '#fbbf24'
          : '#f87171';

  return (
    <div className="cx-ide-card" style={{ padding: 10, marginBottom: 10 }}>
      <button
        type="button"
        className="cx-ide-card-header"
        onClick={() => setOpen((v) => !v)}
        style={{ padding: 0 }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Terminal size={13} color="#fb923c" />
          <span style={{ fontWeight: 700, fontSize: 12 }}>Executing in Termux…</span>
          <span className="cx-mono" style={{ fontSize: 10.5, color: statusColor, fontWeight: 700 }}>
            {statusLabel}
          </span>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span className="cx-mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
            {elapsedLabel}
          </span>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>

      {open && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div
            className="cx-mono"
            style={{
              padding: '6px 8px',
              borderRadius: 8,
              background: 'rgba(8, 10, 15, 0.6)',
              border: '1px solid var(--border-subtle)',
              fontSize: 11.5,
              color: '#fdba74',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            $ {card.command}
          </div>

          <pre
            style={{
              margin: 0,
              padding: 8,
              minHeight: 42,
              maxHeight: 220,
              overflowY: 'auto',
              overflowX: 'hidden',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              borderRadius: 8,
              background: '#06090f',
              border: '1px solid var(--border-subtle)',
              fontSize: 10.5,
              lineHeight: 1.45,
              color: '#cbd5e1',
            }}
          >
            {card.output || (card.status === 'running' ? 'Waiting for output…' : '(no output yet)')}
          </pre>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {card.status === 'pending' && onRun && (
              <button
                type="button"
                className="cx-primary-btn"
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={onRun}
              >
                <Play size={12} /> Run Command
              </button>
            )}
            {(card.status === 'running' || card.status === 'pending') && onAbort && (
              <button
                type="button"
                className="cx-secondary-btn"
                style={{ padding: '5px 10px', fontSize: 11.5, color: '#f87171' }}
                onClick={onAbort}
              >
                <Square size={11} /> {card.status === 'pending' ? 'Cancel' : 'Stop / Abort'}
              </button>
            )}
            {card.status === 'pending' && (
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                Ask-first mode: command approve karein ya cancel.
              </span>
            )}
            {card.safe && (
              <span className="cx-badge free" style={{ fontSize: 9.5 }}>
                safe command
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function formatStepClock(ms?: number): string {
  if (!ms || ms < 0) return '00:00';
  const total = Math.floor(ms / 1000);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatStageSeconds(ms?: number): string {
  if (ms === undefined || ms <= 0) return '';
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function PipelineLiveHeader({
  meta,
  isStreaming,
}: {
  meta: PipelineRunMeta;
  isStreaming: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isStreaming || meta.finished) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [isStreaming, meta.finished]);

  const elapsedMs = meta.finished ? meta.elapsedMs ?? 0 : Math.max(0, now - meta.startedAt);
  const elapsedLabel = formatStepDuration(elapsedMs) || '0ms';
  const isLive = isStreaming && !meta.finished;

  return (
    <div
      className="cx-ide-card cx-live-header"
      style={{
        position: 'sticky',
        top: 4,
        zIndex: 6,
        padding: 10,
        marginBottom: 8,
        borderColor: isLive ? 'rgba(56, 189, 248, 0.45)' : 'rgba(16, 185, 129, 0.35)',
        background: 'var(--bg-secondary)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span
          className="cx-mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11.5,
            fontWeight: 700,
            color: isLive ? '#7dd3fc' : '#6ee7b7',
          }}
        >
          <span className={`cx-live-dot ${isLive ? 'live' : 'done'}`} />
          {meta.finished ? 'Done' : isLive ? `Working ${elapsedLabel}` : 'Idle'}
          {' · '}
          {meta.toolCalls} tool call{meta.toolCalls === 1 ? '' : 's'}
          {' · '}
          {meta.thoughts} thought{meta.thoughts === 1 ? '' : 's'}
        </span>
        {meta.agentCount ? (
          <span className="cx-badge connected cx-mono" style={{ fontSize: 10.5 }}>
            {meta.agentCount} agent{meta.agentCount === 1 ? '' : 's'}
          </span>
        ) : null}
      </div>
      {meta.statusLabel && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            marginTop: 6,
            fontSize: 11.5,
            color: 'var(--text-secondary)',
          }}
        >
          {isLive && <RefreshCw size={11} className="cx-spin" />}
          <span
            style={{
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {meta.statusLabel}
          </span>
        </div>
      )}
    </div>
  );
}

export function ChatMessageView({
  message,
  isStreaming = false,
  isSpeaking = false,
  activeCooldownSeconds = 0,
  autoRetryAfterCooldown = false,
  onToggleAutoRetry,
  onToggleSpeak,
  onRetry,
  onOpenLiveFiles,
  onOpenPreviewApp,
  onPushApk,
  onExportZip,
  onUndoCheckpoint,
  onSelectClarification,
  onOpenApiKeys,
  onInjectGeneratedImage,
  onOpenImageStudioWithPrompt,
  onBuildPlan,
  onSaveGitHubPat,
  onInstallSelfUpgradeApk,
  onAutoFixBuildError,
  onResumePipeline,
  onResolveDiffReview,
  onConfirmSelfUpgradePush,
  onTermuxRun,
  onTermuxAbort,
}: ChatMessageViewProps) {
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [patDraft, setPatDraft] = useState('');
  const [patSubmitted, setPatSubmitted] = useState(false);
  const [stageTickNow, setStageTickNow] = useState(() => Date.now());

  const selfUpgradeStage = message.selfUpgrade?.stage;
  const selfUpgradeLive =
    Boolean(message.selfUpgrade) &&
    ![
      'done',
      'error',
      'cancelled',
      'needs-pat',
      'awaiting-confirm',
      'theme-applied',
      'bg-applied',
      'theme-reset',
    ].includes(selfUpgradeStage || '');

  useEffect(() => {
    if (!selfUpgradeLive) return;
    const timer = setInterval(() => setStageTickNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [selfUpgradeLive, selfUpgradeStage]);

  useEffect(() => {
    // A new pipeline status means the previous PAT attempt is no longer "pending".
    setPatSubmitted(false);
  }, [message.selfUpgrade?.stageLabel]);

  if (message.role === 'user') {
    return (
      <div className="cx-msg-row user">
        {message.imageAttachments && message.imageAttachments.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            {message.imageAttachments.map((img) => (
              <img
                key={img.id}
                src={img.dataUrl}
                alt={img.name}
                style={{
                  width: 96,
                  height: 96,
                  objectFit: 'cover',
                  borderRadius: 10,
                  border: '1px solid var(--border-strong)',
                }}
              />
            ))}
          </div>
        )}
        {(message.videoAttachments?.length || message.docAttachments?.length) ? (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            {message.videoAttachments?.map((v) => (
              <span key={v.id} className="cx-badge cx-mono" style={{ gap: 5 }}>
                <Film size={11} color="#f472b6" />
                {v.name} ({v.frameCount} frames • {v.durationSec}s)
              </span>
            ))}
            {message.docAttachments?.map((d) => (
              <span key={d.id} className="cx-badge cx-mono" style={{ gap: 5 }}>
                <FileText size={11} color="#fbbf24" />
                {d.name} ({formatBytesCompact(d.sizeBytes)})
              </span>
            ))}
          </div>
        ) : null}
        <div className="cx-user-bubble">{message.content}</div>
      </div>
    );
  }

  const handleContainerClick = async (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest('.cx-copy-btn') as HTMLButtonElement | null;
    if (!btn) return;
    const encoded = btn.getAttribute('data-copy-code');
    if (!encoded) return;
    try {
      await navigator.clipboard.writeText(decodeURIComponent(encoded));
      btn.textContent = 'Copied ✓';
      setTimeout(() => {
        btn.textContent = 'Copy';
      }, 1600);
    } catch {
      btn.textContent = 'Failed';
    }
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const html = renderMarkdownHtml(message.content);
  const liveSeconds =
    activeCooldownSeconds > 0
      ? activeCooldownSeconds
      : message.cooldownInfo?.seconds || 0;

  return (
    <div className="cx-msg-row assistant">
      <div className="cx-assistant-wrap" onClick={handleContainerClick}>
        {/* Header Metadata */}
        <div className="cx-assistant-meta">
          <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
            {message.providerName || 'Clone X Pro'}
          </span>
          {message.isFree &&
            (!message.keyLabel || /free|no key|keyless/i.test(message.keyLabel)) && (
              <span className="cx-free-glow">
                <Zap size={10} /> FREE • No Key Needed
              </span>
            )}
          {message.modelId && <span className="cx-badge cx-mono">{message.modelId}</span>}
          {message.keyLabel && !/free|no key|keyless/i.test(message.keyLabel) && (
            <span className="cx-badge">{message.keyLabel}</span>
          )}
          {message.switchBadge && (
            <span
              className="cx-badge connected"
              title="Instant multi-provider auto-failover active"
              style={{ fontSize: 10.5 }}
            >
              <RefreshCw size={10} /> {message.switchBadge}
            </span>
          )}
          {message.generatedFilesCount && message.generatedFilesCount > 0 && onOpenLiveFiles && (
            <button
              type="button"
              className="cx-copy-btn"
              onClick={onOpenLiveFiles}
              style={{
                marginLeft: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                borderColor: 'rgba(56, 189, 248, 0.45)',
                color: '#7dd3fc',
              }}
            >
              <FileCode2 size={12} /> {message.generatedFilesCount} Files
            </button>
          )}
        </div>

        {/* Fallback / Status Notices (hidden when compact header switchBadge already summarizes recovery) */}
        {!message.switchBadge &&
          message.fallbackNotices &&
          message.fallbackNotices.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
            {message.fallbackNotices.map((notice, idx) => (
              <div key={idx} className="cx-badge warn" style={{ width: 'fit-content' }}>
                <RefreshCw size={11} />
                <span>{notice}</span>
              </div>
            ))}
          </div>
        )}

        {/* Live agent execution header & timeline status (AntiGem-style) */}
        {!message.easyProgress && message.pipelineMeta && (
          <PipelineLiveHeader meta={message.pipelineMeta} isStreaming={isStreaming} />
        )}

        {/* Interactive Clarification / Preference Question Card */}
        {message.clarificationCard && (
          <div
            style={{
              padding: 12,
              borderRadius: 12,
              background: message.clarificationCard.selectedLabel
                ? 'rgba(16, 185, 129, 0.08)'
                : 'var(--bg-elevated)',
              border: message.clarificationCard.selectedLabel
                ? '1px solid rgba(16, 185, 129, 0.35)'
                : '1px solid var(--accent-soft-border)',
              marginBottom: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: message.clarificationCard.selectedLabel
                    ? '#34d399'
                    : 'var(--accent-primary)',
                }}
              >
                <HelpCircle size={14} />
                <span>{message.clarificationCard.question}</span>
              </span>
              {message.clarificationCard.selectedLabel && (
                <span className="cx-badge free">Preferences Submitted</span>
              )}
            </div>

            {message.clarificationCard.selectedLabel ? (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Selected option: <strong>{message.clarificationCard.selectedLabel}</strong>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                {message.clarificationCard.options.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="cx-secondary-btn"
                    onClick={() => onSelectClarification?.(message.id, opt)}
                    style={{
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      textAlign: 'left',
                      gap: 3,
                      padding: '9px 10px',
                      borderRadius: 10,
                    }}
                  >
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                      {opt.title}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 400 }}>
                      {opt.subtitle}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Beginner Easy Mode Progress Bar & One-Tap Finish Card */}
        {message.easyProgress && !message.cooldownInfo && !message.error && (
          <EasyProgressCard
            status={message.easyProgress}
            generatedFilesCount={message.generatedFilesCount}
            githubPush={message.githubPush}
            onPreviewApp={onOpenPreviewApp}
            onPushApk={onPushApk}
            onExportZip={onExportZip}
            onUndoCheckpoint={onUndoCheckpoint}
          />
        )}

        {/* Collapsible Live Thinking accordion (Claude / DeepSeek / AntiGem style) */}
        {!message.easyProgress && (message.reasoning || isStreaming) && (
          <LiveThinkingCard
            reasoning={message.reasoning}
            isStreaming={isStreaming}
            statusPhase={message.statusPhase}
            steps={message.agentSteps}
            startedAt={message.pipelineMeta?.startedAt}
            elapsedMs={message.pipelineMeta?.elapsedMs ?? message.latencyMs}
          />
        )}

        {/* Plan Mode Outline → one-tap Build */}
        {message.planOutline && (
          <div
            className="cx-ide-card"
            style={{
              padding: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                color: 'var(--text-secondary)',
              }}
            >
              <FileCode2 size={13} color="#38bdf8" /> Architecture plan ready
            </span>
            {onBuildPlan && (
              <button
                type="button"
                className="cx-primary-btn"
                style={{ padding: '4px 10px', fontSize: 11.5 }}
                onClick={() => onBuildPlan(message.planOutline!)}
              >
                <Play size={12} /> Build This Plan
              </button>
            )}
          </div>
        )}

        {/* 11-Agent Action / Step Log Cards (hidden in Beginner Easy Mode to avoid jargon) */}
        {!message.easyProgress && message.agentSteps && message.agentSteps.length > 0 && (
          <div className="cx-ide-card" style={{ padding: 8 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
                padding: '2px 2px',
                fontSize: 11.5,
                fontWeight: 600,
                color: '#cbd5e1',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={13} color="var(--accent-primary)" /> Action / Step Log
              </span>
              <span className="cx-mono" style={{ fontSize: 11, color: 'var(--free-green-text)' }}>
                {message.agentSteps.filter((s) => s.status === 'done' || s.status === 'passed').length}/
                {message.agentSteps.length} complete
              </span>
            </div>

            <div className="cx-step-list" style={{ marginBottom: 0 }}>
              {message.agentSteps.map((step) => {
                const isOpen = Boolean(expandedSteps[step.id]);
                return (
                  <div key={step.id} className="cx-step-item">
                    <button
                      type="button"
                      className="cx-step-row"
                      onClick={() =>
                        setExpandedSteps((prev) => ({ ...prev, [step.id]: !prev[step.id] }))
                      }
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <StepKindIcon kind={step.kind} />
                          <span className="cx-mono" style={{ fontSize: 11, color: 'var(--accent-primary)' }}>
                            #{step.id}
                          </span>
                          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                            {step.name}
                          </span>
                          {step.kind && (
                            <span className="cx-badge cx-mono" style={{ fontSize: 9.5 }}>
                              {STEP_KIND_META[step.kind].label}
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-secondary)',
                            marginTop: 2,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {stripInlineMarkdown(step.summary)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {step.durationMs !== undefined && step.durationMs > 0 && (
                          <span
                            className="cx-mono"
                            style={{ fontSize: 10, color: 'var(--text-muted)' }}
                          >
                            {formatStepDuration(step.durationMs)}
                          </span>
                        )}
                        <StepStatusPill step={step} />
                        {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="cx-ide-card-body">
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
                          {step.providerName && (
                            <span className="cx-badge cx-mono">{step.providerName}</span>
                          )}
                          {step.modelId && (
                            <span className="cx-badge cx-mono">{step.modelId}</span>
                          )}
                          {step.phaseLabel && (
                            <span className="cx-badge">{step.phaseLabel}</span>
                          )}
                          {step.exitCode !== undefined && (
                            <span
                              className={`cx-badge ${step.exitCode === 0 ? 'connected' : 'warn'}`}
                            >
                              exit {step.exitCode}
                            </span>
                          )}
                          {step.toolCalls ? (
                            <span className="cx-badge cx-mono">
                              {step.toolCalls} call{step.toolCalls === 1 ? '' : 's'}
                            </span>
                          ) : null}
                        </div>
                        {step.filePath && (
                          <div
                            className="cx-mono"
                            style={{ fontSize: 11, color: '#7dd3fc', marginBottom: 6 }}
                          >
                            {step.filePath}
                            {step.lineStart !== undefined
                              ? ` (lines ${step.lineStart}-${step.lineEnd ?? step.lineStart})`
                              : ''}
                          </div>
                        )}
                        {step.preview && (
                          <pre
                            style={{
                              margin: '0 0 6px',
                              padding: 8,
                              borderRadius: 8,
                              background: 'rgba(8, 10, 15, 0.6)',
                              border: '1px solid var(--border-subtle)',
                              fontSize: 10.5,
                              overflowX: 'auto',
                              whiteSpace: 'pre-wrap',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {step.preview}
                          </pre>
                        )}
                        {step.filesProduced.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
                            {step.filesProduced.map((f) => (
                              <span key={f} className="cx-badge connected cx-mono">
                                {f}
                              </span>
                            ))}
                          </div>
                        )}
                        <div
                          dangerouslySetInnerHTML={{
                            __html: renderMarkdownHtml(step.thought || step.summary),
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {!isStreaming && onResumePipeline && message.pipelinePrompt && (() => {
              const erroredIdx = message.agentSteps.findIndex(
                (s) => s.status === 'error' || s.status === 'blocked'
              );
              if (erroredIdx === -1) return null;
              return (
                <div
                  style={{
                    marginTop: 8,
                    paddingTop: 8,
                    borderTop: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 11.5, color: '#fbbf24' }}>
                    ⚠ Step {erroredIdx + 1} failed — generated files safe hain.
                  </span>
                  <button
                    type="button"
                    className="cx-primary-btn"
                    style={{ fontSize: 12, padding: '6px 10px' }}
                    onClick={() => {
                      if (message.pipelineNeedsKey) onOpenApiKeys?.();
                      onResumePipeline(message, erroredIdx + 1);
                    }}
                  >
                    <RotateCcw size={12} />
                    {message.pipelineNeedsKey
                      ? 'Update Key & Resume'
                      : erroredIdx === 0
                        ? 'Retry Step 1'
                        : `Resume from Step ${erroredIdx + 1}`}
                  </button>
                </div>
              );
            })()}

            {!isStreaming &&
              message.buildGateOk !== false &&
              (message.generatedFilesCount || 0) > 0 &&
              message.agentSteps.some((s) => s.status === 'done' || s.status === 'passed') && (
                <div
                  style={{
                    marginTop: 8,
                    paddingTop: 8,
                    borderTop: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  {message.targetStack === 'flutter'
                    ? onPushApk && (
                        <button
                          type="button"
                          className="cx-primary-btn"
                          onClick={onPushApk}
                          style={{ flex: '1 1 130px', justifyContent: 'center', fontSize: 12, padding: '7px 10px' }}
                        >
                          <GitCommit size={13} /> Push &amp; Build APK
                        </button>
                      )
                    : onOpenPreviewApp && (
                        <button
                          type="button"
                          className="cx-primary-btn"
                          onClick={onOpenPreviewApp}
                          style={{ flex: '1 1 130px', justifyContent: 'center', fontSize: 12, padding: '7px 10px' }}
                        >
                          <Eye size={13} /> Play / Preview App ({message.generatedFilesCount})
                        </button>
                      )}
                  {onExportZip && (
                    <button
                      type="button"
                      className="cx-secondary-btn"
                      onClick={onExportZip}
                      style={{ flex: '1 1 130px', justifyContent: 'center', fontSize: 12, padding: '7px 10px' }}
                    >
                      <Download size={13} color="var(--accent-primary)" /> Download / Export
                    </button>
                  )}
                  {onUndoCheckpoint && (
                    <button
                      type="button"
                      className="cx-secondary-btn"
                      onClick={onUndoCheckpoint}
                      style={{ flex: '1 1 125px', justifyContent: 'center', fontSize: 12, padding: '7px 10px' }}
                    >
                      <RotateCcw size={13} color="#f59e0b" /> Checkpoint Undo
                    </button>
                  )}
                </div>
              )}
          </div>
        )}

        {/* Chat-Driven Self-Upgrade Progress, Red/Green Diff & Release APK Card */}
        {message.selfUpgrade && (() => {
          const su = message.selfUpgrade;
          const isSuccessStage =
            su.stage === 'done' ||
            su.stage === 'theme-applied' ||
            su.stage === 'bg-applied' ||
            su.stage === 'theme-reset';
          const isWarnStage =
            su.stage === 'needs-pat' ||
            su.stage === 'awaiting-confirm' ||
            su.stage === 'cancelled';
          const isErrStage = su.stage === 'error';
          const showSevenStages =
            su.kind === 'code' && su.stage !== 'needs-pat' && su.stage !== 'cancelled';

          const pipelineSteps: Array<{ key: string; label: string }> = [
            { key: 'preflight', label: 'Pre-flight (PAT & repo check)' },
            { key: 'tree', label: 'Reading target files' },
            { key: 'patching', label: 'Generating surgical patch & diff' },
            { key: 'branch', label: 'Creating safe branch & committing' },
            { key: 'ci', label: 'Running GitHub Actions APK build' },
            { key: 'healing', label: 'Auto-healing (if failed)' },
            { key: 'merging', label: 'Merging to main & APK Ready' },
          ];

          const stageOrder: Record<string, number> = {
            preflight: 0,
            tree: 1,
            patching: 2,
            'awaiting-confirm': 3,
            branch: 3,
            ci: 4,
            healing: 5,
            merging: 6,
            done: 7,
          };
          const currentIdx = stageOrder[su.stage] ?? 0;
          const liveStageMs = su.stageStartedAt
            ? Math.max(0, stageTickNow - su.stageStartedAt)
            : 0;
          const liveTotalMs =
            (su.totalElapsedMs || 0) + (selfUpgradeLive ? liveStageMs : 0);

          const getStepState = (
            idx: number
          ): 'done' | 'active' | 'skipped' | 'error' | 'pending' => {
            if (su.stage === 'done') {
              if (idx === 5 && !su.healedAttempted) return 'skipped';
              return 'done';
            }
            if (isErrStage) {
              if (idx < currentIdx) return 'done';
              if (idx === currentIdx) return 'error';
              return 'pending';
            }
            if (idx === 5) {
              if (su.stage === 'healing') return 'active';
              if (su.stage === 'merging') return su.healedAttempted ? 'done' : 'skipped';
              if (su.stage === 'ci' && su.healedAttempted) return 'done';
              return 'pending';
            }
            if (idx === 4 && su.stage === 'ci' && su.healedAttempted) return 'active';
            if (idx < currentIdx) return 'done';
            if (idx === currentIdx) return 'active';
            return 'pending';
          };

          const cardTitle =
            su.kind === 'theme'
              ? 'Live Theme Self-Upgrade'
              : su.kind === 'set-bg'
                ? 'Live Wallpaper & Background Applied'
                : su.kind === 'reset-theme'
                  ? 'Default Obsidian Theme Restored'
                  : su.stage === 'needs-pat'
                    ? 'GitHub PAT Required for Code Upgrades'
                    : `Self-Upgrade Pipeline (${su.repoSlug})`;

          return (
            <div
              style={{
                padding: 11,
                borderRadius: 11,
                background: isSuccessStage
                  ? 'rgba(16, 185, 129, 0.08)'
                  : isWarnStage
                    ? 'rgba(245, 158, 11, 0.08)'
                    : isErrStage
                      ? 'rgba(239, 68, 68, 0.08)'
                      : 'var(--bg-elevated)',
                border: isSuccessStage
                  ? '1px solid rgba(16, 185, 129, 0.4)'
                  : isWarnStage
                    ? '1px solid rgba(245, 158, 11, 0.4)'
                    : isErrStage
                      ? '1px solid rgba(239, 68, 68, 0.4)'
                      : '1px solid var(--border-strong)',
                marginBottom: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>{cardTitle}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  {liveTotalMs > 0 && (
                    <span className="cx-mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      Total: {formatStepClock(liveTotalMs)}
                    </span>
                  )}
                  <span className="cx-mono cx-badge connected">{su.stage}</span>
                </span>
              </div>

              <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                {stripInlineMarkdown(su.stageLabel)}
              </div>

              {su.stage === 'needs-pat' && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: 10,
                    borderRadius: 10,
                    background: 'rgba(56, 189, 248, 0.06)',
                    border: '1px solid rgba(56, 189, 248, 0.28)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontWeight: 700,
                      color: '#7dd3fc',
                    }}
                  >
                    <KeyRound size={14} /> 3-step setup (1 minute)
                  </div>
                  <ol
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      color: 'var(--text-secondary)',
                      lineHeight: 1.45,
                    }}
                  >
                    <li>
                      <a
                        href="https://github.com/settings/tokens"
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#38bdf8', fontWeight: 600 }}
                      >
                        github.com/settings/tokens
                      </a>{' '}
                      kholo → <strong>Generate new token (classic)</strong>.
                    </li>
                    <li>
                      Scopes me <strong>repo</strong> aur <strong>workflow</strong> tick karo.
                    </li>
                    <li>Generate karke token copy karo aur neeche paste kar do.</li>
                  </ol>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <input
                      className="cx-input"
                      type="password"
                      autoComplete="off"
                      placeholder="Paste GitHub PAT (ghp_… / github_pat_…)"
                      value={patDraft}
                      onChange={(e) => setPatDraft(e.target.value)}
                      style={{ flex: '1 1 180px', minWidth: 0 }}
                    />
                    <button
                      type="button"
                      className="cx-primary-btn"
                      disabled={!patDraft.trim() || !onSaveGitHubPat}
                      onClick={() => {
                        const token = patDraft.trim();
                        if (!token) return;
                        setPatDraft('');
                        setPatSubmitted(true);
                        onSaveGitHubPat?.(token);
                      }}
                    >
                      <KeyRound size={13} /> Save PAT
                    </button>
                  </div>
                  <div className="cx-mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    Token sirf aapke device par save hota hai · target: {su.repoSlug}
                  </div>
                  {patSubmitted && (
                    <div
                      className="cx-mono"
                      style={{ fontSize: 11, color: '#34d399', fontWeight: 600 }}
                    >
                      ✓ PAT saved locally — upgrade turant verify hoke resume hogi.
                    </div>
                  )}
                </div>
              )}

              {su.appliedThemeSummary && (
                <div className="cx-mono" style={{ fontSize: 11, color: '#34d399' }}>
                  ✓ {su.appliedThemeSummary}
                </div>
              )}

              {showSevenStages && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    padding: '6px 8px',
                    borderRadius: 8,
                    background: 'rgba(8, 10, 15, 0.45)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {pipelineSteps.map((st, idx) => {
                    const state = getStepState(idx);
                    return (
                      <div
                        key={st.key}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 7,
                          fontSize: 11.5,
                          color:
                            state === 'done'
                              ? '#34d399'
                              : state === 'active'
                                ? 'var(--accent-primary)'
                                : state === 'error'
                                  ? '#f87171'
                                  : 'var(--text-muted)',
                          fontWeight: state === 'active' ? 600 : 400,
                        }}
                      >
                        {state === 'done' ? (
                          <Check size={12} color="#10b981" />
                        ) : state === 'active' ? (
                          <RefreshCw size={12} className="cx-spin" color="var(--accent-primary)" />
                        ) : state === 'error' ? (
                          <AlertTriangle size={12} color="#ef4444" />
                        ) : (
                          <Circle size={10} />
                        )}
                        <span style={{ flex: 1, minWidth: 0 }}>
                          {`${idx + 1}. ${st.label}${state === 'skipped' ? ' (skipped)' : ''}`}
                        </span>
                        {state === 'active' && selfUpgradeLive ? (
                          <span className="cx-mono" style={{ fontSize: 10, color: '#7dd3fc' }}>
                            {formatStepClock(liveStageMs)}
                          </span>
                        ) : state === 'done' ? (
                          <span className="cx-mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                            {formatStageSeconds(su.stageDurationsMs?.[st.key] || 0)}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}

              {su.checkpointNote && (
                <div className="cx-mono" style={{ fontSize: 11, color: '#34d399' }}>
                  ✓ {su.checkpointNote}
                </div>
              )}

              {su.branchName && (
                <div className="cx-mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Branch: {su.branchName}
                  {su.ciStatus ? ` • CI: ${su.ciStatus}` : ''}
                  {su.mergeCommitSha ? ` • Merged: ${su.mergeCommitSha.slice(0, 8)}` : ''}
                </div>
              )}

              {su.diffs && su.diffs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {su.diffs.map((d) => (
                    <div
                      key={d.path}
                      style={{
                        borderRadius: 8,
                        overflow: 'hidden',
                        border: '1px solid var(--border-subtle)',
                        background: '#06090f',
                      }}
                    >
                      <div
                        className="cx-mono"
                        style={{
                          padding: '4px 8px',
                          fontSize: 11,
                          background: 'var(--code-header-bg)',
                          color: 'var(--accent-primary)',
                          borderBottom: '1px solid var(--border-subtle)',
                        }}
                      >
                        {d.path}
                      </div>
                      <div className="cx-mono" style={{ maxHeight: 160, overflowY: 'auto', fontSize: 10.5 }}>
                        {d.lines.map((ln, idx) => (
                          <div
                            key={idx}
                            style={{
                              padding: '1px 8px',
                              whiteSpace: 'pre',
                              overflowX: 'auto',
                              background:
                                ln.type === 'add'
                                  ? 'rgba(16, 185, 129, 0.16)'
                                  : ln.type === 'remove'
                                    ? 'rgba(239, 68, 68, 0.16)'
                                    : 'transparent',
                              color:
                                ln.type === 'add'
                                  ? '#6ee7b7'
                                  : ln.type === 'remove'
                                    ? '#fca5a5'
                                    : '#94a3b8',
                            }}
                          >
                            {ln.type === 'add' ? '+ ' : ln.type === 'remove' ? '- ' : '  '}
                            {ln.text}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {su.stage === 'awaiting-confirm' && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 8,
                    padding: 9,
                    borderRadius: 9,
                    background: 'rgba(245, 158, 11, 0.08)',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                  }}
                >
                  <span style={{ fontSize: 11.5, color: '#fbbf24', flex: '1 1 150px' }}>
                    Review the diff above. Confirm karne par hi GitHub par push hoga.
                  </span>
                  <button
                    type="button"
                    className="cx-primary-btn"
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    disabled={!onConfirmSelfUpgradePush}
                    onClick={() => onConfirmSelfUpgradePush?.(true)}
                  >
                    <GitCommit size={13} /> Confirm Push to GitHub
                  </button>
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    disabled={!onConfirmSelfUpgradePush}
                    onClick={() => onConfirmSelfUpgradePush?.(false)}
                  >
                    Cancel
                  </button>
                </div>
              )}

              {isErrStage && onResumePipeline && message.pipelinePrompt && (
                <button
                  type="button"
                  className="cx-primary-btn"
                  style={{ alignSelf: 'flex-start', padding: '6px 12px', fontSize: 12 }}
                  onClick={() => onResumePipeline(message, Math.max(1, currentIdx + 1))}
                >
                  <RotateCcw size={12} /> Retry
                </button>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {su.ciRunUrl && (
                  <a
                    href={su.ciRunUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cx-badge connected"
                    style={{ textDecoration: 'none' }}
                  >
                    Actions Run <ExternalLink size={11} />
                  </a>
                )}
                {su.apkDownloadUrl && (
                  <a
                    href={su.apkDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cx-primary-btn"
                    style={{ textDecoration: 'none', padding: '6px 12px', fontSize: 12 }}
                  >
                    <Download size={13} /> Download Self-Upgraded APK
                  </a>
                )}
                {su.apkDownloadUrl && onInstallSelfUpgradeApk && (
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    onClick={() => onInstallSelfUpgradeApk(su.apkDownloadUrl!)}
                    style={{ padding: '6px 12px', fontSize: 12 }}
                  >
                    <Download size={13} /> Update &amp; Install Now
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Termux Bridge live execution card */}
        {message.termuxExec && (
          <TermuxExecCardView
            card={message.termuxExec}
            onRun={onTermuxRun ? () => onTermuxRun(message) : undefined}
            onAbort={onTermuxAbort ? () => onTermuxAbort(message) : undefined}
          />
        )}

        {/* Flutter APK live build tracker */}
        {!message.easyProgress &&
          message.targetStack === 'flutter' &&
          (isStreaming || message.githubPush || (message.agentSteps?.length || 0) > 0) && (
            <FlutterBuildTracker message={message} isStreaming={isStreaming} />
          )}

        {/* GitHub Push & Auto-Built APK Card */}
        {!message.easyProgress && message.githubPush && (
          <div
            style={{
              padding: 11,
              borderRadius: 10,
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.34)',
              marginBottom: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 12.5,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontWeight: 700,
                color: 'var(--free-green-text)',
              }}
            >
              <GitCommit size={15} />
              <span>
                Pushed {message.githubPush.fileCount} files to {message.githubPush.owner}/
                {message.githubPush.repo} ({message.githubPush.branch})
              </span>
            </div>
            <div className="cx-mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Commit: {message.githubPush.commitSha.slice(0, 10)}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
              <a
                href={message.githubPush.commitUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cx-badge connected"
                style={{ textDecoration: 'none' }}
              >
                View Commit <ExternalLink size={11} />
              </a>
              <a
                href={message.githubPush.actionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cx-badge connected"
                style={{ textDecoration: 'none' }}
              >
                Actions Build <ExternalLink size={11} />
              </a>
              {message.githubPush.apkUrl && (
                <a
                  href={message.githubPush.apkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cx-badge free"
                  style={{ textDecoration: 'none' }}
                >
                  Download Built APK <ExternalLink size={11} />
                </a>
              )}
              {message.githubPush.apkUrl && (
                <a
                  href={`${message.githubPush.apkUrl}.sha256`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cx-badge cx-mono"
                  style={{ textDecoration: 'none' }}
                >
                  SHA-256 <ExternalLink size={11} />
                </a>
              )}
              {message.githubPush.apkUrl && (
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Clone X Pro APK ready: ${message.githubPush.apkUrl}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cx-badge connected"
                  style={{ textDecoration: 'none' }}
                >
                  Share on WhatsApp
                </a>
              )}
              {onAutoFixBuildError && !message.githubPush.apkUrl && (
                <button
                  type="button"
                  className="cx-secondary-btn"
                  style={{ padding: '6px 10px', fontSize: 11.5 }}
                  onClick={() => onAutoFixBuildError(message.githubPush!.actionsUrl)}
                >
                  <RefreshCw size={12} /> Auto-Fix Build Error
                </button>
              )}
            </div>
          </div>
        )}

        {/* Human-Friendly Cooldown Countdown Card (Never raw HTTP 429) */}
        {message.cooldownInfo ? (
          <div className="cx-cooldown-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  fontWeight: 600,
                  color: 'var(--free-green-text)',
                  fontSize: 13,
                }}
              >
                <Clock size={15} />
                <span>
                  {liveSeconds > 0
                    ? `All active providers busy — next message ready in ${liveSeconds}s`
                    : 'Provider lane ready — you can send now!'}
                </span>
              </div>
              <span className="cx-pill retrying cx-mono">
                {liveSeconds > 0 ? `${liveSeconds}s` : 'Ready'}
              </span>
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {liveSeconds > 0
                ? `कृपया ${liveSeconds} सेकंड रुकें — ${message.cooldownInfo.providerName} का फ्री स्लॉट तैयार हो रहा है।`
                : `${message.cooldownInfo.providerName} is unlocked and ready for your message.`}
            </div>
            {message.cooldownInfo.providerSummary && (
              <div className="cx-mono" style={{ fontSize: 11, color: '#fbbf24' }}>
                {message.cooldownInfo.providerSummary}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              {onToggleAutoRetry && (
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={autoRetryAfterCooldown}
                    onChange={(e) => onToggleAutoRetry(e.target.checked)}
                  />
                  <span>Auto-send when countdown hits 0s</span>
                </label>
              )}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {onOpenApiKeys && (
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    style={{ padding: '6px 10px', fontSize: 12 }}
                    onClick={onOpenApiKeys}
                  >
                    <KeyRound size={12} color="var(--accent-primary)" /> Open API Keys
                  </button>
                )}
                {onRetry && liveSeconds === 0 && (
                  <button
                    type="button"
                    className="cx-primary-btn"
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    onClick={onRetry}
                  >
                    <RefreshCw size={12} /> Send Now
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : message.error ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: 10,
              borderRadius: 10,
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.28)',
              color: '#fca5a5',
              fontSize: 13,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
              <AlertTriangle size={15} />
              <span>Notice</span>
            </div>
            <div>{message.error}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {onOpenApiKeys && (
                <button
                  type="button"
                  className="cx-primary-btn"
                  onClick={onOpenApiKeys}
                  style={{ width: 'fit-content' }}
                >
                  <KeyRound size={13} /> Open API Keys
                </button>
              )}
              {onRetry && (
                <button
                  type="button"
                  className="cx-secondary-btn"
                  onClick={onRetry}
                  style={{ width: 'fit-content' }}
                >
                  <RefreshCw size={13} /> Retry
                </button>
              )}
              {onOpenImageStudioWithPrompt &&
                (message.imageStudioPromptHint || /vision|image|generate image/i.test(message.error)) && (
                  <button
                    type="button"
                    className="cx-primary-btn"
                    onClick={() =>
                      onOpenImageStudioWithPrompt(
                        message.imageStudioPromptHint || 'Enhanced artwork illustration'
                      )
                    }
                    style={{ width: 'fit-content' }}
                  >
                    <Palette size={13} /> Regenerate with Image Studio
                  </button>
                )}
            </div>
          </div>
        ) : (
          <>
            {message.guideSteps && message.guideSteps.length > 0 && (
              <VisualGuideCard steps={message.guideSteps} />
            )}

            {message.generatedImages && message.generatedImages.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                {message.generatedImages.map((imgAsset) => (
                  <div
                    key={imgAsset.id}
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <img
                      src={imgAsset.dataUrl}
                      alt={imgAsset.prompt}
                      style={{
                        width: '100%',
                        maxHeight: 240,
                        objectFit: 'contain',
                        borderRadius: 8,
                        background: '#05070c',
                      }}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <span className="cx-badge connected cx-mono">{imgAsset.providerUsed}</span>
                      <a
                        href={imgAsset.dataUrl}
                        download={imgAsset.assetPath.split('/').pop() || 'image.png'}
                        className="cx-copy-btn"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}
                      >
                        <Download size={11} /> Download
                      </a>
                      {onInjectGeneratedImage && (
                        <button
                          type="button"
                          className="cx-copy-btn"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          onClick={() =>
                            onInjectGeneratedImage({
                              path: imgAsset.assetPath,
                              content: `<!-- AI Image Studio Asset (${imgAsset.providerUsed}) -->\n<!-- ${imgAsset.dataUrl} -->`,
                              updatedAt: Date.now(),
                              agentName: 'AI Image Studio',
                            })
                          }
                        >
                          <FolderPlus size={11} /> Inject to assets/
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isStreaming && !message.content && !message.reasoning && !message.selfUpgrade && (!message.agentSteps || message.agentSteps.length === 0) && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 11px',
                  borderRadius: 999,
                  background: 'var(--accent-soft)',
                  border: '1px solid var(--accent-soft-border)',
                  color: 'var(--accent-primary)',
                  fontSize: 12,
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                <RefreshCw size={12} className="cx-spin" />
                <span>
                  {message.statusPhase ||
                    (message.mode === 'agent-pipeline' || message.mode === 'clone-app'
                      ? 'Building…'
                      : message.mode === 'fix-code'
                        ? 'Patching…'
                        : message.mode === 'plan'
                          ? 'Planning…'
                          : 'Thinking…')}
                </span>
              </div>
            )}

            <div className="cx-markdown">
              <div dangerouslySetInnerHTML={{ __html: html }} />
              {isStreaming && <span className="cx-cursor" />}
            </div>
          </>
        )}

        {/* Generated-code verification summary */}
        {message.verificationSummary && !message.easyProgress && (
          <div
            className="cx-ide-card"
            style={{
              padding: 10,
              borderColor: message.verificationSummary.ok
                ? 'rgba(16, 185, 129, 0.35)'
                : 'rgba(245, 158, 11, 0.45)',
              fontSize: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                color: message.verificationSummary.ok ? '#6ee7b7' : '#fcd34d',
                fontWeight: 600,
              }}
            >
              {message.verificationSummary.ok ? (
                <Check size={13} />
              ) : (
                <AlertTriangle size={13} />
              )}
              <span>
                Code verification: {message.verificationSummary.filesChecked} files checked
                {message.verificationSummary.ok
                  ? ' · all clean'
                  : ` · ${message.verificationSummary.issues.length} issue(s)`}
              </span>
            </div>
            {!message.verificationSummary.ok && (
              <ul style={{ margin: '6px 0 0 18px', padding: 0, color: 'var(--text-secondary)' }}>
                {message.verificationSummary.issues.slice(0, 5).map((issue, idx) => (
                  <li key={idx} className="cx-mono" style={{ fontSize: 11, marginBottom: 2 }}>
                    {issue}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {message.diffReview && message.diffReview.diffs.length > 0 && (
          <div style={{ marginBottom: 10 }}>
            <DiffViewer
              diffs={message.diffReview.diffs}
              onAcceptAll={() => onResolveDiffReview?.(message, 'accept-all')}
              onAcceptFile={(path) => onResolveDiffReview?.(message, 'accept-file', path)}
              onRevertFile={(path) => onResolveDiffReview?.(message, 'revert-file', path)}
            />
          </div>
        )}

        {/* Execution Stats Footer + Copy / TTS / Regenerate */}
        {!isStreaming && !message.cooldownInfo && (message.content || message.error) && (
          <div className="cx-exec-footer">
            <div className="cx-exec-stats">
              {message.usage && (
                <span>
                  ↓ {message.usage.inputTokens.toLocaleString()} · ↑{' '}
                  {message.usage.outputTokens.toLocaleString()} · {message.usage.contextPercent}% ctx
                </span>
              )}
              {message.latencyMs !== undefined && (
                <span>• {formatElapsedDuration(message.latencyMs)}</span>
              )}
              {message.modelId && (
                <span>
                  • {message.modelId}
                  {message.isFree ? ' (FREE)' : ''}
                </span>
              )}
            </div>

            <div className="cx-exec-actions">
              {message.content && (
                <button
                  type="button"
                  className="cx-action-pill"
                  onClick={handleCopyMessage}
                >
                  {copiedMsg ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                  <span>{copiedMsg ? 'Copied' : 'Copy'}</span>
                </button>
              )}
              {message.content && onToggleSpeak && (
                <button
                  type="button"
                  className={`cx-action-pill ${isSpeaking ? 'active' : ''}`}
                  onClick={() => onToggleSpeak(message)}
                >
                  {isSpeaking ? <Square size={11} /> : <Volume2 size={12} />}
                  <span>{isSpeaking ? 'Speaking…' : 'Listen'}</span>
                </button>
              )}
              {onRetry && (
                <button type="button" className="cx-action-pill" onClick={onRetry}>
                  <RefreshCw size={12} />
                  <span>Regenerate</span>
                </button>
              )}
              {onOpenImageStudioWithPrompt && message.imageStudioPromptHint && (
                <button
                  type="button"
                  className="cx-action-pill active"
                  onClick={() => onOpenImageStudioWithPrompt(message.imageStudioPromptHint!)}
                >
                  <Palette size={12} />
                  <span>Regenerate with Image Studio</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
