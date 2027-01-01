import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getCurrentAuthUser, getFirebaseDB, initFirebase, isAuthValidAndNonAnonymous } from './firebase/firestore';
import {
  AccountVisibilityLevel,
  DatingIntent,
  DatingInterestTag,
  DatingPhotoStatus,
  DatingProfile,
  DatingPromptQuestionId,
  ExplorableProfileTarget,
  PublicDirectoryEntry,
  UsernameDirectoryEntry,
  UserPrivacySettings,
} from './types';
import {
  isConfirmedNonHumanAccount,
  normalizeCandidatePhotoUrl,
  normalizeDatingInterests,
  normalizeDatingPrompts,
  sanitizeVisibleDatingBio,
} from './dating';

export const PUBLIC_NOTE_MAX_LENGTH = 100;
const EXPLORABLE_PROFILE_CACHE_TTL_MS = 120_000;
const PRIVACY_STORAGE_PREFIX = 'talk2tm_privacy_v1_';
const memoryPrivacyCache = new Map<string, UserPrivacySettings>();

function sanitizePublicNote(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, PUBLIC_NOTE_MAX_LENGTH);
}

export function getDefaultUserPrivacy(uid: string): UserPrivacySettings {
  const now = new Date().toISOString();
  return {
    uid,
    visibility: 'public',
    showUsername: true,
    showPhoto: false,
    publicNote: '',
    updatedAt: now,
  };
}

function normalizeVisibilityLevel(
  value: unknown,
  fallback: AccountVisibilityLevel = 'public'
): AccountVisibilityLevel {
  if (value === 'public' || value === 'username' || value === 'private') {
    return value;
  }
  return fallback;
}

export function normalizeUserPrivacySettings(
  uid: string,
  raw?: Partial<UserPrivacySettings> | null
): UserPrivacySettings {
  const defaults = getDefaultUserPrivacy(uid);
  return {
    uid,
    visibility: normalizeVisibilityLevel(raw?.visibility, defaults.visibility),
    showUsername: raw?.showUsername !== undefined ? Boolean(raw.showUsername) : defaults.showUsername,
    showPhoto: raw?.showPhoto !== undefined ? Boolean(raw.showPhoto) : defaults.showPhoto,
    publicNote: sanitizePublicNote(raw?.publicNote),
    updatedAt:
      typeof raw?.updatedAt === 'string' && raw.updatedAt.trim().length > 0
        ? raw.updatedAt.trim().slice(0, 64)
        : defaults.updatedAt,
  };
}

export function buildPublicDirectoryEntryPayload(params: {
  uid: string;
  talk2tmId: string;
  displayName: string;
  username?: string;
  photoUrl?: string | null;
  privacy: UserPrivacySettings;
  nowIso?: string;
}): PublicDirectoryEntry | null {
  if (!params.uid || !params.talk2tmId) {
    return null;
  }
  if (params.privacy.visibility !== 'public') {
    return null;
  }

  const safeName = String(params.displayName || '').trim().slice(0, 30);
  if (!safeName) return null;

  const cleanUsername = params.privacy.showUsername
    ? String(params.username || '').trim().slice(0, 30)
    : '';
  const cleanPhoto =
    params.privacy.showPhoto &&
    typeof params.photoUrl === 'string' &&
    params.photoUrl.trim().length >= 12 &&
    params.photoUrl.trim().length <= 700 &&
    /^https:\/\//i.test(params.photoUrl.trim())
      ? params.photoUrl.trim()
      : null;
  const cleanNote = sanitizePublicNote(params.privacy.publicNote);
  const updatedAt = params.nowIso || new Date().toISOString();

  const payload: PublicDirectoryEntry = {
    uid: params.uid,
    talk2tmId: params.talk2tmId,
    displayName: safeName,
    photoUrl: cleanPhoto,
    publicNote: cleanNote || '',
    visibility: 'public',
    active: true,
    updatedAt,
  };

  if (cleanUsername && cleanUsername.length >= 3) {
    payload.username = cleanUsername;
  }

  return payload;
}

export function loadLocalCachedUserPrivacy(uid: string): UserPrivacySettings | null {
  if (!uid) return null;
  const mem = memoryPrivacyCache.get(uid);
  if (mem) return mem;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${PRIVACY_STORAGE_PREFIX}${uid}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<UserPrivacySettings>;
      const normalized = normalizeUserPrivacySettings(uid, parsed);
      memoryPrivacyCache.set(uid, normalized);
      return normalized;
    }
  } catch {
    // noop
  }
  return null;
}

