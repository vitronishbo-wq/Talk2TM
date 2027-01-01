import { onAuthStateChanged } from 'firebase/auth';
import { Unsubscribe } from 'firebase/firestore';
import { conversationToRoom } from '../conversation';
import {
  cacheCandidatePhotoUrl,
  getDatingMatchPartner,
  getOwnApprovedPhotoUrl,
  getOwnCachedPhotoUrl,
  getUnmatchedConversationIds,
  getUnseenDatingMatches,
  invalidateCandidatePhotoUrl,
  loadLocalDatingMatches,
  loadSavedDatingProfile,
  subscribeToDatingMatches,
} from '../dating';
import {
  acceptConversationInvite,
  cancelConversationInvite,
  declineConversationInvite,
  fetchUserProfileByTalk2tmId,
  getConversationById,
  getCurrentAuthUser,
  getFirebaseAuth,
  getOrCreateConversation,
  isAuthValidAndNonAnonymous,
  sendConversationInviteByPhone,
  sendConversationInviteByUsername,
  sendConversationInviteToPublicUser,
  subscribeToIncomingInvites,
  subscribeToOutgoingInvites,
  subscribeToUserConversations,
  waitForAuthCompletion,
} from '../firebase/firestore';
import { recordFunnelMilestoneIfNeeded } from '../growth';
import { t } from '../i18n';
import { restoreLocalIdentity } from '../identity';
import { dispatchDiscreetNotification } from '../notifications';
import {
  ensureInitialPublicDirectorySync,
  fetchExplorableProfileDetails,
  fetchPublicDirectoryPeople,
  getDefaultUserPrivacy,
  loadLocalCachedUserPrivacy,
  loadUserPrivacySettings,
  resolveUsernameToProfileTarget,
  saveAndSyncUserPrivacy,
} from '../privacy';
import {
  buildCanonicalReferralUrl,
  buildDirectUsernameInviteUrl,
  buildWhatsAppReferralShareUrl,
  clearPendingInviteUsername,
  deriveDeterministicReferralCode,
  fetchOwnReferralMetrics,
  getPendingInviteUsername,
  loadCachedReferralMetrics,
} from '../referral';
import { loadLocalBlockedUids } from '../safety';
import {
  getLocalConversationsForUser,
  saveLocalConversation,
  saveLocalRoom,
  saveSession,
} from '../storage/indexeddb';
import {
  ConnectionState,
  Conversation,
  ConversationInvite,
  DatingMatch,
  ExplorableProfileTarget,
  PublicDirectoryEntry,
  Room,
  UserPrivacySettings,
  UserSession,
} from '../types';
import type { AppSettings } from '../config';
import type { ChatUI } from '../ui/dom';
import type { MediaExchangeCoordinator } from '../media/engine';

