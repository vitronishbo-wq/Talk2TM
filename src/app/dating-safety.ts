import { onAuthStateChanged } from 'firebase/auth';
import { Unsubscribe } from 'firebase/firestore';
import { subscribeToUserActivities } from '../activities';
import { conversationToRoom } from '../conversation';
import {
  buildDatingMatchId,
  discoverDatingProfiles,
  ensureConversationForDatingMatch,
  getDatingMatchPartner,
  getOwnCachedPhotoUrl,
  getOwnDatingProfile,
  loadLocalDatingMatches,
  loadSavedDatingFilters,
  loadSavedDatingProfile,
  markDatingMatchSeen,
  recordDatingEvaluation,
  removeOwnDatingPhoto,
  saveLocalDatingFilters,
  saveLocalDatingMatches,
  sendSecretDatingLike,
  setDatingProfileVisibility,
  subscribeToDatingMatchById,
  unmatchDatingConnection,
  updateOwnDatingPhoto,
  upsertOwnDatingProfileWithSyncMeta,
  validateDatingFilters,
} from '../dating';
import {
  getCurrentAuthUser,
  getFirebaseAuth,
  isAuthValidAndNonAnonymous,
  subscribeToOwnUserProfile,
} from '../firebase/firestore';
import { recordFunnelMilestoneIfNeeded, recordUserWeeklyActivityIfNeeded } from '../growth';
import { t } from '../i18n';
import { DatingPhotoError, probeFirebaseStorageAvailability, StorageAvailabilityResult } from '../media/photo';
import { syncPublicDirectoryPhotoIfEnabled } from '../privacy';
import { blockUserConnection, isLocallyBlockedPair, loadLocalBlockedUids, submitModerationReport, subscribeToUserBlocks } from '../safety';
import {
  clearPendingPhotoUpload,
  getPendingPhotoUpload,
  saveLocalConversation,
  saveLocalRoom,
} from '../storage/indexeddb';
import {
  Activity,
  DatingDiscoveryFilters,
  DatingDiscoveryResult,
  DatingEvaluationDecision,
  DatingLikeResult,
  DatingMatch,
  DatingProfile,
  DatingProfileInput,
  PendingPhotoUploadRecord,
  ReportReason,
  ReportSourceType,
  Room,
  UserSession,
} from '../types';
import type { ChatUI } from '../ui/dom';

export interface DatingSafetyContext {
  ui: ChatUI;
  getCurrentSession: () => UserSession | null;
  getCurrentRoom: () => Room | null;
  getActiveSwitchNonce: () => number;
  getBlockedPeerUids: () => Set<string>;
  setBlockedPeerUids: (set: Set<string>) => void;
  getHubDatingMatches: () => DatingMatch[];
  setHubDatingMatches: (matches: DatingMatch[]) => void;
  getHubConversations: () => import('../types').Conversation[];
  prependHubConversationIfMissing: (conv: import('../types').Conversation) => void;
  getHubActivities: () => Activity[];
  setHubActivities: (activities: Activity[]) => void;
  addNotifiedUnseenMatchId: (matchId: string) => void;
  getDatingPhotoAbortController: () => AbortController | null;
  setDatingPhotoAbortController: (ctrl: AbortController | null) => void;
  getUnsubscribeOwnProfile: () => Unsubscribe | null;
  setUnsubscribeOwnProfile: (unsub: Unsubscribe | null) => void;
  getUnsubscribeUserBlocks: () => Unsubscribe | null;
  setUnsubscribeUserBlocks: (unsub: Unsubscribe | null) => void;
  getUnsubscribeActiveChatMatch: () => Unsubscribe | null;
  setUnsubscribeActiveChatMatch: (unsub: Unsubscribe | null) => void;
  getUnsubscribeActivities: () => Unsubscribe | null;
  setUnsubscribeActivities: (unsub: Unsubscribe | null) => void;
  getUnsubscribeActivitiesAuthWait: () => Unsubscribe | null;
  setUnsubscribeActivitiesAuthWait: (unsub: Unsubscribe | null) => void;
  getActivitiesSubscribedUid: () => string | null;
  setActivitiesSubscribedUid: (uid: string | null) => void;
  ensureActiveNonAnonUid: () => Promise<string>;
  leaveSession: () => void;
  stopBackgroundMonitor: () => void;
  renderConnectHubData: () => void;
  openBilateralHub: (session: UserSession) => Promise<void>;
  connectToConversation: (conversationId: string) => Promise<void>;
  maybePromptJitNotifications: () => void;
}

