import {
  DATING_BIO_MAX_LENGTH,
  DATING_CITY_MAX_LENGTH,
  DATING_DAILY_DISCOVERY_LIMIT,
  DATING_MAX_AGE,
  DATING_MIN_AGE,
} from '../../dating';
import { t } from '../../i18n';
import type { DatingGender, DatingIntent, DatingSeeking } from '../../types';
import { detectSuggestedCountry, getCountryDisplayName, PHONE_COUNTRIES } from '../../utils/phone';
import type { DatingPanelDomRefs } from './types';

export interface DatingDomBuilderActions {
  onToggleFilters: () => void;
  onOpenProfileEditor: () => void;
  onReactivate: () => void;
  onExitReviewPassed: () => void;
  onVerifyOrRetryPhoto: () => void;
  onDiscardStagedPhoto: () => void;
  onDismissPhotoBanner: () => void;
  onOpenActivitiesHub: () => void;
  onCloseFilters: () => void;
  onApplyFilters: () => void;
  onOpenCelebratedMatchChat: () => void;
  onDismissCelebrationBanner: () => void;
  onLoadMoreDirectory: (() => Promise<void> | void) | undefined;
  onWidenFilters: () => void;
  onReviewPassed: () => void;
  onRefreshDiscovery: () => void;
  onToggleDirectory: () => void;
  onCancelEditProfile: () => void;
  onBioInput: () => void;
  onSelectPhotoFile: (file: File) => void;
  isPhotoProcessing: () => boolean;
  onRemovePhoto: () => void;
  onRecordProfileIntro: (kind: 'audio' | 'video') => void;
  onPlayProfileIntro: () => void;
  onDeleteProfileIntro: () => Promise<void>;
  onSubmitProfile: () => void;
}

