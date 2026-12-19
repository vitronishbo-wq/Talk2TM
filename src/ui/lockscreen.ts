/**
 * Talk2TM — Portal de Entrada "Midnight Silk & Smoked Glass"
 * Exibe:
 * - Palco atmosférico de seda escura com iluminação quente champanhe e safira
 * - Cabeçalho editorial discreto (assinatura de marca + seletor real de idioma EN/PT/ES/FR)
 * - Cartão central em vidro fumado com logótipo Talk2TM, conta selecionada neste dispositivo,
 *   identificador, palavra-passe/PIN e ações secundárias
 * - Três pilares de confiança discretos no rodapé
 * Preserva 100% os códigos legados (852456, 135790) e a rota secreta Admin (*123456789*#).
 */

import { AllowedUser, getUserByPin } from '../config';
import {
  LocalIdentity,
  getAllLocalIdentities,
  parseLoginIdentifier,
} from '../identity';
import { hashPhoneNumber } from '../utils/phone';
import { isAdminRouteSequence } from '../utils/admin-route';
import { getCurrentLocale, setAppLocaleSync, type SupportedLocale, t } from '../i18n';

const LOCK_LOCALE_ORDER: SupportedLocale[] = ['en', 'pt', 'es', 'fr'];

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
  onUnlock: (user: AllowedUser, pin: string) => void;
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
  onOpenAdminRoute?: () => void;
  onSelectLocale?: (locale: SupportedLocale) => void;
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
  private isSubmitting: boolean = false;
  private pointerRafId: number | null = null;

  private rootEl!: HTMLElement;
  private cardEl!: HTMLElement;
  private taglineTopEl!: HTMLElement;
  private taglineBottomEl!: HTMLElement;
  private langBtnEl!: HTMLButtonElement;
  private langCodeEl!: HTMLElement;
  private logoWrapEl!: HTMLElement;
  private unreadDotEl!: HTMLElement;
  private profilesBarEl!: HTMLElement;
  private accountModalBackdropEl!: HTMLElement;
  private accountModalTitleEl!: HTMLElement;
  private accountModalCloseBtn!: HTMLButtonElement;
  private accountModalListEl!: HTMLElement;
  private accountModalOtherBtn!: HTMLButtonElement;
  private accountModalOtherTextEl!: HTMLElement;
  private isAccountModalOpen: boolean = false;
  private formEl!: HTMLFormElement;
  private identifierFieldEl!: HTMLElement;
  private identifierHeaderEl!: HTMLElement;
  private identifierBackBtn!: HTMLButtonElement;
  private identifierLabelEl!: HTMLLabelElement;
  private identifierInput!: HTMLInputElement;
  private pinFieldEl!: HTMLElement;
  private pinLabelEl!: HTMLLabelElement;
  private pinBoxesWrapEl!: HTMLElement;
  private pinBoxes: HTMLInputElement[] = [];
  private pinToggleBtn!: HTMLButtonElement;
  private isPinRevealed = false;
  private isManualIdentifierOpen = false;
  private adminKeyBuffer = '';
  private adminKeyTimerId: ReturnType<typeof setTimeout> | null = null;
  private feedbackEl!: HTMLElement;
  private submitBtn!: HTMLButtonElement;
  private submitSpinnerEl!: HTMLElement;
  private submitTextEl!: HTMLElement;
  private createBtnEl!: HTMLButtonElement;
  private recoverBtnEl!: HTMLButtonElement;
  private pillarPrivacyEl!: HTMLElement;
  private pillarPremiumEl!: HTMLElement;
  private pillarGlobalEl!: HTMLElement;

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
      <div class="ttm-lock-vignette"></div>
    `;

    return ambient;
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
      this.cycleLocale();
    });

    topBarEl.appendChild(editorialEl);
    topBarEl.appendChild(this.langBtnEl);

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
      if (accounts.length > 0) {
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
    this.pinLabelEl.htmlFor = 'ttm-login-pin-0';
    this.pinLabelEl.textContent = t('lock.pinLabel');

    const pinInputRow = document.createElement('div');
    pinInputRow.className = 'ttm-pin-row';

    this.pinBoxesWrapEl = document.createElement('div');
    this.pinBoxesWrapEl.className = 'ttm-pin-boxes';
    this.pinBoxesWrapEl.setAttribute('role', 'group');
    this.pinBoxesWrapEl.setAttribute('aria-label', t('lock.pinLabel'));

    this.pinBoxes = [];
    for (let idx = 0; idx < 6; idx++) {
      const box = document.createElement('input');
      box.type = 'password';
      box.id = idx === 0 ? 'ttm-login-pin-0' : `ttm-login-pin-${idx}`;
      box.className = 'ttm-pin-box';
      box.inputMode = 'numeric';
      box.pattern = '[0-9]*';
      box.maxLength = 1;
      box.autocomplete = idx === 0 ? 'one-time-code' : 'off';
      box.setAttribute('aria-label', `${t('lock.pinLabel')} ${idx + 1}`);

      box.addEventListener('input', () => {
        const digitsOnly = box.value.replace(/\D/g, '');
        if (digitsOnly.length > 1) {
          this.fillPinBoxesFrom(idx, digitsOnly);
          return;
        }
        const single = digitsOnly.slice(-1);
        box.value = single;
        if (single && idx < 5) {
          this.pinBoxes[idx + 1]?.focus();
        }
        this.handlePinInput();
      });

      box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace') {
          if (box.value) {
            box.value = '';
            this.handlePinInput();
            e.preventDefault();
          } else if (idx > 0) {
            const prev = this.pinBoxes[idx - 1];
            if (prev) {
              prev.value = '';
              prev.focus();
            }
            this.handlePinInput();
            e.preventDefault();
          }
          return;
        }
        if (e.key === 'ArrowLeft' && idx > 0) {
          e.preventDefault();
          this.pinBoxes[idx - 1]?.focus();
          return;
        }
        if (e.key === 'ArrowRight' && idx < 5) {
          e.preventDefault();
          this.pinBoxes[idx + 1]?.focus();
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          void this.handleSubmit();
        }
      });

      box.addEventListener('paste', (e) => {
        e.preventDefault();
        const pasted = e.clipboardData?.getData('text') || '';
        if (isAdminRouteSequence(pasted)) {
          this.clear();
          this.callbacks.onOpenAdminRoute?.();
          return;
        }
        const digits = pasted.replace(/\D/g, '');
        if (!digits) return;
        const startIdx = digits.length >= 6 ? 0 : idx;
        this.fillPinBoxesFrom(startIdx, digits);
      });

      box.addEventListener('focus', () => {
        box.select();
      });

      this.pinBoxes.push(box);
      this.pinBoxesWrapEl.appendChild(box);
    }

    this.pinToggleBtn = document.createElement('button');
    this.pinToggleBtn.type = 'button';
    this.pinToggleBtn.className = 'ttm-lock-pin-eye-btn';
    this.pinToggleBtn.setAttribute('aria-pressed', 'false');
    this.pinToggleBtn.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    this.syncPinVisibilityUI();
    this.pinToggleBtn.addEventListener('click', () => {
      this.isPinRevealed = !this.isPinRevealed;
      this.syncPinVisibilityUI();
    });

    pinInputRow.appendChild(this.pinBoxesWrapEl);
    pinInputRow.appendChild(this.pinToggleBtn);

    this.pinFieldEl.appendChild(this.pinLabelEl);
    this.pinFieldEl.appendChild(pinInputRow);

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

    this.formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSubmit();
    });

    this.formEl.appendChild(this.identifierFieldEl);
    this.formEl.appendChild(this.pinFieldEl);
    this.formEl.appendChild(this.feedbackEl);
    this.formEl.appendChild(this.submitBtn);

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
    const pillarsFooter = document.createElement('footer');
    pillarsFooter.className = 'ttm-lock-pillars';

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
    pillarsFooter.appendChild(pillarsGrid);

    // 4. Modal único para escolher entre contas guardadas ou entrar noutra conta
    this.accountModalBackdropEl = document.createElement('div');
    this.accountModalBackdropEl.className = 'ttm-modal-backdrop ttm-lock-modal-backdrop';
    this.accountModalBackdropEl.setAttribute('role', 'dialog');
    this.accountModalBackdropEl.setAttribute('aria-modal', 'true');
    this.accountModalBackdropEl.style.display = 'none';
    this.accountModalBackdropEl.addEventListener('click', (e) => {
      if (e.target === this.accountModalBackdropEl) {
        this.closeAccountModal();
      }
    });

    const modalBox = document.createElement('div');
    modalBox.className = 'ttm-modal-box ttm-lock-modal-box';

    const modalHeader = document.createElement('div');
    modalHeader.className = 'ttm-lock-modal-header';

    this.accountModalTitleEl = document.createElement('h2');
    this.accountModalTitleEl.className = 'ttm-lock-modal-title';
    this.accountModalTitleEl.textContent = t('lock.chooseAccountTitle');

    this.accountModalCloseBtn = document.createElement('button');
    this.accountModalCloseBtn.type = 'button';
    this.accountModalCloseBtn.className = 'ttm-lock-modal-close';
    this.accountModalCloseBtn.setAttribute('aria-label', t('common.close'));
    this.accountModalCloseBtn.textContent = '×';
    this.accountModalCloseBtn.addEventListener('click', () => {
      this.closeAccountModal();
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
      this.closeAccountModal();
      this.clearToOtherAccount(true);
    });

    modalBox.appendChild(modalHeader);
    modalBox.appendChild(this.accountModalListEl);
    modalBox.appendChild(this.accountModalOtherBtn);

    this.accountModalBackdropEl.appendChild(modalBox);

    this.rootEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isAccountModalOpen) {
        e.stopPropagation();
        this.closeAccountModal();
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        this.adminKeyBuffer = (this.adminKeyBuffer + e.key).slice(-24);
        if (this.adminKeyTimerId) clearTimeout(this.adminKeyTimerId);
        this.adminKeyTimerId = setTimeout(() => {
          this.adminKeyBuffer = '';
        }, 4000);
        if (isAdminRouteSequence(this.adminKeyBuffer)) {
          this.adminKeyBuffer = '';
          this.clear();
          this.callbacks.onOpenAdminRoute?.();
        }
      }
    });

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
    this.rootEl.appendChild(pillarsFooter);
    this.rootEl.appendChild(this.accountModalBackdropEl);
    this.container.appendChild(this.rootEl);

    this.refreshLocale();
  }

  private cycleLocale(): void {
    const current = getCurrentLocale();
    const idx = LOCK_LOCALE_ORDER.indexOf(current);
    const nextLocale = LOCK_LOCALE_ORDER[(idx + 1) % LOCK_LOCALE_ORDER.length];
    this.clearFeedback();
    if (this.callbacks.onSelectLocale) {
      this.callbacks.onSelectLocale(nextLocale);
      this.refreshLocale();
      return;
    }
    setAppLocaleSync(nextLocale);
    this.refreshLocale();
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
      if (selectedAcc && accounts.length === 1) {
        this.clearToOtherAccount(true);
        return;
      }
      this.openAccountModal();
    });

    this.profilesBarEl.appendChild(triggerBtn);
    this.syncIdentifierFieldVisibility();

    if (this.isAccountModalOpen) {
      this.renderAccountModalList(accounts);
    }
  }

  private getEyeIconSvg(revealed: boolean): string {
    if (revealed) {
      return (
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>' +
        '<path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>' +
        '<path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/>' +
        '<line x1="1" y1="1" x2="23" y2="23"/>' +
        '</svg>'
      );
    }
    return (
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>' +
      '<circle cx="12" cy="12" r="3"/>' +
      '</svg>'
    );
  }

  private syncPinVisibilityUI(): void {
    const nextType = this.isPinRevealed ? 'text' : 'password';
    for (const box of this.pinBoxes) {
      box.type = nextType;
    }
    if (this.pinToggleBtn) {
      this.pinToggleBtn.innerHTML = this.getEyeIconSvg(this.isPinRevealed);
      this.pinToggleBtn.setAttribute('aria-pressed', String(this.isPinRevealed));
      this.pinToggleBtn.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    }
  }

  private syncIdentifierFieldVisibility(): void {
    if (!this.identifierFieldEl) return;
    const shouldHide = Boolean(this.selectedUid) && !this.isManualIdentifierOpen;
    this.identifierFieldEl.style.display = shouldHide ? 'none' : 'block';
    if (this.identifierHeaderEl) {
      const hasSaved = getAllLocalIdentities().length > 0;
      this.identifierHeaderEl.style.display =
        !shouldHide && this.isManualIdentifierOpen && hasSaved ? 'flex' : 'none';
    }
  }

  private getPinValue(): string {
    return this.pinBoxes.map((b) => b.value).join('');
  }

  private clearPinBoxes(): void {
    for (const box of this.pinBoxes) {
      box.value = '';
    }
  }

  private focusPinBox(index = 0): void {
    const clamped = Math.max(0, Math.min(5, index));
    this.pinBoxes[clamped]?.focus();
  }

  private focusFirstEmptyPinBox(): void {
    const emptyIdx = this.pinBoxes.findIndex((b) => !b.value);
    this.focusPinBox(emptyIdx >= 0 ? emptyIdx : 5);
  }

  private fillPinBoxesFrom(startIdx: number, digits: string): void {
    const clean = digits.replace(/\D/g, '');
    if (!clean) return;
    let cursor = startIdx;
    for (let i = 0; i < clean.length && cursor < 6; i++) {
      const box = this.pinBoxes[cursor];
      if (box) {
        box.value = clean[i];
      }
      cursor++;
    }
    this.focusPinBox(Math.min(5, cursor < 6 ? cursor : 5));
    this.handlePinInput();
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
        this.closeAccountModal();
        this.selectLocalProfile(acc.uid, true);
      });

      this.accountModalListEl.appendChild(itemBtn);
    }
  }

  private openAccountModal(): void {
    const accounts = getAllLocalIdentities();
    if (accounts.length === 0) return;
    this.isAccountModalOpen = true;
    this.renderAccountModalList(accounts);
    this.accountModalBackdropEl.style.display = 'flex';
    const trigger = this.profilesBarEl.querySelector('.ttm-lock-account-trigger');
    trigger?.setAttribute('aria-expanded', 'true');
  }

  private closeAccountModal(): void {
    this.isAccountModalOpen = false;
    if (this.accountModalBackdropEl) {
      this.accountModalBackdropEl.style.display = 'none';
    }
    const trigger = this.profilesBarEl?.querySelector('.ttm-lock-account-trigger');
    trigger?.setAttribute('aria-expanded', 'false');
  }

  private selectLocalProfile(uid: string, focusPin: boolean): void {
    const acc = getAllLocalIdentities().find((a) => a.uid === uid);
    if (!acc) return;

    this.selectedUid = acc.uid;
    this.isManualIdentifierOpen = false;
    this.selectedAutoIdentifier = resolveLocalProfileIdentifier(acc);
    this.identifierInput.value = this.selectedAutoIdentifier;
    this.clearPinBoxes();
    this.clearFeedback();
    this.renderLocalProfiles();
    this.syncIdentifierFieldVisibility();

    if (focusPin && this.isVisible) {
      setTimeout(() => this.focusPinBox(0), 40);
    }
  }

  private clearToOtherAccount(focusIdentifier: boolean): void {
    this.selectedUid = null;
    this.isManualIdentifierOpen = true;
    this.selectedAutoIdentifier = '';
    this.identifierInput.value = '';
    this.clearPinBoxes();
    this.clearFeedback();
    this.renderLocalProfiles();
    this.syncIdentifierFieldVisibility();

    if (focusIdentifier && this.isVisible) {
      setTimeout(() => this.identifierInput.focus(), 40);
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
    if (isAdminRouteSequence(raw)) {
      this.clear();
      this.callbacks.onOpenAdminRoute?.();
      return;
    }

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

    if (isAdminRouteSequence(rawPin)) {
      this.clear();
      this.callbacks.onOpenAdminRoute?.();
      return;
    }

    const cleanPin = rawPin.trim();
    const identifier = this.identifierInput.value.trim();

    if ((!identifier || this.isSelectedMigratedOriginForPin(cleanPin)) && this.tryLegacyPinUnlock(cleanPin)) {
      return;
    }

    if (this.selectedUid && /^\d{6}$/.test(cleanPin)) {
      const acc = getAllLocalIdentities().find((a) => a.uid === this.selectedUid);
      const targetLen = typeof acc?.pinLength === 'number' && acc.pinLength >= 6 ? acc.pinLength : 6;
      if (cleanPin.length === targetLen) {
        void this.trySilentLocalUnlock(cleanPin, this.selectedUid);
      }
    }
  }

  private isSelectedMigratedOriginForPin(pin: string): boolean {
    if (!this.selectedUid) return false;
    const expected = getUserByPin(pin);
    if (!expected) return false;
    const acc = getAllLocalIdentities().find((a) => a.uid === this.selectedUid);
    if (!acc) return false;
    return (
      acc.legacyOrigin === expected ||
      (expected === 'Truman' && (acc.internalEmail === 'truman@talk2tm.internal' || acc.talk2tmId === 'TM-TRMN-8524')) ||
      (expected === 'Mãezinha' && (acc.internalEmail === 'maezinha@talk2tm.internal' || acc.talk2tmId === 'TM-MAEZ-1357'))
    );
  }

  private tryLegacyPinUnlock(pin: string): boolean {
    if (this.callbacks.onCheckPinAttemptBlocked?.()?.blocked) {
      return false;
    }
    const exactUser = getUserByPin(pin);
    if (exactUser) {
      this.clear();
      this.callbacks.onUnlock(exactUser, pin);
      return true;
    }
    if (pin === '852456') {
      this.clear();
      this.callbacks.onUnlock('Truman', '852456');
      return true;
    }
    if (pin === '135790') {
      this.clear();
      this.callbacks.onUnlock('Mãezinha', '135790');
      return true;
    }
    return false;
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
    for (const box of this.pinBoxes) {
      box.setAttribute('aria-invalid', String(invalidTarget === 'pin'));
      if (message) {
        box.setAttribute('aria-describedby', 'ttm-lock-feedback');
      }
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
    for (const box of this.pinBoxes) {
      box.removeAttribute('aria-invalid');
      box.removeAttribute('aria-describedby');
    }
  }

  private async handleSubmit(): Promise<void> {
    if (this.isSubmitting) return;
    this.clearFeedback();

    const identifier = this.identifierInput.value.trim();
    const pin = this.getPinValue().trim();

    if (isAdminRouteSequence(identifier) || isAdminRouteSequence(pin)) {
      this.clear();
      this.callbacks.onOpenAdminRoute?.();
      return;
    }

    if ((!identifier || this.isSelectedMigratedOriginForPin(pin)) && (pin === '852456' || pin === '135790')) {
      if (this.tryLegacyPinUnlock(pin)) return;
    }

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
        this.focusFirstEmptyPinBox();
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

          const isLegacy = localMatch.internalEmail.toLowerCase().endsWith('@talk2tm.internal');
          const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
          if (!isOnline || isLegacy || !identifier || !this.callbacks.onLoginWithIdentifier) {
            const failState = this.callbacks.onRecordFailedPinAttempt?.();
            if (failState?.blocked) {
              this.showBlockedFeedback(failState.remainingMs);
            } else {
              this.showErrorMessage(t('lock.wrongPin'), 'pin');
            }
            this.focusFirstEmptyPinBox();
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
          this.focusFirstEmptyPinBox();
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
      this.focusFirstEmptyPinBox();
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
      this.focusFirstEmptyPinBox();
    } finally {
      this.setSubmittingState(false);
    }
  }

  public clear(): void {
    this.quickCheckSeq++;
    this.selectedUid = null;
    this.isManualIdentifierOpen = false;
    this.selectedAutoIdentifier = '';
    this.adminKeyBuffer = '';
    this.closeAccountModal();
    if (this.identifierInput) this.identifierInput.value = '';
    this.clearPinBoxes();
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
    if (this.pinBoxesWrapEl) {
      this.pinBoxesWrapEl.setAttribute('aria-label', t('lock.pinLabel'));
    }
    this.pinBoxes.forEach((box, idx) => {
      box.setAttribute('aria-label', `${t('lock.pinLabel')} ${idx + 1}`);
    });
    this.syncPinVisibilityUI();
    if (!this.isSubmitting) {
      this.submitTextEl.textContent = t('login.submitBtn');
    }
    this.createBtnEl.textContent = t('lock.createAccount');
    this.recoverBtnEl.textContent = t('lock.recoverAccess');
  }

  public show(options?: { focusAddAccount?: boolean }): void {
    this.isVisible = true;
    this.closeAccountModal();
    this.clearFeedback();
    this.clearPinBoxes();
    this.isPinRevealed = false;
    this.syncPinVisibilityUI();
    this.setSubmittingState(false);

    const accounts = getAllLocalIdentities();
    if (options?.focusAddAccount) {
      this.selectedUid = null;
      this.isManualIdentifierOpen = true;
      this.selectedAutoIdentifier = '';
      this.identifierInput.value = '';
    } else if (accounts.length >= 1 && !this.selectedUid) {
      this.selectedUid = accounts[0].uid;
      this.isManualIdentifierOpen = false;
      this.selectedAutoIdentifier = resolveLocalProfileIdentifier(accounts[0]);
      this.identifierInput.value = this.selectedAutoIdentifier;
    } else if (this.selectedUid) {
      const selectedAcc = accounts.find((a) => a.uid === this.selectedUid);
      if (selectedAcc) {
        this.isManualIdentifierOpen = false;
        this.selectedAutoIdentifier = resolveLocalProfileIdentifier(selectedAcc);
        this.identifierInput.value = this.selectedAutoIdentifier;
      } else {
        this.selectedUid = null;
        this.isManualIdentifierOpen = true;
        this.selectedAutoIdentifier = '';
        this.identifierInput.value = '';
      }
    } else {
      this.isManualIdentifierOpen = true;
      this.identifierInput.value = '';
    }

    this.refreshLocale();
    this.syncIdentifierFieldVisibility();
    this.rootEl.parentElement?.classList.add('is-lock-active');
    this.rootEl.style.display = 'flex';

    setTimeout(() => {
      if (!this.isVisible) return;
      if (this.selectedUid || (this.identifierInput.value.trim() && !this.isManualIdentifierOpen)) {
        this.focusPinBox(0);
      } else {
        this.identifierInput.focus();
      }
    }, 60);
  }

  public hide(): void {
    this.isVisible = false;
    this.closeAccountModal();
    if (this.pointerRafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.pointerRafId);
      this.pointerRafId = null;
    }
    this.rootEl.parentElement?.classList.remove('is-lock-active');
    this.rootEl.style.display = 'none';
  }
}
