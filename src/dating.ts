/**
 * Talk2TM Dating (Fase 1) — Módulo `datingProfiles`
 *
 * Responsabilidades:
 * 1. Validação estrita de perfil adulto (+18 obrigatório, bio <= 160 chars, termos aceitos).
 * 2. Descoberta finita (máx. 5 sugestões diárias, zero feed infinito, zero GPS contínuo).
 * 3. Filtros por idade, género, preferência recíproca, país e cidade.
 * 4. Exclusão de perfis ocultos, pausados/suspensos, bloqueados e já avaliados.
 * 5. Cache local leve (localStorage + fallback em memória) para latência zero e economia de leituras.
 */

import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  QueryConstraint,
  Unsubscribe,
} from 'firebase/firestore';
import {
  Conversation,
  DatingDiscoveryFilters,
  DatingDiscoveryResult,
  DatingEvaluationDecision,
  DatingEvaluationRecord,
  DatingGender,
  DatingIntent,
  DatingInterestTag,
  DatingLike,
  DatingLikeResult,
  DatingMatch,
  DatingMoodTag,
  DatingProfile,
  DatingProfileInput,
  DatingProfilePrompt,
  DatingPromptQuestionId,
  DatingSeeking,
} from './types';
import {
  getFirebaseAuth,
  getFirebaseDB,
  handleFirestoreError,
  initFirebase,
  isAuthValidAndNonAnonymous,
  OperationType,
} from './firebase/firestore';
import { buildUidConversationId } from './conversation';
import { sanitizeName } from './utils/sanitize';
import { normalizeSearchText, PHONE_COUNTRIES } from './utils/phone';
import {
  clearLocalCoarseGeohash,
  discoverRankedUidsViaSupabase,
  RankedGeoCandidateItem,
  syncDatingDiscoveryIndex,
} from './geo';
import { t } from './i18n';
import {
  addBlockedUidLocally,
  buildNextDailyRateLimitState,
  fetchSyncedRateLimitState,
  isLocallyBlockedPair,
  loadLocalBlockedUids,
  saveLocalRateLimitState,
} from './safety';
import {
  DatingPhotoError,
  deleteDatingPhotoFromStorage,
  UploadDatingPhotoOptions,
  uploadDatingPhotoWebP,
  UploadedDatingPhoto,
} from './media/photo';

export const DATING_DAILY_DISCOVERY_LIMIT = 5;
export const DATING_MIN_AGE = 18;
export const DATING_MAX_AGE = 99;
export const DATING_BIO_MAX_LENGTH = 160;
export const DATING_CITY_MAX_LENGTH = 60;
export const DATING_MAX_INTERESTS = 5;
export const DATING_MAX_PROMPTS = 3;
export const DATING_PROMPT_ANSWER_MAX_LENGTH = 120;

export const DATING_INTEREST_TAG_KEYS: readonly DatingInterestTag[] = [
  'coffee',
  'music',
  'travel',
  'books',
  'cinema',
  'cooking',
  'fitness',
  'nature',
  'art',
  'tech',
  'podcasts',
  'photography',
  'sports',
  'languages',
  'games',
  'volunteering',
] as const;

export const DATING_PROMPT_QUESTION_IDS: readonly DatingPromptQuestionId[] = [
  'perfect_weekend',
  'talk_about',
  'simple_joy',
  'first_date',
  'favorite_spot',
  'unpopular_opinion',
  'learning_now',
  'green_flag',
] as const;

export const DATING_MOOD_TTL_MS = 24 * 60 * 60 * 1000;

export const DATING_MOOD_TAG_KEYS: readonly DatingMoodTag[] = [
  'coffee_today',
  'chat_only',
  'walk',
  'open_to_meet',
] as const;

const DATING_TERMS_VERSION = '2026-11';
const DATING_FETCH_PAGE_SIZE = 25;
const DATING_MAX_PAGES_PER_DISCOVERY = 3;

const DATING_PROFILE_CACHE_PREFIX = 'talk2tm_dating_profile_v1_';
const DATING_FILTERS_CACHE_PREFIX = 'talk2tm_dating_filters_v1_';
const DATING_EVALUATIONS_CACHE_PREFIX = 'talk2tm_dating_evals_v1_';
const DATING_BLOCKS_CACHE_PREFIX = 'talk2tm_dating_blocks_v1_';
const DATING_MATCHES_CACHE_PREFIX = 'talk2tm_dating_matches_v1_';
const DATING_PASSED_PROFILES_CACHE_PREFIX = 'talk2tm_dating_passed_v1_';
const DATING_ARCHIVED_MATCHES_CACHE_PREFIX = 'talk2tm_dating_archived_matches_v1_';
const DATING_PARTNER_PHOTOS_CACHE_KEY = 'talk2tm_partner_photos_v1';
const MAX_CACHED_PARTNER_PHOTOS = 60;
const MAX_CACHED_PASSED_PROFILES = 25;

const VALID_COUNTRY_CODES = new Set(PHONE_COUNTRIES.map((c) => c.iso));
const VALID_GENDERS = new Set<DatingGender>(['woman', 'man', 'non_binary']);
const VALID_SEEKING = new Set<DatingSeeking>(['women', 'men', 'all']);
const VALID_INTENTS = new Set<DatingIntent>(['serious', 'meet_people', 'chat']);
const VALID_INTEREST_TAGS = new Set<DatingInterestTag>(DATING_INTEREST_TAG_KEYS);
const VALID_PROMPT_QUESTION_IDS = new Set<DatingPromptQuestionId>(DATING_PROMPT_QUESTION_IDS);
const VALID_MOOD_TAGS = new Set<DatingMoodTag>(DATING_MOOD_TAG_KEYS);

const memoryStorageFallback = new Map<string, string>();
const partnerPhotoMemoryCache = new Map<string, string>();

function readStorageItem(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch {
    // fallback em memória abaixo
  }
  return memoryStorageFallback.get(key) ?? null;
}

function writeStorageItem(key: string, value: string): void {
  memoryStorageFallback.set(key, value);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // ignora erro de quota/privacidade no navegador
  }
}

export function clearDatingMemoryFallbackForTests(): void {
  memoryStorageFallback.clear();
  partnerPhotoMemoryCache.clear();
}

export function clearDatingSessionMemory(): void {
  memoryStorageFallback.clear();
  partnerPhotoMemoryCache.clear();
}

export function clearLocalDatingCachesForUser(
  uid: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  const cleanUid = (uid || '').trim();
  clearDatingSessionMemory();
  if (cleanUid) {
    clearLocalCoarseGeohash(cleanUid);
  }
  const storeRef = storage || (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!storeRef) return;

  const keys = [DATING_PARTNER_PHOTOS_CACHE_KEY];
  if (cleanUid) {
    keys.push(
      `${DATING_PROFILE_CACHE_PREFIX}${cleanUid}`,
      `${DATING_FILTERS_CACHE_PREFIX}${cleanUid}`,
      `${DATING_EVALUATIONS_CACHE_PREFIX}${cleanUid}`,
      `${DATING_BLOCKS_CACHE_PREFIX}${cleanUid}`,
      `${DATING_MATCHES_CACHE_PREFIX}${cleanUid}`,
      `${DATING_PASSED_PROFILES_CACHE_PREFIX}${cleanUid}`,
      `${DATING_ARCHIVED_MATCHES_CACHE_PREFIX}${cleanUid}`
    );
  }
  for (const key of keys) {
    try {
      storeRef.removeItem(key);
    } catch {
      // ignora erro de quota/privacidade no navegador
    }
  }
}

function hydratePartnerPhotoCacheFromStorage(): void {
  if (partnerPhotoMemoryCache.size > 0) return;
  const raw = readStorageItem(DATING_PARTNER_PHOTOS_CACHE_KEY);
  if (!raw) return;
  try {
    const entries = JSON.parse(raw) as unknown;
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (
          Array.isArray(entry) &&
          typeof entry[0] === 'string' &&
          typeof entry[1] === 'string' &&
          entry[1].startsWith('https://')
        ) {
          partnerPhotoMemoryCache.set(entry[0], entry[1]);
        }
      }
    }
  } catch {
    // ignora cache corrompido
  }
}

export function cacheCandidatePhotoUrl(uid?: string | null, photoUrl?: string | null): void {
  const cleanUid = (uid || '').trim();
  const cleanUrl = (photoUrl || '').trim();
  if (!cleanUid || !cleanUrl.startsWith('https://')) return;

  hydratePartnerPhotoCacheFromStorage();
  if (partnerPhotoMemoryCache.has(cleanUid)) {
    partnerPhotoMemoryCache.delete(cleanUid);
  }
  partnerPhotoMemoryCache.set(cleanUid, cleanUrl);
  while (partnerPhotoMemoryCache.size > MAX_CACHED_PARTNER_PHOTOS) {
    const oldestKey = partnerPhotoMemoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    partnerPhotoMemoryCache.delete(oldestKey);
  }
  writeStorageItem(
    DATING_PARTNER_PHOTOS_CACHE_KEY,
    JSON.stringify(Array.from(partnerPhotoMemoryCache.entries()))
  );
}

export function getCachedCandidatePhotoUrl(uid?: string | null): string | undefined {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return undefined;
  hydratePartnerPhotoCacheFromStorage();
  const url = partnerPhotoMemoryCache.get(cleanUid);
  return url && url.startsWith('https://') ? url : undefined;
}

export function invalidateCandidatePhotoUrl(uid?: string | null): void {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return;
  hydratePartnerPhotoCacheFromStorage();
  if (partnerPhotoMemoryCache.delete(cleanUid)) {
    writeStorageItem(
      DATING_PARTNER_PHOTOS_CACHE_KEY,
      JSON.stringify(Array.from(partnerPhotoMemoryCache.entries()))
    );
  }
}

