import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseDB } from '../../firebase/firestore';
import {
  exportEcdhPublicKeyJwk,
  generateEphemeralEcdhKeyPair,
} from './crypto';
import {
  BrowserPeerConnectionFactory,
  DEFAULT_RELAY_TTL_MS,
  DEFAULT_STUN_SERVERS,
  FirestoreMediaSignalingAdapter,
  SupabaseRelayHttpAdapter,
  UniversalMediaRouter,
} from './transport';
import {
  MediaEngineError,
  MediaEngineKind,
  MediaSignalingAdapter,
  MediaSignalingDocument,
  PeerConnectionFactory,
  ProcessedMediaAsset,
  RelayHttpAdapter,
  TransferProgressEvent,
  VaultManifestRecord,
} from './types';
import {
  PROFILE_MICRO_MEDIA_MAX_BYTES,
  validateProfileMicroMediaAsset,
} from './processor';
import { EcdhKeyRecord, LocalMediaVault } from './vault';

export interface MediaKeyDirectoryAdapter {
  publishPublicJwk(uid: string, jwk: JsonWebKey): Promise<void>;
  fetchPublicJwk(uid: string): Promise<JsonWebKey | null>;
}

export interface MediaTransferFeedAdapter {
  watchIncomingDeliveries(
    uid: string,
    onDocs: (docs: MediaSignalingDocument[]) => void
  ): () => void;
  watchIncomingRequests(
    uid: string,
    onDocs: (docs: MediaSignalingDocument[]) => void
  ): () => void;
}

export class FirestoreMediaKeyDirectoryAdapter implements MediaKeyDirectoryAdapter {
  async publishPublicJwk(uid: string, jwk: JsonWebKey): Promise<void> {
    const db = getFirebaseDB();
    if (!db || !uid) return;
    await setDoc(doc(db, 'mediaKeys', uid), {
      uid,
      publicJwk: JSON.stringify(jwk),
      updatedAt: new Date().toISOString(),
    });
  }

  async fetchPublicJwk(uid: string): Promise<JsonWebKey | null> {
    const db = getFirebaseDB();
    if (!db || !uid) return null;
    const snap = await getDoc(doc(db, 'mediaKeys', uid)).catch(() => null);
    if (!snap || !snap.exists()) return null;
    const raw = (snap.data() as { publicJwk?: string } | undefined)?.publicJwk;
    if (!raw) return null;
    try {
      return JSON.parse(raw) as JsonWebKey;
    } catch {
      return null;
    }
  }
}

export class FirestoreMediaTransferFeedAdapter implements MediaTransferFeedAdapter {
  watchIncomingDeliveries(
    uid: string,
    onDocs: (docs: MediaSignalingDocument[]) => void
  ): () => void {
    const db = getFirebaseDB();
    if (!db || !uid) return () => {};
    const q = query(
      collection(db, 'mediaTransfers'),
      where('toUid', '==', uid),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const docs: MediaSignalingDocument[] = [];
        snap.forEach((d) => docs.push(d.data() as MediaSignalingDocument));
        onDocs(docs);
      },
      () => {
        // Ignora silenciosamente perda temporária de rede/permissão
      }
    );
  }

  watchIncomingRequests(
    uid: string,
    onDocs: (docs: MediaSignalingDocument[]) => void
  ): () => void {
    const db = getFirebaseDB();
    if (!db || !uid) return () => {};
    const q = query(
      collection(db, 'mediaTransfers'),
      where('fromUid', '==', uid),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const docs: MediaSignalingDocument[] = [];
        snap.forEach((d) => docs.push(d.data() as MediaSignalingDocument));
        onDocs(docs);
      },
      () => {
        // Ignora silenciosamente perda temporária de rede/permissão
      }
    );
  }
}

export interface MediaCoordinatorCallbacks {
  isPeerBlocked?: (peerUid: string) => boolean;
  onIncomingContextRequestsChanged?: (requests: MediaSignalingDocument[]) => void;
  onNewContextRequest?: (request: MediaSignalingDocument) => void;
  onVaultUpdated?: (manifest: VaultManifestRecord) => void;
  onTransferProgress?: (ev: TransferProgressEvent) => void;
  onReceiveError?: (err: unknown, doc: MediaSignalingDocument) => void;
}

