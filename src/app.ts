/**
 * Talk2TM — Orquestrador da Aplicação (app.ts)
 * 
 * Lógica central de verificação de senha em campo único:
 * - '852456' -> Truman
 * - '135790' -> Mãezinha
 * 
 * Trata a entrada como um campo único de senha que desbloqueia a interface do chat.
 */

import {
  CONFIG,
  ACCESS_CONFIG,
  AppSettings,
  LEGACY_MIGRATION_CONFIG,
  applyThemeToDocument,
  getLegacyOriginForEmail,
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
  confirmActivityProposal,
  createActivityProposal,
  proposeActivityAlternative,
  submitActivityPrivateFeedback,
  subscribeToUserActivities,
  verifyActivityCheckIn,
} from './activities';
import {
  ensureInitialPublicDirectorySync,
  fetchExplorableProfileDetails,
  fetchPublicDirectoryPeople,
  getDefaultUserPrivacy,
  loadLocalCachedUserPrivacy,
  loadUserPrivacySettings,
  resolveUsernameToProfileTarget,
  saveAndSyncUserPrivacy,
  syncPublicDirectoryPhotoIfEnabled,
} from './privacy';
import {
  blockUserConnection,
  checkAndRecordMessageBurst,
  isLocallyBlockedPair,
  loadLocalBlockedUids,
  submitModerationReport,
  subscribeToUserBlocks,
} from './safety';
import {
  buildDatingMatchId,
  cacheCandidatePhotoUrl,
  clearDatingSessionMemory,
  discoverDatingProfiles,
  ensureConversationForDatingMatch,
  getDatingMatchPartner,
  getOwnApprovedPhotoUrl,
  getOwnCachedPhotoUrl,
  getOwnDatingProfile,
  invalidateCandidatePhotoUrl,
  getUnmatchedConversationIds,
  getUnseenDatingMatches,
  loadLocalDatingMatches,
  loadSavedDatingFilters,
  loadSavedDatingProfile,
  markDatingMatchChatStarted,
  markDatingMatchSeen,
  recordDatingEvaluation,
  removeOwnDatingPhoto,
  saveLocalDatingFilters,
  saveLocalDatingMatches,
  sendSecretDatingLike,
  setDatingProfileVisibility,
  subscribeToDatingMatchById,
  subscribeToDatingMatches,
  unmatchDatingConnection,
  updateOwnDatingPhoto,
  upsertOwnDatingProfileWithSyncMeta,
  validateDatingFilters,
} from './dating';
import { DatingPhotoError, probeFirebaseStorageAvailability, StorageAvailabilityResult } from './media/photo';
import { MediaExchangeCoordinator, type ProcessedMediaAsset } from './media/engine';
import {
  canUseWebNotifications,
  dispatchDiscreetNotification,
  getWebNotificationPermission,
  hasJitPermissionPrompted,
  markJitPermissionPrompted,
  requestWebNotificationPermission,
  shouldShowJitPermissionPrompt,
  syncAppBadge,
} from './notifications';
import { recordFunnelMilestoneIfNeeded, recordUserWeeklyActivityIfNeeded } from './growth';
import {
  attributeRegistrationReferral,
  buildCanonicalReferralUrl,
  buildDirectUsernameInviteUrl,
  buildWhatsAppReferralShareUrl,
  clearPendingInviteUsername,
  clearPendingReferralCode,
  deriveDeterministicReferralCode,
  extractInviteUsernameFromSearch,
  extractReferralCodeFromSearch,
  fetchOwnReferralMetrics,
  fetchPublicReferralInvite,
  getPendingInviteUsername,
  getPendingReferralCode,
  incrementOwnReferralShareCount,
  loadCachedReferralMetrics,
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
  getPendingPhotoUpload,
  clearPendingPhotoUpload,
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
  silentAuthenticateWithEmail,
  isAuthValidAndNonAnonymous,
  waitForAuthCompletion,
  getCurrentAuthUser,
  getFirebaseAuth,
  syncAuthState,
  updateFirestoreLastRead,
  updateConversationLastRead,
  markFirestoreMessagesDeletedForUser,
  fetchLatestMessagesFromServer,
  fetchChannelMetadataFromServer,
  getConversationById,
  getOrCreateConversation,
  sendConversationInviteByPhone,
  sendConversationInviteByUsername,
  sendConversationInviteToPublicUser,
  fetchUserProfileByTalk2tmId,
  acceptConversationInvite,
  declineConversationInvite,
  cancelConversationInvite,
  subscribeToIncomingInvites,
  subscribeToOutgoingInvites,
  subscribeToUserConversations,
  subscribeToOwnUserProfile,
  getOrCreateLegacyPairConversation,
} from './firebase/firestore';
import {
  attemptAdminCameraAccess,
  warmAdminIsolatedClient,
  type AdminUsersPageResult,
} from './firebase/admin';
import {
  hasUnreadIncomingMessage,
  getSelfLastReadFromChannel,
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
  completePasswordResetInApp,
  deleteOwnAccountCompletely,
  findLocalIdentitiesByPin,
  forgetAccountFromDevice,
  formatPinLockoutError,
  getActiveVaultPinLengths,
  getAllLocalIdentities,
  getLocalIdentity,
  getLocalOnboardingProgress,
  getPinAttemptStatus,
  isProtectedLegacyUid,
  loginWithIdentifierAndPin,
  recordFailedPinAttempt,
  registerAccountWithEmail,
  resendEmailActivationLink,
  resetPinAttemptGuard,
  restoreLocalIdentity,
  sendRecoveryEmailLink,
  signInWithGooglePopupAccount,
  syncPortableAuthInBackground,
  unsealAuthSecretWithPin,
  updateLocalPinForAccount,
  verifyInAppPasswordResetCode,
  ensureMigratedGeneralAccountDocs,
  linkCurrentUserWithGoogle,
  completeMigratedRegistration,
  isMigratedAccountIncomplete,
  LocalIdentity,
} from './identity';

/**
 * Mapeamento estrito de senhas únicas por usuário
 */
export const PASSWORDS = {
  TRUMAN: '852456',
  MAEZINHA: '135790',
} as const;

export type AuthenticatedUser = 'Truman' | 'Mãezinha';

export interface AuthVerificationResult {
  valid: boolean;
  user?: AuthenticatedUser;
  userId?: string;
  error?: string;
}

/**
 * Verifica a senha digitada no campo único e determina automaticamente o usuário correspondente:
 * - '852456' -> Truman (usr_truman)
 * - '135790' -> Mãezinha (usr_maezinha)
 */
export function verifyPassword(inputPassword: string): AuthVerificationResult {
  const cleanPassword = (inputPassword || '').trim();

  if (!cleanPassword) {
    return {
      valid: false,
      error: t('app.authEmpty'),
    };
  }

  if (cleanPassword === PASSWORDS.TRUMAN) {
    return {
      valid: true,
      user: 'Truman',
      userId: 'usr_truman',
    };
  }

  if (cleanPassword === PASSWORDS.MAEZINHA) {
    return {
      valid: true,
      user: 'Mãezinha',
      userId: 'usr_maezinha',
    };
  }

  return {
    valid: false,
    error: t('app.authInvalid'),
  };
}

/**
 * Filtra mensagens da fila offline (outbox) pertencentes estritamente ao utilizador autenticado atual,
 * impedindo que mensagens offline de outro perfil sejam enviadas durante uma troca de conta.
 */
