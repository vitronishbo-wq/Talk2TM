import { t } from '../../i18n';
import { validateAccountEmail, validateLocalPin, validateUsername } from '../../identity';
import { createPhoneInputField, PhoneInputField } from '../phone-input';
import { createPinInputWithToggleDom, updatePhonePreviewDom } from './modals-onboarding';

export interface PassEntryViewDomRefs {
  viewEl: HTMLElement;
  subtitleEl: HTMLElement;
  singlePassInput: HTMLInputElement;
  pinToggleBtnEl: HTMLButtonElement;
  errorEl: HTMLElement;
  enterBtnEl: HTMLButtonElement;
  createBtnEl: HTMLButtonElement;
  recoverBtnEl: HTMLButtonElement;
  loginBtnEl: HTMLButtonElement;
  backToLockBtnEl: HTMLButtonElement;
}

export function buildPassEntryViewDom(opts: {
  onUnlockByPin: (pin: string) => void;
  onShowOnboarding: () => void;
  onShowRecovery: () => void;
  onShowLogin: () => void;
  onLockToCalculator: () => void;
}): PassEntryViewDomRefs {
  const viewEl = document.createElement('div');
  viewEl.id = 'ttm-pass-view';
  viewEl.className = 'ttm-pass-box';
  viewEl.style.display = 'none';

  const titleEl = document.createElement('h1');
  titleEl.className = 'ttm-title';
  titleEl.textContent = 'Talk2TM';

  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'ttm-subtitle';
  subtitleEl.textContent = t('pass.subtitleWithVault');

  const formEl = document.createElement('form');
  formEl.className = 'ttm-form';

  const pinField = createPinInputWithToggleDom(
    'ttm-single-pass',
    t('pass.pinPlaceholder'),
    128,
    'off'
  );
  const singlePassInput = pinField.input;
  const pinToggleBtnEl = pinField.toggleBtn;
  singlePassInput.maxLength = 128;
  singlePassInput.inputMode = 'text';
  singlePassInput.removeAttribute('pattern');

  const errorEl = document.createElement('div');
  errorEl.className = 'ttm-error';
  errorEl.textContent = '';

  const enterBtnEl = document.createElement('button');
  enterBtnEl.type = 'submit';
  enterBtnEl.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
  enterBtnEl.textContent = t('pass.signInBtn');

  const createBtnEl = document.createElement('button');
  createBtnEl.type = 'button';
  createBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  createBtnEl.textContent = t('pass.createBtn');
  createBtnEl.addEventListener('click', () => {
    opts.onShowOnboarding();
  });

  const recoverBtnEl = document.createElement('button');
  recoverBtnEl.type = 'button';
  recoverBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  recoverBtnEl.textContent = t('pass.recoverBtn');
  recoverBtnEl.addEventListener('click', () => {
    opts.onShowRecovery();
  });

  const loginBtnEl = document.createElement('button');
  loginBtnEl.type = 'button';
  loginBtnEl.className = 'ttm-link-btn';
  loginBtnEl.textContent = t('login.useLoginLink');
  loginBtnEl.addEventListener('click', () => {
    opts.onShowLogin();
  });

  const backToLockBtnEl = document.createElement('button');
  backToLockBtnEl.type = 'button';
  backToLockBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  backToLockBtnEl.textContent = t('common.back');
  backToLockBtnEl.addEventListener('click', () => {
    opts.onLockToCalculator();
  });

  formEl.appendChild(pinField.wrapper);
  formEl.appendChild(errorEl);
  formEl.appendChild(enterBtnEl);
  formEl.appendChild(createBtnEl);
  formEl.appendChild(recoverBtnEl);
  formEl.appendChild(backToLockBtnEl);
  formEl.appendChild(loginBtnEl);

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    const pin = singlePassInput.value.trim();

    if (!pin) {
      errorEl.textContent = t('lock.enterPinPrompt');
      return;
    }

    opts.onUnlockByPin(pin);
  });

  viewEl.appendChild(titleEl);
  viewEl.appendChild(subtitleEl);
  viewEl.appendChild(formEl);

  return {
    viewEl,
    subtitleEl,
    singlePassInput,
    pinToggleBtnEl,
    errorEl,
    enterBtnEl,
    createBtnEl,
    recoverBtnEl,
    loginBtnEl,
    backToLockBtnEl,
  };
}

