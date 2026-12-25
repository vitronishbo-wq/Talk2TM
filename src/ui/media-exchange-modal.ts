import { t, TranslationKey } from '../i18n';
import {
  ActiveCaptureHandle,
  captureLiveVideoFrameToWebP,
  MediaEngineError,
  MediaEngineKind,
  ProcessedMediaAsset,
  processMediaForExchange,
  PROFILE_MICRO_MEDIA_MAX_DURATION_SEC,
  startLiveMediaCaptureSession,
  TransferProgressEvent,
  VaultManifestRecord,
} from '../media/engine';

export type MediaComposerMode = 'photo' | 'audio' | 'video' | 'gallery';

export interface MediaComposerOpenOptions {
  context: 'chat' | 'pre_match';
  targetName: string;
  initialMode?: MediaComposerMode;
  allowedModes?: MediaComposerMode[];
  allowViewOnce?: boolean;
  maxDurationSec?: number;
  maxBytesByKind?: { audio?: number; video?: number };
  titleOverride?: string;
  subtitleOverride?: string;
  submitLabel?: string;
  onSend: (params: {
    asset: ProcessedMediaAsset;
    viewOnce: boolean;
    onProgress: (ev: TransferProgressEvent) => void;
    signal: AbortSignal;
  }) => Promise<void>;
}

export interface MediaLightboxOpenOptions {
  manifest: VaultManifestRecord;
  senderName: string;
  allowDelete?: boolean;
  onLoadBlob: (
    transferId: string,
    consumeViewOnce: boolean
  ) => Promise<{ blob: Blob; manifest: VaultManifestRecord }>;
  onViewOnceConsumed?: (transferId: string) => void;
  onDelete?: (transferId: string) => Promise<void>;
}

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function formatDurationClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatCaptureSourceLabel(source: VaultManifestRecord['captureSource']): string {
  if (source === 'live_camera') return t('media.sourceLiveCamera');
  if (source === 'microphone') return t('media.sourceMicrophone');
  return t('media.sourceGallery');
}

export class MediaCaptureComposerModal {
  public readonly rootEl: HTMLElement;
  private readonly boxEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly modeTabsEl: HTMLElement;
  private readonly modeBtns = new Map<MediaComposerMode, HTMLButtonElement>();
  private readonly stageEl: HTMLElement;
  private readonly liveVideoEl: HTMLVideoElement;
  private readonly previewContainerEl: HTMLElement;
  private readonly stageHintEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly controlsRowEl: HTMLElement;
  private readonly primaryDeviceBtnEl: HTMLButtonElement;
  private readonly flipCameraBtnEl: HTMLButtonElement;
  private readonly retakeBtnEl: HTMLButtonElement;
  private readonly fileInputEl: HTMLInputElement;
  private readonly metaLineEl: HTMLElement;
  private readonly viewOnceRowEl: HTMLLabelElement;
  private readonly viewOnceCheckEl: HTMLInputElement;
  private readonly viewOnceLabelEl: HTMLSpanElement;
  private readonly progressWrapEl: HTMLElement;
  private readonly progressLabelEl: HTMLElement;
  private readonly progressBarFillEl: HTMLElement;
  private readonly errorEl: HTMLElement;
  private readonly sendBtnEl: HTMLButtonElement;
  private readonly cancelBtnEl: HTMLButtonElement;

  private activeMode: MediaComposerMode = 'photo';
  private facingMode: 'user' | 'environment' = 'user';
  private activeStream: MediaStream | null = null;
  private activeCaptureHandle: ActiveCaptureHandle | null = null;
  private preparedAsset: ProcessedMediaAsset | null = null;
  private previewObjectUrl: string | null = null;
  private currentOptions: MediaComposerOpenOptions | null = null;
  private sendAbortCtrl: AbortController | null = null;
  private isSending = false;

