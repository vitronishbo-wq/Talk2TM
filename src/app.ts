/**
 * Talk2TM — Orquestrador da Aplicação (app.ts)
 */

import {
  CONFIG,
  AppSettings,
  applyThemeToDocument,
  loadSettings,
  normalizeSettingsLanguage,
  normalizeThemeMode,
  saveSettings,
} from './config';
import { initI18n, prefetchLocaleChunks, setAppLocale, type SupportedLocale, t } from './i18n';
import {
  Activity,
  ActivityExpiryPreset,
  ActivityProposalInput,
  ActivityType,
  Conversation,
  ConversationInvite,
  ConnectionState,
  DatingDiscoveryFilters,
  DatingDiscoveryResult,
  DatingEvaluationDecision,
  DatingLikeResult,
  DatingMatch,
  DatingProfile,
  DatingProfileInput,
  ExplorableProfileTarget,
  Message,
  PendingPhotoUploadRecord,
  PublicDirectoryEntry,
  ReportReason,
  ReportSourceType,
  Room,
  UserPrivacySettings,
  UserSession,
} from './types';
import {
  cancelActivityProposal,
  clearLocalActivitiesForUser,
  confirmActivityProposal,
  createActivityProposal,
  proposeActivityAlternative,
  submitActivityPrivateFeedback,
  verifyActivityCheckIn,
} from './activities';
import {
  clearLocalCachedUserPrivacy,
} from './privacy';
import {
  clearLocalDatingCachesForUser,
  clearDatingSessionMemory,
  loadSavedDatingProfile,
  markDatingMatchChatStarted,
} from './dating';
import {
  checkAndRecordMessageBurst,
  evaluatePreSendSafetyNudge,
  recordSentMessageForSafetyNudge,
} from './safety';
import { StorageAvailabilityResult } from './media/photo';
import { MediaExchangeCoordinator, type ProcessedMediaAsset } from './media/engine';
import { deleteAccountVaultMemory } from './media/engine/vault';
import { dispatchDiscreetNotification } from './notifications';
import { recordFunnelMilestoneIfNeeded, recordUserWeeklyActivityIfNeeded } from './growth';
import {
  clearPendingInviteUsername,
  extractInviteUsernameFromSearch,
  extractReferralCodeFromSearch,
  fetchPublicReferralInvite,
  getPendingInviteUsername,
  incrementOwnReferralShareCount,
  savePendingInviteUsername,
  savePendingReferralCode,
} from './referral';
import { clearReloadDraft } from './utils/build-info';
import { generateId, sanitizeMessageText } from './utils/sanitize';
import {
  addToOutbox,
  clearSession,
  clearMonitorContext,
  getLocalMessages,
  getOlderLocalMessages,
  getOutboxMessages,
  removeFromOutbox,
  saveLocalMessage,
  saveLocalRoom,
  getLocalRoom,
  saveLocalConversation,
  getLocalConversation,
  getLocalConversationsForUser,
  updateLocalLastRead,
  saveSession,
  getSession,
  hideMessagesLocally,
  isMessageHiddenLocally,
  deleteLocalMessages,
  loadHiddenMessagesFromDB,
  saveMonitorContext,
  getMonitorContext,
  saveLocalLastReadTimestamp,
  getLocalLastReadTimestamp,
  clearBilateralLocalStores,
  clearInMemoryHiddenMessageCache,
  clearAccountScopedIndexedDBData,
} from './storage/indexeddb';
import {
  initFirebase,
  joinFirestoreRoom,
  sendFirestoreMessage,
  sendFirestoreConversationMessage,
  subscribeToMessages,
  subscribeToConversationMessages,
  subscribeToRoom,
  subscribeToConversation,
  restoreAuthSession,
  isAuthValidAndNonAnonymous,
  waitForAuthCompletion,
  getCurrentAuthUser,
  getFirebaseAuth,
  syncAuthState,
  clearFirestorePersistenceAndReset,
  updateFirestoreLastRead,
  updateConversationLastRead,
  markFirestoreMessagesDeletedForUser,
  fetchLatestMessagesFromServer,
  fetchChannelMetadataFromServer,
  getConversationById,
} from './firebase/firestore';
import type { AdminUsersPageResult } from './firebase/admin';
import {
  getSelfLastReadFromChannel,
  hasUnreadIncomingMessage,
  maxIsoDate,
  normalizeAndDeduplicateMessages,
} from './utils/unread';
import { conversationToRoom } from './conversation';
import { ChatUI } from './ui/dom';
import { Unsubscribe } from 'firebase/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { testRealtimeSyncAtoB } from './firebase/diagnostic';
import {
  applyLocalResetEpochIfNeeded,
  authenticateVaultIdentity,
  checkCurrentEmailActivation,
  completeEmailActivationInApp,
  findLocalIdentitiesByPin,
  forgetAccountFromDevice,
  getAllLocalIdentities,
  getDefaultVaultProvider,
  getLocalOnboardingProgress,
  getPinAttemptStatus,
  linkCurrentUserWithGoogle,
  LocalIdentity,
  recordFailedPinAttempt,
  restoreLocalIdentity,
  sendRecoveryEmailLink,
  syncPortableAuthInBackground,
  unsealAuthSecretWithPin,
  verifyInAppPasswordResetCode,
} from './identity';
import {
  type AuthOnboardingContext,
  handleCancelPendingActivationFlow,
  handleChangeLocalPinFlow,
  handleCheckEmailActivationFlow,
  handleCompleteEmailPasswordlessLinkFlow,
  handleCompleteInAppPasswordResetFlow,
  handleCreateIdentityFlow,
  handleDeleteOwnAccountFlow,
  handleGoogleOneClickAuthFlow,
  handleLoginWithIdentifierFlow,
  handleRequestEmailPasswordlessLinkFlow,
  handleResendActivationEmailFlow,
  tryUnlockCustomPinFromCalculatorFlow,
  unlockChatWithPasswordFlow,
} from './app/auth-onboarding';
import {
  attachConnectHubListenersFlow,
  type ConnectHubContext,
  handleAcceptInviteFlow,
  handleCancelInviteFlow,
  handleDeclineInviteFlow,
  handleFetchExplorableProfileFlow,
  handleInviteDirectoryPersonFlow,
  handleInviteExplorableProfileFlow,
  handleLoadAccountPrivacyFlow,
  handleLoadPublicDirectoryFlow,
  handlePrefillChatConversationFlow,
  handleSaveAccountPrivacyFlow,
  handleSendInviteFlow,
  maybeOpenPendingDirectInviteSheetFlow,
  openBilateralHubFlow,
  preloadLocalHubConversationsFlow,
  renderConnectHubDataFlow,
  stopConnectHubListenersFlow,
} from './app/connect-hub';
import {
  attachActiveChatMatchGuardFlow,
  attachActivitiesSubscriptionFlow,
  attachOwnProfileSuspensionGuardFlow,
  attachUserBlocksSubscriptionFlow,
  type DatingSafetyContext,
  filterUnblockedDatingMatchesHelper,
  getConversationPartnerUidHelper,
  handleBlockUserFlow,
  handleDiscoverDatingFlow,
  handleEvaluateDatingProfileFlow,
  handleLikeDatingCandidateFlow,
  handleLoadDatingWorkspaceFlow,
  handleMarkDatingMatchSeenFlow,
  handleOpenDatingMatchChatFlow,
  handleRemoveDatingPhotoFlow,
  handleReportTargetFlow,
  handleSaveDatingProfileFlow,
  handleSetDatingVisibilityFlow,
  handleUnmatchDatingFlow,
  handleUploadDatingPhotoFlow,
  isPeerBlockedHelper,
  upsertLocalHubActivityFlow,
} from './app/dating-safety';
import {
  isInviteVisibleInCurrentViewFlow,
  maybePresentIncomingInvitePillFlow,
  maybePresentMessageLivePillFlow,
  maybePromptJitNotificationsFlow,
  type MediaNotificationsContext,
  processMonitorNotificationCandidatesFlow,
  registerAppServiceWorker,
  startMediaCoordinatorIfEligibleFlow,
  surfacePendingAlertsAfterGateFlow,
  syncUnifiedAppBadgeFlow,
} from './app/media-notifications';

/**
 * Filtra mensagens da fila offline (outbox) pertencentes estritamente ao utilizador autenticado atual,
 * impedindo que mensagens offline de outro perfil sejam enviadas durante uma troca de conta.
 */
export function filterOutboxMessagesForAuthUser(
  messages: Message[],
  authUid?: string | null,
  _authEmail?: string | null
): Message[] {
  if (!authUid || !Array.isArray(messages)) return [];
  return messages.filter((msg) => Boolean(msg && msg.senderId === authUid));
}

export class Talk2TMApp {
  public ui: ChatUI;
  public currentSession: UserSession | null = null;
  public currentRoom: Room | null = null;
  public connectionState: ConnectionState = 'conectando';

  private appSettings: AppSettings;
  private sessionTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private inactivityTimerId: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeMessages: Unsubscribe | null = null;
  private unsubscribeRoom: Unsubscribe | null = null;

  // Monitoramento passivo desacoplado da sessão PIN (apenas para ponto discreto no DEG)
  private unsubscribeMonitorMessages: Unsubscribe | null = null;
  private unsubscribeMonitorChannel: Unsubscribe | null = null;
  private unsubscribeMonitorAuthWait: Unsubscribe | null = null;
  private cachedMonitorMessages: Message[] = [];
  private cachedMonitorChannel: Room | Conversation | null = null;
  private pendingEmailLinkHref: string | null = null;
  private lastWakeUpFetchTime: number = 0;
  private isWakingUp: boolean = false;
  private outboxRetryTimerId: ReturnType<typeof setTimeout> | null = null;
  private outboxRetryAttempt: number = 0;
  private isSyncingOutbox: boolean = false;
  private activeChatHeartbeatId: ReturnType<typeof setInterval> | null = null;
  private pendingSafetyNudge: { channelId: string; fingerprint: string; expiresAtMs: number } | null = null;

  // Hub de Conexões Bilaterais (convites e conversas 1:1)
  private unsubscribeIncomingInvites: Unsubscribe | null = null;
  private unsubscribeOutgoingInvites: Unsubscribe | null = null;
  private unsubscribeUserConversations: Unsubscribe | null = null;
  private unsubscribeHubAuthWait: Unsubscribe | null = null;
  private hubIncomingInvites: ConversationInvite[] = [];
  private hubOutgoingInvites: ConversationInvite[] = [];
  private hubConversations: Conversation[] = [];
  private hubHasRemoteConversationsSnapshot: boolean = false;
  private knownAcceptedInviteIds: Set<string> = new Set();
  private pendingActivationIdentity: LocalIdentity | null = null;
  private pendingActivationPin: string | null = null;
  private isCheckingCustomPin: boolean = false;
  private isOpeningAdminOverlay: boolean = false;
  private adminOverlayController: { destroy: () => Promise<void> } | null = null;
  private unsubscribeOwnProfile: Unsubscribe | null = null;
  private unsubscribeUserBlocks: Unsubscribe | null = null;
  private unsubscribeDatingMatches: Unsubscribe | null = null;
  private unsubscribeActiveChatMatch: Unsubscribe | null = null;
  private unsubscribeActivities: Unsubscribe | null = null;
  private unsubscribeActivitiesAuthWait: Unsubscribe | null = null;
  private activitiesSubscribedUid: string | null = null;
  private hubActivities: Activity[] = [];
  private datingPhotoAbortController: AbortController | null = null;
  private blockedPeerUids: Set<string> = new Set();
  private hubDatingMatches: DatingMatch[] = [];
  private notifiedUnseenMatchIds: Set<string> = new Set();
  private knownIncomingInviteIds: Set<string> = new Set();
  private hasInitializedIncomingInvites: boolean = false;
  private notifiedLivePillKeys: Set<string> = new Set();
  private knownMonitorMsgIds: Set<string> = new Set();
  private hasInitializedMonitorMsgs: boolean = false;
  private lastMonitorChannelId: string | null = null;
  private knownRealtimeMsgIds: Set<string> = new Set();
  private hasInitializedRealtimeMsgs: boolean = false;
  private unsubscribeRealtimeAuthWait: Unsubscribe | null = null;
  private unsubscribeLegacyBgAuthWait: Unsubscribe | null = null;
  private activeSwitchNonce: number = 0;
  private isEphemeralSession: boolean = false;
  private activeUnlockPin: string | null = null;
  private resolvedDirectLinkKey: string | null = null;
  private mediaCoordinator: MediaExchangeCoordinator = new MediaExchangeCoordinator();
  private hasScheduledPostUnlockWarmups: boolean = false;

