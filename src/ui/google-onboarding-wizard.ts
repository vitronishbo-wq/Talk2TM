/**
 * Talk2TM — Wizard Progressivo Pós-Google Auth (1 pergunta por ecrã)
 * Fluxo:
 * - Passo prévio opcional: definir PIN de 6 dígitos (PinPad6) -> upsertLocalIdentity()
 * - Passos 1..8:
 *   1: handle (@username)
 *   2: phone
 *   3: nationality (Skip permitido)
 *   4: city (Skip permitido)
 *   5: address (local-only por uid, Skip permitido)
 *   6: seeking + confirmação 18+ (Skip permitido)
 *   7: gender (Skip permitido)
 *   8: photo (Skip permitido; upload entra sempre como photoStatus: 'pending')
 */

import {
  DatingGender,
  DatingSeeking,
  LocalOnboardingProgress,
  OnboardingWizardStepId,
} from '../types';
import {
  completeGooglePinSetupAndUpsert,
  getDefaultVaultProvider,
  getLocalOnboardingProgress,
  GooglePopupAuthResult,
  LocalIdentity,
  markAccountRegistrationCompleted,
  saveLocalOnboardingProgress,
  setupCleanLocalVaultPin,
  updateGoogleOnboardingHandle,
  updateGoogleOnboardingPhone,
  upsertLocalIdentity,
  validateUsername,
} from '../identity';
import {
  buildWizardDatingProfileInput,
  normalizeCityKey,
  updateOwnDatingPhoto,
  upsertOwnDatingProfileWithSyncMeta,
} from '../dating';
import { compressImageToDatingWebP } from '../media/photo';
import { createPhoneInputField, type PhoneInputField } from './phone-input';
import { detectSuggestedCountry, getCountryDisplayName, PHONE_COUNTRIES } from '../utils/phone';
import { t } from '../i18n';

export const ONBOARDING_WIZARD_STEPS: readonly OnboardingWizardStepId[] = [
  'handle',
  'phone',
  'nationality',
  'city',
  'address',
  'seeking',
  'gender',
  'photo',
] as const;

export function canSkipOnboardingStep(stepNumber: number): boolean {
  return stepNumber >= 3 && stepNumber <= 8;
}

export interface GoogleOnboardingWizardCallbacks {
  onCompleted: (identity: LocalIdentity, pin?: string) => Promise<void> | void;
  onDismiss?: () => void;
  extractError?: (err: unknown) => string;
}

export interface EmailPasswordlessWizardAuthInput {
  uid: string;
  talk2tmId: string;
  createdAt: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  needsPinSetup: boolean;
  registrationCompleted: boolean;
  username?: string;
  phoneHash?: string;
  phoneMasked?: string;
  vaultError?: string;
  existingLocalIdentity?: LocalIdentity | null;
}

export function findFirstMissingDatingStepForWizard(
  progress?: Pick<
    LocalOnboardingProgress,
    'nationality' | 'city' | 'seeking' | 'gender' | 'age' | 'adultConfirmed'
  > | null
): number | null {
  if (!progress?.nationality?.trim()) return 3;
  if (!progress?.city?.trim() || !normalizeCityKey(progress.city)) return 4;
  if (
    !progress?.seeking ||
    progress.adultConfirmed !== true ||
    !progress.age ||
    progress.age < 18
  ) {
    return 6;
  }
  if (!progress?.gender) return 7;
  return null;
}

export class GoogleOnboardingWizard {
  private container: HTMLElement;
  private callbacks: GoogleOnboardingWizardCallbacks;

  private rootEl: HTMLElement | null = null;
  private stepLabelEl!: HTMLElement;
  private progressFillEl!: HTMLElement;
  private titleEl!: HTMLElement;
  private subtitleEl!: HTMLElement;
  private bodyEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private backBtn!: HTMLButtonElement;
  private skipBtn!: HTMLButtonElement;
  private primaryBtn!: HTMLButtonElement;

  private mode: 'pin_setup' | 'steps' = 'steps';
  private authProvider: 'google' | 'email_link' = 'google';
  private pinStage: 'enter' | 'confirm' = 'enter';
  private pendingPinFirst: string = '';
  private initialVaultError: string = '';
  private googleAuth: GooglePopupAuthResult | null = null;
  private activeIdentity: LocalIdentity | null = null;
  private activePin: string | undefined;
  private progress: LocalOnboardingProgress | null = null;
  private currentStep: number = 1;
  private isBusy: boolean = false;

  // Step state controls
  private pin6Boxes: HTMLInputElement[] = [];
  private pin6WrapEl: HTMLElement | null = null;
  private pinFocusTimerId: ReturnType<typeof setTimeout> | null = null;
  private pinTransitionTimerId: ReturnType<typeof setTimeout> | null = null;
  private pinStageAbortController: AbortController | null = null;
  private pinRenderGen: number = 0;
  private handleInput: HTMLInputElement | null = null;
  private phoneField: PhoneInputField | null = null;
  private nationalitySelect: HTMLSelectElement | null = null;
  private cityInput: HTMLInputElement | null = null;
  private addressInput: HTMLInputElement | null = null;
  private ageInput: HTMLInputElement | null = null;
  private adultCheck: HTMLInputElement | null = null;
  private guidedStepBtn: HTMLButtonElement | null = null;
  private selectedSeeking: DatingSeeking | '' = '';
  private selectedGender: DatingGender | '' = '';
  private selectedPhotoFile: File | null = null;
  private photoPreviewUrl: string | null = null;