  constructor(container: HTMLElement) {
    this.rootEl = document.createElement('div');
    this.rootEl.id = 'ttm-media-composer-modal';
    this.rootEl.className = 'ttm-modal-backdrop';
    this.rootEl.style.display = 'none';
    this.rootEl.addEventListener('click', (e) => {
      if (e.target === this.rootEl && !this.isSending) {
        this.close();
      }
    });

    this.boxEl = document.createElement('div');
    this.boxEl.className = 'ttm-modal-box ttm-commercial-sheet ttm-media-composer-box';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'ttm-sheet-title';
    this.titleEl.textContent = t('media.composerTitle');

    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'ttm-field-hint';

    this.modeTabsEl = document.createElement('div');
    this.modeTabsEl.className = 'ttm-segmented-tabs ttm-media-mode-tabs';

    const modes: Array<{ mode: MediaComposerMode; labelKey: TranslationKey }> = [
      { mode: 'photo', labelKey: 'media.modePhoto' },
      { mode: 'audio', labelKey: 'media.modeVoice' },
      { mode: 'video', labelKey: 'media.modeClip' },
      { mode: 'gallery', labelKey: 'media.modeFile' },
    ];
    for (const item of modes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ttm-segmented-btn';
      btn.textContent = t(item.labelKey);
      btn.addEventListener('click', () => {
        if (this.isSending) return;
        this.switchMode(item.mode);
      });
      this.modeBtns.set(item.mode, btn);
      this.modeTabsEl.appendChild(btn);
    }

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'ttm-media-stage';

    this.liveVideoEl = document.createElement('video');
    this.liveVideoEl.className = 'ttm-media-live-video';
    this.liveVideoEl.autoplay = true;
    this.liveVideoEl.playsInline = true;
    this.liveVideoEl.muted = true;
    this.liveVideoEl.style.display = 'none';

    this.previewContainerEl = document.createElement('div');
    this.previewContainerEl.className = 'ttm-media-preview-slot';
    this.previewContainerEl.style.display = 'none';

    this.stageHintEl = document.createElement('div');
    this.stageHintEl.className = 'ttm-media-stage-hint';

    this.timerEl = document.createElement('div');
    this.timerEl.className = 'ttm-media-timer';
    this.timerEl.style.display = 'none';

    this.stageEl.appendChild(this.liveVideoEl);
    this.stageEl.appendChild(this.previewContainerEl);
    this.stageEl.appendChild(this.stageHintEl);
    this.stageEl.appendChild(this.timerEl);

    this.fileInputEl = document.createElement('input');
    this.fileInputEl.type = 'file';
    this.fileInputEl.accept = 'image/*,audio/*,video/*';
    this.fileInputEl.style.display = 'none';
    this.fileInputEl.addEventListener('change', () => {
      const file = this.fileInputEl.files?.[0];
      if (file) {
        void this.handlePickedFile(file);
      }
      this.fileInputEl.value = '';
    });

    this.controlsRowEl = document.createElement('div');
    this.controlsRowEl.className = 'ttm-media-controls-row';

    this.primaryDeviceBtnEl = document.createElement('button');
    this.primaryDeviceBtnEl.type = 'button';
    this.primaryDeviceBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.primaryDeviceBtnEl.addEventListener('click', () => {
      void this.handlePrimaryDeviceAction();
    });

    this.flipCameraBtnEl = document.createElement('button');
    this.flipCameraBtnEl.type = 'button';
    this.flipCameraBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-media-flip-btn';
    this.flipCameraBtnEl.textContent = t('media.flipCameraBtn');
    this.flipCameraBtnEl.style.display = 'none';
    this.flipCameraBtnEl.addEventListener('click', () => {
      this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
      if (this.activeStream && !this.activeCaptureHandle) {
        void this.startCameraStream(false);
      }
    });

    this.retakeBtnEl = document.createElement('button');
    this.retakeBtnEl.type = 'button';
    this.retakeBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.retakeBtnEl.textContent = t('media.retakeBtn');
    this.retakeBtnEl.style.display = 'none';
    this.retakeBtnEl.addEventListener('click', () => {
      this.clearPreparedPreview();
      this.syncControlsUi();
    });

    this.controlsRowEl.appendChild(this.primaryDeviceBtnEl);
    this.controlsRowEl.appendChild(this.flipCameraBtnEl);
    this.controlsRowEl.appendChild(this.retakeBtnEl);

    this.metaLineEl = document.createElement('div');
    this.metaLineEl.className = 'ttm-media-meta-line';
    this.metaLineEl.style.display = 'none';

    this.viewOnceRowEl = document.createElement('label');
    this.viewOnceRowEl.className = 'ttm-privacy-check-row ttm-media-viewonce-row';
    this.viewOnceCheckEl = document.createElement('input');
    this.viewOnceCheckEl.type = 'checkbox';
    this.viewOnceCheckEl.checked = false;
    this.viewOnceLabelEl = document.createElement('span');
    this.viewOnceLabelEl.textContent = t('media.viewOnceToggle');
    this.viewOnceRowEl.appendChild(this.viewOnceCheckEl);
    this.viewOnceRowEl.appendChild(this.viewOnceLabelEl);

    this.progressWrapEl = document.createElement('div');
    this.progressWrapEl.className = 'ttm-media-progress-wrap';
    this.progressWrapEl.style.display = 'none';
    this.progressLabelEl = document.createElement('div');
    this.progressLabelEl.className = 'ttm-field-hint';
    const track = document.createElement('div');
    track.className = 'ttm-media-progress-track';
    this.progressBarFillEl = document.createElement('div');
    this.progressBarFillEl.className = 'ttm-media-progress-fill';
    track.appendChild(this.progressBarFillEl);
    this.progressWrapEl.appendChild(this.progressLabelEl);
    this.progressWrapEl.appendChild(track);

    this.errorEl = document.createElement('div');
    this.errorEl.className = 'ttm-connect-feedback is-error';
    this.errorEl.style.display = 'none';

    const actionsEl = document.createElement('div');
    actionsEl.className = 'ttm-profile-sheet-primary-row';

    this.sendBtnEl = document.createElement('button');
    this.sendBtnEl.id = 'ttm-media-send-btn';
    this.sendBtnEl.type = 'button';
    this.sendBtnEl.className = 'ttm-btn ttm-btn-primary';
    this.sendBtnEl.textContent = t('media.sendBtn');
    this.sendBtnEl.disabled = true;
    this.sendBtnEl.addEventListener('click', () => {
      void this.handleSendClick();
    });

    this.cancelBtnEl = document.createElement('button');
    this.cancelBtnEl.id = 'ttm-media-cancel-btn';
    this.cancelBtnEl.type = 'button';
    this.cancelBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.cancelBtnEl.textContent = t('common.cancel');
    this.cancelBtnEl.addEventListener('click', () => {
      if (this.isSending) {
        this.sendAbortCtrl?.abort();
      } else {
        this.close();
      }
    });

    actionsEl.appendChild(this.sendBtnEl);
    actionsEl.appendChild(this.cancelBtnEl);

    this.boxEl.appendChild(this.titleEl);
    this.boxEl.appendChild(this.subtitleEl);
    this.boxEl.appendChild(this.modeTabsEl);
    this.boxEl.appendChild(this.stageEl);
    this.boxEl.appendChild(this.fileInputEl);
    this.boxEl.appendChild(this.controlsRowEl);
    this.boxEl.appendChild(this.metaLineEl);
    this.boxEl.appendChild(this.viewOnceRowEl);
    this.boxEl.appendChild(this.progressWrapEl);
    this.boxEl.appendChild(this.errorEl);
    this.boxEl.appendChild(actionsEl);
    this.rootEl.appendChild(this.boxEl);

    container.appendChild(this.rootEl);
  }

