import { getPhotoStorageEndpoint } from '../photo';
import { getFirebaseAuth, getFirebaseDB } from '../../firebase/firestore';
import {
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  bytesToHex,
  computeBlobRootSha256InChunks,
  computeSha256Hex,
  DEFAULT_ENGINE_CHUNK_SIZE,
  decryptMediaChunk,
  deriveTransferAesKey,
  exportEcdhPublicKeyJwk,
  generateEphemeralEcdhKeyPair,
  getRandomBytes,
  hexToBytes,
  streamEncryptBlobChunks,
} from './crypto';
import {
  DataChannelLike,
  EncryptedChunkPacket,
  MediaEngineError,
  MediaSignalingAdapter,
  MediaSignalingDocument,
  MediaTransferManifest,
  MediaTransferRoute,
  PeerConnectionFactory,
  ProcessedMediaAsset,
  QuotaGuardSnapshot,
  RelayHttpAdapter,
  RelayUploadChunkParams,
  TransferProgressEvent,
} from './types';
import { LocalMediaVault } from './vault';

export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export const DATA_CHANNEL_HIGH_WATER_BYTES = 256 * 1024;
export const DEFAULT_ICE_GATHER_TIMEOUT_MS = 1400;
export const DEFAULT_P2P_HANDSHAKE_TIMEOUT_MS = 4500;
export const DEFAULT_RELAY_TTL_MS = 24 * 60 * 60 * 1000;

interface WireChunkMeta {
  index: number;
  totalChunks: number;
  ivHex: string;
  plainByteLength: number;
  sha256Hex: string;
}

type WireControlMessage =
  | {
      type: 'manifest';
      manifest: Omit<MediaTransferManifest, 'senderPubJwk' | 'recipientPubJwk'>;
    }
  | {
      type: 'resume_from';
      nextIndex: number;
    }
  | {
      type: 'ack';
      index: number;
    }
  | {
      type: 'done';
    }
  | {
      type: 'abort';
      reason?: string;
    };

/**
 * Codifica um chunk cifrado em pacote binário compacto sem Base64:
 * [4 bytes uint32BE headerLen][UTF-8 JSON meta][ciphertext raw bytes]
 */
export function encodeEncryptedChunkFrame(packet: EncryptedChunkPacket): ArrayBuffer {
  const metaJson = JSON.stringify({
    index: packet.index,
    totalChunks: packet.totalChunks,
    ivHex: packet.ivHex,
    plainByteLength: packet.plainByteLength,
    sha256Hex: packet.sha256Hex,
  } satisfies WireChunkMeta);
  const metaBytes = new TextEncoder().encode(metaJson);
  const cipherView = new Uint8Array(packet.ciphertext);
  const out = new Uint8Array(4 + metaBytes.byteLength + cipherView.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, metaBytes.byteLength, false);
  out.set(metaBytes, 4);
  out.set(cipherView, 4 + metaBytes.byteLength);
  return out.buffer;
}

export function decodeEncryptedChunkFrame(
  transferId: string,
  frame: ArrayBuffer
): EncryptedChunkPacket {
  if (!(frame instanceof ArrayBuffer) || frame.byteLength < 8) {
    throw new MediaEngineError('CRYPTO_INTEGRITY_FAILED', 'Malformed binary chunk frame');
  }
  const view = new DataView(frame);
  const headerLen = view.getUint32(0, false);
  if (headerLen <= 2 || 4 + headerLen > frame.byteLength) {
    throw new MediaEngineError('CRYPTO_INTEGRITY_FAILED', 'Invalid chunk header length');
  }
  const metaBytes = new Uint8Array(frame, 4, headerLen);
  const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as WireChunkMeta;
  const ciphertext = frame.slice(4 + headerLen);
  return {
    transferId,
    index: meta.index,
    totalChunks: meta.totalChunks,
    ivHex: meta.ivHex,
    plainByteLength: meta.plainByteLength,
    sha256Hex: meta.sha256Hex,
    ciphertext,
  };
}

async function waitForDataChannelDrain(channel: DataChannelLike): Promise<void> {
  if (channel.readyState !== 'open') {
    throw new MediaEngineError('P2P_CHANNEL_FAILED', 'DataChannel not open', true);
  }
  if (channel.bufferedAmount <= DATA_CHANNEL_HIGH_WATER_BYTES) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      channel.onbufferedamountlow = null;
    };
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve();
      }
    }, 300);
    channel.onbufferedamountlow = () => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve();
      }
    };
    if (channel.readyState !== 'open') {
      settled = true;
      cleanup();
      reject(new MediaEngineError('P2P_CHANNEL_FAILED', 'DataChannel closed while draining', true));
    }
  });
}

/**
 * Agrupa candidatos ICE numa janela curta para reduzir escrita no Firestore de ~25 trickle writes
 * para apenas 2 writes totais (Offer + Answer).
 */
async function gatherBatchedLocalSdp(
  pc: RTCPeerConnection,
  timeoutMs: number = DEFAULT_ICE_GATHER_TIMEOUT_MS
): Promise<string> {
  if (pc.iceGatheringState === 'complete' && pc.localDescription?.sdp) {
    return JSON.stringify(pc.localDescription);
  }

  return await new Promise<string>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve(JSON.stringify(pc.localDescription));
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        finish();
      }
    };
    const timer = setTimeout(finish, Math.max(300, timeoutMs));
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

