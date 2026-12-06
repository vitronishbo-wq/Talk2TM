import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
  DatingProfile,
  PublicDirectoryEntry,
  UserPrivacySettings,
} from './types';

export const PUBLIC_NOTE_MAX_LENGTH = 100;
const PRIVACY_STORAGE_PREFIX = 'talk2tm_privacy_v1_';
const LEGACY_UIDS = new Set(['uid_truman_852456', 'uid_maezinha_135790']);

const memoryPrivacyCache = new Map<string, UserPrivacySettings>();

function isLegacyUid(uid?: string | null): boolean {
  return Boolean(uid && LEGACY_UIDS.has(uid));
}

export function sanitizePublicNote(raw?: string | null): string {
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
  if (isLegacyUid(uid)) {
    return {
      uid,
      visibility: 'private',
      showUsername: false,
      showPhoto: false,
      publicNote: '',
      updatedAt: now,
    };
  }
  return {
    uid,
    visibility: 'public',
    showUsername: true,
    showPhoto: false,
    publicNote: '',
    updatedAt: now,
  };
}

export function normalizeVisibilityLevel(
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
  if (isLegacyUid(uid)) {
    return {
      ...defaults,
      updatedAt: typeof raw?.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : defaults.updatedAt,
    };
  }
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
  if (!params.uid || !params.talk2tmId || isLegacyUid(params.uid)) {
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
  if (isLegacyUid(uid)) {
    return saveLocalCachedUserPrivacy(getDefaultUserPrivacy(uid));
  }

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

async function resolveApprovedOwnPhotoUrl(uid: string, explicitPhotoUrl?: string | null): Promise<string | null> {
  if (typeof explicitPhotoUrl === 'string' && /^https:\/\//i.test(explicitPhotoUrl.trim())) {
    return explicitPhotoUrl.trim();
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
        /^https:\/\//i.test(prof.photoUrl) &&
        prof.photoStatus !== 'rejected'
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
}): Promise<UserPrivacySettings> {
  const nowIso = new Date().toISOString();
  const cleanPrivacy = normalizeUserPrivacySettings(params.uid, {
    ...params.privacy,
    uid: params.uid,
    updatedAt: nowIso,
  });
  saveLocalCachedUserPrivacy(cleanPrivacy);

  if (isLegacyUid(params.uid)) {
    return cleanPrivacy;
  }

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
      ? await resolveApprovedOwnPhotoUrl(params.uid, params.approvedPhotoUrl)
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
  if (!params.uid || !params.talk2tmId || isLegacyUid(params.uid)) {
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
}): Promise<void> {
  if (!params.uid || !params.talk2tmId || isLegacyUid(params.uid)) return;
  try {
    const currentPrivacy = await loadUserPrivacySettings(params.uid);
    if (currentPrivacy.visibility !== 'public' || !currentPrivacy.showPhoto) {
      return;
    }
    await saveAndSyncUserPrivacy({
      uid: params.uid,
      talk2tmId: params.talk2tmId,
      displayName: params.displayName,
      username: params.username,
      privacy: currentPrivacy,
      approvedPhotoUrl: params.photoUrl,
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
    if (isLegacyUid(entry.uid)) continue;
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
    const snap = await Promise.race([
      getDocs(q),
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