  public refreshLocale(): void {
    this.titleEl.textContent = t('media.composerTitle');
    this.modeBtns.get('photo')!.textContent = t('media.modePhoto');
    this.modeBtns.get('audio')!.textContent = t('media.modeVoice');
    this.modeBtns.get('video')!.textContent = t('media.modeClip');
    this.modeBtns.get('gallery')!.textContent = t('media.modeFile');
    this.flipCameraBtnEl.textContent = t('media.flipCameraBtn');
    this.retakeBtnEl.textContent = t('media.retakeBtn');
    this.viewOnceLabelEl.textContent = t('media.viewOnceToggle');
    this.sendBtnEl.textContent = this.isSending ? t('media.sendingBtn') : t('media.sendBtn');
    this.cancelBtnEl.textContent = t('common.cancel');
    if (this.currentOptions) {
      this.subtitleEl.textContent = t('media.composerTarget', {
        name: this.currentOptions.targetName,
      });
    }
    this.syncControlsUi();
  }

  public open(opts: MediaComposerOpenOptions): void {
    this.stopHardwareAndReset();
    this.currentOptions = opts;
    this.isSending = false;
    this.viewOnceCheckEl.checked = opts.allowViewOnce === false ? false : opts.context === 'pre_match';
    this.viewOnceRowEl.style.display = opts.allowViewOnce === false ? 'none' : 'flex';
    this.titleEl.textContent = opts.titleOverride || t('media.composerTitle');
    this.subtitleEl.textContent = opts.subtitleOverride || t('media.composerTarget', { name: opts.targetName });
    this.sendBtnEl.textContent = opts.submitLabel || t('media.sendBtn');
    const allowed = opts.allowedModes && opts.allowedModes.length > 0 ? new Set(opts.allowedModes) : null;
    for (const [m, btn] of this.modeBtns.entries()) {
      btn.style.display = !allowed || allowed.has(m) ? 'inline-flex' : 'none';
    }
    this.modeTabsEl.style.display = allowed && allowed.size <= 1 ? 'none' : 'flex';
    this.errorEl.style.display = 'none';
    this.errorEl.textContent = '';
    this.progressWrapEl.style.display = 'none';
    this.progressBarFillEl.style.width = '0%';
    this.rootEl.style.display = 'flex';
    this.switchMode(opts.initialMode || opts.allowedModes?.[0] || 'photo');
  }

