import { executionStore } from './executionStore';
import type { VfsStore } from './vfs';

/**
 * Structured tools exposed to agents, backed by the VFS.
 * Every call is logged in the Execution Log with input/output summary and duration.
 */

export type AgentToolName =
  | 'read_file'
  | 'write_file'
  | 'list_files'
  | 'search_code'
  | 'delete_file'
  | 'get_preview_errors'
  | 'save_checkpoint'
  | 'restore_checkpoint';

export interface AgentToolResult {
  ok: boolean;
  output: string;
}

export interface AgentTool {
  name: AgentToolName;
  description: string;
  run(input: Record<string, unknown>): Promise<AgentToolResult>;
}

export function createToolRegistry(deps: {
  vfs: VfsStore;
  getPreviewErrors?: () => string[];
}): AgentTool[] {
  const { vfs } = deps;

  const execute = async (
    name: AgentToolName,
    input: Record<string, unknown>,
    fn: () => Promise<AgentToolResult>
  ): Promise<AgentToolResult> => {
    const started = Date.now();
    let result: AgentToolResult;
    try {
      result = await fn();
    } catch (err) {
      result = { ok: false, output: (err as Error).message || 'Tool failed' };
    }
    executionStore.emit({
      phase: 'WRITE',
      status: result.ok ? 'ok' : 'error',
      message: `${name}(${Object.keys(input).join(', ')}) → ${result.output.slice(0, 120)}`,
      meta: { durationMs: Date.now() - started, tool: name },
    });
    return result;
  };

  return [
    {
      name: 'read_file',
      description: 'Read a VFS file as text.',
      run: (input) =>
        execute('read_file', input, async () => ({
          ok: true,
          output: await vfs.readText(String(input.path || '')),
        })),
    },
    {
      name: 'write_file',
      description: 'Write text to a VFS file (chunked).',
      run: (input) =>
        execute('write_file', input, async () => {
          const meta = await vfs.writeFile(
            String(input.path || ''),
            String(input.content ?? '')
          );
          return {
            ok: true,
            output: `Wrote ${meta.path} (${meta.sizeBytes} bytes, ${meta.chunks} chunk(s))`,
          };
        }),
    },
    {
      name: 'list_files',
      description: 'List all VFS files.',
      run: (input) =>
        execute('list_files', input, async () => {
          const files = await vfs.listFiles();
          return {
            ok: true,
            output: files.map((f) => `${f.path} (${f.sizeBytes}B)`).join('\n') || '(empty)',
          };
        }),
    },
    {
      name: 'search_code',
      description: 'Search VFS file contents for a query.',
      run: (input) =>
        execute('search_code', input, async () => {
          const query = String(input.query || '').toLowerCase();
          if (!query) return { ok: false, output: 'Missing query' };
          const hits: string[] = [];
          for (const meta of await vfs.listFiles()) {
            const text = await vfs.readText(meta.path);
            text.split('\n').forEach((line, idx) => {
              if (line.toLowerCase().includes(query)) {
                hits.push(`${meta.path}:${idx + 1}: ${line.trim().slice(0, 140)}`);
              }
            });
          }
          return { ok: true, output: hits.slice(0, 40).join('\n') || 'No matches' };
        }),
    },
    {
      name: 'delete_file',
      description: 'Delete a VFS file.',
      run: (input) =>
        execute('delete_file', input, async () => {
          const path = String(input.path || '');
          await vfs.deleteFile(path);
          return { ok: true, output: `Deleted ${path}` };
        }),
    },
    {
      name: 'get_preview_errors',
      description: 'Read the latest preview runtime errors.',
      run: (input) =>
        execute('get_preview_errors', input, async () => {
          const errors = deps.getPreviewErrors?.() || [];
          return { ok: true, output: errors.join('\n') || 'No preview errors' };
        }),
    },
    {
      name: 'save_checkpoint',
      description: 'Snapshot the VFS before a write batch.',
      run: (input) =>
        execute('save_checkpoint', input, async () => {
          const cp = await vfs.saveCheckpoint(String(input.label || 'Checkpoint'));
          return { ok: true, output: `Saved ${cp.id} (${cp.files.length} files)` };
        }),
    },
    {
      name: 'restore_checkpoint',
      description: 'Restore a VFS checkpoint by id.',
      run: (input) =>
        execute('restore_checkpoint', input, async () => {
          const cp = await vfs.restoreCheckpoint(String(input.id || ''));
          return cp
            ? { ok: true, output: `Restored ${cp.label} (${cp.files.length} files)` }
            : { ok: false, output: 'Checkpoint not found' };
        }),
    },
  ];
}
