/**
 * Talk2TM — Camada 1: Encontros & Prática (`activities`)
 *
 * Princípios Spark-Safe & Privacidade:
 * - Zero GPS automático (apenas cidade + ponto público textual).
 * - Expiração automática por TTL lógico (`expiresAt`) com correcção para domingo no preset `weekend`.
 * - Check-in presencial sem segredo no servidor: código CSPRNG guardado apenas no dispositivo do criador;
 *   Firestore armazena exclusivamente `codeHash` (SHA-256) e `verifiedBy`.
 * - Alterações são sempre feitas in-place sobre o mesmo `activityId` e invalidam/regeneram o `codeHash`.
 * - Feedback pós-encontro (`privateFeedback/{uid}`) estritamente isolado por UID, sem score público.
 * - Subscrição única por utilizador (`1 listener / uid`), sem listeners por cartão/chat.
 */

import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  where,
} from 'firebase/firestore';
import {
  Activity,
  ActivityCheckIn,
  ActivityConfirmationState,
  ActivityExpiryPreset,
  ActivityPrivateFeedback,
  ActivityProposalInput,
  ActivityStatus,
  ActivityType,
} from './types';
import {
  getCurrentAuthUser,
  getFirebaseDB,
  handleFirestoreError,
  initFirebase,
  isAuthValidAndNonAnonymous,
  OperationType,
} from './firebase/firestore';
import { generateId } from './utils/sanitize';
import { sha256FallbackHex } from './utils/phone';

export const ACTIVITY_MAX_PARTICIPANTS = 8;
export const ACTIVITY_DESCRIPTION_MAX_LENGTH = 140;
export const ACTIVITY_CITY_MAX_LENGTH = 60;
export const ACTIVITY_SPOT_MAX_LENGTH = 100;
export const ACTIVITY_CHECKIN_CODE_LENGTH = 10;

const CHECKIN_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const ACTIVITY_CACHE_KEY_PREFIX = 'talk2tm_act_cache_v1_';
const ACTIVITY_CODE_KEY_PREFIX = 'talk2tm_act_code_v1_';
const ACTIVITY_FEEDBACK_KEY_PREFIX = 'talk2tm_act_fb_v1_';
const ACTIVITY_RATE_LIMIT_KEY_PREFIX = 'talk2tm_act_rl_v1_';

export const DEFAULT_ACTIVITY_CHECKIN_ENDPOINT =
  'https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/activity-checkin';

function normalizeActivityCheckInEndpointUrl(raw: string): string {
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
        return `${parsed.origin}/functions/v1/activity-checkin`;
      }
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    return '';
  }
  return '';
}

function readPublicEnvVar(name: string): string {
  let value = '';
  if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
    value = String((import.meta as any).env[name] || '').trim();
  }
  if (!value && typeof process !== 'undefined' && process.env) {
    value = String(process.env[name] || '').trim();
  }
  return value;
}

export function getActivityCheckInEndpoint(override?: string | null): string {
  if (typeof override === 'string') {
    const trimmed = override.trim();
    return trimmed ? normalizeActivityCheckInEndpointUrl(trimmed) : '';
  }

  const explicit = readPublicEnvVar('VITE_ACTIVITY_CHECKIN_ENDPOINT');
  if (explicit) {
    return normalizeActivityCheckInEndpointUrl(explicit);
  }

  const photoEndpoint = readPublicEnvVar('VITE_PHOTO_STORAGE_ENDPOINT');
  if (photoEndpoint) {
    try {
      const parsed = new URL(photoEndpoint);
      if (
        parsed.hostname.endsWith('.supabase.co') &&
        (parsed.protocol === 'https:' ||
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1')
      ) {
        return `${parsed.origin}/functions/v1/activity-checkin`;
      }
    } catch {
      // Usa endpoint padrão abaixo
    }
  }

  return DEFAULT_ACTIVITY_CHECKIN_ENDPOINT;
}

function syncLocalCooldownFromServer(uid: string, activityId: string, retryAfterSec: number): void {
  const safeSec = Math.max(1, Math.floor(retryAfterSec));
  const prev = loadRateLimitState(uid, activityId);
  saveRateLimitState(uid, activityId, {
    attempts: Math.max(prev.attempts, 5),
    lockedUntilMs: Date.now() + safeSec * 1000,
  });
}

const memoryCodes = new Map<string, string>();
const memoryActivitiesCache = new Map<string, Activity[]>();
const memoryFeedbackFlags = new Map<string, ActivityPrivateFeedback>();
const memoryRateLimits = new Map<string, { attempts: number; lockedUntilMs: number }>();

function safeStorageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  } catch {
    // Fallback em memória já assegurado
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // Ignorar falha de quota/privacy mode
  }
}

export function clearLocalActivitiesForUser(
  uid: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
    length?: number;
    key?: (index: number) => string | null;
  }
): void {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return;

  const uidScopedInfix = `${cleanUid}_`;
  for (const k of Array.from(memoryCodes.keys())) {
    if (k.startsWith(`${ACTIVITY_CODE_KEY_PREFIX}${uidScopedInfix}`) || k.startsWith(uidScopedInfix)) {
      memoryCodes.delete(k);
    }
  }
  memoryActivitiesCache.delete(`${ACTIVITY_CACHE_KEY_PREFIX}${cleanUid}`);
  for (const k of Array.from(memoryFeedbackFlags.keys())) {
    if (k.startsWith(`${ACTIVITY_FEEDBACK_KEY_PREFIX}${uidScopedInfix}`)) {
      memoryFeedbackFlags.delete(k);
    }
  }
  for (const k of Array.from(memoryRateLimits.keys())) {
    if (k.startsWith(`${ACTIVITY_RATE_LIMIT_KEY_PREFIX}${uidScopedInfix}`)) {
      memoryRateLimits.delete(k);
    }
  }

  const storeRef = storage || (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!storeRef) return;

  const prefixes = [
    `${ACTIVITY_CODE_KEY_PREFIX}${uidScopedInfix}`,
    `${ACTIVITY_FEEDBACK_KEY_PREFIX}${uidScopedInfix}`,
    `${ACTIVITY_RATE_LIMIT_KEY_PREFIX}${uidScopedInfix}`,
  ];
  const exactCacheKey = `${ACTIVITY_CACHE_KEY_PREFIX}${cleanUid}`;
  try {
    storeRef.removeItem(exactCacheKey);
  } catch {
    // ignora
  }

  const candidateKeys: string[] = [];
  if (typeof storeRef.length === 'number' && typeof storeRef.key === 'function') {
    for (let i = 0; i < storeRef.length; i++) {
      const k = storeRef.key(i);
      if (k) candidateKeys.push(k);
    }
  } else {
    for (const k of Object.keys(storeRef)) {
      candidateKeys.push(k);
    }
  }
  for (const k of candidateKeys) {
    if (k === exactCacheKey || prefixes.some((p) => k.startsWith(p))) {
      try {
        storeRef.removeItem(k);
      } catch {
        // ignora
      }
    }
  }
}

