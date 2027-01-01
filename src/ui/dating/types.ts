import type {
  Activity,
  DatingDiscoveryFilters,
  DatingDiscoveryResult,
  DatingEvaluationDecision,
  DatingGender,
  DatingIntent,
  DatingInterestTag,
  DatingLikeResult,
  DatingMatch,
  DatingMoodTag,
  DatingProfile,
  DatingProfileInput,
  DatingProfilePrompt,
  PendingPhotoUploadRecord,
  PublicDirectoryEntry,
} from '../../types';
import type { StorageAvailabilityResult } from '../../media/photo';
import type { VaultManifestRecord } from '../../media/engine';

export interface UnifiedDiscoveryItem {
  uid: string;
  talk2tmId?: string;
  displayName: string;
  username?: string;
  age?: number;
  gender?: DatingGender;
  countryCode?: string;
  city?: string;
  intent?: DatingIntent;
  bio?: string;
  interests?: DatingInterestTag[];
  prompts?: DatingProfilePrompt[];
  moodTag?: DatingMoodTag | null;
  moodExpiresAt?: string | null;
  publicNote?: string;
  photoUrl?: string | null;
  updatedAt?: string;
  recentActivityLabel?: string;
  contextLine?: string;
  source: 'dating' | 'people';
  datingCandidate?: DatingProfile;
  directoryEntry?: PublicDirectoryEntry;
}

export interface DatingPanelCallbacks {
  onLoadWorkspace?: () => Promise<{
    profile: DatingProfile | null;
    filters: DatingDiscoveryFilters;
    discovery: DatingDiscoveryResult | null;
    matches?: DatingMatch[];
    pendingPhotoUpload?: PendingPhotoUploadRecord | null;
    storageHealth?: StorageAvailabilityResult | null;
  }>;
  onProbeStorage?: (opts?: { forceRefresh?: boolean }) => Promise<StorageAvailabilityResult | null>;
  onSaveProfile?: (
    input: DatingProfileInput,
    existingProfile?: DatingProfile | null
  ) => Promise<{
    profile: DatingProfile;
    discovery: DatingDiscoveryResult | null;
    pendingOfflineSync?: boolean;
  }>;
  onSetVisibility?: (opts: { discoverable?: boolean; paused?: boolean }) => Promise<DatingProfile>;
  onDiscover?: (
    filters: DatingDiscoveryFilters,
    cursorUpdatedAt?: string
  ) => Promise<DatingDiscoveryResult>;
  onEvaluate?: (targetUid: string, decision: DatingEvaluationDecision) => Promise<void>;
  onLike?: (candidate: DatingProfile) => Promise<DatingLikeResult>;
  onOpenMatchChat?: (match: DatingMatch) => Promise<void>;
  onPrefillMatchIcebreaker?: (match: DatingMatch, draftText: string) => Promise<void>;
  onUnmatch?: (matchId: string) => Promise<void>;
  onMarkMatchSeen?: (match: DatingMatch) => Promise<void>;
  onReportCandidate?: (candidate: DatingProfile) => void;
  onReportMatch?: (match: DatingMatch) => void;
  onBlockUser?: (targetUid: string, targetName: string) => Promise<void>;
  onUploadPhoto?: (params: {
    blob: Blob;
    blurDataUrl?: string | null;
    existingProfile?: DatingProfile | null;
    expectedGeneration?: number;
    onProgress?: (percent: number) => void;
  }) => Promise<DatingProfile>;
  onRemovePhoto?: () => Promise<DatingProfile>;
  onSelfPhotoChanged?: (uid: string, photoUrl: string | null) => void;
  onShareInvite?: () => void;
  onInspectDiscoveryItem?: (item: UnifiedDiscoveryItem) => void;
  onLoadMoreDirectory?: () => Promise<void> | void;
  onInspectMatchPartner?: (match: DatingMatch) => void;
  onOpenActivityChat?: (activity: Activity) => Promise<void> | void;
  onConfirmActivity?: (activityId: string) => Promise<void>;
  onProposeActivityForMatch?: (match: DatingMatch) => void;
  onRequestVoiceIntroForMatch?: (match: DatingMatch) => Promise<void> | void;
  onOpenActivitiesHub?: () => void;
  onLoadOwnProfileIntro?: () => Promise<VaultManifestRecord | null>;
  onRecordOwnProfileIntro?: (kind: 'audio' | 'video') => void;
  onPlayOwnProfileIntro?: (manifest: VaultManifestRecord) => void;
  onDeleteOwnProfileIntro?: () => Promise<void>;
}