export function getConversationPartnerUidHelper(
  convOrRoom: { participantA?: string; participantB?: string | null } | null | undefined,
  myUid: string
): string | null {
  if (!convOrRoom || !myUid) return null;
  if (convOrRoom.participantA === myUid) return convOrRoom.participantB || null;
  if (convOrRoom.participantB === myUid) return convOrRoom.participantA || null;
  return null;
}

export function isPeerBlockedHelper(
  ctx: DatingSafetyContext,
  myUid: string,
  peerUid?: string | null
): boolean {
  if (!myUid || !peerUid || myUid === peerUid) return false;
  return ctx.getBlockedPeerUids().has(peerUid) || isLocallyBlockedPair(myUid, peerUid);
}

export function filterUnblockedDatingMatchesHelper(
  ctx: DatingSafetyContext,
  matches: DatingMatch[],
  myUid: string
): DatingMatch[] {
  if (!myUid) return matches;
  return matches.filter((m) => !isPeerBlockedHelper(ctx, myUid, getDatingMatchPartner(m, myUid).uid));
}

export function syncBlockedStateAcrossViewsHelper(
  ctx: DatingSafetyContext,
  myUid: string
): void {
  const filteredMatches = filterUnblockedDatingMatchesHelper(ctx, ctx.getHubDatingMatches(), myUid);
  if (ctx.ui.isConnectViewActive()) {
    ctx.ui.updateDatingMatches(filteredMatches, myUid);
    ctx.ui.filterBlockedFromPublicDirectory(ctx.getBlockedPeerUids());
    ctx.renderConnectHubData();
  }
  const session = ctx.getCurrentSession();
  const room = ctx.getCurrentRoom();
  if (session?.conversationId && room) {
    const partnerUid = getConversationPartnerUidHelper(room, myUid);
    const blocked = Boolean(partnerUid && isPeerBlockedHelper(ctx, myUid, partnerUid));
    ctx.ui.setChatBlockedState(blocked);
    if (blocked && ctx.ui.isChatActive()) {
      ctx.ui.showTemporaryNotice(t('safety.blockedChatNotice'));
    }
  }
}

export function attachOwnProfileSuspensionGuardFlow(
  ctx: DatingSafetyContext,
  talk2tmId?: string
): void {
  const existing = ctx.getUnsubscribeOwnProfile();
  if (existing) {
    existing();
    ctx.setUnsubscribeOwnProfile(null);
  }
  const session = ctx.getCurrentSession();
  if (!talk2tmId || !session || session.talk2tmId !== talk2tmId || !isAuthValidAndNonAnonymous()) {
    return;
  }
  const switchNonce = ctx.getActiveSwitchNonce();
  const unsub = subscribeToOwnUserProfile(talk2tmId, (profile) => {
    const curr = ctx.getCurrentSession();
    if (ctx.getActiveSwitchNonce() !== switchNonce || curr?.talk2tmId !== talk2tmId) {
      return;
    }
    if (profile.active === false) {
      ctx.leaveSession();
      ctx.stopBackgroundMonitor();
      ctx.ui.showCalculatorView();
      ctx.ui.showTemporaryNotice(t('app.accountSuspended'));
    }
  });
  ctx.setUnsubscribeOwnProfile(unsub);
}

export function attachUserBlocksSubscriptionFlow(
  ctx: DatingSafetyContext,
  uid?: string
): void {
  if (!uid) return;
  const existing = ctx.getUnsubscribeUserBlocks();
  if (existing) {
    existing();
    ctx.setUnsubscribeUserBlocks(null);
  }
  const session = ctx.getCurrentSession();
  if (!session || session.userId !== uid || !isAuthValidAndNonAnonymous()) {
    return;
  }
  const localBlocked = loadLocalBlockedUids(uid);
  ctx.setBlockedPeerUids(new Set(localBlocked));

  const switchNonce = ctx.getActiveSwitchNonce();
  const unsub = subscribeToUserBlocks(uid, (peerUids) => {
    if (ctx.getActiveSwitchNonce() !== switchNonce || ctx.getCurrentSession()?.userId !== uid) {
      return;
    }
    ctx.setBlockedPeerUids(peerUids);
    syncBlockedStateAcrossViewsHelper(ctx, uid);
  });
  ctx.setUnsubscribeUserBlocks(unsub);
}