function sanitizeShortText(raw: string, maxLen: number): string {
  if (!raw) return '';
  return raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function normalizeActivityCheckInCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .trim();
}

export function toActivityMillis(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'object') {
    const maybe = value as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof maybe.toMillis === 'function') {
      const ms = maybe.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof maybe.seconds === 'number') {
      const ns = typeof maybe.nanoseconds === 'number' ? maybe.nanoseconds : 0;
      return Math.round(maybe.seconds * 1000 + ns / 1_000_000);
    }
  }
  return 0;
}

function timestampToIso(value: unknown, fallbackIso = ''): string {
  const ms = toActivityMillis(value);
  if (ms > 0) {
    return new Date(ms).toISOString();
  }
  return fallbackIso;
}

/**
 * Calcula `expiresAt` para os presets de duração.
 * Regra crítica de domingo: quando hoje é domingo (`day === 0`),
 * `weekend` aponta para o próximo domingo (+7 dias às 23:59:59.999)
 * para nunca expirar prematuramente no próprio dia.
 */
export function resolveExpiresAt(
  preset: ActivityExpiryPreset,
  opts?: {
    nowMs?: number;
    customExpiresAtMs?: number;
  }
): Date {
  const nowMs = typeof opts?.nowMs === 'number' && Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const base = new Date(nowMs);

  if (preset === 'custom') {
    const customMs = Number(opts?.customExpiresAtMs ?? 0);
    if (!Number.isFinite(customMs) || customMs <= nowMs) {
      throw new Error('activity/invalid-expiry');
    }
    return new Date(customMs);
  }

  const endOfDay = (daysToAdd: number): Date => {
    const d = new Date(
      base.getFullYear(),
      base.getMonth(),
      base.getDate() + daysToAdd,
      23,
      59,
      59,
      999
    );
    return d;
  };

  if (preset === 'today') {
    return endOfDay(0);
  }

  if (preset === 'tomorrow') {
    return endOfDay(1);
  }

  // preset === 'weekend'
  const day = base.getDay(); // 0 = Domingo .. 6 = Sábado
  const daysUntilSunday = day === 0 ? 7 : 7 - day;
  return endOfDay(daysUntilSunday);
}

/**
 * Gera código alfanumérico de check-in com CSPRNG e rejection sampling (sem enviesamento módulo).
 * 10 caracteres de alfabeto de 32 símbolos = 50 bits de entropia, guardado APENAS no dispositivo criador.
 */
export function generateActivityCheckInCode(length = ACTIVITY_CHECKIN_CODE_LENGTH): string {
  const targetLen = Math.max(8, Math.min(16, Math.floor(length)));
  const alphabetLen = CHECKIN_ALPHABET.length; // 32 (divisor exato de 256)
  const maxValidByte = 256 - (256 % alphabetLen);

  let code = '';
  const buf = new Uint8Array(targetLen * 2);

  while (code.length < targetLen) {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(buf);
    } else {
      throw new Error('activity/csprng-unavailable');
    }
    for (let i = 0; i < buf.length && code.length < targetLen; i++) {
      const b = buf[i];
      if (b < maxValidByte) {
        code += CHECKIN_ALPHABET[b % alphabetLen];
      }
    }
  }
  return code;
}

export async function sha256HexUtf8(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256FallbackHex(bytes);
}

export async function computeActivityCheckInHash(activityId: string, rawCode: string): Promise<string> {
  const normalized = normalizeActivityCheckInCode(rawCode);
  return sha256HexUtf8(`talk2tm:activity-checkin:v1:${activityId}:${normalized}`);
}

export async function generateRandomInvalidationHash(activityId: string): Promise<string> {
  const entropy = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(entropy);
  } else {
    throw new Error('activity/csprng-unavailable');
  }
  const hex = Array.from(entropy)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return sha256HexUtf8(`talk2tm:activity-invalidated:v1:${activityId}:${Date.now()}:${hex}`);
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function localCodeKey(uid: string, activityId: string): string {
  return `${ACTIVITY_CODE_KEY_PREFIX}${uid}_${activityId}`;
}

function maskActivityCodeForStorage(uid: string, activityId: string, normalizedCode: string): string {
  const saltBytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(saltBytes);
  }
  const saltHex = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const maskHex = sha256FallbackHex(
    new TextEncoder().encode(`talk2tm:act-code-mask:v1:${uid}:${activityId}:${saltHex}`)
  );
  const codeBytes = new TextEncoder().encode(normalizedCode);
  let cipherHex = '';
  for (let i = 0; i < codeBytes.length; i++) {
    const maskByte = parseInt(maskHex.slice((i % 32) * 2, (i % 32) * 2 + 2), 16) || 0;
    cipherHex += (codeBytes[i] ^ maskByte).toString(16).padStart(2, '0');
  }
  return `m1:${saltHex}:${cipherHex}`;
}

function unmaskActivityCodeFromStorage(uid: string, activityId: string, raw: string): string | null {
  if (!raw) return null;
  if (!raw.startsWith('m1:')) {
    return normalizeActivityCheckInCode(raw);
  }
  const parts = raw.split(':');
  if (parts.length !== 3) return null;
  const [, saltHex, cipherHex] = parts;
  if (!saltHex || !cipherHex || cipherHex.length % 2 !== 0) return null;
  const maskHex = sha256FallbackHex(
    new TextEncoder().encode(`talk2tm:act-code-mask:v1:${uid}:${activityId}:${saltHex}`)
  );
  const out = new Uint8Array(cipherHex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const cipherByte = parseInt(cipherHex.slice(i * 2, i * 2 + 2), 16);
    const maskByte = parseInt(maskHex.slice((i % 32) * 2, (i % 32) * 2 + 2), 16) || 0;
    if (!Number.isFinite(cipherByte)) return null;
    out[i] = cipherByte ^ maskByte;
  }
  const decoded = normalizeActivityCheckInCode(new TextDecoder().decode(out));
  return decoded || null;
}