  public close(): void {
    this.sendAbortCtrl?.abort();
    this.sendAbortCtrl = null;
    this.stopHardwareAndReset();
    this.currentOptions = null;
    this.isSending = false;
    this.rootEl.style.display = 'none';
  }

  private stopHardwareAndReset(): void {
    if (this.activeCaptureHandle) {
      try {
        this.activeCaptureHandle.cancel();
      } catch {
        // ignora
      }
      this.activeCaptureHandle = null;
    }
    if (this.activeStream) {
      this.activeStream.getTracks().forEach((tr) => {
        try {
          tr.stop();
        } catch {
          // ignora
        }
      });
      this.activeStream = null;
    }
    this.liveVideoEl.srcObject = null;
    this.liveVideoEl.style.display = 'none';
    this.timerEl.style.display = 'none';
    this.clearPreparedPreview();
  }

  private clearPreparedPreview(): void {
    this.preparedAsset = null;
    if (this.previewObjectUrl) {
      URL.revokeObjectURL(this.previewObjectUrl);
      this.previewObjectUrl = null;
    }
    this.previewContainerEl.innerHTML = '';
    this.previewContainerEl.style.display = 'none';
    this.metaLineEl.style.display = 'none';
    this.metaLineEl.textContent = '';
    this.sendBtnEl.disabled = true;
  }

  private switchMode(mode: MediaComposerMode): void {
    this.stopHardwareAndReset();
    this.activeMode = mode;
    this.errorEl.style.display = 'none';
    this.errorEl.textContent = '';
    for (const [m, btn] of this.modeBtns.entries()) {
      btn.classList.toggle('is-active', m === mode);
    }
    this.syncControlsUi();
  }

  private syncControlsUi(): void {
    const hasAsset = Boolean(this.preparedAsset);
    const hasStream = Boolean(this.activeStream);
    const isRecording = Boolean(this.activeCaptureHandle);

    this.retakeBtnEl.style.display = hasAsset ? 'inline-flex' : 'none';
    this.flipCameraBtnEl.style.display =
      !hasAsset && (this.activeMode === 'photo' || this.activeMode === 'video') && !isRecording
        ? 'inline-flex'
        : 'none';

    if (hasAsset) {
      this.stageHintEl.style.display = 'none';
      this.primaryDeviceBtnEl.style.display = 'none';
      this.sendBtnEl.disabled = this.isSending;
      return;
    }

    this.primaryDeviceBtnEl.style.display = 'inline-flex';
    this.sendBtnEl.disabled = true;

    if (this.activeMode === 'photo') {
      this.stageHintEl.style.display = hasStream ? 'none' : 'block';
      this.stageHintEl.textContent = t('media.hintLivePhoto');
      this.primaryDeviceBtnEl.textContent = hasStream
        ? t('media.snapPhotoBtn')
        : t('media.openCameraBtn');
    } else if (this.activeMode === 'audio') {
      this.stageHintEl.style.display = 'block';
      this.stageHintEl.textContent = isRecording
        ? t('media.recordingVoiceHint')
        : t('media.hintVoiceNote');
      this.primaryDeviceBtnEl.textContent = isRecording
        ? t('media.stopRecordBtn')
        : t('media.startVoiceBtn');
    } else if (this.activeMode === 'video') {
      this.stageHintEl.style.display = hasStream ? 'none' : 'block';
      this.stageHintEl.textContent = t('media.hintShortClip');
      this.primaryDeviceBtnEl.textContent = isRecording
        ? t('media.stopRecordBtn')
        : t('media.startClipBtn');
    } else {
      this.stageHintEl.style.display = 'block';
      this.stageHintEl.textContent = t('media.hintFilePicker');
      this.primaryDeviceBtnEl.textContent = t('media.pickFileBtn');
    }
  }