export function upsertLocalHubActivityFlow(
  ctx: DatingSafetyContext,
  activity: Activity,
  uid: string
): void {
  const current = ctx.getHubActivities();
  const idx = current.findIndex((a) => a.activityId === activity.activityId);
  const next =
    idx >= 0
      ? current.map((a, i) => (i === idx ? activity : a))
      : [activity, ...current];
  ctx.setHubActivities(next);
  ctx.ui.updateActivities(next, uid);
  if (activity.status === 'confirmed') {
    void recordFunnelMilestoneIfNeeded(uid, 'atividade_confirmada');
  }
  if (activity.checkIn.verifiedBy.includes(uid)) {
    void recordFunnelMilestoneIfNeeded(uid, 'checkin');
  }
}

export function stopActivitiesSubscriptionFlow(ctx: DatingSafetyContext): void {
  const unsubAct = ctx.getUnsubscribeActivities();
  if (unsubAct) {
    unsubAct();
    ctx.setUnsubscribeActivities(null);
  }
  const unsubWait = ctx.getUnsubscribeActivitiesAuthWait();
  if (unsubWait) {
    unsubWait();
    ctx.setUnsubscribeActivitiesAuthWait(null);
  }
  ctx.setActivitiesSubscribedUid(null);
}

export function attachActivitiesSubscriptionFlow(
  ctx: DatingSafetyContext,
  uid?: string
): void {
  if (!uid) return;
  if (ctx.getUnsubscribeActivities() && ctx.getActivitiesSubscribedUid() === uid) {
    ctx.ui.updateActivities(ctx.getHubActivities(), uid);
    return;
  }
  stopActivitiesSubscriptionFlow(ctx);

  if (!isAuthValidAndNonAnonymous()) {
    const auth = getFirebaseAuth();
    const switchNonce = ctx.getActiveSwitchNonce();
    if (auth) {
      const waitUnsub = onAuthStateChanged(auth, (resolved) => {
        if (
          resolved &&
          !resolved.isAnonymous &&
          resolved.uid === uid &&
          ctx.getActiveSwitchNonce() === switchNonce &&
          ctx.getCurrentSession()?.userId === uid
        ) {
          const prevWait = ctx.getUnsubscribeActivitiesAuthWait();
          if (prevWait) {
            prevWait();
            ctx.setUnsubscribeActivitiesAuthWait(null);
          }
          attachActivitiesSubscriptionFlow(ctx, uid);
        }
      });
      ctx.setUnsubscribeActivitiesAuthWait(waitUnsub);
    }
    return;
  }

  ctx.setActivitiesSubscribedUid(uid);
  const unsub = subscribeToUserActivities(uid, (activities) => {
    if (ctx.getActivitiesSubscribedUid() !== uid) return;
    ctx.setHubActivities(activities);
    ctx.ui.updateActivities(activities, uid);
  });
  ctx.setUnsubscribeActivities(unsub);
}

export function attachActiveChatMatchGuardFlow(
  ctx: DatingSafetyContext,
  participantA: string,
  participantB: string,
  conversationId: string
): void {
  const prev = ctx.getUnsubscribeActiveChatMatch();
  if (prev) {
    prev();
    ctx.setUnsubscribeActiveChatMatch(null);
  }
  if (!participantA || !participantB || !isAuthValidAndNonAnonymous()) return;
  const matchId = buildDatingMatchId(participantA, participantB);
  const unsub = subscribeToDatingMatchById(matchId, (match) => {
    const sessionSnapshot = ctx.getCurrentSession();
    if (match?.status === 'unmatched' && sessionSnapshot?.conversationId === conversationId) {
      const uid = getCurrentAuthUser()?.uid || sessionSnapshot.userId;
      const currentMatches = ctx.getHubDatingMatches();
      const nextMatches = currentMatches.some((m) => m.matchId === match.matchId)
        ? currentMatches.map((m) => (m.matchId === match.matchId ? match : m))
        : [match, ...currentMatches];
      ctx.setHubDatingMatches(nextMatches);
      saveLocalDatingMatches(uid, nextMatches);
      void ctx.openBilateralHub(sessionSnapshot).then(() => {
        ctx.ui.showTemporaryNotice(t('dating.unmatchedChatClosed'));
      });
    }
  });
  ctx.setUnsubscribeActiveChatMatch(unsub);
}

export function collectMatchedPartnerUids(uid: string, sourceMatches: DatingMatch[]): Set<string> {
  const out = new Set<string>();
  const combined = [...sourceMatches, ...loadLocalDatingMatches(uid)];
  for (const m of combined) {
    if (m.participantA === uid && m.participantB) {
      out.add(m.participantB);
    } else if (m.participantB === uid && m.participantA) {
      out.add(m.participantA);
    }
  }
  return out;
}

