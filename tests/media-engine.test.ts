import * as fs from 'fs';
import * as path from 'path';
import {
  clearMediaVaultMemoryForTests,
  computeBlobRootSha256InChunks,
  DataChannelLike,
  decryptMediaChunk,
  deleteAccountVaultMemory,
  deriveChunkIv,
  deriveTransferAesKey,
  detectAdaptiveNetworkProfile,
  encryptMediaChunk,
  exportEcdhPublicKeyJwk,
  generateEphemeralEcdhKeyPair,
  getRandomBytes,
  LocalMediaVault,
  MediaEngineError,
  MediaExchangeCoordinator,
  MediaKeyDirectoryAdapter,
  MediaSignalingAdapter,
  MediaSignalingDocument,
  MediaTransferFeedAdapter,
  negotiateAudioCaptureMimeType,
  negotiateVideoCaptureMimeType,
  PeerConnectionFactory,
  processMediaForExchange,
  PROFILE_MICRO_MEDIA_MAX_BYTES,
  PROFILE_MICRO_MEDIA_MAX_DURATION_MS,
  QuotaGuardSnapshot,
  RelayHttpAdapter,
  RelayUploadChunkParams,
  UniversalMediaRouter,
  validateProfileMicroMediaAsset,
} from '../src/media/engine';
import {
  deleteDatingPhotoFromStorage,
  hasDisallowedWebPMetadataChunks,
  purgeUserRelayObjects,
} from '../src/media/photo';

function assert(cond: boolean, message: string): void {
  if (!cond) {
    throw new Error(`FALHA NO MEDIA ENGINE: ${message}`);
  }
}

function makeDeterministicPayload(byteLength: number, markerText = 'TALK2TM-SECRET-PAYLOAD'): Blob {
  const buf = new Uint8Array(byteLength);
  const marker = new TextEncoder().encode(markerText);
  for (let i = 0; i < byteLength; i++) {
    buf[i] = i < marker.length ? marker[i] : (i * 31 + 17) & 0xff;
  }
  return new Blob([buf], { type: 'video/mp4' });
}

function bufferContainsAscii(buf: ArrayBuffer, needle: string): boolean {
  const bytes = new Uint8Array(buf);
  const needleBytes = new TextEncoder().encode(needle);
  outer: for (let i = 0; i <= bytes.length - needleBytes.length; i++) {
    for (let j = 0; j < needleBytes.length; j++) {
      if (bytes[i + j] !== needleBytes[j]) continue outer;
    }
    return true;
  }
  return false;
}

class InMemoryDataChannel implements DataChannelLike {
  public readyState: 'connecting' | 'open' | 'closing' | 'closed' = 'open';
  public bufferedAmount = 0;
  public bufferedAmountLowThreshold = 64 * 1024;
  public binaryType: BinaryType = 'arraybuffer';
  public peer: InMemoryDataChannel | null = null;
  public onopen: ((ev: any) => void) | null = null;
  public onclose: ((ev: any) => void) | null = null;
  public onerror: ((ev: any) => void) | null = null;
  public onmessage: ((ev: { data: any }) => void) | null = null;
  public onbufferedamountlow: ((ev: any) => void) | null = null;

  public sentBinaryFramesCount = 0;
  public sentChunkIndices: number[] = [];
  private readonly dropAfterBinaryFrames?: number;

  constructor(options: { dropAfterBinaryFrames?: number } = {}) {
    this.dropAfterBinaryFrames = options.dropAfterBinaryFrames;
  }

  send(data: string | ArrayBuffer | ArrayBufferView): void {
    if (this.readyState !== 'open') {
      throw new Error('Channel not open');
    }
    if (typeof data !== 'string') {
      this.sentBinaryFramesCount++;
      if (data instanceof ArrayBuffer && data.byteLength > 8) {
        const headerLen = new DataView(data).getUint32(0, false);
        const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerLen)));
        this.sentChunkIndices.push(Number(meta.index));
      }
      if (
        typeof this.dropAfterBinaryFrames === 'number' &&
        this.sentBinaryFramesCount > this.dropAfterBinaryFrames
      ) {
        queueMicrotask(() => {
          this.closeBoth();
        });
        return;
      }
    }
    const target = this.peer;
    if (!target || target.readyState !== 'open') return;
    queueMicrotask(() => {
      if (target.readyState === 'open') {
        target.onmessage?.({ data });
      }
    });
  }

  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.onclose?.({});
  }

  closeBoth(): void {
    this.close();
    this.peer?.close();
  }
}

function createLinkedDataChannelPair(options: { dropAfterSenderFrames?: number } = {}) {
  const chA = new InMemoryDataChannel({ dropAfterBinaryFrames: options.dropAfterSenderFrames });
  const chB = new InMemoryDataChannel();
  chA.peer = chB;
  chB.peer = chA;
  return { chA, chB };
}

class InMemorySignalingAdapter implements MediaSignalingAdapter {
  public readonly docs = new Map<string, MediaSignalingDocument>();
  private readonly watchers = new Map<string, Array<(doc: MediaSignalingDocument | null) => void>>();

  async createOrUpdateSignal(docData: MediaSignalingDocument): Promise<void> {
    const clone = JSON.parse(JSON.stringify(docData)) as MediaSignalingDocument;
    this.docs.set(docData.transferId, clone);
    this.notify(docData.transferId, clone);
  }

  async patchSignal(transferId: string, patch: Partial<MediaSignalingDocument>): Promise<void> {
    const current = this.docs.get(transferId);
    if (!current) throw new Error(`Missing signaling doc ${transferId}`);
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.docs.set(transferId, next);
    this.notify(transferId, next);
  }

  async getSignal(transferId: string): Promise<MediaSignalingDocument | null> {
    return this.docs.get(transferId) ?? null;
  }

  watchSignal(transferId: string, onUpdate: (doc: MediaSignalingDocument | null) => void): () => void {
    const list = this.watchers.get(transferId) ?? [];
    list.push(onUpdate);
    this.watchers.set(transferId, list);
    if (this.docs.has(transferId)) {
      queueMicrotask(() => onUpdate(this.docs.get(transferId) ?? null));
    }
    return () => {
      const curr = this.watchers.get(transferId) ?? [];
      this.watchers.set(
        transferId,
        curr.filter((fn) => fn !== onUpdate)
      );
    };
  }

  async deleteSignal(transferId: string): Promise<void> {
    this.docs.delete(transferId);
    this.notify(transferId, null);
  }

  private notify(transferId: string, value: MediaSignalingDocument | null): void {
    const list = this.watchers.get(transferId) ?? [];
    for (const fn of [...list]) {
      fn(value ? (JSON.parse(JSON.stringify(value)) as MediaSignalingDocument) : null);
    }
  }
}

class MockRelayAdapter implements RelayHttpAdapter {
  public storageUsedBytes = 0;
  public storageMaxBytes = 850 * 1024 * 1024;
  public egressUsedBytes = 0;
  public egressMaxBytes = Math.floor(4.25 * 1024 * 1024 * 1024);
  public failUploadOnceAtIndex: number | null = null;
  public failDownloadOnceAtIndex: number | null = null;
  public uploadedIndicesLog: number[] = [];
  public downloadedIndicesLog: number[] = [];
  public burnCalledCount = 0;

  public readonly objects = new Map<
    string,
    Map<
      number,
      {
        totalChunks: number;
        ivHex: string;
        sha256Hex: string;
        encryptedBytes: ArrayBuffer;
        expiresAt: string;
      }
    >
  >();

  async probeQuota(): Promise<QuotaGuardSnapshot> {
    let blockedReason: QuotaGuardSnapshot['blockedReason'];
    if (this.egressUsedBytes >= this.egressMaxBytes) {
      blockedReason = 'EGRESS_QUOTA_EXCEEDED';
    } else if (this.storageUsedBytes >= this.storageMaxBytes) {
      blockedReason = 'STORAGE_QUOTA_EXCEEDED';
    }
    return {
      available: !blockedReason,
      storageUsedBytes: this.storageUsedBytes,
      storageMaxBytes: this.storageMaxBytes,
      storageRatio: this.storageUsedBytes / this.storageMaxBytes,
      egressUsedBytes: this.egressUsedBytes,
      egressMaxBytes: this.egressMaxBytes,
      egressRatio: this.egressUsedBytes / this.egressMaxBytes,
      blockedReason,
      checkedAt: new Date().toISOString(),
    };
  }

