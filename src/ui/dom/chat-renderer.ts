import { LOCALE_REGISTRY, getCurrentLocale, t } from '../../i18n';
import { LocalIdentity } from '../../identity';
import { MediaSignalingDocument, TransferProgressEvent, VaultManifestRecord } from '../../media/engine';
import {
  Conversation,
  ConversationInvite,
  ExplorableProfileTarget,
  Message,
  ReportSourceType,
  UserSession,
} from '../../types';
import { clearReloadDraft } from '../../utils/build-info';
import { formatDateSeparatorLabel, formatFullDateTime, formatTime, getLocalDateKey } from '../../utils/sanitize';
import { createMonogramAvatar } from '../dating/avatar';
import { formatBytesCompact, formatCaptureSourceLabel, formatDurationClock } from '../media-exchange-modal';

export interface LivePillDomInput {
  key: string;
  kind: 'invite' | 'match' | 'message' | 'jit' | 'media_request' | 'media';
  title: string;
  subtitle: string;
  actionLabel: string;
  avatarName?: string;
  avatarSeed?: string;
  avatarPhotoUrl?: string | null;
  durationMs?: number;
  onAction: () => void | Promise<void>;
  onInspect?: () => void;
  onDismiss?: () => void;
}

export interface ChatViewDomRefs {
  chatViewEl: HTMLElement;
  loadOlderBtn: HTMLButtonElement;
  selectModeBtn: HTMLButtonElement;
  chatProposeActivityBtnEl: HTMLButtonElement;
  inactivityNoticeEl: HTMLElement;
  chatMissionCardEl: HTMLElement;
  msgListEl: HTMLElement;
  sendFormEl: HTMLFormElement;
  msgInputEl: HTMLInputElement;
  charCountEl: HTMLElement;
  sendBtnEl: HTMLButtonElement;
  mediaAttachBtnEl: HTMLButtonElement;
  selectionBarEl: HTMLElement;
  selectAllBtnEl: HTMLButtonElement;
  cancelSelectionBtnEl: HTMLButtonElement;
  deleteBtnEl: HTMLButtonElement;
}

