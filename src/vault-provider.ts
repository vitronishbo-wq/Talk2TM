/**
 * Talk2TM — Contrato Portável de Cofre Local (Opção A / Etapa 1)
 *
 * Finalidade:
 * - Desacoplar totalmente o desbloqueio local (PIN de 6 dígitos / biometria futura)
 *   da autenticação remota no Firebase Auth (Email Link ou Google OAuth).
 * - Permitir substituição futura da implementação PWA por cofres nativos
 *   (Android Keystore / StrongBox + BiometricPrompt; iOS Keychain / Secure Enclave + LAContext)
 *   sem reescrever a lógica de sessão ou identidade em `src/identity.ts`.
 *
 * AVISO DE SEGURANÇA OBRIGATÓRIO (PWA TEMPORÁRIA):
 * - `WebCryptoVaultProvider` reporta SEMPRE `hardwareBacked: false`.
 * - A proteção em navegador (localStorage + WebCrypto) é INFERIOR ao hardware nativo.
 * - PBKDF2-SHA256 encarece cada tentativa individual, mas NÃO torna um PIN numérico
 *   de 6 dígitos (10^6 combinações) resistente a ataques de força bruta offline caso
 *   o armazenamento local do navegador seja extraído (XSS, extensão maliciosa ou backup).
 * - Este módulo NÃO armazena `pinFastHash`, hashes SHA-256 rápidos nem qualquer
 *   oráculo offline separado: a verificação do PIN ocorre exclusivamente pela tag de
 *   autenticação do AES-256-GCM ao decifrar o cofre.
 */

export type VaultBackendKind = 'web-crypto' | 'android-keystore' | 'ios-keychain';

export interface VaultRecordMeta {
  uid: string;
  backend: VaultBackendKind;
  /**
   * Na PWA é obrigatoriamente `false`.
   * Em implementações nativas, só pode retornar `true` após verificação real
   * de que a chave/item está protegido por Android Keystore ou iOS Keychain/Secure Enclave.
   */
  hardwareBacked: boolean;
  pinLength: 6;
  updatedAt: string;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface VaultProvider {
  readonly kind: VaultBackendKind;
  /** Nunca retornar `true` hardcoded sem verificação real de hardware nativo. */
  isHardwareBacked(): Promise<boolean>;
  hasVault(uid: string): Promise<boolean>;
  seal(params: {
    uid: string;
    pin: string;
    pinConfirm: string;
    payload: string;
  }): Promise<VaultRecordMeta>;
  unseal(params: { uid: string; pin: string }): Promise<string>;
  rotatePin(params: {
    uid: string;
    currentPin: string;
    newPin: string;
    newPinConfirm: string;
  }): Promise<VaultRecordMeta>;
  remove(uid: string): Promise<void>;
  /** Pontos de extensão para apps nativas Android/iOS (ausentes na PWA). */
  isDeviceAuthAvailable?(): Promise<boolean>;
  unsealWithDeviceAuth?(params: { uid: string }): Promise<string>;
}

export const PWA_VAULT_STORAGE_KEY = 'talk2tm_vault_v3';
export const PWA_VAULT_VERSION = 3 as const;
export const PWA_VAULT_PBKDF2_ITERATIONS = 210_000;

interface StoredPwaVaultRecord {
  v: typeof PWA_VAULT_VERSION;
  uid: string;
  backend: 'web-crypto';
  hardwareBacked: false;
  pinLength: 6;
  salt: string;
  iv: string;
  ciphertext: string;
  updatedAt: string;
}

interface StoredPwaVaultMap {
  [uid: string]: StoredPwaVaultRecord;
}

function getSubtleCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
    return globalThis.crypto;
  }
  throw new Error('WebCrypto indisponível neste ambiente.');
}

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  getSubtleCrypto().getRandomValues(bytes);
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  if (!hex || hex.length % 2 !== 0 || !/^[a-f0-9]+$/i.test(hex)) {
    throw new Error('Dados do cofre local corrompidos.');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function resolveDefaultStorage(storage?: KeyValueStorage): KeyValueStorage {
  if (storage) return storage;
  if (typeof localStorage !== 'undefined') return localStorage;
  throw new Error('Armazenamento local indisponível neste ambiente.');
}

function assertValidUid(uid: string): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  if (!clean || clean.length > 160) {
    throw new Error('Identificador de conta inválido para o cofre local.');
  }
  return clean;
}