export function normalizeCandidatePhotoUrl(url?: string | null): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.host) return null;
    if (!parsed.pathname || parsed.pathname === '/') return null;
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname}`;
  } catch {
    return null;
  }
}

export function getOwnCachedPhotoUrl(uid?: string | null): string | undefined {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return undefined;
  const profile = loadSavedDatingProfile(cleanUid);
  if (!profile || profile.photoStatus === 'rejected' || profile.photoStatus === 'none') {
    return undefined;
  }
  if (typeof profile.photoUrl === 'string' && profile.photoUrl.startsWith('https://')) {
    return profile.photoUrl;
  }
  if (
    typeof profile.photoBlurDataUrl === 'string' &&
    /^data:image\/(webp|png|jpeg);base64,/i.test(profile.photoBlurDataUrl)
  ) {
    return profile.photoBlurDataUrl;
  }
  return undefined;
}

export function getOwnApprovedPhotoUrl(uid?: string | null): string | undefined {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return undefined;
  const profile = loadSavedDatingProfile(cleanUid);
  if (!profile || profile.photoStatus !== 'approved') {
    return undefined;
  }
  if (typeof profile.photoUrl === 'string' && normalizeCandidatePhotoUrl(profile.photoUrl)) {
    return profile.photoUrl.trim();
  }
  return undefined;
}

const NON_HUMAN_ACCOUNT_TYPES = new Set([
  'service',
  'system',
  'admin',
  'bot',
  'test',
  'commercial',
  'business',
  'brand',
  'official',
  'event',
]);

const NON_HUMAN_ROLES = new Set(['admin', 'superadmin', 'system', 'bot', 'service']);

export function isConfirmedNonHumanAccount(
  candidate?: (Partial<DatingProfile> & Record<string, unknown>) | null
): boolean {
  if (!candidate || typeof candidate !== 'object') return true;
  const uid = typeof candidate.uid === 'string' ? candidate.uid.trim() : '';
  if (!uid || uid === 'uid_admin_legacy') {
    return true;
  }
  const talk2tmId = typeof candidate.talk2tmId === 'string' ? candidate.talk2tmId.trim() : '';
  const displayName = typeof candidate.displayName === 'string' ? candidate.displayName.trim() : '';
  if (!talk2tmId || !displayName) {
    return true;
  }
  if (candidate.suspended === true) return true;
  if (candidate.active === false) return true;
  if (candidate.accountStatus === 'deleting') return true;
  if (candidate.requiresGoogleLink === true || candidate.isLegacyAccount === true) return true;
  if (
    candidate.isServiceAccount === true ||
    candidate.isTestAccount === true ||
    candidate.isCommercialAccount === true ||
    candidate.isBot === true
  ) {
    return true;
  }
  const accountType =
    typeof candidate.accountType === 'string' ? candidate.accountType.trim().toLowerCase() : '';
  if (accountType && NON_HUMAN_ACCOUNT_TYPES.has(accountType)) {
    return true;
  }
  const role = typeof candidate.role === 'string' ? candidate.role.trim().toLowerCase() : '';
  if (role && NON_HUMAN_ROLES.has(role)) {
    return true;
  }
  return false;
}

const DEFAULT_DATING_PLACEHOLDER_BIOS = new Set([
  'disponivel para conversar.',
  'open to connect.',
  'disponible para conversar.',
  'disponible pour echanger.',
]);

export function isPlaceholderDatingBio(bio?: string | null): boolean {
  const clean = sanitizeDatingBio(bio || '');
  if (!clean) return true;
  return DEFAULT_DATING_PLACEHOLDER_BIOS.has(normalizeSearchText(clean));
}

export function sanitizeVisibleDatingBio(bio?: string | null): string {
  const clean = sanitizeDatingBio(bio || '');
  if (!clean || isPlaceholderDatingBio(clean)) return '';
  return clean;
}

export function getLocalDayKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeCityName(rawCity: string): string {
  if (!rawCity) return '';
  return rawCity
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, DATING_CITY_MAX_LENGTH);
}

export function normalizeCityKey(rawCity: string): string {
  const clean = normalizeCityName(rawCity);
  if (!clean) return '';
  return normalizeSearchText(clean).slice(0, DATING_CITY_MAX_LENGTH);
}

function sanitizeDatingBio(rawBio: string): string {
  if (!rawBio) return '';
  return rawBio
    .replace(/[\u0000\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDatingCountryCode(rawCode?: string): string {
  const code = (rawCode || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '';
  if (VALID_COUNTRY_CODES.size > 0 && !VALID_COUNTRY_CODES.has(code)) return '';
  return code;
}

function isValidGender(val: unknown): val is DatingGender {
  return typeof val === 'string' && VALID_GENDERS.has(val as DatingGender);
}

function isValidSeeking(val: unknown): val is DatingSeeking {
  return typeof val === 'string' && VALID_SEEKING.has(val as DatingSeeking);
}

function isValidIntent(val: unknown): val is DatingIntent {
  return typeof val === 'string' && VALID_INTENTS.has(val as DatingIntent);
}

export function normalizeDatingInterests(raw: unknown): DatingInterestTag[] {
  if (!Array.isArray(raw)) return [];
  const out: DatingInterestTag[] = [];
  const seen = new Set<DatingInterestTag>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const key = item.trim().toLowerCase() as DatingInterestTag;
    if (!VALID_INTEREST_TAGS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= DATING_MAX_INTERESTS) break;
  }
  return out;
}

export function normalizeDatingPrompts(raw: unknown): DatingProfilePrompt[] {
  if (!Array.isArray(raw)) return [];
  const out: DatingProfilePrompt[] = [];
  const seen = new Set<DatingPromptQuestionId>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const qId = typeof rec.questionId === 'string' ? (rec.questionId.trim() as DatingPromptQuestionId) : null;
    if (!qId || !VALID_PROMPT_QUESTION_IDS.has(qId) || seen.has(qId)) continue;
    const answer = typeof rec.answer === 'string' ? sanitizeDatingBio(rec.answer) : '';
    if (!answer) continue;
    seen.add(qId);
    out.push({
      questionId: qId,
      answer: answer.slice(0, DATING_PROMPT_ANSWER_MAX_LENGTH),
    });
    if (out.length >= DATING_MAX_PROMPTS) break;
  }
  return out;
}

export function normalizeDatingMoodTag(raw: unknown): DatingMoodTag | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase() as DatingMoodTag;
  return VALID_MOOD_TAGS.has(key) ? key : null;
}

export interface ActiveDatingMood {
  tag: DatingMoodTag;
  expiresAt: string;
  remainingMs: number;
}

/**
 * Avalia no cliente se o mood efémero (24h) do perfil ainda está válido e não expirou.
 */
export function getActiveDatingMood(
  profile: Pick<DatingProfile, 'moodTag' | 'moodExpiresAt'> | null | undefined,
  nowMs: number = Date.now()
): ActiveDatingMood | null {
  if (!profile) return null;
  const tag = normalizeDatingMoodTag(profile.moodTag);
  if (!tag) return null;
  const expiresAt = typeof profile.moodExpiresAt === 'string' ? profile.moodExpiresAt.trim() : '';
  if (!expiresAt || expiresAt.length > 64) return null;
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) return null;
  return {
    tag,
    expiresAt,
    remainingMs: expiresMs - nowMs,
  };
}

export interface ValidatedDatingProfilePayload {
  displayName: string;
  age: number;
  gender: DatingGender;
  seeking: DatingSeeking;
  countryCode: string;
  city: string;
  cityKey: string;
  bio: string;
  intent: DatingIntent;
  interests?: DatingInterestTag[];
  prompts?: DatingProfilePrompt[];
  moodTag?: DatingMoodTag | null;
  moodExpiresAt?: string | null;
  adultConfirmed: true;
  discoverable: boolean;
  paused: boolean;
}

export function validateDatingProfileInput(input: DatingProfileInput): {
  valid: boolean;
  error?: string;
  normalized?: ValidatedDatingProfilePayload;
} {
  const displayName = sanitizeName(input.displayName || '');
  if (!displayName) {
    return { valid: false, error: t('dating.errNameRequired') };
  }

  const parsedAge = Number(input.age);
  if (!Number.isInteger(parsedAge) || parsedAge < DATING_MIN_AGE || parsedAge > DATING_MAX_AGE) {
    return { valid: false, error: t('dating.errAdultAgeRequired') };
  }

  if (input.adultConfirmed !== true) {
    return { valid: false, error: t('dating.errAdultConfirmRequired') };
  }

  if (input.termsAccepted !== true) {
    return { valid: false, error: t('dating.errTermsRequired') };
  }

  if (!isValidGender(input.gender)) {
    return { valid: false, error: t('dating.errGenderRequired') };
  }

  if (!isValidSeeking(input.seeking)) {
    return { valid: false, error: t('dating.errSeekingRequired') };
  }

  const countryCode = normalizeDatingCountryCode(input.countryCode);
  if (!countryCode) {
    return { valid: false, error: t('dating.errCountryRequired') };
  }

  const city = normalizeCityName(input.city || '');
  const cityKey = normalizeCityKey(city);
  if (!city || !cityKey) {
    return { valid: false, error: t('dating.errCityRequired') };
  }

  const bio = sanitizeDatingBio(input.bio || '');
  if (!bio) {
    return { valid: false, error: t('dating.errBioRequired') };
  }
  if (bio.length > DATING_BIO_MAX_LENGTH) {
    return {
      valid: false,
      error: t('dating.errBioTooLong', { max: DATING_BIO_MAX_LENGTH }),
    };
  }

  if (!isValidIntent(input.intent)) {
    return { valid: false, error: t('dating.errIntentRequired') };
  }

  let normalizedInterests: DatingInterestTag[] | undefined;
  if (input.interests !== undefined) {
    if (!Array.isArray(input.interests)) {
      return { valid: false, error: t('dating.errInterestsInvalid', { max: DATING_MAX_INTERESTS }) };
    }
    const cleanInterests = normalizeDatingInterests(input.interests);
    if (input.interests.length > DATING_MAX_INTERESTS || cleanInterests.length !== input.interests.length) {
      return { valid: false, error: t('dating.errInterestsInvalid', { max: DATING_MAX_INTERESTS }) };
    }
    normalizedInterests = cleanInterests;
  }

  let normalizedPrompts: DatingProfilePrompt[] | undefined;
  if (input.prompts !== undefined) {
    if (!Array.isArray(input.prompts) || input.prompts.length > DATING_MAX_PROMPTS) {
      return { valid: false, error: t('dating.errPromptsInvalid', { max: DATING_MAX_PROMPTS }) };
    }
    const seenPromptIds = new Set<DatingPromptQuestionId>();
    const cleanPrompts: DatingProfilePrompt[] = [];
    for (const item of input.prompts) {
      if (!item || typeof item !== 'object') {
        return { valid: false, error: t('dating.errPromptsInvalid', { max: DATING_MAX_PROMPTS }) };
      }
      const qId = typeof item.questionId === 'string' ? (item.questionId.trim() as DatingPromptQuestionId) : null;
      if (!qId || !VALID_PROMPT_QUESTION_IDS.has(qId) || seenPromptIds.has(qId)) {
        return { valid: false, error: t('dating.errPromptsInvalid', { max: DATING_MAX_PROMPTS }) };
      }
      const cleanAnswer = sanitizeDatingBio(typeof item.answer === 'string' ? item.answer : '');
      if (!cleanAnswer) {
        return { valid: false, error: t('dating.errPromptsInvalid', { max: DATING_MAX_PROMPTS }) };
      }
      if (cleanAnswer.length > DATING_PROMPT_ANSWER_MAX_LENGTH) {
        return {
          valid: false,
          error: t('dating.errPromptAnswerTooLong', { max: DATING_PROMPT_ANSWER_MAX_LENGTH }),
        };
      }
      seenPromptIds.add(qId);
      cleanPrompts.push({ questionId: qId, answer: cleanAnswer });
    }
    normalizedPrompts = cleanPrompts;
  }

  let normalizedMoodTag: DatingMoodTag | null | undefined;
  let normalizedMoodExpiresAt: string | null | undefined;
  if (input.moodTag !== undefined) {
    if (input.moodTag === null) {
      normalizedMoodTag = null;
      normalizedMoodExpiresAt = null;
    } else {
      const cleanMood = normalizeDatingMoodTag(input.moodTag);
      if (!cleanMood) {
        return { valid: false, error: t('dating.errMoodInvalid') };
      }
      if (input.moodExpiresAt !== undefined && input.moodExpiresAt !== null) {
        const rawExpiry = typeof input.moodExpiresAt === 'string' ? input.moodExpiresAt.trim() : '';
        if (!rawExpiry || rawExpiry.length > 64 || !Number.isFinite(Date.parse(rawExpiry))) {
          return { valid: false, error: t('dating.errMoodInvalid') };
        }
        normalizedMoodExpiresAt = rawExpiry;
      } else {
        normalizedMoodExpiresAt = new Date(Date.now() + DATING_MOOD_TTL_MS).toISOString();
      }
      normalizedMoodTag = cleanMood;
    }
  }

  const normalized: ValidatedDatingProfilePayload = {
    displayName,
    age: parsedAge,
    gender: input.gender,
    seeking: input.seeking,
    countryCode,
    city,
    cityKey,
    bio,
    intent: input.intent,
    adultConfirmed: true,
    discoverable: input.discoverable !== false,
    paused: input.paused === true,
  };
  if (normalizedInterests !== undefined) {
    normalized.interests = normalizedInterests;
  }
  if (normalizedPrompts !== undefined) {
    normalized.prompts = normalizedPrompts;
  }
  if (normalizedMoodTag !== undefined) {
    normalized.moodTag = normalizedMoodTag;
    normalized.moodExpiresAt = normalizedMoodExpiresAt ?? null;
  }

  return {
    valid: true,
    normalized,
  };
}

export function validateDatingFilters(
  filters: Partial<DatingDiscoveryFilters>,
  fallbackCountryCode = ''
): DatingDiscoveryFilters {
  let minAge = Number.isFinite(Number(filters.minAge))
    ? Math.floor(Number(filters.minAge))
    : DATING_MIN_AGE;
  let maxAge = Number.isFinite(Number(filters.maxAge))
    ? Math.floor(Number(filters.maxAge))
    : DATING_MAX_AGE;

  minAge = Math.max(DATING_MIN_AGE, Math.min(DATING_MAX_AGE, minAge));
  maxAge = Math.max(DATING_MIN_AGE, Math.min(DATING_MAX_AGE, maxAge));
  if (maxAge < minAge) {
    maxAge = minAge;
  }

  const seeking: DatingSeeking = isValidSeeking(filters.seeking) ? filters.seeking : 'all';
  const rawCountry =
    filters.countryCode === ''
      ? ''
      : normalizeDatingCountryCode(filters.countryCode ?? fallbackCountryCode);
  const city = normalizeCityName(filters.city || '');

  return {
    minAge,
    maxAge,
    seeking,
    countryCode: rawCountry,
    city,
  };
}

function seekingMatchesGender(seeking: DatingSeeking, gender: DatingGender): boolean {
  if (seeking === 'all') return true;
  if (seeking === 'women') return gender === 'woman';
  if (seeking === 'men') return gender === 'man';
  return false;
}

/**
 * Compatibilidade bilateral estrita de género e preferência:
 * - O perfil candidato deve corresponder à preferência escolhida pelo utilizador
 * - E o utilizador também deve corresponder à preferência declarada pelo perfil candidato.
 */
export function isGenderCompatible(
  viewerGender: DatingGender,
  viewerSeeking: DatingSeeking,
  candidateGender: DatingGender,
  candidateSeeking: DatingSeeking
): boolean {
  return (
    seekingMatchesGender(viewerSeeking, candidateGender) &&
    seekingMatchesGender(candidateSeeking, viewerGender)
  );
}

export function doesProfileMatchFilters(
  candidate: DatingProfile,
  viewer: {
    uid: string;
    gender: DatingGender;
    blockedUids?: ReadonlySet<string>;
    evaluatedUids?: ReadonlySet<string>;
  },
  filters: DatingDiscoveryFilters
): boolean {
  if (!candidate || !candidate.uid || candidate.uid === viewer.uid) return false;
  if (isConfirmedNonHumanAccount(candidate as unknown as DatingProfile & Record<string, unknown>)) {
    return false;
  }
  if (!candidate.discoverable || candidate.paused || candidate.suspended) return false;
  if (
    !candidate.adultConfirmed ||
    !Number.isInteger(candidate.age) ||
    candidate.age < DATING_MIN_AGE ||
    candidate.age > DATING_MAX_AGE
  ) {
    return false;
  }
  if (!shouldDisplayCandidatePhoto(candidate)) return false;
  if (viewer.blockedUids?.has(candidate.uid)) return false;
  if (viewer.evaluatedUids?.has(candidate.uid)) return false;

  if (candidate.age < filters.minAge || candidate.age > filters.maxAge) return false;
  if (!isGenderCompatible(viewer.gender, filters.seeking, candidate.gender, candidate.seeking)) {
    return false;
  }

  if (filters.countryCode && candidate.countryCode !== filters.countryCode) {
    return false;
  }
  const filterCityKey = normalizeCityKey(filters.city);
  if (filterCityKey && candidate.cityKey !== filterCityKey) {
    return false;
  }

  return true;
}

export function getDiscoveryRecycleTier(
  candidateUid: string,
  viewer: {
    uid: string;
    blockedUids?: ReadonlySet<string>;
    evaluatedUids?: ReadonlySet<string>;
    evaluationsByUid?: Record<string, DatingEvaluationRecord>;
    matchedPartnerUids?: ReadonlySet<string>;
    dayKey?: string;
  },
  options?: { allowRecycleEvaluated?: boolean }
): number | null {
  if (!candidateUid || candidateUid === viewer.uid) return null;
  if (viewer.blockedUids?.has(candidateUid)) return null;
  if (viewer.matchedPartnerUids?.has(candidateUid)) return null;

  const rec = viewer.evaluationsByUid?.[candidateUid];
  if (rec?.decision === 'blocked') return null;

  if (!rec && !viewer.evaluatedUids?.has(candidateUid)) {
    return 0;
  }

  const allowRecycle = options?.allowRecycleEvaluated ?? Boolean(viewer.evaluationsByUid);
  if (!allowRecycle) {
    return null;
  }

  if (rec) {
    const today = viewer.dayKey || getLocalDayKey();
    if (rec.decision === 'pass' || rec.decision === 'seen') {
      return rec.dayKey !== today ? 1 : null;
    }
    if (rec.decision === 'like') {
      return rec.dayKey !== today ? 3 : null;
    }
    return null;
  }

  return 1;
}

function isDiscoveryCandidateCollectible(
  candidate: DatingProfile,
  viewer: {
    uid: string;
    blockedUids?: ReadonlySet<string>;
    evaluatedUids?: ReadonlySet<string>;
    evaluationsByUid?: Record<string, DatingEvaluationRecord>;
    matchedPartnerUids?: ReadonlySet<string>;
    dayKey?: string;
  },
  options?: { allowRecycleEvaluated?: boolean }
): boolean {
  if (!candidate || !candidate.uid || candidate.uid === viewer.uid) return false;
  if (isConfirmedNonHumanAccount(candidate as unknown as DatingProfile & Record<string, unknown>)) {
    return false;
  }
  if (!candidate.discoverable || candidate.paused || candidate.suspended) return false;
  if (
    !candidate.adultConfirmed ||
    !Number.isInteger(candidate.age) ||
    candidate.age < DATING_MIN_AGE ||
    candidate.age > DATING_MAX_AGE
  ) {
    return false;
  }
  if (!shouldDisplayCandidatePhoto(candidate)) return false;
  return getDiscoveryRecycleTier(candidate.uid, viewer, options) !== null;
}

export function doesCandidateMatchActiveFilters(
  candidate: DatingProfile,
  viewerGender: DatingGender | undefined,
  filters: DatingDiscoveryFilters
): boolean {
  if (!candidate) return false;
  if (candidate.age < filters.minAge || candidate.age > filters.maxAge) return false;
  if (viewerGender) {
    if (!isGenderCompatible(viewerGender, filters.seeking, candidate.gender, candidate.seeking)) {
      return false;
    }
  } else if (!seekingMatchesGender(filters.seeking, candidate.gender)) {
    return false;
  }
  if (filters.countryCode && candidate.countryCode !== filters.countryCode) {
    return false;
  }
  const filterCityKey = normalizeCityKey(filters.city);
  if (filterCityKey && candidate.cityKey !== filterCityKey) {
    return false;
  }
  return true;
}

function isExactDiscoveryMatch(
  candidate: DatingProfile,
  viewer: {
    uid: string;
    gender?: DatingGender;
    blockedUids?: ReadonlySet<string>;
    evaluatedUids?: ReadonlySet<string>;
    evaluationsByUid?: Record<string, DatingEvaluationRecord>;
    matchedPartnerUids?: ReadonlySet<string>;
    dayKey?: string;
  },
  filters: DatingDiscoveryFilters,
  options?: { allowRecycleEvaluated?: boolean }
): boolean {
  if (!isDiscoveryCandidateCollectible(candidate, viewer, options)) return false;
  return doesCandidateMatchActiveFilters(candidate, viewer.gender, filters);
}

export function scoreDiscoveryCandidate(
  candidate: DatingProfile,
  viewer: {
    uid: string;
    gender?: DatingGender;
    age?: number;
    cityKey?: string;
    countryCode?: string;
    intent?: DatingIntent;
  },
  filters: DatingDiscoveryFilters
): number {
  let score = 0;
  // 1. Perfis com fotografia carregada têm prioridade absoluta no topo da fila
  if (shouldDisplayCandidatePhoto(candidate)) {
    score += 10_000;
    if (candidate.photoBlurDataUrl) {
      score += 50;
    }
  }

  // 2. Compatibilidade geográfica com filtros ativos e cidade/país do utilizador
  const filterCityKey = normalizeCityKey(filters.city);
  if (filterCityKey && candidate.cityKey === filterCityKey) {
    score += 500;
  } else if (viewer.cityKey && candidate.cityKey === viewer.cityKey) {
    score += 400;
  }

  if (filters.countryCode && candidate.countryCode === filters.countryCode) {
    score += 250;
  } else if (viewer.countryCode && candidate.countryCode === viewer.countryCode) {
    score += 180;
  }

  // 3. Compatibilidade de preferência, intenção e proximidade etária
  if (filters.seeking !== 'all' && candidate.seeking !== 'all') {
    score += 120;
  }
  if (viewer.intent && candidate.intent === viewer.intent) {
    score += 150;
  }

  const minAge = Number.isFinite(filters.minAge) ? filters.minAge : DATING_MIN_AGE;
  const maxAge = Number.isFinite(filters.maxAge) ? filters.maxAge : DATING_MAX_AGE;
  const targetAge =
    typeof viewer.age === 'number' && viewer.age >= minAge && viewer.age <= maxAge
      ? viewer.age
      : Math.round((minAge + maxAge) / 2);
  const ageDiff = Math.abs((candidate.age || targetAge) - targetAge);
  score += Math.max(0, 100 - ageDiff * 2);

  const completeness = computeDatingProfileCompleteness(candidate);
  // Tie-breaker leve de completude (0..50 pts): desempata perfis equivalentes
  // sem sobrepor foto (10_000), cidade (400/500), país (180/250), intenção (150), preferência (120) ou proximidade etária.
  score += Math.round(completeness.score * 0.5);

  return score;
}

function scoreDiscoveryCandidateWithFallback(
  candidate: DatingProfile,
  viewer: {
    uid: string;
    gender?: DatingGender;
    age?: number;
    cityKey?: string;
    countryCode?: string;
    intent?: DatingIntent;
    blockedUids?: ReadonlySet<string>;
    evaluatedUids?: ReadonlySet<string>;
    evaluationsByUid?: Record<string, DatingEvaluationRecord>;
    matchedPartnerUids?: ReadonlySet<string>;
    dayKey?: string;
  },
  filters: DatingDiscoveryFilters,
  options?: { allowRecycleEvaluated?: boolean }
): number {
  const baseScore = scoreDiscoveryCandidate(candidate, viewer, filters);
  if (isExactDiscoveryMatch(candidate, viewer, filters, options)) {
    return 1_000_000 + baseScore;
  }

  let proximityScore = 0;
  if (filters.countryCode && candidate.countryCode === filters.countryCode) {
    proximityScore += 16_000;
  } else if (viewer.countryCode && candidate.countryCode === viewer.countryCode) {
    proximityScore += 12_000;
  }

  const filterCityKey = normalizeCityKey(filters.city);
  if (filterCityKey && candidate.cityKey === filterCityKey) {
    proximityScore += 8_000;
  } else if (viewer.cityKey && candidate.cityKey === viewer.cityKey) {
    proximityScore += 4_000;
  }

  if (filters.seeking === 'all' || seekingMatchesGender(filters.seeking, candidate.gender)) {
    proximityScore += 14_000;
  }
  if (viewer.gender && seekingMatchesGender(candidate.seeking, viewer.gender)) {
    proximityScore += 4_000;
  }

  const minAge = Number.isFinite(filters.minAge) ? filters.minAge : DATING_MIN_AGE;
  const maxAge = Number.isFinite(filters.maxAge) ? filters.maxAge : DATING_MAX_AGE;
  if (candidate.age >= minAge && candidate.age <= maxAge) {
    proximityScore += 4_000;
  } else {
    const ageDistance = candidate.age < minAge ? minAge - candidate.age : candidate.age - maxAge;
    proximityScore += Math.max(0, 2_500 - ageDistance * 80);
  }

  return proximityScore + baseScore;
}

export function filterAndLimitDiscoveryCandidates(params: {
  rawCandidates: DatingProfile[];
  viewer: {
    uid: string;
    gender: DatingGender;
    age?: number;
    cityKey?: string;
    countryCode?: string;
    intent?: DatingIntent;
    blockedUids?: ReadonlySet<string>;
    evaluatedUids?: ReadonlySet<string>;
  };
  filters: DatingDiscoveryFilters;
  remainingToday: number;
}): DatingProfile[] {
  const limitCount = Math.max(0, Math.min(DATING_DAILY_DISCOVERY_LIMIT, params.remainingToday));
  if (limitCount === 0) return [];

  const eligible: DatingProfile[] = [];
  const seenUids = new Set<string>();

  for (const candidate of params.rawCandidates) {
    if (!candidate?.uid || seenUids.has(candidate.uid)) continue;
    seenUids.add(candidate.uid);
    if (doesProfileMatchFilters(candidate, params.viewer, params.filters)) {
      eligible.push(candidate);
    }
  }

  eligible.sort((a, b) => {
    const scoreDiff =
      scoreDiscoveryCandidate(b, params.viewer, params.filters) -
      scoreDiscoveryCandidate(a, params.viewer, params.filters);
    if (scoreDiff !== 0) return scoreDiff;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });

  const deduped: DatingProfile[] = [];
  const seenPhotoUrls = new Set<string>();
  for (const candidate of eligible) {
    const normalizedPhotoUrl = normalizeCandidatePhotoUrl(candidate.photoUrl);
    if (normalizedPhotoUrl && seenPhotoUrls.has(normalizedPhotoUrl)) {
      continue;
    }
    if (normalizedPhotoUrl) {
      seenPhotoUrls.add(normalizedPhotoUrl);
    }
    deduped.push(candidate);
    if (deduped.length >= limitCount) break;
  }

  return deduped;
}

export function rankDiscoveryCandidatesWithFallback(params: {
  rawCandidates: DatingProfile[];
  viewer: {
    uid: string;
    gender?: DatingGender;
    age?: number;
    cityKey?: string;
    countryCode?: string;
    intent?: DatingIntent;
    blockedUids?: ReadonlySet<string>;
    evaluatedUids?: ReadonlySet<string>;
    evaluationsByUid?: Record<string, DatingEvaluationRecord>;
    matchedPartnerUids?: ReadonlySet<string>;
    dayKey?: string;
  };
  filters: DatingDiscoveryFilters;
  remainingToday: number;
  allowRecycleEvaluated?: boolean;
  allowBroadFallback?: boolean;
}): DatingProfile[] {
  const limitCount = Math.max(0, Math.min(DATING_DAILY_DISCOVERY_LIMIT, params.remainingToday));
  if (limitCount === 0) return [];

  const recycleOpts = {
    allowRecycleEvaluated: params.allowRecycleEvaluated ?? Boolean(params.viewer.evaluationsByUid),
  };
  const allowBroadFallback = params.allowBroadFallback === true;

  const eligible: DatingProfile[] = [];
  const seenUids = new Set<string>();

  for (const candidate of params.rawCandidates) {
    if (!candidate?.uid || seenUids.has(candidate.uid)) continue;
    seenUids.add(candidate.uid);
    const passesEligibility = allowBroadFallback
      ? isDiscoveryCandidateCollectible(candidate, params.viewer, recycleOpts) &&
        (!params.viewer.gender || seekingMatchesGender(candidate.seeking, params.viewer.gender))
      : isExactDiscoveryMatch(candidate, params.viewer, params.filters, recycleOpts);
    if (passesEligibility) {
      eligible.push(candidate);
    }
  }

  eligible.sort((a, b) => {
    const tierA = getDiscoveryRecycleTier(a.uid, params.viewer, recycleOpts) ?? 99;
    const tierB = getDiscoveryRecycleTier(b.uid, params.viewer, recycleOpts) ?? 99;
    if (tierA !== tierB) return tierA - tierB;

    const exactA = isExactDiscoveryMatch(a, params.viewer, params.filters, recycleOpts) ? 0 : 1;
    const exactB = isExactDiscoveryMatch(b, params.viewer, params.filters, recycleOpts) ? 0 : 1;
    if (exactA !== exactB) return exactA - exactB;

    if (tierA > 0) {
      const photoDiff =
        (shouldDisplayCandidatePhoto(b) ? 1 : 0) -
        (shouldDisplayCandidatePhoto(a) ? 1 : 0);
      if (photoDiff !== 0) return photoDiff;

      if (exactA === 1) {
        const scoreDiff =
          scoreDiscoveryCandidateWithFallback(b, params.viewer, params.filters, recycleOpts) -
          scoreDiscoveryCandidateWithFallback(a, params.viewer, params.filters, recycleOpts);
        if (scoreDiff !== 0) return scoreDiff;
      }

      const evalAtA = params.viewer.evaluationsByUid?.[a.uid]?.createdAt || '';
      const evalAtB = params.viewer.evaluationsByUid?.[b.uid]?.createdAt || '';
      const evalOrder = evalAtA.localeCompare(evalAtB);
      if (evalOrder !== 0) return evalOrder;
    }

    const scoreDiff =
      scoreDiscoveryCandidateWithFallback(b, params.viewer, params.filters, recycleOpts) -
      scoreDiscoveryCandidateWithFallback(a, params.viewer, params.filters, recycleOpts);
    if (scoreDiff !== 0) return scoreDiff;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });

  const deduplicated: DatingProfile[] = [];
  const seenPhotoKeys = new Set<string>();
  for (const candidate of eligible) {
    const normPhotoKey = normalizeCandidatePhotoUrl(candidate.photoUrl);
    if (normPhotoKey && seenPhotoKeys.has(normPhotoKey)) {
      continue;
    }
    if (normPhotoKey) {
      seenPhotoKeys.add(normPhotoKey);
    }
    deduplicated.push(candidate);
    if (deduplicated.length >= limitCount) {
      break;
    }
  }

  return deduplicated;
}

export function isActiveDatingProfile(profile: DatingProfile | null | undefined): boolean {
  return Boolean(
    profile &&
      profile.adultConfirmed &&
      profile.discoverable &&
      !profile.paused &&
      !profile.suspended
  );
}

export function resolveInitialDiscoverMode(_profile?: DatingProfile | null): 'dating' | 'people' {
  return 'dating';
}

// ====================================================================
// Cache Local de Perfil, Filtros, Bloqueios & Limite Diário (5/dia)
// ====================================================================

export function saveLocalDatingProfile(profile: DatingProfile): void {
  writeStorageItem(`${DATING_PROFILE_CACHE_PREFIX}${profile.uid}`, JSON.stringify(profile));
}

export function loadSavedDatingProfile(uid: string): DatingProfile | null {
  if (!uid) return null;
  const raw = readStorageItem(`${DATING_PROFILE_CACHE_PREFIX}${uid}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DatingProfile;
    if (parsed && parsed.uid === uid && typeof parsed.age === 'number') {
      return parsed;
    }
  } catch {
    // ignora cache corrompido
  }
  return null;
}