export function saveLocalActivityCheckInCode(uid: string, activityId: string, code: string): void {
  const key = localCodeKey(uid, activityId);
  const normalized = normalizeActivityCheckInCode(code);
  memoryCodes.set(key, normalized);
  safeStorageSet(key, maskActivityCodeForStorage(uid, activityId, normalized));
}

export function getLocalActivityCheckInCode(uid: string, activityId: string): string | null {
  const key = localCodeKey(uid, activityId);
  const mem = memoryCodes.get(key);
  if (mem) return mem;
  const stored = safeStorageGet(key);
  if (stored) {
    const decoded = unmaskActivityCodeFromStorage(uid, activityId, stored);
    if (decoded) {
      memoryCodes.set(key, decoded);
      return decoded;
    }
  }
  return null;
}

export function clearLocalActivityCheckInCode(uid: string, activityId: string): void {
  const key = localCodeKey(uid, activityId);
  memoryCodes.delete(key);
  safeStorageRemove(key);
}

export function clearActivityCheckInMemoryForTests(): void {
  memoryCodes.clear();
}

export function formatActivityCodeForDisplay(code: string): string {
  const clean = normalizeActivityCheckInCode(code);
  if (clean.length <= 5) return clean;
  const mid = Math.ceil(clean.length / 2);
  return `${clean.slice(0, mid)}-${clean.slice(mid)}`;
}

// ====================================================================
// RATE-LIMIT / COOLDOWN LOCAL DE TENTATIVAS DE CHECK-IN
// ====================================================================

function rateLimitKey(uid: string, activityId: string): string {
  return `${ACTIVITY_RATE_LIMIT_KEY_PREFIX}${uid}_${activityId}`;
}

function loadRateLimitState(uid: string, activityId: string): { attempts: number; lockedUntilMs: number } {
  const key = rateLimitKey(uid, activityId);
  const mem = memoryRateLimits.get(key);
  if (mem) return mem;
  const raw = safeStorageGet(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { attempts?: number; lockedUntilMs?: number };
      const state = {
        attempts: Number(parsed.attempts || 0),
        lockedUntilMs: Number(parsed.lockedUntilMs || 0),
      };
      memoryRateLimits.set(key, state);
      return state;
    } catch {
      // Ignorar cache corrompido
    }
  }
  return { attempts: 0, lockedUntilMs: 0 };
}

function saveRateLimitState(uid: string, activityId: string, state: { attempts: number; lockedUntilMs: number }): void {
  const key = rateLimitKey(uid, activityId);
  memoryRateLimits.set(key, state);
  safeStorageSet(key, JSON.stringify(state));
}

