import { AppSettings, saveSettings } from '../config';
import { getDatingMatchPartner, getUnseenDatingMatches } from '../dating';
import { getCurrentAuthUser, isAuthValidAndNonAnonymous } from '../firebase/firestore';
import { t } from '../i18n';
import type { MediaExchangeCoordinator } from '../media/engine';
import {
  canUseWebNotifications,
  dispatchDiscreetNotification,
  getWebNotificationPermission,
  hasJitPermissionPrompted,
  markJitPermissionPrompted,
  requestWebNotificationPermission,
  shouldShowJitPermissionPrompt,
  syncAppBadge,
} from '../notifications';
import {
  Conversation,
  ConversationInvite,
  DatingMatch,
  ExplorableProfileTarget,
  Message,
  Room,
  UserSession,
} from '../types';
import type { ChatUI } from '../ui/dom';
import { getLocalLastReadTimestamp, isMessageHiddenLocally } from '../storage/indexeddb';
import { getSelfLastReadFromChannel, maxIsoDate } from '../utils/unread';

export interface MediaNotificationsContext {
  ui: ChatUI;
  mediaCoordinator: MediaExchangeCoordinator;
  getAppSettings: () => AppSettings;
  setAppSettings: (settings: AppSettings) => void;
  getCurrentSession: () => UserSession | null;
  getCurrentRoom: () => Room | null;
  getHubIncomingInvites: () => ConversationInvite[];
  getHubConversations: () => Conversation[];
  getHubDatingMatches: () => DatingMatch[];
  getNotifiedLivePillKeys: () => Set<string>;
  getKnownMonitorMsgIds: () => Set<string>;
  getHasInitializedMonitorMsgs: () => boolean;
  setHasInitializedMonitorMsgs: (val: boolean) => void;
  isPeerBlocked: (myUid: string, peerUid?: string | null) => boolean;
  filterUnblockedDatingMatches: (matches: DatingMatch[], myUid: string) => DatingMatch[];
  handleAcceptInvite: (invite: ConversationInvite) => Promise<void>;
  connectToConversation: (conversationId: string) => Promise<void>;
  maybeOpenPendingDirectInviteSheet: (session: UserSession) => Promise<void>;
  handleFetchExplorableProfile: (uid: string) => Promise<Partial<ExplorableProfileTarget> | null>;
}

export function syncUnifiedAppBadgeFlow(ctx: MediaNotificationsContext): void {
  const session = ctx.getCurrentSession();
  if (!session) {
    syncAppBadge(0, { isDiscreetLock: false });
    return;
  }
  const myUid = getCurrentAuthUser()?.uid || session.userId;
  const incomingCount = ctx
    .getHubIncomingInvites()
    .filter((inv) => !ctx.isPeerBlocked(myUid, inv.fromUid)).length;
  const visibleMatches = ctx.filterUnblockedDatingMatches(ctx.getHubDatingMatches(), myUid);
  const unseenMatchCount = getUnseenDatingMatches(visibleMatches, myUid).length;
  syncAppBadge(incomingCount + unseenMatchCount, { isDiscreetLock: false });
}

export function isInviteVisibleInCurrentViewFlow(ctx: MediaNotificationsContext): boolean {
  return (
    ctx.ui.isConnectViewActive() &&
    ctx.ui.getActiveHubDest() === 'connections' &&
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible'
  );
}

export function maybePresentIncomingInvitePillFlow(
  ctx: MediaNotificationsContext,
  invite: ConversationInvite
): void {
  const key = `invite:${invite.inviteId}`;
  const pills = ctx.getNotifiedLivePillKeys();
  if (pills.has(key)) return;
  if (!ctx.getCurrentSession() || ctx.ui.isEmailGateOpen()) return;
  if (isInviteVisibleInCurrentViewFlow(ctx)) return;

  pills.add(key);
  const senderName = invite.fromDisplayName || t('connect.defaultContact');
  ctx.ui.showLiveNotificationPill({
    key,
    kind: 'invite',
    title: senderName,
    subtitle: t('connect.wantsToChat', { name: senderName }),
    actionLabel: t('notifications.pillInviteAction'),
    avatarName: senderName,
    avatarSeed: invite.fromUid || senderName,
    avatarPhotoUrl: ctx.ui.getPeerAvatarPhoto(invite.fromUid || ''),
    durationMs: 10_000,
    onAction: async () => {
      await ctx.handleAcceptInvite(invite);
    },
    onInspect: invite.fromUid
      ? () => {
          ctx.ui.openUniversalProfileSheet({
            uid: invite.fromUid,
            talk2tmId: invite.fromTalk2tmId,
            displayName: senderName,
            photoUrl: ctx.ui.getPeerAvatarPhoto(invite.fromUid) || null,
            inviteId: invite.inviteId,
            conversationId: invite.conversationId,
            source: 'pill',
          });
        }
      : undefined,
  });
}

