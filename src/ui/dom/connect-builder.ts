import { t } from '../../i18n';
import { PUBLIC_NOTE_MAX_LENGTH } from '../../privacy';
import {
  AccountVisibilityLevel,
  ReferralMetricsSummary,
  UserPrivacySettings,
  UserSession,
} from '../../types';
import { createPhoneInputField, PhoneInputField } from '../phone-input';
import { updatePhonePreviewDom } from './modals-onboarding';

export function createHubNavButtonDom(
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

export function syncPrivacyDisclosurePlacementDom(opts: {
  disclosureSubEl: HTMLElement;
  levelWrappers: Record<AccountVisibilityLevel, HTMLElement>;
  visibilityRadios: Record<AccountVisibilityLevel, HTMLInputElement>;
  showUsernameCheckEl: HTMLInputElement;
  showPhotoCheckEl: HTMLInputElement;
  noteInputEl: HTMLInputElement;
  privateBlockedHintEl: HTMLElement;
  isLegacyOverride?: boolean;
}): void {
  if (!opts.disclosureSubEl) return;
  const selectedLevel: AccountVisibilityLevel = opts.visibilityRadios.private?.checked
    ? 'private'
    : opts.visibilityRadios.username?.checked
      ? 'username'
      : 'public';

  (['public', 'username', 'private'] as AccountVisibilityLevel[]).forEach((lvl) => {
    const wrap = opts.levelWrappers[lvl];
    if (wrap) {
      wrap.classList.toggle('is-active-level', lvl === selectedLevel);
    }
  });

  const activeWrap = opts.levelWrappers[selectedLevel];
  if (activeWrap && opts.disclosureSubEl.parentElement !== activeWrap) {
    activeWrap.appendChild(opts.disclosureSubEl);
  }

  const isLegacy = typeof opts.isLegacyOverride === 'boolean' ? opts.isLegacyOverride : false;
  const disableDisclosure = isLegacy || selectedLevel === 'private';

  opts.disclosureSubEl.classList.toggle('is-disabled', disableDisclosure);
  if (opts.showUsernameCheckEl) {
    opts.showUsernameCheckEl.disabled = disableDisclosure;
  }
  if (opts.showPhotoCheckEl) {
    opts.showPhotoCheckEl.disabled = disableDisclosure;
  }
  if (opts.noteInputEl) {
    opts.noteInputEl.disabled = disableDisclosure;
  }
  if (opts.privateBlockedHintEl) {
    opts.privateBlockedHintEl.style.display =
      !isLegacy && selectedLevel === 'private' ? 'block' : 'none';
  }
}

export interface ConnectViewDomRefs {
  connectViewEl: HTMLElement;
  hubNavEl: HTMLElement;
  navDiscoverBtnEl: HTMLButtonElement;
  navDiscoverLabelEl: HTMLElement;
  navMatchesBtnEl: HTMLButtonElement;
  navMatchesLabelEl: HTMLElement;
  navMatchesBadgeEl: HTMLElement;
  navChatsBtnEl: HTMLButtonElement;
  navChatsLabelEl: HTMLElement;
  navChatsBadgeEl: HTMLElement;
  navAccountBtnEl: HTMLButtonElement;
  navAccountLabelEl: HTMLElement;
  hubStoryLine1El: HTMLElement;
  hubStoryLine2El: HTMLElement;
  hubContentEl: HTMLElement;
  conversasSectionEl: HTMLElement;
  connectSubtabsEl: HTMLElement;
  subtabChatsBtnEl: HTMLButtonElement;
  subtabInvitesBtnEl: HTMLButtonElement;
  chatsOnlyWrapEl: HTMLElement;
  chatsIncomingSectionEl: HTMLElement;
  chatsIncomingTitleEl: HTMLElement;
  chatsIncomingListEl: HTMLElement;
  invitesExploreWrapEl: HTMLElement;
  incomingSectionCardEl: HTMLElement;
  outgoingSectionCardEl: HTMLElement;
  requestsEmptyCardEl: HTMLElement;
  chatSearchInputEl: HTMLInputElement;
  chatsInviteShortcutBtnEl: HTMLButtonElement;
  accountSectionEl: HTMLElement;
  accountBuildVersionEl: HTMLElement;
  selfAvatarSlotEl: HTMLElement;
  accountEditDatingBtnEl: HTMLButtonElement;
  connectSelfTitleEl: HTMLElement;
  connectSelfNameEl: HTMLElement;
  connectSelfPhoneEl: HTMLElement;
  accountIdentityStatusEl: HTMLElement;
  connectChangePinBtnEl: HTMLButtonElement;
  connectPinPanelEl: HTMLElement;
  connectCurPinInput: HTMLInputElement;
  connectNextPinInput: HTMLInputElement;
  connectNextPinConfInput: HTMLInputElement;
  connectSavePinBtnEl: HTMLButtonElement;
  accountPinFeedbackEl: HTMLElement;
  accountDeleteSectionEl: HTMLElement;
  accountDeleteSectionTitleEl: HTMLElement;
  accountDeleteRowLabelEl: HTMLElement;
  accountDeleteEphemeralHintEl: HTMLElement;
  connectDeleteBtnEl: HTMLButtonElement;
  connectDeletePanelEl: HTMLElement;
  connectDeleteWarningEl: HTMLElement;
  connectDeletePinInput: HTMLInputElement;
  connectDeleteCheckbox: HTMLInputElement;
  connectDeleteCheckLabelEl: HTMLElement;
  connectDeleteSubmitBtnEl: HTMLButtonElement;
  accountDeleteFeedbackEl: HTMLElement;
  connectRefTitleEl: HTMLElement;
  connectRefPersonalLabelEl: HTMLElement;
  connectRefDescEl: HTMLElement;
  connectRefUrlEl: HTMLElement;
  connectRefStatsEl: HTMLElement;
  connectRefWhatsappLinkEl: HTMLAnchorElement;
  connectRefCopyBtnEl: HTMLButtonElement;
  directLinkBoxEl: HTMLElement;
  directLinkLabelEl: HTMLElement;
  directLinkHintEl: HTMLElement;
  directLinkUrlEl: HTMLElement;
  directLinkCopyBtnEl: HTMLButtonElement;
  connectInviteTitleEl: HTMLElement;
  pendingDirectInviteBannerEl: HTMLElement;
  pendingDirectInviteTextEl: HTMLElement;
  pendingDirectInviteBtnEl: HTMLButtonElement;
  pendingDirectInviteDismissBtnEl: HTMLButtonElement;
  inviteModeUsernameBtnEl: HTMLButtonElement;
  inviteModePhoneBtnEl: HTMLButtonElement;
  connectUsernameWrapEl: HTMLElement;
  connectUsernameInputEl: HTMLInputElement;
  connectUsernameHintEl: HTMLElement;
  connectPhoneWrapEl: HTMLElement;
  connectTargetField: PhoneInputField;
  connectTargetPreviewEl: HTMLElement;
  connectInviteBtn: HTMLButtonElement;
  connectFeedbackEl: HTMLElement;
  privacyCardEl: HTMLElement;
  privacyCardTitleEl: HTMLElement;
  privacyCardDescEl: HTMLElement;
  privacyLegacyHintEl: HTMLElement;
  privacyLevelWrappers: Record<AccountVisibilityLevel, HTMLElement>;
  privacyVisibilityRadios: Record<AccountVisibilityLevel, HTMLInputElement>;
  privacyOptionTitles: Record<AccountVisibilityLevel, HTMLElement>;
  privacyOptionDescs: Record<AccountVisibilityLevel, HTMLElement>;
  privacyDisclosureSubEl: HTMLElement;
  privacyPrivateBlockedHintEl: HTMLElement;
  privacyDisclosureTitleEl: HTMLElement;
  privacyShowUsernameCheckEl: HTMLInputElement;
  privacyShowUsernameTextEl: HTMLElement;
  privacyShowPhotoCheckEl: HTMLInputElement;
  privacyShowPhotoTextEl: HTMLElement;
  privacyNoteLabelEl: HTMLElement;
  privacyNoteInputEl: HTMLInputElement;
  privacySaveBtnEl: HTMLButtonElement;
  privacyFeedbackEl: HTMLElement;
  connectIncomingTitleEl: HTMLElement;
  incomingInvitesListEl: HTMLElement;
  incomingMediaRequestsSectionEl: HTMLElement;
  incomingMediaRequestsTitleEl: HTMLElement;
  incomingMediaRequestsListEl: HTMLElement;
  connectOutgoingTitleEl: HTMLElement;
  outgoingInvitesListEl: HTMLElement;
  connectConvTitleEl: HTMLElement;
  conversationsListEl: HTMLElement;
  accountDevicesSectionTitleEl: HTMLElement;
  devicesCardTitleEl: HTMLElement;
  devicesListEl: HTMLElement;
  devicesAddBtnEl: HTMLButtonElement;
  devicesAddLabelEl: HTMLSpanElement;
  devicesHintEl: HTMLElement;
  devicesFeedbackEl: HTMLElement;
  regBannerEl: HTMLElement;
  regBannerTitleEl: HTMLElement;
  regBannerDescEl: HTMLElement;
  regBannerActionBtnEl: HTMLButtonElement;
  regBannerDismissBtnEl: HTMLButtonElement;
  regStatusBadgeEl: HTMLElement;
  regAccountCompleteBtnEl: HTMLButtonElement;
}

export function buildConnectViewDom(opts: {
  datingRootEl: HTMLElement;
  formatBuildVersionText: () => string;
  onSetDestination: (dest: 'discover' | 'matches' | 'connections' | 'account') => void;
  onSetConnectSubtab: (tab: 'chats' | 'invites') => void;
  onOpenProfileEditor: () => void;
  onShowCompleteRegistration: () => void;
  getCurrentSession: () => UserSession | null;
  getInviteMode: () => 'username' | 'phone';
  onSetInviteMode: (mode: 'username' | 'phone') => void;
  getPendingDirectInviteUsername: () => string | null;
  onClearPendingDirectInvite: () => void;
  onSubmitDirectUsernameInvite: (username: string) => Promise<void>;
  onSendInvite?: (target: { mode: 'phone' | 'username'; value: string }) => Promise<unknown>;
  onChangeLocalPin?: (cur: string, next: string) => Promise<void>;
  onDeleteOwnAccount?: (pin: string) => Promise<void>;
  getIsDeleteConfirmPending: () => boolean;
  onRequestDeleteConfirm: () => void;
  onClearDeleteConfirm: () => void;
  onResetDeleteAccountConfirm: () => void;
  onChatSearchInput: (query: string) => void;
  getLastReferralSummary: () => ReferralMetricsSummary | null;
  onTrackReferralShare?: (code: string) => Promise<number>;
  onUpdateReferralSummary: (next: ReferralMetricsSummary) => void;
  getDirectProfileUrl: () => string | null;
  onSaveAccountPrivacy?: (privacy: Partial<UserPrivacySettings>) => Promise<unknown>;
  onRequestAddAccount?: () => void;
  onShowTemporaryNotice: (text: string) => void;
  onShowConnectFeedback: (text: string, isError?: boolean) => void;
  setInlineFeedback: (el: HTMLElement | undefined, text: string, isError?: boolean) => void;
  extractError: (err: unknown) => string;
  onRegBannerDismissed: () => void;
}): ConnectViewDomRefs {
  const connectViewEl = document.createElement('div');
  connectViewEl.id = 'ttm-connect-view';
  connectViewEl.className = 'ttm-connect-box';
  connectViewEl.style.display = 'none';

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
  connectViewEl.appendChild(ambientWrap);

  const hubNavEl = document.createElement('nav');
  hubNavEl.className = 'ttm-hub-nav';
  hubNavEl.setAttribute('aria-label', 'Talk2TM');

  const navDiscover = createHubNavButtonDom(
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
    t('nav.discover'),
    () => opts.onSetDestination('discover')
  );
  navDiscover.btn.classList.add('is-active');

  const navMatches = createHubNavButtonDom(
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    t('nav.matches'),
    () => opts.onSetDestination('matches'),
    true
  );

  const navChats = createHubNavButtonDom(
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    t('nav.chats'),
    () => opts.onSetDestination('connections'),
    true
  );

  const navAccount = createHubNavButtonDom(
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    t('nav.account'),
    () => opts.onSetDestination('account')
  );

  hubNavEl.appendChild(navDiscover.btn);
  hubNavEl.appendChild(navMatches.btn);
  hubNavEl.appendChild(navChats.btn);
  hubNavEl.appendChild(navAccount.btn);

  const storyFooter = document.createElement('div');
  storyFooter.className = 'ttm-hub-story-footer';
  const storyDivider = document.createElement('div');
  storyDivider.className = 'ttm-hub-story-divider';
  storyDivider.innerHTML =
    '<span class="ttm-hub-story-line"></span>' +
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>' +
    '<span class="ttm-hub-story-line"></span>';
  const hubStoryLine1El = document.createElement('span');
  hubStoryLine1El.className = 'ttm-hub-story-primary';
  hubStoryLine1El.textContent = t('hub.storyLine1');
  const hubStoryLine2El = document.createElement('span');
  hubStoryLine2El.className = 'ttm-hub-story-accent';
  hubStoryLine2El.textContent = t('hub.storyLine2');
  storyFooter.appendChild(storyDivider);
  storyFooter.appendChild(hubStoryLine1El);
  storyFooter.appendChild(hubStoryLine2El);
  hubNavEl.appendChild(storyFooter);

  const hubContentEl = document.createElement('div');
  hubContentEl.className = 'ttm-hub-content';

  const conversasSectionEl = document.createElement('div');
  conversasSectionEl.className = 'ttm-connect-cards-wrap ttm-conversas-wrap';
  conversasSectionEl.style.display = 'none';

  const accountSectionEl = document.createElement('div');
  accountSectionEl.className = 'ttm-connect-cards-wrap ttm-account-grid';
  accountSectionEl.style.display = 'none';

  // My Identity
  const selfCard = document.createElement('div');
  selfCard.className = 'ttm-section ttm-self-section';

  const connectSelfTitleEl = document.createElement('div');
  connectSelfTitleEl.className = 'ttm-section-head';
  connectSelfTitleEl.textContent = t('account.sectionIdentity');

  const selfRow = document.createElement('div');
  selfRow.className = 'ttm-identity-header';

  const selfAvatarSlotEl = document.createElement('div');
  selfAvatarSlotEl.className = 'ttm-self-avatar-slot';

  const selfMeta = document.createElement('div');
  selfMeta.className = 'ttm-connect-item-meta';

  const selfNameLine = document.createElement('div');
  selfNameLine.className = 'ttm-identity-name-line';

  const connectSelfNameEl = document.createElement('div');
  connectSelfNameEl.className = 'ttm-connect-self-name';
  connectSelfNameEl.textContent = '';

  const accountIdentityStatusEl = document.createElement('span');
  accountIdentityStatusEl.className = 'ttm-identity-status is-active';

  const regStatusBadgeEl = document.createElement('span');
  regStatusBadgeEl.className = 'ttm-reg-status-badge';
  regStatusBadgeEl.textContent = t('reg.statusBadgeIncomplete');
  regStatusBadgeEl.style.display = 'none';

  selfNameLine.appendChild(connectSelfNameEl);
  selfNameLine.appendChild(accountIdentityStatusEl);
  selfNameLine.appendChild(regStatusBadgeEl);

  const connectSelfPhoneEl = document.createElement('div');
  connectSelfPhoneEl.className = 'ttm-identity-meta-sub';
  connectSelfPhoneEl.textContent = '';

  selfMeta.appendChild(selfNameLine);
  selfMeta.appendChild(connectSelfPhoneEl);

  const selfActions = document.createElement('div');
  selfActions.className = 'ttm-identity-actions';

  const regAccountCompleteBtnEl = document.createElement('button');
  regAccountCompleteBtnEl.type = 'button';
  regAccountCompleteBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
  regAccountCompleteBtnEl.textContent = t('reg.accountCompleteBtn');
  regAccountCompleteBtnEl.style.display = 'none';
  regAccountCompleteBtnEl.addEventListener('click', () => {
    if (opts.getCurrentSession()) {
      opts.onShowCompleteRegistration();
    }
  });

  const accountEditDatingBtnEl = document.createElement('button');
  accountEditDatingBtnEl.type = 'button';
  accountEditDatingBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
  accountEditDatingBtnEl.textContent = t('account.myProfileBtn');
  accountEditDatingBtnEl.addEventListener('click', () => {
    opts.onSetDestination('discover');
    opts.onOpenProfileEditor();
  });

  const connectChangePinBtnEl = document.createElement('button');
  connectChangePinBtnEl.type = 'button';
  connectChangePinBtnEl.className = 'ttm-btn-mini';
  connectChangePinBtnEl.textContent = t('connect.changePinBtn');

  selfActions.appendChild(regAccountCompleteBtnEl);
  selfActions.appendChild(accountEditDatingBtnEl);
  selfActions.appendChild(connectChangePinBtnEl);
  selfRow.appendChild(selfAvatarSlotEl);
  selfRow.appendChild(selfMeta);
  selfRow.appendChild(selfActions);

  const connectPinPanelEl = document.createElement('div');
  connectPinPanelEl.className = 'ttm-inline-security-panel';
  connectPinPanelEl.style.display = 'none';

  const pinForm = document.createElement('form');
  pinForm.className = 'ttm-form';
  const connectCurPinInput = document.createElement('input');
  connectCurPinInput.type = 'password';
  connectCurPinInput.inputMode = 'numeric';
  connectCurPinInput.maxLength = 128;
  connectCurPinInput.autocomplete = 'off';
  connectCurPinInput.placeholder = t('connect.currentPinPlaceholder');
  connectCurPinInput.className = 'ttm-connect-input ttm-connect-input-phone';

  const connectNextPinInput = document.createElement('input');
  connectNextPinInput.type = 'password';
  connectNextPinInput.inputMode = 'numeric';
  connectNextPinInput.maxLength = 128;
  connectNextPinInput.autocomplete = 'off';
  connectNextPinInput.placeholder = t('connect.newPinPlaceholder');
  connectNextPinInput.className = 'ttm-connect-input ttm-connect-input-phone';

  const connectNextPinConfInput = document.createElement('input');
  connectNextPinConfInput.type = 'password';
  connectNextPinConfInput.inputMode = 'numeric';
  connectNextPinConfInput.maxLength = 128;
  connectNextPinConfInput.autocomplete = 'off';
  connectNextPinConfInput.placeholder = t('connect.confirmNewPinPlaceholder');
  connectNextPinConfInput.className = 'ttm-connect-input ttm-connect-input-phone';

  const connectSavePinBtnEl = document.createElement('button');
  connectSavePinBtnEl.type = 'submit';
  connectSavePinBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
  connectSavePinBtnEl.textContent = t('connect.savePinBtn');

  const accountPinFeedbackEl = document.createElement('div');
  accountPinFeedbackEl.className = 'ttm-connect-feedback';

  pinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    opts.setInlineFeedback(accountPinFeedbackEl, '');
    const cur = connectCurPinInput.value.trim();
    const next = connectNextPinInput.value.trim();
    const conf = connectNextPinConfInput.value.trim();
    if (!/^\d{6,}$/.test(cur) || !/^\d{6,}$/.test(next)) {
      const msg = t('onboarding.errPinFormat');
      opts.setInlineFeedback(accountPinFeedbackEl, msg, true);
      opts.onShowConnectFeedback(msg, true);
      return;
    }
    if (next !== conf) {
      const msg = t('connect.errPinMismatch');
      opts.setInlineFeedback(accountPinFeedbackEl, msg, true);
      opts.onShowConnectFeedback(msg, true);
      return;
    }
    if (!opts.onChangeLocalPin) return;
    connectSavePinBtnEl.disabled = true;
    try {
      await opts.onChangeLocalPin(cur, next);
      connectCurPinInput.value = '';
      connectNextPinInput.value = '';
      connectNextPinConfInput.value = '';
      connectPinPanelEl.style.display = 'none';
      const okMsg = t('connect.pinChanged');
      opts.onShowTemporaryNotice(okMsg);
      opts.onShowConnectFeedback(okMsg);
    } catch (err) {
      const errMsg = opts.extractError(err);
      opts.setInlineFeedback(accountPinFeedbackEl, errMsg, true);
      opts.onShowConnectFeedback(errMsg, true);
    } finally {
      connectSavePinBtnEl.disabled = false;
    }
  });

  pinForm.appendChild(connectCurPinInput);
  pinForm.appendChild(connectNextPinInput);
  pinForm.appendChild(connectNextPinConfInput);
  pinForm.appendChild(connectSavePinBtnEl);
  pinForm.appendChild(accountPinFeedbackEl);
  connectPinPanelEl.appendChild(pinForm);

  selfCard.appendChild(connectSelfTitleEl);
  selfCard.appendChild(selfRow);
  selfCard.appendChild(connectPinPanelEl);

  // Account Management (Delete Account)
  const accountDeleteSectionEl = document.createElement('div');
  accountDeleteSectionEl.className = 'ttm-section ttm-account-danger-section';

  const accountDeleteSectionTitleEl = document.createElement('div');
  accountDeleteSectionTitleEl.className = 'ttm-section-head';
  accountDeleteSectionTitleEl.textContent = t('account.sectionManagement');

  const dangerActionRow = document.createElement('div');
  dangerActionRow.className = 'ttm-danger-action-row';

  const accountDeleteRowLabelEl = document.createElement('div');
  accountDeleteRowLabelEl.className = 'ttm-field-hint ttm-danger-row-desc';
  accountDeleteRowLabelEl.textContent = t('safety.deleteAccountTitle');

  const connectDeleteBtnEl = document.createElement('button');
  connectDeleteBtnEl.type = 'button';
  connectDeleteBtnEl.className = 'ttm-btn-mini ttm-btn-mini-danger';
  connectDeleteBtnEl.textContent = t('safety.deleteAccountBtn');
  connectDeleteBtnEl.title = t('safety.deleteAccountTitle');

  dangerActionRow.appendChild(accountDeleteRowLabelEl);
  dangerActionRow.appendChild(connectDeleteBtnEl);

  const accountDeleteEphemeralHintEl = document.createElement('div');
  accountDeleteEphemeralHintEl.className = 'ttm-field-hint';
  accountDeleteEphemeralHintEl.textContent = t('account.ephemeralManagementHint');
  accountDeleteEphemeralHintEl.style.display = 'none';

  const connectDeletePanelEl = document.createElement('div');
  connectDeletePanelEl.className = 'ttm-inline-security-panel ttm-danger-panel';
  connectDeletePanelEl.style.display = 'none';

  const connectDeleteWarningEl = document.createElement('div');
  connectDeleteWarningEl.className = 'ttm-field-hint ttm-danger-hint';
  connectDeleteWarningEl.textContent = t('safety.deleteAccountWarning');

  const deleteForm = document.createElement('form');
  deleteForm.className = 'ttm-form';

  const connectDeletePinInput = document.createElement('input');
  connectDeletePinInput.type = 'password';
  connectDeletePinInput.inputMode = 'numeric';
  connectDeletePinInput.maxLength = 128;
  connectDeletePinInput.autocomplete = 'off';
  connectDeletePinInput.placeholder = t('safety.deleteAccountPinPlaceholder');
  connectDeletePinInput.className = 'ttm-connect-input ttm-connect-input-phone';

  const deleteCheckRow = document.createElement('label');
  deleteCheckRow.className = 'ttm-privacy-check-row';
  const connectDeleteCheckbox = document.createElement('input');
  connectDeleteCheckbox.type = 'checkbox';
  const connectDeleteCheckLabelEl = document.createElement('span');
  connectDeleteCheckLabelEl.textContent = t('safety.deleteAccountCheckLabel');
  deleteCheckRow.appendChild(connectDeleteCheckbox);
  deleteCheckRow.appendChild(connectDeleteCheckLabelEl);

  const connectDeleteSubmitBtnEl = document.createElement('button');
  connectDeleteSubmitBtnEl.type = 'submit';
  connectDeleteSubmitBtnEl.className = 'ttm-btn-mini ttm-btn-mini-danger';
  connectDeleteSubmitBtnEl.textContent = t('safety.deleteAccountSubmitBtn');

  const accountDeleteFeedbackEl = document.createElement('div');
  accountDeleteFeedbackEl.className = 'ttm-connect-feedback';

  deleteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    opts.setInlineFeedback(accountDeleteFeedbackEl, '');
    const pin = connectDeletePinInput.value.trim();
    if (!/^\d{6,}$/.test(pin)) {
      const msg = t('connect.enterCurrentPin');
      opts.setInlineFeedback(accountDeleteFeedbackEl, msg, true);
      opts.onShowConnectFeedback(msg, true);
      return;
    }
    if (!connectDeleteCheckbox.checked) {
      const msg = t('safety.deleteAccountCheckRequired');
      opts.setInlineFeedback(accountDeleteFeedbackEl, msg, true);
      opts.onShowConnectFeedback(msg, true);
      return;
    }
    if (!opts.getIsDeleteConfirmPending()) {
      opts.onRequestDeleteConfirm();
      return;
    }
    opts.onClearDeleteConfirm();
    if (!opts.onDeleteOwnAccount) return;
    connectDeleteSubmitBtnEl.disabled = true;
    connectDeleteSubmitBtnEl.textContent = t('safety.deleteAccountSubmittingBtn');
    try {
      await opts.onDeleteOwnAccount(pin);
      connectDeletePinInput.value = '';
      connectDeleteCheckbox.checked = false;
    } catch (err) {
      const errMsg = opts.extractError(err);
      opts.setInlineFeedback(accountDeleteFeedbackEl, errMsg, true);
      opts.onShowConnectFeedback(errMsg, true);
    } finally {
      connectDeleteSubmitBtnEl.disabled = false;
      connectDeleteSubmitBtnEl.textContent = t('safety.deleteAccountSubmitBtn');
    }
  });

  deleteForm.appendChild(connectDeletePinInput);
  deleteForm.appendChild(deleteCheckRow);
  deleteForm.appendChild(connectDeleteSubmitBtnEl);
  deleteForm.appendChild(accountDeleteFeedbackEl);
  connectDeletePanelEl.appendChild(connectDeleteWarningEl);
  connectDeletePanelEl.appendChild(deleteForm);

  connectChangePinBtnEl.addEventListener('click', () => {
    const visible = connectPinPanelEl.style.display === 'flex';
    connectPinPanelEl.style.display = visible ? 'none' : 'flex';
    opts.setInlineFeedback(accountPinFeedbackEl, '');
    connectDeletePanelEl.style.display = 'none';
    opts.onResetDeleteAccountConfirm();
  });

  connectDeleteBtnEl.addEventListener('click', () => {
    const visible = connectDeletePanelEl.style.display === 'flex';
    connectDeletePanelEl.style.display = visible ? 'none' : 'flex';
    opts.setInlineFeedback(accountDeleteFeedbackEl, '');
    connectPinPanelEl.style.display = 'none';
    if (visible) {
      opts.onResetDeleteAccountConfirm();
    }
  });

  accountDeleteSectionEl.appendChild(accountDeleteSectionTitleEl);
  accountDeleteSectionEl.appendChild(dangerActionRow);
  accountDeleteSectionEl.appendChild(accountDeleteEphemeralHintEl);
  accountDeleteSectionEl.appendChild(connectDeletePanelEl);

  // Invite Card
  const inviteCard = document.createElement('div');
  inviteCard.className = 'ttm-panel-card ttm-invite-card';

  const connectInviteTitleEl = document.createElement('div');
  connectInviteTitleEl.className = 'ttm-section-head';
  connectInviteTitleEl.textContent = t('connect.inviteTitle');

  const pendingDirectInviteBannerEl = document.createElement('div');
  pendingDirectInviteBannerEl.className = 'ttm-pending-direct-banner';
  pendingDirectInviteBannerEl.style.display = 'none';

  const pendingDirectInviteTextEl = document.createElement('span');
  pendingDirectInviteTextEl.className = 'ttm-pending-direct-text';

  const pendingDirectActions = document.createElement('div');
  pendingDirectActions.className = 'ttm-pending-direct-actions';

  const pendingDirectInviteBtnEl = document.createElement('button');
  pendingDirectInviteBtnEl.type = 'button';
  pendingDirectInviteBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
  pendingDirectInviteBtnEl.textContent = t('connect.inviteBtn');
  pendingDirectInviteBtnEl.addEventListener('click', () => {
    const pendingUser = opts.getPendingDirectInviteUsername();
    if (!pendingUser) return;
    void opts.onSubmitDirectUsernameInvite(pendingUser);
  });

  const pendingDirectInviteDismissBtnEl = document.createElement('button');
  pendingDirectInviteDismissBtnEl.type = 'button';
  pendingDirectInviteDismissBtnEl.className = 'ttm-btn-mini';
  pendingDirectInviteDismissBtnEl.textContent = '×';
  pendingDirectInviteDismissBtnEl.setAttribute('aria-label', t('common.close'));
  pendingDirectInviteDismissBtnEl.addEventListener('click', () => {
    opts.onClearPendingDirectInvite();
  });

  pendingDirectActions.appendChild(pendingDirectInviteBtnEl);
  pendingDirectActions.appendChild(pendingDirectInviteDismissBtnEl);
  pendingDirectInviteBannerEl.appendChild(pendingDirectInviteTextEl);
  pendingDirectInviteBannerEl.appendChild(pendingDirectActions);

  const inviteModeTabs = document.createElement('div');
  inviteModeTabs.className = 'ttm-segmented-tabs';

  const inviteModeUsernameBtnEl = document.createElement('button');
  inviteModeUsernameBtnEl.type = 'button';
  inviteModeUsernameBtnEl.className = 'ttm-segmented-btn is-active';
  inviteModeUsernameBtnEl.textContent = t('connect.inviteModeUsername');
  inviteModeUsernameBtnEl.addEventListener('click', () => {
    opts.onSetInviteMode('username');
  });

  const inviteModePhoneBtnEl = document.createElement('button');
  inviteModePhoneBtnEl.type = 'button';
  inviteModePhoneBtnEl.className = 'ttm-segmented-btn';
  inviteModePhoneBtnEl.textContent = t('connect.inviteModePhone');
  inviteModePhoneBtnEl.addEventListener('click', () => {
    opts.onSetInviteMode('phone');
  });

  inviteModeTabs.appendChild(inviteModeUsernameBtnEl);
  inviteModeTabs.appendChild(inviteModePhoneBtnEl);

  const inviteForm = document.createElement('form');
  inviteForm.className = 'ttm-connect-form';

  const connectUsernameWrapEl = document.createElement('div');
  connectUsernameWrapEl.className = 'ttm-connect-mode-wrap';

  const connectUsernameInputEl = document.createElement('input');
  connectUsernameInputEl.type = 'text';
  connectUsernameInputEl.className = 'ttm-connect-input ttm-connect-input-username';
  connectUsernameInputEl.placeholder = t('connect.inviteUsernamePlaceholder');
  connectUsernameInputEl.maxLength = 26;
  connectUsernameInputEl.autocapitalize = 'none';
  connectUsernameInputEl.autocomplete = 'off';
  connectUsernameWrapEl.appendChild(connectUsernameInputEl);

  const connectUsernameHintEl = document.createElement('div');
  connectUsernameHintEl.className = 'ttm-field-hint';
  connectUsernameHintEl.textContent = t('connect.inviteUsernameHint');

  const connectPhoneWrapEl = document.createElement('div');
  connectPhoneWrapEl.className = 'ttm-connect-mode-wrap';
  connectPhoneWrapEl.style.display = 'none';

  const connectTargetPreviewEl = document.createElement('div');
  connectTargetPreviewEl.className = 'ttm-field-hint';
  connectTargetPreviewEl.style.display = 'none';

  const connectTargetField = createPhoneInputField({
    variant: 'compact',
    placeholder: t('connect.inviteTargetPlaceholder'),
    autocomplete: 'tel',
    onChange: (raw, res, country) => {
      updatePhonePreviewDom(raw, res, country, connectTargetPreviewEl, 'connect');
    },
  });
  updatePhonePreviewDom(
    '',
    { valid: false },
    connectTargetField.getCountry(),
    connectTargetPreviewEl,
    'connect'
  );
  connectPhoneWrapEl.appendChild(connectTargetField.wrapper);

  const connectInviteBtn = document.createElement('button');
  connectInviteBtn.type = 'submit';
  connectInviteBtn.className = 'ttm-btn ttm-btn-primary';
  connectInviteBtn.textContent = t('connect.inviteBtn');

  const connectFeedbackEl = document.createElement('div');
  connectFeedbackEl.className = 'ttm-connect-feedback';

  inviteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!opts.onSendInvite) return;
    if (opts.getInviteMode() === 'username') {
      const rawUser = connectUsernameInputEl.value.trim();
      if (!rawUser || rawUser === '@') {
        opts.onShowConnectFeedback(t('connect.inviteEnterUsername'), true);
        return;
      }
      connectInviteBtn.disabled = true;
      connectInviteBtn.textContent = t('connect.invitingBtn');
      opts.onShowConnectFeedback('');
      try {
        await opts.onSendInvite({ mode: 'username', value: rawUser });
        connectUsernameInputEl.value = '';
      } catch (err) {
        opts.onShowConnectFeedback(opts.extractError(err), true);
      } finally {
        connectInviteBtn.disabled = false;
        connectInviteBtn.textContent = t('connect.inviteBtn');
      }
      return;
    }

    const rawPhone = connectTargetField.getValue();
    if (!rawPhone) {
      opts.onShowConnectFeedback(t('connect.inviteEnterPhone'), true);
      return;
    }
    const phoneCheck = connectTargetField.validate();
    if (!phoneCheck.valid || !phoneCheck.e164) {
      opts.onShowConnectFeedback(phoneCheck.error || t('onboarding.errPhoneInvalid'), true);
      return;
    }
    connectInviteBtn.disabled = true;
    connectInviteBtn.textContent = t('connect.invitingBtn');
    opts.onShowConnectFeedback('');
    try {
      await opts.onSendInvite({ mode: 'phone', value: phoneCheck.e164 });
      connectTargetField.reset();
    } catch (err) {
      opts.onShowConnectFeedback(opts.extractError(err), true);
    } finally {
      connectInviteBtn.disabled = false;
      connectInviteBtn.textContent = t('connect.inviteBtn');
    }
  });

  inviteForm.appendChild(connectUsernameWrapEl);
  inviteForm.appendChild(connectPhoneWrapEl);
  inviteForm.appendChild(connectInviteBtn);
  inviteCard.appendChild(connectInviteTitleEl);
  inviteCard.appendChild(pendingDirectInviteBannerEl);
  inviteCard.appendChild(inviteModeTabs);
  inviteCard.appendChild(inviteForm);
  inviteCard.appendChild(connectUsernameHintEl);
  inviteCard.appendChild(connectTargetPreviewEl);
  inviteCard.appendChild(connectFeedbackEl);

  // Incoming Invites Card
  const incomingSectionCardEl = document.createElement('div');
  incomingSectionCardEl.className = 'ttm-section ttm-requests-section';
  const connectIncomingTitleEl = document.createElement('div');
  connectIncomingTitleEl.className = 'ttm-section-head';
  connectIncomingTitleEl.textContent = t('connect.incomingTitle');
  const incomingInvitesListEl = document.createElement('div');
  incomingInvitesListEl.className = 'ttm-connect-list';
  incomingSectionCardEl.appendChild(connectIncomingTitleEl);
  incomingSectionCardEl.appendChild(incomingInvitesListEl);

  // Outgoing Invites Card
  const outgoingSectionCardEl = document.createElement('div');
  outgoingSectionCardEl.className = 'ttm-section ttm-requests-section';
  const connectOutgoingTitleEl = document.createElement('div');
  connectOutgoingTitleEl.className = 'ttm-section-head';
  connectOutgoingTitleEl.textContent = t('connect.outgoingTitle');
  const outgoingInvitesListEl = document.createElement('div');
  outgoingInvitesListEl.className = 'ttm-connect-list';
  outgoingSectionCardEl.appendChild(connectOutgoingTitleEl);
  outgoingSectionCardEl.appendChild(outgoingInvitesListEl);

  // Active Conversations Card
  const convCard = document.createElement('div');
  convCard.className = 'ttm-section ttm-chats-section';

  const convHeadRow = document.createElement('div');
  convHeadRow.className = 'ttm-chats-head-row';
  const connectConvTitleEl = document.createElement('div');
  connectConvTitleEl.className = 'ttm-section-head';
  connectConvTitleEl.textContent = t('connect.conversationsTitle');

  const chatsInviteShortcutBtnEl = document.createElement('button');
  chatsInviteShortcutBtnEl.type = 'button';
  chatsInviteShortcutBtnEl.className = 'ttm-btn-mini ttm-chats-invite-shortcut';
  chatsInviteShortcutBtnEl.textContent = t('connect.newInviteBtn');
  chatsInviteShortcutBtnEl.addEventListener('click', () => {
    opts.onSetConnectSubtab('invites');
    setTimeout(() => connectUsernameInputEl?.focus(), 60);
  });

  convHeadRow.appendChild(connectConvTitleEl);
  convHeadRow.appendChild(chatsInviteShortcutBtnEl);

  const searchWrap = document.createElement('div');
  searchWrap.className = 'ttm-chats-search-wrap';
  const chatSearchInputEl = document.createElement('input');
  chatSearchInputEl.type = 'search';
  chatSearchInputEl.className = 'ttm-connect-input ttm-chats-search-input';
  chatSearchInputEl.placeholder = t('connect.searchChatsPlaceholder');
  chatSearchInputEl.autocomplete = 'off';
  chatSearchInputEl.addEventListener('input', () => {
    opts.onChatSearchInput(chatSearchInputEl.value);
  });
  searchWrap.appendChild(chatSearchInputEl);

  const conversationsListEl = document.createElement('div');
  conversationsListEl.className = 'ttm-connect-list ttm-chats-list';
  convCard.appendChild(convHeadRow);
  convCard.appendChild(searchWrap);
  convCard.appendChild(conversationsListEl);

  // Invite & Referrals Card
  const refCard = document.createElement('div');
  refCard.className = 'ttm-section ttm-referral-card';

  const connectRefTitleEl = document.createElement('div');
  connectRefTitleEl.className = 'ttm-section-head';
  connectRefTitleEl.textContent = t('account.sectionInviteReferrals');

  const personalSubblock = document.createElement('div');
  personalSubblock.className = 'ttm-invite-subblock';

  const personalHeadRow = document.createElement('div');
  personalHeadRow.className = 'ttm-invite-subhead';

  const connectRefPersonalLabelEl = document.createElement('div');
  connectRefPersonalLabelEl.className = 'ttm-invite-sublabel';
  connectRefPersonalLabelEl.textContent = t('account.personalReferralLabel');

  const connectRefStatsEl = document.createElement('div');
  connectRefStatsEl.className = 'ttm-referral-stats';
  connectRefStatsEl.textContent = t('referral.statsLine', {
    shared: 0,
    converted: 0,
    rate: 0,
  });

  personalHeadRow.appendChild(connectRefPersonalLabelEl);
  personalHeadRow.appendChild(connectRefStatsEl);

  const connectRefDescEl = document.createElement('div');
  connectRefDescEl.className = 'ttm-field-hint';
  connectRefDescEl.textContent = t('referral.cardDesc');

  const personalCopyRow = document.createElement('div');
  personalCopyRow.className = 'ttm-link-copy-row';

  const connectRefUrlEl = document.createElement('div');
  connectRefUrlEl.className = 'ttm-referral-url';
  connectRefUrlEl.textContent = '—';

  const trackReferralClick = () => {
    const summary = opts.getLastReferralSummary();
    const code = summary?.referralCode;
    if (code && opts.onTrackReferralShare) {
      void opts
        .onTrackReferralShare(code)
        .then((nextShared) => {
          const cur = opts.getLastReferralSummary();
          if (cur) {
            opts.onUpdateReferralSummary({
              ...cur,
              invitesSharedCount: nextShared,
            });
          }
        })
        .catch(() => {});
    }
  };

  const connectRefCopyBtnEl = document.createElement('button');
  connectRefCopyBtnEl.type = 'button';
  connectRefCopyBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-link-copy-btn';
  connectRefCopyBtnEl.textContent = t('referral.copyLinkBtn');
  connectRefCopyBtnEl.addEventListener('click', async () => {
    const url = opts.getLastReferralSummary()?.inviteUrl;
    if (!url) return;
    await navigator.clipboard?.writeText(url).catch(() => {});
    opts.onShowTemporaryNotice(t('referral.linkCopied'));
    opts.onShowConnectFeedback(t('referral.linkCopied'));
    trackReferralClick();
  });

  personalCopyRow.appendChild(connectRefUrlEl);
  personalCopyRow.appendChild(connectRefCopyBtnEl);

  const refActionsRow = document.createElement('div');
  refActionsRow.className = 'ttm-referral-actions';

  const connectRefWhatsappLinkEl = document.createElement('a');
  connectRefWhatsappLinkEl.className = 'ttm-btn ttm-btn-whatsapp';
  connectRefWhatsappLinkEl.target = '_blank';
  connectRefWhatsappLinkEl.rel = 'noopener noreferrer';
  connectRefWhatsappLinkEl.href = 'https://wa.me/';
  connectRefWhatsappLinkEl.textContent = t('referral.whatsappBtn');
  connectRefWhatsappLinkEl.addEventListener('click', trackReferralClick);

  refActionsRow.appendChild(connectRefWhatsappLinkEl);

  personalSubblock.appendChild(personalHeadRow);
  personalSubblock.appendChild(connectRefDescEl);
  personalSubblock.appendChild(personalCopyRow);
  personalSubblock.appendChild(refActionsRow);

  const directLinkBoxEl = document.createElement('div');
  directLinkBoxEl.className = 'ttm-invite-subblock ttm-direct-link-box';
  directLinkBoxEl.style.display = 'none';

  const directLinkLabelEl = document.createElement('div');
  directLinkLabelEl.className = 'ttm-invite-sublabel';
  directLinkLabelEl.textContent = t('privacy.directLinkLabel');

  const directLinkHintEl = document.createElement('div');
  directLinkHintEl.className = 'ttm-field-hint';
  directLinkHintEl.textContent = t('account.directLinkHint');

  const directCopyRow = document.createElement('div');
  directCopyRow.className = 'ttm-link-copy-row';

  const directLinkUrlEl = document.createElement('div');
  directLinkUrlEl.className = 'ttm-referral-url';
  directLinkUrlEl.textContent = '—';

  const directLinkCopyBtnEl = document.createElement('button');
  directLinkCopyBtnEl.type = 'button';
  directLinkCopyBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-link-copy-btn';
  directLinkCopyBtnEl.textContent = t('privacy.copyDirectLinkBtn');
  directLinkCopyBtnEl.addEventListener('click', async () => {
    const url = opts.getDirectProfileUrl();
    if (!url) return;
    await navigator.clipboard?.writeText(url).catch(() => {});
    opts.onShowTemporaryNotice(t('privacy.directLinkCopied'));
  });

  directCopyRow.appendChild(directLinkUrlEl);
  directCopyRow.appendChild(directLinkCopyBtnEl);

  directLinkBoxEl.appendChild(directLinkLabelEl);
  directLinkBoxEl.appendChild(directLinkHintEl);
  directLinkBoxEl.appendChild(directCopyRow);

  refCard.appendChild(connectRefTitleEl);
  refCard.appendChild(personalSubblock);
  refCard.appendChild(directLinkBoxEl);

  // Privacy & Discovery Card
  const privacyCardEl = document.createElement('div');
  privacyCardEl.className = 'ttm-section ttm-privacy-card';

  const privacyCardTitleEl = document.createElement('div');
  privacyCardTitleEl.className = 'ttm-section-head';
  privacyCardTitleEl.textContent = t('account.sectionPrivacy');

  const privacyCardDescEl = document.createElement('div');
  privacyCardDescEl.className = 'ttm-field-hint';
  privacyCardDescEl.textContent = t('privacy.cardDesc');

  const privacyLegacyHintEl = document.createElement('div');
  privacyLegacyHintEl.className = 'ttm-field-hint ttm-privacy-legacy-hint';
  privacyLegacyHintEl.textContent = t('privacy.legacyLockedHint');
  privacyLegacyHintEl.style.display = 'none';

  const privacyForm = document.createElement('form');
  privacyForm.className = 'ttm-privacy-form';

  const optionsWrap = document.createElement('div');
  optionsWrap.className = 'ttm-privacy-options';

  const privacyLevelWrappers = {} as Record<AccountVisibilityLevel, HTMLElement>;
  const privacyVisibilityRadios = {} as Record<AccountVisibilityLevel, HTMLInputElement>;
  const privacyOptionTitles = {} as Record<AccountVisibilityLevel, HTMLElement>;
  const privacyOptionDescs = {} as Record<AccountVisibilityLevel, HTMLElement>;

  const privacyDisclosureSubEl = document.createElement('div');
  privacyDisclosureSubEl.className = 'ttm-privacy-disclosure-sub';

  const privacyDisclosureTitleEl = document.createElement('div');
  privacyDisclosureTitleEl.className = 'ttm-privacy-subhead';
  privacyDisclosureTitleEl.textContent = t('privacy.disclosureTitle');

  const privacyPrivateBlockedHintEl = document.createElement('div');
  privacyPrivateBlockedHintEl.className = 'ttm-field-hint ttm-privacy-blocked-hint';
  privacyPrivateBlockedHintEl.textContent = t('account.privateBlockedDisclosure');
  privacyPrivateBlockedHintEl.style.display = 'none';

  const disclosureChecks = document.createElement('div');
  disclosureChecks.className = 'ttm-privacy-checks';

  const showUserRow = document.createElement('label');
  showUserRow.className = 'ttm-privacy-check-row';
  const privacyShowUsernameCheckEl = document.createElement('input');
  privacyShowUsernameCheckEl.type = 'checkbox';
  privacyShowUsernameCheckEl.checked = true;
  const privacyShowUsernameTextEl = document.createElement('span');
  privacyShowUsernameTextEl.textContent = t('privacy.showUsernameLabel');
  showUserRow.appendChild(privacyShowUsernameCheckEl);
  showUserRow.appendChild(privacyShowUsernameTextEl);

  const showPhotoRow = document.createElement('label');
  showPhotoRow.className = 'ttm-privacy-check-row';
  const privacyShowPhotoCheckEl = document.createElement('input');
  privacyShowPhotoCheckEl.type = 'checkbox';
  privacyShowPhotoCheckEl.checked = false;
  const privacyShowPhotoTextEl = document.createElement('span');
  privacyShowPhotoTextEl.textContent = t('privacy.showPhotoLabel');
  showPhotoRow.appendChild(privacyShowPhotoCheckEl);
  showPhotoRow.appendChild(privacyShowPhotoTextEl);

  disclosureChecks.appendChild(showUserRow);
  disclosureChecks.appendChild(showPhotoRow);

  const noteGroup = document.createElement('div');
  noteGroup.className = 'ttm-dating-field';

  const privacyNoteLabelEl = document.createElement('label');
  privacyNoteLabelEl.className = 'ttm-field-hint';
  privacyNoteLabelEl.textContent = t('privacy.publicNoteLabel');

  const privacyNoteInputEl = document.createElement('input');
  privacyNoteInputEl.type = 'text';
  privacyNoteInputEl.className = 'ttm-connect-input ttm-privacy-note-input';
  privacyNoteInputEl.maxLength = PUBLIC_NOTE_MAX_LENGTH;
  privacyNoteInputEl.placeholder = t('privacy.publicNotePlaceholder');

  noteGroup.appendChild(privacyNoteLabelEl);
  noteGroup.appendChild(privacyNoteInputEl);

  privacyDisclosureSubEl.appendChild(privacyDisclosureTitleEl);
  privacyDisclosureSubEl.appendChild(privacyPrivateBlockedHintEl);
  privacyDisclosureSubEl.appendChild(disclosureChecks);
  privacyDisclosureSubEl.appendChild(noteGroup);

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

  const syncDisclosure = () =>
    syncPrivacyDisclosurePlacementDom({
      disclosureSubEl: privacyDisclosureSubEl,
      levelWrappers: privacyLevelWrappers,
      visibilityRadios: privacyVisibilityRadios,
      showUsernameCheckEl: privacyShowUsernameCheckEl,
      showPhotoCheckEl: privacyShowPhotoCheckEl,
      noteInputEl: privacyNoteInputEl,
      privateBlockedHintEl: privacyPrivateBlockedHintEl,
    });

  for (const item of levels) {
    const levelWrap = document.createElement('div');
    levelWrap.className = 'ttm-privacy-level-item';
    privacyLevelWrappers[item.level] = levelWrap;

    const optLabel = document.createElement('label');
    optLabel.className = 'ttm-privacy-option';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'ttm-account-visibility';
    radio.value = item.level;
    radio.checked = item.level === 'public';
    radio.addEventListener('change', syncDisclosure);
    privacyVisibilityRadios[item.level] = radio;

    const body = document.createElement('div');
    body.className = 'ttm-privacy-option-body';

    const optTitle = document.createElement('div');
    optTitle.className = 'ttm-privacy-option-title';
    optTitle.textContent = t(item.titleKey);
    privacyOptionTitles[item.level] = optTitle;

    const optDesc = document.createElement('div');
    optDesc.className = 'ttm-privacy-option-desc';
    optDesc.textContent = t(item.descKey);
    privacyOptionDescs[item.level] = optDesc;

    body.appendChild(optTitle);
    body.appendChild(optDesc);
    optLabel.appendChild(radio);
    optLabel.appendChild(body);
    levelWrap.appendChild(optLabel);
    optionsWrap.appendChild(levelWrap);
  }

  syncDisclosure();

  const privacySaveBtnEl = document.createElement('button');
  privacySaveBtnEl.type = 'submit';
  privacySaveBtnEl.className = 'ttm-btn ttm-btn-primary';
  privacySaveBtnEl.textContent = t('privacy.saveBtn');

  const privacyFeedbackEl = document.createElement('div');
  privacyFeedbackEl.className = 'ttm-connect-feedback';

  privacyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!opts.onSaveAccountPrivacy) return;
    const selectedVis: AccountVisibilityLevel = privacyVisibilityRadios.private.checked
      ? 'private'
      : privacyVisibilityRadios.username.checked
        ? 'username'
        : 'public';
    privacyFeedbackEl.textContent = '';
    privacyFeedbackEl.classList.remove('is-error');
    privacySaveBtnEl.disabled = true;
    privacySaveBtnEl.textContent = t('privacy.savingBtn');
    try {
      await opts.onSaveAccountPrivacy({
        visibility: selectedVis,
        showUsername: privacyShowUsernameCheckEl.checked,
        showPhoto: privacyShowPhotoCheckEl.checked,
        publicNote: privacyNoteInputEl.value,
      });
      privacySaveBtnEl.classList.remove('is-dirty');
      privacyFeedbackEl.textContent = t('privacy.savedNotice');
      opts.onShowTemporaryNotice(t('privacy.savedNotice'));
    } catch (err) {
      privacyFeedbackEl.textContent = opts.extractError(err);
      privacyFeedbackEl.classList.add('is-error');
    } finally {
      privacySaveBtnEl.disabled = false;
      privacySaveBtnEl.textContent = t('privacy.saveBtn');
    }
  });

  privacyForm.addEventListener('input', () => {
    privacySaveBtnEl.classList.add('is-dirty');
  });
  privacyForm.addEventListener('change', () => {
    privacySaveBtnEl.classList.add('is-dirty');
  });

  privacyForm.appendChild(optionsWrap);
  privacyForm.appendChild(privacySaveBtnEl);
  privacyForm.appendChild(privacyFeedbackEl);

  privacyCardEl.appendChild(privacyCardTitleEl);
  privacyCardEl.appendChild(privacyCardDescEl);
  privacyCardEl.appendChild(privacyLegacyHintEl);
  privacyCardEl.appendChild(privacyForm);

  // My Devices Card
  const devicesCard = document.createElement('div');
  devicesCard.className = 'ttm-section ttm-devices-card';

  const accountDevicesSectionTitleEl = document.createElement('div');
  accountDevicesSectionTitleEl.className = 'ttm-section-head';
  accountDevicesSectionTitleEl.textContent = t('account.sectionDevices');

  const devicesCardTitleEl = document.createElement('div');
  devicesCardTitleEl.className = 'ttm-devices-sublabel';
  devicesCardTitleEl.textContent = t('devices.title');

  const devicesListEl = document.createElement('div');
  devicesListEl.className = 'ttm-devices-list';

  const devicesAddBtnEl = document.createElement('button');
  devicesAddBtnEl.type = 'button';
  devicesAddBtnEl.className = 'ttm-devices-add-btn';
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
  const devicesAddLabelEl = document.createElement('span');
  devicesAddLabelEl.textContent = t('devices.addAccountBtn');
  devicesAddBtnEl.appendChild(addIconSvg);
  devicesAddBtnEl.appendChild(devicesAddLabelEl);
  devicesAddBtnEl.addEventListener('click', () => {
    opts.onRequestAddAccount?.();
  });

  const devicesHintEl = document.createElement('div');
  devicesHintEl.className = 'ttm-field-hint ttm-devices-hint';
  devicesHintEl.textContent = t('devices.cloudSafeHint');

  const devicesFeedbackEl = document.createElement('div');
  devicesFeedbackEl.className = 'ttm-connect-feedback';

  devicesCard.appendChild(accountDevicesSectionTitleEl);
  devicesCard.appendChild(devicesCardTitleEl);
  devicesCard.appendChild(devicesListEl);
  devicesCard.appendChild(devicesAddBtnEl);
  devicesCard.appendChild(devicesHintEl);
  devicesCard.appendChild(devicesFeedbackEl);

  const accountBuildVersionEl = document.createElement('div');
  accountBuildVersionEl.id = 'ttm-account-build-version';
  accountBuildVersionEl.className = 'ttm-build-version-footer';
  accountBuildVersionEl.textContent = opts.formatBuildVersionText();

  const accountColLeft = document.createElement('div');
  accountColLeft.className = 'ttm-account-col';
  accountColLeft.appendChild(selfCard);
  accountColLeft.appendChild(privacyCardEl);

  const accountColRight = document.createElement('div');
  accountColRight.className = 'ttm-account-col';
  accountColRight.appendChild(refCard);
  accountColRight.appendChild(devicesCard);
  accountColRight.appendChild(accountDeleteSectionEl);
  accountColRight.appendChild(accountBuildVersionEl);

  accountSectionEl.appendChild(accountColLeft);
  accountSectionEl.appendChild(accountColRight);

  // Connect Subtabs (Chats vs Invites)
  const connectSubtabsEl = document.createElement('div');
  connectSubtabsEl.className = 'ttm-segmented-tabs ttm-connect-subtabs';

  const subtabChatsBtnEl = document.createElement('button');
  subtabChatsBtnEl.type = 'button';
  subtabChatsBtnEl.id = 'ttm-subtab-chats';
  subtabChatsBtnEl.className = 'ttm-segmented-btn is-active';
  subtabChatsBtnEl.textContent = t('connect.subtabChats');
  subtabChatsBtnEl.addEventListener('click', () => {
    opts.onSetConnectSubtab('chats');
  });

  const subtabInvitesBtnEl = document.createElement('button');
  subtabInvitesBtnEl.type = 'button';
  subtabInvitesBtnEl.id = 'ttm-subtab-invites';
  subtabInvitesBtnEl.className = 'ttm-segmented-btn';
  subtabInvitesBtnEl.textContent = t('connect.subtabInvites');
  subtabInvitesBtnEl.addEventListener('click', () => {
    opts.onSetConnectSubtab('invites');
  });

  connectSubtabsEl.appendChild(subtabChatsBtnEl);
  connectSubtabsEl.appendChild(subtabInvitesBtnEl);

  const chatsIncomingSectionEl = document.createElement('div');
  chatsIncomingSectionEl.className = 'ttm-section ttm-chats-incoming-section';
  chatsIncomingSectionEl.style.display = 'none';
  const chatsIncomingTitleEl = document.createElement('div');
  chatsIncomingTitleEl.className = 'ttm-section-head';
  chatsIncomingTitleEl.textContent = t('connect.incomingTitle');
  const chatsIncomingListEl = document.createElement('div');
  chatsIncomingListEl.className = 'ttm-connect-list';
  chatsIncomingSectionEl.appendChild(chatsIncomingTitleEl);
  chatsIncomingSectionEl.appendChild(chatsIncomingListEl);

  const chatsOnlyWrapEl = document.createElement('div');
  chatsOnlyWrapEl.className = 'ttm-connect-subpane';
  chatsOnlyWrapEl.style.display = 'flex';
  chatsOnlyWrapEl.appendChild(chatsIncomingSectionEl);
  chatsOnlyWrapEl.appendChild(convCard);

  const incomingMediaRequestsSectionEl = document.createElement('div');
  incomingMediaRequestsSectionEl.className = 'ttm-section ttm-media-requests-section';
  incomingMediaRequestsSectionEl.style.display = 'none';
  const incomingMediaRequestsTitleEl = document.createElement('div');
  incomingMediaRequestsTitleEl.className = 'ttm-section-head';
  incomingMediaRequestsTitleEl.textContent = t('media.incomingRequestsTitle');
  const incomingMediaRequestsListEl = document.createElement('div');
  incomingMediaRequestsListEl.className = 'ttm-connect-list';
  incomingMediaRequestsSectionEl.appendChild(incomingMediaRequestsTitleEl);
  incomingMediaRequestsSectionEl.appendChild(incomingMediaRequestsListEl);

  const requestsEmptyCardEl = document.createElement('div');
  requestsEmptyCardEl.className = 'ttm-connect-empty ttm-requests-empty';
  requestsEmptyCardEl.textContent = t('connect.requestsEmptyHint');

  const invitesExploreWrapEl = document.createElement('div');
  invitesExploreWrapEl.className = 'ttm-connect-subpane';
  invitesExploreWrapEl.style.display = 'none';
  invitesExploreWrapEl.appendChild(incomingMediaRequestsSectionEl);
  invitesExploreWrapEl.appendChild(incomingSectionCardEl);
  invitesExploreWrapEl.appendChild(inviteCard);
  invitesExploreWrapEl.appendChild(outgoingSectionCardEl);
  invitesExploreWrapEl.appendChild(requestsEmptyCardEl);

  conversasSectionEl.appendChild(connectSubtabsEl);
  conversasSectionEl.appendChild(chatsOnlyWrapEl);
  conversasSectionEl.appendChild(invitesExploreWrapEl);

  // Registration banner
  const regBannerEl = document.createElement('div');
  regBannerEl.id = 'ttm-reg-banner';
  regBannerEl.className = 'ttm-reg-banner';
  regBannerEl.style.display = 'none';

  const regBannerBody = document.createElement('div');
  regBannerBody.className = 'ttm-reg-banner-body';

  const regBannerTitleEl = document.createElement('div');
  regBannerTitleEl.className = 'ttm-reg-banner-title';
  const regBannerDescEl = document.createElement('div');
  regBannerDescEl.className = 'ttm-reg-banner-desc';

  regBannerBody.appendChild(regBannerTitleEl);
  regBannerBody.appendChild(regBannerDescEl);

  const regBannerActions = document.createElement('div');
  regBannerActions.className = 'ttm-reg-banner-actions';

  const regBannerActionBtnEl = document.createElement('button');
  regBannerActionBtnEl.type = 'button';
  regBannerActionBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
  regBannerActionBtnEl.textContent = t('reg.bannerActionBtn');
  regBannerActionBtnEl.addEventListener('click', () => {
    if (opts.getCurrentSession()) {
      opts.onShowCompleteRegistration();
    }
  });

  const regBannerDismissBtnEl = document.createElement('button');
  regBannerDismissBtnEl.type = 'button';
  regBannerDismissBtnEl.className = 'ttm-btn-mini';
  regBannerDismissBtnEl.textContent = t('reg.bannerLaterBtn');
  regBannerDismissBtnEl.addEventListener('click', () => {
    opts.onRegBannerDismissed();
    regBannerEl.style.display = 'none';
  });

  regBannerActions.appendChild(regBannerActionBtnEl);
  regBannerActions.appendChild(regBannerDismissBtnEl);

  regBannerEl.appendChild(regBannerBody);
  regBannerEl.appendChild(regBannerActions);

  opts.datingRootEl.style.display = 'flex';
  hubContentEl.appendChild(regBannerEl);
  hubContentEl.appendChild(opts.datingRootEl);
  hubContentEl.appendChild(conversasSectionEl);
  hubContentEl.appendChild(accountSectionEl);

  connectViewEl.appendChild(hubNavEl);
  connectViewEl.appendChild(hubContentEl);

  return {
    connectViewEl,
    hubNavEl,
    navDiscoverBtnEl: navDiscover.btn,
    navDiscoverLabelEl: navDiscover.labelEl,
    navMatchesBtnEl: navMatches.btn,
    navMatchesLabelEl: navMatches.labelEl,
    navMatchesBadgeEl: navMatches.badgeEl!,
    navChatsBtnEl: navChats.btn,
    navChatsLabelEl: navChats.labelEl,
    navChatsBadgeEl: navChats.badgeEl!,
    navAccountBtnEl: navAccount.btn,
    navAccountLabelEl: navAccount.labelEl,
    hubStoryLine1El,
    hubStoryLine2El,
    hubContentEl,
    conversasSectionEl,
    connectSubtabsEl,
    subtabChatsBtnEl,
    subtabInvitesBtnEl,
    chatsOnlyWrapEl,
    chatsIncomingSectionEl,
    chatsIncomingTitleEl,
    chatsIncomingListEl,
    invitesExploreWrapEl,
    incomingSectionCardEl,
    outgoingSectionCardEl,
    requestsEmptyCardEl,
    chatSearchInputEl,
    chatsInviteShortcutBtnEl,
    accountSectionEl,
    accountBuildVersionEl,
    selfAvatarSlotEl,
    accountEditDatingBtnEl,
    connectSelfTitleEl,
    connectSelfNameEl,
    connectSelfPhoneEl,
    accountIdentityStatusEl,
    connectChangePinBtnEl,
    connectPinPanelEl,
    connectCurPinInput,
    connectNextPinInput,
    connectNextPinConfInput,
    connectSavePinBtnEl,
    accountPinFeedbackEl,
    accountDeleteSectionEl,
    accountDeleteSectionTitleEl,
    accountDeleteRowLabelEl,
    accountDeleteEphemeralHintEl,
    connectDeleteBtnEl,
    connectDeletePanelEl,
    connectDeleteWarningEl,
    connectDeletePinInput,
    connectDeleteCheckbox,
    connectDeleteCheckLabelEl,
    connectDeleteSubmitBtnEl,
    accountDeleteFeedbackEl,
    connectRefTitleEl,
    connectRefPersonalLabelEl,
    connectRefDescEl,
    connectRefUrlEl,
    connectRefStatsEl,
    connectRefWhatsappLinkEl,
    connectRefCopyBtnEl,
    directLinkBoxEl,
    directLinkLabelEl,
    directLinkHintEl,
    directLinkUrlEl,
    directLinkCopyBtnEl,
    connectInviteTitleEl,
    pendingDirectInviteBannerEl,
    pendingDirectInviteTextEl,
    pendingDirectInviteBtnEl,
    pendingDirectInviteDismissBtnEl,
    inviteModeUsernameBtnEl,
    inviteModePhoneBtnEl,
    connectUsernameWrapEl,
    connectUsernameInputEl,
    connectUsernameHintEl,
    connectPhoneWrapEl,
    connectTargetField,
    connectTargetPreviewEl,
    connectInviteBtn,
    connectFeedbackEl,
    privacyCardEl,
    privacyCardTitleEl,
    privacyCardDescEl,
    privacyLegacyHintEl,
    privacyLevelWrappers,
    privacyVisibilityRadios,
    privacyOptionTitles,
    privacyOptionDescs,
    privacyDisclosureSubEl,
    privacyPrivateBlockedHintEl,
    privacyDisclosureTitleEl,
    privacyShowUsernameCheckEl,
    privacyShowUsernameTextEl,
    privacyShowPhotoCheckEl,
    privacyShowPhotoTextEl,
    privacyNoteLabelEl,
    privacyNoteInputEl,
    privacySaveBtnEl,
    privacyFeedbackEl,
    connectIncomingTitleEl,
    incomingInvitesListEl,
    incomingMediaRequestsSectionEl,
    incomingMediaRequestsTitleEl,
    incomingMediaRequestsListEl,
    connectOutgoingTitleEl,
    outgoingInvitesListEl,
    connectConvTitleEl,
    conversationsListEl,
    accountDevicesSectionTitleEl,
    devicesCardTitleEl,
    devicesListEl,
    devicesAddBtnEl,
    devicesAddLabelEl,
    devicesHintEl,
    devicesFeedbackEl,
    regBannerEl,
    regBannerTitleEl,
    regBannerDescEl,
    regBannerActionBtnEl,
    regBannerDismissBtnEl,
    regStatusBadgeEl,
    regAccountCompleteBtnEl,
  };
}