export function checkActivityCheckInRateLimit(
  uid: string,
  activityId: string,
  nowMs = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  const state = loadRateLimitState(uid, activityId);
  if (state.lockedUntilMs > nowMs) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((state.lockedUntilMs - nowMs) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedActivityCheckInAttempt(
  uid: string,
  activityId: string,
  nowMs = Date.now()
): { attempts: number; lockedUntilMs: number; retryAfterSec: number } {
  const prev = loadRateLimitState(uid, activityId);
  const attempts = prev.attempts + 1;
  let cooldownMs = 0;
  if (attempts >= 8) {
    cooldownMs = 5 * 60_000;
  } else if (attempts >= 5) {
    cooldownMs = 60_000;
  }
  const lockedUntilMs = cooldownMs > 0 ? nowMs + cooldownMs : 0;
  saveRateLimitState(uid, activityId, { attempts, lockedUntilMs });
  return {
    attempts,
    lockedUntilMs,
    retryAfterSec: cooldownMs > 0 ? Math.ceil(cooldownMs / 1000) : 0,
  };
}

export function resetActivityCheckInRateLimit(uid: string, activityId: string): void {
  const key = rateLimitKey(uid, activityId);
  memoryRateLimits.delete(key);
  safeStorageRemove(key);
}

// ====================================================================
// CACHE LOCAL POR UTILIZADOR & FEEDBACK PRIVADO
// ====================================================================

function loadCachedActivities(uid: string): Activity[] {
  const key = `${ACTIVITY_CACHE_KEY_PREFIX}${uid}`;
  const mem = memoryActivitiesCache.get(key);
  if (mem) return mem;
  const raw = safeStorageGet(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list = parsed.filter((item): item is Activity => Boolean(item && typeof item.activityId === 'string'));
    memoryActivitiesCache.set(key, list);
    return list;
  } catch {
    return [];
  }
}

function saveCachedActivities(uid: string, activities: Activity[]): void {
  const key = `${ACTIVITY_CACHE_KEY_PREFIX}${uid}`;
  memoryActivitiesCache.set(key, activities);
  safeStorageSet(key, JSON.stringify(activities.slice(0, 40)));
}

function feedbackCacheKey(uid: string, activityId: string): string {
  return `${ACTIVITY_FEEDBACK_KEY_PREFIX}${uid}_${activityId}`;
}

export function getLocalSubmittedActivityFeedback(
  uid: string,
  activityId: string
): ActivityPrivateFeedback | null {
  const key = feedbackCacheKey(uid, activityId);
  const mem = memoryFeedbackFlags.get(key);
  if (mem) return mem;
  const raw = safeStorageGet(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ActivityPrivateFeedback;
    if (typeof parsed?.attended === 'boolean' && typeof parsed?.aligned === 'boolean') {
      memoryFeedbackFlags.set(key, parsed);
      return parsed;
    }
  } catch {
    // Ignorar cache inválido
  }
  return null;
}

function saveLocalSubmittedActivityFeedback(
  uid: string,
  activityId: string,
  feedback: ActivityPrivateFeedback
): void {
  const key = feedbackCacheKey(uid, activityId);
  memoryFeedbackFlags.set(key, feedback);
  safeStorageSet(key, JSON.stringify(feedback));
}

// ====================================================================
// NORMALIZAÇÃO & FILTROS PUROS
// ====================================================================

export function normalizeActivityDoc(docId: string, data: Record<string, unknown>): Activity {
  const participantIdsRaw = Array.isArray(data.participantIds) ? data.participantIds : [];
  const participantIds = Array.from(
    new Set(participantIdsRaw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))
  ).slice(0, ACTIVITY_MAX_PARTICIPANTS);

  const rawLoc = (data.location && typeof data.location === 'object' ? data.location : {}) as Record<string, unknown>;
  const rawConfirmations = (data.confirmations && typeof data.confirmations === 'object'
    ? data.confirmations
    : {}) as Record<string, unknown>;

  const confirmations: Record<string, ActivityConfirmationState> = {};
  for (const uid of participantIds) {
    const val = rawConfirmations[uid];
    confirmations[uid] =
      val === 'accepted' || val === 'declined' || val === 'pending' ? val : 'pending';
  }

  const rawCheckIn = (data.checkIn && typeof data.checkIn === 'object' ? data.checkIn : {}) as Record<string, unknown>;
  const verifiedByRaw = Array.isArray(rawCheckIn.verifiedBy) ? rawCheckIn.verifiedBy : [];
  const verifiedBy = Array.from(
    new Set(verifiedByRaw.filter((v): v is string => typeof v === 'string' && participantIds.includes(v)))
  );

  const checkIn: ActivityCheckIn = {
    codeHash: typeof rawCheckIn.codeHash === 'string' ? rawCheckIn.codeHash : '',
    verifiedBy,
  };

  const validTypes: ActivityType[] = ['coffee', 'walk', 'culture', 'debate', 'interest'];
  const rawType = String(data.type || 'coffee') as ActivityType;
  const type: ActivityType = validTypes.includes(rawType) ? rawType : 'coffee';

  const validStatuses: ActivityStatus[] = ['open', 'modified', 'confirmed', 'cancelled', 'completed'];
  const rawStatus = String(data.status || 'open') as ActivityStatus;
  const status: ActivityStatus = validStatuses.includes(rawStatus) ? rawStatus : 'open';

  const nowIso = new Date().toISOString();

  return {
    activityId: typeof data.activityId === 'string' && data.activityId ? data.activityId : docId,
    creatorId: typeof data.creatorId === 'string' ? data.creatorId : participantIds[0] || '',
    participantIds,
    type,
    description: typeof data.description === 'string' ? data.description : '',
    location: {
      city: typeof rawLoc.city === 'string' ? rawLoc.city : '',
      publicSpot: typeof rawLoc.publicSpot === 'string' ? rawLoc.publicSpot : '',
    },
    scheduledAt: timestampToIso(data.scheduledAt, nowIso),
    expiresAt: timestampToIso(data.expiresAt, nowIso),
    status,
    confirmations,
    checkIn,
    conversationId: typeof data.conversationId === 'string' ? data.conversationId : null,
    matchId: typeof data.matchId === 'string' ? data.matchId : null,
    lastEditedByUid: typeof data.lastEditedByUid === 'string' ? data.lastEditedByUid : null,
    createdAt: timestampToIso(data.createdAt, nowIso),
    updatedAt: timestampToIso(data.updatedAt, nowIso),
  };
}

/**
 * Máquina de estados pura para confirmação O(1) — usada tanto nas transacções do cliente
 * como nos testes unitários.
 */
export function computeNextConfirmationState(
  current: Pick<Activity, 'status' | 'participantIds' | 'confirmations'>,
  actorUid: string,
  decision: 'accepted' | 'declined'
): {
  confirmations: Record<string, ActivityConfirmationState>;
  status: ActivityStatus;
  allAccepted: boolean;
} {
  if (!current.participantIds.includes(actorUid)) {
    throw new Error('activity/not-participant');
  }
  if (current.status !== 'open' && current.status !== 'modified') {
    throw new Error('activity/invalid-status-for-confirm');
  }
  const nextConfirmations: Record<string, ActivityConfirmationState> = {};
  for (const uid of current.participantIds) {
    nextConfirmations[uid] =
      uid === actorUid ? decision : current.confirmations[uid] || 'pending';
  }
  const allAccepted =
    current.participantIds.length >= 1 &&
    current.participantIds.every((uid) => nextConfirmations[uid] === 'accepted');

  return {
    confirmations: nextConfirmations,
    status: allAccepted ? 'confirmed' : current.status,
    allAccepted,
  };
}

/**
 * Filtra actividades activas/visíveis para o utilizador (exclui expiradas client-side sem exigir
 * leitura/eliminação extra no Firestore).
 */
export function filterVisibleActivitiesForUser(
  activities: Activity[],
  uid: string,
  nowMs = Date.now()
): Activity[] {
  return activities
    .filter((act) => {
      if (!act.participantIds.includes(uid)) return false;
      const expMs = toActivityMillis(act.expiresAt);
      if (expMs > 0 && expMs <= nowMs) return false;
      return true;
    })
    .sort((a, b) => {
      const aCancelled = a.status === 'cancelled' || a.status === 'completed' ? 1 : 0;
      const bCancelled = b.status === 'cancelled' || b.status === 'completed' ? 1 : 0;
      if (aCancelled !== bCancelled) return aCancelled - bCancelled;
      return toActivityMillis(a.scheduledAt) - toActivityMillis(b.scheduledAt);
    });
}

export function findActiveActivityForConversation(
  activities: Activity[],
  myUid: string,
  conversationId: string,
  peerUid?: string,
  nowMs = Date.now()
): Activity | null {
  const visible = filterVisibleActivitiesForUser(activities, myUid, nowMs);
  const activeStatuses: ActivityStatus[] = ['open', 'modified', 'confirmed'];

  const byConvActive = visible.find(
    (act) => act.conversationId === conversationId && activeStatuses.includes(act.status)
  );
  if (byConvActive) return byConvActive;

  if (peerUid) {
    const byPeerActive = visible.find(
      (act) =>
        act.participantIds.includes(peerUid) &&
        act.participantIds.length === 2 &&
        activeStatuses.includes(act.status)
    );
    if (byPeerActive) return byPeerActive;
  }

  // Fallback para mostrar recentemente confirmada/concluída (para permitir feedback pós-encontro)
  const completedInConv = visible.find(
    (act) =>
      (act.conversationId === conversationId || (peerUid ? act.participantIds.includes(peerUid) : false)) &&
      act.status === 'completed'
  );
  return completedInConv || null;
}

export function findActiveActivityWithPeer(
  activities: Activity[],
  myUid: string,
  peerUid: string,
  nowMs = Date.now()
): Activity | null {
  const visible = filterVisibleActivitiesForUser(activities, myUid, nowMs);
  return (
    visible.find(
      (act) =>
        act.participantIds.includes(peerUid) &&
        (act.status === 'open' || act.status === 'modified' || act.status === 'confirmed')
    ) || null
  );
}

export function isActivityFeedbackPendingForUser(
  activity: Activity,
  uid: string,
  nowMs = Date.now()
): boolean {
  if (!activity.participantIds.includes(uid)) return false;
  if (activity.status !== 'confirmed' && activity.status !== 'completed') return false;
  const scheduledMs = toActivityMillis(activity.scheduledAt);
  if (scheduledMs <= 0 || nowMs < scheduledMs) return false;
  if (getLocalSubmittedActivityFeedback(uid, activity.activityId)) return false;
  return true;
}

// ====================================================================
// OPERAÇÕES FIRESTORE (SPARK-SAFE & ZERO DUPLICAÇÃO)
// ====================================================================

async function requireReadyFirestore() {
  await initFirebase();
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous()) {
    throw new Error('activity/auth-required');
  }
  return db;
}