/**
 * Valida estritamente PIN numérico de 6 dígitos exatos com confirmação obrigatória.
 */
export function validateSixDigitPinWithConfirm(
  pin: string,
  pinConfirm: string
): { valid: true; pin: string } | { valid: false; error: string } {
  const cleanPin = typeof pin === 'string' ? pin.trim() : '';
  const cleanConfirm = typeof pinConfirm === 'string' ? pinConfirm.trim() : '';

  if (!/^\d{6}$/.test(cleanPin)) {
    return { valid: false, error: 'O PIN local deve conter exatamente 6 dígitos numéricos.' };
  }
  if (!/^\d{6}$/.test(cleanConfirm)) {
    return { valid: false, error: 'Confirma o PIN local com exatamente 6 dígitos numéricos.' };
  }
  if (cleanPin !== cleanConfirm) {
    return { valid: false, error: 'Os PINs digitados não coincidem.' };
  }
  return { valid: true, pin: cleanPin };
}

function validateSixDigitPinOnly(pin: string): string {
  const cleanPin = typeof pin === 'string' ? pin.trim() : '';
  if (!/^\d{6}$/.test(cleanPin)) {
    throw new Error('O PIN local deve conter exatamente 6 dígitos numéricos.');
  }
  return cleanPin;
}

function buildVaultAad(uid: string, backend: VaultBackendKind): Uint8Array {
  return new TextEncoder().encode(`talk2tm:vault-aad:v3|${uid}|${backend}`);
}

async function derivePwaVaultAesKey(
  pin: string,
  uid: string,
  saltHex: string
): Promise<CryptoKey> {
  const crypto = getSubtleCrypto();
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(pin)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(encoder.encode(`talk2tm:local-vault:v3:${uid}:${saltHex}`)),
      iterations: PWA_VAULT_PBKDF2_ITERATIONS,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function isStoredRecordValid(raw: unknown, expectedUid: string): raw is StoredPwaVaultRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    r.v === PWA_VAULT_VERSION &&
    r.uid === expectedUid &&
    r.backend === 'web-crypto' &&
    r.hardwareBacked === false &&
    r.pinLength === 6 &&
    typeof r.salt === 'string' &&
    r.salt.length >= 32 &&
    typeof r.iv === 'string' &&
    r.iv.length === 24 &&
    typeof r.ciphertext === 'string' &&
    r.ciphertext.length >= 32 &&
    typeof r.updatedAt === 'string' &&
    r.updatedAt.length > 0
  );
}

/**
 * Implementação PWA temporária baseada em WebCrypto (PBKDF2-SHA256 + AES-256-GCM).
 *
 * Limitações conhecidas e explícitas:
 * - `hardwareBacked` é sempre `false`.
 * - Não possui `pinFastHash` nem qualquer verificador rápido offline.
 * - `extractable: false` no WebCrypto NÃO é proteção por hardware: um atacante
 *   com leitura do storage local pode re-derivar a chave testando PINs offline.
 */
export class WebCryptoVaultProvider implements VaultProvider {
  public readonly kind = 'web-crypto' as const;
  private readonly storageKey: string;
  private readonly injectedStorage?: KeyValueStorage;

  constructor(options?: { storage?: KeyValueStorage; storageKey?: string }) {
    this.injectedStorage = options?.storage;
    this.storageKey = options?.storageKey || PWA_VAULT_STORAGE_KEY;
  }

  public async isHardwareBacked(): Promise<boolean> {
    return false;
  }

  private getStorage(): KeyValueStorage {
    return resolveDefaultStorage(this.injectedStorage);
  }