export function maybePresentMessageLivePillFlow(
  ctx: MediaNotificationsContext,
  msg: Message
): void {
  const key = `msg:${msg.messageId}`;
  const pills = ctx.getNotifiedLivePillKeys();
  if (pills.has(key)) return;
  if (!ctx.getCurrentSession() || ctx.ui.isEmailGateOpen()) return;
  const isConv = ctx.getHubConversations().some((c) => c.conversationId === msg.room);
  if (!isConv) return;

  pills.add(key);
  const senderName = msg.sender || t('connect.defaultContact');
  ctx.ui.showLiveNotificationPill({
    key,
    kind: 'message',
    title: senderName,
    subtitle: t('notifications.pillMessageSubtitle'),
    actionLabel: t('notifications.pillMessageAction'),
    avatarName: senderName,
    avatarSeed: msg.senderId || senderName,
    avatarPhotoUrl: ctx.ui.getPeerAvatarPhoto(msg.senderId || ''),
    durationMs: 8_500,
    onAction: async () => {
      await ctx.connectToConversation(msg.room);
    },
    onInspect: msg.senderId
      ? () => {
          ctx.ui.openUniversalProfileSheet({
            uid: msg.senderId,
            talk2tmId: msg.senderTalk2tmId,
            displayName: senderName,
            photoUrl: ctx.ui.getPeerAvatarPhoto(msg.senderId) || null,
            conversationId: msg.room,
            source: 'pill',
          });
        }
      : undefined,
  });
}

export function surfacePendingAlertsAfterGateFlow(ctx: MediaNotificationsContext): void {
  const session = ctx.getCurrentSession();
  if (!session || ctx.ui.isEmailGateOpen()) return;
  const myUid = getCurrentAuthUser()?.uid || session.userId;
  const firstPending = ctx
    .getHubIncomingInvites()
    .find((inv) => !ctx.isPeerBlocked(myUid, inv.fromUid));
  if (firstPending) {
    maybePresentIncomingInvitePillFlow(ctx, firstPending);
  }
  void ctx.maybeOpenPendingDirectInviteSheet(session);
}

export function maybePromptJitNotificationsFlow(ctx: MediaNotificationsContext): void {
  if (!ctx.getCurrentSession() || ctx.ui.isEmailGateOpen()) return;
  if (!canUseWebNotifications()) return;
  const settings = ctx.getAppSettings();
  if (
    !shouldShowJitPermissionPrompt({
      permission: getWebNotificationPermission(),
      alreadyPrompted: hasJitPermissionPrompted(),
      pushEnabled: Boolean(settings.pushEnabled),
    })
  ) {
    return;
  }

  const key = 'jit:permission';
  const pills = ctx.getNotifiedLivePillKeys();
  if (pills.has(key)) return;
  pills.add(key);

  ctx.ui.showLiveNotificationPill({
    key,
    kind: 'jit',
    title: t('notifications.pillJitTitle'),
    subtitle: t('notifications.pillJitSubtitle'),
    actionLabel: t('notifications.pillJitAction'),
    durationMs: 11_000,
    onAction: async () => {
      markJitPermissionPrompted();
      const perm = await requestWebNotificationPermission();
      if (perm === 'granted') {
        const nextSettings: AppSettings = {
          ...ctx.getAppSettings(),
          pushEnabled: true,
          pushMatchEnabled: true,
          pushMessageEnabled: true,
        };
        ctx.setAppSettings(nextSettings);
        saveSettings(nextSettings);
        ctx.ui.syncSettingsValue(nextSettings);
        ctx.ui.showTemporaryNotice(t('settings.pushPermissionGrantedNotice'));
      } else if (perm === 'denied') {
        ctx.ui.showTemporaryNotice(t('settings.pushPermissionDeniedNotice'));
      }
    },
    onDismiss: () => {
      markJitPermissionPrompted();
    },
  });
}