export async function handleLoadDatingWorkspaceFlow(ctx: DatingSafetyContext): Promise<{
  profile: DatingProfile | null;
  filters: DatingDiscoveryFilters;
  discovery: DatingDiscoveryResult | null;
  matches: DatingMatch[];
  pendingPhotoUpload: PendingPhotoUploadRecord | null;
  storageHealth: StorageAvailabilityResult | null;
}> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const [profile, pendingPhotoUpload, storageHealth] = await Promise.all([
    getOwnDatingProfile(uid),
    getPendingPhotoUpload(uid).catch(() => null),
    probeFirebaseStorageAvailability({ forceRefresh: true }).catch(() => null),
  ]);
  if (profile) {
    ctx.ui.refreshAccountAvatars(uid, getOwnCachedPhotoUrl(uid) ?? null);
    void recordUserWeeklyActivityIfNeeded({
      uid,
      city: profile.city,
      cityKey: profile.cityKey,
      countryCode: profile.countryCode,
    });
    void recordFunnelMilestoneIfNeeded(uid, 'onboarding');
    if (profile.photoStatus === 'approved') {
      void recordFunnelMilestoneIfNeeded(uid, 'foto_aprovada');
    }
  }
  const filters = loadSavedDatingFilters(
    uid,
    profile?.seeking || 'all',
    profile?.countryCode || ''
  );
  const currentMatches = ctx.getHubDatingMatches();
  const rawMatches = currentMatches.length > 0 ? currentMatches : loadLocalDatingMatches(uid);
  const matchedPartnerUids = collectMatchedPartnerUids(uid, rawMatches);
  let discovery: DatingDiscoveryResult | null = null;
  if (!profile?.suspended) {
    discovery = await discoverDatingProfiles({
      viewerUid: uid,
      viewerProfile: profile,
      filters,
      matchedPartnerUids,
    });
  }
  const matches = filterUnblockedDatingMatchesHelper(ctx, rawMatches, uid);
  return { profile, filters, discovery, matches, pendingPhotoUpload, storageHealth };
}

export async function handleSaveDatingProfileFlow(
  ctx: DatingSafetyContext,
  input: DatingProfileInput,
  existingProfile?: DatingProfile | null
): Promise<{
  profile: DatingProfile;
  discovery: DatingDiscoveryResult | null;
  pendingOfflineSync: boolean;
}> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const talk2tmId = ctx.getCurrentSession()?.talk2tmId;
  if (!talk2tmId) {
    throw new Error(t('err.identityNeededInvite'));
  }
  const baseHint = existingProfile !== undefined ? existingProfile : loadSavedDatingProfile(uid) ?? undefined;
  const { profile, pendingOfflineSync } = await upsertOwnDatingProfileWithSyncMeta(
    uid,
    talk2tmId,
    input,
    { existingProfile: baseHint }
  );
  void recordUserWeeklyActivityIfNeeded({
    uid,
    city: profile.city,
    cityKey: profile.cityKey,
    countryCode: profile.countryCode,
    forceCitySync: true,
  });
  void recordFunnelMilestoneIfNeeded(uid, 'onboarding');
  const filters = loadSavedDatingFilters(uid, profile.seeking, profile.countryCode);
  saveLocalDatingFilters(uid, filters);

  return { profile, discovery: null, pendingOfflineSync };
}

export async function handleSetDatingVisibilityFlow(
  ctx: DatingSafetyContext,
  opts: { discoverable?: boolean; paused?: boolean }
): Promise<DatingProfile> {
  const uid = await ctx.ensureActiveNonAnonUid();
  return await setDatingProfileVisibility(uid, opts, {
    existingProfile: loadSavedDatingProfile(uid),
  });
}

