import { t } from '../../i18n';
import { validateAccountEmail, validateUsername } from '../../identity';
import { getCountryDisplayName, PhoneCountry, PhoneNormalizationResult } from '../../utils/phone';
import { createPhoneInputField, PhoneInputField } from '../phone-input';

export function createPinInputWithToggleDom(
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

export function updatePhonePreviewDom(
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

export interface EmailActivationGateModalDomRefs {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  descEl: HTMLElement;
  feedbackEl: HTMLElement;
  checkBtnEl: HTMLButtonElement;
  resendBtnEl: HTMLButtonElement;
  switchBtnEl: HTMLButtonElement;
}

export function buildEmailActivationGateModalDom(opts: {
  onCheckActivation: () => Promise<void>;
  onResendActivation: () => Promise<void>;
  onCancelPendingActivation: () => Promise<void> | void;
}): EmailActivationGateModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-email-gate-modal';
  modalEl.className = 'ttm-modal-backdrop ttm-email-gate-backdrop';
  modalEl.setAttribute('role', 'dialog');
  modalEl.setAttribute('aria-modal', 'true');
  modalEl.style.display = 'none';

  const box = document.createElement('div');
  box.className = 'ttm-modal-box ttm-commercial-sheet ttm-email-gate-box';

  const emblem = document.createElement('div');
  emblem.className = 'ttm-sheet-emblem is-email';
  emblem.innerHTML =
    '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><polyline points="3 7 12 13 21 7"/></svg>';

  const titleEl = document.createElement('h2');
  titleEl.className = 'ttm-sheet-title';
  titleEl.textContent = t('activation.gateTitle');

  const descEl = document.createElement('p');
  descEl.className = 'ttm-sheet-desc';

  const feedbackEl = document.createElement('div');
  feedbackEl.className = 'ttm-field-hint ttm-email-gate-feedback';
  feedbackEl.textContent = '';

  const checkBtnEl = document.createElement('button');
  checkBtnEl.type = 'button';
  checkBtnEl.className = 'ttm-btn ttm-btn-primary';
  checkBtnEl.textContent = t('activation.checkBtn');
  checkBtnEl.addEventListener('click', () => {
    void opts.onCheckActivation();
  });

  const resendBtnEl = document.createElement('button');
  resendBtnEl.type = 'button';
  resendBtnEl.className = 'ttm-btn ttm-btn-secondary';
  resendBtnEl.textContent = t('activation.resendBtn');
  resendBtnEl.addEventListener('click', () => {
    void opts.onResendActivation();
  });

  const switchBtnEl = document.createElement('button');
  switchBtnEl.type = 'button';
  switchBtnEl.className = 'ttm-link-btn ttm-email-gate-switch-btn';
  switchBtnEl.textContent = t('activation.switchAccountBtn');
  switchBtnEl.addEventListener('click', () => {
    void opts.onCancelPendingActivation();
  });

  box.appendChild(emblem);
  box.appendChild(titleEl);
  box.appendChild(descEl);
  box.appendChild(feedbackEl);
  box.appendChild(checkBtnEl);
  box.appendChild(resendBtnEl);
  box.appendChild(switchBtnEl);
  modalEl.appendChild(box);

  return {
    modalEl,
    titleEl,
    descEl,
    feedbackEl,
    checkBtnEl,
    resendBtnEl,
    switchBtnEl,
  };
}

export interface CompleteRegistrationModalDomRefs {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  descEl: HTMLElement;
  googleCardEl: HTMLElement;
  googleLabelEl: HTMLElement;
  googleBtnEl: HTMLButtonElement;
  googleBtnTextEl: HTMLElement;
  googleStatusEl: HTMLElement;
  formEl: HTMLFormElement;
  usernameInput: HTMLInputElement;
  usernameHintEl: HTMLElement;
  phoneField: PhoneInputField;
  phonePreviewEl: HTMLElement;
  emailLabelEl: HTMLLabelElement;
  emailInput: HTMLInputElement;
  emailHintEl: HTMLElement;
  pinLabelEl: HTMLLabelElement;
  pinInput: HTMLInputElement;
  pinToggleBtnEl: HTMLButtonElement;
  pinHintEl: HTMLElement;
  errorEl: HTMLElement;
  submitBtnEl: HTMLButtonElement;
  cancelBtnEl: HTMLButtonElement;
}

export function buildCompleteRegistrationModalDom(opts: {
  onLinkGoogleAccount?: () => Promise<void>;
  onClose: () => void;
}): CompleteRegistrationModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-complete-reg-modal';
  modalEl.className = 'ttm-modal-backdrop';
  modalEl.style.display = 'none';
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) {
      opts.onClose();
    }
  });

  const box = document.createElement('div');
  box.className = 'ttm-modal-box ttm-reg-modal-box';

  const titleEl = document.createElement('h2');
  titleEl.className = 'ttm-modal-title';
  titleEl.textContent = t('reg.modalTitleMaezinha');

  const descEl = document.createElement('p');
  descEl.className = 'ttm-onboarding-tip';
  descEl.textContent = t('reg.modalDescMaezinha');

  const googleCardEl = document.createElement('div');
  googleCardEl.className = 'ttm-reg-google-card';
  googleCardEl.style.display = 'none';

  const googleLabelEl = document.createElement('div');
  googleLabelEl.className = 'ttm-setting-label';
  googleLabelEl.textContent = t('reg.googleSectionLabel');

  const googleBtnEl = document.createElement('button');
  googleBtnEl.type = 'button';
  googleBtnEl.className = 'ttm-btn-google';
  const googleIcon = document.createElement('span');
  googleIcon.setAttribute('aria-hidden', 'true');
  googleIcon.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path fill="#EA4335" d="M12 10.2v3.9h5.4c-.24 1.26-.96 2.33-2.04 3.04l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.47 0-.72-.06-1.41-.19-2.03H12z"/>' +
    '<path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.43l-3.3-2.56c-.91.61-2.08.97-3.32.97-2.55 0-4.71-1.72-5.48-4.04H3.11v2.64A10 10 0 0 0 12 22z"/>' +
    '<path fill="#4A90E2" d="M6.52 13.94A5.99 5.99 0 0 1 6.2 12c0-.67.12-1.32.32-1.94V7.42H3.11A10 10 0 0 0 2 12c0 1.61.39 3.14 1.11 4.58l3.41-2.64z"/>' +
    '<path fill="#FBBC05" d="M12 6.02c1.47 0 2.79.51 3.83 1.5l2.87-2.87C16.95 3.02 14.7 2 12 2a10 10 0 0 0-8.89 5.42l3.41 2.64C7.29 7.74 9.45 6.02 12 6.02z"/>' +
    '</svg>';
  const googleBtnTextEl = document.createElement('span');
  googleBtnTextEl.textContent = t('reg.googleLinkBtn');
  googleBtnEl.appendChild(googleIcon);
  googleBtnEl.appendChild(googleBtnTextEl);

  const googleStatusEl = document.createElement('div');
  googleStatusEl.className = 'ttm-reg-google-status';
  googleStatusEl.style.display = 'none';

  googleBtnEl.addEventListener('click', async () => {
    await opts.onLinkGoogleAccount?.();
  });

  googleCardEl.appendChild(googleLabelEl);
  googleCardEl.appendChild(googleBtnEl);
  googleCardEl.appendChild(googleStatusEl);

  const formEl = document.createElement('form');
  formEl.className = 'ttm-form';

  const usernameInput = document.createElement('input');
  usernameInput.type = 'text';
  usernameInput.id = 'ttm-reg-username';
  usernameInput.className = 'ttm-input ttm-input-left';
  usernameInput.placeholder = t('onboarding.namePlaceholder');
  usernameInput.maxLength = 24;
  usernameInput.autocomplete = 'username';
  usernameInput.autocapitalize = 'none';

  const usernameHintEl = document.createElement('div');
  usernameHintEl.className = 'ttm-field-hint';
  usernameHintEl.style.display = 'none';

  usernameInput.addEventListener('input', () => {
    const raw = usernameInput.value;
    if (!raw.trim()) {
      usernameHintEl.textContent = '';
      usernameHintEl.style.display = 'none';
      usernameHintEl.classList.remove('is-valid', 'is-invalid');
      return;
    }
    const check = validateUsername(raw);
    if (check.valid) {
      usernameHintEl.textContent = `@${check.username}`;
      usernameHintEl.style.display = 'block';
      usernameHintEl.classList.add('is-valid');
      usernameHintEl.classList.remove('is-invalid');
    } else {
      usernameHintEl.textContent = check.error || t('err.usernameFormat');
      usernameHintEl.style.display = 'block';
      usernameHintEl.classList.add('is-invalid');
      usernameHintEl.classList.remove('is-valid');
    }
  });

  const phonePreviewEl = document.createElement('div');
  phonePreviewEl.className = 'ttm-field-hint';

  const phoneField = createPhoneInputField({
    id: 'ttm-reg-phone',
    placeholder: t('onboarding.phonePlaceholder'),
    autocomplete: 'tel',
    onChange: (raw, res, country) => {
      updatePhonePreviewDom(raw, res, country, phonePreviewEl, 'onboarding');
    },
  });
  updatePhonePreviewDom(
    '',
    { valid: false },
    phoneField.getCountry(),
    phonePreviewEl,
    'onboarding'
  );

  const emailLabelEl = document.createElement('label');
  emailLabelEl.className = 'ttm-setting-label';
  emailLabelEl.htmlFor = 'ttm-reg-email';
  emailLabelEl.textContent = t('reg.emailSectionLabel');

  const emailInput = document.createElement('input');
  emailInput.type = 'email';
  emailInput.id = 'ttm-reg-email';
  emailInput.name = 'email';
  emailInput.className = 'ttm-input ttm-input-left';
  emailInput.placeholder = t('onboarding.emailPlaceholder');
  emailInput.maxLength = 120;
  emailInput.autocomplete = 'email';
  emailInput.inputMode = 'email';

  const emailHintEl = document.createElement('div');
  emailHintEl.className = 'ttm-field-hint';
  emailHintEl.textContent = t('reg.emailHintUpdate');

  emailInput.addEventListener('input', () => {
    const raw = emailInput.value.trim();
    if (!raw) {
      emailHintEl.textContent = t('reg.emailHintUpdate');
      emailHintEl.classList.remove('is-valid', 'is-invalid');
      return;
    }
    const check = validateAccountEmail(raw);
    if (check.valid && check.email) {
      emailHintEl.textContent = t('reg.emailHintUpdate');
      emailHintEl.classList.add('is-valid');
      emailHintEl.classList.remove('is-invalid');
    } else {
      emailHintEl.textContent = check.error || t('onboarding.emailInvalid');
      emailHintEl.classList.add('is-invalid');
      emailHintEl.classList.remove('is-valid');
    }
  });

  const pinLabelEl = document.createElement('label');
  pinLabelEl.className = 'ttm-setting-label';
  pinLabelEl.htmlFor = 'ttm-reg-pin';
  pinLabelEl.textContent = t('reg.pinOptionalLabel');

  const regPinWrap = createPinInputWithToggleDom(
    'ttm-reg-pin',
    t('reg.pinOptionalPlaceholder'),
    128,
    'off'
  );
  const pinInput = regPinWrap.input;
  const pinToggleBtnEl = regPinWrap.toggleBtn;

  const pinHintEl = document.createElement('div');
  pinHintEl.className = 'ttm-field-hint';
  pinHintEl.textContent = t('reg.pinOptionalHint');

  const errorEl = document.createElement('div');
  errorEl.className = 'ttm-error';
  errorEl.textContent = '';

  const actions = document.createElement('div');
  actions.className = 'ttm-modal-actions';

  const submitBtnEl = document.createElement('button');
  submitBtnEl.type = 'submit';
  submitBtnEl.className = 'ttm-btn ttm-btn-primary';
  submitBtnEl.textContent = t('reg.submitBtn');

  const cancelBtnEl = document.createElement('button');
  cancelBtnEl.type = 'button';
  cancelBtnEl.className = 'ttm-btn ttm-btn-secondary';
  cancelBtnEl.textContent = t('common.close');
  cancelBtnEl.addEventListener('click', () => {
    opts.onClose();
  });

  actions.appendChild(submitBtnEl);
  actions.appendChild(cancelBtnEl);

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    opts.onClose();
  });

  formEl.appendChild(usernameInput);
  formEl.appendChild(usernameHintEl);
  formEl.appendChild(phoneField.wrapper);
  formEl.appendChild(phonePreviewEl);
  formEl.appendChild(emailLabelEl);
  formEl.appendChild(emailInput);
  formEl.appendChild(emailHintEl);
  formEl.appendChild(pinLabelEl);
  formEl.appendChild(regPinWrap.wrapper);
  formEl.appendChild(pinHintEl);
  formEl.appendChild(errorEl);
  formEl.appendChild(actions);

  box.appendChild(titleEl);
  box.appendChild(descEl);
  box.appendChild(googleCardEl);
  box.appendChild(formEl);
  modalEl.appendChild(box);

  return {
    modalEl,
    titleEl,
    descEl,
    googleCardEl,
    googleLabelEl,
    googleBtnEl,
    googleBtnTextEl,
    googleStatusEl,
    formEl,
    usernameInput,
    usernameHintEl,
    phoneField,
    phonePreviewEl,
    emailLabelEl,
    emailInput,
    emailHintEl,
    pinLabelEl,
    pinInput,
    pinToggleBtnEl,
    pinHintEl,
    errorEl,
    submitBtnEl,
    cancelBtnEl,
  };
}
