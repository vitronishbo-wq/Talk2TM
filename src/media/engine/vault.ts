import { getLocalDB } from '../../storage/indexeddb';
import { computeSha256Hex } from './crypto';
import {
  MediaEngineError,
  VaultChunkRecord,
  VaultManifestRecord,
  VaultPolicyConfig,
} from './types';

export const DEFAULT_VAULT_POLICY: VaultPolicyConfig = {
  maxTotalBytes: 60 * 1024 * 1024, // 60 MB teto local LRU
  maxItems: 120,
  defaultTtlMs: 7 * 24 * 60 * 60 * 1000, // 7 dias
};

export interface EcdhKeyRecord {
  keyId: string;
  ownerUid: string;
  transferId?: string;
  publicJwk: JsonWebKey;
  keyPair: CryptoKeyPair;
  createdAt: string;
}

const memManifests = new Map<string, VaultManifestRecord>();
const memChunks = new Map<string, VaultChunkRecord>();
const memEcdhKeys = new Map<string, EcdhKeyRecord>();

export function clearMediaVaultMemoryForTests(): void {
  memManifests.clear();
  memChunks.clear();
  memEcdhKeys.clear();
}

export function deleteAccountVaultMemory(ownerUid: string): void {
  const clean = (ownerUid || '').trim();
  if (!clean) return;
  const removedTransferIds = new Set<string>();
  for (const [tid, manifest] of memManifests.entries()) {
    if (manifest.ownerUid === clean) {
      removedTransferIds.add(tid);
      memManifests.delete(tid);
    }
  }
  for (const [k, chunk] of memChunks.entries()) {
    if (removedTransferIds.has(chunk.transferId)) {
      memChunks.delete(k);
    }
  }
  for (const [k, ecdh] of memEcdhKeys.entries()) {
    if (ecdh.ownerUid === clean) {
      memEcdhKeys.delete(k);
    }
  }
}

export class LocalMediaVault {
  private readonly policy: VaultPolicyConfig;

  constructor(policy: Partial<VaultPolicyConfig> = {}) {
    this.policy = { ...DEFAULT_VAULT_POLICY, ...policy };
  }