  constructor(container: HTMLElement) {
    this.appSettings = loadSettings();
    applyThemeToDocument(this.appSettings.theme);

    // ISO-08: clear any residual talk2tm_session synchronously before rendering #ttm-lock-screen
    // so reload never exposes an active session key while initFirebase/restoreAuthSession are still pending.
    const bootSavedSession = getSession();
    if (bootSavedSession) {
      if (!getMonitorContext()) {
        this.persistMonitorContext(bootSavedSession);
      }
      clearSession();
    }

    this.ui = new ChatUI(container, this.appSettings, {
      onUnlockByPin: (password: string) => this.unlockChatWithPassword(password),
      onCheckCustomPin: async (
        displayValue: string,
        inputSequence: string,
        selectedUid?: string | null
      ) => {
        return await this.tryUnlockCustomPinFromCalculator(displayValue, inputSequence, selectedUid);
      },
      onCheckPinAttemptBlocked: () => {
        const status = getPinAttemptStatus();
        return { blocked: !status.allowed, remainingMs: status.remainingMs };
      },
      onRecordFailedPinAttempt: () => {
        const status = recordFailedPinAttempt();
        return { blocked: !status.allowed, remainingMs: status.remainingMs };
      },
      onOpenAdminCamera: async () => {
        await this.handleAdminCameraTrigger();
      },
      onGoogleAuth: async () => {
        await this.handleGoogleOneClickAuth();
      },
      onRequestEmailLink: async (email: string) => {
        return await this.handleRequestEmailPasswordlessLink(email);
      },
      onConfirmPendingEmailLink: async (email: string) => {
        const href = this.pendingEmailLinkHref || '';
        if (!href) {
          throw new Error(t('err.activationLinkExpired'));
        }
        await this.handleCompleteEmailPasswordlessLink(href, email);
      },
      onPwaInstalled: () => {
        this.handlePwaInstalledTrigger();
      },
      onLockToCalculator: () => this.lockToCalculator(),
      onSendMessage: (text: string) => this.sendMessage(text),
      onLoadOlder: () => this.loadOlderMessages(),
      onUpdateSettings: (settings: AppSettings) => this.updateSettings(settings),
      onSelectLocale: (locale: SupportedLocale) => this.setDeviceLocale(locale),
      onDeleteMessagesLocally: async (messageIds: string[]) => {
        if (!this.currentSession) return;
        const channelId = this.currentSession.conversationId || this.currentSession.roomId;
        if (!channelId) return;
        const isConv = Boolean(this.currentSession.conversationId);
        const isVaultAccount = Boolean(this.currentSession.talk2tmId);
        const currentAuth = getCurrentAuthUser();
        const effectiveUid = isVaultAccount
          ? this.currentSession.userId
          : currentAuth?.uid || this.currentSession.userId;

        hideMessagesLocally(channelId, messageIds);
        await deleteLocalMessages(messageIds);
        for (const id of messageIds) {
          await removeFromOutbox(id).catch(() => {});
        }
        if (effectiveUid) {
          markFirestoreMessagesDeletedForUser(channelId, messageIds, effectiveUid, isConv).catch((e) => {
            console.warn('Erro ao sincronizar exclusão com o Firestore:', e);
          });
        }
      },
      onCreateIdentity: async (params) => {
        return await this.handleCreateIdentity(params);
      },
      onCheckEmailActivation: async (options?: { silent?: boolean }) => {
        return await this.handleCheckEmailActivation(options);
      },
      onResendActivationEmail: async () => {
        return await this.handleResendActivationEmail();
      },
      onCancelPendingActivation: async () => {
        await this.handleCancelPendingActivation();
      },
      onSendPasswordResetEmail: async (email: string) => {
        return await sendRecoveryEmailLink(email);
      },
      onCompleteInAppPasswordReset: async (params) => {
        await this.handleCompleteInAppPasswordReset(params);
      },
      onChangeLocalPin: async (currentPin: string, newPin: string) => {
        await this.handleChangeLocalPin(currentPin, newPin);
      },
      onSendInvite: async (target: string | { mode: 'phone' | 'username'; value: string }) => {
        await this.handleSendInvite(target);
      },
      onInviteDirectoryPerson: async (person: PublicDirectoryEntry) => {
        await this.handleInviteDirectoryPerson(person);
      },
      onLinkGoogleAccount: async () => {
        const uid = this.currentSession?.userId || getCurrentAuthUser()?.uid;
        if (!uid) throw new Error(t('err.authNonAnonRequired'));
        const res = await linkCurrentUserWithGoogle({ currentPin: this.activeUnlockPin || undefined });
        if (this.currentSession) {
          this.currentSession.googleLinked = true;
          this.currentSession.googleEmail = res.googleEmail;
          saveSession(this.currentSession);
          this.ui.applyConnectSessionMeta(this.currentSession);
        }
        return res;
      },
      onLoadPublicDirectory: async (cursorUpdatedAt?: string) => {
        return await this.handleLoadPublicDirectory(cursorUpdatedAt);
      },
      onLoadAccountPrivacy: async () => {
        return await this.handleLoadAccountPrivacy();
      },
      onSaveAccountPrivacy: async (privacy: Partial<UserPrivacySettings>) => {
        return await this.handleSaveAccountPrivacy(privacy);
      },
      onDismissPendingDirectInvite: () => {
        clearPendingInviteUsername();
      },
      onAcceptInvite: async (invite: ConversationInvite) => {
        await this.handleAcceptInvite(invite);
      },
      onDeclineInvite: async (inviteId: string) => {
        await this.handleDeclineInvite(inviteId);
      },
      onCancelInvite: async (inviteId: string) => {
        await this.handleCancelInvite(inviteId);
      },
      onOpenConversation: async (conversationId: string) => {
        await this.connectToConversation(conversationId);
      },
      onShowConnectHub: () => {
        if (this.currentSession?.talk2tmId) {
          void this.openBilateralHub(this.currentSession);
        }
      },
      onLoadDatingWorkspace: async () => {
        return await this.handleLoadDatingWorkspace();
      },
      onSaveDatingProfile: async (
        input: DatingProfileInput,
        existingProfile?: DatingProfile | null
      ) => {
        return await this.handleSaveDatingProfile(input, existingProfile);
      },
      onSetDatingVisibility: async (opts: { discoverable?: boolean; paused?: boolean }) => {
        return await this.handleSetDatingVisibility(opts);
      },
      onDiscoverDating: async (filters: DatingDiscoveryFilters, cursorUpdatedAt?: string) => {
        return await this.handleDiscoverDating(filters, cursorUpdatedAt);
      },
      onEvaluateDatingProfile: async (
        targetUid: string,
        decision: DatingEvaluationDecision
      ) => {
        await this.handleEvaluateDatingProfile(targetUid, decision);
      },
      onLikeDatingCandidate: async (candidate: DatingProfile) => {
        return await this.handleLikeDatingCandidate(candidate);
      },
      onOpenDatingMatchChat: async (match: DatingMatch) => {
        await this.handleOpenDatingMatchChat(match);
      },
      onUnmatchDating: async (matchId: string) => {
        await this.handleUnmatchDating(matchId);
      },
      onMarkDatingMatchSeen: async (match: DatingMatch) => {
        await this.handleMarkDatingMatchSeen(match);
      },
      onReportTarget: async (params) => {
        await this.handleReportTarget(params);
      },
      onBlockUser: async (targetUid: string, targetName: string) => {
        await this.handleBlockUser(targetUid, targetName);
      },
      onDeleteOwnAccount: async (currentPin: string) => {
        await this.handleDeleteOwnAccount(currentPin);
      },
      onUploadDatingPhoto: async (params) => {
        return await this.handleUploadDatingPhoto(params);
      },
      onRemoveDatingPhoto: async () => {
        return await this.handleRemoveDatingPhoto();
      },
      onTrackReferralShare: async (referralCode: string) => {
        const uid = getCurrentAuthUser()?.uid || this.currentSession?.userId;
        if (!uid) return 0;
        return await incrementOwnReferralShareCount(uid, referralCode);
      },
      onLoginWithIdentifier: async (params) => {
        await this.handleLoginWithIdentifier(params);
      },
      onSwitchDeviceAccount: async (uid: string) => {
        await this.handleSwitchDeviceAccount(uid);
      },
      onForgetDeviceAccount: async (uid: string) => {
        await this.handleForgetDeviceAccount(uid);
      },
      onRequestAddAccount: () => {
        this.handleRequestAddAccount();
      },
      onFetchExplorableProfile: async (uid: string) => {
        return await this.handleFetchExplorableProfile(uid);
      },
      onInviteExplorableProfile: async (target: ExplorableProfileTarget) => {
        await this.handleInviteExplorableProfile(target);
      },
      onPrefillChatConversation: async (conversationId: string, draftText: string) => {
        await this.handlePrefillChatConversation(conversationId, draftText);
      },
      onRequestPreMatchMedia: async ({ peerUid, kind, viewOnce }) => {
        const uid = await this.ensureActiveNonAnonUid();
        this.startMediaCoordinatorIfEligible(this.currentSession);
        await this.mediaCoordinator.requestPreMatchMedia({
          myUid: uid,
          peerUid,
          kind,
          viewOnce,
        });
      },
      onRespondPreMatchRequest: async ({ requestDoc, asset, viewOnce, signal, onProgress }) => {
        const uid = await this.ensureActiveNonAnonUid();
        this.startMediaCoordinatorIfEligible(this.currentSession);
        await this.mediaCoordinator.respondToPreMatchRequest({
          myUid: uid,
          requestDoc,
          asset,
          viewOnce,
          signal,
          onProgress,
        });
      },
      onDeclinePreMatchRequest: async (transferId: string) => {
        await this.ensureActiveNonAnonUid();
        await this.mediaCoordinator.declinePreMatchRequest(transferId);
      },
      onRespondVoiceWithOwnIntro: async ({ requestDoc, viewOnce, signal, onProgress }) => {
        const uid = await this.ensureActiveNonAnonUid();
        this.startMediaCoordinatorIfEligible(this.currentSession);
        return await this.mediaCoordinator.respondToVoiceRequestWithOwnIntro({
          myUid: uid,
          requestDoc,
          viewOnce,
          signal,
          onProgress,
        });
      },
      onSendChatMedia: async ({ conversationId, peerUid, asset, viewOnce, signal, onProgress }) => {
        const uid = await this.ensureActiveNonAnonUid();
        this.startMediaCoordinatorIfEligible(this.currentSession);
        await this.mediaCoordinator.sendChatMedia({
          conversationId,
          myUid: uid,
          peerUid,
          asset,
          viewOnce,
          signal,
          onProgress,
        });
      },
      onLoadPeerPreMatchMedia: async (peerUid: string) => {
        const uid = this.currentSession?.userId;
        if (!uid || !this.currentSession?.talk2tmId) {
          return [];
        }
        return await this.mediaCoordinator.listPreMatchMediaForPeer(uid, peerUid);
      },
      onLoadChatMedia: async (conversationId: string) => {
        const uid = this.currentSession?.userId;
        if (!uid || !this.currentSession?.talk2tmId) {
          return [];
        }
        return await this.mediaCoordinator.listChatMedia(uid, conversationId);
      },
      onOpenVaultMedia: async (transferId: string, consumeViewOnce: boolean) => {
        return await this.mediaCoordinator.openVaultMedia(transferId, {
          markConsumedIfViewOnce: consumeViewOnce,
        });
      },
      onDeleteVaultMedia: async (transferId: string) => {
        await this.mediaCoordinator.deleteVaultMedia(transferId);
      },
      onLoadOwnProfileIntro: async () => {
        const uid = this.currentSession?.userId;
        if (!uid || !this.currentSession?.talk2tmId) {
          return null;
        }
        return await this.mediaCoordinator.getOwnProfileMicroMedia(uid);
      },
      onSaveOwnProfileIntro: async (asset: ProcessedMediaAsset) => {
        const uid = await this.ensureActiveNonAnonUid();
        return await this.mediaCoordinator.saveOwnProfileMicroMedia(uid, asset);
      },
      onDeleteOwnProfileIntro: async () => {
        const uid = this.currentSession?.userId;
        if (!uid) return;
        await this.mediaCoordinator.deleteOwnProfileMicroMedia(uid);
      },
      onCreateActivityProposal: async (input: ActivityProposalInput) => {
        const uid = await this.ensureActiveNonAnonUid();
        const { activity } = await createActivityProposal(uid, input);
        this.upsertLocalHubActivity(activity, uid);
        return activity;
      },
      onConfirmActivityProposal: async (activityId: string, decision: 'accepted' | 'declined' = 'accepted') => {
        const uid = await this.ensureActiveNonAnonUid();
        const updated = await confirmActivityProposal(uid, activityId, decision);
        this.upsertLocalHubActivity(updated, uid);
        if (updated.status === 'confirmed') {
          void recordFunnelMilestoneIfNeeded(uid, 'atividade_confirmada');
        }
        return updated;
      },
      onProposeActivityAlternative: async (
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
      ) => {
        const uid = await this.ensureActiveNonAnonUid();
        const { activity } = await proposeActivityAlternative(uid, activityId, patch);
        this.upsertLocalHubActivity(activity, uid);
        return activity;
      },
      onCancelActivityProposal: async (activityId: string) => {
        const uid = await this.ensureActiveNonAnonUid();
        const cancelled = await cancelActivityProposal(uid, activityId);
        this.upsertLocalHubActivity(cancelled, uid);
        return cancelled;
      },
      onVerifyActivityCheckIn: async (activityId: string, code: string) => {
        const uid = await this.ensureActiveNonAnonUid();
        const verified = await verifyActivityCheckIn(uid, activityId, code);
        this.upsertLocalHubActivity(verified, uid);
        void recordFunnelMilestoneIfNeeded(uid, 'checkin');
        return verified;
      },
      onSubmitActivityPrivateFeedback: async (
        activityId: string,
        input: { attended: boolean; aligned: boolean }
      ) => {
        const uid = await this.ensureActiveNonAnonUid();
        return await submitActivityPrivateFeedback(uid, activityId, input);
      },
    });

    this.setupNetworkMonitoring();
    this.setupActivityListeners();
    this.registerServiceWorker();
  }

  private schedulePostUnlockWarmups(): void {
    if (this.hasScheduledPostUnlockWarmups) return;
    this.hasScheduledPostUnlockWarmups = true;
    const runWarmups = (): void => {
      prefetchLocaleChunks();
      void import('./firebase/admin')
        .then((m) => m.warmAdminIsolatedClient())
        .catch(() => {});
    };
    const idleApi =
      typeof window !== 'undefined'
        ? (
            window as Window & {
              requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
            }
          ).requestIdleCallback
        : undefined;
    if (typeof idleApi === 'function') {
      idleApi(runWarmups, { timeout: 2500 });
    } else {
      setTimeout(runWarmups, 0);
    }
  }

  private createAuthOnboardingContext(): AuthOnboardingContext {
    return {
      ui: this.ui,
      getCurrentSession: () => this.currentSession,
      hasAdminOverlay: () => Boolean(this.adminOverlayController),
      getIsCheckingCustomPin: () => this.isCheckingCustomPin,
      setIsCheckingCustomPin: (val) => {
        this.isCheckingCustomPin = val;
      },
      getIsEphemeralSession: () => this.isEphemeralSession,
      getActiveUnlockPin: () => this.activeUnlockPin,
      setActiveUnlockPin: (pin) => {
        this.activeUnlockPin = pin;
      },
      getPendingActivationIdentity: () => this.pendingActivationIdentity,
      setPendingActivationIdentity: (id) => {
        this.pendingActivationIdentity = id;
      },
      getPendingActivationPin: () => this.pendingActivationPin,
      setPendingActivationPin: (pin) => {
        this.pendingActivationPin = pin;
      },
      getPendingEmailLinkHref: () => this.pendingEmailLinkHref,
      setPendingEmailLinkHref: (href) => {
        this.pendingEmailLinkHref = href;
      },
      getHubConversationIds: () => this.hubConversations.map((c) => c.conversationId),
      unlockWithLocalIdentity: (identity, pin, options) =>
        this.unlockWithLocalIdentity(identity, pin, options),
      closeCurrentSessionBeforeAccountChange: () => this.closeCurrentSessionBeforeAccountChange(),
      resetSessionStateForSwitch: (options) => this.resetSessionStateForSwitch(options),
      abortActiveDatingPhotoUpload: () => this.abortActiveDatingPhotoUpload(),
      startMediaCoordinatorIfEligible: (session) => this.startMediaCoordinatorIfEligible(session),
      surfacePendingAlertsAfterGate: () => this.surfacePendingAlertsAfterGate(),
      syncUnifiedAppBadge: () => this.syncUnifiedAppBadge(),
    };
  }

