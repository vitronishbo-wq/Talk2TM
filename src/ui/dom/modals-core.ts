import { AppSettings, AppThemeMode, normalizeThemeMode, normalizeSettingsLanguage } from '../../config';
import { LOCALE_REGISTRY, SUPPORTED_LOCALES, t } from '../../i18n';
import { LocalIdentity, buildPickerAccountSummary } from '../../identity';
import { getWebNotificationPermission } from '../../notifications';
import { VALID_REPORT_REASONS } from '../../safety';
import { ReportReason } from '../../types';
import { createMonogramAvatar } from '../dating/avatar';

export interface SettingsModalDomRefs {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  sessionLabelEl: HTMLElement;
  inactivityLabelEl: HTMLElement;
  themeLabelEl: HTMLElement;
  languageLabelEl: HTMLElement;
  saveBtnEl: HTMLButtonElement;
  cancelBtnEl: HTMLButtonElement;
  sessionSelectEl: HTMLSelectElement;
  inactivitySelectEl: HTMLSelectElement;
  themeSelectEl: HTMLSelectElement;
  languageSelectEl: HTMLSelectElement;
  pushLabelEl: HTMLElement;
  pushEnabledCheckboxEl: HTMLInputElement;
  pushEnableTextEl: HTMLElement;
  pushMatchCheckboxEl: HTMLInputElement;
  pushMatchTextEl: HTMLElement;
  pushMessageCheckboxEl: HTMLInputElement;
  pushMessageTextEl: HTMLElement;
  pushHintEl: HTMLElement;
  pushStatusEl: HTMLElement;
  pushPermissionBtnEl: HTMLButtonElement;
  buildVersionEl: HTMLElement;
}

