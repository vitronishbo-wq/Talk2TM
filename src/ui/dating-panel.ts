import {
  bumpDatingPhotoGeneration,
  cacheCandidatePhotoUrl,
  computeDatingRecentActivity,
  DATING_BIO_MAX_LENGTH,
  DATING_DAILY_DISCOVERY_LIMIT,
  DATING_MAX_AGE,
  DATING_MAX_INTERESTS,
  DATING_MAX_PROMPTS,
  DATING_MIN_AGE,
  DATING_MOOD_TTL_MS,
  DATING_PROMPT_QUESTION_IDS,
  type DatingProfileQualityKey,
  filterActiveDatingMatches,
  getActiveDatingMood,
  getCachedCandidatePhotoUrl,
  getDatingMatchPartner,
  getDatingPhotoGeneration,
  getPassedCandidateHistoryCount,
  inspectActiveDatingFilters,
  isConfirmedNonHumanAccount,
  loadPassedCandidatesForReview,
  normalizeCandidatePhotoUrl,
  normalizeDatingInterests,
  normalizeDatingPrompts,
  removePassedCandidateSnapshot,
  sanitizeVisibleDatingBio,
  savePassedCandidateSnapshot,
  shouldDisplayCandidatePhoto,
  validateDatingFilters,
  validateDatingProfileInput,
} from '../dating';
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
  DatingInterestTag,
  DatingMatch,
  DatingMoodTag,
  DatingProfile,
  DatingProfileInput,
  DatingProfilePrompt,
  DatingPromptQuestionId,
  DatingSeeking,
  PendingPhotoUploadRecord,
  PublicDirectoryEntry,
  UserSession,
} from '../types';
import {
  filterVisibleActivitiesForUser,
  toActivityMillis,
} from '../activities';
import {
  detectMediaEngineCapabilities,
  VaultManifestRecord,
} from '../media/engine';
import { formatFullDateTime } from '../utils/sanitize';
import { detectSuggestedCountry, getCountryByIso, getCountryDisplayName } from '../utils/phone';
import { computeAvatarToneIndex, createMonogramAvatar } from './dating/avatar';
import { buildDatingPanelDom, populateDatingSelectOptions } from './dating/dom-builder';
import {
  isDatingServiceProvenUnavailableForRecord,
  mapDatingPhotoError,
  resolveDatingPhotoFailureReason,
} from './dating/photo-helpers';
import {
  formatDatingActivityTypeLabel,
  formatDatingIntentLabel,
  renderDiscoverMosaicGridDom,
  renderMatchesActivitiesSectionDom,
  renderMatchesListDom,
  renderPublicDirectorySectionDom,
  renderDatingInterestsEditorDom,
  renderDatingMoodEditorDom,
  renderDatingPromptsEditorDom,
  renderDatingQualityChecklistDom,
} from './dating/renderers';
import type { DatingPanelCallbacks, UnifiedDiscoveryItem } from './dating/types';

