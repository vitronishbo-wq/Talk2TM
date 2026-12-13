import {
  EncryptedChunkPacket,
  MediaEngineError,
} from './types';

export const DEFAULT_ENGINE_CHUNK_SIZE = 64 * 1024; // 64 KB — seguro para WebRTC DataChannel e baixa RAM

function getSubtle(): SubtleCrypto {
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!cryptoApi?.subtle) {
    throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'Web Crypto API subtle unavailable');
  }
  return cryptoApi.subtle;
}

export function getRandomBytes(length: number): Uint8Array {
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!cryptoApi?.getRandomValues) {
    throw new MediaEngineError('UNSUPPORTED_CAPABILITY', 'crypto.getRandomValues unavailable');
  }
  const out = new Uint8Array(length);
  cryptoApi.getRandomValues(out);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = (hex || '').trim().toLowerCase();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    throw new MediaEngineError('CRYPTO_INTEGRITY_FAILED', 'Invalid hex input');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  if (
    view.buffer instanceof ArrayBuffer &&
    view.byteOffset === 0 &&
    view.byteLength === view.buffer.byteLength
  ) {
    return view.buffer;
  }
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export async function computeSha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const subtle = getSubtle();
  const buf = data instanceof Uint8Array ? toArrayBuffer(data) : data;
  const digest = await subtle.digest('SHA-256', buf);
  return bytesToHex(new Uint8Array(digest));
}

export async function generateEphemeralEcdhKeyPair(): Promise<CryptoKeyPair> {
  const subtle = getSubtle();
  return await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
}

export async function exportEcdhPublicKeyJwk(publicKey: CryptoKey): Promise<JsonWebKey> {
  const subtle = getSubtle();
  const jwk = await subtle.exportKey('jwk', publicKey);
  return {
    kty: jwk.kty,
    crv: jwk.crv,
    x: jwk.x,
    y: jwk.y,
    ext: true,
  };
}

export async function importEcdhPublicKeyJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  const subtle = getSubtle();
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) {
    throw new MediaEngineError('CRYPTO_DECRYPT_FAILED', 'Invalid peer ECDH P-256 JWK');
  }
  return await subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
}

/**
 * Deriva chave AES-256-GCM de sessão usando ECDH (P-256) + HKDF-SHA256 vinculado ao transferId.
 * Garante Forward Secrecy por transferência sem expor segredos no Firestore ou Supabase.
 */
export async function deriveTransferAesKey(params: {
  ownPrivateKey: CryptoKey;
  peerPublicJwk: JsonWebKey;
  transferId: string;
  saltHex: string;
}): Promise<CryptoKey> {
  const subtle = getSubtle();
  const peerPubKey = await importEcdhPublicKeyJwk(params.peerPublicJwk);
  const sharedBits = await subtle.deriveBits(
    { name: 'ECDH', public: peerPubKey },
    params.ownPrivateKey,
    256
  );

  const hkdfBaseKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const saltBytes = hexToBytes(params.saltHex);
  const infoBytes = new TextEncoder().encode(`talk2tm-media-v2:${params.transferId}`);

  return await subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(saltBytes),
      info: toArrayBuffer(infoBytes),
    },
    hkdfBaseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Deriva IV único de 96 bits (12 bytes) por índice de chunk:
 * baseIV XOR bigEndianUint32(chunkIndex) nos últimos 4 bytes.
 * Impede colisão de (key, iv) mesmo retomando transferências parcialmente concluídas.
 */
export function deriveChunkIv(baseIvBytes: Uint8Array, chunkIndex: number): Uint8Array {
  if (baseIvBytes.length !== 12) {
    throw new MediaEngineError('CRYPTO_INTEGRITY_FAILED', 'Base IV must be 12 bytes');
  }
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
    throw new MediaEngineError('CRYPTO_INTEGRITY_FAILED', 'Invalid chunkIndex');
  }
  const iv = new Uint8Array(baseIvBytes);
  const idx = chunkIndex >>> 0;
  iv[8] ^= (idx >>> 24) & 0xff;
  iv[9] ^= (idx >>> 16) & 0xff;
  iv[10] ^= (idx >>> 8) & 0xff;
  iv[11] ^= idx & 0xff;
  return iv;
}