  constructor(container: HTMLElement, callbacks: GoogleOnboardingWizardCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public updateCallbacks(callbacks: GoogleOnboardingWizardCallbacks): void {
    this.callbacks = callbacks;
  }

  private clearPinTransientTimersAndListeners(): void {
    this.pinRenderGen += 1;
    if (this.pinFocusTimerId !== null) {
      clearTimeout(this.pinFocusTimerId);
      this.pinFocusTimerId = null;
    }
    if (this.pinTransitionTimerId !== null) {
      clearTimeout(this.pinTransitionTimerId);
      this.pinTransitionTimerId = null;
    }
    if (this.pinStageAbortController) {
      this.pinStageAbortController.abort();
      this.pinStageAbortController = null;
    }
    for (const box of this.pin6Boxes) {
      box.value = '';
      box.defaultValue = '';
      if (typeof box.blur === 'function') {
        box.blur();
      }
    }
    this.pin6Boxes = [];
    this.pin6WrapEl = null;
  }

  private resetTransientState(): void {
    this.clearPinTransientTimersAndListeners();
    if (this.photoPreviewUrl && typeof URL !== 'undefined') {
      URL.revokeObjectURL(this.photoPreviewUrl);
    }
    this.photoPreviewUrl = null;
    this.selectedPhotoFile = null;
    this.selectedSeeking = '';
    this.selectedGender = '';
    this.authProvider = 'google';
    this.pinStage = 'enter';
    this.pendingPinFirst = '';
    this.initialVaultError = '';
    this.activePin = undefined;
    this.activeIdentity = null;
    this.googleAuth = null;
    this.progress = null;
    this.currentStep = 1;
    this.handleInput = null;
    this.phoneField = null;
    this.nationalitySelect = null;
    this.cityInput = null;
    this.addressInput = null;
    this.ageInput = null;
    this.adultCheck = null;
    this.guidedStepBtn = null;
    this.isBusy = false;
  }

  public openAfterGoogleAuth(authRes: GooglePopupAuthResult): void {
    this.resetTransientState();
    this.googleAuth = authRes;
    this.activeIdentity = authRes.existingLocalIdentity;
    this.activePin = undefined;

    const existingProg = getLocalOnboardingProgress(authRes.uid);
    this.progress =
      existingProg ||
      saveLocalOnboardingProgress(
        authRes.uid,
        {
          currentStep: 1,
          skippedSteps: [],
          completedSteps: [],
          displayName: authRes.displayName,
        },
        { merge: true }
      );
    this.currentStep = this.progress.currentStep || 1;
    this.mode = authRes.needsPinSetup ? 'pin_setup' : 'steps';
    this.ensureMounted();
    this.renderCurrentScreen();
  }

  public openAfterEmailPasswordlessAuth(authRes: EmailPasswordlessWizardAuthInput): void {
    this.resetTransientState();
    this.authProvider = 'email_link';
    this.googleAuth = null;
    this.initialVaultError = authRes.vaultError || '';

    const prev = authRes.existingLocalIdentity || null;
    this.activeIdentity = {
      uid: authRes.uid,
      talk2tmId: authRes.talk2tmId,
      ...(authRes.username || prev?.username ? { username: authRes.username || prev?.username } : {}),
      displayName: authRes.displayName || prev?.displayName || 'Talk2TM',
      internalEmail: authRes.email,
      emailVerified: Boolean(authRes.emailVerified),
      ...(authRes.phoneHash || prev?.phoneHash
        ? { phoneHash: authRes.phoneHash || prev?.phoneHash }
        : {}),
      ...(authRes.phoneMasked || prev?.phoneMasked
        ? { phoneMasked: authRes.phoneMasked || prev?.phoneMasked }
        : {}),
      registrationCompleted: Boolean(authRes.registrationCompleted),
      pinLength: 6,
      createdAt: authRes.createdAt || prev?.createdAt || new Date().toISOString(),
    };
    this.activePin = undefined;

    const existingProg = getLocalOnboardingProgress(authRes.uid);
    const hasHandle = Boolean(this.activeIdentity.username);
    const hasPhone = Boolean(this.activeIdentity.phoneHash);
    const fallbackStep = !hasHandle ? 1 : !hasPhone ? 2 : 3;

    this.progress =
      existingProg ||
      saveLocalOnboardingProgress(
        authRes.uid,
        {
          currentStep: fallbackStep,
          skippedSteps: [],
          completedSteps: [
            ...(hasHandle ? (['handle'] as OnboardingWizardStepId[]) : []),
            ...(hasPhone ? (['phone'] as OnboardingWizardStepId[]) : []),
          ],
          displayName: this.activeIdentity.displayName,
        },
        { merge: true }
      );
    this.currentStep = Math.max(1, Math.min(8, this.progress.currentStep || fallbackStep));
    if (!hasHandle) this.currentStep = 1;
    else if (!hasPhone && this.currentStep > 2) this.currentStep = 2;

    this.mode = authRes.needsPinSetup ? 'pin_setup' : 'steps';
    this.ensureMounted();
    this.renderCurrentScreen();
    if (this.initialVaultError) {
      this.setError(this.initialVaultError);
    }
  }

  public openResumeForIdentity(identity: LocalIdentity, pin?: string): void {
    this.resetTransientState();
    this.googleAuth = null;
    this.authProvider = identity.googleLinked ? 'google' : 'email_link';
    this.activeIdentity = identity;
    this.activePin = pin;
    const existingProg = getLocalOnboardingProgress(identity.uid);
    const hasHandle = Boolean(identity.username);
    const hasPhone = Boolean(identity.phoneHash);
    const fallbackStep = !hasHandle ? 1 : !hasPhone ? 2 : 3;
    this.progress =
      existingProg ||
      saveLocalOnboardingProgress(
        identity.uid,
        {
          currentStep: fallbackStep,
          skippedSteps: [],
          completedSteps: [],
          displayName: identity.displayName,
        },
        { merge: true }
      );
    this.currentStep = this.progress.currentStep || fallbackStep;
    const hasVault =
      Boolean(identity.vaultCiphertext) || getDefaultVaultProvider().hasVault(identity.uid);
    this.mode = hasVault ? 'steps' : 'pin_setup';
    this.ensureMounted();
    this.renderCurrentScreen();
  }

  public close(): void {
    this.resetTransientState();
    if (this.rootEl && this.rootEl.parentElement) {
      this.rootEl.parentElement.removeChild(this.rootEl);
    }
    this.rootEl = null;
  }

  private ensureMounted(): void {
    if (this.rootEl && this.rootEl.parentElement === this.container) return;
    this.close();

    const shell = document.createElement('div');
    shell.className = 'ttm-wizard-shell';
    shell.setAttribute('role', 'dialog');
    shell.setAttribute('aria-modal', 'true');
    shell.setAttribute('aria-labelledby', 'ttm-wizard-title');

    const card = document.createElement('section');
    card.className = 'ttm-wizard-card';

    const head = document.createElement('div');
    head.className = 'ttm-wizard-head';

    this.stepLabelEl = document.createElement('span');
    this.stepLabelEl.className = 'ttm-wizard-step-label';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ttm-lock-modal-close';
    closeBtn.setAttribute('aria-label', t('common.close'));
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onDismiss?.();
    });

