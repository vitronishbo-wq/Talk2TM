import {
  AdaptiveNetworkProfile,
  CapturedMediaOutput,
  CaptureSessionOptions,
  MediaEngineError,
  MediaEngineKind,
} from './types';

export const VIDEO_MIME_PREFERENCES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2', // Melhor compatibilidade cruzada iOS + Android
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
] as const;

export const AUDIO_MIME_PREFERENCES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/webm',
  'audio/mp4',
] as const;

export function negotiateVideoCaptureMimeType(
  isTypeSupportedFn: (mime: string) => boolean = defaultIsMediaRecorderTypeSupported
): string | null {
  for (const mime of VIDEO_MIME_PREFERENCES) {
    if (isTypeSupportedFn(mime)) return mime;
  }
  return null;
}

export function negotiateAudioCaptureMimeType(
  isTypeSupportedFn: (mime: string) => boolean = defaultIsMediaRecorderTypeSupported
): string | null {
  for (const mime of AUDIO_MIME_PREFERENCES) {
    if (isTypeSupportedFn(mime)) return mime;
  }
  return null;
}

function defaultIsMediaRecorderTypeSupported(mime: string): boolean {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return false;
  }
  try {
    return MediaRecorder.isTypeSupported(mime);
  } catch {
    return false;
  }
}

export interface NetworkConnectionLike {
  effectiveType?: string;
  saveData?: boolean;
  downlink?: number;
}

export function detectAdaptiveNetworkProfile(
  connectionOverride?: NetworkConnectionLike | null
): AdaptiveNetworkProfile {
  const navConn: NetworkConnectionLike | undefined =
    connectionOverride ??
    (typeof navigator !== 'undefined' ? (navigator as any).connection : undefined);

  const effectiveType = String(navConn?.effectiveType || '4g').toLowerCase();
  const saveData = Boolean(navConn?.saveData);

  if (saveData || effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g') {
    return {
      tier: 'economy',
      effectiveType,
      saveData,
      maxPhotoDimension: 560,
      maxPhotoBytes: 120 * 1024,
      targetVideoBitsPerSecond: 380_000,
      targetAudioBitsPerSecond: 20_000,
      preferredChunkSize: 32 * 1024,
    };
  }

  if (typeof navConn?.downlink === 'number' && navConn.downlink >= 8) {
    return {
      tier: 'p2p_hd',
      effectiveType,
      saveData,
      maxPhotoDimension: 720,
      maxPhotoBytes: 240 * 1024,
      targetVideoBitsPerSecond: 1_100_000,
      targetAudioBitsPerSecond: 36_000,
      preferredChunkSize: 64 * 1024,
    };
  }

  return {
    tier: 'balanced',
    effectiveType,
    saveData,
    maxPhotoDimension: 720,
    maxPhotoBytes: 180 * 1024,
    targetVideoBitsPerSecond: 680_000,
    targetAudioBitsPerSecond: 24_000,
    preferredChunkSize: 64 * 1024,
  };
}

export interface ActiveCaptureHandle {
  stop: () => Promise<CapturedMediaOutput>;
  cancel: () => void;
  getElapsedMs: () => number;
  getCollectedBytes: () => number;
}

/**
 * Gravação nativa streaming via MediaRecorder recolhendo blocos incrementais (sem esperar o fim para fragmentar)
 * com trava estrita de duração máxima e limite de bytes para não sobrecarregar RAM.
 */