  private async startCameraStream(withAudio: boolean): Promise<MediaStream> {
    if (this.activeStream) {
      this.activeStream.getTracks().forEach((tr) => tr.stop());
      this.activeStream = null;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new MediaEngineError('UNSUPPORTED_CAPABILITY', t('media.cameraUnavailable'));
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: this.facingMode },
      audio: withAudio,
    });
    this.activeStream = stream;
    this.liveVideoEl.srcObject = stream;
    this.liveVideoEl.style.display = 'block';
    void this.liveVideoEl.play().catch(() => {});
    this.syncControlsUi();
    return stream;
  }

  private async handlePrimaryDeviceAction(): Promise<void> {
    this.errorEl.style.display = 'none';
    this.errorEl.textContent = '';

    try {
      if (this.activeMode === 'gallery') {
        this.fileInputEl.click();
        return;
      }

      if (this.activeMode === 'photo') {
        if (!this.activeStream) {
          await this.startCameraStream(false);
          return;
        }
        const captured = await captureLiveVideoFrameToWebP(this.liveVideoEl);
        const asset = await processMediaForExchange({
          input: captured.blob,
          captureSource: 'live_camera',
          context: this.currentOptions?.context || 'chat',
          width: captured.width,
          height: captured.height,
        });
        this.stopHardwareAndReset();
        this.showPreparedAsset(asset);
        return;
      }

      if (this.activeMode === 'audio') {
        if (!this.activeCaptureHandle) {
          if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
            throw new MediaEngineError('UNSUPPORTED_CAPABILITY', t('media.micUnavailable'));
          }
          const maxAudioSec =
            this.currentOptions?.maxDurationSec ??
            (this.currentOptions?.context === 'pre_match' ? PROFILE_MICRO_MEDIA_MAX_DURATION_SEC : 60);
          const clockLimit = `00:${String(maxAudioSec).padStart(2, '0')}`;
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          this.activeStream = stream;
          this.timerEl.style.display = 'block';
          this.timerEl.textContent = `00:00 / ${maxAudioSec >= 60 ? '01:00' : clockLimit}`;
          this.activeCaptureHandle = startLiveMediaCaptureSession(stream, {
            kind: 'audio',
            maxDurationSec: maxAudioSec,
            onTick: (elapsedMs) => {
              this.timerEl.textContent = `${formatDurationClock(elapsedMs)} / ${maxAudioSec >= 60 ? '01:00' : clockLimit}`;
            },
            onAutoStopped: (res) => {
              void this.finishCapturedOutput(res);
            },
          });
          this.syncControlsUi();
        } else {
          const out = await this.activeCaptureHandle.stop();
          await this.finishCapturedOutput(out);
        }
        return;
      }

      if (this.activeMode === 'video') {
        if (!this.activeCaptureHandle) {
          const maxVideoSec =
            this.currentOptions?.maxDurationSec ??
            (this.currentOptions?.context === 'pre_match' ? PROFILE_MICRO_MEDIA_MAX_DURATION_SEC : 12);
          const clockLimit = `00:${String(maxVideoSec).padStart(2, '0')}`;
          const stream = await this.startCameraStream(true);
          this.timerEl.style.display = 'block';
          this.timerEl.textContent = `00:00 / ${clockLimit}`;
          this.activeCaptureHandle = startLiveMediaCaptureSession(stream, {
            kind: 'video',
            maxDurationSec: maxVideoSec,
            onTick: (elapsedMs) => {
              this.timerEl.textContent = `${formatDurationClock(elapsedMs)} / ${clockLimit}`;
            },
            onAutoStopped: (res) => {
              void this.finishCapturedOutput(res);
            },
          });
          this.syncControlsUi();
        } else {
          const out = await this.activeCaptureHandle.stop();
          await this.finishCapturedOutput(out);
        }
      }
    } catch (err: any) {
      this.stopHardwareAndReset();
      this.showComposerError(err?.message || t('media.capturePermissionFailed'));
      this.syncControlsUi();
    }
  }

  private async finishCapturedOutput(output: {
    blob: Blob;
    captureSource: ProcessedMediaAsset['captureSource'];
    durationMs: number;
    width?: number;
    height?: number;
  }): Promise<void> {
    this.activeCaptureHandle = null;
    if (this.activeStream) {
      this.activeStream.getTracks().forEach((tr) => tr.stop());
      this.activeStream = null;
    }
    this.liveVideoEl.srcObject = null;
    this.liveVideoEl.style.display = 'none';
    this.timerEl.style.display = 'none';

    const asset = await processMediaForExchange({
      input: output.blob,
      captureSource: output.captureSource,
      context: this.currentOptions?.context || 'chat',
      durationMs: output.durationMs,
      width: output.width,
      height: output.height,
    });
    this.showPreparedAsset(asset);
  }

  private async handlePickedFile(file: File): Promise<void> {
    this.errorEl.style.display = 'none';
    this.errorEl.textContent = '';
    try {
      const asset = await processMediaForExchange({
        input: file,
        captureSource: 'gallery',
        context: this.currentOptions?.context || 'chat',
      });
      this.showPreparedAsset(asset);
    } catch (err: any) {
      this.showComposerError(err?.message || t('media.invalidFileError'));
    }
  }

  private showPreparedAsset(asset: ProcessedMediaAsset): void {
    this.clearPreparedPreview();
    const maxSec = this.currentOptions?.maxDurationSec;
    if (
      typeof maxSec === 'number' &&
      maxSec > 0 &&
      typeof asset.durationMs === 'number' &&
      asset.durationMs > maxSec * 1000 + 500
    ) {
      this.showComposerError(t('media.profileIntroTooLong'));
      this.syncControlsUi();
      return;
    }
    const maxBytes =
      asset.kind === 'audio'
        ? this.currentOptions?.maxBytesByKind?.audio
        : asset.kind === 'video'
          ? this.currentOptions?.maxBytesByKind?.video
          : undefined;
    if (typeof maxBytes === 'number' && maxBytes > 0 && asset.byteSize > maxBytes) {
      this.showComposerError(t('media.profileIntroTooLarge', { maxKb: Math.round(maxBytes / 1024) }));
      this.syncControlsUi();
      return;
    }

    this.preparedAsset = asset;
    this.previewObjectUrl = URL.createObjectURL(asset.blob);
    this.previewContainerEl.style.display = 'flex';

    if (asset.kind === 'photo') {
      const img = document.createElement('img');
      img.className = 'ttm-media-preview-img';
      img.src = this.previewObjectUrl;
      img.alt = t('media.modePhoto');
      img.referrerPolicy = 'no-referrer';
      this.previewContainerEl.appendChild(img);
    } else if (asset.kind === 'audio') {
      const audio = document.createElement('audio');
      audio.className = 'ttm-media-preview-audio';
      audio.controls = true;
      audio.src = this.previewObjectUrl;
      this.previewContainerEl.appendChild(audio);
    } else {
      const video = document.createElement('video');
      video.className = 'ttm-media-preview-video';
      video.controls = true;
      video.playsInline = true;
      video.src = this.previewObjectUrl;
      this.previewContainerEl.appendChild(video);
    }

    const parts = [
      formatCaptureSourceLabel(asset.captureSource),
      formatBytesCompact(asset.byteSize),
    ];
    if (asset.durationMs && asset.durationMs > 0) {
      parts.push(formatDurationClock(asset.durationMs));
    }
    if (!asset.relayEligible && asset.p2pEligible) {
      parts.push(t('media.p2pOnlyNotice'));
    }
    this.metaLineEl.textContent = parts.join(' · ');
    this.metaLineEl.style.display = 'block';

    this.syncControlsUi();
  }

  private showComposerError(msg: string): void {
    this.errorEl.textContent = msg;
    this.errorEl.style.display = 'block';
  }

  private renderProgress(ev: TransferProgressEvent): void {
    this.progressWrapEl.style.display = 'flex';
    const pct = Math.max(2, Math.min(100, ev.percent || 0));
    this.progressBarFillEl.style.width = `${pct}%`;
    const phaseText =
      ev.phase === 'fallback_relay'
        ? t('media.phaseFallbackRelay')
        : ev.phase === 'signaling'
          ? t('media.phaseSignaling')
          : ev.phase === 'completed'
            ? t('media.phaseCompleted')
            : ev.phase === 'failed'
              ? t('media.phaseFailed')
              : t('media.phaseSending', { percent: pct });
    this.progressLabelEl.textContent = phaseText;
  }

  private async handleSendClick(): Promise<void> {
    if (!this.currentOptions || !this.preparedAsset || this.isSending) return;
    this.isSending = true;
    this.errorEl.style.display = 'none';
    this.sendBtnEl.disabled = true;
    this.sendBtnEl.textContent = t('media.sendingBtn');
    this.retakeBtnEl.disabled = true;
    this.sendAbortCtrl = new AbortController();

    this.renderProgress({
      transferId: 'pending',
      route: 'webrtc_p2p',
      phase: 'preparing',
      completedChunks: 0,
      totalChunks: 1,
      bytesTransferred: 0,
      totalBytes: this.preparedAsset.byteSize,
      percent: 5,
    });

    try {
      await this.currentOptions.onSend({
        asset: this.preparedAsset,
        viewOnce: this.viewOnceCheckEl.checked,
        signal: this.sendAbortCtrl.signal,
        onProgress: (ev) => this.renderProgress(ev),
      });
      this.close();
    } catch (err: any) {
      this.isSending = false;
      this.sendBtnEl.disabled = false;
      this.sendBtnEl.textContent = t('media.retryBtn');
      this.retakeBtnEl.disabled = false;
      const code = err?.code;
      const readable =
        code === 'RELAY_QUOTA_GUARD_REACHED' || code === 'RELAY_EGRESS_GUARD_REACHED'
          ? t('media.errorQuotaReached')
          : code === 'MEDIA_TOO_LARGE_FOR_ROUTE'
            ? t('media.errorP2PRequired')
            : code === 'PEER_OFFLINE'
              ? t('media.errorPeerOffline')
              : err?.message || t('media.errorTransferFailed');
      this.showComposerError(readable);
    }
  }
}

