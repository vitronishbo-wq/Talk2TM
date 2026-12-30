/**
 * Talk2TM — Gerenciador de Identidade & Cofre Local Criptografado
 *
 * Responsabilidades:
 * 1. Identidade por utilizador único (ex: Truman01), telefone normalizado E.164 (+244 padrão) e e-mail real ativado por link.
 * 2. Geração interna silenciosa de Talk2TM ID (TM-XXXX-XXXX) como vínculo técnico bilateral (nunca exibido ao utilizador).
 * 3. Senha interna do Firebase Auth de alta entropia (32 caracteres aleatórios) totalmente independente do PIN numérico.
 * 4. Cofre local multi-conta encriptado com AES-256-GCM + PBKDF2(PIN) + hash rápido com sal para desbloqueio direto pelo PIN (>= 6 dígitos).
 * 5. Zero armazenamento em Base64/texto simples de PIN ou credencial Auth.
 */

import {
  LocalOnboardingProgress,
  LoginDirectoryEntry,
  OnboardingWizardStepId,
  PhoneDirectoryEntry,
  PublicDirectoryEntry,
  UsernameDirectoryEntry,
  UserPrivacySettings,
  UserProfile,
  UserAccount,
} from './types';
import {
  clearLocalCachedUserPrivacy,
  saveLocalCachedUserPrivacy,
} from './privacy';
import {
  getFirebaseDB,
  getFirebaseAuth,
  initFirebase,
  syncAuthState,
  trackOngoingAuthPromise,
} from './firebase/firestore';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  updatePassword,
  sendEmailVerification,
  applyActionCode,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  EmailAuthProvider,
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  linkWithPopup,
  reauthenticateWithCredential,
  verifyBeforeUpdateEmail,
  User,
} from 'firebase/auth';
import {
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  collection,
  query,
  where,
  limit,
  writeBatch,
  DocumentReference,
} from 'firebase/firestore';
import {
  normalizePhoneNumber,
  maskPhoneNumber,
  hashPhoneNumber,
} from './utils/phone';
import { t } from './i18n';
import { checkAccountCreationThrottle, recordAccountCreationAttempt } from './safety';
import {
  clearAccountScopedIndexedDBData,
  getLocalConversationsForUser,
} from './storage/indexeddb';
import { deleteDatingPhotoFromStorage } from './media/photo';
import {
  AllowedUser,
  LEGACY_MIGRATION_CONFIG,
  USER_AUTH_CREDENTIALS,
  getLegacyOriginForEmail,
} from './config';

const LOCAL_IDENTITY_V1_KEY = 'talk2tm_identity_v1';
const LOCAL_VAULT_V2_KEY = 'talk2tm_identities_v2';
const LOCAL_ONBOARDING_V1_KEY = 'talk2tm_onboarding_v1';
const PIN_GUARD_STORAGE_KEY = 'talk2tm_pin_guard_v1';
const PIN_GUARD_STALE_RESET_MS = 30 * 60_000;
const PIN_PROGRESSIVE_DELAYS_MS = [
  0,
  0,
  0,
  2_000,
  5_000,
  15_000,
  60_000,
  300_000,
  900_000,
] as const;
const RESERVED_SYSTEM_PINS = new Set(['852456', '135790']);
const PROTECTED_LEGACY_UIDS = new Set(['uid_truman_852456', 'uid_maezinha_135790']);

export function isProtectedLegacyUid(uid?: string | null): boolean {
  return Boolean(uid && PROTECTED_LEGACY_UIDS.has(uid));
}

export interface LocalIdentity {
  uid: string;
  talk2tmId: string;
  username?: string;
  displayName: string;
  internalEmail: string;
  emailVerified?: boolean;
  /** Usado apenas por legado/testes unitários de migração; contas modernas nunca gravam este campo no disco. */
  internalSecret?: string;
  phoneHash?: string;
  phoneMasked?: string;
  /** Sal por conta (hex) usado na derivação da credencial Auth portável e do diretório cego. */
  accountSalt?: string;
  /** Indica se a conta já usa credencial portável derivada de PIN+accountSalt e índice loginDirectory v2. */
  portableAuthSynced?: boolean;
  /** Pendente de sincronização com Firebase Auth / loginDirectory após troca offline de PIN. */
  pendingAuthSync?: boolean;
  /** Telefone E.164 selado localmente por AES-GCM com a chave do cofre (nunca em texto puro no localStorage). */
  vaultPhoneIv?: string;
  vaultPhoneCiphertext?: string;
  pinLength?: number;
  pinSalt?: string;
  pinFastHash?: string;
  vaultIv?: string;
  vaultCiphertext?: string;
  legacyOrigin?: AllowedUser;
  registrationCompleted?: boolean;
  requiresGoogleLink?: boolean;
  googleLinked?: boolean;
  googleEmail?: string;
  pendingEmail?: string;
  createdAt: string;
}

interface LocalVaultStore {
  activeUid: string | null;
  accounts: LocalIdentity[];
}

export interface RegisterAccountParams {
  username: string;
  phone: string;
  email: string;
  pin: string;
}

export interface RegisterAccountResult {
  identity: LocalIdentity;
  e164Phone: string;
  email: string;
  emailVerified: boolean;
}

function getWebCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
    return globalThis.crypto;
  }
  throw new Error(t('err.webCryptoUnavailable'));
}

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (!clean || clean.length % 2 !== 0) {
    throw new Error(t('err.corruptedCrypto'));
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Gera um identificador interno de vínculo bilateral no formato estrito TM-XXXX-XXXX.
 */
export function generateTalk2TMId(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const array = getRandomBytes(8);
  const p1 = Array.from(array.slice(0, 4))
    .map((b) => chars[b % chars.length])
    .join('');
  const p2 = Array.from(array.slice(4, 8))
    .map((b) => chars[b % chars.length])
    .join('');
  return `TM-${p1}-${p2}`;
}

/**
 * Gera uma credencial interna de alta entropia (32 caracteres aleatórios) para o Firebase Auth.
 * Totalmente independente do PIN numérico local do utilizador.
 */
export function generateInternalSecret(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
  const array = getRandomBytes(32);
  return Array.from(array)
    .map((b) => chars[b % chars.length])
    .join('');
}

/**
 * Valida o nome de utilizador público (ex: Truman01), 3 a 24 caracteres alfanuméricos, ponto ou underscore.
 */
export function validateUsername(
  raw: string
): { valid: boolean; username: string; usernameLower: string; error?: string } {
  const trimmed = (raw || '').trim();
  const usernameLower = trimmed.toLowerCase();
  if (!trimmed) {
    return { valid: false, username: '', usernameLower: '', error: t('err.nameRequired') };
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._]{2,23}$/.test(trimmed)) {
    return {
      valid: false,
      username: trimmed,
      usernameLower,
      error: t('err.usernameFormat'),
    };
  }
  return { valid: true, username: trimmed, usernameLower };
}

/**
 * Valida o e-mail real obrigatório da conta (rejeita vazio e o domínio interno @talk2tm.internal).
 */
export function validateAccountEmail(
  raw: string
): { valid: boolean; email?: string; error?: string } {
  const trimmed = (raw || '').trim().toLowerCase();
  if (!trimmed) {
    return { valid: false, error: t('err.emailRequired') };
  }
  if (trimmed.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { valid: false, error: t('err.invalidEmail') };
  }
  if (trimmed.endsWith('@talk2tm.internal')) {
    return { valid: false, error: t('err.emailPersonalRequired') };
  }
  return { valid: true, email: trimmed };
}

/**
 * Hash rápido com sal por conta para verificação instantânea (<2ms) de PIN na calculadora.
 */
export async function hashPinFast(pin: string, pinSalt: string): Promise<string> {
  const webCrypto = getWebCrypto();
  const payload = new TextEncoder().encode(`talk2tm:pin:v1:${pinSalt}:${pin}`);
  const digest = await webCrypto.subtle.digest('SHA-256', toArrayBuffer(payload));
  return bytesToHex(new Uint8Array(digest));
}

async function deriveVaultAesKey(pin: string, pinSalt: string): Promise<CryptoKey> {
  const webCrypto = getWebCrypto();
  const encoder = new TextEncoder();
  const baseKey = await webCrypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(pin)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return await webCrypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(encoder.encode(`talk2tm:vault:v1:${pinSalt}`)),
      iterations: 100_000,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Sela a credencial Auth com o PIN numérico do aparelho via PBKDF2 + AES-256-GCM.
 */
export async function sealAuthSecretWithPin(
  authPassword: string,
  pin: string,
  existingSalt?: string
): Promise<{
  pinSalt: string;
  pinFastHash: string;
  vaultIv: string;
  vaultCiphertext: string;
  pinLength: number;
}> {
  const pinSalt = existingSalt || bytesToHex(getRandomBytes(16));
  const iv = getRandomBytes(12);
  const aesKey = await deriveVaultAesKey(pin, pinSalt);
  const encrypted = await getWebCrypto().subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(new TextEncoder().encode(authPassword))
  );
  const pinFastHash = await hashPinFast(pin, pinSalt);
  return {
    pinSalt,
    pinFastHash,
    vaultIv: bytesToHex(iv),
    vaultCiphertext: bytesToHex(new Uint8Array(encrypted)),
    pinLength: pin.length,
  };
}

/**
 * Decifra a credencial Auth na memória RAM usando o PIN numérico fornecido.
 * Falha com erro se o PIN estiver incorreto (integridade AES-GCM).
 */
export async function unsealAuthSecretWithPin(
  identity: Pick<LocalIdentity, 'pinSalt' | 'vaultIv' | 'vaultCiphertext' | 'internalSecret'>,
  pin: string
): Promise<string> {
  if (identity.vaultCiphertext && identity.vaultIv && identity.pinSalt) {
    const aesKey = await deriveVaultAesKey(pin, identity.pinSalt);
    try {
      const decrypted = await getWebCrypto().subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(hexToBytes(identity.vaultIv)) },
        aesKey,
        toArrayBuffer(hexToBytes(identity.vaultCiphertext))
      );
      return new TextDecoder().decode(decrypted);
    } catch {
      throw new Error(t('err.wrongPinAccount'));
    }
  }
  if (identity.internalSecret) {
    return identity.internalSecret;
  }
  throw new Error(t('err.localCredentialUnavailable'));
}

export async function sealPhoneForVault(
  e164Phone: string,
  pin: string,
  pinSalt: string
): Promise<{ vaultPhoneIv: string; vaultPhoneCiphertext: string } | null> {
  const cleanPhone = (e164Phone || '').trim();
  if (!cleanPhone || !pinSalt) return null;
  const iv = getRandomBytes(12);
  const aesKey = await deriveVaultAesKey(pin, pinSalt);
  const encrypted = await getWebCrypto().subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(new TextEncoder().encode(cleanPhone))
  );
  return {
    vaultPhoneIv: bytesToHex(iv),
    vaultPhoneCiphertext: bytesToHex(new Uint8Array(encrypted)),
  };
}

async function sealVaultCredentialsBundle(
  authPassword: string,
  e164Phone: string,
  pin: string,
  existingSalt?: string
): Promise<{
  pinSalt: string;
  pinFastHash: string;
  vaultIv: string;
  vaultCiphertext: string;
  pinLength: number;
  vaultPhoneIv?: string;
  vaultPhoneCiphertext?: string;
}> {
  const pinSalt = existingSalt || bytesToHex(getRandomBytes(16));
  const authIv = getRandomBytes(12);
  const cleanPhone = (e164Phone || '').trim();
  const hasPhone = Boolean(cleanPhone && pinSalt);
  const phoneIv = hasPhone ? getRandomBytes(12) : null;

  const [aesKey, pinFastHash] = await Promise.all([
    deriveVaultAesKey(pin, pinSalt),
    hashPinFast(pin, pinSalt),
  ]);

  const encoder = new TextEncoder();
  const [encryptedAuth, encryptedPhone] = await Promise.all([
    getWebCrypto().subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(authIv) },
      aesKey,
      toArrayBuffer(encoder.encode(authPassword))
    ),
    phoneIv
      ? getWebCrypto().subtle.encrypt(
          { name: 'AES-GCM', iv: toArrayBuffer(phoneIv) },
          aesKey,
          toArrayBuffer(encoder.encode(cleanPhone))
        )
      : Promise.resolve(null),
  ]);

  return {
    pinSalt,
    pinFastHash,
    vaultIv: bytesToHex(authIv),
    vaultCiphertext: bytesToHex(new Uint8Array(encryptedAuth)),
    pinLength: pin.length,
    ...(phoneIv && encryptedPhone
      ? {
          vaultPhoneIv: bytesToHex(phoneIv),
          vaultPhoneCiphertext: bytesToHex(new Uint8Array(encryptedPhone)),
        }
      : {}),
  };
}

export async function unsealPhoneFromVault(
  identity: Pick<LocalIdentity, 'pinSalt' | 'vaultPhoneIv' | 'vaultPhoneCiphertext'>,
  pin: string
): Promise<string | null> {
  if (!identity.pinSalt || !identity.vaultPhoneIv || !identity.vaultPhoneCiphertext || !pin) {
    return null;
  }
  try {
    const aesKey = await deriveVaultAesKey(pin, identity.pinSalt);
    const decrypted = await getWebCrypto().subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(hexToBytes(identity.vaultPhoneIv)) },
      aesKey,
      toArrayBuffer(hexToBytes(identity.vaultPhoneCiphertext))
    );
    const value = new TextDecoder().decode(decrypted).trim();
    return value.startsWith('+') ? value : null;
  } catch {
    return null;
  }
}

export type LoginIdentifierKind = 'email' | 'phone' | 'username';

export type ParsedLoginIdentifier =
  | {
      valid: true;
      kind: LoginIdentifierKind;
      normalized: string;
      lookupTag: string;
    }
  | {
      valid: false;
      error: string;
    };

/**
 * Deteta e normaliza o identificador único de entrada (Telefone E.164, @utilizador ou E-mail).
 */
export function parseLoginIdentifier(raw: string): ParsedLoginIdentifier {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, error: t('login.errIdentifierRequired') };
  }

  if (trimmed.startsWith('@')) {
    const uCheck = validateUsername(trimmed.slice(1));
    if (!uCheck.valid) {
      return { valid: false, error: t('login.errInvalidIdentifier') };
    }
    return {
      valid: true,
      kind: 'username',
      normalized: uCheck.usernameLower,
      lookupTag: `username:${uCheck.usernameLower}`,
    };
  }

  if (trimmed.includes('@')) {
    const emailCheck = validateAccountEmail(trimmed);
    if (!emailCheck.valid || !emailCheck.email) {
      return { valid: false, error: emailCheck.error || t('login.errInvalidIdentifier') };
    }
    return {
      valid: true,
      kind: 'email',
      normalized: emailCheck.email,
      lookupTag: `email:${emailCheck.email}`,
    };
  }

  if (trimmed.startsWith('+') || /^[\d\s().-]+$/.test(trimmed)) {
    const phoneCheck = normalizePhoneNumber(trimmed);
    if (!phoneCheck.valid || !phoneCheck.e164) {
      return { valid: false, error: phoneCheck.error || t('login.errInvalidIdentifier') };
    }
    return {
      valid: true,
      kind: 'phone',
      normalized: phoneCheck.e164,
      lookupTag: `phone:${phoneCheck.e164}`,
    };
  }

  const userCheck = validateUsername(trimmed);
  if (userCheck.valid) {
    return {
      valid: true,
      kind: 'username',
      normalized: userCheck.usernameLower,
      lookupTag: `username:${userCheck.usernameLower}`,
    };
  }

  return { valid: false, error: t('login.errInvalidIdentifier') };
}

