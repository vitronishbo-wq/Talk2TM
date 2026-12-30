/**
 * Talk2TM — Universal Media Exchange Engine (Tipos & Contratos Estritos)
 * Fase 1: Motor isolado zero-cost-first (WebRTC P2P + Encrypted Relay + IndexedDB Vault)
 */

export type MediaEngineKind = 'photo' | 'video' | 'audio';

export type MediaCaptureSource = 'live_camera' | 'microphone' | 'gallery';

export type MediaNetworkTier = 'economy' | 'balanced' | 'p2p_hd';

export type MediaTransferRoute = 'webrtc_p2p' | 'encrypted_relay';

export type MediaTransferStatus =
  | 'requested'
  | 'accepted'
  | 'rejected'
  | 'signaling'
  | 'transferring'
  | 'relay_ready'
  | 'completed'
  | 'expired'
  | 'failed';

export type MediaEngineErrorCode =
  | 'AUTH_REQUIRED'
  | 'UNSUPPORTED_CAPABILITY'
  | 'INVALID_MEDIA_INPUT'
  | 'MEDIA_TOO_LARGE_FOR_ROUTE'
  | 'CAPTURE_PERMISSION_DENIED'
  | 'CAPTURE_NOT_ACTIVE'
  | 'CRYPTO_INTEGRITY_FAILED'
  | 'CRYPTO_DECRYPT_FAILED'
  | 'SIGNALING_REJECTED'
  | 'SIGNALING_TIMEOUT'
  | 'PEER_OFFLINE'
  | 'P2P_CHANNEL_FAILED'
  | 'RELAY_UNCONFIGURED'
  | 'RELAY_QUOTA_GUARD_REACHED'
  | 'RELAY_EGRESS_GUARD_REACHED'
  | 'RELAY_TRANSFER_EXPIRED'
  | 'RELAY_UPLOAD_FAILED'
  | 'RELAY_DOWNLOAD_FAILED'
  | 'NETWORK_OFFLINE'
  | 'TRANSFER_ABORTED'
  | 'VAULT_NOT_FOUND'
  | 'VAULT_ITEM_EXPIRED'
  | 'VAULT_VIEW_ONCE_CONSUMED';

export class MediaEngineError extends Error {
  public readonly code: MediaEngineErrorCode;
  public readonly recoverable: boolean;

  constructor(code: MediaEngineErrorCode, detail?: string, recoverable = false) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'MediaEngineError';
    this.code = code;
    this.recoverable = recoverable;
  }
}

export interface MediaEngineCapabilities {
  supportsWebRTC: boolean;
  supportsDataChannel: boolean;
  supportsWebCrypto: boolean;
  supportsECDH: boolean;
  supportsIndexedDB: boolean;
  supportsMediaRecorder: boolean;
  supportsWebCodecs: boolean;
  supportsServiceWorker: boolean;
  recommendedVideoMime: string | null;
  recommendedAudioMime: string | null;
}

export interface AdaptiveNetworkProfile {
  tier: MediaNetworkTier;
  effectiveType: string;
  saveData: boolean;
  maxPhotoDimension: number;
  maxPhotoBytes: number;
  targetVideoBitsPerSecond: number;
  targetAudioBitsPerSecond: number;
  preferredChunkSize: number;
}

export interface MediaRouteLimits {
  photoMaxBytes: number;
  audioMaxBytes: number;
  videoMaxBytes: number;
  maxVideoDurationSec: number;
  maxAudioDurationSec: number;
}

export interface CaptureSessionOptions {
  kind: 'video' | 'audio' | 'photo_frame';
  maxDurationSec?: number;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
  facingMode?: 'user' | 'environment';
  chunkTimesliceMs?: number;
  maxBytes?: number;
  onTick?: (elapsedMs: number, collectedBytes: number) => void;
  onAutoStopped?: (result: CapturedMediaOutput) => void;
}

export interface CapturedMediaOutput {
  blob: Blob;
  mimeType: string;
  byteSize: number;
  kind: MediaEngineKind;
  captureSource: MediaCaptureSource;
  durationMs: number;
  width?: number;
  height?: number;
  previewBlurDataUrl?: string;
}

export interface ProcessedMediaAsset {
  blob: Blob;
  kind: MediaEngineKind;
  mimeType: string;
  byteSize: number;
  captureSource: MediaCaptureSource;
  width?: number;
  height?: number;
  durationMs?: number;
  previewBlurDataUrl?: string;
  recommendedChunkSize: number;
  relayEligible: boolean;
  p2pEligible: boolean;
}

export interface EphemeralPublicKeyBundle {
  alg: 'ECDH-P256';
  jwk: JsonWebKey;
}

export interface EncryptedChunkPacket {
  transferId: string;
  index: number;
  totalChunks: number;
  ivHex: string;
  plainByteLength: number;
  sha256Hex: string;
  ciphertext: ArrayBuffer;
}

