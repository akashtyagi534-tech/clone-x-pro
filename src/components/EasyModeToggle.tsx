import {
  CheckCircle2,
  Code2,
  CopyPlus,
  Download,
  Eye,
  HelpCircle,
  Mic,
  MicOff,
  Palette,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { EasyStageStatus, GitHubPushSummary, UiExperienceMode } from '../types/ai';

interface EasyModeToggleProps {
  uiMode: UiExperienceMode;
  onChange: (mode: UiExperienceMode) => void;
}

export function EasyModeToggle({ uiMode, onChange }: EasyModeToggleProps) {
  return (
    <div
      role="group"
      aria-label="Workspace experience mode"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: 2,
        borderRadius: 999,
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border-strong)',
        gap: 2,
        flexShrink: 0,
      }}
    >
      <button
        type="button"
        onClick={() => onChange('easy')}
        aria-pressed={uiMode === 'easy'}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: '4px 9px',
          borderRadius: 999,
          border: 'none',
          cursor: 'pointer',
          fontSize: 11,
          fontWeight: 700,
          background: uiMode === 'easy' ? 'var(--accent-secondary)' : 'transparent',
          color: uiMode === 'easy' ? '#042f2e' : 'var(--text-secondary)',
        }}
      >
        <Sparkles size={11} /> Easy
      </button>
      <button
        type="button"
        onClick={() => onChange('pro')}
        aria-pressed={uiMode === 'pro'}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: '4px 9px',
          borderRadius: 999,
          border: 'none',
          cursor: 'pointer',
          fontSize: 11,
          fontWeight: 700,
          background: uiMode === 'pro' ? 'var(--accent-primary)' : 'transparent',
          color: uiMode === 'pro' ? '#082f49' : 'var(--text-secondary)',
        }}
      >
        <Code2 size={11} /> Pro IDE
      </button>
    </div>
  );
}

interface EasyModeVoiceHeroProps {
  listening: boolean;
  liveFilesCount: number;
  onToggleVoiceBuild: () => void;
  onQuickBuildIdea: (idea: string) => void;
  onQuickHowTo: (question: string) => void;
  onOpenPreview: () => void;
  onOpenImageStudio: () => void;
  onOpenCloneApp: () => void;
  onSwitchToPro: () => void;
}

const BEGINNER_IDEA_CARDS = [
  {
    emoji: '🏪',
    title: 'Dukan Bill App',
    desc: 'Bolkar banayein khata, bill calculator & WhatsApp receipt app.',
    prompt: 'Mujhe ek dukan ka bill app chahiye jisme GST bill aur customer khata ho',
    kind: 'build' as const,
  },
  {
    emoji: '🏎️',
    title: 'Car Racing Game',
    desc: 'Mobile touch controls aur high-score wala arcade game.',
    prompt: 'Ek chhota car racing game banao touch controls aur high score ke sath',
    kind: 'build' as const,
  },
  {
    emoji: '📖',
    title: 'GitHub Account & PAT Guide',
    desc: 'Step-by-step Hindi/Hinglish visual guide with links.',
    prompt: 'GitHub account aur PAT token kaise banaye? Step by step batao',
    kind: 'guide' as const,
  },
  {
    emoji: '🚀',
    title: 'Play Store / Railway Guide',
    desc: 'App live ya APK upload karne ke asaan steps.',
    prompt: 'Play Store pe app kaise daalein step by step?',
    kind: 'guide' as const,
  },
];

