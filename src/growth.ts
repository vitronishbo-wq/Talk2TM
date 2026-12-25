/**
 * Talk2TM — Fase 5: Telemetria Semanal Minimalista (WAU) & Agregação de Indicadores de Crescimento
 *
 * - Regista apenas dia/carimbo de atividade e cidade declarada pelo utilizador no perfil Dating.
 * - Zero GPS contínuo, zero histórico de localização, zero exposição de PII no Dashboard Admin.
 * - Throttling cliente de 6 horas (~1 escrita/dia por utilizador ativo) para manter Custo Zero.
 */

import { doc, getDoc, runTransaction, setDoc } from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseDB, isAuthValidAndNonAnonymous } from './firebase/firestore';
import type {
  AdminCityDistributionRow,
  AdminGrowthMetricsSnapshot,
  DatingMatch,
  DatingProfile,
  FunnelMilestoneKey,
  GrowthTelemetryFunnelSnapshot,
  GrowthTelemetryRecord,
  ReferralAttribution,
  ReferralLink,
  ReferralStats,
  UserProfile,
} from './types';

const PROTECTED_LEGACY_UIDS = new Set(['uid_truman_852456', 'uid_maezinha_135790']);
const ACTIVITY_PING_PREFIX = 'talk2tm_activity_ping_v1_';
const FUNNEL_MILESTONE_PREFIX = 'talk2tm_funnel_v1_';
const ACTIVITY_PING_INTERVAL_MS = 6 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const FUNNEL_MILESTONE_FIELD_MAP: Record<FunnelMilestoneKey, keyof GrowthTelemetryRecord> = {
  onboarding: 'funnelOnboardingAt',
  foto_aprovada: 'funnelPhotoApprovedAt',
  primeira_interacao: 'funnelFirstInteractionAt',
  atividade_confirmada: 'funnelActivityConfirmedAt',
  checkin: 'funnelCheckInAt',
};

const hydratedFunnelByUid = new Map<string, Partial<Record<FunnelMilestoneKey, string>>>();
const hydratedUidsFromServer = new Set<string>();
const inFlightHydrationByUid = new Map<string, Promise<void>>();
const inFlightWriteChainByUid = new Map<string, Promise<void>>();

export function clearGrowthFunnelCacheForTests(): void {
  hydratedFunnelByUid.clear();
  hydratedUidsFromServer.clear();
  inFlightHydrationByUid.clear();
  inFlightWriteChainByUid.clear();
}

export function pickEarlierFunnelTimestamp(
  a?: string | null,
  b?: string | null
): string | undefined {
  const cleanA = typeof a === 'string' && a.trim().length > 0 ? a.trim() : undefined;
  const cleanB = typeof b === 'string' && b.trim().length > 0 ? b.trim() : undefined;
  if (!cleanA) return cleanB;
  if (!cleanB) return cleanA;
  const msA = Date.parse(cleanA);
  const msB = Date.parse(cleanB);
  if (Number.isFinite(msA) && Number.isFinite(msB)) {
    return msA <= msB ? cleanA : cleanB;
  }
  return cleanA <= cleanB ? cleanA : cleanB;
}

export function mergeFunnelCachesFirstWins(
  base: Partial<Record<FunnelMilestoneKey, string>>,
  incoming: Partial<Record<FunnelMilestoneKey, string>>
): Partial<Record<FunnelMilestoneKey, string>> {
  const merged: Partial<Record<FunnelMilestoneKey, string>> = {};
  (Object.keys(FUNNEL_MILESTONE_FIELD_MAP) as FunnelMilestoneKey[]).forEach((k) => {
    const earliest = pickEarlierFunnelTimestamp(base[k], incoming[k]);
    if (earliest) {
      merged[k] = earliest;
    }
  });
  return merged;
}

export function getActivityPingStorageKey(uid: string): string {
  return `${ACTIVITY_PING_PREFIX}${uid}`;
}

export function getFunnelMilestoneStorageKey(uid: string): string {
  return `${FUNNEL_MILESTONE_PREFIX}${uid}`;
}

export function getLocalDateDayKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWeekWindowStartIso(nowMs: number = Date.now()): string {
  return new Date(nowMs - WEEK_MS).toISOString();
}