function buildSafeTransferId(prefix: 'pm' | 'chat', myUid: string): string {
  const shortUid = (myUid || 'usr').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 10) || 'usr';
  const rand =
    typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues
      ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${shortUid}_${Date.now()}_${rand}`;
}

function jwkFingerprint(jwk: JsonWebKey | string | undefined): string {
  if (!jwk) return '';
  if (typeof jwk === 'string') {
    try {
      const parsed = JSON.parse(jwk) as JsonWebKey;
      return `${parsed.x || ''}:${parsed.y || ''}`;
    } catch {
      return '';
    }
  }
  return `${jwk.x || ''}:${jwk.y || ''}`;
}

export class MediaExchangeCoordinator {
  public readonly vault: LocalMediaVault;
  public readonly router: UniversalMediaRouter;
  private readonly signaling: MediaSignalingAdapter;
  private readonly peerFactory: PeerConnectionFactory;
  private readonly relay: RelayHttpAdapter;
  private readonly keyDirectory: MediaKeyDirectoryAdapter;
  private readonly feed: MediaTransferFeedAdapter;

  private activeUid: string | null = null;
  private inboxKeyRecord: EcdhKeyRecord | null = null;
  private callbacks: MediaCoordinatorCallbacks = {};
  private unsubDeliveries: (() => void) | null = null;
  private unsubRequests: (() => void) | null = null;
  private readonly processingIds = new Set<string>();
  private readonly seenRequestIds = new Set<string>();
  private pendingContextRequests: MediaSignalingDocument[] = [];
  private activeControllers = new Map<string, AbortController>();

  constructor(
    deps: {
      vault?: LocalMediaVault;
      router?: UniversalMediaRouter;
      signaling?: MediaSignalingAdapter;
      peerFactory?: PeerConnectionFactory;
      relay?: RelayHttpAdapter;
      keyDirectory?: MediaKeyDirectoryAdapter;
      feed?: MediaTransferFeedAdapter;
    } = {}
  ) {
    this.vault = deps.vault ?? new LocalMediaVault();
    this.signaling = deps.signaling ?? new FirestoreMediaSignalingAdapter();
    this.peerFactory = deps.peerFactory ?? new BrowserPeerConnectionFactory();
    this.relay = deps.relay ?? new SupabaseRelayHttpAdapter();
    this.router =
      deps.router ??
      new UniversalMediaRouter({
        signaling: this.signaling,
        peerFactory: this.peerFactory,
        relay: this.relay,
        vault: this.vault,
      });
    this.keyDirectory = deps.keyDirectory ?? new FirestoreMediaKeyDirectoryAdapter();
    this.feed = deps.feed ?? new FirestoreMediaTransferFeedAdapter();
  }

  getActiveUid(): string | null {
    return this.activeUid;
  }

  getPendingContextRequests(): MediaSignalingDocument[] {
    return [...this.pendingContextRequests];
  }

  updateCallbacks(callbacks: MediaCoordinatorCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  async ensureInboxKeyPair(uid: string): Promise<EcdhKeyRecord> {
    const keyId = `inbox_${uid}`;
    const existing = await this.vault.getEcdhKeyPair(keyId);
    if (existing) {
      this.inboxKeyRecord = existing;
      void this.keyDirectory.publishPublicJwk(uid, existing.publicJwk).catch(() => {});
      return existing;
    }
    const keyPair = await generateEphemeralEcdhKeyPair();
    const publicJwk = await exportEcdhPublicKeyJwk(keyPair.publicKey);
    const record: EcdhKeyRecord = {
      keyId,
      ownerUid: uid,
      publicJwk,
      keyPair,
      createdAt: new Date().toISOString(),
    };
    await this.vault.putEcdhKeyPair(record);
    this.inboxKeyRecord = record;
    await this.keyDirectory.publishPublicJwk(uid, publicJwk).catch(() => {});
    return record;
  }

  async start(uid: string, callbacks: MediaCoordinatorCallbacks = {}): Promise<void> {
    const cleanUid = (uid || '').trim();
    if (!cleanUid) return;

    if (this.activeUid === cleanUid && (this.unsubDeliveries || this.unsubRequests)) {
      this.updateCallbacks(callbacks);
      return;
    }

    this.stop();
    this.activeUid = cleanUid;
    this.callbacks = callbacks;

    await this.vault.enforcePolicy().catch(() => {});
    await this.ensureInboxKeyPair(cleanUid).catch(() => {});

    // Se stop() foi chamado durante operações assíncronas acima, aborta início
    if (this.activeUid !== cleanUid) return;

    this.unsubDeliveries = this.feed.watchIncomingDeliveries(cleanUid, (docs) => {
      void this.handleIncomingDeliverySnapshot(cleanUid, docs);
    });
    this.unsubRequests = this.feed.watchIncomingRequests(cleanUid, (docs) => {
      this.handleIncomingRequestsSnapshot(cleanUid, docs);
    });
  }

  stop(): void {
    this.activeUid = null;
    this.inboxKeyRecord = null;
    if (this.unsubDeliveries) {
      try {
        this.unsubDeliveries();
      } catch {
        // ignora
      }
      this.unsubDeliveries = null;
    }
    if (this.unsubRequests) {
      try {
        this.unsubRequests();
      } catch {
        // ignora
      }
      this.unsubRequests = null;
    }
    this.activeControllers.forEach((ctrl) => ctrl.abort());
    this.activeControllers.clear();
    this.processingIds.clear();
    this.seenRequestIds.clear();
    this.pendingContextRequests = [];
    this.callbacks = {};
  }

  private async resolveIdToken(): Promise<string | null> {
    const auth = getFirebaseAuth();
    if (!auth?.currentUser) return null;
    return await auth.currentUser.getIdToken().catch(() => null);
  }

  private handleIncomingRequestsSnapshot(uid: string, docs: MediaSignalingDocument[]): void {
    if (this.activeUid !== uid) return;
    const nowMs = Date.now();
    const pending = docs
      .filter((d) => {
        if (!d || d.status !== 'requested' || d.fromUid !== uid) return false;
        if (this.callbacks.isPeerBlocked?.(d.toUid)) return false;
        const exp = Date.parse(d.expiresAt);
        if (Number.isFinite(exp) && exp <= nowMs) return false;
        return true;
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    this.pendingContextRequests = pending;
    this.callbacks.onIncomingContextRequestsChanged?.([...pending]);

    for (const reqDoc of pending) {
      if (!this.seenRequestIds.has(reqDoc.transferId)) {
        this.seenRequestIds.add(reqDoc.transferId);
        this.callbacks.onNewContextRequest?.(reqDoc);
      }
    }
  }

  private async handleIncomingDeliverySnapshot(
    uid: string,
    docs: MediaSignalingDocument[]
  ): Promise<void> {
    if (this.activeUid !== uid) return;
    const nowMs = Date.now();

    for (const d of docs) {
      if (!d || !d.transferId || d.toUid !== uid) continue;
      if (this.callbacks.isPeerBlocked?.(d.fromUid)) continue;
      const exp = Date.parse(d.expiresAt);
      if (Number.isFinite(exp) && exp <= nowMs) continue;
      if (this.processingIds.has(d.transferId)) continue;

      const isP2POfferReady =
        d.status === 'signaling' &&
        d.deliveryMode === 'webrtc_p2p' &&
        Boolean(d.offerSdp) &&
        !d.answerSdp;
      const isRelayReady =
        d.status === 'relay_ready' &&
        Boolean(d.baseIvHex) &&
        Boolean(d.hkdfSaltHex);

      if (!isP2POfferReady && !isRelayReady) continue;

      this.processingIds.add(d.transferId);
      void this.processIncomingTransfer(uid, d, isP2POfferReady ? 'p2p' : 'relay');
    }
  }

  private async resolvePrivateKeyForTransfer(
    uid: string,
    signalDoc: MediaSignalingDocument
  ): Promise<EcdhKeyRecord> {
    const reqKey = await this.vault.getEcdhKeyPair(`req_${signalDoc.transferId}`);
    const inboxKey = this.inboxKeyRecord ?? (await this.ensureInboxKeyPair(uid));
    const expectedFp = jwkFingerprint(signalDoc.recipientPubJwk);
    if (reqKey && (!expectedFp || jwkFingerprint(reqKey.publicJwk) === expectedFp)) {
      return reqKey;
    }
    if (expectedFp && reqKey && jwkFingerprint(reqKey.publicJwk) === expectedFp) {
      return reqKey;
    }
    if (expectedFp && jwkFingerprint(inboxKey.publicJwk) === expectedFp) {
      return inboxKey;
    }
    return reqKey ?? inboxKey;
  }

  private async processIncomingTransfer(
    uid: string,
    signalDoc: MediaSignalingDocument,
    mode: 'p2p' | 'relay'
  ): Promise<void> {
    const controller = new AbortController();
    this.activeControllers.set(signalDoc.transferId, controller);
    let answerSide: Awaited<ReturnType<PeerConnectionFactory['createAnswerSide']>> | null = null;

    try {
      const keyRec = await this.resolvePrivateKeyForTransfer(uid, signalDoc);
      const idToken = await this.resolveIdToken();

      if (mode === 'p2p' && signalDoc.offerSdp) {
        answerSide = await this.peerFactory.createAnswerSide(
          signalDoc.offerSdp,
          DEFAULT_STUN_SERVERS
        );
        const answerSdp = await answerSide.gatherAnswerSdp();
        await this.signaling.patchSignal(signalDoc.transferId, {
          status: 'signaling',
          recipientPubJwk: JSON.stringify(keyRec.publicJwk),
          answerSdp,
        });
        const channel = await answerSide.waitForChannel();
        const senderPubJwk = JSON.parse(signalDoc.senderPubJwk) as JsonWebKey;
        await this.router.attachP2PReceiver({
          transferId: signalDoc.transferId,
          recipientUid: uid,
          channel,
          recipientPrivateKey: keyRec.keyPair.privateKey,
          senderPubJwk,
          expectedRootSha256Hex:
            signalDoc.rootSha256Hex && signalDoc.rootSha256Hex !== 'pending'
              ? signalDoc.rootSha256Hex
              : undefined,
          onProgress: (ev) => this.callbacks.onTransferProgress?.(ev),
        });
      } else if (mode === 'relay') {
        await this.router.receiveFromRelayAndStore({
          transferId: signalDoc.transferId,
          recipientUid: uid,
          signalDoc,
          baseIvHex: signalDoc.baseIvHex,
          hkdfSaltHex: signalDoc.hkdfSaltHex,
          recipientPrivateKey: keyRec.keyPair.privateKey,
          idToken,
          signal: controller.signal,
          onProgress: (ev) => this.callbacks.onTransferProgress?.(ev),
        });
      }

      const savedManifest = await this.vault.getManifest(signalDoc.transferId);
      if (savedManifest) {
        if (!savedManifest.direction) {
          savedManifest.direction = 'received';
          await this.vault.putManifest(savedManifest);
        }
        this.callbacks.onVaultUpdated?.(savedManifest);
      }
      await this.vault.deleteEcdhKeyPair(`req_${signalDoc.transferId}`).catch(() => {});
    } catch (err) {
      // Se P2P falhou mas o remetente vai cair para relay_ready a seguir, apenas liberta processingIds
      this.callbacks.onReceiveError?.(err, signalDoc);
    } finally {
      answerSide?.close();
      this.activeControllers.delete(signalDoc.transferId);
      this.processingIds.delete(signalDoc.transferId);
    }
  }

  /**
   * Antes do Match: Solicita contexto autêntico ao vivo (foto, voz ou clip) para um perfil.
   */
  async requestPreMatchMedia(params: {
    myUid: string;
    peerUid: string;
    kind: MediaEngineKind;
    viewOnce?: boolean;
  }): Promise<MediaSignalingDocument> {
    if (!params.myUid || !params.peerUid || params.myUid === params.peerUid) {
      throw new MediaEngineError('INVALID_MEDIA_INPUT', 'Invalid pre-match media target');
    }
    const transferId = buildSafeTransferId('pm', params.myUid);
    const keyPair = await generateEphemeralEcdhKeyPair();
    const requesterPubJwk = await exportEcdhPublicKeyJwk(keyPair.publicKey);
    const serializedPub = JSON.stringify(requesterPubJwk);

    await this.vault.putEcdhKeyPair({
      keyId: `req_${transferId}`,
      ownerUid: params.myUid,
      transferId,
      publicJwk: requesterPubJwk,
      keyPair,
      createdAt: new Date().toISOString(),
    });

    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + DEFAULT_RELAY_TTL_MS).toISOString();
    const mimeType =
      params.kind === 'photo'
        ? 'image/webp'
        : params.kind === 'audio'
          ? 'audio/webm'
          : 'video/mp4';

    const docData: MediaSignalingDocument = {
      transferId,
      requestId: transferId,
      fromUid: params.peerUid,
      toUid: params.myUid,
      context: 'pre_match',
      kind: params.kind,
      mimeType,
      captureSource: params.kind === 'audio' ? 'microphone' : 'live_camera',
      totalBytes: 0,
      chunkSize: 65536,
      totalChunks: 1,
      rootSha256Hex: 'pending',
      status: 'requested',
      deliveryMode: 'webrtc_p2p',
      senderPubJwk: serializedPub,
      recipientPubJwk: serializedPub,
      viewOnce: Boolean(params.viewOnce),
      expiresAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.signaling.createOrUpdateSignal(docData);
    return docData;
  }

  /**
   * Destinatário aceita um pedido de contexto pré-match e envia a mídia capturada (P2P -> Relay).
   */
  async respondToPreMatchRequest(params: {
    myUid: string;
    requestDoc: MediaSignalingDocument;
    asset: ProcessedMediaAsset;
    viewOnce?: boolean;
    signal?: AbortSignal;
    onProgress?: (ev: TransferProgressEvent) => void;
  }): Promise<VaultManifestRecord | null> {
    const idToken = await this.resolveIdToken();
    let recipientPubJwk: JsonWebKey | undefined;
    if (params.requestDoc.recipientPubJwk) {
      try {
        recipientPubJwk = JSON.parse(params.requestDoc.recipientPubJwk) as JsonWebKey;
      } catch {
        recipientPubJwk = undefined;
      }
    }
    if (!recipientPubJwk) {
      recipientPubJwk =
        (await this.keyDirectory.fetchPublicJwk(params.requestDoc.toUid)) ?? undefined;
    }

    await this.router.sendMedia({
      transferId: params.requestDoc.transferId,
      requestId: params.requestDoc.requestId || params.requestDoc.transferId,
      fromUid: params.myUid,
      toUid: params.requestDoc.toUid,
      context: 'pre_match',
      asset: params.asset,
      recipientPublicJwk: recipientPubJwk,
      peerOnlineHint: true,
      viewOnce: params.viewOnce ?? Boolean(params.requestDoc.viewOnce),
      idToken,
      signal: params.signal,
      onProgress: (ev) => {
        params.onProgress?.(ev);
        this.callbacks.onTransferProgress?.(ev);
      },
    });

    this.pendingContextRequests = this.pendingContextRequests.filter(
      (r) => r.transferId !== params.requestDoc.transferId
    );
    this.callbacks.onIncomingContextRequestsChanged?.([...this.pendingContextRequests]);
    return null;
  }

  async declinePreMatchRequest(transferId: string): Promise<void> {
    await this.signaling.patchSignal(transferId, { status: 'rejected' });
    this.pendingContextRequests = this.pendingContextRequests.filter(
      (r) => r.transferId !== transferId
    );
    this.callbacks.onIncomingContextRequestsChanged?.([...this.pendingContextRequests]);
  }

  /**
   * Envia anexo multimédia num chat 1:1 activo, gravando cópia local do remetente no IndexedDB
   * e roteando P2P -> Relay cifrado.
   */
  async sendChatMedia(params: {
    conversationId: string;
    myUid: string;
    peerUid: string;
    asset: ProcessedMediaAsset;
    viewOnce?: boolean;
    existingTransferId?: string;
    signal?: AbortSignal;
    onProgress?: (ev: TransferProgressEvent) => void;
  }): Promise<VaultManifestRecord> {
    const transferId = params.existingTransferId || buildSafeTransferId('chat', params.myUid);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const localSenderManifest = await this.vault.storePlainMediaBlob({
      manifest: {
        transferId,
        requestId: params.conversationId,
        ownerUid: params.myUid,
        peerUid: params.peerUid,
        direction: 'sent',
        context: 'chat',
        kind: params.asset.kind,
        mimeType: params.asset.mimeType,
        captureSource: params.asset.captureSource,
        totalBytes: params.asset.byteSize,
        durationMs: params.asset.durationMs,
        width: params.asset.width,
        height: params.asset.height,
        previewBlurDataUrl: params.asset.previewBlurDataUrl,
        viewOnce: Boolean(params.viewOnce),
        createdAt: nowIso,
        expiresAt,
      },
      blob: params.asset.blob,
      chunkSize: params.asset.recommendedChunkSize,
    });

    this.callbacks.onVaultUpdated?.(localSenderManifest);

    const idToken = await this.resolveIdToken();
    const peerPubJwk = await this.keyDirectory.fetchPublicJwk(params.peerUid).catch(() => null);

    await this.router.sendMedia({
      transferId,
      requestId: params.conversationId,
      fromUid: params.myUid,
      toUid: params.peerUid,
      context: 'chat',
      asset: params.asset,
      recipientPublicJwk: peerPubJwk ?? undefined,
      peerOnlineHint: true,
      viewOnce: Boolean(params.viewOnce),
      idToken,
      signal: params.signal,
      onProgress: (ev) => {
        params.onProgress?.(ev);
        this.callbacks.onTransferProgress?.(ev);
      },
    });

    return localSenderManifest;
  }

  async openVaultMedia(
    transferId: string,
    options: { markConsumedIfViewOnce?: boolean } = {}
  ): Promise<{ blob: Blob; manifest: VaultManifestRecord }> {
    return await this.vault.readPlayableBlob(transferId, {
      markConsumedIfViewOnce: options.markConsumedIfViewOnce,
    });
  }

  async deleteVaultMedia(transferId: string): Promise<void> {
    await this.vault.deleteTransfer(transferId);
  }

  async listChatMedia(ownerUid: string, conversationId: string): Promise<VaultManifestRecord[]> {
    const items = await this.vault.listManifestsForRequest(ownerUid, conversationId);
    return items.filter((m) => m.context === 'chat');
  }

  async listPreMatchMediaForPeer(ownerUid: string, peerUid: string): Promise<VaultManifestRecord[]> {
    return await this.vault.listManifestsForPeer(ownerUid, peerUid, 'pre_match');
  }

  /**
   * Micro-mídia de perfil (10s máx): persiste localmente no IndexedDB (zero Storage pago).
   * Fallback imediato não bloqueante se IndexedDB estiver indisponível.
   */
  async saveOwnProfileMicroMedia(
    uid: string,
    asset: ProcessedMediaAsset
  ): Promise<VaultManifestRecord> {
    const check = validateProfileMicroMediaAsset(asset);
    if (!check.valid) {
      const capKb = Math.round((check.maxBytes || PROFILE_MICRO_MEDIA_MAX_BYTES.audio) / 1024);
      throw new MediaEngineError(
        'MEDIA_TOO_LARGE_FOR_ROUTE',
        check.reason === 'duration'
          ? 'Profile micro-media exceeds 10s limit.'
          : `Profile micro-media exceeds ${capKb} KB lightweight cap.`
      );
    }

    await this.deleteOwnProfileMicroMedia(uid).catch(() => {});

    const transferId = `profile_intro_${uid}_${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();

    const saved = await this.vault.storePlainMediaBlob({
      manifest: {
        transferId,
        requestId: 'profile_micro_intro',
        ownerUid: uid,
        peerUid: uid,
        direction: 'sent',
        context: 'pre_match',
        kind: asset.kind,
        mimeType: asset.mimeType,
        captureSource: asset.captureSource,
        totalBytes: asset.byteSize,
        durationMs: asset.durationMs,
        width: asset.width,
        height: asset.height,
        previewBlurDataUrl: asset.previewBlurDataUrl,
        viewOnce: false,
        createdAt: nowIso,
        expiresAt,
      },
      blob: asset.blob,
      chunkSize: asset.recommendedChunkSize,
    });
    this.callbacks.onVaultUpdated?.(saved);
    return saved;
  }

  async getOwnProfileMicroMedia(uid: string): Promise<VaultManifestRecord | null> {
    if (!uid) return null;
    try {
      const listPromise = this.vault.listManifestsForRequest(uid, 'profile_micro_intro');
      const items = await Promise.race<VaultManifestRecord[]>([
        listPromise,
        new Promise<VaultManifestRecord[]>((resolve) => setTimeout(() => resolve([]), 1200)),
      ]);
      return items[0] ?? null;
    } catch {
      return null;
    }
  }

  async deleteOwnProfileMicroMedia(uid: string): Promise<void> {
    if (!uid) return;
    try {
      const items = await this.vault.listManifestsForRequest(uid, 'profile_micro_intro');
      await Promise.all(items.map((item) => this.vault.deleteTransfer(item.transferId).catch(() => {})));
    } catch {
      // Fallback imediato sem bloquear o perfil
    }
  }

  /**
   * Carrega a micro-mídia local (10s máx.) pronta para envio P2P-first com fallback Relay
   * protegido pela trava mensal de egress (4.25 GB).
   */
  async loadOwnProfileMicroMediaAsset(
    uid: string
  ): Promise<{ manifest: VaultManifestRecord; asset: ProcessedMediaAsset } | null> {
    if (!uid) return null;
    const manifest = await this.getOwnProfileMicroMedia(uid);
    if (!manifest || (manifest.kind !== 'audio' && manifest.kind !== 'video')) {
      return null;
    }
    try {
      const opened = await this.openVaultMedia(manifest.transferId, { markConsumedIfViewOnce: false });
      const check = validateProfileMicroMediaAsset({
        kind: manifest.kind,
        byteSize: opened.blob.size,
        durationMs: manifest.durationMs,
      });
      if (!check.valid) return null;
      return {
        manifest: opened.manifest,
        asset: {
          blob: opened.blob,
          kind: manifest.kind,
          mimeType: manifest.mimeType || (manifest.kind === 'audio' ? 'audio/webm' : 'video/mp4'),
          byteSize: opened.blob.size,
          captureSource: manifest.captureSource || (manifest.kind === 'audio' ? 'microphone' : 'live_camera'),
          width: manifest.width,
          height: manifest.height,
          durationMs: manifest.durationMs,
          previewBlurDataUrl: manifest.previewBlurDataUrl,
          recommendedChunkSize: 65536,
          relayEligible: true,
          p2pEligible: true,
        },
      };
    } catch {
      return null;
    }
  }

  /**
   * Responde a um pedido de áudio 10s reutilizando a Voice Intro local (P2P-first -> Relay sob guarda 4.25 GB).
   * Retorna false se não existir Voice Intro de áudio válida guardada no cofre local.
   */
  async respondToVoiceRequestWithOwnIntro(params: {
    myUid: string;
    requestDoc: MediaSignalingDocument;
    viewOnce?: boolean;
    signal?: AbortSignal;
    onProgress?: (ev: TransferProgressEvent) => void;
  }): Promise<boolean> {
    if (params.requestDoc.kind !== 'audio') return false;
    const loaded = await this.loadOwnProfileMicroMediaAsset(params.myUid);
    if (!loaded || loaded.asset.kind !== 'audio') {
      return false;
    }
    await this.respondToPreMatchRequest({
      myUid: params.myUid,
      requestDoc: params.requestDoc,
      asset: loaded.asset,
      viewOnce: params.viewOnce ?? Boolean(params.requestDoc.viewOnce),
      signal: params.signal,
      onProgress: params.onProgress,
    });
    return true;
  }
}