export interface ReferralLandingViewDomRefs {
  viewEl: HTMLElement;
  kickerEl: HTMLElement;
  titleEl: HTMLElement;
  subtitleEl: HTMLElement;
  bullet1El: HTMLElement;
  bullet2El: HTMLElement;
  bullet3El: HTMLElement;
  ctaBtnEl: HTMLButtonElement;
  secondaryBtnEl: HTMLButtonElement;
}

export function buildReferralLandingViewDom(opts: {
  onAcceptCta: () => void;
  onAlreadyMember: () => void;
}): ReferralLandingViewDomRefs {
  const viewEl = document.createElement('section');
  viewEl.id = 'ttm-landing-view';
  viewEl.className = 'ttm-landing-box';
  viewEl.style.display = 'none';

  const card = document.createElement('div');
  card.className = 'ttm-landing-card';

  const emblem = document.createElement('div');
  emblem.className = 'ttm-landing-emblem';
  emblem.innerHTML = `<svg width="42" height="42" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="56" height="56" rx="16" stroke="currentColor" stroke-width="2.5"/>
      <path d="M18 22h28v18a4 4 0 0 1-4 4H28l-8 6v-6h-2a4 4 0 0 1-4-4V26a4 4 0 0 1 4-4Z" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M26 30h12M26 35h8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
    </svg>`;

  const kickerEl = document.createElement('div');
  kickerEl.className = 'ttm-landing-kicker';

  const titleEl = document.createElement('h1');
  titleEl.className = 'ttm-landing-title';

  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'ttm-landing-subtitle';

  const pointsList = document.createElement('ul');
  pointsList.className = 'ttm-landing-points';
  const bullet1El = document.createElement('li');
  const bullet2El = document.createElement('li');
  const bullet3El = document.createElement('li');
  pointsList.appendChild(bullet1El);
  pointsList.appendChild(bullet2El);
  pointsList.appendChild(bullet3El);

  const ctaBtnEl = document.createElement('button');
  ctaBtnEl.type = 'button';
  ctaBtnEl.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
  ctaBtnEl.addEventListener('click', () => {
    opts.onAcceptCta();
  });

  const secondaryBtnEl = document.createElement('button');
  secondaryBtnEl.type = 'button';
  secondaryBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  secondaryBtnEl.addEventListener('click', () => {
    opts.onAlreadyMember();
  });

  card.appendChild(emblem);
  card.appendChild(kickerEl);
  card.appendChild(titleEl);
  card.appendChild(subtitleEl);
  card.appendChild(pointsList);
  card.appendChild(ctaBtnEl);
  card.appendChild(secondaryBtnEl);
  viewEl.appendChild(card);

  return {
    viewEl,
    kickerEl,
    titleEl,
    subtitleEl,
    bullet1El,
    bullet2El,
    bullet3El,
    ctaBtnEl,
    secondaryBtnEl,
  };
}

export interface OnboardingViewDomRefs {
  viewEl: HTMLElement;
  refBannerEl: HTMLElement;
  titleEl: HTMLElement;
  subtitleEl: HTMLElement;
  formEl: HTMLFormElement;
  nameInput: HTMLInputElement;
  usernameHintEl: HTMLElement;
  phoneField: PhoneInputField;
  phonePreviewEl: HTMLElement;
  emailInput: HTMLInputElement;
  emailHintEl: HTMLElement;
  pinInput: HTMLInputElement;
  pinToggleBtn1El: HTMLButtonElement;
  errorEl: HTMLElement;
  submitBtn: HTMLButtonElement;
  backBtnEl: HTMLButtonElement;
  pendingBoxEl: HTMLElement;
  pendingTitleEl: HTMLElement;
  pendingDescEl: HTMLElement;
  pendingFeedbackEl: HTMLElement;
  pendingCheckBtn: HTMLButtonElement;
  pendingResendBtn: HTMLButtonElement;
  pendingBackBtn: HTMLButtonElement;
}