export function saveLocalCachedUserPrivacy(settings: UserPrivacySettings): UserPrivacySettings {
  const normalized = normalizeUserPrivacySettings(settings.uid, settings);
  memoryPrivacyCache.set(normalized.uid, normalized);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${PRIVACY_STORAGE_PREFIX}${normalized.uid}`, JSON.stringify(normalized));
    }
  } catch {
    // noop
  }
  return normalized;
}

export function clearLocalCachedUserPrivacy(uid: string): void {
  if (!uid) return;
  memoryPrivacyCache.delete(uid);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${PRIVACY_STORAGE_PREFIX}${uid}`);
    }
  } catch {
    // noop
  }
}

export function clearPrivacyMemoryForTests(): void {
  memoryPrivacyCache.clear();
}

export async function loadUserPrivacySettings(uid: string): Promise<UserPrivacySettings> {
  if (!uid) return getDefaultUserPrivacy('');

  const localCached = loadLocalCachedUserPrivacy(uid);
  await initFirebase();
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous() || getCurrentAuthUser()?.uid !== uid) {
    return localCached || getDefaultUserPrivacy(uid);
  }

  try {
    const snap = await Promise.race([
      getDoc(doc(db, 'userPrivacy', uid)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (snap && snap.exists()) {
      const normalized = normalizeUserPrivacySettings(uid, snap.data() as Partial<UserPrivacySettings>);
      return saveLocalCachedUserPrivacy(normalized);
    }
  } catch {
    // Fallback local
  }

  return localCached || getDefaultUserPrivacy(uid);
}

async function resolveApprovedOwnPhotoUrl(
  uid: string,
  explicitPhotoUrl?: string | null,
  explicitPhotoStatus?: DatingPhotoStatus | null
): Promise<string | null> {
  if (explicitPhotoStatus && explicitPhotoStatus !== 'approved') {
    return null;
  }
  if (
    typeof explicitPhotoUrl === 'string' &&
    normalizeCandidatePhotoUrl(explicitPhotoUrl) !== null
  ) {
    return explicitPhotoStatus === 'approved' ? explicitPhotoUrl.trim() : null;
  }
  if (explicitPhotoUrl === null) {
    return null;
  }
  const db = getFirebaseDB();
  if (!db) return null;
  try {
    const snap = await Promise.race([
      getDoc(doc(db, 'datingProfiles', uid)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1800)),
    ]);
    if (snap && snap.exists()) {
      const prof = snap.data() as DatingProfile;
      if (
        prof.photoUrl &&
        typeof prof.photoUrl === 'string' &&
        normalizeCandidatePhotoUrl(prof.photoUrl) !== null &&
        prof.photoStatus === 'approved'
      ) {
        return prof.photoUrl;
      }
    }
  } catch {
    // noop
  }
  return null;
}

export async function saveAndSyncUserPrivacy(params: {
  uid: string;
  talk2tmId: string;
  displayName: string;
  username?: string;
  privacy: Partial<UserPrivacySettings>;
  approvedPhotoUrl?: string | null;
  approvedPhotoStatus?: DatingPhotoStatus | null;
}): Promise<UserPrivacySettings> {
  const nowIso = new Date().toISOString();
  const cleanPrivacy = normalizeUserPrivacySettings(params.uid, {
    ...params.privacy,
    uid: params.uid,
    updatedAt: nowIso,
  });
  saveLocalCachedUserPrivacy(cleanPrivacy);

  await initFirebase();
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous() || getCurrentAuthUser()?.uid !== params.uid) {
    return cleanPrivacy;
  }

  const firestorePrivacyDoc: UserPrivacySettings = {
    uid: params.uid,
    visibility: cleanPrivacy.visibility,
    showUsername: cleanPrivacy.showUsername,
    showPhoto: cleanPrivacy.showPhoto,
    publicNote: cleanPrivacy.publicNote || '',
    updatedAt: nowIso,
  };

  await setDoc(doc(db, 'userPrivacy', params.uid), firestorePrivacyDoc);

  const cleanUsernameLower = (params.username || '').trim().toLowerCase();
  if (cleanUsernameLower && /^[a-z0-9._]{3,30}$/.test(cleanUsernameLower)) {
    await updateDoc(doc(db, 'usernames', cleanUsernameLower), {
      visibility: cleanPrivacy.visibility,
    }).catch(() => {});
  }

  const dirRef = doc(db, 'publicDirectory', params.uid);
  if (cleanPrivacy.visibility === 'public' && params.talk2tmId) {
    const photoUrl = cleanPrivacy.showPhoto
      ? await resolveApprovedOwnPhotoUrl(
          params.uid,
          params.approvedPhotoUrl,
          params.approvedPhotoStatus
        )
      : null;
    const dirPayload = buildPublicDirectoryEntryPayload({
      uid: params.uid,
      talk2tmId: params.talk2tmId,
      displayName: params.displayName,
      username: params.username,
      photoUrl,
      privacy: cleanPrivacy,
      nowIso,
    });
    if (dirPayload) {
      await setDoc(dirRef, dirPayload);
    }
  } else {
    await deleteDoc(dirRef).catch(() => {});
  }

  return cleanPrivacy;
}

