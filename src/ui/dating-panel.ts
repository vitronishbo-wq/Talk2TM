import {
  bumpDatingPhotoGeneration,
  cacheCandidatePhotoUrl,
  computeDatingRecentActivity,
  DATING_BIO_MAX_LENGTH,
  DATING_CITY_MAX_LENGTH,
  DATING_DAILY_DISCOVERY_LIMIT,
  DATING_MAX_AGE,
  DATING_MIN_AGE,
  filterActiveDatingMatches,
  getCachedCandidatePhotoUrl,
  getDatingMatchPartner,
  getDatingPhotoGeneration,
  getPassedCandidateHistoryCount,
  inspectActiveDatingFilters,
  isConfirmedNonHumanAccount,
  loadPassedCandidatesForReview,
  normalizeCandidatePhotoUrl,
  removePassedCandidateSnapshot,
  sanitizeVisibleDatingBio,
  savePassedCandidateSnapshot,
  shouldDisplayCandidatePhoto,
  validateDatingFilters,
  validateDatingProfileInput,
} from '../dating';
import { isProtectedLegacyUid } from '../identity';
import {
  compressImageToDatingWebP,
  DatingPhotoError,
  isStorageActivationErrorCode,
  isStorageProvenUnavailable,
  probeFirebaseStorageAvailability,
  reconcilePendingPhotoOnSessionStart,
  type StorageAvailabilityResult,
} from '../media/photo';
import {
  clearPendingPhotoUpload,
  getPendingPhotoUpload,
  pendingPhotoRecordToBlob,
  savePendingPhotoUpload,
} from '../storage/indexeddb';
import { t } from '../i18n';
import {
  Activity,
  DatingDiscoveryFilters,
  DatingDiscoveryResult,
  DatingEvaluationDecision,
  DatingGender,
  DatingIntent,
  DatingLikeResult,
  DatingMatch,
  DatingProfile,
  DatingProfileInput,
  DatingSeeking,
  PendingPhotoUploadRecord,
  PublicDirectoryEntry,
  UserSession,
} from '../types';
import {
  countMutualCheckInsForPeer,
  filterVisibleActivitiesForUser,
  hasVerifiedPresenceBadge,
  toActivityMillis,
} from '../activities';
import {
  detectMediaEngineCapabilities,
  VaultManifestRecord,
} from '../media/engine';
import { formatFullDateTime } from '../utils/sanitize';
import { detectSuggestedCountry, getCountryByIso, getCountryDisplayName, PHONE_COUNTRIES } from '../utils/phone';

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
  publicNote?: string;
  photoUrl?: string | null;
  updatedAt?: string;
  recentActivityLabel?: string;
  contextLine?: string;
  source: 'dating' | 'people';
  datingCandidate?: DatingProfile;
  directoryEntry?: PublicDirectoryEntry;
}

function computeMonogramInitials(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function computeAvatarToneIndex(seed: string): number {
  let sum = 0;
  for (let i = 0; i < seed.length; i++) {
    sum = (sum + seed.charCodeAt(i) * (i + 1)) % 997;
  }
  return sum % 5;
}

export function createMonogramAvatar(
  name: string,
  seed: string,
  size: 'sm' | 'md' | 'lg' | 'xl' = 'md',
  photoUrl?: string
): HTMLElement {
  const tone = computeAvatarToneIndex(seed || name || 'talk2tm');
  const el = document.createElement('div');
  el.className = `ttm-avatar-circle ttm-avatar-${size} ttm-tone-${tone}`;

  const initialsSpan = document.createElement('span');
  initialsSpan.className = 'ttm-avatar-initials';
  initialsSpan.textContent = computeMonogramInitials(name);
  el.appendChild(initialsSpan);

  const isAllowedPhotoUrl = Boolean(
    photoUrl &&
      (/^https:\/\//i.test(photoUrl) ||
        /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/i.test(photoUrl))
  );
  if (isAllowedPhotoUrl && photoUrl) {
    const img = document.createElement('img');
    img.className = 'ttm-avatar-img';
    img.src = photoUrl;
    img.alt = name || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      img.remove();
    });
    el.appendChild(img);
  }

  return el;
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
  onOpenActivitiesHub?: () => void;
  onLoadOwnProfileIntro?: () => Promise<VaultManifestRecord | null>;
  onRecordOwnProfileIntro?: (kind: 'audio' | 'video') => void;
  onPlayOwnProfileIntro?: (manifest: VaultManifestRecord) => void;
  onDeleteOwnProfileIntro?: () => Promise<void>;
}

export class DatingPanel {
  public readonly rootEl: HTMLElement;
  private callbacks: DatingPanelCallbacks;

  private activeUid: string | null = null;
  private selfDisplayName = '';
  private subViewMode: 'discover' | 'matches' = 'discover';
  private currentProfile: DatingProfile | null = null;
  private currentFilters: DatingDiscoveryFilters = validateDatingFilters({});
  private queue: DatingProfile[] = [];
  private directoryEntries: PublicDirectoryEntry[] = [];
  private directoryHasMore = false;
  private unifiedItems: UnifiedDiscoveryItem[] = [];
  private usedToday = 0;
  private remainingToday = DATING_DAILY_DISCOVERY_LIMIT;
  private nextCursor?: string;
  private isLoading = false;
  private isEditingProfile = false;
  private showFilters = false;
  private lastError = '';
  private matches: DatingMatch[] = [];
  private activities: Activity[] = [];
  private celebratingMatch: DatingMatch | null = null;
  private pendingUnmatchId: string | null = null;
  private pendingUnmatchTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingBlockCandidateUid: string | null = null;
  private pendingBlockMatchId: string | null = null;
  private pendingBlockTimer: ReturnType<typeof setTimeout> | null = null;
  private openMatchMenuId: string | null = null;
  private autoCelebratedMatchIds: Set<string> = new Set();
  private stagedPhotoRecord: PendingPhotoUploadRecord | null = null;
  private storageHealth: StorageAvailabilityResult | null = null;
  private showPendingPhotoBannerInDiscover = true;
  private isCheckingStorageService = false;
  private pendingDiscardConfirm = false;
  private pendingDiscardTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingRemovePhotoConfirm = false;
  private pendingRemovePhotoTimer: ReturnType<typeof setTimeout> | null = null;
  private photoUploadProgressPct: number | null = null;
  private photoJustSentKb: number | null = null;
  private isPhotoProcessing = false;
  private activeDiscoveryRequestId = 0;
  private inFlightLoadUid: string | null = null;
  private inFlightLoadPromise: Promise<void> | null = null;
  private lastLoadSuccessUid: string | null = null;
  private lastLoadSuccessAt = 0;
  private brokenPhotoUids = new Set<string>();
  private showPublicDirectory = false;
  private ownMicroIntroManifest: VaultManifestRecord | null = null;
  private microIntroSupported = true;

  private isReviewingPassed = false;

  // Discovery elements
  private discoveryWrapEl!: HTMLElement;
  private topBarEl!: HTMLElement;
  private quotaWrapEl!: HTMLElement;
  private quotaSegmentsEl!: HTMLElement;
  private quotaSegmentBars: HTMLElement[] = [];
  private quotaEl!: HTMLElement;
  private quotaHintEl!: HTMLElement;
  private filtersToggleBtn!: HTMLButtonElement;
  private filtersToggleLabelEl!: HTMLSpanElement;
  private profileBtn!: HTMLButtonElement;
  private profileBtnLabelEl!: HTMLSpanElement;
  private statusBannerEl!: HTMLElement;
  private statusBannerTextEl!: HTMLElement;
  private reactivateBtn!: HTMLButtonElement;
  private reviewBannerEl!: HTMLElement;
  private reviewBannerTextEl!: HTMLElement;
  private reviewExitBtn!: HTMLButtonElement;
  private discoveryPhotoBannerEl!: HTMLElement;
  private discoveryPhotoBannerTextEl!: HTMLElement;
  private discoveryPhotoRetryBtn!: HTMLButtonElement;
  private discoveryPhotoDiscardBtn!: HTMLButtonElement;
  private discoveryPhotoDismissBtn!: HTMLButtonElement;
  private hubActivitiesHighlightEl!: HTMLElement;
  private hubActivitiesHighlightTitleEl!: HTMLElement;
  private hubActivitiesHighlightDescEl!: HTMLElement;
  private hubActivitiesHighlightBtn!: HTMLButtonElement;

  private matchBannerCardEl!: HTMLElement;
  private matchAvatarsEl!: HTMLElement;
  private matchBannerTitleEl!: HTMLElement;
  private matchBannerDescEl!: HTMLElement;
  private matchOpenChatBtn!: HTMLButtonElement;
  private matchOpenChatLabelEl!: HTMLSpanElement;
  private matchContinueBtn!: HTMLButtonElement;

  private filtersCardEl!: HTMLElement;
  private filterCloseBtn!: HTMLButtonElement;
  private filterTitleEl!: HTMLElement;
  private filterMinAgeLabelEl!: HTMLElement;
  private filterMinAgeInput!: HTMLInputElement;
  private filterMaxAgeLabelEl!: HTMLElement;
  private filterMaxAgeInput!: HTMLInputElement;
  private filterSeekingLabelEl!: HTMLElement;
  private filterSeekingSelect!: HTMLSelectElement;
  private filterCountryLabelEl!: HTMLElement;
  private filterCountrySelect!: HTMLSelectElement;
  private filterCityInput!: HTMLInputElement;
  private filterApplyBtn!: HTMLButtonElement;

  private discoverGridEl!: HTMLElement;
  private directorySectionEl!: HTMLElement;
  private directorySectionTitleEl!: HTMLElement;
  private directoryToggleBtn!: HTMLButtonElement;
  private directoryBodyEl!: HTMLElement;
  private directoryListEl!: HTMLElement;
  private loadMoreDirBtnEl!: HTMLButtonElement;

  private emptyCardEl!: HTMLElement;
  private emptyKickerEl!: HTMLElement;
  private emptyTitleEl!: HTMLElement;
  private emptyDescEl!: HTMLElement;
  private emptyActionsEl!: HTMLElement;
  private widenFiltersBtn!: HTMLButtonElement;
  private reviewPassedBtn!: HTMLButtonElement;
  private refreshBtn!: HTMLButtonElement;
  private discoveryFeedbackEl!: HTMLElement;

  private matchesCardEl!: HTMLElement;
  private matchesTitleEl!: HTMLElement;
  private matchesHintEl!: HTMLElement;
  private matchesListEl!: HTMLElement;
  private activitiesBoxEl!: HTMLElement;
  private activitiesHeadEl!: HTMLElement;
  private activitiesTitleEl!: HTMLElement;
  private activitiesListEl!: HTMLElement;

  // Profile / Setup elements
  private profileWrapEl!: HTMLElement;
  private profileBackBtn!: HTMLButtonElement;
  private profileTitleEl!: HTMLElement;
  private profileHintEl!: HTMLElement;
  private profileFormEl!: HTMLFormElement;
  private nameLabelEl!: HTMLElement;
  private nameInput!: HTMLInputElement;
  private ageLabelEl!: HTMLElement;
  private ageInput!: HTMLInputElement;
  private genderLabelEl!: HTMLElement;
  private genderSelect!: HTMLSelectElement;
  private seekingLabelEl!: HTMLElement;
  private seekingSelect!: HTMLSelectElement;
  private countryLabelEl!: HTMLElement;
  private countrySelect!: HTMLSelectElement;
  private cityLabelEl!: HTMLElement;
  private cityInput!: HTMLInputElement;
  private intentLabelEl!: HTMLElement;
  private intentSelect!: HTMLSelectElement;
  private bioLabelEl!: HTMLElement;
  private bioCounterEl!: HTMLElement;
  private bioTextarea!: HTMLTextAreaElement;
  private photoLabelEl!: HTMLElement;
  private photoPreviewImgEl!: HTMLImageElement;
  private photoPlaceholderEl!: HTMLElement;
  private photoFileInput!: HTMLInputElement;
  private photoChooseBtn!: HTMLButtonElement;
  private photoRetryBtn!: HTMLButtonElement;
  private photoDiscardLocalBtn!: HTMLButtonElement;
  private photoRemoveBtn!: HTMLButtonElement;
  private photoStatusEl!: HTMLElement;
  private photoHintEl!: HTMLElement;
  private microIntroColEl!: HTMLElement;
  private microIntroTitleEl!: HTMLElement;
  private microIntroStatusEl!: HTMLElement;
  private microIntroHintEl!: HTMLElement;
  private microIntroRecordAudioBtn!: HTMLButtonElement;
  private microIntroRecordVideoBtn!: HTMLButtonElement;
  private microIntroPlayBtn!: HTMLButtonElement;
  private microIntroRemoveBtn!: HTMLButtonElement;
  private visibilityGroupEl!: HTMLElement;
  private discoverableCheckbox!: HTMLInputElement;
  private discoverableLabelEl!: HTMLElement;
  private pausedCheckbox!: HTMLInputElement;
  private pausedLabelEl!: HTMLElement;
  private adultCheckbox!: HTMLInputElement;
  private adultLabelEl!: HTMLElement;
  private termsCheckbox!: HTMLInputElement;
  private termsLabelEl!: HTMLElement;
  private termsToggleBtn!: HTMLButtonElement;
  private termsSummaryEl!: HTMLElement;
  private profileFeedbackEl!: HTMLElement;
  private saveProfileBtn!: HTMLButtonElement;
  private cancelEditBtn!: HTMLButtonElement;

  constructor(callbacks: DatingPanelCallbacks) {
    this.callbacks = callbacks;
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'ttm-dating-root';
    this.buildDom();
    if (typeof document !== 'undefined') {
      document.addEventListener('click', (e) => {
        if (!this.openMatchMenuId) return;
        const target = e.target as HTMLElement | null;
        if (target && !target.closest('.ttm-more-wrap')) {
          this.openMatchMenuId = null;
          this.renderMatchesList();
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.openMatchMenuId) {
          this.openMatchMenuId = null;
          this.renderMatchesList();
        }
      });
    }
  }

  public ensureDiscoverImmediateDefaults(_uid?: string): 'discover' {
    this.subViewMode = 'discover';
    this.isEditingProfile = false;
    this.showFilters = false;
    this.filtersToggleBtn?.classList.remove('is-active');
    if (this.filtersCardEl) {
      this.filtersCardEl.style.display = 'none';
    }
    return 'discover';
  }

  public getDirectoryEntries(): PublicDirectoryEntry[] {
    return this.directoryEntries;
  }

  public setDirectoryEntries(entries: PublicDirectoryEntry[], hasMore = false): void {
    this.directoryEntries = Array.isArray(entries) ? [...entries] : [];
    this.directoryHasMore = Boolean(hasMore);
    this.rebuildUnifiedDiscovery();
    if (this.subViewMode === 'discover' && !this.isEditingProfile) {
      this.render();
    }
  }

  public filterBlockedCandidates(blockedUids: ReadonlySet<string>): void {
    if (!blockedUids || blockedUids.size === 0) return;
    const prevQueueLen = this.queue.length;
    const prevDirLen = this.directoryEntries.length;
    this.queue = this.queue.filter((c) => !blockedUids.has(c.uid));
    this.directoryEntries = this.directoryEntries.filter((e) => !blockedUids.has(e.uid));
    if (this.queue.length !== prevQueueLen || this.directoryEntries.length !== prevDirLen) {
      this.rebuildUnifiedDiscovery();
      this.render();
    }
  }

  private buildCandidateContextLine(cand: DatingProfile): string {
    const parts: string[] = [];
    const cityText = (cand.city || '').trim();
    if (cityText) {
      parts.push(cityText);
    } else if (cand.countryCode) {
      const country = getCountryByIso(cand.countryCode);
      const label = country ? getCountryDisplayName(country) : '';
      if (label) parts.push(label);
    }
    if (cand.intent) {
      parts.push(this.formatIntentLabel(cand.intent));
    }
    return parts.join(' · ');
  }

  private getFilteredDirectoryEntries(): PublicDirectoryEntry[] {
    const seen = new Set<string>();
    const out: PublicDirectoryEntry[] = [];
    for (const entry of this.directoryEntries) {
      if (!entry?.uid || entry.uid === this.activeUid || seen.has(entry.uid)) continue;
      if (isProtectedLegacyUid(entry.uid)) continue;
      if (isConfirmedNonHumanAccount(entry as unknown as Partial<DatingProfile> & Record<string, unknown>)) {
        continue;
      }
      if (entry.active !== true || entry.visibility !== 'public') continue;
      seen.add(entry.uid);
      out.push(entry);
    }
    return out;
  }

  private rebuildUnifiedDiscovery(): void {
    const seen = new Set<string>();
    const seenPhotoKeys = new Set<string>();
    const items: UnifiedDiscoveryItem[] = [];

    for (const cand of this.queue) {
      if (!cand?.uid || cand.uid === this.activeUid || seen.has(cand.uid)) continue;
      if (this.brokenPhotoUids.has(cand.uid)) continue;
      if (isConfirmedNonHumanAccount(cand as unknown as Partial<DatingProfile> & Record<string, unknown>)) {
        continue;
      }
      if (!shouldDisplayCandidatePhoto(cand)) continue;
      const normPhotoKey = normalizeCandidatePhotoUrl(cand.photoUrl);
      if (!normPhotoKey || seenPhotoKeys.has(normPhotoKey)) continue;

      seen.add(cand.uid);
      seenPhotoKeys.add(normPhotoKey);

      const recent = computeDatingRecentActivity(cand);
      const recentActivityLabel = recent.kind === 'recent' ? t('dating.activityRecent') : '';
      items.push({
        uid: cand.uid,
        talk2tmId: cand.talk2tmId,
        displayName: cand.displayName || t('connect.defaultContact'),
        age: cand.age,
        gender: cand.gender,
        countryCode: cand.countryCode,
        city: cand.city,
        intent: cand.intent,
        bio: sanitizeVisibleDatingBio(cand.bio) || undefined,
        photoUrl: cand.photoUrl || null,
        updatedAt: cand.updatedAt,
        recentActivityLabel: recentActivityLabel || undefined,
        contextLine: this.buildCandidateContextLine(cand) || undefined,
        source: 'dating',
        datingCandidate: cand,
      });
    }

    this.unifiedItems = items;
  }