export function startLiveMediaCaptureSession(
  stream: MediaStream,
  options: CaptureSessionOptions
): ActiveCaptureHandle {
  if (typeof MediaRecorder === 'undefined') {
    throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'MediaRecorder unavailable');
  }

  if (options.kind === 'photo_frame') {
    throw new MediaEngineError(
      'INVALID_MEDIA_INPUT',
      'Use captureLiveVideoFrameToWebP for single live photo snapshots'
    );
  }

  const profile = detectAdaptiveNetworkProfile();
  const isVideo = options.kind === 'video';
  const mimeType =
    (isVideo ? negotiateVideoCaptureMimeType() : negotiateAudioCaptureMimeType()) ||
    (isVideo ? 'video/webm' : 'audio/webm');

  const maxDurationMs = Math.max(1000, Math.round((options.maxDurationSec ?? (isVideo ? 15 : 60)) * 1000));
  const maxBytes = Math.max(32 * 1024, options.maxBytes ?? (isVideo ? 12 * 1024 * 1024 : 2 * 1024 * 1024));
  const timesliceMs = Math.max(250, Math.min(1500, options.chunkTimesliceMs ?? 500));

  const recorderOptions: MediaRecorderOptions = { mimeType };
  if (isVideo) {
    recorderOptions.videoBitsPerSecond = options.videoBitsPerSecond ?? profile.targetVideoBitsPerSecond;
    recorderOptions.audioBitsPerSecond = options.audioBitsPerSecond ?? profile.targetAudioBitsPerSecond;
  } else {
    recorderOptions.audioBitsPerSecond = options.audioBitsPerSecond ?? profile.targetAudioBitsPerSecond;
  }

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, recorderOptions);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const chunks: Blob[] = [];
  let collectedBytes = 0;
  const startedAtMs = Date.now();
  let cancelled = false;
  let stopped = false;

  let resolveStop: ((res: CapturedMediaOutput) => void) | null = null;
  let rejectStop: ((err: Error) => void) | null = null;

  const stopPromise = new Promise<CapturedMediaOutput>((res, rej) => {
    resolveStop = res;
    rejectStop = rej;
  });

  const maxTimer = setTimeout(() => {
    if (!stopped && recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        // ignora se já encerrou
      }
    }
  }, maxDurationMs);

  const tickTimer = options.onTick
    ? setInterval(() => {
        options.onTick?.(Date.now() - startedAtMs, collectedBytes);
      }, 250)
    : null;

  const cleanupTimers = () => {
    clearTimeout(maxTimer);
    if (tickTimer) clearInterval(tickTimer);
  };

  recorder.ondataavailable = (ev: BlobEvent) => {
    if (cancelled || !ev.data || ev.data.size <= 0) return;
    if (collectedBytes + ev.data.size > maxBytes) {
      if (recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch {
          // ignora
        }
      }
      return;
    }
    chunks.push(ev.data);
    collectedBytes += ev.data.size;
    options.onTick?.(Date.now() - startedAtMs, collectedBytes);
  };

  recorder.onerror = () => {
    cleanupTimers();
    stopped = true;
    rejectStop?.(new MediaEngineError('CAPTURE_PERMISSION_DENIED', 'MediaRecorder error'));
  };

  recorder.onstop = () => {
    cleanupTimers();
    stopped = true;
    if (cancelled) {
      rejectStop?.(new MediaEngineError('TRANSFER_ABORTED', 'Capture cancelled'));
      return;
    }
    const finalMime = recorder.mimeType || mimeType;
    const blob = new Blob(chunks, { type: finalMime });
    const output: CapturedMediaOutput = {
      blob,
      mimeType: finalMime,
      byteSize: blob.size,
      kind: isVideo ? 'video' : 'audio',
      captureSource: isVideo ? 'live_camera' : 'microphone',
      durationMs: Math.max(250, Date.now() - startedAtMs),
    };
    options.onAutoStopped?.(output);
    resolveStop?.(output);
  };

  recorder.start(timesliceMs);

  return {
    stop: async () => {
      if (!stopped && recorder.state === 'recording') {
        recorder.stop();
      }
      return await stopPromise;
    },
    cancel: () => {
      cancelled = true;
      cleanupTimers();
      if (recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch {
          // ignora
        }
      }
    },
    getElapsedMs: () => Date.now() - startedAtMs,
    getCollectedBytes: () => collectedBytes,
  };
}

export async function captureLiveVideoFrameToWebP(
  videoEl: HTMLVideoElement,
  quality = 0.8
): Promise<CapturedMediaOutput> {
  if (typeof document === 'undefined' || !videoEl.videoWidth || !videoEl.videoHeight) {
    throw new MediaEngineError('CAPTURE_NOT_ACTIVE', 'Video element has no active camera frame');
  }
  const canvas = document.createElement('canvas');
  canvas.width = videoEl.videoWidth;
  canvas.height = videoEl.videoHeight;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'Canvas 2D unavailable');
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', quality)
    );
    if (!blob || blob.size <= 0) {
      throw new MediaEngineError('INVALID_MEDIA_INPUT', 'Failed to capture camera snapshot');
    }
    return {
      blob,
      mimeType: blob.type || 'image/webp',
      byteSize: blob.size,
      kind: 'photo',
      captureSource: 'live_camera',
      durationMs: 0,
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function inferMediaKindFromMime(mime: string): MediaEngineKind | null {
  const clean = (mime || '').trim().toLowerCase();
  if (clean.startsWith('image/')) return 'photo';
  if (clean.startsWith('video/')) return 'video';
  if (clean.startsWith('audio/')) return 'audio';
  return null;
}