  private readMap(): StoredPwaVaultMap {
    const raw = this.getStorage().getItem(this.storageKey);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }
      return parsed as StoredPwaVaultMap;
    } catch {
      return {};
    }
  }

  private writeMap(map: StoredPwaVaultMap): void {
    const storage = this.getStorage();
    if (Object.keys(map).length === 0) {
      storage.removeItem(this.storageKey);
      return;
    }
    storage.setItem(this.storageKey, JSON.stringify(map));
  }

  public async hasVault(uid: string): Promise<boolean> {
    const cleanUid = assertValidUid(uid);
    const map = this.readMap();
    return isStoredRecordValid(map[cleanUid], cleanUid);
  }

  public async seal(params: {
    uid: string;
    pin: string;
    pinConfirm: string;
    payload: string;
  }): Promise<VaultRecordMeta> {
    const cleanUid = assertValidUid(params.uid);
    const pinCheck = validateSixDigitPinWithConfirm(params.pin, params.pinConfirm);
    if (pinCheck.valid === false) {
      throw new Error(pinCheck.error);
    }
    if (typeof params.payload !== 'string') {
      throw new Error('Conteúdo inválido para o cofre local.');
    }

    const salt = bytesToHex(getRandomBytes(16));
    const iv = getRandomBytes(12);
    const aad = buildVaultAad(cleanUid, this.kind);
    const aesKey = await derivePwaVaultAesKey(pinCheck.pin, cleanUid, salt);
    const encrypted = await getSubtleCrypto().subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
      },
      aesKey,
      toArrayBuffer(new TextEncoder().encode(params.payload))
    );

    const updatedAt = new Date().toISOString();
    const record: StoredPwaVaultRecord = {
      v: PWA_VAULT_VERSION,
      uid: cleanUid,
      backend: 'web-crypto',
      hardwareBacked: false,
      pinLength: 6,
      salt,
      iv: bytesToHex(iv),
      ciphertext: bytesToHex(new Uint8Array(encrypted)),
      updatedAt,
    };

    const map = this.readMap();
    map[cleanUid] = record;
    this.writeMap(map);

    return {
      uid: cleanUid,
      backend: this.kind,
      hardwareBacked: false,
      pinLength: 6,
      updatedAt,
    };
  }

  public async unseal(params: { uid: string; pin: string }): Promise<string> {
    const cleanUid = assertValidUid(params.uid);
    const cleanPin = validateSixDigitPinOnly(params.pin);
    const map = this.readMap();
    const record = map[cleanUid];
    if (!isStoredRecordValid(record, cleanUid)) {
      throw new Error('Cofre local não encontrado ou corrompido.');
    }

    const aesKey = await derivePwaVaultAesKey(cleanPin, cleanUid, record.salt);
    const aad = buildVaultAad(cleanUid, this.kind);
    try {
      const decrypted = await getSubtleCrypto().subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(hexToBytes(record.iv)),
          additionalData: toArrayBuffer(aad),
        },
        aesKey,
        toArrayBuffer(hexToBytes(record.ciphertext))
      );
      return new TextDecoder().decode(decrypted);
    } catch {
      throw new Error('PIN local incorreto ou integridade do cofre inválida.');
    }
  }

  public async rotatePin(params: {
    uid: string;
    currentPin: string;
    newPin: string;
    newPinConfirm: string;
  }): Promise<VaultRecordMeta> {
    const cleanUid = assertValidUid(params.uid);
    const newPinCheck = validateSixDigitPinWithConfirm(params.newPin, params.newPinConfirm);
    if (newPinCheck.valid === false) {
      throw new Error(newPinCheck.error);
    }
    const payload = await this.unseal({ uid: cleanUid, pin: params.currentPin });
    return this.seal({
      uid: cleanUid,
      pin: newPinCheck.pin,
      pinConfirm: newPinCheck.pin,
      payload,
    });
  }

  public async remove(uid: string): Promise<void> {
    const cleanUid = assertValidUid(uid);
    const map = this.readMap();
    if (cleanUid in map) {
      delete map[cleanUid];
      this.writeMap(map);
    }
  }
}