  private createConnectHubContext(): ConnectHubContext {
    return {
      ui: this.ui,
      mediaCoordinator: this.mediaCoordinator,
      getAppSettings: () => this.appSettings,
      getCurrentSession: () => this.currentSession,
      setCurrentSession: (session) => {
        this.currentSession = session;
      },
      setCurrentRoom: (room) => {
        this.currentRoom = room;
      },
      getIsEphemeralSession: () => this.isEphemeralSession,
      getActiveSwitchNonce: () => this.activeSwitchNonce,
      getBlockedPeerUids: () => this.blockedPeerUids,
      setBlockedPeerUids: (uids) => {
        this.blockedPeerUids = uids;
      },
      getHubIncomingInvites: () => this.hubIncomingInvites,
      setHubIncomingInvites: (invites) => {
        this.hubIncomingInvites = invites;
      },
      getHubOutgoingInvites: () => this.hubOutgoingInvites,
      setHubOutgoingInvites: (invites) => {
        this.hubOutgoingInvites = invites;
      },
      getHubConversations: () => this.hubConversations,
      setHubConversations: (convs) => {
        this.hubConversations = convs;
      },
      getHubHasRemoteConversationsSnapshot: () => this.hubHasRemoteConversationsSnapshot,
      setHubHasRemoteConversationsSnapshot: (val) => {
        this.hubHasRemoteConversationsSnapshot = val;
      },
      getHubDatingMatches: () => this.hubDatingMatches,
      setHubDatingMatches: (matches) => {
        this.hubDatingMatches = matches;
      },
      getKnownAcceptedInviteIds: () => this.knownAcceptedInviteIds,
      getKnownIncomingInviteIds: () => this.knownIncomingInviteIds,
      getHasInitializedIncomingInvites: () => this.hasInitializedIncomingInvites,
      setHasInitializedIncomingInvites: (val) => {
        this.hasInitializedIncomingInvites = val;
      },
      getNotifiedUnseenMatchIds: () => this.notifiedUnseenMatchIds,
      getNotifiedLivePillKeys: () => this.notifiedLivePillKeys,
      getResolvedDirectLinkKey: () => this.resolvedDirectLinkKey,
      setResolvedDirectLinkKey: (key) => {
        this.resolvedDirectLinkKey = key;
      },
      setCurrentPrivacySettings: () => {},
      getUnsubscribeMessages: () => this.unsubscribeMessages,
      setUnsubscribeMessages: (unsub) => {
        this.unsubscribeMessages = unsub;
      },
      getUnsubscribeRoom: () => this.unsubscribeRoom,
      setUnsubscribeRoom: (unsub) => {
        this.unsubscribeRoom = unsub;
      },
      getUnsubscribeIncomingInvites: () => this.unsubscribeIncomingInvites,
      setUnsubscribeIncomingInvites: (unsub) => {
        this.unsubscribeIncomingInvites = unsub;
      },
      getUnsubscribeOutgoingInvites: () => this.unsubscribeOutgoingInvites,
      setUnsubscribeOutgoingInvites: (unsub) => {
        this.unsubscribeOutgoingInvites = unsub;
      },
      getUnsubscribeUserConversations: () => this.unsubscribeUserConversations,
      setUnsubscribeUserConversations: (unsub) => {
        this.unsubscribeUserConversations = unsub;
      },
      getUnsubscribeDatingMatches: () => this.unsubscribeDatingMatches,
      setUnsubscribeDatingMatches: (unsub) => {
        this.unsubscribeDatingMatches = unsub;
      },
      getUnsubscribeHubAuthWait: () => this.unsubscribeHubAuthWait,
      setUnsubscribeHubAuthWait: (unsub) => {
        this.unsubscribeHubAuthWait = unsub;
      },
      getConversationPartnerUid: (convOrRoom, myUid) =>
        this.getConversationPartnerUid(convOrRoom, myUid),
      isPeerBlocked: (myUid, peerUid) => this.isPeerBlocked(myUid, peerUid),
      filterUnblockedDatingMatches: (matches, myUid) =>
        this.filterUnblockedDatingMatches(matches, myUid),
      stopActiveChatSyncLoop: () => this.stopActiveChatSyncLoop(),
      stopActiveChatMatchSubscription: () => this.stopActiveChatMatchSubscription(),
      setConnectionState: (state) => this.setConnectionState(state),
      startSessionTimeout: () => this.startSessionTimeout(),
      resetInactivityTimer: () => this.resetInactivityTimer(),
      attachOwnProfileSuspensionGuard: (talk2tmId) => this.attachOwnProfileSuspensionGuard(talk2tmId),
      attachUserBlocksSubscription: (uid) => this.attachUserBlocksSubscription(uid),
      attachActivitiesSubscription: (uid) => this.attachActivitiesSubscription(uid),
      startMediaCoordinatorIfEligible: (session) => this.startMediaCoordinatorIfEligible(session),
      syncUnifiedAppBadge: () => this.syncUnifiedAppBadge(),
      maybePresentIncomingInvitePill: (invite) => this.maybePresentIncomingInvitePill(invite),
      maybePromptJitNotifications: () => this.maybePromptJitNotifications(),
      isInviteVisibleInCurrentView: () => this.isInviteVisibleInCurrentView(),
      connectToConversation: (conversationId) => this.connectToConversation(conversationId),
      handleOpenDatingMatchChat: (match) => this.handleOpenDatingMatchChat(match),
      ensureActiveNonAnonUid: () => this.ensureActiveNonAnonUid(),
    };
  }

  private createDatingSafetyContext(): DatingSafetyContext {
    return {
      ui: this.ui,
      getCurrentSession: () => this.currentSession,
      getCurrentRoom: () => this.currentRoom,
      getActiveSwitchNonce: () => this.activeSwitchNonce,
      getBlockedPeerUids: () => this.blockedPeerUids,
      setBlockedPeerUids: (set) => {
        this.blockedPeerUids = set;
      },
      getHubDatingMatches: () => this.hubDatingMatches,
      setHubDatingMatches: (matches) => {
        this.hubDatingMatches = matches;
      },
      getHubConversations: () => this.hubConversations,
      prependHubConversationIfMissing: (conv) => {
        if (!this.hubConversations.some((c) => c.conversationId === conv.conversationId)) {
          this.hubConversations = [conv, ...this.hubConversations];
        }
      },
      getHubActivities: () => this.hubActivities,
      setHubActivities: (activities) => {
        this.hubActivities = activities;
      },
      addNotifiedUnseenMatchId: (matchId) => {
        this.notifiedUnseenMatchIds.add(matchId);
      },
      getDatingPhotoAbortController: () => this.datingPhotoAbortController,
      setDatingPhotoAbortController: (ctrl) => {
        this.datingPhotoAbortController = ctrl;
      },
      getUnsubscribeOwnProfile: () => this.unsubscribeOwnProfile,
      setUnsubscribeOwnProfile: (unsub) => {
        this.unsubscribeOwnProfile = unsub;
      },
      getUnsubscribeUserBlocks: () => this.unsubscribeUserBlocks,
      setUnsubscribeUserBlocks: (unsub) => {
        this.unsubscribeUserBlocks = unsub;
      },
      getUnsubscribeActiveChatMatch: () => this.unsubscribeActiveChatMatch,
      setUnsubscribeActiveChatMatch: (unsub) => {
        this.unsubscribeActiveChatMatch = unsub;
      },
      getUnsubscribeActivities: () => this.unsubscribeActivities,
      setUnsubscribeActivities: (unsub) => {
        this.unsubscribeActivities = unsub;
      },
      getUnsubscribeActivitiesAuthWait: () => this.unsubscribeActivitiesAuthWait,
      setUnsubscribeActivitiesAuthWait: (unsub) => {
        this.unsubscribeActivitiesAuthWait = unsub;
      },
      getActivitiesSubscribedUid: () => this.activitiesSubscribedUid,
      setActivitiesSubscribedUid: (uid) => {
        this.activitiesSubscribedUid = uid;
      },
      ensureActiveNonAnonUid: () => this.ensureActiveNonAnonUid(),
      leaveSession: () => this.leaveSession(),
      stopBackgroundMonitor: () => this.stopBackgroundMonitor(),
      renderConnectHubData: () => this.renderConnectHubData(),
      openBilateralHub: (session) => this.openBilateralHub(session),
      connectToConversation: (conversationId) => this.connectToConversation(conversationId),
      maybePromptJitNotifications: () => this.maybePromptJitNotifications(),
    };
  }

  private createMediaNotificationsContext(): MediaNotificationsContext {
    return {
      ui: this.ui,
      mediaCoordinator: this.mediaCoordinator,
      getAppSettings: () => this.appSettings,
      setAppSettings: (settings) => {
        this.appSettings = settings;
      },
      getCurrentSession: () => this.currentSession,
      getCurrentRoom: () => this.currentRoom,
      getHubIncomingInvites: () => this.hubIncomingInvites,
      getHubConversations: () => this.hubConversations,
      getHubDatingMatches: () => this.hubDatingMatches,
      getNotifiedLivePillKeys: () => this.notifiedLivePillKeys,
      getKnownMonitorMsgIds: () => this.knownMonitorMsgIds,
      getHasInitializedMonitorMsgs: () => this.hasInitializedMonitorMsgs,
      setHasInitializedMonitorMsgs: (val) => {
        this.hasInitializedMonitorMsgs = val;
      },
      isPeerBlocked: (myUid, peerUid) => this.isPeerBlocked(myUid, peerUid),
      filterUnblockedDatingMatches: (matches, myUid) =>
        this.filterUnblockedDatingMatches(matches, myUid),
      handleAcceptInvite: (invite) => this.handleAcceptInvite(invite),
      connectToConversation: (conversationId) => this.connectToConversation(conversationId),
      maybeOpenPendingDirectInviteSheet: (session) =>
        this.maybeOpenPendingDirectInviteSheet(session),
      handleFetchExplorableProfile: (uid) => this.handleFetchExplorableProfile(uid),
    };
  }

  private async handleAdminCameraTrigger(): Promise<void> {
    if (this.adminOverlayController || this.isOpeningAdminOverlay) return;
    this.isOpeningAdminOverlay = true;
    try {
      const { attemptAdminCameraAccess } = await import('./firebase/admin');
      const outcome = await attemptAdminCameraAccess();
      if (outcome.status === 'authenticated') {
        await this.openAdminOverlay({ initialPage: outcome.initialPage });
      } else {
        await this.openAdminOverlay({ initialError: outcome.errorMessage });
      }
    } finally {
      this.isOpeningAdminOverlay = false;
    }
  }

  private async openAdminOverlay(options?: {
    initialPage?: AdminUsersPageResult;
    initialError?: string;
  }): Promise<void> {
    if (this.adminOverlayController) return;

    // Preserva integralmente a sessão normal, Firebase Auth padrão e MonitorContext do utilizador.
    this.ui.hideAllPrimaryViews();

    try {
      const { mountAdminOverlay } = await import('./ui/admin');
      if (this.adminOverlayController) return;

      this.adminOverlayController = mountAdminOverlay(this.ui.getAppWrapper(), {
        initialPage: options?.initialPage,
        initialError: options?.initialError,
        onExit: () => {
          this.adminOverlayController = null;
          if (this.currentSession) {
            this.ui.showChatView(this.currentSession, this.currentRoom || undefined);
          } else {
            this.ui.showLockView();
          }
        },
      });
    } catch (err) {
      console.error('Erro ao abrir interface administrativa:', err);
      this.adminOverlayController = null;
      if (this.currentSession) {
        this.ui.showChatView(this.currentSession, this.currentRoom || undefined);
      } else {
        this.ui.showLockView();
      }
      this.ui.showTemporaryNotice(t('app.adminLoadFailed'));
    }
  }

  private async tryUnlockCustomPinFromCalculator(
    displayValue: string,
    inputSequence: string,
    selectedUid?: string | null
  ): Promise<boolean> {
    return await tryUnlockCustomPinFromCalculatorFlow(
      this.createAuthOnboardingContext(),
      displayValue,
      inputSequence,
      selectedUid
    );
  }

  /**
   * Ponto central de desbloqueio:
   * Processa a entrada do campo único de PIN/senha e, se válida, desbloqueia IMEDIATAMENTE
   * a interface do chat de forma otimista, sem travar na rede.
   */
  public async unlockChatWithPassword(password: string): Promise<boolean> {
    return await unlockChatWithPasswordFlow(this.createAuthOnboardingContext(), password);
  }

  /**
   * Conecta ao Firestore em segundo plano com timeout de resiliência e amarração estrita de ciclo de vida:
   * 1. Aguarda a consolidação do Firebase Auth (waitForAuthCompletion)
   * 2. Confirma a existência/gravação do participante na sala com o UID real
   * 3. Apenas depois inicia os listeners do Firestore em tempo real
   */
  private async connectFirestoreBackground(roomId: string, user: string): Promise<void> {
    if (this.unsubscribeLegacyBgAuthWait) {
      this.unsubscribeLegacyBgAuthWait();
      this.unsubscribeLegacyBgAuthWait = null;
    }

    let effectiveUid = getCurrentAuthUser()?.uid;
    if (!isAuthValidAndNonAnonymous() || !effectiveUid) {
      const authUser = await waitForAuthCompletion(4000);
      effectiveUid = authUser?.uid || getCurrentAuthUser()?.uid;
    }

    if (!effectiveUid || !isAuthValidAndNonAnonymous()) {
      console.debug('Talk2TM [Guard]: Conexão Firestore em background retida — aguardando consolidação do Firebase Auth.');
      this.setConnectionState('offline');

      const auth = getFirebaseAuth();
      const switchNonce = this.activeSwitchNonce;
      if (auth) {
        this.unsubscribeLegacyBgAuthWait = onAuthStateChanged(auth, (resolvedUser) => {
          if (resolvedUser && !resolvedUser.isAnonymous) {
            if (this.unsubscribeLegacyBgAuthWait) {
              this.unsubscribeLegacyBgAuthWait();
              this.unsubscribeLegacyBgAuthWait = null;
            }
            if (this.activeSwitchNonce !== switchNonce || !this.currentSession || this.currentSession.talk2tmId) {
              return;
            }
            this.connectFirestoreBackground(roomId, user);
          }
        });
      }
      return;
    }

    if (!this.currentSession || this.currentSession.talk2tmId) {
      return;
    }

    if (this.currentSession.userId !== effectiveUid) {
      this.currentSession.userId = effectiveUid;
      saveSession(this.currentSession);
      this.persistMonitorContext(this.currentSession);
    }

    try {
      const joinResult = await joinFirestoreRoom(roomId, effectiveUid, user);

      if (joinResult && joinResult.success && joinResult.room) {
        this.currentRoom = joinResult.room;
        await saveLocalRoom(this.currentRoom);
        if (this.currentSession) {
          this.ui.updateRoomInfo(this.currentRoom, this.currentSession);
          this.ui.updateReadReceipts(this.currentRoom, this.currentSession);
        }

        this.setupRealtimeListeners(roomId);
        await this.refreshLatestChannelFromServer(roomId, false, effectiveUid);

        if (this.ui.isChatActive() && document.visibilityState === 'visible' && this.currentSession) {
          await this.markChatAsRead(true);
        }

        await this.syncPendingOutbox();
        this.setConnectionState(navigator.onLine ? 'online' : 'offline');
      } else {
        this.setConnectionState('offline');
      }
    } catch (err) {
      console.warn('Conexão remota Firestore em background falhou:', err);
      this.setConnectionState('offline');
    }
  }

  public setConnectionState(newState: ConnectionState): void {
    this.connectionState = newState;
    this.ui.updateConnectionState(newState);
  }

  public resetInactivityTimer(): void {
    if (this.inactivityTimerId) {
      clearTimeout(this.inactivityTimerId);
      this.inactivityTimerId = null;
    }

    if (!this.currentSession || this.appSettings.inactivityLockSeconds <= 0) return;

    this.inactivityTimerId = setTimeout(() => {
      this.lockToCalculator();
    }, this.appSettings.inactivityLockSeconds * 1000);
  }

  public startSessionTimeout(): void {
    if (this.sessionTimeoutId) {
      clearTimeout(this.sessionTimeoutId);
      this.sessionTimeoutId = null;
    }

    if (this.appSettings.sessionTimeoutMinutes <= 0) return;

    this.sessionTimeoutId = setTimeout(() => {
      this.lockToCalculator();
    }, this.appSettings.sessionTimeoutMinutes * 60 * 1000);
  }

  public stopAllTimers(): void {
    if (this.sessionTimeoutId) {
      clearTimeout(this.sessionTimeoutId);
      this.sessionTimeoutId = null;
    }
    if (this.inactivityTimerId) {
      clearTimeout(this.inactivityTimerId);
      this.inactivityTimerId = null;
    }
  }

  public lockToCalculator(): void {
    this.leaveSession();
    this.ui.showCalculatorView();
  }

  private stopOwnProfileSubscription(): void {
    if (this.unsubscribeOwnProfile) {
      this.unsubscribeOwnProfile();
      this.unsubscribeOwnProfile = null;
    }
  }

  private attachOwnProfileSuspensionGuard(talk2tmId?: string): void {
    attachOwnProfileSuspensionGuardFlow(this.createDatingSafetyContext(), talk2tmId);
  }

  private stopUserBlocksSubscription(): void {
    if (this.unsubscribeUserBlocks) {
      this.unsubscribeUserBlocks();
      this.unsubscribeUserBlocks = null;
    }
  }

  private getConversationPartnerUid(
    convOrRoom: { participantA?: string; participantB?: string | null } | null | undefined,
    myUid: string
  ): string | null {
    return getConversationPartnerUidHelper(convOrRoom, myUid);
  }

  private isPeerBlocked(myUid: string, peerUid?: string | null): boolean {
    return isPeerBlockedHelper(this.createDatingSafetyContext(), myUid, peerUid);
  }

  private filterUnblockedDatingMatches(matches: DatingMatch[], myUid: string): DatingMatch[] {
    return filterUnblockedDatingMatchesHelper(this.createDatingSafetyContext(), matches, myUid);
  }

  private attachUserBlocksSubscription(uid?: string): void {
    attachUserBlocksSubscriptionFlow(this.createDatingSafetyContext(), uid);
  }