export function saveLocalDatingFilters(uid: string, filters: DatingDiscoveryFilters): void {
  if (!uid) return;
  writeStorageItem(`${DATING_FILTERS_CACHE_PREFIX}${uid}`, JSON.stringify(filters));
}

export function loadSavedDatingFilters(
  uid: string,
  defaultSeeking: DatingSeeking = 'all',
  defaultCountryCode = ''
): DatingDiscoveryFilters {
  const fallback = validateDatingFilters(
    {
      minAge: DATING_MIN_AGE,
      maxAge: DATING_MAX_AGE,
      seeking: defaultSeeking,
      countryCode: defaultCountryCode,
      city: '',
    },
    defaultCountryCode
  );
  if (!uid) return fallback;
  const raw = readStorageItem(`${DATING_FILTERS_CACHE_PREFIX}${uid}`);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<DatingDiscoveryFilters>;
    return validateDatingFilters(parsed, defaultCountryCode);
  } catch {
    return fallback;
  }
}

function loadLocalEvaluations(uid: string): Record<string, DatingEvaluationRecord> {
  if (!uid) return {};
  const raw = readStorageItem(`${DATING_EVALUATIONS_CACHE_PREFIX}${uid}`);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, DatingEvaluationRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveLocalEvaluationsMap(uid: string, map: Record<string, DatingEvaluationRecord>): void {
  writeStorageItem(`${DATING_EVALUATIONS_CACHE_PREFIX}${uid}`, JSON.stringify(map));
}

function loadBlockedUids(uid: string): Set<string> {
  if (!uid) return new Set();
  const blocked = new Set<string>();
  const rawBlocks = readStorageItem(`${DATING_BLOCKS_CACHE_PREFIX}${uid}`);
  if (rawBlocks) {
    try {
      const list = JSON.parse(rawBlocks);
      if (Array.isArray(list)) {
        list.forEach((id) => {
          if (typeof id === 'string' && id) blocked.add(id);
        });
      }
    } catch {
      // ignora
    }
  }
  const evals = loadLocalEvaluations(uid);
  for (const rec of Object.values(evals)) {
    if (rec?.decision === 'blocked' && rec.targetUid) {
      blocked.add(rec.targetUid);
    }
  }
  return blocked;
}

export function getDailyDiscoveryQuota(
  uid: string,
  dayKey: string = getLocalDayKey()
): {
  dayKey: string;
  usedToday: number;
  remainingToday: number;
  dailyLimit: number;
  evaluatedUids: Set<string>;
  evaluationsByUid: Record<string, DatingEvaluationRecord>;
} {
  const evals = loadLocalEvaluations(uid);
  const evaluatedUids = new Set<string>();
  let usedToday = 0;

  for (const rec of Object.values(evals)) {
    if (!rec?.targetUid) continue;
    evaluatedUids.add(rec.targetUid);
    if (rec.dayKey === dayKey) {
      usedToday++;
    }
  }

  const remainingToday = Math.max(0, DATING_DAILY_DISCOVERY_LIMIT - usedToday);
  return {
    dayKey,
    usedToday,
    remainingToday,
    dailyLimit: DATING_DAILY_DISCOVERY_LIMIT,
    evaluatedUids,
    evaluationsByUid: evals,
  };
}

export function recordLocalEvaluation(
  uid: string,
  targetUid: string,
  decision: DatingEvaluationDecision,
  dayKey: string = getLocalDayKey()
): DatingEvaluationRecord {
  const map = loadLocalEvaluations(uid);
  const record: DatingEvaluationRecord = {
    targetUid,
    decision,
    createdAt: new Date().toISOString(),
    dayKey,
  };
  map[targetUid] = record;
  saveLocalEvaluationsMap(uid, map);
  return record;
}

export function savePassedCandidateSnapshot(uid: string, candidate: DatingProfile): void {
  const cleanUid = (uid || '').trim();
  const targetUid = (candidate?.uid || '').trim();
  if (!cleanUid || !targetUid || targetUid === cleanUid) return;

  const key = `${DATING_PASSED_PROFILES_CACHE_PREFIX}${cleanUid}`;
  let existing: DatingProfile[] = [];
  const raw = readStorageItem(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        existing = parsed.filter((item): item is DatingProfile => Boolean(item && typeof item.uid === 'string'));
      }
    } catch {
      existing = [];
    }
  }
  const filtered = existing.filter((item) => item.uid !== targetUid);
  filtered.unshift({ ...candidate });
  writeStorageItem(key, JSON.stringify(filtered.slice(0, MAX_CACHED_PASSED_PROFILES)));
}

