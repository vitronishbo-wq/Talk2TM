import { FirebaseApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirebaseApp, getFirebaseAuth, initFirebase } from '../firebase/firestore';
import type { DatingProfile, PendingPhotoUploadRecord } from '../types';

export const DATING_PHOTO_MAX_DIMENSION = 720;
export const DATING_PHOTO_MIN_DIMENSION = 300;
export const DATING_PHOTO_MIN_INPUT_DIMENSION = 160;
export const DATING_PHOTO_MAX_BYTES = 180 * 1024;
export const DATING_PHOTO_MAX_RAW_BYTES = 25 * 1024 * 1024;
export const DATING_PHOTO_BLUR_MAX_LEN = 700;
export const DATING_PHOTO_UPLOAD_TIMEOUT_MS = 15_000;
export const DATING_PHOTO_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const STORAGE_PROBE_CACHE_TTL_MS = 5 * 60 * 1000;
export const STALE_FAILED_PHOTO_BANNER_MS = 24 * 60 * 60 * 1000;

export type DatingPhotoErrorCode =
  | 'PHOTO_UNSUPPORTED_TYPE'
  | 'PHOTO_FILE_TOO_LARGE'
  | 'PHOTO_EMPTY'
  | 'PHOTO_DIMENSIONS_TOO_SMALL'
  | 'PHOTO_WEBP_REQUIRED'
  | 'PHOTO_COMPRESSION_EXCEEDED_LIMIT'
  | 'IMAGE_DECODE_FAILED'
  | 'IMAGE_PROCESSING_UNSUPPORTED'
  | 'CANVAS_UNSUPPORTED'
  | 'WEBP_ENCODE_UNSUPPORTED'
  | 'AUTH_REQUIRED'
  | 'FIREBASE_NOT_INITIALIZED'
  | 'STORAGE_UNAVAILABLE'
  | 'STORAGE_SPARK_PLAN_REQUIRED'
  | 'STORAGE_API_DISABLED'
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'STORAGE_TEMPORARILY_UNAVAILABLE'
  | 'STORAGE_UPLOAD_TIMEOUT'
  | 'STORAGE_UPLOAD_ABORTED'
  | 'STORAGE_PERMISSION_DENIED'
  | 'NETWORK_OFFLINE'
  | 'STORAGE_UPLOAD_FAILED';

export type StorageErrorCategory =
  | 'bucket_not_found'
  | 'spark_plan_required'
  | 'api_disabled'
  | 'quota_exceeded'
  | 'permission_denied'
  | 'network_error'
  | 'upload_interrupted'
  | 'temporarily_unavailable'
  | 'unknown';

export function classifyStorageErrorCategory(code?: string | null): StorageErrorCategory {
  switch (code) {
    case 'STORAGE_UNAVAILABLE':
      return 'bucket_not_found';
    case 'STORAGE_SPARK_PLAN_REQUIRED':
      return 'spark_plan_required';
    case 'STORAGE_API_DISABLED':
      return 'api_disabled';
    case 'STORAGE_QUOTA_EXCEEDED':
      return 'quota_exceeded';
    case 'STORAGE_PERMISSION_DENIED':
      return 'permission_denied';
    case 'NETWORK_OFFLINE':
      return 'network_error';
    case 'STORAGE_UPLOAD_ABORTED':
    case 'STORAGE_UPLOAD_TIMEOUT':
      return 'upload_interrupted';
    case 'STORAGE_TEMPORARILY_UNAVAILABLE':
      return 'temporarily_unavailable';
    default:
      return 'unknown';
  }
}

export function isStorageActivationErrorCode(code?: string | null): boolean {
  return (
    code === 'STORAGE_UNAVAILABLE' ||
    code === 'STORAGE_SPARK_PLAN_REQUIRED' ||
    code === 'STORAGE_API_DISABLED'
  );
}

export class DatingPhotoError extends Error {
  public readonly code: DatingPhotoErrorCode;
  public readonly category: StorageErrorCategory;

  constructor(code: DatingPhotoErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'DatingPhotoError';
    this.code = code;
    this.category = classifyStorageErrorCategory(code);
  }
}

export interface CompressedDatingPhoto {
  blob: Blob;
  byteSize: number;
  width: number;
  height: number;
  previewDataUrl: string;
  blurDataUrl?: string;
  passesUsed: number;
}

export interface UploadedDatingPhoto {
  photoUrl: string;
  photoPath: string;
}

export interface UploadDatingPhotoOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
  idToken?: string | null;
  endpointOverride?: string | null;
  fetchImpl?: typeof fetch;
}

export function isSupportedPhotoMimeType(mime: string | null | undefined): boolean {
  if (!mime || typeof mime !== 'string') return false;
  const normalized = mime.trim().toLowerCase();
  return (DATING_PHOTO_ACCEPTED_TYPES as readonly string[]).includes(normalized);
}

export function computeTargetPhotoDimensions(
  width: number,
  height: number,
  maxDimension: number = DATING_PHOTO_MAX_DIMENSION
): { width: number; height: number } {
  const safeMax = Math.max(DATING_PHOTO_MIN_DIMENSION, Math.min(720, Math.round(maxDimension)));
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: safeMax, height: safeMax };
  }
  const largest = Math.max(width, height);
  if (largest <= safeMax) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    };
  }
  const ratio = safeMax / largest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

export function buildDatingPhotoStoragePath(uid: string, versionId?: string): string {
  const cleanUid = String(uid || '').trim();
  const cleanVer =
    typeof versionId === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(versionId.trim())
      ? versionId.trim()
      : 'avatar';
  return `datingPhotos/${cleanUid}/${cleanVer}.webp`;
}

/**
 * Deteta metadados EXIF ou XMP em contentores WebP (RIFF....WEBP),
 * incluindo flags VP8X (RFC 9649: bit 3 = EXIF, bit 2 = XMP).
 */
export function hasDisallowedWebPMetadataChunks(bytes: Uint8Array): boolean {
  if (
    !bytes ||
    bytes.byteLength < 12 ||
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x45 ||
    bytes[10] !== 0x42 ||
    bytes[11] !== 0x50
  ) {
    return false;
  }
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize =
      (bytes[offset + 4] |
        (bytes[offset + 5] << 8) |
        (bytes[offset + 6] << 16) |
        (bytes[offset + 7] << 24)) >>>
      0;

    if (chunkId === 'EXIF' || chunkId === 'XMP ') {
      return true;
    }
    if (chunkId === 'VP8X' && chunkSize >= 1 && offset + 9 <= bytes.byteLength) {
      if ((bytes[offset + 8] & 0x0c) !== 0) {
        return true;
      }
    }

    const paddedSize = chunkSize + (chunkSize & 1);
    const nextOffset = offset + 8 + paddedSize;
    if (nextOffset <= offset || nextOffset > bytes.byteLength) {
      break;
    }
    offset = nextOffset;
  }
  return false;
}