  private upsertLocalHubActivity(activity: Activity, uid: string): void {
    upsertLocalHubActivityFlow(this.createDatingSafetyContext(), activity, uid);
  }

  private stopActivitiesSubscription(): void {
    if (this.unsubscribeActivities) {
      this.unsubscribeActivities();
      this.unsubscribeActivities = null;
    }
    if (this.unsubscribeActivitiesAuthWait) {
      this.unsubscribeActivitiesAuthWait();
      this.unsubscribeActivitiesAuthWait = null;
    }
    this.activitiesSubscribedUid = null;
  }

  private attachActivitiesSubscription(uid?: string): void {
    attachActivitiesSubscriptionFlow(this.createDatingSafetyContext(), uid);
  }

  private abortActiveDatingPhotoUpload(): void {
    if (this.datingPhotoAbortController) {
      try {
        this.datingPhotoAbortController.abort();
      } catch {
        // ignora
      }
      this.datingPhotoAbortController = null;
    }
  }

  /**
   * Isolamento rigoroso de sessão para troca de perfil ou bloqueio:
   * encerra timers, listeners, subscrições, caches sensíveis e estados temporários anteriores.
   */
  public resetSessionStateForSwitch(options?: { preservePendingActivation?: boolean }): void {
    this.activeSwitchNonce++;
    if (this.datingPhotoAbortController) {
      try {
        this.datingPhotoAbortController.abort();
      } catch {
        // ignora
      }
      this.datingPhotoAbortController = null;
    }
    this.stopAllTimers();
    this.stopActiveChatSyncLoop();
    if (this.outboxRetryTimerId) {
      clearTimeout(this.outboxRetryTimerId);
      this.outboxRetryTimerId = null;
    }
    this.outboxRetryAttempt = 0;

    this.stopActiveChatMatchSubscription();
    this.stopConnectHubListeners();
    this.stopOwnProfileSubscription();
    this.stopUserBlocksSubscription();
    this.stopActivitiesSubscription();
    this.hubActivities = [];
    this.stopBackgroundMonitor();
    this.stopMediaExchangeCoordinator?.();

    if (this.unsubscribeMessages) {
      this.unsubscribeMessages();
      this.unsubscribeMessages = null;
    }
    if (this.unsubscribeRoom) {
      this.unsubscribeRoom();
      this.unsubscribeRoom = null;
    }
    if (this.unsubscribeRealtimeAuthWait) {
      this.unsubscribeRealtimeAuthWait();
      this.unsubscribeRealtimeAuthWait = null;
    }
    if (this.unsubscribeLegacyBgAuthWait) {
      this.unsubscribeLegacyBgAuthWait();
      this.unsubscribeLegacyBgAuthWait = null;
    }

    this.blockedPeerUids.clear();
    this.hubIncomingInvites = [];
    this.hubOutgoingInvites = [];
    this.hubConversations = [];
    this.hubDatingMatches = [];
    this.hubHasRemoteConversationsSnapshot = false;
    this.knownAcceptedInviteIds.clear();
    this.notifiedUnseenMatchIds.clear();
    this.knownIncomingInviteIds?.clear();
    this.hasInitializedIncomingInvites = false;
    this.notifiedLivePillKeys?.clear();
    this.knownRealtimeMsgIds.clear();
    this.hasInitializedRealtimeMsgs = false;
    this.knownMonitorMsgIds.clear();
    this.hasInitializedMonitorMsgs = false;
    this.cachedMonitorMessages = [];
    this.cachedMonitorChannel = null;
    this.lastMonitorChannelId = null;
    this.lastMarkedReadTime = 0;

    if (!options?.preservePendingActivation) {
      this.pendingActivationIdentity = null;
      this.pendingActivationPin = null;
    }

    this.isEphemeralSession = false;
    this.activeUnlockPin = null;
    this.resolvedDirectLinkKey = null;
    this.currentSession = null;
    this.currentRoom = null;
    clearSession();
    clearInMemoryHiddenMessageCache();
    clearDatingSessionMemory();
    this.ui.resetSessionCaches();
    this.syncUnifiedAppBadge?.();
  }

  private clearAccountRuntimeAndCaches(uid?: string | null): void {
    this.stopBackgroundMonitor();
    clearReloadDraft();
    clearMonitorContext();
    const cleanUid = (uid || '').trim();
    if (cleanUid) {
      clearLocalCachedUserPrivacy(cleanUid);
      deleteAccountVaultMemory(cleanUid);
      clearLocalActivitiesForUser(cleanUid);
      clearLocalDatingCachesForUser(cleanUid);
    }
  }

  public leaveSession(): void {
    const wasEphemeral = this.isEphemeralSession;
    const prevUid = this.currentSession?.userId;
    const prevConvIds = Array.from(
      new Set([
        ...this.hubConversations.map((c) => c.conversationId),
        ...(this.currentSession?.conversationId ? [this.currentSession.conversationId] : []),
      ])
    );

    this.resetSessionStateForSwitch();
    this.clearAccountRuntimeAndCaches(prevUid);

    const auth = getFirebaseAuth();
    if (auth) {
      void signOut(auth).catch(() => {});
    }
    syncAuthState(null);

    if (wasEphemeral) {
      if (prevUid) {
        void forgetAccountFromDevice(prevUid, prevConvIds)
          .catch(() => {})
          .finally(() => {
            void clearFirestorePersistenceAndReset({ reinit: true }).catch(() => {});
          });
      } else {
        void clearAccountScopedIndexedDBData(prevConvIds)
          .catch(() => {})
          .finally(() => {
            void clearFirestorePersistenceAndReset({ reinit: true }).catch(() => {});
          });
      }
      return;
    }

    void clearFirestorePersistenceAndReset({ reinit: true }).catch(() => {});
  }

  private lastMarkedReadTime: number = 0;

  private isOwnMessage(msg: Message, session: UserSession): boolean {
    const authUid = getCurrentAuthUser()?.uid;
    return (
      msg.senderId === session.userId ||
      (Boolean(authUid) && msg.senderId === authUid) ||
      (Boolean(session.displayName) && msg.sender === session.displayName) ||
      (Boolean(session.talk2tmId) && msg.senderTalk2tmId === session.talk2tmId)
    );
  }

  private resolveConversationSenderName(msg: Message, roomOverride?: Room | null): Message {
    const room = roomOverride || this.currentRoom;
    const session = this.currentSession;
    if (!session?.conversationId && !msg.conversationId) {
      return msg;
    }
    let resolvedName = msg.sender;
    if (room) {
      if (msg.senderId === room.participantA && room.participantAName) {
        resolvedName = room.participantAName;
      } else if (msg.senderId === room.participantB && room.participantBName) {
        resolvedName = room.participantBName;
      }
    }
    if ((!resolvedName || /^TM-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(resolvedName)) && session) {
      if (msg.senderId === session.userId || (session.talk2tmId && msg.senderTalk2tmId === session.talk2tmId)) {
        resolvedName = session.displayName;
      }
    }
    return resolvedName === msg.sender ? msg : { ...msg, sender: resolvedName };
  }

  public async markChatAsRead(forceSync: boolean = false, customReadAtIso?: string): Promise<void> {
    if (!this.currentSession) return;
    const now = Date.now();
    const nowIso = customReadAtIso || new Date(now).toISOString();
    const channelId = this.currentSession.conversationId || this.currentSession.roomId;

    saveLocalLastReadTimestamp(channelId, nowIso, this.currentSession.userId);

    if (this.ui.isChatActive()) {
      this.ui.setCalculatorUnreadDot(false);
    }

    try {
      const updatedLocal = await updateLocalLastRead(
        this.currentSession.roomId,
        this.currentSession.displayName,
        nowIso
      );

      if (this.currentRoom) {
        if (!this.currentRoom.lastRead) {
          this.currentRoom.lastRead = {};
        }
        this.currentRoom.lastRead[this.currentSession.displayName] = nowIso;
        this.currentRoom.lastRead[this.currentSession.userId] = nowIso;
        if (this.currentRoom.participantAName === this.currentSession.displayName) {
          this.currentRoom.lastReadA = nowIso;
        } else {
          this.currentRoom.lastReadB = nowIso;
        }
        this.ui.updateReadReceipts(this.currentRoom, this.currentSession);
      } else if (updatedLocal) {
        this.currentRoom = updatedLocal;
        this.ui.updateReadReceipts(updatedLocal, this.currentSession);
      }
    } catch (e) {
      console.debug('Talk2TM: Erro ao persistir leitura localmente:', e);
    }

    if (!forceSync && now - this.lastMarkedReadTime < 1500) {
      return;
    }
    this.lastMarkedReadTime = now;

    if (navigator.onLine && isAuthValidAndNonAnonymous()) {
      if (this.currentSession.conversationId) {
        await updateConversationLastRead(
          this.currentSession.conversationId,
          this.currentSession.userId,
          this.currentSession.displayName,
          nowIso
        );
      } else {
        await updateFirestoreLastRead(
          this.currentSession.roomId,
          this.currentSession.userId,
          this.currentSession.displayName,
          nowIso
        );
      }
    }
  }

  public async sendMessage(rawText: string): Promise<void> {
    if (!this.currentSession) return;
    this.resetInactivityTimer();

    const sanitized = sanitizeMessageText(rawText);
    if (!sanitized.valid) {
      this.ui.showTemporaryNotice(sanitized.error || t('chat.msgInvalid'));
      return;
    }

    const channelId = this.currentSession.conversationId || this.currentSession.roomId;
    const clientId = generateId('cli');
    const messageId = `${channelId}_${clientId}`;
    const nowIso = new Date().toISOString();

    const currentAuth = getCurrentAuthUser();
    const isVaultAccount = Boolean(this.currentSession.talk2tmId);
    const hasMatchingAuth =
      Boolean(currentAuth && !currentAuth.isAnonymous) &&
      (!isVaultAccount || currentAuth!.uid === this.currentSession.userId);
    const effectiveSenderId =
      !isVaultAccount && currentAuth && !currentAuth.isAnonymous
        ? currentAuth.uid
        : this.currentSession.userId;

    if (!isVaultAccount && currentAuth && !currentAuth.isAnonymous && this.currentSession.userId !== currentAuth.uid) {
      this.currentSession.userId = currentAuth.uid;
      if (!this.isEphemeralSession) {
        saveSession(this.currentSession);
      }
    }

    if (this.currentSession.conversationId) {
      const partnerUid = this.getConversationPartnerUid(this.currentRoom, effectiveSenderId);
      if (partnerUid && this.isPeerBlocked(effectiveSenderId, partnerUid)) {
        this.ui.setChatBlockedState(true);
        this.ui.showTemporaryNotice(t('safety.blockedChatNotice'));
        return;
      }
    }

    const nudgeNowMs = Date.now();
    const safetyNudge = evaluatePreSendSafetyNudge({
      uid: effectiveSenderId,
      channelId,
      text: sanitized.text,
      nowMs: nudgeNowMs,
    });
    if (safetyNudge.flagged) {
      const confirmed =
        this.pendingSafetyNudge &&
        this.pendingSafetyNudge.channelId === channelId &&
        this.pendingSafetyNudge.fingerprint === safetyNudge.fingerprint &&
        nudgeNowMs <= this.pendingSafetyNudge.expiresAtMs;
      if (!confirmed) {
        this.pendingSafetyNudge = {
          channelId,
          fingerprint: safetyNudge.fingerprint,
          expiresAtMs: nudgeNowMs + 12_000,
        };
        this.ui.prefillChatMessage(sanitized.text);
        const primaryReason = safetyNudge.reasons[0];
        const nudgeKey =
          primaryReason === 'mass_copy_paste'
            ? 'safety.nudgeMassCopyPaste'
            : primaryReason === 'suspicious_link'
              ? 'safety.nudgeSuspiciousLink'
              : 'safety.nudgeHarassment';
        this.ui.showTemporaryNotice(t(nudgeKey));
        return;
      }
      this.pendingSafetyNudge = null;
    } else if (this.pendingSafetyNudge?.channelId === channelId) {
      this.pendingSafetyNudge = null;
    }

    try {
      checkAndRecordMessageBurst(effectiveSenderId, sanitized.text);
    } catch (rateErr: unknown) {
      const errMsg = rateErr instanceof Error ? rateErr.message : '';
      this.ui.showTemporaryNotice(errMsg || t('safety.errRateLimitMessages'));
      return;
    }
    recordSentMessageForSafetyNudge({
      uid: effectiveSenderId,
      channelId,
      text: sanitized.text,
      nowMs: nudgeNowMs,
    });

    if (this.currentSession.conversationId) {
      void recordFunnelMilestoneIfNeeded(effectiveSenderId, 'primeira_interacao');
    }

    const msg: Message = {
      messageId,
      room: channelId,
      conversationId: this.currentSession.conversationId,
      sender: this.currentSession.displayName,
      senderId: effectiveSenderId,
      senderTalk2tmId: this.currentSession.talk2tmId,
      text: sanitized.text,
      clientId,
      createdAt: nowIso,
      status: 'pending',
    };

    await saveLocalMessage(msg);
    await addToOutbox(msg);
    this.ui.appendOrUpdateMessage(msg, true);
    this.markChatAsRead();
    if (this.currentSession.conversationId && hasMatchingAuth) {
      void markDatingMatchChatStarted({
        conversationId: this.currentSession.conversationId,
        myUid: effectiveSenderId,
        participantA: this.currentRoom?.participantA,
        participantB: this.currentRoom?.participantB,
      });
    }

    if (navigator.onLine) {
      if (!isAuthValidAndNonAnonymous()) {
        await waitForAuthCompletion(3000);
      }
      const verifiedAuth = getCurrentAuthUser();
      const verifiedMatchesSession =
        isAuthValidAndNonAnonymous() &&
        Boolean(verifiedAuth) &&
        (!isVaultAccount || verifiedAuth!.uid === effectiveSenderId);

      if (verifiedMatchesSession) {
        try {
          if (this.currentSession?.conversationId) {
            await sendFirestoreConversationMessage(msg);
          } else {
            await sendFirestoreMessage(msg);
          }
          await removeFromOutbox(msg.messageId);
          const syncedMsg: Message = { ...msg, status: 'synced' };
          await saveLocalMessage(syncedMsg);
          if (this.currentSession && this.ui.isChatActive()) {
            this.ui.appendOrUpdateMessage(syncedMsg, true);
          }
          return;
        } catch (error) {
          console.warn('Mensagem mantida no outbox local para reenvio automático:', error);
          this.scheduleOutboxRetry();
        }
      } else {
        this.scheduleOutboxRetry();
      }
    } else {
      this.scheduleOutboxRetry();
    }
  }

  public async loadOlderMessages(): Promise<void> {
    if (!this.currentSession) return;
    this.resetInactivityTimer();

    const channelId = this.currentSession.conversationId || this.currentSession.roomId;
    const currentMessages = await getLocalMessages(channelId, 1000);
    if (currentMessages.length === 0) {
      this.ui.setHasOlderMessages(false);
      return;
    }

    const oldestDate = currentMessages[0].createdAt;
    const olderMessages = await getOlderLocalMessages(
      channelId,
      oldestDate,
      CONFIG.HISTORY_LIMIT
    );

    if (olderMessages.length > 0) {
      const resolvedOlder = olderMessages.map((m) => this.resolveConversationSenderName(m));
      this.ui.prependMessages(
        resolvedOlder,
        this.currentSession.userId,
        this.currentSession.displayName
      );
    }

    if (olderMessages.length < CONFIG.HISTORY_LIMIT) {
      this.ui.setHasOlderMessages(false);
    }
  }