export async function createActivityProposal(
  myUid: string,
  input: ActivityProposalInput
): Promise<{ activity: Activity; plainCheckInCode: string }> {
  const db = await requireReadyFirestore();
  const nowMs = Date.now();

  const description = sanitizeShortText(input.description, ACTIVITY_DESCRIPTION_MAX_LENGTH);
  const city = sanitizeShortText(input.city, ACTIVITY_CITY_MAX_LENGTH);
  const publicSpot = sanitizeShortText(input.publicSpot, ACTIVITY_SPOT_MAX_LENGTH);

  if (!description || !city || !publicSpot) {
    throw new Error('activity/missing-fields');
  }
  if (!Number.isFinite(input.scheduledAtMs) || input.scheduledAtMs <= nowMs + 60_000) {
    throw new Error('activity/invalid-scheduled-time');
  }

  const expiresDate = resolveExpiresAt(input.expiryPreset, {
    nowMs,
    customExpiresAtMs: input.customExpiresAtMs,
  });
  const expiresAtMs = expiresDate.getTime();
  if (expiresAtMs <= nowMs) {
    throw new Error('activity/invalid-expiry');
  }

  const rawParticipants = [
    myUid,
    ...(input.peerUid ? [input.peerUid] : []),
    ...(Array.isArray(input.participantIds) ? input.participantIds : []),
  ];
  const participantIds = Array.from(
    new Set(rawParticipants.filter((uid) => typeof uid === 'string' && uid.trim().length > 0))
  ).slice(0, ACTIVITY_MAX_PARTICIPANTS);

  if (participantIds.length < 1 || participantIds.length > ACTIVITY_MAX_PARTICIPANTS) {
    throw new Error('activity/invalid-participants');
  }

  const activityId = generateId('act');
  const plainCheckInCode = generateActivityCheckInCode();
  const codeHash = await computeActivityCheckInHash(activityId, plainCheckInCode);

  const confirmations: Record<string, ActivityConfirmationState> = {};
  for (const uid of participantIds) {
    confirmations[uid] = uid === myUid ? 'accepted' : 'pending';
  }

  const payload = {
    activityId,
    creatorId: myUid,
    participantIds,
    type: input.type,
    description,
    location: {
      city,
      publicSpot,
    },
    scheduledAt: Timestamp.fromMillis(Math.round(input.scheduledAtMs)),
    expiresAt: Timestamp.fromMillis(Math.round(expiresAtMs)),
    status: 'open' as ActivityStatus,
    confirmations,
    checkIn: {
      codeHash,
      verifiedBy: [] as string[],
    },
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    ...(input.matchId ? { matchId: input.matchId } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const docRef = doc(db, 'activities', activityId);
  try {
    await setDoc(docRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `activities/${activityId}`);
  }

  saveLocalActivityCheckInCode(myUid, activityId, plainCheckInCode);

  const nowIso = new Date(nowMs).toISOString();
  const createdActivity: Activity = {
    activityId,
    creatorId: myUid,
    participantIds,
    type: input.type,
    description,
    location: { city, publicSpot },
    scheduledAt: new Date(input.scheduledAtMs).toISOString(),
    expiresAt: expiresDate.toISOString(),
    status: 'open',
    confirmations,
    checkIn: { codeHash, verifiedBy: [] },
    conversationId: input.conversationId || null,
    matchId: input.matchId || null,
    lastEditedByUid: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { activity: createdActivity, plainCheckInCode };
}

export async function confirmActivityProposal(
  myUid: string,
  activityId: string,
  decision: 'accepted' | 'declined' = 'accepted'
): Promise<Activity> {
  const db = await requireReadyFirestore();
  const docRef = doc(db, 'activities', activityId);

  let pendingNewCreatorCode: string | null = null;
  let updatedActivity: Activity | null = null;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        throw new Error('activity/not-found');
      }
      const current = normalizeActivityDoc(snap.id, snap.data() as Record<string, unknown>);
      const next = computeNextConfirmationState(current, myUid, decision);

      let nextCheckIn = current.checkIn;
      pendingNewCreatorCode = null;

      // Se o criador está a confirmar após uma edição de outro participante (`status == 'modified'`),
      // regenera um código CSPRNG local fresco e grava o novo `codeHash` atomicamente.
      if (
        next.status === 'confirmed' &&
        current.creatorId === myUid &&
        current.status === 'modified'
      ) {
        const existingLocalCode = getLocalActivityCheckInCode(myUid, activityId);
        let hasValidLocalCode = false;
        if (existingLocalCode) {
          const existingHash = await computeActivityCheckInHash(activityId, existingLocalCode);
          hasValidLocalCode = timingSafeEqualHex(existingHash, current.checkIn.codeHash);
        }
        if (!hasValidLocalCode) {
          const freshCode = generateActivityCheckInCode();
          const freshHash = await computeActivityCheckInHash(activityId, freshCode);
          pendingNewCreatorCode = freshCode;
          nextCheckIn = {
            codeHash: freshHash,
            verifiedBy: [],
          };
        }
      }

      tx.update(docRef, {
        confirmations: next.confirmations,
        status: next.status,
        checkIn: nextCheckIn,
        updatedAt: serverTimestamp(),
      });

      updatedActivity = {
        ...current,
        confirmations: next.confirmations,
        status: next.status,
        checkIn: nextCheckIn,
        updatedAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('activity/')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `activities/${activityId}`);
  }

  if (pendingNewCreatorCode) {
    saveLocalActivityCheckInCode(myUid, activityId, pendingNewCreatorCode);
  }

  return updatedActivity!;
}

export async function proposeActivityAlternative(
  myUid: string,
  activityId: string,
  patch: {
    type: ActivityType;
    description: string;
    city: string;
    publicSpot: string;
    scheduledAtMs: number;
    expiryPreset: ActivityExpiryPreset;
    customExpiresAtMs?: number;
  }
): Promise<{ activity: Activity; plainCheckInCode: string | null }> {
  const db = await requireReadyFirestore();
  const docRef = doc(db, 'activities', activityId);
  const nowMs = Date.now();

  const description = sanitizeShortText(patch.description, ACTIVITY_DESCRIPTION_MAX_LENGTH);
  const city = sanitizeShortText(patch.city, ACTIVITY_CITY_MAX_LENGTH);
  const publicSpot = sanitizeShortText(patch.publicSpot, ACTIVITY_SPOT_MAX_LENGTH);

  if (!description || !city || !publicSpot) {
    throw new Error('activity/missing-fields');
  }
  if (!Number.isFinite(patch.scheduledAtMs) || patch.scheduledAtMs <= nowMs + 60_000) {
    throw new Error('activity/invalid-scheduled-time');
  }

  const expiresDate = resolveExpiresAt(patch.expiryPreset, {
    nowMs,
    customExpiresAtMs: patch.customExpiresAtMs,
  });
  const expiresAtMs = expiresDate.getTime();
  if (expiresAtMs <= nowMs) {
    throw new Error('activity/invalid-expiry');
  }

  let creatorPlainCode: string | null = null;
  let updatedActivity: Activity | null = null;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        throw new Error('activity/not-found');
      }
      const current = normalizeActivityDoc(snap.id, snap.data() as Record<string, unknown>);
      if (!current.participantIds.includes(myUid)) {
        throw new Error('activity/not-participant');
      }
      if (current.status === 'cancelled' || current.status === 'completed') {
        throw new Error('activity/immutable-terminal-status');
      }

      const nextConfirmations: Record<string, ActivityConfirmationState> = {};
      for (const uid of current.participantIds) {
        nextConfirmations[uid] = uid === myUid ? 'accepted' : 'pending';
      }

      let nextCodeHash: string;
      if (current.creatorId === myUid) {
        creatorPlainCode = generateActivityCheckInCode();
        nextCodeHash = await computeActivityCheckInHash(activityId, creatorPlainCode);
      } else {
        creatorPlainCode = null;
        nextCodeHash = await generateRandomInvalidationHash(activityId);
      }

      const nextCheckIn: ActivityCheckIn = {
        codeHash: nextCodeHash,
        verifiedBy: [],
      };

      tx.update(docRef, {
        type: patch.type,
        description,
        location: { city, publicSpot },
        scheduledAt: Timestamp.fromMillis(Math.round(patch.scheduledAtMs)),
        expiresAt: Timestamp.fromMillis(Math.round(expiresAtMs)),
        status: 'modified',
        confirmations: nextConfirmations,
        checkIn: nextCheckIn,
        lastEditedByUid: myUid,
        updatedAt: serverTimestamp(),
      });

      updatedActivity = {
        ...current,
        type: patch.type,
        description,
        location: { city, publicSpot },
        scheduledAt: new Date(patch.scheduledAtMs).toISOString(),
        expiresAt: expiresDate.toISOString(),
        status: 'modified',
        confirmations: nextConfirmations,
        checkIn: nextCheckIn,
        lastEditedByUid: myUid,
        updatedAt: new Date(nowMs).toISOString(),
      };
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('activity/')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `activities/${activityId}`);
  }

  if (creatorPlainCode) {
    saveLocalActivityCheckInCode(myUid, activityId, creatorPlainCode);
  } else {
    clearLocalActivityCheckInCode(myUid, activityId);
  }

  return { activity: updatedActivity!, plainCheckInCode: creatorPlainCode };
}

