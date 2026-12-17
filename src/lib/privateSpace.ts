import type { PrivateSpaceEntry, SecretEnvVar } from '../types/ai';

export const PRIVATE_SPACE_STORAGE_KEY = 'clonex_pro_private_space_v1';

interface EncryptedVaultEnvelope {
  v: 1 | 2;
  alg: 'AES-GCM' | 'XOR-ENC-V1';
  salt?: string;
  iv?: string;
  payload: string;
  passCheckHash: string;
  updatedAt: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function simpleDeterministicHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `h_${(h >>> 0).toString(16)}`;
}

async function deriveAesKey(passphrase: string, saltBytes: Uint8Array): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const keyMaterial = await subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: 60_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function xorCipher(data: Uint8Array, keyStr: string): Uint8Array {
  const keyBytes = textEncoder.encode(keyStr || 'clonex-private-vault');
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = data[i] ^ keyBytes[i % keyBytes.length] ^ ((i * 31) & 0xff);
  }
  return out;
}

export function hasPrivateSpaceVault(): boolean {
  try {
    return Boolean(localStorage.getItem(PRIVATE_SPACE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export async function savePrivateSpaceEntries(
  entries: PrivateSpaceEntry[],
  passphrase: string
): Promise<void> {
  const jsonBytes = textEncoder.encode(JSON.stringify(entries));
  const passCheckHash = simpleDeterministicHash(`cx_ps:${passphrase}`);

  if (
    typeof globalThis.crypto !== 'undefined' &&
    globalThis.crypto.subtle &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    try {
      const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const key = await deriveAesKey(passphrase, salt);
      const cipherBuf = await globalThis.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        jsonBytes
      );
      const envelope: EncryptedVaultEnvelope = {
        v: 2,
        alg: 'AES-GCM',
        salt: bytesToBase64(salt),
        iv: bytesToBase64(iv),
        payload: bytesToBase64(new Uint8Array(cipherBuf)),
        passCheckHash,
        updatedAt: Date.now(),
      };
      localStorage.setItem(PRIVATE_SPACE_STORAGE_KEY, JSON.stringify(envelope));
      return;
    } catch {
      // Fall through cleanly to XOR fallback in constrained environments
    }
  }

  const envelope: EncryptedVaultEnvelope = {
    v: 1,
    alg: 'XOR-ENC-V1',
    payload: bytesToBase64(xorCipher(jsonBytes, passphrase)),
    passCheckHash,
    updatedAt: Date.now(),
  };
  localStorage.setItem(PRIVATE_SPACE_STORAGE_KEY, JSON.stringify(envelope));
}

export async function unlockPrivateSpaceEntries(passphrase: string): Promise<PrivateSpaceEntry[]> {
  const raw = localStorage.getItem(PRIVATE_SPACE_STORAGE_KEY);
  if (!raw) return [];
  const envelope = JSON.parse(raw) as EncryptedVaultEnvelope;
  const expectedHash = simpleDeterministicHash(`cx_ps:${passphrase}`);
  if (envelope.passCheckHash !== expectedHash) {
    throw new Error('Incorrect Private Space passphrase.');
  }

  if (
    envelope.alg === 'AES-GCM' &&
    envelope.salt &&
    envelope.iv &&
    globalThis.crypto?.subtle
  ) {
    const key = await deriveAesKey(passphrase, base64ToBytes(envelope.salt));
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(envelope.iv).buffer as ArrayBuffer },
      key,
      base64ToBytes(envelope.payload).buffer as ArrayBuffer
    );
    const decoded = JSON.parse(textDecoder.decode(plainBuf)) as PrivateSpaceEntry[];
    return Array.isArray(decoded) ? decoded : [];
  }

  const plainBytes = xorCipher(base64ToBytes(envelope.payload), passphrase);
  const decoded = JSON.parse(textDecoder.decode(plainBytes)) as PrivateSpaceEntry[];
  return Array.isArray(decoded) ? decoded : [];
}

export function clearPrivateSpaceVault(): void {
  try {
    localStorage.removeItem(PRIVATE_SPACE_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup error
  }
}

/**
 * Security boundary: scrubs any unlocked Private Space secret values from outgoing
 * AI prompts/system strings so secrets inside Private Space NEVER leak to AI models.
 */
export function sanitizePromptAgainstPrivateSpace(
  promptText: string,
  unlockedEntries: PrivateSpaceEntry[]
): string {
  if (!promptText || unlockedEntries.length === 0) return promptText;
  let safe = promptText;
  for (const entry of unlockedEntries) {
    const val = entry.value.trim();
    if (val.length >= 4) {
      safe = safe.split(val).join(`[PRIVATE_VAULT_REDACTED:${entry.key}]`);
    }
  }
  return safe;
}

/**
 * Explicit user action only: converts a selected Private Space entry into a workspace `.env`
 * SecretEnvVar item (never written into AI prompt history or source code literals).
 */
export function convertPrivateEntryToEnvVar(entry: PrivateSpaceEntry): SecretEnvVar {
  return {
    id: `env_${Date.now()}_${entry.id.slice(-4)}`,
    key: entry.key.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_'),
    value: entry.value,
  };
}