  public updateSettings(newSettings: AppSettings): void {
    const normalizedLanguage = normalizeSettingsLanguage(newSettings.language);
    const normalizedTheme = normalizeThemeMode(newSettings.theme);
    const nextSettings: AppSettings = {
      ...newSettings,
      theme: normalizedTheme,
      language: normalizedLanguage,
    };
    this.appSettings = nextSettings;
    saveSettings(nextSettings);
    applyThemeToDocument(normalizedTheme);

    if (this.currentSession) {
      this.startSessionTimeout();
      this.resetInactivityTimer();
    }

    void setAppLocale(normalizedLanguage).then(() => {
      this.ui.refreshLocale();
      this.syncUnifiedAppBadge();
      this.ui.showTemporaryNotice(t('settings.updated'));
    });
  }

  public async setDeviceLocale(locale: SupportedLocale): Promise<void> {
    const normalizedLanguage = normalizeSettingsLanguage(locale);
    const nextSettings: AppSettings = {
      ...this.appSettings,
      language: normalizedLanguage,
    };
    this.appSettings = nextSettings;
    saveSettings(nextSettings);

    await setAppLocale(normalizedLanguage);
    this.ui.syncSettingsValue(nextSettings);
    this.ui.refreshLocale();
    this.syncUnifiedAppBadge();
  }

  private scheduleOutboxRetry(): void {
    if (this.outboxRetryTimerId) return;
    const delays = [4000, 10000, 20000, 30000];
    const delayMs = delays[Math.min(this.outboxRetryAttempt, delays.length - 1)];
    this.outboxRetryAttempt++;
    this.outboxRetryTimerId = setTimeout(() => {
      this.outboxRetryTimerId = null;
      void this.syncPendingOutbox();
    }, delayMs);
  }

  private startActiveChatSyncLoop(): void {
    if (this.activeChatHeartbeatId) return;
    this.activeChatHeartbeatId = setInterval(() => {
      if (
        !this.currentSession ||
        !this.ui.isChatActive() ||
        document.visibilityState !== 'visible' ||
        !navigator.onLine ||
        this.isWakingUp ||
        !isAuthValidAndNonAnonymous()
      ) {
        return;
      }
      const channelId = this.currentSession.conversationId || this.currentSession.roomId;
      const isConv = Boolean(this.currentSession.conversationId);
      const myUid = getCurrentAuthUser()?.uid || this.currentSession.userId;
      void this.refreshLatestChannelFromServer(channelId, isConv, myUid).then(() => {
        if (this.currentSession && this.ui.isChatActive()) {
          void this.markChatAsRead();
        }
      });
      void this.syncPendingOutbox();
    }, 25000);
  }

  private stopActiveChatSyncLoop(): void {
    if (this.activeChatHeartbeatId) {
      clearInterval(this.activeChatHeartbeatId);
      this.activeChatHeartbeatId = null;
    }
  }

  private async syncPendingOutbox(): Promise<void> {
    if (this.isSyncingOutbox) return;
    if (!navigator.onLine) {
      const offlinePending = await getOutboxMessages().catch(() => []);
      if (offlinePending.length > 0) this.scheduleOutboxRetry();
      return;
    }

    this.isSyncingOutbox = true;
    try {
      if (!isAuthValidAndNonAnonymous()) {
        await waitForAuthCompletion(2500);
      }

      if (!isAuthValidAndNonAnonymous()) {
        const pendingAuth = await getOutboxMessages().catch(() => []);
        if (pendingAuth.length > 0) {
          this.scheduleOutboxRetry();
        }
        return;
      }

      const authUser = getCurrentAuthUser();
      const allPending = await getOutboxMessages();
      const pending = filterOutboxMessagesForAuthUser(allPending, authUser?.uid, authUser?.email);
      if (pending.length === 0) {
        this.outboxRetryAttempt = 0;
        return;
      }

      if (this.currentSession && this.ui.isChatActive()) {
        this.setConnectionState('sincronizando');
      }

      let hasFailures = false;
      for (const msg of pending) {
        try {
          if (msg.conversationId) {
            await sendFirestoreConversationMessage(msg);
          } else {
            await sendFirestoreMessage(msg);
          }
          await removeFromOutbox(msg.messageId);
          const syncedMsg: Message = { ...msg, status: 'synced' };
          await saveLocalMessage(syncedMsg);
          if (
            this.currentSession &&
            this.ui.isChatActive() &&
            (this.currentSession.conversationId || this.currentSession.roomId) === (msg.conversationId || msg.room)
          ) {
            this.ui.appendOrUpdateMessage(syncedMsg, this.isOwnMessage(syncedMsg, this.currentSession));
          }
        } catch (err) {
          hasFailures = true;
          console.warn('Erro ao sincronizar mensagem pendente:', msg.messageId, err);
        }
      }

      if (this.currentSession && this.ui.isChatActive()) {
        this.setConnectionState('online');
      }

      if (hasFailures) {
        this.scheduleOutboxRetry();
      } else {
        this.outboxRetryAttempt = 0;
      }
    } finally {
      this.isSyncingOutbox = false;
    }
  }

  private setupRealtimeListeners(channelId: string): void {
    if (this.unsubscribeMessages) {
      this.unsubscribeMessages();
      this.unsubscribeMessages = null;
    }
    if (this.unsubscribeRoom) {
      this.unsubscribeRoom();
      this.unsubscribeRoom = null;
    }
    if (this.unsubscribeRealtimeAuthWait) {
      this.unsubscribeRealtimeAuthWait();
      this.unsubscribeRealtimeAuthWait = null;
    }

    if (!isAuthValidAndNonAnonymous()) {
      const auth = getFirebaseAuth();
      const switchNonce = this.activeSwitchNonce;
      if (auth) {
        this.unsubscribeRealtimeAuthWait = onAuthStateChanged(auth, (user) => {
          if (user && !user.isAnonymous) {
            if (this.unsubscribeRealtimeAuthWait) {
              this.unsubscribeRealtimeAuthWait();
              this.unsubscribeRealtimeAuthWait = null;
            }
            if (this.activeSwitchNonce !== switchNonce || !this.currentSession) {
              return;
            }
            this.setupRealtimeListeners(channelId);
          }
        });
      }
      return;
    }

    const isConversation = Boolean(this.currentSession?.conversationId);
    this.knownRealtimeMsgIds.clear();
    this.hasInitializedRealtimeMsgs = false;

    if (isConversation && this.currentSession?.conversationId) {
      const convId = this.currentSession.conversationId;
      this.unsubscribeRoom = subscribeToConversation(convId, (conv) => {
        const roomEquivalent = conversationToRoom(conv);
        this.currentRoom = roomEquivalent;
        saveLocalRoom(roomEquivalent);
        if (!this.unsubscribeActiveChatMatch && conv.participantA && conv.participantB) {
          this.attachActiveChatMatchGuard(conv.participantA, conv.participantB, convId);
        }
        if (this.currentSession) {
          this.ui.updateRoomInfo(roomEquivalent, this.currentSession);
          this.ui.updateReadReceipts(roomEquivalent, this.currentSession);
        }
      });

      this.unsubscribeMessages = subscribeToConversationMessages(
        convId,
        async (incomingMessages) => {
          if (!this.currentSession) return;
          const myUid = this.currentSession.userId;
          const visibleIncoming: Message[] = [];
          for (const msg of incomingMessages) {
            if (msg.deletedFor && Array.isArray(msg.deletedFor) && msg.deletedFor.includes(myUid)) {
              hideMessagesLocally(convId, [msg.messageId]);
              await deleteLocalMessages([msg.messageId]);
              continue;
            }
            if (isMessageHiddenLocally(convId, msg.messageId)) {
              continue;
            }
            await saveLocalMessage(msg);
            const resolvedMsg = this.resolveConversationSenderName(msg);
            visibleIncoming.push(resolvedMsg);
            if (this.ui.isChatActive()) {
              this.ui.appendOrUpdateMessage(resolvedMsg, this.isOwnMessage(resolvedMsg, this.currentSession));
            }
          }
          await this.handleRealtimeIncomingBatch(visibleIncoming);
        },
        (err) => {
          console.warn('Listener Firestore da conversa offline:', err);
        }
      );
    } else {
      this.unsubscribeRoom = subscribeToRoom(channelId, (updatedRoom) => {
        this.currentRoom = updatedRoom;
        saveLocalRoom(updatedRoom);
        if (this.currentSession) {
          this.ui.updateRoomInfo(updatedRoom, this.currentSession);
          this.ui.updateReadReceipts(updatedRoom, this.currentSession);
        }
      });

      this.unsubscribeMessages = subscribeToMessages(
        channelId,
        async (incomingMessages) => {
          if (!this.currentSession) return;
          const myUid = this.currentSession.userId;
          const visibleIncoming: Message[] = [];
          for (const msg of incomingMessages) {
            if (msg.deletedFor && Array.isArray(msg.deletedFor) && msg.deletedFor.includes(myUid)) {
              hideMessagesLocally(channelId, [msg.messageId]);
              await deleteLocalMessages([msg.messageId]);
              continue;
            }
            if (isMessageHiddenLocally(channelId, msg.messageId)) {
              continue;
            }
            await saveLocalMessage(msg);
            visibleIncoming.push(msg);
            if (this.ui.isChatActive()) {
              this.ui.appendOrUpdateMessage(msg, this.isOwnMessage(msg, this.currentSession));
            }
          }
          await this.handleRealtimeIncomingBatch(visibleIncoming);
        },
        (err) => {
          console.warn('Listener Firestore offline:', err);
        }
      );
    }
  }

  /**
   * Persiste contexto mínimo para monitoramento passivo sem desbloquear sessão PIN
   */
  private persistMonitorContext(session: UserSession): void {
    if (this.isEphemeralSession || !session || typeof session !== 'object') return;
    const rawChannelId = session.conversationId || session.roomId;
    const channelId = typeof rawChannelId === 'string' ? rawChannelId.trim() : '';
    const userId = typeof session.userId === 'string' ? session.userId.trim() : '';
    if (!channelId || !userId) return;
    const isConversation = Boolean(session.conversationId);
    if (!isConversation && channelId.startsWith('room_tm_')) return;
    saveMonitorContext({
      channelId,
      isConversation,
      userId,
      displayName: typeof session.displayName === 'string' ? session.displayName : '',
    });
  }

  /**
   * Encerra listeners do monitor passivo quando o chat está ativo ou antes de recriar conexão
   */
  private stopBackgroundMonitor(): void {
    if (this.unsubscribeMonitorMessages) {
      this.unsubscribeMonitorMessages();
      this.unsubscribeMonitorMessages = null;
    }
    if (this.unsubscribeMonitorChannel) {
      this.unsubscribeMonitorChannel();
      this.unsubscribeMonitorChannel = null;
    }
    if (this.unsubscribeMonitorAuthWait) {
      this.unsubscribeMonitorAuthWait();
      this.unsubscribeMonitorAuthWait = null;
    }
  }

  /**
   * Monitor passivo e desacoplado da sessão protegida por PIN:
   * Quando a calculadora está visível (mesmo após expirar o tempo de sessão),
   * acompanha mensagens recebidas apenas para atualizar o ponto discreto de 6px em DEG.
   */
  public startBackgroundMonitor(forceReattach: boolean = false): void {
    if (this.currentSession && this.ui.isChatActive()) {
      return;
    }

    const ctx = getMonitorContext();
    if (!ctx) return;

    const currentAuth = getCurrentAuthUser();
    if (currentAuth && !currentAuth.isAnonymous && currentAuth.uid !== ctx.userId) {
      clearMonitorContext();
      return;
    }

    if (!isAuthValidAndNonAnonymous()) {
      const auth = getFirebaseAuth();
      if (auth && !this.unsubscribeMonitorAuthWait) {
        this.unsubscribeMonitorAuthWait = onAuthStateChanged(auth, (resolvedUser) => {
          if (resolvedUser && !resolvedUser.isAnonymous) {
            if (this.unsubscribeMonitorAuthWait) {
              this.unsubscribeMonitorAuthWait();
              this.unsubscribeMonitorAuthWait = null;
            }
            this.startBackgroundMonitor(true);
            void this.handleAppWakeUp(true);
          }
        });
      }
      return;
    }

    if (forceReattach) {
      this.stopBackgroundMonitor();
    } else if (this.unsubscribeMonitorMessages) {
      return;
    }

    if (this.lastMonitorChannelId !== ctx.channelId) {
      this.knownMonitorMsgIds.clear();
      this.hasInitializedMonitorMsgs = false;
      this.lastMonitorChannelId = ctx.channelId;
    }

    const effectiveUid = getCurrentAuthUser()?.uid || ctx.userId;

    if (ctx.isConversation) {
      this.unsubscribeMonitorChannel = subscribeToConversation(ctx.channelId, (conv) => {
        this.cachedMonitorChannel = conv;
        void this.evaluateUnreadIndicator(this.cachedMonitorMessages, conv);
      });

      this.unsubscribeMonitorMessages = subscribeToConversationMessages(
        ctx.channelId,
        async (incoming) => {
          const visible: Message[] = [];
          await loadHiddenMessagesFromDB(ctx.channelId).catch(() => {});
          for (const msg of incoming) {
            if (msg.deletedFor && Array.isArray(msg.deletedFor) && msg.deletedFor.includes(effectiveUid)) {
              hideMessagesLocally(ctx.channelId, [msg.messageId]);
              await deleteLocalMessages([msg.messageId]).catch(() => {});
              continue;
            }
            if (isMessageHiddenLocally(ctx.channelId, msg.messageId)) {
              continue;
            }
            await saveLocalMessage(msg).catch(() => {});
            visible.push(msg);
          }
          this.cachedMonitorMessages = visible;
          await this.evaluateUnreadIndicator(visible, this.cachedMonitorChannel);
          this.processMonitorNotificationCandidates(
            visible,
            ctx.channelId,
            effectiveUid,
            ctx.displayName,
            this.cachedMonitorChannel
          );
        },
        (err) => {
          console.debug('Talk2TM [Monitor]: listener em espera:', err?.message);
        }
      );
    } else {
      this.unsubscribeMonitorChannel = subscribeToRoom(ctx.channelId, (room) => {
        this.cachedMonitorChannel = room;
        saveLocalRoom(room).catch(() => {});
        void this.evaluateUnreadIndicator(this.cachedMonitorMessages, room);
      });

      this.unsubscribeMonitorMessages = subscribeToMessages(
        ctx.channelId,
        async (incoming) => {
          const visible: Message[] = [];
          await loadHiddenMessagesFromDB(ctx.channelId).catch(() => {});
          for (const msg of incoming) {
            if (msg.deletedFor && Array.isArray(msg.deletedFor) && msg.deletedFor.includes(effectiveUid)) {
              hideMessagesLocally(ctx.channelId, [msg.messageId]);
              await deleteLocalMessages([msg.messageId]).catch(() => {});
              continue;
            }
            if (isMessageHiddenLocally(ctx.channelId, msg.messageId)) {
              continue;
            }
            await saveLocalMessage(msg).catch(() => {});
            visible.push(msg);
          }
          this.cachedMonitorMessages = visible;
          await this.evaluateUnreadIndicator(visible, this.cachedMonitorChannel);
          this.processMonitorNotificationCandidates(
            visible,
            ctx.channelId,
            effectiveUid,
            ctx.displayName,
            this.cachedMonitorChannel
          );
        },
        (err) => {
          console.debug('Talk2TM [Monitor]: listener em espera:', err?.message);
        }
      );
    }
  }

