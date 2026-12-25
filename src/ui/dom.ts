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
  DatingIntent,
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
  ACTIVITY_CITY_MAX_LENGTH,
  ACTIVITY_DESCRIPTION_MAX_LENGTH,
  ACTIVITY_SPOT_MAX_LENGTH,
  countMutualCheckInsForPeer,
  countOwnMutualCheckIns,
  findActiveActivityForConversation,
  findActiveActivityWithPeer,
  formatActivityCodeForDisplay,
  getLocalActivityCheckInCode,
  hasVerifiedPresenceBadge,
  isActivityFeedbackPendingForUser,
  toActivityMillis,
} from '../activities';
import {
  buildProfileIcebreakerSuggestions,
  mergeExplorableProfileTarget,
  PUBLIC_NOTE_MAX_LENGTH,
} from '../privacy';
import type { StorageAvailabilityResult } from '../media/photo';
import {
  getCachedCandidatePhotoUrl,
  getDatingMatchPartner,
  getOwnApprovedPhotoUrl,
  getOwnCachedPhotoUrl,
  getUnseenDatingMatches,
  sanitizeVisibleDatingBio,
} from '../dating';
import {
  buildWhatsAppReferralShareUrl,
  computeConversionRatePercent,
  getPendingReferralCode,
} from '../referral';
import { VALID_REPORT_REASONS } from '../safety';
import {
  AppSettings,
  AppThemeMode,
  normalizeNotificationSettings,
  normalizeSettingsLanguage,
  normalizeThemeMode,
} from '../config';
import {
  getWebNotificationPermission,
  requestWebNotificationPermission,
} from '../notifications';
import { formatDateSeparatorLabel, formatFullDateTime, formatTime, getLocalDateKey } from '../utils/sanitize';
import { Talk2TMLockScreen } from './lockscreen';
import { createMonogramAvatar, DatingPanel } from './dating-panel';
import { getPartnerLastRead } from '../firebase/firestore';
import { getLocalConversationsForUser } from '../storage/indexeddb';
import { PWAPromptBar } from './pwa-prompt';
import {
  GoogleOnboardingWizard,
  type GoogleOnboardingWizardCallbacks,
} from './google-onboarding-wizard';
import { getCountryByIso, getCountryDisplayName, PhoneCountry, PhoneNormalizationResult } from '../utils/phone';
import { createPhoneInputField, PhoneInputField } from './phone-input';
import { clearReloadDraft, getActiveBuildVersion, loadReloadDraft, saveReloadDraft } from '../utils/build-info';
import { getCurrentLocale, LOCALE_REGISTRY, SUPPORTED_LOCALES, type SupportedLocale, t, TranslationKey } from '../i18n';
import {
  GooglePopupAuthResult,
  LocalIdentity,
  buildPickerAccountSummary,
  getAllLocalIdentities,
  isMigratedAccountIncomplete,
  isProtectedLegacyUid,
  validateAccountEmail,
  validateLocalPin,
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
  formatDurationClock,
  MediaCaptureComposerModal,
  MediaVaultLightboxModal,
} from './media-exchange-modal';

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
  onCompleteMigratedRegistration?: (params: {
    username: string;
    phone: string;
    email: string;
    newPin?: string;
  }) => Promise<{ verificationEmailSent: boolean }>;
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

  // Tela Única de PIN (Acesso manual pelo DEG)
  private passViewEl!: HTMLElement;
  private passSubtitleEl!: HTMLElement;
  private singlePassInput!: HTMLInputElement;
  private passPinToggleBtnEl!: HTMLButtonElement;
  private passErrorEl!: HTMLElement;
  private passEnterBtnEl!: HTMLButtonElement;
  private passCreateBtnEl!: HTMLButtonElement;
  private passRecoverBtnEl!: HTMLButtonElement;
  private passLoginBtnEl!: HTMLButtonElement;
  private backToLockBtnEl!: HTMLButtonElement;

  // Página pública leve de convite (?ref=CODE)
  private landingViewEl!: HTMLElement;
  private landingKickerEl!: HTMLElement;
  private landingTitleEl!: HTMLElement;
  private landingSubtitleEl!: HTMLElement;
  private landingBullet1El!: HTMLElement;
  private landingBullet2El!: HTMLElement;
  private landingBullet3El!: HTMLElement;
  private landingCtaBtnEl!: HTMLButtonElement;
  private landingSecondaryBtnEl!: HTMLButtonElement;
  private activeReferralInvite: {
    code?: string;
    referrerDisplayName?: string;
    targetUsername?: string;
  } | null = null;

  // Tela de Cadastro Único (User + Tel +244 + E-mail + PIN local >= 6 dígitos) + Ativação por Link
  private onboardingViewEl!: HTMLElement;
  private onboardingRefBannerEl!: HTMLElement;
  private onboardingTitleEl!: HTMLElement;
  private onboardingSubtitleEl!: HTMLElement;
  private onboardingFormEl!: HTMLFormElement;
  private onboardingNameInput!: HTMLInputElement;
  private onboardingUsernameHintEl!: HTMLElement;
  private onboardingPhoneField!: PhoneInputField;
  private onboardingPhonePreviewEl!: HTMLElement;
  private onboardingEmailInput!: HTMLInputElement;
  private onboardingEmailHintEl!: HTMLElement;
  private onboardingPinInput!: HTMLInputElement;
  private onboardingPinToggleBtn1El!: HTMLButtonElement;
  private onboardingErrorEl!: HTMLElement;
  private onboardingSubmitBtn!: HTMLButtonElement;
  private onboardingBackBtnEl!: HTMLButtonElement;
  private pendingActivationBoxEl!: HTMLElement;
  private pendingActivationTitleEl!: HTMLElement;
  private pendingActivationDescEl!: HTMLElement;
  private pendingActivationFeedbackEl!: HTMLElement;
  private pendingActivationCheckBtn!: HTMLButtonElement;
  private pendingActivationResendBtn!: HTMLButtonElement;
  private pendingActivationBackBtn!: HTMLButtonElement;
  private pendingActivationEmail: string = '';

  // Tela de Recuperação por E-mail + Conclusão OOB (Novo PIN + Repetir PIN)
  private recoveryViewEl!: HTMLElement;
  private recoveryTitleEl!: HTMLElement;
  private recoverySubtitleEl!: HTMLElement;
  private recoveryMainFormEl!: HTMLFormElement;
  private recoveryEmailInput!: HTMLInputElement;
  private recoveryEmailHintEl!: HTMLElement;
  private recoveryFeedbackEl!: HTMLElement;
  private recoverySubmitBtn!: HTMLButtonElement;
  private recoveryBackBtnEl!: HTMLButtonElement;
  private recoveryOobBoxEl!: HTMLElement;
  private recoveryOobTitleEl!: HTMLElement;
  private recoveryOobEmailLabelEl!: HTMLElement;
  private recoveryOobPinInput!: HTMLInputElement;
  private recoveryOobPinToggleBtn1El!: HTMLButtonElement;
  private recoveryOobPinConfirmInput!: HTMLInputElement;
  private recoveryOobPinToggleBtn2El!: HTMLButtonElement;
  private recoveryOobErrorEl!: HTMLElement;
  private recoveryOobSubmitBtn!: HTMLButtonElement;
  private recoveryOobCancelBtnEl!: HTMLButtonElement;
  private activeOobCode: string | null = null;
  private activeOobEmail: string | null = null;

  // Hub de Conexões Bilaterais & Descoberta
  private headerBackBtnEl!: HTMLButtonElement;
  private lockAppBtnEl!: HTMLButtonElement;
  private connectionsBtnEl!: HTMLButtonElement;
  private hubNavHistory: Array<'discover' | 'matches' | 'connections' | 'account'> = [];
  private connectViewEl!: HTMLElement;
  private hubNavEl!: HTMLElement;
  private navDiscoverBtnEl!: HTMLButtonElement;
  private navDiscoverLabelEl!: HTMLElement;
  private navMatchesBtnEl!: HTMLButtonElement;
  private navMatchesLabelEl!: HTMLElement;
  private navMatchesBadgeEl!: HTMLElement;
  private navChatsBtnEl!: HTMLButtonElement;
  private navChatsLabelEl!: HTMLElement;
  private navChatsBadgeEl!: HTMLElement;
  private navAccountBtnEl!: HTMLButtonElement;
  private navAccountLabelEl!: HTMLElement;
  private hubStoryLine1El!: HTMLElement;
  private hubStoryLine2El!: HTMLElement;
  private hubContentEl!: HTMLElement;
  private conversasSectionEl!: HTMLElement;
  private activeConnectSubtab: 'chats' | 'invites' = 'chats';
  private connectSubtabsEl!: HTMLElement;
  private subtabChatsBtnEl!: HTMLButtonElement;
  private subtabInvitesBtnEl!: HTMLButtonElement;
  private chatsOnlyWrapEl!: HTMLElement;
  private chatsIncomingSectionEl!: HTMLElement;
  private chatsIncomingTitleEl!: HTMLElement;
  private chatsIncomingListEl!: HTMLElement;
  private invitesExploreWrapEl!: HTMLElement;
  private incomingSectionCardEl!: HTMLElement;
  private outgoingSectionCardEl!: HTMLElement;
  private requestsEmptyCardEl!: HTMLElement;
  private chatSearchInputEl!: HTMLInputElement;
  private chatsInviteShortcutBtnEl!: HTMLButtonElement;
  private chatSearchQuery = '';
  private activeChatConvId: string | null = null;
  private accountSectionEl!: HTMLElement;
  private accountBuildVersionEl!: HTMLElement;
  private selfAvatarSlotEl!: HTMLElement;
  private accountEditDatingBtnEl!: HTMLButtonElement;
  private datingPanel!: DatingPanel;
  private activeHubDest: 'discover' | 'matches' | 'connections' | 'account' = 'discover';
  private lastDatingUid: string | null = null;
  private unseenDatingMatchCount = 0;
  private lastDatingMatches: DatingMatch[] = [];
  private connectSelfTitleEl!: HTMLElement;
  private connectSelfNameEl!: HTMLElement;
  private connectSelfPhoneEl!: HTMLElement;
  private accountIdentityStatusEl!: HTMLElement;
  private connectChangePinBtnEl!: HTMLButtonElement;
  private connectPinPanelEl!: HTMLElement;
  private connectCurPinInput!: HTMLInputElement;
  private connectNextPinInput!: HTMLInputElement;
  private connectNextPinConfInput!: HTMLInputElement;
  private connectSavePinBtnEl!: HTMLButtonElement;
  private accountPinFeedbackEl!: HTMLElement;
  private accountDeleteSectionEl!: HTMLElement;
  private accountDeleteSectionTitleEl!: HTMLElement;
  private accountDeleteRowLabelEl!: HTMLElement;
  private accountDeleteEphemeralHintEl!: HTMLElement;
  private connectDeleteBtnEl!: HTMLButtonElement;
  private connectDeletePanelEl!: HTMLElement;
  private connectDeleteWarningEl!: HTMLElement;
  private connectDeletePinInput!: HTMLInputElement;
  private connectDeleteCheckbox!: HTMLInputElement;
  private connectDeleteCheckLabelEl!: HTMLElement;
  private connectDeleteSubmitBtnEl!: HTMLButtonElement;
  private accountDeleteFeedbackEl!: HTMLElement;
  private isDeleteConfirmPending = false;
  private deleteConfirmTimerId: ReturnType<typeof setTimeout> | null = null;
  private connectRefTitleEl!: HTMLElement;
  private connectRefPersonalLabelEl!: HTMLElement;
  private connectRefDescEl!: HTMLElement;
  private connectRefUrlEl!: HTMLElement;
  private connectRefStatsEl!: HTMLElement;
  private connectRefWhatsappLinkEl!: HTMLAnchorElement;
  private connectRefCopyBtnEl!: HTMLButtonElement;
  private directLinkBoxEl!: HTMLElement;
  private directLinkLabelEl!: HTMLElement;
  private directLinkHintEl!: HTMLElement;
  private directLinkUrlEl!: HTMLElement;
  private directLinkCopyBtnEl!: HTMLButtonElement;
  private directProfileUrl: string | null = null;
  private lastReferralSummary: ReferralMetricsSummary | null = null;
  private publicDirHasMore = false;
  private publicDirNextCursor?: string;
  private publicDirLoading = false;
  private publicDirUnavailable = false;
  private connectInviteTitleEl!: HTMLElement;
  private pendingDirectInviteBannerEl!: HTMLElement;
  private pendingDirectInviteTextEl!: HTMLElement;
  private pendingDirectInviteBtnEl!: HTMLButtonElement;
  private pendingDirectInviteDismissBtnEl!: HTMLButtonElement;
  private pendingDirectInviteUsername: string | null = null;
  private inviteMode: 'username' | 'phone' = 'username';
  private inviteModeUsernameBtnEl!: HTMLButtonElement;
  private inviteModePhoneBtnEl!: HTMLButtonElement;
  private connectUsernameWrapEl!: HTMLElement;
  private connectUsernameInputEl!: HTMLInputElement;
  private connectUsernameHintEl!: HTMLElement;
  private connectPhoneWrapEl!: HTMLElement;
  private connectTargetField!: PhoneInputField;
  private connectTargetPreviewEl!: HTMLElement;
  private connectInviteBtn!: HTMLButtonElement;
  private connectFeedbackEl!: HTMLElement;
  private privacyCardEl!: HTMLElement;
  private privacyCardTitleEl!: HTMLElement;
  private privacyCardDescEl!: HTMLElement;
  private privacyLegacyHintEl!: HTMLElement;
  private privacyLevelWrappers: Record<AccountVisibilityLevel, HTMLElement> = {} as Record<
    AccountVisibilityLevel,
    HTMLElement
  >;
  private privacyVisibilityRadios: Record<AccountVisibilityLevel, HTMLInputElement> = {} as Record<
    AccountVisibilityLevel,
    HTMLInputElement
  >;
  private privacyOptionTitles: Record<AccountVisibilityLevel, HTMLElement> = {} as Record<
    AccountVisibilityLevel,
    HTMLElement
  >;
  private privacyOptionDescs: Record<AccountVisibilityLevel, HTMLElement> = {} as Record<
    AccountVisibilityLevel,
    HTMLElement
  >;
  private privacyDisclosureSubEl!: HTMLElement;
  private privacyPrivateBlockedHintEl!: HTMLElement;
  private privacyDisclosureTitleEl!: HTMLElement;
  private privacyShowUsernameCheckEl!: HTMLInputElement;
  private privacyShowUsernameTextEl!: HTMLElement;
  private privacyShowPhotoCheckEl!: HTMLInputElement;
  private privacyShowPhotoTextEl!: HTMLElement;
  private privacyNoteLabelEl!: HTMLElement;
  private privacyNoteInputEl!: HTMLInputElement;
  private privacySaveBtnEl!: HTMLButtonElement;
  private privacyFeedbackEl!: HTMLElement;
  private currentPrivacyState: UserPrivacySettings | null = null;
  private publicProfileModalEl!: HTMLElement;
  private publicProfileBoxEl!: HTMLElement;
  private publicProfileScrollEl!: HTMLElement;
  private publicProfileTopCloseBtnEl!: HTMLButtonElement;
  private publicProfileHeroWrapEl!: HTMLElement;
  private publicProfilePhotoEl!: HTMLImageElement;
  private publicProfilePhotoExpandBtnEl!: HTMLButtonElement;
  private publicProfileAvatarSlotEl!: HTMLElement;
  private publicProfileNameEl!: HTMLElement;
  private publicProfileStatusEl!: HTMLElement;
  private publicProfileUsernameEl!: HTMLElement;
  private publicProfileMetaEl!: HTMLElement;
  private publicProfileLoadingEl!: HTMLElement;
  private publicProfileBioWrapEl!: HTMLElement;
  private publicProfileBioLabelEl!: HTMLElement;
  private publicProfileBioEl!: HTMLElement;
  private publicProfileNoteWrapEl!: HTMLElement;
  private publicProfileNoteLabelEl!: HTMLElement;
  private publicProfileNoteEl!: HTMLElement;
  private publicProfileIcebreakersWrapEl!: HTMLElement;
  private publicProfileIcebreakersTitleEl!: HTMLElement;
  private publicProfileIcebreakersListEl!: HTMLElement;
  private profileContextSectionEl!: HTMLElement;
  private profileContextTitleEl!: HTMLElement;
  private profileContextRequestRowEl!: HTMLElement;
  private profileContextVaultListEl!: HTMLElement;
  private profileActivityBoxEl!: HTMLElement;
  private profileGroupSlotEl!: HTMLElement;
  private profileContextNonce = 0;
  private publicProfileHintEl!: HTMLElement;
  private publicProfilePrimaryBtnEl!: HTMLButtonElement;
  private publicProfileSecondaryBtnEl!: HTMLButtonElement;
  private publicProfileInviteBtnEl!: HTMLButtonElement;
  private publicProfileMoreWrapEl!: HTMLElement;
  private publicProfileMoreBtnEl!: HTMLButtonElement;
  private publicProfileMoreMenuEl!: HTMLElement;
  private publicProfileReportBtnEl!: HTMLButtonElement;
  private publicProfileBlockBtnEl!: HTMLButtonElement;
  private publicProfileCloseBtnEl!: HTMLButtonElement;
  private isPublicProfileMoreOpen = false;
  private isPublicProfileBlockConfirmPending = false;
  private publicProfileBlockConfirmTimerId: ReturnType<typeof setTimeout> | null = null;
  private activeProfileTarget: ExplorableProfileTarget | null = null;
  private activeProfileFetchNonce = 0;
  private isProfilePhotoExpanded = false;
  private connectIncomingTitleEl!: HTMLElement;
  private incomingInvitesListEl!: HTMLElement;
  private incomingMediaRequestsSectionEl!: HTMLElement;
  private incomingMediaRequestsTitleEl!: HTMLElement;
  private incomingMediaRequestsListEl!: HTMLElement;
  private incomingMediaRequests: MediaSignalingDocument[] = [];
  private pendingMediaRequestsSent: Set<string> = new Set();
  private connectOutgoingTitleEl!: HTMLElement;
  private outgoingInvitesListEl!: HTMLElement;
  private connectConvTitleEl!: HTMLElement;
  private conversationsListEl!: HTMLElement;
  private outgoingTargetNameCache: Map<string, string> = new Map();
  private accountDevicesSectionTitleEl!: HTMLElement;
  private devicesCardTitleEl!: HTMLElement;
  private devicesListEl!: HTMLElement;
  private devicesAddBtnEl!: HTMLButtonElement;
  private devicesAddLabelEl!: HTMLSpanElement;
  private devicesHintEl!: HTMLElement;
  private devicesFeedbackEl!: HTMLElement;
  private removeConfirmUid: string | null = null;
  private removeConfirmTimerId: ReturnType<typeof setTimeout> | null = null;
  private lastHubData: {
    incoming: ConversationInvite[];
    outgoing: ConversationInvite[];
    conversations: Conversation[];
  } | null = null;

  private mediaComposerModal!: MediaCaptureComposerModal;
  private mediaLightboxModal!: MediaVaultLightboxModal;
  private mediaAttachBtnEl!: HTMLButtonElement;
  private renderedVaultMedia: Map<string, VaultManifestRecord> = new Map();
  private chatMediaTransferProgress: Map<string, TransferProgressEvent> = new Map();

  // Tela de Chat
  private chatViewEl!: HTMLElement;
  private chatProposeActivityBtnEl!: HTMLButtonElement;
  private chatMissionCardEl!: HTMLElement;
  private activities: Activity[] = [];
  private pendingCancelActivityId: string | null = null;
  private pendingCancelActivityTimerId: ReturnType<typeof setTimeout> | null = null;
  private activityModalEl!: HTMLElement;
  private activityModalTitleEl!: HTMLElement;
  private activityModalFormEl!: HTMLFormElement;
  private activityTypeSelectEl!: HTMLSelectElement;
  private activityDescInputEl!: HTMLInputElement;
  private activityDescCountEl!: HTMLElement;
  private activityCityInputEl!: HTMLInputElement;
  private activitySpotInputEl!: HTMLInputElement;
  private activityScheduledInputEl!: HTMLInputElement;
  private activityExpirySelectEl!: HTMLSelectElement;
  private activityCustomExpiryWrapEl!: HTMLElement;
  private activityCustomExpiryInputEl!: HTMLInputElement;
  private activityModalErrorEl!: HTMLElement;
  private activityModalSubmitBtnEl!: HTMLButtonElement;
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
  private msgListEl!: HTMLElement;
  private msgInputEl!: HTMLInputElement;
  private sendBtnEl!: HTMLButtonElement;
  private charCountEl!: HTMLElement;
  private loadOlderBtn!: HTMLButtonElement;
  private sendFormEl!: HTMLFormElement;

  // Modo de Seleção e Exclusão Local Minimalista (1 a 1 + Selecionar Tudo + Apagar)
  private isSelectionMode: boolean = false;
  private selectedMessageIds: Set<string> = new Set();
  private selectionBarEl!: HTMLElement;
  private selectAllBtnEl!: HTMLButtonElement;
  private cancelSelectionBtnEl!: HTMLButtonElement;
  private deleteBtnEl!: HTMLButtonElement;
  private selectModeBtn!: HTMLButtonElement;
  private isConfirmPending: boolean = false;
  private confirmTimerId: ReturnType<typeof setTimeout> | null = null;

  // Notificação discreta bloqueante sobre o Hub aberto exigindo confirmação do e-mail
  private emailGateModalEl!: HTMLElement;
  private emailGateTitleEl!: HTMLElement;
  private emailGateDescEl!: HTMLElement;
  private emailGateFeedbackEl!: HTMLElement;
  private emailGateCheckBtnEl!: HTMLButtonElement;
  private emailGateResendBtnEl!: HTMLButtonElement;
  private emailGateSwitchBtnEl!: HTMLButtonElement;
  private emailGateEmail: string = '';
  private emailGateFocusHandler: (() => void) | null = null;
  private emailGateCheckInFlight = false;

  // Modal de Definições Mínimas
  private settingsModalEl!: HTMLElement;
  private settingsModalTitleEl!: HTMLElement;
  private settingsSessionLabelEl!: HTMLElement;
  private settingsInactivityLabelEl!: HTMLElement;
  private settingsThemeLabelEl!: HTMLElement;
  private settingsLanguageLabelEl!: HTMLElement;
  private settingsSaveBtnEl!: HTMLButtonElement;
  private settingsCancelBtnEl!: HTMLButtonElement;
  private sessionSelectEl!: HTMLSelectElement;
  private inactivitySelectEl!: HTMLSelectElement;
  private themeSelectEl!: HTMLSelectElement;
  private languageSelectEl!: HTMLSelectElement;
  private settingsPushLabelEl!: HTMLElement;
  private pushEnabledCheckboxEl!: HTMLInputElement;
  private settingsPushEnableTextEl!: HTMLElement;
  private pushMatchCheckboxEl!: HTMLInputElement;
  private settingsPushMatchTextEl!: HTMLElement;
  private pushMessageCheckboxEl!: HTMLInputElement;
  private settingsPushMessageTextEl!: HTMLElement;
  private settingsPushHintEl!: HTMLElement;
  private settingsPushStatusEl!: HTMLElement;
  private settingsPushPermissionBtnEl!: HTMLButtonElement;
  private settingsBuildVersionEl!: HTMLElement;
  private inactivityNoticeEl!: HTMLElement;

  // Notificação não-bloqueante + Modal de Conclusão de Cadastro (Truman & Mãezinha)
  private regBannerEl!: HTMLElement;
  private regBannerTitleEl!: HTMLElement;
  private regBannerDescEl!: HTMLElement;
  private regBannerActionBtnEl!: HTMLButtonElement;
  private regBannerDismissBtnEl!: HTMLButtonElement;
  private regBannerDismissed = false;
  private regStatusBadgeEl!: HTMLElement;
  private regAccountCompleteBtnEl!: HTMLButtonElement;
  private regModalEl!: HTMLElement;
  private regModalTitleEl!: HTMLElement;
  private regModalDescEl!: HTMLElement;
  private regGoogleCardEl!: HTMLElement;
  private regGoogleLabelEl!: HTMLElement;
  private regGoogleBtnEl!: HTMLButtonElement;
  private regGoogleBtnTextEl!: HTMLElement;
  private regGoogleStatusEl!: HTMLElement;
  private regFormEl!: HTMLFormElement;
  private regUsernameInput!: HTMLInputElement;
  private regUsernameHintEl!: HTMLElement;
  private regPhoneField!: PhoneInputField;
  private regPhonePreviewEl!: HTMLElement;
  private regEmailLabelEl!: HTMLLabelElement;
  private regEmailInput!: HTMLInputElement;
  private regEmailHintEl!: HTMLElement;
  private regPinLabelEl!: HTMLLabelElement;
  private regPinInput!: HTMLInputElement;
  private regPinToggleBtnEl!: HTMLButtonElement;
  private regPinHintEl!: HTMLElement;
  private regErrorEl!: HTMLElement;
  private regSubmitBtnEl!: HTMLButtonElement;
  private regCancelBtnEl!: HTMLButtonElement;
  private regActiveSession: UserSession | null = null;

  // Modal inline de Denúncia (Reports)
  private reportModalEl!: HTMLElement;
  private reportModalTitleEl!: HTMLElement;
  private reportTargetLabelEl!: HTMLElement;
  private reportReasonLabelEl!: HTMLElement;
  private reportReasonSelectEl!: HTMLSelectElement;
  private reportDetailsInputEl!: HTMLTextAreaElement;
  private reportErrorEl!: HTMLElement;
  private reportSubmitBtnEl!: HTMLButtonElement;
  private reportCancelBtnEl!: HTMLButtonElement;
  private activeReportContext: {
    targetUid: string;
    targetTalk2tmId?: string;
    targetDisplayName?: string;
    sourceType: ReportSourceType;
    channelId?: string;
    itemRefId?: string;
    evidenceSnapshot: string;
  } | null = null;

  // Folha de Partilha / Recomendar a um amigo & Confirmação de Bloqueio
  private shareSheetModalEl!: HTMLElement;
  private shareSheetTitleEl!: HTMLElement;
  private shareSheetDescEl!: HTMLElement;
  private shareSheetWhatsappEl!: HTMLAnchorElement;
  private shareSheetCopyBtnEl!: HTMLButtonElement;
  private shareSheetDismissBtnEl!: HTMLButtonElement;

  private blockedDoneModalEl!: HTMLElement;
  private blockedDoneTitleEl!: HTMLElement;
  private blockedDoneDescEl!: HTMLElement;
  private blockedDoneOkBtnEl!: HTMLButtonElement;
  private lastBlockedName = '';

  // Modal discreto de desambiguação de perfil (1 PIN -> N contas)
  private accountPickerModalEl!: HTMLElement;
  private accountPickerTitleEl!: HTMLElement;
  private accountPickerDescEl!: HTMLElement;
  private accountPickerListEl!: HTMLElement;
  private accountPickerCancelBtnEl!: HTMLButtonElement;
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

    // Notificação Fina de Instalação PWA
    this.pwaPromptBar = new PWAPromptBar(this.appWrapper, {
      onInstalled: () => {
        this.events.onPwaInstalled?.();
      },
    });

    // 1. Tela de entrada direta Talk2TM
    this.lockScreen = new Talk2TMLockScreen(this.appWrapper, {
      onUnlock: (_user, pin) => {
        this.events.onUnlockByPin(pin);
      },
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
      onSelectLocale: (locale) => {
        this.settings = { ...this.settings, language: locale };
        return this.events.onSelectLocale?.(locale);
      },
      resolveAccountPhoto: (uid) => this.resolveAccountAvatarPhoto(uid),
      extractError: (err) => this.extractReadableError(err),
    });

    // 2. Cabeçalho Minimalista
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

    // Ações do cabeçalho sistematizadas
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

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'ttm-btn ttm-btn-def ttm-btn-icon';
    settingsBtn.innerHTML = this.getSettingsIconSvg();
    settingsBtn.title = t('chat.settingsTitle');
    settingsBtn.setAttribute('aria-label', t('chat.settingsBtn'));
    settingsBtn.addEventListener('click', () => {
      this.openSettingsModal();
    });
    this.settingsBtnEl = settingsBtn;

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
    headerActions.appendChild(settingsBtn);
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

    // 3. Área Principal
    this.mainEl = document.createElement('main');
    this.mainEl.className = 'ttm-main';

    this.buildPassEntryView();
    this.buildReferralLandingView();
    this.buildOnboardingView();
    this.buildRecoveryView();
    this.buildConnectView();
    this.buildChatView();
    this.buildSettingsModal();
    this.buildReportModal();
    this.buildShareSheetModal();
    this.buildBlockedDoneModal();
    this.buildAccountPickerModal();
    this.buildPublicProfileModal();
    this.buildEmailActivationGateModal();
    this.buildCompleteRegistrationModal();
    this.buildActivityProposalModal();

    this.mainEl.appendChild(this.passViewEl);
    this.mainEl.appendChild(this.landingViewEl);
    this.mainEl.appendChild(this.onboardingViewEl);
    this.mainEl.appendChild(this.recoveryViewEl);
    this.mainEl.appendChild(this.connectViewEl);
    this.mainEl.appendChild(this.chatViewEl);
    this.appWrapper.appendChild(this.mainEl);
    this.appWrapper.appendChild(this.settingsModalEl);
    this.appWrapper.appendChild(this.reportModalEl);
    this.appWrapper.appendChild(this.shareSheetModalEl);
    this.appWrapper.appendChild(this.blockedDoneModalEl);
    this.appWrapper.appendChild(this.accountPickerModalEl);
    this.appWrapper.appendChild(this.publicProfileModalEl);
    this.appWrapper.appendChild(this.emailGateModalEl);
    this.appWrapper.appendChild(this.regModalEl);
    this.appWrapper.appendChild(this.activityModalEl);

    this.mediaComposerModal = new MediaCaptureComposerModal(this.appWrapper);
    this.mediaLightboxModal = new MediaVaultLightboxModal(this.appWrapper);

    this.container.appendChild(this.appWrapper);

    // Inicia na tela direta Talk2TM
    this.showLockView();
  }

  private createPinInputWithToggle(
    id: string,
    placeholder: string,
    maxLength: number = 128,
    autocomplete: AutoFill = 'off'
  ): { wrapper: HTMLElement; input: HTMLInputElement; toggleBtn: HTMLButtonElement } {
    const wrapper = document.createElement('div');
    wrapper.className = 'ttm-input-group';

    const input = document.createElement('input');
    input.type = 'password';
    input.id = id;
    input.className = 'ttm-input ttm-input-with-toggle';
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    input.inputMode = 'numeric';
    input.setAttribute('pattern', '[0-9]*');
    input.autocomplete = autocomplete;

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'ttm-toggle-vis-btn';
    toggleBtn.textContent = t('common.show');
    toggleBtn.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    toggleBtn.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      toggleBtn.textContent = showing ? t('common.show') : t('common.hide');
    });

    wrapper.appendChild(input);
    wrapper.appendChild(toggleBtn);
    return { wrapper, input, toggleBtn };
  }

  private updatePhonePreview(
    raw: string,
    res: PhoneNormalizationResult,
    country: PhoneCountry,
    previewEl: HTMLElement,
    mode: 'onboarding' | 'recovery' | 'connect' = 'onboarding'
  ): void {
    const trimmed = raw.trim();
    const countryName = getCountryDisplayName(country);
    if (!trimmed) {
      if (mode === 'recovery') {
        previewEl.textContent = t('phone.previewRecovery', {
          flag: country.flag,
          country: countryName,
          dialCode: country.dialCode,
        });
      } else if (mode === 'connect') {
        previewEl.textContent = t('phone.previewConnect', {
          flag: country.flag,
          country: countryName,
          dialCode: country.dialCode,
        });
      } else {
        previewEl.textContent = t('phone.previewOnboarding', {
          flag: country.flag,
          country: countryName,
          dialCode: country.dialCode,
        });
      }
      previewEl.classList.remove('is-valid', 'is-invalid');
      return;
    }
    if (res.valid && res.e164) {
      previewEl.textContent =
        mode === 'connect'
          ? t('phone.previewValidConnect', { e164: res.e164 })
          : t('phone.previewValidStandard', { e164: res.e164 });
      previewEl.classList.add('is-valid');
      previewEl.classList.remove('is-invalid');
    } else {
      previewEl.textContent = res.error || t('phone.invalidFormat');
      previewEl.classList.add('is-invalid');
      previewEl.classList.remove('is-valid');
    }
  }

  /**
   * Caixa Única de Digitação de PIN (Acesso pelo botão discreto DEG)
   */
  private buildPassEntryView(): void {
    this.passViewEl = document.createElement('div');
    this.passViewEl.id = 'ttm-pass-view';
    this.passViewEl.className = 'ttm-pass-box';
    this.passViewEl.style.display = 'none';

    const titleEl = document.createElement('h1');
    titleEl.className = 'ttm-title';
    titleEl.textContent = 'Talk2TM';

    this.passSubtitleEl = document.createElement('p');
    this.passSubtitleEl.className = 'ttm-subtitle';
    this.passSubtitleEl.textContent = t('pass.subtitleWithVault');

    const formEl = document.createElement('form');
    formEl.className = 'ttm-form';

    const pinField = this.createPinInputWithToggle(
      'ttm-single-pass',
      t('pass.pinPlaceholder'),
      128,
      'off'
    );
    this.singlePassInput = pinField.input;
    this.passPinToggleBtnEl = pinField.toggleBtn;
    this.singlePassInput.maxLength = 128;
    this.singlePassInput.inputMode = 'text';
    this.singlePassInput.removeAttribute('pattern');

    this.passErrorEl = document.createElement('div');
    this.passErrorEl.className = 'ttm-error';
    this.passErrorEl.textContent = '';

    const enterBtn = document.createElement('button');
    enterBtn.type = 'submit';
    enterBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
    enterBtn.textContent = t('pass.signInBtn');
    this.passEnterBtnEl = enterBtn;

    const createAccountBtn = document.createElement('button');
    createAccountBtn.type = 'button';
    createAccountBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    createAccountBtn.textContent = t('pass.createBtn');
    createAccountBtn.addEventListener('click', () => {
      this.showOnboardingView();
    });
    this.passCreateBtnEl = createAccountBtn;

    const recoverAccountBtn = document.createElement('button');
    recoverAccountBtn.type = 'button';
    recoverAccountBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    recoverAccountBtn.textContent = t('pass.recoverBtn');
    recoverAccountBtn.addEventListener('click', () => {
      this.showRecoveryView();
    });
    this.passRecoverBtnEl = recoverAccountBtn;

    const passLoginBtn = document.createElement('button');
    passLoginBtn.type = 'button';
    passLoginBtn.className = 'ttm-link-btn';
    passLoginBtn.textContent = t('login.useLoginLink');
    passLoginBtn.addEventListener('click', () => {
      this.showLoginView();
    });
    this.passLoginBtnEl = passLoginBtn;

    const backToCalcBtn = document.createElement('button');
    backToCalcBtn.type = 'button';
    backToCalcBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    backToCalcBtn.textContent = t('common.back');
    backToCalcBtn.addEventListener('click', () => {
      this.events.onLockToCalculator();
    });
    this.backToLockBtnEl = backToCalcBtn;

    formEl.appendChild(pinField.wrapper);
    formEl.appendChild(this.passErrorEl);
    formEl.appendChild(enterBtn);
    formEl.appendChild(createAccountBtn);
    formEl.appendChild(recoverAccountBtn);
    formEl.appendChild(backToCalcBtn);
    formEl.appendChild(passLoginBtn);

    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      this.passErrorEl.textContent = '';
      const pin = this.singlePassInput.value.trim();

      if (!pin) {
        this.passErrorEl.textContent = t('lock.enterPinPrompt');
        return;
      }

      this.events.onUnlockByPin(pin);
    });

    this.passViewEl.appendChild(titleEl);
    this.passViewEl.appendChild(this.passSubtitleEl);
    this.passViewEl.appendChild(formEl);
  }

  /**
   * Cadastro Ultraminimalista (4 campos):
   * 1. Nome / Utilizador
   * 2. Número de telefone (declarado, com normalização +244 / internacional)
   * 3. PIN numérico de 4 a 8 dígitos
   * 4. Confirmar PIN
   * + Passo 2: Definição de Chave Pessoal fácil de lembrar (regras claras, zero custos, sem SMS/e-mail).
   */
  private buildReferralLandingView(): void {
    this.landingViewEl = document.createElement('section');
    this.landingViewEl.id = 'ttm-landing-view';
    this.landingViewEl.className = 'ttm-landing-box';
    this.landingViewEl.style.display = 'none';

    const card = document.createElement('div');
    card.className = 'ttm-landing-card';

    const emblem = document.createElement('div');
    emblem.className = 'ttm-landing-emblem';
    emblem.innerHTML = `<svg width="42" height="42" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="56" height="56" rx="16" stroke="currentColor" stroke-width="2.5"/>
      <path d="M18 22h28v18a4 4 0 0 1-4 4H28l-8 6v-6h-2a4 4 0 0 1-4-4V26a4 4 0 0 1 4-4Z" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M26 30h12M26 35h8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
    </svg>`;

    this.landingKickerEl = document.createElement('div');
    this.landingKickerEl.className = 'ttm-landing-kicker';

    this.landingTitleEl = document.createElement('h1');
    this.landingTitleEl.className = 'ttm-landing-title';

    this.landingSubtitleEl = document.createElement('p');
    this.landingSubtitleEl.className = 'ttm-landing-subtitle';

    const pointsList = document.createElement('ul');
    pointsList.className = 'ttm-landing-points';
    this.landingBullet1El = document.createElement('li');
    this.landingBullet2El = document.createElement('li');
    this.landingBullet3El = document.createElement('li');
    pointsList.appendChild(this.landingBullet1El);
    pointsList.appendChild(this.landingBullet2El);
    pointsList.appendChild(this.landingBullet3El);

    this.landingCtaBtnEl = document.createElement('button');
    this.landingCtaBtnEl.type = 'button';
    this.landingCtaBtnEl.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
    this.landingCtaBtnEl.addEventListener('click', () => {
      this.showOnboardingView();
    });

    this.landingSecondaryBtnEl = document.createElement('button');
    this.landingSecondaryBtnEl.type = 'button';
    this.landingSecondaryBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    this.landingSecondaryBtnEl.addEventListener('click', () => {
      this.showLockView();
    });

    card.appendChild(emblem);
    card.appendChild(this.landingKickerEl);
    card.appendChild(this.landingTitleEl);
    card.appendChild(this.landingSubtitleEl);
    card.appendChild(pointsList);
    card.appendChild(this.landingCtaBtnEl);
    card.appendChild(this.landingSecondaryBtnEl);
    this.landingViewEl.appendChild(card);
    this.updateReferralLandingLocale();
  }

  private buildOnboardingView(): void {
    this.onboardingViewEl = document.createElement('div');
    this.onboardingViewEl.id = 'ttm-onboarding-view';
    this.onboardingViewEl.className = 'ttm-onboarding-box';
    this.onboardingViewEl.style.display = 'none';

    const cardEl = document.createElement('div');
    cardEl.className = 'ttm-onboarding-card';

    const titleEl = document.createElement('h1');
    titleEl.className = 'ttm-title';
    titleEl.textContent = t('onboarding.title');
    this.onboardingTitleEl = titleEl;

    const subtitleEl = document.createElement('p');
    subtitleEl.className = 'ttm-subtitle';
    subtitleEl.textContent = t('onboarding.subtitle');
    this.onboardingSubtitleEl = subtitleEl;

    this.onboardingRefBannerEl = document.createElement('div');
    this.onboardingRefBannerEl.className = 'ttm-onboarding-ref-banner';
    this.onboardingRefBannerEl.style.display = 'none';

    this.onboardingFormEl = document.createElement('form');
    this.onboardingFormEl.className = 'ttm-form';

    this.onboardingNameInput = document.createElement('input');
    this.onboardingNameInput.type = 'text';
    this.onboardingNameInput.id = 'ttm-onboarding-name';
    this.onboardingNameInput.className = 'ttm-input ttm-input-left';
    this.onboardingNameInput.placeholder = t('onboarding.namePlaceholder');
    this.onboardingNameInput.maxLength = 24;
    this.onboardingNameInput.autocomplete = 'username';
    this.onboardingNameInput.autocapitalize = 'none';

    this.onboardingUsernameHintEl = document.createElement('div');
    this.onboardingUsernameHintEl.className = 'ttm-field-hint';
    this.onboardingUsernameHintEl.textContent = '';
    this.onboardingUsernameHintEl.style.display = 'none';

    this.onboardingNameInput.addEventListener('input', () => {
      const raw = this.onboardingNameInput.value;
      if (!raw.trim()) {
        this.onboardingUsernameHintEl.textContent = '';
        this.onboardingUsernameHintEl.style.display = 'none';
        this.onboardingUsernameHintEl.classList.remove('is-valid', 'is-invalid');
        return;
      }
      const check = validateUsername(raw);
      if (check.valid) {
        this.onboardingUsernameHintEl.textContent = `@${check.username}`;
        this.onboardingUsernameHintEl.style.display = 'block';
        this.onboardingUsernameHintEl.classList.add('is-valid');
        this.onboardingUsernameHintEl.classList.remove('is-invalid');
      } else {
        this.onboardingUsernameHintEl.textContent = check.error || t('err.usernameFormat');
        this.onboardingUsernameHintEl.style.display = 'block';
        this.onboardingUsernameHintEl.classList.add('is-invalid');
        this.onboardingUsernameHintEl.classList.remove('is-valid');
      }
    });

    this.onboardingPhonePreviewEl = document.createElement('div');
    this.onboardingPhonePreviewEl.className = 'ttm-field-hint';

    this.onboardingPhoneField = createPhoneInputField({
      id: 'ttm-onboarding-phone',
      placeholder: t('onboarding.phonePlaceholder'),
      autocomplete: 'tel',
      onChange: (raw, res, country) => {
        this.updatePhonePreview(raw, res, country, this.onboardingPhonePreviewEl, 'onboarding');
      },
    });
    this.updatePhonePreview(
      '',
      { valid: false },
      this.onboardingPhoneField.getCountry(),
      this.onboardingPhonePreviewEl,
      'onboarding'
    );

    this.onboardingEmailInput = document.createElement('input');
    this.onboardingEmailInput.type = 'email';
    this.onboardingEmailInput.id = 'ttm-onboarding-email';
    this.onboardingEmailInput.name = 'email';
    this.onboardingEmailInput.className = 'ttm-input ttm-input-left';
    this.onboardingEmailInput.placeholder = t('onboarding.emailPlaceholder');
    this.onboardingEmailInput.maxLength = 120;
    this.onboardingEmailInput.autocomplete = 'email';
    this.onboardingEmailInput.inputMode = 'email';

    this.onboardingEmailHintEl = document.createElement('div');
    this.onboardingEmailHintEl.className = 'ttm-field-hint';
    this.onboardingEmailHintEl.textContent = '';
    this.onboardingEmailHintEl.style.display = 'none';

    this.onboardingEmailInput.addEventListener('input', () => {
      const raw = this.onboardingEmailInput.value.trim();
      if (!raw) {
        this.onboardingEmailHintEl.textContent = '';
        this.onboardingEmailHintEl.style.display = 'none';
        this.onboardingEmailHintEl.classList.remove('is-valid', 'is-invalid');
        return;
      }
      const check = validateAccountEmail(raw);
      if (check.valid && check.email) {
        this.onboardingEmailHintEl.textContent = '';
        this.onboardingEmailHintEl.style.display = 'none';
        this.onboardingEmailHintEl.classList.add('is-valid');
        this.onboardingEmailHintEl.classList.remove('is-invalid');
      } else {
        this.onboardingEmailHintEl.textContent = check.error || t('onboarding.emailInvalid');
        this.onboardingEmailHintEl.style.display = 'block';
        this.onboardingEmailHintEl.classList.add('is-invalid');
        this.onboardingEmailHintEl.classList.remove('is-valid');
      }
    });

    const pin1 = this.createPinInputWithToggle(
      'ttm-onboarding-pin',
      t('onboarding.pinPlaceholder'),
      128,
      'off'
    );
    this.onboardingPinInput = pin1.input;
    this.onboardingPinToggleBtn1El = pin1.toggleBtn;

    this.onboardingErrorEl = document.createElement('div');
    this.onboardingErrorEl.className = 'ttm-error';
    this.onboardingErrorEl.textContent = '';

    this.onboardingSubmitBtn = document.createElement('button');
    this.onboardingSubmitBtn.type = 'submit';
    this.onboardingSubmitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
    this.onboardingSubmitBtn.textContent = t('onboarding.createEnterBtn');

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    backBtn.textContent = t('common.back');
    backBtn.addEventListener('click', () => {
      this.returnToEntryScreen();
    });
    this.onboardingBackBtnEl = backBtn;

    this.onboardingFormEl.appendChild(this.onboardingNameInput);
    this.onboardingFormEl.appendChild(this.onboardingUsernameHintEl);
    this.onboardingFormEl.appendChild(this.onboardingPhoneField.wrapper);
    this.onboardingFormEl.appendChild(this.onboardingPhonePreviewEl);
    this.onboardingFormEl.appendChild(this.onboardingEmailInput);
    this.onboardingFormEl.appendChild(this.onboardingEmailHintEl);
    this.onboardingFormEl.appendChild(pin1.wrapper);
    this.onboardingFormEl.appendChild(this.onboardingErrorEl);
    this.onboardingFormEl.appendChild(this.onboardingSubmitBtn);
    this.onboardingFormEl.appendChild(backBtn);

    // Painel de Ativação Pendente por E-mail (bloqueia entrada até clicar no link de ativação)
    this.pendingActivationBoxEl = document.createElement('div');
    this.pendingActivationBoxEl.className = 'ttm-recovery-confirm-box';
    this.pendingActivationBoxEl.style.display = 'none';

    this.pendingActivationTitleEl = document.createElement('div');
    this.pendingActivationTitleEl.className = 'ttm-recovery-title';
    this.pendingActivationTitleEl.textContent = t('activation.title');

    this.pendingActivationDescEl = document.createElement('p');
    this.pendingActivationDescEl.className = 'ttm-onboarding-tip';
    this.pendingActivationDescEl.textContent = '';

    this.pendingActivationFeedbackEl = document.createElement('div');
    this.pendingActivationFeedbackEl.className = 'ttm-field-hint';
    this.pendingActivationFeedbackEl.textContent = '';

    this.pendingActivationCheckBtn = document.createElement('button');
    this.pendingActivationCheckBtn.type = 'button';
    this.pendingActivationCheckBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
    this.pendingActivationCheckBtn.textContent = t('activation.checkBtn');
    this.pendingActivationCheckBtn.addEventListener('click', async () => {
      if (!this.events.onCheckEmailActivation) return;
      this.pendingActivationFeedbackEl.textContent = '';
      this.pendingActivationFeedbackEl.classList.remove('is-valid', 'is-invalid');
      this.pendingActivationCheckBtn.disabled = true;
      this.pendingActivationCheckBtn.textContent = t('activation.checkingBtn');
      try {
        const res = await this.events.onCheckEmailActivation();
        if (!res.verified) {
          this.pendingActivationFeedbackEl.textContent = t('activation.notYetConfirmed');
          this.pendingActivationFeedbackEl.classList.add('is-invalid');
        }
      } catch (err: any) {
        this.pendingActivationFeedbackEl.textContent = this.extractReadableError(err);
        this.pendingActivationFeedbackEl.classList.add('is-invalid');
      } finally {
        this.pendingActivationCheckBtn.disabled = false;
        this.pendingActivationCheckBtn.textContent = t('activation.checkBtn');
      }
    });

    this.pendingActivationResendBtn = document.createElement('button');
    this.pendingActivationResendBtn.type = 'button';
    this.pendingActivationResendBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    this.pendingActivationResendBtn.textContent = t('activation.resendBtn');
    this.pendingActivationResendBtn.addEventListener('click', async () => {
      if (!this.events.onResendActivationEmail) return;
      this.pendingActivationFeedbackEl.textContent = '';
      this.pendingActivationFeedbackEl.classList.remove('is-valid', 'is-invalid');
      this.pendingActivationResendBtn.disabled = true;
      this.pendingActivationResendBtn.textContent = t('activation.resendingBtn');
      try {
        const res = await this.events.onResendActivationEmail();
        if (!res.alreadyVerified) {
          this.pendingActivationFeedbackEl.textContent = t('activation.resentNotice', {
            email: res.email || this.pendingActivationEmail,
          });
          this.pendingActivationFeedbackEl.classList.add('is-valid');
        }
      } catch (err: any) {
        this.pendingActivationFeedbackEl.textContent = this.extractReadableError(err);
        this.pendingActivationFeedbackEl.classList.add('is-invalid');
      } finally {
        this.pendingActivationResendBtn.disabled = false;
        this.pendingActivationResendBtn.textContent = t('activation.resendBtn');
      }
    });

    this.pendingActivationBackBtn = document.createElement('button');
    this.pendingActivationBackBtn.type = 'button';
    this.pendingActivationBackBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    this.pendingActivationBackBtn.textContent = t('common.back');
    this.pendingActivationBackBtn.addEventListener('click', () => {
      void this.events.onCancelPendingActivation?.();
    });

    this.pendingActivationBoxEl.appendChild(this.pendingActivationTitleEl);
    this.pendingActivationBoxEl.appendChild(this.pendingActivationDescEl);
    this.pendingActivationBoxEl.appendChild(this.pendingActivationFeedbackEl);
    this.pendingActivationBoxEl.appendChild(this.pendingActivationCheckBtn);
    this.pendingActivationBoxEl.appendChild(this.pendingActivationResendBtn);
    this.pendingActivationBoxEl.appendChild(this.pendingActivationBackBtn);

    this.onboardingFormEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.onboardingErrorEl.textContent = '';

      const userCheck = validateUsername(this.onboardingNameInput.value);
      if (!userCheck.valid) {
        this.onboardingErrorEl.textContent = userCheck.error || t('onboarding.errNameRequired');
        return;
      }

      const phoneCheck = this.onboardingPhoneField.validate();
      if (!phoneCheck.valid || !phoneCheck.e164) {
        this.onboardingErrorEl.textContent = phoneCheck.error || t('onboarding.errPhoneInvalid');
        return;
      }

      const emailCheck = validateAccountEmail(this.onboardingEmailInput.value);
      if (!emailCheck.valid || !emailCheck.email) {
        this.onboardingErrorEl.textContent = emailCheck.error || t('onboarding.errEmailInvalid');
        return;
      }

      const pin = this.onboardingPinInput.value.trim();

      if (!/^\d{6,}$/.test(pin)) {
        this.onboardingErrorEl.textContent = t('onboarding.errPinFormat');
        return;
      }
      const pinValid = await validateLocalPin(pin, true);
      if (!pinValid.valid) {
        this.onboardingErrorEl.textContent = pinValid.error || t('onboarding.errPinInvalid');
        return;
      }

      if (!this.events.onCreateIdentity) return;
      this.onboardingSubmitBtn.disabled = true;
      this.onboardingSubmitBtn.textContent = t('onboarding.creatingBtn');
      try {
        await this.events.onCreateIdentity({
          username: userCheck.username,
          phone: phoneCheck.e164,
          email: emailCheck.email,
          pin,
        });
      } catch (err: any) {
        this.onboardingErrorEl.textContent = this.extractReadableError(err);
      } finally {
        this.onboardingSubmitBtn.disabled = false;
        this.onboardingSubmitBtn.textContent = t('onboarding.createEnterBtn');
      }
    });

    cardEl.appendChild(titleEl);
    cardEl.appendChild(subtitleEl);
    cardEl.appendChild(this.onboardingRefBannerEl);
    cardEl.appendChild(this.onboardingFormEl);
    cardEl.appendChild(this.pendingActivationBoxEl);
    this.onboardingViewEl.appendChild(cardEl);
  }

  /**
   * Recuperação de Acesso (exclusivamente via link de e-mail):
   * 1. Formulário principal com um único campo: E-mail associado à conta
   * 2. Conclusão in-app ao abrir ?mode=resetPassword&oobCode=... com apenas Novo PIN + Repetir PIN
   */
  private buildRecoveryView(): void {
    this.recoveryViewEl = document.createElement('div');
    this.recoveryViewEl.id = 'ttm-recovery-view';
    this.recoveryViewEl.className = 'ttm-onboarding-box';
    this.recoveryViewEl.style.display = 'none';

    const cardEl = document.createElement('div');
    cardEl.className = 'ttm-onboarding-card';

    const titleEl = document.createElement('h1');
    titleEl.className = 'ttm-title';
    titleEl.textContent = t('recovery.title');
    this.recoveryTitleEl = titleEl;

    const subtitleEl = document.createElement('p');
    subtitleEl.className = 'ttm-subtitle';
    subtitleEl.textContent = t('recovery.subtitle');
    this.recoverySubtitleEl = subtitleEl;

    this.recoveryMainFormEl = document.createElement('form');
    this.recoveryMainFormEl.className = 'ttm-form';

    this.recoveryEmailInput = document.createElement('input');
    this.recoveryEmailInput.type = 'email';
    this.recoveryEmailInput.id = 'ttm-recovery-email';
    this.recoveryEmailInput.name = 'email';
    this.recoveryEmailInput.className = 'ttm-input ttm-input-left';
    this.recoveryEmailInput.placeholder = t('recovery.emailPlaceholder');
    this.recoveryEmailInput.maxLength = 120;
    this.recoveryEmailInput.autocomplete = 'email';
    this.recoveryEmailInput.inputMode = 'email';

    const recoveryEmailHint = document.createElement('div');
    recoveryEmailHint.className = 'ttm-field-hint';
    recoveryEmailHint.textContent = t('recovery.emailHint');
    this.recoveryEmailHintEl = recoveryEmailHint;

    this.recoveryFeedbackEl = document.createElement('div');
    this.recoveryFeedbackEl.className = 'ttm-field-hint';
    this.recoveryFeedbackEl.textContent = '';

    this.recoverySubmitBtn = document.createElement('button');
    this.recoverySubmitBtn.type = 'submit';
    this.recoverySubmitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
    this.recoverySubmitBtn.textContent = t('recovery.resetSendBtn');

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    backBtn.textContent = t('common.back');
    backBtn.addEventListener('click', () => {
      this.returnToEntryScreen();
    });
    this.recoveryBackBtnEl = backBtn;

    this.recoveryMainFormEl.appendChild(this.recoveryEmailInput);
    this.recoveryMainFormEl.appendChild(recoveryEmailHint);
    this.recoveryMainFormEl.appendChild(this.recoveryFeedbackEl);
    this.recoveryMainFormEl.appendChild(this.recoverySubmitBtn);
    this.recoveryMainFormEl.appendChild(backBtn);

    this.recoveryMainFormEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.recoveryFeedbackEl.textContent = '';
      this.recoveryFeedbackEl.classList.remove('is-valid', 'is-invalid');

      const rawEmail = this.recoveryEmailInput.value.trim();
      const emailCheck = validateAccountEmail(rawEmail);
      if (!emailCheck.valid || !emailCheck.email) {
        this.recoveryFeedbackEl.textContent = emailCheck.error || t('recovery.resetValidEmail');
        this.recoveryFeedbackEl.classList.add('is-invalid');
        return;
      }

      if (!this.events.onSendPasswordResetEmail) return;
      this.recoverySubmitBtn.disabled = true;
      this.recoverySubmitBtn.textContent = t('recovery.resetSendingBtn');
      try {
        const res = await this.events.onSendPasswordResetEmail(emailCheck.email);
        this.recoveryFeedbackEl.textContent = t('recovery.resetSent', { email: res.email });
        this.recoveryFeedbackEl.classList.add('is-valid');
      } catch (err: any) {
        this.recoveryFeedbackEl.textContent = this.extractReadableError(err);
        this.recoveryFeedbackEl.classList.add('is-invalid');
      } finally {
        this.recoverySubmitBtn.disabled = false;
        this.recoverySubmitBtn.textContent = t('recovery.resetSendBtn');
      }
    });

    // Painel 2: Conclusão direta quando aberto via link ?mode=resetPassword&oobCode=...
    // Exibe exclusivamente "Novo PIN" e "Repetir PIN"
    this.recoveryOobBoxEl = document.createElement('div');
    this.recoveryOobBoxEl.className = 'ttm-recovery-confirm-box';
    this.recoveryOobBoxEl.style.display = 'none';

    const oobTitle = document.createElement('div');
    oobTitle.className = 'ttm-recovery-title';
    oobTitle.textContent = t('recovery.oobTitle');
    this.recoveryOobTitleEl = oobTitle;

    this.recoveryOobEmailLabelEl = document.createElement('p');
    this.recoveryOobEmailLabelEl.className = 'ttm-onboarding-tip';
    this.recoveryOobEmailLabelEl.textContent = t('recovery.oobDefaultDesc');

    const oobForm = document.createElement('form');
    oobForm.className = 'ttm-form';

    const oobPin1 = this.createPinInputWithToggle(
      'ttm-oob-pin',
      t('recovery.pinPlaceholder'),
      128,
      'off'
    );
    this.recoveryOobPinInput = oobPin1.input;
    this.recoveryOobPinToggleBtn1El = oobPin1.toggleBtn;

    const oobPin2 = this.createPinInputWithToggle(
      'ttm-oob-pin-confirm',
      t('recovery.pinConfirmPlaceholder'),
      128,
      'off'
    );
    this.recoveryOobPinConfirmInput = oobPin2.input;
    this.recoveryOobPinToggleBtn2El = oobPin2.toggleBtn;

    this.recoveryOobErrorEl = document.createElement('div');
    this.recoveryOobErrorEl.className = 'ttm-error';
    this.recoveryOobErrorEl.textContent = '';

    this.recoveryOobSubmitBtn = document.createElement('button');
    this.recoveryOobSubmitBtn.type = 'submit';
    this.recoveryOobSubmitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
    this.recoveryOobSubmitBtn.textContent = t('recovery.oobSaveBtn');

    const oobCancelBtn = document.createElement('button');
    oobCancelBtn.type = 'button';
    oobCancelBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
    oobCancelBtn.textContent = t('common.cancel');
    oobCancelBtn.addEventListener('click', () => {
      this.activeOobCode = null;
      this.activeOobEmail = null;
      this.returnToEntryScreen();
    });
    this.recoveryOobCancelBtnEl = oobCancelBtn;

    oobForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.recoveryOobErrorEl.textContent = '';
      if (!this.activeOobCode) return;

      const newPin = this.recoveryOobPinInput.value.trim();
      const confirmPin = this.recoveryOobPinConfirmInput.value.trim();

      if (!/^\d{6,}$/.test(newPin)) {
        this.recoveryOobErrorEl.textContent = t('onboarding.errPinFormat');
        return;
      }
      if (newPin !== confirmPin) {
        this.recoveryOobErrorEl.textContent = t('onboarding.errPinMismatch');
        return;
      }
      const pinCheck = await validateLocalPin(newPin, false);
      if (!pinCheck.valid) {
        this.recoveryOobErrorEl.textContent = pinCheck.error || t('onboarding.errPinInvalid');
        return;
      }

      if (!this.events.onCompleteInAppPasswordReset) return;
      this.recoveryOobSubmitBtn.disabled = true;
      this.recoveryOobSubmitBtn.textContent = t('recovery.oobSavingBtn');
      try {
        await this.events.onCompleteInAppPasswordReset({
          oobCode: this.activeOobCode,
          newPin,
        });
        this.activeOobCode = null;
        this.activeOobEmail = null;
      } catch (err: any) {
        this.recoveryOobErrorEl.textContent = this.extractReadableError(err);
      } finally {
        this.recoveryOobSubmitBtn.disabled = false;
        this.recoveryOobSubmitBtn.textContent = t('recovery.oobSaveBtn');
      }
    });

    oobForm.appendChild(oobPin1.wrapper);
    oobForm.appendChild(oobPin2.wrapper);
    oobForm.appendChild(this.recoveryOobErrorEl);
    oobForm.appendChild(this.recoveryOobSubmitBtn);
    oobForm.appendChild(oobCancelBtn);
    this.recoveryOobBoxEl.appendChild(oobTitle);
    this.recoveryOobBoxEl.appendChild(this.recoveryOobEmailLabelEl);
    this.recoveryOobBoxEl.appendChild(oobForm);

    cardEl.appendChild(titleEl);
    cardEl.appendChild(subtitleEl);
    cardEl.appendChild(this.recoveryMainFormEl);
    cardEl.appendChild(this.recoveryOobBoxEl);
    this.recoveryViewEl.appendChild(cardEl);
  }

  /**
   * Hub de Conexões Bilaterais:
   * Descoberta exata pelo número de telefone declarado (sem expor código TM interno).
   */
  private createHubNavButton(
    svgPathMarkup: string,
    labelText: string,
    onClick: () => void,
    withBadge: boolean = false
  ): {
    btn: HTMLButtonElement;
    labelEl: HTMLElement;
    badgeEl?: HTMLElement;
  } {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ttm-hub-nav-item';

    const iconWrap = document.createElement('span');
    iconWrap.className = 'ttm-nav-icon';
    iconWrap.innerHTML = svgPathMarkup;

    const labelEl = document.createElement('span');
    labelEl.className = 'ttm-nav-label';
    labelEl.textContent = labelText;

    btn.appendChild(iconWrap);
    btn.appendChild(labelEl);

    let badgeEl: HTMLElement | undefined;
    if (withBadge) {
      badgeEl = document.createElement('span');
      badgeEl.className = 'ttm-nav-badge';
      badgeEl.style.display = 'none';
      btn.appendChild(badgeEl);
    }

    btn.addEventListener('click', onClick);
    return { btn, labelEl, badgeEl };
  }

  private buildConnectView(): void {
    this.connectViewEl = document.createElement('div');
    this.connectViewEl.id = 'ttm-connect-view';
    this.connectViewEl.className = 'ttm-connect-box';
    this.connectViewEl.style.display = 'none';

    const ambientWrap = document.createElement('div');
    ambientWrap.className = 'ttm-hub-ambient';
    ambientWrap.setAttribute('aria-hidden', 'true');
    ambientWrap.innerHTML =
      '<svg class="ttm-hub-ambient-svg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">' +
      '<defs>' +
      '<linearGradient id="ttmSilkRibbonA" x1="80" y1="740" x2="1410" y2="290" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0%" stop-color="#f43f5e" stop-opacity="0"/>' +
      '<stop offset="28%" stop-color="#fb7185" stop-opacity="0.72"/>' +
      '<stop offset="68%" stop-color="#ec4899" stop-opacity="0.58"/>' +
      '<stop offset="100%" stop-color="#a855f7" stop-opacity="0"/>' +
      '</linearGradient>' +
      '<linearGradient id="ttmSilkRibbonB" x1="120" y1="840" x2="1440" y2="500" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0%" stop-color="#e11d48" stop-opacity="0"/>' +
      '<stop offset="35%" stop-color="#f43f5e" stop-opacity="0.45"/>' +
      '<stop offset="78%" stop-color="#d946ef" stop-opacity="0.5"/>' +
      '<stop offset="100%" stop-color="#7e22ce" stop-opacity="0"/>' +
      '</linearGradient>' +
      '</defs>' +
      '<path class="ttm-hub-ribbon-halo" d="M-80 860 C 170 810, 290 610, 470 595 C 660 578, 860 660, 1110 535 C 1270 455, 1365 360, 1520 315" stroke="url(#ttmSilkRibbonA)" stroke-width="8" stroke-linecap="round"/>' +
      '<path class="ttm-hub-ribbon-core" d="M-80 860 C 170 810, 290 610, 470 595 C 660 578, 860 660, 1110 535 C 1270 455, 1365 360, 1520 315" stroke="url(#ttmSilkRibbonA)" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path class="ttm-hub-ribbon-halo" d="M-40 910 C 310 835, 590 795, 895 725 C 1140 668, 1315 585, 1510 515" stroke="url(#ttmSilkRibbonB)" stroke-width="6" stroke-linecap="round"/>' +
      '<path class="ttm-hub-ribbon-core" d="M-40 910 C 310 835, 590 795, 895 725 C 1140 668, 1315 585, 1510 515" stroke="url(#ttmSilkRibbonB)" stroke-width="1.25" stroke-linecap="round"/>' +
      '</svg>';
    this.connectViewEl.appendChild(ambientWrap);

    this.hubNavEl = document.createElement('nav');
    this.hubNavEl.className = 'ttm-hub-nav';
    this.hubNavEl.setAttribute('aria-label', 'Talk2TM');

    const navDiscover = this.createHubNavButton(
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
      t('nav.discover'),
      () => this.setHubDestination('discover')
    );
    this.navDiscoverBtnEl = navDiscover.btn;
    this.navDiscoverLabelEl = navDiscover.labelEl;
    this.navDiscoverBtnEl.classList.add('is-active');

    const navMatches = this.createHubNavButton(
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
      t('nav.matches'),
      () => this.setHubDestination('matches'),
      true
    );
    this.navMatchesBtnEl = navMatches.btn;
    this.navMatchesLabelEl = navMatches.labelEl;
    this.navMatchesBadgeEl = navMatches.badgeEl!;

    const navChats = this.createHubNavButton(
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
      t('nav.chats'),
      () => this.setHubDestination('connections'),
      true
    );
    this.navChatsBtnEl = navChats.btn;
    this.navChatsLabelEl = navChats.labelEl;
    this.navChatsBadgeEl = navChats.badgeEl!;

    const navAccount = this.createHubNavButton(
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
      t('nav.account'),
      () => this.setHubDestination('account')
    );
    this.navAccountBtnEl = navAccount.btn;
    this.navAccountLabelEl = navAccount.labelEl;

    this.hubNavEl.appendChild(this.navDiscoverBtnEl);
    this.hubNavEl.appendChild(this.navMatchesBtnEl);
    this.hubNavEl.appendChild(this.navChatsBtnEl);
    this.hubNavEl.appendChild(this.navAccountBtnEl);

    const storyFooter = document.createElement('div');
    storyFooter.className = 'ttm-hub-story-footer';
    const storyDivider = document.createElement('div');
    storyDivider.className = 'ttm-hub-story-divider';
    storyDivider.innerHTML =
      '<span class="ttm-hub-story-line"></span>' +
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>' +
      '<span class="ttm-hub-story-line"></span>';
    this.hubStoryLine1El = document.createElement('span');
    this.hubStoryLine1El.className = 'ttm-hub-story-primary';
    this.hubStoryLine1El.textContent = t('hub.storyLine1');
    this.hubStoryLine2El = document.createElement('span');
    this.hubStoryLine2El.className = 'ttm-hub-story-accent';
    this.hubStoryLine2El.textContent = t('hub.storyLine2');
    storyFooter.appendChild(storyDivider);
    storyFooter.appendChild(this.hubStoryLine1El);
    storyFooter.appendChild(this.hubStoryLine2El);
    this.hubNavEl.appendChild(storyFooter);

    this.hubContentEl = document.createElement('div');
    this.hubContentEl.className = 'ttm-hub-content';

    this.conversasSectionEl = document.createElement('div');
    this.conversasSectionEl.className = 'ttm-connect-cards-wrap ttm-conversas-wrap';
    this.conversasSectionEl.style.display = 'none';

    this.accountSectionEl = document.createElement('div');
    this.accountSectionEl.className = 'ttm-connect-cards-wrap ttm-account-grid';
    this.accountSectionEl.style.display = 'none';

    // Secção 1 (Coluna Esquerda): My Identity
    const selfCard = document.createElement('div');
    selfCard.className = 'ttm-section ttm-self-section';

    const selfTitle = document.createElement('div');
    selfTitle.className = 'ttm-section-head';
    selfTitle.textContent = t('account.sectionIdentity');
    this.connectSelfTitleEl = selfTitle;

    const selfRow = document.createElement('div');
    selfRow.className = 'ttm-identity-header';

    this.selfAvatarSlotEl = document.createElement('div');
    this.selfAvatarSlotEl.className = 'ttm-self-avatar-slot';

    const selfMeta = document.createElement('div');
    selfMeta.className = 'ttm-connect-item-meta';

    const selfNameLine = document.createElement('div');
    selfNameLine.className = 'ttm-identity-name-line';

    this.connectSelfNameEl = document.createElement('div');
    this.connectSelfNameEl.className = 'ttm-connect-self-name';
    this.connectSelfNameEl.textContent = '';

    this.accountIdentityStatusEl = document.createElement('span');
    this.accountIdentityStatusEl.className = 'ttm-identity-status is-active';

    this.regStatusBadgeEl = document.createElement('span');
    this.regStatusBadgeEl.className = 'ttm-reg-status-badge';
    this.regStatusBadgeEl.textContent = t('reg.statusBadgeIncomplete');
    this.regStatusBadgeEl.style.display = 'none';

    selfNameLine.appendChild(this.connectSelfNameEl);
    selfNameLine.appendChild(this.accountIdentityStatusEl);
    selfNameLine.appendChild(this.regStatusBadgeEl);

    this.connectSelfPhoneEl = document.createElement('div');
    this.connectSelfPhoneEl.className = 'ttm-identity-meta-sub';
    this.connectSelfPhoneEl.textContent = '';

    selfMeta.appendChild(selfNameLine);
    selfMeta.appendChild(this.connectSelfPhoneEl);

    const selfActions = document.createElement('div');
    selfActions.className = 'ttm-identity-actions';

    this.regAccountCompleteBtnEl = document.createElement('button');
    this.regAccountCompleteBtnEl.type = 'button';
    this.regAccountCompleteBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.regAccountCompleteBtnEl.textContent = t('reg.accountCompleteBtn');
    this.regAccountCompleteBtnEl.style.display = 'none';
    this.regAccountCompleteBtnEl.addEventListener('click', () => {
      if (this.currentSession) {
        this.showCompleteRegistrationModal(this.currentSession);
      }
    });

    const editDatingBtn = document.createElement('button');
    editDatingBtn.type = 'button';
    editDatingBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    editDatingBtn.textContent = t('account.myProfileBtn');
    editDatingBtn.addEventListener('click', () => {
      this.setHubDestination('discover');
      this.datingPanel.openProfileEditor();
    });
    this.accountEditDatingBtnEl = editDatingBtn;

    const changePinBtn = document.createElement('button');
    changePinBtn.type = 'button';
    changePinBtn.className = 'ttm-btn-mini';
    changePinBtn.textContent = t('connect.changePinBtn');
    this.connectChangePinBtnEl = changePinBtn;

    selfActions.appendChild(this.regAccountCompleteBtnEl);
    selfActions.appendChild(editDatingBtn);
    selfActions.appendChild(changePinBtn);
    selfRow.appendChild(this.selfAvatarSlotEl);
    selfRow.appendChild(selfMeta);
    selfRow.appendChild(selfActions);

    // Painel inline: Alterar PIN local
    this.connectPinPanelEl = document.createElement('div');
    this.connectPinPanelEl.className = 'ttm-inline-security-panel';
    this.connectPinPanelEl.style.display = 'none';

    const pinForm = document.createElement('form');
    pinForm.className = 'ttm-form';
    const curPinInp = document.createElement('input');
    curPinInp.type = 'password';
    curPinInp.inputMode = 'numeric';
    curPinInp.maxLength = 128;
    curPinInp.autocomplete = 'off';
    curPinInp.placeholder = t('connect.currentPinPlaceholder');
    curPinInp.className = 'ttm-connect-input ttm-connect-input-phone';
    this.connectCurPinInput = curPinInp;

    const nextPinInp = document.createElement('input');
    nextPinInp.type = 'password';
    nextPinInp.inputMode = 'numeric';
    nextPinInp.maxLength = 128;
    nextPinInp.autocomplete = 'off';
    nextPinInp.placeholder = t('connect.newPinPlaceholder');
    nextPinInp.className = 'ttm-connect-input ttm-connect-input-phone';
    this.connectNextPinInput = nextPinInp;

    const nextPinConfInp = document.createElement('input');
    nextPinConfInp.type = 'password';
    nextPinConfInp.inputMode = 'numeric';
    nextPinConfInp.maxLength = 128;
    nextPinConfInp.autocomplete = 'off';
    nextPinConfInp.placeholder = t('connect.confirmNewPinPlaceholder');
    nextPinConfInp.className = 'ttm-connect-input ttm-connect-input-phone';
    this.connectNextPinConfInput = nextPinConfInp;

    const savePinBtn = document.createElement('button');
    savePinBtn.type = 'submit';
    savePinBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    savePinBtn.textContent = t('connect.savePinBtn');
    this.connectSavePinBtnEl = savePinBtn;

    this.accountPinFeedbackEl = document.createElement('div');
    this.accountPinFeedbackEl.className = 'ttm-connect-feedback';

    pinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.setInlineFeedback(this.accountPinFeedbackEl, '');
      const cur = curPinInp.value.trim();
      const next = nextPinInp.value.trim();
      const conf = nextPinConfInp.value.trim();
      if (!/^\d{6,}$/.test(cur) || !/^\d{6,}$/.test(next)) {
        const msg = t('onboarding.errPinFormat');
        this.setInlineFeedback(this.accountPinFeedbackEl, msg, true);
        this.showConnectFeedback(msg, true);
        return;
      }
      if (next !== conf) {
        const msg = t('connect.errPinMismatch');
        this.setInlineFeedback(this.accountPinFeedbackEl, msg, true);
        this.showConnectFeedback(msg, true);
        return;
      }
      if (!this.events.onChangeLocalPin) return;
      savePinBtn.disabled = true;
      try {
        await this.events.onChangeLocalPin(cur, next);
        curPinInp.value = '';
        nextPinInp.value = '';
        nextPinConfInp.value = '';
        this.connectPinPanelEl.style.display = 'none';
        const okMsg = t('connect.pinChanged');
        this.showTemporaryNotice(okMsg);
        this.showConnectFeedback(okMsg);
      } catch (err) {
        const errMsg = this.extractReadableError(err);
        this.setInlineFeedback(this.accountPinFeedbackEl, errMsg, true);
        this.showConnectFeedback(errMsg, true);
      } finally {
        savePinBtn.disabled = false;
      }
    });

    pinForm.appendChild(curPinInp);
    pinForm.appendChild(nextPinInp);
    pinForm.appendChild(nextPinConfInp);
    pinForm.appendChild(savePinBtn);
    pinForm.appendChild(this.accountPinFeedbackEl);
    this.connectPinPanelEl.appendChild(pinForm);

    changePinBtn.addEventListener('click', () => {
      const visible = this.connectPinPanelEl.style.display === 'flex';
      this.connectPinPanelEl.style.display = visible ? 'none' : 'flex';
      this.setInlineFeedback(this.accountPinFeedbackEl, '');
      this.connectDeletePanelEl.style.display = 'none';
      this.resetDeleteAccountConfirmState();
    });

    selfCard.appendChild(selfTitle);
    selfCard.appendChild(selfRow);
    selfCard.appendChild(this.connectPinPanelEl);

    // Secção 5 (Coluna Direita — fundo isolado): Account Management (Delete Account)
    const dangerCard = document.createElement('div');
    dangerCard.className = 'ttm-section ttm-account-danger-section';
    this.accountDeleteSectionEl = dangerCard;

    this.accountDeleteSectionTitleEl = document.createElement('div');
    this.accountDeleteSectionTitleEl.className = 'ttm-section-head';
    this.accountDeleteSectionTitleEl.textContent = t('account.sectionManagement');

    const dangerActionRow = document.createElement('div');
    dangerActionRow.className = 'ttm-danger-action-row';

    this.accountDeleteRowLabelEl = document.createElement('div');
    this.accountDeleteRowLabelEl.className = 'ttm-field-hint ttm-danger-row-desc';
    this.accountDeleteRowLabelEl.textContent = t('safety.deleteAccountTitle');

    const deleteAccountBtn = document.createElement('button');
    deleteAccountBtn.type = 'button';
    deleteAccountBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
    deleteAccountBtn.textContent = t('safety.deleteAccountBtn');
    deleteAccountBtn.title = t('safety.deleteAccountTitle');
    this.connectDeleteBtnEl = deleteAccountBtn;

    dangerActionRow.appendChild(this.accountDeleteRowLabelEl);
    dangerActionRow.appendChild(deleteAccountBtn);

    this.accountDeleteEphemeralHintEl = document.createElement('div');
    this.accountDeleteEphemeralHintEl.className = 'ttm-field-hint';
    this.accountDeleteEphemeralHintEl.textContent = t('account.ephemeralManagementHint');
    this.accountDeleteEphemeralHintEl.style.display = 'none';

    // Painel inline: Eliminação Real da Conta (Hard Delete)
    this.connectDeletePanelEl = document.createElement('div');
    this.connectDeletePanelEl.className = 'ttm-inline-security-panel ttm-danger-panel';
    this.connectDeletePanelEl.style.display = 'none';

    const deleteWarnEl = document.createElement('div');
    deleteWarnEl.className = 'ttm-field-hint ttm-danger-hint';
    deleteWarnEl.textContent = t('safety.deleteAccountWarning');
    this.connectDeleteWarningEl = deleteWarnEl;

    const deleteForm = document.createElement('form');
    deleteForm.className = 'ttm-form';

    const deletePinInput = document.createElement('input');
    deletePinInput.type = 'password';
    deletePinInput.inputMode = 'numeric';
    deletePinInput.maxLength = 128;
    deletePinInput.autocomplete = 'off';
    deletePinInput.placeholder = t('safety.deleteAccountPinPlaceholder');
    deletePinInput.className = 'ttm-connect-input ttm-connect-input-phone';
    this.connectDeletePinInput = deletePinInput;

    const deleteCheckRow = document.createElement('label');
    deleteCheckRow.className = 'ttm-privacy-check-row';
    const deleteCheck = document.createElement('input');
    deleteCheck.type = 'checkbox';
    this.connectDeleteCheckbox = deleteCheck;
    const deleteCheckLabel = document.createElement('span');
    deleteCheckLabel.textContent = t('safety.deleteAccountCheckLabel');
    this.connectDeleteCheckLabelEl = deleteCheckLabel;
    deleteCheckRow.appendChild(deleteCheck);
    deleteCheckRow.appendChild(deleteCheckLabel);

    const deleteSubmitBtn = document.createElement('button');
    deleteSubmitBtn.type = 'submit';
    deleteSubmitBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
    deleteSubmitBtn.textContent = t('safety.deleteAccountSubmitBtn');
    this.connectDeleteSubmitBtnEl = deleteSubmitBtn;

    this.accountDeleteFeedbackEl = document.createElement('div');
    this.accountDeleteFeedbackEl.className = 'ttm-connect-feedback';

    deleteForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.setInlineFeedback(this.accountDeleteFeedbackEl, '');
      const pin = deletePinInput.value.trim();
      if (!/^\d{6,}$/.test(pin)) {
        const msg = t('connect.enterCurrentPin');
        this.setInlineFeedback(this.accountDeleteFeedbackEl, msg, true);
        this.showConnectFeedback(msg, true);
        return;
      }
      if (!deleteCheck.checked) {
        const msg = t('safety.deleteAccountCheckRequired');
        this.setInlineFeedback(this.accountDeleteFeedbackEl, msg, true);
        this.showConnectFeedback(msg, true);
        return;
      }
      if (!this.isDeleteConfirmPending) {
        this.isDeleteConfirmPending = true;
        deleteSubmitBtn.classList.add('is-confirming');
        deleteSubmitBtn.textContent = t('safety.deleteAccountConfirmBtn');
        if (this.deleteConfirmTimerId) clearTimeout(this.deleteConfirmTimerId);
        this.deleteConfirmTimerId = setTimeout(() => {
          this.resetDeleteAccountConfirmState();
        }, 4000);
        return;
      }
      if (this.deleteConfirmTimerId) {
        clearTimeout(this.deleteConfirmTimerId);
        this.deleteConfirmTimerId = null;
      }
      this.isDeleteConfirmPending = false;
      deleteSubmitBtn.classList.remove('is-confirming');
      if (!this.events.onDeleteOwnAccount) return;
      deleteSubmitBtn.disabled = true;
      deleteSubmitBtn.textContent = t('safety.deleteAccountSubmittingBtn');
      try {
        await this.events.onDeleteOwnAccount(pin);
        deletePinInput.value = '';
        deleteCheck.checked = false;
      } catch (err) {
        const errMsg = this.extractReadableError(err);
        this.setInlineFeedback(this.accountDeleteFeedbackEl, errMsg, true);
        this.showConnectFeedback(errMsg, true);
      } finally {
        deleteSubmitBtn.disabled = false;
        deleteSubmitBtn.textContent = t('safety.deleteAccountSubmitBtn');
      }
    });

    deleteForm.appendChild(deletePinInput);
    deleteForm.appendChild(deleteCheckRow);
    deleteForm.appendChild(deleteSubmitBtn);
    deleteForm.appendChild(this.accountDeleteFeedbackEl);
    this.connectDeletePanelEl.appendChild(deleteWarnEl);
    this.connectDeletePanelEl.appendChild(deleteForm);

    deleteAccountBtn.addEventListener('click', () => {
      const visible = this.connectDeletePanelEl.style.display === 'flex';
      this.connectDeletePanelEl.style.display = visible ? 'none' : 'flex';
      this.setInlineFeedback(this.accountDeleteFeedbackEl, '');
      this.connectPinPanelEl.style.display = 'none';
      if (visible) {
        this.resetDeleteAccountConfirmState();
      }
    });

    dangerCard.appendChild(this.accountDeleteSectionTitleEl);
    dangerCard.appendChild(dangerActionRow);
    dangerCard.appendChild(this.accountDeleteEphemeralHintEl);
    dangerCard.appendChild(this.connectDeletePanelEl);

    // Painel focal: Procurar e convidar contacto (@utilizador ou telefone exato)
    const inviteCard = document.createElement('div');
    inviteCard.className = 'ttm-panel-card ttm-invite-card';

    const inviteTitle = document.createElement('div');
    inviteTitle.className = 'ttm-section-head';
    inviteTitle.textContent = t('connect.inviteTitle');
    this.connectInviteTitleEl = inviteTitle;

    // Faixa opcional para convite direto vindo de ?u=@username
    this.pendingDirectInviteBannerEl = document.createElement('div');
    this.pendingDirectInviteBannerEl.className = 'ttm-pending-direct-banner';
    this.pendingDirectInviteBannerEl.style.display = 'none';

    this.pendingDirectInviteTextEl = document.createElement('span');
    this.pendingDirectInviteTextEl.className = 'ttm-pending-direct-text';

    const pendingDirectActions = document.createElement('div');
    pendingDirectActions.className = 'ttm-pending-direct-actions';

    this.pendingDirectInviteBtnEl = document.createElement('button');
    this.pendingDirectInviteBtnEl.type = 'button';
    this.pendingDirectInviteBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.pendingDirectInviteBtnEl.textContent = t('connect.inviteBtn');
    this.pendingDirectInviteBtnEl.addEventListener('click', () => {
      if (!this.pendingDirectInviteUsername) return;
      void this.submitDirectUsernameInvite(this.pendingDirectInviteUsername);
    });

    this.pendingDirectInviteDismissBtnEl = document.createElement('button');
    this.pendingDirectInviteDismissBtnEl.type = 'button';
    this.pendingDirectInviteDismissBtnEl.className = 'ttm-btn-mini';
    this.pendingDirectInviteDismissBtnEl.textContent = '×';
    this.pendingDirectInviteDismissBtnEl.setAttribute('aria-label', t('common.close'));
    this.pendingDirectInviteDismissBtnEl.addEventListener('click', () => {
      this.setPendingDirectInviteUsername(null);
      this.events.onDismissPendingDirectInvite?.();
    });

    pendingDirectActions.appendChild(this.pendingDirectInviteBtnEl);
    pendingDirectActions.appendChild(this.pendingDirectInviteDismissBtnEl);
    this.pendingDirectInviteBannerEl.appendChild(this.pendingDirectInviteTextEl);
    this.pendingDirectInviteBannerEl.appendChild(pendingDirectActions);

    const inviteModeTabs = document.createElement('div');
    inviteModeTabs.className = 'ttm-segmented-tabs';

    this.inviteModeUsernameBtnEl = document.createElement('button');
    this.inviteModeUsernameBtnEl.type = 'button';
    this.inviteModeUsernameBtnEl.className = 'ttm-segmented-btn is-active';
    this.inviteModeUsernameBtnEl.textContent = t('connect.inviteModeUsername');
    this.inviteModeUsernameBtnEl.addEventListener('click', () => {
      this.setInviteSearchMode('username');
    });

    this.inviteModePhoneBtnEl = document.createElement('button');
    this.inviteModePhoneBtnEl.type = 'button';
    this.inviteModePhoneBtnEl.className = 'ttm-segmented-btn';
    this.inviteModePhoneBtnEl.textContent = t('connect.inviteModePhone');
    this.inviteModePhoneBtnEl.addEventListener('click', () => {
      this.setInviteSearchMode('phone');
    });

    inviteModeTabs.appendChild(this.inviteModeUsernameBtnEl);
    inviteModeTabs.appendChild(this.inviteModePhoneBtnEl);

    const inviteForm = document.createElement('form');
    inviteForm.className = 'ttm-connect-form';

    this.connectUsernameWrapEl = document.createElement('div');
    this.connectUsernameWrapEl.className = 'ttm-connect-mode-wrap';

    this.connectUsernameInputEl = document.createElement('input');
    this.connectUsernameInputEl.type = 'text';
    this.connectUsernameInputEl.className = 'ttm-connect-input ttm-connect-input-username';
    this.connectUsernameInputEl.placeholder = t('connect.inviteUsernamePlaceholder');
    this.connectUsernameInputEl.maxLength = 26;
    this.connectUsernameInputEl.autocapitalize = 'none';
    this.connectUsernameInputEl.autocomplete = 'off';
    this.connectUsernameWrapEl.appendChild(this.connectUsernameInputEl);

    this.connectUsernameHintEl = document.createElement('div');
    this.connectUsernameHintEl.className = 'ttm-field-hint';
    this.connectUsernameHintEl.textContent = t('connect.inviteUsernameHint');

    this.connectPhoneWrapEl = document.createElement('div');
    this.connectPhoneWrapEl.className = 'ttm-connect-mode-wrap';
    this.connectPhoneWrapEl.style.display = 'none';

    this.connectTargetPreviewEl = document.createElement('div');
    this.connectTargetPreviewEl.className = 'ttm-field-hint';
    this.connectTargetPreviewEl.style.display = 'none';

    this.connectTargetField = createPhoneInputField({
      variant: 'compact',
      placeholder: t('connect.inviteTargetPlaceholder'),
      autocomplete: 'tel',
      onChange: (raw, res, country) => {
        this.updatePhonePreview(raw, res, country, this.connectTargetPreviewEl, 'connect');
      },
    });
    this.updatePhonePreview(
      '',
      { valid: false },
      this.connectTargetField.getCountry(),
      this.connectTargetPreviewEl,
      'connect'
    );
    this.connectPhoneWrapEl.appendChild(this.connectTargetField.wrapper);

    this.connectInviteBtn = document.createElement('button');
    this.connectInviteBtn.type = 'submit';
    this.connectInviteBtn.className = 'ttm-btn ttm-btn-primary';
    this.connectInviteBtn.textContent = t('connect.inviteBtn');

    this.connectFeedbackEl = document.createElement('div');
    this.connectFeedbackEl.className = 'ttm-connect-feedback';

    inviteForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!this.events.onSendInvite) return;
      if (this.inviteMode === 'username') {
        const rawUser = this.connectUsernameInputEl.value.trim();
        if (!rawUser || rawUser === '@') {
          this.showConnectFeedback(t('connect.inviteEnterUsername'), true);
          return;
        }
        this.connectInviteBtn.disabled = true;
        this.connectInviteBtn.textContent = t('connect.invitingBtn');
        this.showConnectFeedback('');
        try {
          await this.events.onSendInvite({ mode: 'username', value: rawUser });
          this.connectUsernameInputEl.value = '';
        } catch (err: any) {
          this.showConnectFeedback(this.extractReadableError(err), true);
        } finally {
          this.connectInviteBtn.disabled = false;
          this.connectInviteBtn.textContent = t('connect.inviteBtn');
        }
        return;
      }

      const rawPhone = this.connectTargetField.getValue();
      if (!rawPhone) {
        this.showConnectFeedback(t('connect.inviteEnterPhone'), true);
        return;
      }
      const phoneCheck = this.connectTargetField.validate();
      if (!phoneCheck.valid || !phoneCheck.e164) {
        this.showConnectFeedback(phoneCheck.error || t('onboarding.errPhoneInvalid'), true);
        return;
      }
      this.connectInviteBtn.disabled = true;
      this.connectInviteBtn.textContent = t('connect.invitingBtn');
      this.showConnectFeedback('');
      try {
        await this.events.onSendInvite({ mode: 'phone', value: phoneCheck.e164 });
        this.connectTargetField.reset();
      } catch (err: any) {
        this.showConnectFeedback(this.extractReadableError(err), true);
      } finally {
        this.connectInviteBtn.disabled = false;
        this.connectInviteBtn.textContent = t('connect.inviteBtn');
      }
    });

    inviteForm.appendChild(this.connectUsernameWrapEl);
    inviteForm.appendChild(this.connectPhoneWrapEl);
    inviteForm.appendChild(this.connectInviteBtn);
    inviteCard.appendChild(inviteTitle);
    inviteCard.appendChild(this.pendingDirectInviteBannerEl);
    inviteCard.appendChild(inviteModeTabs);
    inviteCard.appendChild(inviteForm);
    inviteCard.appendChild(this.connectUsernameHintEl);
    inviteCard.appendChild(this.connectTargetPreviewEl);
    inviteCard.appendChild(this.connectFeedbackEl);

    // Secção 3: Convites Recebidos
    const incomingCard = document.createElement('div');
    incomingCard.className = 'ttm-section ttm-requests-section';
    this.incomingSectionCardEl = incomingCard;
    const incomingTitle = document.createElement('div');
    incomingTitle.className = 'ttm-section-head';
    incomingTitle.textContent = t('connect.incomingTitle');
    this.connectIncomingTitleEl = incomingTitle;
    this.incomingInvitesListEl = document.createElement('div');
    this.incomingInvitesListEl.className = 'ttm-connect-list';
    incomingCard.appendChild(incomingTitle);
    incomingCard.appendChild(this.incomingInvitesListEl);

    // Secção 4: Convites Enviados
    const outgoingCard = document.createElement('div');
    outgoingCard.className = 'ttm-section ttm-requests-section';
    this.outgoingSectionCardEl = outgoingCard;
    const outgoingTitle = document.createElement('div');
    outgoingTitle.className = 'ttm-section-head';
    outgoingTitle.textContent = t('connect.outgoingTitle');
    this.connectOutgoingTitleEl = outgoingTitle;
    this.outgoingInvitesListEl = document.createElement('div');
    this.outgoingInvitesListEl.className = 'ttm-connect-list';
    outgoingCard.appendChild(outgoingTitle);
    outgoingCard.appendChild(this.outgoingInvitesListEl);

    // Secção 5: Conversas Bilaterais Ativas (lista limpa e pesquisável)
    const convCard = document.createElement('div');
    convCard.className = 'ttm-section ttm-chats-section';

    const convHeadRow = document.createElement('div');
    convHeadRow.className = 'ttm-chats-head-row';
    const convTitle = document.createElement('div');
    convTitle.className = 'ttm-section-head';
    convTitle.textContent = t('connect.conversationsTitle');
    this.connectConvTitleEl = convTitle;

    this.chatsInviteShortcutBtnEl = document.createElement('button');
    this.chatsInviteShortcutBtnEl.type = 'button';
    this.chatsInviteShortcutBtnEl.className = 'ttm-btn-mini ttm-chats-invite-shortcut';
    this.chatsInviteShortcutBtnEl.textContent = t('connect.newInviteBtn');
    this.chatsInviteShortcutBtnEl.addEventListener('click', () => {
      this.setConnectSubtab('invites');
      setTimeout(() => this.connectUsernameInputEl?.focus(), 60);
    });

    convHeadRow.appendChild(convTitle);
    convHeadRow.appendChild(this.chatsInviteShortcutBtnEl);

    const searchWrap = document.createElement('div');
    searchWrap.className = 'ttm-chats-search-wrap';
    this.chatSearchInputEl = document.createElement('input');
    this.chatSearchInputEl.type = 'search';
    this.chatSearchInputEl.className = 'ttm-connect-input ttm-chats-search-input';
    this.chatSearchInputEl.placeholder = t('connect.searchChatsPlaceholder');
    this.chatSearchInputEl.autocomplete = 'off';
    this.chatSearchInputEl.addEventListener('input', () => {
      this.chatSearchQuery = this.chatSearchInputEl.value;
      this.renderConversationsList();
    });
    searchWrap.appendChild(this.chatSearchInputEl);

    this.conversationsListEl = document.createElement('div');
    this.conversationsListEl.className = 'ttm-connect-list ttm-chats-list';
    convCard.appendChild(convHeadRow);
    convCard.appendChild(searchWrap);
    convCard.appendChild(this.conversationsListEl);

    // Secção 3 (Coluna Direita): Invite & Referrals (Personal Referral Link vs Direct @username Link)
    const refCard = document.createElement('div');
    refCard.className = 'ttm-section ttm-referral-card';

    this.connectRefTitleEl = document.createElement('div');
    this.connectRefTitleEl.className = 'ttm-section-head';
    this.connectRefTitleEl.textContent = t('account.sectionInviteReferrals');

    // Sub-bloco A: Personal Referral Link
    const personalSubblock = document.createElement('div');
    personalSubblock.className = 'ttm-invite-subblock';

    const personalHeadRow = document.createElement('div');
    personalHeadRow.className = 'ttm-invite-subhead';

    this.connectRefPersonalLabelEl = document.createElement('div');
    this.connectRefPersonalLabelEl.className = 'ttm-invite-sublabel';
    this.connectRefPersonalLabelEl.textContent = t('account.personalReferralLabel');

    this.connectRefStatsEl = document.createElement('div');
    this.connectRefStatsEl.className = 'ttm-referral-stats';
    this.connectRefStatsEl.textContent = t('referral.statsLine', {
      shared: 0,
      converted: 0,
      rate: 0,
    });

    personalHeadRow.appendChild(this.connectRefPersonalLabelEl);
    personalHeadRow.appendChild(this.connectRefStatsEl);

    this.connectRefDescEl = document.createElement('div');
    this.connectRefDescEl.className = 'ttm-field-hint';
    this.connectRefDescEl.textContent = t('referral.cardDesc');

    const personalCopyRow = document.createElement('div');
    personalCopyRow.className = 'ttm-link-copy-row';

    this.connectRefUrlEl = document.createElement('div');
    this.connectRefUrlEl.className = 'ttm-referral-url';
    this.connectRefUrlEl.textContent = '—';

    this.connectRefCopyBtnEl = document.createElement('button');
    this.connectRefCopyBtnEl.type = 'button';
    this.connectRefCopyBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-link-copy-btn';
    this.connectRefCopyBtnEl.textContent = t('referral.copyLinkBtn');
    this.connectRefCopyBtnEl.addEventListener('click', async () => {
      const url = this.lastReferralSummary?.inviteUrl;
      if (!url) return;
      await navigator.clipboard?.writeText(url).catch(() => {});
      this.showTemporaryNotice(t('referral.linkCopied'));
      this.showConnectFeedback(t('referral.linkCopied'));
      const code = this.lastReferralSummary?.referralCode;
      if (code && this.events.onTrackReferralShare) {
        void this.events.onTrackReferralShare(code).then((nextShared) => {
          if (this.lastReferralSummary) {
            this.updateReferralMetrics({
              ...this.lastReferralSummary,
              invitesSharedCount: nextShared,
            });
          }
        }).catch(() => {});
      }
    });

    personalCopyRow.appendChild(this.connectRefUrlEl);
    personalCopyRow.appendChild(this.connectRefCopyBtnEl);

    const refActionsRow = document.createElement('div');
    refActionsRow.className = 'ttm-referral-actions';

    this.connectRefWhatsappLinkEl = document.createElement('a');
    this.connectRefWhatsappLinkEl.className = 'ttm-btn ttm-btn-whatsapp';
    this.connectRefWhatsappLinkEl.target = '_blank';
    this.connectRefWhatsappLinkEl.rel = 'noopener noreferrer';
    this.connectRefWhatsappLinkEl.href = 'https://wa.me/';
    this.connectRefWhatsappLinkEl.textContent = t('referral.whatsappBtn');
    this.connectRefWhatsappLinkEl.addEventListener('click', () => {
      const code = this.lastReferralSummary?.referralCode;
      if (code && this.events.onTrackReferralShare) {
        void this.events.onTrackReferralShare(code).then((nextShared) => {
          if (this.lastReferralSummary) {
            this.updateReferralMetrics({
              ...this.lastReferralSummary,
              invitesSharedCount: nextShared,
            });
          }
        }).catch(() => {});
      }
    });

    refActionsRow.appendChild(this.connectRefWhatsappLinkEl);

    personalSubblock.appendChild(personalHeadRow);
    personalSubblock.appendChild(this.connectRefDescEl);
    personalSubblock.appendChild(personalCopyRow);
    personalSubblock.appendChild(refActionsRow);

    // Sub-bloco B: Direct @username Link
    this.directLinkBoxEl = document.createElement('div');
    this.directLinkBoxEl.className = 'ttm-invite-subblock ttm-direct-link-box';
    this.directLinkBoxEl.style.display = 'none';

    this.directLinkLabelEl = document.createElement('div');
    this.directLinkLabelEl.className = 'ttm-invite-sublabel';
    this.directLinkLabelEl.textContent = t('privacy.directLinkLabel');

    this.directLinkHintEl = document.createElement('div');
    this.directLinkHintEl.className = 'ttm-field-hint';
    this.directLinkHintEl.textContent = t('account.directLinkHint');

    const directCopyRow = document.createElement('div');
    directCopyRow.className = 'ttm-link-copy-row';

    this.directLinkUrlEl = document.createElement('div');
    this.directLinkUrlEl.className = 'ttm-referral-url';
    this.directLinkUrlEl.textContent = '—';

    this.directLinkCopyBtnEl = document.createElement('button');
    this.directLinkCopyBtnEl.type = 'button';
    this.directLinkCopyBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-link-copy-btn';
    this.directLinkCopyBtnEl.textContent = t('privacy.copyDirectLinkBtn');
    this.directLinkCopyBtnEl.addEventListener('click', async () => {
      if (!this.directProfileUrl) return;
      await navigator.clipboard?.writeText(this.directProfileUrl).catch(() => {});
      this.showTemporaryNotice(t('privacy.directLinkCopied'));
    });

    directCopyRow.appendChild(this.directLinkUrlEl);
    directCopyRow.appendChild(this.directLinkCopyBtnEl);

    this.directLinkBoxEl.appendChild(this.directLinkLabelEl);
    this.directLinkBoxEl.appendChild(this.directLinkHintEl);
    this.directLinkBoxEl.appendChild(directCopyRow);

    refCard.appendChild(this.connectRefTitleEl);
    refCard.appendChild(personalSubblock);
    refCard.appendChild(this.directLinkBoxEl);

    // Secção 2 (Coluna Esquerda): Privacy & Discovery (3 níveis + exposição subordinada)
    this.privacyCardEl = document.createElement('div');
    this.privacyCardEl.className = 'ttm-section ttm-privacy-card';

    this.privacyCardTitleEl = document.createElement('div');
    this.privacyCardTitleEl.className = 'ttm-section-head';
    this.privacyCardTitleEl.textContent = t('account.sectionPrivacy');

    this.privacyCardDescEl = document.createElement('div');
    this.privacyCardDescEl.className = 'ttm-field-hint';
    this.privacyCardDescEl.textContent = t('privacy.cardDesc');

    this.privacyLegacyHintEl = document.createElement('div');
    this.privacyLegacyHintEl.className = 'ttm-field-hint ttm-privacy-legacy-hint';
    this.privacyLegacyHintEl.textContent = t('privacy.legacyLockedHint');
    this.privacyLegacyHintEl.style.display = 'none';

    const privacyForm = document.createElement('form');
    privacyForm.className = 'ttm-privacy-form';

    const optionsWrap = document.createElement('div');
    optionsWrap.className = 'ttm-privacy-options';

    const levels = [
      { level: 'public' as AccountVisibilityLevel, titleKey: 'privacy.levelPublicTitle', descKey: 'privacy.levelPublicDesc' },
      {
        level: 'username' as AccountVisibilityLevel,
        titleKey: 'privacy.levelUsernameTitle',
        descKey: 'privacy.levelUsernameDesc',
      },
      {
        level: 'private' as AccountVisibilityLevel,
        titleKey: 'privacy.levelPrivateTitle',
        descKey: 'privacy.levelPrivateDesc',
      },
    ] as const;

    for (const item of levels) {
      const levelWrap = document.createElement('div');
      levelWrap.className = 'ttm-privacy-level-item';
      this.privacyLevelWrappers[item.level] = levelWrap;

      const optLabel = document.createElement('label');
      optLabel.className = 'ttm-privacy-option';

      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'ttm-account-visibility';
      radio.value = item.level;
      radio.checked = item.level === 'public';
      radio.addEventListener('change', () => {
        this.syncPrivacyDisclosurePlacement();
      });
      this.privacyVisibilityRadios[item.level] = radio;

      const body = document.createElement('div');
      body.className = 'ttm-privacy-option-body';

      const optTitle = document.createElement('div');
      optTitle.className = 'ttm-privacy-option-title';
      optTitle.textContent = t(item.titleKey);
      this.privacyOptionTitles[item.level] = optTitle;

      const optDesc = document.createElement('div');
      optDesc.className = 'ttm-privacy-option-desc';
      optDesc.textContent = t(item.descKey);
      this.privacyOptionDescs[item.level] = optDesc;

      body.appendChild(optTitle);
      body.appendChild(optDesc);
      optLabel.appendChild(radio);
      optLabel.appendChild(body);
      levelWrap.appendChild(optLabel);
      optionsWrap.appendChild(levelWrap);
    }

    // Subordinação visual das opções de exposição dentro do nível ativo
    this.privacyDisclosureSubEl = document.createElement('div');
    this.privacyDisclosureSubEl.className = 'ttm-privacy-disclosure-sub';

    this.privacyDisclosureTitleEl = document.createElement('div');
    this.privacyDisclosureTitleEl.className = 'ttm-privacy-subhead';
    this.privacyDisclosureTitleEl.textContent = t('privacy.disclosureTitle');

    this.privacyPrivateBlockedHintEl = document.createElement('div');
    this.privacyPrivateBlockedHintEl.className = 'ttm-field-hint ttm-privacy-blocked-hint';
    this.privacyPrivateBlockedHintEl.textContent = t('account.privateBlockedDisclosure');
    this.privacyPrivateBlockedHintEl.style.display = 'none';

    const disclosureChecks = document.createElement('div');
    disclosureChecks.className = 'ttm-privacy-checks';

    const showUserRow = document.createElement('label');
    showUserRow.className = 'ttm-privacy-check-row';
    this.privacyShowUsernameCheckEl = document.createElement('input');
    this.privacyShowUsernameCheckEl.type = 'checkbox';
    this.privacyShowUsernameCheckEl.checked = true;
    this.privacyShowUsernameTextEl = document.createElement('span');
    this.privacyShowUsernameTextEl.textContent = t('privacy.showUsernameLabel');
    showUserRow.appendChild(this.privacyShowUsernameCheckEl);
    showUserRow.appendChild(this.privacyShowUsernameTextEl);

    const showPhotoRow = document.createElement('label');
    showPhotoRow.className = 'ttm-privacy-check-row';
    this.privacyShowPhotoCheckEl = document.createElement('input');
    this.privacyShowPhotoCheckEl.type = 'checkbox';
    this.privacyShowPhotoCheckEl.checked = false;
    this.privacyShowPhotoTextEl = document.createElement('span');
    this.privacyShowPhotoTextEl.textContent = t('privacy.showPhotoLabel');
    showPhotoRow.appendChild(this.privacyShowPhotoCheckEl);
    showPhotoRow.appendChild(this.privacyShowPhotoTextEl);

    disclosureChecks.appendChild(showUserRow);
    disclosureChecks.appendChild(showPhotoRow);

    const noteGroup = document.createElement('div');
    noteGroup.className = 'ttm-dating-field';

    this.privacyNoteLabelEl = document.createElement('label');
    this.privacyNoteLabelEl.className = 'ttm-field-hint';
    this.privacyNoteLabelEl.textContent = t('privacy.publicNoteLabel');

    this.privacyNoteInputEl = document.createElement('input');
    this.privacyNoteInputEl.type = 'text';
    this.privacyNoteInputEl.className = 'ttm-connect-input ttm-privacy-note-input';
    this.privacyNoteInputEl.maxLength = PUBLIC_NOTE_MAX_LENGTH;
    this.privacyNoteInputEl.placeholder = t('privacy.publicNotePlaceholder');

    noteGroup.appendChild(this.privacyNoteLabelEl);
    noteGroup.appendChild(this.privacyNoteInputEl);

    this.privacyDisclosureSubEl.appendChild(this.privacyDisclosureTitleEl);
    this.privacyDisclosureSubEl.appendChild(this.privacyPrivateBlockedHintEl);
    this.privacyDisclosureSubEl.appendChild(disclosureChecks);
    this.privacyDisclosureSubEl.appendChild(noteGroup);

    this.syncPrivacyDisclosurePlacement();

    this.privacySaveBtnEl = document.createElement('button');
    this.privacySaveBtnEl.type = 'submit';
    this.privacySaveBtnEl.className = 'ttm-btn ttm-btn-primary';
    this.privacySaveBtnEl.textContent = t('privacy.saveBtn');

    this.privacyFeedbackEl = document.createElement('div');
    this.privacyFeedbackEl.className = 'ttm-connect-feedback';

    privacyForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!this.events.onSaveAccountPrivacy) return;
      const selectedVis: AccountVisibilityLevel = this.privacyVisibilityRadios.private.checked
        ? 'private'
        : this.privacyVisibilityRadios.username.checked
          ? 'username'
          : 'public';
      this.privacyFeedbackEl.textContent = '';
      this.privacyFeedbackEl.classList.remove('is-error');
      this.privacySaveBtnEl.disabled = true;
      this.privacySaveBtnEl.textContent = t('privacy.savingBtn');
      try {
        await this.events.onSaveAccountPrivacy({
          visibility: selectedVis,
          showUsername: this.privacyShowUsernameCheckEl.checked,
          showPhoto: this.privacyShowPhotoCheckEl.checked,
          publicNote: this.privacyNoteInputEl.value,
        });
        this.privacySaveBtnEl.classList.remove('is-dirty');
        this.privacyFeedbackEl.textContent = t('privacy.savedNotice');
        this.showTemporaryNotice(t('privacy.savedNotice'));
      } catch (err: any) {
        this.privacyFeedbackEl.textContent = this.extractReadableError(err);
        this.privacyFeedbackEl.classList.add('is-error');
      } finally {
        this.privacySaveBtnEl.disabled = false;
        this.privacySaveBtnEl.textContent = t('privacy.saveBtn');
      }
    });

    privacyForm.addEventListener('input', () => {
      this.privacySaveBtnEl.classList.add('is-dirty');
    });
    privacyForm.addEventListener('change', () => {
      this.privacySaveBtnEl.classList.add('is-dirty');
    });

    privacyForm.appendChild(optionsWrap);
    privacyForm.appendChild(this.privacySaveBtnEl);
    privacyForm.appendChild(this.privacyFeedbackEl);

    this.privacyCardEl.appendChild(this.privacyCardTitleEl);
    this.privacyCardEl.appendChild(this.privacyCardDescEl);
    this.privacyCardEl.appendChild(this.privacyLegacyHintEl);
    this.privacyCardEl.appendChild(privacyForm);

    // Secção 4 (Coluna Direita): My Devices (Accounts on this device)
    const devicesCard = document.createElement('div');
    devicesCard.className = 'ttm-section ttm-devices-card';

    this.accountDevicesSectionTitleEl = document.createElement('div');
    this.accountDevicesSectionTitleEl.className = 'ttm-section-head';
    this.accountDevicesSectionTitleEl.textContent = t('account.sectionDevices');

    this.devicesCardTitleEl = document.createElement('div');
    this.devicesCardTitleEl.className = 'ttm-devices-sublabel';
    this.devicesCardTitleEl.textContent = t('devices.title');

    this.devicesListEl = document.createElement('div');
    this.devicesListEl.className = 'ttm-devices-list';

    this.devicesAddBtnEl = document.createElement('button');
    this.devicesAddBtnEl.type = 'button';
    this.devicesAddBtnEl.className = 'ttm-devices-add-btn';
    const addIconSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    addIconSvg.setAttribute('viewBox', '0 0 24 24');
    addIconSvg.setAttribute('width', '16');
    addIconSvg.setAttribute('height', '16');
    addIconSvg.setAttribute('fill', 'none');
    addIconSvg.setAttribute('stroke', 'currentColor');
    addIconSvg.setAttribute('stroke-width', '2');
    addIconSvg.setAttribute('stroke-linecap', 'round');
    addIconSvg.setAttribute('stroke-linejoin', 'round');
    addIconSvg.setAttribute('aria-hidden', 'true');
    addIconSvg.innerHTML =
      '<circle cx="12" cy="12" r="9"></circle><path d="M12 8v8"></path><path d="M8 12h8"></path>';
    this.devicesAddLabelEl = document.createElement('span');
    this.devicesAddLabelEl.textContent = t('devices.addAccountBtn');
    this.devicesAddBtnEl.appendChild(addIconSvg);
    this.devicesAddBtnEl.appendChild(this.devicesAddLabelEl);
    this.devicesAddBtnEl.addEventListener('click', () => {
      this.events.onRequestAddAccount?.();
    });

    this.devicesHintEl = document.createElement('div');
    this.devicesHintEl.className = 'ttm-field-hint ttm-devices-hint';
    this.devicesHintEl.textContent = t('devices.cloudSafeHint');

    this.devicesFeedbackEl = document.createElement('div');
    this.devicesFeedbackEl.className = 'ttm-connect-feedback';

    devicesCard.appendChild(this.accountDevicesSectionTitleEl);
    devicesCard.appendChild(this.devicesCardTitleEl);
    devicesCard.appendChild(this.devicesListEl);
    devicesCard.appendChild(this.devicesAddBtnEl);
    devicesCard.appendChild(this.devicesHintEl);
    devicesCard.appendChild(this.devicesFeedbackEl);

    this.accountBuildVersionEl = document.createElement('div');
    this.accountBuildVersionEl.id = 'ttm-account-build-version';
    this.accountBuildVersionEl.className = 'ttm-build-version-footer';
    this.accountBuildVersionEl.textContent = this.formatBuildVersionText();

    // Desktop 2 colunas equilibradas:
    // Esquerda: My Identity + Privacy & Discovery
    // Direita: Invite & Referrals + My Devices + Account Management + Versão
    const accountColLeft = document.createElement('div');
    accountColLeft.className = 'ttm-account-col';
    accountColLeft.appendChild(selfCard);
    accountColLeft.appendChild(this.privacyCardEl);

    const accountColRight = document.createElement('div');
    accountColRight.className = 'ttm-account-col';
    accountColRight.appendChild(refCard);
    accountColRight.appendChild(devicesCard);
    accountColRight.appendChild(this.accountDeleteSectionEl);
    accountColRight.appendChild(this.accountBuildVersionEl);

    this.accountSectionEl.appendChild(accountColLeft);
    this.accountSectionEl.appendChild(accountColRight);

    // Separação explícita de UI: Conversas 1:1 (Chats) vs Pedidos (Recebidos / Enviados / Novo Convite)
    this.connectSubtabsEl = document.createElement('div');
    this.connectSubtabsEl.className = 'ttm-segmented-tabs ttm-connect-subtabs';

    this.subtabChatsBtnEl = document.createElement('button');
    this.subtabChatsBtnEl.type = 'button';
    this.subtabChatsBtnEl.id = 'ttm-subtab-chats';
    this.subtabChatsBtnEl.className = 'ttm-segmented-btn is-active';
    this.subtabChatsBtnEl.textContent = t('connect.subtabChats');
    this.subtabChatsBtnEl.addEventListener('click', () => {
      this.setConnectSubtab('chats');
    });

    this.subtabInvitesBtnEl = document.createElement('button');
    this.subtabInvitesBtnEl.type = 'button';
    this.subtabInvitesBtnEl.id = 'ttm-subtab-invites';
    this.subtabInvitesBtnEl.className = 'ttm-segmented-btn';
    this.subtabInvitesBtnEl.textContent = t('connect.subtabInvites');
    this.subtabInvitesBtnEl.addEventListener('click', () => {
      this.setConnectSubtab('invites');
    });

    this.connectSubtabsEl.appendChild(this.subtabChatsBtnEl);
    this.connectSubtabsEl.appendChild(this.subtabInvitesBtnEl);

    this.chatsIncomingSectionEl = document.createElement('div');
    this.chatsIncomingSectionEl.className = 'ttm-section ttm-chats-incoming-section';
    this.chatsIncomingSectionEl.style.display = 'none';
    this.chatsIncomingTitleEl = document.createElement('div');
    this.chatsIncomingTitleEl.className = 'ttm-section-head';
    this.chatsIncomingTitleEl.textContent = t('connect.incomingTitle');
    this.chatsIncomingListEl = document.createElement('div');
    this.chatsIncomingListEl.className = 'ttm-connect-list';
    this.chatsIncomingSectionEl.appendChild(this.chatsIncomingTitleEl);
    this.chatsIncomingSectionEl.appendChild(this.chatsIncomingListEl);

    this.chatsOnlyWrapEl = document.createElement('div');
    this.chatsOnlyWrapEl.className = 'ttm-connect-subpane';
    this.chatsOnlyWrapEl.style.display = 'flex';
    this.chatsOnlyWrapEl.appendChild(this.chatsIncomingSectionEl);
    this.chatsOnlyWrapEl.appendChild(convCard);

    this.incomingMediaRequestsSectionEl = document.createElement('div');
    this.incomingMediaRequestsSectionEl.className = 'ttm-section ttm-media-requests-section';
    this.incomingMediaRequestsSectionEl.style.display = 'none';
    this.incomingMediaRequestsTitleEl = document.createElement('div');
    this.incomingMediaRequestsTitleEl.className = 'ttm-section-head';
    this.incomingMediaRequestsTitleEl.textContent = t('media.incomingRequestsTitle');
    this.incomingMediaRequestsListEl = document.createElement('div');
    this.incomingMediaRequestsListEl.className = 'ttm-connect-list';
    this.incomingMediaRequestsSectionEl.appendChild(this.incomingMediaRequestsTitleEl);
    this.incomingMediaRequestsSectionEl.appendChild(this.incomingMediaRequestsListEl);

    this.requestsEmptyCardEl = document.createElement('div');
    this.requestsEmptyCardEl.className = 'ttm-connect-empty ttm-requests-empty';
    this.requestsEmptyCardEl.textContent = t('connect.requestsEmptyHint');

    this.invitesExploreWrapEl = document.createElement('div');
    this.invitesExploreWrapEl.className = 'ttm-connect-subpane';
    this.invitesExploreWrapEl.style.display = 'none';
    this.invitesExploreWrapEl.appendChild(this.incomingMediaRequestsSectionEl);
    this.invitesExploreWrapEl.appendChild(incomingCard);
    this.invitesExploreWrapEl.appendChild(inviteCard);
    this.invitesExploreWrapEl.appendChild(outgoingCard);
    this.invitesExploreWrapEl.appendChild(this.requestsEmptyCardEl);

    this.conversasSectionEl.appendChild(this.connectSubtabsEl);
    this.conversasSectionEl.appendChild(this.chatsOnlyWrapEl);
    this.conversasSectionEl.appendChild(this.invitesExploreWrapEl);

    this.datingPanel = new DatingPanel({
      onLoadWorkspace: this.events.onLoadDatingWorkspace,
      onSaveProfile: this.events.onSaveDatingProfile,
      onSetVisibility: this.events.onSetDatingVisibility,
      onDiscover: this.events.onDiscoverDating,
      onEvaluate: this.events.onEvaluateDatingProfile,
      onLike: this.events.onLikeDatingCandidate,
      onOpenMatchChat: this.events.onOpenDatingMatchChat,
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
      onOpenActivitiesHub: () => {
        this.setHubDestination('matches');
      },
      onLoadOwnProfileIntro: async () => {
        if (!this.events.onLoadOwnProfileIntro) return null;
        return await Promise.race<VaultManifestRecord | null>([
          this.events.onLoadOwnProfileIntro().catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
        ]);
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
      },
    });
    this.datingPanel.rootEl.style.display = 'flex';

    // Banner não-bloqueante para completar cadastro de contas migradas (Truman & Mãezinha)
    this.regBannerEl = document.createElement('div');
    this.regBannerEl.id = 'ttm-reg-banner';
    this.regBannerEl.className = 'ttm-reg-banner';
    this.regBannerEl.style.display = 'none';

    const regBannerBody = document.createElement('div');
    regBannerBody.className = 'ttm-reg-banner-body';

    this.regBannerTitleEl = document.createElement('div');
    this.regBannerTitleEl.className = 'ttm-reg-banner-title';
    this.regBannerDescEl = document.createElement('div');
    this.regBannerDescEl.className = 'ttm-reg-banner-desc';

    regBannerBody.appendChild(this.regBannerTitleEl);
    regBannerBody.appendChild(this.regBannerDescEl);

    const regBannerActions = document.createElement('div');
    regBannerActions.className = 'ttm-reg-banner-actions';

    this.regBannerActionBtnEl = document.createElement('button');
    this.regBannerActionBtnEl.type = 'button';
    this.regBannerActionBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.regBannerActionBtnEl.textContent = t('reg.bannerActionBtn');
    this.regBannerActionBtnEl.addEventListener('click', () => {
      if (this.currentSession) {
        this.showCompleteRegistrationModal(this.currentSession);
      }
    });

    this.regBannerDismissBtnEl = document.createElement('button');
    this.regBannerDismissBtnEl.type = 'button';
    this.regBannerDismissBtnEl.className = 'ttm-btn-mini';
    this.regBannerDismissBtnEl.textContent = t('reg.bannerLaterBtn');
    this.regBannerDismissBtnEl.addEventListener('click', () => {
      this.regBannerDismissed = true;
      this.regBannerEl.style.display = 'none';
    });

    regBannerActions.appendChild(this.regBannerActionBtnEl);
    regBannerActions.appendChild(this.regBannerDismissBtnEl);

    this.regBannerEl.appendChild(regBannerBody);
    this.regBannerEl.appendChild(regBannerActions);

    this.hubContentEl.appendChild(this.regBannerEl);
    this.hubContentEl.appendChild(this.datingPanel.rootEl);
    this.hubContentEl.appendChild(this.conversasSectionEl);
    this.hubContentEl.appendChild(this.accountSectionEl);

    this.connectViewEl.appendChild(this.hubNavEl);
    this.connectViewEl.appendChild(this.hubContentEl);
  }

  private trackShareAction(): void {
    const code = this.lastReferralSummary?.referralCode;
    if (code && this.events.onTrackReferralShare) {
      void this.events.onTrackReferralShare(code).then((nextShared) => {
        if (this.lastReferralSummary) {
          this.updateReferralMetrics({
            ...this.lastReferralSummary,
            invitesSharedCount: nextShared,
          });
        }
      }).catch(() => {});
    }
  }

  private async handleDatingShareInvite(): Promise<void> {
    const url = this.lastReferralSummary?.inviteUrl;
    if (!url) {
      this.setHubDestination('account');
      return;
    }
    this.shareSheetWhatsappEl.href = buildWhatsAppReferralShareUrl(
      t('referral.whatsappShareText', { url })
    );
    this.shareSheetModalEl.style.display = 'flex';
  }

  private syncDatingTabLabel(): void {
    if (!this.navMatchesBadgeEl || !this.navMatchesBtnEl) return;
    if (this.unseenDatingMatchCount > 0) {
      this.navMatchesBadgeEl.textContent = String(this.unseenDatingMatchCount);
      this.navMatchesBadgeEl.style.display = 'inline-flex';
    } else {
      this.navMatchesBadgeEl.textContent = '';
      this.navMatchesBadgeEl.style.display = 'none';
    }
    this.navMatchesBtnEl.classList.toggle('has-badge', this.unseenDatingMatchCount > 0);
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
    this.subtabChatsBtnEl?.classList.toggle('is-active', isChats);
    this.subtabInvitesBtnEl?.classList.toggle('is-active', !isChats);
    if (this.chatsOnlyWrapEl) {
      this.chatsOnlyWrapEl.style.display = isChats ? 'flex' : 'none';
    }
    if (this.invitesExploreWrapEl) {
      this.invitesExploreWrapEl.style.display = isChats ? 'none' : 'flex';
    }
    if (this.hubContentEl) {
      this.hubContentEl.scrollTop = 0;
    }
  }

  public getActiveConnectSubtab(): 'chats' | 'invites' {
    return this.activeConnectSubtab;
  }

  private syncConnectSubtabLabels(): void {
    const incomingCount =
      (this.lastHubData?.incoming?.length || 0) + this.incomingMediaRequests.length;
    if (this.subtabChatsBtnEl) {
      this.subtabChatsBtnEl.textContent = t('connect.subtabChats');
    }
    if (this.subtabInvitesBtnEl) {
      this.subtabInvitesBtnEl.textContent =
        incomingCount > 0
          ? t('connect.subtabInvitesCount', { count: incomingCount })
          : t('connect.subtabInvites');
    }
    if (this.navChatsBadgeEl && this.navChatsBtnEl) {
      if (incomingCount > 0) {
        this.navChatsBadgeEl.textContent = String(incomingCount);
        this.navChatsBadgeEl.style.display = 'inline-flex';
      } else {
        this.navChatsBadgeEl.textContent = '';
        this.navChatsBadgeEl.style.display = 'none';
      }
      this.navChatsBtnEl.classList.toggle('has-badge', incomingCount > 0);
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

    this.navDiscoverBtnEl.classList.toggle('is-active', dest === 'discover');
    this.navMatchesBtnEl.classList.toggle('is-active', dest === 'matches');
    this.navChatsBtnEl.classList.toggle('is-active', dest === 'connections');
    this.navAccountBtnEl.classList.toggle('is-active', dest === 'account');

    this.datingPanel.rootEl.style.display = isDatingDest ? 'flex' : 'none';
    this.conversasSectionEl.style.display = dest === 'connections' ? 'flex' : 'none';
    this.accountSectionEl.style.display = dest === 'account' ? 'flex' : 'none';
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

    if (this.hubContentEl) {
      this.hubContentEl.scrollTop = 0;
    }

    if (isDatingDest) {
      if (dest === 'discover') {
        this.datingPanel.ensureDiscoverImmediateDefaults(this.currentSession?.userId);
      }
      this.datingPanel.setSubView(dest === 'matches' ? 'matches' : 'discover');
      if (this.currentSession?.talk2tmId) {
        void this.datingPanel.loadForSession(this.currentSession);
      }
      if (dest === 'discover' && !this.publicDirLoading && (this.datingPanel?.getDirectoryEntries().length ?? 0) === 0) {
        void this.refreshPublicDirectory();
      }
    } else if (dest === 'account') {
      const uid = this.currentSession?.userId || '';
      if (uid && !isProtectedLegacyUid(uid) && this.events.onLoadAccountPrivacy) {
        void this.events.onLoadAccountPrivacy().then((loaded) => {
          if (this.currentSession?.userId === uid) {
            this.updateAccountPrivacyState(loaded);
          }
        }).catch(() => {});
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
    if (msg.includes('Missing or insufficient permissions')) {
      return t('app.permissionDenied');
    }
    return msg;
  }

  /**
   * Tela de Chat Linear Móvel
   */
  private buildChatView(): void {
    this.chatViewEl = document.createElement('div');
    this.chatViewEl.id = 'ttm-chat';
    this.chatViewEl.className = 'ttm-chat-box';
    this.chatViewEl.style.display = 'none';

    // Faixa utilitária compacta do chat
    const topBar = document.createElement('div');
    topBar.className = 'ttm-topbar';

    const topBarActions = document.createElement('div');
    topBarActions.className = 'ttm-topbar-actions';

    this.loadOlderBtn = document.createElement('button');
    this.loadOlderBtn.type = 'button';
    this.loadOlderBtn.className = 'ttm-topbar-link';
    this.loadOlderBtn.textContent = t('chat.loadOlder');
    this.loadOlderBtn.style.display = 'none';
    this.loadOlderBtn.addEventListener('click', () => {
      this.events.onLoadOlder();
    });

    this.selectModeBtn = document.createElement('button');
    this.selectModeBtn.type = 'button';
    this.selectModeBtn.className = 'ttm-topbar-link ttm-btn-sel-top';
    this.selectModeBtn.textContent = t('chat.selectAll');
    this.selectModeBtn.title = t('chat.selectAllTitle');
    this.selectModeBtn.addEventListener('click', () => {
      if (this.renderedMessageIds.size === 0) {
        this.showTemporaryNotice(t('chat.noMessages'));
        return;
      }
      if (this.isSelectionMode) {
        this.exitSelectionMode();
      } else {
        this.selectAllMessages();
      }
    });

    this.chatProposeActivityBtnEl = document.createElement('button');
    this.chatProposeActivityBtnEl.type = 'button';
    this.chatProposeActivityBtnEl.className = 'ttm-topbar-link ttm-topbar-activity-btn';
    this.chatProposeActivityBtnEl.textContent = t('activities.proposeShortBtn');
    this.chatProposeActivityBtnEl.title = t('activities.proposeTitle');
    this.chatProposeActivityBtnEl.style.display = 'none';
    this.chatProposeActivityBtnEl.addEventListener('click', () => {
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
    });

    topBarActions.appendChild(this.loadOlderBtn);
    topBarActions.appendChild(this.selectModeBtn);
    topBarActions.appendChild(this.chatProposeActivityBtnEl);

    this.inactivityNoticeEl = document.createElement('span');
    this.inactivityNoticeEl.className = 'ttm-lock-badge';
    this.updateInactivityBadge();

    topBar.appendChild(topBarActions);
    topBar.appendChild(this.inactivityNoticeEl);
    this.chatViewEl.appendChild(topBar);

    // Cartão de Missão inline (Camada 1 — Encontros & Prática)
    this.chatMissionCardEl = document.createElement('div');
    this.chatMissionCardEl.className = 'ttm-mission-card';
    this.chatMissionCardEl.style.display = 'none';
    this.chatViewEl.appendChild(this.chatMissionCardEl);

    // Mensagens
    this.msgListEl = document.createElement('div');
    this.msgListEl.id = 'ttm-msg-list';
    this.msgListEl.className = 'ttm-msg-list';
    this.chatViewEl.appendChild(this.msgListEl);

    // Cancelamento ultra-minimalista: clicar fora das mensagens encerra o modo de seleção
    this.msgListEl.addEventListener('click', (e) => {
      if (!this.isSelectionMode) return;
      // Se clicou na área vazia da lista (não numa linha de mensagem)
      const target = e.target as HTMLElement | null;
      if (target && !target.closest('.ttm-msg-row')) {
        this.exitSelectionMode();
      }
    });

    // Tecla ESC para cancelar seleção
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isSelectionMode) {
        this.exitSelectionMode();
      }
    });

    // Formulário de envio
    this.sendFormEl = document.createElement('form');
    this.sendFormEl.className = 'ttm-send-form';

    this.msgInputEl = document.createElement('input');
    this.msgInputEl.type = 'text';
    this.msgInputEl.id = 'ttm-input-msg';
    this.msgInputEl.className = 'ttm-input ttm-input-msg';
    this.msgInputEl.maxLength = 2000;
    this.msgInputEl.placeholder = t('chat.msgPlaceholder');
    this.msgInputEl.autocomplete = 'off';
    this.msgInputEl.autocapitalize = 'sentences';

    this.charCountEl = document.createElement('span');
    this.charCountEl.className = 'ttm-char-count';
    this.charCountEl.textContent = '0/2000';

    this.msgInputEl.addEventListener('input', () => {
      this.charCountEl.textContent = `${this.msgInputEl.value.length}/2000`;
      this.persistUnsentDraftBeforeReload();
    });

    const sendBtn = document.createElement('button');
    sendBtn.type = 'submit';
    sendBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-send';
    sendBtn.textContent = t('chat.sendBtn');
    this.sendBtnEl = sendBtn;

    this.mediaAttachBtnEl = document.createElement('button');
    this.mediaAttachBtnEl.id = 'ttm-btn-attach-media';
    this.mediaAttachBtnEl.type = 'button';
    this.mediaAttachBtnEl.className = 'ttm-btn-attach-media';
    this.mediaAttachBtnEl.title = t('media.attachBtnTitle');
    this.mediaAttachBtnEl.setAttribute('aria-label', t('media.attachBtnTitle'));
    this.mediaAttachBtnEl.style.display = 'none';
    this.mediaAttachBtnEl.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';
    this.mediaAttachBtnEl.addEventListener('click', () => {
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
    });

    const inputShell = document.createElement('div');
    inputShell.className = 'ttm-input-shell';
    inputShell.appendChild(this.msgInputEl);
    inputShell.appendChild(this.charCountEl);

    const inputRow = document.createElement('div');
    inputRow.className = 'ttm-input-row';
    inputRow.appendChild(this.mediaAttachBtnEl);
    inputRow.appendChild(inputShell);
    inputRow.appendChild(sendBtn);

    this.sendFormEl.appendChild(inputRow);

    this.sendFormEl.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.msgInputEl.value;
      if (!text.trim()) return;
      this.events.onSendMessage(text);
      this.msgInputEl.value = '';
      this.charCountEl.textContent = '0/2000';
      clearReloadDraft();
      this.msgInputEl.focus();
    });

    // Barra de Seleção e Exclusão (Selecionar Tudo + Cancelar + Apagar)
    this.selectionBarEl = document.createElement('div');
    this.selectionBarEl.className = 'ttm-selection-bar';
    this.selectionBarEl.style.display = 'none';

    const selectionLeft = document.createElement('div');
    selectionLeft.className = 'ttm-selection-left';

    this.selectAllBtnEl = document.createElement('button');
    this.selectAllBtnEl.type = 'button';
    this.selectAllBtnEl.className = 'ttm-btn ttm-btn-sel-all';
    this.selectAllBtnEl.textContent = t('chat.selectAll');
    this.selectAllBtnEl.title = t('chat.toggleSelectAllTitle');
    this.selectAllBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSelectAll();
    });

    this.cancelSelectionBtnEl = document.createElement('button');
    this.cancelSelectionBtnEl.type = 'button';
    this.cancelSelectionBtnEl.className = 'ttm-btn ttm-btn-sel-cancel';
    this.cancelSelectionBtnEl.textContent = t('common.cancel');
    this.cancelSelectionBtnEl.title = t('chat.cancelSelectionTitle');
    this.cancelSelectionBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.exitSelectionMode();
    });

    selectionLeft.appendChild(this.selectAllBtnEl);
    selectionLeft.appendChild(this.cancelSelectionBtnEl);

    this.deleteBtnEl = document.createElement('button');
    this.deleteBtnEl.type = 'button';
    this.deleteBtnEl.className = 'ttm-btn ttm-btn-compact-del';
    this.deleteBtnEl.textContent = t('chat.delete');
    this.deleteBtnEl.title = t('chat.deleteTitle');
    this.deleteBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handleDeleteBtnClick();
    });

    this.selectionBarEl.appendChild(selectionLeft);
    this.selectionBarEl.appendChild(this.deleteBtnEl);

    this.chatViewEl.appendChild(this.sendFormEl);
    this.chatViewEl.appendChild(this.selectionBarEl);
  }

  /**
   * Modal de Definições Mínimas
   * Permite configurar:
   * 1. Tempo de sessão (após o qual desconecta automaticamente)
   * 2. Bloqueio se ficar 5 segundos sem teclar (ou outro intervalo)
   */
  private buildSettingsModal(): void {
    this.settingsModalEl = document.createElement('div');
    this.settingsModalEl.id = 'ttm-settings-modal';
    this.settingsModalEl.className = 'ttm-modal-backdrop';
    this.settingsModalEl.style.display = 'none';

    const modalBox = document.createElement('div');
    modalBox.className = 'ttm-modal-box';

    const modalTitle = document.createElement('h2');
    modalTitle.className = 'ttm-modal-title';
    modalTitle.textContent = t('settings.title');
    this.settingsModalTitleEl = modalTitle;

    // Configuração 1: Tempo de Sessão
    const sessionGroup = document.createElement('div');
    sessionGroup.className = 'ttm-setting-group';

    const sessionLabel = document.createElement('label');
    sessionLabel.className = 'ttm-setting-label';
    sessionLabel.textContent = t('settings.sessionLabel');
    this.settingsSessionLabelEl = sessionLabel;

    this.sessionSelectEl = document.createElement('select');
    this.sessionSelectEl.className = 'ttm-select';

    sessionGroup.appendChild(sessionLabel);
    sessionGroup.appendChild(this.sessionSelectEl);

    // Configuração 2: Bloqueio por Inatividade (5 minutos sem teclar padrão)
    const inactivityGroup = document.createElement('div');
    inactivityGroup.className = 'ttm-setting-group';

    const inactivityLabel = document.createElement('label');
    inactivityLabel.className = 'ttm-setting-label';
    inactivityLabel.textContent = t('settings.inactivityLabel');
    this.settingsInactivityLabelEl = inactivityLabel;

    this.inactivitySelectEl = document.createElement('select');
    this.inactivitySelectEl.className = 'ttm-select';

    inactivityGroup.appendChild(inactivityLabel);
    inactivityGroup.appendChild(this.inactivitySelectEl);

    // Configuração 3: Tema visual (Obsidian Escuro vs Alabaster Claro)
    const themeGroup = document.createElement('div');
    themeGroup.className = 'ttm-setting-group';

    const themeLabel = document.createElement('label');
    themeLabel.className = 'ttm-setting-label';
    themeLabel.textContent = t('settings.themeLabel');
    this.settingsThemeLabelEl = themeLabel;

    this.themeSelectEl = document.createElement('select');
    this.themeSelectEl.className = 'ttm-select';

    themeGroup.appendChild(themeLabel);
    themeGroup.appendChild(this.themeSelectEl);

    // Configuração 4: Idioma local neste dispositivo (Automático / pt / en / fr / es)
    const languageGroup = document.createElement('div');
    languageGroup.className = 'ttm-setting-group';

    const languageLabel = document.createElement('label');
    languageLabel.className = 'ttm-setting-label';
    languageLabel.textContent = t('settings.languageLabel');
    this.settingsLanguageLabelEl = languageLabel;

    this.languageSelectEl = document.createElement('select');
    this.languageSelectEl.className = 'ttm-select';

    languageGroup.appendChild(languageLabel);
    languageGroup.appendChild(this.languageSelectEl);

    // Configuração 5: Notificações Web Push Discretas (sem dados sensíveis no ecrã bloqueado)
    const pushGroup = document.createElement('div');
    pushGroup.className = 'ttm-setting-group';

    const pushLabel = document.createElement('label');
    pushLabel.className = 'ttm-setting-label';
    pushLabel.textContent = t('settings.pushLabel');
    this.settingsPushLabelEl = pushLabel;

    const pushMasterRow = document.createElement('label');
    pushMasterRow.className = 'ttm-setting-check-row';
    this.pushEnabledCheckboxEl = document.createElement('input');
    this.pushEnabledCheckboxEl.type = 'checkbox';
    this.settingsPushEnableTextEl = document.createElement('span');
    this.settingsPushEnableTextEl.textContent = t('settings.pushMasterToggle');
    pushMasterRow.appendChild(this.pushEnabledCheckboxEl);
    pushMasterRow.appendChild(this.settingsPushEnableTextEl);

    const pushSubRow = document.createElement('div');
    pushSubRow.className = 'ttm-setting-subchecks';

    const pushMatchLabel = document.createElement('label');
    pushMatchLabel.className = 'ttm-setting-check-row';
    this.pushMatchCheckboxEl = document.createElement('input');
    this.pushMatchCheckboxEl.type = 'checkbox';
    this.settingsPushMatchTextEl = document.createElement('span');
    this.settingsPushMatchTextEl.textContent = t('settings.pushMatchToggle');
    pushMatchLabel.appendChild(this.pushMatchCheckboxEl);
    pushMatchLabel.appendChild(this.settingsPushMatchTextEl);

    const pushMsgLabel = document.createElement('label');
    pushMsgLabel.className = 'ttm-setting-check-row';
    this.pushMessageCheckboxEl = document.createElement('input');
    this.pushMessageCheckboxEl.type = 'checkbox';
    this.settingsPushMessageTextEl = document.createElement('span');
    this.settingsPushMessageTextEl.textContent = t('settings.pushMessageToggle');
    pushMsgLabel.appendChild(this.pushMessageCheckboxEl);
    pushMsgLabel.appendChild(this.settingsPushMessageTextEl);

    pushSubRow.appendChild(pushMatchLabel);
    pushSubRow.appendChild(pushMsgLabel);

    const permRow = document.createElement('div');
    permRow.className = 'ttm-notif-permission-row';

    this.settingsPushStatusEl = document.createElement('span');
    this.settingsPushStatusEl.className = 'ttm-field-hint';

    this.settingsPushPermissionBtnEl = document.createElement('button');
    this.settingsPushPermissionBtnEl.type = 'button';
    this.settingsPushPermissionBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.settingsPushPermissionBtnEl.textContent = t('settings.pushAllowBtn');
    this.settingsPushPermissionBtnEl.addEventListener('click', () => {
      void this.handleRequestPushPermissionClick();
    });

    permRow.appendChild(this.settingsPushStatusEl);
    permRow.appendChild(this.settingsPushPermissionBtnEl);

    this.settingsPushHintEl = document.createElement('div');
    this.settingsPushHintEl.className = 'ttm-field-hint';
    this.settingsPushHintEl.textContent = t('settings.pushHint');

    this.pushEnabledCheckboxEl.addEventListener('change', () => {
      if (this.pushEnabledCheckboxEl.checked && getWebNotificationPermission() === 'default') {
        void this.handleRequestPushPermissionClick();
      } else {
        this.syncNotificationControlsUI();
      }
    });

    pushGroup.appendChild(pushLabel);
    pushGroup.appendChild(pushMasterRow);
    pushGroup.appendChild(pushSubRow);
    pushGroup.appendChild(permRow);
    pushGroup.appendChild(this.settingsPushHintEl);

    this.populateSettingsSelects();

    // Botões de Ação do Modal
    const modalActions = document.createElement('div');
    modalActions.className = 'ttm-modal-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ttm-btn ttm-btn-primary';
    saveBtn.textContent = t('settings.saveBtn');
    saveBtn.addEventListener('click', () => {
      this.settings = {
        sessionTimeoutMinutes: Number(this.sessionSelectEl.value),
        inactivityLockSeconds: Number(this.inactivitySelectEl.value),
        appearance: 'talk2tm',
        theme: normalizeThemeMode(this.themeSelectEl.value),
        language: normalizeSettingsLanguage(this.languageSelectEl.value),
        pushEnabled: this.pushEnabledCheckboxEl.checked,
        pushMatchEnabled: this.pushMatchCheckboxEl.checked,
        pushMessageEnabled: this.pushMessageCheckboxEl.checked,
        version: 2,
      };
      this.events.onUpdateSettings(this.settings);
      this.updateInactivityBadge();
      this.closeSettingsModal();
    });
    this.settingsSaveBtnEl = saveBtn;

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ttm-btn ttm-btn-secondary';
    cancelBtn.textContent = t('common.close');
    cancelBtn.addEventListener('click', () => {
      this.closeSettingsModal();
    });
    this.settingsCancelBtnEl = cancelBtn;

    modalActions.appendChild(saveBtn);
    modalActions.appendChild(cancelBtn);

    this.settingsBuildVersionEl = document.createElement('div');
    this.settingsBuildVersionEl.id = 'ttm-settings-build-version';
    this.settingsBuildVersionEl.className = 'ttm-build-version-footer';
    this.settingsBuildVersionEl.textContent = this.formatBuildVersionText();

    modalBox.appendChild(modalTitle);
    modalBox.appendChild(sessionGroup);
    modalBox.appendChild(inactivityGroup);
    modalBox.appendChild(themeGroup);
    modalBox.appendChild(languageGroup);
    modalBox.appendChild(pushGroup);
    modalBox.appendChild(modalActions);
    modalBox.appendChild(this.settingsBuildVersionEl);
    this.settingsModalEl.appendChild(modalBox);
  }

  private async handleRequestPushPermissionClick(): Promise<void> {
    this.settingsPushPermissionBtnEl.disabled = true;
    const perm = await requestWebNotificationPermission();
    if (perm === 'granted') {
      this.pushEnabledCheckboxEl.checked = true;
      this.showTemporaryNotice(t('settings.pushPermissionGrantedNotice'));
    } else if (perm === 'denied') {
      this.pushEnabledCheckboxEl.checked = false;
      this.showTemporaryNotice(t('settings.pushPermissionDeniedNotice'));
    }
    this.syncNotificationControlsUI();
  }

  private syncNotificationControlsUI(): void {
    const perm = getWebNotificationPermission();
    const masterOn = this.pushEnabledCheckboxEl.checked;
    this.pushMatchCheckboxEl.disabled = !masterOn;
    this.pushMessageCheckboxEl.disabled = !masterOn;

    if (perm === 'unsupported') {
      this.settingsPushStatusEl.textContent = t('settings.pushStatusUnsupported');
      this.settingsPushPermissionBtnEl.style.display = 'none';
      this.pushEnabledCheckboxEl.disabled = true;
      return;
    }

    this.pushEnabledCheckboxEl.disabled = false;
    if (perm === 'granted') {
      this.settingsPushStatusEl.textContent = t('settings.pushStatusGranted');
      this.settingsPushPermissionBtnEl.style.display = 'none';
    } else if (perm === 'denied') {
      this.settingsPushStatusEl.textContent = t('settings.pushStatusDenied');
      this.settingsPushPermissionBtnEl.style.display = 'none';
    } else {
      this.settingsPushStatusEl.textContent = t('settings.pushStatusDefault');
      this.settingsPushPermissionBtnEl.style.display = 'inline-flex';
      this.settingsPushPermissionBtnEl.disabled = false;
      this.settingsPushPermissionBtnEl.textContent = t('settings.pushAllowBtn');
    }
  }

  private populateSettingsSelects(): void {
    const sessionOptions = [
      { val: 1, label: t('settings.opt.min1') },
      { val: 5, label: t('settings.opt.min5Default') },
      { val: 15, label: t('settings.opt.min15') },
      { val: 30, label: t('settings.opt.min30') },
      { val: 60, label: t('settings.opt.min60') },
      { val: 0, label: t('settings.opt.disabled') },
    ];
    this.sessionSelectEl.innerHTML = '';
    sessionOptions.forEach((opt) => {
      const option = document.createElement('option');
      option.value = String(opt.val);
      option.textContent = opt.label;
      if (opt.val === this.settings.sessionTimeoutMinutes) {
        option.selected = true;
      }
      this.sessionSelectEl.appendChild(option);
    });

    const inactivityOptions = [
      { val: 5, label: t('settings.opt.sec5') },
      { val: 10, label: t('settings.opt.sec10') },
      { val: 15, label: t('settings.opt.sec15') },
      { val: 30, label: t('settings.opt.sec30') },
      { val: 60, label: t('settings.opt.min1') },
      { val: 120, label: t('settings.opt.min2') },
      { val: 300, label: t('settings.opt.min5Default') },
      { val: 600, label: t('settings.opt.min10') },
      { val: 900, label: t('settings.opt.min15') },
      { val: 0, label: t('settings.opt.disabled') },
    ];
    this.inactivitySelectEl.innerHTML = '';
    inactivityOptions.forEach((opt) => {
      const option = document.createElement('option');
      option.value = String(opt.val);
      option.textContent = opt.label;
      if (opt.val === this.settings.inactivityLockSeconds) {
        option.selected = true;
      }
      this.inactivitySelectEl.appendChild(option);
    });

    const themeOptions: Array<{ val: AppThemeMode; label: string }> = [
      { val: 'obsidian', label: t('settings.themeObsidian') },
      { val: 'alabaster', label: t('settings.themeAlabaster') },
    ];
    const currentTheme = normalizeThemeMode(this.settings.theme);
    this.themeSelectEl.innerHTML = '';
    themeOptions.forEach((opt) => {
      const option = document.createElement('option');
      option.value = opt.val;
      option.textContent = opt.label;
      if (opt.val === currentTheme) {
        option.selected = true;
      }
      this.themeSelectEl.appendChild(option);
    });

    const currentLang = normalizeSettingsLanguage(this.settings.language);
    const languageOptions: Array<{ val: string; label: string }> = [
      { val: 'auto', label: t('settings.languageAuto') },
      ...SUPPORTED_LOCALES.map((code) => ({
        val: code,
        label: LOCALE_REGISTRY[code].nativeLabel,
      })),
    ];
    this.languageSelectEl.innerHTML = '';
    languageOptions.forEach((opt) => {
      const option = document.createElement('option');
      option.value = opt.val;
      option.textContent = opt.label;
      if (opt.val === currentLang) {
        option.selected = true;
      }
      this.languageSelectEl.appendChild(option);
    });
  }

  public syncSettingsValue(settings: AppSettings): void {
    this.settings = settings;
    if (this.settingsModalEl && this.settingsModalEl.style.display === 'flex') {
      const notif = normalizeNotificationSettings(this.settings);
      this.pushEnabledCheckboxEl.checked = notif.pushEnabled;
      this.pushMatchCheckboxEl.checked = notif.pushMatchEnabled;
      this.pushMessageCheckboxEl.checked = notif.pushMessageEnabled;
      this.syncNotificationControlsUI();
    }
  }

  public openSettingsModal(): void {
    this.sessionSelectEl.value = String(this.settings.sessionTimeoutMinutes);
    this.inactivitySelectEl.value = String(this.settings.inactivityLockSeconds);
    this.themeSelectEl.value = normalizeThemeMode(this.settings.theme);
    this.languageSelectEl.value = normalizeSettingsLanguage(this.settings.language);
    const notif = normalizeNotificationSettings(this.settings);
    this.pushEnabledCheckboxEl.checked = notif.pushEnabled;
    this.pushMatchCheckboxEl.checked = notif.pushMatchEnabled;
    this.pushMessageCheckboxEl.checked = notif.pushMessageEnabled;
    this.syncNotificationControlsUI();
    this.settingsModalEl.style.display = 'flex';
  }

  public closeSettingsModal(): void {
    this.settingsModalEl.style.display = 'none';
  }

  private buildReportModal(): void {
    this.reportModalEl = document.createElement('div');
    this.reportModalEl.id = 'ttm-report-modal';
    this.reportModalEl.className = 'ttm-modal-backdrop';
    this.reportModalEl.style.display = 'none';

    const box = document.createElement('form');
    box.className = 'ttm-modal-box';

    this.reportModalTitleEl = document.createElement('h2');
    this.reportModalTitleEl.className = 'ttm-modal-title';
    this.reportModalTitleEl.textContent = t('safety.reportModalTitle');

    this.reportTargetLabelEl = document.createElement('div');
    this.reportTargetLabelEl.className = 'ttm-field-hint';

    const reasonGroup = document.createElement('div');
    reasonGroup.className = 'ttm-setting-group';
    this.reportReasonLabelEl = document.createElement('label');
    this.reportReasonLabelEl.className = 'ttm-setting-label';
    this.reportReasonLabelEl.textContent = t('safety.reportReasonLabel');
    this.reportReasonSelectEl = document.createElement('select');
    this.reportReasonSelectEl.className = 'ttm-select';
    this.populateReportReasonSelect();
    reasonGroup.appendChild(this.reportReasonLabelEl);
    reasonGroup.appendChild(this.reportReasonSelectEl);

    this.reportDetailsInputEl = document.createElement('textarea');
    this.reportDetailsInputEl.rows = 3;
    this.reportDetailsInputEl.maxLength = 300;
    this.reportDetailsInputEl.className = 'ttm-dating-textarea';
    this.reportDetailsInputEl.placeholder = t('safety.reportDetailsPlaceholder');

    this.reportErrorEl = document.createElement('div');
    this.reportErrorEl.className = 'ttm-connect-feedback is-error';

    const actions = document.createElement('div');
    actions.className = 'ttm-modal-actions';

    this.reportSubmitBtnEl = document.createElement('button');
    this.reportSubmitBtnEl.type = 'submit';
    this.reportSubmitBtnEl.className = 'ttm-btn ttm-btn-primary';
    this.reportSubmitBtnEl.textContent = t('safety.reportSubmitBtn');

    this.reportCancelBtnEl = document.createElement('button');
    this.reportCancelBtnEl.type = 'button';
    this.reportCancelBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.reportCancelBtnEl.textContent = t('common.cancel');
    this.reportCancelBtnEl.addEventListener('click', () => {
      this.closeReportModal();
    });

    box.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ctx = this.activeReportContext;
      if (!ctx || !this.events.onReportTarget) return;
      this.reportErrorEl.textContent = '';
      this.reportSubmitBtnEl.disabled = true;
      this.reportSubmitBtnEl.textContent = t('safety.reportSubmittingBtn');
      try {
        await this.events.onReportTarget({
          ...ctx,
          reason: this.reportReasonSelectEl.value as ReportReason,
          details: this.reportDetailsInputEl.value,
        });
        this.closeReportModal();
        this.showTemporaryNotice(t('safety.reportSentNotice'));
      } catch (err) {
        this.reportErrorEl.textContent = this.extractReadableError(err);
      } finally {
        this.reportSubmitBtnEl.disabled = false;
        this.reportSubmitBtnEl.textContent = t('safety.reportSubmitBtn');
      }
    });

    actions.appendChild(this.reportSubmitBtnEl);
    actions.appendChild(this.reportCancelBtnEl);

    box.appendChild(this.reportModalTitleEl);
    box.appendChild(this.reportTargetLabelEl);
    box.appendChild(reasonGroup);
    box.appendChild(this.reportDetailsInputEl);
    box.appendChild(this.reportErrorEl);
    box.appendChild(actions);
    this.reportModalEl.appendChild(box);
  }

  private buildShareSheetModal(): void {
    this.shareSheetModalEl = document.createElement('div');
    this.shareSheetModalEl.id = 'ttm-share-sheet-modal';
    this.shareSheetModalEl.className = 'ttm-modal-backdrop';
    this.shareSheetModalEl.style.display = 'none';
    this.shareSheetModalEl.addEventListener('click', (e) => {
      if (e.target === this.shareSheetModalEl) {
        this.shareSheetModalEl.style.display = 'none';
      }
    });

    const box = document.createElement('div');
    box.className = 'ttm-modal-box ttm-commercial-sheet';

    const emblem = document.createElement('div');
    emblem.className = 'ttm-sheet-emblem';
    emblem.innerHTML =
      '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';

    this.shareSheetTitleEl = document.createElement('div');
    this.shareSheetTitleEl.className = 'ttm-sheet-title';
    this.shareSheetTitleEl.textContent = t('referral.sheetTitle');

    this.shareSheetDescEl = document.createElement('div');
    this.shareSheetDescEl.className = 'ttm-sheet-desc';
    this.shareSheetDescEl.textContent = t('referral.sheetDesc');

    const actions = document.createElement('div');
    actions.className = 'ttm-sheet-actions';

    this.shareSheetWhatsappEl = document.createElement('a');
    this.shareSheetWhatsappEl.className = 'ttm-btn ttm-btn-whatsapp';
    this.shareSheetWhatsappEl.target = '_blank';
    this.shareSheetWhatsappEl.rel = 'noopener noreferrer';
    this.shareSheetWhatsappEl.href = 'https://wa.me/';
    this.shareSheetWhatsappEl.textContent = t('referral.whatsappBtn');
    this.shareSheetWhatsappEl.addEventListener('click', () => {
      this.trackShareAction();
      this.shareSheetModalEl.style.display = 'none';
    });

    this.shareSheetCopyBtnEl = document.createElement('button');
    this.shareSheetCopyBtnEl.type = 'button';
    this.shareSheetCopyBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.shareSheetCopyBtnEl.textContent = t('referral.copyLinkBtn');
    this.shareSheetCopyBtnEl.addEventListener('click', async () => {
      const url = this.lastReferralSummary?.inviteUrl;
      if (!url) return;
      await navigator.clipboard?.writeText(url).catch(() => {});
      this.trackShareAction();
      this.shareSheetModalEl.style.display = 'none';
      this.showTemporaryNotice(t('referral.linkCopied'));
    });

    this.shareSheetDismissBtnEl = document.createElement('button');
    this.shareSheetDismissBtnEl.type = 'button';
    this.shareSheetDismissBtnEl.className = 'ttm-link-btn ttm-sheet-dismiss';
    this.shareSheetDismissBtnEl.textContent = t('referral.notNowBtn');
    this.shareSheetDismissBtnEl.addEventListener('click', () => {
      this.shareSheetModalEl.style.display = 'none';
    });

    actions.appendChild(this.shareSheetWhatsappEl);
    actions.appendChild(this.shareSheetCopyBtnEl);
    actions.appendChild(this.shareSheetDismissBtnEl);

    box.appendChild(emblem);
    box.appendChild(this.shareSheetTitleEl);
    box.appendChild(this.shareSheetDescEl);
    box.appendChild(actions);
    this.shareSheetModalEl.appendChild(box);
  }

  private buildBlockedDoneModal(): void {
    this.blockedDoneModalEl = document.createElement('div');
    this.blockedDoneModalEl.id = 'ttm-blocked-done-modal';
    this.blockedDoneModalEl.className = 'ttm-modal-backdrop';
    this.blockedDoneModalEl.style.display = 'none';
    this.blockedDoneModalEl.addEventListener('click', (e) => {
      if (e.target === this.blockedDoneModalEl) {
        this.blockedDoneModalEl.style.display = 'none';
      }
    });

    const box = document.createElement('div');
    box.className = 'ttm-modal-box ttm-commercial-sheet';

    const emblem = document.createElement('div');
    emblem.className = 'ttm-sheet-emblem is-safe';
    emblem.innerHTML =
      '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>';

    this.blockedDoneTitleEl = document.createElement('div');
    this.blockedDoneTitleEl.className = 'ttm-sheet-title';
    this.blockedDoneTitleEl.textContent = t('safety.blockedModalTitle');

    this.blockedDoneDescEl = document.createElement('div');
    this.blockedDoneDescEl.className = 'ttm-sheet-desc';

    this.blockedDoneOkBtnEl = document.createElement('button');
    this.blockedDoneOkBtnEl.type = 'button';
    this.blockedDoneOkBtnEl.className = 'ttm-btn ttm-btn-primary';
    this.blockedDoneOkBtnEl.textContent = t('safety.blockedModalOkBtn');
    this.blockedDoneOkBtnEl.addEventListener('click', () => {
      this.blockedDoneModalEl.style.display = 'none';
    });

    box.appendChild(emblem);
    box.appendChild(this.blockedDoneTitleEl);
    box.appendChild(this.blockedDoneDescEl);
    box.appendChild(this.blockedDoneOkBtnEl);
    this.blockedDoneModalEl.appendChild(box);
  }

  public openBlockedDoneModal(targetName?: string): void {
    const cleanName = (targetName || '').trim() || t('connect.defaultContact');
    this.lastBlockedName = cleanName;
    this.blockedDoneTitleEl.textContent = t('safety.blockedModalTitle');
    this.blockedDoneDescEl.textContent = t('safety.blockedModalDesc', { name: cleanName });
    this.blockedDoneOkBtnEl.textContent = t('safety.blockedModalOkBtn');
    this.blockedDoneModalEl.style.display = 'flex';
  }

  private buildEmailActivationGateModal(): void {
    this.emailGateModalEl = document.createElement('div');
    this.emailGateModalEl.id = 'ttm-email-gate-modal';
    this.emailGateModalEl.className = 'ttm-modal-backdrop ttm-email-gate-backdrop';
    this.emailGateModalEl.setAttribute('role', 'dialog');
    this.emailGateModalEl.setAttribute('aria-modal', 'true');
    this.emailGateModalEl.style.display = 'none';

    const box = document.createElement('div');
    box.className = 'ttm-modal-box ttm-commercial-sheet ttm-email-gate-box';

    const emblem = document.createElement('div');
    emblem.className = 'ttm-sheet-emblem is-email';
    emblem.innerHTML =
      '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><polyline points="3 7 12 13 21 7"/></svg>';

    this.emailGateTitleEl = document.createElement('h2');
    this.emailGateTitleEl.className = 'ttm-sheet-title';
    this.emailGateTitleEl.textContent = t('activation.gateTitle');

    this.emailGateDescEl = document.createElement('p');
    this.emailGateDescEl.className = 'ttm-sheet-desc';

    this.emailGateFeedbackEl = document.createElement('div');
    this.emailGateFeedbackEl.className = 'ttm-field-hint ttm-email-gate-feedback';
    this.emailGateFeedbackEl.textContent = '';

    this.emailGateCheckBtnEl = document.createElement('button');
    this.emailGateCheckBtnEl.type = 'button';
    this.emailGateCheckBtnEl.className = 'ttm-btn ttm-btn-primary';
    this.emailGateCheckBtnEl.textContent = t('activation.checkBtn');
    this.emailGateCheckBtnEl.addEventListener('click', async () => {
      if (!this.events.onCheckEmailActivation || this.emailGateCheckInFlight) return;
      this.emailGateCheckInFlight = true;
      this.emailGateFeedbackEl.textContent = '';
      this.emailGateFeedbackEl.classList.remove('is-valid', 'is-invalid');
      this.emailGateCheckBtnEl.disabled = true;
      this.emailGateCheckBtnEl.textContent = t('activation.checkingBtn');
      try {
        const res = await this.events.onCheckEmailActivation({ silent: false });
        if (!res.verified) {
          this.emailGateFeedbackEl.textContent = t('activation.notYetConfirmed');
          this.emailGateFeedbackEl.classList.add('is-invalid');
        }
      } catch (err: any) {
        this.emailGateFeedbackEl.textContent = this.extractReadableError(err);
        this.emailGateFeedbackEl.classList.add('is-invalid');
      } finally {
        this.emailGateCheckInFlight = false;
        this.emailGateCheckBtnEl.disabled = false;
        this.emailGateCheckBtnEl.textContent = t('activation.checkBtn');
      }
    });

    this.emailGateResendBtnEl = document.createElement('button');
    this.emailGateResendBtnEl.type = 'button';
    this.emailGateResendBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.emailGateResendBtnEl.textContent = t('activation.resendBtn');
    this.emailGateResendBtnEl.addEventListener('click', async () => {
      if (!this.events.onResendActivationEmail) return;
      this.emailGateFeedbackEl.textContent = '';
      this.emailGateFeedbackEl.classList.remove('is-valid', 'is-invalid');
      this.emailGateResendBtnEl.disabled = true;
      this.emailGateResendBtnEl.textContent = t('activation.resendingBtn');
      try {
        const res = await this.events.onResendActivationEmail();
        if (!res.alreadyVerified) {
          this.emailGateFeedbackEl.textContent = t('activation.resentNotice', {
            email: res.email || this.emailGateEmail,
          });
          this.emailGateFeedbackEl.classList.add('is-valid');
        }
      } catch (err: any) {
        this.emailGateFeedbackEl.textContent = this.extractReadableError(err);
        this.emailGateFeedbackEl.classList.add('is-invalid');
      } finally {
        this.emailGateResendBtnEl.disabled = false;
        this.emailGateResendBtnEl.textContent = t('activation.resendBtn');
      }
    });

    this.emailGateSwitchBtnEl = document.createElement('button');
    this.emailGateSwitchBtnEl.type = 'button';
    this.emailGateSwitchBtnEl.className = 'ttm-link-btn ttm-email-gate-switch-btn';
    this.emailGateSwitchBtnEl.textContent = t('activation.switchAccountBtn');
    this.emailGateSwitchBtnEl.addEventListener('click', () => {
      void this.events.onCancelPendingActivation?.();
    });

    box.appendChild(emblem);
    box.appendChild(this.emailGateTitleEl);
    box.appendChild(this.emailGateDescEl);
    box.appendChild(this.emailGateFeedbackEl);
    box.appendChild(this.emailGateCheckBtnEl);
    box.appendChild(this.emailGateResendBtnEl);
    box.appendChild(this.emailGateSwitchBtnEl);
    this.emailGateModalEl.appendChild(box);
  }

  public showEmailActivationGate(email: string, _username?: string): void {
    this.emailGateEmail = email;
    this.emailGateTitleEl.textContent = t('activation.gateTitle');
    this.emailGateDescEl.textContent = t('activation.gateDesc', { email });
    this.emailGateFeedbackEl.textContent = '';
    this.emailGateFeedbackEl.classList.remove('is-valid', 'is-invalid');
    this.emailGateCheckBtnEl.disabled = false;
    this.emailGateCheckBtnEl.textContent = t('activation.checkBtn');
    this.emailGateResendBtnEl.disabled = false;
    this.emailGateResendBtnEl.textContent = t('activation.resendBtn');
    this.emailGateSwitchBtnEl.textContent = t('activation.switchAccountBtn');
    this.emailGateModalEl.style.display = 'flex';

    if (!this.emailGateFocusHandler && typeof window !== 'undefined') {
      this.emailGateFocusHandler = () => {
        if (
          this.emailGateModalEl.style.display === 'flex' &&
          typeof document !== 'undefined' &&
          document.visibilityState !== 'hidden' &&
          !this.emailGateCheckInFlight &&
          this.events.onCheckEmailActivation
        ) {
          this.emailGateCheckInFlight = true;
          void this.events.onCheckEmailActivation({ silent: true })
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
    return Boolean(this.emailGateModalEl && this.emailGateModalEl.style.display === 'flex');
  }

  public hideEmailActivationGate(): void {
    this.emailGateEmail = '';
    if (this.emailGateModalEl) {
      this.emailGateModalEl.style.display = 'none';
    }
    if (this.emailGateFocusHandler && typeof window !== 'undefined') {
      window.removeEventListener('focus', this.emailGateFocusHandler);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.emailGateFocusHandler);
      }
      this.emailGateFocusHandler = null;
    }
  }

  private buildCompleteRegistrationModal(): void {
    this.regModalEl = document.createElement('div');
    this.regModalEl.id = 'ttm-complete-reg-modal';
    this.regModalEl.className = 'ttm-modal-backdrop';
    this.regModalEl.style.display = 'none';
    this.regModalEl.addEventListener('click', (e) => {
      if (e.target === this.regModalEl) {
        this.closeCompleteRegistrationModal();
      }
    });

    const box = document.createElement('div');
    box.className = 'ttm-modal-box ttm-reg-modal-box';

    this.regModalTitleEl = document.createElement('h2');
    this.regModalTitleEl.className = 'ttm-modal-title';
    this.regModalTitleEl.textContent = t('reg.modalTitleMaezinha');

    this.regModalDescEl = document.createElement('p');
    this.regModalDescEl.className = 'ttm-onboarding-tip';
    this.regModalDescEl.textContent = t('reg.modalDescMaezinha');

    this.regGoogleCardEl = document.createElement('div');
    this.regGoogleCardEl.className = 'ttm-reg-google-card';
    this.regGoogleCardEl.style.display = 'none';

    this.regGoogleLabelEl = document.createElement('div');
    this.regGoogleLabelEl.className = 'ttm-setting-label';
    this.regGoogleLabelEl.textContent = t('reg.googleSectionLabel');

    this.regGoogleBtnEl = document.createElement('button');
    this.regGoogleBtnEl.type = 'button';
    this.regGoogleBtnEl.className = 'ttm-btn-google';
    const googleIcon = document.createElement('span');
    googleIcon.setAttribute('aria-hidden', 'true');
    googleIcon.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path fill="#EA4335" d="M12 10.2v3.9h5.4c-.24 1.26-.96 2.33-2.04 3.04l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.47 0-.72-.06-1.41-.19-2.03H12z"/>' +
      '<path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.43l-3.3-2.56c-.91.61-2.08.97-3.32.97-2.55 0-4.71-1.72-5.48-4.04H3.11v2.64A10 10 0 0 0 12 22z"/>' +
      '<path fill="#4A90E2" d="M6.52 13.94A5.99 5.99 0 0 1 6.2 12c0-.67.12-1.32.32-1.94V7.42H3.11A10 10 0 0 0 2 12c0 1.61.39 3.14 1.11 4.58l3.41-2.64z"/>' +
      '<path fill="#FBBC05" d="M12 6.02c1.47 0 2.79.51 3.83 1.5l2.87-2.87C16.95 3.02 14.7 2 12 2a10 10 0 0 0-8.89 5.42l3.41 2.64C7.29 7.74 9.45 6.02 12 6.02z"/>' +
      '</svg>';
    this.regGoogleBtnTextEl = document.createElement('span');
    this.regGoogleBtnTextEl.textContent = t('reg.googleLinkBtn');
    this.regGoogleBtnEl.appendChild(googleIcon);
    this.regGoogleBtnEl.appendChild(this.regGoogleBtnTextEl);

    this.regGoogleStatusEl = document.createElement('div');
    this.regGoogleStatusEl.className = 'ttm-reg-google-status';
    this.regGoogleStatusEl.style.display = 'none';

    this.regGoogleBtnEl.addEventListener('click', async () => {
      if (!this.events.onLinkGoogleAccount) return;
      this.regErrorEl.textContent = '';
      this.regGoogleBtnEl.disabled = true;
      this.regGoogleBtnTextEl.textContent = t('reg.googleLinkingBtn');
      try {
        const res = await this.events.onLinkGoogleAccount();
        const activeSess = this.regActiveSession || this.currentSession;
        if (activeSess) {
          activeSess.googleLinked = true;
          activeSess.googleEmail = res.googleEmail;
        }
        this.regGoogleStatusEl.textContent = t('reg.googleLinkedStatus', {
          email: res.googleEmail || 'Google',
        });
        this.regGoogleStatusEl.style.display = 'block';
        this.regGoogleBtnEl.style.display = 'none';
        if (!this.regEmailInput.value.trim() && res.googleEmail) {
          this.regEmailInput.value = res.googleEmail;
        }
        this.showTemporaryNotice(
          t('reg.googleLinkedNotice', { email: res.googleEmail || 'Google' })
        );
      } catch (err: any) {
        this.regErrorEl.textContent = this.extractReadableError(err);
        this.regGoogleBtnEl.disabled = false;
        this.regGoogleBtnTextEl.textContent = t('reg.googleLinkBtn');
      }
    });

    this.regGoogleCardEl.appendChild(this.regGoogleLabelEl);
    this.regGoogleCardEl.appendChild(this.regGoogleBtnEl);
    this.regGoogleCardEl.appendChild(this.regGoogleStatusEl);

    this.regFormEl = document.createElement('form');
    this.regFormEl.className = 'ttm-form';

    this.regUsernameInput = document.createElement('input');
    this.regUsernameInput.type = 'text';
    this.regUsernameInput.id = 'ttm-reg-username';
    this.regUsernameInput.className = 'ttm-input ttm-input-left';
    this.regUsernameInput.placeholder = t('onboarding.namePlaceholder');
    this.regUsernameInput.maxLength = 24;
    this.regUsernameInput.autocomplete = 'username';
    this.regUsernameInput.autocapitalize = 'none';

    this.regUsernameHintEl = document.createElement('div');
    this.regUsernameHintEl.className = 'ttm-field-hint';
    this.regUsernameHintEl.style.display = 'none';

    this.regUsernameInput.addEventListener('input', () => {
      const raw = this.regUsernameInput.value;
      if (!raw.trim()) {
        this.regUsernameHintEl.textContent = '';
        this.regUsernameHintEl.style.display = 'none';
        this.regUsernameHintEl.classList.remove('is-valid', 'is-invalid');
        return;
      }
      const check = validateUsername(raw);
      if (check.valid) {
        this.regUsernameHintEl.textContent = `@${check.username}`;
        this.regUsernameHintEl.style.display = 'block';
        this.regUsernameHintEl.classList.add('is-valid');
        this.regUsernameHintEl.classList.remove('is-invalid');
      } else {
        this.regUsernameHintEl.textContent = check.error || t('err.usernameFormat');
        this.regUsernameHintEl.style.display = 'block';
        this.regUsernameHintEl.classList.add('is-invalid');
        this.regUsernameHintEl.classList.remove('is-valid');
      }
    });

    this.regPhonePreviewEl = document.createElement('div');
    this.regPhonePreviewEl.className = 'ttm-field-hint';

    this.regPhoneField = createPhoneInputField({
      id: 'ttm-reg-phone',
      placeholder: t('onboarding.phonePlaceholder'),
      autocomplete: 'tel',
      onChange: (raw, res, country) => {
        this.updatePhonePreview(raw, res, country, this.regPhonePreviewEl, 'onboarding');
      },
    });
    this.updatePhonePreview(
      '',
      { valid: false },
      this.regPhoneField.getCountry(),
      this.regPhonePreviewEl,
      'onboarding'
    );

    this.regEmailLabelEl = document.createElement('label');
    this.regEmailLabelEl.className = 'ttm-setting-label';
    this.regEmailLabelEl.htmlFor = 'ttm-reg-email';
    this.regEmailLabelEl.textContent = t('reg.emailSectionLabel');

    this.regEmailInput = document.createElement('input');
    this.regEmailInput.type = 'email';
    this.regEmailInput.id = 'ttm-reg-email';
    this.regEmailInput.name = 'email';
    this.regEmailInput.className = 'ttm-input ttm-input-left';
    this.regEmailInput.placeholder = t('onboarding.emailPlaceholder');
    this.regEmailInput.maxLength = 120;
    this.regEmailInput.autocomplete = 'email';
    this.regEmailInput.inputMode = 'email';

    this.regEmailHintEl = document.createElement('div');
    this.regEmailHintEl.className = 'ttm-field-hint';
    this.regEmailHintEl.textContent = t('reg.emailHintUpdate');

    this.regEmailInput.addEventListener('input', () => {
      const raw = this.regEmailInput.value.trim();
      if (!raw) {
        this.regEmailHintEl.textContent = t('reg.emailHintUpdate');
        this.regEmailHintEl.classList.remove('is-valid', 'is-invalid');
        return;
      }
      const check = validateAccountEmail(raw);
      if (check.valid && check.email) {
        this.regEmailHintEl.textContent = t('reg.emailHintUpdate');
        this.regEmailHintEl.classList.add('is-valid');
        this.regEmailHintEl.classList.remove('is-invalid');
      } else {
        this.regEmailHintEl.textContent = check.error || t('onboarding.emailInvalid');
        this.regEmailHintEl.classList.add('is-invalid');
        this.regEmailHintEl.classList.remove('is-valid');
      }
    });

    this.regPinLabelEl = document.createElement('label');
    this.regPinLabelEl.className = 'ttm-setting-label';
    this.regPinLabelEl.htmlFor = 'ttm-reg-pin';
    this.regPinLabelEl.textContent = t('reg.pinOptionalLabel');

    const regPinWrap = this.createPinInputWithToggle(
      'ttm-reg-pin',
      t('reg.pinOptionalPlaceholder'),
      128,
      'off'
    );
    this.regPinInput = regPinWrap.input;
    this.regPinToggleBtnEl = regPinWrap.toggleBtn;

    this.regPinHintEl = document.createElement('div');
    this.regPinHintEl.className = 'ttm-field-hint';
    this.regPinHintEl.textContent = t('reg.pinOptionalHint');

    this.regErrorEl = document.createElement('div');
    this.regErrorEl.className = 'ttm-error';
    this.regErrorEl.textContent = '';

    const actions = document.createElement('div');
    actions.className = 'ttm-modal-actions';

    this.regSubmitBtnEl = document.createElement('button');
    this.regSubmitBtnEl.type = 'submit';
    this.regSubmitBtnEl.className = 'ttm-btn ttm-btn-primary';
    this.regSubmitBtnEl.textContent = t('reg.submitBtn');

    this.regCancelBtnEl = document.createElement('button');
    this.regCancelBtnEl.type = 'button';
    this.regCancelBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.regCancelBtnEl.textContent = t('common.close');
    this.regCancelBtnEl.addEventListener('click', () => {
      this.closeCompleteRegistrationModal();
    });

    actions.appendChild(this.regSubmitBtnEl);
    actions.appendChild(this.regCancelBtnEl);

    this.regFormEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.regErrorEl.textContent = '';
      const activeSess = this.regActiveSession || this.currentSession;
      if (!activeSess || !this.events.onCompleteMigratedRegistration) return;

      const isTruman = activeSess.legacyOrigin === 'Truman';
      if (isTruman && !activeSess.googleLinked) {
        this.regErrorEl.textContent = t('reg.googleRequiredErr');
        return;
      }

      const userCheck = validateUsername(this.regUsernameInput.value);
      if (!userCheck.valid) {
        this.regErrorEl.textContent = userCheck.error || t('onboarding.errNameRequired');
        return;
      }

      const phoneCheck = this.regPhoneField.validate();
      if (!phoneCheck.valid || !phoneCheck.e164) {
        this.regErrorEl.textContent = phoneCheck.error || t('onboarding.errPhoneInvalid');
        return;
      }

      const rawEmail = this.regEmailInput.value.trim();
      let finalEmail = '';
      if (!isTruman || rawEmail) {
        const emailCheck = validateAccountEmail(rawEmail);
        if (!emailCheck.valid || !emailCheck.email) {
          this.regErrorEl.textContent = emailCheck.error || t('onboarding.errEmailInvalid');
          return;
        }
        finalEmail = emailCheck.email;
      } else {
        finalEmail = activeSess.googleEmail || '';
      }

      const rawPin = this.regPinInput.value.trim();
      if (rawPin) {
        if (!/^\d{6,}$/.test(rawPin)) {
          this.regErrorEl.textContent = t('onboarding.errPinFormat');
          return;
        }
        const pinCheck = await validateLocalPin(rawPin, false);
        if (!pinCheck.valid) {
          this.regErrorEl.textContent = pinCheck.error || t('onboarding.errPinInvalid');
          return;
        }
      }

      this.regSubmitBtnEl.disabled = true;
      this.regSubmitBtnEl.textContent = t('reg.savingBtn');
      try {
        const res = await this.events.onCompleteMigratedRegistration({
          username: userCheck.username,
          phone: phoneCheck.e164,
          email: finalEmail,
          ...(rawPin ? { newPin: rawPin } : {}),
        });
        this.closeCompleteRegistrationModal();
        this.showTemporaryNotice(
          res.verificationEmailSent ? t('reg.savedEmailSentNotice') : t('reg.savedNotice')
        );
      } catch (err: any) {
        this.regErrorEl.textContent = this.extractReadableError(err);
      } finally {
        this.regSubmitBtnEl.disabled = false;
        this.regSubmitBtnEl.textContent = t('reg.submitBtn');
      }
    });

    this.regFormEl.appendChild(this.regUsernameInput);
    this.regFormEl.appendChild(this.regUsernameHintEl);
    this.regFormEl.appendChild(this.regPhoneField.wrapper);
    this.regFormEl.appendChild(this.regPhonePreviewEl);
    this.regFormEl.appendChild(this.regEmailLabelEl);
    this.regFormEl.appendChild(this.regEmailInput);
    this.regFormEl.appendChild(this.regEmailHintEl);
    this.regFormEl.appendChild(this.regPinLabelEl);
    this.regFormEl.appendChild(regPinWrap.wrapper);
    this.regFormEl.appendChild(this.regPinHintEl);
    this.regFormEl.appendChild(this.regErrorEl);
    this.regFormEl.appendChild(actions);

    box.appendChild(this.regModalTitleEl);
    box.appendChild(this.regModalDescEl);
    box.appendChild(this.regGoogleCardEl);
    box.appendChild(this.regFormEl);
    this.regModalEl.appendChild(box);
  }

  public syncRegistrationStatus(session: UserSession, isIncomplete: boolean): void {
    const showIncomplete = Boolean(isIncomplete && session.legacyOrigin);
    if (this.regStatusBadgeEl) {
      this.regStatusBadgeEl.textContent = t('reg.statusBadgeIncomplete');
      this.regStatusBadgeEl.style.display = showIncomplete ? 'inline-flex' : 'none';
    }
    if (this.regAccountCompleteBtnEl) {
      this.regAccountCompleteBtnEl.textContent = t('reg.accountCompleteBtn');
      this.regAccountCompleteBtnEl.style.display = showIncomplete ? 'inline-flex' : 'none';
    }
    if (this.regBannerEl) {
      if (showIncomplete && !this.regBannerDismissed) {
        const isTruman = session.legacyOrigin === 'Truman';
        this.regBannerTitleEl.textContent = isTruman
          ? t('reg.bannerTitleTruman')
          : t('reg.bannerTitleMaezinha');
        this.regBannerDescEl.textContent = isTruman
          ? t('reg.bannerDescTruman')
          : t('reg.bannerDescMaezinha');
        this.regBannerActionBtnEl.textContent = t('reg.bannerActionBtn');
        this.regBannerDismissBtnEl.textContent = t('reg.bannerLaterBtn');
        this.regBannerEl.style.display = 'flex';
      } else {
        this.regBannerEl.style.display = 'none';
      }
    }
  }

  public showCompleteRegistrationModal(session: UserSession): void {
    if (!this.regModalEl) return;
    this.regActiveSession = session;
    const isTruman = session.legacyOrigin === 'Truman';

    this.regModalTitleEl.textContent = isTruman
      ? t('reg.modalTitleTruman')
      : t('reg.modalTitleMaezinha');
    this.regModalDescEl.textContent = isTruman
      ? t('reg.modalDescTruman')
      : t('reg.modalDescMaezinha');

    if (isTruman) {
      this.regGoogleCardEl.style.display = 'flex';
      this.regGoogleLabelEl.textContent = t('reg.googleSectionLabel');
      if (session.googleLinked) {
        this.regGoogleBtnEl.style.display = 'none';
        this.regGoogleStatusEl.textContent = t('reg.googleLinkedStatus', {
          email: session.googleEmail || session.email || 'Google',
        });
        this.regGoogleStatusEl.style.display = 'block';
      } else {
        this.regGoogleBtnEl.style.display = 'inline-flex';
        this.regGoogleBtnEl.disabled = false;
        this.regGoogleBtnTextEl.textContent = t('reg.googleLinkBtn');
        this.regGoogleStatusEl.style.display = 'none';
      }
    } else {
      this.regGoogleCardEl.style.display = 'none';
    }

    this.regUsernameInput.placeholder = t('onboarding.namePlaceholder');
    this.regUsernameInput.value = session.username || '';
    if (this.regUsernameInput.value.trim()) {
      const check = validateUsername(this.regUsernameInput.value);
      this.regUsernameHintEl.textContent = check.valid ? `@${check.username}` : '';
      this.regUsernameHintEl.style.display = check.valid ? 'block' : 'none';
      this.regUsernameHintEl.classList.toggle('is-valid', check.valid);
      this.regUsernameHintEl.classList.remove('is-invalid');
    } else {
      this.regUsernameHintEl.textContent = '';
      this.regUsernameHintEl.style.display = 'none';
      this.regUsernameHintEl.classList.remove('is-valid', 'is-invalid');
    }

    this.regPhoneField.reset();
    this.regPhoneField.input.placeholder = t('onboarding.phonePlaceholder');
    this.updatePhonePreview(
      '',
      { valid: false },
      this.regPhoneField.getCountry(),
      this.regPhonePreviewEl,
      'onboarding'
    );

    const nonInternalEmail =
      session.email && !session.email.toLowerCase().endsWith('@talk2tm.internal')
        ? session.email
        : '';
    this.regEmailLabelEl.textContent = t('reg.emailSectionLabel');
    this.regEmailInput.placeholder = t('onboarding.emailPlaceholder');
    this.regEmailInput.value = session.googleEmail || nonInternalEmail || '';
    this.regEmailHintEl.textContent = t('reg.emailHintUpdate');
    this.regEmailHintEl.classList.remove('is-valid', 'is-invalid');

    this.regPinLabelEl.textContent = t('reg.pinOptionalLabel');
    this.regPinInput.placeholder = t('reg.pinOptionalPlaceholder');
    this.regPinInput.value = '';
    this.regPinInput.type = 'password';
    this.regPinToggleBtnEl.textContent = t('common.show');
    this.regPinHintEl.textContent = t('reg.pinOptionalHint');
    this.regErrorEl.textContent = '';
    this.regSubmitBtnEl.disabled = false;
    this.regSubmitBtnEl.textContent = t('reg.submitBtn');
    this.regCancelBtnEl.textContent = t('common.close');

    this.regModalEl.style.display = 'flex';
  }

  public closeCompleteRegistrationModal(): void {
    this.regActiveSession = null;
    if (this.regModalEl) {
      this.regModalEl.style.display = 'none';
    }
  }

  private buildAccountPickerModal(): void {
    this.accountPickerModalEl = document.createElement('div');
    this.accountPickerModalEl.id = 'ttm-account-picker-modal';
    this.accountPickerModalEl.className = 'ttm-modal-backdrop';
    this.accountPickerModalEl.style.display = 'none';
    this.accountPickerModalEl.addEventListener('click', (e) => {
      if (e.target === this.accountPickerModalEl) {
        const onCancel = this.accountPickerOnCancel;
        this.closeAccountPickerModal();
        onCancel?.();
      }
    });

    const box = document.createElement('div');
    box.className = 'ttm-modal-box ttm-picker-box';

    this.accountPickerTitleEl = document.createElement('h2');
    this.accountPickerTitleEl.className = 'ttm-modal-title';
    this.accountPickerTitleEl.textContent = t('picker.title');

    this.accountPickerDescEl = document.createElement('p');
    this.accountPickerDescEl.className = 'ttm-picker-desc';
    this.accountPickerDescEl.textContent = t('picker.subtitle');

    this.accountPickerListEl = document.createElement('div');
    this.accountPickerListEl.className = 'ttm-picker-list';

    const actions = document.createElement('div');
    actions.className = 'ttm-modal-actions';

    this.accountPickerCancelBtnEl = document.createElement('button');
    this.accountPickerCancelBtnEl.type = 'button';
    this.accountPickerCancelBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.accountPickerCancelBtnEl.textContent = t('common.cancel');
    this.accountPickerCancelBtnEl.addEventListener('click', () => {
      const onCancel = this.accountPickerOnCancel;
      this.closeAccountPickerModal();
      onCancel?.();
    });

    actions.appendChild(this.accountPickerCancelBtnEl);

    box.appendChild(this.accountPickerTitleEl);
    box.appendChild(this.accountPickerDescEl);
    box.appendChild(this.accountPickerListEl);
    box.appendChild(actions);
    this.accountPickerModalEl.appendChild(box);
  }

  public openAccountPickerModal(
    accounts: LocalIdentity[],
    onSelect: (account: LocalIdentity) => Promise<void> | void,
    onCancel?: () => void
  ): void {
    this.accountPickerOnCancel = onCancel || null;
    this.accountPickerTitleEl.textContent = t('picker.title');
    this.accountPickerDescEl.textContent = t('picker.subtitle');
    this.accountPickerCancelBtnEl.textContent = t('common.cancel');

    this.accountPickerListEl.innerHTML = '';
    let selectionStarted = false;

    for (const acc of accounts) {
      const summary = buildPickerAccountSummary(acc);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ttm-picker-item';
      btn.setAttribute('data-uid', summary.uid);

      btn.appendChild(
        createMonogramAvatar(
          summary.displayName,
          summary.uid,
          'sm',
          this.resolveAccountAvatarPhoto(summary.uid)
        )
      );

      const meta = document.createElement('div');
      meta.className = 'ttm-picker-meta';

      const nameEl = document.createElement('span');
      nameEl.className = 'ttm-picker-name';
      nameEl.textContent = summary.username
        ? `${summary.displayName} (@${summary.username})`
        : summary.displayName;
      meta.appendChild(nameEl);

      if (summary.maskedHint) {
        const hintEl = document.createElement('span');
        hintEl.className = 'ttm-picker-hint';
        hintEl.textContent = summary.maskedHint;
        meta.appendChild(hintEl);
      }

      btn.appendChild(meta);
      btn.addEventListener('click', () => {
        if (selectionStarted) return;
        selectionStarted = true;
        const buttons = Array.from(
          this.accountPickerListEl.querySelectorAll('button')
        ) as HTMLButtonElement[];
        buttons.forEach((b) => {
          b.disabled = true;
        });
        this.closeAccountPickerModal();
        void onSelect(acc);
      });

      this.accountPickerListEl.appendChild(btn);
    }

    this.accountPickerModalEl.style.display = 'flex';
  }

  public closeAccountPickerModal(): void {
    if (!this.accountPickerModalEl) return;
    this.accountPickerModalEl.style.display = 'none';
    this.accountPickerListEl.innerHTML = '';
    this.accountPickerOnCancel = null;
  }

  public clearLockAndCalculatorInputs(): void {
    this.lockScreen?.clear();
    if (this.singlePassInput) {
      this.singlePassInput.value = '';
    }
    if (this.passErrorEl) {
      this.passErrorEl.textContent = '';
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

  private createDeviceStatusNode(kind: 'active' | 'local' | 'temp', label: string): HTMLElement {
    const statusEl = document.createElement('span');
    statusEl.className = `ttm-device-status is-${kind}`;
    if (kind === 'active' || kind === 'temp') {
      const dot = document.createElement('span');
      dot.className = 'ttm-status-dot';
      dot.setAttribute('aria-hidden', 'true');
      statusEl.appendChild(dot);
    }
    const text = document.createElement('span');
    text.textContent = label;
    statusEl.appendChild(text);
    return statusEl;
  }

  public renderDeviceAccountsCard(): void {
    if (!this.devicesListEl) return;
    this.devicesListEl.innerHTML = '';
    this.setInlineFeedback(this.devicesFeedbackEl, '');

    const activeUid = this.currentSession?.userId || null;
    const savedAccounts = getAllLocalIdentities();

    if (this.isEphemeralActive && this.currentSession) {
      const tempRow = document.createElement('div');
      tempRow.className = 'ttm-device-row is-temp';

      const tempName = this.currentSession.displayName || t('connect.defaultName');
      tempRow.appendChild(
        createMonogramAvatar(
          tempName,
          this.currentSession.userId,
          'sm',
          this.resolveAccountAvatarPhoto(this.currentSession.userId)
        )
      );

      const meta = document.createElement('div');
      meta.className = 'ttm-device-meta';

      const titleLine = document.createElement('div');
      titleLine.className = 'ttm-device-title-line';
      const nameEl = document.createElement('span');
      nameEl.className = 'ttm-device-name';
      nameEl.textContent =
        this.currentSession.username &&
        this.currentSession.username.toLowerCase() !== tempName.toLowerCase()
          ? `${tempName} (@${this.currentSession.username})`
          : tempName;
      titleLine.appendChild(nameEl);

      const sub = document.createElement('div');
      sub.className = 'ttm-device-sub';
      sub.textContent = t('devices.tempSub');

      meta.appendChild(titleLine);
      meta.appendChild(sub);

      const tempRight = document.createElement('div');
      tempRight.className = 'ttm-device-right';
      tempRight.appendChild(this.createDeviceStatusNode('temp', t('devices.badgeTemporary')));

      tempRow.appendChild(meta);
      tempRow.appendChild(tempRight);
      this.devicesListEl.appendChild(tempRow);
    }

    for (const acc of savedAccounts) {
      const isCurrent = acc.uid === activeUid && !this.isEphemeralActive;
      const row = document.createElement('div');
      row.className = `ttm-device-row ${isCurrent ? 'is-active' : ''}`;

      row.appendChild(
        createMonogramAvatar(
          acc.displayName,
          acc.uid,
          'sm',
          this.resolveAccountAvatarPhoto(acc.uid, isCurrent)
        )
      );

      const meta = document.createElement('div');
      meta.className = 'ttm-device-meta';

      const titleLine = document.createElement('div');
      titleLine.className = 'ttm-device-title-line';

      const nameEl = document.createElement('span');
      nameEl.className = 'ttm-device-name';
      nameEl.textContent =
        acc.username && acc.username.toLowerCase() !== acc.displayName.toLowerCase()
          ? `${acc.displayName} (@${acc.username})`
          : acc.displayName;

      titleLine.appendChild(nameEl);

      const subEl = document.createElement('div');
      subEl.className = 'ttm-device-sub';
      const subParts: string[] = [];
      subParts.push(isCurrent ? t('devices.activeSub') : t('devices.localSub'));
      if (acc.phoneMasked) {
        subParts.push(acc.phoneMasked);
      }
      subEl.textContent = subParts.join(' · ');

      meta.appendChild(titleLine);
      meta.appendChild(subEl);

      const rightCol = document.createElement('div');
      rightCol.className = 'ttm-device-right';

      rightCol.appendChild(
        this.createDeviceStatusNode(
          isCurrent ? 'active' : 'local',
          isCurrent ? t('devices.badgeActive') : t('devices.badgeLocal')
        )
      );

      const actions = document.createElement('div');
      actions.className = 'ttm-device-actions';

      if (!isCurrent && this.events.onSwitchDeviceAccount) {
        const switchBtn = document.createElement('button');
        switchBtn.type = 'button';
        switchBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
        switchBtn.textContent = t('devices.switchBtn');
        switchBtn.addEventListener('click', async () => {
          this.setInlineFeedback(this.devicesFeedbackEl, '');
          switchBtn.disabled = true;
          try {
            await this.events.onSwitchDeviceAccount?.(acc.uid);
          } catch (err) {
            const msg = this.extractReadableError(err);
            this.setInlineFeedback(this.devicesFeedbackEl, msg, true);
            this.showConnectFeedback(msg, true);
            switchBtn.disabled = false;
          }
        });
        actions.appendChild(switchBtn);
      }

      if (!isProtectedLegacyUid(acc.uid) && this.events.onForgetDeviceAccount) {
        const isConfirming = this.removeConfirmUid === acc.uid;
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = `ttm-btn-mini ttm-device-remove-btn ${isConfirming ? 'is-confirming' : ''}`;
        removeBtn.textContent = isConfirming
          ? t('devices.removeConfirmBtn')
          : t('devices.removeBtn');
        removeBtn.addEventListener('click', async () => {
          if (this.removeConfirmUid !== acc.uid) {
            this.resetRemoveDeviceConfirmState();
            this.removeConfirmUid = acc.uid;
            removeBtn.classList.add('is-confirming');
            removeBtn.textContent = t('devices.removeConfirmBtn');
            this.removeConfirmTimerId = setTimeout(() => {
              this.resetRemoveDeviceConfirmState();
              this.renderDeviceAccountsCard();
            }, 4000);
            return;
          }
          this.resetRemoveDeviceConfirmState();
          this.setInlineFeedback(this.devicesFeedbackEl, '');
          removeBtn.disabled = true;
          try {
            await this.events.onForgetDeviceAccount?.(acc.uid);
          } catch (err) {
            const msg = this.extractReadableError(err);
            this.setInlineFeedback(this.devicesFeedbackEl, msg, true);
            this.showConnectFeedback(msg, true);
            removeBtn.disabled = false;
          }
        });
        actions.appendChild(removeBtn);
      }

      if (actions.childElementCount > 0) {
        rightCol.appendChild(actions);
      }

      row.appendChild(meta);
      row.appendChild(rightCol);
      this.devicesListEl.appendChild(row);
    }
  }

  public resetSessionCaches(): void {
    this.exitSelectionMode();
    this.closeSettingsModal();
    this.closeReportModal();
    this.closeAccountPickerModal();
    if (this.shareSheetModalEl) this.shareSheetModalEl.style.display = 'none';
    if (this.blockedDoneModalEl) this.blockedDoneModalEl.style.display = 'none';
    this.closePublicProfileModal();
    this.closeCompleteRegistrationModal();
    this.closeActivityProposalModal();
    this.regBannerDismissed = false;
    if (this.regBannerEl) this.regBannerEl.style.display = 'none';
    if (this.regStatusBadgeEl) this.regStatusBadgeEl.style.display = 'none';
    if (this.regAccountCompleteBtnEl) this.regAccountCompleteBtnEl.style.display = 'none';
    this.activities = [];
    this.mediaComposerModal?.close();
    this.mediaLightboxModal?.close();
    this.incomingMediaRequests = [];
    this.pendingMediaRequestsSent.clear();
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
    this.publicDirUnavailable = false;
    this.currentPrivacyState = null;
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
    if (this.chatSearchInputEl) this.chatSearchInputEl.value = '';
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
    if (this.chatsIncomingListEl) this.chatsIncomingListEl.innerHTML = '';
    if (this.chatsIncomingSectionEl) this.chatsIncomingSectionEl.style.display = 'none';
    if (this.incomingInvitesListEl) this.incomingInvitesListEl.innerHTML = '';
    if (this.outgoingInvitesListEl) this.outgoingInvitesListEl.innerHTML = '';
    if (this.conversationsListEl) this.conversationsListEl.innerHTML = '';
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
    if (this.selfAvatarSlotEl) {
      this.selfAvatarSlotEl.innerHTML = '';
      this.selfAvatarSlotEl.appendChild(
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

  private populateReportReasonSelect(): void {
    if (!this.reportReasonSelectEl) return;
    const prev = this.reportReasonSelectEl.value || 'harassment';
    this.reportReasonSelectEl.innerHTML = '';
    for (const reason of VALID_REPORT_REASONS) {
      const opt = document.createElement('option');
      opt.value = reason;
      opt.textContent = t(`safety.reportReason.${reason}`);
      this.reportReasonSelectEl.appendChild(opt);
    }
    this.reportReasonSelectEl.value = prev;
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
    this.activeReportContext = context;
    this.populateReportReasonSelect();
    this.reportTargetLabelEl.textContent = t('safety.reportTargetPrefix', {
      target: context.targetDisplayName || t('connect.defaultContact'),
    });
    this.reportDetailsInputEl.value = '';
    this.reportErrorEl.textContent = '';
    this.reportSubmitBtnEl.disabled = false;
    this.reportSubmitBtnEl.textContent = t('safety.reportSubmitBtn');
    this.reportModalEl.style.display = 'flex';
  }

  public closeReportModal(): void {
    this.activeReportContext = null;
    if (this.reportModalEl) {
      this.reportModalEl.style.display = 'none';
    }
  }

  private resetDeleteAccountConfirmState(): void {
    if (this.deleteConfirmTimerId) {
      clearTimeout(this.deleteConfirmTimerId);
      this.deleteConfirmTimerId = null;
    }
    this.isDeleteConfirmPending = false;
    if (this.connectDeleteSubmitBtnEl) {
      this.connectDeleteSubmitBtnEl.classList.remove('is-confirming');
      this.connectDeleteSubmitBtnEl.textContent = t('safety.deleteAccountSubmitBtn');
    }
  }

  public handleHeaderBackNavigation(): void {
    if (this.activityModalEl?.style.display === 'flex') {
      this.closeActivityProposalModal();
      return;
    }
    if (this.regModalEl?.style.display === 'flex') {
      this.closeCompleteRegistrationModal();
      return;
    }
    if (this.publicProfileModalEl?.style.display === 'flex') {
      this.closePublicProfileModal();
      return;
    }
    if (this.reportModalEl?.style.display === 'flex') {
      this.closeReportModal();
      return;
    }
    if (this.shareSheetModalEl?.style.display === 'flex') {
      this.shareSheetModalEl.style.display = 'none';
      return;
    }
    if (this.blockedDoneModalEl?.style.display === 'flex') {
      this.blockedDoneModalEl.style.display = 'none';
      return;
    }
    if (this.settingsModalEl?.style.display === 'flex') {
      this.closeSettingsModal();
      return;
    }
    if (this.accountPickerModalEl?.style.display === 'flex') {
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
    if (this.msgInputEl) {
      this.msgInputEl.disabled = blocked;
      this.msgInputEl.placeholder = blocked
        ? t('safety.blockedChatPlaceholder')
        : t('chat.msgPlaceholder');
    }
    if (this.sendBtnEl) {
      this.sendBtnEl.disabled = blocked;
    }
    if (this.mediaAttachBtnEl) {
      this.mediaAttachBtnEl.disabled = blocked;
    }
  }

  private updateInactivityBadge(): void {
    if (this.settings.inactivityLockSeconds > 0) {
      const label = this.settings.inactivityLockSeconds >= 60
        ? `${Math.round(this.settings.inactivityLockSeconds / 60)}m`
        : `${this.settings.inactivityLockSeconds}s`;
      this.inactivityNoticeEl.textContent = t('chat.autoLockBadge', { label });
      this.inactivityNoticeEl.title = t('chat.autoLockTitle', { label });
      this.inactivityNoticeEl.style.display = 'inline-flex';
    } else {
      this.inactivityNoticeEl.textContent = '';
      this.inactivityNoticeEl.removeAttribute('title');
      this.inactivityNoticeEl.style.display = 'none';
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
    if (!this.landingViewEl) return;
    const inviterName = this.activeReferralInvite?.referrerDisplayName?.trim();
    const targetUsername = this.activeReferralInvite?.targetUsername?.trim();
    if (targetUsername && !inviterName) {
      this.landingKickerEl.textContent = t('landing.directUserKicker', { username: targetUsername });
      this.landingSubtitleEl.textContent = t('landing.directUserSubtitle', {
        username: targetUsername,
      });
    } else {
      this.landingKickerEl.textContent = inviterName
        ? t('landing.kickerNamed', { name: inviterName })
        : t('landing.kickerGeneric');
      this.landingSubtitleEl.textContent = t('landing.subtitle');
    }
    this.landingTitleEl.textContent = t('landing.title');
    this.landingBullet1El.textContent = t('landing.point1');
    this.landingBullet2El.textContent = t('landing.point2');
    this.landingBullet3El.textContent = t('landing.point3');
    this.landingCtaBtnEl.textContent = t('landing.acceptCta');
    this.landingSecondaryBtnEl.textContent = t('landing.alreadyMemberBtn');
  }

  public showReferralLandingView(invite: {
    code?: string;
    referrerDisplayName?: string;
    targetUsername?: string;
  }): void {
    this.activeReferralInvite = invite;
    this.hideAllPrimaryViews();
    this.updateReferralLandingLocale();
    this.landingViewEl.style.display = 'flex';
  }

  private syncOnboardingReferralBanner(): void {
    if (!this.onboardingRefBannerEl) return;
    const code = getPendingReferralCode();
    if (code) {
      this.onboardingRefBannerEl.textContent = t('referral.onboardingApplied', { code });
      this.onboardingRefBannerEl.style.display = 'block';
    } else {
      this.onboardingRefBannerEl.textContent = '';
      this.onboardingRefBannerEl.style.display = 'none';
    }
  }

  public updateReferralMetrics(summary: ReferralMetricsSummary): void {
    this.lastReferralSummary = summary;
    if (!this.connectRefUrlEl) return;
    this.connectRefUrlEl.textContent = summary.inviteUrl;
    const shareText = t('referral.whatsappShareText', { url: summary.inviteUrl });
    this.connectRefWhatsappLinkEl.href = buildWhatsAppReferralShareUrl(shareText);
    const rate = computeConversionRatePercent(summary.invitesSharedCount, summary.convertedCount);
    this.connectRefStatsEl.textContent = t('referral.statsLine', {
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
    this.hideEmailActivationGate();
    this.dismissLiveNotificationPill();
    this.hubNavHistory = [];
    this.resetPublicProfileBlockConfirmState();
    this.resetDeleteAccountConfirmState();
    this.resetRemoveDeviceConfirmState();
    this.lockScreen.hide();
    this.googleOnboardingWizard?.close();
    this.headerEl.style.display = 'none';
    this.passViewEl.style.display = 'none';
    if (this.landingViewEl) this.landingViewEl.style.display = 'none';
    this.onboardingViewEl.style.display = 'none';
    this.recoveryViewEl.style.display = 'none';
    this.connectViewEl.style.display = 'none';
    this.chatViewEl.style.display = 'none';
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
    if (!this.googleOnboardingWizard) {
      this.googleOnboardingWizard = new GoogleOnboardingWizard(this.appWrapper, {
        ...callbacks,
        extractError: (err) => this.extractReadableError(err),
      });
    }
    this.googleOnboardingWizard.openAfterGoogleAuth(authRes);
  }

  public openGoogleOnboardingResume(
    identity: LocalIdentity,
    pin: string | undefined,
    callbacks: Omit<GoogleOnboardingWizardCallbacks, 'extractError'>
  ): void {
    if (!this.googleOnboardingWizard) {
      this.googleOnboardingWizard = new GoogleOnboardingWizard(this.appWrapper, {
        ...callbacks,
        extractError: (err) => this.extractReadableError(err),
      });
    }
    this.googleOnboardingWizard.openResumeForIdentity(identity, pin);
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
    this.chatViewEl.style.display = 'none';
    this.connectViewEl.style.display = 'none';
    if (this.landingViewEl) this.landingViewEl.style.display = 'none';
    this.onboardingViewEl.style.display = 'none';
    this.recoveryViewEl.style.display = 'none';
    this.passViewEl.style.display = 'flex';
    this.datingPanel?.reset();
    this.lastDatingUid = null;
    this.activeHubDest = 'discover';
    this.unseenDatingMatchCount = 0;
    this.syncDatingTabLabel();
    if (this.backToLockBtnEl) {
      this.backToLockBtnEl.textContent = t('pass.backToLock');
    }
    const hasSavedVault = getAllLocalIdentities().length > 0;
    this.passSubtitleEl.textContent = hasSavedVault
      ? t('pass.subtitleWithVault')
      : t('pass.subtitleNoVault');
    this.singlePassInput.value = '';
    this.singlePassInput.type = 'password';
    this.passPinToggleBtnEl.textContent = t('common.show');
    this.passErrorEl.textContent = '';
    setTimeout(() => {
      this.singlePassInput.focus();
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
    this.passViewEl.style.display = 'none';
    if (this.landingViewEl) this.landingViewEl.style.display = 'none';
    this.recoveryViewEl.style.display = 'none';
    this.connectViewEl.style.display = 'none';
    this.chatViewEl.style.display = 'none';
    this.onboardingViewEl.style.display = 'flex';
    this.onboardingFormEl.style.display = 'flex';
    this.onboardingSubtitleEl.style.display = '';
    this.syncOnboardingReferralBanner();
    this.pendingActivationBoxEl.style.display = 'none';
    this.pendingActivationEmail = '';
    this.onboardingNameInput.value = '';
    this.onboardingUsernameHintEl.textContent = '';
    this.onboardingUsernameHintEl.style.display = 'none';
    this.onboardingUsernameHintEl.classList.remove('is-valid', 'is-invalid');
    this.onboardingPhoneField.reset();
    this.onboardingEmailInput.value = '';
    this.onboardingEmailHintEl.textContent = '';
    this.onboardingEmailHintEl.style.display = 'none';
    this.onboardingEmailHintEl.classList.remove('is-valid', 'is-invalid');
    this.onboardingPinInput.value = '';
    this.onboardingPinInput.type = 'password';
    this.onboardingPinToggleBtn1El.textContent = t('common.show');
    this.onboardingErrorEl.textContent = '';
    this.onboardingSubmitBtn.disabled = false;
    this.onboardingSubmitBtn.textContent = t('onboarding.createEnterBtn');
    setTimeout(() => {
      this.onboardingNameInput.focus();
    }, 100);
  }

  public showPendingActivationView(email: string, _username?: string): void {
    this.appWrapper.classList.remove('is-hub-active', 'is-desktop-split');
    this.activeChatConvId = null;
    this.closeSettingsModal();
    this.closeReportModal();
    this.lockScreen.hide();
    this.headerEl.style.display = 'none';
    this.passViewEl.style.display = 'none';
    if (this.landingViewEl) this.landingViewEl.style.display = 'none';
    this.recoveryViewEl.style.display = 'none';
    this.connectViewEl.style.display = 'none';
    this.chatViewEl.style.display = 'none';
    this.onboardingViewEl.style.display = 'flex';
    this.onboardingRefBannerEl.style.display = 'none';
    this.onboardingFormEl.style.display = 'none';
    this.onboardingSubtitleEl.style.display = 'none';
    this.pendingActivationEmail = email;
    this.pendingActivationBoxEl.style.display = 'flex';
    this.pendingActivationTitleEl.textContent = t('activation.title');
    this.pendingActivationDescEl.textContent = t('activation.desc', { email });
    this.pendingActivationFeedbackEl.textContent = '';
    this.pendingActivationFeedbackEl.classList.remove('is-valid', 'is-invalid');
    this.pendingActivationCheckBtn.disabled = false;
    this.pendingActivationCheckBtn.textContent = t('activation.checkBtn');
    this.pendingActivationResendBtn.disabled = false;
    this.pendingActivationResendBtn.textContent = t('activation.resendBtn');
  }

  public showRecoveryView(): void {
    this.appWrapper.classList.remove('is-hub-active', 'is-desktop-split');
    this.activeChatConvId = null;
    this.closeSettingsModal();
    this.closeReportModal();
    this.hideEmailActivationGate();
    this.lockScreen.hide();
    this.headerEl.style.display = 'none';
    this.passViewEl.style.display = 'none';
    if (this.landingViewEl) this.landingViewEl.style.display = 'none';
    this.onboardingViewEl.style.display = 'none';
    this.connectViewEl.style.display = 'none';
    this.chatViewEl.style.display = 'none';
    this.recoveryViewEl.style.display = 'flex';
    this.recoveryMainFormEl.style.display = 'flex';
    this.recoveryOobBoxEl.style.display = 'none';
    this.activeOobCode = null;
    this.activeOobEmail = null;
    this.recoveryEmailInput.value = '';
    this.recoveryFeedbackEl.textContent = '';
    this.recoveryFeedbackEl.classList.remove('is-valid', 'is-invalid');
    this.recoverySubmitBtn.disabled = false;
    this.recoverySubmitBtn.textContent = t('recovery.resetSendBtn');
    setTimeout(() => {
      this.recoveryEmailInput.focus();
    }, 100);
  }

  public showInAppPasswordResetView(oobCode: string, email: string): void {
    this.showRecoveryView();
    this.activeOobCode = oobCode;
    this.activeOobEmail = email;
    this.recoveryMainFormEl.style.display = 'none';
    this.recoveryOobBoxEl.style.display = 'flex';
    this.recoveryOobEmailLabelEl.textContent = t('recovery.oobAccountDesc', { email });
    this.recoveryOobPinInput.value = '';
    this.recoveryOobPinConfirmInput.value = '';
    this.recoveryOobPinInput.type = 'password';
    this.recoveryOobPinConfirmInput.type = 'password';
    this.recoveryOobPinToggleBtn1El.textContent = t('common.show');
    this.recoveryOobPinToggleBtn2El.textContent = t('common.show');
    this.recoveryOobErrorEl.textContent = '';
    setTimeout(() => {
      this.recoveryOobPinInput.focus();
    }, 100);
  }

  private syncIdentityStatusNode(): void {
    if (!this.accountIdentityStatusEl) return;
    this.accountIdentityStatusEl.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'ttm-status-dot';
    dot.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span');
    if (this.isEphemeralActive) {
      this.accountIdentityStatusEl.className = 'ttm-identity-status is-temp';
      txt.textContent = t('account.identityStatusTemp');
    } else {
      this.accountIdentityStatusEl.className = 'ttm-identity-status is-active';
      txt.textContent = t('account.identityStatusActive');
    }
    this.accountIdentityStatusEl.appendChild(dot);
    this.accountIdentityStatusEl.appendChild(txt);
  }

  public applyConnectSessionMeta(session: UserSession): void {
    if (this.connectionsBtnEl) {
      this.connectionsBtnEl.style.display = 'none';
    }
    const hideLocalActions = this.isEphemeralActive || !session.talk2tmId;
    if (this.connectChangePinBtnEl) {
      this.connectChangePinBtnEl.style.display = hideLocalActions ? 'none' : '';
    }
    if (this.connectDeleteBtnEl) {
      this.connectDeleteBtnEl.style.display = hideLocalActions ? 'none' : '';
    }
    if (this.accountDeleteRowLabelEl) {
      this.accountDeleteRowLabelEl.style.display = hideLocalActions ? 'none' : '';
    }
    if (this.accountDeleteEphemeralHintEl) {
      this.accountDeleteEphemeralHintEl.style.display = hideLocalActions ? 'block' : 'none';
    }
    if (this.accountDeleteSectionEl) {
      this.accountDeleteSectionEl.style.display = !session.talk2tmId ? 'none' : 'flex';
    }
    const selfName = session.displayName || t('connect.defaultName');
    this.connectSelfNameEl.textContent = selfName;
    this.syncIdentityStatusNode();
    if (this.selfAvatarSlotEl) {
      this.selfAvatarSlotEl.innerHTML = '';
      this.selfAvatarSlotEl.appendChild(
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
    this.connectSelfPhoneEl.textContent = metaParts.join(' · ');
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
    this.passViewEl.style.display = 'none';
    if (this.landingViewEl) this.landingViewEl.style.display = 'none';
    this.onboardingViewEl.style.display = 'none';
    this.recoveryViewEl.style.display = 'none';
    this.chatViewEl.style.display = 'none';
    this.headerEl.style.display = 'flex';
    this.connectViewEl.style.display = 'flex';
    this.connectPinPanelEl.style.display = 'none';
    this.connectDeletePanelEl.style.display = 'none';
    this.connectDeletePinInput.value = '';
    this.connectDeleteCheckbox.checked = false;
    this.resetDeleteAccountConfirmState();
    this.connectFeedbackEl.textContent = '';
    this.connectFeedbackEl.classList.remove('is-error');
    this.applyConnectSessionMeta(session);
    this.setHubDestination(this.activeHubDest);
  }

  public isConnectViewActive(): boolean {
    return this.connectViewEl ? this.connectViewEl.style.display === 'flex' : false;
  }

  public showConnectFeedback(text: string, isError: boolean = false): void {
    if (!this.connectFeedbackEl) return;
    this.connectFeedbackEl.textContent = text;
    if (isError) {
      this.connectFeedbackEl.classList.add('is-error');
    } else {
      this.connectFeedbackEl.classList.remove('is-error');
    }
  }

  private formatConversationTime(isoString?: string): string {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return '';
      const now = new Date();
      const targetKey = getLocalDateKey(isoString);
      const todayKey = getLocalDateKey(now.toISOString());
      if (targetKey === todayKey) {
        return formatTime(isoString);
      }
      const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      if (targetKey === getLocalDateKey(yesterday.toISOString())) {
        return t('date.yesterday');
      }
      const loc = LOCALE_REGISTRY[getCurrentLocale()]?.intlTag || 'pt-PT';
      return new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit' }).format(d);
    } catch {
      return '';
    }
  }

  private syncActiveConversationHighlight(): void {
    if (!this.conversationsListEl) return;
    const rows = this.conversationsListEl.querySelectorAll<HTMLElement>('.ttm-chat-list-row');
    rows.forEach((row) => {
      const id = row.dataset.conversationId || '';
      row.classList.toggle('is-active-chat', Boolean(this.activeChatConvId && id === this.activeChatConvId));
    });
  }

  private renderConversationsList(): void {
    if (!this.conversationsListEl) return;
    this.conversationsListEl.innerHTML = '';
    const conversations = this.lastHubData?.conversations || [];

    if (conversations.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ttm-connect-empty';
      empty.textContent = t('connect.conversationsEmpty');
      this.conversationsListEl.appendChild(empty);
      return;
    }

    const myUid = this.currentSession?.userId;
    const query = this.chatSearchQuery.trim().toLowerCase();
    const filtered = conversations.filter((conv) => {
      if (!query) return true;
      const isA = conv.participantA === myUid;
      const partnerName = (isA ? conv.displayNameB : conv.displayNameA) || t('connect.defaultContact');
      return partnerName.toLowerCase().includes(query);
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ttm-connect-empty';
      empty.textContent = t('connect.searchChatsEmpty');
      this.conversationsListEl.appendChild(empty);
      return;
    }

    filtered.forEach((conv) => {
      const isA = conv.participantA === myUid;
      const partnerName = isA ? conv.displayNameB : conv.displayNameA;
      const partnerUid = isA ? conv.participantB : conv.participantA;
      const safePartnerName = partnerName || t('connect.defaultContact');
      const isCurrent = Boolean(this.activeChatConvId && this.activeChatConvId === conv.conversationId);

      const item = document.createElement('div');
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      item.className = isCurrent
        ? 'ttm-connect-item ttm-chat-list-row is-active-chat'
        : 'ttm-connect-item ttm-chat-list-row';
      item.dataset.conversationId = conv.conversationId;

      const partnerTalk2tmId = isA ? conv.talk2tmIdB : conv.talk2tmIdA;
      const partnerAvatar = createMonogramAvatar(
        safePartnerName,
        partnerUid || safePartnerName,
        'md',
        this.resolveAccountAvatarPhoto(partnerUid || '')
      );
      if (partnerUid && !isProtectedLegacyUid(partnerUid)) {
        partnerAvatar.classList.add('is-inspectable');
        partnerAvatar.setAttribute('role', 'button');
        partnerAvatar.tabIndex = 0;
        partnerAvatar.setAttribute('aria-label', t('explore.viewProfileAria', { name: safePartnerName }));
        const inspectChatPartner = (e: Event) => {
          e.stopPropagation();
          this.openUniversalProfileSheet({
            uid: partnerUid,
            talk2tmId: partnerTalk2tmId,
            displayName: safePartnerName,
            conversationId: conv.conversationId,
            source: 'chat',
          });
        };
        partnerAvatar.addEventListener('click', inspectChatPartner);
        partnerAvatar.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inspectChatPartner(e);
          }
        });
      }
      item.appendChild(partnerAvatar);

      const meta = document.createElement('div');
      meta.className = 'ttm-connect-item-meta';

      const topLine = document.createElement('div');
      topLine.className = 'ttm-chat-row-top';

      const nameEl = document.createElement('span');
      nameEl.className = 'ttm-connect-item-name';
      nameEl.textContent = safePartnerName;

      const timeEl = document.createElement('span');
      timeEl.className = 'ttm-chat-row-time';
      timeEl.textContent = this.formatConversationTime(conv.updatedAt || conv.createdAt);

      topLine.appendChild(nameEl);
      topLine.appendChild(timeEl);

      const subLine = document.createElement('div');
      subLine.className = 'ttm-chat-row-sub';
      const subText = document.createElement('span');
      subText.className = 'ttm-connect-item-sub';
      subText.textContent = t('connect.privateStatusShort');
      const chevron = document.createElement('span');
      chevron.className = 'ttm-chat-row-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.textContent = '›';
      subLine.appendChild(subText);
      subLine.appendChild(chevron);

      meta.appendChild(topLine);
      meta.appendChild(subLine);
      item.appendChild(meta);

      let openingConv = false;
      const openConv = async () => {
        if (openingConv) return;
        openingConv = true;
        item.classList.add('is-loading');
        try {
          await this.events.onOpenConversation?.(conv.conversationId);
        } catch (err) {
          this.showConnectFeedback(this.extractReadableError(err), true);
        } finally {
          openingConv = false;
          item.classList.remove('is-loading');
        }
      };
      item.addEventListener('click', () => {
        void openConv();
      });
      item.addEventListener('keydown', (e) => {
        if (e.target === item && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          void openConv();
        }
      });

      this.conversationsListEl.appendChild(item);
    });
  }

  private createIncomingInviteCard(inv: ConversationInvite): HTMLElement {
    const item = document.createElement('div');
    item.className = 'ttm-connect-item ttm-invite-card';

    const senderName = inv.fromDisplayName || t('connect.defaultContact');
    const inspectSender = () => {
      if (!inv.fromUid) return;
      this.openUniversalProfileSheet({
        uid: inv.fromUid,
        talk2tmId: inv.fromTalk2tmId,
        displayName: senderName,
        photoUrl: this.resolveAccountAvatarPhoto(inv.fromUid) || null,
        inviteId: inv.inviteId,
        conversationId: inv.conversationId,
        source: 'invite',
      });
    };

    const avatarEl = createMonogramAvatar(
      senderName,
      inv.fromUid || senderName,
      'md',
      this.resolveAccountAvatarPhoto(inv.fromUid || '')
    );
    if (inv.fromUid) {
      avatarEl.classList.add('is-inspectable');
      avatarEl.setAttribute('role', 'button');
      avatarEl.tabIndex = 0;
      avatarEl.setAttribute('aria-label', t('explore.viewProfileAria', { name: senderName }));
      avatarEl.addEventListener('click', (e) => {
        e.stopPropagation();
        inspectSender();
      });
      avatarEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inspectSender();
        }
      });
    }
    item.appendChild(avatarEl);

    const meta = document.createElement('div');
    meta.className = inv.fromUid ? 'ttm-connect-item-meta is-inspectable' : 'ttm-connect-item-meta';
    if (inv.fromUid) {
      meta.setAttribute('role', 'button');
      meta.tabIndex = 0;
      meta.setAttribute('aria-label', t('explore.viewProfileAria', { name: senderName }));
      meta.addEventListener('click', inspectSender);
      meta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inspectSender();
        }
      });
    }
    const nameEl = document.createElement('div');
    nameEl.className = 'ttm-connect-item-name ttm-invite-card-title';
    nameEl.textContent = t('connect.wantsToChat', { name: senderName });
    meta.appendChild(nameEl);

    const actions = document.createElement('div');
    actions.className = 'ttm-connect-item-actions ttm-invite-card-actions';

    const acceptBtn = document.createElement('button');
    acceptBtn.type = 'button';
    acceptBtn.className = 'ttm-btn-accept-cta';
    acceptBtn.textContent = t('connect.acceptBtn');
    acceptBtn.addEventListener('click', async () => {
      acceptBtn.disabled = true;
      try {
        await this.events.onAcceptInvite?.(inv);
      } catch (err) {
        this.showConnectFeedback(this.extractReadableError(err), true);
        acceptBtn.disabled = false;
      }
    });

    const declineBtn = document.createElement('button');
    declineBtn.type = 'button';
    declineBtn.className = 'ttm-btn-decline-quiet';
    declineBtn.textContent = '×';
    declineBtn.title = t('connect.declineBtn');
    declineBtn.setAttribute('aria-label', t('connect.declineBtn'));
    declineBtn.addEventListener('click', async () => {
      declineBtn.disabled = true;
      try {
        await this.events.onDeclineInvite?.(inv.inviteId);
      } catch (err) {
        this.showConnectFeedback(this.extractReadableError(err), true);
        declineBtn.disabled = false;
      }
    });

    actions.appendChild(acceptBtn);
    actions.appendChild(declineBtn);
    item.appendChild(meta);
    item.appendChild(actions);
    return item;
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
    if (!this.incomingInvitesListEl || !this.outgoingInvitesListEl || !this.conversationsListEl) return;

    // 1. Convites recebidos — formato compacto com CTA sólido primário (em Chats e Convites)
    this.incomingInvitesListEl.innerHTML = '';
    if (this.chatsIncomingListEl) this.chatsIncomingListEl.innerHTML = '';
    if (data.incoming.length === 0) {
      if (this.incomingSectionCardEl) {
        this.incomingSectionCardEl.style.display = 'none';
      }
      if (this.chatsIncomingSectionEl) {
        this.chatsIncomingSectionEl.style.display = 'none';
      }
    } else {
      if (this.incomingSectionCardEl) {
        this.incomingSectionCardEl.style.display = 'flex';
      }
      if (this.chatsIncomingSectionEl) {
        this.chatsIncomingSectionEl.style.display = 'flex';
      }
      data.incoming.forEach((inv) => {
        this.incomingInvitesListEl.appendChild(this.createIncomingInviteCard(inv));
        if (this.chatsIncomingListEl) {
          this.chatsIncomingListEl.appendChild(this.createIncomingInviteCard(inv));
        }
      });
    }

    // 2. Convites enviados (sem expor TM-XXXX-XXXX)
    this.outgoingInvitesListEl.innerHTML = '';
    const pendingOutgoing = data.outgoing.filter((i) => i.status === 'pending');
    if (pendingOutgoing.length === 0) {
      if (this.outgoingSectionCardEl) {
        this.outgoingSectionCardEl.style.display = 'none';
      }
    } else {
      if (this.outgoingSectionCardEl) {
        this.outgoingSectionCardEl.style.display = 'flex';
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
        this.outgoingInvitesListEl.appendChild(item);
      });
    }

    if (this.requestsEmptyCardEl) {
      this.requestsEmptyCardEl.style.display =
        data.incoming.length === 0 &&
        pendingOutgoing.length === 0 &&
        this.incomingMediaRequests.length === 0
          ? 'block'
          : 'none';
    }

    // 3. Conversas Bilaterais Ativas (lista pesquisável, linha clicável)
    this.renderConversationsList();

    if (this.activeProfileTarget && this.publicProfileModalEl?.style.display === 'flex') {
      this.renderUniversalProfileSheet();
    }
  }

  private setInviteSearchMode(mode: 'username' | 'phone'): void {
    this.inviteMode = mode;
    const isUsername = mode === 'username';
    this.inviteModeUsernameBtnEl?.classList.toggle('is-active', isUsername);
    this.inviteModePhoneBtnEl?.classList.toggle('is-active', !isUsername);
    if (this.connectUsernameWrapEl) {
      this.connectUsernameWrapEl.style.display = isUsername ? 'flex' : 'none';
    }
    if (this.connectUsernameHintEl) {
      this.connectUsernameHintEl.style.display = isUsername ? 'block' : 'none';
    }
    if (this.connectPhoneWrapEl) {
      this.connectPhoneWrapEl.style.display = isUsername ? 'none' : 'flex';
    }
    if (this.connectTargetPreviewEl) {
      this.connectTargetPreviewEl.style.display = isUsername ? 'none' : 'block';
    }
  }

  private async submitDirectUsernameInvite(username: string): Promise<void> {
    if (!this.events.onSendInvite) return;
    this.pendingDirectInviteBtnEl.disabled = true;
    this.pendingDirectInviteBtnEl.textContent = t('connect.invitingBtn');
    this.showConnectFeedback('');
    try {
      await this.events.onSendInvite({ mode: 'username', value: username });
      this.setPendingDirectInviteUsername(null);
    } catch (err: any) {
      this.showConnectFeedback(this.extractReadableError(err), true);
    } finally {
      this.pendingDirectInviteBtnEl.disabled = false;
      this.pendingDirectInviteBtnEl.textContent = t('connect.inviteBtn');
    }
  }

  public setPendingDirectInviteUsername(
    username: string | null,
    opts?: { switchToConnections?: boolean }
  ): void {
    const clean = (username || '').trim().replace(/^@+/, '');
    this.pendingDirectInviteUsername = clean || null;
    if (!this.pendingDirectInviteBannerEl) return;
    if (!clean) {
      this.pendingDirectInviteBannerEl.style.display = 'none';
      this.pendingDirectInviteTextEl.textContent = '';
      return;
    }
    this.pendingDirectInviteTextEl.textContent = t('connect.pendingDirectInvite', { username: clean });
    this.pendingDirectInviteBannerEl.style.display = 'flex';
    this.setInviteSearchMode('username');
    if (this.connectUsernameInputEl) {
      this.connectUsernameInputEl.value = `@${clean}`;
    }
    if (opts?.switchToConnections) {
      this.setHubDestination('connections');
      this.setConnectSubtab('invites');
    }
  }

  public updateDirectProfileLink(url: string | null): void {
    this.directProfileUrl = url && url.trim() ? url.trim() : null;
    if (!this.directLinkBoxEl) return;
    if (!this.directProfileUrl) {
      this.directLinkBoxEl.style.display = 'none';
      this.directLinkUrlEl.textContent = '—';
      return;
    }
    this.directLinkUrlEl.textContent = this.directProfileUrl;
    this.directLinkBoxEl.style.display = 'flex';
  }

  private syncPrivacyDisclosurePlacement(isLegacyOverride?: boolean): void {
    if (!this.privacyDisclosureSubEl) return;
    const selectedLevel: AccountVisibilityLevel = this.privacyVisibilityRadios.private?.checked
      ? 'private'
      : this.privacyVisibilityRadios.username?.checked
        ? 'username'
        : 'public';

    (['public', 'username', 'private'] as AccountVisibilityLevel[]).forEach((lvl) => {
      const wrap = this.privacyLevelWrappers[lvl];
      if (wrap) {
        wrap.classList.toggle('is-active-level', lvl === selectedLevel);
      }
    });

    const activeWrap = this.privacyLevelWrappers[selectedLevel];
    if (activeWrap && this.privacyDisclosureSubEl.parentElement !== activeWrap) {
      activeWrap.appendChild(this.privacyDisclosureSubEl);
    }

    const isLegacy =
      typeof isLegacyOverride === 'boolean'
        ? isLegacyOverride
        : isProtectedLegacyUid(this.currentSession?.userId || this.currentPrivacyState?.uid || '');
    const disableDisclosure = isLegacy || selectedLevel === 'private';

    this.privacyDisclosureSubEl.classList.toggle('is-disabled', disableDisclosure);
    if (this.privacyShowUsernameCheckEl) {
      this.privacyShowUsernameCheckEl.disabled = disableDisclosure;
    }
    if (this.privacyShowPhotoCheckEl) {
      this.privacyShowPhotoCheckEl.disabled = disableDisclosure;
    }
    if (this.privacyNoteInputEl) {
      this.privacyNoteInputEl.disabled = disableDisclosure;
    }
    if (this.privacyPrivateBlockedHintEl) {
      this.privacyPrivateBlockedHintEl.style.display =
        !isLegacy && selectedLevel === 'private' ? 'block' : 'none';
    }
  }

  public updateAccountPrivacyState(privacy: UserPrivacySettings): void {
    this.currentPrivacyState = privacy;
    if (!this.privacyCardEl) return;
    const isLegacy = isProtectedLegacyUid(this.currentSession?.userId || privacy.uid);

    (['public', 'username', 'private'] as AccountVisibilityLevel[]).forEach((lvl) => {
      const radio = this.privacyVisibilityRadios[lvl];
      if (radio) {
        radio.checked = privacy.visibility === lvl;
        radio.disabled = isLegacy;
      }
    });
    if (this.privacyShowUsernameCheckEl) {
      this.privacyShowUsernameCheckEl.checked = privacy.showUsername;
    }
    if (this.privacyShowPhotoCheckEl) {
      this.privacyShowPhotoCheckEl.checked = privacy.showPhoto;
    }
    if (this.privacyNoteInputEl) {
      this.privacyNoteInputEl.value = privacy.publicNote || '';
    }
    this.syncPrivacyDisclosurePlacement(isLegacy);
    if (this.privacySaveBtnEl) {
      this.privacySaveBtnEl.disabled = isLegacy;
      this.privacySaveBtnEl.style.display = isLegacy ? 'none' : '';
      this.privacySaveBtnEl.classList.remove('is-dirty');
    }
    if (this.privacyLegacyHintEl) {
      this.privacyLegacyHintEl.style.display = isLegacy ? 'block' : 'none';
    }
  }

  public filterBlockedFromPublicDirectory(blockedUids: ReadonlySet<string>): void {
    if (!blockedUids || blockedUids.size === 0) return;
    this.datingPanel?.filterBlockedCandidates(blockedUids);
    if (
      this.activeProfileTarget &&
      blockedUids.has(this.activeProfileTarget.uid)
    ) {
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
      this.publicDirUnavailable = Boolean(res.unavailable);
    } catch {
      this.publicDirUnavailable = true;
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
      this.publicDirUnavailable = Boolean(res.unavailable);
      this.datingPanel?.setDirectoryEntries(
        [...currentEntries, ...nextEntries],
        this.publicDirHasMore
      );
    } catch {
      this.publicDirUnavailable = true;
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

  private formatProfileIntentLabel(intent: DatingIntent): string {
    if (intent === 'serious') return t('dating.intentSerious');
    if (intent === 'chat') return t('dating.intentChat');
    return t('dating.intentMeetPeople');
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

  private buildPublicProfileModal(): void {
    this.publicProfileModalEl = document.createElement('div');
    this.publicProfileModalEl.id = 'ttm-public-profile-modal';
    this.publicProfileModalEl.className = 'ttm-modal-backdrop ttm-profile-drawer-backdrop';
    this.publicProfileModalEl.style.display = 'none';
    this.publicProfileModalEl.addEventListener('click', (e) => {
      if (e.target === this.publicProfileModalEl) {
        this.closePublicProfileModal();
      }
    });

    this.publicProfileBoxEl = document.createElement('div');
    this.publicProfileBoxEl.className =
      'ttm-modal-box ttm-public-profile-box ttm-profile-drawer';
    this.publicProfileBoxEl.setAttribute('role', 'dialog');
    this.publicProfileBoxEl.setAttribute('aria-modal', 'true');
    this.publicProfileBoxEl.addEventListener('click', (e) => {
      if (
        this.isPublicProfileMoreOpen &&
        this.publicProfileMoreWrapEl &&
        !this.publicProfileMoreWrapEl.contains(e.target as Node)
      ) {
        this.isPublicProfileMoreOpen = false;
        this.resetPublicProfileBlockConfirmState();
        this.syncPublicProfileMoreMenuUI();
      }
    });

    const drawerTopActions = document.createElement('div');
    drawerTopActions.className = 'ttm-drawer-top-actions';

    this.publicProfileMoreWrapEl = document.createElement('div');
    this.publicProfileMoreWrapEl.className = 'ttm-drawer-more-wrap';

    this.publicProfileMoreBtnEl = document.createElement('button');
    this.publicProfileMoreBtnEl.type = 'button';
    this.publicProfileMoreBtnEl.className = 'ttm-drawer-more-btn';
    this.publicProfileMoreBtnEl.setAttribute('aria-label', t('dating.moreActionsAria'));
    this.publicProfileMoreBtnEl.setAttribute('aria-expanded', 'false');
    this.publicProfileMoreBtnEl.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="19" cy="12" r="1.75"/></svg>';
    this.publicProfileMoreBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.isPublicProfileMoreOpen = !this.isPublicProfileMoreOpen;
      if (!this.isPublicProfileMoreOpen) {
        this.resetPublicProfileBlockConfirmState();
      }
      this.syncPublicProfileMoreMenuUI();
    });

    this.publicProfileMoreMenuEl = document.createElement('div');
    this.publicProfileMoreMenuEl.className = 'ttm-more-menu ttm-drawer-more-menu';
    this.publicProfileMoreMenuEl.style.display = 'none';

    this.publicProfileTopCloseBtnEl = document.createElement('button');
    this.publicProfileTopCloseBtnEl.type = 'button';
    this.publicProfileTopCloseBtnEl.className = 'ttm-drawer-close-btn';
    this.publicProfileTopCloseBtnEl.setAttribute('aria-label', t('common.close'));
    this.publicProfileTopCloseBtnEl.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    this.publicProfileTopCloseBtnEl.addEventListener('click', () => {
      this.closePublicProfileModal();
    });

    this.publicProfileHeroWrapEl = document.createElement('div');
    this.publicProfileHeroWrapEl.className = 'ttm-profile-sheet-hero';
    this.publicProfileHeroWrapEl.style.display = 'none';

    this.publicProfilePhotoEl = document.createElement('img');
    this.publicProfilePhotoEl.className = 'ttm-profile-sheet-photo';
    this.publicProfilePhotoEl.loading = 'eager';
    this.publicProfilePhotoEl.decoding = 'async';
    this.publicProfilePhotoEl.referrerPolicy = 'no-referrer';
    this.publicProfilePhotoEl.addEventListener('error', () => {
      this.publicProfileHeroWrapEl.style.display = 'none';
      this.publicProfileBoxEl.classList.add('is-no-photo');
      this.publicProfileAvatarSlotEl.style.display = 'flex';
      if (this.publicProfileAvatarSlotEl.childElementCount === 0 && this.activeProfileTarget) {
        const avatar = createMonogramAvatar(
          this.activeProfileTarget.displayName,
          this.activeProfileTarget.uid,
          'lg'
        );
        avatar.classList.add('is-neutral-monogram');
        this.publicProfileAvatarSlotEl.appendChild(avatar);
      }
    });

    this.publicProfilePhotoExpandBtnEl = document.createElement('button');
    this.publicProfilePhotoExpandBtnEl.type = 'button';
    this.publicProfilePhotoExpandBtnEl.className = 'ttm-profile-sheet-expand-btn';
    this.publicProfilePhotoExpandBtnEl.textContent = t('explore.openPhotoHint');
    this.publicProfilePhotoExpandBtnEl.addEventListener('click', () => {
      this.isProfilePhotoExpanded = !this.isProfilePhotoExpanded;
      this.publicProfileHeroWrapEl.classList.toggle('is-expanded', this.isProfilePhotoExpanded);
      this.publicProfilePhotoExpandBtnEl.textContent = this.isProfilePhotoExpanded
        ? t('explore.closePhotoHint')
        : t('explore.openPhotoHint');
    });

    this.publicProfileHeroWrapEl.appendChild(this.publicProfilePhotoEl);
    this.publicProfileHeroWrapEl.appendChild(this.publicProfilePhotoExpandBtnEl);

    this.publicProfileAvatarSlotEl = document.createElement('div');
    this.publicProfileAvatarSlotEl.className = 'ttm-public-profile-avatar-slot';

    this.publicProfileNameEl = document.createElement('div');
    this.publicProfileNameEl.className = 'ttm-sheet-title ttm-profile-sheet-name';

    this.publicProfileStatusEl = document.createElement('div');
    this.publicProfileStatusEl.className = 'ttm-profile-status-pill';
    this.publicProfileStatusEl.style.display = 'none';

    this.publicProfileUsernameEl = document.createElement('div');
    this.publicProfileUsernameEl.className = 'ttm-explore-username ttm-public-profile-username';

    this.publicProfileMetaEl = document.createElement('div');
    this.publicProfileMetaEl.className = 'ttm-profile-sheet-meta';
    this.publicProfileMetaEl.style.display = 'none';

    this.publicProfileLoadingEl = document.createElement('div');
    this.publicProfileLoadingEl.className = 'ttm-field-hint ttm-profile-sheet-loading';
    this.publicProfileLoadingEl.textContent = t('explore.loadingDetails');
    this.publicProfileLoadingEl.style.display = 'none';

    this.publicProfileBioWrapEl = document.createElement('div');
    this.publicProfileBioWrapEl.className = 'ttm-public-profile-note-wrap';
    this.publicProfileBioLabelEl = document.createElement('div');
    this.publicProfileBioLabelEl.className = 'ttm-public-profile-note-label';
    this.publicProfileBioEl = document.createElement('div');
    this.publicProfileBioEl.className = 'ttm-public-profile-note-text';
    this.publicProfileBioWrapEl.appendChild(this.publicProfileBioLabelEl);
    this.publicProfileBioWrapEl.appendChild(this.publicProfileBioEl);
    this.publicProfileBioWrapEl.style.display = 'none';

    this.publicProfileNoteWrapEl = document.createElement('div');
    this.publicProfileNoteWrapEl.className = 'ttm-public-profile-note-wrap';
    this.publicProfileNoteLabelEl = document.createElement('div');
    this.publicProfileNoteLabelEl.className = 'ttm-public-profile-note-label';
    this.publicProfileNoteLabelEl.textContent = t('explore.profileModalNoteLabel');
    this.publicProfileNoteEl = document.createElement('div');
    this.publicProfileNoteEl.className = 'ttm-public-profile-note-text';
    this.publicProfileNoteWrapEl.appendChild(this.publicProfileNoteLabelEl);
    this.publicProfileNoteWrapEl.appendChild(this.publicProfileNoteEl);

    this.publicProfileIcebreakersWrapEl = document.createElement('div');
    this.publicProfileIcebreakersWrapEl.className = 'ttm-profile-icebreakers-wrap';
    this.publicProfileIcebreakersWrapEl.style.display = 'none';
    this.publicProfileIcebreakersTitleEl = document.createElement('div');
    this.publicProfileIcebreakersTitleEl.className = 'ttm-public-profile-note-label';
    this.publicProfileIcebreakersListEl = document.createElement('div');
    this.publicProfileIcebreakersListEl.className = 'ttm-profile-icebreakers-list';
    this.publicProfileIcebreakersWrapEl.appendChild(this.publicProfileIcebreakersTitleEl);
    this.publicProfileIcebreakersWrapEl.appendChild(this.publicProfileIcebreakersListEl);

    this.publicProfileHintEl = document.createElement('div');
    this.publicProfileHintEl.className = 'ttm-field-hint ttm-public-profile-hint';
    this.publicProfileHintEl.textContent = t('explore.profileOnlyAuthorizedHint');

    const actions = document.createElement('div');
    actions.className = 'ttm-sheet-actions ttm-profile-drawer-footer';

    const primaryRow = document.createElement('div');
    primaryRow.className = 'ttm-profile-sheet-primary-row';

    this.publicProfilePrimaryBtnEl = document.createElement('button');
    this.publicProfilePrimaryBtnEl.type = 'button';
    this.publicProfilePrimaryBtnEl.className = 'ttm-btn ttm-btn-primary';

    this.publicProfileSecondaryBtnEl = document.createElement('button');
    this.publicProfileSecondaryBtnEl.type = 'button';
    this.publicProfileSecondaryBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.publicProfileSecondaryBtnEl.style.display = 'none';

    this.publicProfileInviteBtnEl = document.createElement('button');
    this.publicProfileInviteBtnEl.type = 'button';
    this.publicProfileInviteBtnEl.className = 'ttm-btn ttm-btn-secondary';
    this.publicProfileInviteBtnEl.style.display = 'none';

    primaryRow.appendChild(this.publicProfilePrimaryBtnEl);
    primaryRow.appendChild(this.publicProfileSecondaryBtnEl);
    primaryRow.appendChild(this.publicProfileInviteBtnEl);

    this.publicProfileReportBtnEl = document.createElement('button');
    this.publicProfileReportBtnEl.type = 'button';
    this.publicProfileReportBtnEl.className = 'ttm-more-menu-item';
    this.publicProfileReportBtnEl.textContent = t('dating.reportBtn');
    this.publicProfileReportBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.activeProfileTarget;
      if (!target) return;
      this.closePublicProfileModal();
      this.openReportModal({
        targetUid: target.uid,
        targetTalk2tmId: target.talk2tmId,
        targetDisplayName: target.displayName,
        sourceType: target.source === 'dating' ? 'dating_profile' : target.source === 'match' ? 'dating_match' : 'connection',
        channelId: target.conversationId,
        itemRefId: target.matchId || target.uid,
        evidenceSnapshot: `${target.displayName}${target.username ? ` (@${target.username})` : ''}${target.bio ? `: ${target.bio}` : target.publicNote ? `: ${target.publicNote}` : ''}`,
      });
    });

    this.publicProfileBlockBtnEl = document.createElement('button');
    this.publicProfileBlockBtnEl.type = 'button';
    this.publicProfileBlockBtnEl.className = 'ttm-more-menu-item is-danger';
    this.publicProfileBlockBtnEl.textContent = t('dating.blockBtn');
    this.publicProfileBlockBtnEl.addEventListener('click', async (e) => {
      e.stopPropagation();
      const target = this.activeProfileTarget;
      if (!target || !this.events.onBlockUser) return;
      if (!this.isPublicProfileBlockConfirmPending) {
        this.isPublicProfileBlockConfirmPending = true;
        this.publicProfileBlockBtnEl.classList.add('is-confirming');
        this.publicProfileBlockBtnEl.textContent = t('dating.blockConfirmBtn');
        if (this.publicProfileBlockConfirmTimerId) {
          clearTimeout(this.publicProfileBlockConfirmTimerId);
        }
        this.publicProfileBlockConfirmTimerId = setTimeout(() => {
          this.resetPublicProfileBlockConfirmState();
        }, 4000);
        return;
      }
      this.resetPublicProfileBlockConfirmState();
      this.publicProfileBlockBtnEl.disabled = true;
      try {
        await this.events.onBlockUser(target.uid, target.displayName);
        this.closePublicProfileModal();
        this.openBlockedDoneModal(target.displayName);
      } catch (err) {
        this.showTemporaryNotice(this.extractReadableError(err));
      } finally {
        this.publicProfileBlockBtnEl.disabled = false;
      }
    });

    this.publicProfileMoreMenuEl.appendChild(this.publicProfileReportBtnEl);
    this.publicProfileMoreMenuEl.appendChild(this.publicProfileBlockBtnEl);
    this.publicProfileMoreWrapEl.appendChild(this.publicProfileMoreBtnEl);
    this.publicProfileMoreWrapEl.appendChild(this.publicProfileMoreMenuEl);
    drawerTopActions.appendChild(this.publicProfileMoreWrapEl);
    drawerTopActions.appendChild(this.publicProfileTopCloseBtnEl);

    this.publicProfileCloseBtnEl = document.createElement('button');
    this.publicProfileCloseBtnEl.type = 'button';
    this.publicProfileCloseBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-profile-footer-dismiss';
    this.publicProfileCloseBtnEl.textContent = t('explore.profileCloseBtn');
    this.publicProfileCloseBtnEl.addEventListener('click', () => {
      this.closePublicProfileModal();
    });

    actions.appendChild(primaryRow);
    actions.appendChild(this.publicProfileCloseBtnEl);

    this.profileContextSectionEl = document.createElement('div');
    this.profileContextSectionEl.className = 'ttm-profile-context-section';
    this.profileContextSectionEl.style.display = 'none';
    this.profileContextTitleEl = document.createElement('div');
    this.profileContextTitleEl.className = 'ttm-public-profile-note-label';
    this.profileContextTitleEl.textContent = t('media.preMatchTitle');
    this.profileContextRequestRowEl = document.createElement('div');
    this.profileContextRequestRowEl.className = 'ttm-profile-context-request-row';
    this.profileContextVaultListEl = document.createElement('div');
    this.profileContextVaultListEl.className = 'ttm-profile-context-vault-list';
    this.profileContextSectionEl.appendChild(this.profileContextTitleEl);
    this.profileContextSectionEl.appendChild(this.profileContextRequestRowEl);
    this.profileContextSectionEl.appendChild(this.profileContextVaultListEl);

    this.profileActivityBoxEl = document.createElement('div');
    this.profileActivityBoxEl.className = 'ttm-profile-activity-box';
    this.profileActivityBoxEl.style.display = 'none';

    // Contentor preparado para futuras interações em grupo
    this.profileGroupSlotEl = document.createElement('div');
    this.profileGroupSlotEl.className = 'ttm-profile-group-slot';
    this.profileGroupSlotEl.setAttribute('data-slot', 'group-actions');
    this.profileGroupSlotEl.style.display = 'none';

    this.publicProfileScrollEl = document.createElement('div');
    this.publicProfileScrollEl.className = 'ttm-profile-drawer-scroll';

    const identityHeader = document.createElement('div');
    identityHeader.className = 'ttm-profile-identity-header';

    const identityText = document.createElement('div');
    identityText.className = 'ttm-profile-identity-text';

    const identitySubrow = document.createElement('div');
    identitySubrow.className = 'ttm-profile-identity-subrow';
    identitySubrow.appendChild(this.publicProfileUsernameEl);
    identitySubrow.appendChild(this.publicProfileStatusEl);

    identityText.appendChild(this.publicProfileNameEl);
    identityText.appendChild(identitySubrow);
    identityText.appendChild(this.publicProfileMetaEl);

    identityHeader.appendChild(this.publicProfileAvatarSlotEl);
    identityHeader.appendChild(identityText);

    const drawerBody = document.createElement('div');
    drawerBody.className = 'ttm-profile-drawer-body';
    drawerBody.appendChild(this.publicProfileLoadingEl);
    drawerBody.appendChild(this.publicProfileBioWrapEl);
    drawerBody.appendChild(this.publicProfileNoteWrapEl);
    drawerBody.appendChild(this.publicProfileIcebreakersWrapEl);
    drawerBody.appendChild(this.profileActivityBoxEl);
    drawerBody.appendChild(this.profileContextSectionEl);
    drawerBody.appendChild(this.profileGroupSlotEl);
    drawerBody.appendChild(this.publicProfileHintEl);

    this.publicProfileScrollEl.appendChild(this.publicProfileHeroWrapEl);
    this.publicProfileScrollEl.appendChild(identityHeader);
    this.publicProfileScrollEl.appendChild(drawerBody);

    this.publicProfileBoxEl.appendChild(drawerTopActions);
    this.publicProfileBoxEl.appendChild(this.publicProfileScrollEl);
    this.publicProfileBoxEl.appendChild(actions);
    this.publicProfileModalEl.appendChild(this.publicProfileBoxEl);
  }

  private renderUniversalProfileSheet(): void {
    const target = this.activeProfileTarget;
    if (!target || !this.publicProfileModalEl) return;

    const myUid = this.currentSession?.userId || '';
    const isSelf = Boolean(myUid && target.uid === myUid);
    const isLegacyTarget = isProtectedLegacyUid(target.uid);
    const hasExplicitNoPhoto =
      target.photoUrl === null && Boolean(target.datingLoaded || target.publicLoaded || target.source === 'people');
    const resolvedPhoto = hasExplicitNoPhoto
      ? null
      : target.photoUrl || this.resolveAccountAvatarPhoto(target.uid) || null;

    if (resolvedPhoto) {
      this.publicProfileBoxEl.classList.remove('is-no-photo');
      this.publicProfileHeroWrapEl.style.display = 'block';
      this.publicProfileHeroWrapEl.classList.toggle('is-expanded', this.isProfilePhotoExpanded);
      this.publicProfilePhotoEl.src = resolvedPhoto;
      this.publicProfilePhotoEl.alt = target.displayName;
      this.publicProfilePhotoExpandBtnEl.textContent = this.isProfilePhotoExpanded
        ? t('explore.closePhotoHint')
        : t('explore.openPhotoHint');
      this.publicProfileAvatarSlotEl.style.display = 'none';
      this.publicProfileAvatarSlotEl.innerHTML = '';
    } else {
      this.publicProfileBoxEl.classList.add('is-no-photo');
      this.publicProfileHeroWrapEl.style.display = 'none';
      this.publicProfilePhotoEl.removeAttribute('src');
      this.publicProfileAvatarSlotEl.style.display = 'flex';
      this.publicProfileAvatarSlotEl.innerHTML = '';
      const avatar = createMonogramAvatar(target.displayName, target.uid, 'lg');
      avatar.classList.add('is-neutral-monogram');
      this.publicProfileAvatarSlotEl.appendChild(avatar);
    }

    this.publicProfileNameEl.textContent =
      typeof target.age === 'number' && target.age >= 18
        ? `${target.displayName}, ${target.age}`
        : target.displayName;

    if (target.recentActivityLabel) {
      this.publicProfileStatusEl.innerHTML = '';
      const txt = document.createElement('span');
      txt.textContent = target.recentActivityLabel;
      this.publicProfileStatusEl.appendChild(txt);
      this.publicProfileStatusEl.classList.remove('is-online');
      this.publicProfileStatusEl.classList.toggle('has-username-before', Boolean(target.username));
      this.publicProfileStatusEl.style.display = 'inline-flex';
    } else {
      this.publicProfileStatusEl.innerHTML = '';
      this.publicProfileStatusEl.classList.remove('has-username-before');
      this.publicProfileStatusEl.style.display = 'none';
    }

    if (target.username) {
      this.publicProfileUsernameEl.textContent = `@${target.username}`;
      this.publicProfileUsernameEl.style.display = 'block';
    } else {
      this.publicProfileUsernameEl.textContent = '';
      this.publicProfileUsernameEl.style.display = 'none';
    }

    const metaParts: string[] = [];
    if (target.countryCode || target.city) {
      const country = target.countryCode ? getCountryByIso(target.countryCode) : null;
      const countryLabel = country ? getCountryDisplayName(country) : '';
      const cityText = (target.city || '').trim();
      if (country && cityText && cityText.toLowerCase() !== countryLabel.trim().toLowerCase()) {
        metaParts.push(`${cityText}, ${countryLabel}`);
      } else if (country) {
        metaParts.push(`${countryLabel}`);
      } else if (cityText) {
        metaParts.push(cityText);
      }
    }
    if (target.intent) {
      metaParts.push(this.formatProfileIntentLabel(target.intent));
    }

    this.publicProfileMetaEl.innerHTML = '';
    const mutualVerifiedCount = isSelf
      ? countOwnMutualCheckIns(this.activities, myUid)
      : countMutualCheckInsForPeer(this.activities, myUid, target.uid);
    const showVerifiedPresence = hasVerifiedPresenceBadge(mutualVerifiedCount);

    if (metaParts.length > 0 || showVerifiedPresence) {
      metaParts.forEach((part, idx) => {
        if (idx > 0) {
          const sep = document.createElement('span');
          sep.className = 'ttm-meta-sep';
          sep.setAttribute('aria-hidden', 'true');
          sep.textContent = '·';
          this.publicProfileMetaEl.appendChild(sep);
        }
        const span = document.createElement('span');
        span.textContent = part;
        this.publicProfileMetaEl.appendChild(span);
      });
      if (showVerifiedPresence) {
        const verifiedBadge = document.createElement('span');
        verifiedBadge.className = 'ttm-verified-presence-badge';
        verifiedBadge.title = t('activities.verifiedPresenceCount', { count: mutualVerifiedCount });
        verifiedBadge.innerHTML =
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>';
        const txt = document.createElement('span');
        txt.textContent = t('activities.verifiedPresenceBadge');
        verifiedBadge.appendChild(txt);
        this.publicProfileMetaEl.appendChild(verifiedBadge);
      }
      this.publicProfileMetaEl.style.display = 'flex';
    } else {
      this.publicProfileMetaEl.style.display = 'none';
    }

    const cleanBio = sanitizeVisibleDatingBio(target.bio);
    if (cleanBio) {
      this.publicProfileBioLabelEl.textContent = t('explore.bioLabel');
      this.publicProfileBioEl.textContent = cleanBio;
      this.publicProfileBioWrapEl.style.display = 'flex';
    } else {
      this.publicProfileBioEl.textContent = '';
      this.publicProfileBioWrapEl.style.display = 'none';
    }

    if (target.publicNote && target.publicNote !== cleanBio) {
      this.publicProfileNoteLabelEl.textContent = t('explore.profileModalNoteLabel');
      this.publicProfileNoteEl.textContent = target.publicNote;
      this.publicProfileNoteWrapEl.style.display = 'flex';
    } else {
      this.publicProfileNoteEl.textContent = '';
      this.publicProfileNoteWrapEl.style.display = 'none';
    }

    this.publicProfileHintEl.textContent = t('explore.profileOnlyAuthorizedHint');
    this.publicProfileMoreBtnEl.setAttribute('aria-label', t('dating.moreActionsAria'));
    this.publicProfileReportBtnEl.textContent = t('dating.reportBtn');
    this.publicProfileBlockBtnEl.textContent = this.isPublicProfileBlockConfirmPending
      ? t('dating.blockConfirmBtn')
      : t('dating.blockBtn');
    this.publicProfileCloseBtnEl.textContent = t('explore.profileCloseBtn');
    this.publicProfileTopCloseBtnEl.setAttribute('aria-label', t('common.close'));
    this.isPublicProfileMoreOpen = false;
    this.resetPublicProfileBlockConfirmState();
    this.syncPublicProfileMoreMenuUI();
    this.publicProfileMoreWrapEl.style.display =
      !isSelf && !isLegacyTarget ? 'inline-flex' : 'none';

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
    if (this.publicProfileBlockBtnEl) {
      this.publicProfileBlockBtnEl.classList.remove('is-confirming');
      this.publicProfileBlockBtnEl.textContent = t('dating.blockBtn');
    }
  }

  private syncPublicProfileMoreMenuUI(): void {
    if (this.publicProfileMoreBtnEl) {
      this.publicProfileMoreBtnEl.setAttribute(
        'aria-expanded',
        this.isPublicProfileMoreOpen ? 'true' : 'false'
      );
    }
    if (this.publicProfileMoreMenuEl) {
      this.publicProfileMoreMenuEl.style.display = this.isPublicProfileMoreOpen ? 'flex' : 'none';
    }
  }

  private syncUniversalProfileActions(
    target: ExplorableProfileTarget,
    isSelf: boolean,
    isLegacyTarget: boolean
  ): void {
    const primaryBtn = this.publicProfilePrimaryBtnEl;
    const secondaryBtn = this.publicProfileSecondaryBtnEl;
    const inviteBtn = this.publicProfileInviteBtnEl;
    primaryBtn.disabled = false;
    secondaryBtn.disabled = false;
    inviteBtn.disabled = false;
    primaryBtn.onclick = null;
    secondaryBtn.onclick = null;
    inviteBtn.onclick = null;
    primaryBtn.style.display = 'inline-flex';
    secondaryBtn.style.display = 'none';
    inviteBtn.style.display = 'none';
    this.publicProfileIcebreakersWrapEl.style.display = 'none';
    this.publicProfileIcebreakersListEl.innerHTML = '';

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
          byCity: (city, name) => t('explore.icebreakerCity', { name, city }),
          byIntent: (intentLabel, name) => t('explore.icebreakerIntent', { name, intent: intentLabel }),
          generic: (name) => t('explore.icebreakerGeneric', { name }),
          intentLabels: {
            serious: t('dating.intentSerious'),
            meet_people: t('dating.intentMeetPeople'),
            chat: t('dating.intentChat'),
          },
        });
        if (icebreakers.length > 0) {
          this.publicProfileIcebreakersTitleEl.textContent = t('explore.icebreakerTitle');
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
            this.publicProfileIcebreakersListEl.appendChild(btn);
          });
          this.publicProfileIcebreakersWrapEl.style.display = 'flex';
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
    if (!this.publicProfileModalEl || !target?.uid) return;
    const fetchNonce = ++this.activeProfileFetchNonce;
    this.isProfilePhotoExpanded = false;
    const hasExplicitNoPhoto =
      target.photoUrl === null && Boolean(target.datingLoaded || target.publicLoaded || target.source === 'people');
    this.activeProfileTarget = {
      ...target,
      photoUrl: hasExplicitNoPhoto
        ? null
        : target.photoUrl || this.resolveAccountAvatarPhoto(target.uid) || null,
    };

    const needsBackgroundFetch = Boolean(
      this.events.onFetchExplorableProfile &&
        !isProtectedLegacyUid(target.uid) &&
        (!target.datingLoaded || !target.publicLoaded)
    );
    this.publicProfileLoadingEl.textContent = t('explore.loadingDetails');
    this.publicProfileLoadingEl.style.display = needsBackgroundFetch ? 'block' : 'none';

    this.renderUniversalProfileSheet();
    if (this.publicProfileScrollEl) {
      this.publicProfileScrollEl.scrollTop = 0;
    }
    this.publicProfileModalEl.style.display = 'flex';

    if (needsBackgroundFetch && this.events.onFetchExplorableProfile) {
      void this.events
        .onFetchExplorableProfile(target.uid)
        .then((enriched) => {
          if (
            this.activeProfileFetchNonce !== fetchNonce ||
            !this.activeProfileTarget ||
            this.activeProfileTarget.uid !== target.uid ||
            this.publicProfileModalEl.style.display !== 'flex'
          ) {
            return;
          }
          this.publicProfileLoadingEl.style.display = 'none';
          if (enriched) {
            this.activeProfileTarget = mergeExplorableProfileTarget(
              this.activeProfileTarget,
              enriched
            );
            this.renderUniversalProfileSheet();
          }
        })
        .catch(() => {
          if (this.activeProfileFetchNonce === fetchNonce && this.publicProfileLoadingEl) {
            this.publicProfileLoadingEl.style.display = 'none';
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
    if (this.publicProfileLoadingEl) {
      this.publicProfileLoadingEl.style.display = 'none';
    }
    if (this.profileContextSectionEl) {
      this.profileContextSectionEl.style.display = 'none';
    }
    if (this.profileActivityBoxEl) {
      this.profileActivityBoxEl.style.display = 'none';
    }
    if (this.publicProfileModalEl) {
      this.publicProfileModalEl.style.display = 'none';
    }
  }

  public isChatActive(): boolean {
    return this.chatViewEl ? this.chatViewEl.style.display === 'flex' : false;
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
    if (this.msgListEl) {
      this.msgListEl.innerHTML = '';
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
    if (this.chatProposeActivityBtnEl) {
      this.chatProposeActivityBtnEl.style.display = 'none';
    }
    if (this.chatMissionCardEl) {
      this.chatMissionCardEl.style.display = 'none';
    }
    if (this.mediaAttachBtnEl) {
      this.mediaAttachBtnEl.style.display =
        session.talk2tmId && session.conversationId ? 'inline-flex' : 'none';
    }
    this.lockScreen.hide();
    this.passViewEl.style.display = 'none';
    if (this.landingViewEl) this.landingViewEl.style.display = 'none';
    this.onboardingViewEl.style.display = 'none';
    this.recoveryViewEl.style.display = 'none';
    this.connectViewEl.style.display = 'none';
    this.headerEl.style.display = 'flex';
    this.connectionsBtnEl.style.display = session.talk2tmId ? 'inline-flex' : 'none';
    this.chatViewEl.style.display = 'flex';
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
    if (this.msgInputEl) {
      this.msgInputEl.value = restoredDraft || '';
      if (this.charCountEl) {
        this.charCountEl.textContent = `${this.msgInputEl.value.length}/2000`;
      }
    }
    setTimeout(() => {
      if (!this.isChatBlocked) {
        this.msgInputEl.focus();
      }
    }, 100);
  }

  public persistUnsentDraftBeforeReload(): void {
    if (!this.currentSession || !this.msgInputEl) return;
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
      text: this.msgInputEl.value,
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
    if (!this.msgInputEl) return;
    const cleaned = draftText.trim();
    if (!cleaned) return;
    this.msgInputEl.value = cleaned;
    if (this.charCountEl) {
      this.charCountEl.textContent = `${this.msgInputEl.value.length}/2000`;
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
      if (!this.isChatBlocked && this.msgInputEl) {
        this.msgInputEl.focus();
        const len = this.msgInputEl.value.length;
        try {
          this.msgInputEl.setSelectionRange(len, len);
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
        partnerName = room.participantAName === session.displayName
          ? (room.participantBName || '')
          : (room.participantAName || '');
      }
    } else {
      const isTruman = session.displayName === 'Truman';
      partnerName = isTruman ? 'Mãezinha' : 'Truman';
    }

    this.currentChatPartnerUid = partnerUid;
    this.currentChatPartnerName = partnerName;
    if (this.chatProposeActivityBtnEl) {
      this.chatProposeActivityBtnEl.style.display =
        session.talk2tmId && session.conversationId && partnerUid && !this.isChatBlocked
          ? 'inline-block'
          : 'none';
    }
    if (this.mediaAttachBtnEl) {
      this.mediaAttachBtnEl.style.display =
        session.talk2tmId && session.conversationId && partnerUid ? 'inline-flex' : 'none';
    }
    this.renderChatMissionCard();

    const isConnected = Boolean(room.participantB && room.participantB !== '');
    const primaryText = isConnected
      ? (partnerName || t('chat.roomDefaultPartner'))
      : t('chat.roomWaiting');
    const secondaryText = t('chat.selfTag', { name: session.displayName });

    let inspectPartner: {
      uid: string;
      displayName: string;
      talk2tmId?: string;
      conversationId?: string;
    } | null = null;
    if (isConnected && partnerUid && session.conversationId && !isProtectedLegacyUid(partnerUid)) {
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
    this.loadOlderBtn.style.display = hasOlder ? 'inline-block' : 'none';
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

    const rowEl = document.createElement('div');
    rowEl.id = `ttm-msg-${msg.messageId}`;
    rowEl.className = 'ttm-msg-row';
    rowEl.setAttribute('data-created-at', msg.createdAt);
    rowEl.setAttribute('data-date-key', getLocalDateKey(msg.createdAt));
    if (isSelf) {
      rowEl.classList.add('ttm-msg-self');
    }
    if (msg.sender === 'Truman') {
      rowEl.classList.add('ttm-msg-truman');
    } else if (msg.sender === 'Mãezinha') {
      rowEl.classList.add('ttm-msg-maezinha');
    }

    if (this.isSelectionMode && this.selectedMessageIds.has(msg.messageId)) {
      rowEl.classList.add('ttm-msg-selected');
    }

    const checkSpan = document.createElement('span');
    checkSpan.className = 'msg-check';
    checkSpan.textContent = '✓ ';

    const fullDt = formatFullDateTime(msg.createdAt);
    if (fullDt) rowEl.title = fullDt;

    const senderSpan = document.createElement('span');
    senderSpan.className = 'msg-sender';
    senderSpan.textContent = `${msg.sender}: `;

    const textSpan = document.createElement('span');
    textSpan.className = 'msg-text';
    textSpan.textContent = msg.text;

    const statusSpan = document.createElement('span');
    statusSpan.className = 'msg-status';
    statusSpan.textContent = statusInfo.text;
    statusSpan.setAttribute('data-status', statusInfo.dataStatus);
    if (statusInfo.title) statusSpan.setAttribute('title', statusInfo.title);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'ttm-msg-del';
    deleteBtn.textContent = '×';
    deleteBtn.title = t('chat.deleteSingleTitle');
    deleteBtn.setAttribute('aria-label', t('chat.deleteSingleAria'));
    deleteBtn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
      this.deleteSingleMessage(msg.messageId);
    });

    const reportBtn = this.createMessageReportButton(msg, isSelf);

    rowEl.appendChild(checkSpan);
    rowEl.appendChild(senderSpan);
    rowEl.appendChild(textSpan);
    if (isSelf) {
      rowEl.appendChild(statusSpan);
    }
    if (reportBtn) {
      rowEl.appendChild(reportBtn);
    }
    rowEl.appendChild(deleteBtn);

    this.attachMessageSelectionHandlers(rowEl, msg.messageId);

    // Inserção cronológica estável (ignora marcadores temporais nas extremidades)
    let insertBeforeNode: ChildNode | null = null;
    const children = this.msgListEl.children;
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
      this.msgListEl.insertBefore(rowEl, insertBeforeNode);
      this.syncConversationTimeBoundaries();
    } else {
      this.msgListEl.appendChild(rowEl);
      this.syncConversationTimeBoundaries();
      this.scrollToBottom();
    }
    this.renderedMessageIds.add(msg.messageId);
  }

  public prependMessages(messages: Message[], currentUserId: string, currentUserName?: string): void {
    if (messages.length === 0) return;

    const previousHeight = this.msgListEl.scrollHeight;
    const fragment = document.createDocumentFragment();

    messages.forEach((msg) => {
      if (this.renderedMessageIds.has(msg.messageId)) return;

      const isSelf =
        msg.senderId === currentUserId ||
        (Boolean(currentUserName) && msg.sender === currentUserName);
      this.renderedMessages.set(msg.messageId, { msg, isSelf });
      const statusInfo = this.computeMessageStatus(msg, isSelf);

      const rowEl = document.createElement('div');
      rowEl.id = `ttm-msg-${msg.messageId}`;
      rowEl.className = 'ttm-msg-row';
      rowEl.setAttribute('data-created-at', msg.createdAt);
      rowEl.setAttribute('data-date-key', getLocalDateKey(msg.createdAt));
      if (isSelf) {
        rowEl.classList.add('ttm-msg-self');
      }
      if (msg.sender === 'Truman') {
        rowEl.classList.add('ttm-msg-truman');
      } else if (msg.sender === 'Mãezinha') {
        rowEl.classList.add('ttm-msg-maezinha');
      }

      if (this.isSelectionMode && this.selectedMessageIds.has(msg.messageId)) {
        rowEl.classList.add('ttm-msg-selected');
      }

      const checkSpan = document.createElement('span');
      checkSpan.className = 'msg-check';
      checkSpan.textContent = '✓ ';

      const fullDt = formatFullDateTime(msg.createdAt);
      if (fullDt) rowEl.title = fullDt;

      const senderSpan = document.createElement('span');
      senderSpan.className = 'msg-sender';
      senderSpan.textContent = `${msg.sender}: `;

      const textSpan = document.createElement('span');
      textSpan.className = 'msg-text';
      textSpan.textContent = msg.text;

      const statusSpan = document.createElement('span');
      statusSpan.className = 'msg-status';
      statusSpan.textContent = statusInfo.text;
      statusSpan.setAttribute('data-status', statusInfo.dataStatus);
      if (statusInfo.title) statusSpan.setAttribute('title', statusInfo.title);

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'ttm-msg-del';
      deleteBtn.textContent = '×';
      deleteBtn.title = t('chat.deleteSingleTitle');
      deleteBtn.setAttribute('aria-label', t('chat.deleteSingleAria'));
      deleteBtn.addEventListener('click', (e: MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        this.deleteSingleMessage(msg.messageId);
      });

      const reportBtn = this.createMessageReportButton(msg, isSelf);

      rowEl.appendChild(checkSpan);
      rowEl.appendChild(senderSpan);
      rowEl.appendChild(textSpan);
      if (isSelf) {
        rowEl.appendChild(statusSpan);
      }
      if (reportBtn) {
        rowEl.appendChild(reportBtn);
      }
      rowEl.appendChild(deleteBtn);

      this.attachMessageSelectionHandlers(rowEl, msg.messageId);

      fragment.appendChild(rowEl);
      this.renderedMessageIds.add(msg.messageId);
    });

    this.msgListEl.insertBefore(fragment, this.msgListEl.firstChild);
    this.syncConversationTimeBoundaries();
    this.msgListEl.scrollTop = this.msgListEl.scrollHeight - previousHeight;
  }

  private createMessageReportButton(msg: Message, isSelf: boolean): HTMLButtonElement | null {
    const channelId = msg.conversationId || this.currentSession?.conversationId;
    if (isSelf || !channelId || !this.currentSession?.talk2tmId || !msg.senderId) {
      return null;
    }
    const reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.className = 'ttm-msg-report';
    reportBtn.textContent = '⚑';
    reportBtn.title = t('safety.reportMsgTitle');
    reportBtn.setAttribute('aria-label', t('safety.reportMsgAria'));
    reportBtn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
      this.openReportModal({
        targetUid: msg.senderId!,
        targetTalk2tmId: msg.senderTalk2tmId,
        targetDisplayName: msg.sender,
        sourceType: 'chat_message',
        channelId,
        itemRefId: msg.messageId,
        evidenceSnapshot: `${msg.sender}: ${msg.text}`,
      });
    });
    return reportBtn;
  }

  private formatBoundaryDateTime(isoString: string, referenceNow: Date): string {
    const dateLabel = formatDateSeparatorLabel(isoString, referenceNow);
    const timeLabel = formatTime(isoString);
    if (dateLabel && timeLabel) return `${dateLabel} · ${timeLabel}`;
    return dateLabel || timeLabel || '';
  }

  /**
   * Fixa data e hora exclusivamente no início (antes da 1.ª mensagem) e no fim (após a última mensagem)
   * da conversa, evitando poluição visual no início de cada frase.
   */
  private syncConversationTimeBoundaries(): void {
    if (!this.msgListEl) return;

    const existingBoundaries = Array.from(
      this.msgListEl.querySelectorAll('.ttm-conv-boundary-time')
    ) as HTMLElement[];
    existingBoundaries.forEach((el) => el.remove());

    const rows = Array.from(this.msgListEl.querySelectorAll('.ttm-msg-row')) as HTMLElement[];
    if (rows.length === 0) return;

    const referenceNow = new Date();
    const firstRow = rows[0];
    const firstCreatedAt = firstRow.getAttribute('data-created-at') || '';
    const startLabel = this.formatBoundaryDateTime(firstCreatedAt, referenceNow);
    if (startLabel) {
      const startEl = document.createElement('div');
      startEl.className = 'ttm-conv-boundary-time is-start';
      startEl.textContent = startLabel;
      this.msgListEl.insertBefore(startEl, firstRow);
    }

    if (rows.length >= 2) {
      const lastRow = rows[rows.length - 1];
      const lastCreatedAt = lastRow.getAttribute('data-created-at') || '';
      const endLabel = this.formatBoundaryDateTime(lastCreatedAt, referenceNow);
      if (endLabel) {
        const endEl = document.createElement('div');
        endEl.className = 'ttm-conv-boundary-time is-end';
        endEl.textContent = endLabel;
        this.msgListEl.appendChild(endEl);
      }
    }
  }

  /**
   * Vincula detecção de long-press (~500ms) e alternância de seleção
   */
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

    // Mobile touch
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
              // Silencioso se vibração não permitida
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
          // Deslocamento de scroll: cancela long-press para não atrapalhar a rolagem
          cancelTimer();
        }
      },
      { passive: true }
    );

    rowEl.addEventListener('touchend', () => {
      cancelTimer();
      if (wasLongPressTriggered) {
        // Já entrou no modo seleção com esta mensagem selecionada, não faz toggle no touchend
        wasLongPressTriggered = false;
        return;
      }
      if (this.isSelectionMode) {
        // No modo de seleção, tocar na mensagem faz toggle
        this.toggleMessageSelection(messageId);
      }
    });

    rowEl.addEventListener('touchcancel', () => {
      cancelTimer();
      wasLongPressTriggered = false;
    });

    // Desktop mouse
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

    // Evita menu contextual nativo durante toque longo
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

    this.msgListEl.classList.add('ttm-selecting-mode');

    // Marca linha inicial
    const row = document.getElementById(`ttm-msg-${initialMessageId}`);
    if (row) {
      row.classList.add('ttm-msg-selected');
    }

    this.sendFormEl.style.display = 'none';
    this.selectionBarEl.style.display = 'flex';
    this.resetDeleteButtonState();
    this.updateSelectionUI();
  }

  /**
   * Seleciona todas as mensagens renderizadas na tela para exclusão
   */
  public selectAllMessages(): void {
    if (this.renderedMessageIds.size === 0) return;

    this.isSelectionMode = true;
    this.selectedMessageIds.clear();
    this.renderedMessageIds.forEach((id) => this.selectedMessageIds.add(id));

    this.msgListEl.classList.add('ttm-selecting-mode');

    // Destaca todas as linhas renderizadas
    this.renderedMessageIds.forEach((id) => {
      const row = document.getElementById(`ttm-msg-${id}`);
      if (row) {
        row.classList.add('ttm-msg-selected');
      }
    });

    this.sendFormEl.style.display = 'none';
    this.selectionBarEl.style.display = 'flex';
    this.resetDeleteButtonState();
    this.updateSelectionUI();
  }

  /**
   * Alterna entre selecionar todas e desmarcar tudo
   */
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
      if (this.selectedMessageIds.has(messageId)) {
        row.classList.add('ttm-msg-selected');
      } else {
        row.classList.remove('ttm-msg-selected');
      }
    }

    // Se o usuário desmarcou tudo, sai automaticamente do modo de seleção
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

    if (this.selectAllBtnEl) {
      this.selectAllBtnEl.textContent = isAll ? t('chat.deselectAll') : t('chat.selectAll');
    }

    if (this.selectModeBtn) {
      this.selectModeBtn.textContent = this.isSelectionMode
        ? t('chat.exitSelection')
        : t('chat.selectAll');
    }

    if (!this.isConfirmPending) {
      this.deleteBtnEl.textContent =
        count > 1 ? t('chat.deleteCount', { count }) : t('chat.delete');
    }
  }

  private resetDeleteButtonState(): void {
    if (this.confirmTimerId) {
      clearTimeout(this.confirmTimerId);
      this.confirmTimerId = null;
    }
    this.isConfirmPending = false;
    this.deleteBtnEl.classList.remove('ttm-btn-confirm-state');
    const count = this.selectedMessageIds.size;
    this.deleteBtnEl.textContent =
      count > 1 ? t('chat.deleteCount', { count }) : t('chat.delete');
  }

  private handleDeleteBtnClick(): void {
    const count = this.selectedMessageIds.size;
    if (count === 0) {
      this.exitSelectionMode();
      return;
    }

    if (!this.isConfirmPending) {
      // Primeiro clique: solicita confirmação discreta sem modal nem botões extras
      this.isConfirmPending = true;
      this.deleteBtnEl.classList.add('ttm-btn-confirm-state');
      this.deleteBtnEl.textContent =
        count > 1 ? t('chat.confirmCount', { count }) : t('chat.confirm');

      // Auto-reverte para 'Apagar' após 3.5 segundos de inatividade
      if (this.confirmTimerId) clearTimeout(this.confirmTimerId);
      this.confirmTimerId = setTimeout(() => {
        if (this.isSelectionMode && this.isConfirmPending) {
          this.resetDeleteButtonState();
        }
      }, 3500);
    } else {
      // Segundo clique: executa exclusão local imediata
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

    this.msgListEl.classList.remove('ttm-selecting-mode');

    // Remove classes visuais
    const selectedRows = this.msgListEl.querySelectorAll('.ttm-msg-selected');
    selectedRows.forEach((el) => el.classList.remove('ttm-msg-selected'));

    this.selectionBarEl.style.display = 'none';
    this.sendFormEl.style.display = 'block';

    if (this.selectModeBtn) {
      this.selectModeBtn.textContent = t('chat.selectAll');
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

  /**
   * Atualiza toda a interface visível após alteração de idioma no dispositivo
   * sem descartar sessão, mensagens renderizadas ou entradas em curso.
   */
  public refreshLocale(): void {
    this.pwaPromptBar?.refreshLocale();
    this.lockScreen?.refreshLocale();

    // Cabeçalho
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

    // Tela manual de PIN
    const hasSavedVault = getAllLocalIdentities().length > 0;
    this.passSubtitleEl.textContent = hasSavedVault
      ? t('pass.subtitleWithVault')
      : t('pass.subtitleNoVault');
    this.singlePassInput.placeholder = t('pass.pinPlaceholder');
    this.passPinToggleBtnEl.textContent =
      this.singlePassInput.type === 'text' ? t('common.hide') : t('common.show');
    this.passPinToggleBtnEl.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    this.passEnterBtnEl.textContent = t('pass.signInBtn');
    this.passCreateBtnEl.textContent = t('pass.createBtn');
    this.passRecoverBtnEl.textContent = t('pass.recoverBtn');
    this.passLoginBtnEl.textContent = t('login.useLoginLink');
    this.backToLockBtnEl.textContent = t('pass.backToLock');

    // Cadastro e Ativação
    this.onboardingTitleEl.textContent = t('onboarding.title');
    this.onboardingSubtitleEl.textContent = t('onboarding.subtitle');
    this.onboardingNameInput.placeholder = t('onboarding.namePlaceholder');
    this.onboardingPhoneField.input.placeholder = t('onboarding.phonePlaceholder');
    this.onboardingPhoneField.refreshLocale();
    this.onboardingEmailInput.placeholder = t('onboarding.emailPlaceholder');
    if (!this.onboardingEmailInput.value.trim()) {
      this.onboardingEmailHintEl.textContent = '';
      this.onboardingEmailHintEl.style.display = 'none';
    }
    this.onboardingPinInput.placeholder = t('onboarding.pinPlaceholder');
    this.onboardingPinToggleBtn1El.textContent =
      this.onboardingPinInput.type === 'text' ? t('common.hide') : t('common.show');
    this.onboardingPinToggleBtn1El.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    this.onboardingSubmitBtn.textContent = t('onboarding.createEnterBtn');
    this.onboardingBackBtnEl.textContent = t('common.back');
    this.pendingActivationTitleEl.textContent = t('activation.title');
    if (this.pendingActivationEmail) {
      this.pendingActivationDescEl.textContent = t('activation.desc', {
        email: this.pendingActivationEmail,
      });
    }
    this.pendingActivationCheckBtn.textContent = t('activation.checkBtn');
    this.pendingActivationResendBtn.textContent = t('activation.resendBtn');
    this.pendingActivationBackBtn.textContent = t('common.back');

    if (this.emailGateTitleEl) {
      this.emailGateTitleEl.textContent = t('activation.gateTitle');
      if (this.emailGateEmail) {
        this.emailGateDescEl.textContent = t('activation.gateDesc', {
          email: this.emailGateEmail,
        });
      }
      this.emailGateCheckBtnEl.textContent = t('activation.checkBtn');
      this.emailGateResendBtnEl.textContent = t('activation.resendBtn');
      this.emailGateSwitchBtnEl.textContent = t('activation.switchAccountBtn');
    }

    // Recuperação
    this.recoveryTitleEl.textContent = t('recovery.title');
    this.recoverySubtitleEl.textContent = t('recovery.subtitle');
    this.recoveryEmailInput.placeholder = t('recovery.emailPlaceholder');
    this.recoveryEmailHintEl.textContent = t('recovery.emailHint');
    this.recoverySubmitBtn.textContent = t('recovery.resetSendBtn');
    this.recoveryBackBtnEl.textContent = t('common.back');
    this.recoveryOobTitleEl.textContent = t('recovery.oobTitle');
    this.recoveryOobEmailLabelEl.textContent = this.activeOobEmail
      ? t('recovery.oobAccountDesc', { email: this.activeOobEmail })
      : t('recovery.oobDefaultDesc');
    this.recoveryOobPinInput.placeholder = t('recovery.pinPlaceholder');
    this.recoveryOobPinConfirmInput.placeholder = t('recovery.pinConfirmPlaceholder');
    this.recoveryOobPinToggleBtn1El.textContent =
      this.recoveryOobPinInput.type === 'text' ? t('common.hide') : t('common.show');
    this.recoveryOobPinToggleBtn2El.textContent =
      this.recoveryOobPinConfirmInput.type === 'text' ? t('common.hide') : t('common.show');
    this.recoveryOobSubmitBtn.textContent = t('recovery.oobSaveBtn');
    this.recoveryOobCancelBtnEl.textContent = t('common.cancel');

    // Hub Bilateral & Descoberta
    this.navDiscoverLabelEl.textContent = t('nav.discover');
    this.navMatchesLabelEl.textContent = t('nav.matches');
    this.navChatsLabelEl.textContent = t('nav.chats');
    this.navAccountLabelEl.textContent = t('nav.account');
    if (this.hubStoryLine1El) this.hubStoryLine1El.textContent = t('hub.storyLine1');
    if (this.hubStoryLine2El) this.hubStoryLine2El.textContent = t('hub.storyLine2');
    this.accountEditDatingBtnEl.textContent = t('account.myProfileBtn');
    this.syncDatingTabLabel();
    this.datingPanel.refreshLocale();
    this.connectSelfTitleEl.textContent = t('account.sectionIdentity');
    this.syncIdentityStatusNode();
    this.connectChangePinBtnEl.textContent = t('connect.changePinBtn');
    this.connectCurPinInput.placeholder = t('connect.currentPinPlaceholder');
    this.connectNextPinInput.placeholder = t('connect.newPinPlaceholder');
    this.connectNextPinConfInput.placeholder = t('connect.confirmNewPinPlaceholder');
    this.connectSavePinBtnEl.textContent = t('connect.savePinBtn');
    this.accountDeleteSectionTitleEl.textContent = t('account.sectionManagement');
    this.accountDeleteRowLabelEl.textContent = t('safety.deleteAccountTitle');
    this.accountDeleteEphemeralHintEl.textContent = t('account.ephemeralManagementHint');
    this.connectDeleteBtnEl.textContent = t('safety.deleteAccountBtn');
    this.connectDeleteBtnEl.title = t('safety.deleteAccountTitle');
    this.connectDeleteWarningEl.textContent = t('safety.deleteAccountWarning');
    this.connectDeletePinInput.placeholder = t('safety.deleteAccountPinPlaceholder');
    this.connectDeleteCheckLabelEl.textContent = t('safety.deleteAccountCheckLabel');
    this.connectDeleteSubmitBtnEl.textContent = this.isDeleteConfirmPending
      ? t('safety.deleteAccountConfirmBtn')
      : t('safety.deleteAccountSubmitBtn');
    this.updateReferralLandingLocale();
    this.syncOnboardingReferralBanner();
    this.connectRefTitleEl.textContent = t('account.sectionInviteReferrals');
    this.connectRefPersonalLabelEl.textContent = t('account.personalReferralLabel');
    this.connectRefDescEl.textContent = t('referral.cardDesc');
    this.connectRefWhatsappLinkEl.textContent = t('referral.whatsappBtn');
    this.connectRefCopyBtnEl.textContent = t('referral.copyLinkBtn');
    this.shareSheetTitleEl.textContent = t('referral.sheetTitle');
    this.shareSheetDescEl.textContent = t('referral.sheetDesc');
    this.shareSheetWhatsappEl.textContent = t('referral.whatsappBtn');
    this.shareSheetCopyBtnEl.textContent = t('referral.copyLinkBtn');
    this.shareSheetDismissBtnEl.textContent = t('referral.notNowBtn');
    this.blockedDoneTitleEl.textContent = t('safety.blockedModalTitle');
    this.blockedDoneOkBtnEl.textContent = t('safety.blockedModalOkBtn');
    if (this.lastBlockedName) {
      this.blockedDoneDescEl.textContent = t('safety.blockedModalDesc', { name: this.lastBlockedName });
    }
    if (this.lastReferralSummary) {
      this.updateReferralMetrics(this.lastReferralSummary);
    } else {
      this.connectRefStatsEl.textContent = t('referral.statsLine', {
        shared: 0,
        converted: 0,
        rate: 0,
      });
    }
    if (this.activeProfileTarget && this.publicProfileModalEl?.style.display === 'flex') {
      this.renderUniversalProfileSheet();
    }

    this.privacyCardTitleEl.textContent = t('account.sectionPrivacy');
    this.privacyCardDescEl.textContent = t('privacy.cardDesc');
    this.privacyLegacyHintEl.textContent = t('privacy.legacyLockedHint');
    this.privacyPrivateBlockedHintEl.textContent = t('account.privateBlockedDisclosure');
    this.privacyOptionTitles.public.textContent = t('privacy.levelPublicTitle');
    this.privacyOptionDescs.public.textContent = t('privacy.levelPublicDesc');
    this.privacyOptionTitles.username.textContent = t('privacy.levelUsernameTitle');
    this.privacyOptionDescs.username.textContent = t('privacy.levelUsernameDesc');
    this.privacyOptionTitles.private.textContent = t('privacy.levelPrivateTitle');
    this.privacyOptionDescs.private.textContent = t('privacy.levelPrivateDesc');
    this.privacyDisclosureTitleEl.textContent = t('privacy.disclosureTitle');
    this.privacyShowUsernameTextEl.textContent = t('privacy.showUsernameLabel');
    this.privacyShowPhotoTextEl.textContent = t('privacy.showPhotoLabel');
    this.privacyNoteLabelEl.textContent = t('privacy.publicNoteLabel');
    this.privacyNoteInputEl.placeholder = t('privacy.publicNotePlaceholder');
    this.privacySaveBtnEl.textContent = t('privacy.saveBtn');

    this.directLinkLabelEl.textContent = t('privacy.directLinkLabel');
    this.directLinkHintEl.textContent = t('account.directLinkHint');
    this.directLinkCopyBtnEl.textContent = t('privacy.copyDirectLinkBtn');

    if (this.pendingDirectInviteUsername) {
      this.pendingDirectInviteTextEl.textContent = t('connect.pendingDirectInvite', {
        username: this.pendingDirectInviteUsername,
      });
    }
    this.pendingDirectInviteBtnEl.textContent = t('connect.inviteBtn');
    this.inviteModeUsernameBtnEl.textContent = t('connect.inviteModeUsername');
    this.inviteModePhoneBtnEl.textContent = t('connect.inviteModePhone');
    this.connectUsernameInputEl.placeholder = t('connect.inviteUsernamePlaceholder');
    this.connectUsernameHintEl.textContent = t('connect.inviteUsernameHint');

    this.connectInviteTitleEl.textContent = t('connect.inviteTitle');
    this.connectTargetField.input.placeholder = t('connect.inviteTargetPlaceholder');
    this.connectTargetField.refreshLocale();
    this.connectInviteBtn.textContent = t('connect.inviteBtn');
    this.connectIncomingTitleEl.textContent = t('connect.incomingTitle');
    if (this.incomingMediaRequestsTitleEl) {
      this.incomingMediaRequestsTitleEl.textContent = t('media.incomingRequestsTitle');
    }
    this.renderIncomingMediaRequests();
    if (this.chatsIncomingTitleEl) {
      this.chatsIncomingTitleEl.textContent = t('connect.incomingTitle');
    }
    this.connectOutgoingTitleEl.textContent = t('connect.outgoingTitle');
    this.connectConvTitleEl.textContent = t('connect.conversationsTitle');
    if (this.chatSearchInputEl) {
      this.chatSearchInputEl.placeholder = t('connect.searchChatsPlaceholder');
    }
    if (this.chatsInviteShortcutBtnEl) {
      this.chatsInviteShortcutBtnEl.textContent = t('connect.newInviteBtn');
    }
    if (this.requestsEmptyCardEl) {
      this.requestsEmptyCardEl.textContent = t('connect.requestsEmptyHint');
    }
    this.syncConnectSubtabLabels();
    this.mediaComposerModal?.refreshLocale();
    this.mediaLightboxModal?.refreshLocale();
    if (this.mediaAttachBtnEl) {
      this.mediaAttachBtnEl.title = t('media.attachBtnTitle');
      this.mediaAttachBtnEl.setAttribute('aria-label', t('media.attachBtnTitle'));
    }
    if (this.chatProposeActivityBtnEl) {
      this.chatProposeActivityBtnEl.textContent = t('activities.proposeShortBtn');
      this.chatProposeActivityBtnEl.title = t('activities.proposeTitle');
    }
    this.renderChatMissionCard();
    this.accountDevicesSectionTitleEl.textContent = t('account.sectionDevices');
    this.devicesCardTitleEl.textContent = t('devices.title');
    this.devicesAddLabelEl.textContent = t('devices.addAccountBtn');
    this.devicesHintEl.textContent = t('devices.cloudSafeHint');
    this.renderDeviceAccountsCard();
    if (this.accountBuildVersionEl) {
      this.accountBuildVersionEl.textContent = this.formatBuildVersionText();
    }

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

    // Chat + Mensagens renderizadas
    this.loadOlderBtn.textContent = t('chat.loadOlder');
    this.selectModeBtn.textContent = this.isSelectionMode
      ? t('chat.exitSelection')
      : t('chat.selectAll');
    this.selectModeBtn.title = t('chat.selectAllTitle');
    this.updateInactivityBadge();
    this.msgInputEl.placeholder = this.isChatBlocked
      ? t('safety.blockedChatPlaceholder')
      : t('chat.msgPlaceholder');
    this.sendBtnEl.textContent = t('chat.sendBtn');
    this.selectAllBtnEl.title = t('chat.toggleSelectAllTitle');
    this.cancelSelectionBtnEl.textContent = t('common.cancel');
    this.cancelSelectionBtnEl.title = t('chat.cancelSelectionTitle');
    this.deleteBtnEl.title = t('chat.deleteTitle');
    if (this.isSelectionMode) {
      this.updateSelectionUI();
    } else {
      this.selectAllBtnEl.textContent = t('chat.selectAll');
      this.deleteBtnEl.textContent = t('chat.delete');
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
    this.syncConversationTimeBoundaries();

    // Modal de definições
    this.settingsModalTitleEl.textContent = t('settings.title');
    this.settingsSessionLabelEl.textContent = t('settings.sessionLabel');
    this.settingsInactivityLabelEl.textContent = t('settings.inactivityLabel');
    this.settingsThemeLabelEl.textContent = t('settings.themeLabel');
    if (this.currentSession?.legacyOrigin) {
      this.syncRegistrationStatus(
        this.currentSession,
        !this.currentSession.registrationCompleted ||
          (this.currentSession.legacyOrigin === 'Truman' && !this.currentSession.googleLinked)
      );
    }
    this.settingsLanguageLabelEl.textContent = t('settings.languageLabel');
    this.settingsPushLabelEl.textContent = t('settings.pushLabel');
    this.settingsPushEnableTextEl.textContent = t('settings.pushMasterToggle');
    this.settingsPushMatchTextEl.textContent = t('settings.pushMatchToggle');
    this.settingsPushMessageTextEl.textContent = t('settings.pushMessageToggle');
    this.settingsPushHintEl.textContent = t('settings.pushHint');
    this.syncNotificationControlsUI();
    this.settingsSaveBtnEl.textContent = t('settings.saveBtn');
    this.settingsCancelBtnEl.textContent = t('common.close');
    if (this.settingsBuildVersionEl) {
      this.settingsBuildVersionEl.textContent = this.formatBuildVersionText();
    }
    this.populateSettingsSelects();

    // Modal de denúncia
    this.reportModalTitleEl.textContent = t('safety.reportModalTitle');
    this.reportReasonLabelEl.textContent = t('safety.reportReasonLabel');
    this.reportDetailsInputEl.placeholder = t('safety.reportDetailsPlaceholder');
    this.reportSubmitBtnEl.textContent = t('safety.reportSubmitBtn');
    this.reportCancelBtnEl.textContent = t('common.cancel');
    this.populateReportReasonSelect();
    if (this.activeReportContext) {
      this.reportTargetLabelEl.textContent = t('safety.reportTargetPrefix', {
        target: this.activeReportContext.targetDisplayName || t('connect.defaultContact'),
      });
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
          this.syncConversationTimeBoundaries();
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
    this.msgListEl.scrollTop = this.msgListEl.scrollHeight;
  }

  public showPassError(msg: string): void {
    this.passErrorEl.textContent = msg;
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

    const pill = document.createElement('div');
    pill.id = 'ttm-live-pill';
    pill.className = `ttm-live-pill is-${opts.kind}`;
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');

    if (opts.avatarName) {
      const pillAvatar = createMonogramAvatar(
        opts.avatarName,
        opts.avatarSeed || opts.avatarName,
        'sm',
        opts.avatarPhotoUrl ?? null
      );
      if (opts.onInspect) {
        pillAvatar.classList.add('is-inspectable');
        pillAvatar.setAttribute('role', 'button');
        pillAvatar.tabIndex = 0;
        pillAvatar.setAttribute('aria-label', t('explore.viewProfileAria', { name: opts.avatarName }));
        const handlePillInspect = (e: Event) => {
          e.stopPropagation();
          this.dismissLiveNotificationPill(opts.key);
          opts.onInspect?.();
        };
        pillAvatar.addEventListener('click', handlePillInspect);
        pillAvatar.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handlePillInspect(e);
          }
        });
      }
      pill.appendChild(pillAvatar);
    } else {
      const iconWrap = document.createElement('div');
      iconWrap.className = 'ttm-live-pill-icon';
      iconWrap.setAttribute('aria-hidden', 'true');
      iconWrap.innerHTML =
        opts.kind === 'match'
          ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>'
          : opts.kind === 'media_request' || opts.kind === 'media'
            ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>'
            : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
      pill.appendChild(iconWrap);
    }

    const bodyEl = document.createElement('div');
    bodyEl.className = opts.onInspect ? 'ttm-live-pill-body is-inspectable' : 'ttm-live-pill-body';
    if (opts.onInspect) {
      bodyEl.setAttribute('role', 'button');
      bodyEl.tabIndex = 0;
      bodyEl.setAttribute('aria-label', t('explore.viewProfileAria', { name: opts.avatarName || opts.title }));
      bodyEl.addEventListener('click', () => {
        this.dismissLiveNotificationPill(opts.key);
        opts.onInspect?.();
      });
      bodyEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.dismissLiveNotificationPill(opts.key);
          opts.onInspect?.();
        }
      });
    }
    const titleEl = document.createElement('div');
    titleEl.className = 'ttm-live-pill-title';
    titleEl.textContent = opts.title;
    const subEl = document.createElement('div');
    subEl.className = 'ttm-live-pill-sub';
    subEl.textContent = opts.subtitle;
    bodyEl.appendChild(titleEl);
    bodyEl.appendChild(subEl);

    const actionsEl = document.createElement('div');
    actionsEl.className = 'ttm-live-pill-actions';

    const ctaBtn = document.createElement('button');
    ctaBtn.type = 'button';
    ctaBtn.className =
      opts.kind === 'match' ? 'ttm-live-pill-cta is-match' : 'ttm-live-pill-cta';
    ctaBtn.textContent = opts.actionLabel;
    ctaBtn.addEventListener('click', () => {
      ctaBtn.disabled = true;
      const result = opts.onAction();
      if (result && typeof (result as Promise<void>).then === 'function') {
        void (result as Promise<void>)
          .then(() => {
            this.dismissLiveNotificationPill(opts.key);
          })
          .catch((err) => {
            ctaBtn.disabled = false;
            this.showTemporaryNotice(this.extractReadableError(err));
          });
      } else {
        this.dismissLiveNotificationPill(opts.key);
      }
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ttm-live-pill-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', t('common.close'));
    closeBtn.addEventListener('click', () => {
      opts.onDismiss?.();
      this.dismissLiveNotificationPill(opts.key);
    });

    actionsEl.appendChild(ctaBtn);
    actionsEl.appendChild(closeBtn);
    pill.appendChild(bodyEl);
    pill.appendChild(actionsEl);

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

    pill.addEventListener('mouseenter', () => {
      if (this.livePillTimerId) {
        clearTimeout(this.livePillTimerId);
        this.livePillTimerId = null;
      }
    });
    pill.addEventListener('mouseleave', scheduleTimer);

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
    if (this.requestsEmptyCardEl && this.lastHubData) {
      const pendingOut = this.lastHubData.outgoing.filter((i) => i.status === 'pending').length;
      this.requestsEmptyCardEl.style.display =
        this.lastHubData.incoming.length === 0 &&
        pendingOut === 0 &&
        this.incomingMediaRequests.length === 0
          ? 'block'
          : 'none';
    }
  }

  private renderIncomingMediaRequests(): void {
    if (!this.incomingMediaRequestsSectionEl || !this.incomingMediaRequestsListEl) return;
    this.incomingMediaRequestsListEl.innerHTML = '';
    if (this.incomingMediaRequests.length === 0) {
      this.incomingMediaRequestsSectionEl.style.display = 'none';
      return;
    }

    this.incomingMediaRequestsSectionEl.style.display = 'flex';
    this.incomingMediaRequests.forEach((reqDoc) => {
      const card = document.createElement('div');
      card.className = 'ttm-connect-item ttm-invite-card ttm-media-request-card';

      const requesterLabel =
        this.datingPanel?.getDirectoryEntries().find((e) => e.uid === reqDoc.toUid)?.displayName ||
        t('media.requesterFallback');
      const kindLabel =
        reqDoc.kind === 'photo'
          ? t('media.modePhoto')
          : reqDoc.kind === 'audio'
            ? t('media.modeVoice')
            : t('media.modeClip');

      card.appendChild(createMonogramAvatar(requesterLabel, reqDoc.toUid, 'md'));

      const meta = document.createElement('div');
      meta.className = 'ttm-connect-item-meta';
      const title = document.createElement('div');
      title.className = 'ttm-connect-item-name ttm-invite-card-title';
      title.textContent = t('media.incomingRequestTitle', {
        name: requesterLabel,
        kind: kindLabel,
      });
      const sub = document.createElement('div');
      sub.className = 'ttm-connect-item-sub';
      sub.textContent = reqDoc.viewOnce
        ? `${t('media.viewOnceTag')} · ${t('media.localVaultTag')}`
        : t('media.localVaultTag');
      meta.appendChild(title);
      meta.appendChild(sub);

      const actions = document.createElement('div');
      actions.className = 'ttm-connect-item-actions ttm-invite-card-actions';

      const respondBtn = document.createElement('button');
      respondBtn.type = 'button';
      respondBtn.className = 'ttm-btn-accept-cta';
      respondBtn.textContent = t('media.respondBtn');
      respondBtn.addEventListener('click', () => {
        this.openMediaResponseComposer(reqDoc, requesterLabel);
      });

      const declineBtn = document.createElement('button');
      declineBtn.type = 'button';
      declineBtn.className = 'ttm-btn-decline-quiet';
      declineBtn.textContent = '×';
      declineBtn.setAttribute('aria-label', t('connect.declineBtn'));
      declineBtn.title = t('connect.declineBtn');
      declineBtn.addEventListener('click', async () => {
        declineBtn.disabled = true;
        respondBtn.disabled = true;
        try {
          await this.events.onDeclinePreMatchRequest?.(reqDoc.transferId);
        } catch (err) {
          this.showTemporaryNotice(this.extractReadableError(err));
          declineBtn.disabled = false;
          respondBtn.disabled = false;
        }
      });

      actions.appendChild(respondBtn);
      actions.appendChild(declineBtn);
      card.appendChild(meta);
      card.appendChild(actions);
      this.incomingMediaRequestsListEl.appendChild(card);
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
        this.datingPanel?.updateOwnProfileIntro(saved);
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
    if (!this.profileContextSectionEl) return;
    const rel = this.getDirectoryPeerRelation(target.uid);
    const activeMatch = this.findActiveMatchForPeer(target.uid);
    const isConnected =
      rel.status === 'connected' ||
      Boolean(activeMatch) ||
      (target.source === 'chat' && Boolean(target.conversationId));

    const canShow =
      !isSelf &&
      !isLegacyTarget &&
      Boolean(this.currentSession?.talk2tmId) &&
      (!isConnected || Boolean(this.events.onLoadPeerPreMatchMedia));

    if (!canShow) {
      this.profileContextSectionEl.style.display = 'none';
      return;
    }

    const nonce = ++this.profileContextNonce;
    this.profileContextTitleEl.textContent = t('media.preMatchTitle');
    this.profileContextRequestRowEl.innerHTML = '';
    this.profileContextVaultListEl.innerHTML = '';

    if (!isConnected && this.events.onRequestPreMatchMedia) {
      this.profileContextRequestRowEl.style.display = 'flex';
      const kinds: Array<{ kind: MediaEngineKind; key: TranslationKey }> = [
        { kind: 'photo', key: 'media.reqPhotoBtn' },
        { kind: 'audio', key: 'media.req10sVoiceBtn' },
        { kind: 'video', key: 'media.req10sClipBtn' },
      ];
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
              viewOnce: true,
            });
            this.pendingMediaRequestsSent.add(reqKey);
            btn.textContent = t('media.requestedBadge');
            this.showTemporaryNotice(t('media.requestSentNotice'));
          } catch (err) {
            btn.disabled = false;
            this.showTemporaryNotice(this.extractReadableError(err));
          }
        });
        this.profileContextRequestRowEl.appendChild(btn);
      });
    } else {
      this.profileContextRequestRowEl.style.display = 'none';
    }

    if (!this.events.onLoadPeerPreMatchMedia) {
      this.profileContextSectionEl.style.display =
        this.profileContextRequestRowEl.childElementCount > 0 ? 'flex' : 'none';
      return;
    }

    this.profileContextSectionEl.style.display =
      !isConnected ? 'flex' : 'none';

    void Promise.race<VaultManifestRecord[]>([
      this.events.onLoadPeerPreMatchMedia(target.uid).catch(() => []),
      new Promise<VaultManifestRecord[]>((resolve) => setTimeout(() => resolve([]), 1200)),
    ])
      .then((items) => {
        if (
          this.profileContextNonce !== nonce ||
          this.activeProfileTarget?.uid !== target.uid ||
          this.publicProfileModalEl.style.display !== 'flex'
        ) {
          return;
        }
        this.profileContextVaultListEl.innerHTML = '';
        if (items.length === 0) {
          if (isConnected) {
            this.profileContextSectionEl.style.display = 'none';
          }
          return;
        }
        this.profileContextSectionEl.style.display = 'flex';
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
          this.profileContextVaultListEl.appendChild(card);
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
        if (this.activeProfileTarget && this.publicProfileModalEl.style.display === 'flex') {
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
      this.syncConversationTimeBoundaries();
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
    if (!this.msgListEl) return;

    this.renderedVaultMedia.set(manifest.transferId, manifest);
    const isSelf = manifest.direction === 'sent';
    const senderLabel = isSelf
      ? this.currentSession?.displayName || ''
      : this.currentChatPartnerName || t('connect.defaultContact');

    const rowId = `ttm-media-${manifest.transferId}`;
    let rowEl = document.getElementById(rowId);
    const isNew = !rowEl;
    if (!rowEl) {
      rowEl = document.createElement('div');
      rowEl.id = rowId;
      rowEl.className = isSelf
        ? 'ttm-msg-row ttm-msg-media-row ttm-msg-self'
        : 'ttm-msg-row ttm-msg-media-row';
      rowEl.setAttribute('data-created-at', manifest.createdAt);
      rowEl.setAttribute('data-date-key', getLocalDateKey(manifest.createdAt));
    }

    rowEl.innerHTML = '';
    const fullDt = formatFullDateTime(manifest.createdAt);
    if (fullDt) rowEl.title = fullDt;

    const senderSpan = document.createElement('span');
    senderSpan.className = 'msg-sender';
    senderSpan.textContent = `${senderLabel}: `;

    const card = document.createElement('div');
    card.className = 'ttm-chat-media-card';

    if (manifest.previewBlurDataUrl && manifest.kind === 'photo') {
      const thumb = document.createElement('img');
      thumb.className = manifest.viewOnce
        ? 'ttm-media-vault-thumb is-blurred'
        : 'ttm-media-vault-thumb';
      thumb.src = manifest.previewBlurDataUrl;
      thumb.alt = senderLabel;
      thumb.referrerPolicy = 'no-referrer';
      card.appendChild(thumb);
    }

    const body = document.createElement('div');
    body.className = 'ttm-chat-media-body';

    const kindLabel =
      manifest.kind === 'photo'
        ? t('media.modePhoto')
        : manifest.kind === 'audio'
          ? t('media.modeVoice')
          : t('media.modeClip');

    const titleEl = document.createElement('div');
    titleEl.className = 'ttm-chat-media-title';
    titleEl.textContent = kindLabel;

    const metaParts = [
      formatCaptureSourceLabel(manifest.captureSource),
      formatBytesCompact(manifest.totalBytes),
    ];
    if (manifest.durationMs && manifest.durationMs > 0) {
      metaParts.push(formatDurationClock(manifest.durationMs));
    }
    if (manifest.viewOnce) {
      metaParts.push(t('media.viewOnceTag'));
    }
    const prog = this.chatMediaTransferProgress.get(manifest.transferId);
    if (prog && prog.phase !== 'completed') {
      metaParts.push(
        prog.phase === 'fallback_relay'
          ? t('media.phaseFallbackRelay')
          : prog.phase === 'failed'
            ? t('media.phaseFailed')
            : t('media.phaseSending', { percent: prog.percent || 0 })
      );
    }

    const metaEl = document.createElement('div');
    metaEl.className = 'ttm-chat-media-meta';
    metaEl.textContent = metaParts.join(' · ');

    body.appendChild(titleEl);
    body.appendChild(metaEl);

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-chat-media-open-btn';
    openBtn.textContent =
      manifest.kind === 'audio' || manifest.kind === 'video'
        ? t('media.playBtn')
        : t('media.openBtn');
    openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openVaultMediaLightbox(manifest, senderLabel, true);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'ttm-msg-del';
    delBtn.textContent = '×';
    delBtn.title = t('media.deleteLocalBtn');
    delBtn.setAttribute('aria-label', t('media.deleteLocalBtn'));
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await this.events.onDeleteVaultMedia?.(manifest.transferId);
      this.removeVaultMedia(manifest.transferId);
    });

    card.appendChild(body);
    card.appendChild(openBtn);

    rowEl.appendChild(senderSpan);
    rowEl.appendChild(card);
    rowEl.appendChild(delBtn);

    if (isNew) {
      let insertBeforeNode: ChildNode | null = null;
      const children = this.msgListEl.children;
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i] as HTMLElement;
        const childCreatedAt = child.getAttribute('data-created-at');
        if (!childCreatedAt) continue;
        if (childCreatedAt > manifest.createdAt) {
          insertBeforeNode = child;
        } else {
          break;
        }
      }
      if (insertBeforeNode) {
        this.msgListEl.insertBefore(rowEl, insertBeforeNode);
        this.syncConversationTimeBoundaries();
      } else {
        this.msgListEl.appendChild(rowEl);
        this.syncConversationTimeBoundaries();
        this.scrollToBottom();
      }
    }
  }

  // ====================================================================
  // CAMADA 1: ENCONTROS & PRÁTICA (UI + CARTÃO DE MISSÃO + MODAL)
  // ====================================================================

  public updateActivities(activities: Activity[], _myUid?: string): void {
    this.activities = Array.isArray(activities) ? [...activities] : [];
    this.datingPanel?.updateActivities(this.activities);
    this.renderChatMissionCard();
    if (this.activeProfileTarget && this.publicProfileModalEl?.style.display === 'flex') {
      const myUid = this.currentSession?.userId || '';
      const isSelf = Boolean(myUid && this.activeProfileTarget.uid === myUid);
      const isLegacyTarget = isProtectedLegacyUid(this.activeProfileTarget.uid);
      this.renderProfileActivitySection(this.activeProfileTarget, isSelf, isLegacyTarget);
    }
  }

  private formatActivityTypeLabel(type: ActivityType): string {
    switch (type) {
      case 'coffee':
        return t('activities.typeCoffee');
      case 'walk':
        return t('activities.typeWalk');
      case 'culture':
        return t('activities.typeCulture');
      case 'debate':
        return t('activities.typeDebate');
      case 'interest':
      default:
        return t('activities.typeInterest');
    }
  }

  private formatActivityStatusLabel(status: Activity['status']): string {
    switch (status) {
      case 'open':
        return t('activities.statusOpen');
      case 'modified':
        return t('activities.statusModified');
      case 'confirmed':
        return t('activities.statusConfirmed');
      case 'completed':
        return t('activities.statusCompleted');
      case 'cancelled':
      default:
        return t('activities.statusCancelled');
    }
  }

  private toDatetimeLocalInputValue(ms: number): string {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  private buildActivityProposalModal(): void {
    this.activityModalEl = document.createElement('div');
    this.activityModalEl.id = 'ttm-activity-modal';
    this.activityModalEl.className = 'ttm-modal-backdrop';
    this.activityModalEl.setAttribute('role', 'dialog');
    this.activityModalEl.setAttribute('aria-modal', 'true');
    this.activityModalEl.style.display = 'none';
    this.activityModalEl.addEventListener('click', (e) => {
      if (e.target === this.activityModalEl) {
        this.closeActivityProposalModal();
      }
    });

    const box = document.createElement('div');
    box.className = 'ttm-modal-box ttm-activity-modal';

    this.activityModalTitleEl = document.createElement('h2');
    this.activityModalTitleEl.className = 'ttm-modal-title';
    this.activityModalTitleEl.textContent = t('activities.proposeTitle');

    this.activityModalFormEl = document.createElement('form');
    this.activityModalFormEl.className = 'ttm-form ttm-activity-form';

    const typeLabel = document.createElement('label');
    typeLabel.className = 'ttm-field-label';
    typeLabel.textContent = t('activities.typeLabel');
    this.activityTypeSelectEl = document.createElement('select');
    this.activityTypeSelectEl.className = 'ttm-input ttm-input-left';
    const typeOptions: Array<{ value: ActivityType; key: TranslationKey }> = [
      { value: 'coffee', key: 'activities.typeCoffee' },
      { value: 'walk', key: 'activities.typeWalk' },
      { value: 'culture', key: 'activities.typeCulture' },
      { value: 'debate', key: 'activities.typeDebate' },
      { value: 'interest', key: 'activities.typeInterest' },
    ];
    typeOptions.forEach((opt) => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = t(opt.key);
      this.activityTypeSelectEl.appendChild(o);
    });

    const descHead = document.createElement('div');
    descHead.className = 'ttm-activity-label-row';
    const descLabel = document.createElement('label');
    descLabel.className = 'ttm-field-label';
    descLabel.textContent = t('activities.descLabel');
    this.activityDescCountEl = document.createElement('span');
    this.activityDescCountEl.className = 'ttm-char-count';
    this.activityDescCountEl.textContent = `0/${ACTIVITY_DESCRIPTION_MAX_LENGTH}`;
    descHead.appendChild(descLabel);
    descHead.appendChild(this.activityDescCountEl);

    this.activityDescInputEl = document.createElement('input');
    this.activityDescInputEl.type = 'text';
    this.activityDescInputEl.className = 'ttm-input ttm-input-left';
    this.activityDescInputEl.maxLength = ACTIVITY_DESCRIPTION_MAX_LENGTH;
    this.activityDescInputEl.placeholder = t('activities.descPlaceholder');
    this.activityDescInputEl.required = true;
    this.activityDescInputEl.addEventListener('input', () => {
      this.activityDescCountEl.textContent = `${this.activityDescInputEl.value.length}/${ACTIVITY_DESCRIPTION_MAX_LENGTH}`;
    });

    const locRow = document.createElement('div');
    locRow.className = 'ttm-activity-grid-2';

    const cityWrap = document.createElement('div');
    cityWrap.className = 'ttm-activity-field';
    const cityLabel = document.createElement('label');
    cityLabel.className = 'ttm-field-label';
    cityLabel.textContent = t('activities.cityLabel');
    this.activityCityInputEl = document.createElement('input');
    this.activityCityInputEl.type = 'text';
    this.activityCityInputEl.className = 'ttm-input ttm-input-left';
    this.activityCityInputEl.maxLength = ACTIVITY_CITY_MAX_LENGTH;
    this.activityCityInputEl.placeholder = t('activities.cityPlaceholder');
    this.activityCityInputEl.required = true;
    cityWrap.appendChild(cityLabel);
    cityWrap.appendChild(this.activityCityInputEl);

    const spotWrap = document.createElement('div');
    spotWrap.className = 'ttm-activity-field';
    const spotLabel = document.createElement('label');
    spotLabel.className = 'ttm-field-label';
    spotLabel.textContent = t('activities.spotLabel');
    this.activitySpotInputEl = document.createElement('input');
    this.activitySpotInputEl.type = 'text';
    this.activitySpotInputEl.className = 'ttm-input ttm-input-left';
    this.activitySpotInputEl.maxLength = ACTIVITY_SPOT_MAX_LENGTH;
    this.activitySpotInputEl.placeholder = t('activities.spotPlaceholder');
    this.activitySpotInputEl.required = true;
    spotWrap.appendChild(spotLabel);
    spotWrap.appendChild(this.activitySpotInputEl);

    locRow.appendChild(cityWrap);
    locRow.appendChild(spotWrap);

    const timeRow = document.createElement('div');
    timeRow.className = 'ttm-activity-grid-2';

    const schedWrap = document.createElement('div');
    schedWrap.className = 'ttm-activity-field';
    const schedLabel = document.createElement('label');
    schedLabel.className = 'ttm-field-label';
    schedLabel.textContent = t('activities.scheduledAtLabel');
    this.activityScheduledInputEl = document.createElement('input');
    this.activityScheduledInputEl.type = 'datetime-local';
    this.activityScheduledInputEl.className = 'ttm-input ttm-input-left';
    this.activityScheduledInputEl.required = true;
    schedWrap.appendChild(schedLabel);
    schedWrap.appendChild(this.activityScheduledInputEl);

    const expWrap = document.createElement('div');
    expWrap.className = 'ttm-activity-field';
    const expLabel = document.createElement('label');
    expLabel.className = 'ttm-field-label';
    expLabel.textContent = t('activities.expiresLabel');
    this.activityExpirySelectEl = document.createElement('select');
    this.activityExpirySelectEl.className = 'ttm-input ttm-input-left';
    const expOpts: Array<{ value: ActivityExpiryPreset; key: TranslationKey }> = [
      { value: 'today', key: 'activities.expiryToday' },
      { value: 'tomorrow', key: 'activities.expiryTomorrow' },
      { value: 'weekend', key: 'activities.expiryWeekend' },
      { value: 'custom', key: 'activities.expiryCustom' },
    ];
    expOpts.forEach((opt) => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = t(opt.key);
      this.activityExpirySelectEl.appendChild(o);
    });
    this.activityExpirySelectEl.addEventListener('change', () => {
      this.activityCustomExpiryWrapEl.style.display =
        this.activityExpirySelectEl.value === 'custom' ? 'flex' : 'none';
    });
    expWrap.appendChild(expLabel);
    expWrap.appendChild(this.activityExpirySelectEl);

    timeRow.appendChild(schedWrap);
    timeRow.appendChild(expWrap);

    this.activityCustomExpiryWrapEl = document.createElement('div');
    this.activityCustomExpiryWrapEl.className = 'ttm-activity-field';
    this.activityCustomExpiryWrapEl.style.display = 'none';
    const customLabel = document.createElement('label');
    customLabel.className = 'ttm-field-label';
    customLabel.textContent = t('activities.customExpiryLabel');
    this.activityCustomExpiryInputEl = document.createElement('input');
    this.activityCustomExpiryInputEl.type = 'datetime-local';
    this.activityCustomExpiryInputEl.className = 'ttm-input ttm-input-left';
    this.activityCustomExpiryWrapEl.appendChild(customLabel);
    this.activityCustomExpiryWrapEl.appendChild(this.activityCustomExpiryInputEl);

    const privacyHint = document.createElement('div');
    privacyHint.className = 'ttm-field-hint';
    privacyHint.textContent = t('activities.noGpsHint');

    this.activityModalErrorEl = document.createElement('div');
    this.activityModalErrorEl.className = 'ttm-error';

    const btnRow = document.createElement('div');
    btnRow.className = 'ttm-modal-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ttm-btn ttm-btn-secondary';
    cancelBtn.textContent = t('common.cancel');
    cancelBtn.addEventListener('click', () => {
      this.closeActivityProposalModal();
    });

    this.activityModalSubmitBtnEl = document.createElement('button');
    this.activityModalSubmitBtnEl.type = 'submit';
    this.activityModalSubmitBtnEl.className = 'ttm-btn ttm-btn-primary';
    this.activityModalSubmitBtnEl.textContent = t('activities.submitProposalBtn');

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(this.activityModalSubmitBtnEl);

    this.activityModalFormEl.appendChild(typeLabel);
    this.activityModalFormEl.appendChild(this.activityTypeSelectEl);
    this.activityModalFormEl.appendChild(descHead);
    this.activityModalFormEl.appendChild(this.activityDescInputEl);
    this.activityModalFormEl.appendChild(locRow);
    this.activityModalFormEl.appendChild(timeRow);
    this.activityModalFormEl.appendChild(this.activityCustomExpiryWrapEl);
    this.activityModalFormEl.appendChild(privacyHint);
    this.activityModalFormEl.appendChild(this.activityModalErrorEl);
    this.activityModalFormEl.appendChild(btnRow);

    this.activityModalFormEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      await this.handleActivityModalSubmit();
    });

    box.appendChild(this.activityModalTitleEl);
    box.appendChild(this.activityModalFormEl);
    this.activityModalEl.appendChild(box);
  }

  public openActivityProposalModal(opts: {
    mode: 'create' | 'edit';
    activity?: Activity;
    peerUid?: string;
    conversationId?: string | null;
    matchId?: string | null;
    defaultCity?: string;
  }): void {
    if (!this.activityModalEl) return;
    this.activityModalState = opts;
    this.activityModalErrorEl.textContent = '';

    const defaultSchedMs = Date.now() + 2 * 60 * 60_000;
    const defaultCustomExpMs = Date.now() + 48 * 60 * 60_000;

    if (opts.mode === 'edit' && opts.activity) {
      const act = opts.activity;
      this.activityModalTitleEl.textContent = t('activities.editTitle');
      this.activityModalSubmitBtnEl.textContent = t('activities.saveEditBtn');
      this.activityTypeSelectEl.value = act.type;
      this.activityDescInputEl.value = act.description;
      this.activityCityInputEl.value = act.location.city;
      this.activitySpotInputEl.value = act.location.publicSpot;
      const schedMs = Math.max(Date.now() + 15 * 60_000, toActivityMillis(act.scheduledAt) || defaultSchedMs);
      this.activityScheduledInputEl.value = this.toDatetimeLocalInputValue(schedMs);
      this.activityExpirySelectEl.value = 'tomorrow';
      this.activityCustomExpiryInputEl.value = this.toDatetimeLocalInputValue(
        Math.max(defaultCustomExpMs, toActivityMillis(act.expiresAt) || defaultCustomExpMs)
      );
      this.activityCustomExpiryWrapEl.style.display = 'none';
    } else {
      this.activityModalTitleEl.textContent = t('activities.proposeTitle');
      this.activityModalSubmitBtnEl.textContent = t('activities.submitProposalBtn');
      this.activityTypeSelectEl.value = 'coffee';
      this.activityDescInputEl.value = '';
      this.activityCityInputEl.value = opts.defaultCity || '';
      this.activitySpotInputEl.value = '';
      this.activityScheduledInputEl.value = this.toDatetimeLocalInputValue(defaultSchedMs);
      this.activityExpirySelectEl.value = 'tomorrow';
      this.activityCustomExpiryInputEl.value = this.toDatetimeLocalInputValue(defaultCustomExpMs);
      this.activityCustomExpiryWrapEl.style.display = 'none';
    }

    this.activityDescCountEl.textContent = `${this.activityDescInputEl.value.length}/${ACTIVITY_DESCRIPTION_MAX_LENGTH}`;
    this.activityModalSubmitBtnEl.disabled = false;
    this.activityModalEl.style.display = 'flex';
  }

  public closeActivityProposalModal(): void {
    this.activityModalState = null;
    if (this.activityModalEl) {
      this.activityModalEl.style.display = 'none';
    }
  }

  private async handleActivityModalSubmit(): Promise<void> {
    const state = this.activityModalState;
    if (!state) return;

    this.activityModalErrorEl.textContent = '';
    const type = (this.activityTypeSelectEl.value as ActivityType) || 'coffee';
    const description = this.activityDescInputEl.value.trim();
    const city = this.activityCityInputEl.value.trim();
    const publicSpot = this.activitySpotInputEl.value.trim();
    const scheduledAtMs = new Date(this.activityScheduledInputEl.value).getTime();
    const expiryPreset = (this.activityExpirySelectEl.value as ActivityExpiryPreset) || 'tomorrow';
    const customExpiresAtMs =
      expiryPreset === 'custom'
        ? new Date(this.activityCustomExpiryInputEl.value).getTime()
        : undefined;

    if (!description || !city || !publicSpot) {
      this.activityModalErrorEl.textContent = t('activities.errMissingFields');
      return;
    }
    if (!Number.isFinite(scheduledAtMs) || scheduledAtMs <= Date.now() + 60_000) {
      this.activityModalErrorEl.textContent = t('activities.errInvalidScheduled');
      return;
    }
    if (expiryPreset === 'custom' && (!customExpiresAtMs || customExpiresAtMs <= Date.now())) {
      this.activityModalErrorEl.textContent = t('activities.errInvalidExpiry');
      return;
    }

    this.activityModalSubmitBtnEl.disabled = true;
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
      this.activityModalErrorEl.textContent = this.extractReadableError(err);
      this.activityModalSubmitBtnEl.disabled = false;
    }
  }

  private renderProfileActivitySection(
    target: ExplorableProfileTarget,
    isSelf: boolean,
    isLegacyTarget: boolean
  ): void {
    if (!this.profileActivityBoxEl) return;
    const myUid = this.currentSession?.userId || '';
    if (isSelf || isLegacyTarget || !myUid || !this.currentSession?.talk2tmId) {
      this.profileActivityBoxEl.style.display = 'none';
      this.profileActivityBoxEl.innerHTML = '';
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
    this.profileActivityBoxEl.innerHTML = '';

    const title = document.createElement('div');
    title.className = 'ttm-public-profile-note-label';
    title.textContent = t('activities.sectionHeading');
    this.profileActivityBoxEl.appendChild(title);

    if (existing) {
      const card = document.createElement('div');
      card.className = 'ttm-profile-activity-preview';

      const head = document.createElement('div');
      head.className = 'ttm-profile-activity-head';
      const typeChip = document.createElement('span');
      typeChip.className = 'ttm-mission-type-chip';
      typeChip.textContent = this.formatActivityTypeLabel(existing.type);
      const statusBadge = document.createElement('span');
      statusBadge.className = `ttm-mission-status-badge is-${existing.status}`;
      statusBadge.textContent = this.formatActivityStatusLabel(existing.status);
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
      this.profileActivityBoxEl.appendChild(card);
      this.profileActivityBoxEl.style.display = 'flex';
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
      this.profileActivityBoxEl.appendChild(proposeBtn);
      this.profileActivityBoxEl.style.display = 'flex';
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
      this.profileActivityBoxEl.appendChild(row);
      this.profileActivityBoxEl.style.display = 'flex';
      return;
    }

    this.profileActivityBoxEl.style.display = 'none';
  }

  private renderChatMissionCard(): void {
    if (!this.chatMissionCardEl) return;
    const myUid = this.currentSession?.userId || '';
    const convId = this.currentSession?.conversationId || '';
    if (!myUid || !convId || !this.currentSession?.talk2tmId || this.isChatBlocked) {
      this.chatMissionCardEl.style.display = 'none';
      this.chatMissionCardEl.innerHTML = '';
      return;
    }

    const act = findActiveActivityForConversation(
      this.activities,
      myUid,
      convId,
      this.currentChatPartnerUid || undefined,
      Date.now()
    );
    if (!act) {
      this.chatMissionCardEl.style.display = 'none';
      this.chatMissionCardEl.innerHTML = '';
      return;
    }

    this.chatMissionCardEl.innerHTML = '';
    this.chatMissionCardEl.style.display = 'flex';

    // Header: type + status + confirmations progress
    const header = document.createElement('div');
    header.className = 'ttm-mission-header';

    const leftTags = document.createElement('div');
    leftTags.className = 'ttm-mission-tags';

    const typeChip = document.createElement('span');
    typeChip.className = 'ttm-mission-type-chip';
    typeChip.textContent = this.formatActivityTypeLabel(act.type);

    const statusBadge = document.createElement('span');
    statusBadge.className = `ttm-mission-status-badge is-${act.status}`;
    statusBadge.textContent = this.formatActivityStatusLabel(act.status);

    leftTags.appendChild(typeChip);
    leftTags.appendChild(statusBadge);

    const acceptedCount = act.participantIds.filter((u) => act.confirmations[u] === 'accepted').length;
    const countChip = document.createElement('span');
    countChip.className = 'ttm-mission-confirm-count';
    countChip.textContent = t('activities.confirmationsCount', {
      accepted: acceptedCount,
      total: act.participantIds.length,
    });

    header.appendChild(leftTags);
    header.appendChild(countChip);

    // Body: description + publicSpot/city + scheduledAt
    const descEl = document.createElement('div');
    descEl.className = 'ttm-mission-desc';
    descEl.textContent = act.description;

    const metaEl = document.createElement('div');
    metaEl.className = 'ttm-mission-meta';
    metaEl.textContent = `${act.location.publicSpot}, ${act.location.city} · ${formatFullDateTime(act.scheduledAt)}`;

    this.chatMissionCardEl.appendChild(header);
    this.chatMissionCardEl.appendChild(descEl);
    this.chatMissionCardEl.appendChild(metaEl);

    // Actions row
    if (act.status === 'open' || act.status === 'modified' || act.status === 'confirmed') {
      const actionsRow = document.createElement('div');
      actionsRow.className = 'ttm-mission-actions';

      const myConf = act.confirmations[myUid];
      if ((act.status === 'open' || act.status === 'modified') && myConf !== 'accepted') {
        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
        confirmBtn.textContent = t('activities.confirmBtn');
        confirmBtn.addEventListener('click', async () => {
          confirmBtn.disabled = true;
          try {
            await this.events.onConfirmActivityProposal?.(act.activityId, 'accepted');
            this.showTemporaryNotice(t('activities.confirmedNotice'));
          } catch (err) {
            confirmBtn.disabled = false;
            this.showTemporaryNotice(this.extractReadableError(err));
          }
        });
        actionsRow.appendChild(confirmBtn);
      }

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'ttm-btn-mini';
      editBtn.textContent = t('activities.proposeEditBtn');
      editBtn.addEventListener('click', () => {
        this.openActivityProposalModal({ mode: 'edit', activity: act });
      });
      actionsRow.appendChild(editBtn);

      const isCancelConfirm = this.pendingCancelActivityId === act.activityId;
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = isCancelConfirm
        ? 'ttm-btn-mini ttm-btn-mini-danger is-confirming'
        : 'ttm-btn-mini ttm-btn-mini-danger';
      cancelBtn.textContent = isCancelConfirm
        ? t('activities.cancelConfirmBtn')
        : t('activities.cancelBtn');
      cancelBtn.addEventListener('click', async () => {
        if (this.pendingCancelActivityId !== act.activityId) {
          this.pendingCancelActivityId = act.activityId;
          if (this.pendingCancelActivityTimerId) clearTimeout(this.pendingCancelActivityTimerId);
          this.pendingCancelActivityTimerId = setTimeout(() => {
            if (this.pendingCancelActivityId === act.activityId) {
              this.pendingCancelActivityId = null;
              this.renderChatMissionCard();
            }
          }, 4000);
          this.renderChatMissionCard();
          return;
        }
        if (this.pendingCancelActivityTimerId) {
          clearTimeout(this.pendingCancelActivityTimerId);
          this.pendingCancelActivityTimerId = null;
        }
        this.pendingCancelActivityId = null;
        cancelBtn.disabled = true;
        try {
          await this.events.onCancelActivityProposal?.(act.activityId);
          this.showTemporaryNotice(t('activities.cancelledNotice'));
        } catch (err) {
          cancelBtn.disabled = false;
          this.showTemporaryNotice(this.extractReadableError(err));
        }
      });
      actionsRow.appendChild(cancelBtn);

      this.chatMissionCardEl.appendChild(actionsRow);
    }

    // Check-in presencial (apenas quando status == 'confirmed')
    if (act.status === 'confirmed') {
      const checkInRow = document.createElement('div');
      checkInRow.className = 'ttm-mission-checkin-row';

      if (act.creatorId === myUid) {
        const localCode = getLocalActivityCheckInCode(myUid, act.activityId);
        const peerVerified = act.checkIn.verifiedBy.some((u) => u !== myUid);

        const codeInfo = document.createElement('div');
        codeInfo.className = 'ttm-mission-checkin-creator';

        const codeLabel = document.createElement('span');
        codeLabel.className = 'ttm-mission-checkin-label';
        codeLabel.textContent = localCode
          ? t('activities.creatorCodeLabel', { code: formatActivityCodeForDisplay(localCode) })
          : t('activities.creatorCodeMissing');

        codeInfo.appendChild(codeLabel);

        if (localCode) {
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'ttm-btn-mini';
          copyBtn.textContent = t('activities.copyCodeBtn');
          copyBtn.addEventListener('click', () => {
            if (typeof navigator !== 'undefined' && navigator.clipboard) {
              void navigator.clipboard.writeText(localCode).then(() => {
                this.showTemporaryNotice(t('activities.codeCopiedNotice'));
              }).catch(() => {});
            }
          });
          codeInfo.appendChild(copyBtn);
        }

        const statusNote = document.createElement('span');
        statusNote.className = peerVerified
          ? 'ttm-mission-verified-tag is-verified'
          : 'ttm-mission-verified-tag';
        statusNote.textContent = peerVerified
          ? t('activities.peerCheckedInLabel')
          : t('activities.awaitingPeerCheckInLabel');

        checkInRow.appendChild(codeInfo);
        checkInRow.appendChild(statusNote);
      } else {
        const amVerified = act.checkIn.verifiedBy.includes(myUid);
        if (amVerified) {
          const doneTag = document.createElement('div');
          doneTag.className = 'ttm-mission-verified-tag is-verified';
          doneTag.textContent = t('activities.selfCheckedInLabel');
          checkInRow.appendChild(doneTag);
        } else {
          const inputWrap = document.createElement('div');
          inputWrap.className = 'ttm-mission-checkin-form';
          const codeInput = document.createElement('input');
          codeInput.type = 'text';
          codeInput.className = 'ttm-input ttm-input-left ttm-mission-code-input';
          codeInput.placeholder = t('activities.enterCodePlaceholder');
          codeInput.maxLength = 20;
          codeInput.autocomplete = 'off';

          const verifyBtn = document.createElement('button');
          verifyBtn.type = 'button';
          verifyBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
          verifyBtn.textContent = t('activities.verifyCheckInBtn');

          const errEl = document.createElement('div');
          errEl.className = 'ttm-mission-checkin-err';

          verifyBtn.addEventListener('click', async () => {
            errEl.textContent = '';
            const raw = codeInput.value.trim();
            if (!raw) {
              errEl.textContent = t('activities.errInvalidCheckInCode');
              return;
            }
            verifyBtn.disabled = true;
            try {
              await this.events.onVerifyActivityCheckIn?.(act.activityId, raw);
              this.showTemporaryNotice(t('activities.checkInVerifiedNotice'));
            } catch (err) {
              verifyBtn.disabled = false;
              const msg = err instanceof Error ? err.message : '';
              if (msg.startsWith('activity/checkin-cooldown:')) {
                const secs = msg.split(':')[1] || '60';
                errEl.textContent = t('activities.errCheckInCooldown', { seconds: secs });
              } else if (msg === 'activity/checkin-invalid-code') {
                errEl.textContent = t('activities.errInvalidCheckInCode');
              } else {
                errEl.textContent = this.extractReadableError(err);
              }
            }
          });

          inputWrap.appendChild(codeInput);
          inputWrap.appendChild(verifyBtn);
          checkInRow.appendChild(inputWrap);
          checkInRow.appendChild(errEl);
        }
      }

      this.chatMissionCardEl.appendChild(checkInRow);
    }

    // Feedback privado pós-encontro (`now >= scheduledAt`)
    if (isActivityFeedbackPendingForUser(act, myUid, Date.now())) {
      const fbRow = document.createElement('div');
      fbRow.className = 'ttm-mission-feedback-row';

      const fbTitle = document.createElement('div');
      fbTitle.className = 'ttm-mission-feedback-title';
      fbTitle.textContent = t('activities.feedbackPrompt');

      const fbChecks = document.createElement('div');
      fbChecks.className = 'ttm-mission-feedback-checks';

      const attendedLabel = document.createElement('label');
      attendedLabel.className = 'ttm-mission-fb-toggle';
      const attendedCheck = document.createElement('input');
      attendedCheck.type = 'checkbox';
      attendedCheck.checked = true;
      const attendedText = document.createElement('span');
      attendedText.textContent = t('activities.feedbackAttended');
      attendedLabel.appendChild(attendedCheck);
      attendedLabel.appendChild(attendedText);

      const alignedLabel = document.createElement('label');
      alignedLabel.className = 'ttm-mission-fb-toggle';
      const alignedCheck = document.createElement('input');
      alignedCheck.type = 'checkbox';
      alignedCheck.checked = true;
      const alignedText = document.createElement('span');
      alignedText.textContent = t('activities.feedbackAligned');
      alignedLabel.appendChild(alignedCheck);
      alignedLabel.appendChild(alignedText);

      const saveFbBtn = document.createElement('button');
      saveFbBtn.type = 'button';
      saveFbBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
      saveFbBtn.textContent = t('activities.feedbackSaveBtn');
      saveFbBtn.addEventListener('click', async () => {
        saveFbBtn.disabled = true;
        try {
          await this.events.onSubmitActivityPrivateFeedback?.(act.activityId, {
            attended: attendedCheck.checked,
            aligned: alignedCheck.checked,
          });
          this.showTemporaryNotice(t('activities.feedbackSavedNotice'));
          this.renderChatMissionCard();
        } catch (err) {
          saveFbBtn.disabled = false;
          this.showTemporaryNotice(this.extractReadableError(err));
        }
      });

      fbChecks.appendChild(attendedLabel);
      fbChecks.appendChild(alignedLabel);
      fbChecks.appendChild(saveFbBtn);

      fbRow.appendChild(fbTitle);
      fbRow.appendChild(fbChecks);
      this.chatMissionCardEl.appendChild(fbRow);
    }
  }
}