export function populateSettingsSelectsDom(
  refs: Pick<
    SettingsModalDomRefs,
    'sessionSelectEl' | 'inactivitySelectEl' | 'themeSelectEl' | 'languageSelectEl'
  >,
  settings: AppSettings
): void {
  const sessionOptions = [
    { val: 1, label: t('settings.opt.min1') },
    { val: 5, label: t('settings.opt.min5Default') },
    { val: 15, label: t('settings.opt.min15') },
    { val: 30, label: t('settings.opt.min30') },
    { val: 60, label: t('settings.opt.min60') },
    { val: 0, label: t('settings.opt.disabled') },
  ];
  refs.sessionSelectEl.innerHTML = '';
  sessionOptions.forEach((opt) => {
    const option = document.createElement('option');
    option.value = String(opt.val);
    option.textContent = opt.label;
    if (opt.val === settings.sessionTimeoutMinutes) {
      option.selected = true;
    }
    refs.sessionSelectEl.appendChild(option);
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
  refs.inactivitySelectEl.innerHTML = '';
  inactivityOptions.forEach((opt) => {
    const option = document.createElement('option');
    option.value = String(opt.val);
    option.textContent = opt.label;
    if (opt.val === settings.inactivityLockSeconds) {
      option.selected = true;
    }
    refs.inactivitySelectEl.appendChild(option);
  });

  const themeOptions: Array<{ val: AppThemeMode; label: string }> = [
    { val: 'obsidian', label: t('settings.themeObsidian') },
    { val: 'alabaster', label: t('settings.themeAlabaster') },
  ];
  const currentTheme = normalizeThemeMode(settings.theme);
  refs.themeSelectEl.innerHTML = '';
  themeOptions.forEach((opt) => {
    const option = document.createElement('option');
    option.value = opt.val;
    option.textContent = opt.label;
    if (opt.val === currentTheme) {
      option.selected = true;
    }
    refs.themeSelectEl.appendChild(option);
  });

  const currentLang = normalizeSettingsLanguage(settings.language);
  const languageOptions: Array<{ val: string; label: string }> = [
    { val: 'auto', label: t('settings.languageAuto') },
    ...SUPPORTED_LOCALES.map((code) => ({
      val: code,
      label: LOCALE_REGISTRY[code].nativeLabel,
    })),
  ];
  refs.languageSelectEl.innerHTML = '';
  languageOptions.forEach((opt) => {
    const option = document.createElement('option');
    option.value = opt.val;
    option.textContent = opt.label;
    if (opt.val === currentLang) {
      option.selected = true;
    }
    refs.languageSelectEl.appendChild(option);
  });
}

export function syncNotificationControlsDom(
  refs: Pick<
    SettingsModalDomRefs,
    | 'pushEnabledCheckboxEl'
    | 'pushMatchCheckboxEl'
    | 'pushMessageCheckboxEl'
    | 'pushStatusEl'
    | 'pushPermissionBtnEl'
  >
): void {
  const perm = getWebNotificationPermission();
  const masterOn = refs.pushEnabledCheckboxEl.checked;
  refs.pushMatchCheckboxEl.disabled = !masterOn;
  refs.pushMessageCheckboxEl.disabled = !masterOn;

  if (perm === 'unsupported') {
    refs.pushStatusEl.textContent = t('settings.pushStatusUnsupported');
    refs.pushPermissionBtnEl.style.display = 'none';
    refs.pushEnabledCheckboxEl.disabled = true;
    return;
  }

  refs.pushEnabledCheckboxEl.disabled = false;
  if (perm === 'granted') {
    refs.pushStatusEl.textContent = t('settings.pushStatusGranted');
    refs.pushPermissionBtnEl.style.display = 'none';
  } else if (perm === 'denied') {
    refs.pushStatusEl.textContent = t('settings.pushStatusDenied');
    refs.pushPermissionBtnEl.style.display = 'none';
  } else {
    refs.pushStatusEl.textContent = t('settings.pushStatusDefault');
    refs.pushPermissionBtnEl.style.display = 'inline-flex';
    refs.pushPermissionBtnEl.disabled = false;
    refs.pushPermissionBtnEl.textContent = t('settings.pushAllowBtn');
  }
}

export function buildSettingsModalDom(opts: {
  getSettings: () => AppSettings;
  formatBuildVersionText: () => string;
  onRequestPushPermission: () => Promise<void>;
  onSyncNotificationControls: () => void;
  onSave: (nextSettings: AppSettings) => void;
  onClose: () => void;
}): SettingsModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-settings-modal';
  modalEl.className = 'ttm-modal-backdrop';
  modalEl.style.display = 'none';

  const modalBox = document.createElement('div');
  modalBox.className = 'ttm-modal-box';

  const titleEl = document.createElement('h2');
  titleEl.className = 'ttm-modal-title';
  titleEl.textContent = t('settings.title');

  const sessionGroup = document.createElement('div');
  sessionGroup.className = 'ttm-setting-group';
  const sessionLabelEl = document.createElement('label');
  sessionLabelEl.className = 'ttm-setting-label';
  sessionLabelEl.textContent = t('settings.sessionLabel');
  const sessionSelectEl = document.createElement('select');
  sessionSelectEl.className = 'ttm-select';
  sessionGroup.appendChild(sessionLabelEl);
  sessionGroup.appendChild(sessionSelectEl);

  const inactivityGroup = document.createElement('div');
  inactivityGroup.className = 'ttm-setting-group';
  const inactivityLabelEl = document.createElement('label');
  inactivityLabelEl.className = 'ttm-setting-label';
  inactivityLabelEl.textContent = t('settings.inactivityLabel');
  const inactivitySelectEl = document.createElement('select');
  inactivitySelectEl.className = 'ttm-select';
  inactivityGroup.appendChild(inactivityLabelEl);
  inactivityGroup.appendChild(inactivitySelectEl);

  const themeGroup = document.createElement('div');
  themeGroup.className = 'ttm-setting-group';
  const themeLabelEl = document.createElement('label');
  themeLabelEl.className = 'ttm-setting-label';
  themeLabelEl.textContent = t('settings.themeLabel');
  const themeSelectEl = document.createElement('select');
  themeSelectEl.className = 'ttm-select';
  themeGroup.appendChild(themeLabelEl);
  themeGroup.appendChild(themeSelectEl);

  const languageGroup = document.createElement('div');
  languageGroup.className = 'ttm-setting-group';
  const languageLabelEl = document.createElement('label');
  languageLabelEl.className = 'ttm-setting-label';
  languageLabelEl.textContent = t('settings.languageLabel');
  const languageSelectEl = document.createElement('select');
  languageSelectEl.className = 'ttm-select';
  languageGroup.appendChild(languageLabelEl);
  languageGroup.appendChild(languageSelectEl);

  const pushGroup = document.createElement('div');
  pushGroup.className = 'ttm-setting-group';
  const pushLabelEl = document.createElement('label');
  pushLabelEl.className = 'ttm-setting-label';
  pushLabelEl.textContent = t('settings.pushLabel');

  const pushMasterRow = document.createElement('label');
  pushMasterRow.className = 'ttm-setting-check-row';
  const pushEnabledCheckboxEl = document.createElement('input');
  pushEnabledCheckboxEl.type = 'checkbox';
  const pushEnableTextEl = document.createElement('span');
  pushEnableTextEl.textContent = t('settings.pushMasterToggle');
  pushMasterRow.appendChild(pushEnabledCheckboxEl);
  pushMasterRow.appendChild(pushEnableTextEl);

  const pushSubRow = document.createElement('div');
  pushSubRow.className = 'ttm-setting-subchecks';

  const pushMatchLabel = document.createElement('label');
  pushMatchLabel.className = 'ttm-setting-check-row';
  const pushMatchCheckboxEl = document.createElement('input');
  pushMatchCheckboxEl.type = 'checkbox';
  const pushMatchTextEl = document.createElement('span');
  pushMatchTextEl.textContent = t('settings.pushMatchToggle');
  pushMatchLabel.appendChild(pushMatchCheckboxEl);
  pushMatchLabel.appendChild(pushMatchTextEl);

  const pushMsgLabel = document.createElement('label');
  pushMsgLabel.className = 'ttm-setting-check-row';
  const pushMessageCheckboxEl = document.createElement('input');
  pushMessageCheckboxEl.type = 'checkbox';
  const pushMessageTextEl = document.createElement('span');
  pushMessageTextEl.textContent = t('settings.pushMessageToggle');
  pushMsgLabel.appendChild(pushMessageCheckboxEl);
  pushMsgLabel.appendChild(pushMessageTextEl);

  pushSubRow.appendChild(pushMatchLabel);
  pushSubRow.appendChild(pushMsgLabel);

  const permRow = document.createElement('div');
  permRow.className = 'ttm-notif-permission-row';

  const pushStatusEl = document.createElement('span');
  pushStatusEl.className = 'ttm-field-hint';

  const pushPermissionBtnEl = document.createElement('button');
  pushPermissionBtnEl.type = 'button';
  pushPermissionBtnEl.className = 'ttm-btn-mini ttm-btn-mini-primary';
  pushPermissionBtnEl.textContent = t('settings.pushAllowBtn');
  pushPermissionBtnEl.addEventListener('click', () => {
    void opts.onRequestPushPermission();
  });

  permRow.appendChild(pushStatusEl);
  permRow.appendChild(pushPermissionBtnEl);

  const pushHintEl = document.createElement('div');
  pushHintEl.className = 'ttm-field-hint';
  pushHintEl.textContent = t('settings.pushHint');

  pushEnabledCheckboxEl.addEventListener('change', () => {
    if (pushEnabledCheckboxEl.checked && getWebNotificationPermission() === 'default') {
      void opts.onRequestPushPermission();
    } else {
      opts.onSyncNotificationControls();
    }
  });

  pushGroup.appendChild(pushLabelEl);
  pushGroup.appendChild(pushMasterRow);
  pushGroup.appendChild(pushSubRow);
  pushGroup.appendChild(permRow);
  pushGroup.appendChild(pushHintEl);

  populateSettingsSelectsDom(
    { sessionSelectEl, inactivitySelectEl, themeSelectEl, languageSelectEl },
    opts.getSettings()
  );

  const modalActions = document.createElement('div');
  modalActions.className = 'ttm-modal-actions';

  const saveBtnEl = document.createElement('button');
  saveBtnEl.type = 'button';
  saveBtnEl.className = 'ttm-btn ttm-btn-primary';
  saveBtnEl.textContent = t('settings.saveBtn');
  saveBtnEl.addEventListener('click', () => {
    opts.onSave({
      sessionTimeoutMinutes: Number(sessionSelectEl.value),
      inactivityLockSeconds: Number(inactivitySelectEl.value),
      appearance: 'talk2tm',
      theme: normalizeThemeMode(themeSelectEl.value),
      language: normalizeSettingsLanguage(languageSelectEl.value),
      pushEnabled: pushEnabledCheckboxEl.checked,
      pushMatchEnabled: pushMatchCheckboxEl.checked,
      pushMessageEnabled: pushMessageCheckboxEl.checked,
      version: 2,
    });
  });

  const cancelBtnEl = document.createElement('button');
  cancelBtnEl.type = 'button';
  cancelBtnEl.className = 'ttm-btn ttm-btn-secondary';
  cancelBtnEl.textContent = t('common.close');
  cancelBtnEl.addEventListener('click', () => {
    opts.onClose();
  });

  modalActions.appendChild(saveBtnEl);
  modalActions.appendChild(cancelBtnEl);

  const buildVersionEl = document.createElement('div');
  buildVersionEl.id = 'ttm-settings-build-version';
  buildVersionEl.className = 'ttm-build-version-footer';
  buildVersionEl.textContent = opts.formatBuildVersionText();

  modalBox.appendChild(titleEl);
  modalBox.appendChild(sessionGroup);
  modalBox.appendChild(inactivityGroup);
  modalBox.appendChild(themeGroup);
  modalBox.appendChild(languageGroup);
  modalBox.appendChild(pushGroup);
  modalBox.appendChild(modalActions);
  modalBox.appendChild(buildVersionEl);
  modalEl.appendChild(modalBox);

  return {
    modalEl,
    titleEl,
    sessionLabelEl,
    inactivityLabelEl,
    themeLabelEl,
    languageLabelEl,
    saveBtnEl,
    cancelBtnEl,
    sessionSelectEl,
    inactivitySelectEl,
    themeSelectEl,
    languageSelectEl,
    pushLabelEl,
    pushEnabledCheckboxEl,
    pushEnableTextEl,
    pushMatchCheckboxEl,
    pushMatchTextEl,
    pushMessageCheckboxEl,
    pushMessageTextEl,
    pushHintEl,
    pushStatusEl,
    pushPermissionBtnEl,
    buildVersionEl,
  };
}

export interface ReportModalDomRefs {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  targetLabelEl: HTMLElement;
  reasonLabelEl: HTMLElement;
  reasonSelectEl: HTMLSelectElement;
  detailsInputEl: HTMLTextAreaElement;
  errorEl: HTMLElement;
  submitBtnEl: HTMLButtonElement;
  cancelBtnEl: HTMLButtonElement;
}

export function populateReportReasonSelectDom(selectEl: HTMLSelectElement): void {
  const prev = selectEl.value || 'harassment';
  selectEl.innerHTML = '';
  for (const reason of VALID_REPORT_REASONS) {
    const opt = document.createElement('option');
    opt.value = reason;
    opt.textContent = t(`safety.reportReason.${reason}`);
    selectEl.appendChild(opt);
  }
  selectEl.value = prev;
}

export function buildReportModalDom(opts: {
  onSubmit: (reason: ReportReason, details: string) => Promise<void>;
  onClose: () => void;
}): ReportModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-report-modal';
  modalEl.className = 'ttm-modal-backdrop';
  modalEl.style.display = 'none';

  const box = document.createElement('form');
  box.className = 'ttm-modal-box';

  const titleEl = document.createElement('h2');
  titleEl.className = 'ttm-modal-title';
  titleEl.textContent = t('safety.reportModalTitle');

  const targetLabelEl = document.createElement('div');
  targetLabelEl.className = 'ttm-field-hint';

  const reasonGroup = document.createElement('div');
  reasonGroup.className = 'ttm-setting-group';
  const reasonLabelEl = document.createElement('label');
  reasonLabelEl.className = 'ttm-setting-label';
  reasonLabelEl.textContent = t('safety.reportReasonLabel');
  const reasonSelectEl = document.createElement('select');
  reasonSelectEl.className = 'ttm-select';
  populateReportReasonSelectDom(reasonSelectEl);
  reasonGroup.appendChild(reasonLabelEl);
  reasonGroup.appendChild(reasonSelectEl);

  const detailsInputEl = document.createElement('textarea');
  detailsInputEl.rows = 3;
  detailsInputEl.maxLength = 300;
  detailsInputEl.className = 'ttm-dating-textarea';
  detailsInputEl.placeholder = t('safety.reportDetailsPlaceholder');

  const errorEl = document.createElement('div');
  errorEl.className = 'ttm-connect-feedback is-error';

  const actions = document.createElement('div');
  actions.className = 'ttm-modal-actions';

  const submitBtnEl = document.createElement('button');
  submitBtnEl.type = 'submit';
  submitBtnEl.className = 'ttm-btn ttm-btn-primary';
  submitBtnEl.textContent = t('safety.reportSubmitBtn');

  const cancelBtnEl = document.createElement('button');
  cancelBtnEl.type = 'button';
  cancelBtnEl.className = 'ttm-btn ttm-btn-secondary';
  cancelBtnEl.textContent = t('common.cancel');
  cancelBtnEl.addEventListener('click', () => {
    opts.onClose();
  });

  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    await opts.onSubmit(reasonSelectEl.value as ReportReason, detailsInputEl.value);
  });

  actions.appendChild(submitBtnEl);
  actions.appendChild(cancelBtnEl);

  box.appendChild(titleEl);
  box.appendChild(targetLabelEl);
  box.appendChild(reasonGroup);
  box.appendChild(detailsInputEl);
  box.appendChild(errorEl);
  box.appendChild(actions);
  modalEl.appendChild(box);

  return {
    modalEl,
    titleEl,
    targetLabelEl,
    reasonLabelEl,
    reasonSelectEl,
    detailsInputEl,
    errorEl,
    submitBtnEl,
    cancelBtnEl,
  };
}