export function removePassedCandidateSnapshot(uid: string, targetUid: string): void {
  const cleanUid = (uid || '').trim();
  const cleanTarget = (targetUid || '').trim();
  if (!cleanUid || !cleanTarget) return;

  const key = `${DATING_PASSED_PROFILES_CACHE_PREFIX}${cleanUid}`;
  const raw = readStorageItem(key);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const filtered = parsed.filter((item) => item && item.uid !== cleanTarget);
    if (filtered.length !== parsed.length) {
      writeStorageItem(key, JSON.stringify(filtered));
    }
  } catch {
    // ignora cache corrompido
  }
}

export function loadPassedCandidatesForReview(
  uid: string,
  matchedPartnerUids?: ReadonlySet<string>
): DatingProfile[] {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return [];

  const blocked = new Set<string>([
    ...loadBlockedUids(cleanUid),
    ...loadLocalBlockedUids(cleanUid),
  ]);
  const evals = loadLocalEvaluations(cleanUid);
  const raw = readStorageItem(`${DATING_PASSED_PROFILES_CACHE_PREFIX}${cleanUid}`);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: DatingProfile[] = [];
    for (const item of parsed) {
      if (!item || typeof item.uid !== 'string' || !item.uid || item.uid === cleanUid) continue;
      if (seen.has(item.uid) || blocked.has(item.uid) || matchedPartnerUids?.has(item.uid)) continue;
      if (item.paused || item.suspended || !item.discoverable) continue;
      const rec = evals[item.uid];
      if (rec && rec.decision !== 'pass' && rec.decision !== 'seen') continue;
      seen.add(item.uid);
      out.push(item as DatingProfile);
    }
    return out;
  } catch {
    return [];
  }
}

export function getPassedCandidateHistoryCount(
  uid: string,
  matchedPartnerUids?: ReadonlySet<string>
): number {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return 0;

  const blocked = new Set<string>([
    ...loadBlockedUids(cleanUid),
    ...loadLocalBlockedUids(cleanUid),
  ]);
  const evals = loadLocalEvaluations(cleanUid);
  const eligibleUids = new Set<string>();

  for (const rec of Object.values(evals)) {
    if (!rec?.targetUid || rec.targetUid === cleanUid) continue;
    if (blocked.has(rec.targetUid) || matchedPartnerUids?.has(rec.targetUid)) continue;
    if (rec.decision === 'pass' || rec.decision === 'seen') {
      eligibleUids.add(rec.targetUid);
    }
  }

  for (const cached of loadPassedCandidatesForReview(cleanUid, matchedPartnerUids)) {
    eligibleUids.add(cached.uid);
  }

  return eligibleUids.size;
}

export function inspectActiveDatingFilters(filters: DatingDiscoveryFilters): {
  hasLocationFilter: boolean;
  hasAgeFilter: boolean;
  hasSeekingFilter: boolean;
  hasAnyFilter: boolean;
} {
  const hasLocationFilter = Boolean(filters.countryCode || normalizeCityName(filters.city || ''));
  const hasAgeFilter = filters.minAge > DATING_MIN_AGE || filters.maxAge < DATING_MAX_AGE;
  const hasSeekingFilter = filters.seeking !== 'all';
  return {
    hasLocationFilter,
    hasAgeFilter,
    hasSeekingFilter,
    hasAnyFilter: hasLocationFilter || hasAgeFilter || hasSeekingFilter,
  };
}

export type DatingRecentActivityKind = 'recent' | 'week' | 'month' | 'older' | 'unknown';

export interface DatingRecentActivityInfo {
  kind: DatingRecentActivityKind;
  isRecent: boolean;
  daysAgo: number | null;
}

export function computeDatingRecentActivity(
  profile: Pick<DatingProfile, 'updatedAt' | 'photoUpdatedAt' | 'createdAt'>,
  nowMs: number = Date.now()
): DatingRecentActivityInfo {
  const candidates = [profile.updatedAt, profile.photoUpdatedAt, profile.createdAt];
  let bestMs = Number.NaN;
  const maxValidMs = nowMs + 60_000;
  for (const rawTs of candidates) {
    if (!rawTs || typeof rawTs !== 'string') continue;
    const parsed = Date.parse(rawTs);
    if (Number.isFinite(parsed) && parsed <= maxValidMs && (Number.isNaN(bestMs) || parsed > bestMs)) {
      bestMs = parsed;
    }
  }
  if (!Number.isFinite(bestMs)) {
    return { kind: 'unknown', isRecent: false, daysAgo: null };
  }
  const diffHours = Math.max(0, (nowMs - bestMs) / 3_600_000);
  const daysAgo = Math.floor(diffHours / 24);
  if (diffHours <= 72) {
    return { kind: 'recent', isRecent: true, daysAgo };
  }
  if (diffHours <= 24 * 7) {
    return { kind: 'week', isRecent: true, daysAgo };
  }
  if (diffHours <= 24 * 30) {
    return { kind: 'month', isRecent: false, daysAgo };
  }
  return { kind: 'older', isRecent: false, daysAgo };
}

export type DatingProfileQualityKey = 'photo' | 'bio' | 'interests' | 'prompts' | 'micro_intro';

export interface DatingProfileQualityItem {
  key: DatingProfileQualityKey;
  done: boolean;
  points: number;
  maxPoints: number;
}

export interface DatingProfileCompleteness {
  score: number;
  items: DatingProfileQualityItem[];
  missingKeys: DatingProfileQualityKey[];
}

export const DATING_PROFILE_QUALITY_BIO_MIN_LENGTH = 20;
export const DATING_PROFILE_QUALITY_INTERESTS_TARGET = 3;

const DATING_PROFILE_QUALITY_WEIGHTS: Readonly<Record<DatingProfileQualityKey, number>> = {
  photo: 35,
  bio: 20,
  interests: 15,
  prompts: 15,
  micro_intro: 15,
};

/**
 * Calcula de forma determinística a completude do perfil (0–100%).
 * Totalmente client-side: avalia foto aprovada, bio real (não-placeholder),
 * interesses estruturados, prompts respondidos e micro-intro de 10s.
 */
export function computeDatingProfileCompleteness(
  profile: Partial<DatingProfile> | null | undefined,
  options?: { hasMicroIntro?: boolean }
): DatingProfileCompleteness {
  const photoDone = shouldDisplayCandidatePhoto(profile);
  const photoPoints = photoDone ? DATING_PROFILE_QUALITY_WEIGHTS.photo : 0;

  const visibleBioLen = sanitizeVisibleDatingBio(profile?.bio).length;
  const bioDone = visibleBioLen >= DATING_PROFILE_QUALITY_BIO_MIN_LENGTH;
  const bioPoints = bioDone
    ? DATING_PROFILE_QUALITY_WEIGHTS.bio
    : visibleBioLen > 0
      ? Math.round(DATING_PROFILE_QUALITY_WEIGHTS.bio / 2)
      : 0;

  const interestCount = normalizeDatingInterests(profile?.interests).length;
  const interestsDone = interestCount >= DATING_PROFILE_QUALITY_INTERESTS_TARGET;
  const interestsPoints = interestsDone
    ? DATING_PROFILE_QUALITY_WEIGHTS.interests
    : interestCount > 0
      ? Math.ceil(DATING_PROFILE_QUALITY_WEIGHTS.interests / 2)
      : 0;

  const promptCount = normalizeDatingPrompts(profile?.prompts).length;
  const promptsDone = promptCount >= 1;
  const promptsPoints = promptsDone ? DATING_PROFILE_QUALITY_WEIGHTS.prompts : 0;

  const microIntroDone = options?.hasMicroIntro === true;
  const microIntroPoints = microIntroDone ? DATING_PROFILE_QUALITY_WEIGHTS.micro_intro : 0;

  const items: DatingProfileQualityItem[] = [
    {
      key: 'photo',
      done: photoDone,
      points: photoPoints,
      maxPoints: DATING_PROFILE_QUALITY_WEIGHTS.photo,
    },
    {
      key: 'bio',
      done: bioDone,
      points: bioPoints,
      maxPoints: DATING_PROFILE_QUALITY_WEIGHTS.bio,
    },
    {
      key: 'interests',
      done: interestsDone,
      points: interestsPoints,
      maxPoints: DATING_PROFILE_QUALITY_WEIGHTS.interests,
    },
    {
      key: 'prompts',
      done: promptsDone,
      points: promptsPoints,
      maxPoints: DATING_PROFILE_QUALITY_WEIGHTS.prompts,
    },
    {
      key: 'micro_intro',
      done: microIntroDone,
      points: microIntroPoints,
      maxPoints: DATING_PROFILE_QUALITY_WEIGHTS.micro_intro,
    },
  ];

  const totalPoints = items.reduce((acc, item) => acc + item.points, 0);
  const score = Math.max(0, Math.min(100, Math.round(totalPoints)));
  const missingKeys = items.filter((item) => !item.done).map((item) => item.key);

  return { score, items, missingKeys };
}

const BIO_INTEREST_STOPWORDS = new Set([
  'para', 'como', 'mais', 'muito', 'muita', 'sobre', 'aqui', 'tudo', 'nada', 'quero', 'gosto',
  'procuro', 'pessoas', 'pessoa', 'conhecer', 'conversar', 'disponivel', 'aberto', 'aberta',
  'com', 'sem', 'por', 'uma', 'uns', 'umas', 'dos', 'das', 'nos', 'nas', 'que', 'nao', 'sim',
  'with', 'from', 'that', 'this', 'here', 'just', 'like', 'love', 'meet', 'people', 'open',
  'chat', 'talk', 'connect', 'looking', 'someone', 'good', 'life', 'time', 'more', 'very',
  'con', 'sin', 'una', 'unos', 'mas', 'muy', 'todo', 'algo', 'gente', 'hablar',
  'conocer', 'avec', 'pour', 'sans', 'dans', 'plus', 'tres', 'tout', 'rien', 'gens',
]);

function extractBioInterestKeywords(bio?: string | null): Map<string, string> {
  const tokens = new Map<string, string>();
  const clean = (bio || '').trim();
  if (!clean) return tokens;

  const matches = clean.match(/[A-Za-zÀ-ÿ0-9]{4,24}/g) || [];
  for (const rawWord of matches) {
    const norm = normalizeSearchText(rawWord);
    if (norm.length < 4 || BIO_INTEREST_STOPWORDS.has(norm)) continue;
    if (!tokens.has(norm)) {
      tokens.set(norm, rawWord.toLowerCase());
    }
  }
  return tokens;
}

export type CandidateCompatibilityKind =
  | 'same_city_and_intent'
  | 'shared_interest'
  | 'same_city'
  | 'same_intent'
  | 'same_country'
  | 'filter_match'
  | 'general_discovery';

export interface CandidateCompatibilitySignal {
  kind: CandidateCompatibilityKind;
  sharedInterest?: string;
  isStructuredInterest?: boolean;
  city?: string;
  countryCode?: string;
  intent: DatingIntent;
}

