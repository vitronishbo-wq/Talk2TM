import {
  compressImageToDatingWebP,
  DATING_PHOTO_MAX_BYTES,
  isSupportedPhotoMimeType,
} from '../photo';
import {
  detectAdaptiveNetworkProfile,
  inferMediaKindFromMime,
  negotiateAudioCaptureMimeType,
  negotiateVideoCaptureMimeType,
} from './capture';
import { DEFAULT_ENGINE_CHUNK_SIZE } from './crypto';
import {
  MediaCaptureSource,
  MediaEngineCapabilities,
  MediaEngineError,
  MediaRouteLimits,
  ProcessedMediaAsset,
} from './types';

export const DEFAULT_RELAY_MEDIA_LIMITS: MediaRouteLimits = {
  photoMaxBytes: DATING_PHOTO_MAX_BYTES, // 180 KB estrito para custo zero no Relay
  audioMaxBytes: 256 * 1024, // 256 KB voz/áudio curto no Relay
  videoMaxBytes: 1500 * 1024, // 1.5 MB micro-clip máximo no Relay (vídeo longo é exclusivo P2P!)
  maxVideoDurationSec: 12,
  maxAudioDurationSec: 60,
};

export const DEFAULT_P2P_MEDIA_LIMITS: MediaRouteLimits = {
  photoMaxBytes: 600 * 1024,
  audioMaxBytes: 8 * 1024 * 1024,
  videoMaxBytes: 25 * 1024 * 1024, // Até 25 MB P2P directo sem tocar no servidor
  maxVideoDurationSec: 180,
  maxAudioDurationSec: 600,
};

export function detectMediaEngineCapabilities(): MediaEngineCapabilities {
  const hasCrypto = typeof globalThis !== 'undefined' && Boolean(globalThis.crypto?.subtle);
  const supportsWebRTC =
    typeof RTCPeerConnection !== 'undefined' ||
    typeof (globalThis as any).webkitRTCPeerConnection !== 'undefined';

  return {
    supportsWebRTC,
    supportsDataChannel: supportsWebRTC,
    supportsWebCrypto: hasCrypto,
    supportsECDH: hasCrypto,
    supportsIndexedDB: typeof indexedDB !== 'undefined',
    supportsMediaRecorder: typeof MediaRecorder !== 'undefined',
    supportsWebCodecs:
      typeof (globalThis as any).VideoEncoder === 'function' &&
      typeof (globalThis as any).AudioEncoder === 'function',
    supportsServiceWorker:
      typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    recommendedVideoMime: negotiateVideoCaptureMimeType(),
    recommendedAudioMime: negotiateAudioCaptureMimeType(),
  };
}

export function isAssetEligibleForRelay(
  kind: ProcessedMediaAsset['kind'],
  byteSize: number,
  limits: MediaRouteLimits = DEFAULT_RELAY_MEDIA_LIMITS
): boolean {
  if (byteSize <= 0) return false;
  switch (kind) {
    case 'photo':
      return byteSize <= limits.photoMaxBytes;
    case 'audio':
      return byteSize <= limits.audioMaxBytes;
    case 'video':
      return byteSize <= limits.videoMaxBytes;
    default:
      return false;
  }
}

export function isAssetEligibleForP2P(
  kind: ProcessedMediaAsset['kind'],
  byteSize: number,
  limits: MediaRouteLimits = DEFAULT_P2P_MEDIA_LIMITS
): boolean {
  if (byteSize <= 0) return false;
  switch (kind) {
    case 'photo':
      return byteSize <= limits.photoMaxBytes;
    case 'audio':
      return byteSize <= limits.audioMaxBytes;
    case 'video':
      return byteSize <= limits.videoMaxBytes;
    default:
      return false;
  }
}

export interface ProcessMediaInput {
  input: Blob | File;
  captureSource?: MediaCaptureSource;
  context?: 'pre_match' | 'chat';
  durationMs?: number;
  width?: number;
  height?: number;
  previewBlurDataUrl?: string;
}

/**
 * Pipeline único adaptativo de processamento local:
 * - Fotos: reutiliza `compressImageToDatingWebP` (subsampling por cabeçalho + strip EXIF + blur preview) quando em ambiente DOM.
 * - Áudio/Vídeo: valida formato/tamanhos e calcula elegibilidade para Relay efémero vs P2P directo.
 */