export const DEFAULT_PHOTO_STORAGE_ENDPOINT =
  'https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/dating-photo';

function normalizePhotoStorageEndpointUrl(raw: string): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'https:' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1'
    ) {
      if (
        parsed.hostname.endsWith('.supabase.co') &&
        (parsed.pathname === '' || parsed.pathname === '/')
      ) {
        return `${parsed.origin}/functions/v1/dating-photo`;
      }
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    return '';
  }
  return '';
}

export function getPhotoStorageEndpoint(override?: string | null): string {
  if (typeof override === 'string') {
    const trimmed = override.trim();
    return trimmed ? normalizePhotoStorageEndpointUrl(trimmed) : '';
  }
  let raw = '';
  if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
    raw = String((import.meta as any).env.VITE_PHOTO_STORAGE_ENDPOINT || '').trim();
  }
  if (!raw && typeof process !== 'undefined' && process.env) {
    raw = String(process.env.VITE_PHOTO_STORAGE_ENDPOINT || '').trim();
  }
  if (!raw) {
    raw = DEFAULT_PHOTO_STORAGE_ENDPOINT;
  }
  return normalizePhotoStorageEndpointUrl(raw);
}

/**
 * Lê dimensões diretamente do cabeçalho binário (PNG, WebP ou JPEG SOF) sem decodificar pixels.
 * Permite usar `createImageBitmap(file, { resizeWidth, resizeHeight })` em fotos de câmara (12–48 MP)
 * com pico mínimo de RAM e CPU em aparelhos modestos.
 */
export function readImageDimensionsFromHeaderBytes(
  bytes: Uint8Array
): { width: number; height: number } | null {
  if (!bytes || bytes.length < 24) return null;

  // PNG: assinatura 89 50 4E 47 + chunk IHDR (largura/altura nos bytes 16..23 BE)
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
    const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
    if (width > 0 && height > 0) return { width: width >>> 0, height: height >>> 0 };
    return null;
  }

  // WebP: RIFF .... WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50 &&
    bytes.length >= 30
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X') {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8 ' && bytes.length >= 30) {
      const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      if (width > 0 && height > 0) return { width, height };
    }
  }

  // JPEG: FFD8 ... marcadores SOF0..SOF3 / SOF5..SOF7 / SOF9..SOF11
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) {
        offset++;
      }
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset++;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (offset + 2 > bytes.length) break;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb);
      if (isSof && offset + 7 <= bytes.length) {
        const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
        const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
        if (width > 0 && height > 0) return { width, height };
        return null;
      }
      offset += segLen;
    }
  }

  return null;
}

/**
 * Estima de forma adaptativa a qualidade seguinte de WebP com base na razão real de bytes,
 * evitando laços cegos de até 16 passagens de canvas.
 */
export function chooseAdaptiveCompressionQuality(
  observedBytes: number,
  currentQuality: number,
  targetMaxBytes: number = DATING_PHOTO_MAX_BYTES
): number {
  if (!Number.isFinite(observedBytes) || observedBytes <= 0) {
    return 0.62;
  }
  const ratio = targetMaxBytes / observedBytes;
  const estimated = currentQuality * Math.min(0.94, Math.max(0.55, ratio * 0.92));
  return Number(Math.max(0.42, Math.min(0.72, estimated)).toFixed(2));
}

function loadHtmlImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      reject(new DatingPhotoError('IMAGE_PROCESSING_UNSUPPORTED'));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new DatingPhotoError('IMAGE_DECODE_FAILED'));
    };
    img.src = objectUrl;
  });
}

function canvasToWebPBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => resolve(blob), 'image/webp', quality);
  });
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new DatingPhotoError('IMAGE_DECODE_FAILED'));
      reader.readAsDataURL(blob);
    });
  }
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : '';
  return `data:${blob.type || 'image/webp'};base64,${b64}`;
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeOptimizedImageSource(file: File): Promise<DecodedSource> {
  if (typeof createImageBitmap === 'function') {
    // Tenta subsampling nativo pelo cabeçalho para imagens grandes de câmara
    if (file.size > 350 * 1024 && typeof file.slice === 'function') {
      try {
        const headBuf = await file.slice(0, 65_536).arrayBuffer();
        const headerDims = readImageDimensionsFromHeaderBytes(new Uint8Array(headBuf));
        if (headerDims) {
          const preTarget = computeTargetPhotoDimensions(
            headerDims.width,
            headerDims.height,
            DATING_PHOTO_MAX_DIMENSION
          );
          try {
            const bitmap = await createImageBitmap(file, {
              resizeWidth: preTarget.width,
              resizeHeight: preTarget.height,
              resizeQuality: 'high',
            });
            return {
              source: bitmap,
              width: bitmap.width || preTarget.width,
              height: bitmap.height || preTarget.height,
              cleanup: () => {
                try {
                  bitmap.close();
                } catch {
                  // ignora
                }
              },
            };
          } catch {
            // Segue para createImageBitmap padrão abaixo
          }
        }
      } catch {
        // Ignora falha de leitura parcial
      }
    }

    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignora
          }
        },
      };
    } catch {
      // Fallback para HTMLImageElement abaixo
    }
  }

  const img = await loadHtmlImageFromFile(file);
  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => {},
  };
}

function drawResizedCanvas(
  source: CanvasImageSource,
  targetWidth: number,
  targetHeight: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new DatingPhotoError('CANVAS_UNSUPPORTED');
  }
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  return canvas;
}

function extractMicroBlurAndValidate(sourceCanvas: HTMLCanvasElement): string | undefined {
  if (typeof document === 'undefined' || typeof sourceCanvas.toDataURL !== 'function') {
    return undefined;
  }
  const srcW = Math.max(1, sourceCanvas.width || 1);
  const srcH = Math.max(1, sourceCanvas.height || 1);
  const maxSide = 16;
  const largest = Math.max(srcW, srcH);
  const w = Math.max(4, Math.round((srcW / largest) * maxSide));
  const h = Math.max(4, Math.round((srcH / largest) * maxSide));

  const microCanvas = document.createElement('canvas');
  microCanvas.width = w;
  microCanvas.height = h;
  try {
    const mCtx = microCanvas.getContext('2d');
    if (!mCtx) return undefined;
    mCtx.clearRect(0, 0, w, h);
    mCtx.drawImage(sourceCanvas, 0, 0, w, h);

    if (typeof mCtx.getImageData === 'function') {
      const data = mCtx.getImageData(0, 0, w, h).data;
      let hasOpaque = false;
      let maxChannel = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a > 4) {
          hasOpaque = true;
          if (r > maxChannel) maxChannel = r;
          if (g > maxChannel) maxChannel = g;
          if (b > maxChannel) maxChannel = b;
        }
      }
      if (!hasOpaque || maxChannel <= 2) {
        throw new DatingPhotoError('IMAGE_DECODE_FAILED', 'blank-or-black-frame');
      }
    }

    if (typeof microCanvas.toDataURL === 'function') {
      const webpUrl = microCanvas.toDataURL('image/webp', 0.24);
      const validPattern = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
      if (webpUrl && webpUrl.length <= DATING_PHOTO_BLUR_MAX_LEN && validPattern.test(webpUrl)) {
        return webpUrl;
      }
      const jpegUrl = microCanvas.toDataURL('image/jpeg', 0.28);
      if (jpegUrl && jpegUrl.length <= DATING_PHOTO_BLUR_MAX_LEN && validPattern.test(jpegUrl)) {
        return jpegUrl;
      }
    }
    return undefined;
  } finally {
    microCanvas.width = 0;
    microCanvas.height = 0;
  }
}