  private async handleRealtimeIncomingBatch(visibleIncoming: Message[]): Promise<void> {
    if (!this.currentSession) return;
    const isVisibleChat = this.ui.isChatActive() && document.visibilityState === 'visible';
    const hasIncomingFromPartner = visibleIncoming.some(
      (m) => !this.isOwnMessage(m, this.currentSession!)
    );

    if (isVisibleChat) {
      for (const m of visibleIncoming) {
        this.knownRealtimeMsgIds.add(m.messageId);
      }
      this.hasInitializedRealtimeMsgs = true;
      await this.markChatAsRead(hasIncomingFromPartner);
      return;
    }

    if (!this.hasInitializedRealtimeMsgs) {
      for (const m of visibleIncoming) {
        this.knownRealtimeMsgIds.add(m.messageId);
      }
      this.hasInitializedRealtimeMsgs = true;
    } else {
      const newlyArrived = visibleIncoming.filter(
        (m) => !this.knownRealtimeMsgIds.has(m.messageId) && !this.isOwnMessage(m, this.currentSession!)
      );
      for (const m of visibleIncoming) {
        this.knownRealtimeMsgIds.add(m.messageId);
      }
      const latestNew = newlyArrived[newlyArrived.length - 1];
      if (latestNew) {
        const isForegroundSameChat =
          typeof document !== 'undefined' &&
          document.visibilityState === 'visible' &&
          this.ui.isChatActive() &&
          (this.currentSession?.conversationId || this.currentSession?.roomId) === latestNew.room;
        void dispatchDiscreetNotification({
          kind: 'message',
          settings: this.appSettings,
          eventKey: latestNew.messageId,
          isAppForegroundContext: isForegroundSameChat,
        });
        if (!isForegroundSameChat && typeof document !== 'undefined' && document.visibilityState === 'visible') {
          this.maybePresentMessageLivePill(latestNew);
        }
      }
    }

    if (!this.ui.isChatActive()) {
      await this.evaluateUnreadIndicator(visibleIncoming, this.currentRoom);
    }
  }

  private processMonitorNotificationCandidates(
    messages: Message[],
    channelId: string,
    myUid: string,
    myDisplayName: string,
    channelMeta?: Room | Conversation | null
  ): void {
    processMonitorNotificationCandidatesFlow(
      this.createMediaNotificationsContext(),
      messages,
      channelId,
      myUid,
      myDisplayName,
      channelMeta
    );
  }

  private syncWeeklyActivityTelemetry(uid: string, forceCitySync: boolean = false): void {
    if (!uid) return;
    const savedDating = loadSavedDatingProfile(uid);
    void recordUserWeeklyActivityIfNeeded({
      uid,
      city: savedDating?.city || null,
      cityKey: savedDating?.cityKey || null,
      countryCode: savedDating?.countryCode || null,
      forceCitySync,
    });
  }

  private async evaluateUnreadIndicator(
    messages: Message[],
    channelMeta?: Room | Conversation | null
  ): Promise<void> {
    if (this.ui.isChatActive() && document.visibilityState === 'visible') {
      this.ui.setCalculatorUnreadDot(false);
      return;
    }

    const ctx = getMonitorContext();
    const channelId =
      this.currentSession?.conversationId ||
      this.currentSession?.roomId ||
      ctx?.channelId ||
      '';
    if (!channelId) return;

    const myUid = getCurrentAuthUser()?.uid || this.currentSession?.userId || ctx?.userId || '';
    const myDisplayName = this.currentSession?.displayName || ctx?.displayName || '';

    const localRoomFallback = channelMeta || this.currentRoom || (await getLocalRoom(channelId).catch(() => null));
    const localStoredRead = getLocalLastReadTimestamp(channelId, myUid);
    const channelSelfRead = getSelfLastReadFromChannel(localRoomFallback, myUid, myDisplayName);
    const lastReadIso = maxIsoDate(localStoredRead, channelSelfRead);

    let candidateMessages = messages;
    if (candidateMessages.length === 0) {
      candidateMessages = await getLocalMessages(channelId, CONFIG.HISTORY_LIMIT).catch(() => []);
    }

    const hasUnread = hasUnreadIncomingMessage({
      messages: candidateMessages,
      myUid,
      myDisplayName,
      lastReadIso,
      isHiddenFn: (id) => isMessageHiddenLocally(channelId, id),
    });

    this.ui.setCalculatorUnreadDot(hasUnread);
  }

  private async refreshLatestChannelFromServer(
    channelId: string,
    isConversation: boolean,
    myUid: string
  ): Promise<Message[]> {
    if (!navigator.onLine || !isAuthValidAndNonAnonymous()) {
      return [];
    }

    const [latestMessages, latestMeta] = await Promise.all([
      fetchLatestMessagesFromServer(channelId, isConversation, myUid).catch(() => []),
      fetchChannelMetadataFromServer(channelId, isConversation).catch(() => null),
    ]);

    if (latestMeta) {
      this.cachedMonitorChannel = latestMeta;
      if (isConversation && 'conversationId' in latestMeta) {
        const roomEquiv = conversationToRoom(latestMeta);
        this.currentRoom = roomEquiv;
        saveLocalRoom(roomEquiv).catch(() => {});
        if (this.currentSession) {
          this.ui.updateRoomInfo(roomEquiv, this.currentSession);
          this.ui.updateReadReceipts(roomEquiv, this.currentSession);
        }
      } else if ('roomId' in latestMeta) {
        this.currentRoom = latestMeta;
        saveLocalRoom(latestMeta).catch(() => {});
        if (this.currentSession) {
          this.ui.updateRoomInfo(latestMeta, this.currentSession);
          this.ui.updateReadReceipts(latestMeta, this.currentSession);
        }
      }
    }

    const visible: Message[] = [];
    await loadHiddenMessagesFromDB(channelId).catch(() => {});
    for (const msg of latestMessages) {
      if (msg.deletedFor && Array.isArray(msg.deletedFor) && msg.deletedFor.includes(myUid)) {
        hideMessagesLocally(channelId, [msg.messageId]);
        await deleteLocalMessages([msg.messageId]).catch(() => {});
        continue;
      }
      if (isMessageHiddenLocally(channelId, msg.messageId)) {
        continue;
      }
      await saveLocalMessage(msg).catch(() => {});
      const resolvedMsg = isConversation ? this.resolveConversationSenderName(msg) : msg;
      visible.push(resolvedMsg);
      if (this.currentSession && this.ui.isChatActive()) {
        this.ui.appendOrUpdateMessage(resolvedMsg, this.isOwnMessage(resolvedMsg, this.currentSession));
      }
    }

    return visible;
  }

  /**
   * Recuperação ao retornar do repouso (visibilitychange / focus / online):
   * Reconecta listeners caso o socket do SO tenha dormido e consulta o servidor diretamente.
   */
  public async handleAppWakeUp(force: boolean = false): Promise<void> {
    if (this.isWakingUp) return;
    const now = Date.now();
    if (!force && now - this.lastWakeUpFetchTime < 800) {
      return;
    }

    if (!navigator.onLine) return;

    this.isWakingUp = true;
    const elapsedSinceLastWake = now - this.lastWakeUpFetchTime;
    this.lastWakeUpFetchTime = now;

    try {
      if (!isAuthValidAndNonAnonymous()) {
        await restoreAuthSession(1500);
      }
      if (!isAuthValidAndNonAnonymous()) {
        return;
      }

      if (this.currentSession) {
        const channelId = this.currentSession.conversationId || this.currentSession.roomId;
        if (!channelId) {
          if (this.ui.isConnectViewActive()) {
            if (!this.unsubscribeIncomingInvites) {
              this.attachConnectHubListeners(this.currentSession);
            }
            if (force || elapsedSinceLastWake > 15000) {
              void this.ui.refreshPublicDirectory();
            }
          }
          return;
        }
        const isConv = Boolean(this.currentSession.conversationId);
        const myUid = getCurrentAuthUser()?.uid || this.currentSession.userId;

        if (force || elapsedSinceLastWake > 15000 || !this.unsubscribeMessages) {
          this.setupRealtimeListeners(channelId);
        }

        const visible = await this.refreshLatestChannelFromServer(channelId, isConv, myUid);
        if (this.ui.isChatActive() && document.visibilityState === 'visible') {
          await this.markChatAsRead();
          await this.syncPendingOutbox();
        } else {
          await this.evaluateUnreadIndicator(visible, this.currentRoom);
        }
      } else {
        const ctx = getMonitorContext();
        if (!ctx) return;

        const currentAuth = getCurrentAuthUser();
        if (currentAuth && !currentAuth.isAnonymous && currentAuth.uid !== ctx.userId) {
          clearMonitorContext();
          return;
        }

        const effectiveUid = currentAuth?.uid || ctx.userId;
        if (force || elapsedSinceLastWake > 15000 || !this.unsubscribeMonitorMessages) {
          this.startBackgroundMonitor(true);
        }

        const visible = await this.refreshLatestChannelFromServer(ctx.channelId, ctx.isConversation, effectiveUid);
        this.cachedMonitorMessages = visible;
        await this.evaluateUnreadIndicator(visible, this.cachedMonitorChannel);
        this.processMonitorNotificationCandidates(
          visible,
          ctx.channelId,
          effectiveUid,
          ctx.displayName,
          this.cachedMonitorChannel
        );
      }

      await this.syncPendingOutbox();
      if (this.currentSession && !this.isEphemeralSession && this.activeUnlockPin) {
        const currentLocal = getAllLocalIdentities().find(
          (acc) => acc.uid === this.currentSession?.userId
        );
        if (currentLocal && (currentLocal.pendingAuthSync || !currentLocal.portableAuthSynced)) {
          void syncPortableAuthInBackground(currentLocal, this.activeUnlockPin);
        }
      }
    } catch (err) {
      console.debug('Talk2TM [WakeUp]: sincronização em segundo plano adiou:', err);
    } finally {
      this.isWakingUp = false;
    }
  }

