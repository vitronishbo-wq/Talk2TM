/**
 * Talk2TM — Tela de Entrada Direta por PIN (Padrão)
 * Exibe o símbolo oficial Talk2TM + teclado numérico limpo de PIN.
 * Preserva 100% dos atalhos de legado (852456, 135790) e rota admin (*123456789*#).
 */

import { AllowedUser, getUserByPin } from '../config';
import { getActiveVaultPinLengths, getAllLocalIdentities } from '../identity';
import { isAdminRouteSequence, normalizeCalculatorSequence } from './calculator';
import { t } from '../i18n';

export function getTalk2TMIconSvg(size: number = 64, className: string = 'ttm-brand-mark-svg'): string {
  return `<svg class="${className}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" aria-hidden="true"><circle cx="256" cy="256" r="244" fill="#2563EB"/><path fill="#FFFFFF" d="M168 134h120c28.7 0 52 23.3 52 52v50c0 28.7-23.3 52-52 52h-92l-46 30c-5.2 3.4-12-0.4-12-6.6v-25.2c-12.5-8.9-20-23.4-20-39.2v-61c0-28.7 23.3-52 50-52z"/><path fill="#FFFFFF" stroke="#2563EB" stroke-width="18" stroke-linejoin="round" d="M224 224h120c28.7 0 52 23.3 52 52v50c0 15.8-7.5 30.3-20 39.2v25.2c0 6.2-6.8 10-12 6.6l-46-30h-94c-28.7 0-52-23.3-52-52v-39c0-28.7 23.3-52 52-52z"/><path fill="#2563EB" d="M256 208c2.6 25.5 18.5 41.4 44 44-25.5 2.6-41.4 18.5-44 44-2.6-25.5-18.5-41.4-44-44 25.5-2.6 41.4-18.5 44-44z"/></svg>`;
}

export interface Talk2TMLockCallbacks {
  onUnlock: (user: AllowedUser, pin: string) => void;
  onCheckCustomPin?: (
    displayValue: string,
    inputSequence: string,
    selectedUid?: string | null
  ) => Promise<boolean>;
  onCheckPinAttemptBlocked?: () => { blocked: boolean; remainingMs: number } | null;
  onRecordFailedPinAttempt?: () => { blocked: boolean; remainingMs: number } | null;
  onOpenOnboarding: () => void;
  onOpenRecovery: () => void;
  onOpenLogin?: () => void;
  onOpenAdminRoute?: () => void;
}

export class Talk2TMLockScreen {
  private container: HTMLElement;
  private callbacks: Talk2TMLockCallbacks;

  private sequence: string = '';
  private checkSeq: number = 0;
  private isVisible: boolean = false;
  private hasUnreadDotState: boolean = false;
  private selectedUid: string | null = null;

  private rootEl!: HTMLElement;
  private logoWrapEl!: HTMLElement;
  private unreadDotEl!: HTMLElement;
  private subtitleEl!: HTMLElement;
  private accountChipsBarEl!: HTMLElement;
  private pinDotsEl!: HTMLElement;
  private backspaceBtnEl!: HTMLButtonElement;
  private feedbackEl!: HTMLElement;
  private createBtnEl!: HTMLButtonElement;
  private recoverBtnEl!: HTMLButtonElement;
  private switchAccountBtnEl!: HTMLButtonElement;
  private switchSepEl!: HTMLElement;
  private asteriskBtnEl?: HTMLButtonElement;
  private hashBtnEl?: HTMLButtonElement;
  private feedbackTimerId: ReturnType<typeof setTimeout> | null = null;
  private pendingFailTimerId: ReturnType<typeof setTimeout> | null = null;
  private hasUncommittedFailedAttempt: boolean = false;

  constructor(container: HTMLElement, callbacks: Talk2TMLockCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.buildDOM();
    this.setupKeyboard();
  }

  private getShortAccountName(displayName: string, username?: string): string {
    const raw = (displayName || username || 'U').trim();
    const firstWord = raw.split(/\s+/)[0] || raw;
    return firstWord.length > 14 ? `${firstWord.slice(0, 13)}…` : firstWord;
  }