export interface ConnectHubContext {
  ui: ChatUI;
  mediaCoordinator: MediaExchangeCoordinator;
  getAppSettings: () => AppSettings;
  getCurrentSession: () => UserSession | null;
  setCurrentSession: (session: UserSession | null) => void;
  setCurrentRoom: (room: Room | null) => void;
  getIsEphemeralSession: () => boolean;
  getActiveSwitchNonce: () => number;
  getBlockedPeerUids: () => Set<string>;
  setBlockedPeerUids: (uids: Set<string>) => void;
  getHubIncomingInvites: () => ConversationInvite[];
  setHubIncomingInvites: (invites: ConversationInvite[]) => void;
  getHubOutgoingInvites: () => ConversationInvite[];
  setHubOutgoingInvites: (invites: ConversationInvite[]) => void;
  getHubConversations: () => Conversation[];
  setHubConversations: (convs: Conversation[]) => void;
  getHubHasRemoteConversationsSnapshot: () => boolean;
  setHubHasRemoteConversationsSnapshot: (val: boolean) => void;
  getHubDatingMatches: () => DatingMatch[];
  setHubDatingMatches: (matches: DatingMatch[]) => void;
  getKnownAcceptedInviteIds: () => Set<string>;
  getKnownIncomingInviteIds: () => Set<string>;
  getHasInitializedIncomingInvites: () => boolean;
  setHasInitializedIncomingInvites: (val: boolean) => void;
  getNotifiedUnseenMatchIds: () => Set<string>;
  getNotifiedLivePillKeys: () => Set<string>;
  getResolvedDirectLinkKey: () => string | null;
  setResolvedDirectLinkKey: (key: string | null) => void;
  setCurrentPrivacySettings: (privacy: UserPrivacySettings | null) => void;
  getUnsubscribeMessages: () => Unsubscribe | null;
  setUnsubscribeMessages: (unsub: Unsubscribe | null) => void;
  getUnsubscribeRoom: () => Unsubscribe | null;
  setUnsubscribeRoom: (unsub: Unsubscribe | null) => void;
  getUnsubscribeIncomingInvites: () => Unsubscribe | null;
  setUnsubscribeIncomingInvites: (unsub: Unsubscribe | null) => void;
  getUnsubscribeOutgoingInvites: () => Unsubscribe | null;
  setUnsubscribeOutgoingInvites: (unsub: Unsubscribe | null) => void;
  getUnsubscribeUserConversations: () => Unsubscribe | null;
  setUnsubscribeUserConversations: (unsub: Unsubscribe | null) => void;
  getUnsubscribeDatingMatches: () => Unsubscribe | null;
  setUnsubscribeDatingMatches: (unsub: Unsubscribe | null) => void;
  getUnsubscribeHubAuthWait: () => Unsubscribe | null;
  setUnsubscribeHubAuthWait: (unsub: Unsubscribe | null) => void;
  getConversationPartnerUid: (
    convOrRoom: { participantA?: string; participantB?: string | null } | null | undefined,
    myUid: string
  ) => string | null;
  isPeerBlocked: (myUid: string, peerUid?: string | null) => boolean;
  filterUnblockedDatingMatches: (matches: DatingMatch[], myUid: string) => DatingMatch[];
  stopActiveChatSyncLoop: () => void;
  stopActiveChatMatchSubscription: () => void;
  setConnectionState: (state: ConnectionState) => void;
  startSessionTimeout: () => void;
  resetInactivityTimer: () => void;
  attachOwnProfileSuspensionGuard: (talk2tmId?: string) => void;
  attachUserBlocksSubscription: (uid?: string) => void;
  attachActivitiesSubscription: (uid?: string) => void;
  startMediaCoordinatorIfEligible: (session: UserSession | null) => void;
  syncUnifiedAppBadge: () => void;
  maybePresentIncomingInvitePill: (invite: ConversationInvite) => void;
  maybePromptJitNotifications: () => void;
  isInviteVisibleInCurrentView: () => boolean;
  connectToConversation: (conversationId: string) => Promise<void>;
  handleOpenDatingMatchChat: (match: DatingMatch) => Promise<void>;
  ensureActiveNonAnonUid: () => Promise<string>;
}

export function stopConnectHubListenersFlow(ctx: ConnectHubContext): void {
  const uIn = ctx.getUnsubscribeIncomingInvites();
  if (uIn) {
    uIn();
    ctx.setUnsubscribeIncomingInvites(null);
  }
  const uOut = ctx.getUnsubscribeOutgoingInvites();
  if (uOut) {
    uOut();
    ctx.setUnsubscribeOutgoingInvites(null);
  }
  const uConvs = ctx.getUnsubscribeUserConversations();
  if (uConvs) {
    uConvs();
    ctx.setUnsubscribeUserConversations(null);
  }
  const uMatches = ctx.getUnsubscribeDatingMatches();
  if (uMatches) {
    uMatches();
    ctx.setUnsubscribeDatingMatches(null);
  }
  const uWait = ctx.getUnsubscribeHubAuthWait();
  if (uWait) {
    uWait();
    ctx.setUnsubscribeHubAuthWait(null);
  }
}

export function renderConnectHubDataFlow(ctx: ConnectHubContext): void {
  const myUid = getCurrentAuthUser()?.uid || ctx.getCurrentSession()?.userId || '';
  const unmatchedIds = getUnmatchedConversationIds(ctx.getHubDatingMatches());
  const filteredConvs = ctx.getHubConversations().filter((c) => {
    if (unmatchedIds.has(c.conversationId)) return false;
    const partnerUid = ctx.getConversationPartnerUid(c, myUid);
    return !ctx.isPeerBlocked(myUid, partnerUid);
  });

  ctx.ui.updateConnectHubData({
    incoming: ctx.getHubIncomingInvites().filter((inv) => !ctx.isPeerBlocked(myUid, inv.fromUid)),
    outgoing: ctx.getHubOutgoingInvites().filter((inv) => !ctx.isPeerBlocked(myUid, inv.toUid)),
    conversations: filteredConvs,
  });
  ctx.syncUnifiedAppBadge();
}

export async function preloadLocalHubConversationsFlow(
  ctx: ConnectHubContext,
  uid: string
): Promise<void> {
  if (!uid) return;
  const cached = await getLocalConversationsForUser(uid).catch(() => []);
  if (
    ctx.getHubHasRemoteConversationsSnapshot() ||
    !ctx.ui.isConnectViewActive() ||
    ctx.getCurrentSession()?.userId !== uid
  ) {
    return;
  }
  if (cached.length > 0) {
    ctx.setHubConversations(cached);
    renderConnectHubDataFlow(ctx);
  }
}