  async getRelayResumeStatus(transferId: string) {
    const map = this.objects.get(transferId);
    if (!map) {
      return { exists: false, receivedIndices: [], nextExpectedIndex: 0, expired: false };
    }
    const receivedIndices = Array.from(map.keys()).sort((a, b) => a - b);
    let nextExpectedIndex = 0;
    const set = new Set(receivedIndices);
    while (set.has(nextExpectedIndex)) nextExpectedIndex++;
    return {
      exists: true,
      receivedIndices,
      nextExpectedIndex,
      expired: false,
    };
  }

  async uploadChunk(params: RelayUploadChunkParams): Promise<{ accepted: boolean; chunkIndex: number }> {
    if (this.storageUsedBytes + params.encryptedBytes.byteLength > this.storageMaxBytes) {
      throw new MediaEngineError('RELAY_QUOTA_GUARD_REACHED', 'Storage limit reached');
    }
    if (this.failUploadOnceAtIndex === params.chunkIndex) {
      this.failUploadOnceAtIndex = null;
      throw new MediaEngineError('RELAY_UPLOAD_FAILED', 'Simulated transient 503 on upload', true);
    }
    let map = this.objects.get(params.transferId);
    if (!map) {
      map = new Map();
      this.objects.set(params.transferId, map);
    }
    map.set(params.chunkIndex, {
      totalChunks: params.totalChunks,
      ivHex: params.ivHex,
      sha256Hex: params.sha256Hex,
      encryptedBytes: params.encryptedBytes.slice(0),
      expiresAt: params.expiresAt,
    });
    this.storageUsedBytes += params.encryptedBytes.byteLength;
    this.uploadedIndicesLog.push(params.chunkIndex);
    return { accepted: true, chunkIndex: params.chunkIndex };
  }

  async downloadManifestOrChunk(params: { transferId: string; chunkIndex: number }) {
    if (this.egressUsedBytes >= this.egressMaxBytes) {
      throw new MediaEngineError('RELAY_EGRESS_GUARD_REACHED', 'Monthly egress guard reached');
    }
    if (this.failDownloadOnceAtIndex === params.chunkIndex) {
      this.failDownloadOnceAtIndex = null;
      throw new MediaEngineError('RELAY_DOWNLOAD_FAILED', 'Simulated transient network drop on GET', true);
    }
    const item = this.objects.get(params.transferId)?.get(params.chunkIndex);
    if (!item) {
      throw new MediaEngineError('RELAY_DOWNLOAD_FAILED', `Chunk ${params.chunkIndex} not found`);
    }
    this.egressUsedBytes += item.encryptedBytes.byteLength;
    this.downloadedIndicesLog.push(params.chunkIndex);
    return {
      encryptedBytes: item.encryptedBytes.slice(0),
      ivHex: item.ivHex,
      sha256Hex: item.sha256Hex,
      totalChunks: item.totalChunks,
    };
  }

  async acknowledgeAndBurn(transferId: string): Promise<void> {
    this.burnCalledCount++;
    const map = this.objects.get(transferId);
    if (map) {
      for (const entry of map.values()) {
        this.storageUsedBytes = Math.max(0, this.storageUsedBytes - entry.encryptedBytes.byteLength);
      }
      this.objects.delete(transferId);
    }
  }
}