  private buildDOM(): void {
    this.rootEl = document.createElement('div');
    this.rootEl.id = 'ttm-lock-screen';
    this.rootEl.className = 'ttm-lock-shell';
    this.rootEl.style.display = 'none';

    // Cabeçalho visual com símbolo oficial Talk2TM
    const heroEl = document.createElement('div');
    heroEl.className = 'ttm-lock-hero';

    this.logoWrapEl = document.createElement('div');
    this.logoWrapEl.className = 'ttm-lock-logo-wrap';
    this.logoWrapEl.innerHTML = getTalk2TMIconSvg(64, 'ttm-lock-logo');

    this.unreadDotEl = document.createElement('span');
    this.unreadDotEl.className = 'ttm-lock-unread-dot';
    this.unreadDotEl.setAttribute('aria-label', t('lock.unreadLabel'));
    this.unreadDotEl.title = t('lock.unreadLabel');
    this.logoWrapEl.appendChild(this.unreadDotEl);

    const titleEl = document.createElement('h1');
    titleEl.className = 'ttm-lock-title';
    titleEl.textContent = 'Talk2TM';

    this.subtitleEl = document.createElement('p');
    this.subtitleEl.className = 'ttm-lock-subtitle';
    this.subtitleEl.textContent = t('lock.subtitleDefault');

    heroEl.appendChild(this.logoWrapEl);
    heroEl.appendChild(titleEl);
    heroEl.appendChild(this.subtitleEl);

    // Barra compacta de seleção rápida de perfil (visível apenas quando há 2+ contas locais)
    this.accountChipsBarEl = document.createElement('div');
    this.accountChipsBarEl.className = 'ttm-lock-chips';
    this.accountChipsBarEl.style.display = 'none';

    // Visor limpo do PIN
    const pinBarEl = document.createElement('div');
    pinBarEl.className = 'ttm-pin-visor';

    this.pinDotsEl = document.createElement('div');
    this.pinDotsEl.className = 'ttm-pin-dots';
    this.pinDotsEl.setAttribute('aria-live', 'polite');

    this.backspaceBtnEl = document.createElement('button');
    this.backspaceBtnEl.type = 'button';
    this.backspaceBtnEl.className = 'ttm-pin-backspace';
    this.backspaceBtnEl.textContent = '⌫';
    this.backspaceBtnEl.title = t('lock.backspaceLabel');
    this.backspaceBtnEl.setAttribute('aria-label', t('lock.backspaceLabel'));
    this.backspaceBtnEl.disabled = true;
    this.backspaceBtnEl.addEventListener('click', (e) => {
      e.preventDefault();
      this.backspace();
    });

    pinBarEl.appendChild(this.pinDotsEl);
    pinBarEl.appendChild(this.backspaceBtnEl);

    this.feedbackEl = document.createElement('div');
    this.feedbackEl.className = 'ttm-lock-feedback';
    this.feedbackEl.setAttribute('role', 'status');
    this.feedbackEl.textContent = '';

    // Teclado numérico 3x4 limpo (suporta PINs numéricos e sequência *123456789*#)
    const keypad = document.createElement('div');
    keypad.className = 'ttm-pin-keypad';

    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
    keys.forEach((key) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        key === '*' || key === '#' ? 'ttm-pin-key ttm-pin-key-sym' : 'ttm-pin-key';
      btn.textContent = key;
      btn.setAttribute(
        'aria-label',
        key === '*' ? t('lock.keyAsterisk') : key === '#' ? t('lock.keyHash') : key
      );
      if (key === '*') this.asteriskBtnEl = btn;
      if (key === '#') this.hashBtnEl = btn;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        this.inputToken(key);
      });
      keypad.appendChild(btn);
    });

    // Ações secundárias discretas (Criar conta · Recuperar acesso · Entrar noutra conta)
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

    this.switchSepEl = document.createElement('span');
    this.switchSepEl.className = 'ttm-lock-sep';
    this.switchSepEl.setAttribute('aria-hidden', 'true');
    this.switchSepEl.textContent = '·';

    this.switchAccountBtnEl = document.createElement('button');
    this.switchAccountBtnEl.type = 'button';
    this.switchAccountBtnEl.className = 'ttm-lock-link';
    this.switchAccountBtnEl.textContent = t('lock.switchAccountLink');
    this.switchAccountBtnEl.addEventListener('click', () => {
      this.callbacks.onOpenLogin?.();
    });

    footerActions.appendChild(this.createBtnEl);
    footerActions.appendChild(sep);
    footerActions.appendChild(this.recoverBtnEl);
    footerActions.appendChild(this.switchSepEl);
    footerActions.appendChild(this.switchAccountBtnEl);

    this.rootEl.appendChild(heroEl);
    this.rootEl.appendChild(this.accountChipsBarEl);
    this.rootEl.appendChild(pinBarEl);
    this.rootEl.appendChild(this.feedbackEl);
    this.rootEl.appendChild(keypad);
    this.rootEl.appendChild(footerActions);

    this.container.appendChild(this.rootEl);
    this.renderPinVisor();
  }

  private renderAccountChips(): void {
    const accounts = getAllLocalIdentities();
    if (this.selectedUid && !accounts.some((a) => a.uid === this.selectedUid)) {
      this.selectedUid = null;
    }

    const showLoginOption = Boolean(this.callbacks.onOpenLogin);
    if (accounts.length < 2) {
      this.accountChipsBarEl.innerHTML = '';
      this.accountChipsBarEl.style.display = 'none';
      this.switchSepEl.style.display = showLoginOption ? '' : 'none';
      this.switchAccountBtnEl.style.display = showLoginOption ? '' : 'none';
      return;
    }

    this.accountChipsBarEl.innerHTML = '';
    this.accountChipsBarEl.style.display = 'flex';
    this.switchSepEl.style.display = 'none';
    this.switchAccountBtnEl.style.display = 'none';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `ttm-lock-chip ${this.selectedUid === null ? 'is-active' : ''}`;
    allBtn.textContent = t('lock.allAccountsChip');
    allBtn.addEventListener('click', () => {
      this.setSelectedUid(null);
    });
    this.accountChipsBarEl.appendChild(allBtn);

    for (const acc of accounts) {
      const shortName = this.getShortAccountName(acc.displayName, acc.username);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `ttm-lock-chip ${this.selectedUid === acc.uid ? 'is-active' : ''}`;
      chip.setAttribute('aria-pressed', String(this.selectedUid === acc.uid));

      const avatar = document.createElement('span');
      avatar.className = 'ttm-lock-chip-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = shortName.charAt(0).toUpperCase() || 'U';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'ttm-lock-chip-name';
      nameSpan.textContent = shortName;

      chip.appendChild(avatar);
      chip.appendChild(nameSpan);
      chip.addEventListener('click', () => {
        this.setSelectedUid(acc.uid);
      });
      this.accountChipsBarEl.appendChild(chip);
    }

    if (showLoginOption) {
      const addChip = document.createElement('button');
      addChip.type = 'button';
      addChip.className = 'ttm-lock-chip ttm-lock-chip-add';
      addChip.textContent = t('lock.addAccountChip');
      addChip.addEventListener('click', () => {
        this.callbacks.onOpenLogin?.();
      });
      this.accountChipsBarEl.appendChild(addChip);
    }
  }

  public setSelectedUid(uid: string | null): void {
    this.selectedUid = uid;
    this.sequence = '';
    this.cancelPendingFailTimer();
    this.clearFeedback();
    this.renderPinVisor();
    this.refreshLocale();
  }

  private setupKeyboard(): void {
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (!this.isVisible) return;
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;

      const key = e.key;
      if (key >= '0' && key <= '9') {
        this.inputToken(key);
      } else if (key === '*' || key === 'x' || key === 'X') {
        this.inputToken('*');
      } else if (key === '#') {
        e.preventDefault();
        this.inputToken('#');
      } else if (key === 'Backspace') {
        this.backspace();
      } else if (key === 'Escape' || key.toLowerCase() === 'c') {
        this.clear();
      } else if (key === 'Enter' || key === '=') {
        e.preventDefault();
        void this.verifyManualSubmit();
      }
    });
  }

  private showBlockedFeedback(remainingMs: number): void {
    const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
    this.showError(t('err.pinLockedTemporary', { seconds }));
  }

  private cancelPendingFailTimer(): void {
    if (this.pendingFailTimerId) {
      clearTimeout(this.pendingFailTimerId);
      this.pendingFailTimerId = null;
    }
    this.hasUncommittedFailedAttempt = false;
  }

  private commitPendingFailedAttempt(showErrorMsg: boolean = false): void {
    if (!this.hasUncommittedFailedAttempt) return;
    this.cancelPendingFailTimer();
    const res = this.callbacks.onRecordFailedPinAttempt?.();
    if (res?.blocked) {
      this.showBlockedFeedback(res.remainingMs);
    } else if (showErrorMsg) {
      const hasAccounts = getAllLocalIdentities().length > 0;
      this.showError(hasAccounts ? t('lock.wrongPin') : t('lock.noAccount'));
    }
  }

  public inputToken(rawToken: string): void {
    const clean = normalizeCalculatorSequence(rawToken);
    if (!clean) return;

    this.cancelPendingFailTimer();
    this.clearFeedback();
    this.sequence += clean;
    if (this.sequence.length > 256) {
      this.sequence = this.sequence.slice(-128);
    }
    this.renderPinVisor();

    if (isAdminRouteSequence(this.sequence)) {
      this.cancelPendingFailTimer();
      this.clear();
      this.callbacks.onOpenAdminRoute?.();
      return;
    }

    const blockState = this.callbacks.onCheckPinAttemptBlocked?.();
    if (blockState?.blocked) {
      this.cancelPendingFailTimer();
      this.sequence = '';
      this.renderPinVisor();
      this.showBlockedFeedback(blockState.remainingMs);
      return;
    }

    if (this.checkLegacyUnlock()) {
      return;
    }

    void this.checkVaultUnlock(false);
  }

  private checkLegacyUnlock(): boolean {
    if (this.callbacks.onCheckPinAttemptBlocked?.()?.blocked) {
      return false;
    }
    const exactUser = getUserByPin(this.sequence);
    if (exactUser) {
      const matched = this.sequence;
      this.cancelPendingFailTimer();
      this.clear();
      this.callbacks.onUnlock(exactUser, matched);
      return true;
    }
    if (this.sequence.endsWith('852456')) {
      this.cancelPendingFailTimer();
      this.clear();
      this.callbacks.onUnlock('Truman', '852456');
      return true;
    }
    if (this.sequence.endsWith('135790')) {
      this.cancelPendingFailTimer();
      this.clear();
      this.callbacks.onUnlock('Mãezinha', '135790');
      return true;
    }
    return false;
  }

  private async checkVaultUnlock(showErrorOnMiss: boolean): Promise<boolean> {
    if (!this.callbacks.onCheckCustomPin || !this.isVisible) return false;
    const seqId = ++this.checkSeq;
    const snap = this.sequence;
    try {
      const unlocked = await this.callbacks.onCheckCustomPin(snap, snap, this.selectedUid);
      if (unlocked && seqId === this.checkSeq) {
        this.cancelPendingFailTimer();
        this.clear();
        return true;
      }
      if (seqId === this.checkSeq && snap.length > 0) {
        const selectedAcc = this.selectedUid
          ? getAllLocalIdentities().find((a) => a.uid === this.selectedUid)
          : null;
        const activeLengths =
          selectedAcc && typeof selectedAcc.pinLength === 'number' && selectedAcc.pinLength >= 6
            ? [selectedAcc.pinLength]
            : getActiveVaultPinLengths();
        const matchesCandidateLen =
          /^\d{6,}$/.test(snap) && activeLengths.includes(snap.length);
        if (showErrorOnMiss) {
          this.hasUncommittedFailedAttempt = true;
          this.commitPendingFailedAttempt(true);
        } else if (matchesCandidateLen) {
          this.hasUncommittedFailedAttempt = true;
          if (this.pendingFailTimerId) {
            clearTimeout(this.pendingFailTimerId);
          }
          this.pendingFailTimerId = setTimeout(() => {
            this.pendingFailTimerId = null;
            this.commitPendingFailedAttempt(true);
          }, 950);
        }
      }
    } catch {
      // Silencioso
    }
    return false;
  }

  private async verifyManualSubmit(): Promise<void> {
    if (isAdminRouteSequence(this.sequence)) {
      this.cancelPendingFailTimer();
      this.clear();
      this.callbacks.onOpenAdminRoute?.();
      return;
    }
    const blockState = this.callbacks.onCheckPinAttemptBlocked?.();
    if (blockState?.blocked) {
      this.cancelPendingFailTimer();
      this.sequence = '';
      this.renderPinVisor();
      this.showBlockedFeedback(blockState.remainingMs);
      return;
    }
    if (this.checkLegacyUnlock()) {
      return;
    }
    if (!this.sequence) {
      this.showError(t('lock.enterPinPrompt'));
      return;
    }
    await this.checkVaultUnlock(true);
  }

  public backspace(): void {
    this.commitPendingFailedAttempt(false);
    if (this.sequence.length > 0) {
      this.sequence = this.sequence.slice(0, -1);
      this.clearFeedback();
      this.renderPinVisor();
    }
  }

  public clear(): void {
    this.commitPendingFailedAttempt(false);
    this.sequence = '';
    this.clearFeedback();
    this.renderPinVisor();
  }

  private renderPinVisor(): void {
    if (!this.pinDotsEl) return;
    this.backspaceBtnEl.disabled = this.sequence.length === 0;
    this.pinDotsEl.innerHTML = '';

    if (this.sequence.length === 0) {
      const placeholder = document.createElement('span');
      placeholder.className = 'ttm-pin-placeholder';
      placeholder.textContent = '• • • •';
      this.pinDotsEl.appendChild(placeholder);
      return;
    }

    const visibleCount = Math.min(this.sequence.length, 14);
    for (let i = 0; i < visibleCount; i++) {
      const dot = document.createElement('span');
      dot.className = 'ttm-pin-dot is-filled';
      dot.setAttribute('aria-hidden', 'true');
      this.pinDotsEl.appendChild(dot);
    }
  }

  private showError(msg: string): void {
    if (!this.feedbackEl) return;
    this.feedbackEl.textContent = msg;
    if (this.feedbackTimerId) {
      clearTimeout(this.feedbackTimerId);
    }
    this.feedbackTimerId = setTimeout(() => {
      this.feedbackEl.textContent = '';
      this.feedbackTimerId = null;
    }, 3200);
  }

  private clearFeedback(): void {
    if (this.feedbackTimerId) {
      clearTimeout(this.feedbackTimerId);
      this.feedbackTimerId = null;
    }
    if (this.feedbackEl) {
      this.feedbackEl.textContent = '';
    }
  }

  public setUnreadDot(active: boolean): void {
    this.hasUnreadDotState = active;
    if (!this.logoWrapEl) return;
    if (active) {
      this.logoWrapEl.classList.add('is-unread');
    } else {
      this.logoWrapEl.classList.remove('is-unread');
    }
  }

  public hasUnreadDot(): boolean {
    return this.hasUnreadDotState;
  }

  public refreshLocale(): void {
    const accounts = getAllLocalIdentities();
    this.renderAccountChips();
    const selectedAcc = this.selectedUid
      ? accounts.find((a) => a.uid === this.selectedUid)
      : null;

    if (selectedAcc) {
      this.subtitleEl.textContent = t('lock.subtitleForAccount', {
        name: this.getShortAccountName(selectedAcc.displayName, selectedAcc.username),
      });
    } else {
      this.subtitleEl.textContent =
        accounts.length > 0 ? t('lock.subtitleDefault') : t('lock.subtitleNoVault');
    }
    this.unreadDotEl.setAttribute('aria-label', t('lock.unreadLabel'));
    this.unreadDotEl.title = t('lock.unreadLabel');
    this.backspaceBtnEl.title = t('lock.backspaceLabel');
    this.backspaceBtnEl.setAttribute('aria-label', t('lock.backspaceLabel'));
    this.createBtnEl.textContent = t('lock.createAccount');
    this.recoverBtnEl.textContent = t('lock.recoverAccess');
    this.switchAccountBtnEl.textContent = t('lock.switchAccountLink');
    this.asteriskBtnEl?.setAttribute('aria-label', t('lock.keyAsterisk'));
    this.hashBtnEl?.setAttribute('aria-label', t('lock.keyHash'));
  }

  public show(): void {
    this.clear();
    this.refreshLocale();
    this.isVisible = true;
    this.rootEl.style.display = 'flex';
  }

  public hide(): void {
    this.isVisible = false;
    this.rootEl.style.display = 'none';
  }
}