export async function cancelActivityProposal(myUid: string, activityId: string): Promise<Activity> {
  const db = await requireReadyFirestore();
  const docRef = doc(db, 'activities', activityId);

  let cancelledActivity: Activity | null = null;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        throw new Error('activity/not-found');
      }
      const current = normalizeActivityDoc(snap.id, snap.data() as Record<string, unknown>);
      if (!current.participantIds.includes(myUid)) {
        throw new Error('activity/not-participant');
      }
      if (current.status === 'cancelled' || current.status === 'completed') {
        throw new Error('activity/immutable-terminal-status');
      }

      const invalidatedHash = await generateRandomInvalidationHash(activityId);
      const nextCheckIn: ActivityCheckIn = {
        codeHash: invalidatedHash,
        verifiedBy: [],
      };

      tx.update(docRef, {
        status: 'cancelled',
        checkIn: nextCheckIn,
        lastEditedByUid: myUid,
        updatedAt: serverTimestamp(),
      });

      cancelledActivity = {
        ...current,
        status: 'cancelled',
        checkIn: nextCheckIn,
        lastEditedByUid: myUid,
        updatedAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('activity/')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `activities/${activityId}`);
  }

  clearLocalActivityCheckInCode(myUid, activityId);
  return cancelledActivity!;
}

export async function completeActivityProposal(myUid: string, activityId: string): Promise<Activity> {
  const db = await requireReadyFirestore();
  const docRef = doc(db, 'activities', activityId);

  let completedActivity: Activity | null = null;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        throw new Error('activity/not-found');
      }
      const current = normalizeActivityDoc(snap.id, snap.data() as Record<string, unknown>);
      if (!current.participantIds.includes(myUid)) {
        throw new Error('activity/not-participant');
      }
      if (current.status !== 'confirmed') {
        throw new Error('activity/not-confirmed');
      }
      if (Date.now() < toActivityMillis(current.scheduledAt)) {
        throw new Error('activity/not-started-yet');
      }

      tx.update(docRef, {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });

      completedActivity = {
        ...current,
        status: 'completed',
        updatedAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('activity/')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `activities/${activityId}`);
  }

  return completedActivity!;
}