export class BrowserPeerConnectionFactory implements PeerConnectionFactory {
  async createOfferSide(iceServers: RTCIceServer[] = DEFAULT_STUN_SERVERS) {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'RTCPeerConnection unavailable');
    }
    const pc = new RTCPeerConnection({ iceServers });
    const rawChannel = pc.createDataChannel('talk2tm-media-v2', {
      ordered: true,
    });
    rawChannel.binaryType = 'arraybuffer';
    rawChannel.bufferedAmountLowThreshold = 64 * 1024;

    return {
      channel: rawChannel as unknown as DataChannelLike,
      gatherOfferSdp: async (timeoutMs = DEFAULT_ICE_GATHER_TIMEOUT_MS) => {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        return await gatherBatchedLocalSdp(pc, timeoutMs);
      },
      acceptAnswerSdp: async (answerSdp: string) => {
        const parsed = JSON.parse(answerSdp) as RTCSessionDescriptionInit;
        await pc.setRemoteDescription(parsed);
      },
      close: () => {
        try {
          rawChannel.close();
        } catch {
          // ignora
        }
        try {
          pc.close();
        } catch {
          // ignora
        }
      },
    };
  }

  async createAnswerSide(
    offerSdp: string,
    iceServers: RTCIceServer[] = DEFAULT_STUN_SERVERS
  ) {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'RTCPeerConnection unavailable');
    }
    const pc = new RTCPeerConnection({ iceServers });
    const parsedOffer = JSON.parse(offerSdp) as RTCSessionDescriptionInit;
    await pc.setRemoteDescription(parsedOffer);

    let capturedChannel: DataChannelLike | null = null;
    const channelWaiters: Array<(ch: DataChannelLike) => void> = [];

    pc.ondatachannel = (ev) => {
      const ch = ev.channel;
      ch.binaryType = 'arraybuffer';
      ch.bufferedAmountLowThreshold = 64 * 1024;
      capturedChannel = ch as unknown as DataChannelLike;
      while (channelWaiters.length > 0) {
        const w = channelWaiters.shift()!;
        w(capturedChannel);
      }
    };

    return {
      gatherAnswerSdp: async (timeoutMs = DEFAULT_ICE_GATHER_TIMEOUT_MS) => {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        return await gatherBatchedLocalSdp(pc, timeoutMs);
      },
      waitForChannel: async (timeoutMs = DEFAULT_P2P_HANDSHAKE_TIMEOUT_MS) => {
        if (capturedChannel) return capturedChannel;
        return await new Promise<DataChannelLike>((resolve, reject) => {
          const timer = setTimeout(() => {
            reject(new MediaEngineError('SIGNALING_TIMEOUT', 'Timed out waiting for DataChannel', true));
          }, timeoutMs);
          channelWaiters.push((ch) => {
            clearTimeout(timer);
            resolve(ch);
          });
        });
      },
      close: () => {
        try {
          capturedChannel?.close();
        } catch {
          // ignora
        }
        try {
          pc.close();
        } catch {
          // ignora
        }
      },
    };
  }
}

export class FirestoreMediaSignalingAdapter implements MediaSignalingAdapter {
  async createOrUpdateSignal(signalDoc: MediaSignalingDocument): Promise<void> {
    const db = getFirebaseDB();
    if (!db) throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'Firestore not initialized');
    await setDoc(doc(db, 'mediaTransfers', signalDoc.transferId), signalDoc);
  }

  async patchSignal(
    transferId: string,
    patch: Partial<MediaSignalingDocument>
  ): Promise<void> {
    const db = getFirebaseDB();
    if (!db) throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'Firestore not initialized');
    await updateDoc(doc(db, 'mediaTransfers', transferId), {
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  async getSignal(transferId: string): Promise<MediaSignalingDocument | null> {
    const db = getFirebaseDB();
    if (!db) throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'Firestore not initialized');
    const snap = await getDoc(doc(db, 'mediaTransfers', transferId));
    return snap.exists() ? (snap.data() as MediaSignalingDocument) : null;
  }

  watchSignal(
    transferId: string,
    onUpdate: (docData: MediaSignalingDocument | null) => void
  ): () => void {
    const db = getFirebaseDB();
    if (!db) return () => {};
    return onSnapshot(doc(db, 'mediaTransfers', transferId), (snap) => {
      onUpdate(snap.exists() ? (snap.data() as MediaSignalingDocument) : null);
    });
  }

  async deleteSignal(transferId: string): Promise<void> {
    const db = getFirebaseDB();
    if (!db) return;
    await deleteDoc(doc(db, 'mediaTransfers', transferId)).catch(() => {});
  }
}