export function computeCandidateCompatibilityReason(params: {
  candidate: DatingProfile;
  viewerProfile?: DatingProfile | null;
  filters?: DatingDiscoveryFilters | null;
}): CandidateCompatibilitySignal {
  const { candidate, viewerProfile, filters } = params;
  const candidateIntent: DatingIntent = isValidIntent(candidate.intent)
    ? candidate.intent
    : 'meet_people';
  const candidateCity = normalizeCityName(candidate.city || '');
  const candidateCityKey = candidate.cityKey || normalizeCityKey(candidateCity);
  const viewerCityKey =
    viewerProfile?.cityKey ||
    normalizeCityKey(viewerProfile?.city || filters?.city || '');

  const sameCity = Boolean(viewerCityKey && candidateCityKey && viewerCityKey === candidateCityKey);
  const sameIntent = Boolean(viewerProfile?.intent && viewerProfile.intent === candidateIntent);

  if (sameCity && sameIntent) {
    return {
      kind: 'same_city_and_intent',
      city: candidateCity,
      intent: candidateIntent,
    };
  }

  // Prioridade: tags estruturadas (independente de idioma) antes do fallback textual na bio
  const viewerTags = new Set(normalizeDatingInterests(viewerProfile?.interests));
  const candidateTags = normalizeDatingInterests(candidate.interests);
  for (const tag of candidateTags) {
    if (viewerTags.has(tag)) {
      return {
        kind: 'shared_interest',
        sharedInterest: tag,
        isStructuredInterest: true,
        intent: candidateIntent,
      };
    }
  }

  const viewerInterests = extractBioInterestKeywords(sanitizeVisibleDatingBio(viewerProfile?.bio));
  const candidateInterests = extractBioInterestKeywords(sanitizeVisibleDatingBio(candidate.bio));
  for (const [normKey, displayWord] of candidateInterests.entries()) {
    if (viewerInterests.has(normKey)) {
      return {
        kind: 'shared_interest',
        sharedInterest: displayWord,
        intent: candidateIntent,
      };
    }
  }

  if (sameCity) {
    return {
      kind: 'same_city',
      city: candidateCity,
      intent: candidateIntent,
    };
  }

  if (sameIntent) {
    return {
      kind: 'same_intent',
      intent: candidateIntent,
    };
  }

  const viewerCountry = viewerProfile?.countryCode || filters?.countryCode || '';
  if (viewerCountry && candidate.countryCode && viewerCountry === candidate.countryCode) {
    return {
      kind: 'same_country',
      countryCode: candidate.countryCode,
      intent: candidateIntent,
    };
  }

  if (
    filters &&
    inspectActiveDatingFilters(filters).hasAnyFilter &&
    doesCandidateMatchActiveFilters(candidate, viewerProfile?.gender, filters)
  ) {
    return {
      kind: 'filter_match',
      intent: candidateIntent,
    };
  }

  return {
    kind: 'general_discovery',
    intent: candidateIntent,
  };
}

// ====================================================================
// Persistência e Consultas Paginadas no Firestore (`datingProfiles`)
// ====================================================================

const DATING_DEFAULT_WRITE_TIMEOUT_MS = 6_000;
const DATING_OFFLINE_WRITE_TIMEOUT_MS = 350;

const profileMutationQueueByUid = new Map<string, Promise<unknown>>();
const photoGenerationByUid = new Map<string, number>();

export function getDatingPhotoGeneration(uid: string): number {
  return photoGenerationByUid.get((uid || '').trim()) || 0;
}

export function bumpDatingPhotoGeneration(uid: string): number {
  const cleanUid = (uid || '').trim();
  const next = (photoGenerationByUid.get(cleanUid) || 0) + 1;
  photoGenerationByUid.set(cleanUid, next);
  return next;
}

function enqueueDatingProfileMutation<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const cleanUid = (uid || '').trim();
  const prev = profileMutationQueueByUid.get(cleanUid) || Promise.resolve();
  const run = prev.catch(() => undefined).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined
  );
  profileMutationQueueByUid.set(cleanUid, tail);
  void tail.then(() => {
    if (profileMutationQueueByUid.get(cleanUid) === tail) {
      profileMutationQueueByUid.delete(cleanUid);
    }
  });
  return run;
}

export function clearDatingRuntimeStateForTests(): void {
  profileMutationQueueByUid.clear();
  photoGenerationByUid.clear();
  partnerPhotoMemoryCache.clear();
}

export interface DatingProfileWriteResult {
  profile: DatingProfile;
  pendingOfflineSync: boolean;
}

export interface DatingProfilePersistenceDeps {
  getExistingRemote?: (uid: string) => Promise<DatingProfile | null>;
  createRemote?: (profile: DatingProfile) => Promise<void>;
  updateRemote?: (uid: string, patch: Record<string, unknown>) => Promise<void>;
  uploadPhoto?: (
    uid: string,
    blob: Blob,
    opts?: UploadDatingPhotoOptions
  ) => Promise<UploadedDatingPhoto>;
  deletePhoto?: (uid: string) => Promise<void>;
  isOnline?: () => boolean;
}

export interface UpsertDatingProfileOptions {
  existingProfile?: DatingProfile | null;
  writeTimeoutMs?: number;
  deps?: DatingProfilePersistenceDeps;
}