export class MediaVaultLightboxModal {
  public readonly rootEl: HTMLElement;
  private readonly boxEl: HTMLElement;
  private readonly headerTitleEl: HTMLElement;
  private readonly stageEl: HTMLElement;
  private readonly metaEl: HTMLElement;
  private readonly errorEl: HTMLElement;
  private readonly deleteBtnEl: HTMLButtonElement;
  private readonly closeBtnEl: HTMLButtonElement;

  private activeObjectUrl: string | null = null;
  private currentOptions: MediaLightboxOpenOptions | null = null;
  private viewOnceConsumed = false;

  constructor(container: HTMLElement) {
    this.rootEl = document.createElement('div');
    this.rootEl.id = 'ttm-media-lightbox-modal';
    this.rootEl.className = 'ttm-modal-backdrop';
    this.rootEl.style.display = 'none';
    this.rootEl.addEventListener('click', (e) => {
      if (e.target === this.rootEl) {
        this.close();
      }
    });

    this.boxEl = document.createElement('div');
    this.boxEl.className = 'ttm-modal-box ttm-commercial-sheet ttm-media-lightbox-box';

    this.headerTitleEl = document.createElement('div');
    this.headerTitleEl.className = 'ttm-sheet-title';

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'ttm-media-lightbox-stage';

    this.metaEl = document.createElement('div');
    this.metaEl.className = 'ttm-media-meta-line';

    this.errorEl = document.createElement('div');
    this.errorEl.className = 'ttm-connect-feedback is-error';
    this.errorEl.style.display = 'none';

    const footerEl = document.createElement('div');
    footerEl.className = 'ttm-profile-sheet-primary-row';

    this.deleteBtnEl = document.createElement('button');
    this.deleteBtnEl.type = 'button';
    this.deleteBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-danger-ghost';
    this.deleteBtnEl.textContent = t('media.deleteLocalBtn');
    this.deleteBtnEl.style.display = 'none';
    this.deleteBtnEl.addEventListener('click', async () => {
      const opts = this.currentOptions;
      if (!opts?.onDelete) return;
      this.deleteBtnEl.disabled = true;
      try {
        await opts.onDelete(opts.manifest.transferId);
        this.close();
      } catch (err: any) {
        this.errorEl.textContent = err?.message || t('media.errorTransferFailed');
        this.errorEl.style.display = 'block';
        this.deleteBtnEl.disabled = false;
      }
    });

    this.closeBtnEl = document.createElement('button');
    this.closeBtnEl.type = 'button';
    this.closeBtnEl.className = 'ttm-btn ttm-btn-primary';
    this.closeBtnEl.textContent = t('common.close');
    this.closeBtnEl.addEventListener('click', () => {
      this.close();
    });

    footerEl.appendChild(this.deleteBtnEl);
    footerEl.appendChild(this.closeBtnEl);

    this.boxEl.appendChild(this.headerTitleEl);
    this.boxEl.appendChild(this.stageEl);
    this.boxEl.appendChild(this.metaEl);
    this.boxEl.appendChild(this.errorEl);
    this.boxEl.appendChild(footerEl);
    this.rootEl.appendChild(this.boxEl);
    container.appendChild(this.rootEl);
  }