export async function runMediaEnginePhase1Tests(): Promise<{ passed: number; total: number }> {
  let passed = 0;
  let total = 0;

  async function checkEngine(name: string, fn: () => Promise<void>): Promise<void> {
    total++;
    try {
      clearMediaVaultMemoryForTests();
      await fn();
      passed++;
    } catch (err) {
      console.error(`Erro no Media Engine (${name}):`, err);
      throw err;
    }
  }

  // (a) Envio P2P directo entre 2 dispositivos + Cifragem E2EE ECDH + AES-GCM + SHA-256
  await checkEngine('Media Engine (a): envio P2P 2 dispositivos com ECDH, AES-GCM por chunk e limpeza de sinal', async () => {
    const payloadBlob = makeDeterministicPayload(140 * 1024, 'TALK2TM-P2P-DIRECT-SECRET');
    const processed = await processMediaForExchange({
      input: payloadBlob,
      captureSource: 'live_camera',
      context: 'pre_match',
    });
    assert(processed.p2pEligible === true, 'Payload 140KB deve ser elegível para P2P');

    const signaling = new InMemorySignalingAdapter();
    const relay = new MockRelayAdapter();
    const vaultA = new LocalMediaVault();
    const vaultB = new LocalMediaVault();
    const { chA, chB } = createLinkedDataChannelPair();

    const alicePeerFactory: PeerConnectionFactory = {
      async createOfferSide() {
        return {
          channel: chA,
          gatherOfferSdp: async () => JSON.stringify({ type: 'offer', sdp: 'v=0-alice-batched-ice' }),
          acceptAnswerSdp: async () => {},
          close: () => chA.close(),
        };
      },
      async createAnswerSide() {
        throw new Error('Unused on offer side');
      },
    };

    const routerA = new UniversalMediaRouter({
      signaling,
      peerFactory: alicePeerFactory,
      relay,
      vault: vaultA,
    });
    const routerB = new UniversalMediaRouter({
      signaling,
      peerFactory: alicePeerFactory,
      relay,
      vault: vaultB,
    });

    const transferId = 'mtr_p2p_2dev_001';
    const bobKeys = await generateEphemeralEcdhKeyPair();
    const bobPubJwk = await exportEcdhPublicKeyJwk(bobKeys.publicKey);
    const { rootSha256Hex } = await computeBlobRootSha256InChunks(
      processed.blob,
      processed.recommendedChunkSize
    );

    let bobReceivePromise: Promise<{ transferId: string; totalBytes: number; chunkCount: number }> | null = null;
    const stopWatchB = signaling.watchSignal(transferId, (docSnap) => {
      if (!docSnap || docSnap.status !== 'signaling' || !docSnap.offerSdp || bobReceivePromise) return;
      // Bob envia Answer batched + aguarda manifest no canal P2P
      void signaling.patchSignal(transferId, {
        status: 'transferring',
        answerSdp: JSON.stringify({ type: 'answer', sdp: 'v=0-bob-batched-ice' }),
        recipientPubJwk: JSON.stringify(bobPubJwk),
      });
      // Nota: baseIv/salt vêm dentro do primeiro frame manifest no canal real ou handshake — no teste validamos a recepção real
    });

    // Como baseIvHex e hkdfSaltHex são gerados dentro de sendMedia, usamos também attachP2PReceiver logo que o manifest chega ou testamos ciclo real usando o adaptador com interceptação de manifest
    stopWatchB();

    // Fluxo realista onde Bob escuta sinal, aceita SDP e lê baseIvHex+hkdfSaltHex diretamente do manifest wire control
    const capturedCtrl: { baseIvHex?: string; hkdfSaltHex?: string; senderPubJwk?: JsonWebKey } = {};
    const origSend = chA.send.bind(chA);
    chA.send = (data) => {
      if (typeof data === 'string') {
        const parsed = JSON.parse(data);
        if (parsed.type === 'manifest' && parsed.manifest) {
          capturedCtrl.baseIvHex = parsed.manifest.baseIvHex;
          capturedCtrl.hkdfSaltHex = parsed.manifest.hkdfSaltHex;
          const sigDoc = signaling.docs.get(transferId);
          if (sigDoc?.senderPubJwk) {
            capturedCtrl.senderPubJwk = JSON.parse(sigDoc.senderPubJwk);
          }
          // Anexa receiver de Bob imediatamente antes dos chunks binários chegarem
          bobReceivePromise = routerB.attachP2PReceiver({
            transferId,
            recipientUid: 'uid_bob',
            channel: chB,
            recipientPrivateKey: bobKeys.privateKey,
            senderPubJwk: capturedCtrl.senderPubJwk!,
            baseIvBytes: new Uint8Array(
              capturedCtrl.baseIvHex!.match(/.{2}/g)!.map((h) => parseInt(h, 16))
            ),
            hkdfSaltHex: capturedCtrl.hkdfSaltHex!,
            expectedRootSha256Hex: parsed.manifest.rootSha256Hex,
          });
          // Garante entrega do frame manifest recém-interceptado ao receiver recém-anexado
          origSend(data);
          return;
        }
      }
      origSend(data);
    };

    const unsubAnswer = signaling.watchSignal(transferId, (docSnap) => {
      if (docSnap?.status === 'signaling' && docSnap.offerSdp && !docSnap.answerSdp) {
        void signaling.patchSignal(transferId, {
          status: 'transferring',
          answerSdp: JSON.stringify({ type: 'answer', sdp: 'v=0-bob-answer' }),
          recipientPubJwk: JSON.stringify(bobPubJwk),
        });
      }
    });

    const { result } = await routerA.sendMedia({
      transferId,
      fromUid: 'uid_alice',
      toUid: 'uid_bob',
      context: 'pre_match',
      asset: processed,
      peerOnlineHint: true,
    });
    unsubAnswer();

    assert(result.route === 'webrtc_p2p', 'Com peer online deve usar WebRTC P2P como Prioridade 1');
    assert(relay.uploadedIndicesLog.length === 0, 'P2P directo não pode tocar no Supabase Relay (custo zero)');
    assert(signaling.docs.has(transferId) === false, 'Documento efémero de sinalização deve ser apagado após entrega P2P');
    assert(bobReceivePromise !== null, 'Bob deve ter recebido e iniciado attachP2PReceiver');

    const bobReceived = await bobReceivePromise!;
    assert(bobReceived.totalBytes === payloadBlob.size, 'Tamanho recebido em Bob deve ser exato');

    const stored = await vaultB.readPlayableBlob(transferId);
    const origBytes = new Uint8Array(await payloadBlob.arrayBuffer());
    const recvBytes = new Uint8Array(await stored.blob.arrayBuffer());
    assert(origBytes.length === recvBytes.length, 'Comprimento do Blob restaurado no vault deve coincidir');
    assert(
      origBytes.every((b, idx) => b === recvBytes[idx]),
      'Conteúdo restaurado no cofre de Bob deve ser idêntico byte-a-byte'
    );
    assert(rootSha256Hex.length === 64, 'Root SHA-256 deve ser calculado em chunks');

    // Validação adicional de adulteração SHA-256 em AES-GCM
    const sharedKey = await deriveTransferAesKey({
      ownPrivateKey: bobKeys.privateKey,
      peerPublicJwk: capturedCtrl.senderPubJwk!,
      transferId: 'tamper_check',
      saltHex: '00112233445566778899aabbccddeeff',
    });
    const packet = await encryptMediaChunk({
      transferId: 'tamper_check',
      aesKey: sharedKey,
      baseIvBytes: getRandomBytes(12),
      index: 0,
      totalChunks: 1,
      plainBytes: new TextEncoder().encode('hello').buffer,
    });
    const tampered = { ...packet, ciphertext: packet.ciphertext.slice(0) };
    new Uint8Array(tampered.ciphertext)[0] ^= 0xff;
    let integrityFailed = false;
    try {
      await decryptMediaChunk({ packet: tampered, aesKey: sharedKey });
    } catch (err) {
      integrityFailed = err instanceof MediaEngineError && err.code === 'CRYPTO_INTEGRITY_FAILED';
    }
    assert(integrityFailed === true, 'Adulteração de chunk cifrado deve falhar em SHA-256 antes do AES-GCM');
  });

  // (b) Fallback para Relay com destinatário offline + Burn-after-ACK + zero plaintext no servidor
  await checkEngine('Media Engine (b): fallback para Relay cifrado com destinatário offline e Burn-after-ACK', async () => {
    const secretText = 'TALK2TM-OFFLINE-RELAY-CLIP';
    const audioBlob = makeDeterministicPayload(96 * 1024, secretText);
    const processed = await processMediaForExchange({
      input: new Blob([await audioBlob.arrayBuffer()], { type: 'audio/webm' }),
      captureSource: 'microphone',
      context: 'chat',
      durationMs: 4200,
    });
    assert(processed.relayEligible === true, 'Áudio 96KB deve ser elegível para Relay temporário');

    const signaling = new InMemorySignalingAdapter();
    const relay = new MockRelayAdapter();
    const vaultA = new LocalMediaVault();
    const vaultB = new LocalMediaVault();
    const dummyPeerFactory: PeerConnectionFactory = {
      async createOfferSide() {
        throw new Error('P2P should be skipped when peer is offline');
      },
      async createAnswerSide() {
        throw new Error('Unused');
      },
    };

    const routerA = new UniversalMediaRouter({
      signaling,
      peerFactory: dummyPeerFactory,
      relay,
      vault: vaultA,
    });
    const routerB = new UniversalMediaRouter({
      signaling,
      peerFactory: dummyPeerFactory,
      relay,
      vault: vaultB,
    });

    const bobKeys = await generateEphemeralEcdhKeyPair();
    const bobPubJwk = await exportEcdhPublicKeyJwk(bobKeys.publicKey);
    const transferId = 'mtr_relay_offline_001';

    const { result, baseIvHex, hkdfSaltHex } = await routerA.sendMedia({
      transferId,
      fromUid: 'uid_alice',
      toUid: 'uid_bob',
      context: 'chat',
      asset: processed,
      recipientPublicJwk: bobPubJwk,
      peerOnlineHint: false,
      idToken: 'fake-token',
    });

    assert(result.route === 'encrypted_relay', 'Com destinatário offline deve rotear via Relay cifrado');
    const storedAtRelay = relay.objects.get(transferId);
    assert(Boolean(storedAtRelay && storedAtRelay.size === result.totalChunks), 'Relay deve armazenar todos os chunks');
    for (const chunkObj of storedAtRelay!.values()) {
      assert(
        !bufferContainsAscii(chunkObj.encryptedBytes, secretText),
        'Relay nunca pode enxergar plaintext (apenas ciphertext AES-GCM)'
      );
    }

    const sigDoc = await signaling.getSignal(transferId);
    assert(sigDoc?.status === 'relay_ready', 'Sinal deve ficar em relay_ready até entrega');

    // Bob regressa online e descarrega + valida + decifra + Burn-after-ACK
    const received = await routerB.receiveFromRelayAndStore({
      transferId,
      recipientUid: 'uid_bob',
      signalDoc: sigDoc!,
      baseIvHex,
      hkdfSaltHex,
      recipientPrivateKey: bobKeys.privateKey,
      idToken: 'fake-token',
    });

    assert(received.totalBytes === processed.byteSize, 'Bytes decifrados devem coincidir com original');
    assert(relay.burnCalledCount === 1, 'Burn-after-ACK deve ser acionado após entrega confirmada');
    assert(relay.objects.has(transferId) === false, 'Relay deve apagar imediatamente os objectos após ACK');
    assert((await signaling.getSignal(transferId)) === null, 'Sinalização deve ser removida após ACK do Relay');

    const bobStored = await vaultB.readPlayableBlob(transferId);
    assert(bobStored.blob.size === processed.byteSize, 'Cofre de Bob deve manter ficheiro pronto para reprodução');
  });

  // (c) Queda de rede e retoma por offset/ACK tanto em P2P como em Relay (upload + download)
  await checkEngine('Media Engine (c): queda de rede a meio e retoma incremental por offset em P2P e Relay', async () => {
    // Parte 1: Queda e retoma em WebRTC DataChannel P2P
    const bigBlob = makeDeterministicPayload(160 * 1024, 'TALK2TM-RESUME-TEST'); // com chunkSize 32KB => 5 chunks
    const chunkSize = 32 * 1024;
    const processed = await processMediaForExchange({
      input: bigBlob,
      captureSource: 'gallery',
      context: 'chat',
    });
    const { rootSha256Hex, totalChunks } = await computeBlobRootSha256InChunks(bigBlob, chunkSize);
    assert(totalChunks === 5, 'Deve dividir 160KB em 5 chunks de 32KB');

    const signaling = new InMemorySignalingAdapter();
    const relay = new MockRelayAdapter();
    const vaultB = new LocalMediaVault();
    const routerA = new UniversalMediaRouter({ signaling, relay });
    const routerB = new UniversalMediaRouter({ signaling, relay, vault: vaultB });

    const aliceKeys = await generateEphemeralEcdhKeyPair();
    const bobKeys = await generateEphemeralEcdhKeyPair();
    const alicePubJwk = await exportEcdhPublicKeyJwk(aliceKeys.publicKey);
    const bobPubJwk = await exportEcdhPublicKeyJwk(bobKeys.publicKey);
    const transferId = 'mtr_p2p_resume_001';
    const baseIvBytes = getRandomBytes(12);
    const hkdfSaltHex = 'aabbccddeeff00112233445566778899';

    const aesA = await deriveTransferAesKey({
      ownPrivateKey: aliceKeys.privateKey,
      peerPublicJwk: bobPubJwk,
      transferId,
      saltHex: hkdfSaltHex,
    });

    const manifestBase = {
      transferId,
      fromUid: 'uid_alice',
      toUid: 'uid_bob',
      context: 'chat' as const,
      kind: processed.kind,
      mimeType: processed.mimeType,
      captureSource: processed.captureSource,
      totalBytes: processed.byteSize,
      chunkSize,
      totalChunks,
      baseIvHex: Array.from(baseIvBytes).map((b) => b.toString(16).padStart(2, '0')).join(''),
      hkdfSaltHex,
      rootSha256Hex,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    };

    // Tentativa 1: canal cai após 2 frames binários (chunks 0 e 1 gravados em Bob; chunk 2 derruba canal)
    const pair1 = createLinkedDataChannelPair({ dropAfterSenderFrames: 2 });
    const recv1 = routerB.attachP2PReceiver({
      transferId,
      recipientUid: 'uid_bob',
      channel: pair1.chB,
      recipientPrivateKey: bobKeys.privateKey,
      senderPubJwk: alicePubJwk,
      baseIvBytes,
      hkdfSaltHex,
      expectedRootSha256Hex: rootSha256Hex,
    });
    const send1 = (routerA as any).transmitOverDataChannel({
      channel: pair1.chA,
      manifestBase,
      blob: processed.blob,
      aesKey: aesA,
      baseIvBytes,
      chunkSize,
      totalChunks,
    });

    const [rSend1, rRecv1] = await Promise.allSettled([send1, recv1]);
    assert(rSend1.status === 'rejected' && rRecv1.status === 'rejected', 'Queda simulada deve interromper ambos os lados');

    const partialChunks = await vaultB.getChunksForTransfer(transferId);
    assert(partialChunks.map((c) => c.index).join(',') === '0,1', 'Cofre de Bob deve manter checkpoints plaintext 0 e 1');

    // Tentativa 2: novo canal reconecta; Bob responde resume_from=2 e Alice envia apenas [2, 3, 4]
    const pair2 = createLinkedDataChannelPair();
    const recv2 = routerB.attachP2PReceiver({
      transferId,
      recipientUid: 'uid_bob',
      channel: pair2.chB,
      recipientPrivateKey: bobKeys.privateKey,
      senderPubJwk: alicePubJwk,
      baseIvBytes,
      hkdfSaltHex,
      expectedRootSha256Hex: rootSha256Hex,
    });
    const send2Result = await (routerA as any).transmitOverDataChannel({
      channel: pair2.chA,
      manifestBase,
      blob: processed.blob,
      aesKey: aesA,
      baseIvBytes,
      chunkSize,
      totalChunks,
    });
    await recv2;

    assert(send2Result.resumedFromIndex === 2, `Retoma P2P deve arrancar do índice 2 (atual: ${send2Result.resumedFromIndex})`);
    assert(
      pair2.chA.sentChunkIndices.join(',') === '2,3,4',
      `Alice não pode reenviar chunks já confirmados (enviados: ${pair2.chA.sentChunkIndices.join(',')})`
    );
    const restoredP2P = await vaultB.readPlayableBlob(transferId);
    assert(restoredP2P.blob.size === bigBlob.size, 'Ficheiro retomado via P2P deve ficar 100% íntegro');

    // Parte 2: Queda e retoma em Relay Upload + Relay Download
    const relaySig = new InMemorySignalingAdapter();
    const relayMock = new MockRelayAdapter();
    const vaultRelayA = new LocalMediaVault();
    const vaultRelayB = new LocalMediaVault();
    const relayRouterA = new UniversalMediaRouter({ signaling: relaySig, relay: relayMock, vault: vaultRelayA });
    const relayRouterB = new UniversalMediaRouter({ signaling: relaySig, relay: relayMock, vault: vaultRelayB });

    const relayTransferId = 'mtr_relay_resume_002';
    const smallAsset = await processMediaForExchange({
      input: makeDeterministicPayload(192 * 1024, 'TALK2TM-RELAY-RESUME'), // 3 chunks de 64KB
      captureSource: 'gallery',
      context: 'chat',
    });

    // Falha no upload do chunk 2 (chunks 0 e 1 já subiram ao Relay)
    relayMock.failUploadOnceAtIndex = 2;
    let firstUploadFailed = false;
    try {
      await relayRouterA.sendMedia({
        transferId: relayTransferId,
        fromUid: 'uid_alice',
        toUid: 'uid_bob',
        context: 'chat',
        asset: smallAsset,
        recipientPublicJwk: bobPubJwk,
        forceRelay: true,
        idToken: 'tok',
      });
    } catch {
      firstUploadFailed = true;
    }
    assert(firstUploadFailed === true, 'Primeira tentativa Relay deve falhar simuladamente no chunk 2');
    relayMock.uploadedIndicesLog = [];

    // Retoma de upload: consulta relay-status -> envia apenas chunk 2!
    const resumedUpload = await relayRouterA.sendMedia({
      transferId: relayTransferId,
      fromUid: 'uid_alice',
      toUid: 'uid_bob',
      context: 'chat',
      asset: smallAsset,
      recipientPublicJwk: bobPubJwk,
      forceRelay: true,
      idToken: 'tok',
    });
    assert(resumedUpload.result.resumedFromIndex === 2, 'Upload Relay deve retomar do índice 2');
    assert(
      relayMock.uploadedIndicesLog.join(',') === '2',
      `Retoma Relay deve subir só chunk faltante 2 (subidos: ${relayMock.uploadedIndicesLog.join(',')})`
    );

    // Agora falha no download do chunk 2 -> chunks 0 e 1 ficam em cache local do Bob -> retoma baixa só chunk 2
    const sigDocRelay = (await relaySig.getSignal(relayTransferId))!;
    relayMock.failDownloadOnceAtIndex = 2;
    let firstDownloadFailed = false;
    try {
      await relayRouterB.receiveFromRelayAndStore({
        transferId: relayTransferId,
        recipientUid: 'uid_bob',
        signalDoc: sigDocRelay,
        baseIvHex: resumedUpload.baseIvHex,
        hkdfSaltHex: resumedUpload.hkdfSaltHex,
        recipientPrivateKey: bobKeys.privateKey,
        idToken: 'tok',
      });
    } catch {
      firstDownloadFailed = true;
    }
    assert(firstDownloadFailed === true, 'Primeiro download Relay deve falhar simuladamente no chunk 2');
    relayMock.downloadedIndicesLog = [];

    await relayRouterB.receiveFromRelayAndStore({
      transferId: relayTransferId,
      recipientUid: 'uid_bob',
      signalDoc: sigDocRelay,
      baseIvHex: resumedUpload.baseIvHex,
      hkdfSaltHex: resumedUpload.hkdfSaltHex,
      recipientPrivateKey: bobKeys.privateKey,
      idToken: 'tok',
    });
    assert(
      relayMock.downloadedIndicesLog.join(',') === '2',
      'Retoma de download Relay só deve gastar egress no chunk 2 faltante'
    );
    const finalRelayBlob = await vaultRelayB.readPlayableBlob(relayTransferId);
    assert(finalRelayBlob.blob.size === smallAsset.byteSize, 'Ficheiro retomado no Relay deve coincidir totalmente');
  });

  // (d) Bloqueio preventivo por quota (85% Storage / Egress) e vídeo longo exclusivo P2P
  await checkEngine('Media Engine (d): bloqueio preventivo por 85% Storage/Egress e restrição de vídeo longo a P2P', async () => {
    const signaling = new InMemorySignalingAdapter();
    const bobKeys = await generateEphemeralEcdhKeyPair();
    const bobPubJwk = await exportEcdhPublicKeyJwk(bobKeys.publicKey);

    const photoAsset = await processMediaForExchange({
      input: new Blob([new Uint8Array(64 * 1024)], { type: 'image/webp' }),
      captureSource: 'live_camera',
      context: 'pre_match',
    });

    // 1. Storage guard >= 850MB
    const relayFullStorage = new MockRelayAdapter();
    relayFullStorage.storageUsedBytes = 850 * 1024 * 1024;
    const routerStorageBlocked = new UniversalMediaRouter({ signaling, relay: relayFullStorage });
    let storageBlockedErr: MediaEngineError | null = null;
    try {
      await routerStorageBlocked.sendMedia({
        transferId: 'mtr_guard_storage',
        fromUid: 'uid_a',
        toUid: 'uid_b',
        context: 'pre_match',
        asset: photoAsset,
        recipientPublicJwk: bobPubJwk,
        forceRelay: true,
        idToken: 'tok',
      });
    } catch (err) {
      storageBlockedErr = err as MediaEngineError;
    }
    assert(storageBlockedErr?.code === 'RELAY_QUOTA_GUARD_REACHED', 'Deve bloquear Relay preventivamente aos 850MB');
    assert(relayFullStorage.uploadedIndicesLog.length === 0, 'Não pode subir nenhum chunk quando storage guard está ativo');

    // 2. Egress guard >= 4.25GB
    const relayFullEgress = new MockRelayAdapter();
    relayFullEgress.egressUsedBytes = Math.floor(4.25 * 1024 * 1024 * 1024);
    const routerEgressBlocked = new UniversalMediaRouter({ signaling, relay: relayFullEgress });
    let egressBlockedErr: MediaEngineError | null = null;
    try {
      await routerEgressBlocked.sendMedia({
        transferId: 'mtr_guard_egress',
        fromUid: 'uid_a',
        toUid: 'uid_b',
        context: 'pre_match',
        asset: photoAsset,
        recipientPublicJwk: bobPubJwk,
        forceRelay: true,
        idToken: 'tok',
      });
    } catch (err) {
      egressBlockedErr = err as MediaEngineError;
    }
    assert(egressBlockedErr?.code === 'RELAY_EGRESS_GUARD_REACHED', 'Deve bloquear Relay preventivamente aos 85% do Egress');

    // 3. Vídeo > 1.5MB rejeitado no Relay quando peer está offline, mas aceite no P2P
    const longVideo = await processMediaForExchange({
      input: new Blob([new Uint8Array(2 * 1024 * 1024)], { type: 'video/mp4' }),
      captureSource: 'live_camera',
      context: 'chat',
      durationMs: 30_000,
    });
    assert(longVideo.p2pEligible === true && longVideo.relayEligible === false, 'Vídeo 2MB deve ser exclusivo P2P');

    let tooLargeErr: MediaEngineError | null = null;
    try {
      await routerStorageBlocked.sendMedia({
        transferId: 'mtr_long_video_offline',
        fromUid: 'uid_a',
        toUid: 'uid_b',
        context: 'chat',
        asset: longVideo,
        recipientPublicJwk: bobPubJwk,
        peerOnlineHint: false,
      });
    } catch (err) {
      tooLargeErr = err as MediaEngineError;
    }
    assert(tooLargeErr?.code === 'MEDIA_TOO_LARGE_FOR_ROUTE', 'Vídeo longo não pode consumir Relay gratuito');
  });

  // (e) Vault LRU, expiração TTL, View-Once burn + negociação cruzada de codecs & perfil adaptativo
  await checkEngine('Media Engine (e): Vault LRU, expiração TTL, View-Once e negociação adaptativa iOS/Android', async () => {
    const vault = new LocalMediaVault({ maxTotalBytes: 100 * 1024, maxItems: 2 });
    const now = Date.now();

    // Item 1: expirado (gravado válido e lido após TTL)
    await vault.storePlainMediaBlob({
      manifest: {
        transferId: 'item_expired',
        ownerUid: 'uid_u',
        peerUid: 'uid_p',
        context: 'chat',
        kind: 'photo',
        mimeType: 'image/webp',
        captureSource: 'live_camera',
        totalBytes: 10 * 1024,
        viewOnce: false,
        createdAt: new Date(now - 10_000).toISOString(),
        expiresAt: new Date(now + 5_000).toISOString(),
      },
      blob: new Blob([new Uint8Array(10 * 1024)], { type: 'image/webp' }),
    });

    let expiredErr = false;
    try {
      await vault.readPlayableBlob('item_expired', { nowMs: now + 10_000 });
    } catch (err) {
      expiredErr = err instanceof MediaEngineError && err.code === 'VAULT_ITEM_EXPIRED';
    }
    assert(expiredErr === true, 'Leitura de item expirado deve apagar e rejeitar com VAULT_ITEM_EXPIRED');

    // Itens LRU: adiciona item A (antigo), item B (recente), depois acede item A para torná-lo mais recente e insere item C -> B deve sair
    await vault.storePlainMediaBlob({
      manifest: {
        transferId: 'item_a',
        ownerUid: 'uid_u',
        peerUid: 'uid_p',
        context: 'chat',
        kind: 'photo',
        mimeType: 'image/webp',
        captureSource: 'gallery',
        totalBytes: 40 * 1024,
        viewOnce: false,
        createdAt: new Date(now - 3000).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
      },
      blob: new Blob([new Uint8Array(40 * 1024)], { type: 'image/webp' }),
    });
    await vault.storePlainMediaBlob({
      manifest: {
        transferId: 'item_b',
        ownerUid: 'uid_u',
        peerUid: 'uid_p',
        context: 'chat',
        kind: 'photo',
        mimeType: 'image/webp',
        captureSource: 'gallery',
        totalBytes: 40 * 1024,
        viewOnce: false,
        createdAt: new Date(now - 2000).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
      },
      blob: new Blob([new Uint8Array(40 * 1024)], { type: 'image/webp' }),
    });
    // Força lastAccessedAt de item_a mais antigo e acede item_a em followed timestamp maior
    await vault.putManifest({ ...(await vault.getManifest('item_a'))!, lastAccessedAt: '2026-12-11T09:00:00.000Z' });
    await vault.putManifest({ ...(await vault.getManifest('item_b'))!, lastAccessedAt: '2026-12-11T10:00:00.000Z' });
    await vault.readPlayableBlob('item_a', { nowMs: Date.parse('2026-12-11T11:00:00.000Z') });

    // Inserção do 3º item despeja item_b (menos recentemente acedido) e mantém item_a + item_c
    await vault.storePlainMediaBlob({
      manifest: {
        transferId: 'item_c',
        ownerUid: 'uid_u',
        peerUid: 'uid_p',
        context: 'pre_match',
        kind: 'audio',
        mimeType: 'audio/webm',
        captureSource: 'microphone',
        totalBytes: 40 * 1024,
        viewOnce: true,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
      },
      blob: new Blob([new Uint8Array(40 * 1024)], { type: 'audio/webm' }),
    });
    assert((await vault.getManifest('item_b')) === null, 'LRU deve despejar item_b menos recentemente acedido');
    assert((await vault.getManifest('item_a')) !== null, 'LRU deve preservar item_a recém-lido');

    // View-Once queima após primeira leitura
    const onceRead = await vault.readPlayableBlob('item_c', { nowMs: now + 100 });
    assert(onceRead.blob.size === 40 * 1024, 'Primeira leitura de View-Once deve devolver o Blob');
    assert((await vault.getManifest('item_c')) === null, 'View-Once deve autodestruir-se após leitura');

    // Negociação de codecs e perfil adaptativo
    assert(
      negotiateVideoCaptureMimeType((m) => m.includes('avc1'))?.includes('avc1') === true,
      'Deve priorizar H.264/MP4 quando disponível para compatibilidade iOS+Android'
    );
    assert(
      negotiateVideoCaptureMimeType((m) => m === 'video/webm;codecs=vp8,opus') === 'video/webm;codecs=vp8,opus',
      'Deve fazer fallback para WebM VP8/Opus'
    );
    assert(
      negotiateAudioCaptureMimeType((m) => m.includes('opus'))?.includes('opus') === true,
      'Deve priorizar Opus para voz leve'
    );
    const econ = detectAdaptiveNetworkProfile({ effectiveType: '3g', saveData: true });
    assert(econ.tier === 'economy' && econ.maxPhotoBytes === 120 * 1024, 'Poupança de dados deve ativar perfil economy');
  });

  // (f) Auditoria estrutural Supabase SQL + Edge Function + Blueprint + Firestore Rules
  await checkEngine('Media Engine (f): validação estrutural SQL Relay, Edge Function, Blueprint e Firestore Rules', async () => {
    const sqlSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261211_universal_media_relay.sql'),
      'utf8'
    );
    const edgeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/dating-photo/index.ts'),
      'utf8'
    );
    const blueprintSrc = fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8');
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    assert(
      sqlSrc.includes("'talk2tm-relay'") &&
        sqlSrc.includes('false') &&
        sqlSrc.includes('891289600') &&
        sqlSrc.includes('4563402752') &&
        sqlSrc.includes('record_relay_egress'),
      'Migração SQL deve provisionar bucket privado talk2tm-relay com teto 85% de Storage (850MB) e Egress (4.25GB)'
    );
    assert(
      edgeSrc.includes('relay-health') &&
        edgeSrc.includes('relay-status') &&
        edgeSrc.includes('relay-chunk') &&
        edgeSrc.includes('relay-ack') &&
        edgeSrc.includes('cleanupExpiredRelayObjects'),
      'Edge Function dating-photo deve expor todos os endpoints efémeros do Relay e limpeza TTL oportunista'
    );
    assert(
      blueprintSrc.includes('"MediaTransfer"') && blueprintSrc.includes('"/mediaTransfers/{transferId}"'),
      'firebase-blueprint.json deve definir MediaTransfer e /mediaTransfers/{transferId}'
    );
    const transportSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/media/engine/transport.ts'),
      'utf8'
    );
    assert(
      edgeSrc.includes("algorithms: ['RS256']") &&
        edgeSrc.includes("sign_in_provider === 'anonymous'"),
      'SEC-001-F04: Edge Function dating-photo deve fixar RS256 e rejeitar JWT anónimo'
    );
    const relayHealthIdx = edgeSrc.indexOf("if (action === 'relay-health')");
    const relayHealthBlock = edgeSrc.slice(relayHealthIdx, relayHealthIdx + 500);
    assert(
      relayHealthIdx >= 0 &&
        relayHealthBlock.includes('verifyFirebaseAuthHeader(req, firebaseProjectId)') &&
        transportSrc.includes('Authorization: `Bearer ${token}`'),
      'SEC-001-F05: relay-health deve exigir Firebase ID Token na Edge Function e no cliente transport.ts'
    );
    assert(
      edgeSrc.includes('r.sender_uid !== caller.uid || r.recipient_uid !== toUid') &&
        edgeSrc.includes('RELAY_TRANSFER_MISMATCH') &&
        edgeSrc.includes('rows.every((r: any) => r.recipient_uid === caller.uid || r.sender_uid === caller.uid)') &&
        edgeSrc.includes("cacheControl: '300'") &&
        !edgeSrc.includes("cacheControl: '31536000'"),
      'SEC-001-F08: Edge Function deve validar posse sender_uid/recipient_uid em relay_objects, usar every() em relay-ack e Cache-Control curto (300s)'
    );
    assert(
      rulesSrc.includes('match /mediaTransfers/{transferId}') &&
        rulesSrc.includes('isValidMediaTransferData') &&
        rulesSrc.includes('!isPairBlocked') &&
        rulesSrc.includes('match /mediaKeys/{uid}'),
      'firestore.rules deve validar mediaTransfers/{transferId} e mediaKeys/{uid} com isolamento bilateral e zero binários'
    );
  });

  // (g) Fase 2 — MediaExchangeCoordinator: Pedido pré-match, entrega automática para Vault, View-Once, Recusa, Chat Media e Hard Wipe
  await checkEngine('Media Engine (g): Coordinator pré-match, entrega Relay/P2P automática, View-Once, recusa e wipe ECDH', async () => {
    const signaling = new InMemorySignalingAdapter();
    const relay = new MockRelayAdapter();
    const keyStore = new Map<string, JsonWebKey>();
    const keyDirectory: MediaKeyDirectoryAdapter = {
      async publishPublicJwk(uid, jwk) {
        keyStore.set(uid, jwk);
      },
      async fetchPublicJwk(uid) {
        return keyStore.get(uid) ?? null;
      },
    };

    const deliveryWatchers = new Map<string, (docs: MediaSignalingDocument[]) => void>();
    const requestWatchers = new Map<string, (docs: MediaSignalingDocument[]) => void>();

    function pushFeeds() {
      const all = Array.from(signaling.docs.values());
      for (const [uid, cb] of deliveryWatchers.entries()) {
        cb(all.filter((d) => d.toUid === uid).map((d) => ({ ...d })));
      }
      for (const [uid, cb] of requestWatchers.entries()) {
        cb(all.filter((d) => d.fromUid === uid).map((d) => ({ ...d })));
      }
    }

    const feed: MediaTransferFeedAdapter = {
      watchIncomingDeliveries(uid, onDocs) {
        deliveryWatchers.set(uid, onDocs);
        return () => deliveryWatchers.delete(uid);
      },
      watchIncomingRequests(uid, onDocs) {
        requestWatchers.set(uid, onDocs);
        return () => requestWatchers.delete(uid);
      },
    };

    const offlinePeerFactory: PeerConnectionFactory = {
      async createOfferSide() {
        throw new Error('Offer timeout offline fallback');
      },
      async createAnswerSide() {
        throw new Error('Answer unused in relay fallback');
      },
    };

    const vaultAlice = new LocalMediaVault();
    const vaultBob = new LocalMediaVault();
    const coordAlice = new MediaExchangeCoordinator({
      vault: vaultAlice,
      signaling,
      relay,
      peerFactory: offlinePeerFactory,
      keyDirectory,
      feed,
    });
    const coordBob = new MediaExchangeCoordinator({
      vault: vaultBob,
      signaling,
      relay,
      peerFactory: offlinePeerFactory,
      keyDirectory,
      feed,
    });

    const bobRequestsLog: MediaSignalingDocument[] = [];
    let aliceReceivedPreMatchId: string | null = null;

    await coordAlice.start('uid_alice_2', {
      onVaultUpdated: (manifest) => {
        if (manifest.context === 'pre_match') {
          aliceReceivedPreMatchId = manifest.transferId;
        }
      },
    });
    await coordBob.start('uid_bob_2', {
      onIncomingContextRequestsChanged: (reqs) => {
        bobRequestsLog.splice(0, bobRequestsLog.length, ...reqs);
      },
    });

    assert(Boolean(keyStore.get('uid_alice_2')) && Boolean(keyStore.get('uid_bob_2')), 'Chaves ECDH públicas devem ser publicadas');

    // 1. Alice pede contexto ao vivo antes do match para Bob
    const reqDoc = await coordAlice.requestPreMatchMedia({
      myUid: 'uid_alice_2',
      peerUid: 'uid_bob_2',
      kind: 'photo',
      viewOnce: true,
    });
    assert(reqDoc.status === 'requested' && reqDoc.fromUid === 'uid_bob_2' && reqDoc.toUid === 'uid_alice_2', 'Pedido pré-match deve criar sinalização requested');
    assert((await vaultAlice.getEcdhKeyPair(`req_${reqDoc.transferId}`)) !== null, 'Chave privada efémera req_* deve ser persistida localmente');

    pushFeeds();
    assert(bobRequestsLog.length === 1 && bobRequestsLog[0].transferId === reqDoc.transferId, 'Feed deve entregar pedido pendente a Bob');

    // 2. Bob responde com foto comprimida -> P2P falha -> Relay cifrado -> Alice recebe automaticamente
    const replyAsset = await processMediaForExchange({
      input: makeDeterministicPayload(48 * 1024, 'PREMATCH-LIVE-PHOTO-OK'),
      captureSource: 'live_camera',
      context: 'pre_match',
    });
    await coordBob.respondToPreMatchRequest({
      myUid: 'uid_bob_2',
      requestDoc: reqDoc,
      asset: replyAsset,
      viewOnce: true,
    });

    const relaySignal = await signaling.getSignal(reqDoc.transferId);
    assert(
      Boolean(relaySignal?.status === 'relay_ready' && relaySignal.baseIvHex?.length === 24 && relaySignal.hkdfSaltHex?.length === 32),
      'Sinal relay_ready deve incluir baseIvHex e hkdfSaltHex explícitos'
    );

    pushFeeds();
    for (let i = 0; i < 40 && !aliceReceivedPreMatchId; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert(aliceReceivedPreMatchId === reqDoc.transferId, 'Alice deve receber e decifrar automaticamente o anexo pré-match para o LocalMediaVault');
    assert(relay.burnCalledCount === 1, 'Relay efémero deve queimar imediatamente após ACK de Alice');

    const alicePeerMedia = await coordAlice.listPreMatchMediaForPeer('uid_alice_2', 'uid_bob_2');
    assert(alicePeerMedia.length === 1 && alicePeerMedia[0].viewOnce === true, 'Cofre de Alice deve listar mídia pré-match');

    // Abertura View-Once queima após consumo
    const opened = await coordAlice.openVaultMedia(reqDoc.transferId, { markConsumedIfViewOnce: true });
    assert(opened.blob.size === replyAsset.byteSize, 'Conteúdo aberto deve ter tamanho exato');
    assert((await coordAlice.listPreMatchMediaForPeer('uid_alice_2', 'uid_bob_2')).length === 0, 'View-Once deve autodestruir após leitura');

    // 3. Recusa de segundo pedido marca rejected e remove pendência
    const reqDoc2 = await coordAlice.requestPreMatchMedia({
      myUid: 'uid_alice_2',
      peerUid: 'uid_bob_2',
      kind: 'audio',
      viewOnce: false,
    });
    pushFeeds();
    assert(coordBob.getPendingContextRequests().length === 1, 'Segundo pedido deve ficar pendente');
    await coordBob.declinePreMatchRequest(reqDoc2.transferId);
    assert((await signaling.getSignal(reqDoc2.transferId))?.status === 'rejected', 'Recusa deve atualizar status para rejected');
    assert(coordBob.getPendingContextRequests().length === 0, 'Lista pendente local de Bob deve ficar vazia após recusa');

    // 4. Envio de mídia no chat 1:1 salva cópia 'sent' local e P2P attachP2PReceiver deriva baseIv/hkdfSalt do manifest
    const chatAsset = await processMediaForExchange({
      input: makeDeterministicPayload(64 * 1024, 'CHAT-ATTACHMENT-SECRET'),
      captureSource: 'gallery',
      context: 'chat',
    });
    const chatManifest = await coordAlice.sendChatMedia({
      conversationId: 'conv_ab_1',
      myUid: 'uid_alice_2',
      peerUid: 'uid_bob_2',
      asset: chatAsset,
      viewOnce: false,
    });
    assert(chatManifest.direction === 'sent' && chatManifest.requestId === 'conv_ab_1', 'Remetente deve manter cópia local sent');
    const chatListAlice = await coordAlice.listChatMedia('uid_alice_2', 'conv_ab_1');
    assert(chatListAlice.length === 1 && chatListAlice[0].transferId === chatManifest.transferId, 'listChatMedia deve retornar histórico da conversa');

    // P2P attachP2PReceiver sem baseIvBytes/hkdfSaltHex pré-passados (derivação lazy do manifest)
    const pairLazy = createLinkedDataChannelPair();
    const bobEcdh = await generateEphemeralEcdhKeyPair();
    const aliceEcdh = await generateEphemeralEcdhKeyPair();
    const bobLazyPub = await exportEcdhPublicKeyJwk(bobEcdh.publicKey);
    const aliceLazyPub = await exportEcdhPublicKeyJwk(aliceEcdh.publicKey);
    const lazyId = 'mtr_lazy_p2p_001';
    const lazyBaseIv = getRandomBytes(12);
    const lazySalt = '11223344556677889900aabbccddeeff';
    const lazyAes = await deriveTransferAesKey({
      ownPrivateKey: aliceEcdh.privateKey,
      peerPublicJwk: bobLazyPub,
      transferId: lazyId,
      saltHex: lazySalt,
    });
    const { rootSha256Hex: lazyRoot, totalChunks: lazyChunks } = await computeBlobRootSha256InChunks(
      chatAsset.blob,
      32 * 1024
    );
    const lazyRecvPromise = coordBob.router.attachP2PReceiver({
      transferId: lazyId,
      recipientUid: 'uid_bob_2',
      channel: pairLazy.chB,
      recipientPrivateKey: bobEcdh.privateKey,
      senderPubJwk: aliceLazyPub,
    });
    await (coordAlice.router as any).transmitOverDataChannel({
      channel: pairLazy.chA,
      manifestBase: {
        transferId: lazyId,
        requestId: 'conv_ab_1',
        fromUid: 'uid_alice_2',
        toUid: 'uid_bob_2',
        context: 'chat',
        kind: chatAsset.kind,
        mimeType: chatAsset.mimeType,
        captureSource: chatAsset.captureSource,
        totalBytes: chatAsset.byteSize,
        chunkSize: 32 * 1024,
        totalChunks: lazyChunks,
        baseIvHex: Array.from(lazyBaseIv).map((b) => b.toString(16).padStart(2, '0')).join(''),
        hkdfSaltHex: lazySalt,
        rootSha256Hex: lazyRoot,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      blob: chatAsset.blob,
      aesKey: lazyAes,
      baseIvBytes: lazyBaseIv,
      chunkSize: 32 * 1024,
      totalChunks: lazyChunks,
    });
    const lazyDone = await lazyRecvPromise;
    assert(lazyDone.totalBytes === chatAsset.byteSize, 'attachP2PReceiver lazy deve decifrar usando baseIvHex+hkdfSaltHex do frame manifest');

    // 5. Hard Delete limpa todos os manifests, chunks e chaves ECDH da conta
    deleteAccountVaultMemory('uid_alice_2');
    assert((await vaultAlice.listManifests('uid_alice_2')).length === 0, 'Wipe da conta deve remover todos manifests de uid_alice_2');
    assert((await vaultAlice.getEcdhKeyPair('inbox_uid_alice_2')) === null, 'Wipe da conta deve remover chave inbox ECDH');

    coordAlice.stop();
    coordBob.stop();
  });

  // 8. Micro-Mídia de Perfil (10s, limite estrito de bytes, cofre local IndexedDB e fallback imediato)
  await checkEngine('8. Micro-Mídia de Perfil (10s): limites Spark-safe, cofre local e fallback sem bloqueio', async () => {
    clearMediaVaultMemoryForTests();

    const validAudio = await processMediaForExchange({
      input: new Blob([new Uint8Array(32 * 1024).fill(7)], { type: 'audio/webm' }),
      captureSource: 'microphone',
      context: 'pre_match',
      durationMs: 9_800,
    });
    assert(
      validateProfileMicroMediaAsset({
        kind: 'audio',
        byteSize: validAudio.byteSize,
        durationMs: 9_800,
      }).valid === true,
      'Áudio <= 10s e <= 160 KB deve ser válido'
    );

    const overDuration = validateProfileMicroMediaAsset({
      kind: 'audio',
      byteSize: 32 * 1024,
      durationMs: PROFILE_MICRO_MEDIA_MAX_DURATION_MS + 500,
    });
    assert(!overDuration.valid && overDuration.reason === 'duration', 'Duração > 10.5s deve ser rejeitada');

    const overAudioBytes = validateProfileMicroMediaAsset({
      kind: 'audio',
      byteSize: PROFILE_MICRO_MEDIA_MAX_BYTES.audio + 1,
      durationMs: 8_000,
    });
    assert(!overAudioBytes.valid && overAudioBytes.reason === 'size', 'Áudio acima de 160 KB deve ser rejeitado');

    const overVideoBytes = validateProfileMicroMediaAsset({
      kind: 'video',
      byteSize: PROFILE_MICRO_MEDIA_MAX_BYTES.video + 1,
      durationMs: 9_000,
    });
    assert(!overVideoBytes.valid && overVideoBytes.reason === 'size', 'Vídeo acima de 700 KB deve ser rejeitado');

    const photoRejected = validateProfileMicroMediaAsset({
      kind: 'photo',
      byteSize: 12 * 1024,
    });
    assert(!photoRejected.valid && photoRejected.reason === 'kind', 'Fotos estáticas devem ser rejeitadas para micro-mídia de 10s');

    const vault = new LocalMediaVault();
    const coord = new MediaExchangeCoordinator({ vault });
    const saved = await coord.saveOwnProfileMicroMedia('uid_micro_1', validAudio);
    assert(
      saved.requestId === 'profile_micro_intro' && saved.direction === 'sent' && saved.context === 'pre_match',
      'Micro-mídia de perfil deve ficar isolada no cofre local (profile_micro_intro)'
    );

    const fetched = await coord.getOwnProfileMicroMedia('uid_micro_1');
    assert(fetched !== null && fetched.transferId === saved.transferId, 'getOwnProfileMicroMedia deve recuperar o clipe local');

    await coord.deleteOwnProfileMicroMedia('uid_micro_1');
    assert((await coord.getOwnProfileMicroMedia('uid_micro_1')) === null, 'deleteOwnProfileMicroMedia deve remover clipe local');

    // Fallback imediato e não bloqueante caso o cofre lance erro
    const brokenVault = {
      listManifestsForRequest: async () => {
        throw new Error('IndexedDB unavailable');
      },
      deleteTransfer: async () => {
        throw new Error('IndexedDB unavailable');
      },
    } as unknown as LocalMediaVault;
    const coordBroken = new MediaExchangeCoordinator({ vault: brokenVault });
    const fallbackResult = await coordBroken.getOwnProfileMicroMedia('uid_micro_1');
    assert(fallbackResult === null, 'Falha de cofre local deve devolver null sem bloquear o cartão/perfil');
    await coordBroken.deleteOwnProfileMicroMedia('uid_micro_1');

    coord.stop();
    coordBroken.stop();
  });

  // 9. Fase M1 — Privacidade & Ciclo de Vida de Mídia (anti-EXIF server-side, versionId opaco, fila durável e purga de relay)
  await checkEngine('9. Fase M1: anti-EXIF/XMP WebP, fila storage_cleanup_queue, versionId opaco e relay-purge-user', async () => {
    const buildWebP = (chunks: Array<{ id: string; payload: number[] }>): Uint8Array => {
      const totalChunkBytes = chunks.reduce((acc, c) => acc + 8 + c.payload.length + (c.payload.length & 1), 0);
      const out = new Uint8Array(12 + totalChunkBytes);
      out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
      const riffSize = 4 + totalChunkBytes;
      out[4] = riffSize & 0xff;
      out[5] = (riffSize >> 8) & 0xff;
      out[6] = (riffSize >> 16) & 0xff;
      out[7] = (riffSize >> 24) & 0xff;
      out.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
      let offset = 12;
      for (const c of chunks) {
        for (let i = 0; i < 4; i++) out[offset + i] = c.id.charCodeAt(i);
        const len = c.payload.length;
        out[offset + 4] = len & 0xff;
        out[offset + 5] = (len >> 8) & 0xff;
        out[offset + 6] = (len >> 16) & 0xff;
        out[offset + 7] = (len >> 24) & 0xff;
        out.set(c.payload, offset + 8);
        offset += 8 + len + (len & 1);
      }
      return out;
    };

    const cleanVp8 = buildWebP([{ id: 'VP8 ', payload: [1, 2, 3, 4] }]);
    const cleanVp8l = buildWebP([{ id: 'VP8L', payload: [0x2f, 1, 2, 3] }]);
    const cleanVp8x = buildWebP([
      { id: 'VP8X', payload: [0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // apenas alpha (0x10), sem EXIF/XMP
      { id: 'VP8 ', payload: [1, 2, 3, 4] },
    ]);
    const withExifChunk = buildWebP([
      { id: 'VP8 ', payload: [1, 2, 3] }, // tamanho ímpar testa padding RIFF
      { id: 'EXIF', payload: [0x45, 0x78, 0x69, 0x66] },
    ]);
    const withXmpChunk = buildWebP([
      { id: 'VP8 ', payload: [1, 2, 3, 4] },
      { id: 'XMP ', payload: [0x3c, 0x78, 0x3e] },
    ]);
    const withVp8xExifFlag = buildWebP([
      { id: 'VP8X', payload: [0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    ]);
    const withVp8xXmpFlag = buildWebP([
      { id: 'VP8X', payload: [0x04, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    ]);

    assert(!hasDisallowedWebPMetadataChunks(cleanVp8), 'VP8 limpo deve ser aceite');
    assert(!hasDisallowedWebPMetadataChunks(cleanVp8l), 'VP8L limpo deve ser aceite');
    assert(!hasDisallowedWebPMetadataChunks(cleanVp8x), 'VP8X sem flags EXIF/XMP deve ser aceite');
    assert(hasDisallowedWebPMetadataChunks(withExifChunk), 'Chunk EXIF (mesmo após padding ímpar) deve ser rejeitado');
    assert(hasDisallowedWebPMetadataChunks(withXmpChunk), 'Chunk XMP deve ser rejeitado');
    assert(hasDisallowedWebPMetadataChunks(withVp8xExifFlag), 'Flag VP8X EXIF (0x08) deve ser rejeitada');
    assert(hasDisallowedWebPMetadataChunks(withVp8xXmpFlag), 'Flag VP8X XMP (0x04) deve ser rejeitada');

    const sqlM1 = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261231_media_privacy_m1.sql'),
      'utf8'
    );
    const edgeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/dating-photo/index.ts'),
      'utf8'
    );
    const identitySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/identity.ts'),
      'utf8'
    );

    assert(
      sqlM1.includes('CREATE TABLE IF NOT EXISTS public.storage_cleanup_queue') &&
        sqlM1.includes('ALTER TABLE public.storage_cleanup_queue ENABLE ROW LEVEL SECURITY') &&
        sqlM1.includes('idx_relay_objects_sender'),
      'Migration M1 deve criar storage_cleanup_queue com RLS estrito e índice sender_uid em relay_objects'
    );
    assert(
      edgeSrc.includes('hasDisallowedWebPMetadata') &&
        edgeSrc.includes('PHOTO_METADATA_NOT_ALLOWED') &&
        !edgeSrc.includes('v_${Date.now().toString(36)}_') &&
        edgeSrc.includes('removeStoragePathsWithRetryQueue') &&
        edgeSrc.includes('processStorageCleanupQueue') &&
        edgeSrc.includes("action === 'relay-purge-user'") &&
        edgeSrc.includes("action === 'photo-stale'"),
      'Edge Function deve validar EXIF/XMP, usar versionId opaco sem timestamp, enfileirar falhas de remove() e expor relay-purge-user/photo-stale'
    );

    const healthRespIdx = edgeSrc.indexOf("state: quotaFull ? 'quota_exceeded' : 'available'");
    const healthRespBlock = edgeSrc.slice(healthRespIdx, healthRespIdx + 260);
    assert(
      healthRespIdx >= 0 && !healthRespBlock.includes('assetCount') && !healthRespBlock.includes('usedBytes'),
      'GET público de saúde não deve expor assetCount nem usedBytes globais sem autenticação'
    );

    // Validação das chamadas cliente DELETE ?action=photo-stale e ?action=relay-purge-user
    const calls: Array<{ url: string; method: string; auth?: string }> = [];
    const mockFetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      calls.push({ url: String(url), method: String(init?.method || 'GET'), auth: headers.Authorization });
      return { ok: true, status: 200, text: async () => '{"ok":true}' } as Response;
    }) as typeof fetch;

    await deleteDatingPhotoFromStorage(
      'uid_m1_1',
      null,
      'tok_m1',
      'https://demo.supabase.co/functions/v1/dating-photo',
      mockFetch,
      { photoPath: 'datingPhotos/uid_m1_1/v_deadbeef12345678.webp', staleOnly: true }
    );
    await purgeUserRelayObjects(
      'uid_m1_1',
      'tok_m1',
      'https://demo.supabase.co/functions/v1/dating-photo',
      mockFetch
    );

    assert(
      calls.length === 2 &&
        calls[0].method === 'DELETE' &&
        calls[0].url.includes('action=photo-stale') &&
        calls[0].url.includes('photoPath=') &&
        calls[0].auth === 'Bearer tok_m1',
      'deleteDatingPhotoFromStorage com staleOnly deve enviar DELETE ?action=photo-stale&photoPath=... com Bearer'
    );
    assert(
      calls[1].method === 'DELETE' &&
        calls[1].url.includes('action=relay-purge-user') &&
        calls[1].url.includes('uid=uid_m1_1') &&
        calls[1].auth === 'Bearer tok_m1',
      'purgeUserRelayObjects deve enviar DELETE ?action=relay-purge-user&uid=... com Bearer'
    );

    const fnStart = identitySrc.indexOf('export async function deleteOwnAccountCompletely');
    const delBlock = identitySrc.slice(fnStart);
    const idxPurgeRelay = delBlock.indexOf('await purgeUserRelayObjects(uid, preDeletePhotoToken)');
    const idxUserDel = delBlock.indexOf('await user.delete()');
    assert(
      idxPurgeRelay !== -1 && idxUserDel !== -1 && idxPurgeRelay < idxUserDel,
      'Hard Delete deve chamar purgeUserRelayObjects estritamente antes de user.delete()'
    );
  });

  console.log(`\x1b[32m✔ Talk2TM Media Engine Phase 1 & 2: ${passed}/${total} cenários aprovados.\x1b[0m`);
  return { passed, total };
}