  private buildDom(): void {
    // 1. Discovery Workspace
    this.discoveryWrapEl = document.createElement('div');
    this.discoveryWrapEl.className = 'ttm-dating-section';
    this.discoveryWrapEl.style.display = 'none';

    this.topBarEl = document.createElement('div');
    this.topBarEl.className = 'ttm-dating-topbar';

    this.quotaWrapEl = document.createElement('div');
    this.quotaWrapEl.className = 'ttm-dating-quota-wrap';

    const quotaTopRow = document.createElement('div');
    quotaTopRow.className = 'ttm-dating-quota-row';

    this.quotaSegmentsEl = document.createElement('div');
    this.quotaSegmentsEl.className = 'ttm-dating-quota-segments';
    this.quotaSegmentsEl.setAttribute('aria-hidden', 'true');
    this.quotaSegmentBars = [];
    for (let i = 0; i < DATING_DAILY_DISCOVERY_LIMIT; i++) {
      const seg = document.createElement('span');
      seg.className = 'ttm-quota-seg';
      this.quotaSegmentBars.push(seg);
      this.quotaSegmentsEl.appendChild(seg);
    }

    this.quotaEl = document.createElement('span');
    this.quotaEl.className = 'ttm-dating-quota';

    quotaTopRow.appendChild(this.quotaSegmentsEl);
    quotaTopRow.appendChild(this.quotaEl);

    this.quotaHintEl = document.createElement('div');
    this.quotaHintEl.className = 'ttm-dating-quota-hint';

    this.quotaWrapEl.appendChild(quotaTopRow);
    this.quotaWrapEl.appendChild(this.quotaHintEl);

    const topActions = document.createElement('div');
    topActions.className = 'ttm-dating-top-actions';

    this.filtersToggleBtn = document.createElement('button');
    this.filtersToggleBtn.type = 'button';
    this.filtersToggleBtn.className = 'ttm-btn-mini ttm-dating-tool-btn';
    this.filtersToggleBtn.innerHTML =
      '<svg class="ttm-tool-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>';
    this.filtersToggleLabelEl = document.createElement('span');
    this.filtersToggleBtn.appendChild(this.filtersToggleLabelEl);
    this.filtersToggleBtn.addEventListener('click', () => {
      this.showFilters = !this.showFilters;
      this.filtersCardEl.style.display = this.showFilters ? 'flex' : 'none';
      this.filtersToggleBtn.classList.toggle('is-active', this.showFilters);
    });

    this.profileBtn = document.createElement('button');
    this.profileBtn.type = 'button';
    this.profileBtn.className = 'ttm-btn-mini ttm-dating-tool-btn';
    this.profileBtn.innerHTML =
      '<svg class="ttm-tool-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
    this.profileBtnLabelEl = document.createElement('span');
    this.profileBtn.appendChild(this.profileBtnLabelEl);
    this.profileBtn.addEventListener('click', () => {
      this.openProfileEditor();
    });

    topActions.appendChild(this.filtersToggleBtn);
    topActions.appendChild(this.profileBtn);
    this.topBarEl.appendChild(this.quotaWrapEl);
    this.topBarEl.appendChild(topActions);

    this.statusBannerEl = document.createElement('div');
    this.statusBannerEl.className = 'ttm-dating-banner';
    this.statusBannerEl.style.display = 'none';
    this.statusBannerTextEl = document.createElement('div');
    this.statusBannerTextEl.className = 'ttm-dating-banner-text';
    this.reactivateBtn = document.createElement('button');
    this.reactivateBtn.type = 'button';
    this.reactivateBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.reactivateBtn.addEventListener('click', () => {
      void this.handleReactivate();
    });
    this.statusBannerEl.appendChild(this.statusBannerTextEl);
    this.statusBannerEl.appendChild(this.reactivateBtn);

    this.reviewBannerEl = document.createElement('div');
    this.reviewBannerEl.className = 'ttm-dating-review-banner';
    this.reviewBannerEl.style.display = 'none';
    this.reviewBannerTextEl = document.createElement('div');
    this.reviewBannerTextEl.className = 'ttm-dating-banner-text';
    this.reviewExitBtn = document.createElement('button');
    this.reviewExitBtn.type = 'button';
    this.reviewExitBtn.className = 'ttm-btn-mini';
    this.reviewExitBtn.addEventListener('click', () => {
      void this.handleExitReviewPassed();
    });
    this.reviewBannerEl.appendChild(this.reviewBannerTextEl);
    this.reviewBannerEl.appendChild(this.reviewExitBtn);

    this.discoveryPhotoBannerEl = document.createElement('div');
    this.discoveryPhotoBannerEl.className = 'ttm-dating-photo-banner';
    this.discoveryPhotoBannerTextEl = document.createElement('div');
    this.discoveryPhotoBannerTextEl.className = 'ttm-dating-photo-banner-text';
    const discoveryPhotoActions = document.createElement('div');
    discoveryPhotoActions.className = 'ttm-dating-photo-banner-actions';
    this.discoveryPhotoRetryBtn = document.createElement('button');
    this.discoveryPhotoRetryBtn.type = 'button';
    this.discoveryPhotoRetryBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.discoveryPhotoRetryBtn.style.display = 'none';
    this.discoveryPhotoRetryBtn.addEventListener('click', () => {
      void this.handleVerifyOrRetryPhoto();
    });

    this.discoveryPhotoDiscardBtn = document.createElement('button');
    this.discoveryPhotoDiscardBtn.type = 'button';
    this.discoveryPhotoDiscardBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
    this.discoveryPhotoDiscardBtn.style.display = 'none';
    this.discoveryPhotoDiscardBtn.addEventListener('click', () => {
      void this.handleDiscardStagedPhotoClick();
    });

    this.discoveryPhotoDismissBtn = document.createElement('button');
    this.discoveryPhotoDismissBtn.type = 'button';
    this.discoveryPhotoDismissBtn.className = 'ttm-btn-mini';
    this.discoveryPhotoDismissBtn.style.display = 'none';
    this.discoveryPhotoDismissBtn.addEventListener('click', () => {
      void this.handleDismissPhotoBannerClick();
    });

    discoveryPhotoActions.appendChild(this.discoveryPhotoRetryBtn);
    discoveryPhotoActions.appendChild(this.discoveryPhotoDiscardBtn);
    discoveryPhotoActions.appendChild(this.discoveryPhotoDismissBtn);
    this.discoveryPhotoBannerEl.appendChild(this.discoveryPhotoBannerTextEl);
    this.discoveryPhotoBannerEl.appendChild(discoveryPhotoActions);

    this.hubActivitiesHighlightEl = document.createElement('div');
    this.hubActivitiesHighlightEl.className = 'ttm-hub-activities-highlight';
    this.hubActivitiesHighlightEl.style.display = 'none';

    const hubActIcon = document.createElement('div');
    hubActIcon.className = 'ttm-hub-activities-icon';
    hubActIcon.setAttribute('aria-hidden', 'true');
    hubActIcon.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';

    const hubActBody = document.createElement('div');
    hubActBody.className = 'ttm-hub-activities-body';
    this.hubActivitiesHighlightTitleEl = document.createElement('div');
    this.hubActivitiesHighlightTitleEl.className = 'ttm-hub-activities-title';
    this.hubActivitiesHighlightDescEl = document.createElement('div');
    this.hubActivitiesHighlightDescEl.className = 'ttm-hub-activities-desc';
    hubActBody.appendChild(this.hubActivitiesHighlightTitleEl);
    hubActBody.appendChild(this.hubActivitiesHighlightDescEl);

    this.hubActivitiesHighlightBtn = document.createElement('button');
    this.hubActivitiesHighlightBtn.type = 'button';
    this.hubActivitiesHighlightBtn.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-hub-activities-cta';
    this.hubActivitiesHighlightBtn.addEventListener('click', () => {
      if (this.callbacks.onOpenActivitiesHub) {
        this.callbacks.onOpenActivitiesHub();
      } else {
        this.setSubView('matches');
      }
    });

    this.hubActivitiesHighlightEl.appendChild(hubActIcon);
    this.hubActivitiesHighlightEl.appendChild(hubActBody);
    this.hubActivitiesHighlightEl.appendChild(this.hubActivitiesHighlightBtn);

    // Filters Card
    this.filtersCardEl = document.createElement('div');
    this.filtersCardEl.className = 'ttm-connect-card ttm-dating-filters';
    this.filtersCardEl.style.display = 'none';

    const filtersHeaderRow = document.createElement('div');
    filtersHeaderRow.className = 'ttm-dating-subhead-row';

    this.filterCloseBtn = document.createElement('button');
    this.filterCloseBtn.type = 'button';
    this.filterCloseBtn.className = 'ttm-btn-back-inline';
    this.filterCloseBtn.addEventListener('click', () => {
      this.showFilters = false;
      this.filtersCardEl.style.display = 'none';
      this.filtersToggleBtn?.classList.remove('is-active');
    });

    this.filterTitleEl = document.createElement('span');
    this.filterTitleEl.className = 'ttm-dating-subhead-title';

    filtersHeaderRow.appendChild(this.filterCloseBtn);
    filtersHeaderRow.appendChild(this.filterTitleEl);

    const ageRow = document.createElement('div');
    ageRow.className = 'ttm-dating-grid-2';

    const minAgeCol = document.createElement('div');
    minAgeCol.className = 'ttm-dating-field';
    this.filterMinAgeLabelEl = document.createElement('label');
    this.filterMinAgeLabelEl.className = 'ttm-setting-label';
    this.filterMinAgeInput = document.createElement('input');
    this.filterMinAgeInput.type = 'number';
    this.filterMinAgeInput.min = String(DATING_MIN_AGE);
    this.filterMinAgeInput.max = String(DATING_MAX_AGE);
    this.filterMinAgeInput.className = 'ttm-connect-input ttm-connect-input-phone';
    minAgeCol.appendChild(this.filterMinAgeLabelEl);
    minAgeCol.appendChild(this.filterMinAgeInput);

    const maxAgeCol = document.createElement('div');
    maxAgeCol.className = 'ttm-dating-field';
    this.filterMaxAgeLabelEl = document.createElement('label');
    this.filterMaxAgeLabelEl.className = 'ttm-setting-label';
    this.filterMaxAgeInput = document.createElement('input');
    this.filterMaxAgeInput.type = 'number';
    this.filterMaxAgeInput.min = String(DATING_MIN_AGE);
    this.filterMaxAgeInput.max = String(DATING_MAX_AGE);
    this.filterMaxAgeInput.className = 'ttm-connect-input ttm-connect-input-phone';
    maxAgeCol.appendChild(this.filterMaxAgeLabelEl);
    maxAgeCol.appendChild(this.filterMaxAgeInput);

    ageRow.appendChild(minAgeCol);
    ageRow.appendChild(maxAgeCol);

    const seekCountryRow = document.createElement('div');
    seekCountryRow.className = 'ttm-dating-grid-2';

    const seekCol = document.createElement('div');
    seekCol.className = 'ttm-dating-field';
    this.filterSeekingLabelEl = document.createElement('label');
    this.filterSeekingLabelEl.className = 'ttm-setting-label';
    this.filterSeekingSelect = document.createElement('select');
    this.filterSeekingSelect.className = 'ttm-select';
    seekCol.appendChild(this.filterSeekingLabelEl);
    seekCol.appendChild(this.filterSeekingSelect);

    const countryCol = document.createElement('div');
    countryCol.className = 'ttm-dating-field';
    this.filterCountryLabelEl = document.createElement('label');
    this.filterCountryLabelEl.className = 'ttm-setting-label';
    this.filterCountrySelect = document.createElement('select');
    this.filterCountrySelect.className = 'ttm-select';
    countryCol.appendChild(this.filterCountryLabelEl);
    countryCol.appendChild(this.filterCountrySelect);

    seekCountryRow.appendChild(seekCol);
    seekCountryRow.appendChild(countryCol);

    this.filterCityInput = document.createElement('input');
    this.filterCityInput.type = 'text';
    this.filterCityInput.maxLength = DATING_CITY_MAX_LENGTH;
    this.filterCityInput.className = 'ttm-connect-input ttm-connect-input-phone';

    this.filterApplyBtn = document.createElement('button');
    this.filterApplyBtn.type = 'button';
    this.filterApplyBtn.className = 'ttm-btn ttm-btn-primary';
    this.filterApplyBtn.addEventListener('click', () => {
      void this.handleApplyFilters();
    });

    this.filtersCardEl.appendChild(filtersHeaderRow);
    this.filtersCardEl.appendChild(ageRow);
    this.filtersCardEl.appendChild(seekCountryRow);
    this.filtersCardEl.appendChild(this.filterCityInput);
    this.filtersCardEl.appendChild(this.filterApplyBtn);

    // Match Celebration Screen
    this.matchBannerCardEl = document.createElement('div');
    this.matchBannerCardEl.className = 'ttm-connect-card ttm-dating-match-banner';
    this.matchBannerCardEl.style.display = 'none';

    this.matchAvatarsEl = document.createElement('div');
    this.matchAvatarsEl.className = 'ttm-match-avatars';

    this.matchBannerTitleEl = document.createElement('div');
    this.matchBannerTitleEl.className = 'ttm-dating-match-title';

    this.matchBannerDescEl = document.createElement('div');
    this.matchBannerDescEl.className = 'ttm-dating-match-desc';

    const matchActions = document.createElement('div');
    matchActions.className = 'ttm-dating-match-actions';

    this.matchOpenChatBtn = document.createElement('button');
    this.matchOpenChatBtn.type = 'button';
    this.matchOpenChatBtn.className = 'ttm-btn ttm-btn-dating-like';
    this.matchOpenChatBtn.innerHTML =
      '<svg class="ttm-match-cta-icon" viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M20 2H4a2 2 0 0 0-2 2v17.5a.5.5 0 0 0 .85.35L6.7 18H20a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-4.6 8.2l-3.4 3.2-3.4-3.2a2.1 2.1 0 0 1 2.9-3l.5.5.5-.5a2.1 2.1 0 0 1 2.9 3z"/></svg>';
    this.matchOpenChatLabelEl = document.createElement('span');
    this.matchOpenChatBtn.appendChild(this.matchOpenChatLabelEl);
    this.matchOpenChatBtn.addEventListener('click', () => {
      void this.handleOpenCelebratedMatchChat();
    });

    this.matchContinueBtn = document.createElement('button');
    this.matchContinueBtn.type = 'button';
    this.matchContinueBtn.className = 'ttm-btn ttm-btn-secondary';
    this.matchContinueBtn.addEventListener('click', () => {
      this.dismissCelebrationBanner();
    });

    matchActions.appendChild(this.matchOpenChatBtn);
    matchActions.appendChild(this.matchContinueBtn);
    this.matchBannerCardEl.appendChild(this.matchAvatarsEl);
    this.matchBannerCardEl.appendChild(this.matchBannerTitleEl);
    this.matchBannerCardEl.appendChild(this.matchBannerDescEl);
    this.matchBannerCardEl.appendChild(matchActions);

    // Responsive Mosaic Grid (2 columns mobile / 3-4 columns desktop)
    this.discoverGridEl = document.createElement('div');
    this.discoverGridEl.className = 'ttm-discover-grid';
    this.discoverGridEl.style.display = 'none';

    this.loadMoreDirBtnEl = document.createElement('button');
    this.loadMoreDirBtnEl.type = 'button';
    this.loadMoreDirBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-discover-more-btn';
    this.loadMoreDirBtnEl.textContent = t('dating.openPeopleBtn');
    this.loadMoreDirBtnEl.style.display = 'none';
    this.loadMoreDirBtnEl.addEventListener('click', () => {
      if (!this.callbacks.onLoadMoreDirectory) return;
      this.loadMoreDirBtnEl.disabled = true;
      Promise.resolve(this.callbacks.onLoadMoreDirectory())
        .catch(() => {})
        .finally(() => {
          this.loadMoreDirBtnEl.disabled = false;
        });
    });

    // Smart Discovery Recovery / Limit / Loading Card
    this.emptyCardEl = document.createElement('div');
    this.emptyCardEl.className = 'ttm-connect-card ttm-dating-empty ttm-dating-recovery';
    this.emptyKickerEl = document.createElement('div');
    this.emptyKickerEl.className = 'ttm-dating-recovery-kicker';
    this.emptyTitleEl = document.createElement('div');
    this.emptyTitleEl.className = 'ttm-dating-card-name';
    this.emptyDescEl = document.createElement('div');
    this.emptyDescEl.className = 'ttm-connect-empty';
    this.emptyActionsEl = document.createElement('div');
    this.emptyActionsEl.className = 'ttm-dating-empty-actions';

    this.widenFiltersBtn = document.createElement('button');
    this.widenFiltersBtn.type = 'button';
    this.widenFiltersBtn.className = 'ttm-btn ttm-btn-primary';
    this.widenFiltersBtn.addEventListener('click', () => {
      void this.handleWidenDistanceFilters();
    });

    this.reviewPassedBtn = document.createElement('button');
    this.reviewPassedBtn.type = 'button';
    this.reviewPassedBtn.className = 'ttm-btn ttm-btn-secondary';
    this.reviewPassedBtn.addEventListener('click', () => {
      void this.handleReviewPassedProfiles();
    });

    this.refreshBtn = document.createElement('button');
    this.refreshBtn.type = 'button';
    this.refreshBtn.className = 'ttm-btn ttm-btn-secondary';
    this.refreshBtn.addEventListener('click', () => {
      void this.handleApplyFilters();
    });

    this.emptyActionsEl.appendChild(this.widenFiltersBtn);
    this.emptyActionsEl.appendChild(this.reviewPassedBtn);
    this.emptyActionsEl.appendChild(this.refreshBtn);
    this.emptyCardEl.appendChild(this.emptyKickerEl);
    this.emptyCardEl.appendChild(this.emptyTitleEl);
    this.emptyCardEl.appendChild(this.emptyDescEl);
    this.emptyCardEl.appendChild(this.emptyActionsEl);

    this.discoveryFeedbackEl = document.createElement('div');
    this.discoveryFeedbackEl.className = 'ttm-connect-feedback';

    // Active Dating Connections List
    this.matchesCardEl = document.createElement('div');
    this.matchesCardEl.className = 'ttm-section ttm-dating-matches-card';
    this.matchesTitleEl = document.createElement('div');
    this.matchesTitleEl.className = 'ttm-section-head';
    this.matchesHintEl = document.createElement('div');
    this.matchesHintEl.className = 'ttm-field-hint';
    this.matchesListEl = document.createElement('div');
    this.matchesListEl.className = 'ttm-connect-list';

    this.activitiesBoxEl = document.createElement('div');
    this.activitiesBoxEl.className = 'ttm-matches-activities-section';
    this.activitiesHeadEl = document.createElement('div');
    this.activitiesHeadEl.className = 'ttm-matches-activities-head';
    this.activitiesTitleEl = document.createElement('div');
    this.activitiesTitleEl.className = 'ttm-section-head ttm-matches-activities-title';
    this.activitiesHeadEl.appendChild(this.activitiesTitleEl);
    this.activitiesListEl = document.createElement('div');
    this.activitiesListEl.className = 'ttm-matches-activities-list';
    this.activitiesBoxEl.appendChild(this.activitiesHeadEl);
    this.activitiesBoxEl.appendChild(this.activitiesListEl);

    this.matchesCardEl.appendChild(this.activitiesBoxEl);
    this.matchesCardEl.appendChild(this.matchesTitleEl);
    this.matchesCardEl.appendChild(this.matchesHintEl);
    this.matchesCardEl.appendChild(this.matchesListEl);

    // Separated Public Directory Section ("Pessoas") — explicitly isolated from curated Discover grid
    this.directorySectionEl = document.createElement('div');
    this.directorySectionEl.className = 'ttm-section ttm-directory-section';
    this.directorySectionEl.style.display = 'none';

    const dirHeaderRow = document.createElement('div');
    dirHeaderRow.className = 'ttm-directory-head-row';
    this.directorySectionTitleEl = document.createElement('div');
    this.directorySectionTitleEl.className = 'ttm-section-head';
    this.directoryToggleBtn = document.createElement('button');
    this.directoryToggleBtn.type = 'button';
    this.directoryToggleBtn.className = 'ttm-btn-mini';
    this.directoryToggleBtn.setAttribute('aria-expanded', 'false');
    this.directoryToggleBtn.addEventListener('click', () => {
      this.showPublicDirectory = !this.showPublicDirectory;
      this.renderPublicDirectorySection();
    });
    dirHeaderRow.appendChild(this.directorySectionTitleEl);
    dirHeaderRow.appendChild(this.directoryToggleBtn);

    this.directoryBodyEl = document.createElement('div');
    this.directoryBodyEl.className = 'ttm-directory-body';
    this.directoryBodyEl.style.display = 'none';

    this.directoryListEl = document.createElement('div');
    this.directoryListEl.className = 'ttm-directory-list';

    this.directoryBodyEl.appendChild(this.directoryListEl);
    this.directoryBodyEl.appendChild(this.loadMoreDirBtnEl);

    this.directorySectionEl.appendChild(dirHeaderRow);
    this.directorySectionEl.appendChild(this.directoryBodyEl);

    this.discoveryWrapEl.appendChild(this.topBarEl);
    this.discoveryWrapEl.appendChild(this.statusBannerEl);
    this.discoveryWrapEl.appendChild(this.reviewBannerEl);
    this.discoveryWrapEl.appendChild(this.discoveryPhotoBannerEl);
    this.discoveryWrapEl.appendChild(this.hubActivitiesHighlightEl);
    this.discoveryWrapEl.appendChild(this.filtersCardEl);
    this.discoveryWrapEl.appendChild(this.matchBannerCardEl);
    this.discoveryWrapEl.appendChild(this.discoverGridEl);
    this.discoveryWrapEl.appendChild(this.emptyCardEl);
    this.discoveryWrapEl.appendChild(this.discoveryFeedbackEl);
    this.discoveryWrapEl.appendChild(this.directorySectionEl);
    this.discoveryWrapEl.appendChild(this.matchesCardEl);

    // 2. Profile Setup / Edit View
    this.profileWrapEl = document.createElement('div');
    this.profileWrapEl.className = 'ttm-section ttm-dating-section';
    this.profileWrapEl.style.display = 'none';

    const profileHeaderRow = document.createElement('div');
    profileHeaderRow.className = 'ttm-dating-subhead-row';

    this.profileBackBtn = document.createElement('button');
    this.profileBackBtn.type = 'button';
    this.profileBackBtn.className = 'ttm-btn-back-inline';
    this.profileBackBtn.addEventListener('click', () => {
      this.isEditingProfile = false;
      this.render();
    });

    this.profileTitleEl = document.createElement('div');
    this.profileTitleEl.className = 'ttm-section-head';

    profileHeaderRow.appendChild(this.profileBackBtn);
    profileHeaderRow.appendChild(this.profileTitleEl);

    this.profileHintEl = document.createElement('div');
    this.profileHintEl.className = 'ttm-field-hint ttm-dating-setup-hint';

    this.profileFormEl = document.createElement('form');
    this.profileFormEl.className = 'ttm-form';

    const nameRow = document.createElement('div');
    nameRow.className = 'ttm-dating-grid-name-age';

    const nameCol = document.createElement('div');
    nameCol.className = 'ttm-dating-field';
    this.nameLabelEl = document.createElement('label');
    this.nameLabelEl.className = 'ttm-setting-label';
    this.nameInput = document.createElement('input');
    this.nameInput.type = 'text';
    this.nameInput.maxLength = 30;
    this.nameInput.className = 'ttm-connect-input ttm-connect-input-phone';
    nameCol.appendChild(this.nameLabelEl);
    nameCol.appendChild(this.nameInput);

    const ageCol = document.createElement('div');
    ageCol.className = 'ttm-dating-field';
    this.ageLabelEl = document.createElement('label');
    this.ageLabelEl.className = 'ttm-setting-label';
    this.ageInput = document.createElement('input');
    this.ageInput.type = 'number';
    this.ageInput.min = String(DATING_MIN_AGE);
    this.ageInput.max = String(DATING_MAX_AGE);
    this.ageInput.inputMode = 'numeric';
    this.ageInput.className = 'ttm-connect-input ttm-connect-input-phone';
    ageCol.appendChild(this.ageLabelEl);
    ageCol.appendChild(this.ageInput);

    nameRow.appendChild(nameCol);
    nameRow.appendChild(ageCol);

    const genderRow = document.createElement('div');
    genderRow.className = 'ttm-dating-grid-2';

    const genderCol = document.createElement('div');
    genderCol.className = 'ttm-dating-field';
    this.genderLabelEl = document.createElement('label');
    this.genderLabelEl.className = 'ttm-setting-label';
    this.genderSelect = document.createElement('select');
    this.genderSelect.className = 'ttm-select';
    genderCol.appendChild(this.genderLabelEl);
    genderCol.appendChild(this.genderSelect);

    const seekingCol = document.createElement('div');
    seekingCol.className = 'ttm-dating-field';
    this.seekingLabelEl = document.createElement('label');
    this.seekingLabelEl.className = 'ttm-setting-label';
    this.seekingSelect = document.createElement('select');
    this.seekingSelect.className = 'ttm-select';
    seekingCol.appendChild(this.seekingLabelEl);
    seekingCol.appendChild(this.seekingSelect);

    genderRow.appendChild(genderCol);
    genderRow.appendChild(seekingCol);

    const locRow = document.createElement('div');
    locRow.className = 'ttm-dating-grid-2';

    const countryColForm = document.createElement('div');
    countryColForm.className = 'ttm-dating-field';
    this.countryLabelEl = document.createElement('label');
    this.countryLabelEl.className = 'ttm-setting-label';
    this.countrySelect = document.createElement('select');
    this.countrySelect.className = 'ttm-select';
    countryColForm.appendChild(this.countryLabelEl);
    countryColForm.appendChild(this.countrySelect);

    const cityColForm = document.createElement('div');
    cityColForm.className = 'ttm-dating-field';
    this.cityLabelEl = document.createElement('label');
    this.cityLabelEl.className = 'ttm-setting-label';
    this.cityInput = document.createElement('input');
    this.cityInput.type = 'text';
    this.cityInput.maxLength = DATING_CITY_MAX_LENGTH;
    this.cityInput.className = 'ttm-connect-input ttm-connect-input-phone';
    cityColForm.appendChild(this.cityLabelEl);
    cityColForm.appendChild(this.cityInput);

    locRow.appendChild(countryColForm);
    locRow.appendChild(cityColForm);

    const intentCol = document.createElement('div');
    intentCol.className = 'ttm-dating-field';
    this.intentLabelEl = document.createElement('label');
    this.intentLabelEl.className = 'ttm-setting-label';
    this.intentSelect = document.createElement('select');
    this.intentSelect.className = 'ttm-select';
    intentCol.appendChild(this.intentLabelEl);
    intentCol.appendChild(this.intentSelect);

    const bioCol = document.createElement('div');
    bioCol.className = 'ttm-dating-field';
    const bioHead = document.createElement('div');
    bioHead.className = 'ttm-dating-bio-head';
    this.bioLabelEl = document.createElement('label');
    this.bioLabelEl.className = 'ttm-setting-label';
    this.bioCounterEl = document.createElement('span');
    this.bioCounterEl.className = 'ttm-setting-label';
    bioHead.appendChild(this.bioLabelEl);
    bioHead.appendChild(this.bioCounterEl);

    this.bioTextarea = document.createElement('textarea');
    this.bioTextarea.rows = 3;
    this.bioTextarea.maxLength = DATING_BIO_MAX_LENGTH;
    this.bioTextarea.className = 'ttm-dating-textarea';
    this.bioTextarea.addEventListener('input', () => {
      this.updateBioCounter();
    });
    bioCol.appendChild(bioHead);
    bioCol.appendChild(this.bioTextarea);

    // Optional Single Photo Upload (WebP client-compressed <= 420px)
    const photoCol = document.createElement('div');
    photoCol.className = 'ttm-dating-field ttm-dating-photo-box';
    this.photoLabelEl = document.createElement('label');
    this.photoLabelEl.className = 'ttm-setting-label';

    const photoRow = document.createElement('div');
    photoRow.className = 'ttm-dating-photo-row';

    const photoPreviewFrame = document.createElement('div');
    photoPreviewFrame.className = 'ttm-dating-photo-preview';
    this.photoPreviewImgEl = document.createElement('img');
    this.photoPreviewImgEl.className = 'ttm-dating-photo-img';
    this.photoPreviewImgEl.referrerPolicy = 'no-referrer';
    this.photoPreviewImgEl.style.display = 'none';
    this.photoPlaceholderEl = document.createElement('span');
    this.photoPlaceholderEl.className = 'ttm-dating-photo-placeholder';
    photoPreviewFrame.appendChild(this.photoPreviewImgEl);
    photoPreviewFrame.appendChild(this.photoPlaceholderEl);

    const photoMetaCol = document.createElement('div');
    photoMetaCol.className = 'ttm-dating-photo-meta';

    this.photoStatusEl = document.createElement('div');
    this.photoStatusEl.className = 'ttm-dating-photo-status';

    this.photoHintEl = document.createElement('div');
    this.photoHintEl.className = 'ttm-field-hint';

    this.photoFileInput = document.createElement('input');
    this.photoFileInput.type = 'file';
    this.photoFileInput.accept = 'image/jpeg,image/png,image/webp';
    this.photoFileInput.style.display = 'none';
    this.photoFileInput.addEventListener('change', () => {
      const file = this.photoFileInput.files?.[0];
      this.photoFileInput.value = '';
      if (file) {
        void this.handleSelectPhotoFile(file);
      }
    });

    const photoActions = document.createElement('div');
    photoActions.className = 'ttm-dating-photo-actions';

    this.photoChooseBtn = document.createElement('button');
    this.photoChooseBtn.type = 'button';
    this.photoChooseBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.photoChooseBtn.addEventListener('click', () => {
      if (this.isPhotoProcessing) return;
      this.photoFileInput.click();
    });

    this.photoRetryBtn = document.createElement('button');
    this.photoRetryBtn.type = 'button';
    this.photoRetryBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.photoRetryBtn.style.display = 'none';
    this.photoRetryBtn.addEventListener('click', () => {
      void this.handleVerifyOrRetryPhoto();
    });

    this.photoDiscardLocalBtn = document.createElement('button');
    this.photoDiscardLocalBtn.type = 'button';
    this.photoDiscardLocalBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
    this.photoDiscardLocalBtn.style.display = 'none';
    this.photoDiscardLocalBtn.addEventListener('click', () => {
      void this.handleDiscardStagedPhotoClick();
    });

    this.photoRemoveBtn = document.createElement('button');
    this.photoRemoveBtn.type = 'button';
    this.photoRemoveBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
    this.photoRemoveBtn.style.display = 'none';
    this.photoRemoveBtn.addEventListener('click', () => {
      void this.handleRemovePhotoClick();
    });

    photoActions.appendChild(this.photoChooseBtn);
    photoActions.appendChild(this.photoRetryBtn);
    photoActions.appendChild(this.photoDiscardLocalBtn);
    photoActions.appendChild(this.photoRemoveBtn);
    photoMetaCol.appendChild(this.photoStatusEl);
    photoMetaCol.appendChild(photoActions);
    photoMetaCol.appendChild(this.photoHintEl);

    photoRow.appendChild(photoPreviewFrame);
    photoRow.appendChild(photoMetaCol);
    photoCol.appendChild(this.photoLabelEl);
    photoCol.appendChild(photoRow);
    photoCol.appendChild(this.photoFileInput);

    this.microIntroColEl = document.createElement('div');
    this.microIntroColEl.className = 'ttm-dating-field ttm-micro-intro-card';
    this.microIntroTitleEl = document.createElement('div');
    this.microIntroTitleEl.className = 'ttm-setting-label';
    this.microIntroStatusEl = document.createElement('div');
    this.microIntroStatusEl.className = 'ttm-micro-intro-status';
    const microIntroActions = document.createElement('div');
    microIntroActions.className = 'ttm-dating-photo-actions';

    this.microIntroRecordAudioBtn = document.createElement('button');
    this.microIntroRecordAudioBtn.type = 'button';
    this.microIntroRecordAudioBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.microIntroRecordAudioBtn.addEventListener('click', () => {
      this.callbacks.onRecordOwnProfileIntro?.('audio');
    });

    this.microIntroRecordVideoBtn = document.createElement('button');
    this.microIntroRecordVideoBtn.type = 'button';
    this.microIntroRecordVideoBtn.className = 'ttm-btn-mini';
    this.microIntroRecordVideoBtn.addEventListener('click', () => {
      this.callbacks.onRecordOwnProfileIntro?.('video');
    });

    this.microIntroPlayBtn = document.createElement('button');
    this.microIntroPlayBtn.type = 'button';
    this.microIntroPlayBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    this.microIntroPlayBtn.style.display = 'none';
    this.microIntroPlayBtn.addEventListener('click', () => {
      if (this.ownMicroIntroManifest) {
        this.callbacks.onPlayOwnProfileIntro?.(this.ownMicroIntroManifest);
      }
    });

    this.microIntroRemoveBtn = document.createElement('button');
    this.microIntroRemoveBtn.type = 'button';
    this.microIntroRemoveBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
    this.microIntroRemoveBtn.style.display = 'none';
    this.microIntroRemoveBtn.addEventListener('click', async () => {
      if (!this.callbacks.onDeleteOwnProfileIntro) return;
      this.microIntroRemoveBtn.disabled = true;
      try {
        await this.callbacks.onDeleteOwnProfileIntro();
        this.ownMicroIntroManifest = null;
        this.profileFeedbackEl.textContent = t('media.profileIntroRemovedNotice');
        this.profileFeedbackEl.classList.remove('is-error');
        this.renderMicroIntroEditorState();
      } finally {
        this.microIntroRemoveBtn.disabled = false;
      }
    });

    microIntroActions.appendChild(this.microIntroRecordAudioBtn);
    microIntroActions.appendChild(this.microIntroRecordVideoBtn);
    microIntroActions.appendChild(this.microIntroPlayBtn);
    microIntroActions.appendChild(this.microIntroRemoveBtn);

    this.microIntroHintEl = document.createElement('div');
    this.microIntroHintEl.className = 'ttm-field-hint';

    this.microIntroColEl.appendChild(this.microIntroTitleEl);
    this.microIntroColEl.appendChild(this.microIntroStatusEl);
    this.microIntroColEl.appendChild(microIntroActions);
    this.microIntroColEl.appendChild(this.microIntroHintEl);

    this.visibilityGroupEl = document.createElement('div');
    this.visibilityGroupEl.className = 'ttm-dating-checks';
    const visRow1 = document.createElement('label');
    visRow1.className = 'ttm-dating-check-row';
    this.discoverableCheckbox = document.createElement('input');
    this.discoverableCheckbox.type = 'checkbox';
    this.discoverableCheckbox.checked = true;
    this.discoverableLabelEl = document.createElement('span');
    visRow1.appendChild(this.discoverableCheckbox);
    visRow1.appendChild(this.discoverableLabelEl);

    const visRow2 = document.createElement('label');
    visRow2.className = 'ttm-dating-check-row';
    this.pausedCheckbox = document.createElement('input');
    this.pausedCheckbox.type = 'checkbox';
    this.pausedCheckbox.checked = false;
    this.pausedLabelEl = document.createElement('span');
    visRow2.appendChild(this.pausedCheckbox);
    visRow2.appendChild(this.pausedLabelEl);

    this.visibilityGroupEl.appendChild(visRow1);
    this.visibilityGroupEl.appendChild(visRow2);

    const legalGroup = document.createElement('div');
    legalGroup.className = 'ttm-dating-checks';

    const adultRow = document.createElement('label');
    adultRow.className = 'ttm-dating-check-row';
    this.adultCheckbox = document.createElement('input');
    this.adultCheckbox.type = 'checkbox';
    this.adultLabelEl = document.createElement('span');
    adultRow.appendChild(this.adultCheckbox);
    adultRow.appendChild(this.adultLabelEl);

    const termsRow = document.createElement('label');
    termsRow.className = 'ttm-dating-check-row';
    this.termsCheckbox = document.createElement('input');
    this.termsCheckbox.type = 'checkbox';
    this.termsLabelEl = document.createElement('span');
    termsRow.appendChild(this.termsCheckbox);
    termsRow.appendChild(this.termsLabelEl);

    this.termsToggleBtn = document.createElement('button');
    this.termsToggleBtn.type = 'button';
    this.termsToggleBtn.className = 'ttm-link-btn';
    this.termsSummaryEl = document.createElement('div');
    this.termsSummaryEl.className = 'ttm-dating-terms-box';
    this.termsSummaryEl.style.display = 'none';
    this.termsToggleBtn.addEventListener('click', () => {
      const open = this.termsSummaryEl.style.display === 'block';
      this.termsSummaryEl.style.display = open ? 'none' : 'block';
    });

    legalGroup.appendChild(adultRow);
    legalGroup.appendChild(termsRow);
    legalGroup.appendChild(this.termsToggleBtn);
    legalGroup.appendChild(this.termsSummaryEl);

    this.profileFeedbackEl = document.createElement('div');
    this.profileFeedbackEl.className = 'ttm-connect-feedback';

    this.saveProfileBtn = document.createElement('button');
    this.saveProfileBtn.type = 'submit';
    this.saveProfileBtn.className = 'ttm-btn ttm-btn-primary';

    this.cancelEditBtn = document.createElement('button');
    this.cancelEditBtn.type = 'button';
    this.cancelEditBtn.className = 'ttm-btn ttm-btn-secondary';
    this.cancelEditBtn.style.display = 'none';
    this.cancelEditBtn.addEventListener('click', () => {
      this.isEditingProfile = false;
      this.render();
    });

    this.profileFormEl.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSaveProfileSubmit();
    });
    this.profileFormEl.addEventListener('input', () => {
      this.saveProfileBtn.classList.add('is-dirty');
    });
    this.profileFormEl.addEventListener('change', () => {
      this.saveProfileBtn.classList.add('is-dirty');
    });

    this.profileFormEl.appendChild(nameRow);
    this.profileFormEl.appendChild(genderRow);
    this.profileFormEl.appendChild(locRow);
    this.profileFormEl.appendChild(intentCol);
    this.profileFormEl.appendChild(bioCol);
    this.profileFormEl.appendChild(photoCol);
    this.profileFormEl.appendChild(this.microIntroColEl);
    this.profileFormEl.appendChild(this.visibilityGroupEl);
    this.profileFormEl.appendChild(legalGroup);
    this.profileFormEl.appendChild(this.profileFeedbackEl);
    this.profileFormEl.appendChild(this.saveProfileBtn);
    this.profileFormEl.appendChild(this.cancelEditBtn);

    this.profileWrapEl.appendChild(profileHeaderRow);
    this.profileWrapEl.appendChild(this.profileHintEl);
    this.profileWrapEl.appendChild(this.profileFormEl);

    this.rootEl.appendChild(this.discoveryWrapEl);
    this.rootEl.appendChild(this.profileWrapEl);

    this.refreshLocale();
  }

  private populateSelectOptions(): void {
    const prevGender = (this.genderSelect.value || 'woman') as DatingGender;
    const prevSeeking = (this.seekingSelect.value || 'all') as DatingSeeking;
    const prevFilterSeeking = (this.filterSeekingSelect.value || 'all') as DatingSeeking;
    const prevIntent = (this.intentSelect.value || 'meet_people') as DatingIntent;
    const prevCountry = this.countrySelect.value || detectSuggestedCountry().iso || 'AO';
    const prevFilterCountry = this.filterCountrySelect.value || '';

    this.genderSelect.innerHTML = '';
    const genderOpts: Array<[DatingGender, string]> = [
      ['woman', t('dating.genderWoman')],
      ['man', t('dating.genderMan')],
      ['non_binary', t('dating.genderNonBinary')],
    ];
    for (const [val, label] of genderOpts) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      this.genderSelect.appendChild(opt);
    }
    this.genderSelect.value = prevGender;

    const seekingOpts: Array<[DatingSeeking, string]> = [
      ['women', t('dating.seekingWomen')],
      ['men', t('dating.seekingMen')],
      ['all', t('dating.seekingAll')],
    ];
    this.seekingSelect.innerHTML = '';
    this.filterSeekingSelect.innerHTML = '';
    for (const [val, label] of seekingOpts) {
      const opt1 = document.createElement('option');
      opt1.value = val;
      opt1.textContent = label;
      this.seekingSelect.appendChild(opt1);

      const opt2 = document.createElement('option');
      opt2.value = val;
      opt2.textContent = label;
      this.filterSeekingSelect.appendChild(opt2);
    }
    this.seekingSelect.value = prevSeeking;
    this.filterSeekingSelect.value = prevFilterSeeking;

    this.intentSelect.innerHTML = '';
    const intentOpts: Array<[DatingIntent, string]> = [
      ['serious', t('dating.intentSerious')],
      ['meet_people', t('dating.intentMeetPeople')],
      ['chat', t('dating.intentChat')],
    ];
    for (const [val, label] of intentOpts) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      this.intentSelect.appendChild(opt);
    }
    this.intentSelect.value = prevIntent;

    const sortedCountries = [...PHONE_COUNTRIES].sort((a, b) =>
      getCountryDisplayName(a).localeCompare(getCountryDisplayName(b))
    );

    this.countrySelect.innerHTML = '';
    this.filterCountrySelect.innerHTML = '';

    const allCountriesOpt = document.createElement('option');
    allCountriesOpt.value = '';
    allCountriesOpt.textContent = t('dating.filterAllCountries');
    this.filterCountrySelect.appendChild(allCountriesOpt);

    for (const c of sortedCountries) {
      const label = `${c.flag} ${getCountryDisplayName(c)}`;
      const optForm = document.createElement('option');
      optForm.value = c.iso;
      optForm.textContent = label;
      this.countrySelect.appendChild(optForm);

      const optFilter = document.createElement('option');
      optFilter.value = c.iso;
      optFilter.textContent = label;
      this.filterCountrySelect.appendChild(optFilter);
    }

    this.countrySelect.value = prevCountry;
    this.filterCountrySelect.value = prevFilterCountry;
  }

  private renderMatchTitleTwoTone(rawTitle: string): void {
    this.matchBannerTitleEl.textContent = '';
    const m = rawTitle.match(/(Match[!?\s]*)$/i);
    if (!m || m.index === undefined) {
      this.matchBannerTitleEl.textContent = rawTitle;
      return;
    }
    const prefix = rawTitle.slice(0, m.index);
    const highlight = m[0];
    if (prefix) {
      this.matchBannerTitleEl.appendChild(document.createTextNode(prefix));
    }
    const accentSpan = document.createElement('span');
    accentSpan.className = 'ttm-match-title-accent';
    accentSpan.textContent = highlight;
    this.matchBannerTitleEl.appendChild(accentSpan);
  }

  public refreshLocale(): void {
    this.populateSelectOptions();

    this.filtersToggleLabelEl.textContent = t('dating.filtersBtn');
    this.filterCloseBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg><span>${t('common.back')}</span>`;
    this.filterCloseBtn.setAttribute('aria-label', t('common.back'));
    this.filterTitleEl.textContent = t('dating.filtersBtn');
    this.profileBackBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg><span>${t('common.back')}</span>`;
    this.profileBackBtn.setAttribute('aria-label', t('common.back'));
    this.profileBtnLabelEl.textContent = t('dating.profileBtn');
    this.reactivateBtn.textContent = t('dating.reactivateBtn');

    this.filterMinAgeLabelEl.textContent = t('dating.filterAgeMin');
    this.filterMaxAgeLabelEl.textContent = t('dating.filterAgeMax');
    this.filterSeekingLabelEl.textContent = t('dating.filterSeeking');
    this.filterCountryLabelEl.textContent = t('dating.filterCountry');
    this.filterCityInput.placeholder = t('dating.filterCity');
    this.filterApplyBtn.textContent = t('dating.filterApplyBtn');

    this.renderMatchTitleTwoTone(t('dating.matchBannerTitle'));
    this.matchOpenChatLabelEl.textContent = t('dating.matchOpenChatBtn');
    this.matchContinueBtn.textContent = t('dating.matchContinueBtn');

    this.matchesHintEl.textContent = t('dating.matchesHint');
    this.widenFiltersBtn.textContent = t('dating.recoveryWidenFiltersBtn');
    this.reviewExitBtn.textContent = t('dating.reviewExitBtn');
    this.refreshBtn.textContent = t('dating.refreshBtn');
    this.loadMoreDirBtnEl.textContent = t('dating.openPeopleBtn');
    this.directorySectionTitleEl.textContent = t('explore.title');

    this.profileHintEl.textContent = t('dating.setupHint');
    this.nameLabelEl.textContent = t('dating.nameLabel');
    this.nameInput.placeholder = t('dating.namePlaceholder');
    this.ageLabelEl.textContent = t('dating.ageLabel');
    this.genderLabelEl.textContent = t('dating.genderLabel');
    this.seekingLabelEl.textContent = t('dating.seekingLabel');
    this.countryLabelEl.textContent = t('dating.countryLabel');
    this.cityLabelEl.textContent = t('dating.cityLabel');
    this.cityInput.placeholder = t('dating.cityPlaceholder');
    this.intentLabelEl.textContent = t('dating.intentLabel');
    this.bioLabelEl.textContent = t('dating.bioLabel', { max: DATING_BIO_MAX_LENGTH });
    this.bioTextarea.placeholder = t('dating.bioPlaceholder');
    this.photoLabelEl.textContent = t('dating.photoLabel');
    this.photoPlaceholderEl.textContent = t('dating.photoPlaceholder');
    this.photoHintEl.textContent = t('dating.photoHint');
    this.photoRetryBtn.textContent = t('dating.photoRetryBtn');
    this.discoveryPhotoRetryBtn.textContent = t('dating.photoRetryBtn');
    this.discoveryPhotoDismissBtn.textContent = t('dating.photoDismissBannerBtn');
    this.discoveryPhotoDismissBtn.setAttribute('aria-label', t('dating.photoDismissBannerAria'));
    this.photoRemoveBtn.textContent = t('dating.photoRemoveBtn');
    this.discoverableLabelEl.textContent = t('dating.discoverableLabel');
    this.pausedLabelEl.textContent = t('dating.pausedLabel');
    this.adultLabelEl.textContent = t('dating.adultCheckLabel');
    this.termsLabelEl.textContent = t('dating.termsCheckLabel');
    this.termsToggleBtn.textContent = t('dating.termsToggleBtn');
    this.termsSummaryEl.textContent = t('dating.termsSummary');
    this.saveProfileBtn.textContent = t('dating.saveProfileBtn');
    this.cancelEditBtn.textContent = t('dating.cancelEditBtn');
    this.microIntroTitleEl.textContent = t('media.profileIntroTitle');
    this.microIntroHintEl.textContent = t('media.profileIntroHint');
    this.hubActivitiesHighlightTitleEl.textContent = t('activities.hubHighlightTitle');
    this.renderMicroIntroEditorState();

    this.updateBioCounter();
    this.render();
  }

  private updateBioCounter(): void {
    const count = (this.bioTextarea.value || '').length;
    this.bioCounterEl.textContent = t('dating.bioCounter', {
      count,
      max: DATING_BIO_MAX_LENGTH,
    });
  }

  private mapPhotoError(err: unknown): string {
    const code = err instanceof DatingPhotoError ? err.code : '';
    const msg = err instanceof Error ? err.message : String(err || '');
    const key = code || msg;
    if (key === 'PHOTO_UNSUPPORTED_TYPE' || msg.startsWith('PHOTO_UNSUPPORTED_TYPE')) {
      return t('dating.photoErrType');
    }
    if (key === 'PHOTO_DIMENSIONS_TOO_SMALL' || msg.startsWith('PHOTO_DIMENSIONS_TOO_SMALL')) {
      return t('dating.photoErrDimensions');
    }
    if (
      key === 'PHOTO_FILE_TOO_LARGE' ||
      key === 'PHOTO_COMPRESSION_EXCEEDED_LIMIT' ||
      msg.startsWith('PHOTO_FILE_TOO_LARGE') ||
      msg.startsWith('PHOTO_COMPRESSION_EXCEEDED_LIMIT')
    ) {
      return t('dating.photoErrSize');
    }
    if (
      key === 'WEBP_ENCODE_UNSUPPORTED' ||
      key === 'CANVAS_UNSUPPORTED' ||
      key === 'IMAGE_PROCESSING_UNSUPPORTED' ||
      key === 'IMAGE_DECODE_FAILED' ||
      msg.startsWith('WEBP_ENCODE_UNSUPPORTED') ||
      msg.startsWith('CANVAS_UNSUPPORTED') ||
      msg.startsWith('IMAGE_PROCESSING_UNSUPPORTED') ||
      msg.startsWith('IMAGE_DECODE_FAILED')
    ) {
      return t('dating.photoErrUnsupported');
    }
    if (key === 'STORAGE_UNAVAILABLE' || msg.startsWith('STORAGE_UNAVAILABLE')) {
      return t('dating.photoErrStorageUnavailable');
    }
    if (key === 'STORAGE_QUOTA_EXCEEDED' || msg.startsWith('STORAGE_QUOTA_EXCEEDED')) {
      return t('dating.photoErrQuotaExceeded');
    }
    if (key === 'STORAGE_SPARK_PLAN_REQUIRED' || msg.startsWith('STORAGE_SPARK_PLAN_REQUIRED')) {
      return t('dating.photoErrSparkPlan');
    }
    if (key === 'STORAGE_API_DISABLED' || msg.startsWith('STORAGE_API_DISABLED')) {
      return t('dating.photoErrApiDisabled');
    }
    if (key === 'STORAGE_TEMPORARILY_UNAVAILABLE' || msg.startsWith('STORAGE_TEMPORARILY_UNAVAILABLE')) {
      return t('dating.photoErrTempUnavailable');
    }
    if (key === 'STORAGE_UPLOAD_TIMEOUT' || msg.startsWith('STORAGE_UPLOAD_TIMEOUT')) {
      return t('dating.photoErrTimeout');
    }
    if (key === 'STORAGE_UPLOAD_ABORTED' || msg.startsWith('STORAGE_UPLOAD_ABORTED')) {
      return t('dating.photoErrAborted');
    }
    if (key === 'NETWORK_OFFLINE' || msg.startsWith('NETWORK_OFFLINE')) {
      return t('dating.photoErrOffline');
    }
    if (key === 'STORAGE_PERMISSION_DENIED' || msg.startsWith('STORAGE_PERMISSION_DENIED')) {
      return t('dating.photoErrPermission');
    }
    if (key === 'STORAGE_UPLOAD_FAILED' || msg.startsWith('STORAGE_UPLOAD_FAILED')) {
      return t('dating.photoErrUploadFailed');
    }
    return msg || t('app.unexpectedError');
  }

  private isServiceProvenUnavailableForRecord(record?: PendingPhotoUploadRecord | null): boolean {
    if (isStorageProvenUnavailable(this.storageHealth)) {
      return true;
    }
    return (
      isStorageActivationErrorCode(record?.errorCode) ||
      record?.errorCode === 'STORAGE_QUOTA_EXCEEDED'
    );
  }

  private resolvePhotoFailureReason(record: PendingPhotoUploadRecord): string {
    if (record.errorCode) {
      return this.mapPhotoError(record.errorCode);
    }
    if (this.storageHealth?.errorCode) {
      return this.mapPhotoError(this.storageHealth.errorCode);
    }
    return record.errorMessage || t('dating.photoErrUploadFailed');
  }

  private async probeStorage(forceRefresh: boolean): Promise<StorageAvailabilityResult | null> {
    try {
      if (this.callbacks.onProbeStorage) {
        return await this.callbacks.onProbeStorage({ forceRefresh });
      }
      if (!this.callbacks.onUploadPhoto) {
        return null;
      }
      return await probeFirebaseStorageAvailability({ forceRefresh });
    } catch {
      return null;
    }
  }

  private renderPhotoStatusEverywhere(): void {
    this.renderPhotoEditorState();
    this.renderDiscoveryPhotoBanner();
  }

  private renderDiscoveryPhotoBanner(): void {
    if (this.isEditingProfile || !this.currentProfile) {
      this.discoveryPhotoBannerEl.style.display = 'none';
      return;
    }

    const staged = this.stagedPhotoRecord;
    if (!staged && this.photoJustSentKb === null) {
      this.discoveryPhotoBannerEl.style.display = 'none';
      return;
    }
    if (staged && !this.showPendingPhotoBannerInDiscover) {
      this.discoveryPhotoBannerEl.style.display = 'none';
      return;
    }

    this.discoveryPhotoBannerEl.style.display = 'flex';
    this.discoveryPhotoBannerEl.classList.remove('is-error');

    if (staged) {
      const kb = Math.max(1, Math.round(staged.byteSize / 1024));
      const needsActivation = this.isServiceProvenUnavailableForRecord(staged);
      this.discoveryPhotoRetryBtn.disabled = this.isCheckingStorageService || this.isPhotoProcessing;
      this.discoveryPhotoDiscardBtn.disabled = this.isCheckingStorageService || this.isPhotoProcessing;
      this.discoveryPhotoDismissBtn.disabled = this.isCheckingStorageService;
      this.discoveryPhotoDiscardBtn.textContent = this.pendingDiscardConfirm
        ? t('dating.photoDiscardConfirmBtn')
        : t('dating.photoDiscardBtn');
      this.discoveryPhotoDiscardBtn.classList.toggle('is-confirming', this.pendingDiscardConfirm);

      if (staged.status === 'uploading') {
        this.discoveryPhotoBannerTextEl.textContent =
          this.photoUploadProgressPct !== null
            ? t('dating.photoUploadingPctState', { pct: this.photoUploadProgressPct })
            : t('dating.photoUploadingState', { kb });
        this.discoveryPhotoRetryBtn.style.display = 'none';
        this.discoveryPhotoDiscardBtn.style.display = 'none';
        this.discoveryPhotoDismissBtn.style.display = 'none';
      } else if (staged.status === 'failed' || needsActivation) {
        const effectiveRecord =
          needsActivation && !staged.errorCode && this.storageHealth?.errorCode
            ? { ...staged, errorCode: this.storageHealth.errorCode }
            : staged;
        const reason = this.resolvePhotoFailureReason(effectiveRecord);
        this.discoveryPhotoBannerEl.classList.add('is-error');
        this.discoveryPhotoBannerTextEl.textContent = this.currentProfile.photoUrl
          ? `${t('dating.photoFailedState', { reason })} ${t('dating.photoPreviousPreservedHint')}`
          : t('dating.photoFailedState', { reason });
        this.discoveryPhotoRetryBtn.textContent = needsActivation
          ? t('dating.photoVerifyServiceBtn')
          : t('dating.photoRetryBtn');
        this.discoveryPhotoRetryBtn.style.display = 'inline-flex';
        this.discoveryPhotoDiscardBtn.style.display = 'inline-flex';
        this.discoveryPhotoDismissBtn.style.display = 'inline-flex';
      } else {
        this.discoveryPhotoBannerTextEl.textContent = t('dating.photoPendingState', { kb });
        this.discoveryPhotoRetryBtn.textContent = t('dating.photoRetryBtn');
        this.discoveryPhotoRetryBtn.style.display = 'inline-flex';
        this.discoveryPhotoDiscardBtn.style.display = 'inline-flex';
        this.discoveryPhotoDismissBtn.style.display = 'inline-flex';
      }
      return;
    }

    this.discoveryPhotoRetryBtn.style.display = 'none';
    this.discoveryPhotoDiscardBtn.style.display = 'none';
    this.discoveryPhotoDismissBtn.style.display = 'none';
    this.discoveryPhotoBannerTextEl.textContent = t('dating.photoSentState', {
      kb: this.photoJustSentKb ?? 1,
    });
  }

  private renderPhotoEditorState(): void {
    const profilePhotoStatus = this.currentProfile?.photoStatus;
    const existingEditablePhotoUrl =
      profilePhotoStatus && profilePhotoStatus !== 'rejected' && profilePhotoStatus !== 'none'
        ? this.currentProfile?.photoUrl || ''
        : '';
    const previewUrl = this.stagedPhotoRecord?.previewDataUrl || existingEditablePhotoUrl;
    if (previewUrl) {
      this.photoPreviewImgEl.src = previewUrl;
      this.photoPreviewImgEl.alt = this.nameInput.value || t('dating.photoLabel');
      this.photoPreviewImgEl.style.display = 'block';
      this.photoPlaceholderEl.style.display = 'none';
    } else {
      this.photoPreviewImgEl.style.display = 'none';
      this.photoPreviewImgEl.src = '';
      this.photoPlaceholderEl.style.display = 'flex';
    }

    const staged = this.stagedPhotoRecord;
    const isUploading = staged?.status === 'uploading';
    const hasPublishedPhoto = Boolean(existingEditablePhotoUrl);
    const hasAnyPhoto = Boolean(staged || hasPublishedPhoto);

    this.photoChooseBtn.disabled = this.isPhotoProcessing || isUploading;
    this.photoRemoveBtn.disabled = this.isPhotoProcessing || isUploading;
    this.photoDiscardLocalBtn.disabled = this.isPhotoProcessing || isUploading;
    this.photoRetryBtn.disabled = this.isPhotoProcessing || isUploading || this.isCheckingStorageService;
    this.photoChooseBtn.textContent = this.isPhotoProcessing
      ? t('dating.photoProcessing')
      : hasAnyPhoto
      ? t('dating.photoReplaceBtn')
      : t('dating.photoChooseBtn');

    this.photoDiscardLocalBtn.textContent = this.pendingDiscardConfirm
      ? t('dating.photoDiscardConfirmBtn')
      : t('dating.photoDiscardBtn');
    this.photoDiscardLocalBtn.classList.toggle('is-confirming', this.pendingDiscardConfirm);
    this.photoDiscardLocalBtn.style.display =
      staged && !isUploading && !this.isPhotoProcessing ? 'inline-flex' : 'none';

    this.photoRemoveBtn.textContent = this.pendingRemovePhotoConfirm
      ? t('dating.photoDiscardConfirmBtn')
      : t('dating.photoRemoveBtn');
    this.photoRemoveBtn.classList.toggle('is-confirming', this.pendingRemovePhotoConfirm);
    this.photoRemoveBtn.style.display =
      hasPublishedPhoto && !this.isPhotoProcessing ? 'inline-flex' : 'none';

    this.photoStatusEl.classList.remove('is-error', 'is-pending');

    if (this.isPhotoProcessing) {
      this.photoStatusEl.classList.add('is-pending');
      this.photoStatusEl.textContent = t('dating.photoProcessing');
      this.photoRetryBtn.style.display = 'none';
      return;
    }

    if (staged) {
      const kb = Math.max(1, Math.round(staged.byteSize / 1024));
      const needsActivation = this.isServiceProvenUnavailableForRecord(staged);
      if (staged.status === 'uploading') {
        this.photoStatusEl.classList.add('is-pending');
        this.photoStatusEl.textContent =
          this.photoUploadProgressPct !== null
            ? t('dating.photoUploadingPctState', { pct: this.photoUploadProgressPct })
            : t('dating.photoUploadingState', { kb });
        this.photoRetryBtn.style.display = 'none';
      } else if (staged.status === 'failed' || needsActivation) {
        this.photoStatusEl.classList.add('is-error');
        const effectiveRecord =
          needsActivation && !staged.errorCode && this.storageHealth?.errorCode
            ? { ...staged, errorCode: this.storageHealth.errorCode }
            : staged;
        const reason = this.resolvePhotoFailureReason(effectiveRecord);
        this.photoStatusEl.textContent = this.currentProfile?.photoUrl
          ? `${t('dating.photoFailedState', { reason })} ${t('dating.photoPreviousPreservedHint')}`
          : t('dating.photoFailedState', { reason });
        this.photoRetryBtn.textContent = needsActivation
          ? t('dating.photoVerifyServiceBtn')
          : t('dating.photoRetryBtn');
        this.photoRetryBtn.style.display = this.currentProfile ? 'inline-flex' : 'none';
      } else {
        this.photoStatusEl.classList.add('is-pending');
        this.photoStatusEl.textContent = this.currentProfile
          ? t('dating.photoPendingState', { kb })
          : t('dating.photoStagedReady', { kb });
        this.photoRetryBtn.textContent = t('dating.photoRetryBtn');
        this.photoRetryBtn.style.display = this.currentProfile ? 'inline-flex' : 'none';
      }
      return;
    }

    this.photoRetryBtn.style.display = 'none';
    const status = this.currentProfile?.photoStatus || 'none';
    if (status === 'approved' && this.currentProfile?.photoUrl) {
      this.photoStatusEl.textContent = t('dating.photoStatusApproved');
    } else if (status === 'pending' && this.currentProfile?.photoUrl) {
      this.photoStatusEl.textContent = t('dating.photoStatusPending');
    } else if (status === 'rejected') {
      this.photoStatusEl.textContent = this.currentProfile?.photoModerationNote
        ? t('dating.photoStatusRejectedNote', { note: this.currentProfile.photoModerationNote })
        : t('dating.photoStatusRejected');
    } else {
      this.photoStatusEl.textContent = t('dating.photoStatusNone');
    }
  }

  private async handleSelectPhotoFile(file: File): Promise<void> {
    const uid = this.activeUid;
    if (!uid) return;
    this.isPhotoProcessing = true;
    this.pendingDiscardConfirm = false;
    this.pendingRemovePhotoConfirm = false;
    this.photoJustSentKb = null;
    this.photoUploadProgressPct = null;
    this.showPendingPhotoBannerInDiscover = true;
    this.profileFeedbackEl.textContent = '';
    this.profileFeedbackEl.classList.remove('is-error');
    this.renderPhotoStatusEverywhere();

    try {
      const compressed = await compressImageToDatingWebP(file);
      if (this.activeUid !== uid) return;

      const bytes = await compressed.blob.arrayBuffer();
      const generation = bumpDatingPhotoGeneration(uid);
      const nowIso = new Date().toISOString();

      if (!this.storageHealth) {
        this.storageHealth = await this.probeStorage(false);
      }
      const provenUnavailable = isStorageProvenUnavailable(this.storageHealth);

      const record: PendingPhotoUploadRecord = {
        uid,
        mimeType: 'image/webp',
        bytes,
        byteSize: compressed.byteSize,
        width: compressed.width,
        height: compressed.height,
        previewDataUrl: compressed.previewDataUrl,
        blurDataUrl: compressed.blurDataUrl,
        status: provenUnavailable ? 'failed' : 'pending',
        errorCode: provenUnavailable ? (this.storageHealth?.errorCode || 'STORAGE_UNAVAILABLE') : null,
        errorMessage: null,
        attemptCount: 0,
        generation,
        createdAt: nowIso,
        updatedAt: nowIso,
        bannerDismissedAt: null,
        lastCheckedAt: this.storageHealth?.checkedAt || null,
      };
      this.stagedPhotoRecord = record;
      await savePendingPhotoUpload(record);
      // Nunca simula sucesso nem exibe foto local não confirmada nos avatares globais
      this.callbacks.onSelfPhotoChanged?.(uid, this.resolveSelfAvatarPhotoUrl());

      if (provenUnavailable) {
        this.profileFeedbackEl.textContent = this.mapPhotoError(record.errorCode);
        this.profileFeedbackEl.classList.add('is-error');
      }
    } catch (err) {
      this.profileFeedbackEl.textContent = this.mapPhotoError(err);
      this.profileFeedbackEl.classList.add('is-error');
    } finally {
      this.isPhotoProcessing = false;
      this.renderPhotoStatusEverywhere();
    }

    // Só inicia envio em segundo plano se o serviço não estiver comprovadamente por ativar
    if (
      this.activeUid === uid &&
      this.currentProfile &&
      this.stagedPhotoRecord &&
      this.stagedPhotoRecord.status === 'pending' &&
      !isStorageProvenUnavailable(this.storageHealth)
    ) {
      void this.startBackgroundPhotoUpload(uid);
    }
  }

  private async handleVerifyOrRetryPhoto(): Promise<void> {
    const uid = this.activeUid;
    if (!uid || !this.stagedPhotoRecord || this.isCheckingStorageService) return;

    if (this.isServiceProvenUnavailableForRecord(this.stagedPhotoRecord)) {
      this.isCheckingStorageService = true;
      this.renderPhotoStatusEverywhere();
      try {
        const health = await this.probeStorage(true);
        if (this.activeUid !== uid) return;
        this.storageHealth = health;
        const nowIso = new Date().toISOString();

        if (!health || !health.available) {
          const code = health?.errorCode || this.stagedPhotoRecord.errorCode || 'STORAGE_UNAVAILABLE';
          const updated: PendingPhotoUploadRecord = {
            ...this.stagedPhotoRecord,
            status: 'failed',
            errorCode: code,
            errorMessage: null,
            lastCheckedAt: nowIso,
            updatedAt: nowIso,
          };
          this.stagedPhotoRecord = updated;
          await savePendingPhotoUpload(updated);

          const notice = isStorageActivationErrorCode(code)
            ? t('dating.photoServiceStillNeedsActivation')
            : this.mapPhotoError(code);
          if (this.isEditingProfile) {
            this.profileFeedbackEl.textContent = notice;
            this.profileFeedbackEl.classList.add('is-error');
          } else {
            this.discoveryFeedbackEl.textContent = notice;
            this.discoveryFeedbackEl.classList.add('is-error');
          }
          return;
        }

        // Serviço confirmado disponível: reabilita envio real
        const readyRecord: PendingPhotoUploadRecord = {
          ...this.stagedPhotoRecord,
          status: 'pending',
          errorCode: null,
          errorMessage: null,
          lastCheckedAt: nowIso,
          updatedAt: nowIso,
        };
        this.stagedPhotoRecord = readyRecord;
        await savePendingPhotoUpload(readyRecord);
      } finally {
        this.isCheckingStorageService = false;
        this.renderPhotoStatusEverywhere();
      }
    }

    await this.startBackgroundPhotoUpload(uid);
  }

  private async handleDiscardStagedPhotoClick(): Promise<void> {
    const uid = this.activeUid;
    if (!uid || !this.stagedPhotoRecord || this.isPhotoProcessing) return;

    if (!this.pendingDiscardConfirm) {
      this.pendingDiscardConfirm = true;
      if (this.pendingDiscardTimer) clearTimeout(this.pendingDiscardTimer);
      this.pendingDiscardTimer = setTimeout(() => {
        if (this.pendingDiscardConfirm) {
          this.pendingDiscardConfirm = false;
          this.renderPhotoStatusEverywhere();
        }
      }, 4000);
      this.renderPhotoStatusEverywhere();
      return;
    }

    if (this.pendingDiscardTimer) {
      clearTimeout(this.pendingDiscardTimer);
      this.pendingDiscardTimer = null;
    }
    this.pendingDiscardConfirm = false;
    bumpDatingPhotoGeneration(uid);
    this.stagedPhotoRecord = null;
    this.photoUploadProgressPct = null;
    this.photoJustSentKb = null;
    this.showPendingPhotoBannerInDiscover = false;
    await clearPendingPhotoUpload(uid).catch(() => {});
    this.callbacks.onSelfPhotoChanged?.(uid, this.resolveSelfAvatarPhotoUrl());

    if (this.isEditingProfile) {
      this.profileFeedbackEl.textContent = t('dating.photoLocalDiscarded');
      this.profileFeedbackEl.classList.remove('is-error');
    } else {
      this.discoveryFeedbackEl.textContent = t('dating.photoLocalDiscarded');
      this.discoveryFeedbackEl.classList.remove('is-error');
    }
    this.renderPhotoStatusEverywhere();
  }

  private async handleDismissPhotoBannerClick(): Promise<void> {
    if (!this.stagedPhotoRecord) return;
    const nowIso = new Date().toISOString();
    const updated: PendingPhotoUploadRecord = {
      ...this.stagedPhotoRecord,
      bannerDismissedAt: nowIso,
    };
    this.stagedPhotoRecord = updated;
    this.showPendingPhotoBannerInDiscover = false;
    await savePendingPhotoUpload(updated).catch(() => {});
    this.renderDiscoveryPhotoBanner();
  }

  private async startBackgroundPhotoUpload(uid: string): Promise<void> {
    if (this.activeUid !== uid || !this.currentProfile || !this.callbacks.onUploadPhoto) {
      return;
    }
    let staged = this.stagedPhotoRecord;
    if (!staged) {
      staged = await getPendingPhotoUpload(uid).catch(() => null);
      if (staged) {
        this.stagedPhotoRecord = staged;
      }
    }
    if (!staged || staged.status === 'uploading') {
      return;
    }

    if (!this.storageHealth) {
      this.storageHealth = await this.probeStorage(false);
    }
    if (
      isStorageProvenUnavailable(this.storageHealth) ||
      isStorageActivationErrorCode(staged.errorCode) ||
      staged.errorCode === 'STORAGE_QUOTA_EXCEEDED'
    ) {
      const code = this.storageHealth?.errorCode || staged.errorCode || 'STORAGE_UNAVAILABLE';
      const nowIso = new Date().toISOString();
      const blockedRecord: PendingPhotoUploadRecord = {
        ...staged,
        status: 'failed',
        errorCode: code,
        errorMessage: null,
        lastCheckedAt: nowIso,
        updatedAt: nowIso,
      };
      this.stagedPhotoRecord = blockedRecord;
      await savePendingPhotoUpload(blockedRecord);
      this.renderPhotoStatusEverywhere();
      return;
    }

    const expectedGen = staged.generation || getDatingPhotoGeneration(uid);
    const uploadingRecord: PendingPhotoUploadRecord = {
      ...staged,
      generation: expectedGen,
      status: 'uploading',
      errorCode: null,
      errorMessage: null,
      bannerDismissedAt: null,
      attemptCount: (staged.attemptCount || 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    this.stagedPhotoRecord = uploadingRecord;
    this.showPendingPhotoBannerInDiscover = true;
    this.photoUploadProgressPct = null;
    this.photoJustSentKb = null;
    this.renderPhotoStatusEverywhere();
    void savePendingPhotoUpload(uploadingRecord);

    try {
      const blob = pendingPhotoRecordToBlob(uploadingRecord);
      const updated = await this.callbacks.onUploadPhoto({
        blob,
        blurDataUrl: uploadingRecord.blurDataUrl ?? null,
        existingProfile: this.currentProfile,
        expectedGeneration: expectedGen,
        onProgress: (pct) => {
          if (this.activeUid === uid && this.stagedPhotoRecord?.generation === expectedGen) {
            this.photoUploadProgressPct = pct;
            this.renderPhotoStatusEverywhere();
          }
        },
      });
      if (this.activeUid !== uid || this.stagedPhotoRecord?.generation !== expectedGen) {
        return;
      }
      this.currentProfile = updated;
      this.stagedPhotoRecord = null;
      this.photoUploadProgressPct = null;
      this.photoJustSentKb = Math.max(1, Math.round(uploadingRecord.byteSize / 1024));
      await clearPendingPhotoUpload(uid);
      this.callbacks.onSelfPhotoChanged?.(uid, this.resolveSelfAvatarPhotoUrl());

      if (this.isEditingProfile) {
        this.profileFeedbackEl.textContent = t('dating.photoSentState', { kb: this.photoJustSentKb });
        this.profileFeedbackEl.classList.remove('is-error');
      } else {
        this.discoveryFeedbackEl.textContent = t('dating.photoSentState', { kb: this.photoJustSentKb });
        this.discoveryFeedbackEl.classList.remove('is-error');
      }
    } catch (err) {
      if (this.activeUid !== uid || this.stagedPhotoRecord?.generation !== expectedGen) {
        return;
      }
      const errCode = err instanceof DatingPhotoError ? err.code : 'STORAGE_UPLOAD_FAILED';
      if (errCode === 'STORAGE_UPLOAD_ABORTED') {
        const pausedRecord: PendingPhotoUploadRecord = {
          ...uploadingRecord,
          status: 'failed',
          errorCode: 'STORAGE_UPLOAD_ABORTED',
          errorMessage: null,
          updatedAt: new Date().toISOString(),
        };
        this.stagedPhotoRecord = pausedRecord;
        this.photoUploadProgressPct = null;
        this.showPendingPhotoBannerInDiscover = true;
        await savePendingPhotoUpload(pausedRecord);
        this.callbacks.onSelfPhotoChanged?.(uid, this.resolveSelfAvatarPhotoUrl());
        return;
      }
      if (errCode === 'STORAGE_QUOTA_EXCEEDED') {
        this.storageHealth = {
          available: false,
          state: 'quota_exceeded',
          errorCode: 'STORAGE_QUOTA_EXCEEDED',
          checkedAt: new Date().toISOString(),
        };
      } else if (isStorageActivationErrorCode(errCode)) {
        this.storageHealth = {
          available: false,
          state: 'needs_activation',
          errorCode: errCode as DatingPhotoError['code'],
          checkedAt: new Date().toISOString(),
        };
      }
      const reason = this.mapPhotoError(err);
      const failedRecord: PendingPhotoUploadRecord = {
        ...uploadingRecord,
        status: 'failed',
        errorCode: errCode,
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      };
      this.stagedPhotoRecord = failedRecord;
      this.photoUploadProgressPct = null;
      this.showPendingPhotoBannerInDiscover = true;
      await savePendingPhotoUpload(failedRecord);
      this.callbacks.onSelfPhotoChanged?.(uid, this.resolveSelfAvatarPhotoUrl());

      if (this.isEditingProfile) {
        this.profileFeedbackEl.textContent = reason;
        this.profileFeedbackEl.classList.add('is-error');
      } else {
        this.discoveryFeedbackEl.textContent =
          errCode === 'STORAGE_QUOTA_EXCEEDED'
            ? reason
            : isStorageActivationErrorCode(errCode)
            ? t('dating.profileSavedPhotoNeedsActivation')
            : t('dating.profileSavedPhotoFailed');
        this.discoveryFeedbackEl.classList.add('is-error');
      }
    } finally {
      if (this.activeUid === uid) {
        this.renderPhotoStatusEverywhere();
      }
    }
  }

  private async handleRemovePhotoClick(): Promise<void> {
    if (this.isPhotoProcessing || !this.currentProfile?.photoUrl) return;

    if (!this.pendingRemovePhotoConfirm) {
      this.pendingRemovePhotoConfirm = true;
      if (this.pendingRemovePhotoTimer) clearTimeout(this.pendingRemovePhotoTimer);
      this.pendingRemovePhotoTimer = setTimeout(() => {
        if (this.pendingRemovePhotoConfirm) {
          this.pendingRemovePhotoConfirm = false;
          this.renderPhotoStatusEverywhere();
        }
      }, 4000);
      this.renderPhotoStatusEverywhere();
      return;
    }

    if (this.pendingRemovePhotoTimer) {
      clearTimeout(this.pendingRemovePhotoTimer);
      this.pendingRemovePhotoTimer = null;
    }
    this.pendingRemovePhotoConfirm = false;

    const uid = this.activeUid;
    if (uid) {
      bumpDatingPhotoGeneration(uid);
      await clearPendingPhotoUpload(uid).catch(() => {});
    }
    this.stagedPhotoRecord = null;
    this.photoUploadProgressPct = null;
    this.photoJustSentKb = null;

    if (!this.callbacks.onRemovePhoto) {
      if (uid) {
        this.callbacks.onSelfPhotoChanged?.(uid, null);
      }
      this.renderPhotoStatusEverywhere();
      return;
    }

    this.isPhotoProcessing = true;
    this.profileFeedbackEl.textContent = '';
    this.profileFeedbackEl.classList.remove('is-error');
    this.renderPhotoStatusEverywhere();

    try {
      this.currentProfile = await this.callbacks.onRemovePhoto();
      this.profileFeedbackEl.textContent = t('dating.photoRemoved');
      if (uid) {
        this.callbacks.onSelfPhotoChanged?.(uid, null);
      }
    } catch (err) {
      this.profileFeedbackEl.textContent = this.mapPhotoError(err);
      this.profileFeedbackEl.classList.add('is-error');
    } finally {
      this.isPhotoProcessing = false;
      this.renderPhotoStatusEverywhere();
    }
  }

  private resolveSelfAvatarPhotoUrl(): string | null {
    const p = this.currentProfile;
    if (!p || p.photoStatus === 'rejected' || p.photoStatus === 'none') {
      return null;
    }
    if (typeof p.photoUrl === 'string' && p.photoUrl.startsWith('https://')) {
      return p.photoUrl;
    }
    return null;
  }

  public reset(): void {
    this.activeUid = null;
    this.selfDisplayName = '';
    this.subViewMode = 'discover';
    this.ownMicroIntroManifest = null;
    this.currentProfile = null;
    this.queue = [];
    this.directoryEntries = [];
    this.directoryHasMore = false;
    this.unifiedItems = [];
    this.brokenPhotoUids.clear();
    this.showPublicDirectory = false;
    this.isReviewingPassed = false;
    this.usedToday = 0;
    this.remainingToday = DATING_DAILY_DISCOVERY_LIMIT;
    this.nextCursor = undefined;
    this.isLoading = false;
    this.isEditingProfile = false;
    this.showFilters = false;
    this.lastError = '';
    this.lastLoadSuccessUid = null;
    this.lastLoadSuccessAt = 0;
    this.matches = [];
    this.activities = [];
    this.celebratingMatch = null;
    this.openMatchMenuId = null;
    this.pendingUnmatchId = null;
    if (this.pendingUnmatchTimer) {
      clearTimeout(this.pendingUnmatchTimer);
      this.pendingUnmatchTimer = null;
    }
    this.pendingBlockCandidateUid = null;
    this.pendingBlockMatchId = null;
    if (this.pendingBlockTimer) {
      clearTimeout(this.pendingBlockTimer);
      this.pendingBlockTimer = null;
    }
    this.pendingDiscardConfirm = false;
    if (this.pendingDiscardTimer) {
      clearTimeout(this.pendingDiscardTimer);
      this.pendingDiscardTimer = null;
    }
    this.pendingRemovePhotoConfirm = false;
    if (this.pendingRemovePhotoTimer) {
      clearTimeout(this.pendingRemovePhotoTimer);
      this.pendingRemovePhotoTimer = null;
    }
    this.autoCelebratedMatchIds.clear();
    this.stagedPhotoRecord = null;
    this.storageHealth = null;
    this.showPendingPhotoBannerInDiscover = true;
    this.isCheckingStorageService = false;
    this.photoUploadProgressPct = null;
    this.photoJustSentKb = null;
    this.isPhotoProcessing = false;
    this.activeDiscoveryRequestId++;
    this.inFlightLoadUid = null;
    this.inFlightLoadPromise = null;
    this.filtersToggleBtn?.classList.remove('is-active');
    this.filtersCardEl.style.display = 'none';
    this.discoveryFeedbackEl.textContent = '';
    this.discoveryFeedbackEl.classList.remove('is-error');
    this.profileFeedbackEl.textContent = '';
    this.profileFeedbackEl.classList.remove('is-error');
    this.render();
  }

  public updateActivities(activities: Activity[]): void {
    this.activities = Array.isArray(activities) ? [...activities] : [];
    if (this.subViewMode === 'matches') {
      this.renderMatchesList();
    } else {
      this.renderHubActivitiesHighlight();
    }
  }

  public updateOwnProfileIntro(manifest: VaultManifestRecord | null): void {
    this.ownMicroIntroManifest = manifest;
    this.renderMicroIntroEditorState();
  }

  private renderMicroIntroEditorState(): void {
    if (!this.microIntroColEl) return;
    const caps = detectMediaEngineCapabilities();
    const hasCapture =
      caps.supportsIndexedDB &&
      caps.supportsMediaRecorder &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia);
    this.microIntroSupported = hasCapture || Boolean(this.ownMicroIntroManifest);

    if (!this.callbacks.onRecordOwnProfileIntro) {
      this.microIntroColEl.style.display = 'none';
      return;
    }
    this.microIntroColEl.style.display = 'flex';

    if (this.ownMicroIntroManifest) {
      const kb = Math.max(1, Math.round((this.ownMicroIntroManifest.totalBytes || 0) / 1024));
      const kindLabel =
        this.ownMicroIntroManifest.kind === 'video' ? t('media.modeClip') : t('media.modeVoice');
      this.microIntroStatusEl.textContent = t('media.profileIntroSavedBadge', {
        kind: kindLabel,
        kb,
      });
      this.microIntroStatusEl.classList.remove('is-muted');
      this.microIntroPlayBtn.textContent = t('media.profileIntroPlayBtn');
      this.microIntroPlayBtn.style.display = 'inline-flex';
      this.microIntroRemoveBtn.textContent = t('media.profileIntroRemoveBtn');
      this.microIntroRemoveBtn.style.display = 'inline-flex';
      this.microIntroRecordAudioBtn.textContent = t('media.profileIntroReplaceBtn');
      this.microIntroRecordAudioBtn.style.display = caps.supportsMediaRecorder ? 'inline-flex' : 'none';
      this.microIntroRecordVideoBtn.textContent = t('media.profileIntroRecordVideoBtn');
      this.microIntroRecordVideoBtn.style.display = caps.supportsMediaRecorder ? 'inline-flex' : 'none';
      return;
    }

    this.microIntroPlayBtn.style.display = 'none';
    this.microIntroRemoveBtn.style.display = 'none';

    if (!this.microIntroSupported) {
      this.microIntroStatusEl.textContent = t('media.profileIntroUnavailableFallback');
      this.microIntroStatusEl.classList.add('is-muted');
      this.microIntroRecordAudioBtn.style.display = 'none';
      this.microIntroRecordVideoBtn.style.display = 'none';
      return;
    }

    this.microIntroStatusEl.textContent = '';
    this.microIntroStatusEl.classList.remove('is-muted');
    this.microIntroRecordAudioBtn.textContent = t('media.profileIntroRecordAudioBtn');
    this.microIntroRecordAudioBtn.style.display = 'inline-flex';
    this.microIntroRecordVideoBtn.textContent = t('media.profileIntroRecordVideoBtn');
    this.microIntroRecordVideoBtn.style.display = 'inline-flex';
  }

  public updateMatches(matches: DatingMatch[]): void {
    this.matches = matches;
    if (this.celebratingMatch) {
      const updated = matches.find((m) => m.matchId === this.celebratingMatch?.matchId);
      if (updated && updated.status === 'matched') {
        this.celebratingMatch = updated;
      } else if (updated && updated.status === 'unmatched') {
        this.celebratingMatch = null;
      }
    }

    if (
      !this.celebratingMatch &&
      !this.isEditingProfile &&
      this.currentProfile &&
      this.activeUid &&
      this.rootEl.style.display !== 'none'
    ) {
      const active = filterActiveDatingMatches(matches, this.activeUid);
      const unseen = active.find((m) => {
        const isSeen = m.participantA === this.activeUid ? m.seenByA : m.seenByB;
        return !isSeen && !this.autoCelebratedMatchIds.has(m.matchId);
      });
      if (unseen) {
        this.celebratingMatch = unseen;
        this.autoCelebratedMatchIds.add(unseen.matchId);
      }
    }

    this.render();
  }

  public async loadForSession(session: UserSession): Promise<void> {
    if (!session.talk2tmId) return;
    const targetUid = session.userId;
    if (this.inFlightLoadPromise && this.inFlightLoadUid === targetUid) {
      return this.inFlightLoadPromise;
    }
    if (
      this.activeUid === targetUid &&
      this.lastLoadSuccessUid === targetUid &&
      !this.lastError &&
      !this.isLoading &&
      Date.now() - this.lastLoadSuccessAt < 4000
    ) {
      this.render();
      return;
    }

    if (this.activeUid !== targetUid) {
      this.reset();
      this.activeUid = targetUid;
      this.nameInput.value = session.displayName || '';
    }
    this.selfDisplayName = session.displayName || '';

    if (!this.callbacks.onLoadWorkspace) return;
    const reqId = ++this.activeDiscoveryRequestId;
    this.isLoading = true;
    this.lastError = '';
    this.render();

    const loadTask = (async () => {
      try {
        const workspace = await this.callbacks.onLoadWorkspace!();
        if (this.activeUid !== targetUid || this.activeDiscoveryRequestId !== reqId) return;

        this.lastLoadSuccessUid = targetUid;
        this.lastLoadSuccessAt = Date.now();
        this.currentProfile = workspace.profile;
        this.currentFilters = workspace.filters;
        this.syncFiltersToInputs();
        if (workspace.matches) {
          this.matches = workspace.matches;
        }
        if (workspace.discovery) {
          this.applyDiscoveryResult(workspace.discovery);
        } else {
          this.queue = [];
          this.rebuildUnifiedDiscovery();
        }

        const persistedUpload =
          workspace.pendingPhotoUpload !== undefined
            ? workspace.pendingPhotoUpload
            : await getPendingPhotoUpload(targetUid).catch(() => null);

        this.storageHealth =
          workspace.storageHealth !== undefined
            ? workspace.storageHealth
            : await this.probeStorage(true);
        if (this.activeUid !== targetUid || this.activeDiscoveryRequestId !== reqId) return;

        const reconciled = reconcilePendingPhotoOnSessionStart({
          record: persistedUpload && persistedUpload.uid === targetUid ? persistedUpload : null,
          currentProfile: this.currentProfile,
          storageHealth: this.storageHealth,
        });

        this.stagedPhotoRecord = reconciled.record;
        this.showPendingPhotoBannerInDiscover = reconciled.showBannerInDiscover;

        if (reconciled.action === 'clear_invalid') {
          await clearPendingPhotoUpload(targetUid).catch(() => {});
        } else if (reconciled.action === 'update' && reconciled.record) {
          await savePendingPhotoUpload(reconciled.record).catch(() => {});
        }

        this.isEditingProfile = false;
        if (!this.currentProfile) {
          this.populateProfileFormFromSession(session);
        } else {
          this.populateProfileFormFromExisting(this.currentProfile);
        }
        this.callbacks.onSelfPhotoChanged?.(targetUid, this.resolveSelfAvatarPhotoUrl());
        if (!this.celebratingMatch && !this.isEditingProfile && this.activeUid) {
          const active = filterActiveDatingMatches(this.matches, this.activeUid);
          const unseen = active.find((m) => {
            const isSeen = m.participantA === this.activeUid ? m.seenByA : m.seenByB;
            return !isSeen && !this.autoCelebratedMatchIds.has(m.matchId);
          });
          if (unseen) {
            this.celebratingMatch = unseen;
            this.autoCelebratedMatchIds.add(unseen.matchId);
          }
        }

        // Retoma automaticamente apenas se Storage estiver disponível e não excedido limite de tentativas
        if (
          reconciled.shouldAutoRetry &&
          this.currentProfile &&
          this.stagedPhotoRecord &&
          this.stagedPhotoRecord.status === 'pending' &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          void this.startBackgroundPhotoUpload(targetUid);
        }
      } catch (err: any) {
        if (this.activeUid === targetUid && this.activeDiscoveryRequestId === reqId) {
          this.lastLoadSuccessAt = 0;
          this.lastLoadSuccessUid = null;
          this.lastError = err?.message || t('app.unexpectedError');
        }
      } finally {
        if (this.inFlightLoadPromise === loadTask) {
          this.inFlightLoadPromise = null;
          this.inFlightLoadUid = null;
        }
        if (this.activeUid === targetUid && this.activeDiscoveryRequestId === reqId) {
          this.isLoading = false;
          this.render();
        }
      }
    })();

    this.inFlightLoadUid = targetUid;
    this.inFlightLoadPromise = loadTask;
    return loadTask;
  }

  private populateProfileFormFromSession(session: UserSession): void {
    this.nameInput.value = session.displayName || '';
    this.ageInput.value = '';
    this.genderSelect.value = 'woman';
    this.seekingSelect.value = 'all';
    this.countrySelect.value = detectSuggestedCountry().iso || 'AO';
    this.cityInput.value = '';
    this.intentSelect.value = 'meet_people';
    this.bioTextarea.value = '';
    this.discoverableCheckbox.checked = true;
    this.pausedCheckbox.checked = false;
    this.adultCheckbox.checked = false;
    this.termsCheckbox.checked = false;
    this.updateBioCounter();
  }

  private populateProfileFormFromExisting(profile: DatingProfile): void {
    this.nameInput.value = profile.displayName;
    this.ageInput.value = String(profile.age);
    this.genderSelect.value = profile.gender;
    this.seekingSelect.value = profile.seeking;
    this.countrySelect.value = profile.countryCode;
    this.cityInput.value = profile.city;
    this.intentSelect.value = profile.intent;
    this.bioTextarea.value = sanitizeVisibleDatingBio(profile.bio);
    this.discoverableCheckbox.checked = profile.discoverable;
    this.pausedCheckbox.checked = profile.paused;
    this.adultCheckbox.checked = profile.adultConfirmed;
    this.termsCheckbox.checked = Boolean(profile.termsAcceptedAt);
    this.updateBioCounter();
  }

  private syncFiltersToInputs(): void {
    this.filterMinAgeInput.value = String(this.currentFilters.minAge);
    this.filterMaxAgeInput.value = String(this.currentFilters.maxAge);
    this.filterSeekingSelect.value = this.currentFilters.seeking;
    this.filterCountrySelect.value = this.currentFilters.countryCode;
    this.filterCityInput.value = this.currentFilters.city;
  }

  private applyDiscoveryResult(result: DatingDiscoveryResult): void {
    this.queue = [...result.candidates];
    this.brokenPhotoUids.clear();
    for (const candidate of this.queue) {
      if (shouldDisplayCandidatePhoto(candidate)) {
        cacheCandidatePhotoUrl(candidate.uid, candidate.photoUrl);
      }
    }
    this.usedToday = result.usedToday;
    this.remainingToday = result.remainingToday;
    this.nextCursor = result.nextCursorUpdatedAt;
    this.rebuildUnifiedDiscovery();
  }

  public setSubView(mode: 'discover' | 'matches'): void {
    this.subViewMode = mode;
    if (mode === 'matches') {
      this.openMatchMenuId = null;
    }
    this.render();
  }

  public openProfileEditor(options?: { promptMessage?: string }): void {
    this.isEditingProfile = true;
    this.profileFeedbackEl.textContent = options?.promptMessage || '';
    this.profileFeedbackEl.classList.remove('is-error');
    this.saveProfileBtn.classList.remove('is-dirty');
    if (this.currentProfile) {
      this.populateProfileFormFromExisting(this.currentProfile);
    }
    if (this.callbacks.onLoadOwnProfileIntro) {
      void this.callbacks
        .onLoadOwnProfileIntro()
        .then((manifest) => {
          this.ownMicroIntroManifest = manifest;
          this.renderMicroIntroEditorState();
        })
        .catch(() => {
          this.renderMicroIntroEditorState();
        });
    }
    this.render();
  }

  public handleBackStep(): boolean {
    if (this.subViewMode !== 'matches' && this.isEditingProfile) {
      this.isEditingProfile = false;
      this.render();
      return true;
    }
    if (this.subViewMode !== 'matches' && this.showFilters) {
      this.showFilters = false;
      this.filtersCardEl.style.display = 'none';
      this.filtersToggleBtn?.classList.remove('is-active');
      return true;
    }
    return false;
  }

  private async handleSaveProfileSubmit(): Promise<void> {
    this.profileFeedbackEl.textContent = '';
    this.profileFeedbackEl.classList.remove('is-error');
    this.discoveryFeedbackEl.textContent = '';
    this.discoveryFeedbackEl.classList.remove('is-error');

    const selectedCountry = getCountryByIso(this.countrySelect.value);
    const fallbackCity = getCountryDisplayName(selectedCountry) || this.countrySelect.value || 'Global';
    const rawCity = (this.cityInput.value || '').trim();
    const rawBio = (this.bioTextarea.value || '').trim();

    const input: DatingProfileInput = {
      displayName: this.nameInput.value,
      age: Number(this.ageInput.value),
      gender: this.genderSelect.value as DatingGender,
      seeking: this.seekingSelect.value as DatingSeeking,
      countryCode: this.countrySelect.value,
      city: rawCity || fallbackCity,
      bio: rawBio || t('dating.defaultBio'),
      intent: this.intentSelect.value as DatingIntent,
      adultConfirmed: this.adultCheckbox.checked,
      termsAccepted: this.termsCheckbox.checked,
      discoverable: this.discoverableCheckbox.checked,
      paused: this.pausedCheckbox.checked,
    };

    const check = validateDatingProfileInput(input);
    if (!check.valid) {
      this.profileFeedbackEl.textContent = check.error || t('dating.errProfileInvalid');
      this.profileFeedbackEl.classList.add('is-error');
      return;
    }

    const targetUid = this.activeUid;
    if (!this.callbacks.onSaveProfile || !targetUid) return;
    this.saveProfileBtn.disabled = true;
    this.saveProfileBtn.textContent = t('dating.savingBtn');
    try {
      const res = await this.callbacks.onSaveProfile(input, this.currentProfile);
      if (this.activeUid !== targetUid) return;

      this.currentProfile = res.profile;
      this.currentFilters = validateDatingFilters(
        {
          ...this.currentFilters,
          seeking: res.profile.seeking,
          countryCode: res.profile.countryCode,
        },
        res.profile.countryCode
      );
      this.syncFiltersToInputs();

      // Fecha o editor imediatamente assim que os dados essenciais são confirmados
      this.isEditingProfile = false;
      this.saveProfileBtn.classList.remove('is-dirty');
      const photoBlockedByActivation =
        this.stagedPhotoRecord && this.isServiceProvenUnavailableForRecord(this.stagedPhotoRecord);
      if (photoBlockedByActivation) {
        this.discoveryFeedbackEl.textContent =
          this.stagedPhotoRecord?.errorCode === 'STORAGE_QUOTA_EXCEEDED' ||
          this.storageHealth?.state === 'quota_exceeded'
            ? t('dating.photoErrQuotaExceeded')
            : t('dating.profileSavedPhotoNeedsActivation');
      } else if (this.stagedPhotoRecord && this.stagedPhotoRecord.status !== 'failed') {
        this.discoveryFeedbackEl.textContent = t('dating.profileSavedPhotoPending');
      } else if (res.pendingOfflineSync) {
        this.discoveryFeedbackEl.textContent = t('dating.profileSavedOffline');
      } else {
        this.discoveryFeedbackEl.textContent = t('dating.profileSaved');
      }
      this.discoveryFeedbackEl.classList.remove('is-error');
      this.render();

      // Executa descoberta e upload de foto de forma independente em segundo plano
      if (
        res.profile.discoverable &&
        !res.profile.paused &&
        !res.profile.suspended
      ) {
        if (this.queue.length === 0) {
          void this.refreshDiscoveryInBackground();
        }
      } else {
        this.queue = [];
        this.rebuildUnifiedDiscovery();
        this.render();
      }

      if (
        this.stagedPhotoRecord &&
        this.stagedPhotoRecord.status === 'pending' &&
        !photoBlockedByActivation &&
        this.callbacks.onUploadPhoto
      ) {
        void this.startBackgroundPhotoUpload(targetUid);
      }
    } catch (err: any) {
      this.profileFeedbackEl.textContent = err?.message || t('app.unexpectedError');
      this.profileFeedbackEl.classList.add('is-error');
    } finally {
      this.saveProfileBtn.disabled = false;
      this.saveProfileBtn.textContent = t('dating.saveProfileBtn');
    }
  }

  private async refreshDiscoveryInBackground(): Promise<void> {
    if (!this.callbacks.onDiscover || !this.activeUid) return;
    const targetUid = this.activeUid;
    const reqId = ++this.activeDiscoveryRequestId;
    this.isLoading = true;
    this.lastError = '';
    this.render();

    try {
      const res = await this.callbacks.onDiscover(this.currentFilters);
      if (this.activeUid !== targetUid || this.activeDiscoveryRequestId !== reqId) {
        return;
      }
      this.applyDiscoveryResult(res);
    } catch (err: any) {
      if (this.activeUid !== targetUid || this.activeDiscoveryRequestId !== reqId) {
        return;
      }
      this.lastError = err?.message || t('app.unexpectedError');
    } finally {
      if (this.activeUid === targetUid && this.activeDiscoveryRequestId === reqId) {
        this.isLoading = false;
        this.render();
      }
    }
  }

  private async handleReactivate(): Promise<void> {
    if (!this.callbacks.onSetVisibility) return;
    this.reactivateBtn.disabled = true;
    try {
      this.currentProfile = await this.callbacks.onSetVisibility({
        discoverable: true,
        paused: false,
      });
      await this.handleApplyFilters();
    } catch (err: any) {
      this.discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
      this.discoveryFeedbackEl.classList.add('is-error');
    } finally {
      this.reactivateBtn.disabled = false;
      this.render();
    }
  }

  private async handleApplyFilters(cursorUpdatedAt?: string): Promise<void> {
    if (!this.callbacks.onDiscover || !this.activeUid) return;
    const targetUid = this.activeUid;
    const reqId = ++this.activeDiscoveryRequestId;
    this.isReviewingPassed = false;
    this.currentFilters = validateDatingFilters({
      minAge: Number(this.filterMinAgeInput.value),
      maxAge: Number(this.filterMaxAgeInput.value),
      seeking: this.filterSeekingSelect.value as DatingSeeking,
      countryCode: this.filterCountrySelect.value,
      city: this.filterCityInput.value,
    });
    this.syncFiltersToInputs();
    this.isLoading = true;
    this.lastError = '';
    this.discoveryFeedbackEl.textContent = '';
    this.discoveryFeedbackEl.classList.remove('is-error');
    this.render();

    try {
      const res = await this.callbacks.onDiscover(this.currentFilters, cursorUpdatedAt);
      if (this.activeUid !== targetUid || this.activeDiscoveryRequestId !== reqId) {
        return;
      }
      this.applyDiscoveryResult(res);
    } catch (err: any) {
      if (this.activeUid !== targetUid || this.activeDiscoveryRequestId !== reqId) {
        return;
      }
      this.lastError = err?.message || t('app.unexpectedError');
    } finally {
      if (this.activeUid === targetUid && this.activeDiscoveryRequestId === reqId) {
        this.isLoading = false;
        this.render();
      }
    }
  }

  private async handleWidenDistanceFilters(): Promise<void> {
    const status = inspectActiveDatingFilters(this.currentFilters);
    const nextFilters = { ...this.currentFilters };
    if (status.hasLocationFilter) {
      nextFilters.countryCode = '';
      nextFilters.city = '';
    } else {
      nextFilters.minAge = DATING_MIN_AGE;
      nextFilters.maxAge = DATING_MAX_AGE;
      nextFilters.seeking = 'all';
    }
    this.currentFilters = validateDatingFilters(nextFilters);
    this.syncFiltersToInputs();
    this.showFilters = false;
    this.filtersToggleBtn?.classList.remove('is-active');
    await this.handleApplyFilters();
  }

  private getMatchedPartnerUidSet(): Set<string> {
    const myUid = this.activeUid || '';
    const out = new Set<string>();
    for (const m of this.matches) {
      if (m.participantA === myUid && m.participantB) {
        out.add(m.participantB);
      } else if (m.participantB === myUid && m.participantA) {
        out.add(m.participantA);
      }
    }
    return out;
  }

  private async handleReviewPassedProfiles(): Promise<void> {
    const uid = this.activeUid;
    if (!uid) return;
    const matchedUids = this.getMatchedPartnerUidSet();
    const cachedPassed = loadPassedCandidatesForReview(uid, matchedUids).filter(
      (c) =>
        !this.brokenPhotoUids.has(c.uid) &&
        !isConfirmedNonHumanAccount(c as unknown as Partial<DatingProfile> & Record<string, unknown>) &&
        shouldDisplayCandidatePhoto(c)
    );

    this.discoveryFeedbackEl.textContent = '';
    this.discoveryFeedbackEl.classList.remove('is-error');

    if (cachedPassed.length > 0) {
      this.isReviewingPassed = true;
      this.lastError = '';
      this.queue = [...cachedPassed];
      this.rebuildUnifiedDiscovery();
      this.render();
      return;
    }
    this.isReviewingPassed = false;
    this.render();
  }

  private async handleExitReviewPassed(): Promise<void> {
    this.isReviewingPassed = false;
    this.queue = [];
    this.rebuildUnifiedDiscovery();
    if (this.remainingToday > 0 && this.callbacks.onDiscover) {
      await this.handleApplyFilters();
      return;
    }
    this.render();
  }

  private dismissCelebrationBanner(): void {
    const match = this.celebratingMatch;
    this.celebratingMatch = null;
    if (match && this.callbacks.onMarkMatchSeen) {
      void this.callbacks.onMarkMatchSeen(match).catch(() => {});
    }
    this.render();
  }

  private async handleOpenCelebratedMatchChat(): Promise<void> {
    const match = this.celebratingMatch;
    if (!match || !this.callbacks.onOpenMatchChat) return;
    this.matchOpenChatBtn.disabled = true;
    this.matchContinueBtn.disabled = true;
    try {
      this.celebratingMatch = null;
      await this.callbacks.onOpenMatchChat(match);
    } catch (err: any) {
      this.discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
      this.discoveryFeedbackEl.classList.add('is-error');
    } finally {
      this.matchOpenChatBtn.disabled = false;
      this.matchContinueBtn.disabled = false;
    }
  }

  public async triggerLikeForCandidate(uid: string): Promise<void> {
    const candidate = this.queue.find((c) => c.uid === uid);
    if (!candidate) return;
    await this.handleLikeCandidate(candidate);
  }

  public async triggerPassForCandidate(uid: string): Promise<void> {
    const candidate = this.queue.find((c) => c.uid === uid);
    if (!candidate) return;
    await this.handleEvaluateCandidate(candidate, 'pass');
  }

  private async handleLikeCandidate(candidate: DatingProfile): Promise<void> {
    if (this.remainingToday <= 0) return;
    if (!this.currentProfile) {
      this.openProfileEditor({ promptMessage: t('dating.errProfileNotFound') });
      return;
    }
    if (!this.callbacks.onLike) return;

    this.discoveryFeedbackEl.textContent = '';
    this.discoveryFeedbackEl.classList.remove('is-error');

    try {
      const res = await this.callbacks.onLike(candidate);
      if (this.activeUid) {
        removePassedCandidateSnapshot(this.activeUid, candidate.uid);
      }
      this.queue = this.queue.filter((c) => c.uid !== candidate.uid);
      this.rebuildUnifiedDiscovery();
      this.usedToday = Math.min(DATING_DAILY_DISCOVERY_LIMIT, this.usedToday + 1);
      this.remainingToday = Math.max(0, DATING_DAILY_DISCOVERY_LIMIT - this.usedToday);

      if (res.matched && res.match) {
        this.celebratingMatch = res.match;
        this.autoCelebratedMatchIds.add(res.match.matchId);
        if (!this.matches.some((m) => m.matchId === res.match!.matchId)) {
          this.matches = [res.match, ...this.matches];
        }
      } else {
        this.discoveryFeedbackEl.textContent = t('dating.likeSentNotice');
        this.discoveryFeedbackEl.classList.remove('is-error');
      }

      if (this.isReviewingPassed && this.queue.length === 0) {
        this.isReviewingPassed = false;
        if (!res.matched) {
          this.discoveryFeedbackEl.textContent = t('dating.reviewDoneNotice');
        }
      } else if (!this.isReviewingPassed && this.queue.length === 0 && this.remainingToday > 0 && this.nextCursor) {
        await this.handleApplyFilters(this.nextCursor);
        return;
      }
      this.render();
    } catch (err: any) {
      this.discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
      this.discoveryFeedbackEl.classList.add('is-error');
    } finally {
      this.render();
    }
  }

  private async handleEvaluateCandidate(
    candidate: DatingProfile,
    decision: DatingEvaluationDecision
  ): Promise<void> {
    if (this.isReviewingPassed && this.remainingToday <= 0) {
      this.queue = this.queue.filter((c) => c.uid !== candidate.uid);
      this.rebuildUnifiedDiscovery();
      if (this.queue.length === 0) {
        this.isReviewingPassed = false;
        this.discoveryFeedbackEl.textContent = t('dating.reviewDoneNotice');
        this.discoveryFeedbackEl.classList.remove('is-error');
      }
      this.render();
      return;
    }

    if (!this.callbacks.onEvaluate) return;

    try {
      await this.callbacks.onEvaluate(candidate.uid, decision);
      if (this.activeUid && (decision === 'pass' || decision === 'seen')) {
        savePassedCandidateSnapshot(this.activeUid, candidate);
      }
      this.queue = this.queue.filter((c) => c.uid !== candidate.uid);
      this.rebuildUnifiedDiscovery();
      this.usedToday = Math.min(DATING_DAILY_DISCOVERY_LIMIT, this.usedToday + 1);
      this.remainingToday = Math.max(0, DATING_DAILY_DISCOVERY_LIMIT - this.usedToday);

      if (this.isReviewingPassed && this.queue.length === 0) {
        this.isReviewingPassed = false;
        this.discoveryFeedbackEl.textContent = t('dating.reviewDoneNotice');
        this.discoveryFeedbackEl.classList.remove('is-error');
      } else if (!this.isReviewingPassed && this.queue.length === 0 && this.remainingToday > 0 && this.nextCursor) {
        await this.handleApplyFilters(this.nextCursor);
        return;
      }
      this.render();
    } catch (err: any) {
      this.discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
      this.discoveryFeedbackEl.classList.add('is-error');
    } finally {
      this.render();
    }
  }

  private formatIntentLabel(intent?: DatingIntent | null): string {
    if (intent === 'serious') return t('dating.intentSerious');
    if (intent === 'chat') return t('dating.intentChat');
    return t('dating.intentMeetPeople');
  }

  private buildActiveFilterSummaryText(): string {
    const parts: string[] = [];
    const cityText = (this.currentFilters.city || '').trim();
    const countryObj = this.currentFilters.countryCode
      ? getCountryByIso(this.currentFilters.countryCode)
      : undefined;
    if (cityText && countryObj) {
      parts.push(`${cityText}, ${getCountryDisplayName(countryObj)}`);
    } else if (countryObj) {
      parts.push(getCountryDisplayName(countryObj));
    } else if (cityText) {
      parts.push(cityText);
    }
    if (this.currentFilters.minAge > DATING_MIN_AGE || this.currentFilters.maxAge < DATING_MAX_AGE) {
      parts.push(`${this.currentFilters.minAge}–${this.currentFilters.maxAge}`);
    }
    if (this.currentFilters.seeking !== 'all') {
      parts.push(
        this.currentFilters.seeking === 'women'
          ? t('dating.seekingWomen')
          : t('dating.seekingMen')
      );
    }
    return parts.join(' · ') || t('dating.deskFilterSummaryAll');
  }

  private renderMatchesList(): void {
    const myUid = this.activeUid || '';
    const activeMatches = filterActiveDatingMatches(this.matches, myUid);
    this.matchesTitleEl.textContent = t('dating.matchesSectionTitle', {
      count: activeMatches.length,
    });
    this.matchesListEl.innerHTML = '';

    if (activeMatches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ttm-connect-empty';
      empty.textContent = t('dating.matchesEmpty');
      this.matchesListEl.appendChild(empty);
      return;
    }

    activeMatches.forEach((match) => {
      const partner = getDatingMatchPartner(match, myUid);
      const isSeen = match.participantA === myUid ? match.seenByA : match.seenByB;

      const item = document.createElement('div');
      item.className = 'ttm-connect-item ttm-match-row';

      const partnerName = partner.displayName || t('connect.defaultContact');
      const partnerPhoto = getCachedCandidatePhotoUrl(partner.uid);
      const avatar = createMonogramAvatar(partnerName, partner.uid || partnerName, 'md', partnerPhoto);
      avatar.classList.add('is-inspectable');
      avatar.setAttribute('aria-label', t('explore.viewProfileAria', { name: partnerName }));
      avatar.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onInspectMatchPartner?.(match);
      });
      item.appendChild(avatar);

      const meta = document.createElement('div');
      meta.className = 'ttm-connect-item-meta is-inspectable';
      meta.setAttribute('role', 'button');
      meta.tabIndex = 0;
      meta.setAttribute('aria-label', t('explore.viewProfileAria', { name: partnerName }));
      meta.addEventListener('click', () => {
        this.callbacks.onInspectMatchPartner?.(match);
      });
      meta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.callbacks.onInspectMatchPartner?.(match);
        }
      });

      const nameRow = document.createElement('div');
      nameRow.className = 'ttm-dating-match-name-row';

      const nameEl = document.createElement('div');
      nameEl.className = 'ttm-connect-item-name';
      nameEl.textContent = partner.displayName || t('connect.defaultContact');
      nameRow.appendChild(nameEl);

      if (!isSeen) {
        const newBadge = document.createElement('span');
        newBadge.className = 'ttm-dating-new-badge';
        newBadge.textContent = t('dating.matchNewBadge');
        nameRow.appendChild(newBadge);
      }

      const mutualCheckIns = countMutualCheckInsForPeer(this.activities, myUid, partner.uid);
      if (hasVerifiedPresenceBadge(mutualCheckIns)) {
        nameRow.appendChild(this.buildVerifiedPresenceBadge(mutualCheckIns));
      }

      const subEl = document.createElement('div');
      subEl.className = 'ttm-connect-item-sub';
      subEl.textContent = t('dating.matchSubLabel');

      meta.appendChild(nameRow);
      meta.appendChild(subEl);

      const actions = document.createElement('div');
      actions.className = 'ttm-connect-item-actions';

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
      openBtn.textContent = t('dating.matchOpenBtn');
      openBtn.addEventListener('click', async () => {
        if (!this.callbacks.onOpenMatchChat) return;
        openBtn.disabled = true;
        try {
          await this.callbacks.onOpenMatchChat(match);
        } catch (err: any) {
          this.discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
          this.discoveryFeedbackEl.classList.add('is-error');
          openBtn.disabled = false;
        }
      });

      const moreWrap = document.createElement('div');
      moreWrap.className = 'ttm-more-wrap';

      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'ttm-more-btn';
      moreBtn.setAttribute('aria-label', t('dating.moreActionsAria'));
      moreBtn.setAttribute('aria-expanded', this.openMatchMenuId === match.matchId ? 'true' : 'false');
      moreBtn.textContent = '···';
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openMatchMenuId = this.openMatchMenuId === match.matchId ? null : match.matchId;
        this.renderMatchesList();
      });

      const menu = document.createElement('div');
      menu.className = 'ttm-more-menu';
      const isMenuOpen = this.openMatchMenuId === match.matchId;
      menu.style.display = isMenuOpen ? 'flex' : 'none';

      const reportBtn = document.createElement('button');
      reportBtn.type = 'button';
      reportBtn.className = 'ttm-more-menu-item';
      reportBtn.textContent = t('dating.reportBtn');
      reportBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openMatchMenuId = null;
        this.callbacks.onReportMatch?.(match);
      });

      const isBlockConfirming = this.pendingBlockMatchId === match.matchId;
      const blockBtn = document.createElement('button');
      blockBtn.type = 'button';
      blockBtn.className = isBlockConfirming
        ? 'ttm-more-menu-item is-danger is-confirming'
        : 'ttm-more-menu-item is-danger';
      blockBtn.textContent = isBlockConfirming
        ? t('dating.blockConfirmBtn')
        : t('dating.blockBtn');
      blockBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (this.pendingBlockMatchId !== match.matchId) {
          this.pendingBlockMatchId = match.matchId;
          this.pendingBlockCandidateUid = null;
          this.openMatchMenuId = match.matchId;
          if (this.pendingBlockTimer) clearTimeout(this.pendingBlockTimer);
          this.pendingBlockTimer = setTimeout(() => {
            if (this.pendingBlockMatchId === match.matchId) {
              this.pendingBlockMatchId = null;
              this.renderMatchesList();
            }
          }, 4000);
          this.renderMatchesList();
          return;
        }
        if (this.pendingBlockTimer) {
          clearTimeout(this.pendingBlockTimer);
          this.pendingBlockTimer = null;
        }
        this.pendingBlockMatchId = null;
        this.openMatchMenuId = null;
        if (!this.callbacks.onBlockUser) return;
        blockBtn.disabled = true;
        openBtn.disabled = true;
        try {
          await this.callbacks.onBlockUser(partner.uid, partner.displayName || '');
          this.discoveryFeedbackEl.textContent = t('dating.blockedDoneNotice');
          this.discoveryFeedbackEl.classList.remove('is-error');
        } catch (err: any) {
          this.discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
          this.discoveryFeedbackEl.classList.add('is-error');
          blockBtn.disabled = false;
          openBtn.disabled = false;
        }
      });

      const isConfirming = this.pendingUnmatchId === match.matchId;
      const unmatchBtn = document.createElement('button');
      unmatchBtn.type = 'button';
      unmatchBtn.className = isConfirming
        ? 'ttm-more-menu-item is-danger is-confirming'
        : 'ttm-more-menu-item is-danger';
      unmatchBtn.textContent = isConfirming
        ? t('dating.unmatchConfirmBtn')
        : t('dating.unmatchBtn');
      unmatchBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (this.pendingUnmatchId !== match.matchId) {
          this.pendingUnmatchId = match.matchId;
          this.openMatchMenuId = match.matchId;
          if (this.pendingUnmatchTimer) clearTimeout(this.pendingUnmatchTimer);
          this.pendingUnmatchTimer = setTimeout(() => {
            if (this.pendingUnmatchId === match.matchId) {
              this.pendingUnmatchId = null;
              this.renderMatchesList();
            }
          }, 4000);
          this.renderMatchesList();
          return;
        }

        if (this.pendingUnmatchTimer) {
          clearTimeout(this.pendingUnmatchTimer);
          this.pendingUnmatchTimer = null;
        }
        this.pendingUnmatchId = null;
        this.openMatchMenuId = null;
        if (!this.callbacks.onUnmatch) return;
        unmatchBtn.disabled = true;
        openBtn.disabled = true;
        try {
          await this.callbacks.onUnmatch(match.matchId);
          this.discoveryFeedbackEl.textContent = t('dating.unmatchDoneNotice');
          this.discoveryFeedbackEl.classList.remove('is-error');
        } catch (err: any) {
          this.discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
          this.discoveryFeedbackEl.classList.add('is-error');
          unmatchBtn.disabled = false;
          openBtn.disabled = false;
        }
      });

      menu.appendChild(reportBtn);
      menu.appendChild(blockBtn);
      menu.appendChild(unmatchBtn);
      moreWrap.appendChild(moreBtn);
      moreWrap.appendChild(menu);

      if (this.callbacks.onProposeActivityForMatch) {
        const proposeBtn = document.createElement('button');
        proposeBtn.type = 'button';
        proposeBtn.className = 'ttm-btn-mini ttm-match-activity-btn';
        proposeBtn.textContent = t('activities.proposeShortBtn');
        proposeBtn.title = t('activities.proposeTitle');
        proposeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onProposeActivityForMatch?.(match);
        });
        actions.appendChild(proposeBtn);
      }

      actions.appendChild(openBtn);
      actions.appendChild(moreWrap);
      item.appendChild(meta);
      item.appendChild(actions);
      this.matchesListEl.appendChild(item);
    });

    this.renderMatchesActivitiesSection(myUid);
  }

  private formatActivityTypeLabel(type: Activity['type']): string {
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

  private renderMatchesActivitiesSection(myUid: string): void {
    if (!this.activitiesBoxEl || !this.activitiesListEl) return;
    const visible = myUid
      ? filterVisibleActivitiesForUser(this.activities, myUid, Date.now()).filter(
          (a) => a.status !== 'cancelled'
        )
      : [];

    this.activitiesTitleEl.textContent = t('activities.matchesSectionTitle', {
      count: visible.length,
    });
    this.activitiesListEl.innerHTML = '';

    if (visible.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ttm-connect-empty ttm-matches-activities-empty';
      empty.textContent = t('activities.matchesEmpty');
      this.activitiesListEl.appendChild(empty);
      return;
    }

    visible.forEach((act) => {
      const row = document.createElement('div');
      row.className = 'ttm-matches-activity-item';

      const info = document.createElement('div');
      info.className = 'ttm-matches-activity-info';

      const top = document.createElement('div');
      top.className = 'ttm-matches-activity-top';

      const typeTag = document.createElement('span');
      typeTag.className = 'ttm-mission-type-chip';
      typeTag.textContent = this.formatActivityTypeLabel(act.type);

      const statusBadge = document.createElement('span');
      statusBadge.className = `ttm-mission-status-badge is-${act.status}`;
      statusBadge.textContent = this.formatActivityStatusLabel(act.status);

      top.appendChild(typeTag);
      top.appendChild(statusBadge);

      const desc = document.createElement('div');
      desc.className = 'ttm-matches-activity-desc';
      desc.textContent = act.description;

      const meta = document.createElement('div');
      meta.className = 'ttm-matches-activity-meta';
      const acceptedCount = act.participantIds.filter((u) => act.confirmations[u] === 'accepted').length;
      const when = toActivityMillis(act.scheduledAt) > 0 ? formatFullDateTime(act.scheduledAt) : '';
      meta.textContent = `${act.location.publicSpot}, ${act.location.city} · ${when} · ${acceptedCount}/${act.participantIds.length}`;

      info.appendChild(top);
      info.appendChild(desc);
      info.appendChild(meta);

      const actActions = document.createElement('div');
      actActions.className = 'ttm-matches-activity-actions';

      const needsMyConfirm =
        (act.status === 'open' || act.status === 'modified') &&
        act.confirmations[myUid] !== 'accepted' &&
        Boolean(this.callbacks.onConfirmActivity);

      if (needsMyConfirm) {
        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
        confirmBtn.textContent = t('activities.confirmBtn');
        confirmBtn.addEventListener('click', async () => {
          confirmBtn.disabled = true;
          try {
            await this.callbacks.onConfirmActivity?.(act.activityId);
          } catch (err: any) {
            this.discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
            this.discoveryFeedbackEl.classList.add('is-error');
            confirmBtn.disabled = false;
          }
        });
        actActions.appendChild(confirmBtn);
      }

      if (act.conversationId && this.callbacks.onOpenActivityChat) {
        const openChatBtn = document.createElement('button');
        openChatBtn.type = 'button';
        openChatBtn.className = 'ttm-btn-mini';
        openChatBtn.textContent = t('dating.matchOpenBtn');
        openChatBtn.addEventListener('click', async () => {
          openChatBtn.disabled = true;
          try {
            await this.callbacks.onOpenActivityChat?.(act);
          } catch {
            openChatBtn.disabled = false;
          }
        });
        actActions.appendChild(openChatBtn);
      }

      row.appendChild(info);
      row.appendChild(actActions);
      this.activitiesListEl.appendChild(row);
    });
  }

  private buildVerifiedPresenceBadge(mutualCount: number): HTMLElement {
    const badge = document.createElement('span');
    badge.className = 'ttm-verified-presence-badge';
    badge.title = t('activities.verifiedPresenceCount', { count: mutualCount });
    badge.innerHTML =
      '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>';
    const label = document.createElement('span');
    label.textContent = t('activities.verifiedPresenceBadge');
    badge.appendChild(label);
    return badge;
  }

  private renderHubActivitiesHighlight(): void {
    if (!this.hubActivitiesHighlightEl) return;
    const isDiscoverView = this.subViewMode !== 'matches' && !this.isEditingProfile && !this.celebratingMatch;
    const myUid = this.activeUid || '';
    const activeMatches = filterActiveDatingMatches(this.matches, myUid);
    const visible = myUid
      ? filterVisibleActivitiesForUser(this.activities, myUid, Date.now()).filter(
          (a) => a.status !== 'cancelled'
        )
      : [];

    if (!isDiscoverView || (!this.currentProfile && visible.length === 0 && activeMatches.length === 0)) {
      this.hubActivitiesHighlightEl.style.display = 'none';
      return;
    }

    this.hubActivitiesHighlightEl.style.display = 'flex';
    this.hubActivitiesHighlightTitleEl.textContent = t('activities.hubHighlightTitle');

    const pendingNeedsMe = visible.filter(
      (a) => (a.status === 'open' || a.status === 'modified') && a.confirmations[myUid] !== 'accepted'
    );
    const nextConfirmed = visible.find((a) => a.status === 'confirmed');
    const nextAny = visible[0];

    this.hubActivitiesHighlightEl.classList.toggle(
      'is-urgent',
      pendingNeedsMe.length > 0 || Boolean(nextConfirmed)
    );

    if (pendingNeedsMe.length > 0) {
      this.hubActivitiesHighlightDescEl.textContent = t('activities.hubHighlightPendingDesc', {
        count: pendingNeedsMe.length,
      });
    } else if (nextConfirmed) {
      const when = toActivityMillis(nextConfirmed.scheduledAt) > 0 ? formatFullDateTime(nextConfirmed.scheduledAt) : '';
      this.hubActivitiesHighlightDescEl.textContent = t('activities.hubHighlightConfirmedDesc', {
        type: this.formatActivityTypeLabel(nextConfirmed.type),
        spot: nextConfirmed.location.publicSpot,
        when,
      });
    } else if (nextAny) {
      const when = toActivityMillis(nextAny.scheduledAt) > 0 ? formatFullDateTime(nextAny.scheduledAt) : '';
      this.hubActivitiesHighlightDescEl.textContent = `${this.formatActivityTypeLabel(nextAny.type)} · ${nextAny.location.publicSpot}${when ? ` · ${when}` : ''}`;
    } else {
      this.hubActivitiesHighlightDescEl.textContent = t('activities.hubHighlightEmptyDesc');
    }

    this.hubActivitiesHighlightBtn.textContent = t('activities.hubHighlightOpenBtn');
  }

  private renderMatchCelebrationAvatars(match: DatingMatch): void {
    if (!this.activeUid) return;
    this.matchAvatarsEl.innerHTML = '';
    const partner = getDatingMatchPartner(match, this.activeUid);
    const selfName = this.currentProfile?.displayName || this.selfDisplayName || t('connect.defaultName');
    const selfPhoto = this.resolveSelfAvatarPhotoUrl() || undefined;
    const partnerPhoto = getCachedCandidatePhotoUrl(partner.uid);

    const selfAvatar = createMonogramAvatar(selfName, this.activeUid, 'xl', selfPhoto);
    selfAvatar.classList.add('ttm-match-avatar-item', 'is-left');

    const heartPin = document.createElement('div');
    heartPin.className = 'ttm-match-heart-pin';
    heartPin.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';

    const partnerAvatar = createMonogramAvatar(
      partner.displayName || t('connect.defaultContact'),
      partner.uid || partner.displayName,
      'xl',
      partnerPhoto
    );
    partnerAvatar.classList.add('ttm-match-avatar-item', 'is-right');

    this.matchAvatarsEl.appendChild(selfAvatar);
    this.matchAvatarsEl.appendChild(heartPin);
    this.matchAvatarsEl.appendChild(partnerAvatar);
  }

  private renderDiscoverMosaicGrid(items: UnifiedDiscoveryItem[]): void {
    this.discoverGridEl.innerHTML = '';
    for (const item of items) {
      const safePhoto = normalizeCandidatePhotoUrl(item.photoUrl) ? item.photoUrl : null;
      if (!safePhoto) continue;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'ttm-discover-card';
      card.setAttribute('data-uid', item.uid);
      card.setAttribute(
        'aria-label',
        t('explore.viewProfileAria', { name: item.displayName })
      );
      card.addEventListener('click', () => {
        this.callbacks.onInspectDiscoveryItem?.(item);
      });

      const mediaEl = document.createElement('div');
      mediaEl.className = 'ttm-discover-card-media';

      const rawBlur = item.datingCandidate?.photoBlurDataUrl;
      let blurImg: HTMLImageElement | null = null;
      if (rawBlur && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/i.test(rawBlur)) {
        blurImg = document.createElement('img');
        blurImg.className = 'ttm-discover-card-blur';
        blurImg.src = rawBlur;
        blurImg.alt = '';
        blurImg.setAttribute('aria-hidden', 'true');
        mediaEl.appendChild(blurImg);
      }
      cacheCandidatePhotoUrl(item.uid, safePhoto);
      const img = document.createElement('img');
      img.className = 'ttm-discover-card-img';
      img.alt = item.displayName;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      const cleanupBlur = () => {
        if (blurImg && blurImg.parentNode) {
          blurImg.remove();
          blurImg = null;
        }
      };
      const handleReady = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(cleanupBlur, cleanupBlur);
        } else {
          cleanupBlur();
        }
      };
      img.addEventListener('load', handleReady, { once: true });
      img.addEventListener('error', () => {
        cleanupBlur();
        if (!this.brokenPhotoUids.has(item.uid)) {
          this.brokenPhotoUids.add(item.uid);
          this.rebuildUnifiedDiscovery();
          this.render();
        }
      });
      img.src = safePhoto;
      mediaEl.appendChild(img);
      if (img.complete && img.naturalWidth > 0) {
        handleReady();
      }

      const scrimEl = document.createElement('div');
      scrimEl.className = 'ttm-discover-card-scrim';

      const rowEl = document.createElement('div');
      rowEl.className = 'ttm-discover-card-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'ttm-discover-card-name';
      nameEl.textContent =
        typeof item.age === 'number' && item.age >= 18
          ? `${item.displayName}, ${item.age}`
          : item.displayName;
      rowEl.appendChild(nameEl);
      scrimEl.appendChild(rowEl);

      const metaText = [item.contextLine, item.recentActivityLabel].filter(Boolean).join(' · ');
      if (metaText) {
        const metaEl = document.createElement('div');
        metaEl.className = 'ttm-discover-card-meta';
        metaEl.textContent = metaText;
        scrimEl.appendChild(metaEl);
      }

      mediaEl.appendChild(scrimEl);
      card.appendChild(mediaEl);

      this.discoverGridEl.appendChild(card);
    }
  }

  private renderPublicDirectorySection(): void {
    const entries = this.getFilteredDirectoryEntries();
    const hideDir =
      this.subViewMode === 'matches' ||
      this.isEditingProfile ||
      Boolean(this.celebratingMatch && this.activeUid) ||
      entries.length === 0;

    if (hideDir) {
      this.directorySectionEl.style.display = 'none';
      this.directoryListEl.innerHTML = '';
      this.loadMoreDirBtnEl.style.display = 'none';
      return;
    }

    this.directorySectionEl.style.display = 'flex';
    this.directorySectionTitleEl.textContent = t('explore.title');
    this.directoryToggleBtn.setAttribute(
      'aria-expanded',
      this.showPublicDirectory ? 'true' : 'false'
    );
    this.directoryToggleBtn.textContent = this.showPublicDirectory
      ? t('dating.peopleDirectoryHide')
      : t('dating.peopleDirectoryShow', { count: entries.length });

    this.directoryBodyEl.style.display = this.showPublicDirectory ? 'flex' : 'none';
    if (!this.showPublicDirectory) {
      this.loadMoreDirBtnEl.style.display = 'none';
      return;
    }

    this.directoryListEl.innerHTML = '';
    for (const entry of entries) {
      const rowBtn = document.createElement('button');
      rowBtn.type = 'button';
      rowBtn.className = 'ttm-directory-item';
      rowBtn.setAttribute(
        'aria-label',
        t('explore.viewProfileAria', { name: entry.displayName })
      );
      rowBtn.addEventListener('click', () => {
        const safeDirPhoto = normalizeCandidatePhotoUrl(entry.photoUrl) ? entry.photoUrl : null;
        this.callbacks.onInspectDiscoveryItem?.({
          uid: entry.uid,
          talk2tmId: entry.talk2tmId,
          displayName: entry.displayName || t('connect.defaultContact'),
          username: entry.username,
          publicNote: entry.publicNote,
          photoUrl: safeDirPhoto,
          updatedAt: entry.updatedAt,
          source: 'people',
          directoryEntry: entry,
        });
      });

      const avatarPhoto = normalizeCandidatePhotoUrl(entry.photoUrl)
        ? (entry.photoUrl as string)
        : undefined;
      const avatarEl = createMonogramAvatar(entry.displayName, entry.uid, 'md', avatarPhoto);

      const metaEl = document.createElement('div');
      metaEl.className = 'ttm-directory-item-meta';

      const nameEl = document.createElement('div');
      nameEl.className = 'ttm-directory-item-name';
      nameEl.textContent = entry.displayName;
      metaEl.appendChild(nameEl);

      const subParts: string[] = [];
      if (entry.username) subParts.push(`@${entry.username}`);
      if (entry.publicNote) subParts.push(entry.publicNote);
      if (subParts.length > 0) {
        const subEl = document.createElement('div');
        subEl.className = 'ttm-directory-item-sub';
        subEl.textContent = subParts.join(' · ');
        metaEl.appendChild(subEl);
      }

      rowBtn.appendChild(avatarEl);
      rowBtn.appendChild(metaEl);
      this.directoryListEl.appendChild(rowBtn);
    }

    this.loadMoreDirBtnEl.style.display =
      this.directoryHasMore && this.callbacks.onLoadMoreDirectory ? 'inline-flex' : 'none';
  }

  public render(): void {
    const isMatchesSubView = this.subViewMode === 'matches';
    const showProfileForm = !isMatchesSubView && this.isEditingProfile;
    this.profileWrapEl.style.display = showProfileForm ? 'flex' : 'none';
    this.discoveryWrapEl.style.display = showProfileForm ? 'none' : 'flex';

    if (showProfileForm) {
      this.profileTitleEl.textContent = this.currentProfile
        ? t('dating.editTitle')
        : t('dating.setupTitle');
      this.visibilityGroupEl.style.display = this.currentProfile ? 'flex' : 'none';
      this.cancelEditBtn.style.display = 'inline-flex';
      this.directorySectionEl.style.display = 'none';
      this.hubActivitiesHighlightEl.style.display = 'none';
      this.renderPhotoStatusEverywhere();
      this.renderMicroIntroEditorState();
      return;
    }

    this.renderDiscoveryPhotoBanner();
    this.renderHubActivitiesHighlight();

    const quotaTooltip = t('dating.quotaTooltip', {
      used: this.usedToday,
      limit: DATING_DAILY_DISCOVERY_LIMIT,
      remaining: this.remainingToday,
    });
    this.quotaEl.textContent = t('dating.quotaShort', {
      used: this.usedToday,
      limit: DATING_DAILY_DISCOVERY_LIMIT,
    });
    this.quotaEl.title = quotaTooltip;
    this.quotaWrapEl.title = quotaTooltip;
    this.quotaWrapEl.setAttribute('aria-label', quotaTooltip);
    if (this.remainingToday <= 0) {
      this.quotaHintEl.style.display = 'block';
      this.quotaHintEl.textContent = t('dating.quotaMicroLimitReached', {
        used: this.usedToday,
        limit: DATING_DAILY_DISCOVERY_LIMIT,
      });
    } else {
      this.quotaHintEl.style.display = 'none';
      this.quotaHintEl.textContent = '';
    }
    this.quotaSegmentBars.forEach((bar, idx) => {
      bar.classList.toggle('is-used', idx < this.usedToday);
    });

    this.renderMatchesList();
    this.matchesCardEl.style.display = isMatchesSubView ? 'flex' : 'none';

    const p = this.currentProfile;
    if (isMatchesSubView) {
      this.topBarEl.style.display = 'none';
      this.statusBannerEl.style.display = 'none';
      this.reviewBannerEl.style.display = 'none';
      this.filtersCardEl.style.display = 'none';
      this.discoverGridEl.style.display = 'none';
      this.directorySectionEl.style.display = 'none';
      this.loadMoreDirBtnEl.style.display = 'none';
      this.emptyCardEl.style.display = 'none';
      if (this.celebratingMatch && this.activeUid) {
        const partner = getDatingMatchPartner(this.celebratingMatch, this.activeUid);
        this.renderMatchCelebrationAvatars(this.celebratingMatch);
        this.matchBannerDescEl.textContent = t('dating.matchBannerDesc', {
          name: partner.displayName || t('connect.defaultContact'),
        });
        this.matchBannerCardEl.style.display = 'flex';
      } else {
        this.matchBannerCardEl.style.display = 'none';
      }
      return;
    }

    this.topBarEl.style.display = 'flex';
    this.filtersCardEl.style.display = this.showFilters ? 'flex' : 'none';

    if (p?.suspended) {
      this.statusBannerEl.style.display = 'flex';
      this.statusBannerTextEl.textContent = t('dating.suspendedBanner');
      this.reactivateBtn.style.display = 'none';
    } else if (p && (!p.discoverable || p.paused)) {
      this.statusBannerEl.style.display = 'flex';
      this.statusBannerTextEl.textContent = t('dating.hiddenBanner');
      this.reactivateBtn.style.display = 'inline-flex';
    } else {
      this.statusBannerEl.style.display = 'none';
    }

    if (this.celebratingMatch && this.activeUid) {
      const partner = getDatingMatchPartner(this.celebratingMatch, this.activeUid);
      this.renderMatchCelebrationAvatars(this.celebratingMatch);
      this.matchBannerDescEl.textContent = t('dating.matchBannerDesc', {
        name: partner.displayName || t('connect.defaultContact'),
      });
      this.matchBannerCardEl.style.display = 'flex';
      this.reviewBannerEl.style.display = 'none';
      this.discoverGridEl.style.display = 'none';
      this.directorySectionEl.style.display = 'none';
      this.loadMoreDirBtnEl.style.display = 'none';
      this.emptyCardEl.style.display = 'none';
      return;
    }
    this.matchBannerCardEl.style.display = 'none';

    if (this.isLoading && this.unifiedItems.length === 0) {
      this.reviewBannerEl.style.display = 'none';
      this.discoverGridEl.style.display = 'none';
      this.renderPublicDirectorySection();
      this.emptyCardEl.style.display = 'flex';
      this.emptyKickerEl.style.display = 'none';
      this.emptyTitleEl.textContent = '';
      this.emptyDescEl.textContent = t('dating.loading');
      this.emptyActionsEl.style.display = 'none';
      return;
    }

    if (this.lastError && this.unifiedItems.length === 0) {
      this.reviewBannerEl.style.display = 'none';
      this.discoverGridEl.style.display = 'none';
      this.renderPublicDirectorySection();
      this.emptyCardEl.style.display = 'flex';
      this.emptyKickerEl.style.display = 'none';
      this.emptyTitleEl.textContent = '';
      this.emptyDescEl.textContent = this.lastError;
      this.emptyActionsEl.style.display = 'flex';
      this.widenFiltersBtn.style.display = 'none';
      this.reviewPassedBtn.style.display = 'none';
      this.refreshBtn.style.display = 'inline-flex';
      return;
    }

    const viewerCanBrowse = !p || (p.discoverable && !p.paused && !p.suspended);
    const hasVisibleItems = this.unifiedItems.length > 0 && viewerCanBrowse;

    if (hasVisibleItems) {
      this.emptyCardEl.style.display = 'none';
      this.discoverGridEl.style.display = 'grid';
      this.renderDiscoverMosaicGrid(this.unifiedItems);
      this.renderPublicDirectorySection();

      if (this.isReviewingPassed) {
        this.reviewBannerEl.style.display = 'flex';
        this.reviewBannerTextEl.textContent =
          this.remainingToday <= 0
            ? t('dating.reviewLimitNote', {
                used: this.usedToday,
                limit: DATING_DAILY_DISCOVERY_LIMIT,
              })
            : t('dating.reviewBannerText');
      } else {
        this.reviewBannerEl.style.display = 'none';
      }
      return;
    }

    this.isReviewingPassed = false;
    this.reviewBannerEl.style.display = 'none';
    this.discoverGridEl.style.display = 'none';
    this.emptyCardEl.style.display = 'flex';
    this.emptyKickerEl.style.display = 'inline-block';
    this.emptyActionsEl.style.display = 'flex';

    const matchedUids = this.getMatchedPartnerUidSet();
    const passedCount = this.activeUid
      ? getPassedCandidateHistoryCount(this.activeUid, matchedUids)
      : 0;
    const filterInfo = inspectActiveDatingFilters(this.currentFilters);
    const filterSummary = this.buildActiveFilterSummaryText();

    if (this.remainingToday <= 0) {
      this.emptyKickerEl.textContent = t('dating.recoveryKickerLimit');
      this.emptyTitleEl.textContent = t('dating.emptyLimitTitle', {
        used: this.usedToday,
        limit: DATING_DAILY_DISCOVERY_LIMIT,
      });
      this.emptyDescEl.textContent = t('dating.recoveryDescLimit', {
        used: this.usedToday,
        limit: DATING_DAILY_DISCOVERY_LIMIT,
      });
    } else if (filterInfo.hasAnyFilter) {
      this.emptyKickerEl.textContent = t('dating.recoveryKickerFilters');
      this.emptyTitleEl.textContent = t('dating.recoveryTitleFilters');
      this.emptyDescEl.textContent = t('dating.recoveryDescFilters', {
        summary: filterSummary,
      });
    } else if (this.usedToday > 0 || passedCount > 0) {
      this.emptyKickerEl.textContent = t('dating.recoveryKickerEmpty');
      this.emptyTitleEl.textContent = t('dating.recoveryTitleEvaluated');
      this.emptyDescEl.textContent = t('dating.emptyNoMatchesEvaluatedDesc', {
        used: this.usedToday,
        limit: DATING_DAILY_DISCOVERY_LIMIT,
      });
    } else {
      this.emptyKickerEl.textContent = t('dating.recoveryKickerEmpty');
      this.emptyTitleEl.textContent = t('dating.recoveryTitleNoProfiles');
      this.emptyDescEl.textContent = t('dating.emptyNoMatchesDesc');
    }

    const showWidenFilters = viewerCanBrowse && this.remainingToday > 0 && filterInfo.hasAnyFilter;
    this.widenFiltersBtn.style.display = showWidenFilters ? 'inline-flex' : 'none';
    this.reviewPassedBtn.style.display = viewerCanBrowse ? 'inline-flex' : 'none';
    this.reviewPassedBtn.disabled = passedCount === 0;
    this.reviewPassedBtn.textContent =
      passedCount > 0
        ? t('dating.recoveryReviewPassedBtn', { count: passedCount })
        : t('dating.recoveryReviewPassedEmptyBtn');
    this.refreshBtn.style.display =
      viewerCanBrowse && this.remainingToday > 0 ? 'inline-flex' : 'none';
    this.renderPublicDirectorySection();
  }
}