export function buildDatingPanelDom(actions: DatingDomBuilderActions): DatingPanelDomRefs {
  const discoveryWrapEl = document.createElement('div');
  discoveryWrapEl.className = 'ttm-dating-section';
  discoveryWrapEl.style.display = 'none';

  const topBarEl = document.createElement('div');
  topBarEl.className = 'ttm-dating-topbar';

  const quotaWrapEl = document.createElement('div');
  quotaWrapEl.className = 'ttm-dating-quota-wrap';

  const quotaTopRow = document.createElement('div');
  quotaTopRow.className = 'ttm-dating-quota-row';

  const quotaSegmentsEl = document.createElement('div');
  quotaSegmentsEl.className = 'ttm-dating-quota-segments';
  quotaSegmentsEl.setAttribute('aria-hidden', 'true');
  const quotaSegmentBars: HTMLElement[] = [];
  for (let i = 0; i < DATING_DAILY_DISCOVERY_LIMIT; i++) {
    const seg = document.createElement('span');
    seg.className = 'ttm-quota-seg';
    quotaSegmentBars.push(seg);
    quotaSegmentsEl.appendChild(seg);
  }

  const quotaEl = document.createElement('span');
  quotaEl.className = 'ttm-dating-quota';

  quotaTopRow.appendChild(quotaSegmentsEl);
  quotaTopRow.appendChild(quotaEl);

  const quotaHintEl = document.createElement('div');
  quotaHintEl.className = 'ttm-dating-quota-hint';

  quotaWrapEl.appendChild(quotaTopRow);
  quotaWrapEl.appendChild(quotaHintEl);

  const topActions = document.createElement('div');
  topActions.className = 'ttm-dating-top-actions';

  const filtersToggleBtn = document.createElement('button');
  filtersToggleBtn.type = 'button';
  filtersToggleBtn.className = 'ttm-btn-mini ttm-dating-tool-btn';
  filtersToggleBtn.innerHTML =
    '<svg class="ttm-tool-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>';
  const filtersToggleLabelEl = document.createElement('span');
  filtersToggleBtn.appendChild(filtersToggleLabelEl);
  filtersToggleBtn.addEventListener('click', actions.onToggleFilters);

  const profileBtn = document.createElement('button');
  profileBtn.type = 'button';
  profileBtn.className = 'ttm-btn-mini ttm-dating-tool-btn';
  profileBtn.innerHTML =
    '<svg class="ttm-tool-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
  const profileBtnLabelEl = document.createElement('span');
  profileBtn.appendChild(profileBtnLabelEl);
  profileBtn.addEventListener('click', actions.onOpenProfileEditor);

  topActions.appendChild(filtersToggleBtn);
  topActions.appendChild(profileBtn);
  topBarEl.appendChild(quotaWrapEl);
  topBarEl.appendChild(topActions);

  const statusBannerEl = document.createElement('div');
  statusBannerEl.className = 'ttm-dating-banner';
  statusBannerEl.style.display = 'none';
  const statusBannerTextEl = document.createElement('div');
  statusBannerTextEl.className = 'ttm-dating-banner-text';
  const reactivateBtn = document.createElement('button');
  reactivateBtn.type = 'button';
  reactivateBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
  reactivateBtn.addEventListener('click', actions.onReactivate);
  statusBannerEl.appendChild(statusBannerTextEl);
  statusBannerEl.appendChild(reactivateBtn);

  const reviewBannerEl = document.createElement('div');
  reviewBannerEl.className = 'ttm-dating-review-banner';
  reviewBannerEl.style.display = 'none';
  const reviewBannerTextEl = document.createElement('div');
  reviewBannerTextEl.className = 'ttm-dating-banner-text';
  const reviewExitBtn = document.createElement('button');
  reviewExitBtn.type = 'button';
  reviewExitBtn.className = 'ttm-btn-mini';
  reviewExitBtn.addEventListener('click', actions.onExitReviewPassed);
  reviewBannerEl.appendChild(reviewBannerTextEl);
  reviewBannerEl.appendChild(reviewExitBtn);

  const discoveryPhotoBannerEl = document.createElement('div');
  discoveryPhotoBannerEl.className = 'ttm-dating-photo-banner';
  const discoveryPhotoBannerTextEl = document.createElement('div');
  discoveryPhotoBannerTextEl.className = 'ttm-dating-photo-banner-text';
  const discoveryPhotoActions = document.createElement('div');
  discoveryPhotoActions.className = 'ttm-dating-photo-banner-actions';
  const discoveryPhotoRetryBtn = document.createElement('button');
  discoveryPhotoRetryBtn.type = 'button';
  discoveryPhotoRetryBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
  discoveryPhotoRetryBtn.style.display = 'none';
  discoveryPhotoRetryBtn.addEventListener('click', actions.onVerifyOrRetryPhoto);

  const discoveryPhotoDiscardBtn = document.createElement('button');
  discoveryPhotoDiscardBtn.type = 'button';
  discoveryPhotoDiscardBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
  discoveryPhotoDiscardBtn.style.display = 'none';
  discoveryPhotoDiscardBtn.addEventListener('click', actions.onDiscardStagedPhoto);

  const discoveryPhotoDismissBtn = document.createElement('button');
  discoveryPhotoDismissBtn.type = 'button';
  discoveryPhotoDismissBtn.className = 'ttm-btn-mini';
  discoveryPhotoDismissBtn.style.display = 'none';
  discoveryPhotoDismissBtn.addEventListener('click', actions.onDismissPhotoBanner);

  discoveryPhotoActions.appendChild(discoveryPhotoRetryBtn);
  discoveryPhotoActions.appendChild(discoveryPhotoDiscardBtn);
  discoveryPhotoActions.appendChild(discoveryPhotoDismissBtn);
  discoveryPhotoBannerEl.appendChild(discoveryPhotoBannerTextEl);
  discoveryPhotoBannerEl.appendChild(discoveryPhotoActions);

  const hubActivitiesHighlightEl = document.createElement('div');
  hubActivitiesHighlightEl.className = 'ttm-hub-activities-highlight';
  hubActivitiesHighlightEl.style.display = 'none';

  const hubActIcon = document.createElement('div');
  hubActIcon.className = 'ttm-hub-activities-icon';
  hubActIcon.setAttribute('aria-hidden', 'true');
  hubActIcon.innerHTML =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';

  const hubActBody = document.createElement('div');
  hubActBody.className = 'ttm-hub-activities-body';
  const hubActivitiesHighlightTitleEl = document.createElement('div');
  hubActivitiesHighlightTitleEl.className = 'ttm-hub-activities-title';
  const hubActivitiesHighlightDescEl = document.createElement('div');
  hubActivitiesHighlightDescEl.className = 'ttm-hub-activities-desc';
  hubActBody.appendChild(hubActivitiesHighlightTitleEl);
  hubActBody.appendChild(hubActivitiesHighlightDescEl);

  const hubActivitiesHighlightBtn = document.createElement('button');
  hubActivitiesHighlightBtn.type = 'button';
  hubActivitiesHighlightBtn.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-hub-activities-cta';
  hubActivitiesHighlightBtn.addEventListener('click', actions.onOpenActivitiesHub);

  hubActivitiesHighlightEl.appendChild(hubActIcon);
  hubActivitiesHighlightEl.appendChild(hubActBody);
  hubActivitiesHighlightEl.appendChild(hubActivitiesHighlightBtn);

  // Filters Card
  const filtersCardEl = document.createElement('div');
  filtersCardEl.className = 'ttm-connect-card ttm-dating-filters';
  filtersCardEl.style.display = 'none';

  const filtersHeaderRow = document.createElement('div');
  filtersHeaderRow.className = 'ttm-dating-subhead-row';

  const filterCloseBtn = document.createElement('button');
  filterCloseBtn.type = 'button';
  filterCloseBtn.className = 'ttm-btn-back-inline';
  filterCloseBtn.addEventListener('click', actions.onCloseFilters);

  const filterTitleEl = document.createElement('span');
  filterTitleEl.className = 'ttm-dating-subhead-title';

  filtersHeaderRow.appendChild(filterCloseBtn);
  filtersHeaderRow.appendChild(filterTitleEl);

  const ageRow = document.createElement('div');
  ageRow.className = 'ttm-dating-grid-2';

  const minAgeCol = document.createElement('div');
  minAgeCol.className = 'ttm-dating-field';
  const filterMinAgeLabelEl = document.createElement('label');
  filterMinAgeLabelEl.className = 'ttm-setting-label';
  const filterMinAgeInput = document.createElement('input');
  filterMinAgeInput.type = 'number';
  filterMinAgeInput.min = String(DATING_MIN_AGE);
  filterMinAgeInput.max = String(DATING_MAX_AGE);
  filterMinAgeInput.className = 'ttm-connect-input ttm-connect-input-phone';
  minAgeCol.appendChild(filterMinAgeLabelEl);
  minAgeCol.appendChild(filterMinAgeInput);

  const maxAgeCol = document.createElement('div');
  maxAgeCol.className = 'ttm-dating-field';
  const filterMaxAgeLabelEl = document.createElement('label');
  filterMaxAgeLabelEl.className = 'ttm-setting-label';
  const filterMaxAgeInput = document.createElement('input');
  filterMaxAgeInput.type = 'number';
  filterMaxAgeInput.min = String(DATING_MIN_AGE);
  filterMaxAgeInput.max = String(DATING_MAX_AGE);
  filterMaxAgeInput.className = 'ttm-connect-input ttm-connect-input-phone';
  maxAgeCol.appendChild(filterMaxAgeLabelEl);
  maxAgeCol.appendChild(filterMaxAgeInput);

  ageRow.appendChild(minAgeCol);
  ageRow.appendChild(maxAgeCol);

  const seekCountryRow = document.createElement('div');
  seekCountryRow.className = 'ttm-dating-grid-2';

  const seekCol = document.createElement('div');
  seekCol.className = 'ttm-dating-field';
  const filterSeekingLabelEl = document.createElement('label');
  filterSeekingLabelEl.className = 'ttm-setting-label';
  const filterSeekingSelect = document.createElement('select');
  filterSeekingSelect.className = 'ttm-select';
  seekCol.appendChild(filterSeekingLabelEl);
  seekCol.appendChild(filterSeekingSelect);

  const countryCol = document.createElement('div');
  countryCol.className = 'ttm-dating-field';
  const filterCountryLabelEl = document.createElement('label');
  filterCountryLabelEl.className = 'ttm-setting-label';
  const filterCountrySelect = document.createElement('select');
  filterCountrySelect.className = 'ttm-select';
  countryCol.appendChild(filterCountryLabelEl);
  countryCol.appendChild(filterCountrySelect);

  seekCountryRow.appendChild(seekCol);
  seekCountryRow.appendChild(countryCol);

  const filterCityInput = document.createElement('input');
  filterCityInput.type = 'text';
  filterCityInput.maxLength = DATING_CITY_MAX_LENGTH;
  filterCityInput.className = 'ttm-connect-input ttm-connect-input-phone';

  const filterApplyBtn = document.createElement('button');
  filterApplyBtn.type = 'button';
  filterApplyBtn.className = 'ttm-btn ttm-btn-primary';
  filterApplyBtn.addEventListener('click', actions.onApplyFilters);

  filtersCardEl.appendChild(filtersHeaderRow);
  filtersCardEl.appendChild(ageRow);
  filtersCardEl.appendChild(seekCountryRow);
  filtersCardEl.appendChild(filterCityInput);
  filtersCardEl.appendChild(filterApplyBtn);

  // Match Celebration Screen
  const matchBannerCardEl = document.createElement('div');
  matchBannerCardEl.className = 'ttm-connect-card ttm-dating-match-banner';
  matchBannerCardEl.style.display = 'none';

  const matchAvatarsEl = document.createElement('div');
  matchAvatarsEl.className = 'ttm-match-avatars';

  const matchBannerTitleEl = document.createElement('div');
  matchBannerTitleEl.className = 'ttm-dating-match-title';

  const matchBannerDescEl = document.createElement('div');
  matchBannerDescEl.className = 'ttm-dating-match-desc';

  const matchActions = document.createElement('div');
  matchActions.className = 'ttm-dating-match-actions';

  const matchOpenChatBtn = document.createElement('button');
  matchOpenChatBtn.type = 'button';
  matchOpenChatBtn.className = 'ttm-btn ttm-btn-dating-like';
  matchOpenChatBtn.innerHTML =
    '<svg class="ttm-match-cta-icon" viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M20 2H4a2 2 0 0 0-2 2v17.5a.5.5 0 0 0 .85.35L6.7 18H20a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-4.6 8.2l-3.4 3.2-3.4-3.2a2.1 2.1 0 0 1 2.9-3l.5.5.5-.5a2.1 2.1 0 0 1 2.9 3z"/></svg>';
  const matchOpenChatLabelEl = document.createElement('span');
  matchOpenChatBtn.appendChild(matchOpenChatLabelEl);
  matchOpenChatBtn.addEventListener('click', actions.onOpenCelebratedMatchChat);

  const matchContinueBtn = document.createElement('button');
  matchContinueBtn.type = 'button';
  matchContinueBtn.className = 'ttm-btn ttm-btn-secondary';
  matchContinueBtn.addEventListener('click', actions.onDismissCelebrationBanner);

  matchActions.appendChild(matchOpenChatBtn);
  matchActions.appendChild(matchContinueBtn);
  matchBannerCardEl.appendChild(matchAvatarsEl);
  matchBannerCardEl.appendChild(matchBannerTitleEl);
  matchBannerCardEl.appendChild(matchBannerDescEl);
  matchBannerCardEl.appendChild(matchActions);

  const discoverGridEl = document.createElement('div');
  discoverGridEl.className = 'ttm-discover-grid';
  discoverGridEl.style.display = 'none';

  const loadMoreDirBtnEl = document.createElement('button');
  loadMoreDirBtnEl.type = 'button';
  loadMoreDirBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-discover-more-btn';
  loadMoreDirBtnEl.textContent = t('dating.openPeopleBtn');
  loadMoreDirBtnEl.style.display = 'none';
  loadMoreDirBtnEl.addEventListener('click', () => {
    if (!actions.onLoadMoreDirectory) return;
    loadMoreDirBtnEl.disabled = true;
    Promise.resolve(actions.onLoadMoreDirectory())
      .catch(() => {})
      .finally(() => {
        loadMoreDirBtnEl.disabled = false;
      });
  });

  // Smart Discovery Recovery / Limit / Loading Card
  const emptyCardEl = document.createElement('div');
  emptyCardEl.className = 'ttm-connect-card ttm-dating-empty ttm-dating-recovery';
  const emptyKickerEl = document.createElement('div');
  emptyKickerEl.className = 'ttm-dating-recovery-kicker';
  const emptyTitleEl = document.createElement('div');
  emptyTitleEl.className = 'ttm-dating-card-name';
  const emptyDescEl = document.createElement('div');
  emptyDescEl.className = 'ttm-connect-empty';
  const emptyActionsEl = document.createElement('div');
  emptyActionsEl.className = 'ttm-dating-empty-actions';

  const widenFiltersBtn = document.createElement('button');
  widenFiltersBtn.type = 'button';
  widenFiltersBtn.className = 'ttm-btn ttm-btn-primary';
  widenFiltersBtn.addEventListener('click', actions.onWidenFilters);

  const reviewPassedBtn = document.createElement('button');
  reviewPassedBtn.type = 'button';
  reviewPassedBtn.className = 'ttm-btn ttm-btn-secondary';
  reviewPassedBtn.addEventListener('click', actions.onReviewPassed);

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'ttm-btn ttm-btn-secondary';
  refreshBtn.addEventListener('click', actions.onRefreshDiscovery);

  emptyActionsEl.appendChild(widenFiltersBtn);
  emptyActionsEl.appendChild(reviewPassedBtn);
  emptyActionsEl.appendChild(refreshBtn);
  emptyCardEl.appendChild(emptyKickerEl);
  emptyCardEl.appendChild(emptyTitleEl);
  emptyCardEl.appendChild(emptyDescEl);
  emptyCardEl.appendChild(emptyActionsEl);

  const discoveryFeedbackEl = document.createElement('div');
  discoveryFeedbackEl.className = 'ttm-connect-feedback';

  const matchesCardEl = document.createElement('div');
  matchesCardEl.className = 'ttm-section ttm-dating-matches-card';
  const matchesTitleEl = document.createElement('div');
  matchesTitleEl.className = 'ttm-section-head';
  const matchesHintEl = document.createElement('div');
  matchesHintEl.className = 'ttm-field-hint';
  const matchesListEl = document.createElement('div');
  matchesListEl.className = 'ttm-connect-list';

  const activitiesBoxEl = document.createElement('div');
  activitiesBoxEl.className = 'ttm-matches-activities-section';
  const activitiesHeadEl = document.createElement('div');
  activitiesHeadEl.className = 'ttm-matches-activities-head';
  const activitiesTitleEl = document.createElement('div');
  activitiesTitleEl.className = 'ttm-section-head ttm-matches-activities-title';
  activitiesHeadEl.appendChild(activitiesTitleEl);
  const activitiesListEl = document.createElement('div');
  activitiesListEl.className = 'ttm-matches-activities-list';
  activitiesBoxEl.appendChild(activitiesHeadEl);
  activitiesBoxEl.appendChild(activitiesListEl);

  const directorySectionEl = document.createElement('div');
  directorySectionEl.className = 'ttm-section ttm-directory-section';
  directorySectionEl.style.display = 'none';

  const dirHeaderRow = document.createElement('div');
  dirHeaderRow.className = 'ttm-directory-head-row';
  const directorySectionTitleEl = document.createElement('div');
  directorySectionTitleEl.className = 'ttm-section-head';
  const directoryToggleBtn = document.createElement('button');
  directoryToggleBtn.type = 'button';
  directoryToggleBtn.className = 'ttm-btn-mini';
  directoryToggleBtn.setAttribute('aria-expanded', 'false');
  directoryToggleBtn.addEventListener('click', actions.onToggleDirectory);
  dirHeaderRow.appendChild(directorySectionTitleEl);
  dirHeaderRow.appendChild(directoryToggleBtn);

  const directoryBodyEl = document.createElement('div');
  directoryBodyEl.className = 'ttm-directory-body';
  directoryBodyEl.style.display = 'none';

  const directoryListEl = document.createElement('div');
  directoryListEl.className = 'ttm-directory-list';

  directoryBodyEl.appendChild(directoryListEl);
  directoryBodyEl.appendChild(loadMoreDirBtnEl);

  directorySectionEl.appendChild(dirHeaderRow);
  directorySectionEl.appendChild(directoryBodyEl);

  // Profile Setup / Edit View
  const profileWrapEl = document.createElement('div');
  profileWrapEl.className = 'ttm-section ttm-dating-section';
  profileWrapEl.style.display = 'none';

  const profileHeaderRow = document.createElement('div');
  profileHeaderRow.className = 'ttm-dating-subhead-row';

  const profileBackBtn = document.createElement('button');
  profileBackBtn.type = 'button';
  profileBackBtn.className = 'ttm-btn-back-inline';
  profileBackBtn.addEventListener('click', actions.onCancelEditProfile);

  const profileTitleEl = document.createElement('div');
  profileTitleEl.className = 'ttm-section-head';

  profileHeaderRow.appendChild(profileBackBtn);
  profileHeaderRow.appendChild(profileTitleEl);

  const profileHintEl = document.createElement('div');
  profileHintEl.className = 'ttm-field-hint ttm-dating-setup-hint';

  const profileFormEl = document.createElement('form');
  profileFormEl.className = 'ttm-form';

  const nameRow = document.createElement('div');
  nameRow.className = 'ttm-dating-grid-name-age';

  const nameCol = document.createElement('div');
  nameCol.className = 'ttm-dating-field';
  const nameLabelEl = document.createElement('label');
  nameLabelEl.className = 'ttm-setting-label';
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 30;
  nameInput.className = 'ttm-connect-input ttm-connect-input-phone';
  nameCol.appendChild(nameLabelEl);
  nameCol.appendChild(nameInput);

  const ageCol = document.createElement('div');
  ageCol.className = 'ttm-dating-field';
  const ageLabelEl = document.createElement('label');
  ageLabelEl.className = 'ttm-setting-label';
  const ageInput = document.createElement('input');
  ageInput.type = 'number';
  ageInput.min = String(DATING_MIN_AGE);
  ageInput.max = String(DATING_MAX_AGE);
  ageInput.inputMode = 'numeric';
  ageInput.className = 'ttm-connect-input ttm-connect-input-phone';
  ageCol.appendChild(ageLabelEl);
  ageCol.appendChild(ageInput);

  nameRow.appendChild(nameCol);
  nameRow.appendChild(ageCol);

  const genderRow = document.createElement('div');
  genderRow.className = 'ttm-dating-grid-2';

  const genderCol = document.createElement('div');
  genderCol.className = 'ttm-dating-field';
  const genderLabelEl = document.createElement('label');
  genderLabelEl.className = 'ttm-setting-label';
  const genderSelect = document.createElement('select');
  genderSelect.className = 'ttm-select';
  genderCol.appendChild(genderLabelEl);
  genderCol.appendChild(genderSelect);

  const seekingCol = document.createElement('div');
  seekingCol.className = 'ttm-dating-field';
  const seekingLabelEl = document.createElement('label');
  seekingLabelEl.className = 'ttm-setting-label';
  const seekingSelect = document.createElement('select');
  seekingSelect.className = 'ttm-select';
  seekingCol.appendChild(seekingLabelEl);
  seekingCol.appendChild(seekingSelect);

  genderRow.appendChild(genderCol);
  genderRow.appendChild(seekingCol);

  const locRow = document.createElement('div');
  locRow.className = 'ttm-dating-grid-2';

  const countryColForm = document.createElement('div');
  countryColForm.className = 'ttm-dating-field';
  const countryLabelEl = document.createElement('label');
  countryLabelEl.className = 'ttm-setting-label';
  const countrySelect = document.createElement('select');
  countrySelect.className = 'ttm-select';
  countryColForm.appendChild(countryLabelEl);
  countryColForm.appendChild(countrySelect);

  const cityColForm = document.createElement('div');
  cityColForm.className = 'ttm-dating-field';
  const cityLabelEl = document.createElement('label');
  cityLabelEl.className = 'ttm-setting-label';
  const cityInput = document.createElement('input');
  cityInput.type = 'text';
  cityInput.maxLength = DATING_CITY_MAX_LENGTH;
  cityInput.className = 'ttm-connect-input ttm-connect-input-phone';
  cityColForm.appendChild(cityLabelEl);
  cityColForm.appendChild(cityInput);

  locRow.appendChild(countryColForm);
  locRow.appendChild(cityColForm);

  const intentCol = document.createElement('div');
  intentCol.className = 'ttm-dating-field';
  const intentLabelEl = document.createElement('label');
  intentLabelEl.className = 'ttm-setting-label';
  const intentSelect = document.createElement('select');
  intentSelect.className = 'ttm-select';
  intentCol.appendChild(intentLabelEl);
  intentCol.appendChild(intentSelect);

  const moodCol = document.createElement('div');
  moodCol.className = 'ttm-dating-field';
  const moodLabelEl = document.createElement('label');
  moodLabelEl.className = 'ttm-setting-label';
  const moodHintEl = document.createElement('div');
  moodHintEl.className = 'ttm-field-hint';
  const moodGridEl = document.createElement('div');
  moodGridEl.className = 'ttm-dating-mood-grid';
  moodCol.appendChild(moodLabelEl);
  moodCol.appendChild(moodHintEl);
  moodCol.appendChild(moodGridEl);

  const bioCol = document.createElement('div');
  bioCol.className = 'ttm-dating-field';
  const bioHead = document.createElement('div');
  bioHead.className = 'ttm-dating-bio-head';
  const bioLabelEl = document.createElement('label');
  bioLabelEl.className = 'ttm-setting-label';
  const bioCounterEl = document.createElement('span');
  bioCounterEl.className = 'ttm-setting-label';
  bioHead.appendChild(bioLabelEl);
  bioHead.appendChild(bioCounterEl);

  const bioTextarea = document.createElement('textarea');
  bioTextarea.rows = 3;
  bioTextarea.maxLength = DATING_BIO_MAX_LENGTH;
  bioTextarea.className = 'ttm-dating-textarea';
  bioTextarea.addEventListener('input', actions.onBioInput);
  bioCol.appendChild(bioHead);
  bioCol.appendChild(bioTextarea);

  const interestsCol = document.createElement('div');
  interestsCol.className = 'ttm-dating-field';
  const interestsHead = document.createElement('div');
  interestsHead.className = 'ttm-dating-bio-head';
  const interestsLabelEl = document.createElement('label');
  interestsLabelEl.className = 'ttm-setting-label';
  const interestsCounterEl = document.createElement('span');
  interestsCounterEl.className = 'ttm-setting-label';
  interestsHead.appendChild(interestsLabelEl);
  interestsHead.appendChild(interestsCounterEl);
  const interestsHintEl = document.createElement('div');
  interestsHintEl.className = 'ttm-field-hint';
  const interestsGridEl = document.createElement('div');
  interestsGridEl.className = 'ttm-dating-interests-grid';
  interestsCol.appendChild(interestsHead);
  interestsCol.appendChild(interestsHintEl);
  interestsCol.appendChild(interestsGridEl);

  const promptsCol = document.createElement('div');
  promptsCol.className = 'ttm-dating-field';
  const promptsHead = document.createElement('div');
  promptsHead.className = 'ttm-dating-bio-head';
  const promptsLabelEl = document.createElement('label');
  promptsLabelEl.className = 'ttm-setting-label';
  const promptsCounterEl = document.createElement('span');
  promptsCounterEl.className = 'ttm-setting-label';
  promptsHead.appendChild(promptsLabelEl);
  promptsHead.appendChild(promptsCounterEl);
  const promptsHintEl = document.createElement('div');
  promptsHintEl.className = 'ttm-field-hint';
  const promptsListEl = document.createElement('div');
  promptsListEl.className = 'ttm-dating-prompts-editor';
  const promptAddBtn = document.createElement('button');
  promptAddBtn.type = 'button';
  promptAddBtn.className = 'ttm-btn-mini ttm-dating-prompt-add-btn';
  promptsCol.appendChild(promptsHead);
  promptsCol.appendChild(promptsHintEl);
  promptsCol.appendChild(promptsListEl);
  promptsCol.appendChild(promptAddBtn);

  const photoCol = document.createElement('div');
  photoCol.className = 'ttm-dating-field ttm-dating-photo-box';
  const photoLabelEl = document.createElement('label');
  photoLabelEl.className = 'ttm-setting-label';

  const photoRow = document.createElement('div');
  photoRow.className = 'ttm-dating-photo-row';

  const photoPreviewFrame = document.createElement('div');
  photoPreviewFrame.className = 'ttm-dating-photo-preview';
  const photoPreviewImgEl = document.createElement('img');
  photoPreviewImgEl.className = 'ttm-dating-photo-img';
  photoPreviewImgEl.referrerPolicy = 'no-referrer';
  photoPreviewImgEl.style.display = 'none';
  const photoPlaceholderEl = document.createElement('span');
  photoPlaceholderEl.className = 'ttm-dating-photo-placeholder';
  photoPreviewFrame.appendChild(photoPreviewImgEl);
  photoPreviewFrame.appendChild(photoPlaceholderEl);

  const photoMetaCol = document.createElement('div');
  photoMetaCol.className = 'ttm-dating-photo-meta';

  const photoStatusEl = document.createElement('div');
  photoStatusEl.className = 'ttm-dating-photo-status';

  const photoHintEl = document.createElement('div');
  photoHintEl.className = 'ttm-field-hint';

  const photoFileInput = document.createElement('input');
  photoFileInput.type = 'file';
  photoFileInput.accept = 'image/jpeg,image/png,image/webp';
  photoFileInput.style.display = 'none';
  photoFileInput.addEventListener('change', () => {
    const file = photoFileInput.files?.[0];
    photoFileInput.value = '';
    if (file) {
      actions.onSelectPhotoFile(file);
    }
  });

  const photoActions = document.createElement('div');
  photoActions.className = 'ttm-dating-photo-actions';

  const photoChooseBtn = document.createElement('button');
  photoChooseBtn.type = 'button';
  photoChooseBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
  photoChooseBtn.addEventListener('click', () => {
    if (actions.isPhotoProcessing()) return;
    photoFileInput.click();
  });

  const photoRetryBtn = document.createElement('button');
  photoRetryBtn.type = 'button';
  photoRetryBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
  photoRetryBtn.style.display = 'none';
  photoRetryBtn.addEventListener('click', actions.onVerifyOrRetryPhoto);

  const photoDiscardLocalBtn = document.createElement('button');
  photoDiscardLocalBtn.type = 'button';
  photoDiscardLocalBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
  photoDiscardLocalBtn.style.display = 'none';
  photoDiscardLocalBtn.addEventListener('click', actions.onDiscardStagedPhoto);

  const photoRemoveBtn = document.createElement('button');
  photoRemoveBtn.type = 'button';
  photoRemoveBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
  photoRemoveBtn.style.display = 'none';
  photoRemoveBtn.addEventListener('click', actions.onRemovePhoto);

  photoActions.appendChild(photoChooseBtn);
  photoActions.appendChild(photoRetryBtn);
  photoActions.appendChild(photoDiscardLocalBtn);
  photoActions.appendChild(photoRemoveBtn);
  photoMetaCol.appendChild(photoStatusEl);
  photoMetaCol.appendChild(photoActions);
  photoMetaCol.appendChild(photoHintEl);

  photoRow.appendChild(photoPreviewFrame);
  photoRow.appendChild(photoMetaCol);
  photoCol.appendChild(photoLabelEl);
  photoCol.appendChild(photoRow);
  photoCol.appendChild(photoFileInput);

  const microIntroColEl = document.createElement('div');
  microIntroColEl.className = 'ttm-dating-field ttm-micro-intro-card';
  const microIntroTitleEl = document.createElement('div');
  microIntroTitleEl.className = 'ttm-setting-label';
  const microIntroStatusEl = document.createElement('div');
  microIntroStatusEl.className = 'ttm-micro-intro-status';
  const microIntroActions = document.createElement('div');
  microIntroActions.className = 'ttm-dating-photo-actions';

  const microIntroRecordAudioBtn = document.createElement('button');
  microIntroRecordAudioBtn.type = 'button';
  microIntroRecordAudioBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
  microIntroRecordAudioBtn.addEventListener('click', () => actions.onRecordProfileIntro('audio'));

  const microIntroRecordVideoBtn = document.createElement('button');
  microIntroRecordVideoBtn.type = 'button';
  microIntroRecordVideoBtn.className = 'ttm-btn-mini';
  microIntroRecordVideoBtn.addEventListener('click', () => actions.onRecordProfileIntro('video'));

  const microIntroPlayBtn = document.createElement('button');
  microIntroPlayBtn.type = 'button';
  microIntroPlayBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
  microIntroPlayBtn.style.display = 'none';
  microIntroPlayBtn.addEventListener('click', actions.onPlayProfileIntro);

  const microIntroRemoveBtn = document.createElement('button');
  microIntroRemoveBtn.type = 'button';
  microIntroRemoveBtn.className = 'ttm-btn-mini ttm-btn-mini-danger';
  microIntroRemoveBtn.style.display = 'none';
  microIntroRemoveBtn.addEventListener('click', () => {
    void actions.onDeleteProfileIntro();
  });

  microIntroActions.appendChild(microIntroRecordAudioBtn);
  microIntroActions.appendChild(microIntroRecordVideoBtn);
  microIntroActions.appendChild(microIntroPlayBtn);
  microIntroActions.appendChild(microIntroRemoveBtn);

  const microIntroHintEl = document.createElement('div');
  microIntroHintEl.className = 'ttm-field-hint';

  microIntroColEl.appendChild(microIntroTitleEl);
  microIntroColEl.appendChild(microIntroStatusEl);
  microIntroColEl.appendChild(microIntroActions);
  microIntroColEl.appendChild(microIntroHintEl);

  const visibilityGroupEl = document.createElement('div');
  visibilityGroupEl.className = 'ttm-dating-checks';
  const visRow1 = document.createElement('label');
  visRow1.className = 'ttm-dating-check-row';
  const discoverableCheckbox = document.createElement('input');
  discoverableCheckbox.type = 'checkbox';
  discoverableCheckbox.checked = true;
  const discoverableLabelEl = document.createElement('span');
  visRow1.appendChild(discoverableCheckbox);
  visRow1.appendChild(discoverableLabelEl);

  const visRow2 = document.createElement('label');
  visRow2.className = 'ttm-dating-check-row';
  const pausedCheckbox = document.createElement('input');
  pausedCheckbox.type = 'checkbox';
  pausedCheckbox.checked = false;
  const pausedLabelEl = document.createElement('span');
  visRow2.appendChild(pausedCheckbox);
  visRow2.appendChild(pausedLabelEl);

  visibilityGroupEl.appendChild(visRow1);
  visibilityGroupEl.appendChild(visRow2);

  const legalGroup = document.createElement('div');
  legalGroup.className = 'ttm-dating-checks';

  const adultRow = document.createElement('label');
  adultRow.className = 'ttm-dating-check-row';
  const adultCheckbox = document.createElement('input');
  adultCheckbox.type = 'checkbox';
  const adultLabelEl = document.createElement('span');
  adultRow.appendChild(adultCheckbox);
  adultRow.appendChild(adultLabelEl);

  const termsRow = document.createElement('label');
  termsRow.className = 'ttm-dating-check-row';
  const termsCheckbox = document.createElement('input');
  termsCheckbox.type = 'checkbox';
  const termsLabelEl = document.createElement('span');
  termsRow.appendChild(termsCheckbox);
  termsRow.appendChild(termsLabelEl);

  const termsToggleBtn = document.createElement('button');
  termsToggleBtn.type = 'button';
  termsToggleBtn.className = 'ttm-link-btn';
  const termsSummaryEl = document.createElement('div');
  termsSummaryEl.className = 'ttm-dating-terms-box';
  termsSummaryEl.style.display = 'none';
  termsToggleBtn.addEventListener('click', () => {
    const open = termsSummaryEl.style.display === 'block';
    termsSummaryEl.style.display = open ? 'none' : 'block';
  });

  legalGroup.appendChild(adultRow);
  legalGroup.appendChild(termsRow);
  legalGroup.appendChild(termsToggleBtn);
  legalGroup.appendChild(termsSummaryEl);

  const profileFeedbackEl = document.createElement('div');
  profileFeedbackEl.className = 'ttm-connect-feedback';

  const saveProfileBtn = document.createElement('button');
  saveProfileBtn.type = 'submit';
  saveProfileBtn.className = 'ttm-btn ttm-btn-primary';

  const cancelEditBtn = document.createElement('button');
  cancelEditBtn.type = 'button';
  cancelEditBtn.className = 'ttm-btn ttm-btn-secondary';
  cancelEditBtn.style.display = 'none';
  cancelEditBtn.addEventListener('click', actions.onCancelEditProfile);

  profileFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    actions.onSubmitProfile();
  });
  profileFormEl.addEventListener('input', () => {
    saveProfileBtn.classList.add('is-dirty');
  });
  profileFormEl.addEventListener('change', () => {
    saveProfileBtn.classList.add('is-dirty');
  });

  const qualityCardEl = document.createElement('div');
  qualityCardEl.className = 'ttm-dating-quality-card';

  const qualityHeadRow = document.createElement('div');
  qualityHeadRow.className = 'ttm-dating-quality-head';
  const qualityTitleEl = document.createElement('span');
  qualityTitleEl.className = 'ttm-dating-quality-title';
  const qualityScoreEl = document.createElement('span');
  qualityScoreEl.className = 'ttm-dating-quality-score';
  qualityHeadRow.appendChild(qualityTitleEl);
  qualityHeadRow.appendChild(qualityScoreEl);

  const qualityProgressTrackEl = document.createElement('div');
  qualityProgressTrackEl.className = 'ttm-dating-quality-track';
  qualityProgressTrackEl.setAttribute('role', 'progressbar');
  qualityProgressTrackEl.setAttribute('aria-valuemin', '0');
  qualityProgressTrackEl.setAttribute('aria-valuemax', '100');
  qualityProgressTrackEl.setAttribute('aria-valuenow', '0');
  const qualityProgressBarEl = document.createElement('div');
  qualityProgressBarEl.className = 'ttm-dating-quality-bar';
  qualityProgressTrackEl.appendChild(qualityProgressBarEl);

  const qualityHintEl = document.createElement('div');
  qualityHintEl.className = 'ttm-field-hint ttm-dating-quality-hint';

  const qualityListEl = document.createElement('div');
  qualityListEl.className = 'ttm-dating-quality-list';

  qualityCardEl.appendChild(qualityHeadRow);
  qualityCardEl.appendChild(qualityProgressTrackEl);
  qualityCardEl.appendChild(qualityHintEl);
  qualityCardEl.appendChild(qualityListEl);

  profileFormEl.appendChild(qualityCardEl);
  profileFormEl.appendChild(nameRow);
  profileFormEl.appendChild(genderRow);
  profileFormEl.appendChild(locRow);
  profileFormEl.appendChild(intentCol);
  profileFormEl.appendChild(moodCol);
  profileFormEl.appendChild(bioCol);
  profileFormEl.appendChild(interestsCol);
  profileFormEl.appendChild(promptsCol);
  profileFormEl.appendChild(photoCol);
  profileFormEl.appendChild(microIntroColEl);
  profileFormEl.appendChild(visibilityGroupEl);
  profileFormEl.appendChild(legalGroup);
  profileFormEl.appendChild(profileFeedbackEl);
  profileFormEl.appendChild(saveProfileBtn);
  profileFormEl.appendChild(cancelEditBtn);

  profileWrapEl.appendChild(profileHeaderRow);
  profileWrapEl.appendChild(profileHintEl);
  profileWrapEl.appendChild(profileFormEl);

  return {
    discoveryWrapEl,
    topBarEl,
    quotaWrapEl,
    quotaSegmentsEl,
    quotaSegmentBars,
    quotaEl,
    quotaHintEl,
    filtersToggleBtn,
    filtersToggleLabelEl,
    profileBtn,
    profileBtnLabelEl,
    statusBannerEl,
    statusBannerTextEl,
    reactivateBtn,
    reviewBannerEl,
    reviewBannerTextEl,
    reviewExitBtn,
    discoveryPhotoBannerEl,
    discoveryPhotoBannerTextEl,
    discoveryPhotoRetryBtn,
    discoveryPhotoDiscardBtn,
    discoveryPhotoDismissBtn,
    hubActivitiesHighlightEl,
    hubActivitiesHighlightTitleEl,
    hubActivitiesHighlightDescEl,
    hubActivitiesHighlightBtn,
    matchBannerCardEl,
    matchAvatarsEl,
    matchBannerTitleEl,
    matchBannerDescEl,
    matchOpenChatBtn,
    matchOpenChatLabelEl,
    matchContinueBtn,
    filtersCardEl,
    filterCloseBtn,
    filterTitleEl,
    filterMinAgeLabelEl,
    filterMinAgeInput,
    filterMaxAgeLabelEl,
    filterMaxAgeInput,
    filterSeekingLabelEl,
    filterSeekingSelect,
    filterCountryLabelEl,
    filterCountrySelect,
    filterCityInput,
    filterApplyBtn,
    discoverGridEl,
    directorySectionEl,
    directorySectionTitleEl,
    directoryToggleBtn,
    directoryBodyEl,
    directoryListEl,
    loadMoreDirBtnEl,
    emptyCardEl,
    emptyKickerEl,
    emptyTitleEl,
    emptyDescEl,
    emptyActionsEl,
    widenFiltersBtn,
    reviewPassedBtn,
    refreshBtn,
    discoveryFeedbackEl,
    matchesCardEl,
    matchesTitleEl,
    matchesHintEl,
    matchesListEl,
    activitiesBoxEl,
    activitiesHeadEl,
    activitiesTitleEl,
    activitiesListEl,
    profileWrapEl,
    profileBackBtn,
    profileTitleEl,
    profileHintEl,
    profileFormEl,
    qualityCardEl,
    qualityTitleEl,
    qualityScoreEl,
    qualityProgressTrackEl,
    qualityProgressBarEl,
    qualityHintEl,
    qualityListEl,
    nameLabelEl,
    nameInput,
    ageLabelEl,
    ageInput,
    genderLabelEl,
    genderSelect,
    seekingLabelEl,
    seekingSelect,
    countryLabelEl,
    countrySelect,
    cityLabelEl,
    cityInput,
    intentLabelEl,
    intentSelect,
    moodLabelEl,
    moodHintEl,
    moodGridEl,
    bioLabelEl,
    bioCounterEl,
    bioTextarea,
    interestsLabelEl,
    interestsCounterEl,
    interestsHintEl,
    interestsGridEl,
    promptsLabelEl,
    promptsCounterEl,
    promptsHintEl,
    promptsListEl,
    promptAddBtn,
    photoLabelEl,
    photoPreviewImgEl,
    photoPlaceholderEl,
    photoFileInput,
    photoChooseBtn,
    photoRetryBtn,
    photoDiscardLocalBtn,
    photoRemoveBtn,
    photoStatusEl,
    photoHintEl,
    microIntroColEl,
    microIntroTitleEl,
    microIntroStatusEl,
    microIntroHintEl,
    microIntroRecordAudioBtn,
    microIntroRecordVideoBtn,
    microIntroPlayBtn,
    microIntroRemoveBtn,
    visibilityGroupEl,
    discoverableCheckbox,
    discoverableLabelEl,
    pausedCheckbox,
    pausedLabelEl,
    adultCheckbox,
    adultLabelEl,
    termsCheckbox,
    termsLabelEl,
    termsToggleBtn,
    termsSummaryEl,
    profileFeedbackEl,
    saveProfileBtn,
    cancelEditBtn,
  };
}