export class SupabaseRelayHttpAdapter implements RelayHttpAdapter {
  private readonly endpointOverride?: string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: { endpointOverride?: string | null; fetchImpl?: typeof fetch } = {}) {
    this.endpointOverride = options.endpointOverride;
    this.fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : (undefined as any));
  }

  private resolveEndpoint(): string {
    const ep = getPhotoStorageEndpoint(this.endpointOverride);
    if (!ep) {
      throw new MediaEngineError('RELAY_UNCONFIGURED', 'Relay endpoint unconfigured');
    }
    if (!this.fetchImpl) {
      throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'fetch unavailable');
    }
    return ep;
  }

  private async resolveToken(explicit?: string | null): Promise<string> {
    if (explicit) return explicit;
    const auth = getFirebaseAuth();
    const token = auth?.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
    if (!token) throw new MediaEngineError('AUTH_REQUIRED', 'Firebase ID Token required for relay');
    return token;
  }

  async probeQuota(idToken?: string | null): Promise<QuotaGuardSnapshot> {
    const ep = this.resolveEndpoint();
    const token = await this.resolveToken(idToken);
    const res = await this.fetchImpl(`${ep}?action=relay-health`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    const storageUsedBytes = Number(data?.storageUsedBytes ?? data?.usedBytes ?? 0);
    const storageMaxBytes = Number(data?.storageMaxBytes ?? data?.maxBytes ?? 850 * 1024 * 1024);
    const egressUsedBytes = Number(data?.egressUsedBytes ?? 0);
    const egressMaxBytes = Number(data?.egressMaxBytes ?? Math.floor(4.25 * 1024 * 1024 * 1024));

    const storageRatio = storageMaxBytes > 0 ? storageUsedBytes / storageMaxBytes : 1;
    const egressRatio = egressMaxBytes > 0 ? egressUsedBytes / egressMaxBytes : 1;

    let blockedReason: QuotaGuardSnapshot['blockedReason'];
    if (res.status === 507 || data?.errorCode === 'EGRESS_QUOTA_EXCEEDED' || egressUsedBytes >= egressMaxBytes) {
      blockedReason =
        data?.errorCode === 'EGRESS_QUOTA_EXCEEDED' || egressUsedBytes >= egressMaxBytes
          ? 'EGRESS_QUOTA_EXCEEDED'
          : 'STORAGE_QUOTA_EXCEEDED';
    } else if (data?.errorCode === 'STORAGE_QUOTA_EXCEEDED' || storageUsedBytes >= storageMaxBytes) {
      blockedReason = 'STORAGE_QUOTA_EXCEEDED';
    } else if (!res.ok || data?.available === false) {
      blockedReason = 'SERVICE_UNAVAILABLE';
    }

    return {
      available: !blockedReason && res.ok,
      storageUsedBytes,
      storageMaxBytes,
      storageRatio,
      egressUsedBytes,
      egressMaxBytes,
      egressRatio,
      blockedReason,
      checkedAt: new Date().toISOString(),
    };
  }

  async getRelayResumeStatus(transferId: string, idToken?: string | null) {
    const ep = this.resolveEndpoint();
    const token = await this.resolveToken(idToken);
    const res = await this.fetchImpl(
      `${ep}?action=relay-status&transferId=${encodeURIComponent(transferId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new MediaEngineError('RELAY_UPLOAD_FAILED', data?.detail || `HTTP ${res.status}`, true);
    }
    return {
      exists: Boolean(data?.exists),
      receivedIndices: Array.isArray(data?.receivedIndices) ? data.receivedIndices : [],
      nextExpectedIndex: Number(data?.nextExpectedIndex ?? 0),
      expired: Boolean(data?.expired),
    };
  }

  async uploadChunk(params: RelayUploadChunkParams): Promise<{ accepted: boolean; chunkIndex: number }> {
    const ep = this.resolveEndpoint();
    const token = await this.resolveToken(params.idToken);
    const query = new URLSearchParams({
      action: 'relay-chunk',
      transferId: params.transferId,
      toUid: params.toUid,
      chunkIndex: String(params.chunkIndex),
      totalChunks: String(params.totalChunks),
      ivHex: params.ivHex,
      sha256Hex: params.sha256Hex,
      expiresAt: params.expiresAt,
    });
    const res = await this.fetchImpl(`${ep}?${query.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
      },
      body: params.encryptedBytes,
      signal: params.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 507) {
      throw new MediaEngineError(
        data?.errorCode === 'EGRESS_QUOTA_EXCEEDED'
          ? 'RELAY_EGRESS_GUARD_REACHED'
          : 'RELAY_QUOTA_GUARD_REACHED',
        data?.detail || 'Quota guard reached'
      );
    }
    if (!res.ok || !data?.ok) {
      throw new MediaEngineError(
        'RELAY_UPLOAD_FAILED',
        data?.detail || `HTTP ${res.status}`,
        res.status >= 500 || res.status === 408
      );
    }
    return { accepted: true, chunkIndex: params.chunkIndex };
  }

  async downloadManifestOrChunk(params: {
    transferId: string;
    chunkIndex: number;
    idToken?: string | null;
    signal?: AbortSignal;
  }) {
    const ep = this.resolveEndpoint();
    const token = await this.resolveToken(params.idToken);
    const query = new URLSearchParams({
      action: 'relay-chunk',
      transferId: params.transferId,
      chunkIndex: String(params.chunkIndex),
    });
    const res = await this.fetchImpl(`${ep}?${query.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: params.signal,
    });
    if (res.status === 507) {
      throw new MediaEngineError('RELAY_EGRESS_GUARD_REACHED', 'Monthly egress guard reached');
    }
    if (res.status === 410) {
      throw new MediaEngineError('RELAY_TRANSFER_EXPIRED', 'Relay object expired');
    }
    if (!res.ok) {
      throw new MediaEngineError(
        'RELAY_DOWNLOAD_FAILED',
        `HTTP ${res.status}`,
        res.status >= 500 || res.status === 408
      );
    }
    const encryptedBytes = await res.arrayBuffer();
    const ivHex = res.headers.get('x-chunk-iv') || '';
    const sha256Hex = res.headers.get('x-chunk-sha256') || '';
    const totalChunks = Number(res.headers.get('x-total-chunks') || 1);
    return { encryptedBytes, ivHex, sha256Hex, totalChunks };
  }

  async acknowledgeAndBurn(transferId: string, idToken?: string | null): Promise<void> {
    const ep = this.resolveEndpoint();
    const token = await this.resolveToken(idToken);
    await this.fetchImpl(
      `${ep}?action=relay-ack&transferId=${encodeURIComponent(transferId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }
    ).catch(() => {});
  }
}

export interface SendMediaParams {
  transferId: string;
  requestId?: string;
  fromUid: string;
  toUid: string;
  context: 'pre_match' | 'chat';
  asset: ProcessedMediaAsset;
  recipientPublicJwk?: JsonWebKey;
  peerOnlineHint?: boolean;
  forceRelay?: boolean;
  viewOnce?: boolean;
  ttlMs?: number;
  p2pHandshakeTimeoutMs?: number;
  idToken?: string | null;
  signal?: AbortSignal;
  onProgress?: (ev: TransferProgressEvent) => void;
}

export interface SendMediaResult {
  transferId: string;
  route: MediaTransferRoute;
  totalChunks: number;
  bytesTransferred: number;
  resumedFromIndex: number;
}

export interface ReceiveMediaParams {
  transferId: string;
  recipientUid: string;
  signalDoc: MediaSignalingDocument;
  baseIvHex?: string;
  hkdfSaltHex?: string;
  idToken?: string | null;
  signal?: AbortSignal;
  onProgress?: (ev: TransferProgressEvent) => void;
}

/**
 * Roteador Adaptativo Unificado do Talk2TM:
 * 1) Prioridade 1: WebRTC DataChannel P2P directo (custo zero de storage/egress).
 * 2) Fallback: Relay Cifrado temporário no Supabase com guarda preventivo de Storage & Egress e retoma por offset.
 */
export class UniversalMediaRouter {
  private readonly signaling: MediaSignalingAdapter;
  private readonly peerFactory: PeerConnectionFactory;
  private readonly relay: RelayHttpAdapter;
  private readonly vault: LocalMediaVault;
  private readonly activeSendCryptoSessions = new Map<
    string,
    {
      keyPair: CryptoKeyPair;
      senderPubJwk: JsonWebKey;
      baseIvBytes: Uint8Array;
      hkdfSaltBytes: Uint8Array;
      baseIvHex: string;
      hkdfSaltHex: string;
    }
  >();

  constructor(deps: {
    signaling?: MediaSignalingAdapter;
    peerFactory?: PeerConnectionFactory;
    relay?: RelayHttpAdapter;
    vault?: LocalMediaVault;
  } = {}) {
    this.signaling = deps.signaling ?? new FirestoreMediaSignalingAdapter();
    this.peerFactory = deps.peerFactory ?? new BrowserPeerConnectionFactory();
    this.relay = deps.relay ?? new SupabaseRelayHttpAdapter();
    this.vault = deps.vault ?? new LocalMediaVault();
  }

  getVault(): LocalMediaVault {
    return this.vault;
  }

  /**
   * Executa envio completo no remetente:
   * - Gera chave efémera ECDH + baseIV + HKDF salt (reaproveitados em retomas da mesma sessão)
   * - Tenta P2P WebRTC primeiro quando o destinatário está online
   * - Em offline/bloqueio NAT ou forceRelay, faz fallback automático para Relay Cifrado após checar quotas
   */
  async sendMedia(params: SendMediaParams): Promise<{
    result: SendMediaResult;
    baseIvHex: string;
    hkdfSaltHex: string;
  }> {
    if (params.signal?.aborted) {
      throw new MediaEngineError('TRANSFER_ABORTED', 'Aborted before start');
    }

    const chunkSize = params.asset.recommendedChunkSize || DEFAULT_ENGINE_CHUNK_SIZE;
    const { rootSha256Hex, totalChunks } = await computeBlobRootSha256InChunks(
      params.asset.blob,
      chunkSize
    );

    const existingCrypto = this.activeSendCryptoSessions.get(params.transferId);
    const reusedCryptoSession = Boolean(existingCrypto);
    const cryptoSession =
      existingCrypto ??
      await (async () => {
        const keyPair = await generateEphemeralEcdhKeyPair();
        const senderPubJwk = await exportEcdhPublicKeyJwk(keyPair.publicKey);
        const baseIvBytes = getRandomBytes(12);
        const hkdfSaltBytes = getRandomBytes(16);
        return {
          keyPair,
          senderPubJwk,
          baseIvBytes,
          hkdfSaltBytes,
          baseIvHex: bytesToHex(baseIvBytes),
          hkdfSaltHex: bytesToHex(hkdfSaltBytes),
        };
      })();
    this.activeSendCryptoSessions.set(params.transferId, cryptoSession);

    const { keyPair, senderPubJwk, baseIvBytes, baseIvHex, hkdfSaltHex } = cryptoSession;

    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + (params.ttlMs ?? DEFAULT_RELAY_TTL_MS)).toISOString();

    const manifestBase: Omit<MediaTransferManifest, 'senderPubJwk' | 'recipientPubJwk'> = {
      transferId: params.transferId,
      requestId: params.requestId,
      fromUid: params.fromUid,
      toUid: params.toUid,
      context: params.context,
      kind: params.asset.kind,
      mimeType: params.asset.mimeType,
      captureSource: params.asset.captureSource,
      totalBytes: params.asset.byteSize,
      chunkSize,
      totalChunks,
      baseIvHex,
      hkdfSaltHex,
      rootSha256Hex,
      durationMs: params.asset.durationMs,
      width: params.asset.width,
      height: params.asset.height,
      previewBlurDataUrl: params.asset.previewBlurDataUrl,
      viewOnce: Boolean(params.viewOnce),
      createdAt: nowIso,
      expiresAt,
    };

    const existingSignal = await this.signaling.getSignal(params.transferId);
    const resolvedMetadata: Pick<
      MediaSignalingDocument,
      | 'kind'
      | 'mimeType'
      | 'captureSource'
      | 'totalBytes'
      | 'chunkSize'
      | 'totalChunks'
      | 'rootSha256Hex'
      | 'viewOnce'
      | 'expiresAt'
    > & { previewBlurDataUrl?: string } = {
      kind: params.asset.kind,
      mimeType: params.asset.mimeType,
      captureSource: params.asset.captureSource,
      totalBytes: params.asset.byteSize,
      chunkSize,
      totalChunks,
      rootSha256Hex,
      viewOnce: Boolean(params.viewOnce),
      expiresAt,
      ...(params.asset.previewBlurDataUrl
        ? { previewBlurDataUrl: params.asset.previewBlurDataUrl }
        : {}),
    };

    const activeSignal: MediaSignalingDocument = existingSignal
      ? {
          ...existingSignal,
          ...resolvedMetadata,
        }
      : {
          transferId: params.transferId,
          ...(params.requestId ? { requestId: params.requestId } : {}),
          fromUid: params.fromUid,
          toUid: params.toUid,
          context: params.context,
          ...resolvedMetadata,
          status: 'accepted',
          deliveryMode: 'webrtc_p2p',
          senderPubJwk: JSON.stringify(senderPubJwk),
          createdAt: nowIso,
          updatedAt: nowIso,
        };

    if (activeSignal.status === 'rejected') {
      throw new MediaEngineError('SIGNALING_REJECTED', 'Recipient rejected media request');
    }

    // Prioridade 1: WebRTC P2P directo quando destinatário online e não forçado relay
    const tryP2P = params.forceRelay !== true && params.peerOnlineHint !== false;
    if (tryP2P) {
      let offerSide: Awaited<ReturnType<PeerConnectionFactory['createOfferSide']>> | null = null;
      let stopWatch: (() => void) | null = null;
      try {
        offerSide = await this.peerFactory.createOfferSide(DEFAULT_STUN_SERVERS);
        const offerSdp = await offerSide.gatherOfferSdp(DEFAULT_ICE_GATHER_TIMEOUT_MS);

        await this.signaling.createOrUpdateSignal({
          ...activeSignal,
          ...resolvedMetadata,
          status: 'signaling',
          deliveryMode: 'webrtc_p2p',
          senderPubJwk: JSON.stringify(senderPubJwk),
          offerSdp,
          updatedAt: new Date().toISOString(),
        });

        params.onProgress?.({
          transferId: params.transferId,
          route: 'webrtc_p2p',
          phase: 'signaling',
          completedChunks: 0,
          totalChunks,
          bytesTransferred: 0,
          totalBytes: params.asset.byteSize,
          percent: 5,
        });

        const { recipientPubJwk, answerSdp } = await new Promise<{
          recipientPubJwk: JsonWebKey;
          answerSdp: string;
        }>((resolve, reject) => {
          const timeoutMs = params.p2pHandshakeTimeoutMs ?? DEFAULT_P2P_HANDSHAKE_TIMEOUT_MS;
          const timer = setTimeout(() => {
            reject(new MediaEngineError('PEER_OFFLINE', 'Recipient did not answer P2P offer in time', true));
          }, timeoutMs);

          const checkDoc = (docSnap: MediaSignalingDocument | null) => {
            if (!docSnap) return;
            if (docSnap.status === 'rejected') {
              clearTimeout(timer);
              reject(new MediaEngineError('SIGNALING_REJECTED', 'Rejected during signaling'));
              return;
            }
            if (docSnap.answerSdp && docSnap.recipientPubJwk) {
              clearTimeout(timer);
              resolve({
                answerSdp: docSnap.answerSdp,
                recipientPubJwk: JSON.parse(docSnap.recipientPubJwk),
              });
            }
          };

          stopWatch = this.signaling.watchSignal(params.transferId, checkDoc);
        });

        stopWatch?.();
        stopWatch = null;

        await offerSide.acceptAnswerSdp(answerSdp);
        const channel = offerSide.channel;

        const aesKey = await deriveTransferAesKey({
          ownPrivateKey: keyPair.privateKey,
          peerPublicJwk: recipientPubJwk,
          transferId: params.transferId,
          saltHex: hkdfSaltHex,
        });

        const p2pResult = await this.transmitOverDataChannel({
          channel,
          manifestBase,
          blob: params.asset.blob,
          aesKey,
          baseIvBytes,
          chunkSize,
          totalChunks,
          signal: params.signal,
          onProgress: params.onProgress,
        });

        // Limpa documento efémero de sinalização e chave efémera após entrega confirmada
        await this.signaling.deleteSignal(params.transferId);
        this.activeSendCryptoSessions.delete(params.transferId);

        return { result: p2pResult, baseIvHex, hkdfSaltHex };
      } catch (err) {
        stopWatch?.();
        offerSide?.close();
        if (err instanceof MediaEngineError && err.code === 'SIGNALING_REJECTED') {
          this.activeSendCryptoSessions.delete(params.transferId);
          throw err;
        }
        // Fallback automático para Relay Cifrado se P2P falhou por NAT/timeout/offline
      }
    }

    // Fallback: Relay Cifrado temporário no Supabase
    if (!params.asset.relayEligible) {
      throw new MediaEngineError(
        'MEDIA_TOO_LARGE_FOR_ROUTE',
        'Long media requires P2P direct connection and cannot use free Relay tier'
      );
    }

    params.onProgress?.({
      transferId: params.transferId,
      route: 'encrypted_relay',
      phase: 'fallback_relay',
      completedChunks: 0,
      totalChunks,
      bytesTransferred: 0,
      totalBytes: params.asset.byteSize,
      percent: 5,
    });

    const quota = await this.relay.probeQuota(params.idToken);
    if (!quota.available) {
      throw new MediaEngineError(
        quota.blockedReason === 'EGRESS_QUOTA_EXCEEDED'
          ? 'RELAY_EGRESS_GUARD_REACHED'
          : 'RELAY_QUOTA_GUARD_REACHED',
        `Relay blocked by zero-cost guard (${quota.blockedReason || 'unavailable'})`
      );
    }

    // No fallback offline, a chave de sessão deriva entre chave efémera do remetente e chave pública registada do destinatário (ou pré-acordada)
    const recipientPubJwk: JsonWebKey | null =
      params.recipientPublicJwk ??
      (activeSignal.recipientPubJwk ? (JSON.parse(activeSignal.recipientPubJwk) as JsonWebKey) : null);
    if (!recipientPubJwk) {
      throw new MediaEngineError(
        'PEER_OFFLINE',
        'Recipient public ephemeral key is required to encrypt Relay payload end-to-end',
        true
      );
    }
    const serializedRecipientPub = JSON.stringify(recipientPubJwk);

    const aesKey = await deriveTransferAesKey({
      ownPrivateKey: keyPair.privateKey,
      peerPublicJwk: recipientPubJwk,
      transferId: params.transferId,
      saltHex: hkdfSaltHex,
    });

    const resumeInfo = reusedCryptoSession
      ? await this.relay
          .getRelayResumeStatus(params.transferId, params.idToken)
          .catch(() => ({ exists: false, receivedIndices: [], nextExpectedIndex: 0, expired: false }))
      : { exists: false, receivedIndices: [], nextExpectedIndex: 0, expired: false };

    const alreadyUploaded = new Set<number>(reusedCryptoSession ? resumeInfo.receivedIndices : []);
    const resumedFromIndex = reusedCryptoSession ? resumeInfo.nextExpectedIndex : 0;
    let completedChunks = alreadyUploaded.size;
    let bytesTransferred = 0;

    for await (const packet of streamEncryptBlobChunks({
      blob: params.asset.blob,
      transferId: params.transferId,
      aesKey,
      baseIvBytes,
      chunkSize,
    })) {
      if (params.signal?.aborted) {
        throw new MediaEngineError('TRANSFER_ABORTED', 'Relay upload aborted');
      }
      if (alreadyUploaded.has(packet.index)) {
        bytesTransferred += packet.plainByteLength;
        continue;
      }

      await this.relay.uploadChunk({
        transferId: params.transferId,
        toUid: params.toUid,
        chunkIndex: packet.index,
        totalChunks: packet.totalChunks,
        ivHex: packet.ivHex,
        sha256Hex: packet.sha256Hex,
        encryptedBytes: packet.ciphertext,
        expiresAt,
        idToken: params.idToken,
        signal: params.signal,
      });

      completedChunks++;
      bytesTransferred += packet.plainByteLength;
      params.onProgress?.({
        transferId: params.transferId,
        route: 'encrypted_relay',
        phase: 'sending',
        completedChunks,
        totalChunks,
        bytesTransferred,
        totalBytes: params.asset.byteSize,
        percent: Math.min(99, Math.round((completedChunks / totalChunks) * 100)),
        resumedFromIndex,
      });
    }

    await this.signaling.createOrUpdateSignal({
      ...activeSignal,
      ...resolvedMetadata,
      status: 'relay_ready',
      deliveryMode: 'encrypted_relay',
      senderPubJwk: JSON.stringify(senderPubJwk),
      recipientPubJwk: activeSignal.recipientPubJwk ?? serializedRecipientPub,
      baseIvHex,
      hkdfSaltHex,
      updatedAt: new Date().toISOString(),
    });

    this.activeSendCryptoSessions.delete(params.transferId);

    params.onProgress?.({
      transferId: params.transferId,
      route: 'encrypted_relay',
      phase: 'completed',
      completedChunks: totalChunks,
      totalChunks,
      bytesTransferred: params.asset.byteSize,
      totalBytes: params.asset.byteSize,
      percent: 100,
      resumedFromIndex,
    });

    return {
      result: {
        transferId: params.transferId,
        route: 'encrypted_relay',
        totalChunks,
        bytesTransferred,
        resumedFromIndex,
      },
      baseIvHex,
      hkdfSaltHex,
    };
  }

  private async transmitOverDataChannel(params: {
    channel: DataChannelLike;
    manifestBase: Omit<MediaTransferManifest, 'senderPubJwk' | 'recipientPubJwk'>;
    blob: Blob;
    aesKey: CryptoKey;
    baseIvBytes: Uint8Array;
    chunkSize: number;
    totalChunks: number;
    signal?: AbortSignal;
    onProgress?: (ev: TransferProgressEvent) => void;
  }): Promise<SendMediaResult> {
    const { channel } = params;
    if (channel.readyState === 'connecting') {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new MediaEngineError('P2P_CHANNEL_FAILED', 'Channel open timeout', true)),
          4000
        );
        channel.onopen = () => {
          clearTimeout(timer);
          resolve();
        };
        channel.onerror = () => {
          clearTimeout(timer);
          reject(new MediaEngineError('P2P_CHANNEL_FAILED', 'Channel open error', true));
        };
      });
    }

    let resumeFromIndex = 0;
    const ackWaiters = new Map<number, () => void>();
    let remoteError: MediaEngineError | null = null;

    let resolveResumePrompt!: (idx: number) => void;
    const resumePromptPromise = new Promise<number>((res) => {
      resolveResumePrompt = res;
    });

    channel.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      try {
        const msg = JSON.parse(ev.data) as WireControlMessage;
        if (msg.type === 'resume_from') {
          resumeFromIndex = Math.max(0, Number(msg.nextIndex) || 0);
          resolveResumePrompt(resumeFromIndex);
        } else if (msg.type === 'ack') {
          const waiter = ackWaiters.get(msg.index);
          if (waiter) {
            ackWaiters.delete(msg.index);
            waiter();
          }
        } else if (msg.type === 'abort') {
          remoteError = new MediaEngineError('TRANSFER_ABORTED', msg.reason || 'Remote aborted');
        }
      } catch {
        // ignora frames desconhecidos
      }
    };

    channel.send(
      JSON.stringify({
        type: 'manifest',
        manifest: params.manifestBase,
      } satisfies WireControlMessage)
    );

    // Espera curta pelo pedido de offset de retoma (ou começa do 0)
    const startIdx = await Promise.race([
      resumePromptPromise,
      new Promise<number>((res) => setTimeout(() => res(0), 250)),
    ]);

    let completedChunks = startIdx;
    let bytesTransferred = Math.min(params.blob.size, startIdx * params.chunkSize);

    for await (const packet of streamEncryptBlobChunks({
      blob: params.blob,
      transferId: params.manifestBase.transferId,
      aesKey: params.aesKey,
      baseIvBytes: params.baseIvBytes,
      chunkSize: params.chunkSize,
      startIndex: startIdx,
    })) {
      if (params.signal?.aborted) {
        channel.send(JSON.stringify({ type: 'abort', reason: 'cancelled' }));
        throw new MediaEngineError('TRANSFER_ABORTED', 'Aborted by sender');
      }
      if (remoteError) throw remoteError;

      await waitForDataChannelDrain(channel);

      const ackPromise = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          ackWaiters.delete(packet.index);
          reject(
            new MediaEngineError(
              'P2P_CHANNEL_FAILED',
              `ACK timeout on chunk ${packet.index}`,
              true
            )
          );
        }, 6000);
        ackWaiters.set(packet.index, () => {
          clearTimeout(timer);
          resolve();
        });
      });

      channel.send(encodeEncryptedChunkFrame(packet));
      await ackPromise;

      completedChunks++;
      bytesTransferred = Math.min(params.blob.size, bytesTransferred + packet.plainByteLength);
      params.onProgress?.({
        transferId: params.manifestBase.transferId,
        route: 'webrtc_p2p',
        phase: 'sending',
        completedChunks,
        totalChunks: params.totalChunks,
        bytesTransferred,
        totalBytes: params.blob.size,
        percent: Math.min(99, Math.round((completedChunks / params.totalChunks) * 100)),
        resumedFromIndex: startIdx,
      });
    }

    channel.send(JSON.stringify({ type: 'done' } satisfies WireControlMessage));
    params.onProgress?.({
      transferId: params.manifestBase.transferId,
      route: 'webrtc_p2p',
      phase: 'completed',
      completedChunks: params.totalChunks,
      totalChunks: params.totalChunks,
      bytesTransferred: params.blob.size,
      totalBytes: params.blob.size,
      percent: 100,
      resumedFromIndex: startIdx,
    });

    return {
      transferId: params.manifestBase.transferId,
      route: 'webrtc_p2p',
      totalChunks: params.totalChunks,
      bytesTransferred,
      resumedFromIndex: startIdx,
    };
  }

  /**
   * Recebe, valida SHA-256, decifra cada chunk em AES-GCM, grava no cofre IndexedDB
   * e confirma Burn-after-ACK quando veio via Relay.
   */
  async receiveFromRelayAndStore(params: ReceiveMediaParams & {
    recipientPrivateKey: CryptoKey;
  }): Promise<{ transferId: string; totalBytes: number; chunkCount: number }> {
    const { signalDoc } = params;
    const resolvedBaseIvHex = params.baseIvHex || signalDoc.baseIvHex;
    const resolvedSaltHex = params.hkdfSaltHex || signalDoc.hkdfSaltHex;
    if (!resolvedBaseIvHex || !resolvedSaltHex) {
      throw new MediaEngineError('CRYPTO_DECRYPT_FAILED', 'Missing Relay IV or HKDF salt metadata');
    }
    const senderPubJwk = JSON.parse(signalDoc.senderPubJwk) as JsonWebKey;
    const aesKey = await deriveTransferAesKey({
      ownPrivateKey: params.recipientPrivateKey,
      peerPublicJwk: senderPubJwk,
      transferId: params.transferId,
      saltHex: resolvedSaltHex,
    });
    const expectedBaseIv = hexToBytes(resolvedBaseIvHex);

    const existingChunks = await this.vault.getChunksForTransfer(params.transferId);
    const haveIndices = new Set(existingChunks.map((c) => c.index));
    const plainBuffers = new Map<number, ArrayBuffer>();
    for (const c of existingChunks) {
      plainBuffers.set(c.index, c.bytes);
    }

    let completed = haveIndices.size;
    for (let i = 0; i < signalDoc.totalChunks; i++) {
      if (params.signal?.aborted) {
        throw new MediaEngineError('TRANSFER_ABORTED', 'Relay download aborted');
      }
      if (haveIndices.has(i)) continue;

      const downloaded = await this.relay.downloadManifestOrChunk({
        transferId: params.transferId,
        chunkIndex: i,
        idToken: params.idToken,
        signal: params.signal,
      });

      const packet: EncryptedChunkPacket = {
        transferId: params.transferId,
        index: i,
        totalChunks: downloaded.totalChunks || signalDoc.totalChunks,
        ivHex: downloaded.ivHex,
        plainByteLength: 0,
        sha256Hex: downloaded.sha256Hex,
        ciphertext: downloaded.encryptedBytes,
      };

      const plainBytes = await decryptMediaChunk({
        packet,
        aesKey,
        expectedBaseIvBytes: expectedBaseIv,
      });
      const plainSha = await computeSha256Hex(plainBytes);
      plainBuffers.set(i, plainBytes);
      await this.vault.putChunk({
        key: `${params.transferId}:${i}`,
        transferId: params.transferId,
        index: i,
        mimeType: signalDoc.mimeType,
        bytes: plainBytes,
        byteLength: plainBytes.byteLength,
        sha256Hex: plainSha,
      });
      completed++;

      params.onProgress?.({
        transferId: params.transferId,
        route: 'encrypted_relay',
        phase: 'receiving',
        completedChunks: completed,
        totalChunks: signalDoc.totalChunks,
        bytesTransferred: Math.min(signalDoc.totalBytes, completed * signalDoc.chunkSize),
        totalBytes: signalDoc.totalBytes,
        percent: Math.min(99, Math.round((completed / signalDoc.totalChunks) * 100)),
      });
    }

    const orderedParts: ArrayBuffer[] = [];
    for (let i = 0; i < signalDoc.totalChunks; i++) {
      const part = plainBuffers.get(i);
      if (!part) throw new MediaEngineError('RELAY_DOWNLOAD_FAILED', `Missing chunk ${i}`);
      orderedParts.push(part);
    }

    const reassembledBlob = new Blob(orderedParts, { type: signalDoc.mimeType });
    const { rootSha256Hex } = await computeBlobRootSha256InChunks(
      reassembledBlob,
      signalDoc.chunkSize
    );
    if (rootSha256Hex !== signalDoc.rootSha256Hex) {
      throw new MediaEngineError('CRYPTO_INTEGRITY_FAILED', 'Reassembled root SHA-256 mismatch');
    }

    await this.vault.storePlainMediaBlob({
      manifest: {
        transferId: params.transferId,
        requestId: signalDoc.requestId,
        ownerUid: params.recipientUid,
        peerUid: signalDoc.fromUid,
        context: signalDoc.context,
        kind: signalDoc.kind,
        mimeType: signalDoc.mimeType,
        captureSource: signalDoc.captureSource,
        totalBytes: reassembledBlob.size,
        previewBlurDataUrl: signalDoc.previewBlurDataUrl,
        viewOnce: Boolean(signalDoc.viewOnce),
        createdAt: signalDoc.createdAt,
        expiresAt: signalDoc.expiresAt,
      },
      blob: reassembledBlob,
      chunkSize: signalDoc.chunkSize,
    });

    // Burn-after-ACK no Supabase e limpeza do documento de sinalização
    await this.relay.acknowledgeAndBurn(params.transferId, params.idToken);
    await this.signaling.deleteSignal(params.transferId);

    params.onProgress?.({
      transferId: params.transferId,
      route: 'encrypted_relay',
      phase: 'completed',
      completedChunks: signalDoc.totalChunks,
      totalChunks: signalDoc.totalChunks,
      bytesTransferred: reassembledBlob.size,
      totalBytes: reassembledBlob.size,
      percent: 100,
    });

    return {
      transferId: params.transferId,
      totalBytes: reassembledBlob.size,
      chunkCount: signalDoc.totalChunks,
    };
  }

  /**
   * Recebe chunks via WebRTC DataChannel P2P com suporte a ACK por fragmento e retoma por offset.
   */
  async attachP2PReceiver(params: {
    transferId: string;
    recipientUid: string;
    channel: DataChannelLike;
    recipientPrivateKey: CryptoKey;
    senderPubJwk: JsonWebKey;
    baseIvBytes?: Uint8Array;
    hkdfSaltHex?: string;
    expectedRootSha256Hex?: string;
    onProgress?: (ev: TransferProgressEvent) => void;
  }): Promise<{ transferId: string; totalBytes: number; chunkCount: number }> {
    const earlyEvents: Array<{ data: any }> = [];
    let closedEarly = false;
    params.channel.onmessage = (ev) => {
      earlyEvents.push(ev);
    };
    params.channel.onclose = () => {
      closedEarly = true;
    };

    let resolvedAesKey: CryptoKey | null = params.hkdfSaltHex
      ? await deriveTransferAesKey({
          ownPrivateKey: params.recipientPrivateKey,
          peerPublicJwk: params.senderPubJwk,
          transferId: params.transferId,
          saltHex: params.hkdfSaltHex,
        })
      : null;
    let resolvedBaseIvBytes: Uint8Array | null = params.baseIvBytes ?? null;

    // Verifica quantos chunks contíguos já existem no cofre para retoma imediata se houve queda anterior
    const existing = await this.vault.getChunksForTransfer(params.transferId);
    const plainMap = new Map<number, ArrayBuffer>();
    for (const c of existing) {
      plainMap.set(c.index, c.bytes);
    }
    let nextExpected = 0;
    while (plainMap.has(nextExpected)) {
      nextExpected++;
    }

    let manifestData: Omit<MediaTransferManifest, 'senderPubJwk' | 'recipientPubJwk'> | null = null;

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new MediaEngineError('P2P_CHANNEL_FAILED', 'P2P receive timeout', true));
      }, 25_000);

      const handleEvent = async (ev: { data: any }) => {
        try {
          if (typeof ev.data === 'string') {
            const ctrl = JSON.parse(ev.data) as WireControlMessage;
            if (ctrl.type === 'manifest') {
              manifestData = ctrl.manifest;
              if (!resolvedBaseIvBytes && manifestData.baseIvHex) {
                resolvedBaseIvBytes = hexToBytes(manifestData.baseIvHex);
              }
              if (!resolvedAesKey) {
                const saltHex = params.hkdfSaltHex || manifestData.hkdfSaltHex;
                if (!saltHex) {
                  throw new MediaEngineError('CRYPTO_DECRYPT_FAILED', 'Missing HKDF salt in P2P manifest');
                }
                resolvedAesKey = await deriveTransferAesKey({
                  ownPrivateKey: params.recipientPrivateKey,
                  peerPublicJwk: params.senderPubJwk,
                  transferId: params.transferId,
                  saltHex,
                });
              }
              params.channel.send(
                JSON.stringify({
                  type: 'resume_from',
                  nextIndex: nextExpected,
                } satisfies WireControlMessage)
              );
            } else if (ctrl.type === 'done') {
              clearTimeout(timeout);
              resolve();
            } else if (ctrl.type === 'abort') {
              clearTimeout(timeout);
              reject(new MediaEngineError('TRANSFER_ABORTED', ctrl.reason || 'Remote abort'));
            }
            return;
          }

          if (ev.data instanceof ArrayBuffer) {
            if (!resolvedAesKey || !resolvedBaseIvBytes) {
              throw new MediaEngineError('CRYPTO_DECRYPT_FAILED', 'Chunk received before P2P manifest');
            }
            const packet = decodeEncryptedChunkFrame(params.transferId, ev.data);
            const plainBuf = await decryptMediaChunk({
              packet,
              aesKey: resolvedAesKey,
              expectedBaseIvBytes: resolvedBaseIvBytes,
            });
            const plainSha = await computeSha256Hex(plainBuf);
            plainMap.set(packet.index, plainBuf);
            // Persiste checkpoint incremental no vault com SHA-256 do plaintext para retoma segura
            await this.vault.putChunk({
              key: `${params.transferId}:${packet.index}`,
              transferId: params.transferId,
              index: packet.index,
              mimeType: manifestData?.mimeType || 'application/octet-stream',
              bytes: plainBuf,
              byteLength: plainBuf.byteLength,
              sha256Hex: plainSha,
            });
            params.channel.send(
              JSON.stringify({
                type: 'ack',
                index: packet.index,
              } satisfies WireControlMessage)
            );
            params.onProgress?.({
              transferId: params.transferId,
              route: 'webrtc_p2p',
              phase: 'receiving',
              completedChunks: plainMap.size,
              totalChunks: packet.totalChunks,
              bytesTransferred: Array.from(plainMap.values()).reduce((s, b) => s + b.byteLength, 0),
              totalBytes: manifestData?.totalBytes ?? 0,
              percent: Math.min(99, Math.round((plainMap.size / packet.totalChunks) * 100)),
              resumedFromIndex: nextExpected,
            });
          }
        } catch (err) {
          clearTimeout(timeout);
          reject(err);
        }
      };

      params.channel.onclose = () => {
        if (!manifestData || plainMap.size < manifestData.totalChunks) {
          clearTimeout(timeout);
          reject(new MediaEngineError('P2P_CHANNEL_FAILED', 'Channel closed mid-transfer', true));
        }
      };

      params.channel.onmessage = (ev) => {
        void handleEvent(ev);
      };

      if (earlyEvents.length > 0) {
        for (const ev of earlyEvents) {
          void handleEvent(ev);
        }
      } else if (closedEarly) {
        clearTimeout(timeout);
        reject(new MediaEngineError('P2P_CHANNEL_FAILED', 'Channel closed before handshake', true));
      }
    });

    if (!manifestData) {
      throw new MediaEngineError('P2P_CHANNEL_FAILED', 'Manifest not received', true);
    }

    const parts: ArrayBuffer[] = [];
    for (let i = 0; i < manifestData.totalChunks; i++) {
      const buf = plainMap.get(i);
      if (!buf) {
        throw new MediaEngineError('P2P_CHANNEL_FAILED', `Missing P2P chunk ${i}`, true);
      }
      parts.push(buf);
    }

    const blob = new Blob(parts, { type: manifestData.mimeType });
    const { rootSha256Hex } = await computeBlobRootSha256InChunks(blob, manifestData.chunkSize);
    const expectedRoot = params.expectedRootSha256Hex || manifestData.rootSha256Hex;
    if (!expectedRoot || rootSha256Hex !== expectedRoot) {
      throw new MediaEngineError('CRYPTO_INTEGRITY_FAILED', 'P2P root SHA-256 mismatch');
    }

    await this.vault.storePlainMediaBlob({
      manifest: {
        transferId: params.transferId,
        requestId: manifestData.requestId,
        ownerUid: params.recipientUid,
        peerUid: manifestData.fromUid,
        context: manifestData.context,
        kind: manifestData.kind,
        mimeType: manifestData.mimeType,
        captureSource: manifestData.captureSource,
        totalBytes: blob.size,
        durationMs: manifestData.durationMs,
        width: manifestData.width,
        height: manifestData.height,
        previewBlurDataUrl: manifestData.previewBlurDataUrl,
        viewOnce: Boolean(manifestData.viewOnce),
        createdAt: manifestData.createdAt,
        expiresAt: manifestData.expiresAt,
      },
      blob,
      chunkSize: manifestData.chunkSize,
    });

    params.onProgress?.({
      transferId: params.transferId,
      route: 'webrtc_p2p',
      phase: 'completed',
      completedChunks: manifestData.totalChunks,
      totalChunks: manifestData.totalChunks,
      bytesTransferred: blob.size,
      totalBytes: blob.size,
      percent: 100,
    });

    return {
      transferId: params.transferId,
      totalBytes: blob.size,
      chunkCount: manifestData.totalChunks,
    };
  }
}
