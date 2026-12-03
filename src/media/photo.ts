import { FirebaseApp } from 'firebase/app';
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { getFirebaseApp, initFirebase } from '../firebase/firestore';

export const DATING_PHOTO_MAX_DIMENSION = 720;
export const DATING_PHOTO_MIN_DIMENSION = 300;
export const DATING_PHOTO_MAX_BYTES = 180 * 1024;
export const DATING_PHOTO_MAX_RAW_BYTES = 25 * 1024 * 1024;
export const DATING_PHOTO_BLUR_MAX_LEN = 700;
export const DATING_PHOTO_UPLOAD_TIMEOUT_MS = 15_000;
export const DATING_PHOTO_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type DatingPhotoErrorCode =
  | 'PHOTO_UNSUPPORTED_TYPE'
  | 'PHOTO_FILE_TOO_LARGE'
  | 'PHOTO_EMPTY'
  | 'PHOTO_WEBP_REQUIRED'
  | 'PHOTO_COMPRESSION_EXCEEDED_LIMIT'
  | 'IMAGE_DECODE_FAILED'
  | 'IMAGE_PROCESSING_UNSUPPORTED'
  | 'CANVAS_UNSUPPORTED'
  | 'WEBP_ENCODE_UNSUPPORTED'
  | 'AUTH_REQUIRED'
  | 'FIREBASE_NOT_INITIALIZED'
  | 'STORAGE_UNAVAILABLE'
  | 'STORAGE_UPLOAD_TIMEOUT'
  | 'STORAGE_UPLOAD_ABORTED'
  | 'STORAGE_PERMISSION_DENIED'
  | 'NETWORK_OFFLINE'
  | 'STORAGE_UPLOAD_FAILED';

export class DatingPhotoError extends Error {
  public readonly code: DatingPhotoErrorCode;

  constructor(code: DatingPhotoErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'DatingPhotoError';
    this.code = code;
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

export function buildDatingPhotoStoragePath(uid: string): string {
  return `datingPhotos/${String(uid || '').trim()}/avatar.webp`;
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

export function normalizeStorageUploadError(
  err: unknown,
  context?: { timedOut?: boolean; aborted?: boolean }
): DatingPhotoError {
  if (err instanceof DatingPhotoError) {
    return err;
  }
  if (context?.aborted) {
    return new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
  }
  if (context?.timedOut) {
    return new DatingPhotoError('STORAGE_UPLOAD_TIMEOUT');
  }

  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const message = err instanceof Error ? err.message : String(err || '');
  const lowerMsg = message.toLowerCase();

  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    lowerMsg.includes('404') ||
    lowerMsg.includes('not found') ||
    lowerMsg.includes('bucket')
  ) {
    return new DatingPhotoError('STORAGE_UNAVAILABLE', message);
  }
  if (
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated' ||
    lowerMsg.includes('permission') ||
    lowerMsg.includes('unauthorized') ||
    lowerMsg.includes('403')
  ) {
    return new DatingPhotoError('STORAGE_PERMISSION_DENIED', message);
  }
  if (code === 'storage/retry-limit-exceeded' || lowerMsg.includes('timeout')) {
    return new DatingPhotoError('STORAGE_UPLOAD_TIMEOUT', message);
  }
  if (code === 'storage/canceled') {
    return new DatingPhotoError('STORAGE_UPLOAD_ABORTED', message);
  }
  if (
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    lowerMsg.includes('offline') ||
    lowerMsg.includes('network') ||
    lowerMsg.includes('failed to fetch')
  ) {
    return new DatingPhotoError('NETWORK_OFFLINE', message);
  }
  return new DatingPhotoError('STORAGE_UPLOAD_FAILED', message);
}

/**
 * Envia a fotografia WebP para o caminho determinístico `datingPhotos/{uid}/avatar.webp`
 * com limite rígido de retry e timeout explícito, evitando bloqueios de 10 minutos do SDK.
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

  if (!getFirebaseApp()) {
    await initFirebase();
  }
  const app = getFirebaseApp();
  if (!app) throw new DatingPhotoError('FIREBASE_NOT_INITIALIZED');

  const timeoutMs = Math.max(1_000, options.timeoutMs ?? DATING_PHOTO_UPLOAD_TIMEOUT_MS);
  const startedAt = Date.now();
  const photoPath = buildDatingPhotoStoragePath(uid);
  const storage = getStorage(app);
  // Evita retries internos de 10 minutos do SDK padrão do Firebase Storage
  storage.maxUploadRetryTime = Math.min(timeoutMs, 10_000);
  storage.maxOperationRetryTime = Math.min(timeoutMs, 10_000);

  const storageRef = ref(storage, photoPath);
  const task = uploadBytesResumable(storageRef, blob, {
    contentType: 'image/webp',
    cacheControl: 'public, max-age=3600',
  });

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let aborted = false;

    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      aborted = true;
      try {
        task.cancel();
      } catch {
        // ignora
      }
      settled = true;
      cleanup();
      reject(new DatingPhotoError('STORAGE_UPLOAD_ABORTED'));
    };

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      try {
        task.cancel();
      } catch {
        // ignora
      }
      settled = true;
      cleanup();
      reject(new DatingPhotoError('STORAGE_UPLOAD_TIMEOUT'));
    }, timeoutMs);

    task.on(
      'state_changed',
      (snap) => {
        if (settled || !options.onProgress || !snap.totalBytes) return;
        const pct = Math.min(99, Math.max(1, Math.round((snap.bytesTransferred / snap.totalBytes) * 100)));
        options.onProgress(pct);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(normalizeStorageUploadError(err, { timedOut, aborted }));
      },
      () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      }
    );
  });

  if (options.signal?.aborted) {
    throw new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
  }

  const remainingMs = Math.max(1_500, timeoutMs - (Date.now() - startedAt));
  let urlTimer: ReturnType<typeof setTimeout> | undefined;
  let onUrlAbort: (() => void) | undefined;
  try {
    const photoUrl = await Promise.race([
      getDownloadURL(storageRef),
      new Promise<never>((_, reject) => {
        urlTimer = setTimeout(() => reject(new DatingPhotoError('STORAGE_UPLOAD_TIMEOUT')), remainingMs);
        if (options.signal) {
          onUrlAbort = () => reject(new DatingPhotoError('STORAGE_UPLOAD_ABORTED'));
          if (options.signal.aborted) {
            onUrlAbort();
          } else {
            options.signal.addEventListener('abort', onUrlAbort, { once: true });
          }
        }
      }),
    ]);
    options.onProgress?.(100);
    return { photoUrl, photoPath };
  } catch (err) {
    throw normalizeStorageUploadError(err, { aborted: options.signal?.aborted });
  } finally {
    if (urlTimer) clearTimeout(urlTimer);
    if (onUrlAbort && options.signal) {
      options.signal.removeEventListener('abort', onUrlAbort);
    }
  }
}

export async function deleteDatingPhotoFromStorage(
  uid: string,
  appOverride?: FirebaseApp | null
): Promise<void> {
  if (!uid) return;
  try {
    let app = appOverride ?? getFirebaseApp();
    if (!app) {
      await initFirebase();
      app = getFirebaseApp();
    }
    if (!app) return;
    const storage = getStorage(app);
    storage.maxOperationRetryTime = 5_000;
    const storageRef = ref(storage, buildDatingPhotoStoragePath(uid));
    await deleteObject(storageRef);
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'storage/object-not-found') return;
    // Best-effort cleanup so missing Storage setup never blocks profile removal/Hard Delete
  }
}
