import type { GeneratedFile } from '../types/ai';

/**
 * Streaming structured-output parser for the `<<<FILE: path>>> ... <<<END_FILE>>>` protocol.
 * Chunks are parsed incrementally: every completed block is emitted immediately so the caller
 * can persist files to the VFS as they close instead of waiting for the whole reply.
 */

export const CONTINUE_PROMPT =
  'Continue EXACTLY from the last character without repeating previous text.';

export const ZERO_FILE_RETRY_PROMPT =
  'ERROR: You returned 0 files. Output ONLY complete runnable code inside <<<FILE: path>>> ... <<<END_FILE>>> blocks. No explanations, no plans.';

export type StreamFileEvent =
  | { type: 'file-start'; path: string }
  | { type: 'file-complete'; file: GeneratedFile }
  | { type: 'file-rejected'; path: string; reason: string }
  | { type: 'file-truncated'; path: string; content: string };

export interface StreamParseState {
  buffer: string;
  openFile: { path: string; content: string } | null;
  completedCount: number;
  rejectedCount: number;
}

const FILE_START_RE = /<<<FILE(?:\s*:\s*|\s+path=["']?)([^"'>\n]+)["']?\s*>>>/i;
const FILE_END = '<<<END_FILE>>>';

export function createStreamParseState(): StreamParseState {
  return { buffer: '', openFile: null, completedCount: 0, rejectedCount: 0 };
}

function sanitizePath(rawPath: string): string | null {
  const cleaned = rawPath
    .trim()
    .replace(/^['"`]+|['"`]+$/g, '')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.length > 180) return null;
  return cleaned;
}

/**
 * Feeds a chunk into the parser. Returns the new state plus every event produced so far.
 * Partial markers stay buffered until the next chunk arrives.
 */
export function feedStreamChunk(
  state: StreamParseState,
  chunk: string,
  agentName = 'AI Coder'
): { state: StreamParseState; events: StreamFileEvent[] } {
  const events: StreamFileEvent[] = [];
  let buffer = state.buffer + (chunk || '');
  let openFile = state.openFile ? { ...state.openFile } : null;
  let completedCount = state.completedCount;
  let rejectedCount = state.rejectedCount;

  for (;;) {
    if (!openFile) {
      const match = FILE_START_RE.exec(buffer);
      if (!match) {
        // Keep a tail that could be the start of a split marker.
        if (buffer.length > 512 && !buffer.includes('<<<FILE')) {
          buffer = buffer.slice(-64);
        }
        break;
      }
      const path = sanitizePath(match[1]);
      buffer = buffer.slice(match.index + match[0].length);
      if (!path) {
        rejectedCount += 1;
        events.push({ type: 'file-rejected', path: match[1].trim(), reason: 'Invalid path' });
        continue;
      }
      openFile = { path, content: '' };
      events.push({ type: 'file-start', path });
      continue;
    }

    const endIdx = buffer.indexOf(FILE_END);
    if (endIdx === -1) {
      // No end marker yet: consume everything except a possible partial marker.
      const keep = Math.max(0, FILE_END.length - 1);
      if (buffer.length > keep) {
        openFile.content += buffer.slice(0, buffer.length - keep);
        buffer = buffer.slice(buffer.length - keep);
      }
      break;
    }

    openFile.content += buffer.slice(0, endIdx);
    buffer = buffer.slice(endIdx + FILE_END.length);
    const content = openFile.content.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
    const outerFence = content.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
    const finalContent = outerFence ? outerFence[1] : content;
    if (finalContent.trim().length === 0) {
      rejectedCount += 1;
      events.push({
        type: 'file-rejected',
        path: openFile.path,
        reason: 'Empty file content',
      });
    } else {
      completedCount += 1;
      events.push({
        type: 'file-complete',
        file: {
          path: openFile.path,
          content: finalContent,
          updatedAt: Date.now(),
          agentName,
        },
      });
    }
    openFile = null;
  }

  return {
    state: { buffer, openFile, completedCount, rejectedCount },
    events,
  };
}

/**
 * Finalizes the stream. An unfinished block is returned as `file-truncated` (recoverable)
 * so the caller can request a continuation instead of dropping the work.
 */
export function finishStream(
  state: StreamParseState
): { state: StreamParseState; events: StreamFileEvent[] } {
  const events: StreamFileEvent[] = [];
  let openFile = state.openFile;
  if (openFile) {
    // Recover everything that was buffered while waiting for a possible END marker,
    // dropping only a partial `<<<END...` fragment.
    const cleanTail = state.buffer.replace(/<<<END[\s\S]*$/i, '');
    events.push({
      type: 'file-truncated',
      path: openFile.path,
      content: openFile.content + cleanTail,
    });
    openFile = null;
  }
  return {
    state: { ...state, buffer: '', openFile, },
    events,
  };
}

/** True when the reply stopped mid-file or mid-HTML document. */
export function detectTruncatedOutput(rawText: string, finishReason?: string): boolean {
  if (finishReason === 'length') return true;
  const text = rawText || '';
  const starts = (text.match(/<<<FILE/gi) || []).length;
  const ends = (text.match(/<<<END_FILE>>>/gi) || []).length;
  if (starts > ends) return true;
  if (/<html[\s>]/i.test(text) && !/<\/html>/i.test(text)) return true;
  return false;
}

/** Convenience: parses a complete (already streamed) reply. */
export function parseStreamFiles(
  rawText: string,
  agentName = 'AI Coder'
): { files: GeneratedFile[]; truncated: StreamFileEvent[]; rejected: number } {
  let state = createStreamParseState();
  const files: GeneratedFile[] = [];
  const truncated: StreamFileEvent[] = [];

  const first = feedStreamChunk(state, rawText, agentName);
  state = first.state;
  for (const ev of first.events) if (ev.type === 'file-complete') files.push(ev.file);

  const last = finishStream(state);
  for (const ev of last.events) {
    if (ev.type === 'file-truncated') truncated.push(ev);
  }
  return { files, truncated, rejected: first.state.rejectedCount };
}