/**
 * Converte e comprime localmente para WebP (máx. 720px, <= 180 KB),
 * removendo metadados EXIF e reduzindo passagens de canvas (típico: 1 passagem, máx. 4).
 */
export async function compressImageToDatingWebP(file: File): Promise<CompressedDatingPhoto> {
  if (!file || !isSupportedPhotoMimeType(file.type)) {
    throw new DatingPhotoError('PHOTO_UNSUPPORTED_TYPE');
  }
  if (file.size <= 0 || file.size > DATING_PHOTO_MAX_RAW_BYTES) {
    throw new DatingPhotoError('PHOTO_FILE_TOO_LARGE');
  }

  const decoded = await decodeOptimizedImageSource(file);
  if (!decoded.width || !decoded.height) {
    decoded.cleanup();
    throw new DatingPhotoError('IMAGE_DECODE_FAILED');
  }
  // Rejeita apenas miniaturas/ícones ou recortes extremos (<160px); preserva fotos escuras, monocromáticas ou de proporções comuns.
  if (
    decoded.width < DATING_PHOTO_MIN_INPUT_DIMENSION ||
    decoded.height < DATING_PHOTO_MIN_INPUT_DIMENSION
  ) {
    decoded.cleanup();
    throw new DatingPhotoError(
      'PHOTO_DIMENSIONS_TOO_SMALL',
      `${decoded.width}x${decoded.height}`
    );
  }

  let passesUsed = 0;
  let canvas: HTMLCanvasElement | null = null;
  try {
    // Passagem 1: 720px max @ qualidade inicial adaptada ao peso do ficheiro
    const target720 = computeTargetPhotoDimensions(
      decoded.width,
      decoded.height,
      DATING_PHOTO_MAX_DIMENSION
    );
    const initialQuality = file.size > 4 * 1024 * 1024 ? 0.76 : 0.80;
    canvas = drawResizedCanvas(decoded.source, target720.width, target720.height);
    const blurDataUrl = extractMicroBlurAndValidate(canvas);

    passesUsed++;
    const firstBlob = await canvasToWebPBlob(canvas, initialQuality);
    if (!firstBlob || firstBlob.type !== 'image/webp') {
      throw new DatingPhotoError('WEBP_ENCODE_UNSUPPORTED');
    }
    if (firstBlob.size <= DATING_PHOTO_MAX_BYTES) {
      const previewDataUrl = await blobToDataUrl(firstBlob);
      return {
        blob: firstBlob,
        byteSize: firstBlob.size,
        width: target720.width,
        height: target720.height,
        previewDataUrl,
        blurDataUrl,
        passesUsed,
      };
    }

    // Passagem 2: re-encode adaptativo no MESMO canvas (zero redesenho!)
    const adaptiveQ = chooseAdaptiveCompressionQuality(firstBlob.size, initialQuality);
    passesUsed++;
    const secondBlob = await canvasToWebPBlob(canvas, adaptiveQ);
    if (!secondBlob || secondBlob.type !== 'image/webp') {
      throw new DatingPhotoError('WEBP_ENCODE_UNSUPPORTED');
    }
    if (secondBlob.size <= DATING_PHOTO_MAX_BYTES) {
      const previewDataUrl = await blobToDataUrl(secondBlob);
      return {
        blob: secondBlob,
        byteSize: secondBlob.size,
        width: target720.width,
        height: target720.height,
        previewDataUrl,
        blurDataUrl,
        passesUsed,
      };
    }

    // Passagens 3 e 4 (apenas para imagens extremamente ruidosas/complexas)
    const fallbackSteps: Array<{ maxDim: number; quality: number }> = [
      { maxDim: 480, quality: 0.66 },
      { maxDim: DATING_PHOTO_MIN_DIMENSION, quality: 0.54 },
    ];
    for (const step of fallbackSteps) {
      canvas.width = 0;
      canvas.height = 0;
      const stepTarget = computeTargetPhotoDimensions(decoded.width, decoded.height, step.maxDim);
      canvas = drawResizedCanvas(decoded.source, stepTarget.width, stepTarget.height);
      passesUsed++;
      const stepBlob = await canvasToWebPBlob(canvas, step.quality);
      if (!stepBlob || stepBlob.type !== 'image/webp') {
        throw new DatingPhotoError('WEBP_ENCODE_UNSUPPORTED');
      }
      if (stepBlob.size <= DATING_PHOTO_MAX_BYTES) {
        const previewDataUrl = await blobToDataUrl(stepBlob);
        return {
          blob: stepBlob,
          byteSize: stepBlob.size,
          width: stepTarget.width,
          height: stepTarget.height,
          previewDataUrl,
          blurDataUrl,
          passesUsed,
        };
      }
    }

    throw new DatingPhotoError('PHOTO_COMPRESSION_EXCEEDED_LIMIT');
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    decoded.cleanup();
  }
}

export type StorageServiceState =
  | 'available'
  | 'needs_activation'
  | 'quota_exceeded'
  | 'temporarily_unavailable'
  | 'offline'
  | 'unconfigured';

export interface StorageAvailabilityResult {
  available: boolean;
  state: StorageServiceState;
  errorCode?: DatingPhotoErrorCode;
  httpStatus?: number;
  detail?: string;
  checkedAt: string;
  bucket?: string;
  usedBytes?: number;
  maxBytes?: number;
  region?: string;
}

export interface ProbeStorageOptions {
  appOverride?: FirebaseApp | null;
  endpointOverride?: string | null;
  forceRefresh?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
}

let cachedStorageAvailability: StorageAvailabilityResult | null = null;
let cachedStorageAvailabilityKey: string | null = null;
let ongoingStorageProbe: Promise<StorageAvailabilityResult> | null = null;