export async function recordUserWeeklyActivityIfNeeded(params: {
  uid: string;
  city?: string | null;
  cityKey?: string | null;
  countryCode?: string | null;
  forceCitySync?: boolean;
}): Promise<void> {
  const uid = (params.uid || '').trim();
  if (!uid || PROTECTED_LEGACY_UIDS.has(uid)) return;

  const nowMs = Date.now();
  const todayKey = getLocalDateDayKey(new Date(nowMs));
  const cleanCity = typeof params.city === 'string' && params.city.trim() ? params.city.trim().slice(0, 60) : null;
  const cleanCityKey =
    typeof params.cityKey === 'string' && params.cityKey.trim()
      ? params.cityKey.trim().slice(0, 60)
      : cleanCity
      ? cleanCity.toLowerCase().slice(0, 60)
      : null;
  const cleanCountry =
    typeof params.countryCode === 'string' && params.countryCode.trim()
      ? params.countryCode.trim().toUpperCase().slice(0, 4)
      : null;

  const pingKey = getActivityPingStorageKey(uid);
  try {
    if (!params.forceCitySync && typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(pingKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { dayKey?: string; atMs?: number; cityKey?: string | null };
        if (
          parsed?.dayKey === todayKey &&
          typeof parsed.atMs === 'number' &&
          nowMs - parsed.atMs < ACTIVITY_PING_INTERVAL_MS
        ) {
          return;
        }
      }
    }
  } catch {
    // Segue com tentativa de sincronização
  }

  const db = getFirebaseDB();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== uid || !isAuthValidAndNonAnonymous()) {
    return;
  }

  const nowIso = new Date(nowMs).toISOString();
  const record: GrowthTelemetryRecord = {
    uid,
    lastActiveAt: nowIso,
    lastActiveDay: todayKey,
    ...(cleanCity ? { city: cleanCity } : {}),
    ...(cleanCityKey ? { cityKey: cleanCityKey } : {}),
    ...(cleanCountry ? { countryCode: cleanCountry } : {}),
    updatedAt: nowIso,
  };

  try {
    await setDoc(doc(db, 'growthTelemetry', uid), record, { merge: true });
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        pingKey,
        JSON.stringify({
          dayKey: todayKey,
          atMs: nowMs,
          cityKey: cleanCityKey,
        })
      );
    }
  } catch (err) {
    console.debug('Talk2TM [Telemetry]: Não foi possível registar sinal semanal agora:', err);
  }
}

function readLocalFunnelCache(uid: string): Partial<Record<FunnelMilestoneKey, string>> {
  const mem = hydratedFunnelByUid.get(uid) || {};
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(getFunnelMilestoneStorageKey(uid));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<FunnelMilestoneKey, string>>;
        if (parsed && typeof parsed === 'object') {
          return mergeFunnelCachesFirstWins(mem, parsed);
        }
      }
    }
  } catch {
    // Mantém apenas cache em memória
  }
  return mergeFunnelCachesFirstWins(mem, {});
}

function writeLocalFunnelCache(
  uid: string,
  incoming: Partial<Record<FunnelMilestoneKey, string>>
): Partial<Record<FunnelMilestoneKey, string>> {
  const current = readLocalFunnelCache(uid);
  const merged = mergeFunnelCachesFirstWins(current, incoming);
  hydratedFunnelByUid.set(uid, merged);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getFunnelMilestoneStorageKey(uid), JSON.stringify(merged));
    }
  } catch {
    // Ignorar falha de quota/modo privado
  }
  return merged;
}

function extractFunnelMapFromRecord(
  rec: GrowthTelemetryRecord | null | undefined
): Partial<Record<FunnelMilestoneKey, string>> {
  const out: Partial<Record<FunnelMilestoneKey, string>> = {};
  if (!rec || typeof rec !== 'object') return out;
  (Object.keys(FUNNEL_MILESTONE_FIELD_MAP) as FunnelMilestoneKey[]).forEach((k) => {
    const field = FUNNEL_MILESTONE_FIELD_MAP[k];
    const val = rec[field];
    if (typeof val === 'string' && val.trim().length > 0) {
      out[k] = val.trim();
    }
  });
  return out;
}

async function ensureFunnelHydratedFromServer(
  uid: string,
  fetchRemoteRecord?: (uid: string) => Promise<GrowthTelemetryRecord | null>,
  db?: ReturnType<typeof getFirebaseDB>
): Promise<void> {
  if (hydratedUidsFromServer.has(uid)) return;
  const existing = inFlightHydrationByUid.get(uid);
  if (existing) {
    await existing;
    return;
  }

  const task = (async () => {
    try {
      const remoteData: GrowthTelemetryRecord | null = fetchRemoteRecord
        ? await fetchRemoteRecord(uid)
        : db
        ? await getDoc(doc(db, 'growthTelemetry', uid)).then((snap) =>
            snap.exists() ? (snap.data() as GrowthTelemetryRecord) : null
          )
        : null;
      hydratedUidsFromServer.add(uid);
      if (remoteData) {
        writeLocalFunnelCache(uid, extractFunnelMapFromRecord(remoteData));
      }
    } catch {
      // Se leitura falhar temporariamente, não bloqueia mas marca tentativa da sessão
      hydratedUidsFromServer.add(uid);
    } finally {
      inFlightHydrationByUid.delete(uid);
    }
  })();

  inFlightHydrationByUid.set(uid, task);
  await task;
}