export function buildChatViewDom(opts: {
  getIsSelectionMode: () => boolean;
  getRenderedMessageCount: () => number;
  onLoadOlder: () => void;
  onExitSelectionMode: () => void;
  onSelectAllMessages: () => void;
  onToggleSelectAll: () => void;
  onDeleteSelectedClick: () => void;
  onOpenProposeActivity: () => void;
  onOpenChatMediaComposer: () => void;
  onPersistDraft: () => void;
  onSendMessage: (text: string) => void;
}): ChatViewDomRefs {
  const chatViewEl = document.createElement('div');
  chatViewEl.id = 'ttm-chat';
  chatViewEl.className = 'ttm-chat-box';
  chatViewEl.style.display = 'none';

  const topBar = document.createElement('div');
  topBar.className = 'ttm-topbar';

  const topBarActions = document.createElement('div');
  topBarActions.className = 'ttm-topbar-actions';

  const loadOlderBtn = document.createElement('button');
  loadOlderBtn.type = 'button';
  loadOlderBtn.className = 'ttm-topbar-link';
  loadOlderBtn.textContent = t('chat.loadOlder');
  loadOlderBtn.style.display = 'none';
  loadOlderBtn.addEventListener('click', () => {
    opts.onLoadOlder();
  });

  const selectModeBtn = document.createElement('button');
  selectModeBtn.type = 'button';
  selectModeBtn.className = 'ttm-topbar-link ttm-btn-sel-top';
  selectModeBtn.textContent = t('chat.selectAll');
  selectModeBtn.title = t('chat.selectAllTitle');
  selectModeBtn.addEventListener('click', () => {
    if (opts.getRenderedMessageCount() === 0) {
      // Caller checks notice via callback when empty if desired, keep parity by triggering onSelectAllMessages
    }
    if (opts.getIsSelectionMode()) {
      opts.onExitSelectionMode();
    } else {
      opts.onSelectAllMessages();
    }
  });

  const chatProposeActivityBtnEl = document.createElement('button');
  chatProposeActivityBtnEl.type = 'button';
  chatProposeActivityBtnEl.className = 'ttm-topbar-link ttm-topbar-activity-btn';
  chatProposeActivityBtnEl.textContent = t('activities.proposeShortBtn');
  chatProposeActivityBtnEl.title = t('activities.proposeTitle');
  chatProposeActivityBtnEl.style.display = 'none';
  chatProposeActivityBtnEl.addEventListener('click', () => {
    opts.onOpenProposeActivity();
  });

  topBarActions.appendChild(loadOlderBtn);
  topBarActions.appendChild(selectModeBtn);
  topBarActions.appendChild(chatProposeActivityBtnEl);

  const inactivityNoticeEl = document.createElement('span');
  inactivityNoticeEl.className = 'ttm-lock-badge';

  topBar.appendChild(topBarActions);
  topBar.appendChild(inactivityNoticeEl);
  chatViewEl.appendChild(topBar);

  const chatMissionCardEl = document.createElement('div');
  chatMissionCardEl.className = 'ttm-mission-card';
  chatMissionCardEl.style.display = 'none';
  chatViewEl.appendChild(chatMissionCardEl);

  const msgListEl = document.createElement('div');
  msgListEl.id = 'ttm-msg-list';
  msgListEl.className = 'ttm-msg-list';
  chatViewEl.appendChild(msgListEl);

  msgListEl.addEventListener('click', (e) => {
    if (!opts.getIsSelectionMode()) return;
    const target = e.target as HTMLElement | null;
    if (target && !target.closest('.ttm-msg-row')) {
      opts.onExitSelectionMode();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && opts.getIsSelectionMode()) {
      opts.onExitSelectionMode();
    }
  });

  const sendFormEl = document.createElement('form');
  sendFormEl.className = 'ttm-send-form';

  const msgInputEl = document.createElement('input');
  msgInputEl.type = 'text';
  msgInputEl.id = 'ttm-input-msg';
  msgInputEl.className = 'ttm-input ttm-input-msg';
  msgInputEl.maxLength = 2000;
  msgInputEl.placeholder = t('chat.msgPlaceholder');
  msgInputEl.autocomplete = 'off';
  msgInputEl.autocapitalize = 'sentences';

  const charCountEl = document.createElement('span');
  charCountEl.className = 'ttm-char-count';
  charCountEl.textContent = '0/2000';

  msgInputEl.addEventListener('input', () => {
    charCountEl.textContent = `${msgInputEl.value.length}/2000`;
    opts.onPersistDraft();
  });

  const sendBtnEl = document.createElement('button');
  sendBtnEl.type = 'submit';
  sendBtnEl.className = 'ttm-btn ttm-btn-primary ttm-btn-send';
  sendBtnEl.textContent = t('chat.sendBtn');

  const mediaAttachBtnEl = document.createElement('button');
  mediaAttachBtnEl.id = 'ttm-btn-attach-media';
  mediaAttachBtnEl.type = 'button';
  mediaAttachBtnEl.className = 'ttm-btn-attach-media';
  mediaAttachBtnEl.title = t('media.attachBtnTitle');
  mediaAttachBtnEl.setAttribute('aria-label', t('media.attachBtnTitle'));
  mediaAttachBtnEl.style.display = 'none';
  mediaAttachBtnEl.innerHTML =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';
  mediaAttachBtnEl.addEventListener('click', () => {
    opts.onOpenChatMediaComposer();
  });

  const inputShell = document.createElement('div');
  inputShell.className = 'ttm-input-shell';
  inputShell.appendChild(msgInputEl);
  inputShell.appendChild(charCountEl);

  const inputRow = document.createElement('div');
  inputRow.className = 'ttm-input-row';
  inputRow.appendChild(mediaAttachBtnEl);
  inputRow.appendChild(inputShell);
  inputRow.appendChild(sendBtnEl);

  sendFormEl.appendChild(inputRow);

  sendFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = msgInputEl.value;
    if (!text.trim()) return;
    opts.onSendMessage(text);
    msgInputEl.value = '';
    charCountEl.textContent = '0/2000';
    clearReloadDraft();
    msgInputEl.focus();
  });

  const selectionBarEl = document.createElement('div');
  selectionBarEl.className = 'ttm-selection-bar';
  selectionBarEl.style.display = 'none';

  const selectionLeft = document.createElement('div');
  selectionLeft.className = 'ttm-selection-left';

  const selectAllBtnEl = document.createElement('button');
  selectAllBtnEl.type = 'button';
  selectAllBtnEl.className = 'ttm-btn ttm-btn-sel-all';
  selectAllBtnEl.textContent = t('chat.selectAll');
  selectAllBtnEl.title = t('chat.toggleSelectAllTitle');
  selectAllBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onToggleSelectAll();
  });

  const cancelSelectionBtnEl = document.createElement('button');
  cancelSelectionBtnEl.type = 'button';
  cancelSelectionBtnEl.className = 'ttm-btn ttm-btn-sel-cancel';
  cancelSelectionBtnEl.textContent = t('common.cancel');
  cancelSelectionBtnEl.title = t('chat.cancelSelectionTitle');
  cancelSelectionBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onExitSelectionMode();
  });

  selectionLeft.appendChild(selectAllBtnEl);
  selectionLeft.appendChild(cancelSelectionBtnEl);

  const deleteBtnEl = document.createElement('button');
  deleteBtnEl.type = 'button';
  deleteBtnEl.className = 'ttm-btn ttm-btn-compact-del';
  deleteBtnEl.textContent = t('chat.delete');
  deleteBtnEl.title = t('chat.deleteTitle');
  deleteBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onDeleteSelectedClick();
  });

  selectionBarEl.appendChild(selectionLeft);
  selectionBarEl.appendChild(deleteBtnEl);

  chatViewEl.appendChild(sendFormEl);
  chatViewEl.appendChild(selectionBarEl);

  return {
    chatViewEl,
    loadOlderBtn,
    selectModeBtn,
    chatProposeActivityBtnEl,
    inactivityNoticeEl,
    chatMissionCardEl,
    msgListEl,
    sendFormEl,
    msgInputEl,
    charCountEl,
    sendBtnEl,
    mediaAttachBtnEl,
    selectionBarEl,
    selectAllBtnEl,
    cancelSelectionBtnEl,
    deleteBtnEl,
  };
}

function formatConversationTimeLabel(isoString?: string): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    const targetKey = getLocalDateKey(isoString);
    const todayKey = getLocalDateKey(now.toISOString());
    if (targetKey === todayKey) {
      return formatTime(isoString);
    }
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (targetKey === getLocalDateKey(yesterday.toISOString())) {
      return t('date.yesterday');
    }
    const loc = LOCALE_REGISTRY[getCurrentLocale()]?.intlTag || 'pt-PT';
    return new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit' }).format(d);
  } catch {
    return '';
  }
}