export function populateDatingSelectOptions(refs: {
  genderSelect: HTMLSelectElement;
  seekingSelect: HTMLSelectElement;
  filterSeekingSelect: HTMLSelectElement;
  intentSelect: HTMLSelectElement;
  countrySelect: HTMLSelectElement;
  filterCountrySelect: HTMLSelectElement;
}): void {
  const prevGender = (refs.genderSelect.value || 'woman') as DatingGender;
  const prevSeeking = (refs.seekingSelect.value || 'all') as DatingSeeking;
  const prevFilterSeeking = (refs.filterSeekingSelect.value || 'all') as DatingSeeking;
  const prevIntent = (refs.intentSelect.value || 'meet_people') as DatingIntent;
  const prevCountry = refs.countrySelect.value || detectSuggestedCountry().iso || 'AO';
  const prevFilterCountry = refs.filterCountrySelect.value || '';

  refs.genderSelect.innerHTML = '';
  const genderOpts: Array<[DatingGender, string]> = [
    ['woman', t('dating.genderWoman')],
    ['man', t('dating.genderMan')],
    ['non_binary', t('dating.genderNonBinary')],
  ];
  for (const [val, label] of genderOpts) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    refs.genderSelect.appendChild(opt);
  }
  refs.genderSelect.value = prevGender;

  const seekingOpts: Array<[DatingSeeking, string]> = [
    ['women', t('dating.seekingWomen')],
    ['men', t('dating.seekingMen')],
    ['all', t('dating.seekingAll')],
  ];
  refs.seekingSelect.innerHTML = '';
  refs.filterSeekingSelect.innerHTML = '';
  for (const [val, label] of seekingOpts) {
    const opt1 = document.createElement('option');
    opt1.value = val;
    opt1.textContent = label;
    refs.seekingSelect.appendChild(opt1);

    const opt2 = document.createElement('option');
    opt2.value = val;
    opt2.textContent = label;
    refs.filterSeekingSelect.appendChild(opt2);
  }
  refs.seekingSelect.value = prevSeeking;
  refs.filterSeekingSelect.value = prevFilterSeeking;

  refs.intentSelect.innerHTML = '';
  const intentOpts: Array<[DatingIntent, string]> = [
    ['serious', t('dating.intentSerious')],
    ['meet_people', t('dating.intentMeetPeople')],
    ['chat', t('dating.intentChat')],
  ];
  for (const [val, label] of intentOpts) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    refs.intentSelect.appendChild(opt);
  }
  refs.intentSelect.value = prevIntent;

  const sortedCountries = [...PHONE_COUNTRIES].sort((a, b) =>
    getCountryDisplayName(a).localeCompare(getCountryDisplayName(b))
  );

  refs.countrySelect.innerHTML = '';
  refs.filterCountrySelect.innerHTML = '';

  const allCountriesOpt = document.createElement('option');
  allCountriesOpt.value = '';
  allCountriesOpt.textContent = t('dating.filterAllCountries');
  refs.filterCountrySelect.appendChild(allCountriesOpt);

  for (const c of sortedCountries) {
    const label = `${c.flag} ${getCountryDisplayName(c)}`;
    const optForm = document.createElement('option');
    optForm.value = c.iso;
    optForm.textContent = label;
    refs.countrySelect.appendChild(optForm);

    const optFilter = document.createElement('option');
    optFilter.value = c.iso;
    optFilter.textContent = label;
    refs.filterCountrySelect.appendChild(optFilter);
  }

  refs.countrySelect.value = prevCountry;
  refs.filterCountrySelect.value = prevFilterCountry;
}