export async function recordFunnelMilestoneIfNeeded(
  uidInput: string,
  milestone: FunnelMilestoneKey,
  nowMs: number = Date.now(),
  deps?: {
    fetchRemoteRecord?: (uid: string) => Promise<GrowthTelemetryRecord | null>;
    writeRemoteRecord?: (uid: string, payload: GrowthTelemetryRecord) => Promise<void>;
  }
): Promise<boolean> {
  const uid = (uidInput || '').trim();
  if (!uid || PROTECTED_LEGACY_UIDS.has(uid)) return false;

  const initialCache = readLocalFunnelCache(uid);
  if (initialCache[milestone]) {
    hydratedFunnelByUid.set(uid, initialCache);
    return false;
  }

  const db = deps?.writeRemoteRecord ? null : getFirebaseDB();
  const auth = deps?.writeRemoteRecord ? null : getFirebaseAuth();
  if (!deps?.writeRemoteRecord) {
    if (!db || !auth?.currentUser || auth.currentUser.uid !== uid || !isAuthValidAndNonAnonymous()) {
      return false;
    }
  }

  // Serializa operações por UID para garantir first-write-wins sob chamadas concorrentes
  const prevTail = inFlightWriteChainByUid.get(uid) ?? Promise.resolve();
  let result = false;
  const currentRun = prevTail
    .catch(() => {})
    .then(async () => {
      const beforeHydrate = readLocalFunnelCache(uid);
      if (beforeHydrate[milestone]) {
        hydratedFunnelByUid.set(uid, beforeHydrate);
        result = false;
        return;
      }

      await ensureFunnelHydratedFromServer(uid, deps?.fetchRemoteRecord, db);

      const afterHydrate = readLocalFunnelCache(uid);
      if (afterHydrate[milestone]) {
        hydratedFunnelByUid.set(uid, afterHydrate);
        result = false;
        return;
      }

      const field = FUNNEL_MILESTONE_FIELD_MAP[milestone];
      const nowIso = new Date(nowMs).toISOString();
      const todayKey = getLocalDateDayKey(new Date(nowMs));
      const payload: GrowthTelemetryRecord = {
        uid,
        lastActiveAt: nowIso,
        lastActiveDay: todayKey,
        [field]: nowIso,
        updatedAt: nowIso,
      };

      try {
        if (deps?.writeRemoteRecord) {
          await deps.writeRemoteRecord(uid, payload);
          writeLocalFunnelCache(uid, { [milestone]: nowIso });
          result = true;
        } else {
          const ref = doc(db!, 'growthTelemetry', uid);
          const txOutcome = await runTransaction(db!, async (tx) => {
            const snap = await tx.get(ref);
            if (snap.exists()) {
              const serverData = snap.data() as GrowthTelemetryRecord;
              const serverMap = extractFunnelMapFromRecord(serverData);
              if (serverMap[milestone]) {
                return { wrote: false as const, serverMap };
              }
            }
            tx.set(ref, payload, { merge: true });
            return { wrote: true as const, serverMap: null };
          });

          if (!txOutcome.wrote && txOutcome.serverMap) {
            writeLocalFunnelCache(uid, txOutcome.serverMap);
            result = false;
          } else {
            writeLocalFunnelCache(uid, { [milestone]: nowIso });
            result = true;
          }
        }
      } catch (err) {
        console.debug(`Talk2TM [Funnel]: Não foi possível registar marco ${milestone}:`, err);
        result = false;
      }
    });

  const chainMarker = currentRun.finally(() => {
    if (inFlightWriteChainByUid.get(uid) === chainMarker) {
      inFlightWriteChainByUid.delete(uid);
    }
  });
  inFlightWriteChainByUid.set(uid, chainMarker);
  await currentRun;
  return result;
}

export function roundPercent(numerator: number, denominator: number): number {
  if (!denominator || denominator <= 0 || !numerator || numerator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(1));
}

