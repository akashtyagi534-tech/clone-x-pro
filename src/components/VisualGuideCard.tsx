import { useState } from 'react';
import { Check, Copy, ExternalLink, HelpCircle } from 'lucide-react';
import type { GuideStep } from '../types/ai';

interface VisualGuideCardProps {
  steps: GuideStep[];
}

export function VisualGuideCard({ steps }: VisualGuideCardProps) {
  const [doneMap, setDoneMap] = useState<Record<number, boolean>>({});
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  if (!steps.length) return null;

  const doneCount = steps.filter((s, idx) => Boolean(doneMap[idx] ?? s.done)).length;

  const handleCopy = (idx: number, cmd: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(cmd).catch(() => {});
    }
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        marginBottom: 12,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          borderRadius: 11,
          background: 'rgba(56, 189, 248, 0.1)',
          border: '1px solid rgba(56, 189, 248, 0.35)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, color: '#7dd3fc' }}>
          <HelpCircle size={15} /> Step-by-Step Visual Guide
        </span>
        <span className="cx-mono" style={{ fontSize: 11, color: '#34d399', fontWeight: 700 }}>
          {doneCount}/{steps.length} Done
        </span>
      </div>

      {steps.map((step, idx) => {
        const isDone = Boolean(doneMap[idx] ?? step.done);
        const svgDataUri = step.visualDiagramSvg
          ? `data:image/svg+xml;utf8,${encodeURIComponent(step.visualDiagramSvg)}`
          : null;

        return (
          <div
            key={`${step.stepNumber}_${idx}`}
            style={{
              padding: 12,
              borderRadius: 12,
              background: isDone ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-elevated)',
              border: isDone
                ? '1px solid rgba(16, 185, 129, 0.4)'
                : '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
                <span
                  className="cx-mono"
                  style={{
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: isDone ? 'rgba(16,185,129,0.2)' : 'var(--accent-soft)',
                    color: isDone ? '#34d399' : 'var(--accent-primary)',
                    fontSize: 11,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  Step {step.stepNumber}
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {step.title}
                </span>
              </div>

              <button
                type="button"
                className={isDone ? 'cx-primary-btn' : 'cx-copy-btn'}
                style={{ padding: '4px 9px', fontSize: 11, flexShrink: 0 }}
                onClick={() =>
                  setDoneMap((prev) => ({ ...prev, [idx]: !isDone }))
                }
              >
                <Check size={11} /> {isDone ? 'Done ✓' : 'Next Step →'}
              </button>
            </div>

            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {step.instruction}
            </div>

            {svgDataUri && (
              <img
                src={svgDataUri}
                alt={`Step ${step.stepNumber} diagram`}
                style={{
                  width: '100%',
                  maxHeight: 126,
                  borderRadius: 10,
                  border: '1px solid var(--border-subtle)',
                  objectFit: 'contain',
                  background: '#080c14',
                }}
              />
            )}

            {(step.actionUrl || step.copyCommand) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {step.actionUrl && (
                  <a
                    href={step.actionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cx-secondary-btn"
                    style={{ fontSize: 11.5, padding: '5px 10px', textDecoration: 'none' }}
                  >
                    <ExternalLink size={12} color="#38bdf8" />{' '}
                    {step.actionLabel || 'Open Official Page'}
                  </a>
                )}
                {step.copyCommand && (
                  <button
                    type="button"
                    className="cx-copy-btn cx-mono"
                    onClick={() => handleCopy(idx, step.copyCommand!)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11 }}
                  >
                    {copiedIdx === idx ? <Check size={11} color="#34d399" /> : <Copy size={11} />}
                    <span>{copiedIdx === idx ? 'Copied!' : step.copyCommand}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