function isOfflineState(deps?: DatingProfilePersistenceDeps): boolean {
  if (deps?.isOnline) return !deps.isOnline();
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function awaitWriteWithOfflineFallback(
  writePromise: Promise<void>,
  opts: { writeTimeoutMs?: number; offline: boolean }
): Promise<{ pendingOfflineSync: boolean }> {
  const timeoutMs = opts.offline
    ? Math.min(opts.writeTimeoutMs ?? DATING_OFFLINE_WRITE_TIMEOUT_MS, DATING_OFFLINE_WRITE_TIMEOUT_MS)
    : Math.max(100, opts.writeTimeoutMs ?? DATING_DEFAULT_WRITE_TIMEOUT_MS);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  // Evita unhandled rejection caso o servidor rejeite após o timeout de rede instável
  const guardedWrite = writePromise.then(
    () => ({ pendingOfflineSync: false }),
    (err) => {
      if (timedOut) {
        console.warn('Talk2TM [Dating]: Sincronização em segundo plano falhou após gravação local:', err);
        return { pendingOfflineSync: true };
      }
      throw err;
    }
  );

  try {
    return await Promise.race([
      guardedWrite,
      new Promise<{ pendingOfflineSync: boolean }>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve({ pendingOfflineSync: true });
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function createDefaultFirestoreDeps(uid: string): Promise<Required<DatingProfilePersistenceDeps>> {
  await initFirebase();
  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== uid) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  return {
    getExistingRemote: (targetUid: string) => getOwnDatingProfile(targetUid),
    createRemote: async (profile: DatingProfile) => {
      try {
        await setDoc(doc(db, 'datingProfiles', profile.uid), profile);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `datingProfiles/${profile.uid}`);
      }
    },
    updateRemote: async (targetUid: string, patch: Record<string, unknown>) => {
      try {
        await updateDoc(doc(db, 'datingProfiles', targetUid), patch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `datingProfiles/${targetUid}`);
      }
    },
    uploadPhoto: (targetUid, blob, opts) => uploadDatingPhotoWebP(targetUid, blob, opts),
    deletePhoto: (targetUid) => deleteDatingPhotoFromStorage(targetUid),
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  };
}

function isTransientOfflineFirestoreError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').toLowerCase();
  if (
    code.includes('permission-denied') ||
    code.includes('failed-precondition') ||
    code.includes('unauthenticated') ||
    code.includes('invalid-argument')
  ) {
    return false;
  }
  return (
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    code.includes('network') ||
    msg.includes('client is offline') ||
    msg.includes('network') ||
    msg.includes('unavailable')
  );
}

export async function getOwnDatingProfile(uid: string): Promise<DatingProfile | null> {
  const cached = loadSavedDatingProfile(uid);
  await initFirebase();
  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== uid) {
    return cached;
  }

  const ref = doc(db, 'datingProfiles', uid);
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  try {
    let snap;
    if (isOnline) {
      try {
        snap = await getDocFromServer(ref);
      } catch (srvErr) {
        if (isTransientOfflineFirestoreError(srvErr)) {
          snap = await getDoc(ref);
        } else {
          throw srvErr;
        }
      }
    } else {
      snap = await getDoc(ref);
    }
    if (!snap.exists()) {
      return null;
    }
    const remote = snap.data() as DatingProfile;
    saveLocalDatingProfile(remote);
    return remote;
  } catch (err) {
    if (cached) return cached;
    handleFirestoreError(err, OperationType.GET, `datingProfiles/${uid}`);
  }
}

function buildUpdatedDatingProfileFields(
  base: DatingProfile,
  norm: NonNullable<ReturnType<typeof validateDatingProfileInput>['normalized']>,
  nowIso: string
): { merged: DatingProfile; patch: Record<string, unknown> } {
  const merged: DatingProfile = {
    ...base,
    displayName: norm.displayName,
    age: norm.age,
    gender: norm.gender,
    seeking: norm.seeking,
    countryCode: norm.countryCode,
    city: norm.city,
    cityKey: norm.cityKey,
    bio: norm.bio,
    intent: norm.intent,
    ...(norm.interests !== undefined ? { interests: norm.interests } : {}),
    ...(norm.prompts !== undefined ? { prompts: norm.prompts } : {}),
    ...(norm.moodTag !== undefined
      ? { moodTag: norm.moodTag, moodExpiresAt: norm.moodExpiresAt ?? null }
      : {}),
    adultConfirmed: true,
    termsAcceptedAt: base.termsAcceptedAt || nowIso,
    termsVersion: base.termsVersion || DATING_TERMS_VERSION,
    discoverable: norm.discoverable,
    paused: norm.paused,
    updatedAt: nowIso,
  };

  // Nunca sobrescreve campos de fotografia (photoUrl/photoPath/photoStatus) durante edição textual
  const patch: Record<string, unknown> = {
    displayName: merged.displayName,
    age: merged.age,
    gender: merged.gender,
    seeking: merged.seeking,
    countryCode: merged.countryCode,
    city: merged.city,
    cityKey: merged.cityKey,
    bio: merged.bio,
    intent: merged.intent,
    ...(norm.interests !== undefined ? { interests: norm.interests } : {}),
    ...(norm.prompts !== undefined ? { prompts: norm.prompts } : {}),
    ...(norm.moodTag !== undefined
      ? { moodTag: norm.moodTag, moodExpiresAt: norm.moodExpiresAt ?? null }
      : {}),
    adultConfirmed: true,
    termsAcceptedAt: merged.termsAcceptedAt,
    termsVersion: merged.termsVersion,
    discoverable: merged.discoverable,
    paused: merged.paused,
    updatedAt: merged.updatedAt,
  };

  return { merged, patch };
}

export async function upsertOwnDatingProfileWithSyncMeta(
  uid: string,
  talk2tmId: string,
  input: DatingProfileInput,
  options: UpsertDatingProfileOptions = {}
): Promise<DatingProfileWriteResult> {
  const check = validateDatingProfileInput(input);
  if (!check.valid || !check.normalized) {
    throw new Error(check.error || t('dating.errProfileInvalid'));
  }

  const norm = check.normalized;
  const customDeps = options.deps;
  const resolvedDeps: DatingProfilePersistenceDeps = customDeps
    ? {
        getExistingRemote: customDeps.getExistingRemote ?? ((id) => getOwnDatingProfile(id)),
        createRemote: customDeps.createRemote ?? (async () => {}),
        updateRemote: customDeps.updateRemote ?? (async () => {}),
        uploadPhoto: customDeps.uploadPhoto ?? uploadDatingPhotoWebP,
        deletePhoto: customDeps.deletePhoto ?? deleteDatingPhotoFromStorage,
        isOnline: customDeps.isOnline,
      }
    : await createDefaultFirestoreDeps(uid);

  return await enqueueDatingProfileMutation(uid, async () => {
    const cached = loadSavedDatingProfile(uid);
    let existing: DatingProfile | null;
    if (options.existingProfile !== undefined) {
      existing = cached || options.existingProfile;
    } else if (cached) {
      existing = cached;
    } else {
      existing = await resolvedDeps.getExistingRemote!(uid).catch(() => loadSavedDatingProfile(uid));
    }

    const nowIso = new Date().toISOString();
    const offline = isOfflineState(resolvedDeps);

    if (!existing) {
      const profile: DatingProfile = {
        uid,
        talk2tmId,
        displayName: norm.displayName,
        age: norm.age,
        gender: norm.gender,
        seeking: norm.seeking,
        countryCode: norm.countryCode,
        city: norm.city,
        cityKey: norm.cityKey,
        bio: norm.bio,
        intent: norm.intent,
        ...(norm.interests !== undefined ? { interests: norm.interests } : {}),
        ...(norm.prompts !== undefined ? { prompts: norm.prompts } : {}),
        ...(norm.moodTag !== undefined
          ? { moodTag: norm.moodTag, moodExpiresAt: norm.moodExpiresAt ?? null }
          : {}),
        adultConfirmed: true,
        termsAcceptedAt: nowIso,
        termsVersion: DATING_TERMS_VERSION,
        discoverable: norm.discoverable,
        paused: norm.paused,
        suspended: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      saveLocalDatingProfile(profile);

      const writePromise = (async () => {
        try {
          await resolvedDeps.createRemote!(profile);
        } catch (createErr) {
          // Caso raro: cache local vazio, mas documento já existia no Firestore -> recupera 1x e faz updateDoc
          const remote = await resolvedDeps.getExistingRemote!(uid).catch(() => null);
          if (!remote) {
            throw createErr;
          }
          const { merged, patch } = buildUpdatedDatingProfileFields(remote, norm, nowIso);
          saveLocalDatingProfile(merged);
          await resolvedDeps.updateRemote!(uid, patch);
        }
      })();

      const syncRes = await awaitWriteWithOfflineFallback(writePromise, {
        writeTimeoutMs: options.writeTimeoutMs,
        offline,
      });
      const finalProfile = loadSavedDatingProfile(uid) || profile;
      if (!syncRes.pendingOfflineSync && !customDeps) {
        void syncDatingDiscoveryIndex({ uid });
      }
      return { profile: finalProfile, pendingOfflineSync: syncRes.pendingOfflineSync };
    }

    const { merged, patch } = buildUpdatedDatingProfileFields(existing, norm, nowIso);
    saveLocalDatingProfile(merged);

    const writePromise = resolvedDeps.updateRemote!(uid, patch);
    const syncRes = await awaitWriteWithOfflineFallback(writePromise, {
      writeTimeoutMs: options.writeTimeoutMs,
      offline,
    });
    if (!syncRes.pendingOfflineSync && !customDeps) {
      void syncDatingDiscoveryIndex({ uid });
    }
    return { profile: merged, pendingOfflineSync: syncRes.pendingOfflineSync };
  });
}

/**
 * Curadoria estrita do mosaico principal Descobrir:
 * exibe apenas fotografias HTTPS válidas explicitamente aprovadas (photoStatus === 'approved').
 */
export function shouldDisplayCandidatePhoto(
  profile?: Pick<DatingProfile, 'photoUrl' | 'photoStatus'> | null
): boolean {
  return Boolean(
    profile?.photoStatus === 'approved' &&
      normalizeCandidatePhotoUrl(profile.photoUrl) !== null
  );
}

export async function updateOwnDatingPhoto(params: {
  uid: string;
  fileBlob: Blob;
  blurDataUrl?: string | null;
  existingProfile?: DatingProfile | null;
  expectedGeneration?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
  writeTimeoutMs?: number;
  deps?: DatingProfilePersistenceDeps;
}): Promise<DatingProfile> {
  const { uid, fileBlob } = params;
  const cachedOrProvided = loadSavedDatingProfile(uid) ?? params.existingProfile ?? null;

  const resolvedDeps: DatingProfilePersistenceDeps = params.deps
    ? {
        getExistingRemote: params.deps.getExistingRemote ?? ((id) => getOwnDatingProfile(id)),
        createRemote: params.deps.createRemote ?? (async () => {}),
        updateRemote: params.deps.updateRemote ?? (async () => {}),
        uploadPhoto: params.deps.uploadPhoto ?? uploadDatingPhotoWebP,
        deletePhoto: params.deps.deletePhoto ?? deleteDatingPhotoFromStorage,
        isOnline: params.deps.isOnline,
      }
    : await createDefaultFirestoreDeps(uid);

  const existingCheck =
    cachedOrProvided || (await resolvedDeps.getExistingRemote!(uid).catch(() => null));
  if (!existingCheck) {
    throw new Error(t('dating.errProfileNotFound'));
  }

  if (
    params.expectedGeneration !== undefined &&
    params.expectedGeneration !== getDatingPhotoGeneration(uid)
  ) {
    throw new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
  }

  const cleanBlur =
    typeof params.blurDataUrl === 'string' &&
    params.blurDataUrl.length <= 700 &&
    /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(params.blurDataUrl)
      ? params.blurDataUrl
      : null;

  // Upload no Storage ocorre FORA da fila de escrita textual para nunca travar edições do perfil.
  // Se falhar, a fotografia anterior no Firestore e no cache local permanece intacta.
  const { photoUrl, photoPath } = await resolvedDeps.uploadPhoto!(uid, fileBlob, {
    timeoutMs: params.timeoutMs,
    signal: params.signal,
    onProgress: params.onProgress,
  });

  if (
    params.signal?.aborted ||
    (params.expectedGeneration !== undefined &&
      params.expectedGeneration !== getDatingPhotoGeneration(uid))
  ) {
    throw new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
  }

  return await enqueueDatingProfileMutation(uid, async () => {
    if (
      params.signal?.aborted ||
      (params.expectedGeneration !== undefined &&
        params.expectedGeneration !== getDatingPhotoGeneration(uid))
    ) {
      throw new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
    }

    const latest = loadSavedDatingProfile(uid) || existingCheck;
    const nowIso = new Date().toISOString();
    const updated: DatingProfile = {
      ...latest,
      photoUrl,
      photoPath,
      photoBlurDataUrl: cleanBlur,
      photoStatus: 'pending',
      photoUpdatedAt: nowIso,
      photoModerationNote: null,
      updatedAt: nowIso,
    };

    saveLocalDatingProfile(updated);
    const offline = isOfflineState(resolvedDeps);
    await awaitWriteWithOfflineFallback(
      resolvedDeps.updateRemote!(uid, {
        photoUrl,
        photoPath,
        photoBlurDataUrl: cleanBlur,
        photoStatus: 'pending',
        photoUpdatedAt: nowIso,
        photoModerationNote: null,
        updatedAt: nowIso,
      }),
      { writeTimeoutMs: params.writeTimeoutMs, offline }
    );
    return updated;
  });
}

export async function removeOwnDatingPhoto(
  uid: string,
  options: {
    existingProfile?: DatingProfile | null;
    writeTimeoutMs?: number;
    deps?: DatingProfilePersistenceDeps;
  } = {}
): Promise<DatingProfile> {
  // Invalida qualquer upload em voo antes mesmo de adquirir o lock
  bumpDatingPhotoGeneration(uid);

  const resolvedDeps: DatingProfilePersistenceDeps = options.deps
    ? {
        getExistingRemote: options.deps.getExistingRemote ?? ((id) => getOwnDatingProfile(id)),
        createRemote: options.deps.createRemote ?? (async () => {}),
        updateRemote: options.deps.updateRemote ?? (async () => {}),
        uploadPhoto: options.deps.uploadPhoto ?? uploadDatingPhotoWebP,
        deletePhoto: options.deps.deletePhoto ?? deleteDatingPhotoFromStorage,
        isOnline: options.deps.isOnline,
      }
    : await createDefaultFirestoreDeps(uid);

  return await enqueueDatingProfileMutation(uid, async () => {
    const existing =
      loadSavedDatingProfile(uid) ??
      options.existingProfile ??
      (await resolvedDeps.getExistingRemote!(uid).catch(() => null));
    if (!existing) {
      throw new Error(t('dating.errProfileNotFound'));
    }

    const nowIso = new Date().toISOString();
    const updated: DatingProfile = {
      ...existing,
      photoUrl: null,
      photoPath: null,
      photoBlurDataUrl: null,
      photoStatus: 'none',
      photoUpdatedAt: nowIso,
      photoModerationNote: null,
      updatedAt: nowIso,
    };

    saveLocalDatingProfile(updated);
    const offline = isOfflineState(resolvedDeps);
    await awaitWriteWithOfflineFallback(
      resolvedDeps.updateRemote!(uid, {
        photoUrl: null,
        photoPath: null,
        photoBlurDataUrl: null,
        photoStatus: 'none',
        photoUpdatedAt: nowIso,
        photoModerationNote: null,
        updatedAt: nowIso,
      }),
      { writeTimeoutMs: options.writeTimeoutMs, offline }
    );
    await resolvedDeps.deletePhoto!(uid);
    return updated;
  });
}

export async function setDatingProfileVisibility(
  uid: string,
  opts: { discoverable?: boolean; paused?: boolean },
  options: { existingProfile?: DatingProfile | null; writeTimeoutMs?: number; deps?: DatingProfilePersistenceDeps } = {}
): Promise<DatingProfile> {
  const resolvedDeps: DatingProfilePersistenceDeps = options.deps
    ? {
        getExistingRemote: options.deps.getExistingRemote ?? ((id) => getOwnDatingProfile(id)),
        createRemote: options.deps.createRemote ?? (async () => {}),
        updateRemote: options.deps.updateRemote ?? (async () => {}),
        uploadPhoto: options.deps.uploadPhoto ?? uploadDatingPhotoWebP,
        deletePhoto: options.deps.deletePhoto ?? deleteDatingPhotoFromStorage,
        isOnline: options.deps.isOnline,
      }
    : await createDefaultFirestoreDeps(uid);

  return await enqueueDatingProfileMutation(uid, async () => {
    const existing =
      loadSavedDatingProfile(uid) ??
      options.existingProfile ??
      (await resolvedDeps.getExistingRemote!(uid).catch(() => null));
    if (!existing) {
      throw new Error(t('dating.errProfileNotFound'));
    }

    const nextDiscoverable =
      typeof opts.discoverable === 'boolean' ? opts.discoverable : existing.discoverable;
    const nextPaused = typeof opts.paused === 'boolean' ? opts.paused : existing.paused;
    const nowIso = new Date().toISOString();

    const updated: DatingProfile = {
      ...existing,
      discoverable: nextDiscoverable,
      paused: nextPaused,
      updatedAt: nowIso,
    };

    saveLocalDatingProfile(updated);
    const offline = isOfflineState(resolvedDeps);
    await awaitWriteWithOfflineFallback(
      resolvedDeps.updateRemote!(uid, {
        discoverable: nextDiscoverable,
        paused: nextPaused,
        updatedAt: nowIso,
      }),
      { writeTimeoutMs: options.writeTimeoutMs, offline }
    );
    return updated;
  });
}

async function syncEvaluationsFromFirestore(uid: string): Promise<void> {
  await initFirebase();
  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== uid) return;

  const evalQuery = query(collection(db, 'datingProfiles', uid, 'evaluations'), limit(300));
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  try {
    let snap;
    if (isOnline) {
      try {
        snap = await getDocsFromServer(evalQuery);
      } catch (srvErr) {
        if (isTransientOfflineFirestoreError(srvErr)) {
          snap = await getDocs(evalQuery);
        } else {
          throw srvErr;
        }
      }
    } else {
      snap = await getDocs(evalQuery);
    }
    const localMap = loadLocalEvaluations(uid);
    snap.forEach((d) => {
      const rec = d.data() as DatingEvaluationRecord;
      if (!rec?.targetUid) return;
      const existing = localMap[rec.targetUid];
      if (!existing || String(rec.createdAt || '') > String(existing.createdAt || '')) {
        localMap[rec.targetUid] = rec;
      }
    });
    saveLocalEvaluationsMap(uid, localMap);
  } catch {
    // offline ou sem avaliações ainda — mantém cache local
  }
}

export async function recordDatingEvaluation(
  uid: string,
  targetUid: string,
  decision: DatingEvaluationDecision
): Promise<DatingEvaluationRecord> {
  const record = recordLocalEvaluation(uid, targetUid, decision);
  if (decision === 'blocked') {
    addBlockedUidLocally(uid, targetUid);
  }

  await initFirebase();
  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (db && auth?.currentUser && auth.currentUser.uid === uid) {
    try {
      await setDoc(doc(db, 'datingProfiles', uid, 'evaluations', targetUid), record);
    } catch (err) {
      console.warn('Talk2TM [Dating]: Avaliação salva localmente, sincronizará depois:', err);
    }
  }

  return record;
}

export interface DiscoverDatingScopePageParams {
  countryCode?: string;
  cityKey?: string;
  cursorUpdatedAt?: string;
  pageSize: number;
}

export interface DiscoverDatingDeps {
  fetchScopePage?: (params: DiscoverDatingScopePageParams) => Promise<DatingProfile[]>;
  rankGeoCandidates?: (params: {
    viewerUid: string;
    filters: DatingDiscoveryFilters;
    excludedUids: string[];
    allowWidening: boolean;
    limit: number;
  }) => Promise<RankedGeoCandidateItem[] | null>;
  fetchByUids?: (uids: string[]) => Promise<DatingProfile[]>;
  skipEvaluationSync?: boolean;
}

export async function discoverDatingProfiles(params: {
  viewerProfile?: DatingProfile | null;
  viewerUid?: string;
  filters: DatingDiscoveryFilters;
  cursorUpdatedAt?: string;
  matchedPartnerUids?: ReadonlySet<string>;
  allowExplicitWidening?: boolean;
  deps?: DiscoverDatingDeps;
}): Promise<DatingDiscoveryResult> {
  const { viewerProfile, filters, deps } = params;
  const viewerUid = params.viewerUid || viewerProfile?.uid || '';
  if (!viewerUid) {
    throw new Error(t('dating.errProfileNotFound'));
  }

  const quota = getDailyDiscoveryQuota(viewerUid);

  if (quota.remainingToday <= 0) {
    return {
      candidates: [],
      usedToday: quota.usedToday,
      remainingToday: 0,
      dailyLimit: quota.dailyLimit,
      exhaustedReason: 'daily_limit',
    };
  }

  let fetchScopePage: (scopeParams: DiscoverDatingScopePageParams) => Promise<DatingProfile[]>;
  if (deps?.fetchScopePage) {
    fetchScopePage = deps.fetchScopePage;
  } else {
    await initFirebase();
    const db = getFirebaseDB();
    const auth = getFirebaseAuth();
    if (!db || !auth?.currentUser || auth.currentUser.uid !== viewerUid) {
      throw new Error(t('err.firebaseUnavailable'));
    }

    if (!deps?.skipEvaluationSync) {
      await syncEvaluationsFromFirestore(viewerUid);
    }

    fetchScopePage = async (scopeParams) => {
      const constraints: QueryConstraint[] = [
        where('discoverable', '==', true),
        where('paused', '==', false),
        where('suspended', '==', false),
        where('adultConfirmed', '==', true),
      ];

      if (scopeParams.countryCode) {
        constraints.push(where('countryCode', '==', scopeParams.countryCode));
        if (scopeParams.cityKey) {
          constraints.push(where('cityKey', '==', scopeParams.cityKey));
        }
      }

      constraints.push(orderBy('updatedAt', 'desc'));
      if (scopeParams.cursorUpdatedAt) {
        constraints.push(startAfter(scopeParams.cursorUpdatedAt));
      }
      constraints.push(limit(scopeParams.pageSize));

      const scopeQuery = query(collection(db, 'datingProfiles'), ...constraints);
      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      let snap;
      try {
        if (isOnline) {
          try {
            snap = await getDocsFromServer(scopeQuery);
          } catch (srvErr) {
            if (isTransientOfflineFirestoreError(srvErr)) {
              snap = await getDocs(scopeQuery);
            } else {
              throw srvErr;
            }
          }
        } else {
          snap = await getDocs(scopeQuery);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'datingProfiles');
      }

      if (snap.empty) {
        return [];
      }

      const pageDocs: DatingProfile[] = [];
      snap.forEach((docSnap) => {
        pageDocs.push(docSnap.data() as DatingProfile);
      });
      return pageDocs;
    };
  }

  const refreshedQuota = getDailyDiscoveryQuota(viewerUid);
  if (refreshedQuota.remainingToday <= 0) {
    return {
      candidates: [],
      usedToday: refreshedQuota.usedToday,
      remainingToday: 0,
      dailyLimit: refreshedQuota.dailyLimit,
      exhaustedReason: 'daily_limit',
    };
  }

  const blockedUids = new Set<string>([
    ...loadBlockedUids(viewerUid),
    ...loadLocalBlockedUids(viewerUid),
  ]);
  const matchedPartnerUids = new Set<string>(params.matchedPartnerUids || []);
  for (const m of loadLocalDatingMatches(viewerUid)) {
    if (m.participantA === viewerUid && m.participantB) {
      matchedPartnerUids.add(m.participantB);
    } else if (m.participantB === viewerUid && m.participantA) {
      matchedPartnerUids.add(m.participantA);
    }
  }

  const pool: DatingProfile[] = [];
  const seenPoolUids = new Set<string>();
  const filterCityKey = normalizeCityKey(filters.city);
  const viewerScope = {
    uid: viewerUid,
    gender: viewerProfile?.gender,
    age: viewerProfile?.age,
    cityKey: viewerProfile?.cityKey,
    countryCode: viewerProfile?.countryCode,
    intent: viewerProfile?.intent,
    blockedUids,
    evaluatedUids: refreshedQuota.evaluatedUids,
    evaluationsByUid: refreshedQuota.evaluationsByUid,
    matchedPartnerUids,
    dayKey: refreshedQuota.dayKey,
  };
  const recycleOpts = { allowRecycleEvaluated: true };

  // 0. Ranking server-side em Postgres/Supabase (FEAT-DAT-GEO-01) — evita scan de 75 docs no Firestore.
  // Cai automaticamente para o scan paginado Firestore se offline, não configurado ou sem resultados.
  const shouldTryGeoServer =
    Boolean(deps?.rankGeoCandidates) ||
    (!deps?.fetchScopePage && !params.cursorUpdatedAt && (typeof navigator === 'undefined' || navigator.onLine !== false));
  if (shouldTryGeoServer) {
    const excludedUids = Array.from(
      new Set<string>([
        viewerUid,
        ...blockedUids,
        ...matchedPartnerUids,
        ...Object.keys(refreshedQuota.evaluationsByUid || {}),
      ])
    ).slice(0, 500);
    const rankFn =
      deps?.rankGeoCandidates ??
      ((geoParams) => discoverRankedUidsViaSupabase(geoParams));
    const geoRanked = await rankFn({
      viewerUid,
      filters,
      excludedUids,
      allowWidening: params.allowExplicitWidening === true,
      limit: Math.min(25, Math.max(refreshedQuota.remainingToday * 3, 10)),
    }).catch(() => null);

    if (geoRanked && geoRanked.length > 0) {
      const bandByUid = new Map<string, DatingProfile['proximityBand']>();
      const rankedUids: string[] = [];
      for (const item of geoRanked) {
        if (!item?.uid || blockedUids.has(item.uid) || matchedPartnerUids.has(item.uid)) continue;
        bandByUid.set(item.uid, item.proximityBand);
        rankedUids.push(item.uid);
      }
      if (rankedUids.length > 0) {
        let fetchedDocs: DatingProfile[] = [];
        if (deps?.fetchByUids) {
          fetchedDocs = await deps.fetchByUids(rankedUids);
        } else {
          const db = getFirebaseDB();
          if (db) {
            const snaps = await Promise.all(
              rankedUids.slice(0, 25).map((targetUid) =>
                getDoc(doc(db, 'datingProfiles', targetUid)).catch(() => null)
              )
            );
            fetchedDocs = snaps
              .filter((s): s is NonNullable<typeof s> => Boolean(s && s.exists()))
              .map((s) => s.data() as DatingProfile);
          }
        }
        const docByUid = new Map<string, DatingProfile>();
        for (const p of fetchedDocs) {
          if (p?.uid && isDiscoveryCandidateCollectible(p, viewerScope, recycleOpts)) {
            docByUid.set(p.uid, { ...p, proximityBand: bandByUid.get(p.uid) });
          }
        }
        const hydrated = rankedUids
          .map((u) => docByUid.get(u))
          .filter((p): p is DatingProfile => Boolean(p))
          .slice(0, refreshedQuota.remainingToday);

        if (hydrated.length > 0) {
          for (const item of hydrated) {
            if (shouldDisplayCandidatePhoto(item)) {
              cacheCandidatePhotoUrl(item.uid, item.photoUrl);
            }
            const existingEval = refreshedQuota.evaluationsByUid[item.uid];
            if (existingEval && (existingEval.decision === 'pass' || existingEval.decision === 'seen')) {
              savePassedCandidateSnapshot(viewerUid, item);
            }
          }
          return {
            candidates: hydrated,
            usedToday: refreshedQuota.usedToday,
            remainingToday: refreshedQuota.remainingToday,
            dailyLimit: refreshedQuota.dailyLimit,
            nextCursorUpdatedAt: hydrated[hydrated.length - 1]?.updatedAt,
          };
        }
      }
    }
  }

  let lastCursor: string | undefined;

  const scanScope = async (scope: {
    countryCode?: string;
    cityKey?: string;
    initialCursor?: string;
    stopWhenExactWithPhoto: boolean;
    maxPages?: number;
  }): Promise<void> => {
    let stageCursor = scope.initialCursor;
    const maxPages = scope.maxPages ?? DATING_MAX_PAGES_PER_DISCOVERY;
    for (let page = 0; page < maxPages; page++) {
      const pageDocs = await fetchScopePage({
        countryCode: scope.countryCode,
        cityKey: scope.cityKey,
        cursorUpdatedAt: stageCursor,
        pageSize: DATING_FETCH_PAGE_SIZE,
      });

      if (pageDocs.length === 0) {
        stageCursor = undefined;
        break;
      }

      stageCursor = pageDocs[pageDocs.length - 1]?.updatedAt;

      for (const item of pageDocs) {
        if (!item?.uid || seenPoolUids.has(item.uid)) continue;
        if (isDiscoveryCandidateCollectible(item, viewerScope, recycleOpts)) {
          seenPoolUids.add(item.uid);
          pool.push(item);
        }
      }

      const readyFreshCount = scope.stopWhenExactWithPhoto
        ? pool.filter(
            (item) =>
              getDiscoveryRecycleTier(item.uid, viewerScope, recycleOpts) === 0 &&
              isExactDiscoveryMatch(item, viewerScope, filters, recycleOpts) &&
              shouldDisplayCandidatePhoto(item)
          ).length
        : pool.filter(
            (item) =>
              getDiscoveryRecycleTier(item.uid, viewerScope, recycleOpts) === 0 &&
              shouldDisplayCandidatePhoto(item)
          ).length;

      if (
        readyFreshCount >= refreshedQuota.remainingToday ||
        pageDocs.length < DATING_FETCH_PAGE_SIZE
      ) {
        break;
      }
    }
    lastCursor = stageCursor;
  };

  // 1. Consulta estritamente o escopo pedido pelos filtros ativos (sem alargamento silencioso)
  if (filters.countryCode) {
    await scanScope({
      countryCode: filters.countryCode,
      cityKey: filterCityKey || undefined,
      initialCursor: params.cursorUpdatedAt,
      stopWhenExactWithPhoto: true,
      maxPages: DATING_MAX_PAGES_PER_DISCOVERY,
    });
  } else {
    await scanScope({
      initialCursor: params.cursorUpdatedAt,
      stopWhenExactWithPhoto: true,
      maxPages: DATING_MAX_PAGES_PER_DISCOVERY,
    });
  }

  // 2. Alargamento país/plataforma ocorre apenas quando solicitado explicitamente pelo utilizador
  if (params.allowExplicitWidening === true) {
    const freshAfterStage1Count = pool.filter(
      (item) => getDiscoveryRecycleTier(item.uid, viewerScope, recycleOpts) === 0
    ).length;
    if (filters.countryCode && filterCityKey && freshAfterStage1Count < refreshedQuota.remainingToday) {
      await scanScope({
        countryCode: filters.countryCode,
        stopWhenExactWithPhoto: false,
        maxPages: 2,
      });
    }

    const freshPoolCount = pool.filter(
      (item) => getDiscoveryRecycleTier(item.uid, viewerScope, recycleOpts) === 0
    ).length;
    if (filters.countryCode && freshPoolCount < refreshedQuota.remainingToday) {
      await scanScope({
        stopWhenExactWithPhoto: false,
        maxPages: 2,
      });
    }
  }

  const collected = rankDiscoveryCandidatesWithFallback({
    rawCandidates: pool,
    viewer: viewerScope,
    filters,
    remainingToday: refreshedQuota.remainingToday,
    allowRecycleEvaluated: true,
    allowBroadFallback: params.allowExplicitWidening === true,
  });

  for (const item of collected) {
    if (shouldDisplayCandidatePhoto(item)) {
      cacheCandidatePhotoUrl(item.uid, item.photoUrl);
    }
    const existingEval = refreshedQuota.evaluationsByUid[item.uid];
    if (existingEval && (existingEval.decision === 'pass' || existingEval.decision === 'seen')) {
      savePassedCandidateSnapshot(viewerUid, item);
    }
  }

  return {
    candidates: collected,
    usedToday: refreshedQuota.usedToday,
    remainingToday: refreshedQuota.remainingToday,
    dailyLimit: refreshedQuota.dailyLimit,
    exhaustedReason: collected.length === 0 ? 'no_matches' : undefined,
    nextCursorUpdatedAt: lastCursor,
  };
}

// ====================================================================
// FASE 2: INTERESSE SECRETO (LIKE), MATCH RECÍPROCO & DESFAZER MATCH
// ====================================================================

export function buildDatingLikeId(fromUid: string, toUid: string): string {
  return `${fromUid.trim()}_${toUid.trim()}`;
}

export function buildDatingMatchId(uid1: string, uid2: string): string {
  const sorted = [uid1.trim(), uid2.trim()].sort();
  return `match_${sorted[0]}_${sorted[1]}`;
}

export function buildDatingMatchPayload(params: {
  viewerProfile: DatingProfile;
  candidate: DatingProfile;
  nowIso?: string;
}): { match: DatingMatch; conversation: Conversation } {
  const { viewerProfile, candidate } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const isViewerA = viewerProfile.uid < candidate.uid;
  const first = isViewerA ? viewerProfile : candidate;
  const second = isViewerA ? candidate : viewerProfile;

  const matchId = buildDatingMatchId(first.uid, second.uid);
  const conversationId = buildUidConversationId(first.uid, second.uid);

  const match: DatingMatch = {
    matchId,
    conversationId,
    participantA: first.uid,
    participantB: second.uid,
    talk2tmIdA: first.talk2tmId,
    talk2tmIdB: second.talk2tmId,
    displayNameA: first.displayName,
    displayNameB: second.displayName,
    matchedByUid: viewerProfile.uid,
    status: 'matched',
    seenByA: first.uid === viewerProfile.uid,
    seenByB: second.uid === viewerProfile.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const conversation: Conversation = {
    conversationId,
    participantA: first.uid,
    participantB: second.uid,
    talk2tmIdA: first.talk2tmId,
    talk2tmIdB: second.talk2tmId,
    displayNameA: first.displayName,
    displayNameB: second.displayName,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastReadA: null,
    lastReadB: null,
  };

  return { match, conversation };
}

export function filterActiveDatingMatches(matches: DatingMatch[], myUid: string): DatingMatch[] {
  return matches
    .filter(
      (m) =>
        m.status === 'matched' &&
        (m.participantA === myUid || m.participantB === myUid)
    )
    .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
}

export function getUnseenDatingMatches(matches: DatingMatch[], myUid: string): DatingMatch[] {
  return filterActiveDatingMatches(matches, myUid).filter((m) =>
    m.participantA === myUid ? !m.seenByA : !m.seenByB
  );
}

export function getUnmatchedConversationIds(matches: DatingMatch[]): Set<string> {
  const ids = new Set<string>();
  for (const m of matches) {
    if (m.status === 'unmatched' && m.conversationId) {
      ids.add(m.conversationId);
    }
  }
  return ids;
}

export function getDatingMatchPartner(
  match: DatingMatch,
  myUid: string
): { uid: string; talk2tmId: string; displayName: string } {
  const isA = match.participantA === myUid;
  return {
    uid: isA ? match.participantB : match.participantA,
    talk2tmId: isA ? match.talk2tmIdB : match.talk2tmIdA,
    displayName: isA ? match.displayNameB : match.displayNameA,
  };
}

export function saveLocalDatingMatches(uid: string, matches: DatingMatch[]): void {
  if (!uid) return;
  writeStorageItem(`${DATING_MATCHES_CACHE_PREFIX}${uid}`, JSON.stringify(matches));
}

export function loadLocalDatingMatches(uid: string): DatingMatch[] {
  if (!uid) return [];
  const raw = readStorageItem(`${DATING_MATCHES_CACHE_PREFIX}${uid}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DatingMatch[]) : [];
  } catch {
    return [];
  }
}

function upsertLocalDatingMatchRecord(uid: string, match: DatingMatch): void {
  const existing = loadLocalDatingMatches(uid);
  const idx = existing.findIndex((m) => m.matchId === match.matchId);
  if (idx >= 0) {
    existing[idx] = match;
  } else {
    existing.unshift(match);
  }
  saveLocalDatingMatches(uid, existing);
}

export async function ensureConversationForDatingMatch(match: DatingMatch): Promise<Conversation> {
  await initFirebase();
  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || !isAuthValidAndNonAnonymous()) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  const convRef = doc(db, 'conversations', match.conversationId);
  const existing = await getDoc(convRef).catch(() => null);
  if (existing?.exists()) {
    return existing.data() as Conversation;
  }

  const nowIso = new Date().toISOString();
  const conv: Conversation = {
    conversationId: match.conversationId,
    participantA: match.participantA,
    participantB: match.participantB,
    talk2tmIdA: match.talk2tmIdA,
    talk2tmIdB: match.talk2tmIdB,
    displayNameA: match.displayNameA,
    displayNameB: match.displayNameB,
    createdAt: match.createdAt || nowIso,
    updatedAt: nowIso,
    lastReadA: null,
    lastReadB: null,
  };

  try {
    await setDoc(convRef, conv);
    return conv;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${match.conversationId}`);
  }
}

export async function sendSecretDatingLike(params: {
  viewerProfile: DatingProfile;
  candidate: DatingProfile;
}): Promise<DatingLikeResult> {
  const { viewerProfile, candidate } = params;
  if (!viewerProfile?.uid || !candidate?.uid || viewerProfile.uid === candidate.uid) {
    throw new Error(t('dating.errProfileInvalid'));
  }

  await initFirebase();
  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== viewerProfile.uid) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  if (isLocallyBlockedPair(viewerProfile.uid, candidate.uid)) {
    throw new Error(t('safety.errBlockedInteraction'));
  }

  try {
    const [b1, b2] = await Promise.all([
      getDoc(doc(db, 'userBlocks', `${viewerProfile.uid}_${candidate.uid}`)),
      getDoc(doc(db, 'userBlocks', `${candidate.uid}_${viewerProfile.uid}`)),
    ]);
    if (b1.exists() || b2.exists()) {
      addBlockedUidLocally(viewerProfile.uid, candidate.uid);
      throw new Error(t('safety.errBlockedInteraction'));
    }
  } catch (err) {
    if (err instanceof Error && err.message === t('safety.errBlockedInteraction')) {
      throw err;
    }
  }

  const nowIso = new Date().toISOString();
  const likeId = buildDatingLikeId(viewerProfile.uid, candidate.uid);
  const like: DatingLike = {
    likeId,
    fromUid: viewerProfile.uid,
    toUid: candidate.uid,
    fromTalk2tmId: viewerProfile.talk2tmId,
    fromDisplayName: viewerProfile.displayName,
    createdAt: nowIso,
  };

  const likeRef = doc(db, 'datingLikes', likeId);
  try {
    const existingLike = await getDoc(likeRef).catch(() => null);
    if (!existingLike?.exists()) {
      const currentLimits = await fetchSyncedRateLimitState(viewerProfile.uid);
      const nextLimits = buildNextDailyRateLimitState(currentLimits, 'like');

      const likeBatch = writeBatch(db);
      likeBatch.set(doc(db, 'userRateLimits', viewerProfile.uid), nextLimits);
      likeBatch.set(likeRef, like);
      await likeBatch.commit();
      saveLocalRateLimitState(nextLimits);
    }
  } catch (err) {
    if (err instanceof Error && err.message === t('safety.errRateLimitLikes')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, `datingLikes/${likeId}`);
  }

  // Regista avaliação local + Firestore para respeitar quota de 5/dia e exclusão
  await recordDatingEvaluation(viewerProfile.uid, candidate.uid, 'like');

  // 3. Verifica silenciosamente se existe Like recíproco (só funciona após Like próprio)
  const reciprocalId = buildDatingLikeId(candidate.uid, viewerProfile.uid);
  let hasReciprocalLike = false;
  try {
    const recSnap = await getDoc(doc(db, 'datingLikes', reciprocalId));
    hasReciprocalLike = recSnap.exists();
  } catch {
    // permission-denied quando o outro lado ainda não curtiu -> interesse permanece secreto
    hasReciprocalLike = false;
  }

  if (!hasReciprocalLike) {
    return { matched: false, like };
  }

  // 4. Reciprocidade confirmada -> cria Match e conversa bilateral automática
  const matchId = buildDatingMatchId(viewerProfile.uid, candidate.uid);
  const matchRef = doc(db, 'datingMatches', matchId);
  const existingMatchSnap = await getDoc(matchRef).catch(() => null);

  if (existingMatchSnap?.exists()) {
    const existingMatch = existingMatchSnap.data() as DatingMatch;
    if (existingMatch.status === 'unmatched') {
      return { matched: false, like };
    }
    const conversation = await ensureConversationForDatingMatch(existingMatch);
    upsertLocalDatingMatchRecord(viewerProfile.uid, existingMatch);
    return { matched: true, like, match: existingMatch, conversation };
  }

  const { match, conversation } = buildDatingMatchPayload({
    viewerProfile,
    candidate,
    nowIso,
  });
  const convRef = doc(db, 'conversations', conversation.conversationId);
  const existingConvSnap = await getDoc(convRef).catch(() => null);

  try {
    if (existingConvSnap?.exists()) {
      await setDoc(matchRef, match);
      upsertLocalDatingMatchRecord(viewerProfile.uid, match);
      return {
        matched: true,
        like,
        match,
        conversation: existingConvSnap.data() as Conversation,
      };
    }

    const batch = writeBatch(db);
    batch.set(matchRef, match);
    batch.set(convRef, conversation);
    await batch.commit();
    upsertLocalDatingMatchRecord(viewerProfile.uid, match);
    return { matched: true, like, match, conversation };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `datingMatches/${matchId}`);
  }
}