export function EasyModeVoiceHero({
  listening,
  liveFilesCount,
  onToggleVoiceBuild,
  onQuickBuildIdea,
  onQuickHowTo,
  onOpenPreview,
  onOpenImageStudio,
  onOpenCloneApp,
  onSwitchToPro,
}: EasyModeVoiceHeroProps) {
  return (
    <div className="cx-empty-hero">
      <img
        src="./logo.png"
        alt="Clone X Pro Logo"
        style={{
          width: 60,
          height: 60,
          borderRadius: 15,
          objectFit: 'cover',
          boxShadow: '0 8px 24px rgba(56, 189, 248, 0.2)',
        }}
      />
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '4px 11px',
          borderRadius: 999,
          background: 'rgba(16, 185, 129, 0.14)',
          border: '1px solid rgba(16, 185, 129, 0.38)',
          color: '#34d399',
          fontSize: 11,
          fontWeight: 700,
        }}
      >
        <Sparkles size={12} /> Easy Mode • Bina Coding App Banao
      </div>

      <h1 className="cx-hero-title" style={{ fontSize: 22 }}>
        Bolkar Ya Likhar Apna App Banao
      </h1>
      <p className="cx-hero-sub" style={{ maxWidth: 440 }}>
        Hindi, Hinglish ya English mein bas 1 line bolein, screenshot/video bhejein, ya tutorial
        puchhein — baaki design aur APK Clone X Pro khud banayega.
      </p>

      {/* Big Friendly Voice Button */}
      <button
        type="button"
        onClick={onToggleVoiceBuild}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          padding: '15px 24px',
          borderRadius: 999,
          border: listening
            ? '2px solid #34d399'
            : '1.5px solid rgba(56, 189, 248, 0.55)',
          background: listening
            ? 'linear-gradient(135deg, #059669, #10b981)'
            : 'linear-gradient(135deg, #0ea5e9, #10b981)',
          color: '#04121d',
          fontSize: 16,
          fontWeight: 800,
          cursor: 'pointer',
          boxShadow: listening
            ? '0 0 28px rgba(16, 185, 129, 0.45)'
            : '0 8px 24px rgba(56, 189, 248, 0.28)',
        }}
      >
        {listening ? <MicOff size={20} /> : <Mic size={20} />}
        <span>{listening ? 'Sun rahe hain... Tap to Stop' : '🎤 बोलकर ऐप बनाओ'}</span>
      </button>

      {/* Quick Friendly Action Pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
        <button type="button" className="cx-secondary-btn" onClick={onOpenImageStudio}>
          <Palette size={14} color="#f472b6" /> Generate Image
        </button>
        <button type="button" className="cx-secondary-btn" onClick={onOpenCloneApp}>
          <CopyPlus size={14} color="#c084fc" /> Clone App
        </button>
        {liveFilesCount > 0 && (
          <button type="button" className="cx-primary-btn" onClick={onOpenPreview}>
            <Play size={14} /> Play / Preview App ({liveFilesCount})
          </button>
        )}
        <button type="button" className="cx-secondary-btn" onClick={onSwitchToPro}>
          <Code2 size={14} color="#38bdf8" /> Switch to Pro IDE
        </button>
      </div>

      <div className="cx-quick-grid">
        {BEGINNER_IDEA_CARDS.map((card) => (
          <button
            key={card.title}
            type="button"
            className="cx-quick-card"
            onClick={() =>
              card.kind === 'build'
                ? onQuickBuildIdea(card.prompt)
                : onQuickHowTo(card.prompt)
            }
          >
            <div className="cx-quick-card-title">
              <span>{card.emoji}</span>
              <span>{card.title}</span>
              {card.kind === 'guide' && <HelpCircle size={12} color="#38bdf8" />}
            </div>
            <div className="cx-quick-card-desc">{card.desc}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

interface EasyProgressCardProps {
  status: EasyStageStatus;
  generatedFilesCount?: number;
  githubPush?: GitHubPushSummary;
  onPreviewApp?: () => void;
  onPushApk?: () => void;
  onExportZip?: () => void;
  onUndoCheckpoint?: () => void;
}

const FRIENDLY_STAGES: Array<{ stage: 1 | 2 | 3 | 4; label: string }> = [
  { stage: 1, label: 'Planning & reading project…' },
  { stage: 2, label: 'Generating core files…' },
  { stage: 3, label: 'Wiring screens & logic…' },
  { stage: 4, label: 'Build complete · files ready' },
];

export function EasyProgressCard({
  status,
  generatedFilesCount = 0,
  githubPush,
  onPreviewApp,
  onPushApk,
  onExportZip,
  onUndoCheckpoint,
}: EasyProgressCardProps) {
  const pct = status.failed
    ? 0
    : status.done || status.currentStage === 4
      ? 100
      : status.currentStage === 3
        ? 78
        : status.currentStage === 2
          ? 48
          : 22;

  const shareText = encodeURIComponent(
    `Maine apna app "${status.appTitle || 'My App'}" Clone X Pro se bina coding ke banaya hai! ${
      githubPush?.apkUrl || githubPush?.releaseUrl || ''
    }`
  );
  const apkLink = githubPush?.apkUrl || githubPush?.releaseUrl;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: 13,
        borderRadius: 14,
        background: 'var(--bg-elevated)',
        border: status.failed
          ? '1px solid rgba(245, 158, 11, 0.5)'
          : status.done
            ? '1px solid rgba(16, 185, 129, 0.45)'
            : '1px solid rgba(56, 189, 248, 0.35)',
        marginBottom: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
          {status.appTitle ? `📱 ${status.appTitle}` : '📱 Easy App Builder'}
        </div>
        <span
          className="cx-mono"
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: status.failed ? '#fbbf24' : status.done ? '#34d399' : '#38bdf8',
          }}
        >
          {status.failed ? 'Paused' : `${pct}%`}
        </span>
      </div>

      {status.failed && (
        <div
          className="cx-mono"
          style={{ fontSize: 11, fontWeight: 600, color: '#fbbf24', marginTop: -2 }}
        >
          {status.label}
        </div>
      )}

      {/* Smooth Animated Progress Track */}
      <div
        style={{
          height: 8,
          borderRadius: 999,
          background: 'var(--bg-canvas)',
          overflow: 'hidden',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            borderRadius: 999,
            background: status.failed
              ? 'linear-gradient(90deg, #f59e0b, #fbbf24)'
              : status.done
                ? 'linear-gradient(90deg, #10b981, #34d399)'
                : 'linear-gradient(90deg, #38bdf8, #10b981)',
            transition: 'width 0.35s ease',
          }}
        />
      </div>

      {/* 4 Warm Friendly Stages (No Technical Jargon) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {FRIENDLY_STAGES.map((st) => {
          const completed = status.done || (!status.failed && status.currentStage > st.stage);
          const active =
            !status.done && !status.failed && status.currentStage === st.stage;
          return (
            <div
              key={st.stage}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12.5,
                color: completed
                  ? '#34d399'
                  : active
                    ? 'var(--text-primary)'
                    : 'var(--text-muted)',
                fontWeight: active || completed ? 600 : 400,
              }}
            >
              <CheckCircle2
                size={14}
                color={completed ? '#34d399' : active ? '#38bdf8' : '#475569'}
              />
              <span>{active && status.label ? status.label : st.label}</span>
            </div>
          );
        })}
      </div>

      {/* One-Tap Finish Card */}
      {status.done && (
        <div
          style={{
            marginTop: 4,
            paddingTop: 10,
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          {onPreviewApp && (
            <button
              type="button"
              className="cx-primary-btn"
              onClick={onPreviewApp}
              style={{ flex: '1 1 130px', justifyContent: 'center' }}
            >
              <Eye size={14} /> Play / Preview App ({generatedFilesCount})
            </button>
          )}
          {apkLink ? (
            <a
              href={apkLink}
              target="_blank"
              rel="noopener noreferrer"
              className="cx-secondary-btn"
              style={{ flex: '1 1 120px', justifyContent: 'center', textDecoration: 'none' }}
            >
              <Download size={14} color="#34d399" /> Download APK
            </a>
          ) : (
            onPushApk && (
              <button
                type="button"
                className="cx-secondary-btn"
                onClick={onPushApk}
                style={{ flex: '1 1 120px', justifyContent: 'center' }}
              >
                <Download size={14} color="#34d399" /> Download APK
              </button>
            )
          )}
          {onExportZip && (
            <button
              type="button"
              className="cx-secondary-btn"
              onClick={onExportZip}
              style={{ flex: '1 1 130px', justifyContent: 'center' }}
            >
              <Download size={14} color="var(--accent-primary)" /> Download / Export
            </button>
          )}
          {onUndoCheckpoint && (
            <button
              type="button"
              className="cx-secondary-btn"
              onClick={onUndoCheckpoint}
              style={{ flex: '1 1 125px', justifyContent: 'center' }}
            >
              <RotateCcw size={14} color="#f59e0b" /> Checkpoint Undo
            </button>
          )}
          <a
            href={`https://wa.me/?text=${shareText}`}
            target="_blank"
            rel="noopener noreferrer"
            className="cx-secondary-btn"
            style={{ flex: '1 1 130px', justifyContent: 'center', textDecoration: 'none' }}
          >
            <Share2 size={14} color="#22c55e" /> Share on WhatsApp
          </a>
        </div>
      )}
    </div>
  );
}