export function getCachedStorageAvailability(): StorageAvailabilityResult | null {
  return cachedStorageAvailability;
}

export function clearStorageAvailabilityCacheForTests(): void {
  cachedStorageAvailability = null;
  cachedStorageAvailabilityKey = null;
  ongoingStorageProbe = null;
}

export function isStorageProvenUnavailable(res?: StorageAvailabilityResult | null): boolean {
  return Boolean(
    res &&
      !res.available &&
      (res.state === 'needs_activation' || res.state === 'quota_exceeded')
  );
}

function extractRawStorageErrorFields(err: unknown): {
  code: string;
  status: number | null;
  serverResponse: string;
  message: string;
  combinedLower: string;
  detail: string;
} {
  const anyErr = (err && typeof err === 'object' ? err : {}) as {
    code?: unknown;
    status?: unknown;
    status_?: unknown;
    httpStatus?: unknown;
    serverResponse?: unknown;
    customData?: { serverResponse?: unknown; httpStatus?: unknown } | null;
    message?: unknown;
  };

  const code = typeof anyErr.code === 'string' ? anyErr.code.trim().toLowerCase() : '';
  const rawStatus =
    anyErr.status ?? anyErr.status_ ?? anyErr.httpStatus ?? anyErr.customData?.httpStatus;
  const parsedStatus =
    typeof rawStatus === 'number' && Number.isFinite(rawStatus)
      ? rawStatus
      : typeof rawStatus === 'string' && /^\d{3}$/.test(rawStatus.trim())
      ? Number(rawStatus.trim())
      : null;

  const rawServerResponse =
    anyErr.serverResponse ?? anyErr.customData?.serverResponse ?? '';
  const serverResponse =
    typeof rawServerResponse === 'string'
      ? rawServerResponse
      : rawServerResponse
      ? JSON.stringify(rawServerResponse)
      : '';

  const message =
    err instanceof Error
      ? err.message
      : typeof anyErr.message === 'string'
      ? anyErr.message
      : String(err || '');

  const detailParts = [message, serverResponse].filter(
    (part) => typeof part === 'string' && part.trim().length > 0
  );
  const detail = detailParts.join(' | ');
  const combinedLower = [code, message, serverResponse].join(' ').toLowerCase();

  return {
    code,
    status: parsedStatus,
    serverResponse,
    message,
    combinedLower,
    detail,
  };
}

export function normalizeStorageUploadError(
  err: unknown,
  context?: {
    timedOut?: boolean;
    aborted?: boolean;
    online?: boolean;
    probeResult?: StorageAvailabilityResult | null;
  }
): DatingPhotoError {
  if (err instanceof DatingPhotoError) {
    return err;
  }

  const { code, status, serverResponse, combinedLower, detail } = extractRawStorageErrorFields(err);

  // 1. Upload interrompido (cancelamento explícito, abort ou timeout)
  if (
    context?.aborted ||
    code === 'storage/canceled' ||
    code === 'storage/app-deleted' ||
    combinedLower.includes('upload canceled') ||
    combinedLower.includes('user canceled') ||
    combinedLower.includes('aborted') ||
    combinedLower.includes('interrupted')
  ) {
    return new DatingPhotoError('STORAGE_UPLOAD_ABORTED', detail);
  }
  if (
    context?.timedOut ||
    code === 'storage/retry-limit-exceeded' ||
    combinedLower.includes('retry-limit-exceeded') ||
    combinedLower.includes('timed out') ||
    combinedLower.includes('timeout') ||
    status === 408
  ) {
    return new DatingPhotoError('STORAGE_UPLOAD_TIMEOUT', detail);
  }

  // 2. API desactivada (SERVICE_DISABLED / AccessNotConfigured)
  if (
    combinedLower.includes('service_disabled') ||
    combinedLower.includes('accessnotconfigured') ||
    combinedLower.includes('api has not been used') ||
    combinedLower.includes('has not been used in project') ||
    combinedLower.includes('api disabled') ||
    combinedLower.includes('api is disabled') ||
    combinedLower.includes('api not enabled') ||
    (combinedLower.includes('firebasestorage.googleapis.com') &&
      (combinedLower.includes('disabled') || combinedLower.includes('not enabled')))
  ) {
    return new DatingPhotoError('STORAGE_API_DISABLED', detail);
  }

  // 2b. Guardião preventivo de cota gratuita (Supabase 850 MB / HTTP 507)
  if (
    status === 507 ||
    combinedLower.includes('storage_quota_exceeded') ||
    combinedLower.includes('storage_quota_guard_reached') ||
    combinedLower.includes('quota_guard')
  ) {
    return new DatingPhotoError('STORAGE_QUOTA_EXCEEDED', detail);
  }

  // 3. Plano Spark sem acesso / faturação ou cota exigida (402 / quota-exceeded / Spark / Blaze / 412)
  if (
    status === 402 ||
    code === 'storage/quota-exceeded' ||
    combinedLower.includes('spark') ||
    combinedLower.includes('blaze') ||
    combinedLower.includes('billing') ||
    combinedLower.includes('payment required') ||
    combinedLower.includes('upgrade') ||
    combinedLower.includes('has not been set up') ||
    combinedLower.includes('service not provisioned') ||
    status === 412
  ) {
    return new DatingPhotoError('STORAGE_SPARK_PLAN_REQUIRED', detail);
  }

  // 4. Bucket / serviço inexistente ou endpoint não configurado (404 / bucket-not-found / no-default-bucket)
  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    code === 'storage/no-default-bucket' ||
    code === 'storage/invalid-default-bucket' ||
    status === 404 ||
    combinedLower.includes('404') ||
    combinedLower.includes('not found') ||
    combinedLower.includes('no default bucket') ||
    combinedLower.includes('bucket') ||
    combinedLower.includes('photo-endpoint-unconfigured')
  ) {
    return new DatingPhotoError('STORAGE_UNAVAILABLE', detail);
  }

  // 5. Erro de autorização (regras, token Firebase inválido, App Check)
  if (
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated' ||
    code === 'storage/unauthorized-app' ||
    status === 401 ||
    status === 403 ||
    combinedLower.includes('permission') ||
    combinedLower.includes('unauthorized') ||
    combinedLower.includes('unauthenticated') ||
    combinedLower.includes('app check') ||
    combinedLower.includes('401') ||
    combinedLower.includes('403')
  ) {
    return new DatingPhotoError('STORAGE_PERMISSION_DENIED', detail);
  }

  // 6. Indisponibilidade temporária do servidor (5xx ou projecto Supabase pausado 540)
  if (
    status === 540 ||
    (status !== null && status >= 500 && status < 600) ||
    combinedLower.includes('project is paused') ||
    combinedLower.includes('temporarily unavailable') ||
    combinedLower.includes('service unavailable') ||
    combinedLower.includes('storage_temporarily_unavailable') ||
    combinedLower.includes('502') ||
    combinedLower.includes('503')
  ) {
    return new DatingPhotoError('STORAGE_TEMPORARILY_UNAVAILABLE', detail);
  }

  // 7. Se o SDK/fetch reportou CORS/status 0 e já temos sonda HTTP direta:
  if (context?.probeResult && !context.probeResult.available && context.probeResult.errorCode) {
    return new DatingPhotoError(
      context.probeResult.errorCode,
      context.probeResult.detail || detail
    );
  }

  // 8. Falha de rede
  const isOffline =
    context?.online !== undefined
      ? !context.online
      : typeof navigator !== 'undefined' && navigator.onLine === false;
  if (
    isOffline ||
    combinedLower.includes('offline') ||
    combinedLower.includes('network') ||
    combinedLower.includes('failed to fetch') ||
    combinedLower.includes('net::err_') ||
    combinedLower.includes('econn') ||
    combinedLower.includes('dns') ||
    (code === 'storage/unknown' && status === 0 && !serverResponse)
  ) {
    return new DatingPhotoError('NETWORK_OFFLINE', detail);
  }

  return new DatingPhotoError('STORAGE_UPLOAD_FAILED', detail);
}