export async function encryptMediaChunk(params: {
  transferId: string;
  aesKey: CryptoKey;
  baseIvBytes: Uint8Array;
  index: number;
  totalChunks: number;
  plainBytes: ArrayBuffer;
}): Promise<EncryptedChunkPacket> {
  const subtle = getSubtle();
  const iv = deriveChunkIv(params.baseIvBytes, params.index);
  const aad = new TextEncoder().encode(`${params.transferId}:${params.index}:${params.totalChunks}`);

  const ciphertext = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
    },
    params.aesKey,
    params.plainBytes
  );

  const sha256Hex = await computeSha256Hex(ciphertext);
  return {
    transferId: params.transferId,
    index: params.index,
    totalChunks: params.totalChunks,
    ivHex: bytesToHex(iv),
    plainByteLength: params.plainBytes.byteLength,
    sha256Hex,
    ciphertext,
  };
}

export async function decryptMediaChunk(params: {
  packet: EncryptedChunkPacket;
  aesKey: CryptoKey;
  expectedBaseIvBytes?: Uint8Array;
}): Promise<ArrayBuffer> {
  const subtle = getSubtle();
  const { packet } = params;

  const actualSha = await computeSha256Hex(packet.ciphertext);
  if (actualSha !== packet.sha256Hex) {
    throw new MediaEngineError(
      'CRYPTO_INTEGRITY_FAILED',
      `SHA-256 mismatch on chunk ${packet.index}`,
      true
    );
  }

  const ivBytes = hexToBytes(packet.ivHex);
  if (params.expectedBaseIvBytes) {
    const expectedIv = deriveChunkIv(params.expectedBaseIvBytes, packet.index);
    if (bytesToHex(expectedIv) !== bytesToHex(ivBytes)) {
      throw new MediaEngineError(
        'CRYPTO_INTEGRITY_FAILED',
        `Chunk IV mismatch at index ${packet.index}`
      );
    }
  }

  const aad = new TextEncoder().encode(
    `${packet.transferId}:${packet.index}:${packet.totalChunks}`
  );

  try {
    return await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(ivBytes),
        additionalData: toArrayBuffer(aad),
      },
      params.aesKey,
      packet.ciphertext
    );
  } catch (err) {
    throw new MediaEngineError(
      'CRYPTO_DECRYPT_FAILED',
      err instanceof Error ? err.message : 'AES-GCM decrypt failed'
    );
  }
}

/**
 * Lê um Blob em fatias de `chunkSize` (streaming por slice, nunca carrega ficheiro inteiro em RAM),
 * calcula o root hash encadeado SHA-256 e cifra chunk a chunk on-demand.
 */
export async function computeBlobRootSha256InChunks(
  blob: Blob,
  chunkSize: number = DEFAULT_ENGINE_CHUNK_SIZE
): Promise<{ rootSha256Hex: string; totalChunks: number }> {
  const totalBytes = blob.size;
  const safeChunkSize = Math.max(16 * 1024, Math.min(256 * 1024, chunkSize));
  const totalChunks = Math.max(1, Math.ceil(totalBytes / safeChunkSize));
  const encoder = new TextEncoder();
  let runningChain = '';

  for (let i = 0; i < totalChunks; i++) {
    const start = i * safeChunkSize;
    const end = Math.min(totalBytes, start + safeChunkSize);
    const sliceBuf = await blob.slice(start, end).arrayBuffer();
    const chunkSha = await computeSha256Hex(sliceBuf);
    runningChain = await computeSha256Hex(encoder.encode(`${runningChain}:${i}:${chunkSha}`));
  }

  return { rootSha256Hex: runningChain, totalChunks };
}

export async function* streamEncryptBlobChunks(params: {
  blob: Blob;
  transferId: string;
  aesKey: CryptoKey;
  baseIvBytes: Uint8Array;
  chunkSize?: number;
  startIndex?: number;
}): AsyncGenerator<EncryptedChunkPacket, void, unknown> {
  const safeChunkSize = Math.max(
    16 * 1024,
    Math.min(256 * 1024, params.chunkSize ?? DEFAULT_ENGINE_CHUNK_SIZE)
  );
  const totalBytes = params.blob.size;
  const totalChunks = Math.max(1, Math.ceil(totalBytes / safeChunkSize));
  const startIdx = Math.max(0, params.startIndex ?? 0);

  for (let i = startIdx; i < totalChunks; i++) {
    const start = i * safeChunkSize;
    const end = Math.min(totalBytes, start + safeChunkSize);
    const plainBytes = await params.blob.slice(start, end).arrayBuffer();
    yield await encryptMediaChunk({
      transferId: params.transferId,
      aesKey: params.aesKey,
      baseIvBytes: params.baseIvBytes,
      index: i,
      totalChunks,
      plainBytes,
    });
  }
}
