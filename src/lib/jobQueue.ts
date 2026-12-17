import type { ActivityLogEntry, QueuedJob } from '../types/ai';

const QUEUE_KEY = 'clonex_pro_job_queue_v1';
const LOGS_KEY = 'clonex_pro_activity_logs_v1';

export function loadJobQueue(): QueuedJob[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedJob[]) : [];
  } catch {
    return [];
  }
}

export function saveJobQueue(jobs: QueuedJob[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(jobs.slice(0, 40)));
  } catch {
    // Ignore storage overflow
  }
}

export function enqueueOfflineJob(
  kind: QueuedJob['kind'],
  title: string,
  payload: Record<string, unknown>
): QueuedJob {
  const job: QueuedJob = {
    id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind,
    title,
    payload,
    status: 'pending',
    createdAt: Date.now(),
  };
  const next = [job, ...loadJobQueue()];
  saveJobQueue(next);
  return job;
}

export function updateQueuedJob(
  id: string,
  patch: Partial<QueuedJob>
): QueuedJob[] {
  const next = loadJobQueue().map((j) => (j.id === id ? { ...j, ...patch } : j));
  saveJobQueue(next);
  return next;
}

export function loadActivityLogs(): ActivityLogEntry[] {
  try {
    const raw = localStorage.getItem(LOGS_KEY);
    return raw ? (JSON.parse(raw) as ActivityLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendActivityLog(
  source: ActivityLogEntry['source'],
  level: ActivityLogEntry['level'],
  message: string
): ActivityLogEntry[] {
  const entry: ActivityLogEntry = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    level,
    source,
    message,
  };
  const next = [entry, ...loadActivityLogs()].slice(0, 150);
  try {
    localStorage.setItem(LOGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota
  }
  return next;
}

export function clearActivityLogs(): void {
  try {
    localStorage.removeItem(LOGS_KEY);
  } catch {
    // Ignore
  }
}
