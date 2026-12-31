/**
 * Talk2TM — Portal de Entrada "Midnight Silk & Smoked Glass"
 * Exibe:
 * - Palco atmosférico de seda escura com iluminação quente champanhe e safira
 * - Cabeçalho editorial discreto (assinatura de marca + seletor real de idioma EN/PT/ES/FR)
 * - Cartão central em vidro fumado com logótipo Talk2TM, conta selecionada neste dispositivo,
 *   identificador, palavra-passe/PIN e ações secundárias
 * - Três pilares de confiança discretos no rodapé
 * - Acesso administrativo discreto via ícone de câmara.
 */

import {
  LocalIdentity,
  getAllLocalIdentities,
  parseLoginIdentifier,
} from '../identity';
import { hashPhoneNumber } from '../utils/phone';
import { getCurrentLocale, setAppLocale, setAppLocaleSync, type SupportedLocale, t } from '../i18n';

const LOCK_LOCALE_ORDER: SupportedLocale[] = ['en', 'pt', 'es', 'fr'];
const EDITORIAL_LOCK_BG_URL = '/assets/lock-bg-editorial.webp';

export function getTalk2TMIconSvg(size: number = 64, className: string = 'ttm-brand-mark-svg'): string {
  return `<svg class="${className}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" aria-hidden="true"><circle cx="256" cy="256" r="244" fill="#2563EB"/><path fill="#FFFFFF" d="M168 134h120c28.7 0 52 23.3 52 52v50c0 28.7-23.3 52-52 52h-92l-46 30c-5.2 3.4-12-0.4-12-6.6v-25.2c-12.5-8.9-20-23.4-20-39.2v-61c0-28.7 23.3-52 50-52z"/><path fill="#FFFFFF" stroke="#2563EB" stroke-width="18" stroke-linejoin="round" d="M224 224h120c28.7 0 52 23.3 52 52v50c0 15.8-7.5 30.3-20 39.2v25.2c0 6.2-6.8 10-12 6.6l-46-30h-94c-28.7 0-52-23.3-52-52v-39c0-28.7 23.3-52 52-52z"/><path fill="#2563EB" d="M256 208c2.6 25.5 18.5 41.4 44 44-25.5 2.6-41.4 18.5-44 44-2.6-25.5-18.5-41.4-44-44 25.5-2.6 41.4-18.5 44-44z"/></svg>`;
}

export function resolveLocalProfileIdentifier(acc: LocalIdentity): string {
  const cleanUser = (acc.username || '').trim().replace(/^@+/, '');
  if (cleanUser) return `@${cleanUser}`;
  const cleanEmail = (acc.internalEmail || '').trim().toLowerCase();
  if (cleanEmail && !cleanEmail.endsWith('@talk2tm.internal')) return cleanEmail;
  return (acc.displayName || acc.talk2tmId || '').trim();
}

export interface Talk2TMLockCallbacks {
  onCheckCustomPin?: (
    displayValue: string,
    inputSequence: string,
    selectedUid?: string | null
  ) => Promise<boolean>;
  onLoginWithIdentifier?: (params: {
    identifier: string;
    pin: string;
    rememberOnDevice: boolean;
  }) => Promise<void>;
  onCheckPinAttemptBlocked?: () => { blocked: boolean; remainingMs: number } | null;
  onRecordFailedPinAttempt?: () => { blocked: boolean; remainingMs: number } | null;
  onOpenOnboarding: () => void;
  onOpenRecovery: () => void;
  onOpenLogin?: () => void;
  onOpenAdminCamera?: () => Promise<void> | void;
  onGoogleAuth?: () => Promise<void> | void;
  onRequestEmailLink?: (email: string) => Promise<{ email: string }>;
  onConfirmPendingEmailLink?: (email: string) => Promise<void>;
  onSelectLocale?: (locale: SupportedLocale) => void | Promise<void>;
  resolveAccountPhoto?: (uid: string) => string | undefined;
  extractError?: (err: unknown) => string;
}

export class Talk2TMLockScreen {
  private container: HTMLElement;
  private callbacks: Talk2TMLockCallbacks;

  private isVisible: boolean = false;
  private hasUnreadDotState: boolean = false;
  private selectedUid: string | null = null;
  private selectedAutoIdentifier: string = '';
  private quickCheckSeq: number = 0;
  private localeSwitchSeq: number = 0;
  private isSubmitting: boolean = false;
  private pointerRafId: number | null = null;

  private rootEl!: HTMLElement;
  private cardEl!: HTMLElement;
  private taglineTopEl!: HTMLElement;
  private taglineBottomEl!: HTMLElement;
  private adminCamBtnEl!: HTMLButtonElement;
  private isAdminCameraRunning: boolean = false;
  private langBtnEl!: HTMLButtonElement;
  private langCodeEl!: HTMLElement;
  private logoWrapEl!: HTMLElement;
  private unreadDotEl!: HTMLElement;
  private profilesBarEl!: HTMLElement;
  private accountModalBackdropEl!: HTMLElement;
  private accountModalBoxEl!: HTMLElement;
  private accountModalTitleEl!: HTMLElement;
  private accountModalCloseBtn!: HTMLButtonElement;
  private accountModalListEl!: HTMLElement;
  private accountModalOtherBtn!: HTMLButtonElement;
  private accountModalOtherTextEl!: HTMLElement;
  private accountModalLastFocusedEl: HTMLElement | null = null;
  private isAccountModalOpen: boolean = false;
  private formEl!: HTMLFormElement;
  private identifierFieldEl!: HTMLElement;
  private identifierHeaderEl!: HTMLElement;
  private identifierBackBtn!: HTMLButtonElement;
  private identifierLabelEl!: HTMLLabelElement;
  private identifierInput!: HTMLInputElement;
  private pinFieldEl!: HTMLElement;
  private pinLabelEl!: HTMLLabelElement;
  private pin6WrapEl!: HTMLElement;
  private pin6Boxes: HTMLInputElement[] = [];
  private pin6ShakeTimerId: ReturnType<typeof setTimeout> | null = null;
  private pinWrapEl!: HTMLElement;
  private pinInput!: HTMLInputElement;
  private pinToggleBtn!: HTMLButtonElement;
  private isPinRevealed = false;
  private isManualIdentifierOpen = false;
  private isLegacyFormExpanded = false;
  private isEmailConfirmOpen = false;
  private isEmailSending = false;
  private emailBlockEl!: HTMLElement;
  private emailLabelEl!: HTMLLabelElement;
  private emailInput!: HTMLInputElement;
  private emailSubmitBtn!: HTMLButtonElement;
  private emailSubmitTextEl!: HTMLElement;
  private emailNoticeEl!: HTMLElement;
  private emailOrSepEl!: HTMLElement;
  private emailConfirmWrapEl!: HTMLElement;
  private emailConfirmTitleEl!: HTMLElement;
  private emailConfirmInput!: HTMLInputElement;
  private emailConfirmBtn!: HTMLButtonElement;
  private emailConfirmCancelBtn!: HTMLButtonElement;
  private feedbackEl!: HTMLElement;
  private submitBtn!: HTMLButtonElement;
  private submitSpinnerEl!: HTMLElement;
  private submitTextEl!: HTMLElement;
  private contingencyBtnEl!: HTMLButtonElement;
  private googleBtnEl!: HTMLButtonElement;
  private googleBtnTextEl!: HTMLElement;
  private isGoogleAuthRunning = false;
  private createBtnEl!: HTMLButtonElement;
  private recoverBtnEl!: HTMLButtonElement;
  private pillarsFooterEl!: HTMLElement;
  private pillarPrivacyEl!: HTMLElement;
  private pillarPremiumEl!: HTMLElement;
  private pillarGlobalEl!: HTMLElement;
  private scrollCueBtn!: HTMLButtonElement;

  constructor(container: HTMLElement, callbacks: Talk2TMLockCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.buildDOM();
  }

  private createAmbientLayer(): HTMLElement {
    const ambient = document.createElement('div');
    ambient.className = 'ttm-lock-ambient';
    ambient.setAttribute('aria-hidden', 'true');

    ambient.innerHTML = `
      <div class="ttm-lock-orb ttm-lock-orb--warm"></div>
      <div class="ttm-lock-orb ttm-lock-orb--silk"></div>
      <div class="ttm-lock-orb ttm-lock-orb--indigo"></div>
      <svg class="ttm-lock-silk-svg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="ttmSilkFoldA" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#141c3c" stop-opacity="0.1"/>
            <stop offset="45%" stop-color="#4e6ee6" stop-opacity="0.22"/>
            <stop offset="82%" stop-color="#a5b8ff" stop-opacity="0.34"/>
            <stop offset="100%" stop-color="#f3c79e" stop-opacity="0.16"/>
          </linearGradient>
          <linearGradient id="ttmSilkFoldB" x1="10%" y1="90%" x2="90%" y2="10%">
            <stop offset="0%" stop-color="#d99b66" stop-opacity="0.18"/>
            <stop offset="40%" stop-color="#647ce2" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#c9d6ff" stop-opacity="0.42"/>
          </linearGradient>
          <linearGradient id="ttmSilkEdge" x1="0%" y1="80%" x2="100%" y2="15%">
            <stop offset="0%" stop-color="#e5b388" stop-opacity="0.15"/>
            <stop offset="50%" stop-color="#b4c6ff" stop-opacity="0.5"/>
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0.12"/>
          </linearGradient>
        </defs>
        <path d="M-80 760 C 260 470, 560 540, 840 360 C 1090 198, 1280 80, 1510 -40 L 1510 960 L -80 960 Z" fill="url(#ttmSilkFoldA)"/>
        <path d="M-120 840 C 190 590, 480 650, 760 520 C 1030 395, 1240 430, 1520 560 L 1520 960 L -120 960 Z" fill="url(#ttmSilkFoldB)" opacity="0.72"/>
        <path d="M-60 725 C 240 475, 550 535, 845 352 C 1095 196, 1275 88, 1500 -28" stroke="url(#ttmSilkEdge)" stroke-width="1.4" opacity="0.65"/>
        <path d="M-90 832 C 210 584, 490 644, 770 518 C 1040 396, 1255 432, 1515 554" stroke="url(#ttmSilkEdge)" stroke-width="1.2" opacity="0.52"/>
        <path d="M1040 -40 C 980 180, 1110 340, 1490 420" stroke="#9db5ff" stroke-width="1" stroke-opacity="0.22"/>
      </svg>
      <div class="ttm-lock-pearl ttm-lock-pearl--tr"></div>
      <div class="ttm-lock-pearl ttm-lock-pearl--bl"></div>
      <img class="ttm-lock-bg-img" alt="" aria-hidden="true" decoding="async" />
      <div class="ttm-lock-vignette"></div>
    `;

    const editorialBgImg = ambient.querySelector('.ttm-lock-bg-img') as HTMLImageElement | null;
    if (editorialBgImg) {
      this.attachEditorialBgImage(ambient, editorialBgImg);
    }

    return ambient;
  }