export interface MediaTransferManifest {
  transferId: string;
  requestId?: string;
  fromUid: string;
  toUid: string;
  context: 'pre_match' | 'chat';
  kind: MediaEngineKind;
  mimeType: string;
  captureSource: MediaCaptureSource;
  totalBytes: number;
  chunkSize: number;
  totalChunks: number;
  baseIvHex: string;
  hkdfSaltHex: string;
  senderPubJwk: JsonWebKey;
  recipientPubJwk?: JsonWebKey;
  rootSha256Hex: string;
  durationMs?: number;
  width?: number;
  height?: number;
  previewBlurDataUrl?: string;
  viewOnce?: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface ChunkAckCheckpoint {
  transferId: string;
  confirmedChunks: number[];
  highestContiguousIndex: number;
  updatedAt: string;
}

export interface QuotaGuardSnapshot {
  available: boolean;
  storageUsedBytes: number;
  storageMaxBytes: number;
  storageRatio: number;
  egressUsedBytes: number;
  egressMaxBytes: number;
  egressRatio: number;
  blockedReason?: 'STORAGE_QUOTA_EXCEEDED' | 'EGRESS_QUOTA_EXCEEDED' | 'SERVICE_UNAVAILABLE';
  checkedAt: string;
}

export interface TransferProgressEvent {
  transferId: string;
  route: MediaTransferRoute;
  phase:
    | 'preparing'
    | 'encrypting'
    | 'signaling'
    | 'sending'
    | 'receiving'
    | 'verifying'
    | 'completed'
    | 'fallback_relay'
    | 'failed';
  completedChunks: number;
  totalChunks: number;
  bytesTransferred: number;
  totalBytes: number;
  percent: number;
  resumedFromIndex?: number;
}

export interface VaultPolicyConfig {
  maxTotalBytes: number;
  maxItems: number;
  defaultTtlMs: number;
}

export interface VaultManifestRecord {
  transferId: string;
  requestId?: string;
  ownerUid: string;
  peerUid: string;
  direction?: 'sent' | 'received';
  context: 'pre_match' | 'chat';
  kind: MediaEngineKind;
  mimeType: string;
  captureSource: MediaCaptureSource;
  totalBytes: number;
  encryptedBytes: number;
  chunkCount: number;
  durationMs?: number;
  width?: number;
  height?: number;
  previewBlurDataUrl?: string;
  viewOnce: boolean;
  consumedAt?: string | null;
  createdAt: string;
  lastAccessedAt: string;
  expiresAt: string;
}

export interface VaultChunkRecord {
  key: string; // `${transferId}:${index}`
  transferId: string;
  index: number;
  mimeType: string;
  bytes: ArrayBuffer;
  byteLength: number;
  sha256Hex: string;
}

export interface MediaSignalingDocument {
  transferId: string;
  requestId?: string;
  fromUid: string;
  toUid: string;
  context: 'pre_match' | 'chat';
  kind: MediaEngineKind;
  mimeType: string;
  captureSource: MediaCaptureSource;
  totalBytes: number;
  chunkSize: number;
  totalChunks: number;
  rootSha256Hex: string;
  status: MediaTransferStatus;
  deliveryMode: MediaTransferRoute;
  senderPubJwk: string; // serialized compact JSON <= 320 chars
  recipientPubJwk?: string;
  offerSdp?: string; // bundled SDP + batched ICE candidates
  answerSdp?: string; // bundled SDP + batched ICE candidates
  baseIvHex?: string;
  hkdfSaltHex?: string;
  previewBlurDataUrl?: string;
  viewOnce?: boolean;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaSignalingAdapter {
  createOrUpdateSignal(doc: MediaSignalingDocument): Promise<void>;
  patchSignal(
    transferId: string,
    patch: Partial<MediaSignalingDocument>
  ): Promise<void>;
  getSignal(transferId: string): Promise<MediaSignalingDocument | null>;
  watchSignal(
    transferId: string,
    onUpdate: (doc: MediaSignalingDocument | null) => void
  ): () => void;
  deleteSignal(transferId: string): Promise<void>;
}

export interface RelayUploadChunkParams {
  transferId: string;
  toUid: string;
  chunkIndex: number;
  totalChunks: number;
  ivHex: string;
  sha256Hex: string;
  encryptedBytes: ArrayBuffer;
  expiresAt: string;
  idToken?: string | null;
  signal?: AbortSignal;
}

export interface RelayHttpAdapter {
  probeQuota(idToken?: string | null): Promise<QuotaGuardSnapshot>;
  getRelayResumeStatus(transferId: string, idToken?: string | null): Promise<{
    exists: boolean;
    receivedIndices: number[];
    nextExpectedIndex: number;
    expired: boolean;
  }>;
  uploadChunk(params: RelayUploadChunkParams): Promise<{ accepted: boolean; chunkIndex: number }>;
  downloadManifestOrChunk(params: {
    transferId: string;
    chunkIndex: number;
    idToken?: string | null;
    signal?: AbortSignal;
  }): Promise<{
    encryptedBytes: ArrayBuffer;
    ivHex: string;
    sha256Hex: string;
    totalChunks: number;
  }>;
  acknowledgeAndBurn(transferId: string, idToken?: string | null): Promise<void>;
}

export interface DataChannelLike {
  readyState: 'connecting' | 'open' | 'closing' | 'closed';
  bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  binaryType: BinaryType;
  send(data: string | ArrayBuffer | ArrayBufferView): void;
  close(): void;
  onopen: ((ev: any) => void) | null;
  onclose: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  onmessage: ((ev: { data: any }) => void) | null;
  onbufferedamountlow: ((ev: any) => void) | null;
}

export interface PeerConnectionFactory {
  createOfferSide(iceServers: RTCIceServer[]): Promise<{
    gatherOfferSdp(timeoutMs?: number): Promise<string>;
    acceptAnswerSdp(answerSdp: string): Promise<void>;
    channel: DataChannelLike;
    close(): void;
  }>;
  createAnswerSide(offerSdp: string, iceServers: RTCIceServer[]): Promise<{
    gatherAnswerSdp(timeoutMs?: number): Promise<string>;
    waitForChannel(timeoutMs?: number): Promise<DataChannelLike>;
    close(): void;
  }>;
}