    head.appendChild(this.stepLabelEl);
    head.appendChild(closeBtn);

    const track = document.createElement('div');
    track.className = 'ttm-wizard-progress-track';
    this.progressFillEl = document.createElement('div');
    this.progressFillEl.className = 'ttm-wizard-progress-fill';
    track.appendChild(this.progressFillEl);

    this.titleEl = document.createElement('h2');
    this.titleEl.id = 'ttm-wizard-title';
    this.titleEl.className = 'ttm-wizard-title';

    this.subtitleEl = document.createElement('p');
    this.subtitleEl.className = 'ttm-wizard-subtitle';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'ttm-wizard-body';

    this.errorEl = document.createElement('div');
    this.errorEl.className = 'ttm-wizard-error';
    this.errorEl.setAttribute('role', 'alert');

    const actions = document.createElement('div');
    actions.className = 'ttm-wizard-actions';

    this.backBtn = document.createElement('button');
    this.backBtn.type = 'button';
    this.backBtn.className = 'ttm-lock-link';
    this.backBtn.textContent = t('common.back');
    this.backBtn.addEventListener('click', () => {
      this.handleBack();
    });

    this.skipBtn = document.createElement('button');
    this.skipBtn.type = 'button';
    this.skipBtn.className = 'ttm-lock-link';
    this.skipBtn.textContent = t('wizard.skipBtn');
    this.skipBtn.addEventListener('click', () => {
      void this.handleSkip();
    });

    this.primaryBtn = document.createElement('button');
    this.primaryBtn.type = 'button';
    this.primaryBtn.className = 'ttm-btn ttm-btn-primary';
    this.primaryBtn.addEventListener('click', () => {
      void this.handlePrimarySubmit();
    });

    actions.appendChild(this.backBtn);
    actions.appendChild(this.skipBtn);
    actions.appendChild(this.primaryBtn);

    card.appendChild(head);
    card.appendChild(track);
    card.appendChild(this.titleEl);
    card.appendChild(this.subtitleEl);
    card.appendChild(this.bodyEl);
    card.appendChild(this.errorEl);
    card.appendChild(actions);