  public refreshLocale(): void {
    this.deleteBtnEl.textContent = t('media.deleteLocalBtn');
    this.closeBtnEl.textContent = t('common.close');
  }

  public open(opts: MediaLightboxOpenOptions): void {
    this.revokeUrl();
    this.currentOptions = opts;
    this.viewOnceConsumed = false;
    this.errorEl.style.display = 'none';
    this.errorEl.textContent = '';
    this.deleteBtnEl.disabled = false;
    this.deleteBtnEl.style.display =
      opts.allowDelete && opts.onDelete && !opts.manifest.viewOnce ? 'inline-flex' : 'none';

    const m = opts.manifest;
    const kindLabel =
      m.kind === 'photo'
        ? t('media.modePhoto')
        : m.kind === 'audio'
          ? t('media.modeVoice')
          : t('media.modeClip');
    this.headerTitleEl.textContent = `${opts.senderName} · ${kindLabel}`;

    const metaParts = [
      formatCaptureSourceLabel(m.captureSource),
      formatBytesCompact(m.totalBytes),
    ];
    if (m.durationMs && m.durationMs > 0) {
      metaParts.push(formatDurationClock(m.durationMs));
    }
    if (m.viewOnce) {
      metaParts.push(t('media.viewOnceTag'));
    }
    this.metaEl.textContent = metaParts.join(' · ');

    this.stageEl.innerHTML = '';
    this.rootEl.style.display = 'flex';

    if (m.viewOnce && m.direction !== 'sent') {
      const gate = document.createElement('div');
      gate.className = 'ttm-media-viewonce-gate';

      const gateTitle = document.createElement('div');
      gateTitle.className = 'ttm-media-viewonce-title';
      gateTitle.textContent = t('media.viewOnceGateTitle');

      const gateDesc = document.createElement('div');
      gateDesc.className = 'ttm-field-hint';
      gateDesc.textContent = t('media.viewOnceGateDesc');

      const revealBtn = document.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'ttm-btn ttm-btn-primary';
      revealBtn.textContent = t('media.viewOnceRevealBtn');
      revealBtn.addEventListener('click', () => {
        revealBtn.disabled = true;
        void this.loadAndRenderBlob(true);
      });

      gate.appendChild(gateTitle);
      gate.appendChild(gateDesc);
      gate.appendChild(revealBtn);
      this.stageEl.appendChild(gate);
    } else {
      void this.loadAndRenderBlob(false);
    }
  }