export async function handleUploadDatingPhotoFlow(
  ctx: DatingSafetyContext,
  params: {
    blob: Blob;
    blurDataUrl?: string | null;
    existingProfile?: DatingProfile | null;
    expectedGeneration?: number;
    onProgress?: (percent: number) => void;
  }
): Promise<DatingProfile> {
  const startNonce = ctx.getActiveSwitchNonce();
  const uid = await ctx.ensureActiveNonAnonUid();
  const prevCtrl = ctx.getDatingPhotoAbortController();
  if (prevCtrl) {
    try {
      prevCtrl.abort();
    } catch {
      // ignora
    }
    ctx.setDatingPhotoAbortController(null);
  }
  const controller = new AbortController();
  ctx.setDatingPhotoAbortController(controller);

  try {
    const updated = await updateOwnDatingPhoto({
      uid,
      fileBlob: params.blob,
      blurDataUrl: params.blurDataUrl,
      existingProfile: params.existingProfile ?? loadSavedDatingProfile(uid),
      expectedGeneration: params.expectedGeneration,
      signal: controller.signal,
      onProgress: params.onProgress,
    });
    if (ctx.getActiveSwitchNonce() !== startNonce || ctx.getCurrentSession()?.userId !== uid) {
      throw new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
    }
    ctx.ui.refreshAccountAvatars(uid, getOwnCachedPhotoUrl(uid) ?? updated.photoUrl ?? null);
    const session = ctx.getCurrentSession();
    if (session?.talk2tmId) {
      const publicPhotoUrl =
        updated.photoStatus === 'approved' ? (updated.photoUrl ?? null) : null;
      void syncPublicDirectoryPhotoIfEnabled({
        uid,
        talk2tmId: session.talk2tmId,
        displayName: session.displayName,
        username: session.username,
        photoUrl: publicPhotoUrl,
        photoStatus: updated.photoStatus ?? 'pending',
      });
    }
    return updated;
  } finally {
    if (ctx.getDatingPhotoAbortController() === controller) {
      ctx.setDatingPhotoAbortController(null);
    }
  }
}

export async function handleRemoveDatingPhotoFlow(
  ctx: DatingSafetyContext
): Promise<DatingProfile> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const prevCtrl = ctx.getDatingPhotoAbortController();
  if (prevCtrl) {
    try {
      prevCtrl.abort();
    } catch {
      // ignora
    }
    ctx.setDatingPhotoAbortController(null);
  }
  await clearPendingPhotoUpload(uid).catch(() => {});
  const updated = await removeOwnDatingPhoto(uid, {
    existingProfile: loadSavedDatingProfile(uid),
  });
  ctx.ui.refreshAccountAvatars(uid, null);
  const session = ctx.getCurrentSession();
  if (session?.talk2tmId) {
    void syncPublicDirectoryPhotoIfEnabled({
      uid,
      talk2tmId: session.talk2tmId,
      displayName: session.displayName,
      username: session.username,
      photoUrl: null,
      photoStatus: 'none',
    });
  }
  return updated;
}

export async function handleDiscoverDatingFlow(
  ctx: DatingSafetyContext,
  filters: DatingDiscoveryFilters,
  cursorUpdatedAt?: string
): Promise<DatingDiscoveryResult> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const profile = loadSavedDatingProfile(uid) ?? (await getOwnDatingProfile(uid));
  const cleanFilters = validateDatingFilters(filters, profile?.countryCode || '');
  saveLocalDatingFilters(uid, cleanFilters);
  const matchedPartnerUids = collectMatchedPartnerUids(uid, ctx.getHubDatingMatches());
  return await discoverDatingProfiles({
    viewerUid: uid,
    viewerProfile: profile,
    filters: cleanFilters,
    cursorUpdatedAt,
    matchedPartnerUids,
  });
}

export async function handleEvaluateDatingProfileFlow(
  ctx: DatingSafetyContext,
  targetUid: string,
  decision: DatingEvaluationDecision
): Promise<void> {
  const uid = await ctx.ensureActiveNonAnonUid();
  await recordDatingEvaluation(uid, targetUid, decision);
}

export async function handleLikeDatingCandidateFlow(
  ctx: DatingSafetyContext,
  candidate: DatingProfile
): Promise<DatingLikeResult> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const viewerProfile = await getOwnDatingProfile(uid);
  if (!viewerProfile) {
    throw new Error(t('dating.errProfileNotFound'));
  }
  const res = await sendSecretDatingLike({ viewerProfile, candidate });
  void recordFunnelMilestoneIfNeeded(uid, 'primeira_interacao');
  if (res.matched && res.match) {
    ctx.addNotifiedUnseenMatchId(res.match.matchId);
    const currentMatches = ctx.getHubDatingMatches();
    const nextMatches = currentMatches.some((m) => m.matchId === res.match!.matchId)
      ? currentMatches.map((m) => (m.matchId === res.match!.matchId ? res.match! : m))
      : [res.match, ...currentMatches];
    ctx.setHubDatingMatches(nextMatches);
    saveLocalDatingMatches(uid, nextMatches);
    if (res.conversation) {
      await saveLocalConversation(res.conversation).catch(() => {});
      await saveLocalRoom(conversationToRoom(res.conversation)).catch(() => {});
      ctx.prependHubConversationIfMissing(res.conversation);
    }
    ctx.ui.updateDatingMatches(filterUnblockedDatingMatchesHelper(ctx, nextMatches, uid), uid);
    ctx.renderConnectHubData();
  } else {
    ctx.maybePromptJitNotifications();
  }
  return res;
}