  private hasIdb(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  async putManifest(manifest: VaultManifestRecord): Promise<void> {
    memManifests.set(manifest.transferId, manifest);
    if (!this.hasIdb()) return;

    const db = await getLocalDB();
    if (!db.objectStoreNames.contains('vault_manifests')) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('vault_manifests', 'readwrite');
      tx.objectStore('vault_manifests').put(manifest);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getManifest(transferId: string): Promise<VaultManifestRecord | null> {
    if (!this.hasIdb()) {
      return memManifests.get(transferId) ?? null;
    }
    const db = await getLocalDB();
    if (!db.objectStoreNames.contains('vault_manifests')) {
      return memManifests.get(transferId) ?? null;
    }
    return await new Promise<VaultManifestRecord | null>((resolve) => {
      const tx = db.transaction('vault_manifests', 'readonly');
      const req = tx.objectStore('vault_manifests').get(transferId);
      req.onsuccess = () => {
        const res = (req.result as VaultManifestRecord | undefined) ?? null;
        if (res) memManifests.set(transferId, res);
        resolve(res ?? memManifests.get(transferId) ?? null);
      };
      req.onerror = () => resolve(memManifests.get(transferId) ?? null);
    });
  }

  async listManifests(ownerUid?: string): Promise<VaultManifestRecord[]> {
    let all: VaultManifestRecord[] = [];
    if (!this.hasIdb()) {
      all = Array.from(memManifests.values());
    } else {
      const db = await getLocalDB();
      if (!db.objectStoreNames.contains('vault_manifests')) {
        all = Array.from(memManifests.values());
      } else {
        all = await new Promise<VaultManifestRecord[]>((resolve) => {
          const tx = db.transaction('vault_manifests', 'readonly');
          const req = tx.objectStore('vault_manifests').getAll();
          req.onsuccess = () => resolve((req.result as VaultManifestRecord[]) || []);
          req.onerror = () => resolve(Array.from(memManifests.values()));
        });
      }
    }
    return ownerUid ? all.filter((m) => m.ownerUid === ownerUid) : all;
  }

  async listManifestsForPeer(
    ownerUid: string,
    peerUid: string,
    context?: 'pre_match' | 'chat'
  ): Promise<VaultManifestRecord[]> {
    const nowMs = Date.now();
    const list = await this.listManifests(ownerUid);
    return list
      .filter((m) => {
        if (m.peerUid !== peerUid) return false;
        if (context && m.context !== context) return false;
        const exp = Date.parse(m.expiresAt);
        if (Number.isFinite(exp) && exp <= nowMs) return false;
        if (m.viewOnce && m.consumedAt) return false;
        return true;
      })
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }

  async listManifestsForRequest(ownerUid: string, requestId: string): Promise<VaultManifestRecord[]> {
    const nowMs = Date.now();
    const list = await this.listManifests(ownerUid);
    return list
      .filter((m) => {
        if (m.requestId !== requestId) return false;
        const exp = Date.parse(m.expiresAt);
        if (Number.isFinite(exp) && exp <= nowMs) return false;
        if (m.viewOnce && m.consumedAt) return false;
        return true;
      })
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }

  async putEcdhKeyPair(record: EcdhKeyRecord): Promise<void> {
    memEcdhKeys.set(record.keyId, record);
    if (!this.hasIdb()) return;
    const db = await getLocalDB();
    if (!db.objectStoreNames.contains('ecdh_keys')) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('ecdh_keys', 'readwrite');
      tx.objectStore('ecdh_keys').put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getEcdhKeyPair(keyId: string): Promise<EcdhKeyRecord | null> {
    if (!this.hasIdb()) {
      return memEcdhKeys.get(keyId) ?? null;
    }
    const db = await getLocalDB();
    if (!db.objectStoreNames.contains('ecdh_keys')) {
      return memEcdhKeys.get(keyId) ?? null;
    }
    return await new Promise<EcdhKeyRecord | null>((resolve) => {
      const tx = db.transaction('ecdh_keys', 'readonly');
      const req = tx.objectStore('ecdh_keys').get(keyId);
      req.onsuccess = () => {
        const res = (req.result as EcdhKeyRecord | undefined) ?? null;
        if (res) memEcdhKeys.set(keyId, res);
        resolve(res ?? memEcdhKeys.get(keyId) ?? null);
      };
      req.onerror = () => resolve(memEcdhKeys.get(keyId) ?? null);
    });
  }

  async deleteEcdhKeyPair(keyId: string): Promise<void> {
    memEcdhKeys.delete(keyId);
    if (!this.hasIdb()) return;
    const db = await getLocalDB();
    if (!db.objectStoreNames.contains('ecdh_keys')) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction('ecdh_keys', 'readwrite');
      tx.objectStore('ecdh_keys').delete(keyId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  }

  async putChunk(chunk: VaultChunkRecord): Promise<void> {
    const normalized: VaultChunkRecord = {
      ...chunk,
      key: `${chunk.transferId}:${chunk.index}`,
    };
    memChunks.set(normalized.key, normalized);
    if (!this.hasIdb()) return;

    const db = await getLocalDB();
    if (!db.objectStoreNames.contains('vault_chunks')) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('vault_chunks', 'readwrite');
      tx.objectStore('vault_chunks').put(normalized);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getChunksForTransfer(transferId: string): Promise<VaultChunkRecord[]> {
    let chunks: VaultChunkRecord[] = [];
    if (!this.hasIdb()) {
      chunks = Array.from(memChunks.values()).filter((c) => c.transferId === transferId);
    } else {
      const db = await getLocalDB();
      if (!db.objectStoreNames.contains('vault_chunks')) {
        chunks = Array.from(memChunks.values()).filter((c) => c.transferId === transferId);
      } else {
        chunks = await new Promise<VaultChunkRecord[]>((resolve) => {
          const tx = db.transaction('vault_chunks', 'readonly');
          const store = tx.objectStore('vault_chunks');
          const idx = store.index('transferId');
          const req = idx.getAll(IDBKeyRange.only(transferId));
          req.onsuccess = () => resolve((req.result as VaultChunkRecord[]) || []);
          req.onerror = () =>
            resolve(Array.from(memChunks.values()).filter((c) => c.transferId === transferId));
        });
      }
    }
    return chunks.sort((a, b) => a.index - b.index);
  }

  async deleteTransfer(transferId: string): Promise<void> {
    memManifests.delete(transferId);
    for (const [k, v] of memChunks.entries()) {
      if (v.transferId === transferId) {
        memChunks.delete(k);
      }
    }

    if (!this.hasIdb()) return;
    const db = await getLocalDB();
    const stores: string[] = [];
    if (db.objectStoreNames.contains('vault_manifests')) stores.push('vault_manifests');
    if (db.objectStoreNames.contains('vault_chunks')) stores.push('vault_chunks');
    if (stores.length === 0) return;

    await new Promise<void>((resolve) => {
      const tx = db.transaction(stores, 'readwrite');
      if (stores.includes('vault_manifests')) {
        tx.objectStore('vault_manifests').delete(transferId);
      }
      if (stores.includes('vault_chunks')) {
        const chunkStore = tx.objectStore('vault_chunks');
        const idx = chunkStore.index('transferId');
        const req = idx.openCursor(IDBKeyRange.only(transferId));
        req.onsuccess = (ev) => {
          const cursor = (ev.target as IDBRequest<IDBCursorWithValue | null>).result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  }

  /**
   * Armazena um ficheiro já decifrado em chunks incrementais no cofre e aplica política LRU + expiração.
   */
  async storePlainMediaBlob(params: {
    manifest: Omit<VaultManifestRecord, 'lastAccessedAt' | 'encryptedBytes' | 'chunkCount'>;
    blob: Blob;
    chunkSize?: number;
  }): Promise<VaultManifestRecord> {
    const safeChunkSize = Math.max(16 * 1024, Math.min(256 * 1024, params.chunkSize ?? 64 * 1024));
    const totalChunks = Math.max(1, Math.ceil(params.blob.size / safeChunkSize));
    const nowIso = new Date().toISOString();

    for (let i = 0; i < totalChunks; i++) {
      const start = i * safeChunkSize;
      const end = Math.min(params.blob.size, start + safeChunkSize);
      const buf = await params.blob.slice(start, end).arrayBuffer();
      const sha256Hex = await computeSha256Hex(buf);
      await this.putChunk({
        key: `${params.manifest.transferId}:${i}`,
        transferId: params.manifest.transferId,
        index: i,
        mimeType: params.manifest.mimeType,
        bytes: buf,
        byteLength: buf.byteLength,
        sha256Hex,
      });
    }

    const fullManifest: VaultManifestRecord = {
      ...params.manifest,
      chunkCount: totalChunks,
      encryptedBytes: params.blob.size,
      lastAccessedAt: nowIso,
    };
    await this.putManifest(fullManifest);
    await this.enforcePolicy(Date.now());
    return fullManifest;
  }

  /**
   * Lê e reconstrói Blob para reprodução local, validando expiração, view-once e integridade SHA-256 por chunk.
   */
  async readPlayableBlob(
    transferId: string,
    options: { nowMs?: number; markConsumedIfViewOnce?: boolean } = {}
  ): Promise<{ blob: Blob; manifest: VaultManifestRecord }> {
    const nowMs = options.nowMs ?? Date.now();
    const manifest = await this.getManifest(transferId);
    if (!manifest) {
      throw new MediaEngineError('VAULT_NOT_FOUND', `Missing vault item ${transferId}`);
    }
    if (Date.parse(manifest.expiresAt) <= nowMs) {
      await this.deleteTransfer(transferId);
      throw new MediaEngineError('VAULT_ITEM_EXPIRED', `Vault item ${transferId} expired`);
    }
    if (manifest.viewOnce && manifest.consumedAt) {
      await this.deleteTransfer(transferId);
      throw new MediaEngineError('VAULT_VIEW_ONCE_CONSUMED', `View-once item ${transferId} consumed`);
    }

    const chunks = await this.getChunksForTransfer(transferId);
    if (chunks.length !== manifest.chunkCount) {
      throw new MediaEngineError('VAULT_NOT_FOUND', `Incomplete chunks for ${transferId}`);
    }

    const parts: ArrayBuffer[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      const checkSha = await computeSha256Hex(c.bytes);
      if (checkSha !== c.sha256Hex) {
        throw new MediaEngineError('CRYPTO_INTEGRITY_FAILED', `Corrupted local chunk ${i}`);
      }
      parts.push(c.bytes);
    }

    const blob = new Blob(parts, { type: manifest.mimeType });
    const nowIso = new Date(nowMs).toISOString();
    if (manifest.viewOnce && options.markConsumedIfViewOnce !== false) {
      await this.deleteTransfer(transferId);
    } else {
      await this.putManifest({
        ...manifest,
        lastAccessedAt: nowIso,
      });
    }

    return { blob, manifest };
  }

  /**
   * Remove primeiro itens expirados e, se ainda exceder `maxItems` ou `maxTotalBytes`,
   * despeja os itens menos recentemente acedidos (LRU).
   */
  async enforcePolicy(nowMs: number = Date.now()): Promise<{
    evictedExpiredIds: string[];
    evictedLruIds: string[];
    remainingBytes: number;
    remainingCount: number;
  }> {
    const all = await this.listManifests();
    const evictedExpiredIds: string[] = [];
    const active: VaultManifestRecord[] = [];

    for (const item of all) {
      const exp = Date.parse(item.expiresAt);
      if ((Number.isFinite(exp) && exp <= nowMs) || (item.viewOnce && Boolean(item.consumedAt))) {
        evictedExpiredIds.push(item.transferId);
        await this.deleteTransfer(item.transferId);
      } else {
        active.push(item);
      }
    }

    // Ordena do mais antigo acesso ao mais recente para despejo LRU
    active.sort((a, b) => (a.lastAccessedAt || a.createdAt).localeCompare(b.lastAccessedAt || b.createdAt));

    let totalBytes = active.reduce((sum, item) => sum + (item.totalBytes || item.encryptedBytes || 0), 0);
    const evictedLruIds: string[] = [];

    while (
      active.length > 0 &&
      (active.length > this.policy.maxItems || totalBytes > this.policy.maxTotalBytes)
    ) {
      const victim = active.shift()!;
      totalBytes -= victim.totalBytes || victim.encryptedBytes || 0;
      evictedLruIds.push(victim.transferId);
      await this.deleteTransfer(victim.transferId);
    }

    return {
      evictedExpiredIds,
      evictedLruIds,
      remainingBytes: Math.max(0, totalBytes),
      remainingCount: active.length,
    };
  }
}