export interface ShareSheetModalDomRefs {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  descEl: HTMLElement;
  whatsappEl: HTMLAnchorElement;
  copyBtnEl: HTMLButtonElement;
  dismissBtnEl: HTMLButtonElement;
}

export function buildShareSheetModalDom(opts: {
  getInviteUrl: () => string | undefined;
  onTrackShare: () => void;
  onShowCopiedNotice: () => void;
}): ShareSheetModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-share-sheet-modal';
  modalEl.className = 'ttm-modal-backdrop';
  modalEl.style.display = 'none';
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) {
      modalEl.style.display = 'none';
    }
  });

  const box = document.createElement('div');
  box.className = 'ttm-modal-box ttm-commercial-sheet';

  const emblem = document.createElement('div');
  emblem.className = 'ttm-sheet-emblem';
  emblem.innerHTML =
    '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';

  const titleEl = document.createElement('div');
  titleEl.className = 'ttm-sheet-title';
  titleEl.textContent = t('referral.sheetTitle');

  const descEl = document.createElement('div');
  descEl.className = 'ttm-sheet-desc';
  descEl.textContent = t('referral.sheetDesc');

  const actions = document.createElement('div');
  actions.className = 'ttm-sheet-actions';

  const whatsappEl = document.createElement('a');
  whatsappEl.className = 'ttm-btn ttm-btn-whatsapp';
  whatsappEl.target = '_blank';
  whatsappEl.rel = 'noopener noreferrer';
  whatsappEl.href = 'https://wa.me/';
  whatsappEl.textContent = t('referral.whatsappBtn');
  whatsappEl.addEventListener('click', () => {
    opts.onTrackShare();
    modalEl.style.display = 'none';
  });

  const copyBtnEl = document.createElement('button');
  copyBtnEl.type = 'button';
  copyBtnEl.className = 'ttm-btn ttm-btn-secondary';
  copyBtnEl.textContent = t('referral.copyLinkBtn');
  copyBtnEl.addEventListener('click', async () => {
    const url = opts.getInviteUrl();
    if (!url) return;
    await navigator.clipboard?.writeText(url).catch(() => {});
    opts.onTrackShare();
    modalEl.style.display = 'none';
    opts.onShowCopiedNotice();
  });

  const dismissBtnEl = document.createElement('button');
  dismissBtnEl.type = 'button';
  dismissBtnEl.className = 'ttm-link-btn ttm-sheet-dismiss';
  dismissBtnEl.textContent = t('referral.notNowBtn');
  dismissBtnEl.addEventListener('click', () => {
    modalEl.style.display = 'none';
  });

  actions.appendChild(whatsappEl);
  actions.appendChild(copyBtnEl);
  actions.appendChild(dismissBtnEl);

  box.appendChild(emblem);
  box.appendChild(titleEl);
  box.appendChild(descEl);
  box.appendChild(actions);
  modalEl.appendChild(box);

  return {
    modalEl,
    titleEl,
    descEl,
    whatsappEl,
    copyBtnEl,
    dismissBtnEl,
  };
}