export async function markDatingMatchSeen(
  match: DatingMatch,
  myUid: string
): Promise<DatingMatch | null> {
  if (match.status !== 'matched') return match;
  const isA = match.participantA === myUid;
  const isB = match.participantB === myUid;
  if (!isA && !isB) return null;
  if ((isA && match.seenByA) || (isB && match.seenByB)) return match;

  await initFirebase();
  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== myUid) {
    return match;
  }

  const nowIso = new Date().toISOString();
  const updated: DatingMatch = {
    ...match,
    seenByA: isA ? true : match.seenByA,
    seenByB: isB ? true : match.seenByB,
    updatedAt: nowIso,
  };

  try {
    await updateDoc(doc(db, 'datingMatches', match.matchId), {
      ...(isA ? { seenByA: true } : { seenByB: true }),
      updatedAt: nowIso,
    });
    upsertLocalDatingMatchRecord(myUid, updated);
    return updated;
  } catch (err) {
    console.warn('Talk2TM [Dating]: Não foi possível marcar Match como visto:', err);
    return match;
  }
}

export async function unmatchDatingConnection(
  matchId: string,
  myUid: string
): Promise<DatingMatch> {
  await initFirebase();
  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== myUid) {
    throw new Error(t('err.firebaseUnavailable'));
  }

  const nowIso = new Date().toISOString();
  const matchRef = doc(db, 'datingMatches', matchId);
  try {
    const snap = await getDoc(matchRef);
    if (!snap.exists()) {
      throw new Error(t('dating.errProfileInvalid'));
    }
    const current = snap.data() as DatingMatch;
    if (current.status === 'unmatched') {
      upsertLocalDatingMatchRecord(myUid, current);
      return current;
    }
    await updateDoc(matchRef, {
      status: 'unmatched',
      unmatchedByUid: myUid,
      unmatchedAt: nowIso,
      updatedAt: nowIso,
    });
    const updated: DatingMatch = {
      ...current,
      status: 'unmatched',
      unmatchedByUid: myUid,
      unmatchedAt: nowIso,
      updatedAt: nowIso,
    };
    upsertLocalDatingMatchRecord(myUid, updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `datingMatches/${matchId}`);
  }
}