export function renderConversationsListDom(opts: {
  listEl: HTMLElement;
  conversations: Conversation[];
  myUid?: string;
  searchQuery: string;
  activeChatConvId: string | null;
  resolveAvatarPhoto: (uid: string) => string | undefined;
  onInspectProfile: (target: ExplorableProfileTarget) => void;
  onOpenConversation?: (conversationId: string) => Promise<void>;
  onError: (err: unknown) => void;
}): void {
  if (!opts.listEl) return;
  opts.listEl.innerHTML = '';

  if (opts.conversations.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ttm-connect-empty';
    empty.textContent = t('connect.conversationsEmpty');
    opts.listEl.appendChild(empty);
    return;
  }

  const query = opts.searchQuery.trim().toLowerCase();
  const filtered = opts.conversations.filter((conv) => {
    if (!query) return true;
    const isA = conv.participantA === opts.myUid;
    const partnerName = (isA ? conv.displayNameB : conv.displayNameA) || t('connect.defaultContact');
    return partnerName.toLowerCase().includes(query);
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ttm-connect-empty';
    empty.textContent = t('connect.searchChatsEmpty');
    opts.listEl.appendChild(empty);
    return;
  }

  filtered.forEach((conv) => {
    const isA = conv.participantA === opts.myUid;
    const partnerName = isA ? conv.displayNameB : conv.displayNameA;
    const partnerUid = isA ? conv.participantB : conv.participantA;
    const safePartnerName = partnerName || t('connect.defaultContact');
    const isCurrent = Boolean(opts.activeChatConvId && opts.activeChatConvId === conv.conversationId);

    const item = document.createElement('div');
    item.setAttribute('role', 'button');
    item.tabIndex = 0;
    item.className = isCurrent
      ? 'ttm-connect-item ttm-chat-list-row is-active-chat'
      : 'ttm-connect-item ttm-chat-list-row';
    item.dataset.conversationId = conv.conversationId;

    const partnerTalk2tmId = isA ? conv.talk2tmIdB : conv.talk2tmIdA;
    const partnerAvatar = createMonogramAvatar(
      safePartnerName,
      partnerUid || safePartnerName,
      'md',
      opts.resolveAvatarPhoto(partnerUid || '')
    );
    if (partnerUid) {
      partnerAvatar.classList.add('is-inspectable');
      partnerAvatar.setAttribute('role', 'button');
      partnerAvatar.tabIndex = 0;
      partnerAvatar.setAttribute('aria-label', t('explore.viewProfileAria', { name: safePartnerName }));
      const inspectChatPartner = (e: Event) => {
        e.stopPropagation();
        opts.onInspectProfile({
          uid: partnerUid,
          talk2tmId: partnerTalk2tmId,
          displayName: safePartnerName,
          conversationId: conv.conversationId,
          source: 'chat',
        });
      };
      partnerAvatar.addEventListener('click', inspectChatPartner);
      partnerAvatar.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inspectChatPartner(e);
        }
      });
    }
    item.appendChild(partnerAvatar);

    const meta = document.createElement('div');
    meta.className = 'ttm-connect-item-meta';

    const topLine = document.createElement('div');
    topLine.className = 'ttm-chat-row-top';

    const nameEl = document.createElement('span');
    nameEl.className = 'ttm-connect-item-name';
    nameEl.textContent = safePartnerName;

    const timeEl = document.createElement('span');
    timeEl.className = 'ttm-chat-row-time';
    timeEl.textContent = formatConversationTimeLabel(conv.updatedAt || conv.createdAt);

    topLine.appendChild(nameEl);
    topLine.appendChild(timeEl);

    const subLine = document.createElement('div');
    subLine.className = 'ttm-chat-row-sub';
    const subText = document.createElement('span');
    subText.className = 'ttm-connect-item-sub';
    subText.textContent = t('connect.privateStatusShort');
    const chevron = document.createElement('span');
    chevron.className = 'ttm-chat-row-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.textContent = '›';
    subLine.appendChild(subText);
    subLine.appendChild(chevron);

    meta.appendChild(topLine);
    meta.appendChild(subLine);
    item.appendChild(meta);

    let openingConv = false;
    const openConv = async () => {
      if (openingConv) return;
      openingConv = true;
      item.classList.add('is-loading');
      try {
        await opts.onOpenConversation?.(conv.conversationId);
      } catch (err) {
        opts.onError(err);
      } finally {
        openingConv = false;
        item.classList.remove('is-loading');
      }
    };
    item.addEventListener('click', () => {
      void openConv();
    });
    item.addEventListener('keydown', (e) => {
      if (e.target === item && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        void openConv();
      }
    });

    opts.listEl.appendChild(item);
  });
}