export function resolveMediaPeerNameFlow(
  ctx: MediaNotificationsContext,
  peerUid: string
): string {
  const cleanUid = (peerUid || '').trim();
  if (!cleanUid) return t('media.requesterFallback');
  const conv = ctx
    .getHubConversations()
    .find((c) => c.participantA === cleanUid || c.participantB === cleanUid);
  if (conv) {
    const name = conv.participantA === cleanUid ? conv.displayNameA : conv.displayNameB;
    if (name) return name;
  }
  const inv = ctx.getHubIncomingInvites().find((i) => i.fromUid === cleanUid);
  if (inv?.fromDisplayName) return inv.fromDisplayName;
  const match = ctx
    .getHubDatingMatches()
    .find((m) => m.participantA === cleanUid || m.participantB === cleanUid);
  if (match) {
    const myUid = ctx.getCurrentSession()?.userId || '';
    const partner = getDatingMatchPartner(match, myUid);
    if (partner.displayName) return partner.displayName;
  }
  const room = ctx.getCurrentRoom();
  if (room) {
    if (room.participantA === cleanUid && room.participantAName) {
      return room.participantAName;
    }
    if (room.participantB === cleanUid && room.participantBName) {
      return room.participantBName;
    }
  }
  return t('media.requesterFallback');
}

export function startMediaCoordinatorIfEligibleFlow(
  ctx: MediaNotificationsContext,
  session: UserSession | null
): void {
  if (!session || !session.userId || !session.talk2tmId || !session.emailVerified) {
    return;
  }
  const authUser = getCurrentAuthUser();
  if (!isAuthValidAndNonAnonymous() || authUser?.uid !== session.userId) {
    return;
  }
  const sessionUid = session.userId;

  void ctx.mediaCoordinator.start(sessionUid, {
    isPeerBlocked: (peerUid) => ctx.isPeerBlocked(sessionUid, peerUid),
    onIncomingContextRequestsChanged: (requests) => {
      if (ctx.getCurrentSession()?.userId === sessionUid) {
        ctx.ui.updateIncomingMediaRequests(requests);
      }
    },
    onNewContextRequest: (reqDoc) => {
      if (ctx.getCurrentSession()?.userId !== sessionUid || ctx.ui.isEmailGateOpen()) return;
      const key = `media_req:${reqDoc.transferId}`;
      const pills = ctx.getNotifiedLivePillKeys();
      if (pills.has(key)) return;
      pills.add(key);

      const requesterName = resolveMediaPeerNameFlow(ctx, reqDoc.toUid);
      const kindLabel =
        reqDoc.kind === 'photo'
          ? t('media.modePhoto')
          : reqDoc.kind === 'audio'
            ? t('media.modeVoice')
            : t('media.modeClip');
      ctx.ui.showLiveNotificationPill({
        key,
        kind: 'media_request',
        title: t('media.pillNewRequestTitle', { name: requesterName }),
        subtitle: t('media.pillNewRequestSub', { kind: kindLabel }),
        actionLabel: t('media.respondBtn'),
        avatarName: requesterName,
        avatarSeed: reqDoc.toUid,
        avatarPhotoUrl: ctx.ui.getPeerAvatarPhoto(reqDoc.toUid),
        durationMs: 12_000,
        onAction: () => {
          ctx.ui.openMediaResponseComposer(reqDoc, requesterName);
        },
      });
    },
    onVaultUpdated: (manifest) => {
      const currSession = ctx.getCurrentSession();
      if (currSession?.userId !== sessionUid) return;
      if (
        manifest.context === 'chat' &&
        manifest.requestId &&
        manifest.requestId === currSession.conversationId &&
        ctx.ui.isChatActive()
      ) {
        ctx.ui.appendOrUpdateVaultMedia(manifest);
        return;
      }
      if (manifest.direction === 'sent' || ctx.ui.isEmailGateOpen()) return;

      const key = `media:${manifest.transferId}`;
      const pills = ctx.getNotifiedLivePillKeys();
      if (pills.has(key)) return;
      pills.add(key);

      const senderName = resolveMediaPeerNameFlow(ctx, manifest.peerUid);
      const kindLabel =
        manifest.kind === 'photo'
          ? t('media.modePhoto')
          : manifest.kind === 'audio'
            ? t('media.modeVoice')
            : t('media.modeClip');
      ctx.ui.showLiveNotificationPill({
        key,
        kind: 'media',
        title: t('media.pillNewMediaTitle', { name: senderName }),
        subtitle: t('media.pillNewMediaSub', { kind: kindLabel }),
        actionLabel: t('media.openBtn'),
        avatarName: senderName,
        avatarSeed: manifest.peerUid,
        avatarPhotoUrl: ctx.ui.getPeerAvatarPhoto(manifest.peerUid),
        durationMs: 10_000,
        onAction: async () => {
          if (manifest.context === 'chat' && manifest.requestId) {
            await ctx.connectToConversation(manifest.requestId);
            return;
          }
          const details = await ctx.handleFetchExplorableProfile(manifest.peerUid).catch(() => null);
          ctx.ui.openUniversalProfileSheet({
            uid: manifest.peerUid,
            displayName: details?.displayName || senderName,
            photoUrl: details?.photoUrl ?? ctx.ui.getPeerAvatarPhoto(manifest.peerUid) ?? null,
            talk2tmId: details?.talk2tmId,
            username: details?.username,
            bio: details?.bio,
            publicNote: details?.publicNote,
            city: details?.city,
            countryCode: details?.countryCode,
            intent: details?.intent,
            source: 'pill',
          });
        },
      });
    },
    onTransferProgress: (ev) => {
      if (ctx.getCurrentSession()?.userId === sessionUid) {
        ctx.ui.updateVaultMediaTransferProgress(ev);
      }
    },
  });
}