/**
 * Deriva o ID de pesquisa cego (SHA-256 hex) usado como chave em /loginDirectory/{lookupId}.
 */
export async function buildLoginLookupId(lookupTag: string): Promise<string> {
  const webCrypto = getWebCrypto();
  const payload = new TextEncoder().encode(`talk2tm:login-id:v2:${lookupTag}`);
  const digest = await webCrypto.subtle.digest('SHA-256', toArrayBuffer(payload));
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Deriva a credencial Firebase Auth portável (32 bytes Base64URL) a partir de PIN + sal por conta.
 * O PIN puro nunca é enviado como senha ao Firebase Auth.
 */
export async function derivePortableAuthCredential(pin: string, accountSalt: string): Promise<string> {
  const cleanPin = (pin || '').trim();
  const cleanSalt = (accountSalt || '').trim();
  if (!cleanPin || !cleanSalt) {
    throw new Error(t('err.corruptedCrypto'));
  }
  const webCrypto = getWebCrypto();
  const encoder = new TextEncoder();
  const baseKey = await webCrypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(cleanPin)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await webCrypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(encoder.encode(`talk2tm:auth:v2:${cleanSalt}`)),
      iterations: 150_000,
    },
    baseKey,
    256
  );
  return bytesToBase64Url(new Uint8Array(bits));
}

async function deriveLoginDirectoryAesKey(
  pin: string,
  lookupTag: string,
  accountSalt: string
): Promise<CryptoKey> {
  const webCrypto = getWebCrypto();
  const encoder = new TextEncoder();
  const baseKey = await webCrypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(`${pin.trim()}:${lookupTag}`)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return await webCrypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(encoder.encode(`talk2tm:dir:v2:${accountSalt}`)),
      iterations: 150_000,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function sealLoginDirectoryEntry(params: {
  uid: string;
  email: string;
  pin: string;
  lookupTag: string;
  accountSalt: string;
  updatedAt?: string;
}): Promise<LoginDirectoryEntry> {
  const lookupId = await buildLoginLookupId(params.lookupTag);
  const iv = getRandomBytes(12);
  const aesKey = await deriveLoginDirectoryAesKey(params.pin, params.lookupTag, params.accountSalt);
  const payload = JSON.stringify({ e: params.email.trim().toLowerCase() });
  const encrypted = await getWebCrypto().subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(new TextEncoder().encode(payload))
  );
  return {
    lookupId,
    uid: params.uid,
    salt: params.accountSalt,
    iv: bytesToHex(iv),
    ciphertext: bytesToHex(new Uint8Array(encrypted)),
    v: 2,
    updatedAt: params.updatedAt || new Date().toISOString(),
  };
}

export async function unsealLoginDirectoryEmail(
  entry: LoginDirectoryEntry,
  pin: string,
  lookupTag: string
): Promise<string> {
  if (!entry || entry.v !== 2 || !entry.salt || !entry.iv || !entry.ciphertext) {
    throw new Error(t('login.errInvalidCredentials'));
  }
  try {
    const aesKey = await deriveLoginDirectoryAesKey(pin, lookupTag, entry.salt);
    const decrypted = await getWebCrypto().subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(hexToBytes(entry.iv)) },
      aesKey,
      toArrayBuffer(hexToBytes(entry.ciphertext))
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as { e?: string };
    const email = typeof parsed?.e === 'string' ? parsed.e.trim().toLowerCase() : '';
    if (!email || !email.includes('@')) {
      throw new Error('invalid_payload');
    }
    return email;
  } catch {
    throw new Error(t('login.errInvalidCredentials'));
  }
}

export async function writeLoginDirectoryEntries(
  db: NonNullable<ReturnType<typeof getFirebaseDB>>,
  params: {
    uid: string;
    email: string;
    pin: string;
    accountSalt: string;
    usernameLower?: string;
    e164Phone?: string;
  }
): Promise<void> {
  const cleanEmail = (params.email || '').trim().toLowerCase();
  const cleanPin = (params.pin || '').trim();
  if (!params.uid || !cleanEmail || !cleanPin || !params.accountSalt) return;
  if (PROTECTED_LEGACY_UIDS.has(params.uid) || cleanEmail.endsWith('@talk2tm.internal')) return;

  const tags: string[] = [`email:${cleanEmail}`];
  const cleanUsername = (params.usernameLower || '').trim().toLowerCase();
  if (cleanUsername && /^[a-z0-9._]{3,30}$/.test(cleanUsername)) {
    tags.push(`username:${cleanUsername}`);
  }
  const cleanPhone = (params.e164Phone || '').trim();
  if (cleanPhone && cleanPhone.startsWith('+')) {
    tags.push(`phone:${cleanPhone}`);
  }

  const updatedAt = new Date().toISOString();
  await Promise.all(
    tags.map(async (lookupTag) => {
      const entry = await sealLoginDirectoryEntry({
        uid: params.uid,
        email: cleanEmail,
        pin: cleanPin,
        lookupTag,
        accountSalt: params.accountSalt,
        updatedAt,
      });
      await setDoc(doc(db, 'loginDirectory', entry.lookupId), entry);
    })
  );
}

function getStorageOrNull(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  return storage || (typeof localStorage !== 'undefined' ? localStorage : null);
}

function readVaultStore(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): LocalVaultStore {
  const s = getStorageOrNull(storage);
  if (!s) return { activeUid: null, accounts: [] };

  try {
    const rawV2 = s.getItem(LOCAL_VAULT_V2_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<LocalVaultStore>;
      const accounts = Array.isArray(parsed?.accounts)
        ? parsed.accounts.filter((a) => a && a.uid && a.talk2tmId)
        : [];
      return {
        activeUid: parsed?.activeUid || accounts[0]?.uid || null,
        accounts,
      };
    }

    // Migração passiva de talk2tm_identity_v1 se existir
    const rawV1 = s.getItem(LOCAL_IDENTITY_V1_KEY);
    if (rawV1) {
      const legacy = JSON.parse(rawV1) as LocalIdentity;
      if (legacy && legacy.uid && legacy.talk2tmId) {
        return {
          activeUid: legacy.uid,
          accounts: [legacy],
        };
      }
    }
  } catch {
    // Falha silenciosa se JSON inválido
  }
  return { activeUid: null, accounts: [] };
}

function writeVaultStore(
  store: LocalVaultStore,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  const s = getStorageOrNull(storage);
  if (!s) return;
  try {
    s.setItem(LOCAL_VAULT_V2_KEY, JSON.stringify(store));
  } catch {
    // Falha silenciosa se armazenamento restrito
  }
}

export function getAllLocalIdentities(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): LocalIdentity[] {
  return readVaultStore(storage).accounts;
}

export function getActiveVaultPinLengths(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): number[] {
  const lengths = new Set<number>();
  for (const acc of readVaultStore(storage).accounts) {
    if (typeof acc.pinLength === 'number' && acc.pinLength >= 6) {
      lengths.add(acc.pinLength);
    }
  }
  return Array.from(lengths).sort((a, b) => a - b);
}

export function upsertLocalIdentity(
  identity: LocalIdentity,
  setActive: boolean = true,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  const store = readVaultStore(storage);
  const { internalSecret: _discardedSecret, ...identityWithoutSecret } = identity;
  // Nunca persiste internalSecret; preserva metadados de migração mesmo com cofre criptografado
  const sanitized: LocalIdentity = identity.vaultCiphertext
    ? {
        uid: identity.uid,
        talk2tmId: identity.talk2tmId,
        ...(identity.username ? { username: identity.username } : {}),
        displayName: identity.displayName,
        internalEmail: identity.internalEmail,
        ...(typeof identity.emailVerified === 'boolean'
          ? { emailVerified: identity.emailVerified }
          : {}),
        phoneHash: identity.phoneHash,
        phoneMasked: identity.phoneMasked,
        ...(identity.accountSalt ? { accountSalt: identity.accountSalt } : {}),
        ...(typeof identity.portableAuthSynced === 'boolean'
          ? { portableAuthSynced: identity.portableAuthSynced }
          : {}),
        ...(typeof identity.pendingAuthSync === 'boolean'
          ? { pendingAuthSync: identity.pendingAuthSync }
          : {}),
        ...(identity.vaultPhoneIv && identity.vaultPhoneCiphertext
          ? {
              vaultPhoneIv: identity.vaultPhoneIv,
              vaultPhoneCiphertext: identity.vaultPhoneCiphertext,
            }
          : {}),
        ...(identity.legacyOrigin ? { legacyOrigin: identity.legacyOrigin } : {}),
        ...(typeof identity.registrationCompleted === 'boolean'
          ? { registrationCompleted: identity.registrationCompleted }
          : {}),
        ...(typeof identity.requiresGoogleLink === 'boolean'
          ? { requiresGoogleLink: identity.requiresGoogleLink }
          : {}),
        ...(typeof identity.googleLinked === 'boolean'
          ? { googleLinked: identity.googleLinked }
          : {}),
        ...(identity.googleEmail ? { googleEmail: identity.googleEmail } : {}),
        ...(identity.pendingEmail ? { pendingEmail: identity.pendingEmail } : {}),
        pinLength: identity.pinLength,
        pinSalt: identity.pinSalt,
        pinFastHash: identity.pinFastHash,
        vaultIv: identity.vaultIv,
        vaultCiphertext: identity.vaultCiphertext,
        createdAt: identity.createdAt,
      }
    : identityWithoutSecret;

  const idx = store.accounts.findIndex((a) => a.uid === sanitized.uid);
  if (idx >= 0) {
    store.accounts[idx] = sanitized;
  } else {
    store.accounts.push(sanitized);
  }
  if (setActive || !store.activeUid) {
    store.activeUid = sanitized.uid;
  }
  writeVaultStore(store, storage);
}

/**
 * Salva identidade ativa no cofre local do dispositivo (compatível com testes legados).
 */
export function saveLocalIdentity(
  identity: LocalIdentity,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  upsertLocalIdentity(identity, true, storage);
}

/**
 * Recupera a identidade ativa configurada no dispositivo.
 */
export function getLocalIdentity(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): LocalIdentity | null {
  const store = readVaultStore(storage);
  if (store.accounts.length === 0) return null;
  if (store.activeUid) {
    const active = store.accounts.find((a) => a.uid === store.activeUid);
    if (active) return active;
  }
  return store.accounts[0] || null;
}

/**
 * Limpa identidades do dispositivo.
 */
export function clearLocalIdentity(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  const s = getStorageOrNull(storage);
  if (!s) return;
  try {
    s.removeItem(LOCAL_VAULT_V2_KEY);
    s.removeItem(LOCAL_IDENTITY_V1_KEY);
    s.removeItem(LOCAL_ONBOARDING_V1_KEY);
  } catch {
    // Falha silenciosa
  }
}

export const TALK2TM_RESET_EPOCH = '2';
const RESET_EPOCH_STORAGE_KEY = 'talk2tm_vault_epoch';
const PRESERVED_LEGACY_EMAILS = new Set([
  'truman@talk2tm.internal',
  'maezinha@talk2tm.internal',
]);

/**
 * Executa uma limpeza única de contas locais criadas antes da época atual (v2),
 * preservando integralmente o acesso e histórico local de Truman e Mãezinha.
 */
export function applyLocalResetEpochIfNeeded(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
    length?: number;
    key?: (index: number) => string | null;
  },
  activeAuthEmail?: string | null
): { cleared: boolean; shouldSignOutAuth: boolean } {
  const s = (storage || (typeof localStorage !== 'undefined' ? localStorage : null)) as
    | (Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
        length?: number;
        key?: (index: number) => string | null;
      })
    | null;
  if (!s) {
    return { cleared: false, shouldSignOutAuth: false };
  }

  try {
    if (s.getItem(RESET_EPOCH_STORAGE_KEY) === TALK2TM_RESET_EPOCH) {
      return { cleared: false, shouldSignOutAuth: false };
    }

    const normalizedEmail = (activeAuthEmail || '').trim().toLowerCase();
    const shouldSignOutAuth = Boolean(normalizedEmail) && !PRESERVED_LEGACY_EMAILS.has(normalizedEmail);

    s.removeItem(LOCAL_VAULT_V2_KEY);
    s.removeItem(LOCAL_IDENTITY_V1_KEY);
    s.removeItem(LOCAL_ONBOARDING_V1_KEY);
    s.removeItem('talk2tm_session');

    // Remove monitorContext apenas se pertencia a uma conversa bilateral (mantém truman-maezinha intacto)
    const rawMonitor = s.getItem('talk2tm_monitor_v1');
    if (rawMonitor) {
      try {
        const parsed = JSON.parse(rawMonitor) as { isConversation?: boolean; channelId?: string };
        if (parsed?.isConversation || (typeof parsed?.channelId === 'string' && parsed.channelId.startsWith('conv_'))) {
          s.removeItem('talk2tm_monitor_v1');
        }
      } catch {
        s.removeItem('talk2tm_monitor_v1');
      }
    }

    if (typeof s.length === 'number' && typeof s.key === 'function') {
      const keysToRemove: string[] = [];
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (!k) continue;
        if (
          k.startsWith('talk2tm_last_conv_') ||
          k.startsWith('ttm_last_read_conv_') ||
          k.startsWith('talk2tm_hidden_conv_')
        ) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => s.removeItem(k));
    }

    s.setItem(RESET_EPOCH_STORAGE_KEY, TALK2TM_RESET_EPOCH);
    return { cleared: true, shouldSignOutAuth };
  } catch {
    return { cleared: false, shouldSignOutAuth: false };
  }
}

export interface PinAttemptStatus {
  allowed: boolean;
  failedAttempts: number;
  remainingMs: number;
  blockedUntilMs: number;
}

interface PinGuardState {
  failedAttempts: number;
  blockedUntilMs: number;
  lastFailedAtMs: number;
}

let inMemoryPinGuardState: PinGuardState = {
  failedAttempts: 0,
  blockedUntilMs: 0,
  lastFailedAtMs: 0,
};