  private setupActivityListeners(): void {
    const renewActivity = () => {
      if (this.currentSession) {
        this.resetInactivityTimer();
      }
    };

    window.addEventListener('keydown', renewActivity, { passive: true });
    window.addEventListener('input', renewActivity, { passive: true });
    window.addEventListener('touchstart', renewActivity, { passive: true });
    window.addEventListener('pointerdown', renewActivity, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.handleAppWakeUp();
      }
    });
    window.addEventListener('focus', () => {
      void this.handleAppWakeUp();
    });
  }

  private setupNetworkMonitoring(): void {
    window.addEventListener('online', () => {
      this.setConnectionState('online');
      void this.syncPendingOutbox();
      void this.handleAppWakeUp(true);
    });

    window.addEventListener('offline', () => {
      this.setConnectionState('offline');
    });
  }

  private registerServiceWorker(): void {
    registerAppServiceWorker(this.ui);
  }

  public async init(): Promise<void> {
    await initFirebase();

    // Layer 4 — 1. Restore Firebase Auth Session (onAuthStateChanged)
    await restoreAuthSession();

    if (this.currentSession) {
      return;
    }

    if (!getSession()) {
      const epochReset = applyLocalResetEpochIfNeeded(undefined, getCurrentAuthUser()?.email);
      if (epochReset.cleared) {
        if (epochReset.shouldSignOutAuth) {
          const auth = getFirebaseAuth();
          if (auth) {
            await signOut(auth).catch(() => {});
            syncAuthState(null);
          }
        }
        await clearBilateralLocalStores().catch(() => {});
      }
    }

    if (this.currentSession) {
      return;
    }

    const savedSession = getSession();
    if (savedSession) {
      if (!getMonitorContext()) {
        this.persistMonitorContext(savedSession);
      }
      clearSession();
    }
    this.currentSession = null;
    this.currentRoom = null;
    this.ui.clearMessages();

    const existingCtx = getMonitorContext();
    const restoredAuthUser = getCurrentAuthUser();
    if (
      existingCtx &&
      ((!existingCtx.isConversation && existingCtx.channelId.startsWith('room_tm_')) ||
        (restoredAuthUser && !restoredAuthUser.isAnonymous && restoredAuthUser.uid !== existingCtx.userId))
    ) {
      clearMonitorContext();
    }

    const localIdentity = await restoreLocalIdentity().catch(() => null);
    if (localIdentity && isAuthValidAndNonAnonymous()) {
      console.info(`Talk2TM [Identity]: Conta local restaurada para ${localIdentity.displayName}`);
    }

    this.setConnectionState(navigator.onLine ? 'online' : 'offline');

    if (typeof window !== 'undefined' && window.location?.search) {
      const searchParams = new URLSearchParams(window.location.search);
      const mode = searchParams.get('mode');
      const oobCode = searchParams.get('oobCode');
      const authFlow = searchParams.get('authFlow');

      if (mode === 'verifyEmail' && oobCode) {
        if (window.history?.replaceState) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        try {
          await completeEmailActivationInApp(oobCode);
          this.ui.showLockView();
          this.ui.showTemporaryNotice(t('activation.confirmedNotice'));
          return;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : '';
          this.ui.showLockView();
          this.ui.showTemporaryNotice(msg || t('err.activationLinkExpired'));
          return;
        }
      }

      if (authFlow === 'verifyEmail') {
        if (window.history?.replaceState) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        const status = await checkCurrentEmailActivation().catch(() => ({ verified: false }));
        this.ui.showLockView();
        this.ui.showTemporaryNotice(
          status.verified ? t('activation.confirmedNotice') : t('activation.pendingLinkHint')
        );
        return;
      }

      if (mode === 'resetPassword' && oobCode) {
        if (window.history?.replaceState) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        try {
          const resetEmail = await verifyInAppPasswordResetCode(oobCode);
          this.ui.showInAppPasswordResetView(oobCode, resetEmail);
          return;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : '';
          this.ui.showRecoveryView();
          this.ui.showTemporaryNotice(msg || t('recovery.errOobInvalid'));
          return;
        }
      }

      if (authFlow === 'resetPassword') {
        if (window.history?.replaceState) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        this.ui.showRecoveryView();
        this.ui.showTemporaryNotice(t('recovery.returnCheckHint'));
        return;
      }

      if (authFlow === 'emailSignIn' || (mode === 'signIn' && oobCode)) {
        const fullHref = window.location.href;
        if (window.history?.replaceState) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        await this.handleCompleteEmailPasswordlessLink(fullHref);
        return;
      }

      const refCode = extractReferralCodeFromSearch(window.location.search);
      const inviteUsername = extractInviteUsernameFromSearch(window.location.search);
      if (refCode || inviteUsername) {
        if (refCode) {
          savePendingReferralCode(refCode);
        }
        if (inviteUsername) {
          savePendingInviteUsername(inviteUsername);
        }
        if (window.history?.replaceState) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        const invite = refCode ? await fetchPublicReferralInvite(refCode).catch(() => null) : null;
        this.ui.showReferralLandingView({
          code: refCode || undefined,
          referrerDisplayName: invite?.referrerDisplayName,
          targetUsername: inviteUsername || undefined,
        });
        return;
      }
    }

    if (this.currentSession) {
      return;
    }

    this.ui.showCalculatorView();

    if (getMonitorContext()) {
      this.startBackgroundMonitor();
      if (navigator.onLine && isAuthValidAndNonAnonymous()) {
        void this.handleAppWakeUp(true);
      }
    }
  }

  private getLastConversationStorageKey(uid: string): string {
    return `talk2tm_last_conv_${uid}`;
  }

  private getSavedLastConversationId(uid: string): string | null {
    try {
      const fromStorage = typeof localStorage !== 'undefined'
        ? localStorage.getItem(this.getLastConversationStorageKey(uid))
        : null;
      if (fromStorage) return fromStorage;
    } catch {
      // ignora erro de localStorage
    }
    const ctx = getMonitorContext();
    if (ctx && ctx.isConversation && ctx.userId === uid && ctx.channelId) {
      return ctx.channelId;
    }
    return null;
  }

  private saveLastConversationId(uid: string, conversationId: string): void {
    if (this.isEphemeralSession) return;
    try {
      if (typeof localStorage !== 'undefined' && uid && conversationId) {
        localStorage.setItem(this.getLastConversationStorageKey(uid), conversationId);
      }
    } catch {
      // ignora erro de localStorage
    }
  }

  /**
   * Desbloqueio otimista (zero latência) para contas locais por PIN numérico.
   * Executa isolamento rigoroso antes de abrir a nova sessão e autentica o UID selecionado em segundo plano.
   */
  private async unlockWithLocalIdentity(
    identity: LocalIdentity,
    pin?: string,
    options?: { ephemeral?: boolean; skipPinCheckIfAuthed?: boolean; vaultVerified?: boolean }
  ): Promise<boolean> {
    const wasEphemeralBefore = this.isEphemeralSession;
    const prevEphemeralUid = this.currentSession?.userId;
    const prevEphemeralConvIds = Array.from(
      new Set([
        ...this.hubConversations.map((c) => c.conversationId),
        ...(this.currentSession?.conversationId ? [this.currentSession.conversationId] : []),
      ])
    );

    this.resetSessionStateForSwitch();
    const switchNonce = this.activeSwitchNonce;
    const isEphemeral = Boolean(options?.ephemeral);

    if (wasEphemeralBefore && (prevEphemeralUid !== identity.uid || !isEphemeral)) {
      if (prevEphemeralUid) {
        await forgetAccountFromDevice(prevEphemeralUid, prevEphemeralConvIds).catch(() => {});
      } else {
        await clearAccountScopedIndexedDBData(prevEphemeralConvIds).catch(() => {});
      }
      if (this.activeSwitchNonce !== switchNonce) return false;
    }

    this.isEphemeralSession = isEphemeral;
    this.activeUnlockPin = pin || null;

    const prevMonitor = getMonitorContext();
    if (prevMonitor && prevMonitor.userId !== identity.uid) {
      clearMonitorContext();
    }

    const currentAuth = getCurrentAuthUser();
    const isSwitchingAccount = Boolean(
      (prevEphemeralUid && prevEphemeralUid !== identity.uid) ||
      (currentAuth && currentAuth.uid !== identity.uid)
    );
    if (isSwitchingAccount) {
      this.clearAccountRuntimeAndCaches(prevEphemeralUid || currentAuth?.uid);
      const auth = getFirebaseAuth();
      if (auth) {
        await signOut(auth).catch(() => {});
      }
      syncAuthState(null);
      await clearFirestorePersistenceAndReset({ reinit: true }).catch(() => {});
      if (this.activeSwitchNonce !== switchNonce) return false;
    }

    const isInternalEmail = identity.internalEmail.toLowerCase().endsWith('@talk2tm.internal');
    const isSameAuthedUser = Boolean(
      options?.skipPinCheckIfAuthed && getCurrentAuthUser()?.uid === identity.uid
    );
    const hasCleanVault =
      !identity.vaultCiphertext && getDefaultVaultProvider().hasVault(identity.uid);
    if (!isInternalEmail && !isSameAuthedUser && !options?.vaultVerified) {
      if (pin && identity.vaultCiphertext && identity.vaultIv && identity.pinSalt) {
        try {
          await unsealAuthSecretWithPin(identity, pin);
        } catch {
          this.resetSessionStateForSwitch();
          this.ui.showLockView();
          this.ui.showTemporaryNotice(t('err.localCredentialUnavailable'));
          return false;
        }
        if (this.activeSwitchNonce !== switchNonce) return false;
      } else if (pin && hasCleanVault) {
        try {
          await getDefaultVaultProvider().unseal({ uid: identity.uid, pin });
        } catch {
          this.resetSessionStateForSwitch();
          this.ui.showLockView();
          this.ui.showTemporaryNotice(t('lock.wrongPin'));
          return false;
        }
        if (this.activeSwitchNonce !== switchNonce) return false;
      } else if (!pin && !identity.internalSecret) {
        this.resetSessionStateForSwitch();
        this.ui.showLockView();
        this.ui.setLockSelectedUid(identity.uid);
        return false;
      }
    }

    const session: UserSession = {
      userId: identity.uid,
      displayName: identity.displayName,
      username: identity.username,
      roomId: '',
      talk2tmId: identity.talk2tmId,
      phoneMasked: identity.phoneMasked,
      email: isInternalEmail ? undefined : identity.internalEmail,
      emailVerified: isInternalEmail ? true : Boolean(identity.emailVerified),
    };

    this.currentSession = session;
    if (!isEphemeral) {
      saveSession(session);
    }
    this.startSessionTimeout();
    this.resetInactivityTimer();

    const authPromise = authenticateVaultIdentity(identity, pin, {
      persistLocally: !isEphemeral,
    }).catch(() => null);
    const shouldResumeLegacyChannelOnly = !session.talk2tmId;
    const lastConvId =
      !isEphemeral && shouldResumeLegacyChannelOnly
        ? this.getSavedLastConversationId(identity.uid)
        : null;

    if (lastConvId) {
      session.conversationId = lastConvId;
      session.roomId = lastConvId;
      if (!isEphemeral) {
        saveSession(session);
      }
      const localConv = await getLocalConversation(lastConvId).catch(() => null);
      if (this.activeSwitchNonce !== switchNonce || this.currentSession?.userId !== identity.uid) {
        return false;
      }
      const localRoom = localConv ? conversationToRoom(localConv) : await getLocalRoom(lastConvId).catch(() => null);
      if (this.activeSwitchNonce !== switchNonce || this.currentSession?.userId !== identity.uid) {
        return false;
      }
      if (localRoom) this.currentRoom = localRoom;
      this.ui.showChatView(session, localRoom || undefined);
      this.setConnectionState(navigator.onLine ? 'conectando' : 'offline');

      const authRes = await authPromise;
      if (this.activeSwitchNonce !== switchNonce || this.currentSession?.userId !== identity.uid) {
        return false;
      }
      if (authRes) {
        let changed = false;
        if (authRes.displayName && authRes.displayName !== session.displayName) {
          session.displayName = authRes.displayName;
          changed = true;
        }
        if (authRes.identity.username && authRes.identity.username !== session.username) {
          session.username = authRes.identity.username;
          changed = true;
        }
        const syncedInternal = authRes.identity.internalEmail.toLowerCase().endsWith('@talk2tm.internal');
        const syncedEmail = syncedInternal ? undefined : authRes.identity.internalEmail;
        if (syncedEmail !== session.email) {
          session.email = syncedEmail;
          changed = true;
        }
        const syncedVerified = syncedInternal ? true : Boolean(authRes.identity.emailVerified);
        if (syncedVerified !== session.emailVerified) {
          session.emailVerified = syncedVerified;
          changed = true;
        }
        if (changed && !isEphemeral) {
          saveSession(session);
        }
        if (
          !isEphemeral &&
          pin &&
          Boolean(authRes.identity.vaultCiphertext) &&
          (!authRes.identity.portableAuthSynced || authRes.identity.pendingAuthSync)
        ) {
          void syncPortableAuthInBackground(authRes.identity, pin);
        }
      }
      if (
        this.activeSwitchNonce === switchNonce &&
        this.currentSession &&
        this.currentSession.userId === identity.uid
      ) {
        this.attachOwnProfileSuspensionGuard(identity.talk2tmId);
        this.attachUserBlocksSubscription(identity.uid);
        this.syncWeeklyActivityTelemetry(identity.uid);
        await this.connectToConversation(lastConvId);
      }
    } else {
      const pendingDirectU = !isEphemeral ? getPendingInviteUsername() : null;
      const hasPendingDirectInvite = Boolean(
        pendingDirectU && pendingDirectU.toLowerCase() !== (session.username || '').toLowerCase()
      );
      this.hubHasRemoteConversationsSnapshot = false;
      this.hubIncomingInvites = [];
      this.hubOutgoingInvites = [];
      this.hubConversations = [];
      this.ui.showConnectView(session, {
        isEphemeral,
        initialDest: hasPendingDirectInvite ? 'connections' : 'discover',
      });
      this.renderConnectHubData();
      this.setConnectionState(navigator.onLine ? 'conectando' : 'offline');

      if (!session.emailVerified) {
        this.pendingActivationIdentity = identity;
        this.pendingActivationPin = pin || null;
        this.ui.showEmailActivationGate(
          session.email || identity.internalEmail,
          session.username || session.displayName
        );
      } else {
        this.pendingActivationIdentity = null;
        this.pendingActivationPin = null;
        this.ui.hideEmailActivationGate();
      }

      if (!isEphemeral) {
        void preloadLocalHubConversationsFlow(this.createConnectHubContext(), session.userId);
      }
      const authRes = await authPromise;
      if (this.activeSwitchNonce !== switchNonce || this.currentSession?.userId !== identity.uid) {
        return false;
      }
      if (authRes) {
        const resolvedIdentity = authRes.identity;
        let changed = false;
        if (resolvedIdentity.displayName && resolvedIdentity.displayName !== session.displayName) {
          session.displayName = resolvedIdentity.displayName;
          changed = true;
        }
        if (resolvedIdentity.username && resolvedIdentity.username !== session.username) {
          session.username = resolvedIdentity.username;
          changed = true;
        }
        if (resolvedIdentity.phoneMasked && resolvedIdentity.phoneMasked !== session.phoneMasked) {
          session.phoneMasked = resolvedIdentity.phoneMasked;
          changed = true;
        }
        const syncedInternal = resolvedIdentity.internalEmail.toLowerCase().endsWith('@talk2tm.internal');
        const syncedEmail = syncedInternal ? undefined : resolvedIdentity.internalEmail;
        if (syncedEmail !== session.email) {
          session.email = syncedEmail;
          changed = true;
        }
        const syncedVerified = syncedInternal ? true : Boolean(resolvedIdentity.emailVerified);
        if (syncedVerified !== session.emailVerified) {
          session.emailVerified = syncedVerified;
          changed = true;
        }
        if (syncedVerified) {
          this.pendingActivationIdentity = null;
          this.pendingActivationPin = null;
          this.ui.hideEmailActivationGate();
        }
        if (changed && !isEphemeral) {
          saveSession(session);
        }
        if (
          !isEphemeral &&
          pin &&
          Boolean(resolvedIdentity.vaultCiphertext) &&
          (!resolvedIdentity.portableAuthSynced || resolvedIdentity.pendingAuthSync)
        ) {
          void syncPortableAuthInBackground(resolvedIdentity, pin);
        }
      }
      if (
        this.activeSwitchNonce === switchNonce &&
        this.currentSession &&
        this.currentSession.userId === identity.uid
      ) {
        this.attachOwnProfileSuspensionGuard(identity.talk2tmId);
        this.attachUserBlocksSubscription(identity.uid);
        this.syncWeeklyActivityTelemetry(identity.uid);
        await this.openBilateralHub(session);
        const wizardProg = getLocalOnboardingProgress(identity.uid);
        const isCleanVaultAccount =
          !identity.vaultCiphertext && getDefaultVaultProvider().hasVault(identity.uid);
        const shouldResumeWizard =
          (identity.googleLinked && Boolean(wizardProg && !wizardProg.completed)) ||
          (isCleanVaultAccount &&
            (identity.registrationCompleted === false || Boolean(wizardProg && !wizardProg.completed)));
        if (shouldResumeWizard) {
          this.ui.openGoogleOnboardingResume(identity, pin, {
            onCompleted: async (updatedIdentity) => {
              if (this.currentSession && this.currentSession.userId === updatedIdentity.uid) {
                this.currentSession.username = updatedIdentity.username;
                this.currentSession.displayName = updatedIdentity.displayName;
                this.currentSession.phoneMasked = updatedIdentity.phoneMasked;
                saveSession(this.currentSession);
                this.ui.applyConnectSessionMeta(this.currentSession);
              }
              void recordFunnelMilestoneIfNeeded(updatedIdentity.uid, 'onboarding');
            },
          });
        }
      }
    }

    this.schedulePostUnlockWarmups();
    return true;
  }

  public handlePwaInstalledTrigger(): void {
    if (this.currentSession || getAllLocalIdentities().length > 0) return;
    void this.handleGoogleOneClickAuth().catch(() => {
      // Alguns navegadores bloqueiam popup fora de clique direto; CTA Google segue visível no ecrã de entrada
    });
  }

  public async handleRequestEmailPasswordlessLink(email: string): Promise<{ email: string }> {
    return await handleRequestEmailPasswordlessLinkFlow(email);
  }

  public async handleCompleteEmailPasswordlessLink(
    href: string,
    explicitEmail?: string
  ): Promise<void> {
    await handleCompleteEmailPasswordlessLinkFlow(
      this.createAuthOnboardingContext(),
      href,
      explicitEmail
    );
  }

  public async handleGoogleOneClickAuth(): Promise<void> {
    await handleGoogleOneClickAuthFlow(this.createAuthOnboardingContext());
  }

  public async handleLoginWithIdentifier(params: {
    identifier: string;
    pin: string;
    rememberOnDevice: boolean;
  }): Promise<void> {
    await handleLoginWithIdentifierFlow(this.createAuthOnboardingContext(), params);
  }

  /**
   * Encerra completamente a sessão anterior (timers, listeners, sessão efémera e Firebase Auth)
   * antes de abrir o ecrã de troca ou adição de conta.
   */
  private async closeCurrentSessionBeforeAccountChange(): Promise<void> {
    const wasEphemeral = this.isEphemeralSession;
    const prevUid = this.currentSession?.userId || getCurrentAuthUser()?.uid;
    const prevConvIds = Array.from(
      new Set([
        ...this.hubConversations.map((c) => c.conversationId),
        ...(this.currentSession?.conversationId ? [this.currentSession.conversationId] : []),
      ])
    );

    this.resetSessionStateForSwitch();
    this.clearAccountRuntimeAndCaches(prevUid);

    const auth = getFirebaseAuth();
    // Terminate the Firestore Listen channel before awaiting signOut or IDB cleanup.
    await clearFirestorePersistenceAndReset({ reinit: true }).catch(() => {});
    if (auth) {
      await signOut(auth).catch(() => {});
    }
    syncAuthState(null);

    if (wasEphemeral) {
      if (prevUid) {
        await forgetAccountFromDevice(prevUid, prevConvIds).catch(() => {});
      } else {
        await clearAccountScopedIndexedDBData(prevConvIds).catch(() => {});
      }
    }
  }

  public async handleSwitchDeviceAccount(uid: string): Promise<void> {
    const target = getAllLocalIdentities().find((acc) => acc.uid === uid);
    if (!target) {
      throw new Error(t('err.localAccountNotFound'));
    }
    const knownPin = this.activeUnlockPin;
    if (knownPin) {
      const matched = await findLocalIdentitiesByPin(knownPin);
      if (matched.some((m) => m.uid === uid)) {
        await this.unlockWithLocalIdentity(target, knownPin);
        return;
      }
    }
    await this.closeCurrentSessionBeforeAccountChange();
    this.ui.showLockView();
    this.ui.setLockSelectedUid(target.uid);
  }

  /**
   * Remove uma conta apenas deste dispositivo, mantendo intacta a conta na nuvem e os dados de outros perfis.
   */
  public async handleForgetDeviceAccount(uid: string): Promise<void> {
    const isRemovingCurrent =
      Boolean(this.currentSession && this.currentSession.userId === uid) &&
      !this.isEphemeralSession;

    const currentConvIds = isRemovingCurrent
      ? [
          ...this.hubConversations.map((c) => c.conversationId),
          ...(this.currentSession?.conversationId ? [this.currentSession.conversationId] : []),
        ]
      : [];

    if (isRemovingCurrent) {
      this.resetSessionStateForSwitch();
      this.clearAccountRuntimeAndCaches(uid);
      const auth = getFirebaseAuth();
      await clearFirestorePersistenceAndReset({ reinit: true }).catch(() => {});
      if (auth) {
        await signOut(auth).catch(() => {});
      }
      syncAuthState(null);
      const cachedConvs = await getLocalConversationsForUser(uid).catch(() => []);
      const convIds = Array.from(
        new Set([...cachedConvs.map((c) => c.conversationId), ...currentConvIds])
      );
      await forgetAccountFromDevice(uid, convIds);
      this.ui.showLockView();
      this.ui.showTemporaryNotice(t('devices.removedNotice'));
      return;
    }

    const cachedConvs = await getLocalConversationsForUser(uid).catch(() => []);
    const convIds = Array.from(new Set(cachedConvs.map((c) => c.conversationId)));

    await forgetAccountFromDevice(uid, convIds);
    this.ui.renderDeviceAccountsCard();
    this.ui.showTemporaryNotice(t('devices.removedNotice'));
  }

  public handleRequestAddAccount(): void {
    void this.closeCurrentSessionBeforeAccountChange().then(() => {
      this.ui.showLoginView();
    });
  }

  public async handleCreateIdentity(params: {
    username: string;
    phone: string;
    email: string;
    pin: string;
  }): Promise<{ talk2tmId: string; e164Phone: string; email: string; emailVerified: boolean }> {
    return await handleCreateIdentityFlow(this.createAuthOnboardingContext(), params);
  }

  public async handleCheckEmailActivation(options?: { silent?: boolean }): Promise<{ verified: boolean }> {
    return await handleCheckEmailActivationFlow(this.createAuthOnboardingContext(), options);
  }

  public async handleResendActivationEmail(): Promise<{ alreadyVerified: boolean; email: string }> {
    return await handleResendActivationEmailFlow(this.createAuthOnboardingContext());
  }

  public async handleCancelPendingActivation(): Promise<void> {
    await handleCancelPendingActivationFlow(this.createAuthOnboardingContext());
  }

  public async handleCompleteInAppPasswordReset(params: {
    oobCode: string;
    newPin: string;
  }): Promise<void> {
    await handleCompleteInAppPasswordResetFlow(this.createAuthOnboardingContext(), params);
  }

  public async handleChangeLocalPin(currentPin: string, newPin: string): Promise<void> {
    await handleChangeLocalPinFlow(this.createAuthOnboardingContext(), currentPin, newPin);
  }

  private stopActiveChatMatchSubscription(): void {
    if (this.unsubscribeActiveChatMatch) {
      this.unsubscribeActiveChatMatch();
      this.unsubscribeActiveChatMatch = null;
    }
  }

  private attachActiveChatMatchGuard(
    participantA: string,
    participantB: string,
    conversationId: string
  ): void {
    attachActiveChatMatchGuardFlow(
      this.createDatingSafetyContext(),
      participantA,
      participantB,
      conversationId
    );
  }

  private stopConnectHubListeners(): void {
    stopConnectHubListenersFlow(this.createConnectHubContext());
  }

  private renderConnectHubData(): void {
    renderConnectHubDataFlow(this.createConnectHubContext());
  }

  private syncUnifiedAppBadge(): void {
    syncUnifiedAppBadgeFlow(this.createMediaNotificationsContext());
  }

  private isInviteVisibleInCurrentView(): boolean {
    return isInviteVisibleInCurrentViewFlow(this.createMediaNotificationsContext());
  }

  private maybePresentIncomingInvitePill(invite: ConversationInvite): void {
    maybePresentIncomingInvitePillFlow(this.createMediaNotificationsContext(), invite);
  }

  private maybePresentMessageLivePill(msg: Message): void {
    maybePresentMessageLivePillFlow(this.createMediaNotificationsContext(), msg);
  }

  private surfacePendingAlertsAfterGate(): void {
    surfacePendingAlertsAfterGateFlow(this.createMediaNotificationsContext());
  }

  private maybePromptJitNotifications(): void {
    maybePromptJitNotificationsFlow(this.createMediaNotificationsContext());
  }

  public async openBilateralHub(session: UserSession): Promise<void> {
    await openBilateralHubFlow(this.createConnectHubContext(), session);
  }

  private attachConnectHubListeners(session: UserSession): void {
    attachConnectHubListenersFlow(this.createConnectHubContext(), session);
  }

  private async handleSendInvite(
    target: string | { mode: 'phone' | 'username'; value: string }
  ): Promise<void> {
    await handleSendInviteFlow(this.createConnectHubContext(), target);
  }

  private async handleInviteDirectoryPerson(person: PublicDirectoryEntry): Promise<void> {
    await handleInviteDirectoryPersonFlow(this.createConnectHubContext(), person);
  }

  private async handleFetchExplorableProfile(
    uid: string
  ): Promise<Partial<ExplorableProfileTarget> | null> {
    return await handleFetchExplorableProfileFlow(this.createConnectHubContext(), uid);
  }

  private async handleInviteExplorableProfile(target: ExplorableProfileTarget): Promise<void> {
    await handleInviteExplorableProfileFlow(this.createConnectHubContext(), target);
  }

  private async handlePrefillChatConversation(
    conversationId: string,
    draftText: string
  ): Promise<void> {
    await handlePrefillChatConversationFlow(
      this.createConnectHubContext(),
      conversationId,
      draftText
    );
  }

  private stopMediaExchangeCoordinator(): void {
    this.mediaCoordinator?.stop();
  }

  private startMediaCoordinatorIfEligible(session: UserSession | null): void {
    startMediaCoordinatorIfEligibleFlow(this.createMediaNotificationsContext(), session);
  }

  private async maybeOpenPendingDirectInviteSheet(session: UserSession): Promise<void> {
    await maybeOpenPendingDirectInviteSheetFlow(this.createConnectHubContext(), session);
  }

  private async handleLoadPublicDirectory(cursorUpdatedAt?: string): Promise<{
    entries: PublicDirectoryEntry[];
    hasMore: boolean;
    nextCursorUpdatedAt?: string;
  }> {
    return await handleLoadPublicDirectoryFlow(this.createConnectHubContext(), cursorUpdatedAt);
  }

  private async handleLoadAccountPrivacy(): Promise<UserPrivacySettings> {
    return await handleLoadAccountPrivacyFlow(this.createConnectHubContext());
  }

  private async handleSaveAccountPrivacy(
    privacy: Partial<UserPrivacySettings>
  ): Promise<UserPrivacySettings> {
    return await handleSaveAccountPrivacyFlow(this.createConnectHubContext(), privacy);
  }

  private async handleAcceptInvite(invite: ConversationInvite): Promise<void> {
    await handleAcceptInviteFlow(this.createConnectHubContext(), invite);
  }

  private async handleDeclineInvite(inviteId: string): Promise<void> {
    await handleDeclineInviteFlow(this.createConnectHubContext(), inviteId);
  }

  private async handleCancelInvite(inviteId: string): Promise<void> {
    await handleCancelInviteFlow(this.createConnectHubContext(), inviteId);
  }

  private async ensureActiveNonAnonUid(): Promise<string> {
    if (!this.currentSession || !this.currentSession.talk2tmId) {
      throw new Error(t('err.identityNeededInvite'));
    }
    const sessionUid = this.currentSession.userId;
    if (!isAuthValidAndNonAnonymous() || getCurrentAuthUser()?.uid !== sessionUid) {
      await waitForAuthCompletion(4500);
    }
    const authUser = getCurrentAuthUser();
    if (authUser && !authUser.isAnonymous && authUser.uid !== sessionUid) {
      throw new Error(t('app.activeSessionRequired'));
    }
    return sessionUid;
  }

  private async handleLoadDatingWorkspace(): Promise<{
    profile: DatingProfile | null;
    filters: DatingDiscoveryFilters;
    discovery: DatingDiscoveryResult | null;
    matches: DatingMatch[];
    pendingPhotoUpload: PendingPhotoUploadRecord | null;
    storageHealth: StorageAvailabilityResult | null;
  }> {
    return await handleLoadDatingWorkspaceFlow(this.createDatingSafetyContext());
  }

  private async handleSaveDatingProfile(
    input: DatingProfileInput,
    existingProfile?: DatingProfile | null
  ): Promise<{
    profile: DatingProfile;
    discovery: DatingDiscoveryResult | null;
    pendingOfflineSync: boolean;
  }> {
    return await handleSaveDatingProfileFlow(
      this.createDatingSafetyContext(),
      input,
      existingProfile
    );
  }

  private async handleSetDatingVisibility(opts: {
    discoverable?: boolean;
    paused?: boolean;
  }): Promise<DatingProfile> {
    return await handleSetDatingVisibilityFlow(this.createDatingSafetyContext(), opts);
  }

  private async handleUploadDatingPhoto(params: {
    blob: Blob;
    blurDataUrl?: string | null;
    existingProfile?: DatingProfile | null;
    expectedGeneration?: number;
    onProgress?: (percent: number) => void;
  }): Promise<DatingProfile> {
    return await handleUploadDatingPhotoFlow(this.createDatingSafetyContext(), params);
  }

  private async handleRemoveDatingPhoto(): Promise<DatingProfile> {
    return await handleRemoveDatingPhotoFlow(this.createDatingSafetyContext());
  }

  private async handleDiscoverDating(
    filters: DatingDiscoveryFilters,
    cursorUpdatedAt?: string
  ): Promise<DatingDiscoveryResult> {
    return await handleDiscoverDatingFlow(
      this.createDatingSafetyContext(),
      filters,
      cursorUpdatedAt
    );
  }

  private async handleEvaluateDatingProfile(
    targetUid: string,
    decision: DatingEvaluationDecision
  ): Promise<void> {
    await handleEvaluateDatingProfileFlow(this.createDatingSafetyContext(), targetUid, decision);
  }

  private async handleLikeDatingCandidate(candidate: DatingProfile): Promise<DatingLikeResult> {
    return await handleLikeDatingCandidateFlow(this.createDatingSafetyContext(), candidate);
  }

  private async handleOpenDatingMatchChat(match: DatingMatch): Promise<void> {
    await handleOpenDatingMatchChatFlow(this.createDatingSafetyContext(), match);
  }

  private async handleUnmatchDating(matchId: string): Promise<void> {
    await handleUnmatchDatingFlow(this.createDatingSafetyContext(), matchId);
  }

  private async handleMarkDatingMatchSeen(match: DatingMatch): Promise<void> {
    await handleMarkDatingMatchSeenFlow(this.createDatingSafetyContext(), match);
  }

  private async handleReportTarget(params: {
    targetUid: string;
    targetTalk2tmId?: string;
    targetDisplayName?: string;
    sourceType: ReportSourceType;
    channelId?: string;
    itemRefId?: string;
    reason: ReportReason;
    details?: string;
    evidenceSnapshot: string;
  }): Promise<void> {
    await handleReportTargetFlow(this.createDatingSafetyContext(), params);
  }

  private async handleBlockUser(targetUid: string, targetName: string): Promise<void> {
    await handleBlockUserFlow(this.createDatingSafetyContext(), targetUid, targetName);
  }

  private async handleDeleteOwnAccount(currentPin: string): Promise<void> {
    await handleDeleteOwnAccountFlow(this.createAuthOnboardingContext(), currentPin);
  }

  /**
   * Conecta a sessão ativa a um canal de conversa bilateral (Fase 4).
   * Carrega metadados da conversa (participantA + participantB), histórico local com tombstones,
   * vincula listeners em tempo real e sincroniza outbox.
   */
  public async connectToConversation(conversationId: string): Promise<void> {
    if (!this.currentSession) return;
    this.stopConnectHubListeners();
    this.stopActiveChatMatchSubscription();

    const effectiveUid = this.currentSession.userId;
    this.currentSession.userId = effectiveUid;

    this.currentSession.conversationId = conversationId;
    this.currentSession.roomId = conversationId;
    if (!this.isEphemeralSession) {
      saveSession(this.currentSession);
      this.persistMonitorContext(this.currentSession);
      this.saveLastConversationId(effectiveUid, conversationId);
    }
    this.stopBackgroundMonitor();

    if (!isAuthValidAndNonAnonymous()) {
      await waitForAuthCompletion(3000);
    }

    if (this.currentSession?.talk2tmId && isAuthValidAndNonAnonymous()) {
      this.attachOwnProfileSuspensionGuard(this.currentSession.talk2tmId);
    }
    this.attachUserBlocksSubscription(effectiveUid);
    this.attachActivitiesSubscription(effectiveUid);
    this.startMediaCoordinatorIfEligible(this.currentSession);

    let resolvedConv: Conversation | null =
      this.hubConversations.find((c) => c.conversationId === conversationId) || null;
    let convRoom: Room | null = await getLocalRoom(conversationId).catch(() => null);
    if (!convRoom || !resolvedConv) {
      const localConv = resolvedConv || (await getLocalConversation(conversationId).catch(() => null));
      if (localConv) {
        resolvedConv = localConv;
        if (!convRoom) {
          convRoom = conversationToRoom(localConv);
        }
      }
    }
    if (!convRoom || !resolvedConv) {
      const remoteConv =
        resolvedConv || (await getConversationById(conversationId));
      if (remoteConv) {
        resolvedConv = remoteConv;
        await saveLocalConversation(remoteConv).catch(() => {});
        if (!convRoom) {
          convRoom = conversationToRoom(remoteConv);
          await saveLocalRoom(convRoom).catch(() => {});
        }
      }
    }

    if (convRoom) {
      this.currentRoom = convRoom;
      if (convRoom.participantA && convRoom.participantB) {
        this.attachActiveChatMatchGuard(convRoom.participantA, convRoom.participantB, conversationId);
      }
    }

    this.ui.showChatView(this.currentSession, convRoom || undefined);
    const partnerUid = this.getConversationPartnerUid(convRoom, effectiveUid);
    if (partnerUid && this.isPeerBlocked(effectiveUid, partnerUid)) {
      this.ui.setChatBlockedState(true);
      this.ui.showTemporaryNotice(t('safety.blockedChatNotice'));
    }
    this.setConnectionState(navigator.onLine ? 'conectando' : 'offline');
    this.startSessionTimeout();
    this.resetInactivityTimer();
    this.startActiveChatSyncLoop();

    let latestLocalIso: string | null = null;
    try {
      await loadHiddenMessagesFromDB(conversationId);
      const localHistory = await getLocalMessages(conversationId, CONFIG.HISTORY_LIMIT);
      const normalized = normalizeAndDeduplicateMessages(localHistory, effectiveUid, (id) =>
        isMessageHiddenLocally(conversationId, id)
      );
      this.ui.clearMessages();
      for (const msg of normalized) {
        const resolved = this.resolveConversationSenderName(msg, convRoom);
        this.ui.appendOrUpdateMessage(resolved, this.isOwnMessage(resolved, this.currentSession));
        if (!latestLocalIso || resolved.createdAt > latestLocalIso) {
          latestLocalIso = resolved.createdAt;
        }
      }
      if (normalized.length >= CONFIG.HISTORY_LIMIT) {
        this.ui.setHasOlderMessages(true);
      }
    } catch (err) {
      console.warn('Erro ao carregar mensagens locais da conversa:', err);
    }

    if (this.currentSession?.talk2tmId) {
      void this.mediaCoordinator
        .listChatMedia(effectiveUid, conversationId)
        .then((items) => {
          if (
            this.currentSession?.userId === effectiveUid &&
            this.currentSession?.conversationId === conversationId
          ) {
            this.ui.syncChatMediaFromVault(items);
          }
        })
        .catch(() => {});
    }

    if (!navigator.onLine && this.ui.isChatActive()) {
      await this.markChatAsRead(false, latestLocalIso || undefined);
    }

    this.setupRealtimeListeners(conversationId);
    await this.refreshLatestChannelFromServer(conversationId, true, effectiveUid);
    if (this.ui.isChatActive() && document.visibilityState === 'visible') {
      await this.markChatAsRead(true);
    }
    await this.syncPendingOutbox();
    this.setConnectionState(navigator.onLine ? 'online' : 'offline');
  }
}

/**
 * Inicializador da aplicação
 */
export async function startApp(container?: HTMLElement): Promise<Talk2TMApp> {
  const root = container || document.getElementById('root');
  if (!root) throw new Error('Elemento #root não encontrado no DOM');

  const savedSettings = loadSettings();
  applyThemeToDocument(savedSettings.theme);
  await initI18n(savedSettings.language);

  const app = new Talk2TMApp(root);
  await app.init();

  if (typeof window !== 'undefined') {
    (window as unknown as { testRealtimeSyncAtoB: typeof testRealtimeSyncAtoB }).testRealtimeSyncAtoB = testRealtimeSyncAtoB;
  }

  return app;
}
