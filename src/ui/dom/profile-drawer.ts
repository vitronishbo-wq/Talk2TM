import { countMutualCheckInsForPeer, countOwnMutualCheckIns, hasVerifiedPresenceBadge } from '../../activities';
import {
  getActiveDatingMood,
  normalizeDatingInterests,
  normalizeDatingPrompts,
  sanitizeVisibleDatingBio,
} from '../../dating';
import { t } from '../../i18n';
import { Activity, ExplorableProfileTarget } from '../../types';
import { getCountryByIso, getCountryDisplayName } from '../../utils/phone';
import { createMonogramAvatar } from '../dating/avatar';
import { formatDatingIntentLabel } from '../dating/renderers';

export interface PublicProfileModalDomRefs {
  modalEl: HTMLElement;
  boxEl: HTMLElement;
  scrollEl: HTMLElement;
  topCloseBtnEl: HTMLButtonElement;
  heroWrapEl: HTMLElement;
  photoEl: HTMLImageElement;
  photoExpandBtnEl: HTMLButtonElement;
  avatarSlotEl: HTMLElement;
  nameEl: HTMLElement;
  statusEl: HTMLElement;
  usernameEl: HTMLElement;
  metaEl: HTMLElement;
  loadingEl: HTMLElement;
  bioWrapEl: HTMLElement;
  bioLabelEl: HTMLElement;
  bioEl: HTMLElement;
  interestsWrapEl: HTMLElement;
  interestsLabelEl: HTMLElement;
  interestsListEl: HTMLElement;
  promptsWrapEl: HTMLElement;
  promptsLabelEl: HTMLElement;
  promptsListEl: HTMLElement;
  noteWrapEl: HTMLElement;
  noteLabelEl: HTMLElement;
  noteEl: HTMLElement;
  icebreakersWrapEl: HTMLElement;
  icebreakersTitleEl: HTMLElement;
  icebreakersListEl: HTMLElement;
  contextSectionEl: HTMLElement;
  contextTitleEl: HTMLElement;
  contextRequestRowEl: HTMLElement;
  contextVaultListEl: HTMLElement;
  activityBoxEl: HTMLElement;
  groupSlotEl: HTMLElement;
  hintEl: HTMLElement;
  primaryBtnEl: HTMLButtonElement;
  secondaryBtnEl: HTMLButtonElement;
  inviteBtnEl: HTMLButtonElement;
  moreWrapEl: HTMLElement;
  moreBtnEl: HTMLButtonElement;
  moreMenuEl: HTMLElement;
  reportBtnEl: HTMLButtonElement;
  blockBtnEl: HTMLButtonElement;
  closeBtnEl: HTMLButtonElement;
}