export function createIncomingInviteCardDom(opts: {
  inv: ConversationInvite;
  resolveAvatarPhoto: (uid: string) => string | undefined;
  onInspectProfile: (target: ExplorableProfileTarget) => void;
  onAcceptInvite?: (inv: ConversationInvite) => Promise<void>;
  onDeclineInvite?: (inviteId: string) => Promise<void>;
  onError: (err: unknown) => void;
}): HTMLElement {
  const { inv } = opts;
  const item = document.createElement('div');
  item.className = 'ttm-connect-item ttm-invite-card';

  const senderName = inv.fromDisplayName || t('connect.defaultContact');
  const inspectSender = () => {
    if (!inv.fromUid) return;
    opts.onInspectProfile({
      uid: inv.fromUid,
      talk2tmId: inv.fromTalk2tmId,
      displayName: senderName,
      photoUrl: opts.resolveAvatarPhoto(inv.fromUid) || null,
      inviteId: inv.inviteId,
      conversationId: inv.conversationId,
      source: 'invite',
    });
  };

  const avatarEl = createMonogramAvatar(
    senderName,
    inv.fromUid || senderName,
    'md',
    opts.resolveAvatarPhoto(inv.fromUid || '')
  );
  if (inv.fromUid) {
    avatarEl.classList.add('is-inspectable');
    avatarEl.setAttribute('role', 'button');
    avatarEl.tabIndex = 0;
    avatarEl.setAttribute('aria-label', t('explore.viewProfileAria', { name: senderName }));
    avatarEl.addEventListener('click', (e) => {
      e.stopPropagation();
      inspectSender();
    });
    avatarEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        inspectSender();
      }
    });
  }
  item.appendChild(avatarEl);

  const meta = document.createElement('div');
  meta.className = inv.fromUid ? 'ttm-connect-item-meta is-inspectable' : 'ttm-connect-item-meta';
  if (inv.fromUid) {
    meta.setAttribute('role', 'button');
    meta.tabIndex = 0;
    meta.setAttribute('aria-label', t('explore.viewProfileAria', { name: senderName }));
    meta.addEventListener('click', inspectSender);
    meta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        inspectSender();
      }
    });
  }
  const nameEl = document.createElement('div');
  nameEl.className = 'ttm-connect-item-name ttm-invite-card-title';
  nameEl.textContent = t('connect.wantsToChat', { name: senderName });
  meta.appendChild(nameEl);

  const actions = document.createElement('div');
  actions.className = 'ttm-connect-item-actions ttm-invite-card-actions';

  const acceptBtn = document.createElement('button');
  acceptBtn.type = 'button';
  acceptBtn.className = 'ttm-btn-accept-cta';
  acceptBtn.textContent = t('connect.acceptBtn');
  acceptBtn.addEventListener('click', async () => {
    acceptBtn.disabled = true;
    try {
      await opts.onAcceptInvite?.(inv);
    } catch (err) {
      opts.onError(err);
      acceptBtn.disabled = false;
    }
  });

  const declineBtn = document.createElement('button');
  declineBtn.type = 'button';
  declineBtn.className = 'ttm-btn-decline-quiet';
  declineBtn.textContent = '×';
  declineBtn.title = t('connect.declineBtn');
  declineBtn.setAttribute('aria-label', t('connect.declineBtn'));
  declineBtn.addEventListener('click', async () => {
    declineBtn.disabled = true;
    try {
      await opts.onDeclineInvite?.(inv.inviteId);
    } catch (err) {
      opts.onError(err);
      declineBtn.disabled = false;
    }
  });

  actions.appendChild(acceptBtn);
  actions.appendChild(declineBtn);
  item.appendChild(meta);
  item.appendChild(actions);
  return item;
}

function createDeviceStatusNode(kind: 'active' | 'local' | 'temp', label: string): HTMLElement {
  const statusEl = document.createElement('span');
  statusEl.className = `ttm-device-status is-${kind}`;
  if (kind === 'active' || kind === 'temp') {
    const dot = document.createElement('span');
    dot.className = 'ttm-status-dot';
    dot.setAttribute('aria-hidden', 'true');
    statusEl.appendChild(dot);
  }
  const text = document.createElement('span');
  text.textContent = label;
  statusEl.appendChild(text);
  return statusEl;
}