/**
 * Garante em segundo plano que contas antigas sem definição de limite explícita
 * apareçam no diretório público ('public' por predefinição, sem foto exposta) e que contas privadas permaneçam ocultas.
 */
export async function ensureInitialPublicDirectorySync(params: {
  uid: string;
  talk2tmId: string;
  displayName: string;
  username?: string;
}): Promise<UserPrivacySettings> {
  if (!params.uid || !params.talk2tmId) {
    return getDefaultUserPrivacy(params.uid);
  }

  const localCached = loadLocalCachedUserPrivacy(params.uid);
  await initFirebase();
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous() || getCurrentAuthUser()?.uid !== params.uid) {
    return localCached || getDefaultUserPrivacy(params.uid);
  }

  try {
    const privacyRef = doc(db, 'userPrivacy', params.uid);
    const snap = await Promise.race([
      getDoc(privacyRef),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2200)),
    ]);

    if (snap && snap.exists()) {
      const normalized = normalizeUserPrivacySettings(
        params.uid,
        snap.data() as Partial<UserPrivacySettings>
      );
      saveLocalCachedUserPrivacy(normalized);

      if (normalized.visibility === 'public') {
        const dirRef = doc(db, 'publicDirectory', params.uid);
        const dirSnap = await getDoc(dirRef).catch(() => null);
        if (dirSnap && !dirSnap.exists()) {
          const photoUrl = normalized.showPhoto
            ? await resolveApprovedOwnPhotoUrl(params.uid)
            : null;
          const payload = buildPublicDirectoryEntryPayload({
            uid: params.uid,
            talk2tmId: params.talk2tmId,
            displayName: params.displayName,
            username: params.username,
            photoUrl,
            privacy: normalized,
          });
          if (payload) {
            await setDoc(dirRef, payload).catch(() => {});
          }
        }
      }
      return normalized;
    }

    if (snap && !snap.exists()) {
      const initial = localCached || getDefaultUserPrivacy(params.uid);
      return await saveAndSyncUserPrivacy({
        uid: params.uid,
        talk2tmId: params.talk2tmId,
        displayName: params.displayName,
        username: params.username,
        privacy: initial,
      });
    }
  } catch {
    // Degradação graciosa se offline ou timeout
  }

  return localCached || getDefaultUserPrivacy(params.uid);
}

export async function syncPublicDirectoryPhotoIfEnabled(params: {
  uid: string;
  talk2tmId?: string;
  displayName: string;
  username?: string;
  photoUrl: string | null;
  photoStatus?: DatingPhotoStatus | null;
}): Promise<void> {
  if (!params.uid || !params.talk2tmId) return;
  try {
    const currentPrivacy = await loadUserPrivacySettings(params.uid);
    if (currentPrivacy.visibility !== 'public' || !currentPrivacy.showPhoto) {
      return;
    }
    const isApproved = params.photoStatus === 'approved' && Boolean(params.photoUrl);
    await saveAndSyncUserPrivacy({
      uid: params.uid,
      talk2tmId: params.talk2tmId,
      displayName: params.displayName,
      username: params.username,
      privacy: currentPrivacy,
      approvedPhotoUrl: isApproved ? params.photoUrl : null,
      approvedPhotoStatus: params.photoStatus ?? (isApproved ? 'approved' : 'none'),
    });
  } catch {
    // Nunca bloqueia upload/remoção de foto
  }
}