export interface DatingPanelDomRefs {
  discoveryWrapEl: HTMLElement;
  topBarEl: HTMLElement;
  quotaWrapEl: HTMLElement;
  quotaSegmentsEl: HTMLElement;
  quotaSegmentBars: HTMLElement[];
  quotaEl: HTMLElement;
  quotaHintEl: HTMLElement;
  filtersToggleBtn: HTMLButtonElement;
  filtersToggleLabelEl: HTMLSpanElement;
  profileBtn: HTMLButtonElement;
  profileBtnLabelEl: HTMLSpanElement;
  statusBannerEl: HTMLElement;
  statusBannerTextEl: HTMLElement;
  reactivateBtn: HTMLButtonElement;
  reviewBannerEl: HTMLElement;
  reviewBannerTextEl: HTMLElement;
  reviewExitBtn: HTMLButtonElement;
  discoveryPhotoBannerEl: HTMLElement;
  discoveryPhotoBannerTextEl: HTMLElement;
  discoveryPhotoRetryBtn: HTMLButtonElement;
  discoveryPhotoDiscardBtn: HTMLButtonElement;
  discoveryPhotoDismissBtn: HTMLButtonElement;
  hubActivitiesHighlightEl: HTMLElement;
  hubActivitiesHighlightTitleEl: HTMLElement;
  hubActivitiesHighlightDescEl: HTMLElement;
  hubActivitiesHighlightBtn: HTMLButtonElement;
  matchBannerCardEl: HTMLElement;
  matchAvatarsEl: HTMLElement;
  matchBannerTitleEl: HTMLElement;
  matchBannerDescEl: HTMLElement;
  matchOpenChatBtn: HTMLButtonElement;
  matchOpenChatLabelEl: HTMLSpanElement;
  matchContinueBtn: HTMLButtonElement;
  filtersCardEl: HTMLElement;
  filterCloseBtn: HTMLButtonElement;
  filterTitleEl: HTMLElement;
  filterMinAgeLabelEl: HTMLElement;
  filterMinAgeInput: HTMLInputElement;
  filterMaxAgeLabelEl: HTMLElement;
  filterMaxAgeInput: HTMLInputElement;
  filterSeekingLabelEl: HTMLElement;
  filterSeekingSelect: HTMLSelectElement;
  filterCountryLabelEl: HTMLElement;
  filterCountrySelect: HTMLSelectElement;
  filterCityInput: HTMLInputElement;
  filterApplyBtn: HTMLButtonElement;
  discoverGridEl: HTMLElement;
  directorySectionEl: HTMLElement;
  directorySectionTitleEl: HTMLElement;
  directoryToggleBtn: HTMLButtonElement;
  directoryBodyEl: HTMLElement;
  directoryListEl: HTMLElement;
  loadMoreDirBtnEl: HTMLButtonElement;
  emptyCardEl: HTMLElement;
  emptyKickerEl: HTMLElement;
  emptyTitleEl: HTMLElement;
  emptyDescEl: HTMLElement;
  emptyActionsEl: HTMLElement;
  widenFiltersBtn: HTMLButtonElement;
  reviewPassedBtn: HTMLButtonElement;
  refreshBtn: HTMLButtonElement;
  discoveryFeedbackEl: HTMLElement;
  matchesCardEl: HTMLElement;
  matchesTitleEl: HTMLElement;
  matchesHintEl: HTMLElement;
  matchesListEl: HTMLElement;
  activitiesBoxEl: HTMLElement;
  activitiesHeadEl: HTMLElement;
  activitiesTitleEl: HTMLElement;
  activitiesListEl: HTMLElement;
  profileWrapEl: HTMLElement;
  profileBackBtn: HTMLButtonElement;
  profileTitleEl: HTMLElement;
  profileHintEl: HTMLElement;
  profileFormEl: HTMLFormElement;
  qualityCardEl: HTMLElement;
  qualityTitleEl: HTMLElement;
  qualityScoreEl: HTMLElement;
  qualityProgressTrackEl: HTMLElement;
  qualityProgressBarEl: HTMLElement;
  qualityHintEl: HTMLElement;
  qualityListEl: HTMLElement;
  nameLabelEl: HTMLElement;
  nameInput: HTMLInputElement;
  ageLabelEl: HTMLElement;
  ageInput: HTMLInputElement;
  genderLabelEl: HTMLElement;
  genderSelect: HTMLSelectElement;
  seekingLabelEl: HTMLElement;
  seekingSelect: HTMLSelectElement;
  countryLabelEl: HTMLElement;
  countrySelect: HTMLSelectElement;
  cityLabelEl: HTMLElement;
  cityInput: HTMLInputElement;
  intentLabelEl: HTMLElement;
  intentSelect: HTMLSelectElement;
  moodLabelEl: HTMLElement;
  moodHintEl: HTMLElement;
  moodGridEl: HTMLElement;
  bioLabelEl: HTMLElement;
  bioCounterEl: HTMLElement;
  bioTextarea: HTMLTextAreaElement;
  interestsLabelEl: HTMLElement;
  interestsCounterEl: HTMLElement;
  interestsHintEl: HTMLElement;
  interestsGridEl: HTMLElement;
  promptsLabelEl: HTMLElement;
  promptsCounterEl: HTMLElement;
  promptsHintEl: HTMLElement;
  promptsListEl: HTMLElement;
  promptAddBtn: HTMLButtonElement;
  photoLabelEl: HTMLElement;
  photoPreviewImgEl: HTMLImageElement;
  photoPlaceholderEl: HTMLElement;
  photoFileInput: HTMLInputElement;
  photoChooseBtn: HTMLButtonElement;
  photoRetryBtn: HTMLButtonElement;
  photoDiscardLocalBtn: HTMLButtonElement;
  photoRemoveBtn: HTMLButtonElement;
  photoStatusEl: HTMLElement;
  photoHintEl: HTMLElement;
  microIntroColEl: HTMLElement;
  microIntroTitleEl: HTMLElement;
  microIntroStatusEl: HTMLElement;
  microIntroHintEl: HTMLElement;
  microIntroRecordAudioBtn: HTMLButtonElement;
  microIntroRecordVideoBtn: HTMLButtonElement;
  microIntroPlayBtn: HTMLButtonElement;
  microIntroRemoveBtn: HTMLButtonElement;
  visibilityGroupEl: HTMLElement;
  discoverableCheckbox: HTMLInputElement;
  discoverableLabelEl: HTMLElement;
  pausedCheckbox: HTMLInputElement;
  pausedLabelEl: HTMLElement;
  adultCheckbox: HTMLInputElement;
  adultLabelEl: HTMLElement;
  termsCheckbox: HTMLInputElement;
  termsLabelEl: HTMLElement;
  termsToggleBtn: HTMLButtonElement;
  termsSummaryEl: HTMLElement;
  profileFeedbackEl: HTMLElement;
  saveProfileBtn: HTMLButtonElement;
  cancelEditBtn: HTMLButtonElement;
}
