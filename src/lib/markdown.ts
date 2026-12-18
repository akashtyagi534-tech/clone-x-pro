import { Marked } from 'marked';
import hljs from 'highlight.js/lib/common';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const markedInstance = new Marked({
  breaks: true,
  gfm: true,
});

markedInstance.use({
  renderer: {
    code({ text, lang }) {
      const normalizedLang = (lang || '').trim().toLowerCase();
      const validLang =
        normalizedLang && hljs.getLanguage(normalizedLang) ? normalizedLang : '';
      const highlighted = validLang
        ? hljs.highlight(text, { language: validLang }).value
        : hljs.highlightAuto(text).value;
      const displayLang = normalizedLang || 'text';
      const encodedRaw = encodeURIComponent(text);

      return `
        <div class="cx-code-block">
          <div class="cx-code-header">
            <span class="cx-code-lang">${escapeHtml(displayLang)}</span>
            <button type="button" class="cx-copy-btn" data-copy-code="${encodedRaw}">
              Copy
            </button>
          </div>
          <pre><code class="hljs language-${escapeHtml(displayLang)}">${highlighted}</code></pre>
        </div>
      `;
    },
    link({ href, title, text }) {
      const safeHref =
        href && /^(https?:|mailto:)/i.test(href) ? escapeHtml(href) : '#';
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return `<a href="${safeHref}"${titleAttr} target="_blank" rel="noopener noreferrer" class="cx-md-link">${text}</a>`;
    },
  },
});

/** Drops an unmatched trailing `**` per line so bold markers never render as raw stars. */
function balanceBoldMarkers(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const count = (line.match(/\*\*/g) || []).length;
      return count % 2 === 1 ? line.replace(/\*\*(?![\s\S]*\*\*)/, '') : line;
    })
    .join('\n');
}

/** Strips inline markdown markers for labels/summaries rendered as plain text. */
export function stripInlineMarkdown(text: string): string {
  if (!text) return '';
  return text
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^\s*#{1,6}\s+/gm, '');
}

export function renderMarkdownHtml(markdownText: string): string {
  if (!markdownText) return '';
  return markedInstance.parse(balanceBoldMarkers(markdownText)) as string;
}

export function splitThinkingBlocks(raw: string): {
  content: string;
  reasoning: string;
} {
  if (!raw) return { content: '', reasoning: '' };
  const thinkMatches: string[] = [];
  let cleaned = raw.replace(/<(?:think|thought)>([\s\S]*?)<\/(?:think|thought)>/gi, (_, inner: string) => {
    const trimmed = inner.trim();
    if (trimmed) thinkMatches.push(trimmed);
    return '';
  });

  // Handle still-streaming unclosed <think> or <thought> tag cleanly.
  const openMatch = /<(?:think|thought)>/i.exec(cleaned);
  if (openMatch) {
    const partial = cleaned.slice(openMatch.index + openMatch[0].length).trim();
    if (partial) thinkMatches.push(partial);
    cleaned = cleaned.slice(0, openMatch.index);
  }

  return {
    content: cleaned.trimStart(),
    reasoning: thinkMatches.join('\n\n'),
  };
}
