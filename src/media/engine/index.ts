export * from './types';
export * from './crypto';
export * from './capture';
export * from './processor';
export * from './vault';
export * from './transport';
export * from './coordinator';

import {
  MediaCaptureSource,
  MediaEngineCapabilities,
  ProcessedMediaAsset,
  TransferProgressEvent,
} from './types';
import { detectMediaEngineCapabilities } from './processor';
import { processMediaForExchange } from './processor';
import { UniversalMediaRouter } from './transport';
import { LocalMediaVault } from './vault';

/**
 * Fachada pública unificada do Universal Media Exchange Engine (Fase 1).
 * Centraliza processamento local, criptografia chunked, roteamento P2P -> Relay e cofre IndexedDB.
 */
export class UniversalMediaEngine {
  public readonly vault: LocalMediaVault;
  public readonly router: UniversalMediaRouter;

  constructor(deps: {
    vault?: LocalMediaVault;
    router?: UniversalMediaRouter;
  } = {}) {
    this.vault = deps.vault ?? new LocalMediaVault();
    this.router = deps.router ?? new UniversalMediaRouter({ vault: this.vault });
  }

  getCapabilities(): MediaEngineCapabilities {
    return detectMediaEngineCapabilities();
  }

  async prepareAsset(params: {
    input: Blob | File;
    captureSource?: MediaCaptureSource;
    context?: 'pre_match' | 'chat';
    durationMs?: number;
    width?: number;
    height?: number;
    previewBlurDataUrl?: string;
  }): Promise<ProcessedMediaAsset> {
    return await processMediaForExchange(params);
  }

  async send(params: {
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
    idToken?: string | null;
    signal?: AbortSignal;
    onProgress?: (ev: TransferProgressEvent) => void;
  }) {
    return await this.router.sendMedia(params);
  }
}