function readPinGuardState(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): PinGuardState {
  const s = getStorageOrNull(storage);
  if (!s) {
    return storage ? { failedAttempts: 0, blockedUntilMs: 0, lastFailedAtMs: 0 } : { ...inMemoryPinGuardState };
  }
  try {
    const raw = s.getItem(PIN_GUARD_STORAGE_KEY);
    if (!raw) {
      return { failedAttempts: 0, blockedUntilMs: 0, lastFailedAtMs: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<PinGuardState>;
    return {
      failedAttempts:
        typeof parsed.failedAttempts === 'number' && parsed.failedAttempts >= 0
          ? Math.floor(parsed.failedAttempts)
          : 0,
      blockedUntilMs:
        typeof parsed.blockedUntilMs === 'number' && parsed.blockedUntilMs >= 0
          ? parsed.blockedUntilMs
          : 0,
      lastFailedAtMs:
        typeof parsed.lastFailedAtMs === 'number' && parsed.lastFailedAtMs >= 0
          ? parsed.lastFailedAtMs
          : 0,
    };
  } catch {
    return { failedAttempts: 0, blockedUntilMs: 0, lastFailedAtMs: 0 };
  }
}

function writePinGuardState(
  state: PinGuardState,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  const s = getStorageOrNull(storage);
  if (!s) {
    if (!storage) {
      inMemoryPinGuardState = { ...state };
    }
    return;
  }
  try {
    if (state.failedAttempts === 0 && state.blockedUntilMs === 0) {
      s.removeItem(PIN_GUARD_STORAGE_KEY);
    } else {
      s.setItem(PIN_GUARD_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Falha silenciosa se armazenamento restrito
  }
}

export function getPinAttemptStatus(
  nowMs: number = Date.now(),
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): PinAttemptStatus {
  const state = readPinGuardState(storage);
  if (
    state.failedAttempts > 0 &&
    nowMs > state.blockedUntilMs &&
    state.lastFailedAtMs > 0 &&
    nowMs - state.lastFailedAtMs >= PIN_GUARD_STALE_RESET_MS
  ) {
    writePinGuardState({ failedAttempts: 0, blockedUntilMs: 0, lastFailedAtMs: 0 }, storage);
    return { allowed: true, failedAttempts: 0, remainingMs: 0, blockedUntilMs: 0 };
  }

  const remainingMs = state.blockedUntilMs > nowMs ? state.blockedUntilMs - nowMs : 0;
  return {
    allowed: remainingMs <= 0,
    failedAttempts: state.failedAttempts,
    remainingMs,
    blockedUntilMs: state.blockedUntilMs,
  };
}

export function recordFailedPinAttempt(
  nowMs: number = Date.now(),
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): PinAttemptStatus {
  const current = getPinAttemptStatus(nowMs, storage);
  const failedAttempts = current.failedAttempts + 1;
  const delayIdx = Math.min(failedAttempts - 1, PIN_PROGRESSIVE_DELAYS_MS.length - 1);
  const delayMs = PIN_PROGRESSIVE_DELAYS_MS[delayIdx] || 0;
  const blockedUntilMs = delayMs > 0 ? Math.max(current.blockedUntilMs, nowMs + delayMs) : 0;
  const nextState: PinGuardState = {
    failedAttempts,
    blockedUntilMs,
    lastFailedAtMs: nowMs,
  };
  writePinGuardState(nextState, storage);
  const remainingMs = blockedUntilMs > nowMs ? blockedUntilMs - nowMs : 0;
  return {
    allowed: remainingMs <= 0,
    failedAttempts,
    remainingMs,
    blockedUntilMs,
  };
}

export function resetPinAttemptGuard(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  writePinGuardState({ failedAttempts: 0, blockedUntilMs: 0, lastFailedAtMs: 0 }, storage);
}

export function formatPinLockoutError(remainingMs: number): string {
  const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
  return t('err.pinLockedTemporary', { seconds });
}

export function maskEmailAddress(email: string): string {
  const clean = (email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (!domain || domain === 'talk2tm.internal') return '';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export interface PickerAccountSummary {
  uid: string;
  displayName: string;
  username?: string;
  maskedHint: string;
}

/**
 * Constrói resumo mínimo e seguro para o seletor de perfil (nunca expõe talk2tmId, telefone completo, e-mail completo ou mensagens).
 */
export function buildPickerAccountSummary(identity: LocalIdentity): PickerAccountSummary {
  const maskedEmail = maskEmailAddress(identity.internalEmail);
  const maskedHint = maskedEmail || identity.phoneMasked || '';
  return {
    uid: identity.uid,
    displayName: identity.displayName || identity.username || 'Utilizador',
    ...(identity.username ? { username: identity.username } : {}),
    maskedHint,
  };
}

/**
 * Valida o PIN numérico local com mínimo de 6 dígitos (sem limite superior, aceita ex. 000000 ou 123456),
 * bloqueando apenas códigos reservados do sistema (852456 / 135790).
 * Permite que 2+ contas no mesmo dispositivo utilizem o mesmo PIN (desambiguação local na entrada).
 */
export async function validateLocalPin(
  pin: string,
  _checkCollisions: boolean = false,
  _excludeUid?: string,
  _storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): Promise<{ valid: boolean; error?: string }> {
  const clean = (pin || '').trim();
  if (!/^\d{6,}$/.test(clean)) {
    return { valid: false, error: t('err.pinFormat') };
  }
  if (RESERVED_SYSTEM_PINS.has(clean)) {
    return {
      valid: false,
      error: t('err.pinReserved'),
    };
  }
  return { valid: true };
}

/**
 * Procura no cofre local TODAS as contas cujo PIN numérico (>= 6 dígitos) corresponda ao digitado.
 * Execução 100% local e offline (sem chamadas de rede).
 */
export async function findLocalIdentitiesByPin(
  pin: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): Promise<LocalIdentity[]> {
  const clean = (pin || '').trim();
  if (!/^\d{6,}$/.test(clean)) return [];

  const accounts = getAllLocalIdentities(storage);
  const matched: LocalIdentity[] = [];
  const seenUids = new Set<string>();

  for (const acc of accounts) {
    if (!acc?.uid || seenUids.has(acc.uid)) continue;
    if (acc.pinLength === clean.length && acc.pinSalt && acc.pinFastHash) {
      try {
        const candidateHash = await hashPinFast(clean, acc.pinSalt);
        if (candidateHash === acc.pinFastHash) {
          seenUids.add(acc.uid);
          matched.push(acc);
        }
      } catch {
        // Ignora conta com hash inválido
      }
    }
  }
  return matched;
}

/**
 * Compatibilidade: retorna a primeira conta local cujo PIN corresponda ao digitado.
 */
export async function findLocalIdentityByPin(
  pin: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): Promise<LocalIdentity | null> {
  const matches = await findLocalIdentitiesByPin(pin, storage);
  return matches[0] || null;
}

export function getAuthActionContinueUrl(flow: 'verifyEmail' | 'resetPassword'): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://talk2tm.web.app';
  return `${origin}/?authFlow=${flow}`;
}

/**
 * Cadastro único:
 * - User (único, ex: Truman01)
 * - Tel (E.164 com +244 predefinido)
 * - E-mail real + envio obrigatório do link de ativação
 * - PIN numérico local (>= 6 dígitos, sem limite máximo) usado apenas no cofre local (nunca como senha do Firebase Auth)
 */
export async function registerAccountWithEmail(
  params: RegisterAccountParams
): Promise<RegisterAccountResult> {
  const usernameCheck = validateUsername(params.username);
  if (!usernameCheck.valid) {
    throw new Error(usernameCheck.error || t('onboarding.errNameRequired'));
  }

  const phoneCheck = normalizePhoneNumber(params.phone);
  if (!phoneCheck.valid || !phoneCheck.e164) {
    throw new Error(phoneCheck.error || t('onboarding.errPhoneInvalid'));
  }

  const emailCheck = validateAccountEmail(params.email);
  if (!emailCheck.valid || !emailCheck.email) {
    throw new Error(emailCheck.error || t('onboarding.errEmailInvalid'));
  }

  const pinCheck = await validateLocalPin(params.pin, true);
  if (!pinCheck.valid) {
    throw new Error(pinCheck.error || t('onboarding.errPinInvalid'));
  }

  const e164Phone = phoneCheck.e164;
  const phoneMasked = maskPhoneNumber(e164Phone);
  const cleanEmail = emailCheck.email;
  const talk2tmId = generateTalk2TMId();
  const cleanPin = params.pin.trim();
  const accountSalt = bytesToHex(getRandomBytes(16));

  checkAccountCreationThrottle();

  // Paraleliza hash do telefone, derivação da credencial Auth (150k PBKDF2) e inicialização do Firebase
  const [phoneHash, authPassword] = await Promise.all([
    hashPhoneNumber(e164Phone),
    derivePortableAuthCredential(cleanPin, accountSalt),
    initFirebase(),
  ]);

  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  if (!auth || !db) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  let user: User;
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, authPassword);
    user = userCredential.user;
    recordAccountCreationAttempt();
  } catch (err: any) {
    if (err?.code === 'auth/email-already-in-use') {
      throw new Error(t('err.emailInUse'));
    }
    if (err?.code === 'auth/invalid-email') {
      throw new Error(t('err.invalidEmail'));
    }
    if (err?.code === 'auth/too-many-requests') {
      throw new Error(t('err.tooManyRequests'));
    }
    throw new Error(err?.message || t('err.createAccountFailed'));
  }

  syncAuthState(user);

  try {
    let usernameTakenPrivate = false;
    const [existingUsernameSnap, existingPhoneSnap] = await Promise.all([
      getDoc(doc(db, 'usernames', usernameCheck.usernameLower)).catch((err: any) => {
        if (err?.code === 'permission-denied') {
          usernameTakenPrivate = true;
          return null;
        }
        throw err;
      }),
      getDoc(doc(db, 'phoneLookup', phoneHash)),
    ]);

    if (
      usernameTakenPrivate ||
      (existingUsernameSnap && existingUsernameSnap.exists() && existingUsernameSnap.data()?.uid !== user.uid)
    ) {
      throw new Error(t('err.usernameInUse'));
    }
    if (existingPhoneSnap.exists() && existingPhoneSnap.data()?.uid !== user.uid) {
      throw new Error(t('err.phoneInUse'));
    }

    const now = new Date().toISOString();

    const userAccount: UserAccount = {
      uid: user.uid,
      talk2tmId,
      username: usernameCheck.username,
      createdAt: now,
      phoneHash,
      phoneMasked,
    };

    const userProfile: UserProfile = {
      talk2tmId,
      uid: user.uid,
      username: usernameCheck.username,
      displayName: usernameCheck.username,
      active: true,
      createdAt: now,
    };

    const directoryEntry: PhoneDirectoryEntry = {
      phoneHash,
      uid: user.uid,
      talk2tmId,
      displayName: usernameCheck.username,
      active: true,
      createdAt: now,
    };

    const usernameEntry: UsernameDirectoryEntry = {
      usernameLower: usernameCheck.usernameLower,
      username: usernameCheck.username,
      uid: user.uid,
      talk2tmId,
      visibility: 'public',
      createdAt: now,
    };

    // Paraleliza a selagem local do cofre (1 única derivação PBKDF2 de 100k para Auth + Telefone) com a escrita de users/{uid}
    const [sealedBundle] = await Promise.all([
      sealVaultCredentialsBundle(authPassword, e164Phone, cleanPin),
      setDoc(doc(db, 'users', user.uid), userAccount),
    ]);

    // userProfiles e usernames dependem apenas de users/{uid}; correm em paralelo
    await Promise.all([
      setDoc(doc(db, 'userProfiles', talk2tmId), userProfile),
      setDoc(doc(db, 'usernames', usernameCheck.usernameLower), usernameEntry),
    ]);

    // phoneLookup valida exists(userProfiles/{talk2tmId}) nas Firestore Rules
    await setDoc(doc(db, 'phoneLookup', phoneHash), directoryEntry);

    const initialPrivacy: UserPrivacySettings = {
      uid: user.uid,
      visibility: 'public',
      showUsername: true,
      showPhoto: false,
      publicNote: '',
      updatedAt: now,
    };
    saveLocalCachedUserPrivacy(initialPrivacy);

    const initialPublicDir: PublicDirectoryEntry = {
      uid: user.uid,
      talk2tmId,
      displayName: usernameCheck.username,
      username: usernameCheck.username,
      photoUrl: null,
      publicNote: '',
      visibility: 'public',
      active: true,
      updatedAt: now,
    };

    const identity: LocalIdentity = {
      uid: user.uid,
      talk2tmId,
      username: usernameCheck.username,
      displayName: usernameCheck.username,
      internalEmail: cleanEmail,
      emailVerified: Boolean(user.emailVerified),
      phoneHash,
      phoneMasked,
      accountSalt,
      portableAuthSynced: false,
      pendingAuthSync: true,
      ...(sealedBundle.vaultPhoneIv && sealedBundle.vaultPhoneCiphertext
        ? {
            vaultPhoneIv: sealedBundle.vaultPhoneIv,
            vaultPhoneCiphertext: sealedBundle.vaultPhoneCiphertext,
          }
        : {}),
      pinLength: sealedBundle.pinLength,
      pinSalt: sealedBundle.pinSalt,
      pinFastHash: sealedBundle.pinFastHash,
      vaultIv: sealedBundle.vaultIv,
      vaultCiphertext: sealedBundle.vaultCiphertext,
      createdAt: now,
    };
    upsertLocalIdentity(identity, true);

    // Sincronização não bloqueante em segundo plano após liberação imediata da interface:
    // - updateProfile no Auth
    // - userPrivacy e publicDirectory no Firestore
    // - loginDirectory (3x 150k PBKDF2 + 3 writes para login em novos aparelhos)
    // - envio do link discreto de confirmação por e-mail
    const verifyUrl = getAuthActionContinueUrl('verifyEmail');
    void (async () => {
      if (auth.currentUser?.uid !== user.uid) return;
      await Promise.allSettled([
        updateProfile(user, { displayName: usernameCheck.username }),
        setDoc(doc(db, 'userPrivacy', user.uid), initialPrivacy),
        setDoc(doc(db, 'publicDirectory', user.uid), initialPublicDir),
        sendEmailVerification(user, { url: verifyUrl }),
      ]);
      if (auth.currentUser?.uid !== user.uid) return;
      try {
        await writeLoginDirectoryEntries(db, {
          uid: user.uid,
          email: cleanEmail,
          pin: cleanPin,
          accountSalt,
          usernameLower: usernameCheck.usernameLower,
          e164Phone,
        });
        const stored = getAllLocalIdentities().find((a) => a.uid === user.uid);
        if (stored) {
          upsertLocalIdentity(
            {
              ...stored,
              portableAuthSynced: true,
              pendingAuthSync: false,
            },
            stored.uid === getLocalIdentity()?.uid
          );
        }
      } catch {
        // pendingAuthSync = true mantém garantia de retentativa no próximo desbloqueio
      }
    })();

    return {
      identity,
      e164Phone,
      email: cleanEmail,
      emailVerified: Boolean(user.emailVerified),
    };
  } catch (err: any) {
    // Rollback rigoroso: apaga utilizador Auth recém-criado para não deixar e-mail/número/user preso
    try {
      await user.delete();
    } catch {
      await signOut(auth).catch(() => {});
    }
    syncAuthState(auth.currentUser);
    if (err instanceof Error && err.message) {
      throw err;
    }
    throw new Error(t('err.finalizeSignupFailed'));
  }
}

/**
 * Conclui a ativação de conta por e-mail dentro da app (?mode=verifyEmail&oobCode=...).
 */
export async function completeEmailActivationInApp(oobCode?: string): Promise<{
  verified: boolean;
  email?: string;
  uid?: string;
}> {
  await initFirebase();
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  if (oobCode) {
    try {
      await applyActionCode(auth, oobCode);
    } catch {
      throw new Error(t('err.activationLinkExpired'));
    }
  }

  if (auth.currentUser) {
    await auth.currentUser.reload().catch(() => {});
    await auth.currentUser.getIdToken(true).catch(() => {});
    syncAuthState(auth.currentUser);
  }

  const user = auth.currentUser;
  const verified = Boolean(oobCode) || Boolean(user?.emailVerified);

  if (verified && user) {
    const existing = getAllLocalIdentities().find(
      (a) =>
        a.uid === user.uid ||
        (user.email && a.internalEmail.toLowerCase() === user.email.toLowerCase())
    );
    if (existing) {
      upsertLocalIdentity({ ...existing, emailVerified: true }, existing.uid === getLocalIdentity()?.uid);
    }
  }

  return {
    verified,
    email: user?.email || undefined,
    uid: user?.uid || undefined,
  };
}

/**
 * Recarrega o utilizador Firebase Auth atual para confirmar se o link de ativação já foi clicado.
 */
export async function checkCurrentEmailActivation(): Promise<{
  verified: boolean;
  email?: string;
  uid?: string;
}> {
  await initFirebase();
  const auth = getFirebaseAuth();
  const user = auth?.currentUser;
  if (!user) {
    return { verified: false };
  }

  await user.reload();
  await user.getIdToken(true).catch(() => {});
  syncAuthState(user);

  const verified = Boolean(user.emailVerified);
  if (verified) {
    const existing = getAllLocalIdentities().find((a) => a.uid === user.uid);
    if (existing) {
      upsertLocalIdentity({ ...existing, emailVerified: true }, true);
    }
  }

  return {
    verified,
    email: user.email || undefined,
    uid: user.uid,
  };
}

/**
 * Reenvia o link de ativação para o e-mail da conta atualmente pendente.
 */
export async function resendEmailActivationLink(): Promise<{
  alreadyVerified: boolean;
  email: string;
}> {
  await initFirebase();
  const auth = getFirebaseAuth();
  const user = auth?.currentUser;
  if (!user) {
    throw new Error(t('err.authNonAnonRequired'));
  }

  await user.reload().catch(() => {});
  if (user.emailVerified) {
    const existing = getAllLocalIdentities().find((a) => a.uid === user.uid);
    if (existing) {
      upsertLocalIdentity({ ...existing, emailVerified: true }, true);
    }
    return { alreadyVerified: true, email: user.email || '' };
  }

  try {
    await sendEmailVerification(user, {
      url: getAuthActionContinueUrl('verifyEmail'),
    });
    return { alreadyVerified: false, email: user.email || '' };
  } catch (err: any) {
    if (err?.code === 'auth/too-many-requests') {
      throw new Error(t('err.tooManyRequests'));
    }
    throw new Error(err?.message || t('err.sendConfirmEmailFailed'));
  }
}

/**
 * Autentica no Firebase Auth uma conta local já cadastrada usando seu PIN para decifrar o cofre em RAM.
 */
export async function authenticateVaultIdentity(
  identity: LocalIdentity,
  pin?: string,
  options?: { persistLocally?: boolean }
): Promise<{ user: User | null; displayName: string; identity: LocalIdentity }> {
  let resolveAuthReady!: (u: User | null) => void;
  const authReadyPromise = new Promise<User | null>((resolve) => {
    resolveAuthReady = resolve;
  });
  void trackOngoingAuthPromise(authReadyPromise);

  try {
    const persistLocally = options?.persistLocally !== false;
    await initFirebase();
    const auth = getFirebaseAuth();
    const db = getFirebaseDB();
    if (!auth) {
      resolveAuthReady(null);
      return { user: null, displayName: identity.displayName, identity };
    }

    let currentIdentity = identity;

    try {
      if (!auth.currentUser || auth.currentUser.uid !== currentIdentity.uid) {
        const hadDifferentAuthUser = Boolean(auth.currentUser && auth.currentUser.uid !== currentIdentity.uid);
        let secret: string | null = null;
        try {
          if (pin) {
            secret = await unsealAuthSecretWithPin(currentIdentity, pin);
          } else if (currentIdentity.internalSecret) {
            secret = currentIdentity.internalSecret;
          }

          if (secret) {
            let cred;
            try {
              cred = await signInWithEmailAndPassword(auth, currentIdentity.internalEmail, secret);
            } catch (signInErr: any) {
              const fallbackEmail = (currentIdentity.pendingEmail || '').trim().toLowerCase();
              if (
                fallbackEmail &&
                fallbackEmail !== currentIdentity.internalEmail.toLowerCase()
              ) {
                cred = await signInWithEmailAndPassword(auth, fallbackEmail, secret);
              } else if (
                currentIdentity.googleLinked &&
                !currentIdentity.legacyOrigin &&
                (signInErr?.code === 'auth/invalid-credential' ||
                  signInErr?.code === 'auth/wrong-password' ||
                  signInErr?.code === 'auth/operation-not-allowed')
              ) {
                cred = null;
              } else {
                throw signInErr;
              }
            }
            if (cred) {
              if (cred.user.uid !== currentIdentity.uid) {
                await signOut(auth).catch(() => {});
                syncAuthState(null);
                throw new Error(t('err.localAccountNotFound'));
              }
              syncAuthState(cred.user);
            }
          } else if (hadDifferentAuthUser) {
            await signOut(auth).catch(() => {});
            syncAuthState(null);
          }
        } catch (err) {
          if (auth.currentUser && auth.currentUser.uid !== currentIdentity.uid) {
            await signOut(auth).catch(() => {});
            syncAuthState(null);
          }
          throw err;
        }
      } else {
        syncAuthState(auth.currentUser);
      }
    } finally {
      resolveAuthReady(auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser : null);
    }

    const activeEmailLower = (auth.currentUser?.email || currentIdentity.internalEmail).toLowerCase();
    const isLegacyAccount = activeEmailLower.endsWith('@talk2tm.internal');
    if (auth.currentUser && auth.currentUser.uid === currentIdentity.uid) {
      if (!isLegacyAccount && !auth.currentUser.emailVerified && typeof navigator !== 'undefined' && navigator.onLine) {
        await auth.currentUser.reload().catch(() => {});
      }
      const activeEmail = auth.currentUser.email?.toLowerCase();
      const nextEmailVerified = isLegacyAccount ? true : Boolean(auth.currentUser.emailVerified);
      const pendingResolved =
        Boolean(currentIdentity.pendingEmail) &&
        activeEmail === currentIdentity.pendingEmail?.toLowerCase();
      if (
        (activeEmail && activeEmail !== currentIdentity.internalEmail.toLowerCase()) ||
        currentIdentity.emailVerified !== nextEmailVerified ||
        pendingResolved
      ) {
        currentIdentity = {
          ...currentIdentity,
          ...(activeEmail ? { internalEmail: activeEmail } : {}),
          ...(pendingResolved ? { pendingEmail: undefined } : {}),
          emailVerified: nextEmailVerified,
        };
      }
    }

    if (persistLocally) {
      upsertLocalIdentity(currentIdentity, true);
    }

    let latestDisplayName = currentIdentity.displayName;
    if (db && auth.currentUser && auth.currentUser.uid === currentIdentity.uid) {
      try {
        const profileSnap = await getDoc(doc(db, 'userProfiles', currentIdentity.talk2tmId));
        if (profileSnap.exists()) {
          const profile = profileSnap.data() as UserProfile;
          const nextUsername = profile.username || currentIdentity.username;
          if (
            (profile.displayName && profile.displayName !== currentIdentity.displayName) ||
            (nextUsername && nextUsername !== currentIdentity.username)
          ) {
            latestDisplayName = profile.displayName || latestDisplayName;
            currentIdentity = {
              ...currentIdentity,
              displayName: latestDisplayName,
              ...(nextUsername ? { username: nextUsername } : {}),
            };
            if (persistLocally) {
              upsertLocalIdentity(currentIdentity, true);
            }
          }
        }
      } catch {
        // Offline ou timeout — mantém nome local
      }
    }

    return { user: auth.currentUser, displayName: latestDisplayName, identity: currentIdentity };
  } catch (err) {
    resolveAuthReady(null);
    throw err;
  }
}

export interface LoginWithIdentifierParams {
  identifier: string;
  pin: string;
  rememberOnDevice?: boolean;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

export interface LoginWithIdentifierResult {
  identity: LocalIdentity;
  emailVerified: boolean;
  rememberOnDevice: boolean;
}

/**
 * Autentica uma conta existente num aparelho novo (ou sessão temporária) usando
 * Telefone/Utilizador/E-mail + PIN, consultando o índice cego cifrado loginDirectory.
 */
export async function loginWithIdentifierAndPin(
  params: LoginWithIdentifierParams
): Promise<LoginWithIdentifierResult> {
  const { storage } = params;
  const rememberOnDevice = params.rememberOnDevice !== false;

  const guardStatus = getPinAttemptStatus(Date.now(), storage);
  if (!guardStatus.allowed) {
    throw new Error(formatPinLockoutError(guardStatus.remainingMs));
  }

  const parsed = parseLoginIdentifier(params.identifier);
  if (!parsed.valid) {
    throw new Error('error' in parsed ? parsed.error : t('login.errInvalidIdentifier'));
  }

  const cleanPin = (params.pin || '').trim();
  if (!/^\d{6,}$/.test(cleanPin)) {
    throw new Error(t('login.errPinRequired'));
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(t('login.errNetworkRequired'));
  }

  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  if (!auth || !db) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  const recordFailureAndThrow = (): never => {
    const failStatus = recordFailedPinAttempt(Date.now(), storage);
    if (!failStatus.allowed) {
      throw new Error(formatPinLockoutError(failStatus.remainingMs));
    }
    throw new Error(t('login.errInvalidCredentials'));
  };

  const lookupId = await buildLoginLookupId(parsed.lookupTag);
  let dirSnap;
  try {
    dirSnap = await getDoc(doc(db, 'loginDirectory', lookupId));
  } catch {
    throw new Error(t('login.errNetworkRequired'));
  }

  if (!dirSnap.exists()) {
    return recordFailureAndThrow();
  }

  const entry = dirSnap.data() as LoginDirectoryEntry;
  let email: string;
  try {
    email = await unsealLoginDirectoryEmail(entry, cleanPin, parsed.lookupTag);
  } catch {
    return recordFailureAndThrow();
  }

  const authPassword = await derivePortableAuthCredential(cleanPin, entry.salt);
  let user: User;
  try {
    const cred = await signInWithEmailAndPassword(auth, email, authPassword);
    user = cred.user;
    if (entry.uid && user.uid !== entry.uid) {
      await signOut(auth).catch(() => {});
      syncAuthState(null);
      return recordFailureAndThrow();
    }
  } catch (err: any) {
    if (err?.code === 'auth/too-many-requests') {
      throw new Error(t('err.tooManyRequests'));
    }
    if (err?.code === 'auth/network-request-failed') {
      throw new Error(t('login.errNetworkRequired'));
    }
    return recordFailureAndThrow();
  }

  resetPinAttemptGuard(storage);
  syncAuthState(user);
  await user.getIdToken(true).catch(() => {});

  const userSnap = await getDoc(doc(db, 'users', user.uid));
  if (!userSnap.exists()) {
    await signOut(auth).catch(() => {});
    syncAuthState(null);
    throw new Error(t('err.accountMetadataMissing'));
  }
  const accountData = userSnap.data() as UserAccount;
  if (accountData.accountStatus === 'deleting') {
    await signOut(auth).catch(() => {});
    syncAuthState(null);
    throw new Error(t('login.errInvalidCredentials'));
  }

  const talk2tmId = accountData.talk2tmId;
  const profileSnap = await getDoc(doc(db, 'userProfiles', talk2tmId)).catch(() => null);
  const profileData = profileSnap?.exists() ? (profileSnap.data() as UserProfile) : null;
  const username = accountData.username || profileData?.username || user.displayName || undefined;
  const displayName = profileData?.displayName || username || user.displayName || 'Utilizador';

  const sealed = await sealAuthSecretWithPin(authPassword, cleanPin);
  const sealedPhone =
    parsed.kind === 'phone'
      ? await sealPhoneForVault(parsed.normalized, cleanPin, sealed.pinSalt)
      : null;

  const identity: LocalIdentity = {
    uid: user.uid,
    talk2tmId,
    ...(username ? { username } : {}),
    displayName,
    internalEmail: (user.email || email).trim().toLowerCase(),
    emailVerified: Boolean(user.emailVerified),
    phoneHash: accountData.phoneHash,
    phoneMasked: accountData.phoneMasked,
    accountSalt: entry.salt,
    portableAuthSynced: true,
    pendingAuthSync: false,
    ...(sealedPhone || {}),
    pinLength: sealed.pinLength,
    pinSalt: sealed.pinSalt,
    pinFastHash: sealed.pinFastHash,
    vaultIv: sealed.vaultIv,
    vaultCiphertext: sealed.vaultCiphertext,
    createdAt: accountData.createdAt || new Date().toISOString(),
  };

  if (rememberOnDevice) {
    upsertLocalIdentity(identity, true, storage);
  }

  return {
    identity,
    emailVerified: Boolean(user.emailVerified),
    rememberOnDevice,
  };
}

/**
 * Sincroniza em segundo plano a credencial Auth portável e as entradas cegas de loginDirectory
 * (para migração silenciosa de contas antigas ou sincronização após troca offline de PIN).
 */
export async function syncPortableAuthInBackground(
  identity: LocalIdentity,
  pin: string,
  options?: { e164Phone?: string; storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> }
): Promise<boolean> {
  const cleanPin = (pin || '').trim();
  if (!identity?.uid || !/^\d{6,}$/.test(cleanPin)) return false;
  if (
    PROTECTED_LEGACY_UIDS.has(identity.uid) ||
    identity.internalEmail.toLowerCase().endsWith('@talk2tm.internal')
  ) {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  try {
    await initFirebase();
    const auth = getFirebaseAuth();
    const db = getFirebaseDB();
    const user = auth?.currentUser;
    if (!auth || !db || !user || user.uid !== identity.uid) {
      return false;
    }

    const activeEmail = (user.email || identity.internalEmail).trim().toLowerCase();
    if (!activeEmail || activeEmail.endsWith('@talk2tm.internal')) return false;

    const accountSalt = identity.accountSalt || bytesToHex(getRandomBytes(16));
    const targetPassword = await derivePortableAuthCredential(cleanPin, accountSalt);
    const currentSecret = await unsealAuthSecretWithPin(identity, cleanPin);

    if (currentSecret !== targetPassword) {
      try {
        await updatePassword(user, targetPassword);
      } catch (err: any) {
        if (err?.code === 'auth/requires-recent-login') {
          const cred = EmailAuthProvider.credential(activeEmail, currentSecret);
          await reauthenticateWithCredential(user, cred);
          await updatePassword(user, targetPassword);
        } else {
          throw err;
        }
      }
    }

    const e164Phone = options?.e164Phone || (await unsealPhoneFromVault(identity, cleanPin)) || undefined;
    await writeLoginDirectoryEntries(db, {
      uid: identity.uid,
      email: activeEmail,
      pin: cleanPin,
      accountSalt,
      usernameLower: (identity.username || '').trim().toLowerCase(),
      e164Phone,
    });

    const sealed = await sealAuthSecretWithPin(targetPassword, cleanPin);
    const sealedPhone = e164Phone ? await sealPhoneForVault(e164Phone, cleanPin, sealed.pinSalt) : null;

    const isStoredLocally = getAllLocalIdentities(options?.storage).some((a) => a.uid === identity.uid);
    if (isStoredLocally) {
      upsertLocalIdentity(
        {
          ...identity,
          internalEmail: activeEmail,
          accountSalt,
          portableAuthSynced: true,
          pendingAuthSync: false,
          ...(sealedPhone || {}),
          pinLength: sealed.pinLength,
          pinSalt: sealed.pinSalt,
          pinFastHash: sealed.pinFastHash,
          vaultIv: sealed.vaultIv,
          vaultCiphertext: sealed.vaultCiphertext,
        },
        getLocalIdentity(options?.storage)?.uid === identity.uid,
        options?.storage
      );
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Altera o PIN numérico local deste aparelho exclusivamente para o UID informado
 * (sem custo de rede, sem afetar outras contas e preservando compatibilidade offline).
 */
export async function updateLocalPinForAccount(
  uid: string,
  currentPin: string,
  newPin: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): Promise<LocalIdentity> {
  const guardStatus = getPinAttemptStatus(Date.now(), storage);
  if (!guardStatus.allowed) {
    throw new Error(formatPinLockoutError(guardStatus.remainingMs));
  }

  const identity = getAllLocalIdentities(storage).find((a) => a.uid === uid);
  if (!identity) {
    throw new Error(t('err.localAccountNotFound'));
  }

  let authPassword: string;
  try {
    authPassword = await unsealAuthSecretWithPin(identity, currentPin.trim());
    resetPinAttemptGuard(storage);
  } catch (err: any) {
    const failStatus = recordFailedPinAttempt(Date.now(), storage);
    if (!failStatus.allowed) {
      throw new Error(formatPinLockoutError(failStatus.remainingMs));
    }
    throw err;
  }

  const pinCheck = await validateLocalPin(newPin, false, uid, storage);
  if (!pinCheck.valid) {
    throw new Error(pinCheck.error || t('onboarding.errPinInvalid'));
  }

  const cleanNewPin = newPin.trim();
  const unsealedPhone = await unsealPhoneFromVault(identity, currentPin.trim());
  const sealed = await sealAuthSecretWithPin(authPassword, cleanNewPin);
  const sealedPhone = unsealedPhone
    ? await sealPhoneForVault(unsealedPhone, cleanNewPin, sealed.pinSalt)
    : null;
  const isLegacyAccount =
    PROTECTED_LEGACY_UIDS.has(identity.uid) ||
    identity.internalEmail.toLowerCase().endsWith('@talk2tm.internal');

  const updatedIdentity: LocalIdentity = {
    ...identity,
    ...(sealedPhone || {}),
    pinLength: sealed.pinLength,
    pinSalt: sealed.pinSalt,
    pinFastHash: sealed.pinFastHash,
    vaultIv: sealed.vaultIv,
    vaultCiphertext: sealed.vaultCiphertext,
    ...(isLegacyAccount ? {} : { pendingAuthSync: true }),
  };

  upsertLocalIdentity(updatedIdentity, true, storage);
  return updatedIdentity;
}

/**
 * Envia o link de recuperação de acesso exclusivamente para o e-mail associado à conta.
 */
export async function sendRecoveryEmailLink(rawEmail: string): Promise<{ email: string }> {
  const emailCheck = validateAccountEmail(rawEmail);
  if (!emailCheck.valid || !emailCheck.email) {
    throw new Error(emailCheck.error || t('connect.emailValidRequired'));
  }

  await initFirebase();
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  try {
    await sendPasswordResetEmail(auth, emailCheck.email, {
      url: getAuthActionContinueUrl('resetPassword'),
    });
    return { email: emailCheck.email };
  } catch (err: any) {
    if (err?.code === 'auth/invalid-email') {
      throw new Error(t('err.invalidEmail'));
    }
    if (err?.code === 'auth/too-many-requests') {
      throw new Error(t('err.tooManyRequests'));
    }
    throw new Error(err?.message || t('err.sendResetFailed'));
  }
}

/**
 * Valida o código oobCode de recuperação quando aberto na aplicação.
 */
export async function verifyInAppPasswordResetCode(oobCode: string): Promise<string> {
  await initFirebase();
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error(t('err.firebaseUnavailable'));
  }
  try {
    return await verifyPasswordResetCode(auth, oobCode);
  } catch {
    throw new Error(t('err.resetLinkExpired'));
  }
}

/**
 * Conclui a recuperação de acesso via link de e-mail:
 * - Valida o oobCode e o novo PIN numérico local (>= 6 dígitos)
 * - Gera internamente uma nova senha Auth aleatória de 32 caracteres (PIN nunca é senha Auth)
 * - Confirma reset, entra silenciosamente, carrega perfil e sela a nova credencial Auth com o novo PIN
 */
export async function completePasswordResetInApp(params: {
  oobCode: string;
  newPin: string;
}): Promise<LocalIdentity> {
  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  if (!auth || !db) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  const email = await verifyInAppPasswordResetCode(params.oobCode);
  const cleanEmail = email.trim().toLowerCase();
  const existingLocal = getAllLocalIdentities().find(
    (a) => a.internalEmail.toLowerCase() === cleanEmail
  );

  const pinCheck = await validateLocalPin(params.newPin, true, existingLocal?.uid);
  if (!pinCheck.valid) {
    throw new Error(pinCheck.error || t('onboarding.errPinInvalid'));
  }

  const cleanNewPin = params.newPin.trim();
  const accountSalt = bytesToHex(getRandomBytes(16));
  const newAuthPassword = await derivePortableAuthCredential(cleanNewPin, accountSalt);
  await confirmPasswordReset(auth, params.oobCode, newAuthPassword);

  const cred = await signInWithEmailAndPassword(auth, cleanEmail, newAuthPassword);
  const user = cred.user;
  syncAuthState(user);
  await user.getIdToken(true).catch(() => {});

  const userSnap = await getDoc(doc(db, 'users', user.uid));
  if (!userSnap.exists()) {
    throw new Error(t('err.accountMetadataMissing'));
  }
  const accountData = userSnap.data() as UserAccount;
  if (accountData.accountStatus === 'deleting') {
    await signOut(auth).catch(() => {});
    syncAuthState(null);
    throw new Error(t('login.errInvalidCredentials'));
  }
  const talk2tmId = accountData.talk2tmId;

  const profileSnap = await getDoc(doc(db, 'userProfiles', talk2tmId));
  const profileData = profileSnap.exists() ? (profileSnap.data() as UserProfile) : null;
  const username = accountData.username || profileData?.username || user.displayName || undefined;
  const displayName = profileData?.displayName || username || user.displayName || 'Utilizador';

  await writeLoginDirectoryEntries(db, {
    uid: user.uid,
    email: cleanEmail,
    pin: cleanNewPin,
    accountSalt,
    usernameLower: username ? username.trim().toLowerCase() : undefined,
  }).catch(() => {});

  const sealed = await sealAuthSecretWithPin(newAuthPassword, cleanNewPin);
  const identity: LocalIdentity = {
    uid: user.uid,
    talk2tmId,
    ...(username ? { username } : {}),
    displayName,
    internalEmail: cleanEmail,
    emailVerified: Boolean(user.emailVerified),
    phoneHash: accountData.phoneHash,
    phoneMasked: accountData.phoneMasked,
    accountSalt,
    portableAuthSynced: true,
    pendingAuthSync: false,
    pinLength: sealed.pinLength,
    pinSalt: sealed.pinSalt,
    pinFastHash: sealed.pinFastHash,
    vaultIv: sealed.vaultIv,
    vaultCiphertext: sealed.vaultCiphertext,
    createdAt: accountData.createdAt || new Date().toISOString(),
  };

  upsertLocalIdentity(identity, true);
  return identity;
}

/**
 * Restaura silenciosamente a identidade existente (via persistência nativa do Firebase Auth ou legado).
 */
export async function restoreLocalIdentity(): Promise<LocalIdentity | null> {
  const identity = getLocalIdentity();
  if (!identity) return null;

  await initFirebase();
  const auth = getFirebaseAuth();
  if (!auth) return identity;

  if (auth.currentUser && auth.currentUser.uid === identity.uid) {
    syncAuthState(auth.currentUser);
    const activeEmail = auth.currentUser.email?.toLowerCase();
    const isLegacy = identity.internalEmail.toLowerCase().endsWith('@talk2tm.internal');
    const nextEmailVerified = isLegacy ? true : Boolean(auth.currentUser.emailVerified);
    if (
      (activeEmail && activeEmail !== identity.internalEmail.toLowerCase()) ||
      identity.emailVerified !== nextEmailVerified
    ) {
      const updated: LocalIdentity = {
        ...identity,
        ...(activeEmail ? { internalEmail: activeEmail } : {}),
        emailVerified: nextEmailVerified,
      };
      upsertLocalIdentity(updated, true);
      return updated;
    }
    return identity;
  }

  if (identity.internalSecret) {
    try {
      const cred = await signInWithEmailAndPassword(auth, identity.internalEmail, identity.internalSecret);
      syncAuthState(cred.user);
    } catch {
      // Offline ou indisponível: mantém metadados locais
    }
  }

  return identity;
}

/**
 * Consulta um perfil público interno pelo código Talk2TM ID (ex: TM-K7P4-X92M)
 */
export async function findProfileByTalk2TMId(talk2tmId: string): Promise<UserProfile | null> {
  const cleanId = talk2tmId.trim().toUpperCase();
  const db = getFirebaseDB();
  if (!db) return null;

  const snap = await getDoc(doc(db, 'userProfiles', cleanId));
  if (!snap.exists()) return null;

  return snap.data() as UserProfile;
}

/**
 * Consulta exata de utilizador por número de telefone declarado (via SHA-256 phoneHash em phoneLookup).
 * Não expõe números brutos nem permite enumeração/listagem.
 */
export async function findProfileByPhone(rawPhone: string): Promise<PhoneDirectoryEntry | null> {
  const phoneCheck = normalizePhoneNumber(rawPhone);
  if (!phoneCheck.valid || !phoneCheck.e164) {
    throw new Error(phoneCheck.error || t('onboarding.errPhoneInvalid'));
  }

  const { db, configured } = await initFirebase();
  if (!configured || !db) return null;

  const phoneHash = await hashPhoneNumber(phoneCheck.e164);
  const snap = await getDoc(doc(db, 'phoneLookup', phoneHash));
  if (!snap.exists()) return null;

  return snap.data() as PhoneDirectoryEntry;
}

/**
 * Remove exclusivamente os rastros locais de um UID do cofre e do localStorage,
 * preservando integralmente outras contas no cofre multi-conta e dados do par legado Truman/Mãezinha.
 */
export function removeAccountFromLocalVault(
  uid: string,
  conversationIds: string[] = [],
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
    length?: number;
    key?: (index: number) => string | null;
  }
): void {
  const storeRef = storage || (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!storeRef || !uid || PROTECTED_LEGACY_UIDS.has(uid)) return;

  const vault = readVaultStore(storeRef);
  const remaining = vault.accounts.filter((a) => a.uid !== uid);
  if (remaining.length === 0) {
    try {
      storeRef.removeItem(LOCAL_VAULT_V2_KEY);
      storeRef.removeItem(LOCAL_IDENTITY_V1_KEY);
    } catch {
      // ignora erro de storage
    }
  } else {
    const nextActiveUid = vault.activeUid === uid ? remaining[0].uid : vault.activeUid;
    writeVaultStore({ activeUid: nextActiveUid, accounts: remaining }, storeRef);
    const activeAcc = remaining.find((a) => a.uid === nextActiveUid) || remaining[0];
    if (activeAcc) {
      try {
        storeRef.setItem(LOCAL_IDENTITY_V1_KEY, JSON.stringify(activeAcc));
      } catch {
        // ignora erro
      }
    }
  }

  // Limpa sessão ativa apenas se pertencer ao UID apagado
  try {
    const rawSession = storeRef.getItem('talk2tm_session');
    if (rawSession) {
      const parsed = JSON.parse(rawSession) as { userId?: string };
      if (!parsed?.userId || parsed.userId === uid) {
        storeRef.removeItem('talk2tm_session');
      }
    }
  } catch {
    try {
      storeRef.removeItem('talk2tm_session');
    } catch {
      // ignora
    }
  }

  // Limpa contexto de monitor em segundo plano apenas se pertencer ao UID apagado ou às suas conversas
  try {
    const rawMonitor = storeRef.getItem('talk2tm_monitor_v1');
    if (rawMonitor) {
      const parsed = JSON.parse(rawMonitor) as { userId?: string; channelId?: string };
      if (
        parsed?.userId === uid ||
        (parsed?.channelId &&
          parsed.channelId !== 'truman-maezinha' &&
          conversationIds.includes(parsed.channelId))
      ) {
        storeRef.removeItem('talk2tm_monitor_v1');
      }
    }
  } catch {
    // ignora
  }

  const perUidKeys = [
    `talk2tm_last_conv_${uid}`,
    `talk2tm_dating_profile_v1_${uid}`,
    `talk2tm_dating_filters_v1_${uid}`,
    `talk2tm_dating_evals_v1_${uid}`,
    `talk2tm_dating_blocks_v1_${uid}`,
    `talk2tm_dating_matches_v1_${uid}`,
    `talk2tm_dating_passed_v1_${uid}`,
    `talk2tm_partner_photos_v1`,
    `talk2tm_privacy_v1_${uid}`,
    `talk2tm_act_cache_v1_${uid}`,
    `talk2tm_blocks_v1_${uid}`,
    `talk2tm_ratelimit_v1_${uid}`,
    `talk2tm_ref_summary_v1_${uid}`,
    `talk2tm_activity_ping_v1_${uid}`,
  ];
  for (const key of perUidKeys) {
    try {
      storeRef.removeItem(key);
    } catch {
      // ignora
    }
  }

  const dynamicPrefixes = [
    `talk2tm_act_code_v1_${uid}_`,
    `talk2tm_act_fb_v1_${uid}_`,
    `talk2tm_act_rl_v1_${uid}_`,
  ];
  const enumeratedKeys: string[] = [];
  if (typeof storeRef.length === 'number' && typeof storeRef.key === 'function') {
    for (let i = 0; i < storeRef.length; i++) {
      const k = storeRef.key(i);
      if (k) enumeratedKeys.push(k);
    }
  } else {
    for (const k of Object.keys(storeRef)) {
      enumeratedKeys.push(k);
    }
  }
  for (const key of enumeratedKeys) {
    if (dynamicPrefixes.some((prefix) => key.startsWith(prefix))) {
      try {
        storeRef.removeItem(key);
      } catch {
        // ignora
      }
    }
  }

  for (const rawCid of conversationIds) {
    const cid = (rawCid || '').trim();
    if (!cid || cid === 'truman-maezinha' || !cid.startsWith('conv_')) continue;
    for (const cKey of [
      `talk2tm_hidden_${cid}`,
      `ttm_last_read_${cid}_${uid}`,
      `ttm_last_read_${cid}`,
    ]) {
      try {
        storeRef.removeItem(cKey);
      } catch {
        // ignora
      }
    }
  }
}

/**
 * Remove uma conta apenas deste dispositivo (cofre + caches locais exclusivos),
 * sem apagar nada na nuvem e sem tocar em contas/conversas partilhadas restantes.
 */
export async function forgetAccountFromDevice(
  uid: string,
  conversationIds: string[] = [],
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
    length?: number;
    key?: (index: number) => string | null;
  }
): Promise<void> {
  if (!uid || PROTECTED_LEGACY_UIDS.has(uid)) return;

  const otherAccounts = getAllLocalIdentities(storage).filter((acc) => acc.uid !== uid);
  const sharedConvIds = new Set<string>();
  if (conversationIds.length > 0 && otherAccounts.length > 0) {
    for (const acc of otherAccounts) {
      const convs = await getLocalConversationsForUser(acc.uid).catch(() => []);
      convs.forEach((c) => {
        if (c?.conversationId) sharedConvIds.add(c.conversationId);
      });
    }
  }
  const exclusiveConvIds = conversationIds.filter((cid) => !sharedConvIds.has(cid));

  clearLocalCachedUserPrivacy(uid);
  removeAccountFromLocalVault(uid, exclusiveConvIds, storage);
  clearLocalOnboardingProgress(uid, storage);
  const { deleteAccountVaultMemory } = await import('./media/engine/vault');
  deleteAccountVaultMemory(uid);
  const { clearLocalActivitiesForUser } = await import('./activities');
  clearLocalActivitiesForUser(uid, storage);
  const { clearLocalDatingCachesForUser } = await import('./dating');
  clearLocalDatingCachesForUser(uid, storage);
  await clearAccountScopedIndexedDBData(exclusiveConvIds, uid);
}

async function commitBatchDeletionsInChunks(
  db: NonNullable<ReturnType<typeof getFirebaseDB>>,
  refs: DocumentReference[]
): Promise<void> {
  const seen = new Map<string, DocumentReference>();
  for (const ref of refs) {
    seen.set(ref.path, ref);
  }
  const unique = Array.from(seen.values());
  const CHUNK_SIZE = 380;
  for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = unique.slice(i, i + CHUNK_SIZE);
    for (const ref of slice) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

/**
 * Eliminação Real de Conta (Hard Delete):
 * - Exige PIN local válido para decifrar a credencial Auth e reautenticar o utilizador.
 * - Marca users/{uid}.accountStatus = 'deleting' para autorizar a cascata nas regras de segurança.
 * - Apaga avaliações Dating, bloqueios, likes, matches, convites, conversas bilaterais e mensagens.
 * - Apaga num batch atômico final: userRateLimits/{uid}, datingProfiles/{uid}, phoneLookup/{phoneHash}, userProfiles/{talk2tmId} e users/{uid}.
 * - Elimina o utilizador no Firebase Auth (user.delete()) e limpa apenas os dados locais daquela conta.
 */
export async function deleteOwnAccountCompletely(params: {
  uid: string;
  currentPin: string;
  conversationIds?: string[];
}): Promise<{ deletedConversationIds: string[] }> {
  const { uid } = params;
  const cleanPin = (params.currentPin || '').trim();
  if (!uid || PROTECTED_LEGACY_UIDS.has(uid)) {
    throw new Error(t('safety.errCannotDeleteLegacy'));
  }

  const guardStatus = getPinAttemptStatus();
  if (!guardStatus.allowed) {
    throw new Error(formatPinLockoutError(guardStatus.remainingMs));
  }

  const identity = getAllLocalIdentities().find((a) => a.uid === uid);
  if (!identity) {
    throw new Error(t('err.localAccountNotFound'));
  }

  let authPassword: string;
  try {
    authPassword = await unsealAuthSecretWithPin(identity, cleanPin);
    resetPinAttemptGuard();
  } catch (err: any) {
    const failStatus = recordFailedPinAttempt();
    if (!failStatus.allowed) {
      throw new Error(formatPinLockoutError(failStatus.remainingMs));
    }
    throw err;
  }

  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  if (!auth || !db) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  let user = auth.currentUser;
  if (!user || user.uid !== uid) {
    const cred = await signInWithEmailAndPassword(auth, identity.internalEmail, authPassword);
    user = cred.user;
    syncAuthState(user);
  } else {
    const activeEmail = (user.email || identity.internalEmail).toLowerCase();
    const emailCred = EmailAuthProvider.credential(activeEmail, authPassword);
    await reauthenticateWithCredential(user, emailCred);
  }

  if (!user || user.uid !== uid) {
    throw new Error(t('err.localAccountNotFound'));
  }

  await user.getIdToken(true).catch(() => {});

  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef);
  const accountData = userSnap.exists() ? (userSnap.data() as UserAccount) : null;
  const talk2tmId = accountData?.talk2tmId || identity.talk2tmId;
  const phoneHash = accountData?.phoneHash || identity.phoneHash;
  const usernameLower = (accountData?.username || identity.username || '').trim().toLowerCase();

  const nowIso = new Date().toISOString();
  if (userSnap.exists() && accountData?.accountStatus !== 'deleting') {
    await updateDoc(userRef, {
      accountStatus: 'deleting',
      deletionRequestedAt: nowIso,
    });
  }

  const deletedConversationIds = new Set<string>(
    (params.conversationIds || []).filter((id) => Boolean(id) && id !== 'truman-maezinha')
  );
  const batchDeleteRefs: DocumentReference[] = [];

  // 1. Avaliações Dating (subcoleção privada)
  const evalSnap = await getDocs(query(collection(db, 'datingProfiles', uid, 'evaluations'), limit(500)));
  evalSnap.forEach((d) => batchDeleteRefs.push(d.ref));

  // 2. Bloqueios em que a conta participa
  const [blocksOut, blocksIn] = await Promise.all([
    getDocs(query(collection(db, 'userBlocks'), where('blockerUid', '==', uid), limit(300))),
    getDocs(query(collection(db, 'userBlocks'), where('blockedUid', '==', uid), limit(300))),
  ]);
  blocksOut.forEach((d) => batchDeleteRefs.push(d.ref));
  blocksIn.forEach((d) => batchDeleteRefs.push(d.ref));

  // 3. Likes secretos enviados (nota: datingLikes allow list restringe fromUid == auth.uid)
  const likesOut = await getDocs(query(collection(db, 'datingLikes'), where('fromUid', '==', uid), limit(300)));
  likesOut.forEach((d) => batchDeleteRefs.push(d.ref));

  // 4. Matches Dating + eventual like recíproco conhecido via participantA/B
  const [matchesA, matchesB] = await Promise.all([
    getDocs(query(collection(db, 'datingMatches'), where('participantA', '==', uid), limit(300))),
    getDocs(query(collection(db, 'datingMatches'), where('participantB', '==', uid), limit(300))),
  ]);
  for (const d of [...matchesA.docs, ...matchesB.docs]) {
    const m = d.data() as { participantA?: string; participantB?: string; conversationId?: string };
    const peerUid = m.participantA === uid ? m.participantB : m.participantA;
    if (peerUid) {
      batchDeleteRefs.push(doc(db, 'datingLikes', `${peerUid}_${uid}`));
    }
    if (m.conversationId && m.conversationId.startsWith('conv_')) {
      deletedConversationIds.add(m.conversationId);
    }
    batchDeleteRefs.push(d.ref);
  }

  // 5. Convites bilaterais
  const [invOut, invIn] = await Promise.all([
    getDocs(query(collection(db, 'conversationInvites'), where('fromUid', '==', uid), limit(300))),
    getDocs(query(collection(db, 'conversationInvites'), where('toUid', '==', uid), limit(300))),
  ]);
  invOut.forEach((d) => batchDeleteRefs.push(d.ref));
  invIn.forEach((d) => batchDeleteRefs.push(d.ref));

  // 6. Conversas bilaterais + suas mensagens (preservando truman-maezinha intacta)
  const [convsA, convsB] = await Promise.all([
    getDocs(query(collection(db, 'conversations'), where('participantA', '==', uid), limit(200))),
    getDocs(query(collection(db, 'conversations'), where('participantB', '==', uid), limit(200))),
  ]);
  const convDocs = [...convsA.docs, ...convsB.docs];
  for (const convDoc of convDocs) {
    const cid = convDoc.id;
    if (!cid.startsWith('conv_') || cid === 'truman-maezinha') continue;
    deletedConversationIds.add(cid);

    let hasMoreMsgs = true;
    while (hasMoreMsgs) {
      const msgSnap = await getDocs(
        query(collection(db, 'conversations', cid, 'messages'), limit(350))
      );
      if (msgSnap.empty) {
        hasMoreMsgs = false;
      } else {
        await commitBatchDeletionsInChunks(
          db,
          msgSnap.docs.map((m) => m.ref)
        );
        if (msgSnap.size < 350) {
          hasMoreMsgs = false;
        }
      }
    }
    batchDeleteRefs.push(convDoc.ref);
  }

  // 6b. Links de convite gerados pela conta
  const refLinksSnap = await getDocs(
    query(collection(db, 'referralLinks'), where('referrerUid', '==', uid), limit(20))
  ).catch(() => null);
  if (refLinksSnap) {
    refLinksSnap.forEach((d) => batchDeleteRefs.push(d.ref));
  }

  // 6c. Sinalizações efémeras e chave pública do cofre de mídia (antes do finalBatch)
  const [mediaFromSnap, mediaToSnap, mediaKeySnap] = await Promise.all([
    getDocs(query(collection(db, 'mediaTransfers'), where('fromUid', '==', uid), limit(100))).catch(() => null),
    getDocs(query(collection(db, 'mediaTransfers'), where('toUid', '==', uid), limit(100))).catch(() => null),
    getDoc(doc(db, 'mediaKeys', uid)).catch(() => null),
  ]);
  mediaFromSnap?.forEach((d) => batchDeleteRefs.push(d.ref));
  mediaToSnap?.forEach((d) => batchDeleteRefs.push(d.ref));
  if (mediaKeySnap && mediaKeySnap.exists()) {
    batchDeleteRefs.push(doc(db, 'mediaKeys', uid));
  }

  // Executa todas as deleções de relacionamento e histórico antes da remoção final da raiz da conta
  await commitBatchDeletionsInChunks(db, batchDeleteRefs);

  // 7. Deleção final atômica de userRateLimits, datingProfiles, referralStats, referralAttributions, usernames, phoneLookup, loginDirectory, userProfiles e users/{uid}
  const cleanEmailForDir = (user.email || identity.internalEmail || '').trim().toLowerCase();
  const unsealedPhoneForDir = await unsealPhoneFromVault(identity, cleanPin);
  const loginLookupIds: string[] = [];
  if (cleanEmailForDir && !cleanEmailForDir.endsWith('@talk2tm.internal')) {
    loginLookupIds.push(await buildLoginLookupId(`email:${cleanEmailForDir}`));
  }
  if (usernameLower && /^[a-z0-9._]{3,30}$/.test(usernameLower)) {
    loginLookupIds.push(await buildLoginLookupId(`username:${usernameLower}`));
  }
  if (unsealedPhoneForDir) {
    loginLookupIds.push(await buildLoginLookupId(`phone:${unsealedPhoneForDir}`));
  }

  const finalBatch = writeBatch(db);
  const optionalRefs: DocumentReference[] = [
    doc(db, 'userRateLimits', uid),
    doc(db, 'datingProfiles', uid),
    doc(db, 'publicDirectory', uid),
    doc(db, 'userPrivacy', uid),
    doc(db, 'referralStats', uid),
    doc(db, 'referralAttributions', uid),
    doc(db, 'growthTelemetry', uid),
    ...loginLookupIds.map((lid) => doc(db, 'loginDirectory', lid)),
    ...(usernameLower ? [doc(db, 'usernames', usernameLower)] : []),
    ...(phoneHash ? [doc(db, 'phoneLookup', phoneHash)] : []),
    ...(talk2tmId ? [doc(db, 'userProfiles', talk2tmId)] : []),
  ];
  const existenceSnaps = await Promise.all(
    optionalRefs.map((r) => getDoc(r).catch(() => null))
  );
  existenceSnaps.forEach((snap, idx) => {
    if (snap && snap.exists()) {
      finalBatch.delete(optionalRefs[idx]);
    }
  });
  // Captura ID Token ainda válido antes da eliminação da conta para autorizar remoção na Edge Function
  const preDeletePhotoToken = await user.getIdToken().catch(() => null);

  if (userSnap.exists()) {
    finalBatch.delete(userRef);
  }
  await finalBatch.commit();

  // 7b. Remove eventual fotografia Dating na Edge Function (estritamente antes de apagar o utilizador no Auth)
  await deleteDatingPhotoFromStorage(uid, undefined, preDeletePhotoToken);

  // 8. Elimina o registo no Firebase Auth
  await user.delete();
  syncAuthState(null);
  await signOut(auth).catch(() => {});

  // 9. Limpa cofre local e IndexedDB exclusivamente para esta conta
  const deletedList = Array.from(deletedConversationIds);
  clearLocalCachedUserPrivacy(uid);
  removeAccountFromLocalVault(uid, deletedList);
  const { deleteAccountVaultMemory } = await import('./media/engine/vault');
  deleteAccountVaultMemory(uid);
  const { clearLocalActivitiesForUser } = await import('./activities');
  clearLocalActivitiesForUser(uid);
  const { clearLocalDatingCachesForUser } = await import('./dating');
  clearLocalDatingCachesForUser(uid);
  await clearAccountScopedIndexedDBData(deletedList, uid);

  return { deletedConversationIds: deletedList };
}

function getGoogleProviderEmail(user: User | null | undefined): string | undefined {
  const provider = user?.providerData?.find((p) => p?.providerId === 'google.com');
  const email = (provider?.email || '').trim().toLowerCase();
  return email || undefined;
}

export function isMigratedAccountIncomplete(
  subject: Pick<LocalIdentity, 'legacyOrigin' | 'registrationCompleted' | 'googleLinked' | 'requiresGoogleLink' | 'username' | 'phoneHash' | 'internalEmail'> | null | undefined
): boolean {
  if (!subject?.legacyOrigin) return false;
  if (subject.registrationCompleted) {
    if (subject.legacyOrigin === 'Truman' && !subject.googleLinked) return true;
    return false;
  }
  const hasCoreFields = Boolean(subject.username && subject.phoneHash);
  if (!hasCoreFields) return true;
  if (subject.legacyOrigin === 'Truman') {
    return !subject.googleLinked;
  }
  const email = (subject.internalEmail || '').trim().toLowerCase();
  return !email || email.endsWith('@talk2tm.internal');
}

async function reauthenticateLegacyOrVaultUser(
  user: User,
  legacyOrigin?: AllowedUser,
  vaultSecret?: string | null
): Promise<boolean> {
  const authEmail = (user.email || '').trim();
  if (!authEmail) return false;
  const creds = legacyOrigin ? USER_AUTH_CREDENTIALS[legacyOrigin] : null;
  const candidates = Array.from(
    new Set(
      [vaultSecret, creds?.pinPass, creds?.pass].filter(
        (v): v is string => Boolean(v && v.trim())
      )
    )
  );
  for (const candidate of candidates) {
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(authEmail, candidate));
      return true;
    } catch {
      // tenta próxima credencial conhecida
    }
  }
  return false;
}

/**
 * Garante idempotentemente que Truman (TM-TRMN-8524) e Mãezinha (TM-MAEZ-1357)
 * possuam os documentos gerais (users/{uid}, userProfiles/{talk2tmId}, userPrivacy, publicDirectory)
 * e retorna a LocalIdentity atualizada/selada com o estado real na nuvem.
 */
export async function ensureMigratedGeneralAccountDocs(params: {
  legacyOrigin: AllowedUser;
  authUser: User;
  pin?: string;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}): Promise<LocalIdentity> {
  const { legacyOrigin, authUser, pin, storage } = params;
  const meta = LEGACY_MIGRATION_CONFIG[legacyOrigin];
  const creds = USER_AUTH_CREDENTIALS[legacyOrigin];
  const db = getFirebaseDB();
  const now = new Date().toISOString();

  const existingLocal = getAllLocalIdentities(storage).find(
    (a) =>
      a.uid === authUser.uid ||
      a.talk2tmId === meta.talk2tmId ||
      a.legacyOrigin === legacyOrigin
  );

  const googleEmail = getGoogleProviderEmail(authUser) || existingLocal?.googleEmail;
  const googleLinked = Boolean(googleEmail) || Boolean(existingLocal?.googleLinked);

  let userAccount: UserAccount | null = null;
  let userProfile: UserProfile | null = null;

  if (db) {
    try {
      const [userSnap, profileSnap] = await Promise.all([
        getDoc(doc(db, 'users', authUser.uid)).catch(() => null),
        getDoc(doc(db, 'userProfiles', meta.talk2tmId)).catch(() => null),
      ]);
      userAccount = userSnap?.exists() ? (userSnap.data() as UserAccount) : null;
      userProfile = profileSnap?.exists() ? (profileSnap.data() as UserProfile) : null;

      if (!userAccount) {
        const initialUser: UserAccount = {
          uid: authUser.uid,
          talk2tmId: meta.talk2tmId,
          createdAt: existingLocal?.createdAt || now,
          legacyOrigin,
          registrationCompleted: false,
          ...(legacyOrigin === 'Truman' ? { googleLinked } : {}),
        };
        await setDoc(doc(db, 'users', authUser.uid), initialUser).catch(() => {});
        userAccount = initialUser;
      } else if (
        legacyOrigin === 'Truman' &&
        googleLinked &&
        userAccount.googleLinked !== true
      ) {
        await updateDoc(doc(db, 'users', authUser.uid), { googleLinked: true }).catch(() => {});
        userAccount = { ...userAccount, googleLinked: true };
      }

      if (!userProfile) {
        const initialProfile: UserProfile = {
          talk2tmId: meta.talk2tmId,
          uid: authUser.uid,
          displayName: userAccount.username || meta.defaultDisplayName,
          ...(userAccount.username ? { username: userAccount.username } : {}),
          active: true,
          createdAt: userAccount.createdAt || now,
        };
        await setDoc(doc(db, 'userProfiles', meta.talk2tmId), initialProfile).catch(() => {});
        userProfile = initialProfile;
      }
    } catch {
      // Offline ou erro transitório; mantém fallback local
    }
  }

  const activeEmail = (authUser.email || existingLocal?.internalEmail || meta.legacyEmail).trim().toLowerCase();
  const isInternalEmail = activeEmail.endsWith('@talk2tm.internal');
  const resolvedUsername = userAccount?.username || userProfile?.username || existingLocal?.username;
  const resolvedPhoneHash = userAccount?.phoneHash || existingLocal?.phoneHash;
  const resolvedPhoneMasked = userAccount?.phoneMasked || existingLocal?.phoneMasked;
  const resolvedDisplayName =
    userProfile?.displayName || existingLocal?.displayName || meta.defaultDisplayName;
  const resolvedGoogleLinked = Boolean(
    googleLinked || userAccount?.googleLinked || existingLocal?.googleLinked
  );

  const serverOrFieldsComplete = Boolean(
    (userAccount?.registrationCompleted || (resolvedUsername && resolvedPhoneHash && (legacyOrigin === 'Truman' ? resolvedGoogleLinked : !isInternalEmail))) &&
      (legacyOrigin !== 'Truman' || resolvedGoogleLinked)
  );

  let sealedFields: Partial<LocalIdentity> = {};
  const cleanPin = (pin || '').trim();
  const shouldSealPin =
    cleanPin &&
    /^\d{6,}$/.test(cleanPin) &&
    (!existingLocal?.vaultCiphertext ||
      existingLocal.uid !== authUser.uid ||
      existingLocal.pinSalt == null);

  if (shouldSealPin) {
    try {
      const sealed = await sealAuthSecretWithPin(creds.pinPass, cleanPin);
      sealedFields = {
        pinLength: sealed.pinLength,
        pinSalt: sealed.pinSalt,
        pinFastHash: sealed.pinFastHash,
        vaultIv: sealed.vaultIv,
        vaultCiphertext: sealed.vaultCiphertext,
      };
    } catch {
      // ignora se Web Crypto não disponível
    }
  }

  const nextIdentity: LocalIdentity = {
    ...(existingLocal || {
      uid: authUser.uid,
      talk2tmId: meta.talk2tmId,
      displayName: resolvedDisplayName,
      internalEmail: activeEmail,
      createdAt: userAccount?.createdAt || now,
    }),
    uid: authUser.uid,
    talk2tmId: meta.talk2tmId,
    displayName: resolvedDisplayName,
    ...(resolvedUsername ? { username: resolvedUsername } : {}),
    internalEmail: activeEmail,
    emailVerified: isInternalEmail ? true : Boolean(authUser.emailVerified),
    ...(resolvedPhoneHash ? { phoneHash: resolvedPhoneHash } : {}),
    ...(resolvedPhoneMasked ? { phoneMasked: resolvedPhoneMasked } : {}),
    legacyOrigin,
    requiresGoogleLink: meta.requiresGoogleLink,
    googleLinked: resolvedGoogleLinked,
    ...(googleEmail ? { googleEmail } : {}),
    registrationCompleted: serverOrFieldsComplete,
    ...sealedFields,
  };

  if (existingLocal && existingLocal.uid !== authUser.uid) {
    const store = readVaultStore(storage);
    const cleaned = store.accounts.filter((a) => a.uid !== existingLocal.uid);
    writeVaultStore({ activeUid: authUser.uid, accounts: cleaned }, storage);
  }
  upsertLocalIdentity(nextIdentity, true, storage);
  return nextIdentity;
}

/**
 * Vincula a conta Google ao utilizador autenticado atual (usado por Truman) sem alterar o UID.
 */
export async function linkCurrentUserWithGoogle(options?: {
  currentPin?: string;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}): Promise<{ googleEmail: string; uid: string }> {
  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  const user = auth?.currentUser;
  if (!auth || !user) {
    throw new Error(t('err.authNonAnonRequired'));
  }

  const existingLocal = getAllLocalIdentities(options?.storage).find((a) => a.uid === user.uid);
  const origin = existingLocal?.legacyOrigin || getLegacyOriginForEmail(user.email) || undefined;

  let googleEmail = getGoogleProviderEmail(user);
  if (!googleEmail) {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const cred = await linkWithPopup(user, provider, browserPopupRedirectResolver);
      googleEmail = getGoogleProviderEmail(cred.user) || getGoogleProviderEmail(auth.currentUser);
      syncAuthState(cred.user);
    } catch (err: any) {
      if (err?.code === 'auth/provider-already-linked') {
        await user.reload().catch(() => {});
        googleEmail = getGoogleProviderEmail(auth.currentUser);
      } else if (err?.code === 'auth/requires-recent-login') {
        const vaultSecret =
          options?.currentPin && existingLocal
            ? await unsealAuthSecretWithPin(existingLocal, options.currentPin).catch(() => null)
            : null;
        const reauthed = await reauthenticateLegacyOrVaultUser(user, origin, vaultSecret);
        if (!reauthed) {
          throw err;
        }
        const retryCred = await linkWithPopup(user, provider, browserPopupRedirectResolver);
        googleEmail = getGoogleProviderEmail(retryCred.user) || getGoogleProviderEmail(auth.currentUser);
        syncAuthState(retryCred.user);
      } else if (err?.code === 'auth/credential-already-in-use') {
        throw new Error('Esta conta Google já está associada a outro utilizador.');
      } else {
        throw err;
      }
    }
  }

  const finalEmail = googleEmail || user.email || '';
  if (db) {
    await updateDoc(doc(db, 'users', user.uid), {
      googleLinked: true,
    }).catch(() => {});
  }
  if (existingLocal) {
    upsertLocalIdentity(
      {
        ...existingLocal,
        googleLinked: true,
        ...(finalEmail ? { googleEmail: finalEmail } : {}),
      },
      existingLocal.uid === getLocalIdentity(options?.storage)?.uid,
      options?.storage
    );
  }

  return { googleEmail: finalEmail, uid: user.uid };
}

export interface CompleteMigratedRegistrationParams {
  uid: string;
  legacyOrigin: AllowedUser;
  username: string;
  phone: string;
  email?: string;
  newPin?: string;
  currentPin?: string;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

export async function completeMigratedRegistration(
  params: CompleteMigratedRegistrationParams
): Promise<{
  identity: LocalIdentity;
  verificationEmailSent: boolean;
}> {
  const { legacyOrigin, storage } = params;
  const meta = LEGACY_MIGRATION_CONFIG[legacyOrigin];
  const creds = USER_AUTH_CREDENTIALS[legacyOrigin];

  const usernameCheck = validateUsername(params.username);
  if (!usernameCheck.valid) {
    throw new Error(usernameCheck.error || t('onboarding.errNameRequired'));
  }

  const phoneCheck = normalizePhoneNumber(params.phone);
  if (!phoneCheck.valid || !phoneCheck.e164) {
    throw new Error(phoneCheck.error || t('onboarding.errPhoneInvalid'));
  }

  const rawNewPin = (params.newPin || '').trim();
  if (rawNewPin) {
    const pinCheck = await validateLocalPin(rawNewPin, false);
    if (!pinCheck.valid) {
      throw new Error(pinCheck.error || t('onboarding.errPinInvalid'));
    }
  }

  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  const user = auth?.currentUser;
  if (!auth || !db || !user || user.uid !== params.uid) {
    throw new Error(t('err.authNonAnonRequired'));
  }

  const localExisting = getAllLocalIdentities(storage).find((a) => a.uid === user.uid);
  const googleEmail = getGoogleProviderEmail(user) || localExisting?.googleEmail;
  const hasGoogle = Boolean(googleEmail) || Boolean(localExisting?.googleLinked);

  if (legacyOrigin === 'Truman' && !hasGoogle) {
    throw new Error(t('reg.googleRequiredErr'));
  }

  let cleanEmail = (params.email || '').trim().toLowerCase();
  if (legacyOrigin === 'Mãezinha') {
    const emailCheck = validateAccountEmail(cleanEmail);
    if (!emailCheck.valid || !emailCheck.email) {
      throw new Error(emailCheck.error || t('onboarding.errEmailInvalid'));
    }
    cleanEmail = emailCheck.email;
  } else if (cleanEmail) {
    const emailCheck = validateAccountEmail(cleanEmail);
    if (!emailCheck.valid || !emailCheck.email) {
      throw new Error(emailCheck.error || t('onboarding.errEmailInvalid'));
    }
    cleanEmail = emailCheck.email;
  } else {
    cleanEmail = googleEmail || (user.email || '').trim().toLowerCase();
  }

  const e164Phone = phoneCheck.e164;
  const phoneMasked = maskPhoneNumber(e164Phone);
  const phoneHash = await hashPhoneNumber(e164Phone);

  let usernameTakenPrivate = false;
  const [existingUsernameSnap, existingPhoneSnap] = await Promise.all([
    getDoc(doc(db, 'usernames', usernameCheck.usernameLower)).catch((err: any) => {
      if (err?.code === 'permission-denied') {
        usernameTakenPrivate = true;
        return null;
      }
      throw err;
    }),
    getDoc(doc(db, 'phoneLookup', phoneHash)),
  ]);

  if (
    usernameTakenPrivate ||
    (existingUsernameSnap && existingUsernameSnap.exists() && existingUsernameSnap.data()?.uid !== user.uid)
  ) {
    throw new Error(t('err.usernameInUse'));
  }
  if (existingPhoneSnap.exists() && existingPhoneSnap.data()?.uid !== user.uid) {
    throw new Error(t('err.phoneInUse'));
  }

  let verificationEmailSent = false;
  const currentAuthEmail = (user.email || '').trim().toLowerCase();
  if (
    cleanEmail &&
    !cleanEmail.endsWith('@talk2tm.internal') &&
    cleanEmail !== currentAuthEmail &&
    legacyOrigin === 'Mãezinha'
  ) {
    const continueUrl = getAuthActionContinueUrl('verifyEmail');
    try {
      await verifyBeforeUpdateEmail(user, cleanEmail, { url: continueUrl });
      verificationEmailSent = true;
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        const currentPin = (params.currentPin || creds.pinPass).trim();
        const vaultSecret =
          localExisting && localExisting.vaultCiphertext
            ? await unsealAuthSecretWithPin(localExisting, currentPin).catch(() => null)
            : null;
        const ok = await reauthenticateLegacyOrVaultUser(user, legacyOrigin, vaultSecret);
        if (!ok) throw err;
        await verifyBeforeUpdateEmail(user, cleanEmail, { url: continueUrl });
        verificationEmailSent = true;
      } else {
        throw err;
      }
    }
  }

  const now = new Date().toISOString();
  const displayName = localExisting?.displayName || meta.defaultDisplayName;

  await updateDoc(doc(db, 'users', user.uid), {
    username: usernameCheck.username,
    phoneHash,
    phoneMasked,
    registrationCompleted: true,
    ...(legacyOrigin === 'Truman' ? { googleLinked: true } : {}),
  });

  await Promise.all([
    updateDoc(doc(db, 'userProfiles', meta.talk2tmId), {
      username: usernameCheck.username,
    }).catch(() =>
      setDoc(doc(db, 'userProfiles', meta.talk2tmId), {
        talk2tmId: meta.talk2tmId,
        uid: user.uid,
        username: usernameCheck.username,
        displayName,
        active: true,
        createdAt: localExisting?.createdAt || now,
      })
    ),
    setDoc(doc(db, 'usernames', usernameCheck.usernameLower), {
      usernameLower: usernameCheck.usernameLower,
      username: usernameCheck.username,
      uid: user.uid,
      talk2tmId: meta.talk2tmId,
      visibility: 'public',
      createdAt: now,
    }).catch(() => {}),
    setDoc(doc(db, 'phoneLookup', phoneHash), {
      phoneHash,
      uid: user.uid,
      talk2tmId: meta.talk2tmId,
      displayName,
      active: true,
      createdAt: now,
    }).catch(() => {}),
  ]);

  const initialPrivacy: UserPrivacySettings = {
    uid: user.uid,
    visibility: 'public',
    showUsername: true,
    showPhoto: false,
    publicNote: '',
    updatedAt: now,
  };
  saveLocalCachedUserPrivacy(initialPrivacy);

  const initialPublicDir: PublicDirectoryEntry = {
    uid: user.uid,
    talk2tmId: meta.talk2tmId,
    displayName,
    username: usernameCheck.username,
    photoUrl: null,
    publicNote: '',
    visibility: 'public',
    active: true,
    updatedAt: now,
  };

  void Promise.allSettled([
    setDoc(doc(db, 'userPrivacy', user.uid), initialPrivacy),
    setDoc(doc(db, 'publicDirectory', user.uid), initialPublicDir),
  ]);

  const effectivePin = rawNewPin || (params.currentPin || creds.pinPass).trim();
  const currentSecret =
    localExisting && localExisting.vaultCiphertext && params.currentPin
      ? await unsealAuthSecretWithPin(localExisting, params.currentPin.trim()).catch(() => creds.pinPass)
      : creds.pinPass;
  const sealed = await sealVaultCredentialsBundle(currentSecret, e164Phone, effectivePin);

  const updatedIdentity: LocalIdentity = {
    ...(localExisting || {
      uid: user.uid,
      talk2tmId: meta.talk2tmId,
      displayName,
      internalEmail: currentAuthEmail || meta.legacyEmail,
      createdAt: now,
    }),
    uid: user.uid,
    talk2tmId: meta.talk2tmId,
    displayName,
    username: usernameCheck.username,
    internalEmail: currentAuthEmail || cleanEmail || meta.legacyEmail,
    ...(googleEmail ? { googleEmail } : {}),
    ...(verificationEmailSent ? { pendingEmail: cleanEmail } : {}),
    emailVerified: currentAuthEmail.endsWith('@talk2tm.internal')
      ? true
      : Boolean(user.emailVerified),
    phoneHash,
    phoneMasked,
    legacyOrigin,
    requiresGoogleLink: meta.requiresGoogleLink,
    googleLinked: legacyOrigin === 'Truman' ? true : hasGoogle,
    registrationCompleted: true,
    ...(sealed.vaultPhoneIv && sealed.vaultPhoneCiphertext
      ? {
          vaultPhoneIv: sealed.vaultPhoneIv,
          vaultPhoneCiphertext: sealed.vaultPhoneCiphertext,
        }
      : {}),
    pinLength: sealed.pinLength,
    pinSalt: sealed.pinSalt,
    pinFastHash: sealed.pinFastHash,
    vaultIv: sealed.vaultIv,
    vaultCiphertext: sealed.vaultCiphertext,
  };

  upsertLocalIdentity(updatedIdentity, true, storage);

  if (!currentAuthEmail.endsWith('@talk2tm.internal')) {
    void syncPortableAuthInBackground(updatedIdentity, effectivePin, { e164Phone, storage });
  }

  return {
    identity: updatedIdentity,
    verificationEmailSent,
  };
}

function readOnboardingProgressMap(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): Record<string, LocalOnboardingProgress> {
  const s = getStorageOrNull(storage);
  if (!s) return {};
  try {
    const raw = s.getItem(LOCAL_ONBOARDING_V1_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, LocalOnboardingProgress> = {};
    for (const [k, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
      const rec = val as Record<string, unknown>;
      if (typeof rec.uid !== 'string' || !rec.uid) continue;
      const { internalSecret: _drop, ...safeRec } = rec;
      out[k] = {
        ...(safeRec as unknown as LocalOnboardingProgress),
        uid: rec.uid,
        currentStep:
          typeof rec.currentStep === 'number' && rec.currentStep >= 1 && rec.currentStep <= 8
            ? Math.floor(rec.currentStep)
            : 1,
        skippedSteps: Array.isArray(rec.skippedSteps)
          ? (Array.from(new Set(rec.skippedSteps)) as OnboardingWizardStepId[])
          : [],
        completedSteps: Array.isArray(rec.completedSteps)
          ? (Array.from(new Set(rec.completedSteps)) as OnboardingWizardStepId[])
          : [],
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function getLocalOnboardingProgress(
  uid: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): LocalOnboardingProgress | null {
  if (!uid) return null;
  const map = readOnboardingProgressMap(storage);
  return map[uid] || null;
}

export function saveLocalOnboardingProgress(
  uid: string,
  patch: Partial<Omit<LocalOnboardingProgress, 'uid'>>,
  options?: {
    merge?: boolean;
    storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  }
): LocalOnboardingProgress {
  const s = getStorageOrNull(options?.storage);
  const merge = options?.merge !== false;
  const map = readOnboardingProgressMap(options?.storage);
  const prev = merge ? map[uid] : undefined;
  const now = new Date().toISOString();

  const rawSafePatch = { ...(patch as Record<string, unknown>) };
  delete rawSafePatch.internalSecret;

  const incomingCompleted = Array.isArray(patch.completedSteps)
    ? (patch.completedSteps as OnboardingWizardStepId[])
    : [];
  const incomingSkipped = Array.isArray(patch.skippedSteps)
    ? (patch.skippedSteps as OnboardingWizardStepId[])
    : [];

  const baseCompleted = merge && prev ? prev.completedSteps : [];
  const baseSkipped = merge && prev ? prev.skippedSteps : [];

  const nextCompletedSet = new Set<OnboardingWizardStepId>([...baseCompleted, ...incomingCompleted]);
  const nextSkippedSet = new Set<OnboardingWizardStepId>([...baseSkipped, ...incomingSkipped]);
  for (const c of incomingCompleted) {
    nextSkippedSet.delete(c);
  }
  for (const sk of incomingSkipped) {
    nextCompletedSet.delete(sk);
  }

  const nextCurrentStep =
    typeof patch.currentStep === 'number' && Number.isFinite(patch.currentStep)
      ? Math.max(1, Math.min(8, Math.floor(patch.currentStep)))
      : prev?.currentStep || 1;

  const nextRecord: LocalOnboardingProgress = {
    ...(prev || {
      uid,
      currentStep: 1,
      skippedSteps: [],
      completedSteps: [],
      updatedAt: now,
    }),
    ...(rawSafePatch as Partial<LocalOnboardingProgress>),
    uid,
    currentStep: nextCurrentStep,
    skippedSteps: Array.from(nextSkippedSet),
    completedSteps: Array.from(nextCompletedSet),
    updatedAt: now,
  };

  if (s) {
    try {
      map[uid] = nextRecord;
      s.setItem(LOCAL_ONBOARDING_V1_KEY, JSON.stringify(map));
    } catch {
      // Falha silenciosa em quota/private mode
    }
  }
  return nextRecord;
}

export function clearLocalOnboardingProgress(
  uid: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  if (!uid) return;
  const s = getStorageOrNull(storage);
  if (!s) return;
  try {
    const map = readOnboardingProgressMap(storage);
    if (uid in map) {
      delete map[uid];
      if (Object.keys(map).length === 0) {
        s.removeItem(LOCAL_ONBOARDING_V1_KEY);
      } else {
        s.setItem(LOCAL_ONBOARDING_V1_KEY, JSON.stringify(map));
      }
    }
  } catch {
    // Falha silenciosa
  }
}

export interface GooglePopupAuthResult {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string | null;
  existingUserDoc: Partial<UserAccount> | null;
  existingLocalIdentity: LocalIdentity | null;
  needsPinSetup: boolean;
}

export async function signInWithGooglePopupAccount(options?: {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}): Promise<GooglePopupAuthResult> {
  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  if (!auth) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
  syncAuthState(cred.user);

  const googleEmail = (getGoogleProviderEmail(cred.user) || cred.user.email || '').trim().toLowerCase();
  const fallbackName = googleEmail ? googleEmail.split('@')[0] : 'Talk2TM';
  const displayName = (cred.user.displayName || fallbackName).trim().slice(0, 30) || 'Talk2TM';

  let existingUserDoc: Partial<UserAccount> | null = null;
  if (db) {
    try {
      const userSnap = await getDoc(doc(db, 'users', cred.user.uid));
      if (userSnap.exists()) {
        existingUserDoc = userSnap.data() as Partial<UserAccount>;
      }
    } catch {
      // Offline ou primeira sincronização posterior
    }
  }

  const existingLocalIdentity =
    getAllLocalIdentities(options?.storage).find((a) => a.uid === cred.user.uid) || null;

  const needsPinSetup = Boolean(
    !existingLocalIdentity ||
      !existingLocalIdentity.vaultCiphertext ||
      !existingLocalIdentity.pinFastHash ||
      !existingLocalIdentity.pinSalt
  );

  return {
    uid: cred.user.uid,
    email: googleEmail,
    displayName,
    photoUrl: cred.user.photoURL || null,
    existingUserDoc,
    existingLocalIdentity,
    needsPinSetup,
  };
}

export async function completeGooglePinSetupAndUpsert(params: {
  uid: string;
  email: string;
  displayName?: string;
  pin: string;
  existingUserDoc?: Partial<UserAccount> | null;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}): Promise<{
  identity: LocalIdentity;
  progress: LocalOnboardingProgress;
}> {
  const cleanPin = (params.pin || '').trim();
  if (!/^\d{6}$/.test(cleanPin)) {
    throw new Error(t('onboarding.errPinFormat'));
  }
  const pinCheck = await validateLocalPin(cleanPin, false);
  if (!pinCheck.valid) {
    throw new Error(pinCheck.error || t('onboarding.errPinInvalid'));
  }

  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  const existingLocal = getAllLocalIdentities(params.storage).find((a) => a.uid === params.uid) || null;
  const talk2tmId =
    (params.existingUserDoc?.talk2tmId || existingLocal?.talk2tmId || '').trim() ||
    generateTalk2TMId();
  const cleanEmail = (params.email || existingLocal?.internalEmail || '').trim().toLowerCase();
  const displayName =
    (params.displayName || existingLocal?.displayName || cleanEmail.split('@')[0] || 'Talk2TM')
      .trim()
      .slice(0, 30) || 'Talk2TM';
  const username =
    (params.existingUserDoc?.username || existingLocal?.username || '').trim() || undefined;
  const now = new Date().toISOString();
  const accountSalt = existingLocal?.accountSalt || bytesToHex(getRandomBytes(16));
  const vaultSecret = bytesToHex(getRandomBytes(24));
  const sealed = await sealVaultCredentialsBundle(vaultSecret, '', cleanPin);

  if (db && auth?.currentUser?.uid === params.uid) {
    if (!params.existingUserDoc) {
      const userAccount: UserAccount = {
        uid: params.uid,
        talk2tmId,
        createdAt: now,
        googleLinked: true,
        ...(username ? { username } : {}),
      };
      const userProfile: UserProfile = {
        talk2tmId,
        uid: params.uid,
        displayName,
        active: true,
        createdAt: now,
        ...(username ? { username } : {}),
      };
      const initialPrivacy: UserPrivacySettings = {
        uid: params.uid,
        visibility: 'public',
        showUsername: true,
        showPhoto: false,
        publicNote: '',
        updatedAt: now,
      };
      saveLocalCachedUserPrivacy(initialPrivacy);
      await setDoc(doc(db, 'users', params.uid), userAccount).catch(() => {});
      await Promise.allSettled([
        setDoc(doc(db, 'userProfiles', talk2tmId), userProfile),
        setDoc(doc(db, 'userPrivacy', params.uid), initialPrivacy),
      ]);
    } else {
      await updateDoc(doc(db, 'users', params.uid), {
        googleLinked: true,
      }).catch(() => {});
    }
  }

  const nextIdentity: LocalIdentity = {
    uid: params.uid,
    talk2tmId,
    ...(username ? { username } : {}),
    displayName,
    internalEmail: cleanEmail || `${params.uid}@talk2tm.google`,
    emailVerified: true,
    phoneHash: params.existingUserDoc?.phoneHash || existingLocal?.phoneHash || '',
    phoneMasked: params.existingUserDoc?.phoneMasked || existingLocal?.phoneMasked || '',
    accountSalt,
    googleLinked: true,
    ...(cleanEmail ? { googleEmail: cleanEmail } : {}),
    pinLength: 6,
    pinSalt: sealed.pinSalt,
    pinFastHash: sealed.pinFastHash,
    vaultIv: sealed.vaultIv,
    vaultCiphertext: sealed.vaultCiphertext,
    createdAt: existingLocal?.createdAt || params.existingUserDoc?.createdAt || now,
  };

  upsertLocalIdentity(nextIdentity, true, params.storage);
  const existingProg = getLocalOnboardingProgress(params.uid, params.storage);
  const progress = saveLocalOnboardingProgress(
    params.uid,
    {
      currentStep: existingProg?.currentStep || 1,
      displayName,
    },
    { merge: true, storage: params.storage }
  );
  return { identity: nextIdentity, progress };
}

export async function updateGoogleOnboardingHandle(params: {
  uid: string;
  talk2tmId: string;
  username: string;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}): Promise<{ username: string; displayName: string }> {
  const check = validateUsername(params.username);
  if (!check.valid) {
    throw new Error(check.error || t('onboarding.errNameRequired'));
  }

  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  const now = new Date().toISOString();

  if (db && auth?.currentUser?.uid === params.uid) {
    const existingSnap = await getDoc(doc(db, 'usernames', check.usernameLower)).catch(() => null);
    if (existingSnap && existingSnap.exists() && existingSnap.data()?.uid !== params.uid) {
      throw new Error(t('err.usernameInUse'));
    }

    const usernameEntry: UsernameDirectoryEntry = {
      usernameLower: check.usernameLower,
      username: check.username,
      uid: params.uid,
      talk2tmId: params.talk2tmId,
      visibility: 'public',
      createdAt: now,
    };
    await Promise.allSettled([
      setDoc(doc(db, 'usernames', check.usernameLower), usernameEntry),
      updateDoc(doc(db, 'users', params.uid), { username: check.username }),
      updateDoc(doc(db, 'userProfiles', params.talk2tmId), {
        username: check.username,
        displayName: check.username,
      }),
    ]);
  }

  const localExisting = getAllLocalIdentities(params.storage).find((a) => a.uid === params.uid);
  if (localExisting) {
    upsertLocalIdentity(
      {
        ...localExisting,
        username: check.username,
        displayName: check.username,
      },
      true,
      params.storage
    );
  }
  return { username: check.username, displayName: check.username };
}

export async function updateGoogleOnboardingPhone(params: {
  uid: string;
  talk2tmId: string;
  displayName: string;
  phone: string;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}): Promise<{ e164Phone: string; phoneHash: string; phoneMasked: string }> {
  const phoneCheck = normalizePhoneNumber(params.phone);
  if (!phoneCheck.valid || !phoneCheck.e164) {
    throw new Error(phoneCheck.error || t('onboarding.errPhoneInvalid'));
  }

  const e164Phone = phoneCheck.e164;
  const phoneHash = await hashPhoneNumber(e164Phone);
  const phoneMasked = maskPhoneNumber(e164Phone);

  await initFirebase();
  const auth = getFirebaseAuth();
  const db = getFirebaseDB();
  const now = new Date().toISOString();

  if (db && auth?.currentUser?.uid === params.uid) {
    const existingPhoneSnap = await getDoc(doc(db, 'phoneLookup', phoneHash)).catch(() => null);
    if (existingPhoneSnap && existingPhoneSnap.exists() && existingPhoneSnap.data()?.uid !== params.uid) {
      throw new Error(t('err.phoneInUse'));
    }

    const directoryEntry: PhoneDirectoryEntry = {
      phoneHash,
      uid: params.uid,
      talk2tmId: params.talk2tmId,
      displayName: (params.displayName || 'Talk2TM').trim().slice(0, 30) || 'Talk2TM',
      active: true,
      createdAt: now,
    };

    await Promise.allSettled([
      updateDoc(doc(db, 'users', params.uid), { phoneHash, phoneMasked }),
      setDoc(doc(db, 'phoneLookup', phoneHash), directoryEntry),
    ]);
  }

  const localExisting = getAllLocalIdentities(params.storage).find((a) => a.uid === params.uid);
  if (localExisting) {
    upsertLocalIdentity(
      {
        ...localExisting,
        phoneHash,
        phoneMasked,
      },
      true,
      params.storage
    );
  }
  return { e164Phone, phoneHash, phoneMasked };
}