export async function verifyActivityCheckIn(
  myUid: string,
  activityId: string,
  rawCode: string
): Promise<Activity> {
  const rate = checkActivityCheckInRateLimit(myUid, activityId);
  if (!rate.allowed) {
    throw new Error(`activity/checkin-cooldown:${rate.retryAfterSec}`);
  }

  const normalized = normalizeActivityCheckInCode(rawCode);
  if (normalized.length < 6 || normalized.length > 32) {
    const failInfo = recordFailedActivityCheckInAttempt(myUid, activityId);
    if (failInfo.retryAfterSec > 0) {
      throw new Error(`activity/checkin-cooldown:${failInfo.retryAfterSec}`);
    }
    throw new Error('activity/checkin-invalid-code');
  }

  const endpoint = getActivityCheckInEndpoint();
  if (!endpoint) {
    throw new Error('activity/backend-unavailable');
  }

  await requireReadyFirestore();
  const user = getCurrentAuthUser();
  if (!user || user.isAnonymous || user.uid !== myUid) {
    throw new Error('activity/auth-required');
  }

  let idToken = '';
  try {
    idToken = await user.getIdToken();
  } catch {
    throw new Error('activity/auth-required');
  }
  if (!idToken) {
    throw new Error('activity/auth-required');
  }

  // SEC-001-F07: prova criptográfica exclusivamente no backend (sem fallback de escrita direta no cliente).
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        activityId,
        code: normalized,
      }),
    });
  } catch {
    throw new Error('activity/backend-unavailable');
  }

  let payload: Record<string, unknown> = {};
  try {
    const parsed = await response.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }

  if (!response.ok || payload.ok !== true) {
    const code = typeof payload.code === 'string' ? payload.code : '';
    const retryAfterSec =
      typeof payload.retryAfterSec === 'number' && Number.isFinite(payload.retryAfterSec)
        ? Math.max(1, Math.floor(payload.retryAfterSec))
        : 60;

    if (response.status === 429 || code === 'CHECKIN_COOLDOWN') {
      syncLocalCooldownFromServer(myUid, activityId, retryAfterSec);
      throw new Error(`activity/checkin-cooldown:${retryAfterSec}`);
    }
    if (response.status === 401 || code === 'AUTH_REQUIRED') {
      throw new Error('activity/auth-required');
    }
    if (response.status === 404 || code === 'NOT_FOUND') {
      throw new Error('activity/not-found');
    }
    if (code === 'NOT_PARTICIPANT') {
      throw new Error('activity/not-participant');
    }
    if (code === 'NOT_CONFIRMED') {
      throw new Error('activity/not-confirmed');
    }
    if (code === 'WINDOW_CLOSED') {
      throw new Error('activity/checkin-window-closed');
    }
    if (code === 'CHECKIN_INVALID_CODE') {
      const failInfo = recordFailedActivityCheckInAttempt(myUid, activityId);
      if (failInfo.retryAfterSec > 0) {
        throw new Error(`activity/checkin-cooldown:${failInfo.retryAfterSec}`);
      }
      throw new Error('activity/checkin-invalid-code');
    }
    throw new Error('activity/backend-unavailable');
  }

  resetActivityCheckInRateLimit(myUid, activityId);

  const serverVerifiedBy = Array.isArray(payload.verifiedBy)
    ? payload.verifiedBy.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    : [myUid];

  const db = await requireReadyFirestore();
  const docRef = doc(db, 'activities', activityId);
  try {
    const snap = await getDocFromServer(docRef);
    if (snap.exists()) {
      return normalizeActivityDoc(snap.id, snap.data() as Record<string, unknown>);
    }
  } catch {
    try {
      const cached = await getDoc(docRef);
      if (cached.exists()) {
        const normalizedDoc = normalizeActivityDoc(cached.id, cached.data() as Record<string, unknown>);
        const mergedVerifiedBy = Array.from(new Set([...normalizedDoc.checkIn.verifiedBy, ...serverVerifiedBy]));
        return {
          ...normalizedDoc,
          checkIn: {
            codeHash: normalizedDoc.checkIn.codeHash,
            verifiedBy: mergedVerifiedBy,
          },
          updatedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Fallback para o cache local abaixo caso o cliente fique momentaneamente offline após ACK do servidor.
    }
  }

  const cachedList = loadCachedActivities(myUid);
  const existing = cachedList.find((item) => item.activityId === activityId);
  if (existing) {
    return {
      ...existing,
      checkIn: {
        codeHash: existing.checkIn.codeHash,
        verifiedBy: Array.from(new Set([...existing.checkIn.verifiedBy, ...serverVerifiedBy])),
      },
      updatedAt: new Date().toISOString(),
    };
  }

  throw new Error('activity/not-found');
}

export async function inviteActivityParticipant(
  myUid: string,
  activityId: string,
  newParticipantUid: string
): Promise<Activity> {
  const db = await requireReadyFirestore();
  const docRef = doc(db, 'activities', activityId);

  let updatedActivity: Activity | null = null;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        throw new Error('activity/not-found');
      }
      const current = normalizeActivityDoc(snap.id, snap.data() as Record<string, unknown>);
      if (current.creatorId !== myUid) {
        throw new Error('activity/only-creator-can-invite');
      }
      if (current.status !== 'open' && current.status !== 'modified') {
        throw new Error('activity/invalid-status-for-invite');
      }
      if (current.participantIds.includes(newParticipantUid)) {
        updatedActivity = current;
        return;
      }
      if (current.participantIds.length >= ACTIVITY_MAX_PARTICIPANTS) {
        throw new Error('activity/max-participants-reached');
      }

      const nextParticipantIds = [...current.participantIds, newParticipantUid];
      const nextConfirmations: Record<string, ActivityConfirmationState> = {
        ...current.confirmations,
        [newParticipantUid]: 'pending',
      };

      tx.update(docRef, {
        participantIds: nextParticipantIds,
        confirmations: nextConfirmations,
        updatedAt: serverTimestamp(),
      });

      updatedActivity = {
        ...current,
        participantIds: nextParticipantIds,
        confirmations: nextConfirmations,
        updatedAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('activity/')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `activities/${activityId}`);
  }

  return updatedActivity!;
}

export async function leaveActivityProposal(myUid: string, activityId: string): Promise<Activity> {
  const db = await requireReadyFirestore();
  const docRef = doc(db, 'activities', activityId);

  let updatedActivity: Activity | null = null;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        throw new Error('activity/not-found');
      }
      const current = normalizeActivityDoc(snap.id, snap.data() as Record<string, unknown>);
      if (current.creatorId === myUid) {
        throw new Error('activity/creator-must-cancel');
      }
      if (!current.participantIds.includes(myUid)) {
        throw new Error('activity/not-participant');
      }
      if (current.status === 'cancelled' || current.status === 'completed') {
        throw new Error('activity/immutable-terminal-status');
      }

      const nextParticipantIds = current.participantIds.filter((uid) => uid !== myUid);
      const nextConfirmations: Record<string, ActivityConfirmationState> = { ...current.confirmations };
      delete nextConfirmations[myUid];

      const nextCheckIn: ActivityCheckIn = {
        codeHash: current.checkIn.codeHash,
        verifiedBy: current.checkIn.verifiedBy.filter((uid) => uid !== myUid),
      };

      tx.update(docRef, {
        participantIds: nextParticipantIds,
        confirmations: nextConfirmations,
        checkIn: nextCheckIn,
        updatedAt: serverTimestamp(),
      });

      updatedActivity = {
        ...current,
        participantIds: nextParticipantIds,
        confirmations: nextConfirmations,
        checkIn: nextCheckIn,
        updatedAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('activity/')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `activities/${activityId}`);
  }

  return updatedActivity!;
}

