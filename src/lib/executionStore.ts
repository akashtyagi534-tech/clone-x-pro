/**
 * Real-time structured execution log.
 * Every pipeline step emits one event with ms timestamp, phase, provider/model,
 * status and meta (tokens, latency, file path, HTTP status, raw error).
 */

export type ExecutionPhase =
  | 'PLAN'
  | 'RESEARCH'
  | 'INDEX'
  | 'ROUTE'
  | 'STREAM'
  | 'PARSE'
  | 'DIFF'
  | 'WRITE'
  | 'VERIFY'
  | 'QA_AUDIT'
  | 'AUTOFIX'
  | 'DEPLOY'
  | 'ERROR'
  | 'DONE';

export type ExecutionStatus = 'running' | 'ok' | 'warn' | 'error';

export interface ExecutionEvent {
  id: number;
  timestamp: number;
  phase: ExecutionPhase;
  provider?: string;
  model?: string;
  status: ExecutionStatus;
  message: string;
  meta?: Record<string, unknown>;
}

export type ExecutionFilter = 'all' | 'errors' | 'files' | 'network';

export type ExecutionListener = (events: ExecutionEvent[]) => void;

export class ExecutionStore {
  private events: ExecutionEvent[] = [];
  private listeners = new Set<ExecutionListener>();
  private nextId = 1;
  private maxEvents: number;

  constructor(maxEvents = 600) {
    this.maxEvents = maxEvents;
  }

  emit(input: Omit<ExecutionEvent, 'id' | 'timestamp'> & { timestamp?: number }): ExecutionEvent {
    const event: ExecutionEvent = {
      id: this.nextId++,
      timestamp: input.timestamp ?? Date.now(),
      phase: input.phase,
      provider: input.provider,
      model: input.model,
      status: input.status,
      message: input.message,
      meta: input.meta,
    };
    this.events = [...this.events.slice(-(this.maxEvents - 1)), event];
    for (const listener of this.listeners) {
      try {
        listener(this.events);
      } catch {
        // Listener errors must never break the pipeline
      }
    }
    return event;
  }

  subscribe(listener: ExecutionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getEvents(filter: ExecutionFilter = 'all'): ExecutionEvent[] {
    return filterExecutionEvents(this.events, filter);
  }

  getAllEvents(): ExecutionEvent[] {
    return this.events;
  }

  clear(): void {
    this.events = [];
    for (const listener of this.listeners) {
      try {
        listener(this.events);
      } catch {
        // Ignore
      }
    }
  }

  exportText(filter: ExecutionFilter = 'all'): string {
    return this.getEvents(filter).map(formatExecutionLine).join('\n');
  }
}

export const executionStore = new ExecutionStore();

export function filterExecutionEvents(
  events: ExecutionEvent[],
  filter: ExecutionFilter
): ExecutionEvent[] {
  if (filter === 'all') return events;
  if (filter === 'errors') {
    return events.filter(
      (e) => e.status === 'error' || e.status === 'warn' || e.phase === 'ERROR'
    );
  }
  if (filter === 'files') {
    return events.filter(
      (e) =>
        ['WRITE', 'PARSE', 'DIFF'].includes(e.phase) ||
        typeof e.meta?.filePath === 'string'
    );
  }
  // network
  return events.filter(
    (e) =>
      e.phase === 'STREAM' ||
      e.phase === 'DEPLOY' ||
      typeof e.meta?.httpStatus === 'number'
  );
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

export function formatExecutionTimestamp(timestamp: number): string {
  const d = new Date(timestamp);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${d
    .getMilliseconds()
    .toString()
    .padStart(3, '0')}`;
}

export function formatExecutionLine(event: ExecutionEvent): string {
  const engine =
    event.provider || event.model ? ` [${[event.provider, event.model].filter(Boolean).join(' / ')}]` : '';
  const meta = event.meta
    ? ` ${Object.entries(event.meta)
        .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join(' ')}`
    : '';
  return `${formatExecutionTimestamp(event.timestamp)} ${event.phase} ${event.status.toUpperCase()}${engine} ${event.message}${meta}`;
}