export function buildPublicProfileModalDom(opts: {
  getIsMoreOpen: () => boolean;
  setIsMoreOpen: (val: boolean) => void;
  getIsPhotoExpanded: () => boolean;
  setIsPhotoExpanded: (val: boolean) => void;
  getActiveTarget: () => ExplorableProfileTarget | null;
  onClose: () => void;
  onResetBlockConfirmState: () => void;
  onSyncMoreMenuUI: () => void;
  onReportTarget: () => void;
  onBlockTarget: () => Promise<void>;
}): PublicProfileModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-public-profile-modal';
  modalEl.className = 'ttm-modal-backdrop ttm-profile-drawer-backdrop';
  modalEl.style.display = 'none';
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) {
      opts.onClose();
    }
  });

  const boxEl = document.createElement('div');
  boxEl.className = 'ttm-modal-box ttm-public-profile-box ttm-profile-drawer';
  boxEl.setAttribute('role', 'dialog');
  boxEl.setAttribute('aria-modal', 'true');

  const moreWrapEl = document.createElement('div');
  moreWrapEl.className = 'ttm-drawer-more-wrap';

  boxEl.addEventListener('click', (e) => {
    if (opts.getIsMoreOpen() && !moreWrapEl.contains(e.target as Node)) {
      opts.setIsMoreOpen(false);
      opts.onResetBlockConfirmState();
      opts.onSyncMoreMenuUI();
    }
  });

  const drawerTopActions = document.createElement('div');
  drawerTopActions.className = 'ttm-drawer-top-actions';

  const moreBtnEl = document.createElement('button');
  moreBtnEl.type = 'button';
  moreBtnEl.className = 'ttm-drawer-more-btn';
  moreBtnEl.setAttribute('aria-label', t('dating.moreActionsAria'));
  moreBtnEl.setAttribute('aria-expanded', 'false');
  moreBtnEl.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="19" cy="12" r="1.75"/></svg>';
  moreBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = !opts.getIsMoreOpen();
    opts.setIsMoreOpen(next);
    if (!next) {
      opts.onResetBlockConfirmState();
    }
    opts.onSyncMoreMenuUI();
  });

  const moreMenuEl = document.createElement('div');
  moreMenuEl.className = 'ttm-more-menu ttm-drawer-more-menu';
  moreMenuEl.style.display = 'none';

  const topCloseBtnEl = document.createElement('button');
  topCloseBtnEl.type = 'button';
  topCloseBtnEl.className = 'ttm-drawer-close-btn';
  topCloseBtnEl.setAttribute('aria-label', t('common.close'));
  topCloseBtnEl.innerHTML =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  topCloseBtnEl.addEventListener('click', () => {
    opts.onClose();
  });

  const heroWrapEl = document.createElement('div');
  heroWrapEl.className = 'ttm-profile-sheet-hero';
  heroWrapEl.style.display = 'none';

  const avatarSlotEl = document.createElement('div');
  avatarSlotEl.className = 'ttm-public-profile-avatar-slot';

  const photoEl = document.createElement('img');
  photoEl.className = 'ttm-profile-sheet-photo';
  photoEl.loading = 'eager';
  photoEl.decoding = 'async';
  photoEl.referrerPolicy = 'no-referrer';
  photoEl.addEventListener('error', () => {
    heroWrapEl.style.display = 'none';
    boxEl.classList.add('is-no-photo');
    avatarSlotEl.style.display = 'flex';
    const target = opts.getActiveTarget();
    if (avatarSlotEl.childElementCount === 0 && target) {
      const avatar = createMonogramAvatar(target.displayName, target.uid, 'lg');
      avatar.classList.add('is-neutral-monogram');
      avatarSlotEl.appendChild(avatar);
    }
  });

  const photoExpandBtnEl = document.createElement('button');
  photoExpandBtnEl.type = 'button';
  photoExpandBtnEl.className = 'ttm-profile-sheet-expand-btn';
  photoExpandBtnEl.textContent = t('explore.openPhotoHint');
  photoExpandBtnEl.addEventListener('click', () => {
    const next = !opts.getIsPhotoExpanded();
    opts.setIsPhotoExpanded(next);
    heroWrapEl.classList.toggle('is-expanded', next);
    photoExpandBtnEl.textContent = next
      ? t('explore.closePhotoHint')
      : t('explore.openPhotoHint');
  });

  heroWrapEl.appendChild(photoEl);
  heroWrapEl.appendChild(photoExpandBtnEl);

  const nameEl = document.createElement('div');
  nameEl.className = 'ttm-sheet-title ttm-profile-sheet-name';

  const statusEl = document.createElement('div');
  statusEl.className = 'ttm-profile-status-pill';
  statusEl.style.display = 'none';

  const usernameEl = document.createElement('div');
  usernameEl.className = 'ttm-explore-username ttm-public-profile-username';

  const metaEl = document.createElement('div');
  metaEl.className = 'ttm-profile-sheet-meta';
  metaEl.style.display = 'none';

  const loadingEl = document.createElement('div');
  loadingEl.className = 'ttm-field-hint ttm-profile-sheet-loading';
  loadingEl.textContent = t('explore.loadingDetails');
  loadingEl.style.display = 'none';

  const bioWrapEl = document.createElement('div');
  bioWrapEl.className = 'ttm-public-profile-note-wrap';
  const bioLabelEl = document.createElement('div');
  bioLabelEl.className = 'ttm-public-profile-note-label';
  const bioEl = document.createElement('div');
  bioEl.className = 'ttm-public-profile-note-text';
  bioWrapEl.appendChild(bioLabelEl);
  bioWrapEl.appendChild(bioEl);
  bioWrapEl.style.display = 'none';

  const interestsWrapEl = document.createElement('div');
  interestsWrapEl.className = 'ttm-public-profile-note-wrap';
  const interestsLabelEl = document.createElement('div');
  interestsLabelEl.className = 'ttm-public-profile-note-label';
  const interestsListEl = document.createElement('div');
  interestsListEl.className = 'ttm-profile-interests-list';
  interestsWrapEl.appendChild(interestsLabelEl);
  interestsWrapEl.appendChild(interestsListEl);
  interestsWrapEl.style.display = 'none';

  const promptsWrapEl = document.createElement('div');
  promptsWrapEl.className = 'ttm-public-profile-note-wrap';
  const promptsLabelEl = document.createElement('div');
  promptsLabelEl.className = 'ttm-public-profile-note-label';
  const promptsListEl = document.createElement('div');
  promptsListEl.className = 'ttm-profile-prompts-list';
  promptsWrapEl.appendChild(promptsLabelEl);
  promptsWrapEl.appendChild(promptsListEl);
  promptsWrapEl.style.display = 'none';

  const noteWrapEl = document.createElement('div');
  noteWrapEl.className = 'ttm-public-profile-note-wrap';
  const noteLabelEl = document.createElement('div');
  noteLabelEl.className = 'ttm-public-profile-note-label';
  noteLabelEl.textContent = t('explore.profileModalNoteLabel');
  const noteEl = document.createElement('div');
  noteEl.className = 'ttm-public-profile-note-text';
  noteWrapEl.appendChild(noteLabelEl);
  noteWrapEl.appendChild(noteEl);

  const icebreakersWrapEl = document.createElement('div');
  icebreakersWrapEl.className = 'ttm-profile-icebreakers-wrap';
  icebreakersWrapEl.style.display = 'none';
  const icebreakersTitleEl = document.createElement('div');
  icebreakersTitleEl.className = 'ttm-public-profile-note-label';
  const icebreakersListEl = document.createElement('div');
  icebreakersListEl.className = 'ttm-profile-icebreakers-list';
  icebreakersWrapEl.appendChild(icebreakersTitleEl);
  icebreakersWrapEl.appendChild(icebreakersListEl);

  const hintEl = document.createElement('div');
  hintEl.className = 'ttm-field-hint ttm-public-profile-hint';
  hintEl.textContent = t('explore.profileOnlyAuthorizedHint');

  const actions = document.createElement('div');
  actions.className = 'ttm-sheet-actions ttm-profile-drawer-footer';

  const primaryRow = document.createElement('div');
  primaryRow.className = 'ttm-profile-sheet-primary-row';

  const primaryBtnEl = document.createElement('button');
  primaryBtnEl.type = 'button';
  primaryBtnEl.className = 'ttm-btn ttm-btn-primary';

  const secondaryBtnEl = document.createElement('button');
  secondaryBtnEl.type = 'button';
  secondaryBtnEl.className = 'ttm-btn ttm-btn-secondary';
  secondaryBtnEl.style.display = 'none';

  const inviteBtnEl = document.createElement('button');
  inviteBtnEl.type = 'button';
  inviteBtnEl.className = 'ttm-btn ttm-btn-secondary';
  inviteBtnEl.style.display = 'none';

  primaryRow.appendChild(primaryBtnEl);
  primaryRow.appendChild(secondaryBtnEl);
  primaryRow.appendChild(inviteBtnEl);

  const reportBtnEl = document.createElement('button');
  reportBtnEl.type = 'button';
  reportBtnEl.className = 'ttm-more-menu-item';
  reportBtnEl.textContent = t('dating.reportBtn');
  reportBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onReportTarget();
  });

  const blockBtnEl = document.createElement('button');
  blockBtnEl.type = 'button';
  blockBtnEl.className = 'ttm-more-menu-item is-danger';
  blockBtnEl.textContent = t('dating.blockBtn');
  blockBtnEl.addEventListener('click', async (e) => {
    e.stopPropagation();
    await opts.onBlockTarget();
  });

  moreMenuEl.appendChild(reportBtnEl);
  moreMenuEl.appendChild(blockBtnEl);
  moreWrapEl.appendChild(moreBtnEl);
  moreWrapEl.appendChild(moreMenuEl);
  drawerTopActions.appendChild(moreWrapEl);
  drawerTopActions.appendChild(topCloseBtnEl);

  const closeBtnEl = document.createElement('button');
  closeBtnEl.type = 'button';
  closeBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-profile-footer-dismiss';
  closeBtnEl.textContent = t('explore.profileCloseBtn');
  closeBtnEl.addEventListener('click', () => {
    opts.onClose();
  });

  actions.appendChild(primaryRow);
  actions.appendChild(closeBtnEl);

  const contextSectionEl = document.createElement('div');
  contextSectionEl.className = 'ttm-profile-context-section';
  contextSectionEl.style.display = 'none';
  const contextTitleEl = document.createElement('div');
  contextTitleEl.className = 'ttm-public-profile-note-label';
  contextTitleEl.textContent = t('media.preMatchTitle');
  const contextRequestRowEl = document.createElement('div');
  contextRequestRowEl.className = 'ttm-profile-context-request-row';
  const contextVaultListEl = document.createElement('div');
  contextVaultListEl.className = 'ttm-profile-context-vault-list';
  contextSectionEl.appendChild(contextTitleEl);
  contextSectionEl.appendChild(contextRequestRowEl);
  contextSectionEl.appendChild(contextVaultListEl);

  const activityBoxEl = document.createElement('div');
  activityBoxEl.className = 'ttm-profile-activity-box';
  activityBoxEl.style.display = 'none';

  const groupSlotEl = document.createElement('div');
  groupSlotEl.className = 'ttm-profile-group-slot';
  groupSlotEl.setAttribute('data-slot', 'group-actions');
  groupSlotEl.style.display = 'none';

  const scrollEl = document.createElement('div');
  scrollEl.className = 'ttm-profile-drawer-scroll';

  const identityHeader = document.createElement('div');
  identityHeader.className = 'ttm-profile-identity-header';

  const identityText = document.createElement('div');
  identityText.className = 'ttm-profile-identity-text';

  const identitySubrow = document.createElement('div');
  identitySubrow.className = 'ttm-profile-identity-subrow';
  identitySubrow.appendChild(usernameEl);
  identitySubrow.appendChild(statusEl);

  identityText.appendChild(nameEl);
  identityText.appendChild(identitySubrow);
  identityText.appendChild(metaEl);

  identityHeader.appendChild(avatarSlotEl);
  identityHeader.appendChild(identityText);

  const drawerBody = document.createElement('div');
  drawerBody.className = 'ttm-profile-drawer-body';
  drawerBody.appendChild(loadingEl);
  drawerBody.appendChild(bioWrapEl);
  drawerBody.appendChild(interestsWrapEl);
  drawerBody.appendChild(promptsWrapEl);
  drawerBody.appendChild(noteWrapEl);
  drawerBody.appendChild(icebreakersWrapEl);
  drawerBody.appendChild(activityBoxEl);
  drawerBody.appendChild(contextSectionEl);
  drawerBody.appendChild(groupSlotEl);
  drawerBody.appendChild(hintEl);

  scrollEl.appendChild(heroWrapEl);
  scrollEl.appendChild(identityHeader);
  scrollEl.appendChild(drawerBody);

  boxEl.appendChild(drawerTopActions);
  boxEl.appendChild(scrollEl);
  boxEl.appendChild(actions);
  modalEl.appendChild(boxEl);

  return {
    modalEl,
    boxEl,
    scrollEl,
    topCloseBtnEl,
    heroWrapEl,
    photoEl,
    photoExpandBtnEl,
    avatarSlotEl,
    nameEl,
    statusEl,
    usernameEl,
    metaEl,
    loadingEl,
    bioWrapEl,
    bioLabelEl,
    bioEl,
    interestsWrapEl,
    interestsLabelEl,
    interestsListEl,
    promptsWrapEl,
    promptsLabelEl,
    promptsListEl,
    noteWrapEl,
    noteLabelEl,
    noteEl,
    icebreakersWrapEl,
    icebreakersTitleEl,
    icebreakersListEl,
    contextSectionEl,
    contextTitleEl,
    contextRequestRowEl,
    contextVaultListEl,
    activityBoxEl,
    groupSlotEl,
    hintEl,
    primaryBtnEl,
    secondaryBtnEl,
    inviteBtnEl,
    moreWrapEl,
    moreBtnEl,
    moreMenuEl,
    reportBtnEl,
    blockBtnEl,
    closeBtnEl,
  };
}

