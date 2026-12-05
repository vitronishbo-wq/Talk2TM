/**
 * Talk2TM — Tela Limpa de Entrada (Padrão)
 * Exibe:
 * - Logótipo e identidade Talk2TM (com ponto discreto se houver não lidas)
 * - Faixa horizontal compacta de perfis locais (quando existirem), preenchendo o identificador ao clicar
 * - Campo de utilizador / telefone / e-mail
 * - Campo de senha / PIN
 * - Botão Entrar
 * - Ligações Criar conta e Recuperar acesso
 * Preserva 100% os códigos legados (852456, 135790) e a rota secreta Admin (*123456789*#).
 */

import { AllowedUser, getUserByPin } from '../config';
import {
  LocalIdentity,
  getAllLocalIdentities,
  parseLoginIdentifier,
} from '../identity';
import { hashPhoneNumber } from '../utils/phone';
import { isAdminRouteSequence } from './calculator';
import { t } from '../i18n';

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

  private rootEl!: HTMLElement;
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
  private identifierInput!: HTMLInputElement;
  private pinInput!: HTMLInputElement;
  private pinToggleBtn!: HTMLButtonElement;
  private feedbackEl!: HTMLElement;
  private submitBtn!: HTMLButtonElement;
  private createBtnEl!: HTMLButtonElement;
  private recoverBtnEl!: HTMLButtonElement;

  constructor(container: HTMLElement, callbacks: Talk2TMLockCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.buildDOM();
  }

  private buildDOM(): void {
    this.rootEl = document.createElement('div');
    this.rootEl.id = 'ttm-lock-screen';
    this.rootEl.className = 'ttm-lock-shell';
    this.rootEl.style.display = 'none';

    const cardEl = document.createElement('div');
    cardEl.className = 'ttm-lock-card';

    // 1. Logótipo e identidade Talk2TM
    const heroEl = document.createElement('div');
    heroEl.className = 'ttm-lock-hero';

    this.logoWrapEl = document.createElement('div');
    this.logoWrapEl.className = 'ttm-lock-logo-wrap';
    this.logoWrapEl.innerHTML = getTalk2TMIconSvg(56, 'ttm-lock-logo');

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

    // 2. Faixa horizontal compacta de perfis locais (visível apenas quando há contas no aparelho)
    this.profilesBarEl = document.createElement('div');
    this.profilesBarEl.className = 'ttm-lock-profiles';
    this.profilesBarEl.style.display = 'none';

    // 3. Formulário limpo: Identificador + Senha/PIN + Botão Entrar
    this.formEl = document.createElement('form');
    this.formEl.className = 'ttm-form ttm-lock-form';
    this.formEl.noValidate = true;

    this.identifierInput = document.createElement('input');
    this.identifierInput.type = 'text';
    this.identifierInput.id = 'ttm-login-identifier';
    this.identifierInput.className = 'ttm-input ttm-input-left';
    this.identifierInput.placeholder = t('login.identifierPlaceholder');
    this.identifierInput.autocomplete = 'username';
    this.identifierInput.autocapitalize = 'none';
    this.identifierInput.spellcheck = false;
    this.identifierInput.maxLength = 120;
    this.identifierInput.addEventListener('input', () => {
      this.handleIdentifierInput();
    });

    const pinWrap = document.createElement('div');
    pinWrap.className = 'ttm-input-group';

    this.pinInput = document.createElement('input');
    this.pinInput.type = 'password';
    this.pinInput.id = 'ttm-login-pin';
    this.pinInput.className = 'ttm-input ttm-input-with-toggle ttm-input-left';
    this.pinInput.placeholder = t('login.pinPlaceholder');
    this.pinInput.autocomplete = 'current-password';
    this.pinInput.inputMode = 'text';
    this.pinInput.maxLength = 128;
    this.pinInput.addEventListener('input', () => {
      this.handlePinInput();
    });

    this.pinToggleBtn = document.createElement('button');
    this.pinToggleBtn.type = 'button';
    this.pinToggleBtn.className = 'ttm-toggle-vis-btn';
    this.pinToggleBtn.textContent = t('common.show');
    this.pinToggleBtn.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    this.pinToggleBtn.addEventListener('click', () => {
      const showing = this.pinInput.type === 'text';
      this.pinInput.type = showing ? 'password' : 'text';
      this.pinToggleBtn.textContent = showing ? t('common.show') : t('common.hide');
    });

    pinWrap.appendChild(this.pinInput);
    pinWrap.appendChild(this.pinToggleBtn);

    this.feedbackEl = document.createElement('div');
    this.feedbackEl.className = 'ttm-error ttm-lock-feedback';
    this.feedbackEl.setAttribute('role', 'status');
    this.feedbackEl.textContent = '';

    this.submitBtn = document.createElement('button');
    this.submitBtn.type = 'submit';
    this.submitBtn.className = 'ttm-btn ttm-btn-primary ttm-btn-large';
    this.submitBtn.textContent = t('login.submitBtn');

    this.formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSubmit();
    });

    this.formEl.appendChild(this.identifierInput);
    this.formEl.appendChild(pinWrap);
    this.formEl.appendChild(this.feedbackEl);
    this.formEl.appendChild(this.submitBtn);

    // 4. Rodapé: Criar conta e Recuperar acesso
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

    cardEl.appendChild(heroEl);
    cardEl.appendChild(this.profilesBarEl);
    cardEl.appendChild(this.formEl);
    cardEl.appendChild(footerActions);

    // 5. Modal único para escolher entre contas guardadas ou entrar noutra conta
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
      }
    });

    this.rootEl.appendChild(cardEl);
    this.rootEl.appendChild(this.accountModalBackdropEl);
    this.container.appendChild(this.rootEl);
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
      this.openAccountModal();
    });

    this.profilesBarEl.appendChild(triggerBtn);

    if (this.isAccountModalOpen) {
      this.renderAccountModalList(accounts);
    }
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
    this.selectedAutoIdentifier = resolveLocalProfileIdentifier(acc);
    this.identifierInput.value = this.selectedAutoIdentifier;
    this.pinInput.value = '';
    this.clearFeedback();
    this.renderLocalProfiles();

    if (focusPin && this.isVisible) {
      setTimeout(() => this.pinInput.focus(), 40);
    }
  }

  private clearToOtherAccount(focusIdentifier: boolean): void {
    this.selectedUid = null;
    this.selectedAutoIdentifier = '';
    this.identifierInput.value = '';
    this.pinInput.value = '';
    this.clearFeedback();
    this.renderLocalProfiles();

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
      this.selectedAutoIdentifier = '';
      this.renderLocalProfiles();
    }
  }

  private handlePinInput(): void {
    this.clearFeedback();
    const rawPin = this.pinInput.value;

    if (isAdminRouteSequence(rawPin)) {
      this.clear();
      this.callbacks.onOpenAdminRoute?.();
      return;
    }

    const cleanPin = rawPin.trim();
    const identifier = this.identifierInput.value.trim();

    if (!identifier && this.tryLegacyPinUnlock(cleanPin)) {
      return;
    }

    if (this.selectedUid && /^\d{6,}$/.test(cleanPin)) {
      const acc = getAllLocalIdentities().find((a) => a.uid === this.selectedUid);
      const targetLen = typeof acc?.pinLength === 'number' && acc.pinLength >= 6 ? acc.pinLength : 6;
      if (cleanPin.length === targetLen) {
        void this.trySilentLocalUnlock(cleanPin, this.selectedUid);
      }
    }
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

  private showBlockedFeedback(remainingMs: number): void {
    const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
    this.feedbackEl.textContent = t('err.pinLockedTemporary', { seconds });
  }

  private clearFeedback(): void {
    if (this.feedbackEl) {
      this.feedbackEl.textContent = '';
    }
  }

  private async handleSubmit(): Promise<void> {
    if (this.isSubmitting) return;
    this.clearFeedback();

    const identifier = this.identifierInput.value.trim();
    const pin = this.pinInput.value.trim();

    if (isAdminRouteSequence(identifier) || isAdminRouteSequence(pin)) {
      this.clear();
      this.callbacks.onOpenAdminRoute?.();
      return;
    }

    if (!identifier && (pin === '852456' || pin === '135790')) {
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
      if (!pin) {
        this.feedbackEl.textContent = t('lock.enterPinPrompt');
        this.pinInput.focus();
        return;
      }

      if (this.callbacks.onCheckCustomPin) {
        this.isSubmitting = true;
        this.submitBtn.disabled = true;
        this.submitBtn.textContent = t('login.submittingBtn');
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
              this.feedbackEl.textContent = t('lock.wrongPin');
            }
            this.pinInput.focus();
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
          this.feedbackEl.textContent =
            this.callbacks.extractError?.(err) ||
            (err instanceof Error ? err.message : t('login.errInvalidCredentials'));
          this.pinInput.focus();
          return;
        } finally {
          this.isSubmitting = false;
          this.submitBtn.disabled = false;
          this.submitBtn.textContent = t('login.submitBtn');
        }
      }
    }

    if (!identifier) {
      this.feedbackEl.textContent = t('login.errIdentifierRequired');
      this.identifierInput.focus();
      return;
    }

    const parsed = parseLoginIdentifier(identifier);
    if (!parsed.valid) {
      this.feedbackEl.textContent =
        ('error' in parsed ? parsed.error : '') || t('login.errInvalidIdentifier');
      this.identifierInput.focus();
      return;
    }

    if (!/^\d{6,}$/.test(pin)) {
      this.feedbackEl.textContent = t('login.errPinRequired');
      this.pinInput.focus();
      return;
    }

    if (!this.callbacks.onLoginWithIdentifier) return;
    this.isSubmitting = true;
    this.submitBtn.disabled = true;
    this.submitBtn.textContent = t('login.submittingBtn');
    try {
      await this.callbacks.onLoginWithIdentifier({
        identifier,
        pin,
        rememberOnDevice: true,
      });
      this.clear();
    } catch (err) {
      this.feedbackEl.textContent =
        this.callbacks.extractError?.(err) ||
        (err instanceof Error ? err.message : t('login.errInvalidCredentials'));
      this.pinInput.focus();
    } finally {
      this.isSubmitting = false;
      this.submitBtn.disabled = false;
      this.submitBtn.textContent = t('login.submitBtn');
    }
  }

  public clear(): void {
    this.quickCheckSeq++;
    this.selectedUid = null;
    this.selectedAutoIdentifier = '';
    this.closeAccountModal();
    if (this.identifierInput) this.identifierInput.value = '';
    if (this.pinInput) {
      this.pinInput.value = '';
      this.pinInput.type = 'password';
    }
    if (this.pinToggleBtn) this.pinToggleBtn.textContent = t('common.show');
    if (this.submitBtn) {
      this.submitBtn.disabled = false;
      this.submitBtn.textContent = t('login.submitBtn');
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
    this.identifierInput.placeholder = t('login.identifierPlaceholder');
    this.pinInput.placeholder = t('login.pinPlaceholder');
    this.pinToggleBtn.textContent =
      this.pinInput.type === 'text' ? t('common.hide') : t('common.show');
    this.pinToggleBtn.setAttribute('aria-label', t('pass.pinVisToggleAria'));
    if (!this.isSubmitting) {
      this.submitBtn.textContent = t('login.submitBtn');
    }
    this.createBtnEl.textContent = t('lock.createAccount');
    this.recoverBtnEl.textContent = t('lock.recoverAccess');
  }

  public show(options?: { focusAddAccount?: boolean }): void {
    this.isVisible = true;
    this.closeAccountModal();
    this.clearFeedback();
    this.pinInput.value = '';
    this.pinInput.type = 'password';
    this.pinToggleBtn.textContent = t('common.show');
    this.submitBtn.disabled = false;
    this.submitBtn.textContent = t('login.submitBtn');

    const accounts = getAllLocalIdentities();
    if (options?.focusAddAccount) {
      this.selectedUid = null;
      this.selectedAutoIdentifier = '';
      this.identifierInput.value = '';
    } else if (accounts.length >= 1 && !this.selectedUid) {
      this.selectedUid = accounts[0].uid;
      this.selectedAutoIdentifier = resolveLocalProfileIdentifier(accounts[0]);
      this.identifierInput.value = this.selectedAutoIdentifier;
    } else if (this.selectedUid) {
      const selectedAcc = accounts.find((a) => a.uid === this.selectedUid);
      if (selectedAcc) {
        this.selectedAutoIdentifier = resolveLocalProfileIdentifier(selectedAcc);
        this.identifierInput.value = this.selectedAutoIdentifier;
      } else {
        this.selectedUid = null;
        this.selectedAutoIdentifier = '';
        this.identifierInput.value = '';
      }
    } else {
      this.identifierInput.value = '';
    }

    this.refreshLocale();
    this.rootEl.style.display = 'flex';

    setTimeout(() => {
      if (!this.isVisible) return;
      if (this.selectedUid || this.identifierInput.value.trim()) {
        this.pinInput.focus();
      } else {
        this.identifierInput.focus();
      }
    }, 60);
  }

  public hide(): void {
    this.isVisible = false;
    this.closeAccountModal();
    this.rootEl.style.display = 'none';
  }
}
