import { useEffect, useMemo, useRef, useState } from 'react';
import { Brain, ChevronDown, ChevronRight } from 'lucide-react';
import type { AgentStepRecord } from '../types/ai';

interface LiveThinkingCardProps {
  reasoning?: string;
  isStreaming?: boolean;
  statusPhase?: string;
  steps?: AgentStepRecord[];
  startedAt?: number;
  elapsedMs?: number;
}

type PhaseState = 'done' | 'active' | 'pending';

const PHASE_TEMPLATE: Array<{ label: string; re: RegExp }> = [
  { label: 'Analyzing prompt', re: /analy|plan|prompt|read/i },
  { label: 'Designing structure', re: /design|architect|structur|game loop/i },
  { label: 'Writing code & controls', re: /writ|code|file|build|canvas/i },
  { label: 'Checking bugs', re: /verif|check|repair|fix|test|audit/i },
];

function deriveAction(statusPhase?: string, reasoning?: string): { label: string; color: string } {
  const text = `${statusPhase || ''} ${reasoning || ''}`.toLowerCase();
  if (/verif|check|repair|test|audit/.test(text)) return { label: 'Verifying', color: '#fbbf24' };
  if (/fix|bug|error/.test(text)) return { label: 'Fixing', color: '#fb923c' };
  if (/revis|instead|actually|retry|wait/.test(text)) return { label: 'Revising', color: '#f472b6' };
  if (/writ|creat|code|file|build/.test(text)) return { label: 'Writing code', color: '#34d399' };
  if (/plan|architect|analy/.test(text)) return { label: 'Planning', color: '#38bdf8' };
  return { label: 'Thinking', color: '#a78bfa' };
}

function derivePhaseThoughts(
  statusPhase: string | undefined,
  steps: AgentStepRecord[] | undefined
): Array<{ label: string; state: PhaseState }> {
  const text = [
    statusPhase || '',
    ...(steps || []).map((s) => `${s.name} ${s.summary} ${s.phaseLabel || ''}`),
  ].join(' ');
  let activeIdx = PHASE_TEMPLATE.findIndex((p) => p.re.test(text));
  if (activeIdx === -1) {
    activeIdx = steps && steps.length > 0 ? Math.min(PHASE_TEMPLATE.length - 1, steps.length - 1) : 0;
  }
  return PHASE_TEMPLATE.map((p, idx) => ({
    label: p.label,
    state: idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'pending',
  }));
}

function buildToolChips(
  steps: AgentStepRecord[] | undefined
): Array<{ icon: string; label: string }> {
  if (!steps || steps.length === 0) return [];
  const chips: Array<{ icon: string; label: string }> = [];
  for (const step of steps) {
    if (step.kind === 'file' || step.filePath) {
      chips.push({ icon: '✏️', label: `Creating ${step.filePath || step.name}` });
    } else if (step.kind === 'verify') {
      chips.push({
        icon: '⚡',
        label: /repair/i.test(step.name)
          ? `Fixing ${step.filePath || 'bug'}`
          : `Verifying ${step.filePath || 'files'}`,
      });
    } else if (step.kind === 'plan') {
      chips.push({ icon: '📖', label: 'Reading & planning' });
    } else if (step.kind === 'build') {
      chips.push({ icon: '⚙️', label: step.phaseLabel || 'Building' });
    }
  }
  return chips.slice(-6);
}

const REVISION_RE = /^(wait|actually|instead|hmm|revise|let me (reconsider|revise|fix)|fix:)/i;

/**
 * Claude / DeepSeek / AntiGem-style collapsible live reasoning accordion.
 * Streams real reasoning deltas, revision lines and tool chips; falls back to structured
 * phase thoughts when a free model sends no reasoning_content (never an empty box).
 */
export function LiveThinkingCard({
  reasoning,
  isStreaming = false,
  statusPhase,
  steps,
  startedAt,
  elapsedMs,
}: LiveThinkingCardProps) {
  const mountedAtRef = useRef(Date.now());
  const start = startedAt || mountedAtRef.current;
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState(Boolean(isStreaming));
  const [paused, setPaused] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isStreaming) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isStreaming]);

  // Compact-open while the build streams, cleanly collapsed once it finishes.
  useEffect(() => {
    setOpen(Boolean(isStreaming));
  }, [isStreaming]);

  const elapsedSec = useMemo(() => {
    if (!isStreaming && typeof elapsedMs === 'number') {
      return Math.max(0, Math.round(elapsedMs / 1000));
    }
    return Math.max(0, Math.round(((isStreaming ? now : Date.now()) - start) / 1000));
  }, [isStreaming, elapsedMs, now, start]);

  const action = deriveAction(statusPhase, reasoning);
  const phaseThoughts = derivePhaseThoughts(statusPhase, steps);
  const toolChips = buildToolChips(steps);
  const reasoningLines = (reasoning || '')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !open || paused) return;
    el.scrollTop = el.scrollHeight;
  }, [reasoning, open, paused, steps]);

  const handleBodyScroll = () => {
    const el = bodyRef.current;
    if (!el) return;
    setPaused(el.scrollHeight - el.scrollTop - el.clientHeight > 36);
  };

  const title = isStreaming
    ? `Thinking · ${elapsedSec}s`
    : elapsedSec > 0
      ? `Thought for ${elapsedSec}s`
      : 'Thought process';

  return (
    <div className="cx-thinking-card">
      <div className="cx-thinking-accent" aria-hidden="true" />
      <button
        type="button"
        className="cx-thinking-header"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="cx-thinking-icon">
          <Brain size={14} color="#38bdf8" />
        </span>
        <span className="cx-thinking-title cx-mono">{title}</span>
        <span className="cx-thinking-action" style={{ color: action.color, borderColor: `${action.color}55` }}>
          {action.label}
        </span>
        <span className="cx-thinking-timer cx-mono">{elapsedSec}s</span>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>

      <div className={`cx-thinking-body ${open ? 'open' : ''}`}>
        <div
          className="cx-thinking-inner"
          ref={bodyRef}
          onScroll={handleBodyScroll}
        >
          {reasoningLines.length > 0 ? (
            reasoningLines.map((line, idx) =>
              REVISION_RE.test(line) ? (
                <div key={idx} className="cx-thinking-revision">
                  <s>{line.replace(REVISION_RE, '').trim() || line}</s>
                  <span className="cx-thinking-tag">revised</span>
                </div>
              ) : (
                <div key={idx} className="cx-thinking-line">
                  {line}
                </div>
              )
            )
          ) : (
            <div className="cx-thinking-phases">
              {phaseThoughts.map((phase) => (
                <div key={phase.label} className={`cx-thinking-phase ${phase.state}`}>
                  {phase.state === 'done' ? (
                    <span className="cx-thinking-phase-dot">✓</span>
                  ) : phase.state === 'active' ? (
                    <span className="cx-thinking-phase-dot active" />
                  ) : (
                    <span className="cx-thinking-phase-dot pending" />
                  )}
                  <span>{phase.label}</span>
                  {phase.state === 'active' && <span className="cx-thinking-ellipsis">…</span>}
                </div>
              ))}
            </div>
          )}

          {toolChips.length > 0 && (
            <div className="cx-thinking-tools">
              {toolChips.map((chip, idx) => (
                <span key={idx} className="cx-thinking-tool">
                  {chip.icon} {chip.label}
                </span>
              ))}
            </div>
          )}

          {paused && isStreaming && (
            <div className="cx-thinking-paused cx-mono">⏸ auto-scroll paused</div>
          )}
        </div>
      </div>
    </div>
  );
}