export function renderPublicProfileDrawerHeaderAndBio(opts: {
  refs: PublicProfileModalDomRefs;
  target: ExplorableProfileTarget;
  myUid: string;
  isSelf: boolean;
  isLegacyTarget: boolean;
  isPhotoExpanded: boolean;
  isBlockConfirmPending: boolean;
  activities: Activity[];
  resolveAccountPhoto: (uid: string) => string | undefined;
}): void {
  const { refs, target, myUid, isSelf, isLegacyTarget } = opts;
  const hasExplicitNoPhoto =
    target.photoUrl === null &&
    Boolean(target.datingLoaded || target.publicLoaded || target.source === 'people');
  const resolvedPhoto = hasExplicitNoPhoto
    ? null
    : target.photoUrl || opts.resolveAccountPhoto(target.uid) || null;

  if (resolvedPhoto) {
    refs.boxEl.classList.remove('is-no-photo');
    refs.heroWrapEl.style.display = 'block';
    refs.heroWrapEl.classList.toggle('is-expanded', opts.isPhotoExpanded);
    refs.photoEl.src = resolvedPhoto;
    refs.photoEl.alt = target.displayName;
    refs.photoExpandBtnEl.textContent = opts.isPhotoExpanded
      ? t('explore.closePhotoHint')
      : t('explore.openPhotoHint');
    refs.avatarSlotEl.style.display = 'none';
    refs.avatarSlotEl.innerHTML = '';
  } else {
    refs.boxEl.classList.add('is-no-photo');
    refs.heroWrapEl.style.display = 'none';
    refs.photoEl.removeAttribute('src');
    refs.avatarSlotEl.style.display = 'flex';
    refs.avatarSlotEl.innerHTML = '';
    const avatar = createMonogramAvatar(target.displayName, target.uid, 'lg');
    avatar.classList.add('is-neutral-monogram');
    refs.avatarSlotEl.appendChild(avatar);
  }

  refs.nameEl.textContent =
    typeof target.age === 'number' && target.age >= 18
      ? `${target.displayName}, ${target.age}`
      : target.displayName;

  if (target.recentActivityLabel) {
    refs.statusEl.innerHTML = '';
    const txt = document.createElement('span');
    txt.textContent = target.recentActivityLabel;
    refs.statusEl.appendChild(txt);
    refs.statusEl.classList.remove('is-online');
    refs.statusEl.classList.toggle('has-username-before', Boolean(target.username));
    refs.statusEl.style.display = 'inline-flex';
  } else {
    refs.statusEl.innerHTML = '';
    refs.statusEl.classList.remove('has-username-before');
    refs.statusEl.style.display = 'none';
  }

  if (target.username) {
    refs.usernameEl.textContent = `@${target.username}`;
    refs.usernameEl.style.display = 'block';
  } else {
    refs.usernameEl.textContent = '';
    refs.usernameEl.style.display = 'none';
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
    metaParts.push(formatDatingIntentLabel(target.intent));
  }

  refs.metaEl.innerHTML = '';
  const mutualVerifiedCount = isSelf
    ? countOwnMutualCheckIns(opts.activities, myUid)
    : countMutualCheckInsForPeer(opts.activities, myUid, target.uid);
  const showVerifiedPresence = hasVerifiedPresenceBadge(mutualVerifiedCount);
  const activeMood = getActiveDatingMood(target);

  if (metaParts.length > 0 || showVerifiedPresence || activeMood) {
    metaParts.forEach((part, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.className = 'ttm-meta-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '·';
        refs.metaEl.appendChild(sep);
      }
      const span = document.createElement('span');
      span.textContent = part;
      refs.metaEl.appendChild(span);
    });
    if (activeMood) {
      const moodBadge = document.createElement('span');
      moodBadge.className = `ttm-dating-mood-badge is-${activeMood.tag}`;
      moodBadge.textContent = t(`dating.moodTag.${activeMood.tag}`);
      refs.metaEl.appendChild(moodBadge);
    }
    if (showVerifiedPresence) {
      const verifiedBadge = document.createElement('span');
      verifiedBadge.className = 'ttm-verified-presence-badge';
      verifiedBadge.title = t('activities.verifiedPresenceCount', { count: mutualVerifiedCount });
      verifiedBadge.innerHTML =
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>';
      const txt = document.createElement('span');
      txt.textContent = t('activities.verifiedPresenceBadge');
      verifiedBadge.appendChild(txt);
      refs.metaEl.appendChild(verifiedBadge);
    }
    refs.metaEl.style.display = 'flex';
  } else {
    refs.metaEl.style.display = 'none';
  }

  const cleanBio = sanitizeVisibleDatingBio(target.bio);
  if (cleanBio) {
    refs.bioLabelEl.textContent = t('explore.bioLabel');
    refs.bioEl.textContent = cleanBio;
    refs.bioWrapEl.style.display = 'flex';
  } else {
    refs.bioEl.textContent = '';
    refs.bioWrapEl.style.display = 'none';
  }

  const interests = normalizeDatingInterests(target.interests);
  refs.interestsListEl.innerHTML = '';
  if (interests.length > 0) {
    refs.interestsLabelEl.textContent = t('explore.interestsLabel');
    for (const tag of interests) {
      const chip = document.createElement('span');
      chip.className = 'ttm-profile-interest-chip';
      chip.textContent = t(`dating.interestTag.${tag}`);
      refs.interestsListEl.appendChild(chip);
    }
    refs.interestsWrapEl.style.display = 'flex';
  } else {
    refs.interestsWrapEl.style.display = 'none';
  }

  const prompts = normalizeDatingPrompts(target.prompts);
  refs.promptsListEl.innerHTML = '';
  if (prompts.length > 0) {
    refs.promptsLabelEl.textContent = t('explore.promptsLabel');
    for (const entry of prompts) {
      const card = document.createElement('div');
      card.className = 'ttm-profile-prompt-card';
      const qEl = document.createElement('div');
      qEl.className = 'ttm-profile-prompt-question';
      qEl.textContent = t(`dating.promptQuestion.${entry.questionId}`);
      const aEl = document.createElement('div');
      aEl.className = 'ttm-profile-prompt-answer';
      aEl.textContent = entry.answer;
      card.appendChild(qEl);
      card.appendChild(aEl);
      refs.promptsListEl.appendChild(card);
    }
    refs.promptsWrapEl.style.display = 'flex';
  } else {
    refs.promptsWrapEl.style.display = 'none';
  }

  if (target.publicNote && target.publicNote !== cleanBio) {
    refs.noteLabelEl.textContent = t('explore.profileModalNoteLabel');
    refs.noteEl.textContent = target.publicNote;
    refs.noteWrapEl.style.display = 'flex';
  } else {
    refs.noteEl.textContent = '';
    refs.noteWrapEl.style.display = 'none';
  }

  refs.hintEl.textContent = t('explore.profileOnlyAuthorizedHint');
  refs.moreBtnEl.setAttribute('aria-label', t('dating.moreActionsAria'));
  refs.reportBtnEl.textContent = t('dating.reportBtn');
  refs.blockBtnEl.textContent = opts.isBlockConfirmPending
    ? t('dating.blockConfirmBtn')
    : t('dating.blockBtn');
  refs.closeBtnEl.textContent = t('explore.profileCloseBtn');
  refs.topCloseBtnEl.setAttribute('aria-label', t('common.close'));
  refs.moreWrapEl.style.display = !isSelf && !isLegacyTarget ? 'inline-flex' : 'none';
}