export { computeAvatarToneIndex, createMonogramAvatar };
export type { UnifiedDiscoveryItem, DatingPanelCallbacks };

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
  private draftInterests: DatingInterestTag[] = [];
  private draftPrompts: Array<{ questionId: DatingPromptQuestionId; answer: string }> = [];
  private draftMoodTag: DatingMoodTag | null = null;
  private draftMoodExpiresAt: string | null = null;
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
  private quotaSegmentBars: HTMLElement[] = [];
  private quotaEl!: HTMLElement;
  private quotaHintEl!: HTMLElement;
  private filtersToggleBtn!: HTMLButtonElement;
  private filtersToggleLabelEl!: HTMLSpanElement;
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
  private activitiesTitleEl!: HTMLElement;
  private activitiesListEl!: HTMLElement;

  // Profile / Setup elements
  private profileWrapEl!: HTMLElement;
  private profileBackBtn!: HTMLButtonElement;
  private profileTitleEl!: HTMLElement;
  private profileHintEl!: HTMLElement;
  private qualityCardEl!: HTMLElement;
  private qualityTitleEl!: HTMLElement;
  private qualityScoreEl!: HTMLElement;
  private qualityProgressTrackEl!: HTMLElement;
  private qualityProgressBarEl!: HTMLElement;
  private qualityHintEl!: HTMLElement;
  private qualityListEl!: HTMLElement;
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
  private moodLabelEl!: HTMLElement;
  private moodHintEl!: HTMLElement;
  private moodGridEl!: HTMLElement;
  private bioLabelEl!: HTMLElement;
  private bioCounterEl!: HTMLElement;
  private bioTextarea!: HTMLTextAreaElement;
  private interestsLabelEl!: HTMLElement;
  private interestsCounterEl!: HTMLElement;
  private interestsHintEl!: HTMLElement;
  private interestsGridEl!: HTMLElement;
  private promptsLabelEl!: HTMLElement;
  private promptsCounterEl!: HTMLElement;
  private promptsHintEl!: HTMLElement;
  private promptsListEl!: HTMLElement;
  private promptAddBtn!: HTMLButtonElement;
  private photoLabelEl!: HTMLElement;
  private photoPreviewImgEl!: HTMLImageElement;
  private photoPlaceholderEl!: HTMLElement;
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
        interests: normalizeDatingInterests(cand.interests),
        prompts: normalizeDatingPrompts(cand.prompts),
        moodTag: cand.moodTag ?? null,
        moodExpiresAt: cand.moodExpiresAt ?? null,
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
    const refs = buildDatingPanelDom({
      onToggleFilters: () => {
        this.showFilters = !this.showFilters;
        this.filtersCardEl.style.display = this.showFilters ? 'flex' : 'none';
        this.filtersToggleBtn.classList.toggle('is-active', this.showFilters);
      },
      onOpenProfileEditor: () => {
        this.openProfileEditor();
      },
      onReactivate: () => {
        void this.handleReactivate();
      },
      onExitReviewPassed: () => {
        void this.handleExitReviewPassed();
      },
      onVerifyOrRetryPhoto: () => {
        void this.handleVerifyOrRetryPhoto();
      },
      onDiscardStagedPhoto: () => {
        void this.handleDiscardStagedPhotoClick();
      },
      onDismissPhotoBanner: () => {
        void this.handleDismissPhotoBannerClick();
      },
      onOpenActivitiesHub: () => {
        if (this.callbacks.onOpenActivitiesHub) {
          this.callbacks.onOpenActivitiesHub();
        } else {
          this.setSubView('matches');
        }
      },
      onCloseFilters: () => {
        this.showFilters = false;
        this.filtersCardEl.style.display = 'none';
        this.filtersToggleBtn?.classList.remove('is-active');
      },
      onApplyFilters: () => {
        void this.handleApplyFilters();
      },
      onOpenCelebratedMatchChat: () => {
        void this.handleOpenCelebratedMatchChat();
      },
      onDismissCelebrationBanner: () => {
        this.dismissCelebrationBanner();
      },
      onLoadMoreDirectory: this.callbacks.onLoadMoreDirectory,
      onWidenFilters: () => {
        void this.handleWidenDistanceFilters();
      },
      onReviewPassed: () => {
        void this.handleReviewPassedProfiles();
      },
      onRefreshDiscovery: () => {
        void this.handleApplyFilters();
      },
      onToggleDirectory: () => {
        this.showPublicDirectory = !this.showPublicDirectory;
        this.renderPublicDirectorySection();
      },
      onCancelEditProfile: () => {
        this.isEditingProfile = false;
        this.render();
      },
      onBioInput: () => {
        this.updateBioCounter();
      },
      onSelectPhotoFile: (file: File) => {
        void this.handleSelectPhotoFile(file);
      },
      isPhotoProcessing: () => this.isPhotoProcessing,
      onRemovePhoto: () => {
        void this.handleRemovePhotoClick();
      },
      onRecordProfileIntro: (kind) => {
        this.callbacks.onRecordOwnProfileIntro?.(kind);
      },
      onPlayProfileIntro: () => {
        if (this.ownMicroIntroManifest) {
          this.callbacks.onPlayOwnProfileIntro?.(this.ownMicroIntroManifest);
        }
      },
      onDeleteProfileIntro: async () => {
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
      },
      onSubmitProfile: () => {
        void this.handleSaveProfileSubmit();
      },
    });

    Object.assign(this, refs);

    this.matchesCardEl.appendChild(this.activitiesBoxEl);
    this.matchesCardEl.appendChild(this.matchesTitleEl);
    this.matchesCardEl.appendChild(this.matchesHintEl);
    this.matchesCardEl.appendChild(this.matchesListEl);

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

    this.rootEl.appendChild(this.discoveryWrapEl);
    this.rootEl.appendChild(this.profileWrapEl);

    this.promptAddBtn.addEventListener('click', () => {
      if (this.draftPrompts.length >= DATING_MAX_PROMPTS) return;
      const used = new Set(this.draftPrompts.map((p) => p.questionId));
      const nextQ = DATING_PROMPT_QUESTION_IDS.find((q) => !used.has(q));
      if (!nextQ) return;
      this.draftPrompts.push({ questionId: nextQ, answer: '' });
      this.saveProfileBtn.classList.add('is-dirty');
      this.renderPromptsEditor();
    });

    this.refreshLocale();
  }

  private populateSelectOptions(): void {
    populateDatingSelectOptions({
      genderSelect: this.genderSelect,
      seekingSelect: this.seekingSelect,
      filterSeekingSelect: this.filterSeekingSelect,
      intentSelect: this.intentSelect,
      countrySelect: this.countrySelect,
      filterCountrySelect: this.filterCountrySelect,
    });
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
    this.moodLabelEl.textContent = t('dating.moodLabel');
    this.moodHintEl.textContent = t('dating.moodHint');
    this.bioLabelEl.textContent = t('dating.bioLabel', { max: DATING_BIO_MAX_LENGTH });
    this.bioTextarea.placeholder = t('dating.bioPlaceholder');
    this.interestsLabelEl.textContent = t('dating.interestsLabel', { max: DATING_MAX_INTERESTS });
    this.interestsHintEl.textContent = t('dating.interestsHint', { max: DATING_MAX_INTERESTS });
    this.promptsLabelEl.textContent = t('dating.promptsLabel', { max: DATING_MAX_PROMPTS });
    this.promptsHintEl.textContent = t('dating.promptsHint', { max: DATING_MAX_PROMPTS });
    this.promptAddBtn.textContent = t('dating.promptAddBtn');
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
    this.renderMoodEditor();
    this.renderInterestsEditor();
    this.renderPromptsEditor();

    this.updateBioCounter();
    this.renderQualityChecklist();
    this.render();
  }

  private renderMoodEditor(): void {
    renderDatingMoodEditorDom({
      moodGridEl: this.moodGridEl,
      selectedMood: this.draftMoodTag,
      onSelect: (next) => {
        this.draftMoodTag = next;
        this.draftMoodExpiresAt = next ? new Date(Date.now() + DATING_MOOD_TTL_MS).toISOString() : null;
        this.saveProfileBtn.classList.add('is-dirty');
        this.renderMoodEditor();
      },
    });
  }

  private renderInterestsEditor(): void {
    renderDatingInterestsEditorDom({
      interestsGridEl: this.interestsGridEl,
      interestsCounterEl: this.interestsCounterEl,
      draftInterests: this.draftInterests,
      onToggle: (_tag, next) => {
        this.draftInterests = next;
        this.saveProfileBtn.classList.add('is-dirty');
        this.renderInterestsEditor();
        this.renderQualityChecklist();
      },
    });
  }

  private renderPromptsEditor(): void {
    renderDatingPromptsEditorDom({
      promptsListEl: this.promptsListEl,
      promptsCounterEl: this.promptsCounterEl,
      promptAddBtn: this.promptAddBtn,
      draftPrompts: this.draftPrompts,
      onChangeQuestion: (idx, nextQ) => {
        this.draftPrompts[idx].questionId = nextQ;
        this.saveProfileBtn.classList.add('is-dirty');
        this.renderPromptsEditor();
      },
      onRemove: (idx) => {
        this.draftPrompts = this.draftPrompts.filter((_, i) => i !== idx);
        this.saveProfileBtn.classList.add('is-dirty');
        this.renderPromptsEditor();
      },
      onInputAnswer: (idx, nextAnswer) => {
        this.draftPrompts[idx].answer = nextAnswer;
        this.saveProfileBtn.classList.add('is-dirty');
        this.renderQualityChecklist();
      },
    });
    this.renderQualityChecklist();
  }

  private updateBioCounter(): void {
    const count = (this.bioTextarea.value || '').length;
    this.bioCounterEl.textContent = t('dating.bioCounter', {
      count,
      max: DATING_BIO_MAX_LENGTH,
    });
    this.renderQualityChecklist();
  }

  private focusQualityItem(key: DatingProfileQualityKey): void {
    const scrollTarget = (el: Element | null | undefined, focusEl?: HTMLElement | null): void => {
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (focusEl && typeof focusEl.focus === 'function') {
        try {
          focusEl.focus({ preventScroll: true });
        } catch {
          focusEl.focus();
        }
      }
    };

    if (key === 'photo') {
      scrollTarget(this.photoLabelEl?.closest('.ttm-dating-field'), this.photoChooseBtn);
    } else if (key === 'bio') {
      scrollTarget(this.bioTextarea, this.bioTextarea);
    } else if (key === 'interests') {
      const firstChip = this.interestsGridEl?.querySelector<HTMLButtonElement>('button:not(:disabled)');
      scrollTarget(this.interestsGridEl?.closest('.ttm-dating-field'), firstChip);
    } else if (key === 'prompts') {
      const targetBtn =
        this.draftPrompts.length === 0
          ? this.promptAddBtn
          : this.promptsListEl?.querySelector<HTMLInputElement>('input');
      scrollTarget(this.promptsListEl?.closest('.ttm-dating-field'), targetBtn);
    } else if (key === 'micro_intro') {
      scrollTarget(this.microIntroColEl, this.microIntroRecordAudioBtn);
    }
  }

  private renderQualityChecklist(): void {
    if (!this.qualityCardEl || !this.qualityListEl) return;
    renderDatingQualityChecklistDom({
      qualityCardEl: this.qualityCardEl,
      qualityTitleEl: this.qualityTitleEl,
      qualityScoreEl: this.qualityScoreEl,
      qualityProgressTrackEl: this.qualityProgressTrackEl,
      qualityProgressBarEl: this.qualityProgressBarEl,
      qualityHintEl: this.qualityHintEl,
      qualityListEl: this.qualityListEl,
      draftProfile: {
        ...(this.currentProfile || {}),
        bio: this.bioTextarea?.value || '',
        interests: [...this.draftInterests],
        prompts: this.draftPrompts
          .map((entry) => ({ questionId: entry.questionId, answer: entry.answer.trim() }))
          .filter((entry) => entry.answer.length > 0),
      },
      hasMicroIntro: Boolean(this.ownMicroIntroManifest),
      microIntroAvailable: Boolean(this.callbacks.onRecordOwnProfileIntro) && this.microIntroSupported,
      onFocusItem: (key) => this.focusQualityItem(key),
    });
  }

  private mapPhotoError(err: unknown): string {
    return mapDatingPhotoError(err);
  }

  private isServiceProvenUnavailableForRecord(record?: PendingPhotoUploadRecord | null): boolean {
    return isDatingServiceProvenUnavailableForRecord(this.storageHealth, record);
  }

  private resolvePhotoFailureReason(record: PendingPhotoUploadRecord): string {
    return resolveDatingPhotoFailureReason(this.storageHealth, record);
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
    this.renderQualityChecklist();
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
      this.renderQualityChecklist();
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
      this.renderQualityChecklist();
      return;
    }

    this.microIntroPlayBtn.style.display = 'none';
    this.microIntroRemoveBtn.style.display = 'none';

    if (!this.microIntroSupported) {
      this.microIntroStatusEl.textContent = t('media.profileIntroUnavailableFallback');
      this.microIntroStatusEl.classList.add('is-muted');
      this.microIntroRecordAudioBtn.style.display = 'none';
      this.microIntroRecordVideoBtn.style.display = 'none';
      this.renderQualityChecklist();
      return;
    }

    this.microIntroStatusEl.textContent = '';
    this.microIntroStatusEl.classList.remove('is-muted');
    this.microIntroRecordAudioBtn.textContent = t('media.profileIntroRecordAudioBtn');
    this.microIntroRecordAudioBtn.style.display = 'inline-flex';
    this.microIntroRecordVideoBtn.textContent = t('media.profileIntroRecordVideoBtn');
    this.microIntroRecordVideoBtn.style.display = 'inline-flex';
    this.renderQualityChecklist();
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
    this.draftInterests = [];
    this.draftPrompts = [];
    this.renderInterestsEditor();
    this.renderPromptsEditor();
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
    this.draftInterests = normalizeDatingInterests(profile.interests);
    this.draftPrompts = normalizeDatingPrompts(profile.prompts).map((p) => ({
      questionId: p.questionId,
      answer: p.answer,
    }));
    const activeMood = getActiveDatingMood(profile);
    this.draftMoodTag = activeMood ? activeMood.tag : null;
    this.draftMoodExpiresAt = activeMood ? activeMood.expiresAt : null;
    this.discoverableCheckbox.checked = profile.discoverable;
    this.pausedCheckbox.checked = profile.paused;
    this.adultCheckbox.checked = profile.adultConfirmed;
    this.termsCheckbox.checked = Boolean(profile.termsAcceptedAt);
    this.renderMoodEditor();
    this.renderInterestsEditor();
    this.renderPromptsEditor();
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

    const cleanedPrompts: DatingProfilePrompt[] = this.draftPrompts
      .map((entry) => ({ questionId: entry.questionId, answer: entry.answer.trim() }))
      .filter((entry) => entry.answer.length > 0);

    const input: DatingProfileInput = {
      displayName: this.nameInput.value,
      age: Number(this.ageInput.value),
      gender: this.genderSelect.value as DatingGender,
      seeking: this.seekingSelect.value as DatingSeeking,
      countryCode: this.countrySelect.value,
      city: rawCity || fallbackCity,
      bio: rawBio || t('dating.defaultBio'),
      intent: this.intentSelect.value as DatingIntent,
      interests: [...this.draftInterests],
      prompts: cleanedPrompts,
      moodTag: this.draftMoodTag,
      moodExpiresAt: this.draftMoodTag ? this.draftMoodExpiresAt : null,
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
    return formatDatingIntentLabel(intent);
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
    renderMatchesListDom({
      myUid,
      matches: this.matches,
      activities: this.activities,
      matchesTitleEl: this.matchesTitleEl,
      matchesListEl: this.matchesListEl,
      discoveryFeedbackEl: this.discoveryFeedbackEl,
      callbacks: this.callbacks,
      getOpenMatchMenuId: () => this.openMatchMenuId,
      setOpenMatchMenuId: (id) => {
        this.openMatchMenuId = id;
      },
      getPendingBlockMatchId: () => this.pendingBlockMatchId,
      onStartBlockConfirm: (matchId) => {
        this.pendingBlockMatchId = matchId;
        this.openMatchMenuId = matchId;
        if (this.pendingBlockTimer) clearTimeout(this.pendingBlockTimer);
        this.pendingBlockTimer = setTimeout(() => {
          if (this.pendingBlockMatchId === matchId) {
            this.pendingBlockMatchId = null;
            this.renderMatchesList();
          }
        }, 4000);
        this.renderMatchesList();
      },
      onClearBlockConfirm: () => {
        if (this.pendingBlockTimer) {
          clearTimeout(this.pendingBlockTimer);
          this.pendingBlockTimer = null;
        }
        this.pendingBlockMatchId = null;
        this.openMatchMenuId = null;
      },
      getPendingUnmatchId: () => this.pendingUnmatchId,
      onStartUnmatchConfirm: (matchId) => {
        this.pendingUnmatchId = matchId;
        this.openMatchMenuId = matchId;
        if (this.pendingUnmatchTimer) clearTimeout(this.pendingUnmatchTimer);
        this.pendingUnmatchTimer = setTimeout(() => {
          if (this.pendingUnmatchId === matchId) {
            this.pendingUnmatchId = null;
            this.renderMatchesList();
          }
        }, 4000);
        this.renderMatchesList();
      },
      onClearUnmatchConfirm: () => {
        if (this.pendingUnmatchTimer) {
          clearTimeout(this.pendingUnmatchTimer);
          this.pendingUnmatchTimer = null;
        }
        this.pendingUnmatchId = null;
        this.openMatchMenuId = null;
      },
      onReRender: () => this.renderMatchesList(),
    });

    this.renderMatchesActivitiesSection(myUid);
  }

  private formatActivityTypeLabel(type: Activity['type']): string {
    return formatDatingActivityTypeLabel(type);
  }

  private renderMatchesActivitiesSection(myUid: string): void {
    renderMatchesActivitiesSectionDom({
      activitiesBoxEl: this.activitiesBoxEl,
      activitiesTitleEl: this.activitiesTitleEl,
      activitiesListEl: this.activitiesListEl,
      discoveryFeedbackEl: this.discoveryFeedbackEl,
      activities: this.activities,
      myUid,
      callbacks: this.callbacks,
    });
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
    renderDiscoverMosaicGridDom({
      discoverGridEl: this.discoverGridEl,
      items,
      brokenPhotoUids: this.brokenPhotoUids,
      callbacks: this.callbacks,
      onBrokenPhoto: () => {
        this.rebuildUnifiedDiscovery();
        this.render();
      },
    });
  }

  private renderPublicDirectorySection(): void {
    const entries = this.getFilteredDirectoryEntries();
    const hideDir =
      this.subViewMode === 'matches' ||
      this.isEditingProfile ||
      Boolean(this.celebratingMatch && this.activeUid) ||
      entries.length === 0;

    renderPublicDirectorySectionDom({
      entries,
      hideDir,
      showPublicDirectory: this.showPublicDirectory,
      directoryHasMore: this.directoryHasMore,
      directorySectionEl: this.directorySectionEl,
      directorySectionTitleEl: this.directorySectionTitleEl,
      directoryToggleBtn: this.directoryToggleBtn,
      directoryBodyEl: this.directoryBodyEl,
      directoryListEl: this.directoryListEl,
      loadMoreDirBtnEl: this.loadMoreDirBtnEl,
      callbacks: this.callbacks,
    });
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