export async function submitActivityPrivateFeedback(
  myUid: string,
  activityId: string,
  input: { attended: boolean; aligned: boolean }
): Promise<ActivityPrivateFeedback> {
  const db = await requireReadyFirestore();
  const feedbackRef = doc(db, 'activities', activityId, 'privateFeedback', myUid);

  try {
    await setDoc(feedbackRef, {
      attended: Boolean(input.attended),
      aligned: Boolean(input.aligned),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `activities/${activityId}/privateFeedback/${myUid}`);
  }

  const saved: ActivityPrivateFeedback = {
    attended: Boolean(input.attended),
    aligned: Boolean(input.aligned),
    createdAt: new Date().toISOString(),
  };
  saveLocalSubmittedActivityFeedback(myUid, activityId, saved);
  return saved;
}

export async function getOwnActivityPrivateFeedback(
  myUid: string,
  activityId: string
): Promise<ActivityPrivateFeedback | null> {
  const local = getLocalSubmittedActivityFeedback(myUid, activityId);
  if (local) return local;

  const db = await requireReadyFirestore();
  const feedbackRef = doc(db, 'activities', activityId, 'privateFeedback', myUid);
  try {
    const snap = await getDoc(feedbackRef);
    if (!snap.exists()) return null;
    const raw = snap.data() as Record<string, unknown>;
    const fb: ActivityPrivateFeedback = {
      attended: Boolean(raw.attended),
      aligned: Boolean(raw.aligned),
      createdAt: timestampToIso(raw.createdAt, new Date().toISOString()),
    };
    saveLocalSubmittedActivityFeedback(myUid, activityId, fb);
    return fb;
  } catch {
    return null;
  }
}

/**
 * Listener único por utilizador (`1 listener / uid`) para alimentar Matches, Discovery Drawer e Cartão de Missão.
 */
export function subscribeToUserActivities(
  myUid: string,
  onUpdate: (activities: Activity[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const cached = loadCachedActivities(myUid);
  if (cached.length > 0) {
    onUpdate(filterVisibleActivitiesForUser(cached, myUid, Date.now()));
  }

  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous()) {
    return () => {};
  }

  // Margem de 5 min para tolerância de relógio entre cliente e servidor sem perder eventos activos.
  const floorTs = Timestamp.fromMillis(Date.now() - 5 * 60_000);
  const q = query(
    collection(db, 'activities'),
    where('participantIds', 'array-contains', myUid),
    where('expiresAt', '>', floorTs),
    orderBy('expiresAt', 'asc'),
    limit(40)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const normalized = snapshot.docs.map((d) =>
        normalizeActivityDoc(d.id, d.data() as Record<string, unknown>)
      );
      saveCachedActivities(myUid, normalized);
      onUpdate(filterVisibleActivitiesForUser(normalized, myUid, Date.now()));
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        console.warn('[Talk2TM Activities] Listener warning:', err);
      }
    }
  );
}

export const VERIFIED_PRESENCE_MIN_ACTIVITIES = 3;

function getDistinctValidVerifiedUids(act: Activity): Set<string> {
  const result = new Set<string>();
  if (!act || !Array.isArray(act.participantIds) || !Array.isArray(act.checkIn?.verifiedBy)) {
    return result;
  }
  const participants = new Set(
    act.participantIds.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
  );
  for (const uid of act.checkIn.verifiedBy) {
    if (typeof uid === 'string' && participants.has(uid)) {
      result.add(uid);
    }
  }
  return result;
}

function getNormalizedCodeHash(act: Activity): string {
  return typeof act?.checkIn?.codeHash === 'string' ? act.checkIn.codeHash.trim().toLowerCase() : '';
}

/**
 * Valida se uma atividade individual foi CONCLUÍDA, possui código SHA-256 presente
 * e foi bilateralmente verificada (>= 2 participantes reais distintos).
 * Zero leitura extra e zero exposição de `privateFeedback/{uid}`.
 */
export function isActivityMutualCheckedIn(act: Activity): boolean {
  if (!act || act.status !== 'completed') return false;
  if (!getNormalizedCodeHash(act)) return false;
  return getDistinctValidVerifiedUids(act).size >= 2;
}

export function hasVerifiedPresenceBadge(verifiedCount: number): boolean {
  return Number.isFinite(verifiedCount) && verifiedCount >= VERIFIED_PRESENCE_MIN_ACTIVITIES;
}

export function countMutualCheckInsForPeer(
  activities: Activity[],
  myUid: string,
  peerUid: string
): number {
  if (!myUid || !peerUid || myUid === peerUid || !Array.isArray(activities)) return 0;
  const seenActivityIds = new Set<string>();
  const seenCodeHashes = new Set<string>();
  let count = 0;

  for (const act of activities) {
    if (!isActivityMutualCheckedIn(act)) continue;
    const actId = typeof act.activityId === 'string' ? act.activityId.trim() : '';
    const codeHash = getNormalizedCodeHash(act);
    if (!actId || !codeHash) continue;
    if (seenActivityIds.has(actId) || seenCodeHashes.has(codeHash)) continue;

    const verified = getDistinctValidVerifiedUids(act);
    if (verified.has(myUid) && verified.has(peerUid) && verified.size >= 2) {
      seenActivityIds.add(actId);
      seenCodeHashes.add(codeHash);
      count += 1;
    }
  }
  return count;
}

export function hasMutualCheckInWithPeer(
  activities: Activity[],
  myUid: string,
  peerUid: string
): boolean {
  return hasVerifiedPresenceBadge(countMutualCheckInsForPeer(activities, myUid, peerUid));
}

export function countOwnMutualCheckIns(activities: Activity[], myUid: string): number {
  if (!myUid || !Array.isArray(activities)) return 0;
  const seenActivityIds = new Set<string>();
  const seenCodeHashes = new Set<string>();
  let count = 0;

  for (const act of activities) {
    if (!isActivityMutualCheckedIn(act)) continue;
    const actId = typeof act.activityId === 'string' ? act.activityId.trim() : '';
    const codeHash = getNormalizedCodeHash(act);
    if (!actId || !codeHash) continue;
    if (seenActivityIds.has(actId) || seenCodeHashes.has(codeHash)) continue;

    const verified = getDistinctValidVerifiedUids(act);
    if (verified.has(myUid) && verified.size >= 2) {
      seenActivityIds.add(actId);
      seenCodeHashes.add(codeHash);
      count += 1;
    }
  }
  return count;
}

