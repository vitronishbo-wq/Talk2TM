import {
  AccountVisibilityLevel,
  Activity,
  ActivityExpiryPreset,
  ActivityPrivateFeedback,
  ActivityProposalInput,
  ActivityType,
  ConnectionState,
  Conversation,
  ConversationInvite,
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
  ReferralMetricsSummary,
  ReportReason,
  ReportSourceType,
  Room,
  UserPrivacySettings,
  UserSession,
} from '../types';
import {
  ACTIVITY_DESCRIPTION_MAX_LENGTH,
  findActiveActivityForConversation,
  findActiveActivityWithPeer,
  toActivityMillis,
} from '../activities';
import {
  buildProfileIcebreakerSuggestions,
  mergeExplorableProfileTarget,
} from '../privacy';
import type { StorageAvailabilityResult } from '../media/photo';
import {
  getCachedCandidatePhotoUrl,
  getDatingMatchPartner,
  getOwnApprovedPhotoUrl,
  getOwnCachedPhotoUrl,
  getUnseenDatingMatches,
} from '../dating';
import {
  buildWhatsAppReferralShareUrl,
  computeConversionRatePercent,
  getPendingReferralCode,
} from '../referral';
import {
  AppSettings,
  normalizeNotificationSettings,
  normalizeSettingsLanguage,
  normalizeThemeMode,
} from '../config';
import {
  requestWebNotificationPermission,
} from '../notifications';
import { formatFullDateTime } from '../utils/sanitize';
import { Talk2TMLockScreen } from './lockscreen';
import { createMonogramAvatar, DatingPanel } from './dating-panel';
import { formatDatingActivityStatusLabel, formatDatingActivityTypeLabel } from './dating/renderers';
import { getPartnerLastRead } from '../firebase/firestore';
import { getLocalConversationsForUser } from '../storage/indexeddb';
import { PWAPromptBar } from './pwa-prompt';
import {
  type EmailPasswordlessWizardAuthInput,
  GoogleOnboardingWizard,
  type GoogleOnboardingWizardCallbacks,
} from './google-onboarding-wizard';
import { getActiveBuildVersion, loadReloadDraft, saveReloadDraft } from '../utils/build-info';
import { type SupportedLocale, t, TranslationKey } from '../i18n';
import {
  GooglePopupAuthResult,
  LocalIdentity,
  getAllLocalIdentities,
  validateUsername,
} from '../identity';
import {
  MediaEngineKind,
  MediaSignalingDocument,
  ProcessedMediaAsset,
  PROFILE_MICRO_MEDIA_MAX_BYTES,
  PROFILE_MICRO_MEDIA_MAX_DURATION_SEC,
  TransferProgressEvent,
  VaultManifestRecord,
} from '../media/engine';
import {
  formatBytesCompact,
  formatCaptureSourceLabel,
  MediaCaptureComposerModal,
  MediaVaultLightboxModal,
} from './media-exchange-modal';
import {
  AccountPickerModalDomRefs,
  BlockedDoneModalDomRefs,
  buildAccountPickerModalDom,
  buildBlockedDoneModalDom,
  buildReportModalDom,
  buildSettingsModalDom,
  buildShareSheetModalDom,
  populateAccountPickerListDom,
  populateReportReasonSelectDom,
  populateSettingsSelectsDom,
  ReportModalDomRefs,
  SettingsModalDomRefs,
  ShareSheetModalDomRefs,
  syncNotificationControlsDom,
} from './dom/modals-core';
import {
  buildCompleteRegistrationModalDom,
  buildEmailActivationGateModalDom,
  CompleteRegistrationModalDomRefs,
  EmailActivationGateModalDomRefs,
  updatePhonePreviewDom,
} from './dom/modals-onboarding';
import {
  buildPublicProfileModalDom,
  PublicProfileModalDomRefs,
  renderPublicProfileDrawerHeaderAndBio,
} from './dom/profile-drawer';
import {
  ActivityModalDomRefs,
  buildActivityProposalModalDom,
  formatDatetimeLocalValue,
  renderChatMissionCardDom,
} from './dom/activity-modal';
import {
  buildConnectViewDom,
  ConnectViewDomRefs,
  syncPrivacyDisclosurePlacementDom,
} from './dom/connect-builder';
import {
  buildChatViewDom,
  buildLiveNotificationPillDom,
  buildMessageRowDom,
  ChatViewDomRefs,
  createIncomingInviteCardDom,
  renderConversationsListDom,
  renderDeviceAccountsCardDom,
  renderIncomingMediaRequestsDom,
  renderVaultMediaRowDom,
  syncConversationTimeBoundariesDom,
} from './dom/chat-renderer';
import {
  buildOnboardingViewDom,
  buildPassEntryViewDom,
  buildRecoveryViewDom,
  buildReferralLandingViewDom,
  OnboardingViewDomRefs,
  PassEntryViewDomRefs,
  RecoveryViewDomRefs,
  ReferralLandingViewDomRefs,
} from './dom/entry-views';

export interface LiveNotificationPillOptions {
  key: string;
  kind: 'invite' | 'match' | 'message' | 'jit' | 'media_request' | 'media';
  title: string;
  subtitle: string;
  actionLabel: string;
  avatarName?: string;
  avatarSeed?: string;
  avatarPhotoUrl?: string | null;
  durationMs?: number;
  onAction: () => void | Promise<void>;
  onInspect?: () => void;
  onDismiss?: () => void;
}

export interface UIEvents {
  onUnlockByPin: (pin: string) => void;
  onCheckCustomPin?: (
    displayValue: string,
    inputSequence: string,
    selectedUid?: string | null
  ) => Promise<boolean>;
  onCheckPinAttemptBlocked?: () => { blocked: boolean; remainingMs: number } | null;
  onRecordFailedPinAttempt?: () => { blocked: boolean; remainingMs: number } | null;
  onOpenAdminCamera?: () => Promise<void> | void;
  onGoogleAuth?: () => Promise<void> | void;
  onRequestEmailLink?: (email: string) => Promise<{ email: string }>;
  onConfirmPendingEmailLink?: (email: string) => Promise<void>;
  onPwaInstalled?: () => void;
  onLockToCalculator: () => void;
  onSendMessage: (text: string) => void;
  onLoadOlder: () => void;
  onUpdateSettings: (settings: AppSettings) => void;
  onSelectLocale?: (locale: SupportedLocale) => void | Promise<void>;
  onDeleteMessagesLocally?: (messageIds: string[]) => void;
  onCreateIdentity?: (params: {
    username: string;
    phone: string;
    email: string;
    pin: string;
  }) => Promise<{
    talk2tmId: string;
    e164Phone: string;
    email: string;
    emailVerified: boolean;
  }>;
  onCheckEmailActivation?: (options?: { silent?: boolean }) => Promise<{ verified: boolean }>;
  onResendActivationEmail?: () => Promise<{ alreadyVerified: boolean; email: string }>;
  onCancelPendingActivation?: () => Promise<void>;
  onSendPasswordResetEmail?: (email: string) => Promise<{ email: string }>;
  onCompleteInAppPasswordReset?: (params: {
    oobCode: string;
    newPin: string;
  }) => Promise<void>;
  onChangeLocalPin?: (currentPin: string, newPin: string) => Promise<void>;
  onSendInvite?: (target: string | { mode: 'phone' | 'username'; value: string }) => Promise<string | void>;
  onInviteDirectoryPerson?: (person: PublicDirectoryEntry) => Promise<void>;
  onLoadPublicDirectory?: (cursorUpdatedAt?: string) => Promise<{
    entries: PublicDirectoryEntry[];
    hasMore: boolean;
    nextCursorUpdatedAt?: string;
    unavailable?: boolean;
  }>;
  onLoadAccountPrivacy?: () => Promise<UserPrivacySettings>;
  onSaveAccountPrivacy?: (privacy: Partial<UserPrivacySettings>) => Promise<UserPrivacySettings>;
  onDismissPendingDirectInvite?: () => void;
  onAcceptInvite?: (invite: ConversationInvite) => Promise<void>;
  onDeclineInvite?: (inviteId: string) => Promise<void>;
  onCancelInvite?: (inviteId: string) => Promise<void>;
  onOpenConversation?: (conversationId: string) => Promise<void>;
  onShowConnectHub?: () => void;
  onLoadDatingWorkspace?: () => Promise<{
    profile: DatingProfile | null;
    filters: DatingDiscoveryFilters;
    discovery: DatingDiscoveryResult | null;
    matches?: DatingMatch[];
    pendingPhotoUpload?: PendingPhotoUploadRecord | null;
    storageHealth?: StorageAvailabilityResult | null;
  }>;
  onSaveDatingProfile?: (
    input: DatingProfileInput,
    existingProfile?: DatingProfile | null
  ) => Promise<{
    profile: DatingProfile;
    discovery: DatingDiscoveryResult | null;
    pendingOfflineSync?: boolean;
  }>;
  onSetDatingVisibility?: (opts: { discoverable?: boolean; paused?: boolean }) => Promise<DatingProfile>;
  onDiscoverDating?: (
    filters: DatingDiscoveryFilters,
    cursorUpdatedAt?: string
  ) => Promise<DatingDiscoveryResult>;
  onEvaluateDatingProfile?: (targetUid: string, decision: DatingEvaluationDecision) => Promise<void>;
  onLikeDatingCandidate?: (candidate: DatingProfile) => Promise<DatingLikeResult>;
  onOpenDatingMatchChat?: (match: DatingMatch) => Promise<void>;
  onUnmatchDating?: (matchId: string) => Promise<void>;
  onMarkDatingMatchSeen?: (match: DatingMatch) => Promise<void>;
  onReportTarget?: (params: {
    targetUid: string;
    targetTalk2tmId?: string;
    targetDisplayName?: string;
    sourceType: ReportSourceType;
    channelId?: string;
    itemRefId?: string;
    reason: ReportReason;
    details?: string;
    evidenceSnapshot: string;
  }) => Promise<void>;
  onBlockUser?: (targetUid: string, targetName: string) => Promise<void>;
  onDeleteOwnAccount?: (currentPin: string) => Promise<void>;
  onUploadDatingPhoto?: (params: {
    blob: Blob;
    blurDataUrl?: string | null;
    existingProfile?: DatingProfile | null;
    expectedGeneration?: number;
    onProgress?: (percent: number) => void;
  }) => Promise<DatingProfile>;
  onRemoveDatingPhoto?: () => Promise<DatingProfile>;
  onTrackReferralShare?: (referralCode: string) => Promise<number>;
  onLoginWithIdentifier?: (params: {
    identifier: string;
    pin: string;
    rememberOnDevice: boolean;
  }) => Promise<void>;
  onSwitchDeviceAccount?: (uid: string) => Promise<void>;
  onForgetDeviceAccount?: (uid: string) => Promise<void>;
  onRequestAddAccount?: () => void;
  onFetchExplorableProfile?: (uid: string) => Promise<Partial<ExplorableProfileTarget> | null>;
  onInviteExplorableProfile?: (target: ExplorableProfileTarget) => Promise<void>;
  onLinkGoogleAccount?: () => Promise<{ googleEmail: string }>;
  onPrefillChatConversation?: (conversationId: string, draftText: string) => Promise<void>;
  onRequestPreMatchMedia?: (params: {
    peerUid: string;
    kind: MediaEngineKind;
    viewOnce?: boolean;
  }) => Promise<void>;
  onRespondPreMatchRequest?: (params: {
    requestDoc: MediaSignalingDocument;
    asset: ProcessedMediaAsset;
    viewOnce: boolean;
    signal: AbortSignal;
    onProgress: (ev: TransferProgressEvent) => void;
  }) => Promise<void>;
  onDeclinePreMatchRequest?: (transferId: string) => Promise<void>;
  onRespondVoiceWithOwnIntro?: (params: {
    requestDoc: MediaSignalingDocument;
    viewOnce?: boolean;
    signal?: AbortSignal;
    onProgress?: (ev: TransferProgressEvent) => void;
  }) => Promise<boolean>;
  onSendChatMedia?: (params: {
    conversationId: string;
    peerUid: string;
    asset: ProcessedMediaAsset;
    viewOnce: boolean;
    signal: AbortSignal;
    onProgress: (ev: TransferProgressEvent) => void;
  }) => Promise<void>;
  onLoadPeerPreMatchMedia?: (peerUid: string) => Promise<VaultManifestRecord[]>;
  onLoadChatMedia?: (conversationId: string) => Promise<VaultManifestRecord[]>;
  onOpenVaultMedia?: (
    transferId: string,
    consumeViewOnce: boolean
  ) => Promise<{ blob: Blob; manifest: VaultManifestRecord }>;
  onDeleteVaultMedia?: (transferId: string) => Promise<void>;
  onLoadOwnProfileIntro?: () => Promise<VaultManifestRecord | null>;
  onSaveOwnProfileIntro?: (asset: ProcessedMediaAsset) => Promise<VaultManifestRecord>;
  onDeleteOwnProfileIntro?: () => Promise<void>;
  onCreateActivityProposal?: (input: ActivityProposalInput) => Promise<Activity>;
  onConfirmActivityProposal?: (
    activityId: string,
    decision?: 'accepted' | 'declined'
  ) => Promise<Activity>;
  onProposeActivityAlternative?: (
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
  ) => Promise<Activity>;
  onCancelActivityProposal?: (activityId: string) => Promise<Activity>;
  onVerifyActivityCheckIn?: (activityId: string, code: string) => Promise<Activity>;
  onSubmitActivityPrivateFeedback?: (
    activityId: string,
    input: { attended: boolean; aligned: boolean }
  ) => Promise<ActivityPrivateFeedback>;
}

export class ChatUI {
  private container: HTMLElement;
  private events: UIEvents;
  private settings: AppSettings;

  private lockScreen!: Talk2TMLockScreen;
  private pwaPromptBar!: PWAPromptBar;
  private googleOnboardingWizard?: GoogleOnboardingWizard;
  private lastConnectionState: ConnectionState = 'conectando';
  private isEphemeralActive = false;

  // Elementos Estruturais
  private appWrapper!: HTMLElement;
  private headerEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private roomInfoEl!: HTMLElement;
  private mainEl!: HTMLElement;
  private settingsBtnEl!: HTMLButtonElement;
  private headerBackBtnEl!: HTMLButtonElement;
  private lockAppBtnEl!: HTMLButtonElement;
  private connectionsBtnEl!: HTMLButtonElement;

  // Vistas base (construídas no arranque)
  private passRefs!: PassEntryViewDomRefs;
  private landingRefs!: ReferralLandingViewDomRefs;
  private onboardingRefs!: OnboardingViewDomRefs;
  private recoveryRefs!: RecoveryViewDomRefs;
  private connectRefs!: ConnectViewDomRefs;
  private chatRefs!: ChatViewDomRefs;
  private datingPanel!: DatingPanel;

  private activeReferralInvite: {
    code?: string;
    referrerDisplayName?: string;
    targetUsername?: string;
  } | null = null;
  private pendingActivationEmail = '';
  private activeOobCode: string | null = null;
  private activeOobEmail: string | null = null;

  private hubNavHistory: Array<'discover' | 'matches' | 'connections' | 'account'> = [];
  private activeConnectSubtab: 'chats' | 'invites' = 'chats';
  private chatSearchQuery = '';
  private activeChatConvId: string | null = null;
  private activeHubDest: 'discover' | 'matches' | 'connections' | 'account' = 'discover';
  private lastDatingUid: string | null = null;
  private unseenDatingMatchCount = 0;
  private lastDatingMatches: DatingMatch[] = [];

  private isDeleteConfirmPending = false;
  private deleteConfirmTimerId: ReturnType<typeof setTimeout> | null = null;
  private directProfileUrl: string | null = null;
  private lastReferralSummary: ReferralMetricsSummary | null = null;
  private publicDirHasMore = false;
  private publicDirNextCursor?: string;
  private publicDirLoading = false;
  private pendingDirectInviteUsername: string | null = null;
  private inviteMode: 'username' | 'phone' = 'username';

  private incomingMediaRequests: MediaSignalingDocument[] = [];
  private pendingMediaRequestsSent: Set<string> = new Set();
  private hasSavedVoiceIntro = false;
  private outgoingTargetNameCache: Map<string, string> = new Map();
  private removeConfirmUid: string | null = null;
  private removeConfirmTimerId: ReturnType<typeof setTimeout> | null = null;
  private lastHubData: {
    incoming: ConversationInvite[];
    outgoing: ConversationInvite[];
    conversations: Conversation[];
  } | null = null;

  private mediaComposerModal!: MediaCaptureComposerModal;
  private mediaLightboxModal!: MediaVaultLightboxModal;
  private renderedVaultMedia: Map<string, VaultManifestRecord> = new Map();
  private chatMediaTransferProgress: Map<string, TransferProgressEvent> = new Map();

  private activities: Activity[] = [];
  private pendingCancelActivityId: string | null = null;
  private pendingCancelActivityTimerId: ReturnType<typeof setTimeout> | null = null;
  private activityModalState: {
    mode: 'create' | 'edit';
    activity?: Activity;
    peerUid?: string;
    conversationId?: string | null;
    matchId?: string | null;
    defaultCity?: string;
  } | null = null;

  private currentChatPartnerUid: string | null = null;
  private currentChatPartnerName = '';
  private isChatBlocked = false;

  // Modo de seleção de mensagens
  private isSelectionMode = false;
  private selectedMessageIds: Set<string> = new Set();
  private isConfirmPending = false;
  private confirmTimerId: ReturnType<typeof setTimeout> | null = null;

  // Modais pós-desbloqueio (PERF-001-F07: construídos sob demanda no primeiro acesso)
  private settingsModalRefs?: SettingsModalDomRefs;
  private reportModalRefs?: ReportModalDomRefs;
  private shareSheetModalRefs?: ShareSheetModalDomRefs;
  private blockedDoneModalRefs?: BlockedDoneModalDomRefs;
  private accountPickerModalRefs?: AccountPickerModalDomRefs;
  private publicProfileModalRefs?: PublicProfileModalDomRefs;
  private emailGateModalRefs?: EmailActivationGateModalDomRefs;
  private regModalRefs?: CompleteRegistrationModalDomRefs;
  private activityModalRefs?: ActivityModalDomRefs;

  private isPublicProfileMoreOpen = false;
  private isPublicProfileBlockConfirmPending = false;
  private publicProfileBlockConfirmTimerId: ReturnType<typeof setTimeout> | null = null;
  private activeProfileTarget: ExplorableProfileTarget | null = null;
  private activeProfileFetchNonce = 0;
  private profileContextNonce = 0;
  private isProfilePhotoExpanded = false;

  private emailGateEmail = '';
  private emailGateFocusHandler: (() => void) | null = null;
  private emailGateCheckInFlight = false;
  private regActiveSession: UserSession | null = null;

  private activeReportContext: {
    targetUid: string;
    targetTalk2tmId?: string;
    targetDisplayName?: string;
    sourceType: ReportSourceType;
    channelId?: string;
    itemRefId?: string;
    evidenceSnapshot: string;
  } | null = null;
  private lastBlockedName = '';
  private accountPickerOnCancel: (() => void) | null = null;