export function renderDeviceAccountsCardDom(opts: {
  listEl: HTMLElement;
  feedbackEl: HTMLElement;
  currentSession: UserSession | null;
  isEphemeralActive: boolean;
  savedAccounts: LocalIdentity[];
  removeConfirmUid: string | null;
  getRemoveConfirmUid?: () => string | null;
  resolveAccountPhoto: (uid: string, allowPreview?: boolean) => string | undefined;
  onSwitchDeviceAccount?: (uid: string) => Promise<void>;
  onRequestRemoveConfirm: (uid: string, removeBtn: HTMLButtonElement) => void;
  onConfirmForgetAccount: (uid: string) => Promise<void>;
  setInlineFeedback: (el: HTMLElement | undefined, text: string, isError?: boolean) => void;
  onShowConnectFeedback: (text: string, isError?: boolean) => void;
  extractError: (err: unknown) => string;
}): void {
  if (!opts.listEl) return;
  opts.listEl.innerHTML = '';
  opts.setInlineFeedback(opts.feedbackEl, '');

  const activeUid = opts.currentSession?.userId || null;

  if (opts.isEphemeralActive && opts.currentSession) {
    const tempRow = document.createElement('div');
    tempRow.className = 'ttm-device-row is-temp';

    const tempName = opts.currentSession.displayName || t('connect.defaultName');
    tempRow.appendChild(
      createMonogramAvatar(
        tempName,
        opts.currentSession.userId,
        'sm',
        opts.resolveAccountPhoto(opts.currentSession.userId)
      )
    );

    const meta = document.createElement('div');
    meta.className = 'ttm-device-meta';

    const titleLine = document.createElement('div');
    titleLine.className = 'ttm-device-title-line';
    const nameEl = document.createElement('span');
    nameEl.className = 'ttm-device-name';
    nameEl.textContent =
      opts.currentSession.username &&
      opts.currentSession.username.toLowerCase() !== tempName.toLowerCase()
        ? `${tempName} (@${opts.currentSession.username})`
        : tempName;
    titleLine.appendChild(nameEl);

    const sub = document.createElement('div');
    sub.className = 'ttm-device-sub';
    sub.textContent = t('devices.tempSub');

    meta.appendChild(titleLine);
    meta.appendChild(sub);

    const tempRight = document.createElement('div');
    tempRight.className = 'ttm-device-right';
    tempRight.appendChild(createDeviceStatusNode('temp', t('devices.badgeTemporary')));

    tempRow.appendChild(meta);
    tempRow.appendChild(tempRight);
    opts.listEl.appendChild(tempRow);
  }

  for (const acc of opts.savedAccounts) {
    const isCurrent = acc.uid === activeUid && !opts.isEphemeralActive;
    const row = document.createElement('div');
    row.className = `ttm-device-row ${isCurrent ? 'is-active' : ''}`;

    row.appendChild(
      createMonogramAvatar(
        acc.displayName,
        acc.uid,
        'sm',
        opts.resolveAccountPhoto(acc.uid, isCurrent)
      )
    );

    const meta = document.createElement('div');
    meta.className = 'ttm-device-meta';

    const titleLine = document.createElement('div');
    titleLine.className = 'ttm-device-title-line';

    const nameEl = document.createElement('span');
    nameEl.className = 'ttm-device-name';
    nameEl.textContent =
      acc.username && acc.username.toLowerCase() !== acc.displayName.toLowerCase()
        ? `${acc.displayName} (@${acc.username})`
        : acc.displayName;

    titleLine.appendChild(nameEl);

    const subEl = document.createElement('div');
    subEl.className = 'ttm-device-sub';
    const subParts: string[] = [];
    subParts.push(isCurrent ? t('devices.activeSub') : t('devices.localSub'));
    if (acc.phoneMasked) {
      subParts.push(acc.phoneMasked);
    }
    subEl.textContent = subParts.join(' · ');

    meta.appendChild(titleLine);
    meta.appendChild(subEl);

    const rightCol = document.createElement('div');
    rightCol.className = 'ttm-device-right';

    rightCol.appendChild(
      createDeviceStatusNode(
        isCurrent ? 'active' : 'local',
        isCurrent ? t('devices.badgeActive') : t('devices.badgeLocal')
      )
    );

    const actions = document.createElement('div');
    actions.className = 'ttm-device-actions';

    if (!isCurrent && opts.onSwitchDeviceAccount) {
      const switchBtn = document.createElement('button');
      switchBtn.type = 'button';
      switchBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
      switchBtn.textContent = t('devices.switchBtn');
      switchBtn.addEventListener('click', async () => {
        opts.setInlineFeedback(opts.feedbackEl, '');
        switchBtn.disabled = true;
        try {
          await opts.onSwitchDeviceAccount?.(acc.uid);
        } catch (err) {
          const msg = opts.extractError(err);
          opts.setInlineFeedback(opts.feedbackEl, msg, true);
          opts.onShowConnectFeedback(msg, true);
          switchBtn.disabled = false;
        }
      });
      actions.appendChild(switchBtn);
    }

    if (opts.onConfirmForgetAccount) {
      const isConfirming = opts.removeConfirmUid === acc.uid;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = `ttm-btn-mini ttm-device-remove-btn ${isConfirming ? 'is-confirming' : ''}`;
      removeBtn.textContent = isConfirming
        ? t('devices.removeConfirmBtn')
        : t('devices.removeBtn');
      removeBtn.addEventListener('click', async () => {
        const currentConfirmUid = opts.getRemoveConfirmUid
          ? opts.getRemoveConfirmUid()
          : opts.removeConfirmUid;
        if (currentConfirmUid !== acc.uid) {
          opts.onRequestRemoveConfirm(acc.uid, removeBtn);
          return;
        }
        opts.setInlineFeedback(opts.feedbackEl, '');
        removeBtn.disabled = true;
        try {
          await opts.onConfirmForgetAccount(acc.uid);
        } catch (err) {
          const msg = opts.extractError(err);
          opts.setInlineFeedback(opts.feedbackEl, msg, true);
          opts.onShowConnectFeedback(msg, true);
          removeBtn.disabled = false;
        }
      });
      actions.appendChild(removeBtn);
    }

    if (actions.childElementCount > 0) {
      rightCol.appendChild(actions);
    }

    row.appendChild(meta);
    row.appendChild(rightCol);
    opts.listEl.appendChild(row);
  }
}

function createMessageReportButtonDom(opts: {
  msg: Message;
  isSelf: boolean;
  sessionConversationId?: string;
  hasTalk2tmId: boolean;
  onOpenReport: (context: {
    targetUid: string;
    targetTalk2tmId?: string;
    targetDisplayName?: string;
    sourceType: ReportSourceType;
    channelId?: string;
    itemRefId?: string;
    evidenceSnapshot: string;
  }) => void;
}): HTMLButtonElement | null {
  const channelId = opts.msg.conversationId || opts.sessionConversationId;
  if (opts.isSelf || !channelId || !opts.hasTalk2tmId || !opts.msg.senderId) {
    return null;
  }
  const reportBtn = document.createElement('button');
  reportBtn.type = 'button';
  reportBtn.className = 'ttm-msg-report';
  reportBtn.textContent = '⚑';
  reportBtn.title = t('safety.reportMsgTitle');
  reportBtn.setAttribute('aria-label', t('safety.reportMsgAria'));
  reportBtn.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    opts.onOpenReport({
      targetUid: opts.msg.senderId!,
      targetTalk2tmId: opts.msg.senderTalk2tmId,
      targetDisplayName: opts.msg.sender,
      sourceType: 'chat_message',
      channelId,
      itemRefId: opts.msg.messageId,
      evidenceSnapshot: `${opts.msg.sender}: ${opts.msg.text}`,
    });
  });
  return reportBtn;
}

function formatBoundaryDateTime(isoString: string, referenceNow: Date): string {
  const dateLabel = formatDateSeparatorLabel(isoString, referenceNow);
  const timeLabel = formatTime(isoString);
  if (dateLabel && timeLabel) return `${dateLabel} · ${timeLabel}`;
  return dateLabel || timeLabel || '';
}