export function processMonitorNotificationCandidatesFlow(
  ctx: MediaNotificationsContext,
  messages: Message[],
  channelId: string,
  myUid: string,
  myDisplayName: string,
  channelMeta?: Room | Conversation | null
): void {
  const knownIds = ctx.getKnownMonitorMsgIds();
  if (!ctx.getHasInitializedMonitorMsgs()) {
    for (const m of messages) {
      knownIds.add(m.messageId);
    }
    ctx.setHasInitializedMonitorMsgs(true);
    return;
  }

  const localStoredRead = getLocalLastReadTimestamp(channelId, myUid);
  const channelSelfRead = getSelfLastReadFromChannel(channelMeta, myUid, myDisplayName);
  const lastReadIso = maxIsoDate(localStoredRead, channelSelfRead);

  const newIncoming = messages.filter((m) => {
    if (knownIds.has(m.messageId)) return false;
    const isOwn =
      m.senderId === myUid ||
      (Boolean(myDisplayName) && m.sender === myDisplayName);
    if (isOwn) return false;
    if (isMessageHiddenLocally(channelId, m.messageId)) return false;
    return !lastReadIso || m.createdAt > lastReadIso;
  });

  for (const m of messages) {
    knownIds.add(m.messageId);
  }

  const latest = newIncoming[newIncoming.length - 1];
  if (latest) {
    const currSession = ctx.getCurrentSession();
    const isForegroundSameChat =
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      ctx.ui.isChatActive() &&
      (currSession?.conversationId || currSession?.roomId) === channelId;
    void dispatchDiscreetNotification({
      kind: 'message',
      settings: ctx.getAppSettings(),
      eventKey: latest.messageId,
      isAppForegroundContext: isForegroundSameChat,
    });
    if (
      currSession &&
      !isForegroundSameChat &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    ) {
      maybePresentMessageLivePillFlow(ctx, latest);
    }
  }
}

export function registerAppServiceWorker(ui: ChatUI): void {
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }

        reg.update().catch(() => {});

        reg.onupdatefound = () => {
          const installing = reg.installing;
          if (installing) {
            installing.onstatechange = () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                installing.postMessage({ type: 'SKIP_WAITING' });
              }
            };
          }
        };

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
        window.addEventListener('focus', () => {
          if (navigator.onLine) {
            reg.update().catch(() => {});
          }
        });
        window.addEventListener('online', () => {
          reg.update().catch(() => {});
        });

        setInterval(() => {
          if (navigator.onLine) {
            reg.update().catch(() => {});
          }
        }, 60 * 1000);
      })
      .catch((err) => console.debug('Service Worker erro:', err));

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) {
        refreshing = true;
        ui.persistUnsentDraftBeforeReload();
        window.location.reload();
      }
    });
  }
}