  private renderedMessageIds: Set<string> = new Set();
  private renderedMessages: Map<string, { msg: Message; isSelf: boolean }> = new Map();
  private selfPhotoOverrideByUid: Map<string, string | null> = new Map();
  private currentRoom: Room | null = null;
  private currentSession: UserSession | null = null;
  private livePillEl: HTMLElement | null = null;
  private livePillKey: string | null = null;
  private livePillTimerId: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement, settings: AppSettings, events: UIEvents) {
    this.container = container;
    this.settings = settings;
    this.events = events;
    this.buildBaseDOM();
    this.setupAntiMediaGuards();
  }

  private buildBaseDOM(): void {
    while (this.container.firstChild) {
      this.container.removeChild(this.container.firstChild);
    }

    this.appWrapper = document.createElement('div');
    this.appWrapper.id = 'talk2tm-app';
    this.appWrapper.className = 'talk2tm-shell';

    this.pwaPromptBar = new PWAPromptBar(this.appWrapper, {
      onInstalled: () => {
        this.events.onPwaInstalled?.();
      },
    });

    this.lockScreen = new Talk2TMLockScreen(this.appWrapper, {
      onCheckCustomPin: this.events.onCheckCustomPin,
      onLoginWithIdentifier: this.events.onLoginWithIdentifier,
      onCheckPinAttemptBlocked: this.events.onCheckPinAttemptBlocked,
      onRecordFailedPinAttempt: this.events.onRecordFailedPinAttempt,
      onOpenOnboarding: () => {
        this.showOnboardingView();
      },
      onOpenRecovery: () => {
        this.showRecoveryView();
      },
      onOpenAdminCamera: () => this.events.onOpenAdminCamera?.(),
      onGoogleAuth: this.events.onGoogleAuth,
      onRequestEmailLink: this.events.onRequestEmailLink,
      onConfirmPendingEmailLink: this.events.onConfirmPendingEmailLink,
      onSelectLocale: (locale) => {
        this.settings = { ...this.settings, language: locale };
        return this.events.onSelectLocale?.(locale);
      },
      resolveAccountPhoto: (uid) => this.resolveAccountAvatarPhoto(uid),
      extractError: (err) => this.extractReadableError(err),
    });

    this.buildHeaderDOM();

    this.mainEl = document.createElement('main');
    this.mainEl.className = 'ttm-main';

    this.passRefs = buildPassEntryViewDom({
      onUnlockByPin: (pin) => this.events.onUnlockByPin(pin),
      onShowOnboarding: () => this.showOnboardingView(),
      onShowRecovery: () => this.showRecoveryView(),
      onShowLogin: () => this.showLoginView(),
      onLockToCalculator: () => this.events.onLockToCalculator(),
    });

    this.landingRefs = buildReferralLandingViewDom({
      onAcceptCta: () => this.showOnboardingView(),
      onAlreadyMember: () => this.showLockView(),
    });

    this.onboardingRefs = buildOnboardingViewDom({
      getPendingActivationEmail: () => this.pendingActivationEmail,
      onCreateIdentity: this.events.onCreateIdentity,
      onCheckEmailActivation: this.events.onCheckEmailActivation,
      onResendActivationEmail: this.events.onResendActivationEmail,
      onCancelPendingActivation: this.events.onCancelPendingActivation,
      onReturnToEntry: () => this.returnToEntryScreen(),
      extractError: (err) => this.extractReadableError(err),
    });

    this.recoveryRefs = buildRecoveryViewDom({
      getActiveOobCode: () => this.activeOobCode,
      clearActiveOob: () => {
        this.activeOobCode = null;
        this.activeOobEmail = null;
      },
      onSendPasswordResetEmail: this.events.onSendPasswordResetEmail,
      onCompleteInAppPasswordReset: this.events.onCompleteInAppPasswordReset,
      onReturnToEntry: () => this.returnToEntryScreen(),
      extractError: (err) => this.extractReadableError(err),
    });

    this.buildDatingPanelInstance();

    this.connectRefs = buildConnectViewDom({
      datingRootEl: this.datingPanel.rootEl,
      formatBuildVersionText: () => this.formatBuildVersionText(),
      onSetDestination: (dest) => this.setHubDestination(dest),
      onSetConnectSubtab: (tab) => this.setConnectSubtab(tab),
      onOpenProfileEditor: () => this.datingPanel.openProfileEditor(),
      onShowCompleteRegistration: () => {
        if (this.currentSession) {
          this.showCompleteRegistrationModal(this.currentSession);
        }
      },
      getCurrentSession: () => this.currentSession,
      getInviteMode: () => this.inviteMode,
      onSetInviteMode: (mode) => this.setInviteSearchMode(mode),
      getPendingDirectInviteUsername: () => this.pendingDirectInviteUsername,
      onClearPendingDirectInvite: () => {
        this.setPendingDirectInviteUsername(null);
        this.events.onDismissPendingDirectInvite?.();
      },
      onSubmitDirectUsernameInvite: (username) => this.submitDirectUsernameInvite(username),
      onSendInvite: this.events.onSendInvite,
      onChangeLocalPin: this.events.onChangeLocalPin,
      onDeleteOwnAccount: this.events.onDeleteOwnAccount,
      getIsDeleteConfirmPending: () => this.isDeleteConfirmPending,
      onRequestDeleteConfirm: () => {
        this.isDeleteConfirmPending = true;
        this.connectRefs.connectDeleteSubmitBtnEl.classList.add('is-confirming');
        this.connectRefs.connectDeleteSubmitBtnEl.textContent = t('safety.deleteAccountConfirmBtn');
        if (this.deleteConfirmTimerId) clearTimeout(this.deleteConfirmTimerId);
        this.deleteConfirmTimerId = setTimeout(() => {
          this.resetDeleteAccountConfirmState();
        }, 4000);
      },
      onClearDeleteConfirm: () => {
        if (this.deleteConfirmTimerId) {
          clearTimeout(this.deleteConfirmTimerId);
          this.deleteConfirmTimerId = null;
        }
        this.isDeleteConfirmPending = false;
      },
      onResetDeleteAccountConfirm: () => this.resetDeleteAccountConfirmState(),
      onChatSearchInput: (query) => {
        this.chatSearchQuery = query;
        this.renderConversationsList();
      },
      getLastReferralSummary: () => this.lastReferralSummary,
      onTrackReferralShare: this.events.onTrackReferralShare,
      onUpdateReferralSummary: (next) => this.updateReferralMetrics(next),
      getDirectProfileUrl: () => this.directProfileUrl,
      onSaveAccountPrivacy: this.events.onSaveAccountPrivacy,
      onRequestAddAccount: this.events.onRequestAddAccount,
      onShowTemporaryNotice: (text) => this.showTemporaryNotice(text),
      onShowConnectFeedback: (text, isError) => this.showConnectFeedback(text, isError),
      setInlineFeedback: (el, text, isError) => this.setInlineFeedback(el, text, isError),
      extractError: (err) => this.extractReadableError(err),
      onRegBannerDismissed: () => {
        // Banner dismissal tracked in UI state
      },
    });

    this.chatRefs = buildChatViewDom({
      getIsSelectionMode: () => this.isSelectionMode,
      getRenderedMessageCount: () => this.renderedMessageIds.size,
      onLoadOlder: () => this.events.onLoadOlder(),
      onExitSelectionMode: () => this.exitSelectionMode(),
      onSelectAllMessages: () => {
        if (this.renderedMessageIds.size === 0) {
          this.showTemporaryNotice(t('chat.noMessages'));
          return;
        }
        this.selectAllMessages();
      },
      onToggleSelectAll: () => this.toggleSelectAll(),
      onDeleteSelectedClick: () => this.handleDeleteBtnClick(),
      onOpenProposeActivity: () => {
        if (!this.currentSession?.conversationId || !this.currentChatPartnerUid || this.isChatBlocked) return;
        const myUid = this.currentSession.userId;
        const existing = findActiveActivityForConversation(
          this.activities,
          myUid,
          this.currentSession.conversationId,
          this.currentChatPartnerUid
        );
        if (existing && (existing.status === 'open' || existing.status === 'modified' || existing.status === 'confirmed')) {
          this.openActivityProposalModal({ mode: 'edit', activity: existing });
        } else {
          const activeMatch = this.findActiveMatchForPeer(this.currentChatPartnerUid);
          this.openActivityProposalModal({
            mode: 'create',
            peerUid: this.currentChatPartnerUid,
            conversationId: this.currentSession.conversationId,
            matchId: activeMatch?.matchId || null,
          });
        }
      },
      onOpenChatMediaComposer: () => {
        if (
          this.isChatBlocked ||
          !this.currentSession?.talk2tmId ||
          !this.currentSession?.conversationId ||
          !this.currentChatPartnerUid ||
          !this.events.onSendChatMedia
        ) {
          return;
        }
        const convId = this.currentSession.conversationId;
        const peerUid = this.currentChatPartnerUid;
        this.mediaComposerModal.open({
          context: 'chat',
          targetName: this.currentChatPartnerName || t('connect.defaultContact'),
          initialMode: 'photo',
          allowViewOnce: true,
          onSend: async ({ asset, viewOnce, signal, onProgress }) => {
            await this.events.onSendChatMedia!({
              conversationId: convId,
              peerUid,
              asset,
              viewOnce,
              signal,
              onProgress,
            });
          },
        });
      },
      onPersistDraft: () => this.persistUnsentDraftBeforeReload(),
      onSendMessage: (text) => this.events.onSendMessage(text),
    });
    this.updateInactivityBadge();

    this.mainEl.appendChild(this.passRefs.viewEl);
    this.mainEl.appendChild(this.landingRefs.viewEl);
    this.mainEl.appendChild(this.onboardingRefs.viewEl);
    this.mainEl.appendChild(this.recoveryRefs.viewEl);
    this.mainEl.appendChild(this.connectRefs.connectViewEl);
    this.mainEl.appendChild(this.chatRefs.chatViewEl);
    this.appWrapper.appendChild(this.mainEl);

    this.mediaComposerModal = new MediaCaptureComposerModal(this.appWrapper);
    this.mediaLightboxModal = new MediaVaultLightboxModal(this.appWrapper);

    this.container.appendChild(this.appWrapper);
    this.showLockView();
  }

  private buildHeaderDOM(): void {
    this.headerEl = document.createElement('header');
    this.headerEl.id = 'chat-header';
    this.headerEl.className = 'ttm-header';
    this.headerEl.style.display = 'none';

    const brandEl = document.createElement('div');
    brandEl.className = 'ttm-brand';
    const brandMark = document.createElement('span');
    brandMark.className = 'ttm-brand-mark';
    brandMark.setAttribute('aria-hidden', 'true');
    brandMark.innerHTML =
      '<svg viewBox="0 0 28 24" width="22" height="19" fill="none" aria-hidden="true">' +
      '<defs><linearGradient id="ttmBrandGrad" x1="2" y1="2" x2="26" y2="22" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0%" stop-color="#fb7185"/><stop offset="55%" stop-color="#f43f5e"/><stop offset="100%" stop-color="#db2777"/>' +
      '</linearGradient></defs>' +
      '<path d="M10.4 20.4l-1.15-1.05C5.1 15.6 2.4 13.14 2.4 9.95 2.4 7.36 4.42 5.35 7 5.35c1.48 0 2.9.7 3.82 1.82' +
      '" stroke="url(#ttmBrandGrad)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M17.2 19.6l-.98-.9C12.7 15.5 10.4 13.4 10.4 10.55c0-2.28 1.78-4.05 4.05-4.05 1.28 0 2.5.6 3.3 1.56.8-.96 2.02-1.56 3.3-1.56 2.27 0 4.05 1.77 4.05 4.05 0 2.85-2.3 4.95-5.82 8.15l-2.08 1.9z"' +
      ' stroke="url(#ttmBrandGrad)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>';
    const brandTitle = document.createElement('strong');
    brandTitle.textContent = 'Talk2TM';
    brandEl.appendChild(brandMark);
    brandEl.appendChild(brandTitle);

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'ttm-status';
    this.statusEl.setAttribute('data-state', 'conectando');
    const initialNetTitle = t('chat.networkTitle', { state: t('chat.netState.connecting') });
    this.statusEl.setAttribute('title', initialNetTitle);
    this.statusEl.setAttribute('aria-label', initialNetTitle);
    this.statusEl.innerHTML = this.getNetworkIconSvg();

    this.headerBackBtnEl = document.createElement('button');
    this.headerBackBtnEl.type = 'button';
    this.headerBackBtnEl.className = 'ttm-btn ttm-btn-def ttm-btn-icon ttm-btn-back';
    this.headerBackBtnEl.innerHTML = this.getBackArrowIconSvg();
    this.headerBackBtnEl.title = t('common.back');
    this.headerBackBtnEl.setAttribute('aria-label', t('common.back'));
    this.headerBackBtnEl.addEventListener('click', () => {
      this.handleHeaderBackNavigation();
    });

    const headerActions = document.createElement('div');
    headerActions.className = 'ttm-header-actions';

    this.connectionsBtnEl = document.createElement('button');
    this.connectionsBtnEl.type = 'button';
    this.connectionsBtnEl.className = 'ttm-btn ttm-btn-def';
    this.connectionsBtnEl.textContent = t('chat.connectionsBtn');
    this.connectionsBtnEl.title = t('chat.connectionsTitle');
    this.connectionsBtnEl.style.display = 'none';
    this.connectionsBtnEl.addEventListener('click', () => {
      this.events.onShowConnectHub?.();
    });

    this.settingsBtnEl = document.createElement('button');
    this.settingsBtnEl.type = 'button';
    this.settingsBtnEl.className = 'ttm-btn ttm-btn-def ttm-btn-icon';
    this.settingsBtnEl.innerHTML = this.getSettingsIconSvg();
    this.settingsBtnEl.title = t('chat.settingsTitle');
    this.settingsBtnEl.setAttribute('aria-label', t('chat.settingsBtn'));
    this.settingsBtnEl.addEventListener('click', () => {
      this.openSettingsModal();
    });

    this.lockAppBtnEl = document.createElement('button');
    this.lockAppBtnEl.type = 'button';
    this.lockAppBtnEl.className = 'ttm-btn ttm-btn-def ttm-btn-icon ttm-btn-padlock';
    this.lockAppBtnEl.innerHTML = this.getPadlockIconSvg();
    this.lockAppBtnEl.title = t('chat.lockDefaultTitle');
    this.lockAppBtnEl.setAttribute('aria-label', t('chat.lockDefaultTitle'));
    this.lockAppBtnEl.addEventListener('click', () => {
      this.events.onLockToCalculator();
    });

    headerActions.appendChild(this.connectionsBtnEl);
    headerActions.appendChild(this.settingsBtnEl);
    headerActions.appendChild(this.lockAppBtnEl);

    const headerTopRow = document.createElement('div');
    headerTopRow.className = 'ttm-header-row';
    headerTopRow.appendChild(this.headerBackBtnEl);
    headerTopRow.appendChild(brandEl);
    headerTopRow.appendChild(this.statusEl);
    headerTopRow.appendChild(headerActions);

    this.roomInfoEl = document.createElement('div');
    this.roomInfoEl.className = 'ttm-room-info';
    this.roomInfoEl.textContent = '';

    this.headerEl.appendChild(headerTopRow);
    this.headerEl.appendChild(this.roomInfoEl);
    this.appWrapper.appendChild(this.headerEl);
  }

  private buildDatingPanelInstance(): void {
    this.datingPanel = new DatingPanel({
      onLoadWorkspace: this.events.onLoadDatingWorkspace,
      onSaveProfile: this.events.onSaveDatingProfile,
      onSetVisibility: this.events.onSetDatingVisibility,
      onDiscover: this.events.onDiscoverDating,
      onEvaluate: this.events.onEvaluateDatingProfile,
      onLike: this.events.onLikeDatingCandidate,
      onOpenMatchChat: this.events.onOpenDatingMatchChat,
      onPrefillMatchIcebreaker: this.events.onPrefillChatConversation
        ? async (match, draftText) => {
            await this.events.onPrefillChatConversation?.(match.conversationId, draftText);
          }
        : undefined,
      onUnmatch: this.events.onUnmatchDating,
      onMarkMatchSeen: this.events.onMarkDatingMatchSeen,
      onUploadPhoto: this.events.onUploadDatingPhoto,
      onRemovePhoto: this.events.onRemoveDatingPhoto,
      onSelfPhotoChanged: (uid, photoUrl) => {
        this.refreshAccountAvatars(uid, photoUrl);
      },
      onShareInvite: () => {
        void this.handleDatingShareInvite();
      },
      onReportCandidate: (candidate) => {
        this.openReportModal({
          targetUid: candidate.uid,
          targetTalk2tmId: candidate.talk2tmId,
          targetDisplayName: candidate.displayName,
          sourceType: 'dating_profile',
          itemRefId: candidate.uid,
          evidenceSnapshot: `${candidate.displayName} (${candidate.age}, ${candidate.city}): ${candidate.bio}`,
        });
      },
      onReportMatch: (match) => {
        const myUid = this.currentSession?.userId || '';
        const partner = getDatingMatchPartner(match, myUid);
        this.openReportModal({
          targetUid: partner.uid,
          targetTalk2tmId: partner.talk2tmId,
          targetDisplayName: partner.displayName,
          sourceType: 'dating_match',
          channelId: match.conversationId,
          itemRefId: match.matchId,
          evidenceSnapshot: `Match ${match.matchId} (${partner.displayName || partner.uid})`,
        });
      },
      onBlockUser: async (targetUid, targetName) => {
        if (!this.events.onBlockUser) return;
        await this.events.onBlockUser(targetUid, targetName);
        this.openBlockedDoneModal(targetName);
      },
      onInspectDiscoveryItem: (item) => {
        this.openUniversalProfileSheet({
          uid: item.uid,
          talk2tmId: item.talk2tmId,
          displayName: item.displayName,
          username: item.username,
          photoUrl: item.photoUrl || null,
          age: item.age,
          gender: item.gender,
          countryCode: item.countryCode,
          city: item.city,
          intent: item.intent,
          bio: item.bio,
          interests: item.interests,
          prompts: item.prompts,
          moodTag: item.moodTag ?? null,
          moodExpiresAt: item.moodExpiresAt ?? null,
          publicNote: item.publicNote,
          recentActivityLabel: item.recentActivityLabel || null,
          source: item.source,
          datingLoaded: Boolean(item.datingCandidate),
          publicLoaded: Boolean(item.directoryEntry),
        });
      },
      onLoadMoreDirectory: () => {
        void this.loadMorePublicDirectory();
      },
      onInspectMatchPartner: (match) => {
        const myUid = this.currentSession?.userId || '';
        const partner = getDatingMatchPartner(match, myUid);
        if (!partner.uid) return;
        this.openUniversalProfileSheet({
          uid: partner.uid,
          talk2tmId: partner.talk2tmId,
          displayName: partner.displayName || t('connect.defaultContact'),
          photoUrl: getCachedCandidatePhotoUrl(partner.uid) || null,
          matchId: match.matchId,
          conversationId: match.conversationId,
          source: 'match',
        });
      },
      onConfirmActivity: async (activityId) => {
        if (!this.events.onConfirmActivityProposal) return;
        await this.events.onConfirmActivityProposal(activityId, 'accepted');
        this.showTemporaryNotice(t('activities.confirmedNotice'));
      },
      onOpenActivityChat: async (activity) => {
        if (activity.conversationId && this.events.onOpenConversation) {
          await this.events.onOpenConversation(activity.conversationId);
        }
      },
      onProposeActivityForMatch: (match) => {
        const myUid = this.currentSession?.userId || '';
        const partner = getDatingMatchPartner(match, myUid);
        this.openActivityProposalModal({
          mode: 'create',
          peerUid: partner.uid,
          conversationId: match.conversationId,
          matchId: match.matchId,
        });
      },
      onRequestVoiceIntroForMatch: async (match) => {
        if (!this.events.onRequestPreMatchMedia) return;
        const myUid = this.currentSession?.userId || '';
        const partner = getDatingMatchPartner(match, myUid);
        const reqKey = `${partner.uid}:audio`;
        if (this.pendingMediaRequestsSent.has(reqKey)) {
          this.showTemporaryNotice(t('media.requestedBadge'));
          return;
        }
        await this.events.onRequestPreMatchMedia({
          peerUid: partner.uid,
          kind: 'audio',
          viewOnce: false,
        });
        this.pendingMediaRequestsSent.add(reqKey);
        this.showTemporaryNotice(t('media.requestSentNotice'));
      },
      onOpenActivitiesHub: () => {
        this.setHubDestination('matches');
      },
      onLoadOwnProfileIntro: async () => {
        if (!this.events.onLoadOwnProfileIntro) return null;
        const loaded = await Promise.race<VaultManifestRecord | null>([
          this.events.onLoadOwnProfileIntro().catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
        ]);
        this.hasSavedVoiceIntro = loaded?.kind === 'audio';
        return loaded;
      },
      onRecordOwnProfileIntro: (kind) => {
        this.openProfileIntroComposer(kind);
      },
      onPlayOwnProfileIntro: (manifest) => {
        this.openVaultMediaLightbox(
          manifest,
          this.currentSession?.displayName || t('connect.defaultName'),
          false
        );
      },
      onDeleteOwnProfileIntro: async () => {
        await this.events.onDeleteOwnProfileIntro?.();
        this.hasSavedVoiceIntro = false;
        this.renderIncomingMediaRequests();
      },
    });
    this.datingPanel.rootEl.style.display = 'flex';
  }

  // ====================================================================
  // LAZY MODAL INSTANTIATION (PERF-001-F07)
  // ====================================================================

  private ensureSettingsModal(): SettingsModalDomRefs {
    if (this.settingsModalRefs) return this.settingsModalRefs;
    this.settingsModalRefs = buildSettingsModalDom({
      getSettings: () => this.settings,
      formatBuildVersionText: () => this.formatBuildVersionText(),
      onRequestPushPermission: () => this.handleRequestPushPermissionClick(),
      onSyncNotificationControls: () => this.syncNotificationControlsUI(),
      onSave: (nextSettings) => {
        this.settings = nextSettings;
        this.events.onUpdateSettings(this.settings);
        this.updateInactivityBadge();
        this.closeSettingsModal();
        this.showTemporaryNotice(t('settings.updated'));
      },
      onClose: () => this.closeSettingsModal(),
    });
    this.appWrapper.appendChild(this.settingsModalRefs.modalEl);
    return this.settingsModalRefs;
  }

  private ensureReportModal(): ReportModalDomRefs {
    if (this.reportModalRefs) return this.reportModalRefs;
    this.reportModalRefs = buildReportModalDom({
      onSubmit: async (reason, details) => {
        const ctx = this.activeReportContext;
        const refs = this.reportModalRefs;
        if (!ctx || !this.events.onReportTarget || !refs) return;
        refs.errorEl.textContent = '';
        refs.submitBtnEl.disabled = true;
        refs.submitBtnEl.textContent = t('safety.reportSubmittingBtn');
        try {
          await this.events.onReportTarget({
            ...ctx,
            reason,
            details,
          });
          this.closeReportModal();
          this.showTemporaryNotice(t('safety.reportSentNotice'));
        } catch (err) {
          refs.errorEl.textContent = this.extractReadableError(err);
        } finally {
          refs.submitBtnEl.disabled = false;
          refs.submitBtnEl.textContent = t('safety.reportSubmitBtn');
        }
      },
      onClose: () => this.closeReportModal(),
    });
    this.appWrapper.appendChild(this.reportModalRefs.modalEl);
    return this.reportModalRefs;
  }

  private ensureShareSheetModal(): ShareSheetModalDomRefs {
    if (this.shareSheetModalRefs) return this.shareSheetModalRefs;
    this.shareSheetModalRefs = buildShareSheetModalDom({
      getInviteUrl: () => this.lastReferralSummary?.inviteUrl,
      onTrackShare: () => this.trackShareAction(),
      onShowCopiedNotice: () => this.showTemporaryNotice(t('referral.linkCopied')),
    });
    this.appWrapper.appendChild(this.shareSheetModalRefs.modalEl);
    return this.shareSheetModalRefs;
  }

  private ensureBlockedDoneModal(): BlockedDoneModalDomRefs {
    if (this.blockedDoneModalRefs) return this.blockedDoneModalRefs;
    this.blockedDoneModalRefs = buildBlockedDoneModalDom();
    this.appWrapper.appendChild(this.blockedDoneModalRefs.modalEl);
    return this.blockedDoneModalRefs;
  }

  private ensureAccountPickerModal(): AccountPickerModalDomRefs {
    if (this.accountPickerModalRefs) return this.accountPickerModalRefs;
    this.accountPickerModalRefs = buildAccountPickerModalDom({
      onCancel: () => {
        const onCancel = this.accountPickerOnCancel;
        this.closeAccountPickerModal();
        onCancel?.();
      },
    });
    this.appWrapper.appendChild(this.accountPickerModalRefs.modalEl);
    return this.accountPickerModalRefs;
  }

  private ensureEmailActivationGateModal(): EmailActivationGateModalDomRefs {
    if (this.emailGateModalRefs) return this.emailGateModalRefs;
    this.emailGateModalRefs = buildEmailActivationGateModalDom({
      onCheckActivation: async () => {
        const refs = this.emailGateModalRefs;
        if (!refs || !this.events.onCheckEmailActivation || this.emailGateCheckInFlight) return;
        this.emailGateCheckInFlight = true;
        refs.feedbackEl.textContent = '';
        refs.feedbackEl.classList.remove('is-valid', 'is-invalid');
        refs.checkBtnEl.disabled = true;
        refs.checkBtnEl.textContent = t('activation.checkingBtn');
        try {
          const res = await this.events.onCheckEmailActivation({ silent: false });
          if (!res.verified) {
            refs.feedbackEl.textContent = t('activation.notYetConfirmed');
            refs.feedbackEl.classList.add('is-invalid');
          }
        } catch (err) {
          refs.feedbackEl.textContent = this.extractReadableError(err);
          refs.feedbackEl.classList.add('is-invalid');
        } finally {
          this.emailGateCheckInFlight = false;
          refs.checkBtnEl.disabled = false;
          refs.checkBtnEl.textContent = t('activation.checkBtn');
        }
      },
      onResendActivation: async () => {
        const refs = this.emailGateModalRefs;
        if (!refs || !this.events.onResendActivationEmail) return;
        refs.feedbackEl.textContent = '';
        refs.feedbackEl.classList.remove('is-valid', 'is-invalid');
        refs.resendBtnEl.disabled = true;
        refs.resendBtnEl.textContent = t('activation.resendingBtn');
        try {
          const res = await this.events.onResendActivationEmail();
          if (!res.alreadyVerified) {
            refs.feedbackEl.textContent = t('activation.resentNotice', {
              email: res.email || this.emailGateEmail,
            });
            refs.feedbackEl.classList.add('is-valid');
          }
        } catch (err) {
          refs.feedbackEl.textContent = this.extractReadableError(err);
          refs.feedbackEl.classList.add('is-invalid');
        } finally {
          refs.resendBtnEl.disabled = false;
          refs.resendBtnEl.textContent = t('activation.resendBtn');
        }
      },
      onCancelPendingActivation: () => this.events.onCancelPendingActivation?.(),
    });
    this.appWrapper.appendChild(this.emailGateModalRefs.modalEl);
    return this.emailGateModalRefs;
  }

  private ensureCompleteRegistrationModal(): CompleteRegistrationModalDomRefs {
    if (this.regModalRefs) return this.regModalRefs;
    this.regModalRefs = buildCompleteRegistrationModalDom({
      onLinkGoogleAccount: async () => {
        const refs = this.regModalRefs;
        if (!refs || !this.events.onLinkGoogleAccount) return;
        refs.errorEl.textContent = '';
        refs.googleBtnEl.disabled = true;
        refs.googleBtnTextEl.textContent = t('reg.googleLinkingBtn');
        try {
          const res = await this.events.onLinkGoogleAccount();
          const activeSess = this.regActiveSession || this.currentSession;
          if (activeSess) {
            activeSess.googleLinked = true;
            activeSess.googleEmail = res.googleEmail;
          }
          refs.googleStatusEl.textContent = t('reg.googleLinkedStatus', {
            email: res.googleEmail || 'Google',
          });
          refs.googleStatusEl.style.display = 'block';
          refs.googleBtnEl.style.display = 'none';
          if (!refs.emailInput.value.trim() && res.googleEmail) {
            refs.emailInput.value = res.googleEmail;
          }
          this.showTemporaryNotice(
            t('reg.googleLinkedNotice', { email: res.googleEmail || 'Google' })
          );
        } catch (err) {
          refs.errorEl.textContent = this.extractReadableError(err);
          refs.googleBtnEl.disabled = false;
          refs.googleBtnTextEl.textContent = t('reg.googleLinkBtn');
        }
      },
      onClose: () => this.closeCompleteRegistrationModal(),
    });
    this.appWrapper.appendChild(this.regModalRefs.modalEl);
    return this.regModalRefs;
  }

  private ensurePublicProfileModal(): PublicProfileModalDomRefs {
    if (this.publicProfileModalRefs) return this.publicProfileModalRefs;
    this.publicProfileModalRefs = buildPublicProfileModalDom({
      getIsMoreOpen: () => this.isPublicProfileMoreOpen,
      setIsMoreOpen: (val) => {
        this.isPublicProfileMoreOpen = val;
      },
      getIsPhotoExpanded: () => this.isProfilePhotoExpanded,
      setIsPhotoExpanded: (val) => {
        this.isProfilePhotoExpanded = val;
      },
      getActiveTarget: () => this.activeProfileTarget,
      onClose: () => this.closePublicProfileModal(),
      onResetBlockConfirmState: () => this.resetPublicProfileBlockConfirmState(),
      onSyncMoreMenuUI: () => this.syncPublicProfileMoreMenuUI(),
      onReportTarget: () => {
        const target = this.activeProfileTarget;
        if (!target) return;
        this.closePublicProfileModal();
        this.openReportModal({
          targetUid: target.uid,
          targetTalk2tmId: target.talk2tmId,
          targetDisplayName: target.displayName,
          sourceType:
            target.source === 'dating'
              ? 'dating_profile'
              : target.source === 'match'
                ? 'dating_match'
                : 'connection',
          channelId: target.conversationId,
          itemRefId: target.matchId || target.uid,
          evidenceSnapshot: `${target.displayName}${target.username ? ` (@${target.username})` : ''}${target.bio ? `: ${target.bio}` : target.publicNote ? `: ${target.publicNote}` : ''}`,
        });
      },
      onBlockTarget: async () => {
        const target = this.activeProfileTarget;
        const refs = this.publicProfileModalRefs;
        if (!target || !this.events.onBlockUser || !refs) return;
        if (!this.isPublicProfileBlockConfirmPending) {
          this.isPublicProfileBlockConfirmPending = true;
          refs.blockBtnEl.classList.add('is-confirming');
          refs.blockBtnEl.textContent = t('dating.blockConfirmBtn');
          if (this.publicProfileBlockConfirmTimerId) {
            clearTimeout(this.publicProfileBlockConfirmTimerId);
          }
          this.publicProfileBlockConfirmTimerId = setTimeout(() => {
            this.resetPublicProfileBlockConfirmState();
          }, 4000);
          return;
        }
        this.resetPublicProfileBlockConfirmState();
        refs.blockBtnEl.disabled = true;
        try {
          await this.events.onBlockUser(target.uid, target.displayName);
          this.closePublicProfileModal();
          this.openBlockedDoneModal(target.displayName);
        } catch (err) {
          this.showTemporaryNotice(this.extractReadableError(err));
        } finally {
          refs.blockBtnEl.disabled = false;
        }
      },
    });
    this.appWrapper.appendChild(this.publicProfileModalRefs.modalEl);
    return this.publicProfileModalRefs;
  }

  private ensureActivityProposalModal(): ActivityModalDomRefs {
    if (this.activityModalRefs) return this.activityModalRefs;
    this.activityModalRefs = buildActivityProposalModalDom({
      onClose: () => this.closeActivityProposalModal(),
      onSubmit: () => this.handleActivityModalSubmit(),
    });
    this.appWrapper.appendChild(this.activityModalRefs.modalEl);
    return this.activityModalRefs;
  }

  // ====================================================================
  // HUB, PARTILHA, DEFINIÇÕES & NOTIFICAÇÕES
  // ====================================================================

  private trackShareAction(): void {
    const code = this.lastReferralSummary?.referralCode;
    if (code && this.events.onTrackReferralShare) {
      void this.events
        .onTrackReferralShare(code)
        .then((nextShared) => {
          if (this.lastReferralSummary) {
            this.updateReferralMetrics({
              ...this.lastReferralSummary,
              invitesSharedCount: nextShared,
            });
          }
        })
        .catch(() => {});
    }
  }

  private async handleDatingShareInvite(): Promise<void> {
    const url = this.lastReferralSummary?.inviteUrl;
    if (!url) {
      this.setHubDestination('account');
      return;
    }
    const refs = this.ensureShareSheetModal();
    refs.titleEl.textContent = t('referral.sheetTitle');
    refs.descEl.textContent = t('referral.sheetDesc');
    refs.whatsappEl.textContent = t('referral.whatsappBtn');
    refs.copyBtnEl.textContent = t('referral.copyLinkBtn');
    refs.dismissBtnEl.textContent = t('referral.notNowBtn');
    refs.whatsappEl.href = buildWhatsAppReferralShareUrl(
      t('referral.whatsappShareText', { url })
    );
    refs.modalEl.style.display = 'flex';
  }

  private syncDatingTabLabel(): void {
    if (!this.connectRefs?.navMatchesBadgeEl || !this.connectRefs?.navMatchesBtnEl) return;
    if (this.unseenDatingMatchCount > 0) {
      this.connectRefs.navMatchesBadgeEl.textContent = String(this.unseenDatingMatchCount);
      this.connectRefs.navMatchesBadgeEl.style.display = 'inline-flex';
    } else {
      this.connectRefs.navMatchesBadgeEl.textContent = '';
      this.connectRefs.navMatchesBadgeEl.style.display = 'none';
    }
    this.connectRefs.navMatchesBtnEl.classList.toggle('has-badge', this.unseenDatingMatchCount > 0);
  }

  public getActiveConnectTab(): 'connections' | 'dating' {
    return this.activeHubDest === 'discover' || this.activeHubDest === 'matches'
      ? 'dating'
      : 'connections';
  }

  public getActiveHubDest(): 'discover' | 'matches' | 'connections' | 'account' {
    return this.activeHubDest;
  }

  public setConnectSubtab(tab: 'chats' | 'invites'): void {
    this.activeConnectSubtab = tab;
    const isChats = tab === 'chats';
    this.connectRefs.subtabChatsBtnEl?.classList.toggle('is-active', isChats);
    this.connectRefs.subtabInvitesBtnEl?.classList.toggle('is-active', !isChats);
    if (this.connectRefs.chatsOnlyWrapEl) {
      this.connectRefs.chatsOnlyWrapEl.style.display = isChats ? 'flex' : 'none';
    }
    if (this.connectRefs.invitesExploreWrapEl) {
      this.connectRefs.invitesExploreWrapEl.style.display = isChats ? 'none' : 'flex';
    }
    if (this.connectRefs.hubContentEl) {
      this.connectRefs.hubContentEl.scrollTop = 0;
    }
  }

  public getActiveConnectSubtab(): 'chats' | 'invites' {
    return this.activeConnectSubtab;
  }

  private syncConnectSubtabLabels(): void {
    const incomingCount =
      (this.lastHubData?.incoming?.length || 0) + this.incomingMediaRequests.length;
    if (this.connectRefs.subtabChatsBtnEl) {
      this.connectRefs.subtabChatsBtnEl.textContent = t('connect.subtabChats');
    }
    if (this.connectRefs.subtabInvitesBtnEl) {
      this.connectRefs.subtabInvitesBtnEl.textContent =
        incomingCount > 0
          ? t('connect.subtabInvitesCount', { count: incomingCount })
          : t('connect.subtabInvites');
    }
    if (this.connectRefs.navChatsBadgeEl && this.connectRefs.navChatsBtnEl) {
      if (incomingCount > 0) {
        this.connectRefs.navChatsBadgeEl.textContent = String(incomingCount);
        this.connectRefs.navChatsBadgeEl.style.display = 'inline-flex';
      } else {
        this.connectRefs.navChatsBadgeEl.textContent = '';
        this.connectRefs.navChatsBadgeEl.style.display = 'none';
      }
      this.connectRefs.navChatsBtnEl.classList.toggle('has-badge', incomingCount > 0);
    }
  }

  private formatBuildVersionText(): string {
    return `${t('settings.buildVersionLabel')}: ${getActiveBuildVersion()}`;
  }

  public updateDatingMatches(matches: DatingMatch[], myUid: string): void {
    this.lastDatingMatches = matches;
    this.unseenDatingMatchCount = myUid ? getUnseenDatingMatches(matches, myUid).length : 0;
    this.syncDatingTabLabel();
    this.datingPanel?.updateMatches(matches);
  }

  private applyHubDestinationDom(dest: 'discover' | 'matches' | 'connections' | 'account'): void {
    this.activeHubDest = dest;
    const isDatingDest = dest === 'discover' || dest === 'matches';

    this.connectRefs.navDiscoverBtnEl.classList.toggle('is-active', dest === 'discover');
    this.connectRefs.navMatchesBtnEl.classList.toggle('is-active', dest === 'matches');
    this.connectRefs.navChatsBtnEl.classList.toggle('is-active', dest === 'connections');
    this.connectRefs.navAccountBtnEl.classList.toggle('is-active', dest === 'account');

    this.datingPanel.rootEl.style.display = isDatingDest ? 'flex' : 'none';
    this.connectRefs.conversasSectionEl.style.display = dest === 'connections' ? 'flex' : 'none';
    this.connectRefs.accountSectionEl.style.display = dest === 'account' ? 'flex' : 'none';
  }

  private setHubDestination(
    dest: 'discover' | 'matches' | 'connections' | 'account',
    options?: { fromBack?: boolean }
  ): void {
    const prevDest = this.activeHubDest;
    if (!options?.fromBack && prevDest && prevDest !== dest && !this.appWrapper.classList.contains('is-desktop-split')) {
      if (this.hubNavHistory[this.hubNavHistory.length - 1] !== prevDest) {
        this.hubNavHistory.push(prevDest);
        if (this.hubNavHistory.length > 10) {
          this.hubNavHistory.shift();
        }
      }
    }

    if (this.appWrapper.classList.contains('is-desktop-split')) {
      if (dest === 'connections') {
        this.applyHubDestinationDom('connections');
        return;
      }
      this.activeHubDest = dest;
      this.activeChatConvId = null;
      this.appWrapper.classList.remove('is-desktop-split');
      this.events.onShowConnectHub?.();
      return;
    }

    this.applyHubDestinationDom(dest);
    const isDatingDest = dest === 'discover' || dest === 'matches';

    if (this.connectRefs.hubContentEl) {
      this.connectRefs.hubContentEl.scrollTop = 0;
    }

    if (isDatingDest) {
      if (dest === 'discover') {
        this.datingPanel.ensureDiscoverImmediateDefaults(this.currentSession?.userId);
      }
      this.datingPanel.setSubView(dest === 'matches' ? 'matches' : 'discover');
      if (this.currentSession?.talk2tmId) {
        void this.datingPanel.loadForSession(this.currentSession);
      }
      if (
        dest === 'discover' &&
        !this.publicDirLoading &&
        (this.datingPanel?.getDirectoryEntries().length ?? 0) === 0
      ) {
        void this.refreshPublicDirectory();
      }
    } else if (dest === 'account') {
      const uid = this.currentSession?.userId || '';
      if (uid && this.events.onLoadAccountPrivacy) {
        void this.events
          .onLoadAccountPrivacy()
          .then((loaded) => {
            if (this.currentSession?.userId === uid) {
              this.updateAccountPrivacyState(loaded);
            }
          })
          .catch(() => {});
      }
    }
  }

  private extractReadableError(err: unknown): string {
    let msg = err instanceof Error ? err.message : String(err || t('app.unexpectedError'));
    try {
      const parsed = JSON.parse(msg);
      if (parsed && typeof parsed.error === 'string') {
        msg = parsed.error;
      }
    } catch {
      // mantém texto original
    }
    if (msg.includes('RELAY_EGRESS_GUARD_REACHED') || msg.includes('EGRESS_QUOTA_EXCEEDED')) {
      return t('media.voiceIntroEgressBlocked');
    }
    if (msg.includes('Missing or insufficient permissions')) {
      return t('app.permissionDenied');
    }
    return msg;
  }

  private async handleRequestPushPermissionClick(): Promise<void> {
    const refs = this.settingsModalRefs;
    if (!refs) return;
    refs.pushPermissionBtnEl.disabled = true;
    const perm = await requestWebNotificationPermission();
    if (perm === 'granted') {
      refs.pushEnabledCheckboxEl.checked = true;
    } else if (perm === 'denied') {
      refs.pushEnabledCheckboxEl.checked = false;
    }
    this.syncNotificationControlsUI();
  }

  private syncNotificationControlsUI(): void {
    if (!this.settingsModalRefs) return;
    syncNotificationControlsDom(this.settingsModalRefs);
  }

  public syncSettingsValue(settings: AppSettings): void {
    this.settings = settings;
    if (this.settingsModalRefs && this.settingsModalRefs.modalEl.style.display === 'flex') {
      const notif = normalizeNotificationSettings(this.settings);
      this.settingsModalRefs.pushEnabledCheckboxEl.checked = notif.pushEnabled;
      this.settingsModalRefs.pushMatchCheckboxEl.checked = notif.pushMatchEnabled;
      this.settingsModalRefs.pushMessageCheckboxEl.checked = notif.pushMessageEnabled;
      this.syncNotificationControlsUI();
    }
  }

  public openSettingsModal(): void {
    const refs = this.ensureSettingsModal();
    populateSettingsSelectsDom(refs, this.settings);
    refs.sessionSelectEl.value = String(this.settings.sessionTimeoutMinutes);
    refs.inactivitySelectEl.value = String(this.settings.inactivityLockSeconds);
    refs.themeSelectEl.value = normalizeThemeMode(this.settings.theme);
    refs.languageSelectEl.value = normalizeSettingsLanguage(this.settings.language);
    const notif = normalizeNotificationSettings(this.settings);
    refs.pushEnabledCheckboxEl.checked = notif.pushEnabled;
    refs.pushMatchCheckboxEl.checked = notif.pushMatchEnabled;
    refs.pushMessageCheckboxEl.checked = notif.pushMessageEnabled;
    refs.buildVersionEl.textContent = this.formatBuildVersionText();
    this.syncNotificationControlsUI();
    refs.modalEl.style.display = 'flex';
  }

  public closeSettingsModal(): void {
    if (!this.settingsModalRefs) return;
    this.settingsModalRefs.modalEl.style.display = 'none';
  }

  public openBlockedDoneModal(targetName?: string): void {
    const refs = this.ensureBlockedDoneModal();
    const cleanName = (targetName || '').trim() || t('connect.defaultContact');
    this.lastBlockedName = cleanName;
    refs.titleEl.textContent = t('safety.blockedModalTitle');
    refs.descEl.textContent = t('safety.blockedModalDesc', { name: cleanName });
    refs.okBtnEl.textContent = t('safety.blockedModalOkBtn');
    refs.modalEl.style.display = 'flex';
  }

  public showEmailActivationGate(email: string, _username?: string): void {
    const refs = this.ensureEmailActivationGateModal();
    this.emailGateEmail = email;
    refs.titleEl.textContent = t('activation.gateTitle');
    refs.descEl.textContent = t('activation.gateDesc', { email });
    refs.feedbackEl.textContent = '';
    refs.feedbackEl.classList.remove('is-valid', 'is-invalid');
    refs.checkBtnEl.disabled = false;
    refs.checkBtnEl.textContent = t('activation.checkBtn');
    refs.resendBtnEl.disabled = false;
    refs.resendBtnEl.textContent = t('activation.resendBtn');
    refs.switchBtnEl.textContent = t('activation.switchAccountBtn');
    refs.modalEl.style.display = 'flex';

    if (!this.emailGateFocusHandler && typeof window !== 'undefined') {
      this.emailGateFocusHandler = () => {
        if (
          this.emailGateModalRefs?.modalEl.style.display === 'flex' &&
          typeof document !== 'undefined' &&
          document.visibilityState !== 'hidden' &&
          !this.emailGateCheckInFlight &&
          this.events.onCheckEmailActivation
        ) {
          this.emailGateCheckInFlight = true;
          void this.events
            .onCheckEmailActivation({ silent: true })
            .catch(() => {})
            .finally(() => {
              this.emailGateCheckInFlight = false;
            });
        }
      };
      window.addEventListener('focus', this.emailGateFocusHandler);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.emailGateFocusHandler);
      }
    }
  }

  public isEmailGateOpen(): boolean {
    return Boolean(this.emailGateModalRefs && this.emailGateModalRefs.modalEl.style.display === 'flex');
  }

  public hideEmailActivationGate(): void {
    this.emailGateEmail = '';
    if (this.emailGateModalRefs) {
      this.emailGateModalRefs.modalEl.style.display = 'none';
    }
    if (this.emailGateFocusHandler && typeof window !== 'undefined') {
      window.removeEventListener('focus', this.emailGateFocusHandler);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.emailGateFocusHandler);
      }
      this.emailGateFocusHandler = null;
    }
  }

  public syncRegistrationStatus(_session: UserSession, _isIncomplete: boolean): void {
    if (this.connectRefs?.regStatusBadgeEl) {
      this.connectRefs.regStatusBadgeEl.style.display = 'none';
    }
    if (this.connectRefs?.regAccountCompleteBtnEl) {
      this.connectRefs.regAccountCompleteBtnEl.style.display = 'none';
    }
    if (this.connectRefs?.regBannerEl) {
      this.connectRefs.regBannerEl.style.display = 'none';
    }
  }

  public showCompleteRegistrationModal(session: UserSession): void {
    const refs = this.ensureCompleteRegistrationModal();
    this.regActiveSession = session;

    refs.titleEl.textContent = t('reg.modalTitleMaezinha');
    refs.descEl.textContent = t('reg.modalDescMaezinha');
    refs.googleCardEl.style.display = 'none';

    refs.usernameInput.placeholder = t('onboarding.namePlaceholder');
    refs.usernameInput.value = session.username || '';
    if (refs.usernameInput.value.trim()) {
      const check = validateUsername(refs.usernameInput.value);
      refs.usernameHintEl.textContent = check.valid ? `@${check.username}` : '';
      refs.usernameHintEl.style.display = check.valid ? 'block' : 'none';
      refs.usernameHintEl.classList.toggle('is-valid', check.valid);
      refs.usernameHintEl.classList.remove('is-invalid');
    } else {
      refs.usernameHintEl.textContent = '';
      refs.usernameHintEl.style.display = 'none';
      refs.usernameHintEl.classList.remove('is-valid', 'is-invalid');
    }

    refs.phoneField.reset();
    refs.phoneField.input.placeholder = t('onboarding.phonePlaceholder');
    updatePhonePreviewDom(
      '',
      { valid: false },
      refs.phoneField.getCountry(),
      refs.phonePreviewEl,
      'onboarding'
    );

    const nonInternalEmail =
      session.email && !session.email.toLowerCase().endsWith('@talk2tm.internal')
        ? session.email
        : '';
    refs.emailLabelEl.textContent = t('reg.emailSectionLabel');
    refs.emailInput.placeholder = t('onboarding.emailPlaceholder');
    refs.emailInput.value = session.googleEmail || nonInternalEmail || '';
    refs.emailHintEl.textContent = t('reg.emailHintUpdate');
    refs.emailHintEl.classList.remove('is-valid', 'is-invalid');

    refs.pinLabelEl.textContent = t('reg.pinOptionalLabel');
    refs.pinInput.placeholder = t('reg.pinOptionalPlaceholder');
    refs.pinInput.value = '';
    refs.pinInput.type = 'password';
    refs.pinToggleBtnEl.textContent = t('common.show');
    refs.pinHintEl.textContent = t('reg.pinOptionalHint');
    refs.errorEl.textContent = '';
    refs.submitBtnEl.disabled = false;
    refs.submitBtnEl.textContent = t('reg.submitBtn');
    refs.cancelBtnEl.textContent = t('common.close');

    refs.modalEl.style.display = 'flex';
  }

  public closeCompleteRegistrationModal(): void {
    this.regActiveSession = null;
    if (this.regModalRefs) {
      this.regModalRefs.modalEl.style.display = 'none';
    }
  }

  public openAccountPickerModal(
    accounts: LocalIdentity[],
    onSelect: (account: LocalIdentity) => Promise<void> | void,
    onCancel?: () => void
  ): void {
    const refs = this.ensureAccountPickerModal();
    this.accountPickerOnCancel = onCancel || null;
    refs.titleEl.textContent = t('picker.title');
    refs.descEl.textContent = t('picker.subtitle');
    refs.cancelBtnEl.textContent = t('common.cancel');
    populateAccountPickerListDom({
      listEl: refs.listEl,
      accounts,
      resolveAccountPhoto: (uid) => this.resolveAccountAvatarPhoto(uid),
      onSelect: (acc) => {
        this.closeAccountPickerModal();
        void onSelect(acc);
      },
    });
    refs.modalEl.style.display = 'flex';
  }

  public closeAccountPickerModal(): void {
    if (!this.accountPickerModalRefs) return;
    this.accountPickerModalRefs.modalEl.style.display = 'none';
    this.accountPickerModalRefs.listEl.innerHTML = '';
    this.accountPickerOnCancel = null;
  }

  public clearLockAndCalculatorInputs(): void {
    this.lockScreen?.clear();
    if (this.passRefs?.singlePassInput) {
      this.passRefs.singlePassInput.value = '';
    }
    if (this.passRefs?.errorEl) {
      this.passRefs.errorEl.textContent = '';
    }
  }

  private resetRemoveDeviceConfirmState(): void {
    if (this.removeConfirmTimerId) {
      clearTimeout(this.removeConfirmTimerId);
      this.removeConfirmTimerId = null;
    }
    this.removeConfirmUid = null;
  }

  private setInlineFeedback(el: HTMLElement | undefined, text: string, isError: boolean = false): void {
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', Boolean(text && isError));
  }

  public renderDeviceAccountsCard(): void {
    if (!this.connectRefs?.devicesListEl) return;
    renderDeviceAccountsCardDom({
      listEl: this.connectRefs.devicesListEl,
      feedbackEl: this.connectRefs.devicesFeedbackEl,
      currentSession: this.currentSession,
      isEphemeralActive: this.isEphemeralActive,
      savedAccounts: getAllLocalIdentities(),
      removeConfirmUid: this.removeConfirmUid,
      getRemoveConfirmUid: () => this.removeConfirmUid,
      resolveAccountPhoto: (uid, allowPreview) => this.resolveAccountAvatarPhoto(uid, allowPreview),
      onSwitchDeviceAccount: this.events.onSwitchDeviceAccount,
      onRequestRemoveConfirm: (uid, removeBtn) => {
        this.resetRemoveDeviceConfirmState();
        this.connectRefs?.devicesListEl
          ?.querySelectorAll('.ttm-device-remove-btn.is-confirming')
          .forEach((btn) => {
            if (btn !== removeBtn) {
              btn.classList.remove('is-confirming');
              btn.textContent = t('devices.removeBtn');
            }
          });
        this.removeConfirmUid = uid;
        removeBtn.classList.add('is-confirming');
        removeBtn.textContent = t('devices.removeConfirmBtn');
        this.removeConfirmTimerId = setTimeout(() => {
          this.resetRemoveDeviceConfirmState();
          this.renderDeviceAccountsCard();
        }, 4000);
      },
      onConfirmForgetAccount: async (uid) => {
        this.resetRemoveDeviceConfirmState();
        await this.events.onForgetDeviceAccount?.(uid);
      },
      setInlineFeedback: (el, text, isError) => this.setInlineFeedback(el, text, isError),
      onShowConnectFeedback: (text, isError) => this.showConnectFeedback(text, isError),
      extractError: (err) => this.extractReadableError(err),
    });
  }

  public resetSessionCaches(): void {
    this.exitSelectionMode();
    this.closeSettingsModal();
    this.closeReportModal();
    this.closeAccountPickerModal();
    if (this.shareSheetModalRefs) this.shareSheetModalRefs.modalEl.style.display = 'none';
    if (this.blockedDoneModalRefs) this.blockedDoneModalRefs.modalEl.style.display = 'none';
    this.closePublicProfileModal();
    this.closeCompleteRegistrationModal();
    this.closeActivityProposalModal();
    if (this.connectRefs.regBannerEl) this.connectRefs.regBannerEl.style.display = 'none';
    if (this.connectRefs.regStatusBadgeEl) this.connectRefs.regStatusBadgeEl.style.display = 'none';
    if (this.connectRefs.regAccountCompleteBtnEl) this.connectRefs.regAccountCompleteBtnEl.style.display = 'none';
    this.activities = [];
    this.mediaComposerModal?.close();
    this.mediaLightboxModal?.close();
    this.incomingMediaRequests = [];
    this.pendingMediaRequestsSent.clear();
    this.hasSavedVoiceIntro = false;
    this.renderedVaultMedia.clear();
    this.chatMediaTransferProgress.clear();
    this.renderIncomingMediaRequests();
    this.hubNavHistory = [];
    this.resetPublicProfileBlockConfirmState();
    this.resetDeleteAccountConfirmState();
    this.resetRemoveDeviceConfirmState();
    this.isEphemeralActive = false;
    this.outgoingTargetNameCache.clear();
    this.selfPhotoOverrideByUid.clear();
    this.publicDirHasMore = false;
    this.publicDirNextCursor = undefined;
    this.publicDirLoading = false;
    this.directProfileUrl = null;
    this.pendingDirectInviteUsername = null;
    this.updateDirectProfileLink(null);
    this.setPendingDirectInviteUsername(null);
    this.lastHubData = null;
    this.activeReportContext = null;
    this.currentChatPartnerUid = null;
    this.currentChatPartnerName = '';
    this.isChatBlocked = false;
    this.lastBlockedName = '';
    this.lastDatingUid = null;
    this.activeHubDest = 'discover';
    this.activeChatConvId = null;
    this.chatSearchQuery = '';
    if (this.connectRefs.chatSearchInputEl) this.connectRefs.chatSearchInputEl.value = '';
    this.appWrapper?.classList.remove('is-desktop-split');
    this.setConnectSubtab('chats');
    this.syncConnectSubtabLabels();
    this.unseenDatingMatchCount = 0;
    this.lastDatingMatches = [];
    this.datingPanel?.reset();
    this.syncDatingTabLabel();
    this.currentSession = null;
    this.currentRoom = null;
    this.clearMessages();
    if (this.roomInfoEl) this.roomInfoEl.innerHTML = '';
    if (this.connectRefs.chatsIncomingListEl) this.connectRefs.chatsIncomingListEl.innerHTML = '';
    if (this.connectRefs.chatsIncomingSectionEl) this.connectRefs.chatsIncomingSectionEl.style.display = 'none';
    if (this.connectRefs.incomingInvitesListEl) this.connectRefs.incomingInvitesListEl.innerHTML = '';
    if (this.connectRefs.outgoingInvitesListEl) this.connectRefs.outgoingInvitesListEl.innerHTML = '';
    if (this.connectRefs.conversationsListEl) this.connectRefs.conversationsListEl.innerHTML = '';
    this.dismissLiveNotificationPill();
  }

  public getPeerAvatarPhoto(uid: string): string | undefined {
    return this.resolveAccountAvatarPhoto(uid);
  }

  private resolveAccountAvatarPhoto(uid: string, allowDeviceAccountPreview = false): string | undefined {
    const cleanUid = (uid || '').trim();
    if (!cleanUid) return undefined;
    const isSelf = Boolean(this.currentSession?.userId && cleanUid === this.currentSession.userId);
    if (isSelf && this.selfPhotoOverrideByUid.has(cleanUid)) {
      return this.selfPhotoOverrideByUid.get(cleanUid) || undefined;
    }
    if (isSelf) {
      return getOwnCachedPhotoUrl(cleanUid) || getCachedCandidatePhotoUrl(cleanUid);
    }
    if (allowDeviceAccountPreview) {
      return getOwnApprovedPhotoUrl(cleanUid) || getCachedCandidatePhotoUrl(cleanUid);
    }
    return getCachedCandidatePhotoUrl(cleanUid);
  }

  public refreshAccountAvatars(uid?: string, photoUrl?: string | null): void {
    if (uid) {
      const cleanUid = uid.trim();
      if (cleanUid) {
        this.selfPhotoOverrideByUid.set(cleanUid, photoUrl || null);
      }
    }
    if (!this.currentSession) return;
    const selfName = this.currentSession.displayName || t('connect.defaultName');
    if (this.connectRefs.selfAvatarSlotEl) {
      this.connectRefs.selfAvatarSlotEl.innerHTML = '';
      this.connectRefs.selfAvatarSlotEl.appendChild(
        createMonogramAvatar(
          selfName,
          this.currentSession.userId,
          'md',
          this.resolveAccountAvatarPhoto(this.currentSession.userId)
        )
      );
    }
    this.renderDeviceAccountsCard();
  }

  public openReportModal(context: {
    targetUid: string;
    targetTalk2tmId?: string;
    targetDisplayName?: string;
    sourceType: ReportSourceType;
    channelId?: string;
    itemRefId?: string;
    evidenceSnapshot: string;
  }): void {
    const refs = this.ensureReportModal();
    this.activeReportContext = context;
    populateReportReasonSelectDom(refs.reasonSelectEl);
    refs.titleEl.textContent = t('safety.reportModalTitle');
    refs.reasonLabelEl.textContent = t('safety.reportReasonLabel');
    refs.detailsInputEl.placeholder = t('safety.reportDetailsPlaceholder');
    refs.cancelBtnEl.textContent = t('common.cancel');
    refs.targetLabelEl.textContent = t('safety.reportTargetPrefix', {
      target: context.targetDisplayName || t('connect.defaultContact'),
    });
    refs.detailsInputEl.value = '';
    refs.errorEl.textContent = '';
    refs.submitBtnEl.disabled = false;
    refs.submitBtnEl.textContent = t('safety.reportSubmitBtn');
    refs.modalEl.style.display = 'flex';
  }

  public closeReportModal(): void {
    this.activeReportContext = null;
    if (this.reportModalRefs) {
      this.reportModalRefs.modalEl.style.display = 'none';
    }
  }

  private resetDeleteAccountConfirmState(): void {
    if (this.deleteConfirmTimerId) {
      clearTimeout(this.deleteConfirmTimerId);
      this.deleteConfirmTimerId = null;
    }
    this.isDeleteConfirmPending = false;
    if (this.connectRefs?.connectDeleteSubmitBtnEl) {
      this.connectRefs.connectDeleteSubmitBtnEl.classList.remove('is-confirming');
      this.connectRefs.connectDeleteSubmitBtnEl.textContent = t('safety.deleteAccountSubmitBtn');
    }
  }

  public handleHeaderBackNavigation(): void {
    if (this.activityModalRefs?.modalEl.style.display === 'flex') {
      this.closeActivityProposalModal();
      return;
    }
    if (this.regModalRefs?.modalEl.style.display === 'flex') {
      this.closeCompleteRegistrationModal();
      return;
    }
    if (this.publicProfileModalRefs?.modalEl.style.display === 'flex') {
      this.closePublicProfileModal();
      return;
    }
    if (this.reportModalRefs?.modalEl.style.display === 'flex') {
      this.closeReportModal();
      return;
    }
    if (this.shareSheetModalRefs?.modalEl.style.display === 'flex') {
      this.shareSheetModalRefs.modalEl.style.display = 'none';
      return;
    }
    if (this.blockedDoneModalRefs?.modalEl.style.display === 'flex') {
      this.blockedDoneModalRefs.modalEl.style.display = 'none';
      return;
    }
    if (this.settingsModalRefs?.modalEl.style.display === 'flex') {
      this.closeSettingsModal();
      return;
    }
    if (this.accountPickerModalRefs?.modalEl.style.display === 'flex') {
      this.closeAccountPickerModal();
      return;
    }

    if (this.isChatActive()) {
      if (this.isSelectionMode) {
        this.exitSelectionMode();
        return;
      }
      if (this.currentSession?.talk2tmId && this.events.onShowConnectHub) {
        this.events.onShowConnectHub();
        return;
      }
      this.events.onLockToCalculator();
      return;
    }

    if (this.isConnectViewActive()) {
      if (this.datingPanel?.handleBackStep()) {
        return;
      }
      if (this.activeHubDest === 'connections' && this.activeConnectSubtab === 'invites') {
        this.setConnectSubtab('chats');
        return;
      }
      while (this.hubNavHistory.length > 0) {
        const prev = this.hubNavHistory.pop();
        if (prev && prev !== this.activeHubDest) {
          this.setHubDestination(prev, { fromBack: true });
          return;
        }
      }
      if (this.activeHubDest !== 'discover') {
        this.setHubDestination('discover', { fromBack: true });
        return;
      }
      this.events.onLockToCalculator();
      return;
    }

    this.events.onLockToCalculator();
  }

  public setChatBlockedState(blocked: boolean): void {
    this.isChatBlocked = blocked;
    if (this.chatRefs?.msgInputEl) {
      this.chatRefs.msgInputEl.disabled = blocked;
      this.chatRefs.msgInputEl.placeholder = blocked
        ? t('safety.blockedChatPlaceholder')
        : t('chat.msgPlaceholder');
    }
    if (this.chatRefs?.sendBtnEl) {
      this.chatRefs.sendBtnEl.disabled = blocked;
    }
    if (this.chatRefs?.mediaAttachBtnEl) {
      this.chatRefs.mediaAttachBtnEl.disabled = blocked;
    }
  }

  private updateInactivityBadge(): void {
    const el = this.chatRefs?.inactivityNoticeEl;
    if (!el) return;
    if (this.settings.inactivityLockSeconds > 0) {
      const label =
        this.settings.inactivityLockSeconds >= 60
          ? `${Math.round(this.settings.inactivityLockSeconds / 60)}m`
          : `${this.settings.inactivityLockSeconds}s`;
      el.textContent = t('chat.autoLockBadge', { label });
      el.title = t('chat.autoLockTitle', { label });
      el.style.display = 'inline-flex';
    } else {
      el.textContent = '';
      el.removeAttribute('title');
      el.style.display = 'none';
    }
  }

  private setupAntiMediaGuards(): void {
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      this.showTemporaryNotice(t('chat.antiMediaDrop'));
    });

    window.addEventListener('paste', (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file' || items[i].type.startsWith('image/')) {
          e.preventDefault();
          this.showTemporaryNotice(t('chat.antiMediaPaste'));
          return;
        }
      }
    });
  }

  public cacheOutgoingInviteTargetName(inviteId: string, displayName: string): void {
    if (inviteId && displayName) {
      this.outgoingTargetNameCache.set(inviteId, displayName);
    }
  }

  public getAppWrapper(): HTMLElement {
    return this.appWrapper;
  }

  private returnToEntryScreen(): void {
    this.showLockView();
  }

  private updateReferralLandingLocale(): void {
    if (!this.landingRefs?.viewEl) return;
    const inviterName = this.activeReferralInvite?.referrerDisplayName?.trim();
    const targetUsername = this.activeReferralInvite?.targetUsername?.trim();
    if (targetUsername && !inviterName) {
      this.landingRefs.kickerEl.textContent = t('landing.directUserKicker', { username: targetUsername });
      this.landingRefs.subtitleEl.textContent = t('landing.directUserSubtitle', {
        username: targetUsername,
      });
    } else {
      this.landingRefs.kickerEl.textContent = inviterName
        ? t('landing.kickerNamed', { name: inviterName })
        : t('landing.kickerGeneric');
      this.landingRefs.subtitleEl.textContent = t('landing.subtitle');
    }
    this.landingRefs.titleEl.textContent = t('landing.title');
    this.landingRefs.bullet1El.textContent = t('landing.point1');
    this.landingRefs.bullet2El.textContent = t('landing.point2');
    this.landingRefs.bullet3El.textContent = t('landing.point3');
    this.landingRefs.ctaBtnEl.textContent = t('landing.acceptCta');
    this.landingRefs.secondaryBtnEl.textContent = t('landing.alreadyMemberBtn');
  }

  public showReferralLandingView(invite: {
    code?: string;
    referrerDisplayName?: string;
    targetUsername?: string;
  }): void {
    this.activeReferralInvite = invite;
    this.hideAllPrimaryViews();
    this.updateReferralLandingLocale();
    this.landingRefs.viewEl.style.display = 'flex';
  }

  private syncOnboardingReferralBanner(): void {
    if (!this.onboardingRefs?.refBannerEl) return;
    const code = getPendingReferralCode();
    if (code) {
      this.onboardingRefs.refBannerEl.textContent = t('referral.onboardingApplied', { code });
      this.onboardingRefs.refBannerEl.style.display = 'block';
    } else {
      this.onboardingRefs.refBannerEl.textContent = '';
      this.onboardingRefs.refBannerEl.style.display = 'none';
    }
  }

  public updateReferralMetrics(summary: ReferralMetricsSummary): void {
    this.lastReferralSummary = summary;
    if (!this.connectRefs?.connectRefUrlEl) return;
    this.connectRefs.connectRefUrlEl.textContent = summary.inviteUrl;
    const shareText = t('referral.whatsappShareText', { url: summary.inviteUrl });
    this.connectRefs.connectRefWhatsappLinkEl.href = buildWhatsAppReferralShareUrl(shareText);
    const rate = computeConversionRatePercent(summary.invitesSharedCount, summary.convertedCount);
    this.connectRefs.connectRefStatsEl.textContent = t('referral.statsLine', {
      shared: summary.invitesSharedCount,
      converted: summary.convertedCount,
      rate,
    });
  }

  public hideAllPrimaryViews(): void {
    this.appWrapper.classList.remove('is-hub-active', 'is-desktop-split', 'is-lock-active');
    this.activeChatConvId = null;
    this.exitSelectionMode();
    this.closeSettingsModal();
    this.closeReportModal();
    this.closeAccountPickerModal();
    this.closePublicProfileModal();
    this.closeCompleteRegistrationModal();
    this.closeActivityProposalModal();
    this.hideEmailActivationGate();
    this.dismissLiveNotificationPill();
    this.hubNavHistory = [];
    this.resetPublicProfileBlockConfirmState();
    this.resetDeleteAccountConfirmState();
    this.resetRemoveDeviceConfirmState();
    this.lockScreen.hide();
    this.googleOnboardingWizard?.close();
    this.headerEl.style.display = 'none';
    this.passRefs.viewEl.style.display = 'none';
    if (this.landingRefs?.viewEl) this.landingRefs.viewEl.style.display = 'none';
    this.onboardingRefs.viewEl.style.display = 'none';
    this.recoveryRefs.viewEl.style.display = 'none';
    this.connectRefs.connectViewEl.style.display = 'none';
    this.chatRefs.chatViewEl.style.display = 'none';
    this.datingPanel?.reset();
    this.lastDatingUid = null;
    this.activeHubDest = 'discover';
    this.unseenDatingMatchCount = 0;
    this.syncDatingTabLabel();
  }

  public openGoogleOnboardingAfterAuth(
    authRes: GooglePopupAuthResult,
    callbacks: Omit<GoogleOnboardingWizardCallbacks, 'extractError'>
  ): void {
    const resolvedCallbacks: GoogleOnboardingWizardCallbacks = {
      ...callbacks,
      extractError: (err) => this.extractReadableError(err),
    };
    if (!this.googleOnboardingWizard) {
      this.googleOnboardingWizard = new GoogleOnboardingWizard(this.appWrapper, resolvedCallbacks);
    } else {
      this.googleOnboardingWizard.updateCallbacks(resolvedCallbacks);
    }
    this.googleOnboardingWizard.openAfterGoogleAuth(authRes);
  }

  public openGoogleOnboardingResume(
    identity: LocalIdentity,
    pin: string | undefined,
    callbacks: Omit<GoogleOnboardingWizardCallbacks, 'extractError'>
  ): void {
    const resolvedCallbacks: GoogleOnboardingWizardCallbacks = {
      ...callbacks,
      extractError: (err) => this.extractReadableError(err),
    };
    if (!this.googleOnboardingWizard) {
      this.googleOnboardingWizard = new GoogleOnboardingWizard(this.appWrapper, resolvedCallbacks);
    } else {
      this.googleOnboardingWizard.updateCallbacks(resolvedCallbacks);
    }
    this.googleOnboardingWizard.openResumeForIdentity(identity, pin);
  }

  public openUnifiedOnboardingAfterEmailAuth(
    authRes: EmailPasswordlessWizardAuthInput,
    callbacks: Omit<GoogleOnboardingWizardCallbacks, 'extractError'>
  ): void {
    const resolvedCallbacks: GoogleOnboardingWizardCallbacks = {
      ...callbacks,
      extractError: (err) => this.extractReadableError(err),
    };
    if (!this.googleOnboardingWizard) {
      this.googleOnboardingWizard = new GoogleOnboardingWizard(this.appWrapper, resolvedCallbacks);
    } else {
      this.googleOnboardingWizard.updateCallbacks(resolvedCallbacks);
    }
    this.googleOnboardingWizard.openAfterEmailPasswordlessAuth(authRes);
  }

  public promptEmailLinkConfirmation(): void {
    this.showLockView();
    this.lockScreen.promptPendingEmailLinkConfirmation();
  }

  public closeGoogleOnboardingWizard(): void {
    this.googleOnboardingWizard?.close();
  }

  public showLockView(): void {
    this.hideAllPrimaryViews();
    this.lockScreen.show();
  }

  public setLockSelectedUid(uid: string | null): void {
    this.lockScreen?.setSelectedUid(uid);
  }

  public showLoginView(): void {
    this.hideAllPrimaryViews();
    this.lockScreen.show({ focusAddAccount: true });
  }

  public showCalculatorView(): void {
    this.showLockView();
  }

  public showPassEntryView(): void {
    this.appWrapper.classList.remove('is-hub-active', 'is-desktop-split');
    this.activeChatConvId = null;
    this.closeSettingsModal();
    this.closeReportModal();
    this.hideEmailActivationGate();
    this.lockScreen.hide();
    this.headerEl.style.display = 'none';
    this.chatRefs.chatViewEl.style.display = 'none';
    this.connectRefs.connectViewEl.style.display = 'none';
    if (this.landingRefs?.viewEl) this.landingRefs.viewEl.style.display = 'none';
    this.onboardingRefs.viewEl.style.display = 'none';
    this.recoveryRefs.viewEl.style.display = 'none';
    this.passRefs.viewEl.style.display = 'flex';
    this.datingPanel?.reset();
    this.lastDatingUid = null;
    this.activeHubDest = 'discover';
    this.unseenDatingMatchCount = 0;
    this.syncDatingTabLabel();
    if (this.passRefs.backToLockBtnEl) {
      this.passRefs.backToLockBtnEl.textContent = t('pass.backToLock');
    }
    const hasSavedVault = getAllLocalIdentities().length > 0;
    this.passRefs.subtitleEl.textContent = hasSavedVault
      ? t('pass.subtitleWithVault')
      : t('pass.subtitleNoVault');
    this.passRefs.singlePassInput.value = '';
    this.passRefs.singlePassInput.type = 'password';
    this.passRefs.pinToggleBtnEl.textContent = t('common.show');
    this.passRefs.errorEl.textContent = '';
    setTimeout(() => {
      this.passRefs.singlePassInput.focus();
    }, 100);
  }

  public showOnboardingView(): void {
    this.appWrapper.classList.remove('is-hub-active', 'is-desktop-split');
    this.activeChatConvId = null;
    this.closeSettingsModal();
    this.closeReportModal();
    this.hideEmailActivationGate();
    this.lockScreen.hide();
    this.headerEl.style.display = 'none';
    this.passRefs.viewEl.style.display = 'none';
    if (this.landingRefs?.viewEl) this.landingRefs.viewEl.style.display = 'none';
    this.recoveryRefs.viewEl.style.display = 'none';
    this.connectRefs.connectViewEl.style.display = 'none';
    this.chatRefs.chatViewEl.style.display = 'none';
    this.onboardingRefs.viewEl.style.display = 'flex';
    this.onboardingRefs.formEl.style.display = 'flex';
    this.onboardingRefs.subtitleEl.style.display = '';
    this.syncOnboardingReferralBanner();
    this.onboardingRefs.pendingBoxEl.style.display = 'none';
    this.pendingActivationEmail = '';
    this.onboardingRefs.nameInput.value = '';
    this.onboardingRefs.usernameHintEl.textContent = '';
    this.onboardingRefs.usernameHintEl.style.display = 'none';
    this.onboardingRefs.usernameHintEl.classList.remove('is-valid', 'is-invalid');
    this.onboardingRefs.phoneField.reset();
    this.onboardingRefs.emailInput.value = '';
    this.onboardingRefs.emailHintEl.textContent = '';
    this.onboardingRefs.emailHintEl.style.display = 'none';
    this.onboardingRefs.emailHintEl.classList.remove('is-valid', 'is-invalid');
    this.onboardingRefs.pinInput.value = '';
    this.onboardingRefs.pinInput.type = 'password';
    this.onboardingRefs.pinToggleBtn1El.textContent = t('common.show');
    this.onboardingRefs.errorEl.textContent = '';
    this.onboardingRefs.submitBtn.disabled = false;
    this.onboardingRefs.submitBtn.textContent = t('onboarding.createEnterBtn');
    setTimeout(() => {
      this.onboardingRefs.nameInput.focus();
    }, 100);
  }

  public showPendingActivationView(email: string, _username?: string): void {
    this.appWrapper.classList.remove('is-hub-active', 'is-desktop-split');
    this.activeChatConvId = null;
    this.closeSettingsModal();
    this.closeReportModal();
    this.lockScreen.hide();
    this.headerEl.style.display = 'none';
    this.passRefs.viewEl.style.display = 'none';
    if (this.landingRefs?.viewEl) this.landingRefs.viewEl.style.display = 'none';
    this.recoveryRefs.viewEl.style.display = 'none';
    this.connectRefs.connectViewEl.style.display = 'none';
    this.chatRefs.chatViewEl.style.display = 'none';
    this.onboardingRefs.viewEl.style.display = 'flex';
    this.onboardingRefs.refBannerEl.style.display = 'none';
    this.onboardingRefs.formEl.style.display = 'none';
    this.onboardingRefs.subtitleEl.style.display = 'none';
    this.pendingActivationEmail = email;
    this.onboardingRefs.pendingBoxEl.style.display = 'flex';
    this.onboardingRefs.pendingTitleEl.textContent = t('activation.title');
    this.onboardingRefs.pendingDescEl.textContent = t('activation.desc', { email });
    this.onboardingRefs.pendingFeedbackEl.textContent = '';
    this.onboardingRefs.pendingFeedbackEl.classList.remove('is-valid', 'is-invalid');
    this.onboardingRefs.pendingCheckBtn.disabled = false;
    this.onboardingRefs.pendingCheckBtn.textContent = t('activation.checkBtn');
    this.onboardingRefs.pendingResendBtn.disabled = false;
    this.onboardingRefs.pendingResendBtn.textContent = t('activation.resendBtn');
  }

  public showRecoveryView(): void {
    this.appWrapper.classList.remove('is-hub-active', 'is-desktop-split');
    this.activeChatConvId = null;
    this.closeSettingsModal();
    this.closeReportModal();
    this.hideEmailActivationGate();
    this.lockScreen.hide();
    this.headerEl.style.display = 'none';
    this.passRefs.viewEl.style.display = 'none';
    if (this.landingRefs?.viewEl) this.landingRefs.viewEl.style.display = 'none';
    this.onboardingRefs.viewEl.style.display = 'none';
    this.connectRefs.connectViewEl.style.display = 'none';
    this.chatRefs.chatViewEl.style.display = 'none';
    this.recoveryRefs.viewEl.style.display = 'flex';
    this.recoveryRefs.mainFormEl.style.display = 'flex';
    this.recoveryRefs.oobBoxEl.style.display = 'none';
    this.activeOobCode = null;
    this.activeOobEmail = null;
    this.recoveryRefs.emailInput.value = '';
    this.recoveryRefs.feedbackEl.textContent = '';
    this.recoveryRefs.feedbackEl.classList.remove('is-valid', 'is-invalid');
    this.recoveryRefs.submitBtn.disabled = false;
    this.recoveryRefs.submitBtn.textContent = t('recovery.resetSendBtn');
    setTimeout(() => {
      this.recoveryRefs.emailInput.focus();
    }, 100);
  }

  public showInAppPasswordResetView(oobCode: string, email: string): void {
    this.showRecoveryView();
    this.activeOobCode = oobCode;
    this.activeOobEmail = email;
    this.recoveryRefs.mainFormEl.style.display = 'none';
    this.recoveryRefs.oobBoxEl.style.display = 'flex';
    this.recoveryRefs.oobEmailLabelEl.textContent = t('recovery.oobAccountDesc', { email });
    this.recoveryRefs.oobPinInput.value = '';
    this.recoveryRefs.oobPinConfirmInput.value = '';
    this.recoveryRefs.oobPinInput.type = 'password';
    this.recoveryRefs.oobPinConfirmInput.type = 'password';
    this.recoveryRefs.oobPinToggleBtn1El.textContent = t('common.show');
    this.recoveryRefs.oobPinToggleBtn2El.textContent = t('common.show');
    this.recoveryRefs.oobErrorEl.textContent = '';
    setTimeout(() => {
      this.recoveryRefs.oobPinInput.focus();
    }, 100);
  }

  private syncIdentityStatusNode(): void {
    const el = this.connectRefs?.accountIdentityStatusEl;
    if (!el) return;
    el.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'ttm-status-dot';
    dot.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span');
    if (this.isEphemeralActive) {
      el.className = 'ttm-identity-status is-temp';
      txt.textContent = t('account.identityStatusTemp');
    } else {
      el.className = 'ttm-identity-status is-active';
      txt.textContent = t('account.identityStatusActive');
    }
    el.appendChild(dot);
    el.appendChild(txt);
  }

  public applyConnectSessionMeta(session: UserSession): void {
    if (this.connectionsBtnEl) {
      this.connectionsBtnEl.style.display = 'none';
    }
    const hideLocalActions = this.isEphemeralActive || !session.talk2tmId;
    if (this.connectRefs.connectChangePinBtnEl) {
      this.connectRefs.connectChangePinBtnEl.style.display = hideLocalActions ? 'none' : '';
    }
    if (this.connectRefs.connectDeleteBtnEl) {
      this.connectRefs.connectDeleteBtnEl.style.display = hideLocalActions ? 'none' : '';
    }
    if (this.connectRefs.accountDeleteRowLabelEl) {
      this.connectRefs.accountDeleteRowLabelEl.style.display = hideLocalActions ? 'none' : '';
    }
    if (this.connectRefs.accountDeleteEphemeralHintEl) {
      this.connectRefs.accountDeleteEphemeralHintEl.style.display = hideLocalActions ? 'block' : 'none';
    }
    if (this.connectRefs.accountDeleteSectionEl) {
      this.connectRefs.accountDeleteSectionEl.style.display = !session.talk2tmId ? 'none' : 'flex';
    }
    const selfName = session.displayName || t('connect.defaultName');
    this.connectRefs.connectSelfNameEl.textContent = selfName;
    this.syncIdentityStatusNode();
    if (this.connectRefs.selfAvatarSlotEl) {
      this.connectRefs.selfAvatarSlotEl.innerHTML = '';
      this.connectRefs.selfAvatarSlotEl.appendChild(
        createMonogramAvatar(
          selfName,
          session.userId,
          'md',
          this.resolveAccountAvatarPhoto(session.userId)
        )
      );
    }
    const metaParts: string[] = [];
    if (session.username) {
      metaParts.push(`@${session.username}`);
    }
    if (session.email) {
      metaParts.push(session.email);
    }
    if (session.phoneMasked) {
      metaParts.push(session.phoneMasked);
    } else if (!session.email) {
      metaParts.push(t('connect.discoveryActive'));
    }
    this.connectRefs.connectSelfPhoneEl.textContent = metaParts.join(' · ');
    this.roomInfoEl.innerHTML = '';
    this.renderDeviceAccountsCard();
  }

  public showConnectView(
    session: UserSession,
    options?: { isEphemeral?: boolean; initialDest?: 'discover' | 'matches' | 'connections' | 'account' }
  ): void {
    if (typeof options?.isEphemeral === 'boolean') {
      this.isEphemeralActive = options.isEphemeral;
    }
    const switchedAccount = this.lastDatingUid !== session.userId;
    if (switchedAccount) {
      this.datingPanel.reset();
      this.lastDatingUid = session.userId;
      this.activeHubDest = options?.initialDest || 'discover';
      this.hubNavHistory = [];
      this.unseenDatingMatchCount = 0;
      this.lastDatingMatches = [];
      this.syncDatingTabLabel();
    } else if (options?.initialDest) {
      this.activeHubDest = options.initialDest;
    }
    if (this.activeHubDest === 'discover') {
      this.datingPanel.ensureDiscoverImmediateDefaults(session.userId);
    }
    this.currentSession = session;
    this.activeChatConvId = null;
    this.appWrapper.classList.remove('is-desktop-split');
    this.appWrapper.classList.add('is-hub-active');
    this.exitSelectionMode();
    this.closeSettingsModal();
    this.closeReportModal();
    this.resetPublicProfileBlockConfirmState();
    this.setChatBlockedState(false);
    this.lockScreen.hide();
    this.passRefs.viewEl.style.display = 'none';
    if (this.landingRefs?.viewEl) this.landingRefs.viewEl.style.display = 'none';
    this.onboardingRefs.viewEl.style.display = 'none';
    this.recoveryRefs.viewEl.style.display = 'none';
    this.chatRefs.chatViewEl.style.display = 'none';
    this.headerEl.style.display = 'flex';
    this.connectRefs.connectViewEl.style.display = 'flex';
    this.connectRefs.connectPinPanelEl.style.display = 'none';
    this.connectRefs.connectDeletePanelEl.style.display = 'none';
    this.connectRefs.connectDeletePinInput.value = '';
    this.connectRefs.connectDeleteCheckbox.checked = false;
    this.resetDeleteAccountConfirmState();
    this.connectRefs.connectFeedbackEl.textContent = '';
    this.connectRefs.connectFeedbackEl.classList.remove('is-error');
    this.applyConnectSessionMeta(session);
    this.setHubDestination(this.activeHubDest);
  }

  public isConnectViewActive(): boolean {
    return this.connectRefs?.connectViewEl ? this.connectRefs.connectViewEl.style.display === 'flex' : false;
  }

  public showConnectFeedback(text: string, isError: boolean = false): void {
    if (!this.connectRefs?.connectFeedbackEl) return;
    this.connectRefs.connectFeedbackEl.textContent = text;
    this.connectRefs.connectFeedbackEl.classList.toggle('is-error', Boolean(isError));
  }

  private syncActiveConversationHighlight(): void {
    if (!this.connectRefs?.conversationsListEl) return;
    const rows = this.connectRefs.conversationsListEl.querySelectorAll<HTMLElement>('.ttm-chat-list-row');
    rows.forEach((row) => {
      const id = row.dataset.conversationId || '';
      row.classList.toggle('is-active-chat', Boolean(this.activeChatConvId && id === this.activeChatConvId));
    });
  }

  private renderConversationsList(): void {
    if (!this.connectRefs?.conversationsListEl) return;
    renderConversationsListDom({
      listEl: this.connectRefs.conversationsListEl,
      conversations: this.lastHubData?.conversations || [],
      myUid: this.currentSession?.userId,
      searchQuery: this.chatSearchQuery,
      activeChatConvId: this.activeChatConvId,
      resolveAvatarPhoto: (uid) => this.resolveAccountAvatarPhoto(uid),
      onInspectProfile: (target) => this.openUniversalProfileSheet(target),
      onOpenConversation: this.events.onOpenConversation,
      onError: (err) => this.showConnectFeedback(this.extractReadableError(err), true),
    });
  }

  public updateConnectHubData(data: {
    incoming: ConversationInvite[];
    outgoing: ConversationInvite[];
    conversations: Conversation[];
  }): void {
    this.lastHubData = data;
    this.syncConnectSubtabLabels();
    if (this.livePillKey && this.livePillKey.startsWith('invite:')) {
      const stillPending = data.incoming.some((inv) => `invite:${inv.inviteId}` === this.livePillKey);
      if (!stillPending) {
        this.dismissLiveNotificationPill(this.livePillKey);
      }
    }
    if (
      !this.connectRefs?.incomingInvitesListEl ||
      !this.connectRefs?.outgoingInvitesListEl ||
      !this.connectRefs?.conversationsListEl
    ) {
      return;
    }

    this.connectRefs.incomingInvitesListEl.innerHTML = '';
    if (this.connectRefs.chatsIncomingListEl) this.connectRefs.chatsIncomingListEl.innerHTML = '';
    if (data.incoming.length === 0) {
      if (this.connectRefs.incomingSectionCardEl) {
        this.connectRefs.incomingSectionCardEl.style.display = 'none';
      }
      if (this.connectRefs.chatsIncomingSectionEl) {
        this.connectRefs.chatsIncomingSectionEl.style.display = 'none';
      }
    } else {
      if (this.connectRefs.incomingSectionCardEl) {
        this.connectRefs.incomingSectionCardEl.style.display = 'flex';
      }
      if (this.connectRefs.chatsIncomingSectionEl) {
        this.connectRefs.chatsIncomingSectionEl.style.display = 'flex';
      }
      data.incoming.forEach((inv) => {
        const makeCard = () =>
          createIncomingInviteCardDom({
            inv,
            resolveAvatarPhoto: (uid) => this.resolveAccountAvatarPhoto(uid),
            onInspectProfile: (target) => this.openUniversalProfileSheet(target),
            onAcceptInvite: this.events.onAcceptInvite,
            onDeclineInvite: this.events.onDeclineInvite,
            onError: (err) => this.showConnectFeedback(this.extractReadableError(err), true),
          });
        this.connectRefs.incomingInvitesListEl.appendChild(makeCard());
        if (this.connectRefs.chatsIncomingListEl) {
          this.connectRefs.chatsIncomingListEl.appendChild(makeCard());
        }
      });
    }

    this.connectRefs.outgoingInvitesListEl.innerHTML = '';
    const pendingOutgoing = data.outgoing.filter((i) => i.status === 'pending');
    if (pendingOutgoing.length === 0) {
      if (this.connectRefs.outgoingSectionCardEl) {
        this.connectRefs.outgoingSectionCardEl.style.display = 'none';
      }
    } else {
      if (this.connectRefs.outgoingSectionCardEl) {
        this.connectRefs.outgoingSectionCardEl.style.display = 'flex';
      }
      pendingOutgoing.forEach((inv) => {
        const item = document.createElement('div');
        item.className = 'ttm-connect-item';

        const targetLabel = this.outgoingTargetNameCache.get(inv.inviteId) || t('connect.outgoingFallback');
        item.appendChild(createMonogramAvatar(targetLabel, inv.inviteId, 'md'));

        const meta = document.createElement('div');
        meta.className = 'ttm-connect-item-meta';
        const nameEl = document.createElement('div');
        nameEl.className = 'ttm-connect-item-name';
        nameEl.textContent = targetLabel;
        const subEl = document.createElement('div');
        subEl.className = inv.pendingSync ? 'ttm-connect-item-sub is-pending-sync' : 'ttm-connect-item-sub';
        subEl.textContent = inv.pendingSync ? t('connect.awaitingSyncPending') : t('connect.awaitingAcceptance');
        meta.appendChild(nameEl);
        meta.appendChild(subEl);

        const actions = document.createElement('div');
        actions.className = 'ttm-connect-item-actions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
        cancelBtn.textContent = t('common.cancel');
        cancelBtn.addEventListener('click', async () => {
          cancelBtn.disabled = true;
          try {
            await this.events.onCancelInvite?.(inv.inviteId);
          } catch (err) {
            this.showConnectFeedback(this.extractReadableError(err), true);
            cancelBtn.disabled = false;
          }
        });

        actions.appendChild(cancelBtn);
        item.appendChild(meta);
        item.appendChild(actions);
        this.connectRefs.outgoingInvitesListEl.appendChild(item);
      });
    }

    if (this.connectRefs.requestsEmptyCardEl) {
      this.connectRefs.requestsEmptyCardEl.style.display =
        data.incoming.length === 0 &&
        pendingOutgoing.length === 0 &&
        this.incomingMediaRequests.length === 0
          ? 'block'
          : 'none';
    }

    this.renderConversationsList();

    if (this.activeProfileTarget && this.publicProfileModalRefs?.modalEl.style.display === 'flex') {
      this.renderUniversalProfileSheet();
    }
  }

  private setInviteSearchMode(mode: 'username' | 'phone'): void {
    this.inviteMode = mode;
    const isUsername = mode === 'username';
    this.connectRefs.inviteModeUsernameBtnEl?.classList.toggle('is-active', isUsername);
    this.connectRefs.inviteModePhoneBtnEl?.classList.toggle('is-active', !isUsername);
    if (this.connectRefs.connectUsernameWrapEl) {
      this.connectRefs.connectUsernameWrapEl.style.display = isUsername ? 'flex' : 'none';
    }
    if (this.connectRefs.connectUsernameHintEl) {
      this.connectRefs.connectUsernameHintEl.style.display = isUsername ? 'block' : 'none';
    }
    if (this.connectRefs.connectPhoneWrapEl) {
      this.connectRefs.connectPhoneWrapEl.style.display = isUsername ? 'none' : 'flex';
    }
    if (this.connectRefs.connectTargetPreviewEl) {
      this.connectRefs.connectTargetPreviewEl.style.display = isUsername ? 'none' : 'block';
    }
  }

  private async submitDirectUsernameInvite(username: string): Promise<void> {
    if (!this.events.onSendInvite) return;
    this.connectRefs.pendingDirectInviteBtnEl.disabled = true;
    this.connectRefs.pendingDirectInviteBtnEl.textContent = t('connect.invitingBtn');
    this.showConnectFeedback('');
    try {
      await this.events.onSendInvite({ mode: 'username', value: username });
      this.setPendingDirectInviteUsername(null);
    } catch (err) {
      this.showConnectFeedback(this.extractReadableError(err), true);
    } finally {
      this.connectRefs.pendingDirectInviteBtnEl.disabled = false;
      this.connectRefs.pendingDirectInviteBtnEl.textContent = t('connect.inviteBtn');
    }
  }

  public setPendingDirectInviteUsername(
    username: string | null,
    opts?: { switchToConnections?: boolean }
  ): void {
    const clean = (username || '').trim().replace(/^@+/, '');
    this.pendingDirectInviteUsername = clean || null;
    if (!this.connectRefs?.pendingDirectInviteBannerEl) return;
    if (!clean) {
      this.connectRefs.pendingDirectInviteBannerEl.style.display = 'none';
      this.connectRefs.pendingDirectInviteTextEl.textContent = '';
      return;
    }
    this.connectRefs.pendingDirectInviteTextEl.textContent = t('connect.pendingDirectInvite', { username: clean });
    this.connectRefs.pendingDirectInviteBannerEl.style.display = 'flex';
    this.setInviteSearchMode('username');
    if (this.connectRefs.connectUsernameInputEl) {
      this.connectRefs.connectUsernameInputEl.value = `@${clean}`;
    }
    if (opts?.switchToConnections) {
      this.setHubDestination('connections');
      this.setConnectSubtab('invites');
    }
  }

  public updateDirectProfileLink(url: string | null): void {
    this.directProfileUrl = url && url.trim() ? url.trim() : null;
    if (!this.connectRefs?.directLinkBoxEl) return;
    if (!this.directProfileUrl) {
      this.connectRefs.directLinkBoxEl.style.display = 'none';
      this.connectRefs.directLinkUrlEl.textContent = '—';
      return;
    }
    this.connectRefs.directLinkUrlEl.textContent = this.directProfileUrl;
    this.connectRefs.directLinkBoxEl.style.display = 'flex';
  }

  public updateAccountPrivacyState(privacy: UserPrivacySettings): void {
    if (!this.connectRefs?.privacyCardEl) return;
    const isLegacy = false;

    (['public', 'username', 'private'] as AccountVisibilityLevel[]).forEach((lvl) => {
      const radio = this.connectRefs.privacyVisibilityRadios[lvl];
      if (radio) {
        radio.checked = privacy.visibility === lvl;
        radio.disabled = isLegacy;
      }
    });
    if (this.connectRefs.privacyShowUsernameCheckEl) {
      this.connectRefs.privacyShowUsernameCheckEl.checked = privacy.showUsername;
    }
    if (this.connectRefs.privacyShowPhotoCheckEl) {
      this.connectRefs.privacyShowPhotoCheckEl.checked = privacy.showPhoto;
    }
    if (this.connectRefs.privacyNoteInputEl) {
      this.connectRefs.privacyNoteInputEl.value = privacy.publicNote || '';
    }
    syncPrivacyDisclosurePlacementDom({
      disclosureSubEl: this.connectRefs.privacyDisclosureSubEl,
      levelWrappers: this.connectRefs.privacyLevelWrappers,
      visibilityRadios: this.connectRefs.privacyVisibilityRadios,
      showUsernameCheckEl: this.connectRefs.privacyShowUsernameCheckEl,
      showPhotoCheckEl: this.connectRefs.privacyShowPhotoCheckEl,
      noteInputEl: this.connectRefs.privacyNoteInputEl,
      privateBlockedHintEl: this.connectRefs.privacyPrivateBlockedHintEl,
      isLegacyOverride: isLegacy,
    });
    if (this.connectRefs.privacySaveBtnEl) {
      this.connectRefs.privacySaveBtnEl.disabled = isLegacy;
      this.connectRefs.privacySaveBtnEl.style.display = isLegacy ? 'none' : '';
      this.connectRefs.privacySaveBtnEl.classList.remove('is-dirty');
    }
    if (this.connectRefs.privacyLegacyHintEl) {
      this.connectRefs.privacyLegacyHintEl.style.display = isLegacy ? 'block' : 'none';
    }
  }

  public filterBlockedFromPublicDirectory(blockedUids: ReadonlySet<string>): void {
    if (!blockedUids || blockedUids.size === 0) return;
    this.datingPanel?.filterBlockedCandidates(blockedUids);
    if (this.activeProfileTarget && blockedUids.has(this.activeProfileTarget.uid)) {
      this.closePublicProfileModal();
    }
  }

  public async refreshPublicDirectory(): Promise<void> {
    if (!this.events.onLoadPublicDirectory || this.publicDirLoading) return;
    this.publicDirLoading = true;
    let nextEntries: PublicDirectoryEntry[] = [];
    try {
      const res = await this.events.onLoadPublicDirectory(undefined);
      nextEntries = res.entries || [];
      this.publicDirHasMore = Boolean(res.hasMore);
      this.publicDirNextCursor = res.nextCursorUpdatedAt;
    } catch {
      // noop: diretório permanece com entradas anteriores/vazias
    } finally {
      this.publicDirLoading = false;
      this.datingPanel?.setDirectoryEntries(nextEntries, this.publicDirHasMore);
    }
  }

  private async loadMorePublicDirectory(): Promise<void> {
    if (!this.events.onLoadPublicDirectory || this.publicDirLoading || !this.publicDirNextCursor) {
      return;
    }
    this.publicDirLoading = true;
    try {
      const res = await this.events.onLoadPublicDirectory(this.publicDirNextCursor);
      const currentEntries = this.datingPanel?.getDirectoryEntries() || [];
      const existingUids = new Set(currentEntries.map((e) => e.uid));
      const nextEntries = (res.entries || []).filter((e) => !existingUids.has(e.uid));
      this.publicDirHasMore = Boolean(res.hasMore);
      this.publicDirNextCursor = res.nextCursorUpdatedAt;
      this.datingPanel?.setDirectoryEntries(
        [...currentEntries, ...nextEntries],
        this.publicDirHasMore
      );
    } catch {
      // noop: preserva entradas já carregadas
    } finally {
      this.publicDirLoading = false;
    }
  }

  private getDirectoryPeerRelation(targetUid: string): {
    status: 'idle' | 'outgoing' | 'incoming' | 'connected';
    incomingInvite?: ConversationInvite;
    conversation?: Conversation;
    pendingSync?: boolean;
  } {
    const conv = this.lastHubData?.conversations.find(
      (c) => c.participantA === targetUid || c.participantB === targetUid
    );
    if (conv) {
      return { status: 'connected', conversation: conv };
    }
    const incoming = this.lastHubData?.incoming.find((inv) => inv.fromUid === targetUid);
    if (incoming) {
      return { status: 'incoming', incomingInvite: incoming };
    }
    const outgoing = this.lastHubData?.outgoing.find(
      (inv) => inv.toUid === targetUid && inv.status === 'pending'
    );
    if (outgoing) {
      return { status: 'outgoing', pendingSync: Boolean(outgoing.pendingSync) };
    }
    return { status: 'idle' };
  }

  private findActiveMatchForPeer(peerUid: string): DatingMatch | null {
    const myUid = this.currentSession?.userId || '';
    if (!peerUid || !myUid) return null;
    return (
      this.lastDatingMatches.find(
        (m) =>
          m.status === 'matched' &&
          (m.participantA === peerUid || m.participantB === peerUid)
      ) || null
    );
  }

  // ====================================================================
  // FOLHA UNIVERSAL DE PERFIL (LAZY)
  // ====================================================================

  private renderUniversalProfileSheet(): void {
    const target = this.activeProfileTarget;
    const refs = this.publicProfileModalRefs;
    if (!target || !refs) return;

    const myUid = this.currentSession?.userId || '';
    const isSelf = Boolean(myUid && target.uid === myUid);
    const isLegacyTarget = false;

    renderPublicProfileDrawerHeaderAndBio({
      refs,
      target,
      myUid,
      isSelf,
      isLegacyTarget,
      isPhotoExpanded: this.isProfilePhotoExpanded,
      isBlockConfirmPending: this.isPublicProfileBlockConfirmPending,
      activities: this.activities,
      resolveAccountPhoto: (uid) => this.resolveAccountAvatarPhoto(uid),
    });

    this.isPublicProfileMoreOpen = false;
    this.resetPublicProfileBlockConfirmState();
    this.syncPublicProfileMoreMenuUI();

    this.syncUniversalProfileActions(target, isSelf, isLegacyTarget);
    this.renderProfileActivitySection(target, isSelf, isLegacyTarget);
    this.renderProfileContextSection(target, isSelf, isLegacyTarget);
  }

  private resetPublicProfileBlockConfirmState(): void {
    if (this.publicProfileBlockConfirmTimerId) {
      clearTimeout(this.publicProfileBlockConfirmTimerId);
      this.publicProfileBlockConfirmTimerId = null;
    }
    this.isPublicProfileBlockConfirmPending = false;
    if (this.publicProfileModalRefs?.blockBtnEl) {
      this.publicProfileModalRefs.blockBtnEl.classList.remove('is-confirming');
      this.publicProfileModalRefs.blockBtnEl.textContent = t('dating.blockBtn');
    }
  }

  private syncPublicProfileMoreMenuUI(): void {
    if (this.publicProfileModalRefs?.moreBtnEl) {
      this.publicProfileModalRefs.moreBtnEl.setAttribute(
        'aria-expanded',
        this.isPublicProfileMoreOpen ? 'true' : 'false'
      );
    }
    if (this.publicProfileModalRefs?.moreMenuEl) {
      this.publicProfileModalRefs.moreMenuEl.style.display = this.isPublicProfileMoreOpen ? 'flex' : 'none';
    }
  }

  private syncUniversalProfileActions(
    target: ExplorableProfileTarget,
    isSelf: boolean,
    isLegacyTarget: boolean
  ): void {
    const refs = this.publicProfileModalRefs;
    if (!refs) return;
    const primaryBtn = refs.primaryBtnEl;
    const secondaryBtn = refs.secondaryBtnEl;
    const inviteBtn = refs.inviteBtnEl;
    primaryBtn.disabled = false;
    secondaryBtn.disabled = false;
    inviteBtn.disabled = false;
    primaryBtn.onclick = null;
    secondaryBtn.onclick = null;
    inviteBtn.onclick = null;
    primaryBtn.style.display = 'inline-flex';
    secondaryBtn.style.display = 'none';
    inviteBtn.style.display = 'none';
    refs.icebreakersWrapEl.style.display = 'none';
    refs.icebreakersListEl.innerHTML = '';

    if (isSelf) {
      primaryBtn.textContent = t('explore.editMyProfileAction');
      primaryBtn.onclick = () => {
        this.closePublicProfileModal();
        this.setHubDestination('discover');
        this.datingPanel?.openProfileEditor();
      };
      return;
    }

    const rel = this.getDirectoryPeerRelation(target.uid);
    const activeMatch = this.findActiveMatchForPeer(target.uid);
    const connectedConvId =
      rel.conversation?.conversationId || activeMatch?.conversationId || target.conversationId || null;
    const isConnected =
      rel.status === 'connected' ||
      Boolean(activeMatch) ||
      (target.source === 'chat' && Boolean(connectedConvId));

    if (isConnected && connectedConvId) {
      primaryBtn.textContent = t('explore.connected');
      primaryBtn.onclick = async () => {
        primaryBtn.disabled = true;
        try {
          if (activeMatch && this.events.onOpenDatingMatchChat) {
            await this.events.onOpenDatingMatchChat(activeMatch);
          } else {
            await this.events.onOpenConversation?.(connectedConvId);
          }
          this.closePublicProfileModal();
        } catch (err) {
          this.showTemporaryNotice(this.extractReadableError(err));
          primaryBtn.disabled = false;
        }
      };

      if (this.events.onPrefillChatConversation) {
        const icebreakers = buildProfileIcebreakerSuggestions(target, {
          byPrompt: (question, answer, name) =>
            t('explore.icebreakerPrompt', { name, question, answer }),
          byInterest: (interest, name) =>
            t('explore.icebreakerInterest', { name, interest }),
          byCity: (city, name) => t('explore.icebreakerCity', { name, city }),
          byIntent: (intentLabel, name) => t('explore.icebreakerIntent', { name, intent: intentLabel }),
          generic: (name) => t('explore.icebreakerGeneric', { name }),
          resolvePromptLabel: (qId) => t(`dating.promptQuestion.${qId}`),
          resolveInterestLabel: (tag) => t(`dating.interestTag.${tag}`),
          intentLabels: {
            serious: t('dating.intentSerious'),
            meet_people: t('dating.intentMeetPeople'),
            chat: t('dating.intentChat'),
          },
        });
        if (icebreakers.length > 0) {
          refs.icebreakersTitleEl.textContent = t('explore.icebreakerTitle');
          icebreakers.forEach((prompt) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ttm-profile-icebreaker-btn';
            btn.textContent = prompt;
            btn.addEventListener('click', async () => {
              btn.disabled = true;
              try {
                await this.events.onPrefillChatConversation?.(connectedConvId, prompt);
                this.closePublicProfileModal();
              } catch (err) {
                this.showTemporaryNotice(this.extractReadableError(err));
                btn.disabled = false;
              }
            });
            refs.icebreakersListEl.appendChild(btn);
          });
          refs.icebreakersWrapEl.style.display = 'flex';
        }
      }
      return;
    }

    const canInvite =
      !isLegacyTarget &&
      Boolean(target.username || (target.publicLoaded && target.talk2tmId));

    const bindInviteAction = (btn: HTMLButtonElement) => {
      btn.textContent = t('explore.inviteAction');
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = t('connect.invitingBtn');
        try {
          if (this.events.onInviteExplorableProfile) {
            await this.events.onInviteExplorableProfile(target);
          } else if (this.events.onInviteDirectoryPerson && target.talk2tmId) {
            await this.events.onInviteDirectoryPerson({
              uid: target.uid,
              talk2tmId: target.talk2tmId,
              displayName: target.displayName,
              username: target.username,
              photoUrl: target.photoUrl,
              publicNote: target.publicNote,
              visibility: 'public',
              active: true,
              updatedAt: new Date().toISOString(),
            });
          }
          if (this.activeProfileTarget) {
            this.syncUniversalProfileActions(this.activeProfileTarget, isSelf, isLegacyTarget);
          }
        } catch (err) {
          this.showTemporaryNotice(this.extractReadableError(err));
          btn.disabled = false;
          btn.textContent = t('explore.inviteAction');
        }
      };
    };

    if (target.source === 'dating') {
      primaryBtn.textContent = t('explore.likeAction');
      primaryBtn.onclick = async () => {
        this.closePublicProfileModal();
        await this.datingPanel?.triggerLikeForCandidate(target.uid);
      };
      secondaryBtn.style.display = 'inline-flex';
      secondaryBtn.textContent = t('explore.passAction');
      secondaryBtn.onclick = async () => {
        this.closePublicProfileModal();
        await this.datingPanel?.triggerPassForCandidate(target.uid);
      };
      if (rel.status === 'outgoing') {
        inviteBtn.style.display = 'inline-flex';
        inviteBtn.textContent = rel.pendingSync
          ? t('connect.awaitingSyncPending')
          : t('explore.inviteSent');
        inviteBtn.disabled = true;
      } else if (rel.status === 'incoming' && rel.incomingInvite) {
        inviteBtn.style.display = 'inline-flex';
        inviteBtn.textContent = t('explore.acceptInvite');
        inviteBtn.onclick = async () => {
          inviteBtn.disabled = true;
          try {
            await this.events.onAcceptInvite?.(rel.incomingInvite!);
            this.closePublicProfileModal();
          } catch (err) {
            this.showTemporaryNotice(this.extractReadableError(err));
            inviteBtn.disabled = false;
          }
        };
      } else if (
        canInvite &&
        (this.events.onInviteExplorableProfile || this.events.onInviteDirectoryPerson)
      ) {
        inviteBtn.style.display = 'inline-flex';
        bindInviteAction(inviteBtn);
      }
      return;
    }

    if (rel.status === 'outgoing') {
      primaryBtn.textContent = rel.pendingSync ? t('connect.awaitingSyncPending') : t('explore.inviteSent');
      primaryBtn.disabled = true;
      return;
    }

    if (rel.status === 'incoming' && rel.incomingInvite) {
      primaryBtn.textContent = t('explore.acceptInvite');
      primaryBtn.onclick = async () => {
        primaryBtn.disabled = true;
        secondaryBtn.disabled = true;
        try {
          await this.events.onAcceptInvite?.(rel.incomingInvite!);
          this.closePublicProfileModal();
        } catch (err) {
          this.showTemporaryNotice(this.extractReadableError(err));
          primaryBtn.disabled = false;
          secondaryBtn.disabled = false;
        }
      };
      secondaryBtn.style.display = 'inline-flex';
      secondaryBtn.textContent = t('explore.declineInvite');
      secondaryBtn.onclick = async () => {
        primaryBtn.disabled = true;
        secondaryBtn.disabled = true;
        try {
          await this.events.onDeclineInvite?.(rel.incomingInvite!.inviteId);
          this.closePublicProfileModal();
        } catch (err) {
          this.showTemporaryNotice(this.extractReadableError(err));
          primaryBtn.disabled = false;
          secondaryBtn.disabled = false;
        }
      };
      return;
    }

    if (canInvite && (this.events.onInviteExplorableProfile || this.events.onInviteDirectoryPerson)) {
      bindInviteAction(primaryBtn);
      return;
    }

    primaryBtn.style.display = 'none';
  }

  public openUniversalProfileSheet(target: ExplorableProfileTarget): void {
    if (!target?.uid) return;
    const refs = this.ensurePublicProfileModal();
    const fetchNonce = ++this.activeProfileFetchNonce;
    this.isProfilePhotoExpanded = false;
    const hasExplicitNoPhoto =
      target.photoUrl === null &&
      Boolean(target.datingLoaded || target.publicLoaded || target.source === 'people');
    this.activeProfileTarget = {
      ...target,
      photoUrl: hasExplicitNoPhoto
        ? null
        : target.photoUrl || this.resolveAccountAvatarPhoto(target.uid) || null,
    };

    const needsBackgroundFetch = Boolean(
      this.events.onFetchExplorableProfile && (!target.datingLoaded || !target.publicLoaded)
    );
    refs.loadingEl.textContent = t('explore.loadingDetails');
    refs.loadingEl.style.display = needsBackgroundFetch ? 'block' : 'none';

    this.renderUniversalProfileSheet();
    refs.scrollEl.scrollTop = 0;
    refs.modalEl.style.display = 'flex';

    if (needsBackgroundFetch && this.events.onFetchExplorableProfile) {
      void this.events
        .onFetchExplorableProfile(target.uid)
        .then((enriched) => {
          if (
            this.activeProfileFetchNonce !== fetchNonce ||
            !this.activeProfileTarget ||
            this.activeProfileTarget.uid !== target.uid ||
            this.publicProfileModalRefs?.modalEl.style.display !== 'flex'
          ) {
            return;
          }
          refs.loadingEl.style.display = 'none';
          if (enriched) {
            this.activeProfileTarget = mergeExplorableProfileTarget(
              this.activeProfileTarget,
              enriched
            );
            this.renderUniversalProfileSheet();
          }
        })
        .catch(() => {
          if (this.activeProfileFetchNonce === fetchNonce && this.publicProfileModalRefs?.loadingEl) {
            this.publicProfileModalRefs.loadingEl.style.display = 'none';
          }
        });
    }
  }

  public closePublicProfileModal(): void {
    this.activeProfileFetchNonce++;
    this.profileContextNonce++;
    this.activeProfileTarget = null;
    this.isProfilePhotoExpanded = false;
    this.isPublicProfileMoreOpen = false;
    this.resetPublicProfileBlockConfirmState();
    this.syncPublicProfileMoreMenuUI();
    if (!this.publicProfileModalRefs) return;
    this.publicProfileModalRefs.loadingEl.style.display = 'none';
    this.publicProfileModalRefs.contextSectionEl.style.display = 'none';
    this.publicProfileModalRefs.activityBoxEl.style.display = 'none';
    this.publicProfileModalRefs.modalEl.style.display = 'none';
  }

  // ====================================================================
  // CHAT, MENSAGENS, SELEÇÃO & MÍDIA
  // ====================================================================

  public isChatActive(): boolean {
    return this.chatRefs?.chatViewEl ? this.chatRefs.chatViewEl.style.display === 'flex' : false;
  }

  public setCalculatorUnreadDot(active: boolean): void {
    this.lockScreen?.setUnreadDot(active);
  }

  public hasCalculatorUnreadDot(): boolean {
    return Boolean(this.lockScreen?.hasUnreadDot());
  }

  public clearMessages(): void {
    this.renderedMessageIds.clear();
    this.renderedMessages.clear();
    this.selectedMessageIds.clear();
    this.renderedVaultMedia.clear();
    this.chatMediaTransferProgress.clear();
    if (this.chatRefs?.msgListEl) {
      this.chatRefs.msgListEl.innerHTML = '';
    }
  }

  public showChatView(session: UserSession, room?: Room): void {
    this.appWrapper.classList.remove('is-hub-active');
    this.currentSession = session;
    this.closeSettingsModal();
    this.closeReportModal();
    this.closePublicProfileModal();
    this.setChatBlockedState(false);
    this.currentChatPartnerUid = null;
    this.currentChatPartnerName = '';
    if (this.chatRefs.chatProposeActivityBtnEl) {
      this.chatRefs.chatProposeActivityBtnEl.style.display = 'none';
    }
    if (this.chatRefs.chatMissionCardEl) {
      this.chatRefs.chatMissionCardEl.style.display = 'none';
    }
    if (this.chatRefs.mediaAttachBtnEl) {
      this.chatRefs.mediaAttachBtnEl.style.display =
        session.talk2tmId && session.conversationId ? 'inline-flex' : 'none';
    }
    this.lockScreen.hide();
    this.passRefs.viewEl.style.display = 'none';
    if (this.landingRefs?.viewEl) this.landingRefs.viewEl.style.display = 'none';
    this.onboardingRefs.viewEl.style.display = 'none';
    this.recoveryRefs.viewEl.style.display = 'none';
    this.connectRefs.connectViewEl.style.display = 'none';
    this.headerEl.style.display = 'flex';
    this.connectionsBtnEl.style.display = session.talk2tmId ? 'inline-flex' : 'none';
    this.chatRefs.chatViewEl.style.display = 'flex';
    if (session.talk2tmId && session.conversationId) {
      this.activeChatConvId = session.conversationId;
      this.appWrapper.classList.add('is-desktop-split');
      this.applyHubDestinationDom('connections');
      this.setConnectSubtab('chats');
      this.syncActiveConversationHighlight();
      if (!this.lastHubData && session.userId) {
        void getLocalConversationsForUser(session.userId)
          .then((convs) => {
            if (this.currentSession?.userId === session.userId && !this.lastHubData && convs.length > 0) {
              this.updateConnectHubData({ incoming: [], outgoing: [], conversations: convs });
            }
          })
          .catch(() => {});
      }
    } else {
      this.activeChatConvId = null;
      this.appWrapper.classList.remove('is-desktop-split');
    }
    this.clearMessages();
    if (room) {
      this.currentRoom = room;
      this.updateRoomInfo(room, session);
      this.updateReadReceipts(room, session);
    } else if (session.talk2tmId) {
      this.renderRoomInfoStrip(
        t('chat.bilateralLabel'),
        t('chat.selfTag', { name: session.displayName }),
        'waiting'
      );
    }
    const activeChannelId = session.conversationId || session.roomId || room?.roomId || '';
    const restoredDraft =
      activeChannelId && session.userId ? loadReloadDraft(activeChannelId, session.userId) : null;
    if (this.chatRefs.msgInputEl) {
      this.chatRefs.msgInputEl.value = restoredDraft || '';
      if (this.chatRefs.charCountEl) {
        this.chatRefs.charCountEl.textContent = `${this.chatRefs.msgInputEl.value.length}/2000`;
      }
    }
    setTimeout(() => {
      if (!this.isChatBlocked) {
        this.chatRefs.msgInputEl.focus();
      }
    }, 100);
  }

  public persistUnsentDraftBeforeReload(): void {
    if (!this.currentSession || !this.chatRefs?.msgInputEl) return;
    const channelId =
      this.currentSession.conversationId ||
      this.currentSession.roomId ||
      this.currentRoom?.roomId ||
      '';
    const uid = this.currentSession.userId || '';
    if (!channelId || !uid) return;
    saveReloadDraft({
      channelId,
      uid,
      text: this.chatRefs.msgInputEl.value,
    });
  }

  public updateConnectionState(state: ConnectionState): void {
    this.lastConnectionState = state;
    const stateKey =
      state === 'online'
        ? 'chat.netState.online'
        : state === 'offline'
          ? 'chat.netState.offline'
          : state === 'sincronizando'
            ? 'chat.netState.syncing'
            : 'chat.netState.connecting';
    const netLabel = t('chat.networkTitle', { state: t(stateKey) });
    this.statusEl.setAttribute('data-state', state);
    this.statusEl.setAttribute('title', netLabel);
    this.statusEl.setAttribute('aria-label', netLabel);
    if (state === 'online') {
      this.statusEl.classList.add('is-online');
      this.statusEl.classList.remove('is-offline');
    } else if (state === 'offline') {
      this.statusEl.classList.add('is-offline');
      this.statusEl.classList.remove('is-online');
    } else {
      this.statusEl.classList.remove('is-online', 'is-offline');
    }
  }

  private getBackArrowIconSvg(): string {
    return `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg>`;
  }

  private getPadlockIconSvg(): string {
    return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
  }

  private getNetworkIconSvg(): string {
    return `<svg class="ttm-net-icon" viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><rect x="2" y="16" width="3.5" height="5" rx="0.8"/><rect x="7.5" y="12" width="3.5" height="9" rx="0.8"/><rect x="13" y="7" width="3.5" height="14" rx="0.8"/><rect x="18.5" y="2" width="3.5" height="19" rx="0.8"/></svg>`;
  }

  private getSettingsIconSvg(): string {
    return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
  }

  public prefillChatMessage(draftText: string): void {
    if (!this.chatRefs?.msgInputEl) return;
    const cleaned = draftText.trim();
    if (!cleaned) return;
    this.chatRefs.msgInputEl.value = cleaned;
    if (this.chatRefs.charCountEl) {
      this.chatRefs.charCountEl.textContent = `${this.chatRefs.msgInputEl.value.length}/2000`;
    }
    const activeChannelId = this.currentSession?.conversationId || this.currentSession?.roomId || '';
    if (activeChannelId && this.currentSession?.userId) {
      saveReloadDraft({
        channelId: activeChannelId,
        uid: this.currentSession.userId,
        text: cleaned,
      });
    }
    setTimeout(() => {
      if (!this.isChatBlocked && this.chatRefs?.msgInputEl) {
        this.chatRefs.msgInputEl.focus();
        const len = this.chatRefs.msgInputEl.value.length;
        try {
          this.chatRefs.msgInputEl.setSelectionRange(len, len);
        } catch {
          // Ignore selection errors on unsupported inputs
        }
      }
    }, 60);
  }

  private renderRoomInfoStrip(
    primaryText: string,
    secondaryText?: string,
    presenceState: 'connected' | 'waiting' | 'selection' | null = null,
    inspectPartner?: {
      uid: string;
      displayName: string;
      talk2tmId?: string;
      conversationId?: string;
    } | null
  ): void {
    this.roomInfoEl.innerHTML = '';
    if (!primaryText && !secondaryText) return;

    const primaryWrap = document.createElement('span');
    primaryWrap.className = 'ttm-room-primary';
    if (presenceState === 'connected' || presenceState === 'waiting') {
      const dot = document.createElement('span');
      dot.className = `ttm-room-dot ${presenceState === 'connected' ? 'is-connected' : 'is-waiting'}`;
      dot.setAttribute('aria-hidden', 'true');
      primaryWrap.appendChild(dot);
    }

    if (inspectPartner && inspectPartner.uid && presenceState === 'connected') {
      const partnerBtn = document.createElement('button');
      partnerBtn.type = 'button';
      partnerBtn.className = 'ttm-room-partner ttm-room-partner-btn';
      partnerBtn.setAttribute('aria-label', t('explore.viewProfileAria', { name: primaryText }));
      const nameSpan = document.createElement('span');
      nameSpan.textContent = primaryText;
      const chevSpan = document.createElement('span');
      chevSpan.className = 'ttm-inspect-chevron';
      chevSpan.setAttribute('aria-hidden', 'true');
      chevSpan.textContent = '›';
      partnerBtn.appendChild(nameSpan);
      partnerBtn.appendChild(chevSpan);
      partnerBtn.addEventListener('click', () => {
        this.openUniversalProfileSheet({
          uid: inspectPartner.uid,
          talk2tmId: inspectPartner.talk2tmId,
          displayName: inspectPartner.displayName || primaryText,
          conversationId: inspectPartner.conversationId,
          source: 'chat',
        });
      });
      primaryWrap.appendChild(partnerBtn);
    } else {
      const primaryLabel = document.createElement('span');
      primaryLabel.className = presenceState === 'selection' ? 'ttm-room-selection-label' : 'ttm-room-partner';
      primaryLabel.textContent = primaryText;
      primaryWrap.appendChild(primaryLabel);
    }
    this.roomInfoEl.appendChild(primaryWrap);

    if (secondaryText) {
      const secondaryEl = document.createElement('span');
      secondaryEl.className = 'ttm-room-self';
      secondaryEl.textContent = secondaryText;
      this.roomInfoEl.appendChild(secondaryEl);
    }
  }

  public updateRoomInfo(room: Room, session: UserSession): void {
    this.currentRoom = room;
    this.currentSession = session;
    this.connectionsBtnEl.style.display = session.talk2tmId ? 'inline-flex' : 'none';

    let partnerName = '';
    let partnerUid: string | null = null;
    if (session.conversationId) {
      if (room.participantA === session.userId) {
        partnerName = room.participantBName || '';
        partnerUid = room.participantB || null;
      } else if (room.participantB === session.userId) {
        partnerName = room.participantAName || '';
        partnerUid = room.participantA || null;
      } else {
        partnerName =
          room.participantAName === session.displayName
            ? room.participantBName || ''
            : room.participantAName || '';
      }
    } else {
      const isTruman = session.displayName === 'Truman';
      partnerName = isTruman ? 'Mãezinha' : 'Truman';
    }

    this.currentChatPartnerUid = partnerUid;
    this.currentChatPartnerName = partnerName;
    if (this.chatRefs.chatProposeActivityBtnEl) {
      this.chatRefs.chatProposeActivityBtnEl.style.display =
        session.talk2tmId && session.conversationId && partnerUid && !this.isChatBlocked
          ? 'inline-block'
          : 'none';
    }
    if (this.chatRefs.mediaAttachBtnEl) {
      this.chatRefs.mediaAttachBtnEl.style.display =
        session.talk2tmId && session.conversationId && partnerUid ? 'inline-flex' : 'none';
    }
    this.renderChatMissionCard();

    const isConnected = Boolean(room.participantB && room.participantB !== '');
    const primaryText = isConnected
      ? partnerName || t('chat.roomDefaultPartner')
      : t('chat.roomWaiting');
    const secondaryText = t('chat.selfTag', { name: session.displayName });

    let inspectPartner: {
      uid: string;
      displayName: string;
      talk2tmId?: string;
      conversationId?: string;
    } | null = null;
    if (isConnected && partnerUid && session.conversationId) {
      const conv = this.lastHubData?.conversations.find(
        (c) => c.conversationId === session.conversationId
      );
      const talk2tmId = conv
        ? conv.participantA === partnerUid
          ? conv.talk2tmIdA
          : conv.talk2tmIdB
        : undefined;
      inspectPartner = {
        uid: partnerUid,
        displayName: partnerName || t('connect.defaultContact'),
        talk2tmId,
        conversationId: session.conversationId,
      };
    }

    if (!this.isSelectionMode) {
      this.renderRoomInfoStrip(
        primaryText,
        secondaryText,
        isConnected ? 'connected' : 'waiting',
        inspectPartner
      );
    }
  }

  public setHasOlderMessages(hasOlder: boolean): void {
    this.chatRefs.loadOlderBtn.style.display = hasOlder ? 'inline-block' : 'none';
  }

  public getPartnerLastReadTime(): string | null {
    if (!this.currentRoom || !this.currentSession) return null;
    return getPartnerLastRead(this.currentRoom, this.currentSession.displayName, this.currentSession.userId);
  }

  public computeMessageStatus(msg: Message, isSelf: boolean): { text: string; dataStatus: string; title: string } {
    if (!isSelf) {
      return { text: '', dataStatus: 'incoming', title: '' };
    }
    if (msg.status === 'pending') {
      return { text: '·', dataStatus: 'pending', title: t('chat.msgStatusPending') };
    }

    const partnerReadTime = this.getPartnerLastReadTime();
    if (msg.status === 'read' || (partnerReadTime && partnerReadTime >= msg.createdAt)) {
      return { text: '✓✓', dataStatus: 'read', title: t('chat.msgStatusRead') };
    }

    return { text: '✓', dataStatus: 'synced', title: t('chat.msgStatusSent') };
  }

  public updateReadReceipts(room: Room, session: UserSession): void {
    this.currentRoom = room;
    this.currentSession = session;
    const partnerReadTime = getPartnerLastRead(room, session.displayName, session.userId);
    if (!partnerReadTime) return;

    for (const [messageId, item] of this.renderedMessages.entries()) {
      const isOwn =
        item.isSelf ||
        item.msg.sender === session.displayName ||
        item.msg.senderId === session.userId ||
        (Boolean(session.talk2tmId) && item.msg.senderTalk2tmId === session.talk2tmId);
      if (isOwn && item.msg.status !== 'pending') {
        item.isSelf = true;
        const isRead = partnerReadTime >= item.msg.createdAt;
        if (isRead) {
          item.msg.status = 'read';
          const row = document.getElementById(`ttm-msg-${messageId}`);
          if (row) {
            row.classList.add('ttm-msg-self');
            let statusSpan = row.querySelector('.msg-status') as HTMLElement | null;
            if (!statusSpan) {
              statusSpan = document.createElement('span');
              statusSpan.className = 'msg-status';
              const delBtn = row.querySelector('.ttm-msg-del');
              if (delBtn) {
                row.insertBefore(statusSpan, delBtn);
              } else {
                row.appendChild(statusSpan);
              }
            }
            statusSpan.textContent = '✓✓';
            statusSpan.setAttribute('data-status', 'read');
            statusSpan.setAttribute('title', t('chat.msgStatusRead'));
          }
        }
      }
    }
  }

  public appendOrUpdateMessage(msg: Message, isSelf: boolean): void {
    this.renderedMessages.set(msg.messageId, { msg, isSelf });
    const statusInfo = this.computeMessageStatus(msg, isSelf);

    const existingRow = document.getElementById(`ttm-msg-${msg.messageId}`);
    if (existingRow || this.renderedMessageIds.has(msg.messageId)) {
      if (existingRow) {
        existingRow.setAttribute('data-created-at', msg.createdAt);
        if (isSelf) {
          existingRow.classList.add('ttm-msg-self');
          let statusSpan = existingRow.querySelector('.msg-status') as HTMLElement | null;
          if (!statusSpan) {
            statusSpan = document.createElement('span');
            statusSpan.className = 'msg-status';
            const delBtn = existingRow.querySelector('.ttm-msg-del');
            if (delBtn) {
              existingRow.insertBefore(statusSpan, delBtn);
            } else {
              existingRow.appendChild(statusSpan);
            }
          }
          statusSpan.textContent = statusInfo.text;
          statusSpan.setAttribute('data-status', statusInfo.dataStatus);
          if (statusInfo.title) statusSpan.setAttribute('title', statusInfo.title);
        }
      }
      return;
    }

    const rowEl = buildMessageRowDom({
      msg,
      isSelf,
      statusInfo,
      isSelected: this.isSelectionMode && this.selectedMessageIds.has(msg.messageId),
      sessionConversationId: this.currentSession?.conversationId,
      hasTalk2tmId: Boolean(this.currentSession?.talk2tmId),
      onDeleteSingle: (id) => this.deleteSingleMessage(id),
      onOpenReport: (ctx) => this.openReportModal(ctx),
      attachSelectionHandlers: (el, id) => this.attachMessageSelectionHandlers(el, id),
    });

    let insertBeforeNode: ChildNode | null = null;
    const children = this.chatRefs.msgListEl.children;
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i] as HTMLElement;
      const childCreatedAt = child.getAttribute('data-created-at');
      if (!childCreatedAt) continue;
      if (childCreatedAt > msg.createdAt) {
        insertBeforeNode = child;
      } else {
        break;
      }
    }

    if (insertBeforeNode) {
      this.chatRefs.msgListEl.insertBefore(rowEl, insertBeforeNode);
      syncConversationTimeBoundariesDom(this.chatRefs.msgListEl);
    } else {
      this.chatRefs.msgListEl.appendChild(rowEl);
      syncConversationTimeBoundariesDom(this.chatRefs.msgListEl);
      this.scrollToBottom();
    }
    this.renderedMessageIds.add(msg.messageId);
  }

  public prependMessages(messages: Message[], currentUserId: string, currentUserName?: string): void {
    if (messages.length === 0) return;

    const previousHeight = this.chatRefs.msgListEl.scrollHeight;
    const fragment = document.createDocumentFragment();

    messages.forEach((msg) => {
      if (this.renderedMessageIds.has(msg.messageId)) return;

      const isSelf =
        msg.senderId === currentUserId ||
        (Boolean(currentUserName) && msg.sender === currentUserName);
      this.renderedMessages.set(msg.messageId, { msg, isSelf });
      const statusInfo = this.computeMessageStatus(msg, isSelf);

      const rowEl = buildMessageRowDom({
        msg,
        isSelf,
        statusInfo,
        isSelected: this.isSelectionMode && this.selectedMessageIds.has(msg.messageId),
        sessionConversationId: this.currentSession?.conversationId,
        hasTalk2tmId: Boolean(this.currentSession?.talk2tmId),
        onDeleteSingle: (id) => this.deleteSingleMessage(id),
        onOpenReport: (ctx) => this.openReportModal(ctx),
        attachSelectionHandlers: (el, id) => this.attachMessageSelectionHandlers(el, id),
      });

      fragment.appendChild(rowEl);
      this.renderedMessageIds.add(msg.messageId);
    });

    this.chatRefs.msgListEl.insertBefore(fragment, this.chatRefs.msgListEl.firstChild);
    syncConversationTimeBoundariesDom(this.chatRefs.msgListEl);
    this.chatRefs.msgListEl.scrollTop = this.chatRefs.msgListEl.scrollHeight - previousHeight;
  }

  private attachMessageSelectionHandlers(rowEl: HTMLElement, messageId: string): void {
    let touchStartTime = 0;
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let touchStartX = 0;
    let touchStartY = 0;

    const cancelTimer = () => {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };

    let wasLongPressTriggered = false;

    rowEl.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        if (e.touches.length > 1) {
          cancelTimer();
          return;
        }
        const touch = e.touches[0];
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        touchStartTime = Date.now();
        wasLongPressTriggered = false;

        cancelTimer();
        if (!this.isSelectionMode) {
          longPressTimer = setTimeout(() => {
            wasLongPressTriggered = true;
            this.enterSelectionMode(messageId);
            try {
              if (typeof navigator !== 'undefined' && navigator.vibrate) {
                navigator.vibrate(40);
              }
            } catch {
              // Silencioso
            }
          }, 500);
        }
      },
      { passive: true }
    );

    rowEl.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        if (!longPressTimer) return;
        const touch = e.touches[0];
        const dx = Math.abs(touch.clientX - touchStartX);
        const dy = Math.abs(touch.clientY - touchStartY);
        if (dx > 10 || dy > 10) {
          cancelTimer();
        }
      },
      { passive: true }
    );

    rowEl.addEventListener('touchend', () => {
      cancelTimer();
      if (wasLongPressTriggered) {
        wasLongPressTriggered = false;
        return;
      }
      if (this.isSelectionMode) {
        this.toggleMessageSelection(messageId);
      }
    });

    rowEl.addEventListener('touchcancel', () => {
      cancelTimer();
      wasLongPressTriggered = false;
    });

    let mouseStartX = 0;
    let mouseStartY = 0;
    let wasMouseLongPressTriggered = false;

    rowEl.addEventListener('mousedown', (e: MouseEvent) => {
      if (e.button !== 0) return;
      cancelTimer();
      mouseStartX = e.clientX;
      mouseStartY = e.clientY;
      wasMouseLongPressTriggered = false;
      if (!this.isSelectionMode) {
        longPressTimer = setTimeout(() => {
          wasMouseLongPressTriggered = true;
          this.enterSelectionMode(messageId);
        }, 500);
      }
    });

    rowEl.addEventListener('mousemove', (e: MouseEvent) => {
      if (!longPressTimer) return;
      const dx = Math.abs(e.clientX - mouseStartX);
      const dy = Math.abs(e.clientY - mouseStartY);
      if (dx > 8 || dy > 8) {
        cancelTimer();
      }
    });

    rowEl.addEventListener('mouseup', () => {
      cancelTimer();
    });

    rowEl.addEventListener('click', (e: MouseEvent) => {
      if (wasMouseLongPressTriggered) {
        wasMouseLongPressTriggered = false;
        e.preventDefault();
        return;
      }
      if (this.isSelectionMode) {
        e.preventDefault();
        this.toggleMessageSelection(messageId);
      }
    });

    rowEl.addEventListener('contextmenu', (e: MouseEvent) => {
      if (this.isSelectionMode || Date.now() - touchStartTime < 800) {
        e.preventDefault();
      }
    });
  }

  public enterSelectionMode(initialMessageId: string): void {
    this.isSelectionMode = true;
    this.selectedMessageIds.clear();
    this.selectedMessageIds.add(initialMessageId);

    this.chatRefs.msgListEl.classList.add('ttm-selecting-mode');
    const row = document.getElementById(`ttm-msg-${initialMessageId}`);
    if (row) {
      row.classList.add('ttm-msg-selected');
    }

    this.chatRefs.sendFormEl.style.display = 'none';
    this.chatRefs.selectionBarEl.style.display = 'flex';
    this.resetDeleteButtonState();
    this.updateSelectionUI();
  }

  public selectAllMessages(): void {
    if (this.renderedMessageIds.size === 0) return;

    this.isSelectionMode = true;
    this.selectedMessageIds.clear();
    this.renderedMessageIds.forEach((id) => this.selectedMessageIds.add(id));

    this.chatRefs.msgListEl.classList.add('ttm-selecting-mode');
    this.renderedMessageIds.forEach((id) => {
      const row = document.getElementById(`ttm-msg-${id}`);
      if (row) {
        row.classList.add('ttm-msg-selected');
      }
    });

    this.chatRefs.sendFormEl.style.display = 'none';
    this.chatRefs.selectionBarEl.style.display = 'flex';
    this.resetDeleteButtonState();
    this.updateSelectionUI();
  }

  public toggleSelectAll(): void {
    const total = this.renderedMessageIds.size;
    const isAllSelected = total > 0 && this.selectedMessageIds.size === total;
    if (isAllSelected) {
      this.exitSelectionMode();
    } else {
      this.selectAllMessages();
    }
  }

  public toggleMessageSelection(messageId: string): void {
    if (this.selectedMessageIds.has(messageId)) {
      this.selectedMessageIds.delete(messageId);
    } else {
      this.selectedMessageIds.add(messageId);
    }

    const row = document.getElementById(`ttm-msg-${messageId}`);
    if (row) {
      row.classList.toggle('ttm-msg-selected', this.selectedMessageIds.has(messageId));
    }

    if (this.selectedMessageIds.size === 0) {
      this.exitSelectionMode();
      return;
    }

    this.resetDeleteButtonState();
    this.updateSelectionUI();
  }

  private updateSelectionUI(): void {
    const count = this.selectedMessageIds.size;
    const total = this.renderedMessageIds.size;
    const isAll = total > 0 && count === total;
    const text = isAll
      ? t('chat.allSelected', { count })
      : count === 1
        ? t('chat.oneSelected')
        : t('chat.manySelected', { count });
    this.renderRoomInfoStrip(
      text,
      this.currentSession ? t('chat.selfTag', { name: this.currentSession.displayName }) : undefined,
      'selection'
    );

    if (this.chatRefs.selectAllBtnEl) {
      this.chatRefs.selectAllBtnEl.textContent = isAll ? t('chat.deselectAll') : t('chat.selectAll');
    }

    if (this.chatRefs.selectModeBtn) {
      this.chatRefs.selectModeBtn.textContent = this.isSelectionMode
        ? t('chat.exitSelection')
        : t('chat.selectAll');
    }

    if (!this.isConfirmPending) {
      this.chatRefs.deleteBtnEl.textContent =
        count > 1 ? t('chat.deleteCount', { count }) : t('chat.delete');
    }
  }

  private resetDeleteButtonState(): void {
    if (this.confirmTimerId) {
      clearTimeout(this.confirmTimerId);
      this.confirmTimerId = null;
    }
    this.isConfirmPending = false;
    this.chatRefs.deleteBtnEl.classList.remove('ttm-btn-confirm-state');
    const count = this.selectedMessageIds.size;
    this.chatRefs.deleteBtnEl.textContent =
      count > 1 ? t('chat.deleteCount', { count }) : t('chat.delete');
  }

  private handleDeleteBtnClick(): void {
    const count = this.selectedMessageIds.size;
    if (count === 0) {
      this.exitSelectionMode();
      return;
    }

    if (!this.isConfirmPending) {
      this.isConfirmPending = true;
      this.chatRefs.deleteBtnEl.classList.add('ttm-btn-confirm-state');
      this.chatRefs.deleteBtnEl.textContent =
        count > 1 ? t('chat.confirmCount', { count }) : t('chat.confirm');

      if (this.confirmTimerId) clearTimeout(this.confirmTimerId);
      this.confirmTimerId = setTimeout(() => {
        if (this.isSelectionMode && this.isConfirmPending) {
          this.resetDeleteButtonState();
        }
      }, 3500);
    } else {
      this.confirmDeleteSelected();
    }
  }

  private confirmDeleteSelected(): void {
    const ids = Array.from(this.selectedMessageIds);
    if (ids.length > 0) {
      if (this.events.onDeleteMessagesLocally) {
        this.events.onDeleteMessagesLocally(ids);
      }
      this.removeMessages(ids);
      const count = ids.length;
      this.showTemporaryNotice(
        count > 1 ? t('chat.deletedMany', { count }) : t('chat.deletedOne')
      );
    }
    this.exitSelectionMode();
  }

  public exitSelectionMode(): void {
    this.isSelectionMode = false;
    this.selectedMessageIds.clear();
    this.resetDeleteButtonState();

    this.chatRefs.msgListEl.classList.remove('ttm-selecting-mode');
    const selectedRows = this.chatRefs.msgListEl.querySelectorAll('.ttm-msg-selected');
    selectedRows.forEach((el) => el.classList.remove('ttm-msg-selected'));

    this.chatRefs.selectionBarEl.style.display = 'none';
    this.chatRefs.sendFormEl.style.display = 'block';

    if (this.chatRefs.selectModeBtn) {
      this.chatRefs.selectModeBtn.textContent = t('chat.selectAll');
    }

    if (this.currentSession) {
      if (this.isConnectViewActive()) {
        this.roomInfoEl.innerHTML = '';
      } else if (this.currentRoom) {
        this.updateRoomInfo(this.currentRoom, this.currentSession);
      } else if (this.currentSession.talk2tmId) {
        this.renderRoomInfoStrip(
          t('chat.bilateralLabel'),
          t('chat.selfTag', { name: this.currentSession.displayName }),
          'waiting'
        );
      }
    }
  }

  public refreshLocale(): void {
    this.pwaPromptBar?.refreshLocale();
    this.lockScreen?.refreshLocale();

    if (this.headerBackBtnEl) {
      this.headerBackBtnEl.title = t('common.back');
      this.headerBackBtnEl.setAttribute('aria-label', t('common.back'));
    }
    this.connectionsBtnEl.textContent = t('chat.connectionsBtn');
    this.connectionsBtnEl.title = t('chat.connectionsTitle');
    this.settingsBtnEl.title = t('chat.settingsTitle');
    this.settingsBtnEl.setAttribute('aria-label', t('chat.settingsBtn'));
    if (this.lockAppBtnEl) {
      this.lockAppBtnEl.title = t('chat.lockDefaultTitle');
      this.lockAppBtnEl.setAttribute('aria-label', t('chat.lockDefaultTitle'));
    }
    this.updateConnectionState(this.lastConnectionState);

    const hasSavedVault = getAllLocalIdentities().length > 0;
    this.passRefs.subtitleEl.textContent = hasSavedVault
      ? t('pass.subtitleWithVault')
      : t('pass.subtitleNoVault');
    this.passRefs.singlePassInput.placeholder = t('pass.pinPlaceholder');
    this.passRefs.pinToggleBtnEl.textContent =
      this.passRefs.singlePassInput.type === 'text' ? t('common.hide') : t('common.show');
    this.passRefs.pinToggleBtnEl.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    this.passRefs.enterBtnEl.textContent = t('pass.signInBtn');
    this.passRefs.createBtnEl.textContent = t('pass.createBtn');
    this.passRefs.recoverBtnEl.textContent = t('pass.recoverBtn');
    this.passRefs.loginBtnEl.textContent = t('login.useLoginLink');
    this.passRefs.backToLockBtnEl.textContent = t('pass.backToLock');

    this.onboardingRefs.titleEl.textContent = t('onboarding.title');
    this.onboardingRefs.subtitleEl.textContent = t('onboarding.subtitle');
    this.onboardingRefs.nameInput.placeholder = t('onboarding.namePlaceholder');
    this.onboardingRefs.phoneField.input.placeholder = t('onboarding.phonePlaceholder');
    this.onboardingRefs.phoneField.refreshLocale();
    this.onboardingRefs.emailInput.placeholder = t('onboarding.emailPlaceholder');
    if (!this.onboardingRefs.emailInput.value.trim()) {
      this.onboardingRefs.emailHintEl.textContent = '';
      this.onboardingRefs.emailHintEl.style.display = 'none';
    }
    this.onboardingRefs.pinInput.placeholder = t('onboarding.pinPlaceholder');
    this.onboardingRefs.pinToggleBtn1El.textContent =
      this.onboardingRefs.pinInput.type === 'text' ? t('common.hide') : t('common.show');
    this.onboardingRefs.pinToggleBtn1El.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    this.onboardingRefs.submitBtn.textContent = t('onboarding.createEnterBtn');
    this.onboardingRefs.backBtnEl.textContent = t('common.back');
    this.onboardingRefs.pendingTitleEl.textContent = t('activation.title');
    if (this.pendingActivationEmail) {
      this.onboardingRefs.pendingDescEl.textContent = t('activation.desc', {
        email: this.pendingActivationEmail,
      });
    }
    this.onboardingRefs.pendingCheckBtn.textContent = t('activation.checkBtn');
    this.onboardingRefs.pendingResendBtn.textContent = t('activation.resendBtn');
    this.onboardingRefs.pendingBackBtn.textContent = t('common.back');

    if (this.emailGateModalRefs) {
      this.emailGateModalRefs.titleEl.textContent = t('activation.gateTitle');
      if (this.emailGateEmail) {
        this.emailGateModalRefs.descEl.textContent = t('activation.gateDesc', {
          email: this.emailGateEmail,
        });
      }
      this.emailGateModalRefs.checkBtnEl.textContent = t('activation.checkBtn');
      this.emailGateModalRefs.resendBtnEl.textContent = t('activation.resendBtn');
      this.emailGateModalRefs.switchBtnEl.textContent = t('activation.switchAccountBtn');
    }

    this.recoveryRefs.titleEl.textContent = t('recovery.title');
    this.recoveryRefs.subtitleEl.textContent = t('recovery.subtitle');
    this.recoveryRefs.emailInput.placeholder = t('recovery.emailPlaceholder');
    this.recoveryRefs.emailHintEl.textContent = t('recovery.emailHint');
    this.recoveryRefs.submitBtn.textContent = t('recovery.resetSendBtn');
    this.recoveryRefs.backBtnEl.textContent = t('common.back');
    this.recoveryRefs.oobTitleEl.textContent = t('recovery.oobTitle');
    this.recoveryRefs.oobEmailLabelEl.textContent = this.activeOobEmail
      ? t('recovery.oobAccountDesc', { email: this.activeOobEmail })
      : t('recovery.oobDefaultDesc');
    this.recoveryRefs.oobPinInput.placeholder = t('recovery.pinPlaceholder');
    this.recoveryRefs.oobPinConfirmInput.placeholder = t('recovery.pinConfirmPlaceholder');
    this.recoveryRefs.oobPinToggleBtn1El.textContent =
      this.recoveryRefs.oobPinInput.type === 'text' ? t('common.hide') : t('common.show');
    this.recoveryRefs.oobPinToggleBtn2El.textContent =
      this.recoveryRefs.oobPinConfirmInput.type === 'text' ? t('common.hide') : t('common.show');
    this.recoveryRefs.oobSubmitBtn.textContent = t('recovery.oobSaveBtn');
    this.recoveryRefs.oobCancelBtnEl.textContent = t('common.cancel');

    this.connectRefs.navDiscoverLabelEl.textContent = t('nav.discover');
    this.connectRefs.navMatchesLabelEl.textContent = t('nav.matches');
    this.connectRefs.navChatsLabelEl.textContent = t('nav.chats');
    this.connectRefs.navAccountLabelEl.textContent = t('nav.account');
    this.connectRefs.hubStoryLine1El.textContent = t('hub.storyLine1');
    this.connectRefs.hubStoryLine2El.textContent = t('hub.storyLine2');
    this.connectRefs.accountEditDatingBtnEl.textContent = t('account.myProfileBtn');
    this.syncDatingTabLabel();
    this.datingPanel.refreshLocale();
    this.connectRefs.connectSelfTitleEl.textContent = t('account.sectionIdentity');
    this.syncIdentityStatusNode();
    this.connectRefs.connectChangePinBtnEl.textContent = t('connect.changePinBtn');
    this.connectRefs.connectCurPinInput.placeholder = t('connect.currentPinPlaceholder');
    this.connectRefs.connectNextPinInput.placeholder = t('connect.newPinPlaceholder');
    this.connectRefs.connectNextPinConfInput.placeholder = t('connect.confirmNewPinPlaceholder');
    this.connectRefs.connectSavePinBtnEl.textContent = t('connect.savePinBtn');
    this.connectRefs.accountDeleteSectionTitleEl.textContent = t('account.sectionManagement');
    this.connectRefs.accountDeleteRowLabelEl.textContent = t('safety.deleteAccountTitle');
    this.connectRefs.accountDeleteEphemeralHintEl.textContent = t('account.ephemeralManagementHint');
    this.connectRefs.connectDeleteBtnEl.textContent = t('safety.deleteAccountBtn');
    this.connectRefs.connectDeleteBtnEl.title = t('safety.deleteAccountTitle');
    this.connectRefs.connectDeleteWarningEl.textContent = t('safety.deleteAccountWarning');
    this.connectRefs.connectDeletePinInput.placeholder = t('safety.deleteAccountPinPlaceholder');
    this.connectRefs.connectDeleteCheckLabelEl.textContent = t('safety.deleteAccountCheckLabel');
    this.connectRefs.connectDeleteSubmitBtnEl.textContent = this.isDeleteConfirmPending
      ? t('safety.deleteAccountConfirmBtn')
      : t('safety.deleteAccountSubmitBtn');
    this.updateReferralLandingLocale();
    this.syncOnboardingReferralBanner();
    this.connectRefs.connectRefTitleEl.textContent = t('account.sectionInviteReferrals');
    this.connectRefs.connectRefPersonalLabelEl.textContent = t('account.personalReferralLabel');
    this.connectRefs.connectRefDescEl.textContent = t('referral.cardDesc');
    this.connectRefs.connectRefWhatsappLinkEl.textContent = t('referral.whatsappBtn');
    this.connectRefs.connectRefCopyBtnEl.textContent = t('referral.copyLinkBtn');

    if (this.shareSheetModalRefs) {
      this.shareSheetModalRefs.titleEl.textContent = t('referral.sheetTitle');
      this.shareSheetModalRefs.descEl.textContent = t('referral.sheetDesc');
      this.shareSheetModalRefs.whatsappEl.textContent = t('referral.whatsappBtn');
      this.shareSheetModalRefs.copyBtnEl.textContent = t('referral.copyLinkBtn');
      this.shareSheetModalRefs.dismissBtnEl.textContent = t('referral.notNowBtn');
    }
    if (this.blockedDoneModalRefs) {
      this.blockedDoneModalRefs.titleEl.textContent = t('safety.blockedModalTitle');
      this.blockedDoneModalRefs.okBtnEl.textContent = t('safety.blockedModalOkBtn');
      if (this.lastBlockedName) {
        this.blockedDoneModalRefs.descEl.textContent = t('safety.blockedModalDesc', {
          name: this.lastBlockedName,
        });
      }
    }
    if (this.lastReferralSummary) {
      this.updateReferralMetrics(this.lastReferralSummary);
    } else {
      this.connectRefs.connectRefStatsEl.textContent = t('referral.statsLine', {
        shared: 0,
        converted: 0,
        rate: 0,
      });
    }
    if (this.activeProfileTarget && this.publicProfileModalRefs?.modalEl.style.display === 'flex') {
      this.renderUniversalProfileSheet();
    }

    this.connectRefs.privacyCardTitleEl.textContent = t('account.sectionPrivacy');
    this.connectRefs.privacyCardDescEl.textContent = t('privacy.cardDesc');
    this.connectRefs.privacyLegacyHintEl.textContent = t('privacy.legacyLockedHint');
    this.connectRefs.privacyPrivateBlockedHintEl.textContent = t('account.privateBlockedDisclosure');
    this.connectRefs.privacyOptionTitles.public.textContent = t('privacy.levelPublicTitle');
    this.connectRefs.privacyOptionDescs.public.textContent = t('privacy.levelPublicDesc');
    this.connectRefs.privacyOptionTitles.username.textContent = t('privacy.levelUsernameTitle');
    this.connectRefs.privacyOptionDescs.username.textContent = t('privacy.levelUsernameDesc');
    this.connectRefs.privacyOptionTitles.private.textContent = t('privacy.levelPrivateTitle');
    this.connectRefs.privacyOptionDescs.private.textContent = t('privacy.levelPrivateDesc');
    this.connectRefs.privacyDisclosureTitleEl.textContent = t('privacy.disclosureTitle');
    this.connectRefs.privacyShowUsernameTextEl.textContent = t('privacy.showUsernameLabel');
    this.connectRefs.privacyShowPhotoTextEl.textContent = t('privacy.showPhotoLabel');
    this.connectRefs.privacyNoteLabelEl.textContent = t('privacy.publicNoteLabel');
    this.connectRefs.privacyNoteInputEl.placeholder = t('privacy.publicNotePlaceholder');
    this.connectRefs.privacySaveBtnEl.textContent = t('privacy.saveBtn');

    this.connectRefs.directLinkLabelEl.textContent = t('privacy.directLinkLabel');
    this.connectRefs.directLinkHintEl.textContent = t('account.directLinkHint');
    this.connectRefs.directLinkCopyBtnEl.textContent = t('privacy.copyDirectLinkBtn');

    if (this.pendingDirectInviteUsername) {
      this.connectRefs.pendingDirectInviteTextEl.textContent = t('connect.pendingDirectInvite', {
        username: this.pendingDirectInviteUsername,
      });
    }
    this.connectRefs.pendingDirectInviteBtnEl.textContent = t('connect.inviteBtn');
    this.connectRefs.inviteModeUsernameBtnEl.textContent = t('connect.inviteModeUsername');
    this.connectRefs.inviteModePhoneBtnEl.textContent = t('connect.inviteModePhone');
    this.connectRefs.connectUsernameInputEl.placeholder = t('connect.inviteUsernamePlaceholder');
    this.connectRefs.connectUsernameHintEl.textContent = t('connect.inviteUsernameHint');

    this.connectRefs.connectInviteTitleEl.textContent = t('connect.inviteTitle');
    this.connectRefs.connectTargetField.input.placeholder = t('connect.inviteTargetPlaceholder');
    this.connectRefs.connectTargetField.refreshLocale();
    this.connectRefs.connectInviteBtn.textContent = t('connect.inviteBtn');
    this.connectRefs.connectIncomingTitleEl.textContent = t('connect.incomingTitle');
    this.connectRefs.incomingMediaRequestsTitleEl.textContent = t('media.incomingRequestsTitle');
    this.renderIncomingMediaRequests();
    this.connectRefs.chatsIncomingTitleEl.textContent = t('connect.incomingTitle');
    this.connectRefs.connectOutgoingTitleEl.textContent = t('connect.outgoingTitle');
    this.connectRefs.connectConvTitleEl.textContent = t('connect.conversationsTitle');
    this.connectRefs.chatSearchInputEl.placeholder = t('connect.searchChatsPlaceholder');
    this.connectRefs.chatsInviteShortcutBtnEl.textContent = t('connect.newInviteBtn');
    this.connectRefs.requestsEmptyCardEl.textContent = t('connect.requestsEmptyHint');
    this.syncConnectSubtabLabels();
    this.mediaComposerModal?.refreshLocale();
    this.mediaLightboxModal?.refreshLocale();
    this.chatRefs.mediaAttachBtnEl.title = t('media.attachBtnTitle');
    this.chatRefs.mediaAttachBtnEl.setAttribute('aria-label', t('media.attachBtnTitle'));
    this.chatRefs.chatProposeActivityBtnEl.textContent = t('activities.proposeShortBtn');
    this.chatRefs.chatProposeActivityBtnEl.title = t('activities.proposeTitle');
    this.renderChatMissionCard();
    this.connectRefs.accountDevicesSectionTitleEl.textContent = t('account.sectionDevices');
    this.connectRefs.devicesCardTitleEl.textContent = t('devices.title');
    this.connectRefs.devicesAddLabelEl.textContent = t('devices.addAccountBtn');
    this.connectRefs.devicesHintEl.textContent = t('devices.cloudSafeHint');
    this.renderDeviceAccountsCard();
    this.connectRefs.accountBuildVersionEl.textContent = this.formatBuildVersionText();

    if (this.currentSession) {
      if (this.isConnectViewActive()) {
        this.applyConnectSessionMeta(this.currentSession);
      } else if (this.currentRoom) {
        this.updateRoomInfo(this.currentRoom, this.currentSession);
      } else if (this.currentSession.talk2tmId) {
        this.renderRoomInfoStrip(
          t('chat.bilateralLabel'),
          t('chat.selfTag', { name: this.currentSession.displayName }),
          'waiting'
        );
      }
    }
    if (this.lastHubData) {
      this.updateConnectHubData(this.lastHubData);
    }

    this.chatRefs.loadOlderBtn.textContent = t('chat.loadOlder');
    this.chatRefs.selectModeBtn.textContent = this.isSelectionMode
      ? t('chat.exitSelection')
      : t('chat.selectAll');
    this.chatRefs.selectModeBtn.title = t('chat.selectAllTitle');
    this.updateInactivityBadge();
    this.chatRefs.msgInputEl.placeholder = this.isChatBlocked
      ? t('safety.blockedChatPlaceholder')
      : t('chat.msgPlaceholder');
    this.chatRefs.sendBtnEl.textContent = t('chat.sendBtn');
    this.chatRefs.selectAllBtnEl.title = t('chat.toggleSelectAllTitle');
    this.chatRefs.cancelSelectionBtnEl.textContent = t('common.cancel');
    this.chatRefs.cancelSelectionBtnEl.title = t('chat.cancelSelectionTitle');
    this.chatRefs.deleteBtnEl.title = t('chat.deleteTitle');
    if (this.isSelectionMode) {
      this.updateSelectionUI();
    } else {
      this.chatRefs.selectAllBtnEl.textContent = t('chat.selectAll');
      this.chatRefs.deleteBtnEl.textContent = t('chat.delete');
    }

    for (const [messageId, item] of this.renderedMessages.entries()) {
      const row = document.getElementById(`ttm-msg-${messageId}`);
      if (!row) continue;
      const fullDt = formatFullDateTime(item.msg.createdAt);
      if (fullDt) row.title = fullDt;
      const statusSpan = row.querySelector('.msg-status') as HTMLElement | null;
      if (statusSpan && item.isSelf) {
        const st = this.computeMessageStatus(item.msg, item.isSelf);
        statusSpan.textContent = st.text;
        statusSpan.setAttribute('data-status', st.dataStatus);
        if (st.title) statusSpan.setAttribute('title', st.title);
      }
      const reportBtn = row.querySelector('.ttm-msg-report') as HTMLButtonElement | null;
      if (reportBtn) {
        reportBtn.title = t('safety.reportMsgTitle');
        reportBtn.setAttribute('aria-label', t('safety.reportMsgAria'));
      }
      const delBtn = row.querySelector('.ttm-msg-del') as HTMLButtonElement | null;
      if (delBtn) {
        delBtn.title = t('chat.deleteSingleTitle');
        delBtn.setAttribute('aria-label', t('chat.deleteSingleAria'));
      }
    }
    syncConversationTimeBoundariesDom(this.chatRefs.msgListEl);

    if (this.settingsModalRefs) {
      this.settingsModalRefs.titleEl.textContent = t('settings.title');
      this.settingsModalRefs.sessionLabelEl.textContent = t('settings.sessionLabel');
      this.settingsModalRefs.inactivityLabelEl.textContent = t('settings.inactivityLabel');
      this.settingsModalRefs.themeLabelEl.textContent = t('settings.themeLabel');
      this.settingsModalRefs.languageLabelEl.textContent = t('settings.languageLabel');
      this.settingsModalRefs.pushLabelEl.textContent = t('settings.pushLabel');
      this.settingsModalRefs.pushEnableTextEl.textContent = t('settings.pushMasterToggle');
      this.settingsModalRefs.pushMatchTextEl.textContent = t('settings.pushMatchToggle');
      this.settingsModalRefs.pushMessageTextEl.textContent = t('settings.pushMessageToggle');
      this.settingsModalRefs.pushHintEl.textContent = t('settings.pushHint');
      this.syncNotificationControlsUI();
      this.settingsModalRefs.saveBtnEl.textContent = t('settings.saveBtn');
      this.settingsModalRefs.cancelBtnEl.textContent = t('common.close');
      this.settingsModalRefs.buildVersionEl.textContent = this.formatBuildVersionText();
      populateSettingsSelectsDom(this.settingsModalRefs, this.settings);
    }

    if (this.reportModalRefs) {
      this.reportModalRefs.titleEl.textContent = t('safety.reportModalTitle');
      this.reportModalRefs.reasonLabelEl.textContent = t('safety.reportReasonLabel');
      this.reportModalRefs.detailsInputEl.placeholder = t('safety.reportDetailsPlaceholder');
      this.reportModalRefs.submitBtnEl.textContent = t('safety.reportSubmitBtn');
      this.reportModalRefs.cancelBtnEl.textContent = t('common.cancel');
      populateReportReasonSelectDom(this.reportModalRefs.reasonSelectEl);
      if (this.activeReportContext) {
        this.reportModalRefs.targetLabelEl.textContent = t('safety.reportTargetPrefix', {
          target: this.activeReportContext.targetDisplayName || t('connect.defaultContact'),
        });
      }
    }

    if (this.accountPickerModalRefs) {
      this.accountPickerModalRefs.titleEl.textContent = t('picker.title');
      this.accountPickerModalRefs.descEl.textContent = t('picker.subtitle');
      this.accountPickerModalRefs.cancelBtnEl.textContent = t('common.cancel');
    }
  }

  public deleteSingleMessage(messageId: string): void {
    if (this.events.onDeleteMessagesLocally) {
      this.events.onDeleteMessagesLocally([messageId]);
    }
    this.removeMessages([messageId]);
  }

  public removeMessages(messageIds: string[]): void {
    messageIds.forEach((id) => {
      this.renderedMessageIds.delete(id);
      this.renderedMessages.delete(id);
      const row = document.getElementById(`ttm-msg-${id}`);
      if (row) {
        row.style.opacity = '0';
        row.style.transform = 'scale(0.96)';
        row.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
        setTimeout(() => {
          if (row.parentNode) {
            row.parentNode.removeChild(row);
          }
          syncConversationTimeBoundariesDom(this.chatRefs.msgListEl);
        }, 200);
      }
    });
  }

  public getIsSelectionMode(): boolean {
    return this.isSelectionMode;
  }

  public getSelectedMessageIds(): string[] {
    return Array.from(this.selectedMessageIds);
  }

  public scrollToBottom(): void {
    this.chatRefs.msgListEl.scrollTop = this.chatRefs.msgListEl.scrollHeight;
  }

  public showPassError(msg: string): void {
    this.passRefs.errorEl.textContent = msg;
    this.showTemporaryNotice(msg);
  }

  public showTemporaryNotice(text: string): void {
    const existing = document.getElementById('ttm-temp-notice');
    if (existing) existing.remove();

    const notice = document.createElement('div');
    notice.id = 'ttm-temp-notice';
    notice.className = 'ttm-notice';
    notice.textContent = text;
    this.container.appendChild(notice);

    setTimeout(() => {
      notice.remove();
    }, 3000);
  }

  public showLiveNotificationPill(opts: LiveNotificationPillOptions): void {
    if (this.isEmailGateOpen()) return;
    this.dismissLiveNotificationPill();

    const duration = typeof opts.durationMs === 'number' ? opts.durationMs : 9000;
    const scheduleTimer = () => {
      if (this.livePillTimerId) clearTimeout(this.livePillTimerId);
      if (duration > 0) {
        this.livePillTimerId = setTimeout(() => {
          opts.onDismiss?.();
          this.dismissLiveNotificationPill(opts.key);
        }, duration);
      }
    };

    const pill = buildLiveNotificationPillDom({
      ...opts,
      onDismissKey: (key) => this.dismissLiveNotificationPill(key),
      onError: (err) => this.showTemporaryNotice(this.extractReadableError(err)),
      onMouseEnter: () => {
        if (this.livePillTimerId) {
          clearTimeout(this.livePillTimerId);
          this.livePillTimerId = null;
        }
      },
      onMouseLeave: scheduleTimer,
    });

    this.livePillEl = pill;
    this.livePillKey = opts.key;
    this.container.appendChild(pill);
    scheduleTimer();
  }

  public dismissLiveNotificationPill(matchKey?: string): void {
    if (matchKey && this.livePillKey !== matchKey) return;
    if (this.livePillTimerId) {
      clearTimeout(this.livePillTimerId);
      this.livePillTimerId = null;
    }
    if (this.livePillEl) {
      this.livePillEl.remove();
      this.livePillEl = null;
    }
    this.livePillKey = null;
  }

  public updateIncomingMediaRequests(requests: MediaSignalingDocument[]): void {
    this.incomingMediaRequests = [...requests];
    this.syncConnectSubtabLabels();
    this.renderIncomingMediaRequests();
    if (requests.some((r) => r.kind === 'audio') && this.events.onLoadOwnProfileIntro) {
      void this.events
        .onLoadOwnProfileIntro()
        .then((manifest) => {
          const nextHas = manifest?.kind === 'audio';
          if (nextHas !== this.hasSavedVoiceIntro) {
            this.hasSavedVoiceIntro = nextHas;
            this.renderIncomingMediaRequests();
          }
        })
        .catch(() => {});
    }
    if (this.connectRefs.requestsEmptyCardEl && this.lastHubData) {
      const pendingOut = this.lastHubData.outgoing.filter((i) => i.status === 'pending').length;
      this.connectRefs.requestsEmptyCardEl.style.display =
        this.lastHubData.incoming.length === 0 &&
        pendingOut === 0 &&
        this.incomingMediaRequests.length === 0
          ? 'block'
          : 'none';
    }
  }

  private renderIncomingMediaRequests(): void {
    if (!this.connectRefs?.incomingMediaRequestsSectionEl || !this.connectRefs?.incomingMediaRequestsListEl) {
      return;
    }
    renderIncomingMediaRequestsDom({
      sectionEl: this.connectRefs.incomingMediaRequestsSectionEl,
      listEl: this.connectRefs.incomingMediaRequestsListEl,
      requests: this.incomingMediaRequests,
      resolveRequesterLabel: (toUid) =>
        this.datingPanel?.getDirectoryEntries().find((e) => e.uid === toUid)?.displayName ||
        t('media.requesterFallback'),
      hasSavedVoiceIntro: this.hasSavedVoiceIntro && Boolean(this.events.onRespondVoiceWithOwnIntro),
      onQuickSendVoiceIntro: this.events.onRespondVoiceWithOwnIntro
        ? async (reqDoc) => {
            const sent = await this.events.onRespondVoiceWithOwnIntro!({ requestDoc: reqDoc });
            if (sent) {
              this.showTemporaryNotice(t('media.voiceIntroSentNotice'));
            } else {
              this.hasSavedVoiceIntro = false;
              this.renderIncomingMediaRequests();
              this.showTemporaryNotice(t('media.voiceIntroNotSavedNotice'));
            }
          }
        : undefined,
      onRespond: (reqDoc, requesterLabel) => this.openMediaResponseComposer(reqDoc, requesterLabel),
      onDecline: this.events.onDeclinePreMatchRequest,
      onError: (err) => this.showTemporaryNotice(this.extractReadableError(err)),
    });
  }

  private openProfileIntroComposer(initialKind: 'audio' | 'video'): void {
    if (!this.events.onSaveOwnProfileIntro) return;
    this.mediaComposerModal.open({
      context: 'pre_match',
      targetName: this.currentSession?.displayName || t('connect.defaultName'),
      initialMode: initialKind,
      allowedModes: ['audio', 'video'],
      allowViewOnce: false,
      maxDurationSec: PROFILE_MICRO_MEDIA_MAX_DURATION_SEC,
      maxBytesByKind: PROFILE_MICRO_MEDIA_MAX_BYTES,
      titleOverride: t('media.profileIntroTitle'),
      subtitleOverride: t('media.profileIntroHint'),
      submitLabel: t('media.saveLocalIntroBtn'),
      onSend: async ({ asset }) => {
        const saved = await this.events.onSaveOwnProfileIntro!(asset);
        this.hasSavedVoiceIntro = saved.kind === 'audio';
        this.datingPanel?.updateOwnProfileIntro(saved);
        this.renderIncomingMediaRequests();
        this.showTemporaryNotice(t('media.profileIntroSavedNotice'));
      },
    });
  }

  public openMediaResponseComposer(
    requestDoc: MediaSignalingDocument,
    requesterName?: string
  ): void {
    if (!this.events.onRespondPreMatchRequest) return;
    const targetName =
      requesterName ||
      this.datingPanel?.getDirectoryEntries().find((e) => e.uid === requestDoc.toUid)?.displayName ||
      t('media.requesterFallback');
    const mode =
      requestDoc.kind === 'photo'
        ? 'photo'
        : requestDoc.kind === 'audio'
          ? 'audio'
          : 'video';
    this.mediaComposerModal.open({
      context: 'pre_match',
      targetName,
      initialMode: mode,
      allowViewOnce: true,
      maxDurationSec: PROFILE_MICRO_MEDIA_MAX_DURATION_SEC,
      onSend: async ({ asset, viewOnce, signal, onProgress }) => {
        await this.events.onRespondPreMatchRequest!({
          requestDoc,
          asset,
          viewOnce,
          signal,
          onProgress,
        });
        this.showTemporaryNotice(t('media.sentSuccessNotice'));
      },
    });
  }

  private renderProfileContextSection(
    target: ExplorableProfileTarget,
    isSelf: boolean,
    isLegacyTarget: boolean
  ): void {
    const refs = this.publicProfileModalRefs;
    if (!refs) return;
    const rel = this.getDirectoryPeerRelation(target.uid);
    const activeMatch = this.findActiveMatchForPeer(target.uid);
    const isConnected =
      rel.status === 'connected' ||
      Boolean(activeMatch) ||
      (target.source === 'chat' && Boolean(target.conversationId));

    const canRequestVoiceInMatch = isConnected && Boolean(activeMatch) && Boolean(this.events.onRequestPreMatchMedia);
    const canShow =
      !isSelf &&
      !isLegacyTarget &&
      Boolean(this.currentSession?.talk2tmId) &&
      (!isConnected || canRequestVoiceInMatch || Boolean(this.events.onLoadPeerPreMatchMedia));

    if (!canShow) {
      refs.contextSectionEl.style.display = 'none';
      return;
    }

    const nonce = ++this.profileContextNonce;
    refs.contextTitleEl.textContent = t('media.preMatchTitle');
    refs.contextRequestRowEl.innerHTML = '';
    refs.contextVaultListEl.innerHTML = '';

    const existingHint = refs.contextSectionEl.querySelector('.ttm-profile-context-egress-hint');
    if (existingHint) existingHint.remove();

    if ((!isConnected || canRequestVoiceInMatch) && this.events.onRequestPreMatchMedia) {
      refs.contextRequestRowEl.style.display = 'flex';
      const kinds: Array<{ kind: MediaEngineKind; key: TranslationKey }> = !isConnected
        ? [
            { kind: 'photo', key: 'media.reqPhotoBtn' },
            { kind: 'audio', key: 'media.req10sVoiceBtn' },
            { kind: 'video', key: 'media.req10sClipBtn' },
          ]
        : [{ kind: 'audio', key: 'media.req10sVoiceBtn' }];
      kinds.forEach(({ kind, key }) => {
        const reqKey = `${target.uid}:${kind}`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ttm-profile-context-req-btn';
        const alreadySent = this.pendingMediaRequestsSent.has(reqKey);
        btn.textContent = alreadySent ? t('media.requestedBadge') : t(key);
        btn.disabled = alreadySent;
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await this.events.onRequestPreMatchMedia!({
              peerUid: target.uid,
              kind,
              viewOnce: kind !== 'audio' || !isConnected,
            });
            this.pendingMediaRequestsSent.add(reqKey);
            btn.textContent = t('media.requestedBadge');
            this.showTemporaryNotice(t('media.requestSentNotice'));
          } catch (err) {
            btn.disabled = false;
            this.showTemporaryNotice(this.extractReadableError(err));
          }
        });
        refs.contextRequestRowEl.appendChild(btn);
      });
      const egressHint = document.createElement('div');
      egressHint.className = 'ttm-field-hint ttm-profile-context-egress-hint';
      egressHint.textContent = t('media.voiceIntroEgressHint');
      refs.contextRequestRowEl.after(egressHint);
    } else {
      refs.contextRequestRowEl.style.display = 'none';
    }

    if (!this.events.onLoadPeerPreMatchMedia) {
      refs.contextSectionEl.style.display =
        refs.contextRequestRowEl.childElementCount > 0 ? 'flex' : 'none';
      return;
    }

    refs.contextSectionEl.style.display =
      !isConnected || canRequestVoiceInMatch ? 'flex' : 'none';

    void Promise.race<VaultManifestRecord[]>([
      this.events.onLoadPeerPreMatchMedia(target.uid).catch(() => []),
      new Promise<VaultManifestRecord[]>((resolve) => setTimeout(() => resolve([]), 1200)),
    ])
      .then((items) => {
        if (
          this.profileContextNonce !== nonce ||
          this.activeProfileTarget?.uid !== target.uid ||
          this.publicProfileModalRefs?.modalEl.style.display !== 'flex'
        ) {
          return;
        }
        refs.contextVaultListEl.innerHTML = '';
        if (items.length === 0) {
          if (isConnected) {
            refs.contextSectionEl.style.display = 'none';
          }
          return;
        }
        refs.contextSectionEl.style.display = 'flex';
        items.forEach((m) => {
          const card = document.createElement('div');
          card.className = 'ttm-profile-context-vault-item';

          if (m.previewBlurDataUrl) {
            const thumb = document.createElement('img');
            thumb.className = m.viewOnce
              ? 'ttm-media-vault-thumb is-blurred'
              : 'ttm-media-vault-thumb';
            thumb.src = m.previewBlurDataUrl;
            thumb.alt = target.displayName;
            thumb.referrerPolicy = 'no-referrer';
            card.appendChild(thumb);
          }

          const info = document.createElement('div');
          info.className = 'ttm-profile-context-vault-info';
          const kindText =
            m.kind === 'photo'
              ? t('media.modePhoto')
              : m.kind === 'audio'
                ? t('media.modeVoice')
                : t('media.modeClip');
          const line1 = document.createElement('div');
          line1.className = 'ttm-connect-item-name';
          line1.textContent = kindText;
          const line2 = document.createElement('div');
          line2.className = 'ttm-connect-item-sub';
          const parts = [formatCaptureSourceLabel(m.captureSource), formatBytesCompact(m.totalBytes)];
          if (m.viewOnce) parts.push(t('media.viewOnceTag'));
          line2.textContent = parts.join(' · ');
          info.appendChild(line1);
          info.appendChild(line2);

          const openBtn = document.createElement('button');
          openBtn.type = 'button';
          openBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
          openBtn.textContent = t('media.openBtn');
          openBtn.addEventListener('click', () => {
            this.openVaultMediaLightbox(m, target.displayName, false);
          });

          card.appendChild(info);
          card.appendChild(openBtn);
          refs.contextVaultListEl.appendChild(card);
        });
      })
      .catch(() => {});
  }

  private openVaultMediaLightbox(
    manifest: VaultManifestRecord,
    senderName: string,
    allowDelete: boolean
  ): void {
    if (!this.events.onOpenVaultMedia) return;
    this.mediaLightboxModal.open({
      manifest,
      senderName,
      allowDelete,
      onLoadBlob: (transferId, consume) =>
        this.events.onOpenVaultMedia!(transferId, consume),
      onViewOnceConsumed: (transferId) => {
        this.removeVaultMedia(transferId);
        if (this.activeProfileTarget && this.publicProfileModalRefs?.modalEl.style.display === 'flex') {
          this.renderUniversalProfileSheet();
        }
      },
      onDelete: async (transferId) => {
        await this.events.onDeleteVaultMedia?.(transferId);
        this.removeVaultMedia(transferId);
      },
    });
  }

  public syncChatMediaFromVault(items: VaultManifestRecord[]): void {
    items.forEach((m) => this.appendOrUpdateVaultMedia(m));
  }

  public updateVaultMediaTransferProgress(ev: TransferProgressEvent): void {
    this.chatMediaTransferProgress.set(ev.transferId, ev);
    const existing = this.renderedVaultMedia.get(ev.transferId);
    if (existing) {
      this.appendOrUpdateVaultMedia(existing);
    }
  }

  public removeVaultMedia(transferId: string): void {
    this.renderedVaultMedia.delete(transferId);
    this.chatMediaTransferProgress.delete(transferId);
    const row = document.getElementById(`ttm-media-${transferId}`);
    if (row) {
      row.remove();
      syncConversationTimeBoundariesDom(this.chatRefs.msgListEl);
    }
  }

  public appendOrUpdateVaultMedia(manifest: VaultManifestRecord): void {
    if (!manifest || manifest.context !== 'chat') return;
    if (
      manifest.requestId &&
      this.activeChatConvId &&
      manifest.requestId !== this.activeChatConvId
    ) {
      return;
    }
    if (!this.chatRefs?.msgListEl) return;

    this.renderedVaultMedia.set(manifest.transferId, manifest);
    const isSelf = manifest.direction === 'sent';
    const senderLabel = isSelf
      ? this.currentSession?.displayName || ''
      : this.currentChatPartnerName || t('connect.defaultContact');

    renderVaultMediaRowDom({
      msgListEl: this.chatRefs.msgListEl,
      manifest,
      senderLabel,
      isSelf,
      progress: this.chatMediaTransferProgress.get(manifest.transferId),
      onOpenLightbox: (m, label) => this.openVaultMediaLightbox(m, label, true),
      onDeleteMedia: async (transferId) => {
        await this.events.onDeleteVaultMedia?.(transferId);
        this.removeVaultMedia(transferId);
      },
      onSyncBoundaries: () => syncConversationTimeBoundariesDom(this.chatRefs.msgListEl),
      onScrollToBottom: () => this.scrollToBottom(),
    });
  }

  // ====================================================================
  // CAMADA 1: ENCONTROS & PRÁTICA (UI + CARTÃO DE MISSÃO + MODAL LAZY)
  // ====================================================================

  public updateActivities(activities: Activity[], _myUid?: string): void {
    this.activities = Array.isArray(activities) ? [...activities] : [];
    this.datingPanel?.updateActivities(this.activities);
    this.renderChatMissionCard();
    if (this.activeProfileTarget && this.publicProfileModalRefs?.modalEl.style.display === 'flex') {
      const myUid = this.currentSession?.userId || '';
      const isSelf = Boolean(myUid && this.activeProfileTarget.uid === myUid);
      this.renderProfileActivitySection(this.activeProfileTarget, isSelf, false);
    }
  }

  public openActivityProposalModal(opts: {
    mode: 'create' | 'edit';
    activity?: Activity;
    peerUid?: string;
    conversationId?: string | null;
    matchId?: string | null;
    defaultCity?: string;
  }): void {
    const refs = this.ensureActivityProposalModal();
    this.activityModalState = opts;
    refs.errorEl.textContent = '';

    const defaultSchedMs = Date.now() + 2 * 60 * 60_000;
    const defaultCustomExpMs = Date.now() + 48 * 60 * 60_000;

    if (opts.mode === 'edit' && opts.activity) {
      const act = opts.activity;
      refs.titleEl.textContent = t('activities.editTitle');
      refs.submitBtnEl.textContent = t('activities.saveEditBtn');
      refs.typeSelectEl.value = act.type;
      refs.descInputEl.value = act.description;
      refs.cityInputEl.value = act.location.city;
      refs.spotInputEl.value = act.location.publicSpot;
      const schedMs = Math.max(Date.now() + 15 * 60_000, toActivityMillis(act.scheduledAt) || defaultSchedMs);
      refs.scheduledInputEl.value = formatDatetimeLocalValue(schedMs);
      refs.expirySelectEl.value = 'tomorrow';
      refs.customExpiryInputEl.value = formatDatetimeLocalValue(
        Math.max(defaultCustomExpMs, toActivityMillis(act.expiresAt) || defaultCustomExpMs)
      );
      refs.customExpiryWrapEl.style.display = 'none';
    } else {
      refs.titleEl.textContent = t('activities.proposeTitle');
      refs.submitBtnEl.textContent = t('activities.submitProposalBtn');
      refs.typeSelectEl.value = 'coffee';
      refs.descInputEl.value = '';
      refs.cityInputEl.value = opts.defaultCity || '';
      refs.spotInputEl.value = '';
      refs.scheduledInputEl.value = formatDatetimeLocalValue(defaultSchedMs);
      refs.expirySelectEl.value = 'tomorrow';
      refs.customExpiryInputEl.value = formatDatetimeLocalValue(defaultCustomExpMs);
      refs.customExpiryWrapEl.style.display = 'none';
    }

    refs.descCountEl.textContent = `${refs.descInputEl.value.length}/${ACTIVITY_DESCRIPTION_MAX_LENGTH}`;
    refs.submitBtnEl.disabled = false;
    refs.modalEl.style.display = 'flex';
  }

  public closeActivityProposalModal(): void {
    this.activityModalState = null;
    if (this.activityModalRefs) {
      this.activityModalRefs.modalEl.style.display = 'none';
    }
  }

  private async handleActivityModalSubmit(): Promise<void> {
    const state = this.activityModalState;
    const refs = this.activityModalRefs;
    if (!state || !refs) return;

    refs.errorEl.textContent = '';
    const type = (refs.typeSelectEl.value as ActivityType) || 'coffee';
    const description = refs.descInputEl.value.trim();
    const city = refs.cityInputEl.value.trim();
    const publicSpot = refs.spotInputEl.value.trim();
    const scheduledAtMs = new Date(refs.scheduledInputEl.value).getTime();
    const expiryPreset = (refs.expirySelectEl.value as ActivityExpiryPreset) || 'tomorrow';
    const customExpiresAtMs =
      expiryPreset === 'custom' ? new Date(refs.customExpiryInputEl.value).getTime() : undefined;

    if (!description || !city || !publicSpot) {
      refs.errorEl.textContent = t('activities.errMissingFields');
      return;
    }
    if (!Number.isFinite(scheduledAtMs) || scheduledAtMs <= Date.now() + 60_000) {
      refs.errorEl.textContent = t('activities.errInvalidScheduled');
      return;
    }
    if (expiryPreset === 'custom' && (!customExpiresAtMs || customExpiresAtMs <= Date.now())) {
      refs.errorEl.textContent = t('activities.errInvalidExpiry');
      return;
    }

    refs.submitBtnEl.disabled = true;
    try {
      if (state.mode === 'edit' && state.activity) {
        if (!this.events.onProposeActivityAlternative) return;
        await this.events.onProposeActivityAlternative(state.activity.activityId, {
          type,
          description,
          city,
          publicSpot,
          scheduledAtMs,
          expiryPreset,
          customExpiresAtMs,
        });
        this.closeActivityProposalModal();
        this.showTemporaryNotice(t('activities.editedNotice'));
      } else {
        if (!this.events.onCreateActivityProposal) return;
        await this.events.onCreateActivityProposal({
          peerUid: state.peerUid,
          type,
          description,
          city,
          publicSpot,
          scheduledAtMs,
          expiryPreset,
          customExpiresAtMs,
          conversationId: state.conversationId,
          matchId: state.matchId,
        });
        this.closeActivityProposalModal();
        this.showTemporaryNotice(t('activities.createdNotice'));
      }
    } catch (err) {
      refs.errorEl.textContent = this.extractReadableError(err);
      refs.submitBtnEl.disabled = false;
    }
  }

  private renderProfileActivitySection(
    target: ExplorableProfileTarget,
    isSelf: boolean,
    isLegacyTarget: boolean
  ): void {
    const refs = this.publicProfileModalRefs;
    if (!refs) return;
    const myUid = this.currentSession?.userId || '';
    if (isSelf || isLegacyTarget || !myUid || !this.currentSession?.talk2tmId) {
      refs.activityBoxEl.style.display = 'none';
      refs.activityBoxEl.innerHTML = '';
      return;
    }

    const rel = this.getDirectoryPeerRelation(target.uid);
    const activeMatch = this.findActiveMatchForPeer(target.uid);
    const connectedConvId =
      rel.conversation?.conversationId || activeMatch?.conversationId || target.conversationId || null;
    const isConnected =
      rel.status === 'connected' ||
      Boolean(activeMatch) ||
      (target.source === 'chat' && Boolean(connectedConvId));

    const existing = findActiveActivityWithPeer(this.activities, myUid, target.uid, Date.now());
    refs.activityBoxEl.innerHTML = '';

    const title = document.createElement('div');
    title.className = 'ttm-public-profile-note-label';
    title.textContent = t('activities.sectionHeading');
    refs.activityBoxEl.appendChild(title);

    if (existing) {
      const card = document.createElement('div');
      card.className = 'ttm-profile-activity-preview';

      const head = document.createElement('div');
      head.className = 'ttm-profile-activity-head';
      const typeChip = document.createElement('span');
      typeChip.className = 'ttm-mission-type-chip';
      typeChip.textContent = formatDatingActivityTypeLabel(existing.type);
      const statusBadge = document.createElement('span');
      statusBadge.className = `ttm-mission-status-badge is-${existing.status}`;
      statusBadge.textContent = formatDatingActivityStatusLabel(existing.status);
      head.appendChild(typeChip);
      head.appendChild(statusBadge);

      const desc = document.createElement('div');
      desc.className = 'ttm-profile-activity-desc';
      desc.textContent = existing.description;

      const meta = document.createElement('div');
      meta.className = 'ttm-profile-activity-meta';
      meta.textContent = `${existing.location.publicSpot}, ${existing.location.city} · ${formatFullDateTime(existing.scheduledAt)}`;

      const actions = document.createElement('div');
      actions.className = 'ttm-profile-activity-actions';

      const needsConfirm =
        (existing.status === 'open' || existing.status === 'modified') &&
        existing.confirmations[myUid] !== 'accepted' &&
        Boolean(this.events.onConfirmActivityProposal);

      if (needsConfirm) {
        const acceptBtn = document.createElement('button');
        acceptBtn.type = 'button';
        acceptBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
        acceptBtn.textContent = t('activities.acceptBtn');
        acceptBtn.addEventListener('click', async () => {
          acceptBtn.disabled = true;
          try {
            await this.events.onConfirmActivityProposal!(existing.activityId, 'accepted');
            this.showTemporaryNotice(t('activities.confirmedNotice'));
          } catch (err) {
            acceptBtn.disabled = false;
            this.showTemporaryNotice(this.extractReadableError(err));
          }
        });
        actions.appendChild(acceptBtn);
      }

      if (existing.status === 'open' || existing.status === 'modified' || existing.status === 'confirmed') {
        const altBtn = document.createElement('button');
        altBtn.type = 'button';
        altBtn.className = 'ttm-btn-mini';
        altBtn.textContent = t('activities.proposeAlternativeBtn');
        altBtn.addEventListener('click', () => {
          this.closePublicProfileModal();
          this.openActivityProposalModal({ mode: 'edit', activity: existing });
        });
        actions.appendChild(altBtn);
      }

      card.appendChild(head);
      card.appendChild(desc);
      card.appendChild(meta);
      if (actions.childElementCount > 0) {
        card.appendChild(actions);
      }
      refs.activityBoxEl.appendChild(card);
      refs.activityBoxEl.style.display = 'flex';
      return;
    }

    if (isConnected) {
      const proposeBtn = document.createElement('button');
      proposeBtn.type = 'button';
      proposeBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
      proposeBtn.textContent = t('activities.proposeTitle');
      proposeBtn.addEventListener('click', () => {
        this.closePublicProfileModal();
        this.openActivityProposalModal({
          mode: 'create',
          peerUid: target.uid,
          conversationId: connectedConvId,
          matchId: activeMatch?.matchId || target.matchId || null,
          defaultCity: target.city || '',
        });
      });
      refs.activityBoxEl.appendChild(proposeBtn);
      refs.activityBoxEl.style.display = 'flex';
      return;
    }

    if (target.source === 'dating' && this.events.onLikeDatingCandidate) {
      const row = document.createElement('div');
      row.className = 'ttm-profile-activity-actions';

      const interestBtn = document.createElement('button');
      interestBtn.type = 'button';
      interestBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
      interestBtn.textContent = t('activities.interestBtn');
      interestBtn.addEventListener('click', async () => {
        interestBtn.disabled = true;
        try {
          const candidateProxy: DatingProfile = {
            uid: target.uid,
            talk2tmId: target.talk2tmId || '',
            displayName: target.displayName,
            age: target.age || 18,
            gender: target.gender || 'non_binary',
            seeking: 'all',
            countryCode: target.countryCode || '',
            city: target.city || '',
            cityKey: (target.city || '').toLowerCase(),
            bio: target.bio || '',
            intent: target.intent || 'meet_people',
            adultConfirmed: true,
            termsAcceptedAt: '',
            termsVersion: 'v1',
            discoverable: true,
            paused: false,
            suspended: false,
            createdAt: '',
            updatedAt: '',
          };
          const likeRes = await this.events.onLikeDatingCandidate!(candidateProxy);
          this.closePublicProfileModal();
          if (likeRes.matched && likeRes.match) {
            this.openActivityProposalModal({
              mode: 'create',
              peerUid: target.uid,
              conversationId: likeRes.match.conversationId,
              matchId: likeRes.match.matchId,
              defaultCity: target.city || '',
            });
          } else {
            this.showTemporaryNotice(t('activities.interestSentNotice'));
          }
        } catch (err) {
          interestBtn.disabled = false;
          this.showTemporaryNotice(this.extractReadableError(err));
        }
      });

      row.appendChild(interestBtn);
      refs.activityBoxEl.appendChild(row);
      refs.activityBoxEl.style.display = 'flex';
      return;
    }

    refs.activityBoxEl.style.display = 'none';
  }

  private renderChatMissionCard(): void {
    if (!this.chatRefs?.chatMissionCardEl) return;
    renderChatMissionCardDom({
      cardEl: this.chatRefs.chatMissionCardEl,
      myUid: this.currentSession?.userId || '',
      convId: this.currentSession?.conversationId || '',
      hasTalk2tmId: Boolean(this.currentSession?.talk2tmId),
      isChatBlocked: this.isChatBlocked,
      activities: this.activities,
      currentChatPartnerUid: this.currentChatPartnerUid,
      pendingCancelActivityId: this.pendingCancelActivityId,
      onConfirmProposal: async (activityId) => {
        await this.events.onConfirmActivityProposal?.(activityId, 'accepted');
      },
      onOpenEditModal: (act) => this.openActivityProposalModal({ mode: 'edit', activity: act }),
      onRequestCancelToggle: (activityId) => {
        this.pendingCancelActivityId = activityId;
        if (this.pendingCancelActivityTimerId) clearTimeout(this.pendingCancelActivityTimerId);
        this.pendingCancelActivityTimerId = setTimeout(() => {
          if (this.pendingCancelActivityId === activityId) {
            this.pendingCancelActivityId = null;
            this.renderChatMissionCard();
          }
        }, 4000);
        this.renderChatMissionCard();
      },
      onConfirmCancelProposal: async (activityId) => {
        if (this.pendingCancelActivityTimerId) {
          clearTimeout(this.pendingCancelActivityTimerId);
          this.pendingCancelActivityTimerId = null;
        }
        this.pendingCancelActivityId = null;
        await this.events.onCancelActivityProposal?.(activityId);
      },
      onVerifyCheckIn: async (activityId, code) => {
        await this.events.onVerifyActivityCheckIn?.(activityId, code);
      },
      onSubmitPrivateFeedback: async (activityId, input) => {
        await this.events.onSubmitActivityPrivateFeedback?.(activityId, input);
        this.renderChatMissionCard();
      },
      onShowNotice: (text) => this.showTemporaryNotice(text),
      extractError: (err) => this.extractReadableError(err),
    });
  }
}