    shell.appendChild(card);
    this.container.appendChild(shell);
    this.rootEl = shell;
  }

  private setError(msg: string): void {
    if (this.errorEl) {
      this.errorEl.textContent = msg;
    }
  }

  private isCurrentPinStageValid(): boolean {
    if (this.mode !== 'pin_setup') return true;
    const pin6 = this.getPinSetupValue();
    if (!/^\d{6}$/.test(pin6)) return false;
    if (this.pinStage === 'confirm') {
      return /^\d{6}$/.test(this.pendingPinFirst) && pin6 === this.pendingPinFirst;
    }
    return true;
  }

  private syncPrimaryButtonState(): void {
    if (!this.primaryBtn) return;
    const pinInvalid = this.mode === 'pin_setup' && !this.isCurrentPinStageValid();
    const shouldDisable = this.isBusy || pinInvalid;
    this.primaryBtn.disabled = shouldDisable;
    this.primaryBtn.setAttribute?.('aria-disabled', String(shouldDisable));
    this.primaryBtn.classList?.toggle?.('is-disabled', shouldDisable);
    if (this.isBusy) {
      this.primaryBtn.textContent = t('wizard.savingBtn');
    } else if (this.mode === 'pin_setup') {
      this.primaryBtn.textContent =
        this.pinStage === 'enter' ? t('wizard.continueBtn') : t('wizard.pinContinue');
    } else {
      this.primaryBtn.textContent =
        this.currentStep === 8 ? t('wizard.finishBtn') : t('wizard.continueBtn');
    }
  }

  private setBusy(busy: boolean): void {
    this.isBusy = busy;
    this.skipBtn.disabled = busy;
    this.backBtn.disabled = busy;
    this.syncPrimaryButtonState();
  }

  private renderCurrentScreen(): void {
    this.clearPinTransientTimersAndListeners();
    this.setError('');
    this.bodyEl.innerHTML = '';
    this.phoneField = null;
    this.handleInput = null;
    this.nationalitySelect = null;
    this.cityInput = null;
    this.addressInput = null;
    this.ageInput = null;
    this.adultCheck = null;
    this.guidedStepBtn = null;

    if (this.mode === 'pin_setup') {
      const isConfirm = this.pinStage === 'confirm';
      this.stepLabelEl.textContent = 'Talk2TM · PIN';
      this.progressFillEl.style.width = isConfirm ? '16%' : '8%';
      this.titleEl.textContent = isConfirm
        ? t('onboarding.pinConfirmPlaceholder')
        : t('wizard.pinTitle');
      this.subtitleEl.textContent = t('wizard.pinSubtitle');
      this.backBtn.style.visibility = isConfirm ? 'visible' : 'hidden';
      this.skipBtn.style.display = 'none';
      this.renderPinSetupBody();
      this.syncPrimaryButtonState();
      return;
    }

    const stepId = ONBOARDING_WIZARD_STEPS[this.currentStep - 1] || 'handle';
    const pct = Math.round((this.currentStep / ONBOARDING_WIZARD_STEPS.length) * 100);
    this.stepLabelEl.textContent = t('wizard.stepProgress', {
      step: this.currentStep,
      total: ONBOARDING_WIZARD_STEPS.length,
    });
    this.progressFillEl.style.width = `${pct}%`;
    this.backBtn.style.visibility = this.currentStep > 1 ? 'visible' : 'hidden';
    this.skipBtn.style.display = canSkipOnboardingStep(this.currentStep) ? 'inline-flex' : 'none';
    this.primaryBtn.textContent =
      this.currentStep === 8 ? t('wizard.finishBtn') : t('wizard.continueBtn');

    switch (stepId) {
      case 'handle':
        this.renderHandleStep();
        break;
      case 'phone':
        this.renderPhoneStep();
        break;
      case 'nationality':
        this.renderNationalityStep();
        break;
      case 'city':
        this.renderCityStep();
        break;
      case 'address':
        this.renderAddressStep();
        break;
      case 'seeking':
        this.renderSeekingStep();
        break;
      case 'gender':
        this.renderGenderStep();
        break;
      case 'photo':
        this.renderPhotoStep();
        break;
    }
    this.syncPrimaryButtonState();
  }

  private scheduleEnterToConfirmTransition(pin6: string, expectedGen: number): void {
    if (this.pinTransitionTimerId !== null) {
      clearTimeout(this.pinTransitionTimerId);
    }
    const active =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    if (active && typeof active.blur === 'function') {
      active.blur();
    }
    // Adia a troca DOM por 1 tick para que o teclado virtual/IME conclua o 6.º dígito
    // antes de montar os campos vazios de confirmação.
    this.pinTransitionTimerId = setTimeout(() => {
      this.pinTransitionTimerId = null;
      if (
        expectedGen !== this.pinRenderGen ||
        this.mode !== 'pin_setup' ||
        this.pinStage !== 'enter' ||
        this.isBusy
      ) {
        return;
      }
      this.pendingPinFirst = pin6;
      this.pinStage = 'confirm';
      this.renderCurrentScreen();
    }, 0);
  }

  private renderPinSetupBody(): void {
    const renderGen = this.pinRenderGen;
    const stage = this.pinStage;
    const abortController =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.pinStageAbortController = abortController;
    const listenerOpts = abortController ? { signal: abortController.signal } : undefined;

    const wrap = document.createElement('div');
    wrap.className = 'ttm-lock-pin6';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute(
      'aria-label',
      stage === 'confirm' ? t('onboarding.pinConfirmPlaceholder') : t('wizard.pinTitle')
    );
    wrap.setAttribute('data-wizard-pin-stage', stage);
    this.pin6WrapEl = wrap;
    this.pin6Boxes = [];

    const handleStageInputChange = (currentIndex: number, fromUserEntry: boolean) => {
      if (renderGen !== this.pinRenderGen || this.mode !== 'pin_setup') return;
      const pin6 = this.getPinSetupValue();
      if (this.pinStage === 'confirm') {
        if (pin6.length === 6 && pin6 !== this.pendingPinFirst) {
          this.setError(t('onboarding.errPinMismatch'));
        } else if (pin6.length < 6 || pin6 === this.pendingPinFirst) {
          this.setError('');
        }
      } else {
        this.setError('');
      }
      this.syncPrimaryButtonState();

      if (!fromUserEntry || pin6.length !== 6 || !/^\d{6}$/.test(pin6)) return;
      if (this.pinStage === 'enter') {
        this.scheduleEnterToConfirmTransition(pin6, renderGen);
        return;
      }
      if (currentIndex >= 0 && pin6 === this.pendingPinFirst) {
        void this.handlePrimarySubmit();
      }
    };

    for (let i = 0; i < 6; i++) {
      const box = document.createElement('input');
      box.type = 'password';
      box.className = 'ttm-lock-pin6-box';
      box.inputMode = 'numeric';
      box.pattern = '[0-9]*';
      box.maxLength = 1;
      box.value = '';
      box.defaultValue = '';
      // Evita autofill/injeção de dígitos residuais entre etapas criar -> confirmar PIN
      box.autocomplete = 'off';
      box.name = `ttm-wizard-pin-${stage}-${renderGen}-${i}`;
      box.setAttribute('data-wizard-pin-stage', stage);
      box.setAttribute('data-lpignore', 'true');
      box.setAttribute('data-1p-ignore', 'true');
      box.setAttribute('data-form-type', 'other');
      box.setAttribute(
        stage === 'confirm' ? 'data-wizard-pin-confirm-index' : 'data-wizard-pin-index',
        String(i)
      );
      box.setAttribute('aria-label', t('lock.pinDigitAria', { index: i + 1 }));

      box.addEventListener(
        'input',
        () => {
          if (renderGen !== this.pinRenderGen || this.mode !== 'pin_setup') return;
          const digits = (box.value || '').replace(/\D/g, '');
          if (!digits) {
            box.value = '';
            handleStageInputChange(i, false);
            return;
          }
          if (digits.length > 1) {
            let cursor = digits.length >= 6 ? 0 : i;
            for (let k = 0; k < digits.length && cursor < 6; k++, cursor++) {
              const targetBox = this.pin6Boxes[cursor];
              if (targetBox) targetBox.value = digits[k];
            }
            this.pin6Boxes[Math.min(5, cursor)]?.focus?.();
          } else {
            box.value = digits;
            if (i < 5) this.pin6Boxes[i + 1]?.focus?.();
          }
          handleStageInputChange(i, true);
        },
        listenerOpts
      );

      box.addEventListener(
        'keydown',
        (e) => {
          if (renderGen !== this.pinRenderGen || this.mode !== 'pin_setup') return;
          if (e.key === 'Backspace' || e.key === 'Delete') {
            const currentBox = this.pin6Boxes[i];
            if (!currentBox) return;
            if (currentBox.value) {
              e.preventDefault?.();
              currentBox.value = '';
              handleStageInputChange(i, false);
            } else if (e.key === 'Backspace' && i > 0) {
              e.preventDefault?.();
              const prevBox = this.pin6Boxes[i - 1];
              if (prevBox) {
                prevBox.value = '';
                prevBox.focus?.();
              }
              handleStageInputChange(i - 1, false);
            } else {
              handleStageInputChange(i, false);
            }
          }
        },
        listenerOpts
      );

      box.addEventListener(
        'paste',
        (e) => {
          if (renderGen !== this.pinRenderGen || this.mode !== 'pin_setup') return;
          e.preventDefault?.();
          const digits = (e.clipboardData?.getData('text') || '').replace(/\D/g, '');
          if (!digits) return;
          let cursor = digits.length >= 6 ? 0 : i;
          for (let k = 0; k < digits.length && cursor < 6; k++, cursor++) {
            const targetBox = this.pin6Boxes[cursor];
            if (targetBox) targetBox.value = digits[k];
          }
          this.pin6Boxes[Math.min(5, cursor)]?.focus?.();
          handleStageInputChange(i, true);
        },
        listenerOpts
      );

      this.pin6Boxes.push(box);
      wrap.appendChild(box);
    }

    this.bodyEl.appendChild(wrap);
    this.syncPrimaryButtonState();
    this.pinFocusTimerId = setTimeout(() => {
      this.pinFocusTimerId = null;
      if (renderGen !== this.pinRenderGen || this.mode !== 'pin_setup') return;
      if (this.getPinSetupValue().length === 0) {
        this.pin6Boxes[0]?.focus?.();
      }
    }, 30);
  }

  private getPinSetupValue(): string {
    return this.pin6Boxes.map((b) => (b?.value || '').replace(/\D/g, '')).join('');
  }

  private renderHandleStep(): void {
    this.titleEl.textContent = t('wizard.handleTitle');
    this.subtitleEl.textContent = t('wizard.handleSubtitle');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ttm-wizard-input';
    input.placeholder = t('wizard.handlePlaceholder');
    input.autocapitalize = 'none';
    input.spellcheck = false;
    input.maxLength = 24;
    const rawSuggestion =
      this.activeIdentity?.username ||
      (this.googleAuth?.email ? this.googleAuth.email.split('@')[0] : '') ||
      (this.activeIdentity?.internalEmail &&
      !this.activeIdentity.internalEmail.toLowerCase().endsWith('@talk2tm.internal')
        ? this.activeIdentity.internalEmail.split('@')[0]
        : '') ||
      '';
    const cleanSuggestion = rawSuggestion.replace(/[^a-zA-Z0-9._]/g, '').slice(0, 24);
    if (cleanSuggestion.length >= 3) {
      input.value = cleanSuggestion;
    }
    this.handleInput = input;
    this.bodyEl.appendChild(input);
    setTimeout(() => input.focus(), 30);
  }

  private renderPhoneStep(): void {
    this.titleEl.textContent = t('wizard.phoneTitle');
    this.subtitleEl.textContent = t('wizard.phoneSubtitle');
    const phone = createPhoneInputField({
      id: 'ttm-wizard-phone',
      placeholder: t('onboarding.phonePlaceholder'),
    });
    this.phoneField = phone;
    this.bodyEl.appendChild(phone.wrapper);
    setTimeout(() => phone.input.focus(), 30);
  }

  private renderNationalityStep(): void {
    this.titleEl.textContent = t('wizard.nationalityTitle');
    this.subtitleEl.textContent = t('wizard.nationalitySubtitle');
    const select = document.createElement('select');
    select.className = 'ttm-wizard-select';
    select.setAttribute('aria-label', t('wizard.nationalityTitle'));

    const sorted = [...PHONE_COUNTRIES].sort((a, b) =>
      getCountryDisplayName(a).localeCompare(getCountryDisplayName(b))
    );
    const defaultIso = this.progress?.nationality || detectSuggestedCountry().iso || 'AO';
    for (const c of sorted) {
      const opt = document.createElement('option');
      opt.value = c.iso;
      opt.textContent = `${c.flag} ${getCountryDisplayName(c)}`;
      if (c.iso === defaultIso) opt.selected = true;
      select.appendChild(opt);
    }
    this.nationalitySelect = select;
    this.bodyEl.appendChild(select);
    setTimeout(() => select.focus(), 30);
  }

  private renderCityStep(): void {
    this.titleEl.textContent = t('wizard.cityTitle');
    this.subtitleEl.textContent = t('wizard.citySubtitle');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ttm-wizard-input';
    input.placeholder = t('wizard.cityPlaceholder');
    input.maxLength = 60;
    input.value = this.progress?.city || '';
    this.cityInput = input;
    this.bodyEl.appendChild(input);
    setTimeout(() => input.focus(), 30);
  }

  private renderAddressStep(): void {
    this.titleEl.textContent = t('wizard.addressTitle');
    this.subtitleEl.textContent = t('wizard.addressSubtitle');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ttm-wizard-input';
    input.placeholder = t('wizard.addressPlaceholder');
    input.maxLength = 120;
    input.value = this.progress?.address || '';
    this.addressInput = input;
    this.bodyEl.appendChild(input);
    setTimeout(() => input.focus(), 30);
  }

  private appendAdultConfirmationBox(): void {
    const box = document.createElement('div');
    box.className = 'ttm-wizard-adult-box';

    const ageLabel = document.createElement('label');
    ageLabel.className = 'ttm-wizard-step-label';
    ageLabel.textContent = t('wizard.ageLabel');
    ageLabel.htmlFor = 'ttm-wizard-age';

    const ageInput = document.createElement('input');
    ageInput.id = 'ttm-wizard-age';
    ageInput.type = 'number';
    ageInput.min = '18';
    ageInput.max = '99';
    ageInput.inputMode = 'numeric';
    ageInput.className = 'ttm-wizard-input';
    ageInput.placeholder = t('wizard.agePlaceholder');
    if (this.progress?.age && this.progress.age >= 18) {
      ageInput.value = String(this.progress.age);
    }
    this.ageInput = ageInput;

    const checkWrap = document.createElement('label');
    checkWrap.className = 'ttm-wizard-check-label';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = Boolean(this.progress?.adultConfirmed);
    this.adultCheck = check;
    const checkText = document.createElement('span');
    checkText.textContent = t('wizard.adultConfirmLabel');
    checkWrap.appendChild(check);
    checkWrap.appendChild(checkText);

    box.appendChild(ageLabel);
    box.appendChild(ageInput);
    box.appendChild(checkWrap);
    this.bodyEl.appendChild(box);
  }

  private renderSeekingStep(): void {
    this.titleEl.textContent = t('wizard.seekingTitle');
    this.subtitleEl.textContent = t('wizard.seekingSubtitle');
    this.selectedSeeking = this.progress?.seeking || '';

    const options: Array<{ value: DatingSeeking; label: string }> = [
      { value: 'women', label: t('dating.seekingWomen') },
      { value: 'men', label: t('dating.seekingMen') },
      { value: 'all', label: t('dating.seekingAll') },
    ];
    const grid = document.createElement('div');
    grid.className = 'ttm-wizard-options';
    const buttons: HTMLButtonElement[] = [];

    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ttm-wizard-option-btn ${this.selectedSeeking === opt.value ? 'is-selected' : ''}`;
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        this.selectedSeeking = opt.value;
        this.setError('');
        buttons.forEach((b, idx) =>
          b.classList.toggle('is-selected', options[idx].value === opt.value)
        );
      });
      buttons.push(btn);
      grid.appendChild(btn);
    }

    this.bodyEl.appendChild(grid);
    this.appendAdultConfirmationBox();
  }

  private renderGenderStep(): void {
    this.titleEl.textContent = t('wizard.genderTitle');
    this.subtitleEl.textContent = t('wizard.genderSubtitle');
    this.selectedGender = this.progress?.gender || '';

    const options: Array<{ value: DatingGender; label: string }> = [
      { value: 'woman', label: t('dating.genderWoman') },
      { value: 'man', label: t('dating.genderMan') },
      { value: 'non_binary', label: t('dating.genderNonBinary') },
    ];
    const grid = document.createElement('div');
    grid.className = 'ttm-wizard-options';
    const buttons: HTMLButtonElement[] = [];

    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ttm-wizard-option-btn ${this.selectedGender === opt.value ? 'is-selected' : ''}`;
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        this.selectedGender = opt.value;
        this.setError('');
        buttons.forEach((b, idx) =>
          b.classList.toggle('is-selected', options[idx].value === opt.value)
        );
      });
      buttons.push(btn);
      grid.appendChild(btn);
    }

    this.bodyEl.appendChild(grid);
    if (!this.progress?.adultConfirmed || !this.progress?.age || this.progress.age < 18) {
      this.appendAdultConfirmationBox();
    }
  }

  private renderPhotoStep(): void {
    this.titleEl.textContent = t('wizard.photoTitle');
    this.subtitleEl.textContent = t('wizard.photoSubtitle');

    if (this.photoPreviewUrl) {
      const img = document.createElement('img');
      img.className = 'ttm-wizard-photo-preview';
      img.src = this.photoPreviewUrl;
      img.alt = '';
      this.bodyEl.appendChild(img);
    }

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/jpeg,image/png,image/webp';
    fileInput.style.display = 'none';

    const pickBtn = document.createElement('button');
    pickBtn.type = 'button';
    pickBtn.className = 'ttm-wizard-option-btn';
    pickBtn.textContent = this.selectedPhotoFile ? t('wizard.photoChangeBtn') : t('wizard.photoPickBtn');
    pickBtn.addEventListener('click', () => fileInput.click());

    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0] || null;
      if (!file) return;
      this.selectedPhotoFile = file;
      if (this.photoPreviewUrl && typeof URL !== 'undefined') {
        URL.revokeObjectURL(this.photoPreviewUrl);
      }
      this.photoPreviewUrl = typeof URL !== 'undefined' ? URL.createObjectURL(file) : null;
      this.renderCurrentScreen();
    });

    const note = document.createElement('p');
    note.className = 'ttm-wizard-subtitle';
    note.textContent = t('wizard.photoPendingNote');

    this.bodyEl.appendChild(fileInput);
    this.bodyEl.appendChild(pickBtn);
    this.bodyEl.appendChild(note);

    if (!this.progress?.adultConfirmed || !this.progress?.age || this.progress.age < 18) {
      this.appendAdultConfirmationBox();
    }
  }

  private readAdultFieldsIfRendered(): { age?: number; adultConfirmed?: boolean } {
    if (!this.ageInput || !this.adultCheck) {
      return {
        age: this.progress?.age,
        adultConfirmed: this.progress?.adultConfirmed,
      };
    }
    const parsedAge = Number(this.ageInput.value);
    const adultConfirmed = Boolean(this.adultCheck.checked);
    if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 99 || !adultConfirmed) {
      throw new Error(t('wizard.errAdultRequired'));
    }
    return { age: parsedAge, adultConfirmed: true };
  }

  private handleBack(): void {
    if (this.isBusy) return;
    if (this.mode === 'pin_setup') {
      if (this.pinStage === 'confirm') {
        this.pinStage = 'enter';
        this.pendingPinFirst = '';
        this.renderCurrentScreen();
      }
      return;
    }
    if (this.currentStep <= 1) return;
    this.currentStep -= 1;
    if (this.activeIdentity) {
      this.progress = saveLocalOnboardingProgress(
        this.activeIdentity.uid,
        { currentStep: this.currentStep },
        { merge: true }
      );
    }
    this.renderCurrentScreen();
  }

  private async handleSkip(): Promise<void> {
    if (this.isBusy || this.mode !== 'steps' || !canSkipOnboardingStep(this.currentStep)) return;
    const identity = this.activeIdentity;
    if (!identity) return;

    const stepId = ONBOARDING_WIZARD_STEPS[this.currentStep - 1];
    const isLast = this.currentStep >= 8;
    const nextStep = isLast ? 8 : this.currentStep + 1;

    this.progress = saveLocalOnboardingProgress(
      identity.uid,
      {
        currentStep: nextStep,
        skippedSteps: [stepId],
        ...(isLast ? { completed: true } : {}),
      },
      { merge: true }
    );

    if (isLast) {
      const completedPin = this.activePin;
      this.close();
      await this.callbacks.onCompleted(identity, completedPin);
      return;
    }

    this.currentStep = nextStep;
    this.renderCurrentScreen();
  }

  private async handlePrimarySubmit(): Promise<void> {
    if (this.isBusy) return;
    if (this.mode === 'pin_setup') {
      const pin6 = this.getPinSetupValue();
      if (!/^\d{6}$/.test(pin6)) {
        this.syncPrimaryButtonState();
        this.setError(t('onboarding.errPinFormat'));
        return;
      }
      if (this.pinStage === 'enter') {
        this.setError('');
        this.pendingPinFirst = pin6;
        this.pinStage = 'confirm';
        this.renderCurrentScreen();
        return;
      }
      if (!/^\d{6}$/.test(this.pendingPinFirst) || pin6 !== this.pendingPinFirst) {
        this.syncPrimaryButtonState();
        this.setError(t('onboarding.errPinMismatch'));
        return;
      }
    }
    this.setError('');
    this.setBusy(true);
    try {
      if (this.mode === 'pin_setup') {
        const pin6 = this.getPinSetupValue();
        const uid = this.googleAuth?.uid || this.activeIdentity?.uid;
        const email = this.googleAuth?.email || this.activeIdentity?.internalEmail || '';
        if (!uid) {
          throw new Error(t('app.activeSessionRequired'));
        }
        if (this.authProvider === 'email_link') {
          const currentIdentity = this.activeIdentity;
          if (!currentIdentity) {
            throw new Error(t('app.activeSessionRequired'));
          }
          await setupCleanLocalVaultPin({
            uid,
            pin: this.pendingPinFirst,
            pinConfirm: pin6,
            payload: JSON.stringify({
              v: 1,
              uid,
              talk2tmId: currentIdentity.talk2tmId,
              authMode: 'passwordless-local-vault',
            }),
          });
          // Persiste apenas metadados seguros locais (sem pinFastHash, sem vaultCiphertext legado e sem googleLinked)
          const savedIdentity: LocalIdentity = {
            uid: currentIdentity.uid,
            talk2tmId: currentIdentity.talk2tmId,
            ...(currentIdentity.username ? { username: currentIdentity.username } : {}),
            displayName: currentIdentity.displayName,
            internalEmail: email,
            emailVerified: Boolean(currentIdentity.emailVerified),
            ...(currentIdentity.phoneHash ? { phoneHash: currentIdentity.phoneHash } : {}),
            ...(currentIdentity.phoneMasked ? { phoneMasked: currentIdentity.phoneMasked } : {}),
            registrationCompleted: Boolean(currentIdentity.registrationCompleted),
            pinLength: 6,
            createdAt: currentIdentity.createdAt,
          };
          upsertLocalIdentity(savedIdentity, true);
          this.activeIdentity = savedIdentity;
          this.activePin = this.pendingPinFirst;
          this.pendingPinFirst = '';
          this.initialVaultError = '';
          this.pinStage = 'enter';
          this.currentStep = Math.max(1, Math.min(8, this.progress?.currentStep || 1));
          this.mode = 'steps';
          this.renderCurrentScreen();
          return;
        }
        const { identity, progress } = await completeGooglePinSetupAndUpsert({
          uid,
          email,
          displayName: this.googleAuth?.displayName || this.activeIdentity?.displayName,
          pin: this.pendingPinFirst,
          pinConfirm: pin6,
          existingUserDoc: this.googleAuth?.existingUserDoc,
        });
        this.activeIdentity = identity;
        this.activePin = this.pendingPinFirst;
        this.pendingPinFirst = '';
        this.pinStage = 'enter';
        this.progress = progress;
        this.currentStep = progress.currentStep || 1;
        this.mode = 'steps';
        this.renderCurrentScreen();
        return;
      }

      const identity = this.activeIdentity;
      if (!identity) throw new Error(t('app.activeSessionRequired'));

      const stepId = ONBOARDING_WIZARD_STEPS[this.currentStep - 1];
      if (stepId === 'handle') {
        const rawHandle = (this.handleInput?.value || '').trim();
        const check = validateUsername(rawHandle);
        if (!check.valid) throw new Error(check.error || t('onboarding.errNameRequired'));
        const updated = await updateGoogleOnboardingHandle({
          uid: identity.uid,
          talk2tmId: identity.talk2tmId,
          username: check.username,
        });
        this.activeIdentity = {
          ...identity,
          username: updated.username,
          displayName: updated.displayName,
        };
        this.progress = saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 2,
            completedSteps: ['handle'],
            displayName: updated.displayName,
          },
          { merge: true }
        );
        this.currentStep = 2;
        this.renderCurrentScreen();
        return;
      }

      if (stepId === 'phone') {
        const phoneCheck = this.phoneField?.validate();
        if (!phoneCheck?.valid || !phoneCheck.e164) {
          throw new Error(phoneCheck?.error || t('onboarding.errPhoneInvalid'));
        }
        const res = await updateGoogleOnboardingPhone({
          uid: identity.uid,
          talk2tmId: identity.talk2tmId,
          displayName: identity.displayName,
          phone: phoneCheck.e164,
        });
        this.activeIdentity = {
          ...identity,
          phoneHash: res.phoneHash,
          phoneMasked: res.phoneMasked,
          registrationCompleted: true,
        };
        // Marca registrationCompleted: true após os 2 passos obrigatórios comuns (@username + telefone)
        await markAccountRegistrationCompleted(identity.uid).catch(() => {});
        this.progress = saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 3,
            completedSteps: ['phone'],
          },
          { merge: true }
        );
        this.currentStep = 3;
        this.renderCurrentScreen();
        return;
      }

      if (stepId === 'nationality') {
        const code = (this.nationalitySelect?.value || '').trim().toUpperCase();
        if (!code) throw new Error(t('dating.errCountryRequired'));
        this.progress = saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 4,
            completedSteps: ['nationality'],
            nationality: code,
          },
          { merge: true }
        );
        this.currentStep = 4;
        this.renderCurrentScreen();
        return;
      }

      if (stepId === 'city') {
        const city = (this.cityInput?.value || '').trim();
        if (!city || !normalizeCityKey(city)) {
          throw new Error(t('dating.errCityRequired'));
        }
        this.progress = saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 5,
            completedSteps: ['city'],
            city,
          },
          { merge: true }
        );
        this.currentStep = 5;
        this.renderCurrentScreen();
        return;
      }

      if (stepId === 'address') {
        const address = (this.addressInput?.value || '').trim();
        this.progress = saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 6,
            completedSteps: ['address'],
            address,
          },
          { merge: true }
        );
        this.currentStep = 6;
        this.renderCurrentScreen();
        return;
      }

      if (stepId === 'seeking') {
        if (!this.selectedSeeking) {
          throw new Error(t('wizard.errSelectOption'));
        }
        const adultState = this.readAdultFieldsIfRendered();
        this.progress = saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 7,
            completedSteps: ['seeking'],
            seeking: this.selectedSeeking,
            ...(adultState.age ? { age: adultState.age } : {}),
            ...(adultState.adultConfirmed ? { adultConfirmed: true } : {}),
          },
          { merge: true }
        );
        this.currentStep = 7;
        this.renderCurrentScreen();
        return;
      }

      if (stepId === 'gender') {
        if (!this.selectedGender) {
          throw new Error(t('wizard.errSelectOption'));
        }
        const adultState = this.readAdultFieldsIfRendered();
        const nextProgress = saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 8,
            completedSteps: ['gender'],
            gender: this.selectedGender,
            ...(adultState.age ? { age: adultState.age } : {}),
            ...(adultState.adultConfirmed ? { adultConfirmed: true } : {}),
          },
          { merge: true }
        );
        this.progress = nextProgress;

        const remoteInput = buildWizardDatingProfileInput({
          displayName: identity.displayName || identity.username || 'Talk2TM',
          age: nextProgress.age,
          adultConfirmed: nextProgress.adultConfirmed,
          gender: nextProgress.gender,
          seeking: nextProgress.seeking,
          countryCode: nextProgress.nationality,
          city: nextProgress.city,
        });
        if (remoteInput) {
          await upsertOwnDatingProfileWithSyncMeta(identity.uid, identity.talk2tmId, remoteInput);
        }

        this.currentStep = 8;
        this.renderCurrentScreen();
        return;
      }

      // Step 8: photo
      if (this.selectedPhotoFile) {
        const adultState = this.readAdultFieldsIfRendered();
        const latestProgress = saveLocalOnboardingProgress(
          identity.uid,
          {
            ...(adultState.age ? { age: adultState.age } : {}),
            ...(adultState.adultConfirmed ? { adultConfirmed: true } : {}),
          },
          { merge: true }
        );
        this.progress = latestProgress;

        const remoteInput = buildWizardDatingProfileInput({
          displayName: identity.displayName || identity.username || 'Talk2TM',
          age: latestProgress.age,
          adultConfirmed: latestProgress.adultConfirmed,
          gender: latestProgress.gender,
          seeking: latestProgress.seeking,
          countryCode: latestProgress.nationality,
          city: latestProgress.city,
        });
        if (!remoteInput) {
          const missingStep = findFirstMissingDatingStepForWizard(latestProgress);
          if (missingStep !== null) {
            this.guidedStepBtn?.remove();
            const jumpBtn = document.createElement('button');
            jumpBtn.type = 'button';
            jumpBtn.className = 'ttm-lock-link';
            jumpBtn.textContent = `${t('common.back')} — ${t('wizard.stepProgress', {
              step: missingStep,
              total: ONBOARDING_WIZARD_STEPS.length,
            })}`;
            jumpBtn.addEventListener('click', () => {
              this.currentStep = missingStep;
              this.progress = saveLocalOnboardingProgress(
                identity.uid,
                { currentStep: missingStep },
                { merge: true }
              );
              this.renderCurrentScreen();
            });
            this.guidedStepBtn = jumpBtn;
            this.bodyEl.appendChild(jumpBtn);
          }
          throw new Error(t('wizard.errRequiredGeoForDating'));
        }
        const { profile } = await upsertOwnDatingProfileWithSyncMeta(
          identity.uid,
          identity.talk2tmId,
          remoteInput
        );
        const compressed = await compressImageToDatingWebP(this.selectedPhotoFile);
        await updateOwnDatingPhoto({
          uid: identity.uid,
          fileBlob: compressed.blob,
          blurDataUrl: compressed.blurDataUrl,
          existingProfile: profile,
        });
        saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 8,
            completedSteps: ['photo'],
            completed: true,
          },
          { merge: true }
        );
      } else {
        saveLocalOnboardingProgress(
          identity.uid,
          {
            currentStep: 8,
            skippedSteps: ['photo'],
            completed: true,
          },
          { merge: true }
        );
      }

      const completedPin = this.activePin;
      this.close();
      await this.callbacks.onCompleted(identity, completedPin);
    } catch (err) {
      if (this.mode === 'pin_setup') {
        if (this.pinStage === 'confirm' && this.authProvider === 'email_link') {
          // Falha ao selar o cofre local: mantém conta remota e pede apenas para redefinir o PIN local.
          this.pinStage = 'enter';
          this.pendingPinFirst = '';
          this.renderCurrentScreen();
        } else if (this.pin6WrapEl) {
          this.pin6Boxes.forEach((b) => {
            b.value = '';
            b.defaultValue = '';
          });
          this.pin6WrapEl.classList.remove('is-shake');
          this.pin6WrapEl.classList.add('is-shake');
          this.pin6Boxes[0]?.focus?.();
          this.syncPrimaryButtonState();
        }
      }
      this.setError(
        this.callbacks.extractError?.(err) ||
          (err instanceof Error ? err.message : t('app.unexpectedError'))
      );
    } finally {
      this.setBusy(false);
    }
  }
}