export function syncConversationTimeBoundariesDom(msgListEl: HTMLElement): void {
  if (!msgListEl) return;

  const existingBoundaries = Array.from(
    msgListEl.querySelectorAll('.ttm-conv-boundary-time')
  ) as HTMLElement[];
  existingBoundaries.forEach((el) => el.remove());

  const rows = Array.from(msgListEl.querySelectorAll('.ttm-msg-row')) as HTMLElement[];
  if (rows.length === 0) return;

  const referenceNow = new Date();
  const firstRow = rows[0];
  const firstCreatedAt = firstRow.getAttribute('data-created-at') || '';
  const startLabel = formatBoundaryDateTime(firstCreatedAt, referenceNow);
  if (startLabel) {
    const startEl = document.createElement('div');
    startEl.className = 'ttm-conv-boundary-time is-start';
    startEl.textContent = startLabel;
    msgListEl.insertBefore(startEl, firstRow);
  }

  if (rows.length >= 2) {
    const lastRow = rows[rows.length - 1];
    const lastCreatedAt = lastRow.getAttribute('data-created-at') || '';
    const endLabel = formatBoundaryDateTime(lastCreatedAt, referenceNow);
    if (endLabel) {
      const endEl = document.createElement('div');
      endEl.className = 'ttm-conv-boundary-time is-end';
      endEl.textContent = endLabel;
      msgListEl.appendChild(endEl);
    }
  }
}

export function buildMessageRowDom(opts: {
  msg: Message;
  isSelf: boolean;
  statusInfo: { text: string; dataStatus: string; title: string };
  isSelected: boolean;
  sessionConversationId?: string;
  hasTalk2tmId: boolean;
  onDeleteSingle: (messageId: string) => void;
  onOpenReport: (context: {
    targetUid: string;
    targetTalk2tmId?: string;
    targetDisplayName?: string;
    sourceType: ReportSourceType;
    channelId?: string;
    itemRefId?: string;
    evidenceSnapshot: string;
  }) => void;
  attachSelectionHandlers: (rowEl: HTMLElement, messageId: string) => void;
}): HTMLElement {
  const { msg, isSelf, statusInfo } = opts;
  const rowEl = document.createElement('div');
  rowEl.id = `ttm-msg-${msg.messageId}`;
  rowEl.className = 'ttm-msg-row';
  rowEl.setAttribute('data-created-at', msg.createdAt);
  rowEl.setAttribute('data-date-key', getLocalDateKey(msg.createdAt));
  if (isSelf) {
    rowEl.classList.add('ttm-msg-self');
  }
  if (msg.sender === 'Truman') {
    rowEl.classList.add('ttm-msg-truman');
  } else if (msg.sender === 'Mãezinha') {
    rowEl.classList.add('ttm-msg-maezinha');
  }
  if (opts.isSelected) {
    rowEl.classList.add('ttm-msg-selected');
  }

  const checkSpan = document.createElement('span');
  checkSpan.className = 'msg-check';
  checkSpan.textContent = '✓ ';

  const fullDt = formatFullDateTime(msg.createdAt);
  if (fullDt) rowEl.title = fullDt;

  const senderSpan = document.createElement('span');
  senderSpan.className = 'msg-sender';
  senderSpan.textContent = `${msg.sender}: `;

  const textSpan = document.createElement('span');
  textSpan.className = 'msg-text';
  textSpan.textContent = msg.text;

  const statusSpan = document.createElement('span');
  statusSpan.className = 'msg-status';
  statusSpan.textContent = statusInfo.text;
  statusSpan.setAttribute('data-status', statusInfo.dataStatus);
  if (statusInfo.title) statusSpan.setAttribute('title', statusInfo.title);

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'ttm-msg-del';
  deleteBtn.textContent = '×';
  deleteBtn.title = t('chat.deleteSingleTitle');
  deleteBtn.setAttribute('aria-label', t('chat.deleteSingleAria'));
  deleteBtn.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    opts.onDeleteSingle(msg.messageId);
  });

  const reportBtn = createMessageReportButtonDom({
    msg,
    isSelf,
    sessionConversationId: opts.sessionConversationId,
    hasTalk2tmId: opts.hasTalk2tmId,
    onOpenReport: opts.onOpenReport,
  });

  rowEl.appendChild(checkSpan);
  rowEl.appendChild(senderSpan);
  rowEl.appendChild(textSpan);
  if (isSelf) {
    rowEl.appendChild(statusSpan);
  }
  if (reportBtn) {
    rowEl.appendChild(reportBtn);
  }
  rowEl.appendChild(deleteBtn);

  opts.attachSelectionHandlers(rowEl, msg.messageId);
  return rowEl;
}

