import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ChatMessageView } from '../src/components/ChatMessageView';

const baseMessage = { id: 'm1', role: 'assistant' as const, content: '', createdAt: 1 };

describe('Collapsible live thinking accordion', () => {
  it('streams reasoning with an action badge, revision tag and open toggle', () => {
    const html = renderToString(
      createElement(ChatMessageView, {
        message: {
          ...baseMessage,
          reasoning: 'Analyzing the prompt\nActually, better approach: canvas game loop',
          statusPhase: 'Writing complete code…',
        },
        isStreaming: true,
      })
    );
    expect(html).toContain('cx-thinking-card');
    expect(html).toContain('Thinking');
    expect(html).toContain('Revising');
    expect(html).toContain('canvas game loop');
    expect(html).toContain('revised');
    expect(html).toContain('aria-expanded="true"');
  });

  it('collapses into "Thought for Xs" once finished', () => {
    const html = renderToString(
      createElement(ChatMessageView, {
        message: { ...baseMessage, reasoning: 'Planned the app', latencyMs: 14000 },
        isStreaming: false,
      })
    );
    expect(html).toContain('Thought for 14s');
    expect(html).toContain('aria-expanded="false"');
  });

  it('shows structured phase thoughts when a free model sends no reasoning', () => {
    const html = renderToString(
      createElement(ChatMessageView, {
        message: { ...baseMessage, statusPhase: 'Designing structure…' },
        isStreaming: true,
      })
    );
    expect(html).toContain('Analyzing prompt');
    expect(html).toContain('Designing structure');
    expect(html).toContain('cx-thinking-phase');
    expect(html).not.toContain('cxThinking-placeholder');
  });
});