export function filterOutboxMessagesForAuthUser(
  messages: Message[],
  authUid?: string | null,
  authEmail?: string | null
): Message[] {
  if (!authUid || !Array.isArray(messages)) return [];
  const cleanEmail = (authEmail || '').trim().toLowerCase();
  return messages.filter((msg) => {
    if (!msg) return false;
    if (msg.senderId === authUid) return true;
    if (!msg.conversationId && msg.room === ACCESS_CONFIG.DEFAULT_ROOM) {
      if (cleanEmail === 'truman@talk2tm.internal' && msg.senderId === 'usr_truman') {
        return true;
      }
      if (cleanEmail === 'maezinha@talk2tm.internal' && msg.senderId === 'usr_maezinha') {
        return true;
      }
    }
    return false;
  });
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
  private lastWakeUpFetchTime: number = 0;
  private isWakingUp: boolean = false;
  private outboxRetryTimerId: ReturnType<typeof setTimeout> | null = null;
  private outboxRetryAttempt: number = 0;
  private isSyncingOutbox: boolean = false;
  private activeChatHeartbeatId: ReturnType<typeof setInterval> | null = null;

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
  private currentPrivacySettings: UserPrivacySettings | null = null;
  private resolvedDirectLinkKey: string | null = null;
  private mediaCoordinator: MediaExchangeCoordinator = new MediaExchangeCoordinator();

  constructor(container: HTMLElement) {
    this.appSettings = loadSettings();
    applyThemeToDocument(this.appSettings.theme);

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

        // 1. Marca tombstone no armazenamento local/IndexedDB para o canal ativo
        hideMessagesLocally(channelId, messageIds);
        if (this.currentSession.legacyOrigin && channelId !== ACCESS_CONFIG.DEFAULT_ROOM) {
          hideMessagesLocally(ACCESS_CONFIG.DEFAULT_ROOM, messageIds);
        }
        // 2. Remove do IndexedDB local
        await deleteLocalMessages(messageIds);
        // 3. Se houver mensagens no outbox ainda pendentes, remove para não enviar após apagadas
        for (const id of messageIds) {
          await removeFromOutbox(id).catch(() => {});
        }
        // 4. Marca na nuvem como apagada para este usuário (Opção 2 - deletedFor: [uid])
        // Garante que, ao abrir a conta em qualquer outro aparelho, as mensagens não reapareçam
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
      onCompleteMigratedRegistration: async (params) => {
        const session = this.currentSession;
        if (!session || !session.legacyOrigin || !session.userId) {
          throw new Error(t('err.identityNeededInvite'));
        }
        const res = await completeMigratedRegistration({
          uid: session.userId,
          legacyOrigin: session.legacyOrigin,
          username: params.username,
          phone: params.phone,
          email: params.email,
          newPin: params.newPin,
          currentPin: this.activeUnlockPin || undefined,
        });
        session.username = res.identity.username;
        session.phoneMasked = res.identity.phoneMasked;
        session.email = res.identity.internalEmail;
        session.emailVerified = res.identity.emailVerified;
        session.registrationCompleted = true;
        session.googleLinked = res.identity.googleLinked;
        session.googleEmail = res.identity.googleEmail;
        saveSession(session);
        this.ui.applyConnectSessionMeta(session);
        this.ui.syncRegistrationStatus(session, false);
        void recordFunnelMilestoneIfNeeded(session.userId, 'onboarding');
        return { verificationEmailSent: res.verificationEmailSent };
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
        if (isProtectedLegacyUid(uid) || isProtectedLegacyUid(peerUid)) {
          throw new Error(t('err.contactUnavailable'));
        }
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
        if (isProtectedLegacyUid(uid)) {
          throw new Error(t('err.contactUnavailable'));
        }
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
      onSendChatMedia: async ({ conversationId, peerUid, asset, viewOnce, signal, onProgress }) => {
        const uid = await this.ensureActiveNonAnonUid();
        if (isProtectedLegacyUid(uid) || isProtectedLegacyUid(peerUid)) {
          throw new Error(t('err.contactUnavailable'));
        }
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
        if (!uid || !this.currentSession?.talk2tmId || isProtectedLegacyUid(uid)) {
          return [];
        }
        return await this.mediaCoordinator.listPreMatchMediaForPeer(uid, peerUid);
      },
      onLoadChatMedia: async (conversationId: string) => {
        const uid = this.currentSession?.userId;
        if (!uid || !this.currentSession?.talk2tmId || isProtectedLegacyUid(uid)) {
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
        if (!uid || !this.currentSession?.talk2tmId || isProtectedLegacyUid(uid)) {
          return null;
        }
        return await this.mediaCoordinator.getOwnProfileMicroMedia(uid);
      },
      onSaveOwnProfileIntro: async (asset: ProcessedMediaAsset) => {
        const uid = await this.ensureActiveNonAnonUid();
        if (isProtectedLegacyUid(uid)) {
          throw new Error(t('err.contactUnavailable'));
        }
        return await this.mediaCoordinator.saveOwnProfileMicroMedia(uid, asset);
      },
      onDeleteOwnProfileIntro: async () => {
        const uid = this.currentSession?.userId;
        if (!uid || isProtectedLegacyUid(uid)) return;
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
    prefetchLocaleChunks();
  }

  private async handleAdminCameraTrigger(): Promise<void> {
    if (this.adminOverlayController || this.isOpeningAdminOverlay) return;
    this.isOpeningAdminOverlay = true;
    try {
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
    if (this.adminOverlayController || this.currentSession || this.isCheckingCustomPin) return false;
    const guardStatus = getPinAttemptStatus();
    if (!guardStatus.allowed) return false;

    const selectedAcc = selectedUid
      ? getAllLocalIdentities().find((a) => a.uid === selectedUid) || null
      : null;
    const lengths =
      selectedAcc && typeof selectedAcc.pinLength === 'number' && selectedAcc.pinLength >= 6
        ? [selectedAcc.pinLength]
        : getActiveVaultPinLengths();
    if (lengths.length === 0) return false;

    this.isCheckingCustomPin = true;
    try {
      const candidates: string[] = [];
      const cleanDisplay = (displayValue || '').trim();
      const cleanSeq = (inputSequence || '').trim();

      if (/^\d{6,}$/.test(cleanDisplay) && lengths.includes(cleanDisplay.length)) {
        candidates.push(cleanDisplay);
      }
      for (const len of lengths) {
        if (cleanDisplay.length > len) {
          const suffix = cleanDisplay.slice(-len);
          if (/^\d+$/.test(suffix) && !candidates.includes(suffix)) {
            candidates.push(suffix);
          }
        }
        if (cleanSeq.length >= len) {
          const suffix = cleanSeq.slice(-len);
          if (/^\d+$/.test(suffix) && !candidates.includes(suffix)) {
            candidates.push(suffix);
          }
        }
      }

      for (const pin of candidates) {
        const matches = await findLocalIdentitiesByPin(pin);
        const scopedMatches = selectedUid
          ? matches.filter((m) => m.uid === selectedUid)
          : matches;
        if (scopedMatches.length === 1) {
          resetPinAttemptGuard();
          await this.unlockWithLocalIdentity(scopedMatches[0], pin);
          return true;
        }
        if (scopedMatches.length >= 2) {
          resetPinAttemptGuard();
          this.ui.clearLockAndCalculatorInputs();
          this.ui.openAccountPickerModal(
            scopedMatches,
            async (selected) => {
              await this.unlockWithLocalIdentity(selected, pin);
            },
            () => this.ui.clearLockAndCalculatorInputs()
          );
          return true;
        }
      }
      return false;
    } finally {
      this.isCheckingCustomPin = false;
    }
  }

  /**
   * Ponto central de desbloqueio:
   * Processa a entrada do campo único de PIN/senha e, se válida, desbloqueia IMEDIATAMENTE
   * a interface do chat de forma otimista, sem travar na rede.
   */
  public async unlockChatWithPassword(password: string): Promise<boolean> {
    if (this.adminOverlayController) return false;

    const guardStatus = getPinAttemptStatus();
    if (!guardStatus.allowed) {
      const lockedMsg = formatPinLockoutError(guardStatus.remainingMs);
      this.ui.showPassError(lockedMsg);
      this.ui.showTemporaryNotice(lockedMsg);
      return false;
    }

    const cleanInput = (password || '').trim();
    const verification = verifyPassword(cleanInput);

    if (!verification.valid || !verification.user || !verification.userId) {
      const vaultMatches = await findLocalIdentitiesByPin(cleanInput);
      if (vaultMatches.length === 1) {
        resetPinAttemptGuard();
        return await this.unlockWithLocalIdentity(vaultMatches[0], cleanInput);
      }
      if (vaultMatches.length >= 2) {
        resetPinAttemptGuard();
        this.ui.clearLockAndCalculatorInputs();
        this.ui.openAccountPickerModal(
          vaultMatches,
          async (selected) => {
            await this.unlockWithLocalIdentity(selected, cleanInput);
          },
          () => this.ui.clearLockAndCalculatorInputs()
        );
        return true;
      }

      const legacyIdentity = getLocalIdentity();
      if (
        legacyIdentity &&
        !legacyIdentity.pinFastHash &&
        cleanInput.toUpperCase() === legacyIdentity.talk2tmId.toUpperCase()
      ) {
        resetPinAttemptGuard();
        return await this.unlockWithLocalIdentity(legacyIdentity);
      }

      const failStatus = recordFailedPinAttempt();
      const isTmInput = /^TM-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(cleanInput);
      const hasSavedVault = getAllLocalIdentities().length > 0;
      let errMsg: string;
      if (!failStatus.allowed) {
        errMsg = formatPinLockoutError(failStatus.remainingMs);
      } else if (isTmInput) {
        errMsg = t('pass.errNeedNumericPin');
      } else if (!hasSavedVault) {
        errMsg = t('pass.errNoSavedVault');
      } else {
        errMsg = t('pass.errWrongPin');
      }
      this.ui.showPassError(errMsg);
      this.ui.showTemporaryNotice(errMsg);
      return false;
    }

    resetPinAttemptGuard();
    this.resetSessionStateForSwitch();
    const switchNonce = this.activeSwitchNonce;

    const { user, userId } = verification;
    const meta = LEGACY_MIGRATION_CONFIG[user];
    const existingLocal = getAllLocalIdentities().find(
      (a) => a.legacyOrigin === user || a.talk2tmId === meta.talk2tmId
    );
    const emailHints = [existingLocal?.internalEmail, existingLocal?.pendingEmail]
      .map((e) => (e || '').trim().toLowerCase())
      .filter(Boolean);
    const allowedAuthEmails = new Set([meta.legacyEmail.toLowerCase(), ...emailHints]);

    const currentAuth = getCurrentAuthUser();
    if (currentAuth && !allowedAuthEmails.has((currentAuth.email || '').toLowerCase())) {
      const auth = getFirebaseAuth();
      if (auth) {
        await signOut(auth).catch(() => {});
      }
      syncAuthState(null);
    }

    const authUser = await silentAuthenticateWithEmail(user, emailHints);
    if (this.activeSwitchNonce !== switchNonce) return false;
    const effectiveUid = authUser?.uid || existingLocal?.uid || userId;

    const migratedIdentity = await ensureMigratedGeneralAccountDocs({
      legacyOrigin: user,
      authUser:
        authUser ||
        ({
          uid: effectiveUid,
          email: existingLocal?.internalEmail || meta.legacyEmail,
          emailVerified: true,
        } as any),
      pin: cleanInput,
    });
    if (this.activeSwitchNonce !== switchNonce) return false;

    const session: UserSession = {
      userId: effectiveUid,
      displayName: migratedIdentity.displayName || user,
      roomId: '',
      talk2tmId: meta.talk2tmId,
      legacyOrigin: user,
      registrationCompleted: migratedIdentity.registrationCompleted,
      googleLinked: migratedIdentity.googleLinked,
      googleEmail: migratedIdentity.googleEmail,
      username: migratedIdentity.username,
      phoneMasked: migratedIdentity.phoneMasked,
      email: migratedIdentity.internalEmail,
      emailVerified: migratedIdentity.emailVerified,
    };

    this.activeUnlockPin = cleanInput;
    this.currentSession = session;
    if (!this.isEphemeralSession) {
      saveSession(session);
    }
    this.startSessionTimeout();
    this.resetInactivityTimer();

    await this.openBilateralHub(session);
    const isIncomplete = isMigratedAccountIncomplete(migratedIdentity);
    this.ui.syncRegistrationStatus(session, isIncomplete);
    if (isIncomplete) {
      this.maybePresentRegistrationPill(session);
    }

    // Bridge bilateral automático sem convite em background
    void this.ensureAndSurfaceLegacyPairConversation(session);

    return true;
  }

  /**
   * Conecta ao Firestore em segundo plano com timeout de resiliência e amarração estrita de ciclo de vida:
   * 1. Aguarda a consolidação do Firebase Auth (waitForAuthCompletion)
   * 2. Confirma a existência/gravação do participante na sala com o UID real
   * 3. Apenas depois inicia os listeners do Firestore em tempo real
   */
  private async connectFirestoreBackground(roomId: string, userId: string, user: string): Promise<void> {
    if (this.unsubscribeLegacyBgAuthWait) {
      this.unsubscribeLegacyBgAuthWait();
      this.unsubscribeLegacyBgAuthWait = null;
    }

    // 1. Aguarda rigorosamente a consolidação do Firebase Auth não-anônimo
    let effectiveUid = getCurrentAuthUser()?.uid;
    if (!isAuthValidAndNonAnonymous() || !effectiveUid) {
      const authUser = await waitForAuthCompletion(4000);
      effectiveUid = authUser?.uid || getCurrentAuthUser()?.uid;
    }

    if (!effectiveUid || !isAuthValidAndNonAnonymous()) {
      console.debug('Talk2TM [Guard]: Conexão Firestore em background retida — aguardando consolidação do Firebase Auth.');
      this.setConnectionState('offline');

      // Escuta reativa: quando a autenticação consolidar no Firebase Auth, re-dispara a amarração automaticamente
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
            console.info(`Talk2TM [Guard]: Auth consolidado (${resolvedUser.uid}). Conectando Firestore com UID real...`);
            this.connectFirestoreBackground(roomId, resolvedUser.uid, user);
          }
        });
      }
      return;
    }

    if (!this.currentSession || this.currentSession.talk2tmId) {
      return;
    }

    // Atualiza a sessão ativa com o UID real do Firebase Auth (apenas para contas legadas sem talk2tmId)
    if (this.currentSession.userId !== effectiveUid) {
      this.currentSession.userId = effectiveUid;
      saveSession(this.currentSession);
      this.persistMonitorContext(this.currentSession);
    }

    try {
      // 2. Garante PRIMEIRO que a sala exista no Firestore e que o participante com seu UID real esteja registrado
      const joinResult = await joinFirestoreRoom(roomId, effectiveUid, user);

      if (joinResult && joinResult.success && joinResult.room) {
        this.currentRoom = joinResult.room;
        await saveLocalRoom(this.currentRoom);
        if (this.currentSession) {
          this.ui.updateRoomInfo(this.currentRoom, this.currentSession);
          this.ui.updateReadReceipts(this.currentRoom, this.currentSession);
        }

        // 3. SOMENTE AGORA que a sala existe e o participante com seu UID real está autenticado e confirmado, ativa os listeners
        this.setupRealtimeListeners(roomId);

        // 4. Busca mensagens mais recentes do servidor e só então marca como consultadas/apaga o indicador
        await this.refreshLatestChannelFromServer(roomId, false, effectiveUid);

        if (this.ui.isChatActive() && document.visibilityState === 'visible' && this.currentSession) {
          await this.markChatAsRead(true);
        }

        // 5. Sincroniza mensagens que estavam pendentes no outbox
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
      // Tempo sem teclar atingido: bloqueia imediatamente na calculadora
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

  private handleAccountSuspended(talk2tmId: string): void {
    if (!this.currentSession || this.currentSession.talk2tmId !== talk2tmId) {
      return;
    }
    this.leaveSession();
    this.stopBackgroundMonitor();
    this.ui.showCalculatorView();
    this.ui.showTemporaryNotice(t('app.accountSuspended'));
  }

  private attachOwnProfileSuspensionGuard(talk2tmId?: string): void {
    this.stopOwnProfileSubscription();
    if (!talk2tmId || !isAuthValidAndNonAnonymous()) {
      return;
    }
    this.unsubscribeOwnProfile = subscribeToOwnUserProfile(talk2tmId, (profile) => {
      if (profile.active === false) {
        this.handleAccountSuspended(talk2tmId);
      }
    });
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
    if (!convOrRoom || !myUid) return null;
    if (convOrRoom.participantA === myUid) return convOrRoom.participantB || null;
    if (convOrRoom.participantB === myUid) return convOrRoom.participantA || null;
    return null;
  }

  private isPeerBlocked(myUid: string, peerUid?: string | null): boolean {
    if (!myUid || !peerUid || myUid === peerUid) return false;
    return this.blockedPeerUids.has(peerUid) || isLocallyBlockedPair(myUid, peerUid);
  }

  private filterUnblockedDatingMatches(matches: DatingMatch[], myUid: string): DatingMatch[] {
    if (!myUid) return matches;
    return matches.filter((m) => !this.isPeerBlocked(myUid, getDatingMatchPartner(m, myUid).uid));
  }

  private syncBlockedStateAcrossViews(myUid: string): void {
    const filteredMatches = this.filterUnblockedDatingMatches(this.hubDatingMatches, myUid);
    if (this.ui.isConnectViewActive()) {
      this.ui.updateDatingMatches(filteredMatches, myUid);
      this.ui.filterBlockedFromPublicDirectory(this.blockedPeerUids);
      this.renderConnectHubData();
    }
    if (this.currentSession?.conversationId && this.currentRoom) {
      const partnerUid = this.getConversationPartnerUid(this.currentRoom, myUid);
      const blocked = Boolean(partnerUid && this.isPeerBlocked(myUid, partnerUid));
      this.ui.setChatBlockedState(blocked);
      if (blocked && this.ui.isChatActive()) {
        this.ui.showTemporaryNotice(t('safety.blockedChatNotice'));
      }
    }
  }

  private attachUserBlocksSubscription(uid?: string): void {
    if (!uid) return;
    const localBlocked = loadLocalBlockedUids(uid);
    this.blockedPeerUids = new Set(localBlocked);

    this.stopUserBlocksSubscription();
    if (!isAuthValidAndNonAnonymous()) return;

    this.unsubscribeUserBlocks = subscribeToUserBlocks(uid, (peerUids) => {
      this.blockedPeerUids = peerUids;
      this.syncBlockedStateAcrossViews(uid);
    });
  }

  private upsertLocalHubActivity(activity: Activity, uid: string): void {
    const idx = this.hubActivities.findIndex((a) => a.activityId === activity.activityId);
    if (idx >= 0) {
      this.hubActivities = this.hubActivities.map((a, i) => (i === idx ? activity : a));
    } else {
      this.hubActivities = [activity, ...this.hubActivities];
    }
    this.ui.updateActivities(this.hubActivities, uid);
    if (activity.status === 'confirmed') {
      void recordFunnelMilestoneIfNeeded(uid, 'atividade_confirmada');
    }
    if (activity.checkIn.verifiedBy.includes(uid)) {
      void recordFunnelMilestoneIfNeeded(uid, 'checkin');
    }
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
    if (!uid || isProtectedLegacyUid(uid)) return;
    if (this.unsubscribeActivities && this.activitiesSubscribedUid === uid) {
      this.ui.updateActivities(this.hubActivities, uid);
      return;
    }
    this.stopActivitiesSubscription();

    if (!isAuthValidAndNonAnonymous()) {
      const auth = getFirebaseAuth();
      const switchNonce = this.activeSwitchNonce;
      if (auth) {
        this.unsubscribeActivitiesAuthWait = onAuthStateChanged(auth, (resolved) => {
          if (
            resolved &&
            !resolved.isAnonymous &&
            resolved.uid === uid &&
            this.activeSwitchNonce === switchNonce &&
            this.currentSession?.userId === uid
          ) {
            if (this.unsubscribeActivitiesAuthWait) {
              this.unsubscribeActivitiesAuthWait();
              this.unsubscribeActivitiesAuthWait = null;
            }
            this.attachActivitiesSubscription(uid);
          }
        });
      }
      return;
    }

    this.activitiesSubscribedUid = uid;
    this.unsubscribeActivities = subscribeToUserActivities(uid, (activities) => {
      if (this.activitiesSubscribedUid !== uid) return;
      this.hubActivities = activities;
      this.ui.updateActivities(activities, uid);
    });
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
    this.currentPrivacySettings = null;
    this.resolvedDirectLinkKey = null;
    this.currentSession = null;
    this.currentRoom = null;
    clearSession();
    clearInMemoryHiddenMessageCache();
    clearDatingSessionMemory();
    this.ui.resetSessionCaches();
    this.syncUnifiedAppBadge?.();
  }

  public leaveSession(): void {
    const wasEphemeral = this.isEphemeralSession;
    const ephemeralUid = this.currentSession?.userId;
    const ephemeralConvIds = Array.from(
      new Set([
        ...this.hubConversations.map((c) => c.conversationId),
        ...(this.currentSession?.conversationId ? [this.currentSession.conversationId] : []),
      ])
    );

    this.resetSessionStateForSwitch();

    if (wasEphemeral) {
      clearReloadDraft();
      const auth = getFirebaseAuth();
      if (auth) {
        void signOut(auth).catch(() => {});
      }
      syncAuthState(null);
      if (ephemeralUid) {
        void forgetAccountFromDevice(ephemeralUid, ephemeralConvIds).catch(() => {});
      } else {
        void clearAccountScopedIndexedDBData(ephemeralConvIds).catch(() => {});
      }
      return;
    }

    // Continua tentando drenar outbox pendente em segundo plano apenas para o UID autenticado atual
    void this.syncPendingOutbox();
    // Inicia monitor passivo na calculadora sem manter sessão PIN desbloqueada
    this.startBackgroundMonitor();
  }

  private lastMarkedReadTime: number = 0;

  /**
   * Identifica se uma mensagem pertence ao utilizador atual mesmo antes de o Firebase Auth
   * consolidar o UID real (ex.: cache local com usr_truman/usr_maezinha vs uid real).
   */
  private isOwnMessage(msg: Message, session: UserSession): boolean {
    const authUid = getCurrentAuthUser()?.uid;
    return (
      msg.senderId === session.userId ||
      (Boolean(authUid) && msg.senderId === authUid) ||
      (Boolean(session.displayName) && msg.sender === session.displayName) ||
      (Boolean(session.talk2tmId) && msg.senderTalk2tmId === session.talk2tmId)
    );
  }

  /**
   * Resolve o displayName legível de mensagens de conversa bilateral a partir dos metadados da conversa,
   * evitando exibir o código bruto TM-XXXX-XXXX quando o nome de exibição é conhecido.
   */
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

  /**
   * Salva e sincroniza a leitura do chat pelo participante atual.
   * Só apaga o indicador do DEG quando as mensagens pendentes tiverem sido efetivamente consultadas.
   */
  public async markChatAsRead(forceSync: boolean = false, customReadAtIso?: string): Promise<void> {
    if (!this.currentSession) return;
    const now = Date.now();
    const nowIso = customReadAtIso || new Date(now).toISOString();
    const channelId = this.currentSession.conversationId || this.currentSession.roomId;

    // Persiste carimbo local monotônico por utilizador para evitar mistura ou falsos não-lidos
    saveLocalLastReadTimestamp(channelId, nowIso, this.currentSession.userId);

    if (this.ui.isChatActive()) {
      this.ui.setCalculatorUnreadDot(false);
    }

    try {
      // 1. Salva localmente no IndexedDB imediatamente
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

    // 2. Throttle para chamadas de rede no Firestore (1.5s)
    if (!forceSync && now - this.lastMarkedReadTime < 1500) {
      return;
    }
    this.lastMarkedReadTime = now;

    // 3. Atualiza no Firestore se online e autenticado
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

    try {
      checkAndRecordMessageBurst(effectiveSenderId, sanitized.text);
    } catch (rateErr: any) {
      this.ui.showTemporaryNotice(rateErr?.message || t('safety.errRateLimitMessages'));
      return;
    }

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

    // Explicit guard check: procede APENAS se auth.currentUser != null, não-anônimo e pertencente ao UID da sessão.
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
      // Camada 2.5: Aguarda consolidação da autenticação necessária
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

    // Guarda estrita de ciclo de vida: nunca instancia listeners antes da autenticação consolidada
    if (!isAuthValidAndNonAnonymous()) {
      console.debug('Talk2TM [Guard]: setupRealtimeListeners aguardando consolidação do Firebase Auth...');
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
            console.debug('Talk2TM [Guard]: Auth resolvido, ativando listeners em tempo real...');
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
            // Se foi marcada como deletada para este usuário na nuvem, garante tombstone local e não exibe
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
            // Se foi marcada como deletada para este usuário na nuvem, garante tombstone local e não exibe
            if (msg.deletedFor && Array.isArray(msg.deletedFor) && msg.deletedFor.includes(myUid)) {
              hideMessagesLocally(channelId, [msg.messageId]);
              await deleteLocalMessages([msg.messageId]);
              continue;
            }
            // Filtro antes de renderizar e antes de re-salvar localmente:
            // Se apagada neste dispositivo, ignora permanentemente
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
    if (this.isEphemeralSession) return;
    const channelId = session.conversationId || session.roomId;
    if (!channelId) return;
    saveMonitorContext({
      channelId,
      isConversation: Boolean(session.conversationId),
      userId: session.userId,
      displayName: session.displayName,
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
    if (!this.hasInitializedMonitorMsgs) {
      for (const m of messages) {
        this.knownMonitorMsgIds.add(m.messageId);
      }
      this.hasInitializedMonitorMsgs = true;
      return;
    }

    const localStoredRead = getLocalLastReadTimestamp(channelId, myUid);
    const channelSelfRead = getSelfLastReadFromChannel(channelMeta, myUid, myDisplayName);
    const lastReadIso = maxIsoDate(localStoredRead, channelSelfRead);

    const newIncoming = messages.filter((m) => {
      if (this.knownMonitorMsgIds.has(m.messageId)) return false;
      const isOwn =
        m.senderId === myUid ||
        (Boolean(myDisplayName) && m.sender === myDisplayName);
      if (isOwn) return false;
      if (isMessageHiddenLocally(channelId, m.messageId)) return false;
      return !lastReadIso || m.createdAt > lastReadIso;
    });

    for (const m of messages) {
      this.knownMonitorMsgIds.add(m.messageId);
    }

    const latest = newIncoming[newIncoming.length - 1];
    if (latest) {
      const isForegroundSameChat =
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        this.ui.isChatActive() &&
        (this.currentSession?.conversationId || this.currentSession?.roomId) === channelId;
      void dispatchDiscreetNotification({
        kind: 'message',
        settings: this.appSettings,
        eventKey: latest.messageId,
        isAppForegroundContext: isForegroundSameChat,
      });
      if (
        this.currentSession &&
        !isForegroundSameChat &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        this.maybePresentMessageLivePill(latest);
      }
    }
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

  /**
   * Avalia com precisão se há mensagens novas não consultadas e atualiza apenas o ponto discreto do DEG.
   */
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
      ACCESS_CONFIG.DEFAULT_ROOM;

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

  /**
   * Busca mensagens e metadados recentes diretamente do servidor para o canal informado,
   * garantindo atualização imediata após acordar do repouso ou ao entrar no chat.
   */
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

        // Reanexa listeners se ficou tempo suficiente em repouso para o WebSocket cair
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

        const effectiveUid = getCurrentAuthUser()?.uid || ctx.userId;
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

      // Garante drenagem de mensagens pendentes no outbox e sincroniza PIN alterado offline quando houver ligação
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
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          // Se já houver uma nova versão aguardando ativação, ativa imediatamente
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }

          // Checa atualização no servidor imediatamente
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

          // Auto-atualização transparente quando o usuário reabre ou foca no app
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

          // Verificação periódica em segundo plano a cada 60 segundos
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
          this.ui.persistUnsentDraftBeforeReload();
          window.location.reload();
        }
      });
    }
  }

  public async init(): Promise<void> {
    await initFirebase();
    void warmAdminIsolatedClient();

    // Layer 4 — 1. Restore Firebase Auth Session (onAuthStateChanged)
    await restoreAuthSession();

    // Limpeza única de contas/caches antigos antes da época v2 (preserva Truman x Mãezinha)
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

    // Segurança padrão: o PWA SEMPRE inicia bloqueado na calculadora.
    // Mensagens nunca são exibidas automaticamente ao abrir o app sem digitar o PIN.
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

    // Migração silenciosa: se o aparelho já esteve autenticado anteriormente no Firebase Auth
    // mas ainda não tem MonitorContext salvo, reconstrói o contexto passivo sem desbloquear o chat.
    if (!getMonitorContext() && isAuthValidAndNonAnonymous()) {
      const authUser = getCurrentAuthUser();
      const email = authUser?.email || '';
      if (authUser && email === 'truman@talk2tm.internal') {
        saveMonitorContext({
          channelId: ACCESS_CONFIG.DEFAULT_ROOM,
          isConversation: false,
          userId: authUser.uid,
          displayName: 'Truman',
        });
      } else if (authUser && email === 'maezinha@talk2tm.internal') {
        saveMonitorContext({
          channelId: ACCESS_CONFIG.DEFAULT_ROOM,
          isConversation: false,
          userId: authUser.uid,
          displayName: 'Mãezinha',
        });
      }
    }

    // Limpa contexto legado de sala pessoal individual (modelo anterior substituído por conversa bilateral)
    const existingCtx = getMonitorContext();
    if (existingCtx && !existingCtx.isConversation && existingCtx.channelId.startsWith('room_tm_')) {
      clearMonitorContext();
    }

    // Se houver identidade local prévia, restaura metadados internos silenciosamente (sem abrir chat)
    const localIdentity = await restoreLocalIdentity().catch(() => null);
    if (localIdentity && isAuthValidAndNonAnonymous()) {
      console.info(`Talk2TM [Identity]: Conta local restaurada para ${localIdentity.displayName}`);
    }

    this.setConnectionState(navigator.onLine ? 'online' : 'offline');

    // Roteamento dedicado dos retornos por e-mail (ativação vs recuperação)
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
        } catch (err: any) {
          this.ui.showLockView();
          this.ui.showTemporaryNotice(
            err?.message || t('err.activationLinkExpired')
          );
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
        } catch (err: any) {
          this.ui.showRecoveryView();
          this.ui.showTemporaryNotice(
            err?.message || t('recovery.errOobInvalid')
          );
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

    this.ui.showCalculatorView();

    // Calculadora visível ao abrir PWA: ativa apenas o monitor passivo para o ponto no DEG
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
    options?: { ephemeral?: boolean; skipPinCheckIfAuthed?: boolean }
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

    if (!isEphemeral) {
      const prevMonitor = getMonitorContext();
      if (prevMonitor && prevMonitor.userId !== identity.uid) {
        clearMonitorContext();
      }
    }

    // Nunca reutiliza Firebase Auth de outro UID ao trocar de conta offline/otimisticamente
    const currentAuth = getCurrentAuthUser();
    if (currentAuth && currentAuth.uid !== identity.uid) {
      const auth = getFirebaseAuth();
      if (auth) {
        await signOut(auth).catch(() => {});
      }
      syncAuthState(null);
      if (this.activeSwitchNonce !== switchNonce) return false;
    }

    const legacyOrigin =
      identity.legacyOrigin || getLegacyOriginForEmail(identity.internalEmail) || undefined;
    const isInternalLegacyEmail = identity.internalEmail.toLowerCase().endsWith('@talk2tm.internal');
    const isSameAuthedUser = Boolean(
      options?.skipPinCheckIfAuthed && getCurrentAuthUser()?.uid === identity.uid
    );
    // Regra de resiliência: sem Internet (ou no desbloqueio local), valida sempre a integridade criptográfica do cofre antes de abrir
    if (!isInternalLegacyEmail && !isSameAuthedUser) {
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
      email: isInternalLegacyEmail ? undefined : identity.internalEmail,
      emailVerified: isInternalLegacyEmail ? true : Boolean(identity.emailVerified),
      ...(legacyOrigin ? { legacyOrigin } : {}),
      ...(legacyOrigin
        ? {
            registrationCompleted: Boolean(identity.registrationCompleted),
            googleLinked: Boolean(identity.googleLinked),
            googleEmail: identity.googleEmail,
          }
        : {}),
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
      // Renderiza o chat imediatamente a partir do IndexedDB antes mesmo de aguardar Auth remoto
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

      // Aguarda eventual troca de conta no Firebase Auth para o UID selecionado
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
        if (!isEphemeral && pin && (!authRes.identity.portableAuthSynced || authRes.identity.pendingAuthSync)) {
          void syncPortableAuthInBackground(authRes.identity, pin);
        }
      }
      if (this.currentSession && this.currentSession.userId === identity.uid) {
        this.attachOwnProfileSuspensionGuard(identity.talk2tmId);
        this.attachUserBlocksSubscription(identity.uid);
        this.syncWeeklyActivityTelemetry(identity.uid);
        await this.connectToConversation(lastConvId);
      }
    } else {
      // Abre diretamente no objetivo principal (Descobrir -> Encontros), preservando links diretos pendentes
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

      if (legacyOrigin) {
        const localIncomplete = isMigratedAccountIncomplete(identity);
        this.ui.syncRegistrationStatus(session, localIncomplete);
        if (localIncomplete) {
          this.maybePresentRegistrationPill(session);
        }
      }

      if (!legacyOrigin && !session.emailVerified) {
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
        void this.preloadLocalHubConversations(session.userId);
      }
      const authRes = await authPromise;
      if (this.activeSwitchNonce !== switchNonce || this.currentSession?.userId !== identity.uid) {
        return false;
      }
      if (authRes) {
        let resolvedIdentity = authRes.identity;
        if (legacyOrigin) {
          resolvedIdentity = await ensureMigratedGeneralAccountDocs({
            legacyOrigin,
            authUser:
              authRes.user ||
              ({
                uid: identity.uid,
                email: authRes.identity.internalEmail,
                emailVerified: true,
              } as any),
            pin,
          });
          if (this.activeSwitchNonce !== switchNonce || this.currentSession?.userId !== identity.uid) {
            return false;
          }
        }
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
        if (legacyOrigin) {
          session.registrationCompleted = resolvedIdentity.registrationCompleted;
          session.googleLinked = resolvedIdentity.googleLinked;
          session.googleEmail = resolvedIdentity.googleEmail;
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
        if (!isEphemeral && pin && !legacyOrigin && (!resolvedIdentity.portableAuthSynced || resolvedIdentity.pendingAuthSync)) {
          void syncPortableAuthInBackground(resolvedIdentity, pin);
        }
      }
      if (this.currentSession && this.currentSession.userId === identity.uid) {
        this.attachOwnProfileSuspensionGuard(identity.talk2tmId);
        this.attachUserBlocksSubscription(identity.uid);
        this.syncWeeklyActivityTelemetry(identity.uid);
        await this.openBilateralHub(session);
        if (legacyOrigin) {
          const incomplete = isMigratedAccountIncomplete({
            ...identity,
            legacyOrigin,
            username: session.username,
            phoneHash: identity.phoneHash || (session.phoneMasked ? 'present' : undefined),
            googleLinked: session.googleLinked,
            internalEmail: session.email || identity.internalEmail,
            registrationCompleted: session.registrationCompleted,
          });
          this.ui.syncRegistrationStatus(session, incomplete);
          if (incomplete) {
            this.maybePresentRegistrationPill(session);
          }
          void this.ensureAndSurfaceLegacyPairConversation(session);
        } else if (identity.googleLinked) {
          const wizardProg = getLocalOnboardingProgress(identity.uid);
          if (wizardProg && !wizardProg.completed) {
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
    }

    return true;
  }

  public handlePwaInstalledTrigger(): void {
    if (this.currentSession || getAllLocalIdentities().length > 0) return;
    void this.handleGoogleOneClickAuth().catch(() => {
      // Alguns navegadores bloqueiam popup fora de clique direto; CTA Google segue visível no ecrã de entrada
    });
  }

  public async handleGoogleOneClickAuth(): Promise<void> {
    const authRes = await signInWithGooglePopupAccount();
    const prog = getLocalOnboardingProgress(authRes.uid);
    if (!authRes.needsPinSetup && authRes.existingLocalIdentity && prog?.completed) {
      await this.unlockWithLocalIdentity(authRes.existingLocalIdentity, undefined, {
        skipPinCheckIfAuthed: true,
      });
      return;
    }

    this.ui.openGoogleOnboardingAfterAuth(authRes, {
      onCompleted: async (identity, pin) => {
        await this.unlockWithLocalIdentity(identity, pin, {
          skipPinCheckIfAuthed: true,
        });
      },
    });
  }

  /**
   * Autentica conta existente via Telefone / @utilizador / E-mail + PIN (aparelho novo ou conta adicional).
   */
  public async handleLoginWithIdentifier(params: {
    identifier: string;
    pin: string;
    rememberOnDevice: boolean;
  }): Promise<void> {
    const res = await loginWithIdentifierAndPin(params);
    await this.unlockWithLocalIdentity(res.identity, params.pin.trim(), {
      ephemeral: !res.rememberOnDevice,
    });
    if (!res.rememberOnDevice && res.identity.emailVerified) {
      this.ui.showTemporaryNotice(t('login.ephemeralNotice'));
    }
  }

  /**
   * Encerra completamente a sessão anterior (timers, listeners, sessão efémera e Firebase Auth)
   * antes de abrir o ecrã de troca ou adição de conta.
   */
  private async closeCurrentSessionBeforeAccountChange(): Promise<void> {
    const wasEphemeral = this.isEphemeralSession;
    const prevUid = this.currentSession?.userId;
    const prevConvIds = Array.from(
      new Set([
        ...this.hubConversations.map((c) => c.conversationId),
        ...(this.currentSession?.conversationId ? [this.currentSession.conversationId] : []),
      ])
    );

    this.resetSessionStateForSwitch();

    const auth = getFirebaseAuth();
    if (auth?.currentUser) {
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

  /**
   * Troca rápida entre contas guardadas neste aparelho na secção "Contas neste aparelho".
   */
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
    if (isProtectedLegacyUid(uid)) {
      throw new Error(t('safety.errCannotDeleteLegacy'));
    }
    const isRemovingCurrent =
      Boolean(this.currentSession && this.currentSession.userId === uid) &&
      !this.isEphemeralSession;

    const cachedConvs = await getLocalConversationsForUser(uid).catch(() => []);
    const convIds = Array.from(
      new Set([
        ...cachedConvs.map((c) => c.conversationId),
        ...(isRemovingCurrent ? this.hubConversations.map((c) => c.conversationId) : []),
        ...(isRemovingCurrent && this.currentSession?.conversationId
          ? [this.currentSession.conversationId]
          : []),
      ])
    );

    if (isRemovingCurrent) {
      this.resetSessionStateForSwitch();
      const auth = getFirebaseAuth();
      if (auth?.currentUser?.uid === uid) {
        await signOut(auth).catch(() => {});
        syncAuthState(null);
      }
      await forgetAccountFromDevice(uid, convIds);
      this.ui.showLockView();
      this.ui.showTemporaryNotice(t('devices.removedNotice'));
      return;
    }

    await forgetAccountFromDevice(uid, convIds);
    this.ui.renderDeviceAccountsCard();
    this.ui.showTemporaryNotice(t('devices.removedNotice'));
  }

  public handleRequestAddAccount(): void {
    void this.closeCurrentSessionBeforeAccountChange().then(() => {
      this.ui.showLoginView();
    });
  }

  /**
   * Cadastro único (User + Tel + E-mail + PIN numérico local):
   * Cria identidade em ~1s, abre o Hub imediatamente e exige confirmação discreta do link de ativação.
   */
  public async handleCreateIdentity(params: {
    username: string;
    phone: string;
    email: string;
    pin: string;
  }): Promise<{ talk2tmId: string; e164Phone: string; email: string; emailVerified: boolean }> {
    const result = await registerAccountWithEmail(params);

    const pendingRef = getPendingReferralCode();
    if (pendingRef) {
      clearPendingReferralCode();
      void attributeRegistrationReferral({
        newUid: result.identity.uid,
        newTalk2tmId: result.identity.talk2tmId,
        referralCode: pendingRef,
      }).catch(() => {});
    }

    await this.unlockWithLocalIdentity(result.identity, params.pin.trim());

    return {
      talk2tmId: result.identity.talk2tmId,
      e164Phone: result.e164Phone,
      email: result.email,
      emailVerified: result.emailVerified,
    };
  }

  public async handleCheckEmailActivation(_options?: { silent?: boolean }): Promise<{ verified: boolean }> {
    const baseIdentity = this.pendingActivationIdentity || getLocalIdentity();
    const pin = this.pendingActivationPin || undefined;
    if (!getFirebaseAuth()?.currentUser && baseIdentity && pin) {
      await authenticateVaultIdentity(baseIdentity, pin, {
        persistLocally: !this.isEphemeralSession,
      }).catch(() => null);
    }

    const status = await checkCurrentEmailActivation();
    if (!status.verified) {
      return { verified: false };
    }

    this.pendingActivationIdentity = null;
    this.pendingActivationPin = null;

    if (this.currentSession) {
      this.currentSession.emailVerified = true;
      if (!this.isEphemeralSession) {
        saveSession(this.currentSession);
      }
    }

    if (this.ui.isConnectViewActive()) {
      this.ui.hideEmailActivationGate();
      this.ui.showTemporaryNotice(t('activation.confirmedInAppNotice'));
      this.startMediaCoordinatorIfEligible(this.currentSession);
      this.surfacePendingAlertsAfterGate();
      this.syncUnifiedAppBadge();
      return { verified: true };
    }

    if (baseIdentity) {
      await this.unlockWithLocalIdentity({ ...baseIdentity, emailVerified: true }, pin);
    } else {
      this.ui.showLockView();
      this.ui.showTemporaryNotice(t('activation.confirmedNotice'));
    }
    return { verified: true };
  }

  public async handleResendActivationEmail(): Promise<{ alreadyVerified: boolean; email: string }> {
    const res = await resendEmailActivationLink();
    if (res.alreadyVerified) {
      await this.handleCheckEmailActivation({ silent: false });
    }
    return res;
  }

  public async handleCancelPendingActivation(): Promise<void> {
    this.pendingActivationIdentity = null;
    this.pendingActivationPin = null;
    this.ui.hideEmailActivationGate();
    if (this.ui.isConnectViewActive()) {
      await this.closeCurrentSessionBeforeAccountChange();
    }
    this.ui.showLockView();
  }

  public async handleCompleteInAppPasswordReset(params: {
    oobCode: string;
    newPin: string;
  }): Promise<void> {
    await this.closeCurrentSessionBeforeAccountChange();
    const identity = await completePasswordResetInApp(params);
    await this.unlockWithLocalIdentity(identity, params.newPin.trim());
  }

  public async handleChangeLocalPin(currentPin: string, newPin: string): Promise<void> {
    if (!this.currentSession) {
      throw new Error(t('app.activeSessionRequired'));
    }
    const uid = this.currentSession.userId;
    const cleanNewPin = newPin.trim();
    const updated = await updateLocalPinForAccount(uid, currentPin, cleanNewPin);
    this.activeUnlockPin = cleanNewPin;
    if (!this.isEphemeralSession) {
      void syncPortableAuthInBackground(updated, cleanNewPin);
    }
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
    this.stopActiveChatMatchSubscription();
    if (!participantA || !participantB || !isAuthValidAndNonAnonymous()) return;
    const matchId = buildDatingMatchId(participantA, participantB);
    this.unsubscribeActiveChatMatch = subscribeToDatingMatchById(matchId, (match) => {
      if (match?.status === 'unmatched' && this.currentSession?.conversationId === conversationId) {
        const sessionSnapshot = this.currentSession;
        const uid = getCurrentAuthUser()?.uid || sessionSnapshot.userId;
        const nextMatches = this.hubDatingMatches.some((m) => m.matchId === match.matchId)
          ? this.hubDatingMatches.map((m) => (m.matchId === match.matchId ? match : m))
          : [match, ...this.hubDatingMatches];
        this.hubDatingMatches = nextMatches;
        saveLocalDatingMatches(uid, nextMatches);
        void this.openBilateralHub(sessionSnapshot).then(() => {
          this.ui.showTemporaryNotice(t('dating.unmatchedChatClosed'));
        });
      }
    });
  }

  private stopConnectHubListeners(): void {
    if (this.unsubscribeIncomingInvites) {
      this.unsubscribeIncomingInvites();
      this.unsubscribeIncomingInvites = null;
    }
    if (this.unsubscribeOutgoingInvites) {
      this.unsubscribeOutgoingInvites();
      this.unsubscribeOutgoingInvites = null;
    }
    if (this.unsubscribeUserConversations) {
      this.unsubscribeUserConversations();
      this.unsubscribeUserConversations = null;
    }
    if (this.unsubscribeDatingMatches) {
      this.unsubscribeDatingMatches();
      this.unsubscribeDatingMatches = null;
    }
    if (this.unsubscribeHubAuthWait) {
      this.unsubscribeHubAuthWait();
      this.unsubscribeHubAuthWait = null;
    }
  }

  private getLegacyPartnerMeta(
    session?: UserSession | null
  ): { partnerTalk2tmId: string; partnerName: string } | null {
    const s = session ?? this.currentSession;
    if (!s) return null;
    if (s.legacyOrigin === 'Truman' || s.talk2tmId === 'TM-TRMN-8524') {
      return { partnerTalk2tmId: 'TM-MAEZ-1357', partnerName: 'Mãezinha' };
    }
    if (s.legacyOrigin === 'Mãezinha' || s.talk2tmId === 'TM-MAEZ-1357') {
      return { partnerTalk2tmId: 'TM-TRMN-8524', partnerName: 'Truman' };
    }
    return null;
  }

  private isLegacyPairConversation(
    convOrRoom: { talk2tmIdA?: string; talk2tmIdB?: string | null } | null | undefined,
    session?: UserSession | null
  ): boolean {
    const partnerMeta = this.getLegacyPartnerMeta(session);
    if (!partnerMeta || !convOrRoom) return false;
    return (
      convOrRoom.talk2tmIdA === partnerMeta.partnerTalk2tmId ||
      convOrRoom.talk2tmIdB === partnerMeta.partnerTalk2tmId
    );
  }

  private async ensureAndSurfaceLegacyPairConversation(session: UserSession): Promise<void> {
    const partnerMeta = this.getLegacyPartnerMeta(session);
    if (!partnerMeta || !session.talk2tmId) return;
    const conv = await getOrCreateLegacyPairConversation(
      {
        uid: session.userId,
        talk2tmId: session.talk2tmId,
        displayName: session.displayName,
      },
      partnerMeta.partnerTalk2tmId
    );
    if (!conv || this.currentSession?.userId !== session.userId) return;
    await saveLocalConversation(conv).catch(() => {});
    if (!this.hubConversations.some((c) => c.conversationId === conv.conversationId)) {
      this.hubConversations = [conv, ...this.hubConversations];
      if (this.ui.isConnectViewActive()) {
        this.renderConnectHubData();
      }
    }
  }

  private renderConnectHubData(): void {
    const myUid = getCurrentAuthUser()?.uid || this.currentSession?.userId || '';
    const unmatchedIds = getUnmatchedConversationIds(this.hubDatingMatches);
    const filteredConvs = this.hubConversations.filter((c) => {
      if (unmatchedIds.has(c.conversationId)) return false;
      const partnerUid = this.getConversationPartnerUid(c, myUid);
      return !this.isPeerBlocked(myUid, partnerUid);
    });

    const partnerMeta = this.getLegacyPartnerMeta(this.currentSession);
    if (partnerMeta && this.currentSession?.talk2tmId) {
      const hasCanonicalPair = filteredConvs.some(
        (c) =>
          c.conversationId !== ACCESS_CONFIG.DEFAULT_ROOM &&
          (c.talk2tmIdA === partnerMeta.partnerTalk2tmId ||
            c.talk2tmIdB === partnerMeta.partnerTalk2tmId)
      );
      if (!hasCanonicalPair && !filteredConvs.some((c) => c.conversationId === ACCESS_CONFIG.DEFAULT_ROOM)) {
        filteredConvs.push({
          conversationId: ACCESS_CONFIG.DEFAULT_ROOM,
          participantA: myUid,
          participantB: '',
          talk2tmIdA: this.currentSession.talk2tmId,
          talk2tmIdB: partnerMeta.partnerTalk2tmId,
          displayNameA: this.currentSession.displayName,
          displayNameB: partnerMeta.partnerName,
          createdAt: '1970-01-01T00:00:00.000Z',
          updatedAt: '1970-01-01T00:00:00.000Z',
        });
      }
    }

    this.ui.updateConnectHubData({
      incoming: this.hubIncomingInvites.filter((inv) => !this.isPeerBlocked(myUid, inv.fromUid)),
      outgoing: this.hubOutgoingInvites.filter((inv) => !this.isPeerBlocked(myUid, inv.toUid)),
      conversations: filteredConvs,
    });
    this.syncUnifiedAppBadge();
  }

  private syncUnifiedAppBadge(): void {
    if (!this.currentSession) {
      syncAppBadge(0, { isDiscreetLock: false });
      return;
    }
    const myUid = getCurrentAuthUser()?.uid || this.currentSession.userId;
    const incomingCount = this.hubIncomingInvites.filter(
      (inv) => !this.isPeerBlocked(myUid, inv.fromUid)
    ).length;
    const visibleMatches = this.filterUnblockedDatingMatches(this.hubDatingMatches, myUid);
    const unseenMatchCount = getUnseenDatingMatches(visibleMatches, myUid).length;
    syncAppBadge(incomingCount + unseenMatchCount, { isDiscreetLock: false });
  }

  private isInviteVisibleInCurrentView(): boolean {
    return (
      this.ui.isConnectViewActive() &&
      this.ui.getActiveHubDest() === 'connections' &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    );
  }

  private maybePresentIncomingInvitePill(invite: ConversationInvite): void {
    const key = `invite:${invite.inviteId}`;
    if (this.notifiedLivePillKeys.has(key)) return;
    if (!this.currentSession || this.ui.isEmailGateOpen()) return;
    if (this.isInviteVisibleInCurrentView()) return;

    this.notifiedLivePillKeys.add(key);
    const senderName = invite.fromDisplayName || t('connect.defaultContact');
    this.ui.showLiveNotificationPill({
      key,
      kind: 'invite',
      title: senderName,
      subtitle: t('connect.wantsToChat', { name: senderName }),
      actionLabel: t('notifications.pillInviteAction'),
      avatarName: senderName,
      avatarSeed: invite.fromUid || senderName,
      avatarPhotoUrl: this.ui.getPeerAvatarPhoto(invite.fromUid || ''),
      durationMs: 10_000,
      onAction: async () => {
        await this.handleAcceptInvite(invite);
      },
      onInspect: invite.fromUid
        ? () => {
            this.ui.openUniversalProfileSheet({
              uid: invite.fromUid,
              talk2tmId: invite.fromTalk2tmId,
              displayName: senderName,
              photoUrl: this.ui.getPeerAvatarPhoto(invite.fromUid) || null,
              inviteId: invite.inviteId,
              conversationId: invite.conversationId,
              source: 'pill',
            });
          }
        : undefined,
    });
  }

  private maybePresentMessageLivePill(msg: Message): void {
    const key = `msg:${msg.messageId}`;
    if (this.notifiedLivePillKeys.has(key)) return;
    if (!this.currentSession || this.ui.isEmailGateOpen()) return;
    const isConv = this.hubConversations.some((c) => c.conversationId === msg.room);
    if (!isConv) return;

    this.notifiedLivePillKeys.add(key);
    const senderName = msg.sender || t('connect.defaultContact');
    this.ui.showLiveNotificationPill({
      key,
      kind: 'message',
      title: senderName,
      subtitle: t('notifications.pillMessageSubtitle'),
      actionLabel: t('notifications.pillMessageAction'),
      avatarName: senderName,
      avatarSeed: msg.senderId || senderName,
      avatarPhotoUrl: this.ui.getPeerAvatarPhoto(msg.senderId || ''),
      durationMs: 8_500,
      onAction: async () => {
        await this.connectToConversation(msg.room);
      },
      onInspect:
        msg.senderId && !isProtectedLegacyUid(msg.senderId)
          ? () => {
              this.ui.openUniversalProfileSheet({
                uid: msg.senderId,
                talk2tmId: msg.senderTalk2tmId,
                displayName: senderName,
                photoUrl: this.ui.getPeerAvatarPhoto(msg.senderId) || null,
                conversationId: msg.room,
                source: 'pill',
              });
            }
          : undefined,
    });
  }

  private surfacePendingAlertsAfterGate(): void {
    if (!this.currentSession || this.ui.isEmailGateOpen()) return;
    const myUid = getCurrentAuthUser()?.uid || this.currentSession.userId;
    const firstPending = this.hubIncomingInvites.find((inv) => !this.isPeerBlocked(myUid, inv.fromUid));
    if (firstPending) {
      this.maybePresentIncomingInvitePill(firstPending);
    }
    void this.maybeOpenPendingDirectInviteSheet(this.currentSession);
  }

  private maybePresentRegistrationPill(session: UserSession): void {
    const key = `reg:${session.userId}`;
    if (this.notifiedLivePillKeys.has(key)) return;
    this.notifiedLivePillKeys.add(key);
    const isTruman = session.legacyOrigin === 'Truman';
    this.ui.showLiveNotificationPill({
      key,
      kind: 'jit',
      title: t('reg.pillTitle'),
      subtitle: isTruman ? t('reg.pillSubtitleTruman') : t('reg.pillSubtitleMaezinha'),
      actionLabel: t('reg.pillAction'),
      durationMs: 14_000,
      onAction: () => {
        this.ui.showCompleteRegistrationModal(session);
      },
    });
  }

  private maybePromptJitNotifications(): void {
    if (!this.currentSession || this.ui.isEmailGateOpen()) return;
    if (!canUseWebNotifications()) return;
    if (
      !shouldShowJitPermissionPrompt({
        permission: getWebNotificationPermission(),
        alreadyPrompted: hasJitPermissionPrompted(),
        pushEnabled: Boolean(this.appSettings.pushEnabled),
      })
    ) {
      return;
    }

    const key = 'jit:permission';
    if (this.notifiedLivePillKeys.has(key)) return;
    this.notifiedLivePillKeys.add(key);

    this.ui.showLiveNotificationPill({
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
          this.appSettings = {
            ...this.appSettings,
            pushEnabled: true,
            pushMatchEnabled: true,
            pushMessageEnabled: true,
          };
          saveSettings(this.appSettings);
          this.ui.syncSettingsValue(this.appSettings);
          this.ui.showTemporaryNotice(t('settings.pushPermissionGrantedNotice'));
        } else if (perm === 'denied') {
          this.ui.showTemporaryNotice(t('settings.pushPermissionDeniedNotice'));
        }
      },
      onDismiss: () => {
        markJitPermissionPrompted();
      },
    });
  }

  private async preloadLocalHubConversations(uid: string): Promise<void> {
    if (!uid) return;
    const cached = await getLocalConversationsForUser(uid).catch(() => []);
    if (
      this.hubHasRemoteConversationsSnapshot ||
      !this.ui.isConnectViewActive() ||
      this.currentSession?.userId !== uid
    ) {
      return;
    }
    if (cached.length > 0) {
      this.hubConversations = cached;
      this.renderConnectHubData();
    }
  }

  /**
   * Abre o Hub de Conexões Bilaterais (descoberta por número exato de telefone + pré-carregamento local de conversas).
   */
  public async openBilateralHub(session: UserSession): Promise<void> {
    this.stopActiveChatSyncLoop();
    this.stopActiveChatMatchSubscription();
    if (this.unsubscribeMessages) {
      this.unsubscribeMessages();
      this.unsubscribeMessages = null;
    }
    if (this.unsubscribeRoom) {
      this.unsubscribeRoom();
      this.unsubscribeRoom = null;
    }

    const hubSession: UserSession = {
      ...session,
      roomId: '',
      conversationId: undefined,
    };
    this.currentSession = hubSession;
    this.currentRoom = null;
    if (!this.isEphemeralSession) {
      saveSession(hubSession);
    }

    const sameHubConversations =
      this.hubConversations.length > 0 &&
      this.hubConversations.every(
        (c) => c.participantA === hubSession.userId || c.participantB === hubSession.userId
      );

    this.hubIncomingInvites = [];
    this.hubOutgoingInvites = [];
    this.hubHasRemoteConversationsSnapshot = false;
    if (!sameHubConversations) {
      this.hubConversations = [];
      this.notifiedUnseenMatchIds.clear();
    }
    this.knownAcceptedInviteIds.clear();
    this.hubDatingMatches = loadLocalDatingMatches(hubSession.userId);
    this.blockedPeerUids = new Set(loadLocalBlockedUids(hubSession.userId));

    this.ui.showConnectView(hubSession, { isEphemeral: this.isEphemeralSession });
    const immediatePrivacy =
      loadLocalCachedUserPrivacy(hubSession.userId) || getDefaultUserPrivacy(hubSession.userId);
    this.currentPrivacySettings = immediatePrivacy;
    this.ui.updateAccountPrivacyState(immediatePrivacy);
    this.renderImmediateReferralMetrics(hubSession.userId);
    this.refreshDirectProfileLinkState(hubSession.userId, immediatePrivacy);
    this.setConnectionState(navigator.onLine ? 'online' : 'offline');
    this.startSessionTimeout();
    this.resetInactivityTimer();
    this.ui.updateDatingMatches(
      this.filterUnblockedDatingMatches(this.hubDatingMatches, hubSession.userId),
      hubSession.userId
    );
    this.renderConnectHubData();

    const pendingDirectU = getPendingInviteUsername();
    if (pendingDirectU && pendingDirectU.toLowerCase() !== (hubSession.username || '').toLowerCase()) {
      this.ui.setPendingDirectInviteUsername(pendingDirectU, { switchToConnections: true });
    } else if (pendingDirectU && pendingDirectU.toLowerCase() === (hubSession.username || '').toLowerCase()) {
      clearPendingInviteUsername();
    }

    // Pré-carrega conversas já sincronizadas no IndexedDB imediatamente (sem bloquear Auth/rede)
    void this.preloadLocalHubConversations(hubSession.userId);

    if (!isAuthValidAndNonAnonymous()) {
      await waitForAuthCompletion(3000);
    }

    const effectiveUid = getCurrentAuthUser()?.uid || hubSession.userId;
    if (this.currentSession?.talk2tmId) {
      this.attachOwnProfileSuspensionGuard(this.currentSession.talk2tmId);
    }
    this.attachUserBlocksSubscription(effectiveUid);
    this.attachActivitiesSubscription(effectiveUid);
    this.attachConnectHubListeners(hubSession);
    this.startMediaCoordinatorIfEligible(hubSession);
    if (this.mediaCoordinator.getPendingContextRequests().length > 0) {
      this.ui.updateIncomingMediaRequests(this.mediaCoordinator.getPendingContextRequests());
    }
    if (isAuthValidAndNonAnonymous()) {
      void this.refreshOwnReferralMetrics(effectiveUid, hubSession.displayName);
      if (hubSession.talk2tmId && !isProtectedLegacyUid(effectiveUid)) {
        void ensureInitialPublicDirectorySync({
          uid: effectiveUid,
          talk2tmId: hubSession.talk2tmId,
          displayName: hubSession.displayName,
          username: hubSession.username,
        })
          .then((syncedPrivacy) => {
            if (this.currentSession?.userId === effectiveUid && this.ui.isConnectViewActive()) {
              this.currentPrivacySettings = syncedPrivacy;
              this.ui.updateAccountPrivacyState(syncedPrivacy);
              this.refreshDirectProfileLinkState(effectiveUid, syncedPrivacy);
            }
          })
          .catch(() => {});
        void this.ui.refreshPublicDirectory();
      }
      if (hubSession.talk2tmId && !loadSavedDatingProfile(effectiveUid)) {
        void getOwnDatingProfile(effectiveUid)
          .then((profile) => {
            if (profile && this.currentSession?.userId === effectiveUid && this.ui.isConnectViewActive()) {
              this.ui.refreshAccountAvatars(effectiveUid, getOwnCachedPhotoUrl(effectiveUid) ?? null);
            }
          })
          .catch(() => {});
      }
      if (pendingDirectU && pendingDirectU.toLowerCase() !== (hubSession.username || '').toLowerCase()) {
        void this.maybeOpenPendingDirectInviteSheet(hubSession);
      }
    }
  }

  private refreshDirectProfileLinkState(uid: string, privacy: UserPrivacySettings): void {
    if (!this.ui) return;
    const username = this.currentSession?.username || '';
    if (!username || privacy.visibility === 'private' || isProtectedLegacyUid(uid)) {
      this.ui.updateDirectProfileLink(null);
      return;
    }
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const code = this.lastReferralSummaryCode(uid);
    const directUrl = buildDirectUsernameInviteUrl(origin, username, code);
    this.ui.updateDirectProfileLink(directUrl);
  }

  private lastReferralSummaryCode(uid: string): string {
    return loadCachedReferralMetrics(uid)?.referralCode || deriveDeterministicReferralCode(uid);
  }

  private renderImmediateReferralMetrics(uid: string): void {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const cached = loadCachedReferralMetrics(uid);
    if (cached) {
      this.ui.updateReferralMetrics(cached);
      return;
    }
    const code = deriveDeterministicReferralCode(uid);
    const inviteUrl = buildCanonicalReferralUrl(origin, code);
    const shareText = t('referral.whatsappShareText', { url: inviteUrl });
    this.ui.updateReferralMetrics({
      referralCode: code,
      inviteUrl,
      whatsappUrl: buildWhatsAppReferralShareUrl(shareText),
      invitesSharedCount: 0,
      convertedCount: 0,
    });
  }

  private async refreshOwnReferralMetrics(uid: string, displayName: string): Promise<void> {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const summary = await fetchOwnReferralMetrics(
      uid,
      displayName,
      origin,
      (inviteUrl) => t('referral.whatsappShareText', { url: inviteUrl })
    ).catch(() => null);
    if (summary && this.ui.isConnectViewActive()) {
      this.ui.updateReferralMetrics(summary);
    }
  }

  private attachConnectHubListeners(session: UserSession): void {
    this.stopConnectHubListeners();

    if (!isAuthValidAndNonAnonymous()) {
      const auth = getFirebaseAuth();
      const switchNonce = this.activeSwitchNonce;
      if (auth) {
        this.unsubscribeHubAuthWait = onAuthStateChanged(auth, (resolved) => {
          if (
            resolved &&
            !resolved.isAnonymous &&
            this.activeSwitchNonce === switchNonce &&
            this.currentSession?.userId === session.userId &&
            (!session.talk2tmId || resolved.uid === session.userId) &&
            this.ui.isConnectViewActive()
          ) {
            if (session.talk2tmId) {
              this.attachOwnProfileSuspensionGuard(session.talk2tmId);
            }
            this.attachUserBlocksSubscription(resolved.uid);
            this.attachActivitiesSubscription(resolved.uid);
            this.attachConnectHubListeners({ ...session, userId: resolved.uid });
            void this.refreshOwnReferralMetrics(resolved.uid, session.displayName);
          }
        });
      }
      return;
    }

    const authUid = getCurrentAuthUser()?.uid;
    if (session.talk2tmId && authUid && authUid !== session.userId) {
      return;
    }
    const myUid = session.talk2tmId ? session.userId : authUid || session.userId;
    let initialOutgoingSnapshot = true;

    this.unsubscribeIncomingInvites = subscribeToIncomingInvites(myUid, (invites) => {
      this.hubIncomingInvites = invites;
      this.renderConnectHubData();

      const visibleIncoming = invites.filter((inv) => !this.isPeerBlocked(myUid, inv.fromUid));
      const isInitial = !this.hasInitializedIncomingInvites;
      this.hasInitializedIncomingInvites = true;
      const newlyArrived = isInitial
        ? visibleIncoming
        : visibleIncoming.filter((inv) => !this.knownIncomingInviteIds.has(inv.inviteId));
      visibleIncoming.forEach((inv) => this.knownIncomingInviteIds.add(inv.inviteId));

      if (newlyArrived.length > 0) {
        const latestInvite = newlyArrived[0];
        this.maybePresentIncomingInvitePill(latestInvite);
        if (!isInitial) {
          const isInviteForeground =
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible' &&
            this.isInviteVisibleInCurrentView();
          void dispatchDiscreetNotification({
            kind: 'invite',
            settings: this.appSettings,
            eventKey: latestInvite.inviteId,
            isAppForegroundContext: isInviteForeground,
          });
        }
      }
    });

    this.unsubscribeOutgoingInvites = subscribeToOutgoingInvites(myUid, (invites) => {
      this.hubOutgoingInvites = invites;
      if (initialOutgoingSnapshot) {
        initialOutgoingSnapshot = false;
        invites.forEach((inv) => {
          if (inv.status === 'accepted') {
            this.knownAcceptedInviteIds.add(inv.inviteId);
          }
        });
      } else {
        // Quando Conta B acaba de aceitar um convite pendente nosso, abre a conversa bilateral automaticamente
        const newlyAccepted = invites.find(
          (inv) =>
            inv.status === 'accepted' &&
            !this.knownAcceptedInviteIds.has(inv.inviteId) &&
            !this.isPeerBlocked(myUid, inv.toUid)
        );
        if (newlyAccepted && this.ui.isConnectViewActive()) {
          this.knownAcceptedInviteIds.add(newlyAccepted.inviteId);
          void this.openAcceptedConversationFromInvite(newlyAccepted, session);
        }
      }
      this.renderConnectHubData();
    });

    this.unsubscribeUserConversations = subscribeToUserConversations(myUid, (conversations, meta) => {
      // Se o snapshot vier apenas de cache vazio offline e já pré-carregámos do IndexedDB, preserva os dados locais
      if (meta?.fromCache && conversations.length === 0 && this.hubConversations.length > 0) {
        return;
      }
      this.hubHasRemoteConversationsSnapshot = !meta?.fromCache || conversations.length > 0;
      this.hubConversations = conversations;
      conversations.forEach((c) => saveLocalConversation(c).catch(() => {}));
      this.renderConnectHubData();
    });

    this.unsubscribeDatingMatches = subscribeToDatingMatches(myUid, (matches) => {
      this.hubDatingMatches = matches;
      const visibleMatches = this.filterUnblockedDatingMatches(matches, myUid);
      this.renderConnectHubData();
      this.ui.updateDatingMatches(visibleMatches, myUid);

      const unseen = getUnseenDatingMatches(visibleMatches, myUid);
      const isMatchesForeground =
        this.ui.isConnectViewActive() &&
        this.ui.getActiveHubDest() === 'matches' &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible';
      for (const m of unseen) {
        if (!this.notifiedUnseenMatchIds.has(m.matchId)) {
          this.notifiedUnseenMatchIds.add(m.matchId);
          if (!isMatchesForeground && !this.ui.isEmailGateOpen()) {
            const partner = getDatingMatchPartner(m, myUid);
            const partnerName = partner.displayName || partner.talk2tmId;
            const pillKey = `match:${m.matchId}`;
            if (!this.notifiedLivePillKeys.has(pillKey)) {
              this.notifiedLivePillKeys.add(pillKey);
              this.ui.showLiveNotificationPill({
                key: pillKey,
                kind: 'match',
                title: t('notifications.pillMatchTitle', { name: partnerName }),
                subtitle: t('notifications.pillMatchSubtitle'),
                actionLabel: t('notifications.pillMatchAction'),
                avatarName: partnerName,
                avatarSeed: partner.uid || partnerName,
                avatarPhotoUrl: this.ui.getPeerAvatarPhoto(partner.uid || ''),
                durationMs: 10_000,
                onAction: async () => {
                  await this.handleOpenDatingMatchChat(m);
                },
                onInspect: partner.uid
                  ? () => {
                      this.ui.openUniversalProfileSheet({
                        uid: partner.uid,
                        talk2tmId: partner.talk2tmId,
                        displayName: partnerName,
                        photoUrl: this.ui.getPeerAvatarPhoto(partner.uid) || null,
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
            settings: this.appSettings,
            eventKey: m.matchId,
            isAppForegroundContext: isMatchesForeground,
          });
        }
      }
      this.syncUnifiedAppBadge();
    });
  }

  private async openAcceptedConversationFromInvite(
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
      if (this.ui.isConnectViewActive()) {
        await this.connectToConversation(conv.conversationId);
      }
    }
  }

  private async handleSendInvite(
    target: string | { mode: 'phone' | 'username'; value: string }
  ): Promise<void> {
    if (!this.currentSession || !this.currentSession.talk2tmId) {
      throw new Error(t('err.identityNeededInvite'));
    }
    if (!isAuthValidAndNonAnonymous()) {
      await restoreLocalIdentity();
      await waitForAuthCompletion(3000);
    }
    const myUid = getCurrentAuthUser()?.uid || this.currentSession.userId;
    const fromUser = {
      uid: myUid,
      talk2tmId: this.currentSession.talk2tmId,
      displayName: this.currentSession.displayName,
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
        this.ui.setPendingDirectInviteUsername(null);
      }
    }

    if (res.status === 'already_connected' && res.conversation) {
      this.ui.showConnectFeedback(t('connect.readyOpening'));
      void recordFunnelMilestoneIfNeeded(myUid, 'primeira_interacao');
      await this.connectToConversation(res.conversation.conversationId);
    } else {
      if (res.invite?.inviteId && res.targetDisplayName) {
        this.ui.cacheOutgoingInviteTargetName(res.invite.inviteId, res.targetDisplayName);
      }
      void recordFunnelMilestoneIfNeeded(myUid, 'primeira_interacao');
      this.ui.showConnectFeedback(t('connect.inviteSentTo', { name: res.targetDisplayName || '' }));
      this.maybePromptJitNotifications();
    }
  }

  private async handleInviteDirectoryPerson(person: PublicDirectoryEntry): Promise<void> {
    if (!this.currentSession || !this.currentSession.talk2tmId) {
      throw new Error(t('err.identityNeededInvite'));
    }
    if (!isAuthValidAndNonAnonymous()) {
      await restoreLocalIdentity();
      await waitForAuthCompletion(3000);
    }
    const myUid = getCurrentAuthUser()?.uid || this.currentSession.userId;
    const res = await sendConversationInviteToPublicUser(
      {
        uid: myUid,
        talk2tmId: this.currentSession.talk2tmId,
        displayName: this.currentSession.displayName,
      },
      {
        uid: person.uid,
        talk2tmId: person.talk2tmId,
        displayName: person.displayName,
      }
    );
    if (res.status === 'already_connected' && res.conversation) {
      this.ui.showConnectFeedback(t('connect.readyOpening'));
      await this.connectToConversation(res.conversation.conversationId);
    } else {
      if (res.invite?.inviteId && (res.targetDisplayName || person.displayName)) {
        this.ui.cacheOutgoingInviteTargetName(
          res.invite.inviteId,
          res.targetDisplayName || person.displayName
        );
      }
      this.ui.showConnectFeedback(
        t('connect.inviteSentTo', { name: res.targetDisplayName || person.displayName })
      );
      this.maybePromptJitNotifications();
    }
  }

  private async handleFetchExplorableProfile(
    uid: string
  ): Promise<Partial<ExplorableProfileTarget> | null> {
    const details = await fetchExplorableProfileDetails(uid);
    if (details?.photoUrl && /^https:\/\//i.test(details.photoUrl)) {
      cacheCandidatePhotoUrl(uid, details.photoUrl);
      this.ui.refreshAccountAvatars(uid, details.photoUrl);
    } else if (details && Object.prototype.hasOwnProperty.call(details, 'photoUrl') && !details.photoUrl) {
      invalidateCandidatePhotoUrl(uid);
      if (this.currentSession?.userId !== uid) {
        this.ui.refreshAccountAvatars(uid, null);
      }
    }
    return details;
  }

  private async handleInviteExplorableProfile(
    target: ExplorableProfileTarget
  ): Promise<void> {
    if (!this.currentSession || !this.currentSession.talk2tmId) {
      throw new Error(t('err.identityNeededInvite'));
    }
    if (!isAuthValidAndNonAnonymous()) {
      await restoreLocalIdentity();
      await waitForAuthCompletion(3000);
    }
    const myUid = getCurrentAuthUser()?.uid || this.currentSession.userId;
    const fromUser = {
      uid: myUid,
      talk2tmId: this.currentSession.talk2tmId,
      displayName: this.currentSession.displayName,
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
        this.ui.setPendingDirectInviteUsername(null);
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
      this.ui.closePublicProfileModal();
      this.ui.showConnectFeedback(t('connect.readyOpening'));
      await this.connectToConversation(res.conversation.conversationId);
    } else {
      if (res.invite?.inviteId && (res.targetDisplayName || target.displayName)) {
        this.ui.cacheOutgoingInviteTargetName(
          res.invite.inviteId,
          res.targetDisplayName || target.displayName
        );
      }
      this.ui.showConnectFeedback(
        t('connect.inviteSentTo', { name: res.targetDisplayName || target.displayName })
      );
      this.maybePromptJitNotifications();
    }
  }

  private async handlePrefillChatConversation(
    conversationId: string,
    draftText: string
  ): Promise<void> {
    const activeMatch = this.hubDatingMatches.find(
      (m) => m.conversationId === conversationId && m.status === 'matched'
    );
    if (activeMatch) {
      await this.handleOpenDatingMatchChat(activeMatch);
    } else {
      await this.connectToConversation(conversationId);
    }
    this.ui.prefillChatMessage(draftText);
  }

  private stopMediaExchangeCoordinator(): void {
    this.mediaCoordinator?.stop();
  }

  private resolveMediaPeerName(peerUid: string): string {
    const cleanUid = (peerUid || '').trim();
    if (!cleanUid) return t('media.requesterFallback');
    const conv = this.hubConversations.find(
      (c) => c.participantA === cleanUid || c.participantB === cleanUid
    );
    if (conv) {
      const name = conv.participantA === cleanUid ? conv.displayNameA : conv.displayNameB;
      if (name) return name;
    }
    const inv = this.hubIncomingInvites.find((i) => i.fromUid === cleanUid);
    if (inv?.fromDisplayName) return inv.fromDisplayName;
    const match = this.hubDatingMatches.find(
      (m) => m.participantA === cleanUid || m.participantB === cleanUid
    );
    if (match) {
      const myUid = this.currentSession?.userId || '';
      const partner = getDatingMatchPartner(match, myUid);
      if (partner.displayName) return partner.displayName;
    }
    if (this.currentRoom) {
      if (this.currentRoom.participantA === cleanUid && this.currentRoom.participantAName) {
        return this.currentRoom.participantAName;
      }
      if (this.currentRoom.participantB === cleanUid && this.currentRoom.participantBName) {
        return this.currentRoom.participantBName;
      }
    }
    return t('media.requesterFallback');
  }

  private startMediaCoordinatorIfEligible(session: UserSession | null): void {
    if (
      !session ||
      !session.userId ||
      !session.talk2tmId ||
      isProtectedLegacyUid(session.userId) ||
      !session.emailVerified
    ) {
      return;
    }
    const authUser = getCurrentAuthUser();
    if (!isAuthValidAndNonAnonymous() || authUser?.uid !== session.userId) {
      return;
    }
    const sessionUid = session.userId;

    void this.mediaCoordinator.start(sessionUid, {
      isPeerBlocked: (peerUid) => this.isPeerBlocked(sessionUid, peerUid),
      onIncomingContextRequestsChanged: (requests) => {
        if (this.currentSession?.userId === sessionUid) {
          this.ui.updateIncomingMediaRequests(requests);
        }
      },
      onNewContextRequest: (reqDoc) => {
        if (this.currentSession?.userId !== sessionUid || this.ui.isEmailGateOpen()) return;
        const key = `media_req:${reqDoc.transferId}`;
        if (this.notifiedLivePillKeys.has(key)) return;
        this.notifiedLivePillKeys.add(key);

        const requesterName = this.resolveMediaPeerName(reqDoc.toUid);
        const kindLabel =
          reqDoc.kind === 'photo'
            ? t('media.modePhoto')
            : reqDoc.kind === 'audio'
              ? t('media.modeVoice')
              : t('media.modeClip');
        this.ui.showLiveNotificationPill({
          key,
          kind: 'media_request',
          title: t('media.pillNewRequestTitle', { name: requesterName }),
          subtitle: t('media.pillNewRequestSub', { kind: kindLabel }),
          actionLabel: t('media.respondBtn'),
          avatarName: requesterName,
          avatarSeed: reqDoc.toUid,
          avatarPhotoUrl: this.ui.getPeerAvatarPhoto(reqDoc.toUid),
          durationMs: 12_000,
          onAction: () => {
            this.ui.openMediaResponseComposer(reqDoc, requesterName);
          },
        });
      },
      onVaultUpdated: (manifest) => {
        if (this.currentSession?.userId !== sessionUid) return;
        if (
          manifest.context === 'chat' &&
          manifest.requestId &&
          manifest.requestId === this.currentSession.conversationId &&
          this.ui.isChatActive()
        ) {
          this.ui.appendOrUpdateVaultMedia(manifest);
          return;
        }
        if (manifest.direction === 'sent' || this.ui.isEmailGateOpen()) return;

        const key = `media:${manifest.transferId}`;
        if (this.notifiedLivePillKeys.has(key)) return;
        this.notifiedLivePillKeys.add(key);

        const senderName = this.resolveMediaPeerName(manifest.peerUid);
        const kindLabel =
          manifest.kind === 'photo'
            ? t('media.modePhoto')
            : manifest.kind === 'audio'
              ? t('media.modeVoice')
              : t('media.modeClip');
        this.ui.showLiveNotificationPill({
          key,
          kind: 'media',
          title: t('media.pillNewMediaTitle', { name: senderName }),
          subtitle: t('media.pillNewMediaSub', { kind: kindLabel }),
          actionLabel: t('media.openBtn'),
          avatarName: senderName,
          avatarSeed: manifest.peerUid,
          avatarPhotoUrl: this.ui.getPeerAvatarPhoto(manifest.peerUid),
          durationMs: 10_000,
          onAction: async () => {
            if (manifest.context === 'chat' && manifest.requestId) {
              await this.connectToConversation(manifest.requestId);
              return;
            }
            const details = await this.handleFetchExplorableProfile(manifest.peerUid).catch(() => null);
            this.ui.openUniversalProfileSheet({
              uid: manifest.peerUid,
              displayName: details?.displayName || senderName,
              photoUrl: details?.photoUrl ?? this.ui.getPeerAvatarPhoto(manifest.peerUid) ?? null,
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
        if (this.currentSession?.userId === sessionUid) {
          this.ui.updateVaultMediaTransferProgress(ev);
        }
      },
    });
  }

  private async maybeOpenPendingDirectInviteSheet(session: UserSession): Promise<void> {
    const pendingDirectU = getPendingInviteUsername();
    if (!pendingDirectU) return;
    if (pendingDirectU.toLowerCase() === (session.username || '').toLowerCase()) return;
    if (this.ui.isEmailGateOpen() || !this.ui.isConnectViewActive()) return;

    const dedupeKey = `${session.userId}:${pendingDirectU.toLowerCase()}`;
    if (this.resolvedDirectLinkKey === dedupeKey) return;

    if (!isAuthValidAndNonAnonymous()) {
      await waitForAuthCompletion(2500);
    }
    if (
      !this.currentSession ||
      this.currentSession.userId !== session.userId ||
      this.ui.isEmailGateOpen() ||
      !this.ui.isConnectViewActive()
    ) {
      return;
    }

    const target = await resolveUsernameToProfileTarget(pendingDirectU).catch(() => null);
    if (
      !target ||
      !this.currentSession ||
      this.currentSession.userId !== session.userId ||
      this.ui.isEmailGateOpen() ||
      !this.ui.isConnectViewActive()
    ) {
      return;
    }

    this.resolvedDirectLinkKey = dedupeKey;
    if (target.photoUrl && /^https:\/\//i.test(target.photoUrl)) {
      cacheCandidatePhotoUrl(target.uid, target.photoUrl);
      this.ui.refreshAccountAvatars(target.uid, target.photoUrl);
    }
    this.ui.openUniversalProfileSheet(target);
  }

  private async handleLoadPublicDirectory(cursorUpdatedAt?: string): Promise<{
    entries: PublicDirectoryEntry[];
    hasMore: boolean;
    nextCursorUpdatedAt?: string;
  }> {
    const uid = getCurrentAuthUser()?.uid || this.currentSession?.userId || '';
    return await fetchPublicDirectoryPeople({
      viewerUid: uid,
      blockedUids: this.blockedPeerUids,
      pageSize: 20,
      cursorUpdatedAt,
    });
  }

  private async handleLoadAccountPrivacy(): Promise<UserPrivacySettings> {
    const uid = this.currentSession?.userId || getCurrentAuthUser()?.uid || '';
    const loaded = await loadUserPrivacySettings(uid);
    this.currentPrivacySettings = loaded;
    this.refreshDirectProfileLinkState(uid, loaded);
    return loaded;
  }

  private async handleSaveAccountPrivacy(
    privacy: Partial<UserPrivacySettings>
  ): Promise<UserPrivacySettings> {
    const uid = await this.ensureActiveNonAnonUid();
    const talk2tmId = this.currentSession?.talk2tmId;
    if (!talk2tmId || !this.currentSession) {
      throw new Error(t('err.identityNeededInvite'));
    }
    const localDating = loadSavedDatingProfile(uid);
    const approvedPhoto = getOwnApprovedPhotoUrl(uid);
    const saved = await saveAndSyncUserPrivacy({
      uid,
      talk2tmId,
      displayName: this.currentSession.displayName,
      username: this.currentSession.username,
      privacy,
      approvedPhotoUrl: approvedPhoto ?? (localDating ? null : undefined),
      approvedPhotoStatus: localDating?.photoStatus ?? (approvedPhoto ? 'approved' : undefined),
    });
    this.currentPrivacySettings = saved;
    this.ui.updateAccountPrivacyState(saved);
    this.refreshDirectProfileLinkState(uid, saved);
    return saved;
  }

  private async handleAcceptInvite(invite: ConversationInvite): Promise<void> {
    if (!this.currentSession || !this.currentSession.talk2tmId) {
      throw new Error(t('err.identityNeededAccept'));
    }
    if (!isAuthValidAndNonAnonymous()) {
      await restoreLocalIdentity();
      await waitForAuthCompletion(3000);
    }
    const myUid = getCurrentAuthUser()?.uid || this.currentSession.userId;
    const conv = await acceptConversationInvite(invite, {
      uid: myUid,
      talk2tmId: this.currentSession.talk2tmId,
      displayName: this.currentSession.displayName,
    });
    await saveLocalConversation(conv).catch(() => {});
    await saveLocalRoom(conversationToRoom(conv)).catch(() => {});
    await this.connectToConversation(conv.conversationId);
  }

  private async handleDeclineInvite(inviteId: string): Promise<void> {
    await declineConversationInvite(inviteId);
    this.ui.showConnectFeedback(t('connect.inviteDeclined'));
  }

  private async handleCancelInvite(inviteId: string): Promise<void> {
    await cancelConversationInvite(inviteId);
    this.ui.showConnectFeedback(t('connect.inviteCancelled'));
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
    const uid = await this.ensureActiveNonAnonUid();
    const [profile, pendingPhotoUpload, storageHealth] = await Promise.all([
      getOwnDatingProfile(uid),
      getPendingPhotoUpload(uid).catch(() => null),
      probeFirebaseStorageAvailability({ forceRefresh: true }).catch(() => null),
    ]);
    if (profile) {
      this.ui.refreshAccountAvatars(uid, getOwnCachedPhotoUrl(uid) ?? null);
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
    const rawMatches = this.hubDatingMatches.length > 0 ? this.hubDatingMatches : loadLocalDatingMatches(uid);
    const matchedPartnerUids = this.collectMatchedPartnerUids(uid, rawMatches);
    let discovery: DatingDiscoveryResult | null = null;
    if (!profile?.suspended) {
      discovery = await discoverDatingProfiles({
        viewerUid: uid,
        viewerProfile: profile,
        filters,
        matchedPartnerUids,
      });
    }
    const matches = this.filterUnblockedDatingMatches(rawMatches, uid);
    return { profile, filters, discovery, matches, pendingPhotoUpload, storageHealth };
  }

  private collectMatchedPartnerUids(uid: string, sourceMatches: DatingMatch[]): Set<string> {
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

  private async handleSaveDatingProfile(
    input: DatingProfileInput,
    existingProfile?: DatingProfile | null
  ): Promise<{
    profile: DatingProfile;
    discovery: DatingDiscoveryResult | null;
    pendingOfflineSync: boolean;
  }> {
    const uid = await this.ensureActiveNonAnonUid();
    const talk2tmId = this.currentSession?.talk2tmId;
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

    // Descoberta nunca bloqueia o cadastro/edição do perfil; executa depois em segundo plano na UI
    return { profile, discovery: null, pendingOfflineSync };
  }

  private async handleSetDatingVisibility(opts: {
    discoverable?: boolean;
    paused?: boolean;
  }): Promise<DatingProfile> {
    const uid = await this.ensureActiveNonAnonUid();
    return await setDatingProfileVisibility(uid, opts, {
      existingProfile: loadSavedDatingProfile(uid),
    });
  }

  private async handleUploadDatingPhoto(params: {
    blob: Blob;
    blurDataUrl?: string | null;
    existingProfile?: DatingProfile | null;
    expectedGeneration?: number;
    onProgress?: (percent: number) => void;
  }): Promise<DatingProfile> {
    const startNonce = this.activeSwitchNonce;
    const uid = await this.ensureActiveNonAnonUid();
    this.abortActiveDatingPhotoUpload();
    const controller = new AbortController();
    this.datingPhotoAbortController = controller;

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
      if (this.activeSwitchNonce !== startNonce || this.currentSession?.userId !== uid) {
        throw new DatingPhotoError('STORAGE_UPLOAD_ABORTED');
      }
      this.ui.refreshAccountAvatars(uid, getOwnCachedPhotoUrl(uid) ?? updated.photoUrl ?? null);
      if (this.currentSession?.talk2tmId) {
        const publicPhotoUrl =
          updated.photoStatus === 'approved' ? (updated.photoUrl ?? null) : null;
        void syncPublicDirectoryPhotoIfEnabled({
          uid,
          talk2tmId: this.currentSession.talk2tmId,
          displayName: this.currentSession.displayName,
          username: this.currentSession.username,
          photoUrl: publicPhotoUrl,
          photoStatus: updated.photoStatus ?? 'pending',
        });
      }
      return updated;
    } finally {
      if (this.datingPhotoAbortController === controller) {
        this.datingPhotoAbortController = null;
      }
    }
  }

  private async handleRemoveDatingPhoto(): Promise<DatingProfile> {
    const uid = await this.ensureActiveNonAnonUid();
    this.abortActiveDatingPhotoUpload();
    await clearPendingPhotoUpload(uid).catch(() => {});
    const updated = await removeOwnDatingPhoto(uid, {
      existingProfile: loadSavedDatingProfile(uid),
    });
    this.ui.refreshAccountAvatars(uid, null);
    if (this.currentSession?.talk2tmId) {
      void syncPublicDirectoryPhotoIfEnabled({
        uid,
        talk2tmId: this.currentSession.talk2tmId,
        displayName: this.currentSession.displayName,
        username: this.currentSession.username,
        photoUrl: null,
        photoStatus: 'none',
      });
    }
    return updated;
  }

  private async handleDiscoverDating(
    filters: DatingDiscoveryFilters,
    cursorUpdatedAt?: string
  ): Promise<DatingDiscoveryResult> {
    const uid = await this.ensureActiveNonAnonUid();
    const profile = loadSavedDatingProfile(uid) ?? (await getOwnDatingProfile(uid));
    const cleanFilters = validateDatingFilters(filters, profile?.countryCode || '');
    saveLocalDatingFilters(uid, cleanFilters);
    const matchedPartnerUids = this.collectMatchedPartnerUids(uid, this.hubDatingMatches);
    return await discoverDatingProfiles({
      viewerUid: uid,
      viewerProfile: profile,
      filters: cleanFilters,
      cursorUpdatedAt,
      matchedPartnerUids,
    });
  }

  private async handleEvaluateDatingProfile(
    targetUid: string,
    decision: DatingEvaluationDecision
  ): Promise<void> {
    const uid = await this.ensureActiveNonAnonUid();
    await recordDatingEvaluation(uid, targetUid, decision);
  }

  private async handleLikeDatingCandidate(candidate: DatingProfile): Promise<DatingLikeResult> {
    const uid = await this.ensureActiveNonAnonUid();
    const viewerProfile = await getOwnDatingProfile(uid);
    if (!viewerProfile) {
      throw new Error(t('dating.errProfileNotFound'));
    }
    const res = await sendSecretDatingLike({ viewerProfile, candidate });
    void recordFunnelMilestoneIfNeeded(uid, 'primeira_interacao');
    if (res.matched && res.match) {
      this.notifiedUnseenMatchIds.add(res.match.matchId);
      const nextMatches = this.hubDatingMatches.some((m) => m.matchId === res.match!.matchId)
        ? this.hubDatingMatches.map((m) => (m.matchId === res.match!.matchId ? res.match! : m))
        : [res.match, ...this.hubDatingMatches];
      this.hubDatingMatches = nextMatches;
      saveLocalDatingMatches(uid, nextMatches);
      if (res.conversation) {
        await saveLocalConversation(res.conversation).catch(() => {});
        await saveLocalRoom(conversationToRoom(res.conversation)).catch(() => {});
        if (!this.hubConversations.some((c) => c.conversationId === res.conversation!.conversationId)) {
          this.hubConversations = [res.conversation, ...this.hubConversations];
        }
      }
      this.ui.updateDatingMatches(this.filterUnblockedDatingMatches(nextMatches, uid), uid);
      this.renderConnectHubData();
    } else {
      this.maybePromptJitNotifications();
    }
    return res;
  }

  private async handleOpenDatingMatchChat(match: DatingMatch): Promise<void> {
    const uid = await this.ensureActiveNonAnonUid();
    const updatedMatch = await markDatingMatchSeen(match, uid);
    if (updatedMatch) {
      this.hubDatingMatches = this.hubDatingMatches.map((m) =>
        m.matchId === updatedMatch.matchId ? updatedMatch : m
      );
      this.ui.updateDatingMatches(this.filterUnblockedDatingMatches(this.hubDatingMatches, uid), uid);
    }
    const conv = await ensureConversationForDatingMatch(match);
    await saveLocalConversation(conv).catch(() => {});
    await saveLocalRoom(conversationToRoom(conv)).catch(() => {});
    await this.connectToConversation(conv.conversationId);
  }

  private async handleUnmatchDating(matchId: string): Promise<void> {
    const uid = await this.ensureActiveNonAnonUid();
    const updated = await unmatchDatingConnection(matchId, uid);
    const nextMatches = this.hubDatingMatches.some((m) => m.matchId === updated.matchId)
      ? this.hubDatingMatches.map((m) => (m.matchId === updated.matchId ? updated : m))
      : [updated, ...this.hubDatingMatches];
    this.hubDatingMatches = nextMatches;
    saveLocalDatingMatches(uid, nextMatches);
    this.ui.updateDatingMatches(this.filterUnblockedDatingMatches(nextMatches, uid), uid);
    this.renderConnectHubData();
    this.ui.showTemporaryNotice(t('dating.unmatchDoneNotice'));
  }

  private async handleMarkDatingMatchSeen(match: DatingMatch): Promise<void> {
    const uid = await this.ensureActiveNonAnonUid();
    const updated = await markDatingMatchSeen(match, uid);
    if (updated) {
      this.hubDatingMatches = this.hubDatingMatches.map((m) =>
        m.matchId === updated.matchId ? updated : m
      );
      this.ui.updateDatingMatches(this.filterUnblockedDatingMatches(this.hubDatingMatches, uid), uid);
    }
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
    const uid = await this.ensureActiveNonAnonUid();
    const talk2tmId = this.currentSession?.talk2tmId;
    if (!talk2tmId) {
      throw new Error(t('err.identityNeededInvite'));
    }
    await submitModerationReport({
      reporterUid: uid,
      reporterTalk2tmId: talk2tmId,
      ...params,
    });
  }

  private async handleBlockUser(targetUid: string, _targetName: string): Promise<void> {
    const uid = await this.ensureActiveNonAnonUid();
    await blockUserConnection({
      blockerUid: uid,
      blockerTalk2tmId: this.currentSession?.talk2tmId,
      blockedUid: targetUid,
    });
    this.blockedPeerUids.add(targetUid);

    const activeConvPartner =
      this.currentSession?.conversationId && this.currentRoom
        ? this.getConversationPartnerUid(this.currentRoom, uid)
        : null;

    if (activeConvPartner && activeConvPartner === targetUid && this.currentSession) {
      await this.openBilateralHub(this.currentSession);
      this.ui.showTemporaryNotice(t('safety.blockedDoneNotice'));
      return;
    }

    this.syncBlockedStateAcrossViews(uid);
    if (this.ui.getActiveConnectTab() !== 'dating') {
      this.ui.showConnectFeedback(t('safety.blockedDoneNotice'));
    }
  }

  private async handleDeleteOwnAccount(currentPin: string): Promise<void> {
    if (!this.currentSession || !this.currentSession.talk2tmId) {
      throw new Error(t('safety.errCannotDeleteLegacy'));
    }
    const uid = this.currentSession.userId;
    const convIds = Array.from(
      new Set([
        ...this.hubConversations.map((c) => c.conversationId),
        ...(this.currentSession.conversationId ? [this.currentSession.conversationId] : []),
      ])
    );

    this.abortActiveDatingPhotoUpload();
    await deleteOwnAccountCompletely({
      uid,
      currentPin,
      conversationIds: convIds,
    });

    clearReloadDraft();
    this.resetSessionStateForSwitch();

    const monitor = getMonitorContext();
    if (monitor && monitor.userId === uid) {
      clearMonitorContext();
    }

    this.ui.hideAllPrimaryViews();
    this.ui.showLockView();
    this.ui.showTemporaryNotice(t('safety.deleteAccountDoneNotice'));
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

    if (conversationId === ACCESS_CONFIG.DEFAULT_ROOM) {
      this.currentSession.conversationId = undefined;
      this.currentSession.roomId = ACCESS_CONFIG.DEFAULT_ROOM;
      if (!this.isEphemeralSession) {
        saveSession(this.currentSession);
        this.persistMonitorContext(this.currentSession);
      }
      this.stopBackgroundMonitor();

      if (!isAuthValidAndNonAnonymous()) {
        await waitForAuthCompletion(3000);
      }

      if (this.currentSession?.talk2tmId && isAuthValidAndNonAnonymous()) {
        this.attachOwnProfileSuspensionGuard(this.currentSession.talk2tmId);
      }
      const partnerMeta = this.getLegacyPartnerMeta(this.currentSession);
      const nowIso = new Date().toISOString();
      const localLegacyRoom: Room =
        (await getLocalRoom(ACCESS_CONFIG.DEFAULT_ROOM).catch(() => null)) || {
          roomId: ACCESS_CONFIG.DEFAULT_ROOM,
          participantA: effectiveUid,
          participantB: '',
          participantAName: this.currentSession.displayName,
          participantBName: partnerMeta?.partnerName || 'Contato',
          createdAt: nowIso,
          lastActivity: nowIso,
          lastRead: {},
        };
      this.currentRoom = localLegacyRoom;
      this.ui.showChatView(this.currentSession, localLegacyRoom);
      this.setConnectionState(navigator.onLine ? 'conectando' : 'offline');
      this.startSessionTimeout();
      this.resetInactivityTimer();
      this.startActiveChatSyncLoop();

      let latestLegacyIso: string | null = null;
      try {
        await loadHiddenMessagesFromDB(ACCESS_CONFIG.DEFAULT_ROOM);
        const localHistory = await getLocalMessages(ACCESS_CONFIG.DEFAULT_ROOM, CONFIG.HISTORY_LIMIT);
        const normalized = normalizeAndDeduplicateMessages(localHistory, effectiveUid, (id) =>
          isMessageHiddenLocally(ACCESS_CONFIG.DEFAULT_ROOM, id)
        );
        this.ui.clearMessages();
        for (const msg of normalized) {
          this.ui.appendOrUpdateMessage(msg, this.isOwnMessage(msg, this.currentSession));
          if (!latestLegacyIso || msg.createdAt > latestLegacyIso) {
            latestLegacyIso = msg.createdAt;
          }
        }
        if (normalized.length >= CONFIG.HISTORY_LIMIT) {
          this.ui.setHasOlderMessages(true);
        }
      } catch (err) {
        console.warn('Erro ao carregar mensagens locais do canal legado:', err);
      }

      if (isAuthValidAndNonAnonymous()) {
        const joinResult = await joinFirestoreRoom(
          ACCESS_CONFIG.DEFAULT_ROOM,
          effectiveUid,
          this.currentSession.displayName
        ).catch(() => null);
        if (joinResult?.success && joinResult.room && this.currentSession) {
          this.currentRoom = joinResult.room;
          await saveLocalRoom(joinResult.room).catch(() => {});
          this.ui.updateRoomInfo(joinResult.room, this.currentSession);
          this.ui.updateReadReceipts(joinResult.room, this.currentSession);
        }
      }
      this.setupRealtimeListeners(ACCESS_CONFIG.DEFAULT_ROOM);
      await this.refreshLatestChannelFromServer(ACCESS_CONFIG.DEFAULT_ROOM, false, effectiveUid);
      if (this.ui.isChatActive() && document.visibilityState === 'visible') {
        await this.markChatAsRead(true, latestLegacyIso || undefined);
      }
      await this.syncPendingOutbox();
      this.setConnectionState(navigator.onLine ? 'online' : 'offline');
      return;
    }

    this.currentSession.conversationId = conversationId;
    this.currentSession.roomId = conversationId;
    if (!this.isEphemeralSession) {
      saveSession(this.currentSession);
      this.persistMonitorContext(this.currentSession);
      this.saveLastConversationId(effectiveUid, conversationId);
    }
    this.stopBackgroundMonitor();

    // Garante consolidação do Firebase Auth antes de consultar metadados/listeners na conversa
    if (!isAuthValidAndNonAnonymous()) {
      await waitForAuthCompletion(3000);
    }

    if (this.currentSession?.talk2tmId && isAuthValidAndNonAnonymous()) {
      this.attachOwnProfileSuspensionGuard(this.currentSession.talk2tmId);
    }
    this.attachUserBlocksSubscription(effectiveUid);
    this.attachActivitiesSubscription(effectiveUid);
    this.startMediaCoordinatorIfEligible(this.currentSession);

    // Carrega metadados da conversa bilateral para resolver nomes de participantA/participantB e lastRead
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

    const includeLegacyHistory = this.isLegacyPairConversation(resolvedConv, this.currentSession);

    // Carrega mensagens locais do IndexedDB para a conversa respeitando tombstones (incluindo histórico legado para o par Truman <-> Mãezinha)
    let latestLocalIso: string | null = null;
    try {
      await loadHiddenMessagesFromDB(conversationId);
      const localHistory = await getLocalMessages(conversationId, CONFIG.HISTORY_LIMIT);
      let combinedHistory = localHistory;
      if (includeLegacyHistory) {
        await loadHiddenMessagesFromDB(ACCESS_CONFIG.DEFAULT_ROOM).catch(() => {});
        const legacyLocal = await getLocalMessages(ACCESS_CONFIG.DEFAULT_ROOM, CONFIG.HISTORY_LIMIT).catch(() => []);
        combinedHistory = [...legacyLocal, ...localHistory];
      }
      const normalized = normalizeAndDeduplicateMessages(combinedHistory, effectiveUid, (id) =>
        isMessageHiddenLocally(conversationId, id) ||
        (includeLegacyHistory && isMessageHiddenLocally(ACCESS_CONFIG.DEFAULT_ROOM, id))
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

    if (this.currentSession?.talk2tmId && !isProtectedLegacyUid(effectiveUid)) {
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

    // Configura listeners em tempo real para conversations/{conversationId} e sincroniza do servidor
    this.setupRealtimeListeners(conversationId);
    if (includeLegacyHistory && navigator.onLine && isAuthValidAndNonAnonymous()) {
      void fetchLatestMessagesFromServer(ACCESS_CONFIG.DEFAULT_ROOM, false, effectiveUid)
        .then(async (legacyRemote) => {
          if (!this.currentSession || this.currentSession.conversationId !== conversationId) return;
          for (const msg of legacyRemote) {
            if (msg.deletedFor && Array.isArray(msg.deletedFor) && msg.deletedFor.includes(effectiveUid)) {
              hideMessagesLocally(ACCESS_CONFIG.DEFAULT_ROOM, [msg.messageId]);
              continue;
            }
            if (
              isMessageHiddenLocally(conversationId, msg.messageId) ||
              isMessageHiddenLocally(ACCESS_CONFIG.DEFAULT_ROOM, msg.messageId)
            ) {
              continue;
            }
            await saveLocalMessage(msg).catch(() => {});
            const resolvedMsg = this.resolveConversationSenderName(msg, convRoom);
            if (this.ui.isChatActive()) {
              this.ui.appendOrUpdateMessage(
                resolvedMsg,
                this.isOwnMessage(resolvedMsg, this.currentSession)
              );
            }
          }
        })
        .catch(() => {});
    }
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