export interface BlockedDoneModalDomRefs {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  descEl: HTMLElement;
  okBtnEl: HTMLButtonElement;
}

export function buildBlockedDoneModalDom(): BlockedDoneModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-blocked-done-modal';
  modalEl.className = 'ttm-modal-backdrop';
  modalEl.style.display = 'none';
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) {
      modalEl.style.display = 'none';
    }
  });

  const box = document.createElement('div');
  box.className = 'ttm-modal-box ttm-commercial-sheet';

  const emblem = document.createElement('div');
  emblem.className = 'ttm-sheet-emblem is-safe';
  emblem.innerHTML =
    '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>';

  const titleEl = document.createElement('div');
  titleEl.className = 'ttm-sheet-title';
  titleEl.textContent = t('safety.blockedModalTitle');

  const descEl = document.createElement('div');
  descEl.className = 'ttm-sheet-desc';

  const okBtnEl = document.createElement('button');
  okBtnEl.type = 'button';
  okBtnEl.className = 'ttm-btn ttm-btn-primary';
  okBtnEl.textContent = t('safety.blockedModalOkBtn');
  okBtnEl.addEventListener('click', () => {
    modalEl.style.display = 'none';
  });

  box.appendChild(emblem);
  box.appendChild(titleEl);
  box.appendChild(descEl);
  box.appendChild(okBtnEl);
  modalEl.appendChild(box);

  return {
    modalEl,
    titleEl,
    descEl,
    okBtnEl,
  };
}