  /**
   * Liga o fundo editorial limpo (/assets/lock-bg-editorial.webp) diretamente ao slot .ttm-lock-bg-img,
   * mantendo o fallback CSS + SVG Midnight Silk intacto antes do carregamento ou em caso de falha.
   */
  private attachEditorialBgImage(ambient: HTMLElement, imgEl: HTMLImageElement): void {
    imgEl.addEventListener('load', () => {
      if (imgEl.naturalWidth > 0) {
        ambient.classList.add('has-editorial-bg');
      }
    });
    imgEl.addEventListener('error', () => {
      ambient.classList.remove('has-editorial-bg');
      imgEl.removeAttribute('src');
    });

    imgEl.loading = 'eager';
    imgEl.src = EDITORIAL_LOCK_BG_URL;

    if (imgEl.complete && imgEl.naturalWidth > 0) {
      ambient.classList.add('has-editorial-bg');
    }
  }

  private buildDOM(): void {
    this.rootEl = document.createElement('div');
    this.rootEl.id = 'ttm-lock-screen';
    this.rootEl.className = 'ttm-lock-shell';
    this.rootEl.style.display = 'none';

    this.rootEl.appendChild(this.createAmbientLayer());

    // 1. Cabeçalho editorial superior (Assinatura discreta + Seletor de idioma funcional)
    const topBarEl = document.createElement('header');
    topBarEl.className = 'ttm-lock-topbar';

    const editorialEl = document.createElement('div');
    editorialEl.className = 'ttm-lock-editorial';

    const editorialTick = document.createElement('span');
    editorialTick.className = 'ttm-lock-editorial-tick';
    editorialTick.setAttribute('aria-hidden', 'true');

    const editorialTextWrap = document.createElement('div');
    editorialTextWrap.className = 'ttm-lock-editorial-copy';

    this.taglineTopEl = document.createElement('p');
    this.taglineTopEl.className = 'ttm-lock-tagline-top';
    this.taglineTopEl.textContent = t('lock.taglineTop');

    this.taglineBottomEl = document.createElement('p');
    this.taglineBottomEl.className = 'ttm-lock-tagline-bottom';
    this.taglineBottomEl.textContent = t('lock.taglineBottom');

    editorialTextWrap.appendChild(this.taglineTopEl);
    editorialTextWrap.appendChild(this.taglineBottomEl);
    editorialEl.appendChild(editorialTick);
    editorialEl.appendChild(editorialTextWrap);

    const topActionsEl = document.createElement('div');
    topActionsEl.className = 'ttm-lock-top-actions';

    this.adminCamBtnEl = document.createElement('button');
    this.adminCamBtnEl.type = 'button';
    this.adminCamBtnEl.className = 'ttm-lock-admin-cam-btn';
    this.adminCamBtnEl.setAttribute('aria-label', t('lock.adminCameraAria'));
    const cameraDotEl = document.createElement('span');
    cameraDotEl.className = 'ttm-lock-camera-dot';
    cameraDotEl.setAttribute('aria-hidden', 'true');
    this.adminCamBtnEl.appendChild(cameraDotEl);
    this.adminCamBtnEl.addEventListener('click', () => {
      void this.handleAdminCameraClick();
    });

    this.langBtnEl = document.createElement('button');
    this.langBtnEl.type = 'button';
    this.langBtnEl.className = 'ttm-lock-lang-btn';

    const globeIcon = document.createElement('span');
    globeIcon.className = 'ttm-lock-lang-icon';
    globeIcon.setAttribute('aria-hidden', 'true');
    globeIcon.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>';

    this.langCodeEl = document.createElement('span');
    this.langCodeEl.className = 'ttm-lock-lang-code';

    const chevronIcon = document.createElement('span');
    chevronIcon.className = 'ttm-lock-lang-chevron';
    chevronIcon.setAttribute('aria-hidden', 'true');
    chevronIcon.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';

    this.langBtnEl.appendChild(globeIcon);
    this.langBtnEl.appendChild(this.langCodeEl);
    this.langBtnEl.appendChild(chevronIcon);
    this.langBtnEl.addEventListener('click', () => {
      void this.cycleLocale();
    });

    topActionsEl.appendChild(this.langBtnEl);
    topBarEl.appendChild(editorialEl);
    topBarEl.appendChild(this.adminCamBtnEl);
    topBarEl.appendChild(topActionsEl);

    // 2. Palco central + Cartão de Vidro Fumado
    const stageEl = document.createElement('main');
    stageEl.className = 'ttm-lock-stage';

    this.cardEl = document.createElement('section');
    this.cardEl.className = 'ttm-lock-card';
    this.cardEl.setAttribute('aria-label', 'Talk2TM');

    const cardSheenEl = document.createElement('div');
    cardSheenEl.className = 'ttm-lock-card-sheen';
    cardSheenEl.setAttribute('aria-hidden', 'true');
    this.cardEl.appendChild(cardSheenEl);

    // 2a. Logótipo e identidade Talk2TM
    const heroEl = document.createElement('div');
    heroEl.className = 'ttm-lock-hero';

    this.logoWrapEl = document.createElement('div');
    this.logoWrapEl.className = 'ttm-lock-logo-wrap';

    const logoImgEl = document.createElement('img');
    logoImgEl.className = 'ttm-lock-logo';
    logoImgEl.src = '/assets/aistudio/talk2tm-logo-transparent.png';
    logoImgEl.alt = 'Talk2TM';
    logoImgEl.width = 72;
    logoImgEl.height = 72;
    logoImgEl.decoding = 'async';
    this.logoWrapEl.appendChild(logoImgEl);

    this.unreadDotEl = document.createElement('span');
    this.unreadDotEl.className = 'ttm-lock-unread-dot';
    this.unreadDotEl.setAttribute('aria-label', t('lock.unreadLabel'));
    this.unreadDotEl.title = t('lock.unreadLabel');
    this.logoWrapEl.appendChild(this.unreadDotEl);

    const titleEl = document.createElement('h1');
    titleEl.className = 'ttm-lock-title';
    titleEl.textContent = 'Talk2TM';

    heroEl.appendChild(this.logoWrapEl);
    heroEl.appendChild(titleEl);

    // 2b. Seletor de contas guardadas neste aparelho
    this.profilesBarEl = document.createElement('div');
    this.profilesBarEl.className = 'ttm-lock-profiles';
    this.profilesBarEl.style.display = 'none';

    // 2c. Formulário de autenticação limpo
    this.formEl = document.createElement('form');
    this.formEl.className = 'ttm-form ttm-lock-form';
    this.formEl.noValidate = true;

    this.identifierFieldEl = document.createElement('div');
    this.identifierFieldEl.className = 'ttm-lock-field';

    this.identifierHeaderEl = document.createElement('div');
    this.identifierHeaderEl.className = 'ttm-lock-id-head';
    this.identifierHeaderEl.style.display = 'none';

    this.identifierBackBtn = document.createElement('button');
    this.identifierBackBtn.type = 'button';
    this.identifierBackBtn.className = 'ttm-lock-link ttm-lock-back-link';
    this.identifierBackBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg><span>${t('common.back')}</span>`;
    this.identifierBackBtn.setAttribute('aria-label', t('common.back'));
    this.identifierBackBtn.addEventListener('click', () => {
      const accounts = getAllLocalIdentities();
      if (this.isLegacyFormExpanded && accounts.length === 0) {
        this.isLegacyFormExpanded = false;
        this.clearFeedback();
        this.syncIdentifierFieldVisibility();
        setTimeout(() => this.emailInput?.focus(), 20);
        return;
      }
      if (accounts.length > 0) {
        this.isLegacyFormExpanded = false;
        this.selectLocalProfile(accounts[0].uid, true);
      }
    });
    this.identifierHeaderEl.appendChild(this.identifierBackBtn);

    this.identifierLabelEl = document.createElement('label');
    this.identifierLabelEl.className = 'sr-only';
    this.identifierLabelEl.htmlFor = 'ttm-login-identifier';
    this.identifierLabelEl.textContent = t('lock.identifierLabel');

    this.identifierInput = document.createElement('input');
    this.identifierInput.type = 'text';
    this.identifierInput.id = 'ttm-login-identifier';
    this.identifierInput.className = 'ttm-input ttm-input-left ttm-lock-input';
    this.identifierInput.placeholder = t('login.identifierPlaceholder');
    this.identifierInput.autocomplete = 'username';
    this.identifierInput.autocapitalize = 'none';
    this.identifierInput.spellcheck = false;
    this.identifierInput.maxLength = 120;
    this.identifierInput.addEventListener('input', () => {
      this.handleIdentifierInput();
    });

    this.identifierFieldEl.appendChild(this.identifierHeaderEl);
    this.identifierFieldEl.appendChild(this.identifierLabelEl);
    this.identifierFieldEl.appendChild(this.identifierInput);

    this.pinFieldEl = document.createElement('div');
    this.pinFieldEl.className = 'ttm-lock-field ttm-lock-pin-field';

    this.pinLabelEl = document.createElement('label');
    this.pinLabelEl.className = 'sr-only';
    this.pinLabelEl.htmlFor = 'ttm-login-pin';
    this.pinLabelEl.textContent = t('lock.pinLabel');

    this.pinWrapEl = document.createElement('div');
    this.pinWrapEl.className = 'ttm-lock-pin-wrap';

    this.pinInput = document.createElement('input');
    this.pinInput.type = 'password';
    this.pinInput.id = 'ttm-login-pin';
    this.pinInput.className = 'ttm-input ttm-input-left ttm-lock-input ttm-lock-pin-input';
    this.pinInput.inputMode = 'numeric';
    this.pinInput.pattern = '[0-9]*';
    this.pinInput.maxLength = 128;
    this.pinInput.autocomplete = 'current-password';
    this.pinInput.placeholder = t('login.pinPlaceholder');
    this.pinInput.setAttribute('aria-label', t('lock.pinLabel'));

    this.pinInput.addEventListener('input', () => {
      const raw = this.pinInput.value;
      const digitsOnly = raw.replace(/\D/g, '');
      if (raw !== digitsOnly) {
        this.pinInput.value = digitsOnly;
      }
      this.handlePinInput();
    });

    this.pinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.handleSubmit();
      }
    });

    this.pinInput.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasted = e.clipboardData?.getData('text') || '';
      const digits = pasted.replace(/\D/g, '');
      if (!digits) return;
      const start = this.pinInput.selectionStart ?? this.pinInput.value.length;
      const end = this.pinInput.selectionEnd ?? start;
      const before = this.pinInput.value.slice(0, start);
      const after = this.pinInput.value.slice(end);
      const maxLen = this.pinInput.maxLength > 0 ? this.pinInput.maxLength : 128;
      const nextVal = (before + digits + after).slice(0, maxLen);
      this.pinInput.value = nextVal;
      const nextCursor = Math.min(nextVal.length, start + digits.length);
      try {
        this.pinInput.setSelectionRange(nextCursor, nextCursor);
      } catch {
        // Ignora caso type não permita seleção num ambiente headless
      }
      this.handlePinInput();
    });

    this.pinToggleBtn = document.createElement('button');
    this.pinToggleBtn.type = 'button';
    this.pinToggleBtn.className = 'ttm-lock-pin-eye-btn ttm-lock-pin-show-btn';
    this.pinToggleBtn.setAttribute('aria-pressed', 'false');
    this.pinToggleBtn.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    this.syncPinVisibilityUI();
    this.pinToggleBtn.addEventListener('click', () => {
      this.isPinRevealed = !this.isPinRevealed;
      this.syncPinVisibilityUI();
    });

    this.pinWrapEl.appendChild(this.pinInput);
    this.pinWrapEl.appendChild(this.pinToggleBtn);

    // PinPad6 estrito para modo returning-device (6 quadradinhos separados [0..5])
    this.pin6WrapEl = document.createElement('div');
    this.pin6WrapEl.className = 'ttm-lock-pin6';
    this.pin6WrapEl.setAttribute('role', 'group');
    this.pin6WrapEl.setAttribute('aria-label', t('lock.pinLabel'));
    this.pin6Boxes = [];
    for (let i = 0; i < 6; i++) {
      const box = document.createElement('input');
      box.type = 'password';
      box.className = 'ttm-lock-pin6-box';
      box.inputMode = 'numeric';
      box.pattern = '[0-9]*';
      box.maxLength = 1;
      box.autocomplete = i === 0 ? 'one-time-code' : 'off';
      box.setAttribute('data-pin-index', String(i));
      box.setAttribute('aria-label', t('lock.pinDigitAria', { index: i + 1 }));

      box.addEventListener('input', () => {
        this.clearFeedback();
        const raw = box.value || '';
        const digits = raw.replace(/\D/g, '');
        if (!digits) {
          box.value = '';
          return;
        }
        if (digits.length > 1) {
          this.fillPin6FromIndex(digits.length >= 6 ? 0 : i, digits);
          return;
        }
        box.value = digits;
        if (i < 5) {
          this.pin6Boxes[i + 1]?.focus();
        }
        if (this.getPin6Value().length === 6) {
          void this.submitPin6Auto();
        }
      });

      box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace') {
          if (box.value) {
            box.value = '';
          } else if (i > 0) {
            e.preventDefault();
            this.pin6Boxes[i - 1].value = '';
            this.pin6Boxes[i - 1].focus();
          }
          return;
        }
        if (e.key === 'ArrowLeft' && i > 0) {
          e.preventDefault();
          this.pin6Boxes[i - 1].focus();
          return;
        }
        if (e.key === 'ArrowRight' && i < 5) {
          e.preventDefault();
          this.pin6Boxes[i + 1].focus();
        }
      });

      box.addEventListener('paste', (e) => {
        e.preventDefault();
        const pasted = e.clipboardData?.getData('text') || '';
        const digits = pasted.replace(/\D/g, '');
        if (!digits) return;
        const startAt = digits.length >= 6 ? 0 : i;
        this.fillPin6FromIndex(startAt, digits);
      });

      this.pin6Boxes.push(box);
      this.pin6WrapEl.appendChild(box);
    }

    this.pinFieldEl.appendChild(this.pinLabelEl);
    this.pinFieldEl.appendChild(this.pin6WrapEl);
    this.pinFieldEl.appendChild(this.pinWrapEl);

    this.feedbackEl = document.createElement('div');
    this.feedbackEl.id = 'ttm-lock-feedback';
    this.feedbackEl.className = 'ttm-error ttm-lock-feedback';
    this.feedbackEl.setAttribute('role', 'alert');
    this.feedbackEl.setAttribute('aria-live', 'polite');
    this.feedbackEl.textContent = '';

    this.submitBtn = document.createElement('button');
    this.submitBtn.type = 'submit';
    this.submitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large ttm-lock-submit-btn';

    this.submitSpinnerEl = document.createElement('span');
    this.submitSpinnerEl.className = 'ttm-lock-submit-spinner';
    this.submitSpinnerEl.setAttribute('aria-hidden', 'true');
    this.submitSpinnerEl.style.display = 'none';

    this.submitTextEl = document.createElement('span');
    this.submitTextEl.textContent = t('login.submitBtn');

    this.submitBtn.appendChild(this.submitSpinnerEl);
    this.submitBtn.appendChild(this.submitTextEl);

    this.contingencyBtnEl = document.createElement('button');
    this.contingencyBtnEl.type = 'button';
    this.contingencyBtnEl.className = 'ttm-lock-link ttm-lock-contingency-btn';
    this.contingencyBtnEl.textContent = t('lock.contingencyBtn');
    this.contingencyBtnEl.addEventListener('click', () => {
      this.isManualIdentifierOpen = true;
      this.isLegacyFormExpanded = true;
      this.isEmailConfirmOpen = false;
      this.clearPinInput();
      this.clearFeedback();
      this.syncIdentifierFieldVisibility();
      setTimeout(() => {
        if (this.isVisible) {
          if (this.selectedUid) {
            this.pinInput?.focus();
          } else {
            this.identifierInput?.focus();
          }
        }
      }, 20);
    });

    // Fluxo passwordless minimalista: E-mail + Continuar (sem exigir palavra-passe tradicional)
    this.emailBlockEl = document.createElement('div');
    this.emailBlockEl.className = 'ttm-lock-email-block';

    this.emailLabelEl = document.createElement('label');
    this.emailLabelEl.className = 'sr-only';
    this.emailLabelEl.htmlFor = 'ttm-email-link-input';
    this.emailLabelEl.textContent = t('lock.emailLabel');

    this.emailInput = document.createElement('input');
    this.emailInput.type = 'email';
    this.emailInput.id = 'ttm-email-link-input';
    this.emailInput.className = 'ttm-input ttm-input-left ttm-lock-input';
    this.emailInput.placeholder = t('lock.emailPlaceholder');
    this.emailInput.autocomplete = 'email';
    this.emailInput.autocapitalize = 'none';
    this.emailInput.spellcheck = false;
    this.emailInput.maxLength = 120;
    this.emailInput.addEventListener('input', () => {
      this.clearFeedback();
      if (this.emailNoticeEl) this.emailNoticeEl.textContent = '';
    });
    this.emailInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.handleEmailLinkRequest();
      }
    });

    this.emailSubmitBtn = document.createElement('button');
    this.emailSubmitBtn.type = 'button';
    this.emailSubmitBtn.id = 'ttm-email-link-submit-btn';
    this.emailSubmitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large ttm-lock-email-submit-btn';
    this.emailSubmitTextEl = document.createElement('span');
    this.emailSubmitTextEl.textContent = t('lock.emailContinueBtn');
    this.emailSubmitBtn.appendChild(this.emailSubmitTextEl);
    this.emailSubmitBtn.addEventListener('click', () => {
      void this.handleEmailLinkRequest();
    });

    this.emailNoticeEl = document.createElement('div');
    this.emailNoticeEl.id = 'ttm-email-link-notice';
    this.emailNoticeEl.className = 'ttm-lock-email-notice';
    this.emailNoticeEl.setAttribute('role', 'status');
    this.emailNoticeEl.setAttribute('aria-live', 'polite');

    this.emailOrSepEl = document.createElement('div');
    this.emailOrSepEl.className = 'ttm-lock-or-sep';
    this.emailOrSepEl.textContent = t('lock.emailOrDivider');

    this.emailBlockEl.appendChild(this.emailLabelEl);
    this.emailBlockEl.appendChild(this.emailInput);
    this.emailBlockEl.appendChild(this.emailSubmitBtn);
    this.emailBlockEl.appendChild(this.emailNoticeEl);
    this.emailBlockEl.appendChild(this.emailOrSepEl);

    // Confirmação leve de e-mail para Email Link aberto noutro dispositivo
    this.emailConfirmWrapEl = document.createElement('div');
    this.emailConfirmWrapEl.className = 'ttm-lock-email-confirm';
    this.emailConfirmWrapEl.style.display = 'none';

    this.emailConfirmTitleEl = document.createElement('p');
    this.emailConfirmTitleEl.className = 'ttm-lock-email-confirm-title';
    this.emailConfirmTitleEl.textContent = t('lock.emailConfirmTitle');

    this.emailConfirmInput = document.createElement('input');
    this.emailConfirmInput.type = 'email';
    this.emailConfirmInput.id = 'ttm-email-link-confirm-input';
    this.emailConfirmInput.className = 'ttm-input ttm-input-left ttm-lock-input';
    this.emailConfirmInput.placeholder = t('lock.emailPlaceholder');
    this.emailConfirmInput.autocomplete = 'email';
    this.emailConfirmInput.autocapitalize = 'none';
    this.emailConfirmInput.spellcheck = false;
    this.emailConfirmInput.maxLength = 120;
    this.emailConfirmInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.handleEmailLinkConfirm();
      }
    });

    this.emailConfirmBtn = document.createElement('button');
    this.emailConfirmBtn.type = 'button';
    this.emailConfirmBtn.id = 'ttm-email-link-confirm-btn';
    this.emailConfirmBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
    this.emailConfirmBtn.textContent = t('lock.emailConfirmBtn');
    this.emailConfirmBtn.addEventListener('click', () => {
      void this.handleEmailLinkConfirm();
    });

    this.emailConfirmCancelBtn = document.createElement('button');
    this.emailConfirmCancelBtn.type = 'button';
    this.emailConfirmCancelBtn.className = 'ttm-lock-link';
    this.emailConfirmCancelBtn.textContent = t('lock.emailConfirmCancelBtn');
    this.emailConfirmCancelBtn.addEventListener('click', () => {
      this.isEmailConfirmOpen = false;
      if (this.emailConfirmInput) this.emailConfirmInput.value = '';
      this.clearFeedback();
      this.syncIdentifierFieldVisibility();
    });

    this.emailConfirmWrapEl.appendChild(this.emailConfirmTitleEl);
    this.emailConfirmWrapEl.appendChild(this.emailConfirmInput);
    this.emailConfirmWrapEl.appendChild(this.emailConfirmBtn);
    this.emailConfirmWrapEl.appendChild(this.emailConfirmCancelBtn);

    this.googleBtnEl = document.createElement('button');
    this.googleBtnEl.type = 'button';
    this.googleBtnEl.className = 'ttm-lock-google-btn';
    const googleIcon = document.createElement('span');
    googleIcon.className = 'ttm-lock-google-icon';
    googleIcon.setAttribute('aria-hidden', 'true');
    googleIcon.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.05 3.02l3.31 2.57c1.93-1.78 3.04-4.4 3.04-7.5 0-.72-.06-1.41-.19-2.08H12z"/><path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.43l-3.31-2.57c-.92.62-2.1.99-3.31.99-2.55 0-4.71-1.72-5.48-4.04H3.1v2.64A9.99 9.99 0 0 0 12 22z"/><path fill="#4A90E2" d="M6.52 13.95A5.99 5.99 0 0 1 6.2 12c0-.68.12-1.33.32-1.95V7.41H3.1A9.99 9.99 0 0 0 2 12c0 1.61.39 3.13 1.1 4.59l3.42-2.64z"/><path fill="#FBBC05" d="M12 6.01c1.47 0 2.79.5 3.83 1.5l2.87-2.87C16.95 2.98 14.7 2 12 2a9.99 9.99 0 0 0-8.9 5.41l3.42 2.64C7.29 7.73 9.45 6.01 12 6.01z"/></svg>';
    this.googleBtnTextEl = document.createElement('span');
    this.googleBtnTextEl.textContent = t('lock.googleContinueBtn');
    this.googleBtnEl.appendChild(googleIcon);
    this.googleBtnEl.appendChild(this.googleBtnTextEl);
    this.googleBtnEl.addEventListener('click', () => {
      void this.handleGoogleClick();
    });

    this.formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSubmit();
    });

    this.formEl.appendChild(this.emailConfirmWrapEl);
    this.formEl.appendChild(this.emailBlockEl);
    this.formEl.appendChild(this.identifierFieldEl);
    this.formEl.appendChild(this.pinFieldEl);
    this.formEl.appendChild(this.feedbackEl);
    this.formEl.appendChild(this.submitBtn);
    this.formEl.appendChild(this.googleBtnEl);
    this.formEl.appendChild(this.contingencyBtnEl);

    // 2d. Ligações secundárias no cartão
    const footerActions = document.createElement('div');
    footerActions.className = 'ttm-lock-footer';

    this.createBtnEl = document.createElement('button');
    this.createBtnEl.type = 'button';
    this.createBtnEl.className = 'ttm-lock-link';
    this.createBtnEl.textContent = t('lock.createAccount');
    this.createBtnEl.addEventListener('click', () => {
      this.callbacks.onOpenOnboarding();
    });

    const sep = document.createElement('span');
    sep.className = 'ttm-lock-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '·';

    this.recoverBtnEl = document.createElement('button');
    this.recoverBtnEl.type = 'button';
    this.recoverBtnEl.className = 'ttm-lock-link';
    this.recoverBtnEl.textContent = t('lock.recoverAccess');
    this.recoverBtnEl.addEventListener('click', () => {
      this.callbacks.onOpenRecovery();
    });

    footerActions.appendChild(this.createBtnEl);
    footerActions.appendChild(sep);
    footerActions.appendChild(this.recoverBtnEl);

    this.cardEl.appendChild(heroEl);
    this.cardEl.appendChild(this.profilesBarEl);
    this.cardEl.appendChild(this.formEl);
    this.cardEl.appendChild(footerActions);
    stageEl.appendChild(this.cardEl);

    // 3. Rodapé discreto com 3 pilares internacionais
    this.pillarsFooterEl = document.createElement('footer');
    this.pillarsFooterEl.className = 'ttm-lock-pillars';

    const pillarsGrid = document.createElement('div');
    pillarsGrid.className = 'ttm-lock-pillars-grid';

    const pillar1 = document.createElement('div');
    pillar1.className = 'ttm-lock-pillar';
    pillar1.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>';
    this.pillarPrivacyEl = document.createElement('span');
    this.pillarPrivacyEl.className = 'ttm-lock-pillar-text';
    pillar1.appendChild(this.pillarPrivacyEl);

    const pillar2 = document.createElement('div');
    pillar2.className = 'ttm-lock-pillar';
    pillar2.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/></svg>';
    this.pillarPremiumEl = document.createElement('span');
    this.pillarPremiumEl.className = 'ttm-lock-pillar-text';
    pillar2.appendChild(this.pillarPremiumEl);

    const pillar3 = document.createElement('div');
    pillar3.className = 'ttm-lock-pillar';
    pillar3.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>';
    this.pillarGlobalEl = document.createElement('span');
    this.pillarGlobalEl.className = 'ttm-lock-pillar-text';
    pillar3.appendChild(this.pillarGlobalEl);

    pillarsGrid.appendChild(pillar1);
    pillarsGrid.appendChild(pillar2);
    pillarsGrid.appendChild(pillar3);
    this.pillarsFooterEl.appendChild(pillarsGrid);

    this.scrollCueBtn = document.createElement('button');
    this.scrollCueBtn.type = 'button';
    this.scrollCueBtn.className = 'ttm-lock-scroll-btn';
    this.scrollCueBtn.setAttribute('aria-label', t('lock.scrollIndicatorsAria'));
    this.scrollCueBtn.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    this.scrollCueBtn.addEventListener('click', () => {
      this.handleScrollCueClick();
    });

    // 4. Modal único para escolher entre contas guardadas ou entrar noutra conta
    this.accountModalBackdropEl = document.createElement('div');
    this.accountModalBackdropEl.className = 'ttm-modal-backdrop ttm-lock-modal-backdrop';
    this.accountModalBackdropEl.setAttribute('role', 'dialog');
    this.accountModalBackdropEl.setAttribute('aria-modal', 'true');
    this.accountModalBackdropEl.setAttribute('aria-labelledby', 'ttm-lock-modal-title');
    this.accountModalBackdropEl.style.display = 'none';
    this.accountModalBackdropEl.addEventListener('click', (e) => {
      if (e.target === this.accountModalBackdropEl) {
        this.closeAccountModal(true);
      }
    });

    this.accountModalBoxEl = document.createElement('div');
    this.accountModalBoxEl.className = 'ttm-modal-box ttm-lock-modal-box';

    const modalHeader = document.createElement('div');
    modalHeader.className = 'ttm-lock-modal-header';

    this.accountModalTitleEl = document.createElement('h2');
    this.accountModalTitleEl.id = 'ttm-lock-modal-title';
    this.accountModalTitleEl.className = 'ttm-lock-modal-title';
    this.accountModalTitleEl.textContent = t('lock.chooseAccountTitle');

    this.accountModalCloseBtn = document.createElement('button');
    this.accountModalCloseBtn.type = 'button';
    this.accountModalCloseBtn.className = 'ttm-lock-modal-close';
    this.accountModalCloseBtn.setAttribute('aria-label', t('common.close'));
    this.accountModalCloseBtn.textContent = '×';
    this.accountModalCloseBtn.addEventListener('click', () => {
      this.closeAccountModal(true);
    });

    modalHeader.appendChild(this.accountModalTitleEl);
    modalHeader.appendChild(this.accountModalCloseBtn);

    this.accountModalListEl = document.createElement('div');
    this.accountModalListEl.className = 'ttm-lock-modal-list';

    this.accountModalOtherBtn = document.createElement('button');
    this.accountModalOtherBtn.type = 'button';
    this.accountModalOtherBtn.className = 'ttm-lock-modal-other';

    const otherIcon = document.createElement('span');
    otherIcon.className = 'ttm-lock-account-avatar is-plus';
    otherIcon.setAttribute('aria-hidden', 'true');
    otherIcon.textContent = '+';

    this.accountModalOtherTextEl = document.createElement('span');
    this.accountModalOtherTextEl.className = 'ttm-lock-modal-other-text';
    this.accountModalOtherTextEl.textContent = t('lock.useAnotherAccountOption');

    this.accountModalOtherBtn.appendChild(otherIcon);
    this.accountModalOtherBtn.appendChild(this.accountModalOtherTextEl);
    this.accountModalOtherBtn.addEventListener('click', () => {
      this.closeAccountModal(false);
      this.clearToOtherAccount(true);
    });

    this.accountModalBoxEl.appendChild(modalHeader);
    this.accountModalBoxEl.appendChild(this.accountModalListEl);
    this.accountModalBoxEl.appendChild(this.accountModalOtherBtn);

    this.accountModalBackdropEl.appendChild(this.accountModalBoxEl);

    this.rootEl.addEventListener('keydown', (e) => {
      if (this.isAccountModalOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.closeAccountModal(true);
          return;
        }
        if (e.key === 'Tab') {
          this.trapAccountModalFocus(e);
          return;
        }
      }
    });

    this.rootEl.addEventListener(
      'scroll',
      () => {
        this.syncScrollCueState();
      },
      { passive: true }
    );

    this.rootEl.addEventListener(
      'pointermove',
      (e) => {
        if (!this.isVisible || e.pointerType === 'touch') return;
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
          if (
            !window.matchMedia('(hover: hover) and (pointer: fine)').matches ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ) {
            return;
          }
        }
        if (this.pointerRafId !== null) return;
        const clientX = e.clientX;
        const clientY = e.clientY;
        this.pointerRafId = window.requestAnimationFrame(() => {
          this.pointerRafId = null;
          const rect = this.cardEl.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const xPct = (((clientX - rect.left) / rect.width) * 100).toFixed(1);
          const yPct = (((clientY - rect.top) / rect.height) * 100).toFixed(1);
          this.cardEl.style.setProperty('--lock-mx', `${xPct}%`);
          this.cardEl.style.setProperty('--lock-my', `${yPct}%`);
        });
      },
      { passive: true }
    );

    this.rootEl.appendChild(topBarEl);
    this.rootEl.appendChild(stageEl);
    this.rootEl.appendChild(this.pillarsFooterEl);
    this.rootEl.appendChild(this.scrollCueBtn);
    this.rootEl.appendChild(this.accountModalBackdropEl);
    this.container.appendChild(this.rootEl);

    this.refreshLocale();
  }

  private getPreferredScrollBehavior(): ScrollBehavior {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return 'auto';
    }
    return 'smooth';
  }

  private isScrolledNearBottom(): boolean {
    if (!this.rootEl) return false;
    const maxScroll = Math.max(0, this.rootEl.scrollHeight - this.rootEl.clientHeight);
    return maxScroll > 20 && this.rootEl.scrollTop >= maxScroll - 24;
  }

  private syncScrollCueState(): void {
    if (!this.scrollCueBtn) return;
    this.scrollCueBtn.classList.toggle('is-at-bottom', this.isScrolledNearBottom());
  }

  private handleScrollCueClick(): void {
    const behavior = this.getPreferredScrollBehavior();
    if (this.isScrolledNearBottom()) {
      this.rootEl?.scrollTo?.({ top: 0, behavior });
      return;
    }
    if (typeof this.pillarsFooterEl?.scrollIntoView === 'function') {
      this.pillarsFooterEl.scrollIntoView({ behavior, block: 'end' });
    }
    if (typeof this.rootEl?.scrollTo === 'function') {
      this.rootEl.scrollTo({ top: this.rootEl.scrollHeight, behavior });
    }
  }

  private async cycleLocale(): Promise<void> {
    const seq = ++this.localeSwitchSeq;
    const current = getCurrentLocale();
    const idx = LOCK_LOCALE_ORDER.indexOf(current);
    const nextLocale = LOCK_LOCALE_ORDER[(idx + 1) % LOCK_LOCALE_ORDER.length];
    this.clearFeedback();
    if (this.callbacks.onSelectLocale) {
      await Promise.resolve(this.callbacks.onSelectLocale(nextLocale));
    } else {
      try {
        await setAppLocale(nextLocale);
      } catch {
        setAppLocaleSync(nextLocale);
      }
    }
    if (seq === this.localeSwitchSeq) {
      this.refreshLocale();
    }
  }

  private renderPillarLines(el: HTMLElement, line1: string, line2: string): void {
    el.textContent = '';
    el.appendChild(document.createTextNode(line1));
    if (line2.trim()) {
      el.appendChild(document.createElement('br'));
      el.appendChild(document.createTextNode(line2));
    }
  }

  private setSubmittingState(submitting: boolean): void {
    this.isSubmitting = submitting;
    this.submitBtn.disabled = submitting;
    this.submitBtn.classList.toggle('is-submitting', submitting);
    this.submitSpinnerEl.style.display = submitting ? 'inline-block' : 'none';
    this.submitTextEl.textContent = submitting ? t('login.submittingBtn') : t('login.submitBtn');
  }

  private buildAccountAvatarEl(acc: LocalIdentity): HTMLElement {
    const avatarWrap = document.createElement('span');
    avatarWrap.className = 'ttm-lock-account-avatar';
    avatarWrap.setAttribute('aria-hidden', 'true');

    const rawName = (acc.displayName || acc.username || 'U').trim();
    const initialLetter = rawName.charAt(0).toUpperCase() || 'U';
    const photoUrl = this.callbacks.resolveAccountPhoto?.(acc.uid);
    if (photoUrl) {
      const img = document.createElement('img');
      img.src = photoUrl;
      img.alt = '';
      img.loading = 'eager';
      img.addEventListener('error', () => {
        avatarWrap.textContent = initialLetter;
      });
      avatarWrap.appendChild(img);
    } else {
      avatarWrap.textContent = initialLetter;
    }
    return avatarWrap;
  }

  private renderLocalProfiles(): void {
    const accounts = getAllLocalIdentities();
    if (this.selectedUid && !accounts.some((a) => a.uid === this.selectedUid)) {
      this.selectedUid = null;
      this.selectedAutoIdentifier = '';
    }

    if (accounts.length === 0) {
      this.profilesBarEl.innerHTML = '';
      this.profilesBarEl.style.display = 'none';
      this.closeAccountModal();
      return;
    }

    this.profilesBarEl.innerHTML = '';
    this.profilesBarEl.style.display = 'block';

    const selectedAcc = this.selectedUid
      ? accounts.find((a) => a.uid === this.selectedUid) || null
      : null;

    const triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.className = `ttm-lock-account-trigger ${selectedAcc ? 'has-selected' : 'is-empty'}`;
    triggerBtn.setAttribute('aria-haspopup', 'dialog');
    triggerBtn.setAttribute('aria-expanded', String(this.isAccountModalOpen));

    if (selectedAcc) {
      const avatarEl = this.buildAccountAvatarEl(selectedAcc);
      const infoWrap = document.createElement('span');
      infoWrap.className = 'ttm-lock-account-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'ttm-lock-account-name';
      nameEl.textContent = (selectedAcc.displayName || selectedAcc.username || selectedAcc.talk2tmId).trim();

      const subEl = document.createElement('span');
      subEl.className = 'ttm-lock-account-sub';
      subEl.textContent = resolveLocalProfileIdentifier(selectedAcc);

      infoWrap.appendChild(nameEl);
      infoWrap.appendChild(subEl);

      const actionWrap = document.createElement('span');
      actionWrap.className = 'ttm-lock-account-action';
      actionWrap.innerHTML = `<span>${t('lock.switchProfileBtn')}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>`;

      triggerBtn.appendChild(avatarEl);
      triggerBtn.appendChild(infoWrap);
      triggerBtn.appendChild(actionWrap);
    } else {
      const iconEl = document.createElement('span');
      iconEl.className = 'ttm-lock-account-avatar is-muted';
      iconEl.setAttribute('aria-hidden', 'true');
      iconEl.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';

      const infoWrap = document.createElement('span');
      infoWrap.className = 'ttm-lock-account-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'ttm-lock-account-name';
      nameEl.textContent = t('lock.savedAccountsTrigger', { count: accounts.length });
      infoWrap.appendChild(nameEl);

      const actionWrap = document.createElement('span');
      actionWrap.className = 'ttm-lock-account-action';
      actionWrap.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';

      triggerBtn.appendChild(iconEl);
      triggerBtn.appendChild(infoWrap);
      triggerBtn.appendChild(actionWrap);
    }

    triggerBtn.addEventListener('click', () => {
      this.openAccountModal(triggerBtn);
    });

    this.profilesBarEl.appendChild(triggerBtn);
    this.syncIdentifierFieldVisibility();

    if (this.isAccountModalOpen) {
      this.renderAccountModalList(accounts);
    }
  }

  private syncPinVisibilityUI(): void {
    const nextType = this.isPinRevealed ? 'text' : 'password';
    if (this.pinInput) {
      this.pinInput.type = nextType;
    }
    if (this.pinToggleBtn) {
      this.pinToggleBtn.textContent = this.isPinRevealed ? t('common.hide') : t('common.show');
      this.pinToggleBtn.setAttribute('aria-pressed', String(this.isPinRevealed));
      this.pinToggleBtn.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    }
  }

  private isReturningDeviceMode(): boolean {
    return Boolean(this.selectedUid && !this.isManualIdentifierOpen);
  }

  private syncIdentifierFieldVisibility(): void {
    const returningMode = this.isReturningDeviceMode();
    const hasEmailLink = Boolean(this.callbacks.onRequestEmailLink);
    const showConfirm = this.isEmailConfirmOpen;
    const showEmailEntry = !showConfirm && !returningMode && !this.isLegacyFormExpanded && hasEmailLink;
    const showLegacyForm = !showConfirm && !returningMode && (this.isLegacyFormExpanded || !hasEmailLink);

    if (this.emailConfirmWrapEl) {
      this.emailConfirmWrapEl.style.display = showConfirm ? 'flex' : 'none';
    }
    if (this.emailBlockEl) {
      this.emailBlockEl.style.display = showEmailEntry ? 'flex' : 'none';
    }
    if (this.identifierFieldEl) {
      this.identifierFieldEl.style.display = showLegacyForm ? 'block' : 'none';
    }
    if (this.pinFieldEl) {
      this.pinFieldEl.style.display = showConfirm || showEmailEntry ? 'none' : 'block';
    }
    if (this.pin6WrapEl) {
      this.pin6WrapEl.style.display = !showConfirm && returningMode ? 'grid' : 'none';
    }
    if (this.pinWrapEl) {
      this.pinWrapEl.style.display = showLegacyForm ? 'flex' : 'none';
    }
    if (this.submitBtn) {
      this.submitBtn.style.display = showLegacyForm ? 'inline-flex' : 'none';
    }
    if (this.contingencyBtnEl) {
      const showContingency = !showConfirm && (returningMode || showEmailEntry);
      this.contingencyBtnEl.style.display = showContingency ? 'inline-flex' : 'none';
      this.contingencyBtnEl.textContent = returningMode
        ? t('lock.contingencyBtn')
        : t('lock.legacyLoginBtn');
    }
    if (this.googleBtnEl) {
      this.googleBtnEl.style.display =
        !showConfirm && this.callbacks.onGoogleAuth ? 'inline-flex' : 'none';
    }
    if (this.emailOrSepEl) {
      this.emailOrSepEl.style.display =
        showEmailEntry && this.callbacks.onGoogleAuth ? 'flex' : 'none';
    }
    if (this.identifierHeaderEl) {
      const hasSaved = getAllLocalIdentities().length > 0;
      const canGoBack = hasSaved || (this.isLegacyFormExpanded && hasEmailLink);
      this.identifierHeaderEl.style.display =
        showLegacyForm && canGoBack ? 'flex' : 'none';
      if (this.identifierBackBtn) {
        const backLabel = hasSaved ? t('common.back') : t('lock.emailLinkBackBtn');
        const span = this.identifierBackBtn.querySelector('span');
        if (span) span.textContent = backLabel;
        this.identifierBackBtn.setAttribute('aria-label', backLabel);
      }
    }
  }

  private getPin6Value(): string {
    return this.pin6Boxes.map((b) => b.value || '').join('');
  }

  private fillPin6FromIndex(startIdx: number, digits: string): void {
    const clean = digits.replace(/\D/g, '');
    if (!clean) return;
    let cursor = Math.max(0, Math.min(5, startIdx));
    for (let k = 0; k < clean.length && cursor < 6; k++, cursor++) {
      this.pin6Boxes[cursor].value = clean[k];
    }
    const focusIdx = Math.min(5, cursor);
    this.pin6Boxes[focusIdx]?.focus();
    if (this.getPin6Value().length === 6) {
      void this.submitPin6Auto();
    }
  }

  private clearAndShakePin6(): void {
    this.clearPinInput();
    if (this.pin6WrapEl) {
      this.pin6WrapEl.classList.remove('is-shake');
      this.pin6WrapEl.classList.add('is-shake');
      if (this.pin6ShakeTimerId) {
        clearTimeout(this.pin6ShakeTimerId);
      }
      this.pin6ShakeTimerId = setTimeout(() => {
        this.pin6WrapEl?.classList.remove('is-shake');
      }, 420);
    }
    this.pin6Boxes[0]?.focus();
  }

  private async submitPin6Auto(): Promise<void> {
    if (!this.isVisible || this.isSubmitting || !this.isReturningDeviceMode()) return;
    const pin6 = this.getPin6Value();
    if (!/^\d{6}$/.test(pin6)) return;

    this.clearFeedback();

    const blockState = this.callbacks.onCheckPinAttemptBlocked?.();
    if (blockState?.blocked) {
      this.showBlockedFeedback(blockState.remainingMs);
      this.clearAndShakePin6();
      return;
    }

    if (!this.callbacks.onCheckCustomPin) return;
    const seqId = ++this.quickCheckSeq;
    this.isSubmitting = true;
    try {
      const ok = await this.callbacks.onCheckCustomPin(pin6, pin6, this.selectedUid);
      if (ok && seqId === this.quickCheckSeq) {
        this.clear();
        return;
      }
      if (seqId === this.quickCheckSeq) {
        const failState = this.callbacks.onRecordFailedPinAttempt?.();
        if (failState?.blocked) {
          this.showBlockedFeedback(failState.remainingMs);
        } else {
          this.showErrorMessage(t('lock.wrongPin'), 'pin');
        }
        this.clearAndShakePin6();
      }
    } catch (err) {
      if (seqId === this.quickCheckSeq) {
        this.showErrorMessage(
          this.callbacks.extractError?.(err) ||
            (err instanceof Error ? err.message : t('lock.wrongPin')),
          'pin'
        );
        this.clearAndShakePin6();
      }
    } finally {
      this.isSubmitting = false;
    }
  }

  private async handleGoogleClick(): Promise<void> {
    if (!this.callbacks.onGoogleAuth || this.isGoogleAuthRunning || this.isSubmitting) return;
    this.clearFeedback();
    this.isGoogleAuthRunning = true;
    if (this.googleBtnEl) {
      this.googleBtnEl.disabled = true;
    }
    if (this.googleBtnTextEl) {
      this.googleBtnTextEl.textContent = t('lock.googleSigningIn');
    }
    try {
      await this.callbacks.onGoogleAuth();
    } catch (err) {
      this.showErrorMessage(
        this.callbacks.extractError?.(err) ||
          (err instanceof Error ? err.message : t('app.unexpectedError'))
      );
    } finally {
      this.isGoogleAuthRunning = false;
      if (this.googleBtnEl) {
        this.googleBtnEl.disabled = false;
      }
      if (this.googleBtnTextEl) {
        this.googleBtnTextEl.textContent = t('lock.googleContinueBtn');
      }
    }
  }

  private async handleEmailLinkRequest(): Promise<void> {
    if (!this.callbacks.onRequestEmailLink || this.isEmailSending || this.isSubmitting) return;
    this.clearFeedback();
    if (this.emailNoticeEl) this.emailNoticeEl.textContent = '';

    const rawEmail = (this.emailInput?.value || '').trim();
    if (!rawEmail) {
      this.showErrorMessage(t('onboarding.errEmailInvalid'));
      this.emailInput?.focus();
      return;
    }

    this.isEmailSending = true;
    if (this.emailSubmitBtn) this.emailSubmitBtn.disabled = true;
    if (this.emailSubmitTextEl) this.emailSubmitTextEl.textContent = t('lock.emailSendingBtn');
    try {
      await this.callbacks.onRequestEmailLink(rawEmail);
      // Resposta sempre neutra: nunca expõe se o e-mail já tem conta registada.
      if (this.emailNoticeEl) {
        this.emailNoticeEl.textContent = t('lock.emailSentNeutral');
      }
    } catch (err) {
      this.showErrorMessage(
        this.callbacks.extractError?.(err) ||
          (err instanceof Error ? err.message : t('app.unexpectedError'))
      );
    } finally {
      this.isEmailSending = false;
      if (this.emailSubmitBtn) this.emailSubmitBtn.disabled = false;
      if (this.emailSubmitTextEl) this.emailSubmitTextEl.textContent = t('lock.emailContinueBtn');
    }
  }

  private async handleEmailLinkConfirm(): Promise<void> {
    if (!this.callbacks.onConfirmPendingEmailLink || this.isEmailSending) return;
    this.clearFeedback();
    const rawEmail = (this.emailConfirmInput?.value || '').trim();
    if (!rawEmail) {
      this.showErrorMessage(t('onboarding.errEmailInvalid'));
      this.emailConfirmInput?.focus();
      return;
    }
    this.isEmailSending = true;
    if (this.emailConfirmBtn) this.emailConfirmBtn.disabled = true;
    try {
      await this.callbacks.onConfirmPendingEmailLink(rawEmail);
      this.isEmailConfirmOpen = false;
      if (this.emailConfirmInput) this.emailConfirmInput.value = '';
      this.syncIdentifierFieldVisibility();
    } catch (err) {
      this.showErrorMessage(
        this.callbacks.extractError?.(err) ||
          (err instanceof Error ? err.message : t('app.unexpectedError'))
      );
    } finally {
      this.isEmailSending = false;
      if (this.emailConfirmBtn) this.emailConfirmBtn.disabled = false;
    }
  }

  public promptPendingEmailLinkConfirmation(): void {
    this.isEmailConfirmOpen = true;
    this.clearFeedback();
    this.syncIdentifierFieldVisibility();
    setTimeout(() => {
      if (this.isVisible && this.isEmailConfirmOpen) {
        this.emailConfirmInput?.focus();
      }
    }, 30);
  }

  private getPinValue(): string {
    if (this.isReturningDeviceMode()) {
      return this.getPin6Value();
    }
    return this.pinInput ? this.pinInput.value : '';
  }

  private clearPinInput(): void {
    if (this.pinInput) {
      this.pinInput.value = '';
    }
    for (const box of this.pin6Boxes) {
      box.value = '';
    }
  }

  private focusPinInput(): void {
    if (this.isReturningDeviceMode()) {
      const firstEmpty = this.pin6Boxes.find((b) => !b.value) || this.pin6Boxes[0];
      firstEmpty?.focus();
      return;
    }
    this.pinInput?.focus();
  }

  private renderAccountModalList(accounts: LocalIdentity[]): void {
    this.accountModalListEl.innerHTML = '';

    for (const acc of accounts) {
      const isSelected = this.selectedUid === acc.uid;
      const itemBtn = document.createElement('button');
      itemBtn.type = 'button';
      itemBtn.className = `ttm-lock-modal-item ${isSelected ? 'is-active' : ''}`;
      itemBtn.setAttribute('aria-pressed', String(isSelected));

      const avatarEl = this.buildAccountAvatarEl(acc);

      const infoWrap = document.createElement('span');
      infoWrap.className = 'ttm-lock-account-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'ttm-lock-account-name';
      nameEl.textContent = (acc.displayName || acc.username || acc.talk2tmId).trim();

      const subEl = document.createElement('span');
      subEl.className = 'ttm-lock-account-sub';
      subEl.textContent = resolveLocalProfileIdentifier(acc);

      infoWrap.appendChild(nameEl);
      infoWrap.appendChild(subEl);

      itemBtn.appendChild(avatarEl);
      itemBtn.appendChild(infoWrap);

      if (isSelected) {
        const badgeEl = document.createElement('span');
        badgeEl.className = 'ttm-lock-modal-check';
        badgeEl.setAttribute('aria-label', t('lock.activeAccountBadge'));
        badgeEl.innerHTML =
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';
        itemBtn.appendChild(badgeEl);
      }

      itemBtn.addEventListener('click', () => {
        this.closeAccountModal(false);
        this.selectLocalProfile(acc.uid, true);
      });

      this.accountModalListEl.appendChild(itemBtn);
    }
  }

  private getAccountModalFocusableEls(): HTMLElement[] {
    if (!this.accountModalBoxEl) return [];
    const selector = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(this.accountModalBoxEl.querySelectorAll<HTMLElement>(selector)).filter(
      (el) => el.style.display !== 'none'
    );
  }

  private trapAccountModalFocus(e: KeyboardEvent): void {
    const focusables = this.getAccountModalFocusableEls();
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    if (e.shiftKey) {
      if (!active || active === first || !this.accountModalBoxEl.contains(active)) {
        e.preventDefault();
        last.focus();
      }
      return;
    }

    if (!active || active === last || !this.accountModalBoxEl.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }

  private openAccountModal(triggerEl?: HTMLElement | null): void {
    const accounts = getAllLocalIdentities();
    if (accounts.length === 0) return;
    this.accountModalLastFocusedEl =
      triggerEl ||
      (this.profilesBarEl.querySelector('.ttm-lock-account-trigger') as HTMLElement | null) ||
      (typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null);
    this.isAccountModalOpen = true;
    this.renderAccountModalList(accounts);
    this.accountModalBackdropEl.style.display = 'flex';
    const trigger = this.profilesBarEl.querySelector('.ttm-lock-account-trigger');
    trigger?.setAttribute('aria-expanded', 'true');

    const activeItem = this.accountModalListEl.querySelector('.ttm-lock-modal-item.is-active') as HTMLElement | null;
    const firstItem = this.accountModalListEl.querySelector('.ttm-lock-modal-item') as HTMLElement | null;
    const initialTarget = activeItem || firstItem || this.accountModalCloseBtn;
    setTimeout(() => {
      if (this.isAccountModalOpen) {
        initialTarget?.focus();
      }
    }, 0);
  }

  private closeAccountModal(restoreFocus: boolean = false): void {
    const wasOpen = this.isAccountModalOpen;
    this.isAccountModalOpen = false;
    if (this.accountModalBackdropEl) {
      this.accountModalBackdropEl.style.display = 'none';
    }
    const trigger = this.profilesBarEl?.querySelector('.ttm-lock-account-trigger') as HTMLElement | null;
    trigger?.setAttribute('aria-expanded', 'false');

    if (wasOpen && restoreFocus) {
      const target =
        this.accountModalLastFocusedEl && this.rootEl?.contains(this.accountModalLastFocusedEl)
          ? this.accountModalLastFocusedEl
          : trigger;
      target?.focus();
    }
    this.accountModalLastFocusedEl = null;
  }

  private selectLocalProfile(uid: string, focusPin: boolean): void {
    const acc = getAllLocalIdentities().find((a) => a.uid === uid);
    if (!acc) return;

    this.selectedUid = acc.uid;
    this.isManualIdentifierOpen = false;
    this.isLegacyFormExpanded = false;
    this.isEmailConfirmOpen = false;
    this.selectedAutoIdentifier = resolveLocalProfileIdentifier(acc);
    this.identifierInput.value = this.selectedAutoIdentifier;
    this.clearPinInput();
    this.clearFeedback();
    this.renderLocalProfiles();
    this.syncIdentifierFieldVisibility();

    if (focusPin && this.isVisible) {
      setTimeout(() => this.focusPinInput(), 40);
    }
  }

  private clearToOtherAccount(focusIdentifier: boolean): void {
    this.selectedUid = null;
    this.isManualIdentifierOpen = true;
    this.isLegacyFormExpanded = false;
    this.isEmailConfirmOpen = false;
    this.selectedAutoIdentifier = '';
    this.identifierInput.value = '';
    this.clearPinInput();
    this.clearFeedback();
    this.renderLocalProfiles();
    this.syncIdentifierFieldVisibility();

    if (focusIdentifier && this.isVisible) {
      setTimeout(() => {
        if (this.callbacks.onRequestEmailLink && !this.isLegacyFormExpanded) {
          this.emailInput?.focus();
        } else {
          this.identifierInput.focus();
        }
      }, 40);
    }
  }

  public setSelectedUid(uid: string | null): void {
    if (uid) {
      this.selectLocalProfile(uid, true);
    } else {
      this.clearToOtherAccount(false);
    }
  }

  private handleIdentifierInput(): void {
    this.clearFeedback();
    const raw = this.identifierInput.value;

    if (this.selectedUid && raw.trim() !== this.selectedAutoIdentifier) {
      this.selectedUid = null;
      this.isManualIdentifierOpen = true;
      this.selectedAutoIdentifier = '';
      this.renderLocalProfiles();
      this.syncIdentifierFieldVisibility();
    }
  }

  private handlePinInput(): void {
    this.clearFeedback();
    const rawPin = this.getPinValue();

    const cleanPin = rawPin.trim();

    if (this.selectedUid && /^\d{6,}$/.test(cleanPin)) {
      const acc = getAllLocalIdentities().find((a) => a.uid === this.selectedUid);
      const targetLen = typeof acc?.pinLength === 'number' && acc.pinLength >= 6 ? acc.pinLength : 6;
      if (cleanPin.length === targetLen) {
        void this.trySilentLocalUnlock(cleanPin, this.selectedUid);
      }
    }
  }

  private async trySilentLocalUnlock(pin: string, uid: string): Promise<void> {
    if (!this.callbacks.onCheckCustomPin || !this.isVisible || this.isSubmitting) return;
    const seqId = ++this.quickCheckSeq;
    try {
      const ok = await this.callbacks.onCheckCustomPin(pin, pin, uid);
      if (ok && seqId === this.quickCheckSeq && this.isVisible) {
        this.clear();
      }
    } catch {
      // Aguarda submissão explícita se houver falha
    }
  }

  private async findMatchingLocalAccount(
    identifier: string,
    accounts: LocalIdentity[]
  ): Promise<LocalIdentity | null> {
    if (this.selectedUid) {
      const selected = accounts.find((a) => a.uid === this.selectedUid);
      if (selected) return selected;
    }

    const clean = identifier.trim();
    if (!clean) return null;

    const parsed = parseLoginIdentifier(clean);
    if (!parsed.valid) return null;

    if (parsed.kind === 'username') {
      return accounts.find((a) => (a.username || '').trim().toLowerCase() === parsed.normalized) || null;
    }
    if (parsed.kind === 'email') {
      return (
        accounts.find((a) => (a.internalEmail || '').trim().toLowerCase() === parsed.normalized) ||
        null
      );
    }
    const pHash = await hashPhoneNumber(parsed.normalized).catch(() => '');
    if (!pHash) return null;
    return accounts.find((a) => a.phoneHash === pHash) || null;
  }

  private showErrorMessage(message: string, invalidTarget?: 'identifier' | 'pin'): void {
    this.feedbackEl.textContent = message;
    this.identifierInput.setAttribute('aria-invalid', String(invalidTarget === 'identifier'));
    if (this.pinInput) {
      this.pinInput.setAttribute('aria-invalid', String(invalidTarget === 'pin'));
      if (message) {
        this.pinInput.setAttribute('aria-describedby', 'ttm-lock-feedback');
      }
    }
    for (const box of this.pin6Boxes) {
      box.setAttribute('aria-invalid', String(invalidTarget === 'pin'));
    }
    if (message) {
      this.identifierInput.setAttribute('aria-describedby', 'ttm-lock-feedback');
    }
  }

  private showBlockedFeedback(remainingMs: number): void {
    const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
    this.showErrorMessage(t('err.pinLockedTemporary', { seconds }), 'pin');
  }

  private clearFeedback(): void {
    if (this.feedbackEl) {
      this.feedbackEl.textContent = '';
    }
    if (this.identifierInput) {
      this.identifierInput.removeAttribute('aria-invalid');
      this.identifierInput.removeAttribute('aria-describedby');
    }
    if (this.pinInput) {
      this.pinInput.removeAttribute('aria-invalid');
      this.pinInput.removeAttribute('aria-describedby');
    }
    for (const box of this.pin6Boxes) {
      box.removeAttribute('aria-invalid');
    }
  }

  private async handleSubmit(): Promise<void> {
    if (this.isSubmitting) return;
    this.clearFeedback();

    const identifier = this.identifierInput.value.trim();
    const pin = this.getPinValue().trim();

    const blockState = this.callbacks.onCheckPinAttemptBlocked?.();
    if (blockState?.blocked) {
      this.showBlockedFeedback(blockState.remainingMs);
      return;
    }

    const accounts = getAllLocalIdentities();
    const localMatch = await this.findMatchingLocalAccount(identifier, accounts);

    if (localMatch) {
      if (pin.length < 6) {
        this.showErrorMessage(t('lock.enterPinPrompt'), 'pin');
        if (this.isReturningDeviceMode()) {
          this.clearAndShakePin6();
        } else {
          this.focusPinInput();
        }
        return;
      }

      if (this.callbacks.onCheckCustomPin) {
        this.setSubmittingState(true);
        try {
          const unlocked = await this.callbacks.onCheckCustomPin(pin, pin, localMatch.uid);
          if (unlocked) {
            this.clear();
            return;
          }

          const isInternalEmail = localMatch.internalEmail.toLowerCase().endsWith('@talk2tm.internal');
          const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
          if (!isOnline || isInternalEmail || !identifier || !this.callbacks.onLoginWithIdentifier) {
            const failState = this.callbacks.onRecordFailedPinAttempt?.();
            if (failState?.blocked) {
              this.showBlockedFeedback(failState.remainingMs);
            } else {
              this.showErrorMessage(t('lock.wrongPin'), 'pin');
            }
            if (this.isReturningDeviceMode()) {
              this.clearAndShakePin6();
            } else {
              this.focusPinInput();
            }
            return;
          }

          // Se estiver online e o PIN tiver sido alterado noutro dispositivo, tenta sincronizar pela nuvem
          await this.callbacks.onLoginWithIdentifier({
            identifier,
            pin,
            rememberOnDevice: true,
          });
          this.clear();
          return;
        } catch (err) {
          this.showErrorMessage(
            this.callbacks.extractError?.(err) ||
              (err instanceof Error ? err.message : t('login.errInvalidCredentials')),
            'pin'
          );
          this.focusPinInput();
          return;
        } finally {
          this.setSubmittingState(false);
        }
      }
    }

    if (!identifier) {
      this.showErrorMessage(t('login.errIdentifierRequired'), 'identifier');
      this.isManualIdentifierOpen = true;
      this.syncIdentifierFieldVisibility();
      this.identifierInput.focus();
      return;
    }

    const parsed = parseLoginIdentifier(identifier);
    if (!parsed.valid) {
      this.showErrorMessage(
        ('error' in parsed ? parsed.error : '') || t('login.errInvalidIdentifier'),
        'identifier'
      );
      this.isManualIdentifierOpen = true;
      this.syncIdentifierFieldVisibility();
      this.identifierInput.focus();
      return;
    }

    if (!/^\d{6,}$/.test(pin)) {
      this.showErrorMessage(t('login.errPinRequired'), 'pin');
      this.focusPinInput();
      return;
    }

    if (!this.callbacks.onLoginWithIdentifier) return;
    this.setSubmittingState(true);
    try {
      await this.callbacks.onLoginWithIdentifier({
        identifier,
        pin,
        rememberOnDevice: true,
      });
      this.clear();
    } catch (err) {
      this.showErrorMessage(
        this.callbacks.extractError?.(err) ||
          (err instanceof Error ? err.message : t('login.errInvalidCredentials')),
        'pin'
      );
      this.focusPinInput();
    } finally {
      this.setSubmittingState(false);
    }
  }

  private async handleAdminCameraClick(): Promise<void> {
    if (this.isAdminCameraRunning || this.isSubmitting) return;
    this.isAdminCameraRunning = true;
    if (this.adminCamBtnEl) {
      this.adminCamBtnEl.disabled = true;
      this.adminCamBtnEl.setAttribute('aria-busy', 'true');
    }
    try {
      await this.callbacks.onOpenAdminCamera?.();
    } finally {
      this.isAdminCameraRunning = false;
      if (this.adminCamBtnEl) {
        this.adminCamBtnEl.disabled = false;
        this.adminCamBtnEl.removeAttribute('aria-busy');
      }
    }
  }

  public clear(): void {
    this.quickCheckSeq++;
    this.selectedUid = null;
    this.isManualIdentifierOpen = false;
    this.isLegacyFormExpanded = false;
    this.isEmailConfirmOpen = false;
    this.selectedAutoIdentifier = '';
    this.closeAccountModal(false);
    if (this.identifierInput) this.identifierInput.value = '';
    if (this.emailInput) this.emailInput.value = '';
    if (this.emailNoticeEl) this.emailNoticeEl.textContent = '';
    if (this.emailConfirmInput) this.emailConfirmInput.value = '';
    this.clearPinInput();
    this.isPinRevealed = false;
    this.syncPinVisibilityUI();
    this.syncIdentifierFieldVisibility();
    if (this.submitBtn) {
      this.setSubmittingState(false);
    }
    this.clearFeedback();
  }

  public setUnreadDot(active: boolean): void {
    this.hasUnreadDotState = active;
    if (!this.logoWrapEl) return;
    this.logoWrapEl.classList.toggle('is-unread', active);
  }

  public hasUnreadDot(): boolean {
    return this.hasUnreadDotState;
  }

  public refreshLocale(): void {
    const activeCode = getCurrentLocale().toUpperCase();
    if (this.taglineTopEl) {
      this.taglineTopEl.textContent = t('lock.taglineTop');
    }
    if (this.taglineBottomEl) {
      this.taglineBottomEl.textContent = t('lock.taglineBottom');
    }
    if (this.langCodeEl) {
      this.langCodeEl.textContent = activeCode;
    }
    if (this.adminCamBtnEl) {
      this.adminCamBtnEl.setAttribute('aria-label', t('lock.adminCameraAria'));
    }
    if (this.langBtnEl) {
      this.langBtnEl.setAttribute('aria-label', t('lock.languageAria', { lang: activeCode }));
    }
    if (this.identifierLabelEl) {
      this.identifierLabelEl.textContent = t('lock.identifierLabel');
    }
    if (this.pinLabelEl) {
      this.pinLabelEl.textContent = t('lock.pinLabel');
    }
    if (this.pillarPrivacyEl) {
      this.renderPillarLines(
        this.pillarPrivacyEl,
        t('lock.pillarPrivacyLine1'),
        t('lock.pillarPrivacyLine2')
      );
    }
    if (this.pillarPremiumEl) {
      this.renderPillarLines(
        this.pillarPremiumEl,
        t('lock.pillarPremiumLine1'),
        t('lock.pillarPremiumLine2')
      );
    }
    if (this.pillarGlobalEl) {
      this.renderPillarLines(
        this.pillarGlobalEl,
        t('lock.pillarGlobalLine1'),
        t('lock.pillarGlobalLine2')
      );
    }
    if (this.scrollCueBtn) {
      this.scrollCueBtn.setAttribute('aria-label', t('lock.scrollIndicatorsAria'));
    }
    if (this.accountModalTitleEl) {
      this.accountModalTitleEl.textContent = t('lock.chooseAccountTitle');
    }
    if (this.accountModalCloseBtn) {
      this.accountModalCloseBtn.setAttribute('aria-label', t('common.close'));
    }
    if (this.accountModalOtherTextEl) {
      this.accountModalOtherTextEl.textContent = t('lock.useAnotherAccountOption');
    }
    this.renderLocalProfiles();
    this.unreadDotEl.setAttribute('aria-label', t('lock.unreadLabel'));
    this.unreadDotEl.title = t('lock.unreadLabel');
    if (this.identifierBackBtn) {
      this.identifierBackBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg><span>${t('common.back')}</span>`;
      this.identifierBackBtn.setAttribute('aria-label', t('common.back'));
    }
    this.identifierInput.placeholder = t('login.identifierPlaceholder');
    if (this.pinInput) {
      this.pinInput.placeholder = t('login.pinPlaceholder');
      this.pinInput.setAttribute('aria-label', t('lock.pinLabel'));
    }
    if (this.pin6WrapEl) {
      this.pin6WrapEl.setAttribute('aria-label', t('lock.pinLabel'));
    }
    for (let i = 0; i < this.pin6Boxes.length; i++) {
      this.pin6Boxes[i].setAttribute('aria-label', t('lock.pinDigitAria', { index: i + 1 }));
    }
    if (this.contingencyBtnEl) {
      this.contingencyBtnEl.textContent = this.isReturningDeviceMode()
        ? t('lock.contingencyBtn')
        : t('lock.legacyLoginBtn');
    }
    if (this.emailLabelEl) {
      this.emailLabelEl.textContent = t('lock.emailLabel');
    }
    if (this.emailInput) {
      this.emailInput.placeholder = t('lock.emailPlaceholder');
    }
    if (this.emailSubmitTextEl && !this.isEmailSending) {
      this.emailSubmitTextEl.textContent = t('lock.emailContinueBtn');
    }
    if (this.emailOrSepEl) {
      this.emailOrSepEl.textContent = t('lock.emailOrDivider');
    }
    if (this.emailConfirmTitleEl) {
      this.emailConfirmTitleEl.textContent = t('lock.emailConfirmTitle');
    }
    if (this.emailConfirmInput) {
      this.emailConfirmInput.placeholder = t('lock.emailPlaceholder');
    }
    if (this.emailConfirmBtn) {
      this.emailConfirmBtn.textContent = t('lock.emailConfirmBtn');
    }
    if (this.emailConfirmCancelBtn) {
      this.emailConfirmCancelBtn.textContent = t('lock.emailConfirmCancelBtn');
    }
    if (this.googleBtnTextEl && !this.isGoogleAuthRunning) {
      this.googleBtnTextEl.textContent = t('lock.googleContinueBtn');
    }
    this.syncPinVisibilityUI();
    if (!this.isSubmitting) {
      this.submitTextEl.textContent = t('login.submitBtn');
    }
    this.createBtnEl.textContent = t('lock.createAccount');
    this.recoverBtnEl.textContent = t('lock.recoverAccess');
  }

  public show(options?: { focusAddAccount?: boolean }): void {
    this.isVisible = true;
    this.closeAccountModal(false);
    this.clearFeedback();
    this.clearPinInput();
    this.isPinRevealed = false;
    this.syncPinVisibilityUI();
    this.setSubmittingState(false);

    const accounts = getAllLocalIdentities();
    if (options?.focusAddAccount) {
      this.selectedUid = null;
      this.isManualIdentifierOpen = true;
      this.isLegacyFormExpanded = false;
      this.selectedAutoIdentifier = '';
      this.identifierInput.value = '';
    } else if (accounts.length >= 1 && !this.selectedUid) {
      this.selectedUid = accounts[0].uid;
      this.isManualIdentifierOpen = false;
      this.isLegacyFormExpanded = false;
      this.selectedAutoIdentifier = resolveLocalProfileIdentifier(accounts[0]);
      this.identifierInput.value = this.selectedAutoIdentifier;
    } else if (this.selectedUid) {
      const selectedAcc = accounts.find((a) => a.uid === this.selectedUid);
      if (selectedAcc) {
        this.isManualIdentifierOpen = false;
        this.isLegacyFormExpanded = false;
        this.selectedAutoIdentifier = resolveLocalProfileIdentifier(selectedAcc);
        this.identifierInput.value = this.selectedAutoIdentifier;
      } else {
        this.selectedUid = null;
        this.isManualIdentifierOpen = true;
        this.isLegacyFormExpanded = false;
        this.selectedAutoIdentifier = '';
        this.identifierInput.value = '';
      }
    } else {
      this.isManualIdentifierOpen = true;
      this.isLegacyFormExpanded = false;
      this.identifierInput.value = '';
    }

    this.refreshLocale();
    this.syncIdentifierFieldVisibility();
    this.rootEl.parentElement?.classList.add('is-lock-active');
    this.rootEl.style.display = 'flex';
    this.syncScrollCueState();

    setTimeout(() => {
      if (!this.isVisible) return;
      if (this.isEmailConfirmOpen) {
        this.emailConfirmInput?.focus();
      } else if (
        this.selectedUid ||
        (this.identifierInput.value.trim() && !this.isManualIdentifierOpen)
      ) {
        this.focusPinInput();
      } else if (this.callbacks.onRequestEmailLink && !this.isLegacyFormExpanded) {
        this.emailInput?.focus();
      } else {
        this.identifierInput.focus();
      }
    }, 60);
  }

  public hide(): void {
    this.isVisible = false;
    this.closeAccountModal(false);
    if (this.pointerRafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.pointerRafId);
      this.pointerRafId = null;
    }
    this.rootEl.parentElement?.classList.remove('is-lock-active');
    this.rootEl.style.display = 'none';
  }
}