export function buildOnboardingViewDom(opts: {
  getPendingActivationEmail: () => string;
  onCreateIdentity?: (params: {
    username: string;
    phone: string;
    email: string;
    pin: string;
  }) => Promise<unknown>;
  onCheckEmailActivation?: (options?: { silent?: boolean }) => Promise<{ verified: boolean }>;
  onResendActivationEmail?: () => Promise<{ alreadyVerified: boolean; email: string }>;
  onCancelPendingActivation?: () => Promise<void> | void;
  onReturnToEntry: () => void;
  extractError: (err: unknown) => string;
}): OnboardingViewDomRefs {
  const viewEl = document.createElement('div');
  viewEl.id = 'ttm-onboarding-view';
  viewEl.className = 'ttm-onboarding-box';
  viewEl.style.display = 'none';

  const cardEl = document.createElement('div');
  cardEl.className = 'ttm-onboarding-card';

  const titleEl = document.createElement('h1');
  titleEl.className = 'ttm-title';
  titleEl.textContent = t('onboarding.title');

  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'ttm-subtitle';
  subtitleEl.textContent = t('onboarding.subtitle');

  const refBannerEl = document.createElement('div');
  refBannerEl.className = 'ttm-onboarding-ref-banner';
  refBannerEl.style.display = 'none';

  const formEl = document.createElement('form');
  formEl.className = 'ttm-form';

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.id = 'ttm-onboarding-name';
  nameInput.className = 'ttm-input ttm-input-left';
  nameInput.placeholder = t('onboarding.namePlaceholder');
  nameInput.maxLength = 24;
  nameInput.autocomplete = 'username';
  nameInput.autocapitalize = 'none';

  const usernameHintEl = document.createElement('div');
  usernameHintEl.className = 'ttm-field-hint';
  usernameHintEl.textContent = '';
  usernameHintEl.style.display = 'none';

  nameInput.addEventListener('input', () => {
    const raw = nameInput.value;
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
    id: 'ttm-onboarding-phone',
    placeholder: t('onboarding.phonePlaceholder'),
    autocomplete: 'tel',
    onChange: (raw, res, country) => {
      updatePhonePreviewDom(raw, res, country, phonePreviewEl, 'onboarding');
    },
  });
  updatePhonePreviewDom('', { valid: false }, phoneField.getCountry(), phonePreviewEl, 'onboarding');

  const emailInput = document.createElement('input');
  emailInput.type = 'email';
  emailInput.id = 'ttm-onboarding-email';
  emailInput.name = 'email';
  emailInput.className = 'ttm-input ttm-input-left';
  emailInput.placeholder = t('onboarding.emailPlaceholder');
  emailInput.maxLength = 120;
  emailInput.autocomplete = 'email';
  emailInput.inputMode = 'email';

  const emailHintEl = document.createElement('div');
  emailHintEl.className = 'ttm-field-hint';
  emailHintEl.textContent = '';
  emailHintEl.style.display = 'none';

  emailInput.addEventListener('input', () => {
    const raw = emailInput.value.trim();
    if (!raw) {
      emailHintEl.textContent = '';
      emailHintEl.style.display = 'none';
      emailHintEl.classList.remove('is-valid', 'is-invalid');
      return;
    }
    const check = validateAccountEmail(raw);
    if (check.valid && check.email) {
      emailHintEl.textContent = '';
      emailHintEl.style.display = 'none';
      emailHintEl.classList.add('is-valid');
      emailHintEl.classList.remove('is-invalid');
    } else {
      emailHintEl.textContent = check.error || t('onboarding.emailInvalid');
      emailHintEl.style.display = 'block';
      emailHintEl.classList.add('is-invalid');
      emailHintEl.classList.remove('is-valid');
    }
  });

  const pin1 = createPinInputWithToggleDom(
    'ttm-onboarding-pin',
    t('onboarding.pinPlaceholder'),
    128,
    'off'
  );
  const pinInput = pin1.input;
  const pinToggleBtn1El = pin1.toggleBtn;

  const errorEl = document.createElement('div');
  errorEl.className = 'ttm-error';
  errorEl.textContent = '';

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
  submitBtn.textContent = t('onboarding.createEnterBtn');

  const backBtnEl = document.createElement('button');
  backBtnEl.type = 'button';
  backBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  backBtnEl.textContent = t('common.back');
  backBtnEl.addEventListener('click', () => {
    opts.onReturnToEntry();
  });

  formEl.appendChild(nameInput);
  formEl.appendChild(usernameHintEl);
  formEl.appendChild(phoneField.wrapper);
  formEl.appendChild(phonePreviewEl);
  formEl.appendChild(emailInput);
  formEl.appendChild(emailHintEl);
  formEl.appendChild(pin1.wrapper);
  formEl.appendChild(errorEl);
  formEl.appendChild(submitBtn);
  formEl.appendChild(backBtnEl);

  const pendingBoxEl = document.createElement('div');
  pendingBoxEl.className = 'ttm-recovery-confirm-box';
  pendingBoxEl.style.display = 'none';

  const pendingTitleEl = document.createElement('div');
  pendingTitleEl.className = 'ttm-recovery-title';
  pendingTitleEl.textContent = t('activation.title');

  const pendingDescEl = document.createElement('p');
  pendingDescEl.className = 'ttm-onboarding-tip';
  pendingDescEl.textContent = '';

  const pendingFeedbackEl = document.createElement('div');
  pendingFeedbackEl.className = 'ttm-field-hint';
  pendingFeedbackEl.textContent = '';

  const pendingCheckBtn = document.createElement('button');
  pendingCheckBtn.type = 'button';
  pendingCheckBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
  pendingCheckBtn.textContent = t('activation.checkBtn');
  pendingCheckBtn.addEventListener('click', async () => {
    if (!opts.onCheckEmailActivation) return;
    pendingFeedbackEl.textContent = '';
    pendingFeedbackEl.classList.remove('is-valid', 'is-invalid');
    pendingCheckBtn.disabled = true;
    pendingCheckBtn.textContent = t('activation.checkingBtn');
    try {
      const res = await opts.onCheckEmailActivation();
      if (!res.verified) {
        pendingFeedbackEl.textContent = t('activation.notYetConfirmed');
        pendingFeedbackEl.classList.add('is-invalid');
      }
    } catch (err) {
      pendingFeedbackEl.textContent = opts.extractError(err);
      pendingFeedbackEl.classList.add('is-invalid');
    } finally {
      pendingCheckBtn.disabled = false;
      pendingCheckBtn.textContent = t('activation.checkBtn');
    }
  });

  const pendingResendBtn = document.createElement('button');
  pendingResendBtn.type = 'button';
  pendingResendBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  pendingResendBtn.textContent = t('activation.resendBtn');
  pendingResendBtn.addEventListener('click', async () => {
    if (!opts.onResendActivationEmail) return;
    pendingFeedbackEl.textContent = '';
    pendingFeedbackEl.classList.remove('is-valid', 'is-invalid');
    pendingResendBtn.disabled = true;
    pendingResendBtn.textContent = t('activation.resendingBtn');
    try {
      const res = await opts.onResendActivationEmail();
      if (!res.alreadyVerified) {
        pendingFeedbackEl.textContent = t('activation.resentNotice', {
          email: res.email || opts.getPendingActivationEmail(),
        });
        pendingFeedbackEl.classList.add('is-valid');
      }
    } catch (err) {
      pendingFeedbackEl.textContent = opts.extractError(err);
      pendingFeedbackEl.classList.add('is-invalid');
    } finally {
      pendingResendBtn.disabled = false;
      pendingResendBtn.textContent = t('activation.resendBtn');
    }
  });

  const pendingBackBtn = document.createElement('button');
  pendingBackBtn.type = 'button';
  pendingBackBtn.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  pendingBackBtn.textContent = t('common.back');
  pendingBackBtn.addEventListener('click', () => {
    void opts.onCancelPendingActivation?.();
  });

  pendingBoxEl.appendChild(pendingTitleEl);
  pendingBoxEl.appendChild(pendingDescEl);
  pendingBoxEl.appendChild(pendingFeedbackEl);
  pendingBoxEl.appendChild(pendingCheckBtn);
  pendingBoxEl.appendChild(pendingResendBtn);
  pendingBoxEl.appendChild(pendingBackBtn);

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';

    const userCheck = validateUsername(nameInput.value);
    if (!userCheck.valid) {
      errorEl.textContent = userCheck.error || t('onboarding.errNameRequired');
      return;
    }

    const phoneCheck = phoneField.validate();
    if (!phoneCheck.valid || !phoneCheck.e164) {
      errorEl.textContent = phoneCheck.error || t('onboarding.errPhoneInvalid');
      return;
    }

    const emailCheck = validateAccountEmail(emailInput.value);
    if (!emailCheck.valid || !emailCheck.email) {
      errorEl.textContent = emailCheck.error || t('onboarding.errEmailInvalid');
      return;
    }

    const pin = pinInput.value.trim();

    if (!/^\d{6,}$/.test(pin)) {
      errorEl.textContent = t('onboarding.errPinFormat');
      return;
    }
    const pinValid = await validateLocalPin(pin, true);
    if (!pinValid.valid) {
      errorEl.textContent = pinValid.error || t('onboarding.errPinInvalid');
      return;
    }

    if (!opts.onCreateIdentity) return;
    submitBtn.disabled = true;
    submitBtn.textContent = t('onboarding.creatingBtn');
    try {
      await opts.onCreateIdentity({
        username: userCheck.username,
        phone: phoneCheck.e164,
        email: emailCheck.email,
        pin,
      });
    } catch (err) {
      errorEl.textContent = opts.extractError(err);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = t('onboarding.createEnterBtn');
    }
  });

  cardEl.appendChild(titleEl);
  cardEl.appendChild(subtitleEl);
  cardEl.appendChild(refBannerEl);
  cardEl.appendChild(formEl);
  cardEl.appendChild(pendingBoxEl);
  viewEl.appendChild(cardEl);

  return {
    viewEl,
    refBannerEl,
    titleEl,
    subtitleEl,
    formEl,
    nameInput,
    usernameHintEl,
    phoneField,
    phonePreviewEl,
    emailInput,
    emailHintEl,
    pinInput,
    pinToggleBtn1El,
    errorEl,
    submitBtn,
    backBtnEl,
    pendingBoxEl,
    pendingTitleEl,
    pendingDescEl,
    pendingFeedbackEl,
    pendingCheckBtn,
    pendingResendBtn,
    pendingBackBtn,
  };
}