  private async loadAndRenderBlob(consumeViewOnce: boolean): Promise<void> {
    const opts = this.currentOptions;
    if (!opts) return;

    this.stageEl.innerHTML = '';
    const loading = document.createElement('div');
    loading.className = 'ttm-field-hint';
    loading.textContent = t('explore.loadingDetails');
    this.stageEl.appendChild(loading);

    try {
      const { blob, manifest } = await opts.onLoadBlob(
        opts.manifest.transferId,
        consumeViewOnce
      );
      if (this.currentOptions !== opts) return;
      if (consumeViewOnce) {
        this.viewOnceConsumed = true;
      }

      this.revokeUrl();
      this.activeObjectUrl = URL.createObjectURL(blob);
      this.stageEl.innerHTML = '';

      if (manifest.kind === 'photo') {
        const img = document.createElement('img');
        img.className = 'ttm-media-lightbox-img';
        img.src = this.activeObjectUrl;
        img.alt = opts.senderName;
        img.referrerPolicy = 'no-referrer';
        this.stageEl.appendChild(img);
      } else if (manifest.kind === 'audio') {
        const audio = document.createElement('audio');
        audio.className = 'ttm-media-lightbox-audio';
        audio.controls = true;
        audio.autoplay = true;
        audio.src = this.activeObjectUrl;
        this.stageEl.appendChild(audio);
      } else {
        const video = document.createElement('video');
        video.className = 'ttm-media-lightbox-video';
        video.controls = true;
        video.playsInline = true;
        video.autoplay = true;
        video.src = this.activeObjectUrl;
        this.stageEl.appendChild(video);
      }
    } catch (err: any) {
      this.stageEl.innerHTML = '';
      this.errorEl.textContent =
        err?.code === 'VAULT_VIEW_ONCE_CONSUMED'
          ? t('media.viewOnceConsumedText')
          : err?.code === 'VAULT_ITEM_EXPIRED' || err?.code === 'VAULT_NOT_FOUND'
            ? t('media.vaultItemExpiredText')
            : err?.message || t('media.errorTransferFailed');
      this.errorEl.style.display = 'block';
    }
  }

  private revokeUrl(): void {
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }

  public close(): void {
    const opts = this.currentOptions;
    const consumed = this.viewOnceConsumed;
    this.revokeUrl();
    this.stageEl.innerHTML = '';
    this.currentOptions = null;
    this.viewOnceConsumed = false;
    this.rootEl.style.display = 'none';
    if (opts && consumed) {
      opts.onViewOnceConsumed?.(opts.manifest.transferId);
    }
  }
}

export { formatBytesCompact, formatDurationClock };