export interface AccountPickerModalDomRefs {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  descEl: HTMLElement;
  listEl: HTMLElement;
  cancelBtnEl: HTMLButtonElement;
}

export function buildAccountPickerModalDom(opts: {
  onCancel: () => void;
}): AccountPickerModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-account-picker-modal';
  modalEl.className = 'ttm-modal-backdrop';
  modalEl.style.display = 'none';
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) {
      opts.onCancel();
    }
  });

  const box = document.createElement('div');
  box.className = 'ttm-modal-box ttm-picker-box';

  const titleEl = document.createElement('h2');
  titleEl.className = 'ttm-modal-title';
  titleEl.textContent = t('picker.title');

  const descEl = document.createElement('p');
  descEl.className = 'ttm-picker-desc';
  descEl.textContent = t('picker.subtitle');

  const listEl = document.createElement('div');
  listEl.className = 'ttm-picker-list';

  const actions = document.createElement('div');
  actions.className = 'ttm-modal-actions';

  const cancelBtnEl = document.createElement('button');
  cancelBtnEl.type = 'button';
  cancelBtnEl.className = 'ttm-btn ttm-btn-secondary';
  cancelBtnEl.textContent = t('common.cancel');
  cancelBtnEl.addEventListener('click', () => {
    opts.onCancel();
  });

  actions.appendChild(cancelBtnEl);

  box.appendChild(titleEl);
  box.appendChild(descEl);
  box.appendChild(listEl);
  box.appendChild(actions);
  modalEl.appendChild(box);

  return {
    modalEl,
    titleEl,
    descEl,
    listEl,
    cancelBtnEl,
  };
}

export function populateAccountPickerListDom(opts: {
  listEl: HTMLElement;
  accounts: LocalIdentity[];
  resolveAccountPhoto: (uid: string) => string | undefined;
  onSelect: (account: LocalIdentity) => void;
}): void {
  opts.listEl.innerHTML = '';
  let selectionStarted = false;

  for (const acc of opts.accounts) {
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
        opts.resolveAccountPhoto(summary.uid)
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
      const buttons = Array.from(opts.listEl.querySelectorAll('button')) as HTMLButtonElement[];
      buttons.forEach((b) => {
        b.disabled = true;
      });
      opts.onSelect(acc);
    });

    opts.listEl.appendChild(btn);
  }
}