export function computeGrowthMetricsSummary(input: {
  userProfiles: UserProfile[];
  referralLinks: ReferralLink[];
  referralStats: ReferralStats[];
  referralAttributions: ReferralAttribution[];
  datingProfiles: DatingProfile[];
  datingMatches: DatingMatch[];
  growthTelemetry: GrowthTelemetryRecord[];
  nowMs?: number;
}): AdminGrowthMetricsSnapshot {
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  const weekStartIso = getWeekWindowStartIso(nowMs);

  const nonLegacyUsers = input.userProfiles.filter(
    (u) => u && u.uid && !PROTECTED_LEGACY_UIDS.has(u.uid)
  );
  const activeUserUids = new Set<string>();
  for (const u of nonLegacyUsers) {
    if (u.active !== false) {
      activeUserUids.add(u.uid);
    }
  }
  const totalActiveUsers = activeUserUids.size;

  const nonLegacyDating = input.datingProfiles.filter(
    (d) => d && d.uid && !PROTECTED_LEGACY_UIDS.has(d.uid)
  );
  const activeDatingProfiles = nonLegacyDating.filter((d) => d.suspended !== true);
  const totalDatingProfiles = activeDatingProfiles.length;

  // 1. Aquisição (Convites & Conversões)
  const validAttributions = input.referralAttributions.filter(
    (a) => a && a.newUid && !PROTECTED_LEGACY_UIDS.has(a.newUid)
  );
  const referralConvertedUsers = validAttributions.length;
  const referralConversionSharePercent = roundPercent(referralConvertedUsers, totalActiveUsers);

  const totalReferralShares = input.referralStats.reduce((sum, s) => {
    if (!s || PROTECTED_LEGACY_UIDS.has(s.uid)) return sum;
    const count = typeof s.invitesSharedCount === 'number' && s.invitesSharedCount > 0 ? s.invitesSharedCount : 0;
    return sum + count;
  }, 0);

  const totalActiveReferralLinks = input.referralLinks.filter(
    (l) => l && l.active !== false && !PROTECTED_LEGACY_UIDS.has(l.referrerUid)
  ).length;

  // Taxa de conversão: se partilhas >= conversões, calcula direto; se houver cliques não rastreados, limita visualmente a 100%
  const rawConvRate =
    totalReferralShares > 0 ? Math.min(100, (referralConvertedUsers / totalReferralShares) * 100) : 0;
  const referralLinkConversionRatePercent = Number(rawConvRate.toFixed(1));

  // 2. Engajamento (Matches & Conversas Iniciadas após Match)
  const validMatches = input.datingMatches.filter(
    (m) =>
      m &&
      m.matchId &&
      !PROTECTED_LEGACY_UIDS.has(m.participantA) &&
      !PROTECTED_LEGACY_UIDS.has(m.participantB)
  );
  const totalMatchesCreated = validMatches.length;
  const activeMatchedCount = validMatches.filter((m) => m.status === 'matched').length;
  const matchesWithChatStarted = validMatches.filter((m) => m.chatStarted === true).length;

  const matchUserDenominator = totalDatingProfiles > 0 ? totalDatingProfiles : totalActiveUsers;
  const avgMatchesPerUser =
    matchUserDenominator > 0
      ? Number(((activeMatchedCount * 2) / matchUserDenominator).toFixed(2))
      : 0;
  const postMatchConversationRatePercent = roundPercent(matchesWithChatStarted, totalMatchesCreated);

  // 3. Retenção Semanal (WAU)
  const weeklyActiveUids = new Set<string>();
  for (const tRec of input.growthTelemetry) {
    if (!tRec || !tRec.uid || PROTECTED_LEGACY_UIDS.has(tRec.uid)) continue;
    if (totalActiveUsers > 0 && !activeUserUids.has(tRec.uid)) continue;
    if (tRec.lastActiveAt && tRec.lastActiveAt >= weekStartIso) {
      weeklyActiveUids.add(tRec.uid);
    }
  }
  for (const d of activeDatingProfiles) {
    if (totalActiveUsers > 0 && !activeUserUids.has(d.uid)) continue;
    if (d.updatedAt && d.updatedAt >= weekStartIso) {
      weeklyActiveUids.add(d.uid);
    }
  }
  const weeklyActiveUsers = weeklyActiveUids.size;
  const weeklyRetentionPercent = roundPercent(weeklyActiveUsers, totalActiveUsers);

  // 4. Distribuição de ativos por cidade (sem PII, apenas cidade + código do país)
  const userLocationByUid = new Map<string, { city: string; cityKey: string; countryCode: string }>();
  for (const d of activeDatingProfiles) {
    if (totalActiveUsers > 0 && !activeUserUids.has(d.uid)) continue;
    if (d.paused) continue;
    const city = (d.city || '').trim();
    const cityKey = (d.cityKey || city.toLowerCase()).trim();
    const countryCode = (d.countryCode || '').trim().toUpperCase();
    if (city && cityKey) {
      userLocationByUid.set(d.uid, { city, cityKey, countryCode });
    }
  }
  for (const tRec of input.growthTelemetry) {
    if (!tRec || !tRec.uid || PROTECTED_LEGACY_UIDS.has(tRec.uid)) continue;
    if (totalActiveUsers > 0 && !activeUserUids.has(tRec.uid)) continue;
    if (userLocationByUid.has(tRec.uid)) continue;
    const city = (tRec.city || '').trim();
    const cityKey = (tRec.cityKey || city.toLowerCase()).trim();
    const countryCode = (tRec.countryCode || '').trim().toUpperCase();
    if (city && cityKey) {
      userLocationByUid.set(tRec.uid, { city, cityKey, countryCode });
    }
  }

  const cityBuckets = new Map<string, { city: string; cityKey: string; countryCode: string; count: number }>();
  for (const loc of userLocationByUid.values()) {
    const bucketKey = `${loc.countryCode || '--'}|${loc.cityKey}`;
    const existing = cityBuckets.get(bucketKey);
    if (existing) {
      existing.count += 1;
    } else {
      cityBuckets.set(bucketKey, {
        city: loc.city,
        cityKey: loc.cityKey,
        countryCode: loc.countryCode || '--',
        count: 1,
      });
    }
  }

  const totalCityLocated = userLocationByUid.size;
  const cityDistribution: AdminCityDistributionRow[] = Array.from(cityBuckets.values())
    .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city))
    .slice(0, 12)
    .map((bucket) => ({
      city: bucket.city,
      cityKey: bucket.cityKey,
      countryCode: bucket.countryCode,
      activeCount: bucket.count,
      sharePercent: roundPercent(bucket.count, totalCityLocated || totalActiveUsers),
    }));

  // 5. Funil leve sem PII (onboarding -> foto_aprovada -> primeira_interacao -> atividade_confirmada -> checkin)
  const funnelOnboardingUids = new Set<string>();
  const funnelPhotoUids = new Set<string>();
  const funnelInteractionUids = new Set<string>();
  const funnelActivityConfirmedUids = new Set<string>();
  const funnelCheckInUids = new Set<string>();

  for (const tRec of input.growthTelemetry) {
    if (!tRec || !tRec.uid || PROTECTED_LEGACY_UIDS.has(tRec.uid)) continue;
    if (totalActiveUsers > 0 && !activeUserUids.has(tRec.uid)) continue;
    if (tRec.funnelOnboardingAt) funnelOnboardingUids.add(tRec.uid);
    if (tRec.funnelPhotoApprovedAt) funnelPhotoUids.add(tRec.uid);
    if (tRec.funnelFirstInteractionAt) funnelInteractionUids.add(tRec.uid);
    if (tRec.funnelActivityConfirmedAt) funnelActivityConfirmedUids.add(tRec.uid);
    if (tRec.funnelCheckInAt) funnelCheckInUids.add(tRec.uid);
  }
  for (const d of activeDatingProfiles) {
    if (totalActiveUsers > 0 && !activeUserUids.has(d.uid)) continue;
    if (d.photoStatus === 'approved') {
      funnelPhotoUids.add(d.uid);
    }
  }

  const funnel: GrowthTelemetryFunnelSnapshot = {
    onboardingCount: funnelOnboardingUids.size,
    photoApprovedCount: funnelPhotoUids.size,
    firstInteractionCount: funnelInteractionUids.size,
    activityConfirmedCount: funnelActivityConfirmedUids.size,
    checkInCount: funnelCheckInUids.size,
  };

  return {
    generatedAt: new Date(nowMs).toISOString(),
    totalActiveUsers,
    totalDatingProfiles,
    weeklyActiveUsers,
    weeklyRetentionPercent,
    referralConvertedUsers,
    referralConversionSharePercent,
    totalReferralShares,
    totalActiveReferralLinks,
    referralLinkConversionRatePercent,
    totalMatchesCreated,
    activeMatchedCount,
    avgMatchesPerUser,
    matchesWithChatStarted,
    postMatchConversationRatePercent,
    funnel,
    cityDistribution,
  };
}