export async function processMediaForExchange(
  params: ProcessMediaInput
): Promise<ProcessedMediaAsset> {
  const { input } = params;
  if (!input || input.size <= 0) {
    throw new MediaEngineError('INVALID_MEDIA_INPUT', 'Empty media blob');
  }

  const mimeType = (input.type || '').trim().toLowerCase();
  const kind = inferMediaKindFromMime(mimeType);
  if (!kind) {
    throw new MediaEngineError('INVALID_MEDIA_INPUT', `Unsupported MIME type: ${mimeType || 'unknown'}`);
  }

  const netProfile = detectAdaptiveNetworkProfile();
  const captureSource = params.captureSource ?? 'gallery';

  if (kind === 'photo') {
    const canDomCompress =
      typeof document !== 'undefined' &&
      isSupportedPhotoMimeType(mimeType) &&
      typeof File !== 'undefined';

    if (canDomCompress) {
      const fileObj =
        input instanceof File
          ? input
          : new File([input], 'media.webp', { type: mimeType || 'image/webp' });
      const compressed = await compressImageToDatingWebP(fileObj);
      return {
        blob: compressed.blob,
        kind: 'photo',
        mimeType: compressed.blob.type || 'image/webp',
        byteSize: compressed.byteSize,
        captureSource,
        width: compressed.width,
        height: compressed.height,
        previewBlurDataUrl: compressed.blurDataUrl || params.previewBlurDataUrl,
        recommendedChunkSize: netProfile.preferredChunkSize || DEFAULT_ENGINE_CHUNK_SIZE,
        relayEligible: isAssetEligibleForRelay('photo', compressed.byteSize),
        p2pEligible: isAssetEligibleForP2P('photo', compressed.byteSize),
      };
    }

    // Fallback headless / já comprimido (ex.: testes Node ou WebP pré-processado)
    if (!isAssetEligibleForP2P('photo', input.size)) {
      throw new MediaEngineError('MEDIA_TOO_LARGE_FOR_ROUTE', 'Photo exceeds maximum allowed size');
    }
    return {
      blob: input,
      kind: 'photo',
      mimeType,
      byteSize: input.size,
      captureSource,
      width: params.width,
      height: params.height,
      previewBlurDataUrl: params.previewBlurDataUrl,
      recommendedChunkSize: netProfile.preferredChunkSize || DEFAULT_ENGINE_CHUNK_SIZE,
      relayEligible: isAssetEligibleForRelay('photo', input.size),
      p2pEligible: true,
    };
  }

  // Vídeo ou Áudio
  if (!isAssetEligibleForP2P(kind, input.size)) {
    throw new MediaEngineError(
      'MEDIA_TOO_LARGE_FOR_ROUTE',
      `${kind} (${input.size} bytes) exceeds max P2P ceiling`
    );
  }

  return {
    blob: input,
    kind,
    mimeType,
    byteSize: input.size,
    captureSource,
    width: params.width,
    height: params.height,
    durationMs: params.durationMs,
    previewBlurDataUrl: params.previewBlurDataUrl,
    recommendedChunkSize: netProfile.preferredChunkSize || DEFAULT_ENGINE_CHUNK_SIZE,
    relayEligible: isAssetEligibleForRelay(kind, input.size),
    p2pEligible: true,
  };
}

export const PROFILE_MICRO_MEDIA_MAX_DURATION_SEC = 10;
export const PROFILE_MICRO_MEDIA_MAX_DURATION_MS = 10_500;
export const PROFILE_MICRO_MEDIA_MAX_BYTES = {
  audio: 160 * 1024, // 160 KB máx para micro-áudio de 10s (Spark-safe)
  video: 700 * 1024, // 700 KB máx para micro-vídeo de 10s (zero storage pago)
} as const;

export function validateProfileMicroMediaAsset(
  asset: Pick<ProcessedMediaAsset, 'kind' | 'byteSize' | 'durationMs'>
): {
  valid: boolean;
  reason?: 'kind' | 'duration' | 'size';
  maxBytes?: number;
} {
  if (!asset || (asset.kind !== 'audio' && asset.kind !== 'video')) {
    return { valid: false, reason: 'kind' };
  }
  const maxBytes = PROFILE_MICRO_MEDIA_MAX_BYTES[asset.kind];
  if (typeof asset.durationMs === 'number' && asset.durationMs > PROFILE_MICRO_MEDIA_MAX_DURATION_MS) {
    return { valid: false, reason: 'duration', maxBytes };
  }
  if (!Number.isFinite(asset.byteSize) || asset.byteSize <= 0 || asset.byteSize > maxBytes) {
    return { valid: false, reason: 'size', maxBytes };
  }
  return { valid: true, maxBytes };
}