export function filterDirectoryEntriesForViewer(
  entries: PublicDirectoryEntry[],
  viewerUid: string,
  blockedUids?: ReadonlySet<string>
): PublicDirectoryEntry[] {
  const seenUids = new Set<string>();
  const filtered: PublicDirectoryEntry[] = [];
  for (const entry of entries) {
    if (!entry || !entry.uid || !entry.talk2tmId || !entry.displayName) continue;
    if (entry.uid === viewerUid) continue;
    if (isConfirmedNonHumanAccount(entry as unknown as Partial<DatingProfile> & Record<string, unknown>)) {
      continue;
    }
    if (entry.active !== true || entry.visibility !== 'public') continue;
    if (blockedUids && blockedUids.has(entry.uid)) continue;
    if (seenUids.has(entry.uid)) continue;
    seenUids.add(entry.uid);
    filtered.push(entry);
  }
  return filtered;
}

export async function fetchPublicDirectoryPeople(params: {
  viewerUid: string;
  blockedUids?: ReadonlySet<string>;
  pageSize?: number;
  cursorUpdatedAt?: string;
}): Promise<{
  entries: PublicDirectoryEntry[];
  hasMore: boolean;
  nextCursorUpdatedAt?: string;
  unavailable?: boolean;
}> {
  const pageSize = Math.min(30, Math.max(5, params.pageSize ?? 20));
  await initFirebase();
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous()) {
    return { entries: [], hasMore: false };
  }

  try {
    const constraints = [
      where('active', '==', true),
      where('visibility', '==', 'public'),
      orderBy('updatedAt', 'desc'),
      ...(params.cursorUpdatedAt ? [startAfter(params.cursorUpdatedAt)] : []),
      limit(pageSize + 1),
    ];

    const q = query(collection(db, 'publicDirectory'), ...constraints);
    const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    const readPromise = isOnline
      ? getDocsFromServer(q).catch(() => getDocs(q))
      : getDocs(q);
    const snap = await Promise.race([
      readPromise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (!snap) {
      return { entries: [], hasMore: false, unavailable: true };
    }

    const rawDocs = snap.docs.map((d) => d.data() as PublicDirectoryEntry);
    const hasMore = rawDocs.length > pageSize;
    const sliced = hasMore ? rawDocs.slice(0, pageSize) : rawDocs;
    const lastUpdatedAt = sliced.length > 0 ? sliced[sliced.length - 1].updatedAt : undefined;
    const filtered = filterDirectoryEntriesForViewer(sliced, params.viewerUid, params.blockedUids);

    return {
      entries: filtered,
      hasMore,
      nextCursorUpdatedAt: hasMore ? lastUpdatedAt : undefined,
      unavailable: false,
    };
  } catch {
    return { entries: [], hasMore: false, unavailable: true };
  }
}

interface ExplorableCacheEntry {
  data: Partial<ExplorableProfileTarget> | null;
  fetchedAtMs: number;
}

const memoryExplorableCache = new Map<string, ExplorableCacheEntry>();

function isSafeHttpsOrBase64Photo(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return (
    /^https:\/\//i.test(url) ||
    /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/i.test(url)
  );
}

export function isDiscoverableDatingProfilePublic(
  profile?: Partial<DatingProfile> | null
): boolean {
  if (!profile) return false;
  return Boolean(
    profile.discoverable === true &&
      profile.paused === false &&
      profile.suspended === false &&
      profile.adultConfirmed === true &&
      typeof profile.age === 'number' &&
      profile.age >= 18
  );
}

export function mergeExplorableProfileTarget(
  base: ExplorableProfileTarget,
  enriched?: Partial<ExplorableProfileTarget> | null
): ExplorableProfileTarget {
  if (!enriched) {
    return { ...base };
  }
  const safeBasePhoto = isSafeHttpsOrBase64Photo(base.photoUrl) ? base.photoUrl : null;
  const safeEnrichedPhoto = isSafeHttpsOrBase64Photo(enriched.photoUrl) ? enriched.photoUrl : null;
  const hasExplicitEnrichedPhoto = Object.prototype.hasOwnProperty.call(enriched, 'photoUrl');

  return {
    ...base,
    talk2tmId: base.talk2tmId || enriched.talk2tmId,
    displayName: enriched.displayName || base.displayName,
    username: base.username || enriched.username,
    photoUrl: hasExplicitEnrichedPhoto
      ? safeEnrichedPhoto
      : safeBasePhoto || safeEnrichedPhoto || null,
    age: base.age ?? enriched.age,
    gender: base.gender ?? enriched.gender,
    countryCode: base.countryCode || enriched.countryCode,
    city: base.city || enriched.city,
    intent: base.intent ?? enriched.intent,
    bio: base.bio || enriched.bio,
    interests:
      base.interests && base.interests.length > 0
        ? base.interests
        : enriched.interests && enriched.interests.length > 0
          ? enriched.interests
          : undefined,
    prompts:
      base.prompts && base.prompts.length > 0
        ? base.prompts
        : enriched.prompts && enriched.prompts.length > 0
          ? enriched.prompts
          : undefined,
    publicNote: base.publicNote || enriched.publicNote,
    matchId: base.matchId || enriched.matchId,
    conversationId: base.conversationId || enriched.conversationId,
    inviteId: base.inviteId || enriched.inviteId,
    datingLoaded: Boolean(base.datingLoaded || enriched.datingLoaded),
    publicLoaded: Boolean(base.publicLoaded || enriched.publicLoaded),
  };
}

export function buildProfileIcebreakerSuggestions(
  target: Pick<ExplorableProfileTarget, 'displayName' | 'city' | 'intent' | 'interests' | 'prompts'>,
  strings: {
    byPrompt?: (questionLabel: string, answer: string, firstName: string) => string;
    byInterest?: (interestLabel: string, firstName: string) => string;
    byCity: (city: string, firstName: string) => string;
    byIntent: (intentLabel: string, firstName: string) => string;
    generic: (firstName: string) => string;
    intentLabels: Record<DatingIntent, string>;
    resolvePromptLabel?: (questionId: DatingPromptQuestionId) => string;
    resolveInterestLabel?: (tag: DatingInterestTag) => string;
  }
): string[] {
  const cleanName = (target.displayName || '').trim();
  const firstName = cleanName.split(/\s+/).filter(Boolean)[0] || cleanName;
  const out: string[] = [];
  const pushUnique = (text: string) => {
    const trimmed = text.trim();
    if (trimmed && !out.includes(trimmed)) {
      out.push(trimmed);
    }
  };

  const prompts = normalizeDatingPrompts(target.prompts);
  if (prompts.length > 0 && strings.byPrompt && strings.resolvePromptLabel) {
    const firstPrompt = prompts[0];
    const qLabel = strings.resolvePromptLabel(firstPrompt.questionId);
    if (qLabel) {
      pushUnique(strings.byPrompt(qLabel, firstPrompt.answer, firstName));
    }
  }

  const interests = normalizeDatingInterests(target.interests);
  if (interests.length > 0 && strings.byInterest && strings.resolveInterestLabel) {
    const iLabel = strings.resolveInterestLabel(interests[0]);
    if (iLabel) {
      pushUnique(strings.byInterest(iLabel, firstName));
    }
  }

  const city = (target.city || '').trim();
  if (city) {
    pushUnique(strings.byCity(city, firstName));
  }
  if (target.intent && strings.intentLabels[target.intent]) {
    pushUnique(strings.byIntent(strings.intentLabels[target.intent], firstName));
  }
  if (out.length < 2) {
    pushUnique(strings.generic(firstName));
  }
  return out.slice(0, 3);
}

export async function fetchExplorableProfileDetails(
  uid: string,
  opts?: { force?: boolean }
): Promise<Partial<ExplorableProfileTarget> | null> {
  if (!uid) return null;

  const cached = memoryExplorableCache.get(uid);
  if (
    !opts?.force &&
    cached &&
    Date.now() - cached.fetchedAtMs < EXPLORABLE_PROFILE_CACHE_TTL_MS
  ) {
    return cached.data;
  }

  await initFirebase();
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous()) {
    return cached?.data ?? null;
  }

  try {
    const fetchPromise = Promise.all([
      getDoc(doc(db, 'publicDirectory', uid)).catch(() => null),
      getDoc(doc(db, 'datingProfiles', uid)).catch(() => null),
    ]);
    const snaps = await Promise.race([
      fetchPromise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);

    if (!snaps) {
      return cached?.data ?? null;
    }

    const [pubSnap, dpSnap] = snaps;
    const pub =
      pubSnap && pubSnap.exists() ? (pubSnap.data() as PublicDirectoryEntry) : null;
    const dp =
      dpSnap && dpSnap.exists() ? (dpSnap.data() as DatingProfile) : null;

    const result: Partial<ExplorableProfileTarget> = { uid };

    if (
      pub &&
      pub.active === true &&
      (pub.visibility === 'public' || pub.visibility === 'username') &&
      !isConfirmedNonHumanAccount(pub as unknown as Partial<DatingProfile> & Record<string, unknown>)
    ) {
      result.publicLoaded = true;
      result.talk2tmId = pub.talk2tmId;
      result.displayName = pub.displayName;
      if (pub.username) result.username = pub.username;
      if (pub.publicNote) result.publicNote = pub.publicNote;
      if (normalizeCandidatePhotoUrl(pub.photoUrl)) {
        result.photoUrl = pub.photoUrl;
      } else {
        result.photoUrl = null;
      }
    }

    if (
      dp &&
      dp.suspended !== true &&
      !isConfirmedNonHumanAccount(dp as unknown as Partial<DatingProfile> & Record<string, unknown>) &&
      isDiscoverableDatingProfilePublic(dp)
    ) {
      result.datingLoaded = true;
      result.talk2tmId = result.talk2tmId || dp.talk2tmId;
      result.displayName = dp.displayName || result.displayName;
      result.age = dp.age;
      result.gender = dp.gender;
      result.countryCode = dp.countryCode;
      result.city = dp.city;
      result.intent = dp.intent;
      const cleanBio = sanitizeVisibleDatingBio(dp.bio);
      if (cleanBio) result.bio = cleanBio;
      const cleanInterests = normalizeDatingInterests(dp.interests);
      if (cleanInterests.length > 0) result.interests = cleanInterests;
      const cleanPrompts = normalizeDatingPrompts(dp.prompts);
      if (cleanPrompts.length > 0) result.prompts = cleanPrompts;
      if (dp.photoStatus === 'approved' && normalizeCandidatePhotoUrl(dp.photoUrl)) {
        result.photoUrl = dp.photoUrl;
      } else {
        result.photoUrl = null;
      }
    } else if (dp && (dp.suspended === true || dp.photoStatus !== 'approved')) {
      result.photoUrl = null;
    }

    const normalized =
      result.publicLoaded || result.datingLoaded ? result : null;
    memoryExplorableCache.set(uid, { data: normalized, fetchedAtMs: Date.now() });
    return normalized;
  } catch {
    return cached?.data ?? null;
  }
}

export async function resolveUsernameToProfileTarget(
  rawUsername: string
): Promise<ExplorableProfileTarget | null> {
  const cleaned = String(rawUsername || '').trim().replace(/^@+/, '').toLowerCase();
  if (!/^[a-z0-9._]{3,30}$/.test(cleaned)) return null;

  await initFirebase();
  const db = getFirebaseDB();
  if (!db || !isAuthValidAndNonAnonymous()) return null;

  try {
    const dirSnap = await Promise.race([
      getDoc(doc(db, 'usernames', cleaned)).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);
    if (!dirSnap || !dirSnap.exists()) return null;
    const dir = dirSnap.data() as UsernameDirectoryEntry;
    if (!dir.uid || dir.visibility === 'private') {
      return null;
    }

    const enriched = await fetchExplorableProfileDetails(dir.uid).catch(() => null);
    let fallbackDisplayName = enriched?.displayName || '';
    if (!fallbackDisplayName && dir.talk2tmId) {
      const userSnap = await Promise.race([
        getDoc(doc(db, 'userProfiles', dir.talk2tmId)).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
      ]);
      if (userSnap && userSnap.exists()) {
        const up = userSnap.data() as { displayName?: string; active?: boolean };
        if (up.active === false) return null;
        fallbackDisplayName = up.displayName || '';
      }
    }

    const base: ExplorableProfileTarget = {
      uid: dir.uid,
      talk2tmId: dir.talk2tmId,
      displayName: fallbackDisplayName || dir.username || cleaned,
      username: dir.username || cleaned,
      source: 'direct_link',
    };
    return mergeExplorableProfileTarget(base, enriched);
  } catch {
    return null;
  }
}