export function refreshDirectProfileLinkStateFlow(
  ctx: ConnectHubContext,
  uid: string,
  privacy: UserPrivacySettings
): void {
  if (!ctx.ui) return;
  const username = ctx.getCurrentSession()?.username || '';
  if (!username || privacy.visibility === 'private') {
    ctx.ui.updateDirectProfileLink(null);
    return;
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const code = loadCachedReferralMetrics(uid)?.referralCode || deriveDeterministicReferralCode(uid);
  const directUrl = buildDirectUsernameInviteUrl(origin, username, code);
  ctx.ui.updateDirectProfileLink(directUrl);
}

export function renderImmediateReferralMetricsFlow(ctx: ConnectHubContext, uid: string): void {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const cached = loadCachedReferralMetrics(uid);
  if (cached) {
    ctx.ui.updateReferralMetrics(cached);
    return;
  }
  const code = deriveDeterministicReferralCode(uid);
  const inviteUrl = buildCanonicalReferralUrl(origin, code);
  const shareText = t('referral.whatsappShareText', { url: inviteUrl });
  ctx.ui.updateReferralMetrics({
    referralCode: code,
    inviteUrl,
    whatsappUrl: buildWhatsAppReferralShareUrl(shareText),
    invitesSharedCount: 0,
    convertedCount: 0,
  });
}

export async function refreshOwnReferralMetricsFlow(
  ctx: ConnectHubContext,
  uid: string,
  displayName: string
): Promise<void> {
  const session = ctx.getCurrentSession();
  if (!session || session.userId !== uid) return;
  const switchNonce = ctx.getActiveSwitchNonce();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const summary = await fetchOwnReferralMetrics(
    uid,
    displayName,
    origin,
    (inviteUrl) => t('referral.whatsappShareText', { url: inviteUrl })
  ).catch(() => null);
  if (
    summary &&
    ctx.getActiveSwitchNonce() === switchNonce &&
    ctx.getCurrentSession()?.userId === uid &&
    ctx.ui.isConnectViewActive()
  ) {
    ctx.ui.updateReferralMetrics(summary);
  }
}

export async function openBilateralHubFlow(
  ctx: ConnectHubContext,
  session: UserSession
): Promise<void> {
  ctx.stopActiveChatSyncLoop();
  ctx.stopActiveChatMatchSubscription();
  const uMsgs = ctx.getUnsubscribeMessages();
  if (uMsgs) {
    uMsgs();
    ctx.setUnsubscribeMessages(null);
  }
  const uRoom = ctx.getUnsubscribeRoom();
  if (uRoom) {
    uRoom();
    ctx.setUnsubscribeRoom(null);
  }

  const hubSession: UserSession = {
    ...session,
    roomId: '',
    conversationId: undefined,
  };
  ctx.setCurrentSession(hubSession);
  ctx.setCurrentRoom(null);
  if (!ctx.getIsEphemeralSession()) {
    saveSession(hubSession);
  }

  const existingConvs = ctx.getHubConversations();
  const sameHubConversations =
    existingConvs.length > 0 &&
    existingConvs.every(
      (c) => c.participantA === hubSession.userId || c.participantB === hubSession.userId
    );

  ctx.setHubIncomingInvites([]);
  ctx.setHubOutgoingInvites([]);
  ctx.setHubHasRemoteConversationsSnapshot(false);
  if (!sameHubConversations) {
    ctx.setHubConversations([]);
    ctx.getNotifiedUnseenMatchIds().clear();
  }
  ctx.getKnownAcceptedInviteIds().clear();
  const localMatches = loadLocalDatingMatches(hubSession.userId);
  ctx.setHubDatingMatches(localMatches);
  ctx.setBlockedPeerUids(new Set(loadLocalBlockedUids(hubSession.userId)));

  ctx.ui.showConnectView(hubSession, { isEphemeral: ctx.getIsEphemeralSession() });
  const immediatePrivacy =
    loadLocalCachedUserPrivacy(hubSession.userId) || getDefaultUserPrivacy(hubSession.userId);
  ctx.setCurrentPrivacySettings(immediatePrivacy);
  ctx.ui.updateAccountPrivacyState(immediatePrivacy);
  renderImmediateReferralMetricsFlow(ctx, hubSession.userId);
  refreshDirectProfileLinkStateFlow(ctx, hubSession.userId, immediatePrivacy);
  ctx.setConnectionState(navigator.onLine ? 'online' : 'offline');
  ctx.startSessionTimeout();
  ctx.resetInactivityTimer();
  ctx.ui.updateDatingMatches(
    ctx.filterUnblockedDatingMatches(localMatches, hubSession.userId),
    hubSession.userId
  );
  renderConnectHubDataFlow(ctx);

  const pendingDirectU = getPendingInviteUsername();
  if (pendingDirectU && pendingDirectU.toLowerCase() !== (hubSession.username || '').toLowerCase()) {
    ctx.ui.setPendingDirectInviteUsername(pendingDirectU, { switchToConnections: true });
  } else if (pendingDirectU && pendingDirectU.toLowerCase() === (hubSession.username || '').toLowerCase()) {
    clearPendingInviteUsername();
  }

  void preloadLocalHubConversationsFlow(ctx, hubSession.userId);

  const switchNonce = ctx.getActiveSwitchNonce();

  if (!isAuthValidAndNonAnonymous()) {
    await waitForAuthCompletion(3000);
  }

  const activeSession = ctx.getCurrentSession();
  if (
    ctx.getActiveSwitchNonce() !== switchNonce ||
    !activeSession ||
    activeSession.userId !== hubSession.userId
  ) {
    return;
  }

  const effectiveUid = getCurrentAuthUser()?.uid || hubSession.userId;
  if (activeSession.userId !== effectiveUid) {
    return;
  }
  if (activeSession.talk2tmId) {
    ctx.attachOwnProfileSuspensionGuard(activeSession.talk2tmId);
  }
  ctx.attachUserBlocksSubscription(effectiveUid);
  ctx.attachActivitiesSubscription(effectiveUid);
  attachConnectHubListenersFlow(ctx, hubSession);
  ctx.startMediaCoordinatorIfEligible(hubSession);
  if (ctx.mediaCoordinator.getPendingContextRequests().length > 0) {
    ctx.ui.updateIncomingMediaRequests(ctx.mediaCoordinator.getPendingContextRequests());
  }
  if (isAuthValidAndNonAnonymous() && ctx.getActiveSwitchNonce() === switchNonce) {
    void refreshOwnReferralMetricsFlow(ctx, effectiveUid, hubSession.displayName);
    if (hubSession.talk2tmId) {
      void ensureInitialPublicDirectorySync({
        uid: effectiveUid,
        talk2tmId: hubSession.talk2tmId,
        displayName: hubSession.displayName,
        username: hubSession.username,
      })
        .then((syncedPrivacy) => {
          if (
            ctx.getActiveSwitchNonce() === switchNonce &&
            ctx.getCurrentSession()?.userId === effectiveUid &&
            ctx.ui.isConnectViewActive()
          ) {
            ctx.setCurrentPrivacySettings(syncedPrivacy);
            ctx.ui.updateAccountPrivacyState(syncedPrivacy);
            refreshDirectProfileLinkStateFlow(ctx, effectiveUid, syncedPrivacy);
          }
        })
        .catch(() => {});
      void ctx.ui.refreshPublicDirectory();
      void import('../dating')
        .then((m) => m.getOwnDatingProfile(effectiveUid))
        .then((profile) => {
          if (
            profile &&
            ctx.getActiveSwitchNonce() === switchNonce &&
            ctx.getCurrentSession()?.userId === effectiveUid &&
            ctx.ui.isConnectViewActive()
          ) {
            ctx.ui.refreshAccountAvatars(effectiveUid, getOwnCachedPhotoUrl(effectiveUid) ?? null);
          }
        })
        .catch(() => {});
    }
    if (pendingDirectU && pendingDirectU.toLowerCase() !== (hubSession.username || '').toLowerCase()) {
      void maybeOpenPendingDirectInviteSheetFlow(ctx, hubSession);
    }
  }
}

export function attachConnectHubListenersFlow(
  ctx: ConnectHubContext,
  session: UserSession
): void {
  stopConnectHubListenersFlow(ctx);
  const currSession = ctx.getCurrentSession();
  if (!currSession || currSession.userId !== session.userId) {
    return;
  }

  if (!isAuthValidAndNonAnonymous()) {
    const auth = getFirebaseAuth();
    const switchNonce = ctx.getActiveSwitchNonce();
    if (auth) {
      const waitUnsub = onAuthStateChanged(auth, (resolved) => {
        if (
          resolved &&
          !resolved.isAnonymous &&
          ctx.getActiveSwitchNonce() === switchNonce &&
          ctx.getCurrentSession()?.userId === session.userId &&
          (!session.talk2tmId || resolved.uid === session.userId) &&
          ctx.ui.isConnectViewActive()
        ) {
          if (session.talk2tmId) {
            ctx.attachOwnProfileSuspensionGuard(session.talk2tmId);
          }
          ctx.attachUserBlocksSubscription(resolved.uid);
          ctx.attachActivitiesSubscription(resolved.uid);
          attachConnectHubListenersFlow(ctx, { ...session, userId: resolved.uid });
          void refreshOwnReferralMetricsFlow(ctx, resolved.uid, session.displayName);
        }
      });
      ctx.setUnsubscribeHubAuthWait(waitUnsub);
    }
    return;
  }

  const authUid = getCurrentAuthUser()?.uid;
  if (session.talk2tmId && authUid && authUid !== session.userId) {
    return;
  }
  const myUid = session.talk2tmId ? session.userId : authUid || session.userId;
  let initialOutgoingSnapshot = true;

  ctx.setUnsubscribeIncomingInvites(
    subscribeToIncomingInvites(myUid, (invites) => {
      ctx.setHubIncomingInvites(invites);
      renderConnectHubDataFlow(ctx);

      const visibleIncoming = invites.filter((inv) => !ctx.isPeerBlocked(myUid, inv.fromUid));
      const isInitial = !ctx.getHasInitializedIncomingInvites();
      ctx.setHasInitializedIncomingInvites(true);
      const knownIds = ctx.getKnownIncomingInviteIds();
      const newlyArrived = isInitial
        ? visibleIncoming
        : visibleIncoming.filter((inv) => !knownIds.has(inv.inviteId));
      visibleIncoming.forEach((inv) => knownIds.add(inv.inviteId));

      if (newlyArrived.length > 0) {
        const latestInvite = newlyArrived[0];
        ctx.maybePresentIncomingInvitePill(latestInvite);
        if (!isInitial) {
          const isInviteForeground =
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible' &&
            ctx.isInviteVisibleInCurrentView();
          void dispatchDiscreetNotification({
            kind: 'invite',
            settings: ctx.getAppSettings(),
            eventKey: latestInvite.inviteId,
            isAppForegroundContext: isInviteForeground,
          });
        }
      }
    })
  );

  ctx.setUnsubscribeOutgoingInvites(
    subscribeToOutgoingInvites(myUid, (invites) => {
      ctx.setHubOutgoingInvites(invites);
      const knownAccepted = ctx.getKnownAcceptedInviteIds();
      if (initialOutgoingSnapshot) {
        initialOutgoingSnapshot = false;
        invites.forEach((inv) => {
          if (inv.status === 'accepted') {
            knownAccepted.add(inv.inviteId);
          }
        });
      } else {
        const newlyAccepted = invites.find(
          (inv) =>
            inv.status === 'accepted' &&
            !knownAccepted.has(inv.inviteId) &&
            !ctx.isPeerBlocked(myUid, inv.toUid)
        );
        if (newlyAccepted && ctx.ui.isConnectViewActive()) {
          knownAccepted.add(newlyAccepted.inviteId);
          void openAcceptedConversationFromInviteFlow(ctx, newlyAccepted, session);
        }
      }
      renderConnectHubDataFlow(ctx);
    })
  );

  ctx.setUnsubscribeUserConversations(
    subscribeToUserConversations(myUid, (conversations, meta) => {
      if (meta?.fromCache && conversations.length === 0 && ctx.getHubConversations().length > 0) {
        return;
      }
      ctx.setHubHasRemoteConversationsSnapshot(!meta?.fromCache || conversations.length > 0);
      ctx.setHubConversations(conversations);
      conversations.forEach((c) => saveLocalConversation(c).catch(() => {}));
      renderConnectHubDataFlow(ctx);
    })
  );

  ctx.setUnsubscribeDatingMatches(
    subscribeToDatingMatches(myUid, (matches) => {
      ctx.setHubDatingMatches(matches);
      const visibleMatches = ctx.filterUnblockedDatingMatches(matches, myUid);
      renderConnectHubDataFlow(ctx);
      ctx.ui.updateDatingMatches(visibleMatches, myUid);

      const unseen = getUnseenDatingMatches(visibleMatches, myUid);
      const isMatchesForeground =
        ctx.ui.isConnectViewActive() &&
        ctx.ui.getActiveHubDest() === 'matches' &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible';
      const notifiedMatches = ctx.getNotifiedUnseenMatchIds();
      const notifiedPills = ctx.getNotifiedLivePillKeys();
      for (const m of unseen) {
        if (!notifiedMatches.has(m.matchId)) {
          notifiedMatches.add(m.matchId);
          if (!isMatchesForeground && !ctx.ui.isEmailGateOpen()) {
            const partner = getDatingMatchPartner(m, myUid);
            const partnerName = partner.displayName || partner.talk2tmId;
            const pillKey = `match:${m.matchId}`;
            if (!notifiedPills.has(pillKey)) {
              notifiedPills.add(pillKey);
              ctx.ui.showLiveNotificationPill({
                key: pillKey,
                kind: 'match',
                title: t('notifications.pillMatchTitle', { name: partnerName }),
                subtitle: t('notifications.pillMatchSubtitle'),
                actionLabel: t('notifications.pillMatchAction'),
                avatarName: partnerName,
                avatarSeed: partner.uid || partnerName,
                avatarPhotoUrl: ctx.ui.getPeerAvatarPhoto(partner.uid || ''),
                durationMs: 10_000,
                onAction: async () => {
                  await ctx.handleOpenDatingMatchChat(m);
                },
                onInspect: partner.uid
                  ? () => {
                      ctx.ui.openUniversalProfileSheet({
                        uid: partner.uid,
                        talk2tmId: partner.talk2tmId,
                        displayName: partnerName,
                        photoUrl: ctx.ui.getPeerAvatarPhoto(partner.uid) || null,
                        matchId: m.matchId,
                        conversationId: m.conversationId,
                        source: 'pill',
                      });
                    }
                  : undefined,
              });
            }
          }
          void dispatchDiscreetNotification({
            kind: 'match',
            settings: ctx.getAppSettings(),
            eventKey: m.matchId,
            isAppForegroundContext: isMatchesForeground,
          });
        }
      }
      ctx.syncUnifiedAppBadge();
    })
  );
}

export async function openAcceptedConversationFromInviteFlow(
  ctx: ConnectHubContext,
  invite: ConversationInvite,
  session: UserSession
): Promise<void> {
  if (!session.talk2tmId) return;
  let conv = await getConversationById(invite.conversationId);
  if (!conv && invite.toUid) {
    const partnerProfile = await fetchUserProfileByTalk2tmId(invite.toTalk2tmId).catch(() => null);
    const partnerDisplayName = partnerProfile?.displayName || invite.toTalk2tmId;
    conv = await getOrCreateConversation(
      { uid: session.userId, talk2tmId: session.talk2tmId, displayName: session.displayName },
      { uid: invite.toUid, talk2tmId: invite.toTalk2tmId, displayName: partnerDisplayName }
    ).catch(() => null);
  }
  if (conv) {
    await saveLocalConversation(conv).catch(() => {});
    if (ctx.ui.isConnectViewActive()) {
      await ctx.connectToConversation(conv.conversationId);
    }
  }
}

export async function handleSendInviteFlow(
  ctx: ConnectHubContext,
  target: string | { mode: 'phone' | 'username'; value: string }
): Promise<void> {
  const session = ctx.getCurrentSession();
  if (!session || !session.talk2tmId) {
    throw new Error(t('err.identityNeededInvite'));
  }
  if (!isAuthValidAndNonAnonymous()) {
    await restoreLocalIdentity();
    await waitForAuthCompletion(3000);
  }
  const myUid = getCurrentAuthUser()?.uid || session.userId;
  const fromUser = {
    uid: myUid,
    talk2tmId: session.talk2tmId,
    displayName: session.displayName,
  };

  const mode = typeof target === 'string' ? 'phone' : target.mode;
  const value = typeof target === 'string' ? target : target.value;

  const res =
    mode === 'username'
      ? await sendConversationInviteByUsername(fromUser, value)
      : await sendConversationInviteByPhone(fromUser, value);

  if (mode === 'username') {
    const pending = getPendingInviteUsername();
    const cleanedVal = value.trim().replace(/^@+/, '').toLowerCase();
    if (pending && pending.toLowerCase() === cleanedVal) {
      clearPendingInviteUsername();
      ctx.ui.setPendingDirectInviteUsername(null);
    }
  }

  if (res.status === 'already_connected' && res.conversation) {
    ctx.ui.showConnectFeedback(t('connect.readyOpening'));
    void recordFunnelMilestoneIfNeeded(myUid, 'primeira_interacao');
    await ctx.connectToConversation(res.conversation.conversationId);
  } else {
    if (res.invite?.inviteId && res.targetDisplayName) {
      ctx.ui.cacheOutgoingInviteTargetName(res.invite.inviteId, res.targetDisplayName);
    }
    void recordFunnelMilestoneIfNeeded(myUid, 'primeira_interacao');
    ctx.ui.showConnectFeedback(t('connect.inviteSentTo', { name: res.targetDisplayName || '' }));
    ctx.maybePromptJitNotifications();
  }
}

export async function handleInviteDirectoryPersonFlow(
  ctx: ConnectHubContext,
  person: PublicDirectoryEntry
): Promise<void> {
  const session = ctx.getCurrentSession();
  if (!session || !session.talk2tmId) {
    throw new Error(t('err.identityNeededInvite'));
  }
  if (!isAuthValidAndNonAnonymous()) {
    await restoreLocalIdentity();
    await waitForAuthCompletion(3000);
  }
  const myUid = getCurrentAuthUser()?.uid || session.userId;
  const res = await sendConversationInviteToPublicUser(
    {
      uid: myUid,
      talk2tmId: session.talk2tmId,
      displayName: session.displayName,
    },
    {
      uid: person.uid,
      talk2tmId: person.talk2tmId,
      displayName: person.displayName,
    }
  );
  if (res.status === 'already_connected' && res.conversation) {
    ctx.ui.showConnectFeedback(t('connect.readyOpening'));
    await ctx.connectToConversation(res.conversation.conversationId);
  } else {
    if (res.invite?.inviteId && (res.targetDisplayName || person.displayName)) {
      ctx.ui.cacheOutgoingInviteTargetName(
        res.invite.inviteId,
        res.targetDisplayName || person.displayName
      );
    }
    ctx.ui.showConnectFeedback(
      t('connect.inviteSentTo', { name: res.targetDisplayName || person.displayName })
    );
    ctx.maybePromptJitNotifications();
  }
}

export async function handleFetchExplorableProfileFlow(
  ctx: ConnectHubContext,
  uid: string
): Promise<Partial<ExplorableProfileTarget> | null> {
  const details = await fetchExplorableProfileDetails(uid);
  if (details?.photoUrl && /^https:\/\//i.test(details.photoUrl)) {
    cacheCandidatePhotoUrl(uid, details.photoUrl);
    ctx.ui.refreshAccountAvatars(uid, details.photoUrl);
  } else if (details && Object.prototype.hasOwnProperty.call(details, 'photoUrl') && !details.photoUrl) {
    invalidateCandidatePhotoUrl(uid);
    if (ctx.getCurrentSession()?.userId !== uid) {
      ctx.ui.refreshAccountAvatars(uid, null);
    }
  }
  return details;
}

export async function handleInviteExplorableProfileFlow(
  ctx: ConnectHubContext,
  target: ExplorableProfileTarget
): Promise<void> {
  const session = ctx.getCurrentSession();
  if (!session || !session.talk2tmId) {
    throw new Error(t('err.identityNeededInvite'));
  }
  if (!isAuthValidAndNonAnonymous()) {
    await restoreLocalIdentity();
    await waitForAuthCompletion(3000);
  }
  const myUid = getCurrentAuthUser()?.uid || session.userId;
  const fromUser = {
    uid: myUid,
    talk2tmId: session.talk2tmId,
    displayName: session.displayName,
  };

  let res: {
    status: 'invited' | 'already_connected';
    invite?: ConversationInvite;
    conversation?: Conversation;
    targetDisplayName: string;
  };

  if (target.username) {
    res = await sendConversationInviteByUsername(fromUser, target.username);
    const pending = getPendingInviteUsername();
    if (pending && pending.toLowerCase() === target.username.toLowerCase()) {
      clearPendingInviteUsername();
      ctx.ui.setPendingDirectInviteUsername(null);
    }
  } else if (target.talk2tmId) {
    res = await sendConversationInviteToPublicUser(fromUser, {
      uid: target.uid,
      talk2tmId: target.talk2tmId,
      displayName: target.displayName,
    });
  } else {
    throw new Error(t('err.contactUnavailable'));
  }

  if (res.status === 'already_connected' && res.conversation) {
    ctx.ui.closePublicProfileModal();
    ctx.ui.showConnectFeedback(t('connect.readyOpening'));
    await ctx.connectToConversation(res.conversation.conversationId);
  } else {
    if (res.invite?.inviteId && (res.targetDisplayName || target.displayName)) {
      ctx.ui.cacheOutgoingInviteTargetName(
        res.invite.inviteId,
        res.targetDisplayName || target.displayName
      );
    }
    ctx.ui.showConnectFeedback(
      t('connect.inviteSentTo', { name: res.targetDisplayName || target.displayName })
    );
    ctx.maybePromptJitNotifications();
  }
}

export async function handlePrefillChatConversationFlow(
  ctx: ConnectHubContext,
  conversationId: string,
  draftText: string
): Promise<void> {
  const activeMatch = ctx
    .getHubDatingMatches()
    .find((m) => m.conversationId === conversationId && m.status === 'matched');
  if (activeMatch) {
    await ctx.handleOpenDatingMatchChat(activeMatch);
  } else {
    await ctx.connectToConversation(conversationId);
  }
  ctx.ui.prefillChatMessage(draftText);
}

export async function maybeOpenPendingDirectInviteSheetFlow(
  ctx: ConnectHubContext,
  session: UserSession
): Promise<void> {
  const pendingDirectU = getPendingInviteUsername();
  if (!pendingDirectU) return;
  if (pendingDirectU.toLowerCase() === (session.username || '').toLowerCase()) return;
  if (ctx.ui.isEmailGateOpen() || !ctx.ui.isConnectViewActive()) return;

  const dedupeKey = `${session.userId}:${pendingDirectU.toLowerCase()}`;
  if (ctx.getResolvedDirectLinkKey() === dedupeKey) return;

  if (!isAuthValidAndNonAnonymous()) {
    await waitForAuthCompletion(2500);
  }
  const activeSession = ctx.getCurrentSession();
  if (
    !activeSession ||
    activeSession.userId !== session.userId ||
    ctx.ui.isEmailGateOpen() ||
    !ctx.ui.isConnectViewActive()
  ) {
    return;
  }

  const target = await resolveUsernameToProfileTarget(pendingDirectU).catch(() => null);
  const afterSession = ctx.getCurrentSession();
  if (
    !target ||
    !afterSession ||
    afterSession.userId !== session.userId ||
    ctx.ui.isEmailGateOpen() ||
    !ctx.ui.isConnectViewActive()
  ) {
    return;
  }

  ctx.setResolvedDirectLinkKey(dedupeKey);
  if (target.photoUrl && /^https:\/\//i.test(target.photoUrl)) {
    cacheCandidatePhotoUrl(target.uid, target.photoUrl);
    ctx.ui.refreshAccountAvatars(target.uid, target.photoUrl);
  }
  ctx.ui.openUniversalProfileSheet(target);
}

export async function handleLoadPublicDirectoryFlow(
  ctx: ConnectHubContext,
  cursorUpdatedAt?: string
): Promise<{
  entries: PublicDirectoryEntry[];
  hasMore: boolean;
  nextCursorUpdatedAt?: string;
}> {
  const uid = getCurrentAuthUser()?.uid || ctx.getCurrentSession()?.userId || '';
  return await fetchPublicDirectoryPeople({
    viewerUid: uid,
    blockedUids: ctx.getBlockedPeerUids(),
    pageSize: 20,
    cursorUpdatedAt,
  });
}

export async function handleLoadAccountPrivacyFlow(
  ctx: ConnectHubContext
): Promise<UserPrivacySettings> {
  const uid = ctx.getCurrentSession()?.userId || getCurrentAuthUser()?.uid || '';
  const loaded = await loadUserPrivacySettings(uid);
  ctx.setCurrentPrivacySettings(loaded);
  refreshDirectProfileLinkStateFlow(ctx, uid, loaded);
  return loaded;
}

export async function handleSaveAccountPrivacyFlow(
  ctx: ConnectHubContext,
  privacy: Partial<UserPrivacySettings>
): Promise<UserPrivacySettings> {
  const uid = await ctx.ensureActiveNonAnonUid();
  const session = ctx.getCurrentSession();
  const talk2tmId = session?.talk2tmId;
  if (!talk2tmId || !session) {
    throw new Error(t('err.identityNeededInvite'));
  }
  const localDating = loadSavedDatingProfile(uid);
  const approvedPhoto = getOwnApprovedPhotoUrl(uid);
  const saved = await saveAndSyncUserPrivacy({
    uid,
    talk2tmId,
    displayName: session.displayName,
    username: session.username,
    privacy,
    approvedPhotoUrl: approvedPhoto ?? (localDating ? null : undefined),
    approvedPhotoStatus: localDating?.photoStatus ?? (approvedPhoto ? 'approved' : undefined),
  });
  ctx.setCurrentPrivacySettings(saved);
  ctx.ui.updateAccountPrivacyState(saved);
  refreshDirectProfileLinkStateFlow(ctx, uid, saved);
  return saved;
}

export async function handleAcceptInviteFlow(
  ctx: ConnectHubContext,
  invite: ConversationInvite
): Promise<void> {
  const session = ctx.getCurrentSession();
  if (!session || !session.talk2tmId) {
    throw new Error(t('err.identityNeededAccept'));
  }
  if (!isAuthValidAndNonAnonymous()) {
    await restoreLocalIdentity();
    await waitForAuthCompletion(3000);
  }
  const myUid = getCurrentAuthUser()?.uid || session.userId;
  const conv = await acceptConversationInvite(invite, {
    uid: myUid,
    talk2tmId: session.talk2tmId,
    displayName: session.displayName,
  });
  await saveLocalConversation(conv).catch(() => {});
  await saveLocalRoom(conversationToRoom(conv)).catch(() => {});
  await ctx.connectToConversation(conv.conversationId);
}

export async function handleDeclineInviteFlow(
  ctx: ConnectHubContext,
  inviteId: string
): Promise<void> {
  await declineConversationInvite(inviteId);
  ctx.ui.showConnectFeedback(t('connect.inviteDeclined'));
}

export async function handleCancelInviteFlow(
  ctx: ConnectHubContext,
  inviteId: string
): Promise<void> {
  await cancelConversationInvite(inviteId);
  ctx.ui.showConnectFeedback(t('connect.inviteCancelled'));
}