export function renderIncomingMediaRequestsDom(opts: {
  sectionEl: HTMLElement;
  listEl: HTMLElement;
  requests: MediaSignalingDocument[];
  resolveRequesterLabel: (toUid: string) => string;
  hasSavedVoiceIntro?: boolean;
  onQuickSendVoiceIntro?: (reqDoc: MediaSignalingDocument, requesterLabel: string) => Promise<void>;
  onRespond: (reqDoc: MediaSignalingDocument, requesterLabel: string) => void;
  onDecline?: (transferId: string) => Promise<void>;
  onError: (err: unknown) => void;
}): void {
  if (!opts.sectionEl || !opts.listEl) return;
  opts.listEl.innerHTML = '';
  if (opts.requests.length === 0) {
    opts.sectionEl.style.display = 'none';
    return;
  }

  opts.sectionEl.style.display = 'flex';
  opts.requests.forEach((reqDoc) => {
    const card = document.createElement('div');
    card.className = 'ttm-connect-item ttm-invite-card ttm-media-request-card';

    const requesterLabel = opts.resolveRequesterLabel(reqDoc.toUid);
    const kindLabel =
      reqDoc.kind === 'photo'
        ? t('media.modePhoto')
        : reqDoc.kind === 'audio'
          ? t('media.modeVoice')
          : t('media.modeClip');

    card.appendChild(createMonogramAvatar(requesterLabel, reqDoc.toUid, 'md'));

    const meta = document.createElement('div');
    meta.className = 'ttm-connect-item-meta';
    const title = document.createElement('div');
    title.className = 'ttm-connect-item-name ttm-invite-card-title';
    title.textContent = t('media.incomingRequestTitle', {
      name: requesterLabel,
      kind: kindLabel,
    });
    const sub = document.createElement('div');
    sub.className = 'ttm-connect-item-sub';
    sub.textContent = reqDoc.viewOnce
      ? `${t('media.viewOnceTag')} · ${t('media.localVaultTag')}`
      : t('media.localVaultTag');
    meta.appendChild(title);
    meta.appendChild(sub);

    const actions = document.createElement('div');
    actions.className = 'ttm-connect-item-actions ttm-invite-card-actions';

    if (reqDoc.kind === 'audio' && opts.hasSavedVoiceIntro && opts.onQuickSendVoiceIntro) {
      const quickBtn = document.createElement('button');
      quickBtn.type = 'button';
      quickBtn.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-media-request-quick-btn';
      quickBtn.textContent = t('media.voiceIntroQuickSendBtn');
      quickBtn.addEventListener('click', async () => {
        quickBtn.disabled = true;
        respondBtn.disabled = true;
        try {
          await opts.onQuickSendVoiceIntro!(reqDoc, requesterLabel);
        } catch (err) {
          opts.onError(err);
          quickBtn.disabled = false;
          respondBtn.disabled = false;
        }
      });
      actions.appendChild(quickBtn);
    }

    const respondBtn = document.createElement('button');
    respondBtn.type = 'button';
    respondBtn.className = 'ttm-btn-accept-cta';
    respondBtn.textContent = t('media.respondBtn');
    respondBtn.addEventListener('click', () => {
      opts.onRespond(reqDoc, requesterLabel);
    });

    const declineBtn = document.createElement('button');
    declineBtn.type = 'button';
    declineBtn.className = 'ttm-btn-decline-quiet';
    declineBtn.textContent = '×';
    declineBtn.setAttribute('aria-label', t('connect.declineBtn'));
    declineBtn.title = t('connect.declineBtn');
    declineBtn.addEventListener('click', async () => {
      declineBtn.disabled = true;
      respondBtn.disabled = true;
      try {
        await opts.onDecline?.(reqDoc.transferId);
      } catch (err) {
        opts.onError(err);
        declineBtn.disabled = false;
        respondBtn.disabled = false;
      }
    });

    actions.appendChild(respondBtn);
    actions.appendChild(declineBtn);
    card.appendChild(meta);
    card.appendChild(actions);
    opts.listEl.appendChild(card);
  });
}

export function renderVaultMediaRowDom(opts: {
  msgListEl: HTMLElement;
  manifest: VaultManifestRecord;
  senderLabel: string;
  isSelf: boolean;
  progress?: TransferProgressEvent;
  onOpenLightbox: (manifest: VaultManifestRecord, senderLabel: string) => void;
  onDeleteMedia: (transferId: string) => Promise<void>;
  onSyncBoundaries: () => void;
  onScrollToBottom: () => void;
}): void {
  const { manifest, senderLabel, isSelf } = opts;
  const rowId = `ttm-media-${manifest.transferId}`;
  let rowEl = document.getElementById(rowId);
  const isNew = !rowEl;
  if (!rowEl) {
    rowEl = document.createElement('div');
    rowEl.id = rowId;
    rowEl.className = isSelf
      ? 'ttm-msg-row ttm-msg-media-row ttm-msg-self'
      : 'ttm-msg-row ttm-msg-media-row';
    rowEl.setAttribute('data-created-at', manifest.createdAt);
    rowEl.setAttribute('data-date-key', getLocalDateKey(manifest.createdAt));
  }

  rowEl.innerHTML = '';
  const fullDt = formatFullDateTime(manifest.createdAt);
  if (fullDt) rowEl.title = fullDt;

  const senderSpan = document.createElement('span');
  senderSpan.className = 'msg-sender';
  senderSpan.textContent = `${senderLabel}: `;

  const card = document.createElement('div');
  card.className = 'ttm-chat-media-card';

  if (manifest.previewBlurDataUrl && manifest.kind === 'photo') {
    const thumb = document.createElement('img');
    thumb.className = manifest.viewOnce
      ? 'ttm-media-vault-thumb is-blurred'
      : 'ttm-media-vault-thumb';
    thumb.src = manifest.previewBlurDataUrl;
    thumb.alt = senderLabel;
    thumb.referrerPolicy = 'no-referrer';
    card.appendChild(thumb);
  }

  const body = document.createElement('div');
  body.className = 'ttm-chat-media-body';

  const kindLabel =
    manifest.kind === 'photo'
      ? t('media.modePhoto')
      : manifest.kind === 'audio'
        ? t('media.modeVoice')
        : t('media.modeClip');

  const titleEl = document.createElement('div');
  titleEl.className = 'ttm-chat-media-title';
  titleEl.textContent = kindLabel;

  const metaParts = [
    formatCaptureSourceLabel(manifest.captureSource),
    formatBytesCompact(manifest.totalBytes),
  ];
  if (manifest.durationMs && manifest.durationMs > 0) {
    metaParts.push(formatDurationClock(manifest.durationMs));
  }
  if (manifest.viewOnce) {
    metaParts.push(t('media.viewOnceTag'));
  }
  const prog = opts.progress;
  if (prog && prog.phase !== 'completed') {
    metaParts.push(
      prog.phase === 'fallback_relay'
        ? t('media.phaseFallbackRelay')
        : prog.phase === 'failed'
          ? t('media.phaseFailed')
          : t('media.phaseSending', { percent: prog.percent || 0 })
    );
  }

  const metaEl = document.createElement('div');
  metaEl.className = 'ttm-chat-media-meta';
  metaEl.textContent = metaParts.join(' · ');

  body.appendChild(titleEl);
  body.appendChild(metaEl);

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'ttm-btn-mini ttm-btn-mini-primary ttm-chat-media-open-btn';
  openBtn.textContent =
    manifest.kind === 'audio' || manifest.kind === 'video'
      ? t('media.playBtn')
      : t('media.openBtn');
  openBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onOpenLightbox(manifest, senderLabel);
  });

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'ttm-msg-del';
  delBtn.textContent = '×';
  delBtn.title = t('media.deleteLocalBtn');
  delBtn.setAttribute('aria-label', t('media.deleteLocalBtn'));
  delBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    await opts.onDeleteMedia(manifest.transferId);
  });

  card.appendChild(body);
  card.appendChild(openBtn);

  rowEl.appendChild(senderSpan);
  rowEl.appendChild(card);
  rowEl.appendChild(delBtn);

  if (isNew) {
    let insertBeforeNode: ChildNode | null = null;
    const children = opts.msgListEl.children;
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i] as HTMLElement;
      const childCreatedAt = child.getAttribute('data-created-at');
      if (!childCreatedAt) continue;
      if (childCreatedAt > manifest.createdAt) {
        insertBeforeNode = child;
      } else {
        break;
      }
    }
    if (insertBeforeNode) {
      opts.msgListEl.insertBefore(rowEl, insertBeforeNode);
      opts.onSyncBoundaries();
    } else {
      opts.msgListEl.appendChild(rowEl);
      opts.onSyncBoundaries();
      opts.onScrollToBottom();
    }
  }
}