/**
 * Sonda leve de disponibilidade do serviço de armazenamento de fotografias:
 * - Quando VITE_PHOTO_STORAGE_ENDPOINT está configurado (Supabase Edge Function),
 *   consulta GET /health (lendo Postgres + estado do bucket e teto de 850 MB).
 * - Quando um teste injeta appOverride explicitamente, sonda o bucket legado fornecido.
 * - Caso o endpoint externo ainda não esteja configurado, devolve needs_activation de imediato
 *   sem bloquear o restante da aplicação (login, descoberta e chat continuam normais).
 */
export async function probeFirebaseStorageAvailability(
  options: ProbeStorageOptions = {}
): Promise<StorageAvailabilityResult> {
  const isOnline = options.isOnline
    ? options.isOnline()
    : typeof navigator === 'undefined' || navigator.onLine !== false;
  const nowIso = new Date().toISOString();

  if (!isOnline) {
    const offlineResult: StorageAvailabilityResult = {
      available: false,
      state: 'offline',
      errorCode: 'NETWORK_OFFLINE',
      checkedAt: nowIso,
    };
    cachedStorageAvailability = offlineResult;
    return offlineResult;
  }

  const endpoint =
    options.appOverride && typeof options.endpointOverride !== 'string'
      ? ''
      : getPhotoStorageEndpoint(options.endpointOverride);
  const fetchFn = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);

  // Modo 1: Endpoint Supabase Edge Function configurado
  if (endpoint) {
    if (
      !options.forceRefresh &&
      cachedStorageAvailability &&
      cachedStorageAvailabilityKey === endpoint &&
      Date.now() - Date.parse(cachedStorageAvailability.checkedAt) < STORAGE_PROBE_CACHE_TTL_MS &&
      cachedStorageAvailability.state !== 'offline'
    ) {
      return cachedStorageAvailability;
    }

    if (!fetchFn) {
      return {
        available: true,
        state: 'available',
        checkedAt: nowIso,
        bucket: 'supabase',
      };
    }

    if (ongoingStorageProbe && !options.forceRefresh) {
      return await ongoingStorageProbe;
    }

    const probePromise = (async (): Promise<StorageAvailabilityResult> => {
      const checkedAt = new Date().toISOString();
      const timeoutMs = Math.max(1000, options.timeoutMs ?? 4500);
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;

      try {
        const res = await fetchFn(endpoint, {
          method: 'GET',
          signal: controller?.signal,
        });
        const bodyText = await res.text().catch(() => '');
        let parsed: any = null;
        try {
          parsed = bodyText ? JSON.parse(bodyText) : null;
        } catch {
          parsed = null;
        }

        if (res.status === 200 && parsed?.available !== false) {
          const okRes: StorageAvailabilityResult = {
            available: true,
            state: 'available',
            httpStatus: 200,
            usedBytes: typeof parsed?.usedBytes === 'number' ? parsed.usedBytes : undefined,
            maxBytes: typeof parsed?.maxBytes === 'number' ? parsed.maxBytes : undefined,
            region: typeof parsed?.region === 'string' ? parsed.region : undefined,
            checkedAt,
            bucket: 'supabase',
          };
          cachedStorageAvailability = okRes;
          cachedStorageAvailabilityKey = endpoint;
          return okRes;
        }

        if (res.status === 507 || parsed?.errorCode === 'STORAGE_QUOTA_EXCEEDED') {
          const quotaRes: StorageAvailabilityResult = {
            available: false,
            state: 'quota_exceeded',
            errorCode: 'STORAGE_QUOTA_EXCEEDED',
            httpStatus: res.status || 507,
            usedBytes: typeof parsed?.usedBytes === 'number' ? parsed.usedBytes : undefined,
            maxBytes: typeof parsed?.maxBytes === 'number' ? parsed.maxBytes : undefined,
            detail: bodyText || 'STORAGE_QUOTA_GUARD_REACHED',
            checkedAt,
            bucket: 'supabase',
          };
          cachedStorageAvailability = quotaRes;
          cachedStorageAvailabilityKey = endpoint;
          return quotaRes;
        }

        if (res.status === 404 || parsed?.state === 'needs_activation') {
          const unavailRes: StorageAvailabilityResult = {
            available: false,
            state: 'needs_activation',
            errorCode: 'STORAGE_UNAVAILABLE',
            httpStatus: res.status || 404,
            detail: bodyText || 'storage-endpoint-not-found',
            checkedAt,
            bucket: 'supabase',
          };
          cachedStorageAvailability = unavailRes;
          cachedStorageAvailabilityKey = endpoint;
          return unavailRes;
        }

        const tempRes: StorageAvailabilityResult = {
          available: false,
          state: 'temporarily_unavailable',
          errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE',
          httpStatus: res.status,
          detail: bodyText,
          checkedAt,
          bucket: 'supabase',
        };
        cachedStorageAvailability = tempRes;
        cachedStorageAvailabilityKey = endpoint;
        return tempRes;
      } catch (err: any) {
        const stillOnline = options.isOnline
          ? options.isOnline()
          : typeof navigator === 'undefined' || navigator.onLine !== false;
        const netRes: StorageAvailabilityResult = {
          available: false,
          state: stillOnline ? 'temporarily_unavailable' : 'offline',
          errorCode: stillOnline ? 'STORAGE_TEMPORARILY_UNAVAILABLE' : 'NETWORK_OFFLINE',
          detail: err instanceof Error ? err.message : String(err || ''),
          checkedAt,
          bucket: 'supabase',
        };
        cachedStorageAvailability = netRes;
        cachedStorageAvailabilityKey = endpoint;
        return netRes;
      } finally {
        if (timer) clearTimeout(timer);
        if (ongoingStorageProbe === probePromise) {
          ongoingStorageProbe = null;
        }
      }
    })();

    ongoingStorageProbe = probePromise;
    return await probePromise;
  }

  // Modo 2: Testes unitários com appOverride explícito (compatibilidade retroativa)
  const app = options.appOverride;
  if (!app) {
    const unconfiguredRes: StorageAvailabilityResult = {
      available: false,
      state: 'needs_activation',
      errorCode: 'STORAGE_UNAVAILABLE',
      detail: 'photo-endpoint-unconfigured',
      checkedAt: nowIso,
      bucket: '',
    };
    cachedStorageAvailability = unconfiguredRes;
    cachedStorageAvailabilityKey = '';
    return unconfiguredRes;
  }

  const bucket = String(app.options?.storageBucket || '').trim();
  if (!bucket) {
    const noBucket: StorageAvailabilityResult = {
      available: false,
      state: 'needs_activation',
      errorCode: 'STORAGE_UNAVAILABLE',
      detail: 'no-default-bucket',
      checkedAt: nowIso,
      bucket: '',
    };
    cachedStorageAvailability = noBucket;
    cachedStorageAvailabilityKey = '';
    return noBucket;
  }

  if (
    !options.forceRefresh &&
    cachedStorageAvailability &&
    cachedStorageAvailabilityKey === bucket &&
    Date.now() - Date.parse(cachedStorageAvailability.checkedAt) < STORAGE_PROBE_CACHE_TTL_MS &&
    cachedStorageAvailability.state !== 'offline'
  ) {
    return cachedStorageAvailability;
  }

  if (!fetchFn) {
    return {
      available: true,
      state: 'available',
      checkedAt: nowIso,
      bucket,
    };
  }

  const legacyTimeoutMs = Math.max(1000, options.timeoutMs ?? 4500);
  const legacyController = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const legacyTimer = legacyController
    ? setTimeout(() => legacyController.abort(), legacyTimeoutMs)
    : undefined;

  try {
    const legacyUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
      bucket
    )}/o?maxResults=1`;
    const res = await fetchFn(legacyUrl, { method: 'GET', signal: legacyController?.signal });
    const bodyText = await res.text().catch(() => '');
    const lowerBody = bodyText.toLowerCase();

    if (res.status === 200 || res.status === 401) {
      return { available: true, state: 'available', httpStatus: res.status, checkedAt: nowIso, bucket };
    }
    if (res.status === 403) {
      if (lowerBody.includes('service_disabled') || lowerBody.includes('accessnotconfigured') || lowerBody.includes('is disabled')) {
        return {
          available: false,
          state: 'needs_activation',
          errorCode: 'STORAGE_API_DISABLED',
          httpStatus: 403,
          detail: bodyText,
          checkedAt: nowIso,
          bucket,
        };
      }
      if (lowerBody.includes('billing') || lowerBody.includes('spark') || lowerBody.includes('blaze') || lowerBody.includes('upgrade')) {
        return {
          available: false,
          state: 'needs_activation',
          errorCode: 'STORAGE_SPARK_PLAN_REQUIRED',
          httpStatus: 403,
          detail: bodyText,
          checkedAt: nowIso,
          bucket,
        };
      }
      return { available: true, state: 'available', httpStatus: 403, checkedAt: nowIso, bucket };
    }
    if (res.status === 402 || res.status === 412) {
      return {
        available: false,
        state: 'needs_activation',
        errorCode: 'STORAGE_SPARK_PLAN_REQUIRED',
        httpStatus: res.status,
        detail: bodyText,
        checkedAt: nowIso,
        bucket,
      };
    }
    if (res.status === 404) {
      return {
        available: false,
        state: 'needs_activation',
        errorCode: 'STORAGE_UNAVAILABLE',
        httpStatus: 404,
        detail: bodyText || 'bucket-not-found (404)',
        checkedAt: nowIso,
        bucket,
      };
    }
    if (res.status >= 500) {
      return {
        available: false,
        state: 'temporarily_unavailable',
        errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE',
        httpStatus: res.status,
        detail: bodyText,
        checkedAt: nowIso,
        bucket,
      };
    }
    return { available: true, state: 'available', httpStatus: res.status, checkedAt: nowIso, bucket };
  } catch (err: any) {
    return {
      available: false,
      state: 'temporarily_unavailable',
      errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE',
      detail: err instanceof Error ? err.message : String(err || ''),
      checkedAt: nowIso,
      bucket,
    };
  } finally {
    if (legacyTimer) clearTimeout(legacyTimer);
  }
}

export interface PendingPhotoReconciliationResult {
  action: 'none' | 'keep' | 'update' | 'clear_invalid';
  record: PendingPhotoUploadRecord | null;
  showBannerInDiscover: boolean;
  shouldAutoRetry: boolean;
}

/**
 * Reconcilia registos locais pendentes/failed no IndexedDB ao iniciar uma sessão:
 * - Nunca apaga fotografias locais válidas sem confirmação;
 * - Reavalia o estado real do Storage e atualiza mensagens antigas/genéricas;
 * - Impede novas tentativas automáticas quando o serviço necessita de ativação ou falhou repetidamente;
 * - Evita exibir avisos antigos indefinidamente na tela de descoberta.
 */
export function reconcilePendingPhotoOnSessionStart(params: {
  record: PendingPhotoUploadRecord | null;
  currentProfile: Pick<DatingProfile, 'photoUrl' | 'photoStatus' | 'photoUpdatedAt'> | null;
  storageHealth: StorageAvailabilityResult | null;
  nowMs?: number;
}): PendingPhotoReconciliationResult {
  const { record, storageHealth } = params;
  if (!record) {
    return {
      action: 'none',
      record: null,
      showBannerInDiscover: false,
      shouldAutoRetry: false,
    };
  }

  const hasValidBytes =
    Boolean(record.bytes) &&
    record.byteSize > 0 &&
    (record.bytes instanceof ArrayBuffer
      ? record.bytes.byteLength > 0
      : ArrayBuffer.isView(record.bytes as unknown) &&
        (record.bytes as unknown as ArrayBufferView).byteLength > 0);

  if (!hasValidBytes) {
    return {
      action: 'clear_invalid',
      record: null,
      showBannerInDiscover: false,
      shouldAutoRetry: false,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const prevRefTimeMs = Date.parse(record.updatedAt || record.createdAt || nowIso);
  const ageMs = Number.isFinite(prevRefTimeMs) ? Math.max(0, nowMs - prevRefTimeMs) : 0;
  const isStaleNotice = ageMs > STALE_FAILED_PHOTO_BANNER_MS;
  const provenNeedsActivation = isStorageProvenUnavailable(storageHealth);

  // 1. Upload que ficou interrompido em 'uploading' após recarregamento
  if (record.status === 'uploading') {
    if (provenNeedsActivation) {
      const updated: PendingPhotoUploadRecord = {
        ...record,
        status: 'failed',
        errorCode: storageHealth!.errorCode || 'STORAGE_UNAVAILABLE',
        errorMessage: null,
        bannerDismissedAt: null,
        lastCheckedAt: nowIso,
        updatedAt: nowIso,
      };
      return {
        action: 'update',
        record: updated,
        showBannerInDiscover: true,
        shouldAutoRetry: false,
      };
    }

    if (
      storageHealth &&
      (storageHealth.state === 'offline' ||
        storageHealth.state === 'temporarily_unavailable' ||
        storageHealth.state === 'quota_exceeded')
    ) {
      const updated: PendingPhotoUploadRecord = {
        ...record,
        status: 'failed',
        errorCode: storageHealth.errorCode || 'NETWORK_OFFLINE',
        errorMessage: null,
        lastCheckedAt: nowIso,
        updatedAt: nowIso,
      };
      return {
        action: 'update',
        record: updated,
        showBannerInDiscover: !record.bannerDismissedAt,
        shouldAutoRetry: false,
      };
    }

    const updated: PendingPhotoUploadRecord = {
      ...record,
      status: 'pending',
      errorCode: null,
      errorMessage: null,
      lastCheckedAt: nowIso,
      updatedAt: nowIso,
    };
    return {
      action: 'update',
      record: updated,
      showBannerInDiscover: !record.bannerDismissedAt,
      shouldAutoRetry: true,
    };
  }

  // 2. Registo em estado 'pending'
  if (record.status === 'pending') {
    if (provenNeedsActivation || storageHealth?.state === 'quota_exceeded') {
      const updated: PendingPhotoUploadRecord = {
        ...record,
        status: 'failed',
        errorCode: storageHealth!.errorCode || 'STORAGE_UNAVAILABLE',
        errorMessage: null,
        bannerDismissedAt: null,
        lastCheckedAt: nowIso,
        updatedAt: nowIso,
      };
      return {
        action: 'update',
        record: updated,
        showBannerInDiscover: true,
        shouldAutoRetry: false,
      };
    }

    if (
      storageHealth &&
      (storageHealth.state === 'offline' || storageHealth.state === 'temporarily_unavailable')
    ) {
      return {
        action: 'keep',
        record,
        showBannerInDiscover: !record.bannerDismissedAt,
        shouldAutoRetry: false,
      };
    }

    return {
      action: 'keep',
      record,
      showBannerInDiscover: !record.bannerDismissedAt,
      shouldAutoRetry: (record.attemptCount || 0) < 3,
    };
  }

  // 3. Registo antigo em estado 'failed'
  if (provenNeedsActivation || storageHealth?.state === 'quota_exceeded') {
    const nextCode = storageHealth!.errorCode || 'STORAGE_UNAVAILABLE';
    const codeUpgraded = record.errorCode !== nextCode || Boolean(record.errorMessage);
    const updated: PendingPhotoUploadRecord = {
      ...record,
      status: 'failed',
      errorCode: nextCode,
      errorMessage: null,
      bannerDismissedAt: record.errorCode !== nextCode ? null : record.bannerDismissedAt ?? null,
      lastCheckedAt: nowIso,
      updatedAt: record.errorCode !== nextCode ? nowIso : record.updatedAt,
    };
    const showBanner =
      record.errorCode !== nextCode ? true : !record.bannerDismissedAt && !isStaleNotice;
    return {
      action: codeUpgraded ? 'update' : 'keep',
      record: updated,
      showBannerInDiscover: showBanner,
      shouldAutoRetry: false,
    };
  }

  // Storage agora está acessível: limpa falhas transitórias/antigas obsoletas para permitir nova tentativa limpa sem apagar a foto
  if (storageHealth?.available) {
    const wasTransientOrLegacy =
      !record.errorCode ||
      record.errorCode === 'STORAGE_UPLOAD_FAILED' ||
      record.errorCode === 'STORAGE_UNAVAILABLE' ||
      record.errorCode === 'STORAGE_SPARK_PLAN_REQUIRED' ||
      record.errorCode === 'STORAGE_API_DISABLED' ||
      record.errorCode === 'STORAGE_QUOTA_EXCEEDED' ||
      record.errorCode === 'STORAGE_TEMPORARILY_UNAVAILABLE' ||
      record.errorCode === 'NETWORK_OFFLINE' ||
      record.errorCode === 'STORAGE_UPLOAD_TIMEOUT' ||
      record.errorCode === 'STORAGE_UPLOAD_ABORTED';

    if (wasTransientOrLegacy) {
      const updated: PendingPhotoUploadRecord = {
        ...record,
        status: 'pending',
        errorCode: null,
        errorMessage: null,
        lastCheckedAt: nowIso,
        updatedAt: nowIso,
      };
      return {
        action: 'update',
        record: updated,
        showBannerInDiscover: !record.bannerDismissedAt && !isStaleNotice,
        shouldAutoRetry: false,
      };
    }
  }

  if (
    storageHealth &&
    (storageHealth.state === 'offline' || storageHealth.state === 'temporarily_unavailable')
  ) {
    const nextCode = storageHealth.errorCode || 'NETWORK_OFFLINE';
    const updated: PendingPhotoUploadRecord = {
      ...record,
      errorCode: nextCode,
      errorMessage: null,
      lastCheckedAt: nowIso,
    };
    return {
      action: record.errorCode !== nextCode || Boolean(record.errorMessage) ? 'update' : 'keep',
      record: updated,
      showBannerInDiscover: !record.bannerDismissedAt && !isStaleNotice,
      shouldAutoRetry: false,
    };
  }

  const sanitized: PendingPhotoUploadRecord = record.errorMessage
    ? { ...record, errorMessage: null }
    : record;
  return {
    action: record.errorMessage ? 'update' : 'keep',
    record: sanitized,
    showBannerInDiscover: !record.bannerDismissedAt && !isStaleNotice,
    shouldAutoRetry: false,
  };
}

/**
 * Envia a fotografia WebP para a Supabase Edge Function autenticada com Firebase ID Token,
 * gerando caminho versionado `datingPhotos/{uid}/{versionId}.webp` e aplicando bloqueio
 * preventivo aos 850 MB, timeout explícito e zero perda da foto anterior em falha.
 */
export async function uploadDatingPhotoWebP(
  uid: string,
  blob: Blob,
  options: UploadDatingPhotoOptions = {}
): Promise<UploadedDatingPhoto> {
  if (!uid) throw new DatingPhotoError('AUTH_REQUIRED');
  if (!blob || blob.size <= 0) throw new DatingPhotoError('PHOTO_EMPTY');
  if (blob.type !== 'image/webp') throw new DatingPhotoError('PHOTO_WEBP_REQUIRED');
  if (blob.size > DATING_PHOTO_MAX_BYTES) throw new DatingPhotoError('PHOTO_FILE_TOO_LARGE');

  if (options.signal?.aborted) {
    throw new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new DatingPhotoError('NETWORK_OFFLINE');
  }

  const endpoint = getPhotoStorageEndpoint(options.endpointOverride);
  if (!endpoint) {
    throw new DatingPhotoError('STORAGE_UNAVAILABLE', 'photo-endpoint-unconfigured');
  }

  // Sonda prévia anti-loop e guardião de quota (850 MB)
  const preCheck = await probeFirebaseStorageAvailability({
    endpointOverride: endpoint,
    fetchImpl: options.fetchImpl,
  });
  if (preCheck.state === 'offline') {
    throw new DatingPhotoError('NETWORK_OFFLINE', preCheck.detail);
  }
  if (preCheck.state === 'quota_exceeded' || preCheck.errorCode === 'STORAGE_QUOTA_EXCEEDED') {
    throw new DatingPhotoError('STORAGE_QUOTA_EXCEEDED', preCheck.detail);
  }
  if (isStorageProvenUnavailable(preCheck) || preCheck.state === 'temporarily_unavailable') {
    throw new DatingPhotoError(preCheck.errorCode || 'STORAGE_UNAVAILABLE', preCheck.detail);
  }

  let idToken = options.idToken || null;
  if (!idToken) {
    if (!getFirebaseApp()) {
      await initFirebase().catch(() => {});
    }
    const auth = getFirebaseAuth();
    idToken = auth?.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
  }
  if (!idToken) {
    throw new DatingPhotoError('AUTH_REQUIRED');
  }

  const fetchFn = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchFn) {
    throw new DatingPhotoError('STORAGE_UNAVAILABLE', 'fetch-unavailable');
  }

  const timeoutMs = Math.max(1_000, options.timeoutMs ?? DATING_PHOTO_UPLOAD_TIMEOUT_MS);
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  let aborted = false;

  const onExternalAbort = () => {
    aborted = true;
    controller?.abort();
  };
  if (options.signal) {
    if (options.signal.aborted) {
      throw new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller?.abort();
  }, timeoutMs);

  try {
    options.onProgress?.(20);
    const form = new FormData();
    form.append('uid', uid);
    form.append('file', blob, 'avatar.webp');

    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      body: form,
      signal: controller?.signal,
    });

    options.onProgress?.(85);
    const rawText = await res.text().catch(() => '');
    let payload: any = null;
    try {
      payload = rawText ? JSON.parse(rawText) : null;
    } catch {
      payload = null;
    }

    if (!res.ok || !payload?.ok) {
      throw normalizeStorageUploadError(
        {
          code: payload?.errorCode,
          status: res.status,
          serverResponse: rawText,
          message: payload?.detail || payload?.error || `HTTP ${res.status}`,
        },
        { timedOut, aborted }
      );
    }

    const photoUrl = typeof payload.photoUrl === 'string' ? payload.photoUrl.trim() : '';
    const photoPath = typeof payload.photoPath === 'string' ? payload.photoPath.trim() : '';
    const expectedPathRegex = new RegExp(`^datingPhotos/${uid.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}/[a-zA-Z0-9_-]{6,64}\\.webp$`);
    if (!photoUrl.startsWith('https://') || !expectedPathRegex.test(photoPath)) {
      throw new DatingPhotoError('STORAGE_UPLOAD_FAILED', 'Invalid photo response from server');
    }

    options.onProgress?.(100);
    return { photoUrl, photoPath };
  } catch (err) {
    throw normalizeStorageUploadError(err, { timedOut, aborted });
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export interface DeleteDatingPhotoOptions {
  photoPath?: string | null;
  staleOnly?: boolean;
}

export async function deleteDatingPhotoFromStorage(
  uid: string,
  appOverride?: FirebaseApp | null,
  idTokenOverride?: string | null,
  endpointOverride?: string | null,
  fetchImpl?: typeof fetch,
  options?: DeleteDatingPhotoOptions
): Promise<void> {
  if (!uid) return;
  const endpoint = getPhotoStorageEndpoint(endpointOverride);
  if (!endpoint) return;
  const fetchFn = fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchFn) return;

  try {
    let token = idTokenOverride || null;
    if (!token) {
      if (appOverride) {
        const secondaryAuth = getAuth(appOverride);
        token = secondaryAuth.currentUser
          ? await secondaryAuth.currentUser.getIdToken().catch(() => null)
          : null;
      } else {
        if (!getFirebaseApp()) {
          await initFirebase().catch(() => {});
        }
        const auth = getFirebaseAuth();
        token = auth?.currentUser
          ? await auth.currentUser.getIdToken().catch(() => null)
          : null;
      }
    }
    if (!token) return;

    const query = new URLSearchParams();
    if (options?.staleOnly && options?.photoPath) {
      query.set('action', 'photo-stale');
      query.set('photoPath', options.photoPath.trim());
    } else {
      query.set('uid', uid);
      if (options?.photoPath && options.photoPath.trim()) {
        query.set('photoPath', options.photoPath.trim());
      }
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5_000) : undefined;
    try {
      await fetchFn(`${endpoint}?${query.toString()}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller?.signal,
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    // Best-effort cleanup para que Supabase pausado/offline nunca bloqueie remoção de foto, moderação ou Hard Delete
  }
}

/**
 * Purga best-effort de chunks pendentes no relay efémero (`talk2tm-relay`)
 * pertencentes ao utilizador durante Hard Delete da conta.
 */
export async function purgeUserRelayObjects(
  uid: string,
  idTokenOverride?: string | null,
  endpointOverride?: string | null,
  fetchImpl?: typeof fetch
): Promise<void> {
  if (!uid) return;
  const endpoint = getPhotoStorageEndpoint(endpointOverride);
  if (!endpoint) return;
  const fetchFn = fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchFn) return;

  try {
    let token = idTokenOverride || null;
    if (!token) {
      if (!getFirebaseApp()) {
        await initFirebase().catch(() => {});
      }
      const auth = getFirebaseAuth();
      token = auth?.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;
    }
    if (!token) return;

    const query = new URLSearchParams({ action: 'relay-purge-user', uid });
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5_000) : undefined;
    try {
      await fetchFn(`${endpoint}?${query.toString()}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller?.signal,
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    // Best-effort cleanup para nunca bloquear Hard Delete se Supabase estiver offline/pausado
  }
}
