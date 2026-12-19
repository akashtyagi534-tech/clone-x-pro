/**
 * Virtual File System with chunked storage.
 * Files are split into fixed-size chunks so large projects (source + assets + audio)
 * never need one giant in-memory buffer. IndexedDB backend in production, memory in tests.
 */

export interface VfsStorageBackend {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, value: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  listKeys(prefix: string): Promise<string[]>;
}

export class MemoryVfsBackend implements VfsStorageBackend {
  private store = new Map<string, Uint8Array>();

  async get(key: string): Promise<Uint8Array | null> {
    return this.store.get(key) || null;
  }

  async put(key: string, value: Uint8Array): Promise<void> {
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async listKeys(prefix: string): Promise<string[]> {
    return Array.from(this.store.keys()).filter((k) => k.startsWith(prefix));
  }
}

const IDB_NAME = 'clonex_vfs_v1';
const IDB_STORE = 'entries';

/** IndexedDB backend (guarded: returns null outside a browser). */
export function createIndexedDbVfsBackend(): VfsStorageBackend | null {
  if (typeof indexedDB === 'undefined') return null;

  const openDb = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

  const withStore = async <T>(
    mode: IDBTransactionMode,
    fn: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> => {
    const db = await openDb();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, mode);
      const req = fn(tx.objectStore(IDB_STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  };

  return {
    async get(key) {
      const value = await withStore<Uint8Array | undefined>('readonly', (s) => s.get(key));
      return value || null;
    },
    async put(key, value) {
      await withStore('readwrite', (s) => s.put(value, key));
    },
    async delete(key) {
      await withStore('readwrite', (s) => s.delete(key));
    },
    async listKeys(prefix) {
      const keys = await withStore<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
      return keys.map(String).filter((k) => k.startsWith(prefix));
    },
  };
}

export interface VfsFileMeta {
  path: string;
  sizeBytes: number;
  chunks: number;
  updatedAt: number;
  mimeType?: string;
}

export interface VfsCheckpoint {
  id: string;
  label: string;
  createdAt: number;
  promptSummary?: string;
  files: string[];
}

interface StoredCheckpoint extends VfsCheckpoint {
  snapshot: Record<string, string>; // path -> base64 of full content
}

const META_PREFIX = 'meta:';
const CHUNK_PREFIX = 'chunk:';
const CHECKPOINT_PREFIX = 'cp:';
const MAX_CHECKPOINTS = 50;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export class VfsStore {
  private backend: VfsStorageBackend;
  private chunkSize: number;
  private undoStack: VfsCheckpoint[] = [];
  private redoStack: VfsCheckpoint[] = [];

  constructor(backend: VfsStorageBackend, options?: { chunkSize?: number }) {
    this.backend = backend;
    this.chunkSize = Math.max(1, options?.chunkSize ?? 512 * 1024);
  }

  async writeFile(
    path: string,
    data: string | Uint8Array,
    mimeType?: string
  ): Promise<VfsFileMeta> {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const chunks = Math.max(1, Math.ceil(bytes.length / this.chunkSize));
    await this.deleteFile(path);
    for (let i = 0; i < chunks; i++) {
      const slice = bytes.slice(i * this.chunkSize, (i + 1) * this.chunkSize);
      await this.backend.put(`${CHUNK_PREFIX}${path}:${i}`, slice);
    }
    const meta: VfsFileMeta = {
      path,
      sizeBytes: bytes.length,
      chunks,
      updatedAt: Date.now(),
      mimeType,
    };
    await this.backend.put(
      `${META_PREFIX}${path}`,
      new TextEncoder().encode(JSON.stringify(meta))
    );
    return meta;
  }

  async readFile(path: string): Promise<Uint8Array> {
    const metaRaw = await this.backend.get(`${META_PREFIX}${path}`);
    if (!metaRaw) throw new Error(`VFS file not found: ${path}`);
    const meta = JSON.parse(new TextDecoder().decode(metaRaw)) as VfsFileMeta;
    const parts: Uint8Array[] = [];
    let total = 0;
    for (let i = 0; i < meta.chunks; i++) {
      const chunk = await this.backend.get(`${CHUNK_PREFIX}${path}:${i}`);
      if (!chunk) throw new Error(`VFS chunk missing: ${path}#${i}`);
      parts.push(chunk);
      total += chunk.length;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }

  async readText(path: string): Promise<string> {
    return new TextDecoder().decode(await this.readFile(path));
  }

  async deleteFile(path: string): Promise<void> {
    const metaRaw = await this.backend.get(`${META_PREFIX}${path}`);
    if (metaRaw) {
      const meta = JSON.parse(new TextDecoder().decode(metaRaw)) as VfsFileMeta;
      for (let i = 0; i < meta.chunks; i++) {
        await this.backend.delete(`${CHUNK_PREFIX}${path}:${i}`);
      }
    }
    await this.backend.delete(`${META_PREFIX}${path}`);
  }

  async listFiles(): Promise<VfsFileMeta[]> {
    const keys = await this.backend.listKeys(META_PREFIX);
    const metas: VfsFileMeta[] = [];
    for (const key of keys) {
      const raw = await this.backend.get(key);
      if (raw) metas.push(JSON.parse(new TextDecoder().decode(raw)) as VfsFileMeta);
    }
    return metas.sort((a, b) => a.path.localeCompare(b.path));
  }

  /** Snapshots the whole VFS (before a write batch) into the undo stack + persistent storage. */
  async saveCheckpoint(label: string, promptSummary?: string): Promise<VfsCheckpoint> {
    const files = await this.listFiles();
    const snapshot: Record<string, string> = {};
    for (const file of files) {
      snapshot[file.path] = toBase64(await this.readFile(file.path));
    }
    const checkpoint: StoredCheckpoint = {
      id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      createdAt: Date.now(),
      promptSummary,
      files: files.map((f) => f.path),
      snapshot,
    };
    await this.backend.put(
      `${CHECKPOINT_PREFIX}${checkpoint.id}`,
      new TextEncoder().encode(JSON.stringify(checkpoint))
    );
    this.undoStack.push(checkpoint);
    if (this.undoStack.length > MAX_CHECKPOINTS) this.undoStack.shift();
    this.redoStack = [];
    await this.pruneStoredCheckpoints();
    return checkpoint;
  }

  private async pruneStoredCheckpoints(): Promise<void> {
    const keys = (await this.backend.listKeys(CHECKPOINT_PREFIX)).sort();
    while (keys.length > MAX_CHECKPOINTS) {
      const oldest = keys.shift();
      if (oldest) await this.backend.delete(oldest);
    }
  }

  async listCheckpoints(): Promise<VfsCheckpoint[]> {
    const keys = await this.backend.listKeys(CHECKPOINT_PREFIX);
    const list: VfsCheckpoint[] = [];
    for (const key of keys) {
      const raw = await this.backend.get(key);
      if (!raw) continue;
      const cp = JSON.parse(new TextDecoder().decode(raw)) as StoredCheckpoint;
      list.push({
        id: cp.id,
        label: cp.label,
        createdAt: cp.createdAt,
        promptSummary: cp.promptSummary,
        files: cp.files,
      });
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }

  private async restoreSnapshot(snapshot: Record<string, string>): Promise<void> {
    // Replace the whole file system with the snapshot.
    for (const meta of await this.listFiles()) {
      if (!(meta.path in snapshot)) await this.deleteFile(meta.path);
    }
    for (const [path, b64] of Object.entries(snapshot)) {
      await this.writeFile(path, fromBase64(b64));
    }
  }

  async restoreCheckpoint(id: string): Promise<VfsCheckpoint | null> {
    const raw = await this.backend.get(`${CHECKPOINT_PREFIX}${id}`);
    if (!raw) return null;
    const cp = JSON.parse(new TextDecoder().decode(raw)) as StoredCheckpoint;
    await this.restoreSnapshot(cp.snapshot);
    return {
      id: cp.id,
      label: cp.label,
      createdAt: cp.createdAt,
      promptSummary: cp.promptSummary,
      files: cp.files,
    };
  }

  /** Restores the last pre-write checkpoint. The current state is kept for redo. */
  async undo(): Promise<VfsCheckpoint | null> {
    const checkpoint = this.undoStack.pop();
    if (!checkpoint) return null;
    const current = await this.snapshotCurrent('Redo point');
    this.redoStack.push(current);
    await this.restoreCheckpoint(checkpoint.id);
    return checkpoint;
  }

  async redo(): Promise<VfsCheckpoint | null> {
    const checkpoint = this.redoStack.pop();
    if (!checkpoint) return null;
    const current = await this.snapshotCurrent('Undo point');
    this.undoStack.push(current);
    await this.restoreCheckpoint(checkpoint.id);
    return checkpoint;
  }

  private async snapshotCurrent(label: string): Promise<VfsCheckpoint> {
    const files = await this.listFiles();
    const snapshot: Record<string, string> = {};
    for (const file of files) snapshot[file.path] = toBase64(await this.readFile(file.path));
    const checkpoint: StoredCheckpoint = {
      id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      createdAt: Date.now(),
      files: files.map((f) => f.path),
      snapshot,
    };
    await this.backend.put(
      `${CHECKPOINT_PREFIX}${checkpoint.id}`,
      new TextEncoder().encode(JSON.stringify(checkpoint))
    );
    return checkpoint;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }
}
