import { useState, type MouseEvent } from 'react';
import { ChevronDown, ChevronRight, Copy, Check, RefreshCw, AlertTriangle } from 'lucide-react';
import { renderMarkdownHtml } from '../lib/markdown';
import type { ChatMessage } from '../types/ai';

interface ChatMessageViewProps {
  message: ChatMessage;
  isStreaming?: boolean;
  onRetry?: () => void;
}

export function ChatMessageView({
  message,
  isStreaming = false,
  onRetry,
}: ChatMessageViewProps) {
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  if (message.role === 'user') {
    return (
      <div className="cx-msg-row user">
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

  return (
    <div className="cx-msg-row assistant">
      <div className="cx-assistant-wrap" onClick={handleContainerClick}>
        <div className="cx-assistant-meta">
          <span style={{ fontWeight: 600, color: '#e5e7eb' }}>
            {message.providerName || 'Clone X Pro'}
          </span>
          {message.modelId && <span className="cx-badge">{message.modelId}</span>}
          {message.keyLabel && <span className="cx-badge">{message.keyLabel}</span>}
          {message.latencyMs !== undefined && (
            <span className="cx-badge">{(message.latencyMs / 1000).toFixed(1)}s</span>
          )}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            {message.content && !isStreaming && (
              <button
                type="button"
                className="cx-copy-btn"
                onClick={handleCopyMessage}
                title="Copy full response"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                {copiedMsg ? <Check size={12} /> : <Copy size={12} />}
                {copiedMsg ? 'Copied' : 'Copy'}
              </button>
            )}
          </div>
        </div>

        {message.fallbackNotices && message.fallbackNotices.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
            {message.fallbackNotices.map((notice, idx) => (
              <div key={idx} className="cx-badge warn" style={{ width: 'fit-content' }}>
                <RefreshCw size={11} />
                <span>{notice}</span>
              </div>
            ))}
          </div>
        )}

        {message.reasoning && (
          <div className="cx-reasoning-box">
            <button
              type="button"
              className="cx-reasoning-toggle"
              onClick={() => setThinkingOpen((o) => !o)}
            >
              <span>
                {isStreaming && !message.content ? 'Reasoning…' : 'Reasoning trace'}
              </span>
              {thinkingOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {thinkingOpen && <div className="cx-reasoning-body">{message.reasoning}</div>}
          </div>
        )}

        {message.error ? (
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
              <span>Request Error</span>
            </div>
            <div>{message.error}</div>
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
          </div>
        ) : (
          <div className="cx-markdown">
            <div dangerouslySetInnerHTML={{ __html: html }} />
            {isStreaming && <span className="cx-cursor" />}
          </div>
        )}
      </div>
    </div>
  );
}