export function subscribeToDatingMatches(
  myUid: string,
  onUpdate: (matches: DatingMatch[]) => void
): Unsubscribe | null {
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous() || !myUid) return null;

  const mapA = new Map<string, DatingMatch>();
  const mapB = new Map<string, DatingMatch>();

  const emitMerged = () => {
    const merged = new Map<string, DatingMatch>();
    mapA.forEach((v, k) => merged.set(k, v));
    mapB.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values()).sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
    saveLocalDatingMatches(myUid, list);
    onUpdate(list);
  };

  const unsubA = onSnapshot(
    query(collection(db, 'datingMatches'), where('participantA', '==', myUid)),
    (snap) => {
      mapA.clear();
      snap.forEach((d) => {
        const m = d.data() as DatingMatch;
        mapA.set(m.matchId || d.id, m);
      });
      emitMerged();
    },
    (err) => console.warn('Erro ao ouvir datingMatches (A):', err)
  );

  const unsubB = onSnapshot(
    query(collection(db, 'datingMatches'), where('participantB', '==', myUid)),
    (snap) => {
      mapB.clear();
      snap.forEach((d) => {
        const m = d.data() as DatingMatch;
        mapB.set(m.matchId || d.id, m);
      });
      emitMerged();
    },
    (err) => console.warn('Erro ao ouvir datingMatches (B):', err)
  );

  return () => {
    unsubA();
    unsubB();
  };
}

export function subscribeToDatingMatchById(
  matchId: string,
  onUpdate: (match: DatingMatch | null) => void
): Unsubscribe | null {
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous() || !matchId) return null;
  return onSnapshot(
    doc(db, 'datingMatches', matchId),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as DatingMatch) : null);
    },
    (err) => console.warn('Erro ao ouvir status do Match:', err)
  );
}

const MATCH_CHAT_STARTED_PREFIX = 'talk2tm_match_chat_started_';

export async function markDatingMatchChatStarted(params: {
  conversationId: string;
  myUid: string;
  participantA?: string | null;
  participantB?: string | null;
}): Promise<void> {
  const conversationId = (params.conversationId || '').trim();
  const myUid = (params.myUid || '').trim();
  if (!conversationId || !conversationId.startsWith('conv_') || !myUid) return;

  const cacheKey = `${MATCH_CHAT_STARTED_PREFIX}${conversationId}`;
  if (readStorageItem(cacheKey) === '1') return;

  const localMatch = loadLocalDatingMatches(myUid).find((m) => m.conversationId === conversationId);
  if (localMatch?.chatStarted === true) {
    writeStorageItem(cacheKey, '1');
    return;
  }

  let matchId = localMatch?.matchId || '';
  if (!matchId && params.participantA && params.participantB) {
    matchId = buildDatingMatchId(params.participantA, params.participantB);
  }
  if (!matchId) {
    const rest = conversationId.slice('conv_'.length);
    matchId = `match_${rest}`;
  }

  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== myUid || !isAuthValidAndNonAnonymous()) {
    return;
  }

  try {
    const matchRef = doc(db, 'datingMatches', matchId);
    const snap = await getDoc(matchRef);
    if (!snap.exists()) {
      // Conversa direta sem origem em Match Dating -> evita leituras futuras
      writeStorageItem(cacheKey, '1');
      return;
    }
    const matchData = snap.data() as DatingMatch;
    if (matchData.status !== 'matched') {
      return;
    }
    if (matchData.chatStarted === true) {
      writeStorageItem(cacheKey, '1');
      upsertLocalDatingMatchRecord(myUid, matchData);
      return;
    }

    const nowIso = new Date().toISOString();
    await updateDoc(matchRef, {
      chatStarted: true,
      chatStartedAt: nowIso,
      updatedAt: nowIso,
    });
    writeStorageItem(cacheKey, '1');
    upsertLocalDatingMatchRecord(myUid, {
      ...matchData,
      chatStarted: true,
      chatStartedAt: nowIso,
      updatedAt: nowIso,
    });
  } catch (err) {
    console.debug('Talk2TM [Dating]: Não foi possível marcar início de conversa no Match:', err);
  }
}

export function buildWizardDatingProfileInput(params: {
  displayName: string;
  age?: number;
  adultConfirmed?: boolean;
  gender?: DatingGender;
  seeking?: DatingSeeking;
  countryCode?: string;
  city?: string;
  bio?: string;
  intent?: DatingIntent;
}): DatingProfileInput | null {
  const ageNum = Number(params.age);
  if (!Number.isInteger(ageNum) || ageNum < DATING_MIN_AGE || ageNum > DATING_MAX_AGE) {
    return null;
  }
  if (params.adultConfirmed !== true) {
    return null;
  }
  if (!isValidGender(params.gender) || !isValidSeeking(params.seeking)) {
    return null;
  }
  const countryCode = normalizeDatingCountryCode(params.countryCode || '');
  const city = normalizeCityName(params.city || '');
  if (!countryCode || !city || !normalizeCityKey(city)) {
    return null;
  }
  const cleanName = sanitizeName(params.displayName || '') || 'Talk2TM';
  const cleanBio =
    sanitizeDatingBio(params.bio || '') || t('dating.defaultBio');
  const intent: DatingIntent = isValidIntent(params.intent) ? params.intent : 'meet_people';
  return {
    displayName: cleanName,
    age: ageNum,
    gender: params.gender,
    seeking: params.seeking,
    countryCode,
    city,
    bio: cleanBio,
    intent,
    adultConfirmed: true,
    termsAccepted: true,
    discoverable: true,
    paused: false,
  };
}

export function canCreateRemoteDatingProfileFromWizardState(params: {
  displayName: string;
  age?: number;
  adultConfirmed?: boolean;
  gender?: DatingGender;
  seeking?: DatingSeeking;
  countryCode?: string;
  city?: string;
}): boolean {
  const candidate = buildWizardDatingProfileInput(params);
  if (!candidate) return false;
  return validateDatingProfileInput(candidate).valid;
}

export const DATING_GHOST_WARNING_HOURS = 24;
export const DATING_GHOST_STALE_HOURS = 72;

export type DatingMatchStalenessLevel = 'active' | 'fresh' | 'waiting' | 'stale';

export interface DatingMatchStalenessInfo {
  level: DatingMatchStalenessLevel;
  hoursElapsed: number;
}

/**
 * Avalia no cliente há quanto tempo um match permanece sem conversa iniciada
 * (`chatStarted !== true`), reutilizando `createdAt`/`updatedAt` já existentes.
 */
export function computeDatingMatchStaleness(
  match: Pick<DatingMatch, 'chatStarted' | 'createdAt' | 'updatedAt'>,
  nowMs: number = Date.now()
): DatingMatchStalenessInfo {
  if (match.chatStarted === true) {
    return { level: 'active', hoursElapsed: 0 };
  }
  const refMs = Date.parse(match.createdAt || match.updatedAt || '');
  if (!Number.isFinite(refMs)) {
    return { level: 'fresh', hoursElapsed: 0 };
  }
  const hoursElapsed = Math.max(0, (nowMs - refMs) / 3_600_000);
  if (hoursElapsed >= DATING_GHOST_STALE_HOURS) {
    return { level: 'stale', hoursElapsed };
  }
  if (hoursElapsed >= DATING_GHOST_WARNING_HOURS) {
    return { level: 'waiting', hoursElapsed };
  }
  return { level: 'fresh', hoursElapsed };
}

export function loadArchivedMatchIds(uid: string): Set<string> {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return new Set();
  const raw = readStorageItem(`${DATING_ARCHIVED_MATCHES_CACHE_PREFIX}${cleanUid}`);
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0));
  } catch {
    return new Set();
  }
}

export function archiveMatchLocally(uid: string, matchId: string): Set<string> {
  const cleanUid = (uid || '').trim();
  const cleanMatchId = (matchId || '').trim();
  const set = loadArchivedMatchIds(cleanUid);
  if (!cleanUid || !cleanMatchId) return set;
  set.add(cleanMatchId);
  writeStorageItem(
    `${DATING_ARCHIVED_MATCHES_CACHE_PREFIX}${cleanUid}`,
    JSON.stringify(Array.from(set))
  );
  return set;
}

export function unarchiveMatchLocally(uid: string, matchId: string): Set<string> {
  const cleanUid = (uid || '').trim();
  const cleanMatchId = (matchId || '').trim();
  const set = loadArchivedMatchIds(cleanUid);
  if (!cleanUid || !cleanMatchId) return set;
  if (set.delete(cleanMatchId)) {
    writeStorageItem(
      `${DATING_ARCHIVED_MATCHES_CACHE_PREFIX}${cleanUid}`,
      JSON.stringify(Array.from(set))
    );
  }
  return set;
}