export interface RecoveryViewDomRefs {
  viewEl: HTMLElement;
  titleEl: HTMLElement;
  subtitleEl: HTMLElement;
  mainFormEl: HTMLFormElement;
  emailInput: HTMLInputElement;
  emailHintEl: HTMLElement;
  feedbackEl: HTMLElement;
  submitBtn: HTMLButtonElement;
  backBtnEl: HTMLButtonElement;
  oobBoxEl: HTMLElement;
  oobTitleEl: HTMLElement;
  oobEmailLabelEl: HTMLElement;
  oobPinInput: HTMLInputElement;
  oobPinToggleBtn1El: HTMLButtonElement;
  oobPinConfirmInput: HTMLInputElement;
  oobPinToggleBtn2El: HTMLButtonElement;
  oobErrorEl: HTMLElement;
  oobSubmitBtn: HTMLButtonElement;
  oobCancelBtnEl: HTMLButtonElement;
}

export function buildRecoveryViewDom(opts: {
  getActiveOobCode: () => string | null;
  clearActiveOob: () => void;
  onSendPasswordResetEmail?: (email: string) => Promise<{ email: string }>;
  onCompleteInAppPasswordReset?: (params: { oobCode: string; newPin: string }) => Promise<void>;
  onReturnToEntry: () => void;
  extractError: (err: unknown) => string;
}): RecoveryViewDomRefs {
  const viewEl = document.createElement('div');
  viewEl.id = 'ttm-recovery-view';
  viewEl.className = 'ttm-onboarding-box';
  viewEl.style.display = 'none';

  const cardEl = document.createElement('div');
  cardEl.className = 'ttm-onboarding-card';

  const titleEl = document.createElement('h1');
  titleEl.className = 'ttm-title';
  titleEl.textContent = t('recovery.title');

  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'ttm-subtitle';
  subtitleEl.textContent = t('recovery.subtitle');

  const mainFormEl = document.createElement('form');
  mainFormEl.className = 'ttm-form';

  const emailInput = document.createElement('input');
  emailInput.type = 'email';
  emailInput.id = 'ttm-recovery-email';
  emailInput.name = 'email';
  emailInput.className = 'ttm-input ttm-input-left';
  emailInput.placeholder = t('recovery.emailPlaceholder');
  emailInput.maxLength = 120;
  emailInput.autocomplete = 'email';
  emailInput.inputMode = 'email';

  const emailHintEl = document.createElement('div');
  emailHintEl.className = 'ttm-field-hint';
  emailHintEl.textContent = t('recovery.emailHint');

  const feedbackEl = document.createElement('div');
  feedbackEl.className = 'ttm-field-hint';
  feedbackEl.textContent = '';

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
  submitBtn.textContent = t('recovery.resetSendBtn');

  const backBtnEl = document.createElement('button');
  backBtnEl.type = 'button';
  backBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  backBtnEl.textContent = t('common.back');
  backBtnEl.addEventListener('click', () => {
    opts.onReturnToEntry();
  });

  mainFormEl.appendChild(emailInput);
  mainFormEl.appendChild(emailHintEl);
  mainFormEl.appendChild(feedbackEl);
  mainFormEl.appendChild(submitBtn);
  mainFormEl.appendChild(backBtnEl);

  mainFormEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedbackEl.textContent = '';
    feedbackEl.classList.remove('is-valid', 'is-invalid');

    const rawEmail = emailInput.value.trim();
    const emailCheck = validateAccountEmail(rawEmail);
    if (!emailCheck.valid || !emailCheck.email) {
      feedbackEl.textContent = emailCheck.error || t('recovery.resetValidEmail');
      feedbackEl.classList.add('is-invalid');
      return;
    }

    if (!opts.onSendPasswordResetEmail) return;
    submitBtn.disabled = true;
    submitBtn.textContent = t('recovery.resetSendingBtn');
    try {
      const res = await opts.onSendPasswordResetEmail(emailCheck.email);
      feedbackEl.textContent = t('recovery.resetSent', { email: res.email });
      feedbackEl.classList.add('is-valid');
    } catch (err) {
      feedbackEl.textContent = opts.extractError(err);
      feedbackEl.classList.add('is-invalid');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = t('recovery.resetSendBtn');
    }
  });

  const oobBoxEl = document.createElement('div');
  oobBoxEl.className = 'ttm-recovery-confirm-box';
  oobBoxEl.style.display = 'none';

  const oobTitleEl = document.createElement('div');
  oobTitleEl.className = 'ttm-recovery-title';
  oobTitleEl.textContent = t('recovery.oobTitle');

  const oobEmailLabelEl = document.createElement('p');
  oobEmailLabelEl.className = 'ttm-onboarding-tip';
  oobEmailLabelEl.textContent = t('recovery.oobDefaultDesc');

  const oobForm = document.createElement('form');
  oobForm.className = 'ttm-form';

  const oobPin1 = createPinInputWithToggleDom(
    'ttm-oob-pin',
    t('recovery.pinPlaceholder'),
    128,
    'off'
  );
  const oobPinInput = oobPin1.input;
  const oobPinToggleBtn1El = oobPin1.toggleBtn;

  const oobPin2 = createPinInputWithToggleDom(
    'ttm-oob-pin-confirm',
    t('recovery.pinConfirmPlaceholder'),
    128,
    'off'
  );
  const oobPinConfirmInput = oobPin2.input;
  const oobPinToggleBtn2El = oobPin2.toggleBtn;

  const oobErrorEl = document.createElement('div');
  oobErrorEl.className = 'ttm-error';
  oobErrorEl.textContent = '';

  const oobSubmitBtn = document.createElement('button');
  oobSubmitBtn.type = 'submit';
  oobSubmitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
  oobSubmitBtn.textContent = t('recovery.oobSaveBtn');

  const oobCancelBtnEl = document.createElement('button');
  oobCancelBtnEl.type = 'button';
  oobCancelBtnEl.className = 'ttm-btn ttm-btn-secondary ttm-btn-large';
  oobCancelBtnEl.textContent = t('common.cancel');
  oobCancelBtnEl.addEventListener('click', () => {
    opts.clearActiveOob();
    opts.onReturnToEntry();
  });

  oobForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    oobErrorEl.textContent = '';
    const activeOobCode = opts.getActiveOobCode();
    if (!activeOobCode) return;

    const newPin = oobPinInput.value.trim();
    const confirmPin = oobPinConfirmInput.value.trim();

    if (!/^\d{6,}$/.test(newPin)) {
      oobErrorEl.textContent = t('onboarding.errPinFormat');
      return;
    }
    if (newPin !== confirmPin) {
      oobErrorEl.textContent = t('onboarding.errPinMismatch');
      return;
    }
    const pinCheck = await validateLocalPin(newPin, false);
    if (!pinCheck.valid) {
      oobErrorEl.textContent = pinCheck.error || t('onboarding.errPinInvalid');
      return;
    }

    if (!opts.onCompleteInAppPasswordReset) return;
    oobSubmitBtn.disabled = true;
    oobSubmitBtn.textContent = t('recovery.oobSavingBtn');
    try {
      await opts.onCompleteInAppPasswordReset({
        oobCode: activeOobCode,
        newPin,
      });
      opts.clearActiveOob();
    } catch (err) {
      oobErrorEl.textContent = opts.extractError(err);
    } finally {
      oobSubmitBtn.disabled = false;
      oobSubmitBtn.textContent = t('recovery.oobSaveBtn');
    }
  });

  oobForm.appendChild(oobPin1.wrapper);
  oobForm.appendChild(oobPin2.wrapper);
  oobForm.appendChild(oobErrorEl);
  oobForm.appendChild(oobSubmitBtn);
  oobForm.appendChild(oobCancelBtnEl);
  oobBoxEl.appendChild(oobTitleEl);
  oobBoxEl.appendChild(oobEmailLabelEl);
  oobBoxEl.appendChild(oobForm);

  cardEl.appendChild(titleEl);
  cardEl.appendChild(subtitleEl);
  cardEl.appendChild(mainFormEl);
  cardEl.appendChild(oobBoxEl);
  viewEl.appendChild(cardEl);

  return {
    viewEl,
    titleEl,
    subtitleEl,
    mainFormEl,
    emailInput,
    emailHintEl,
    feedbackEl,
    submitBtn,
    backBtnEl,
    oobBoxEl,
    oobTitleEl,
    oobEmailLabelEl,
    oobPinInput,
    oobPinToggleBtn1El,
    oobPinConfirmInput,
    oobPinToggleBtn2El,
    oobErrorEl,
    oobSubmitBtn,
    oobCancelBtnEl,
  };
}