export async function handleOpenDatingMatchChatFlow(
  ctx: DatingSafetyContext,
  match: DatingMatch
): Promise<void> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const updatedMatch = await markDatingMatchSeen(match, uid);
  if (updatedMatch) {
    const nextMatches = ctx.getHubDatingMatches().map((m) =>
      m.matchId === updatedMatch.matchId ? updatedMatch : m
    );
    ctx.setHubDatingMatches(nextMatches);
    ctx.ui.updateDatingMatches(filterUnblockedDatingMatchesHelper(ctx, nextMatches, uid), uid);
  }
  const conv = await ensureConversationForDatingMatch(match);
  await saveLocalConversation(conv).catch(() => {});
  await saveLocalRoom(conversationToRoom(conv)).catch(() => {});
  await ctx.connectToConversation(conv.conversationId);
}

export async function handleUnmatchDatingFlow(
  ctx: DatingSafetyContext,
  matchId: string
): Promise<void> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const updated = await unmatchDatingConnection(matchId, uid);
  const currentMatches = ctx.getHubDatingMatches();
  const nextMatches = currentMatches.some((m) => m.matchId === updated.matchId)
    ? currentMatches.map((m) => (m.matchId === updated.matchId ? updated : m))
    : [updated, ...currentMatches];
  ctx.setHubDatingMatches(nextMatches);
  saveLocalDatingMatches(uid, nextMatches);
  ctx.ui.updateDatingMatches(filterUnblockedDatingMatchesHelper(ctx, nextMatches, uid), uid);
  ctx.renderConnectHubData();
  ctx.ui.showTemporaryNotice(t('dating.unmatchDoneNotice'));
}

export async function handleMarkDatingMatchSeenFlow(
  ctx: DatingSafetyContext,
  match: DatingMatch
): Promise<void> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const updated = await markDatingMatchSeen(match, uid);
  if (updated) {
    const nextMatches = ctx.getHubDatingMatches().map((m) =>
      m.matchId === updated.matchId ? updated : m
    );
    ctx.setHubDatingMatches(nextMatches);
    ctx.ui.updateDatingMatches(filterUnblockedDatingMatchesHelper(ctx, nextMatches, uid), uid);
  }
}

export async function handleReportTargetFlow(
  ctx: DatingSafetyContext,
  params: {
    targetUid: string;
    targetTalk2tmId?: string;
    targetDisplayName?: string;
    sourceType: ReportSourceType;
    channelId?: string;
    itemRefId?: string;
    reason: ReportReason;
    details?: string;
    evidenceSnapshot: string;
  }
): Promise<void> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const talk2tmId = ctx.getCurrentSession()?.talk2tmId;
  if (!talk2tmId) {
    throw new Error(t('err.identityNeededInvite'));
  }
  await submitModerationReport({
    reporterUid: uid,
    reporterTalk2tmId: talk2tmId,
    ...params,
  });
}

export async function handleBlockUserFlow(
  ctx: DatingSafetyContext,
  targetUid: string,
  _targetName: string
): Promise<void> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const session = ctx.getCurrentSession();
  await blockUserConnection({
    blockerUid: uid,
    blockerTalk2tmId: session?.talk2tmId,
    blockedUid: targetUid,
  });
  ctx.getBlockedPeerUids().add(targetUid);

  const room = ctx.getCurrentRoom();
  const activeConvPartner =
    session?.conversationId && room
      ? getConversationPartnerUidHelper(room, uid)
      : null;

  if (activeConvPartner && activeConvPartner === targetUid && session) {
    await ctx.openBilateralHub(session);
    ctx.ui.showTemporaryNotice(t('safety.blockedDoneNotice'));
    return;
  }

  syncBlockedStateAcrossViewsHelper(ctx, uid);
  if (ctx.ui.getActiveConnectTab() !== 'dating') {
    ctx.ui.showConnectFeedback(t('safety.blockedDoneNotice'));
  }
}