export function buildLiveNotificationPillDom(opts: LivePillDomInput & {
  onDismissKey: (key: string) => void;
  onError: (err: unknown) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}): HTMLElement {
  const pill = document.createElement('div');
  pill.id = 'ttm-live-pill';
  pill.className = `ttm-live-pill is-${opts.kind}`;
  pill.setAttribute('role', 'status');
  pill.setAttribute('aria-live', 'polite');

  if (opts.avatarName) {
    const pillAvatar = createMonogramAvatar(
      opts.avatarName,
      opts.avatarSeed || opts.avatarName,
      'sm',
      opts.avatarPhotoUrl ?? null
    );
    if (opts.onInspect) {
      pillAvatar.classList.add('is-inspectable');
      pillAvatar.setAttribute('role', 'button');
      pillAvatar.tabIndex = 0;
      pillAvatar.setAttribute('aria-label', t('explore.viewProfileAria', { name: opts.avatarName }));
      const handlePillInspect = (e: Event) => {
        e.stopPropagation();
        opts.onDismissKey(opts.key);
        opts.onInspect?.();
      };
      pillAvatar.addEventListener('click', handlePillInspect);
      pillAvatar.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePillInspect(e);
        }
      });
    }
    pill.appendChild(pillAvatar);
  } else {
    const iconWrap = document.createElement('div');
    iconWrap.className = 'ttm-live-pill-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.innerHTML =
      opts.kind === 'match'
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>'
        : opts.kind === 'media_request' || opts.kind === 'media'
          ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>'
          : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
    pill.appendChild(iconWrap);
  }

  const bodyEl = document.createElement('div');
  bodyEl.className = opts.onInspect ? 'ttm-live-pill-body is-inspectable' : 'ttm-live-pill-body';
  if (opts.onInspect) {
    bodyEl.setAttribute('role', 'button');
    bodyEl.tabIndex = 0;
    bodyEl.setAttribute('aria-label', t('explore.viewProfileAria', { name: opts.avatarName || opts.title }));
    bodyEl.addEventListener('click', () => {
      opts.onDismissKey(opts.key);
      opts.onInspect?.();
    });
    bodyEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        opts.onDismissKey(opts.key);
        opts.onInspect?.();
      }
    });
  }
  const titleEl = document.createElement('div');
  titleEl.className = 'ttm-live-pill-title';
  titleEl.textContent = opts.title;
  const subEl = document.createElement('div');
  subEl.className = 'ttm-live-pill-sub';
  subEl.textContent = opts.subtitle;
  bodyEl.appendChild(titleEl);
  bodyEl.appendChild(subEl);

  const actionsEl = document.createElement('div');
  actionsEl.className = 'ttm-live-pill-actions';

  const ctaBtn = document.createElement('button');
  ctaBtn.type = 'button';
  ctaBtn.className =
    opts.kind === 'match' ? 'ttm-live-pill-cta is-match' : 'ttm-live-pill-cta';
  ctaBtn.textContent = opts.actionLabel;
  ctaBtn.addEventListener('click', () => {
    ctaBtn.disabled = true;
    const result = opts.onAction();
    if (result && typeof (result as Promise<void>).then === 'function') {
      void (result as Promise<void>)
        .then(() => {
          opts.onDismissKey(opts.key);
        })
        .catch((err) => {
          ctaBtn.disabled = false;
          opts.onError(err);
        });
    } else {
      opts.onDismissKey(opts.key);
    }
  });

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ttm-live-pill-close';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', t('common.close'));
  closeBtn.addEventListener('click', () => {
    opts.onDismiss?.();
    opts.onDismissKey(opts.key);
  });

  actionsEl.appendChild(ctaBtn);
  actionsEl.appendChild(closeBtn);
  pill.appendChild(bodyEl);
  pill.appendChild(actionsEl);

  pill.addEventListener('mouseenter', opts.onMouseEnter);
  pill.addEventListener('mouseleave', opts.onMouseLeave);
  return pill;
}
