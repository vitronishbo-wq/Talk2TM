import {
  ACTIVITY_CITY_MAX_LENGTH,
  ACTIVITY_DESCRIPTION_MAX_LENGTH,
  ACTIVITY_SPOT_MAX_LENGTH,
  findActiveActivityForConversation,
  formatActivityCodeForDisplay,
  getLocalActivityCheckInCode,
  isActivityFeedbackPendingForUser,
} from '../../activities';
import { t, TranslationKey } from '../../i18n';
import { Activity, ActivityExpiryPreset, ActivityType } from '../../types';
import { formatFullDateTime } from '../../utils/sanitize';
import { formatDatingActivityStatusLabel, formatDatingActivityTypeLabel } from '../dating/renderers';

export interface ActivityModalDomRefs {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  formEl: HTMLFormElement;
  typeSelectEl: HTMLSelectElement;
  descInputEl: HTMLInputElement;
  descCountEl: HTMLElement;
  cityInputEl: HTMLInputElement;
  spotInputEl: HTMLInputElement;
  scheduledInputEl: HTMLInputElement;
  expirySelectEl: HTMLSelectElement;
  customExpiryWrapEl: HTMLElement;
  customExpiryInputEl: HTMLInputElement;
  errorEl: HTMLElement;
  submitBtnEl: HTMLButtonElement;
}

export function formatDatetimeLocalValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildActivityProposalModalDom(opts: {
  onClose: () => void;
  onSubmit: () => Promise<void>;
}): ActivityModalDomRefs {
  const modalEl = document.createElement('div');
  modalEl.id = 'ttm-activity-modal';
  modalEl.className = 'ttm-modal-backdrop';
  modalEl.setAttribute('role', 'dialog');
  modalEl.setAttribute('aria-modal', 'true');
  modalEl.style.display = 'none';
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) {
      opts.onClose();
    }
  });

  const box = document.createElement('div');
  box.className = 'ttm-modal-box ttm-activity-modal';

  const titleEl = document.createElement('h2');
  titleEl.className = 'ttm-modal-title';
  titleEl.textContent = t('activities.proposeTitle');

  const formEl = document.createElement('form');
  formEl.className = 'ttm-form ttm-activity-form';

  const typeLabel = document.createElement('label');
  typeLabel.className = 'ttm-field-label';
  typeLabel.textContent = t('activities.typeLabel');
  const typeSelectEl = document.createElement('select');
  typeSelectEl.className = 'ttm-input ttm-input-left';
  const typeOptions: Array<{ value: ActivityType; key: TranslationKey }> = [
    { value: 'coffee', key: 'activities.typeCoffee' },
    { value: 'walk', key: 'activities.typeWalk' },
    { value: 'culture', key: 'activities.typeCulture' },
    { value: 'debate', key: 'activities.typeDebate' },
    { value: 'interest', key: 'activities.typeInterest' },
  ];
  typeOptions.forEach((opt) => {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = t(opt.key);
    typeSelectEl.appendChild(o);
  });

  const descHead = document.createElement('div');
  descHead.className = 'ttm-activity-label-row';
  const descLabel = document.createElement('label');
  descLabel.className = 'ttm-field-label';
  descLabel.textContent = t('activities.descLabel');
  const descCountEl = document.createElement('span');
  descCountEl.className = 'ttm-char-count';
  descCountEl.textContent = `0/${ACTIVITY_DESCRIPTION_MAX_LENGTH}`;
  descHead.appendChild(descLabel);
  descHead.appendChild(descCountEl);

  const descInputEl = document.createElement('input');
  descInputEl.type = 'text';
  descInputEl.className = 'ttm-input ttm-input-left';
  descInputEl.maxLength = ACTIVITY_DESCRIPTION_MAX_LENGTH;
  descInputEl.placeholder = t('activities.descPlaceholder');
  descInputEl.required = true;
  descInputEl.addEventListener('input', () => {
    descCountEl.textContent = `${descInputEl.value.length}/${ACTIVITY_DESCRIPTION_MAX_LENGTH}`;
  });

  const locRow = document.createElement('div');
  locRow.className = 'ttm-activity-grid-2';

  const cityWrap = document.createElement('div');
  cityWrap.className = 'ttm-activity-field';
  const cityLabel = document.createElement('label');
  cityLabel.className = 'ttm-field-label';
  cityLabel.textContent = t('activities.cityLabel');
  const cityInputEl = document.createElement('input');
  cityInputEl.type = 'text';
  cityInputEl.className = 'ttm-input ttm-input-left';
  cityInputEl.maxLength = ACTIVITY_CITY_MAX_LENGTH;
  cityInputEl.placeholder = t('activities.cityPlaceholder');
  cityInputEl.required = true;
  cityWrap.appendChild(cityLabel);
  cityWrap.appendChild(cityInputEl);

  const spotWrap = document.createElement('div');
  spotWrap.className = 'ttm-activity-field';
  const spotLabel = document.createElement('label');
  spotLabel.className = 'ttm-field-label';
  spotLabel.textContent = t('activities.spotLabel');
  const spotInputEl = document.createElement('input');
  spotInputEl.type = 'text';
  spotInputEl.className = 'ttm-input ttm-input-left';
  spotInputEl.maxLength = ACTIVITY_SPOT_MAX_LENGTH;
  spotInputEl.placeholder = t('activities.spotPlaceholder');
  spotInputEl.required = true;
  spotWrap.appendChild(spotLabel);
  spotWrap.appendChild(spotInputEl);

  locRow.appendChild(cityWrap);
  locRow.appendChild(spotWrap);

  const timeRow = document.createElement('div');
  timeRow.className = 'ttm-activity-grid-2';

  const schedWrap = document.createElement('div');
  schedWrap.className = 'ttm-activity-field';
  const schedLabel = document.createElement('label');
  schedLabel.className = 'ttm-field-label';
  schedLabel.textContent = t('activities.scheduledAtLabel');
  const scheduledInputEl = document.createElement('input');
  scheduledInputEl.type = 'datetime-local';
  scheduledInputEl.className = 'ttm-input ttm-input-left';
  scheduledInputEl.required = true;
  schedWrap.appendChild(schedLabel);
  schedWrap.appendChild(scheduledInputEl);

  const expWrap = document.createElement('div');
  expWrap.className = 'ttm-activity-field';
  const expLabel = document.createElement('label');
  expLabel.className = 'ttm-field-label';
  expLabel.textContent = t('activities.expiresLabel');
  const expirySelectEl = document.createElement('select');
  expirySelectEl.className = 'ttm-input ttm-input-left';
  const expOpts: Array<{ value: ActivityExpiryPreset; key: TranslationKey }> = [
    { value: 'today', key: 'activities.expiryToday' },
    { value: 'tomorrow', key: 'activities.expiryTomorrow' },
    { value: 'weekend', key: 'activities.expiryWeekend' },
    { value: 'custom', key: 'activities.expiryCustom' },
  ];
  expOpts.forEach((opt) => {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = t(opt.key);
    expirySelectEl.appendChild(o);
  });

  const customExpiryWrapEl = document.createElement('div');
  customExpiryWrapEl.className = 'ttm-activity-field';
  customExpiryWrapEl.style.display = 'none';
  const customLabel = document.createElement('label');
  customLabel.className = 'ttm-field-label';
  customLabel.textContent = t('activities.customExpiryLabel');
  const customExpiryInputEl = document.createElement('input');
  customExpiryInputEl.type = 'datetime-local';
  customExpiryInputEl.className = 'ttm-input ttm-input-left';
  customExpiryWrapEl.appendChild(customLabel);
  customExpiryWrapEl.appendChild(customExpiryInputEl);

  expirySelectEl.addEventListener('change', () => {
    customExpiryWrapEl.style.display = expirySelectEl.value === 'custom' ? 'flex' : 'none';
  });
  expWrap.appendChild(expLabel);
  expWrap.appendChild(expirySelectEl);

  timeRow.appendChild(schedWrap);
  timeRow.appendChild(expWrap);

  const privacyHint = document.createElement('div');
  privacyHint.className = 'ttm-field-hint';
  privacyHint.textContent = t('activities.noGpsHint');

  const errorEl = document.createElement('div');
  errorEl.className = 'ttm-error';

  const btnRow = document.createElement('div');
  btnRow.className = 'ttm-modal-actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'ttm-btn ttm-btn-secondary';
  cancelBtn.textContent = t('common.cancel');
  cancelBtn.addEventListener('click', () => {
    opts.onClose();
  });

  const submitBtnEl = document.createElement('button');
  submitBtnEl.type = 'submit';
  submitBtnEl.className = 'ttm-btn ttm-btn-primary';
  submitBtnEl.textContent = t('activities.submitProposalBtn');

  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(submitBtnEl);

  formEl.appendChild(typeLabel);
  formEl.appendChild(typeSelectEl);
  formEl.appendChild(descHead);
  formEl.appendChild(descInputEl);
  formEl.appendChild(locRow);
  formEl.appendChild(timeRow);
  formEl.appendChild(customExpiryWrapEl);
  formEl.appendChild(privacyHint);
  formEl.appendChild(errorEl);
  formEl.appendChild(btnRow);

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    await opts.onSubmit();
  });

  box.appendChild(titleEl);
  box.appendChild(formEl);
  modalEl.appendChild(box);

  return {
    modalEl,
    titleEl,
    formEl,
    typeSelectEl,
    descInputEl,
    descCountEl,
    cityInputEl,
    spotInputEl,
    scheduledInputEl,
    expirySelectEl,
    customExpiryWrapEl,
    customExpiryInputEl,
    errorEl,
    submitBtnEl,
  };
}

export function renderChatMissionCardDom(opts: {
  cardEl: HTMLElement;
  myUid: string;
  convId: string;
  hasTalk2tmId: boolean;
  isChatBlocked: boolean;
  activities: Activity[];
  currentChatPartnerUid: string | null;
  pendingCancelActivityId: string | null;
  onConfirmProposal?: (activityId: string) => Promise<void>;
  onOpenEditModal: (activity: Activity) => void;
  onRequestCancelToggle: (activityId: string) => void;
  onConfirmCancelProposal?: (activityId: string) => Promise<void>;
  onVerifyCheckIn?: (activityId: string, code: string) => Promise<void>;
  onSubmitPrivateFeedback?: (
    activityId: string,
    input: { attended: boolean; aligned: boolean }
  ) => Promise<void>;
  onShowNotice: (text: string) => void;
  extractError: (err: unknown) => string;
}): void {
  const { cardEl, myUid, convId } = opts;
  if (!myUid || !convId || !opts.hasTalk2tmId || opts.isChatBlocked) {
    cardEl.style.display = 'none';
    cardEl.innerHTML = '';
    return;
  }

  const act = findActiveActivityForConversation(
    opts.activities,
    myUid,
    convId,
    opts.currentChatPartnerUid || undefined,
    Date.now()
  );
  if (!act) {
    cardEl.style.display = 'none';
    cardEl.innerHTML = '';
    return;
  }

  cardEl.innerHTML = '';
  cardEl.style.display = 'flex';

  const header = document.createElement('div');
  header.className = 'ttm-mission-header';

  const leftTags = document.createElement('div');
  leftTags.className = 'ttm-mission-tags';

  const typeChip = document.createElement('span');
  typeChip.className = 'ttm-mission-type-chip';
  typeChip.textContent = formatDatingActivityTypeLabel(act.type);

  const statusBadge = document.createElement('span');
  statusBadge.className = `ttm-mission-status-badge is-${act.status}`;
  statusBadge.textContent = formatDatingActivityStatusLabel(act.status);

  leftTags.appendChild(typeChip);
  leftTags.appendChild(statusBadge);

  const acceptedCount = act.participantIds.filter((u) => act.confirmations[u] === 'accepted').length;
  const countChip = document.createElement('span');
  countChip.className = 'ttm-mission-confirm-count';
  countChip.textContent = t('activities.confirmationsCount', {
    accepted: acceptedCount,
    total: act.participantIds.length,
  });

  header.appendChild(leftTags);
  header.appendChild(countChip);

  const descEl = document.createElement('div');
  descEl.className = 'ttm-mission-desc';
  descEl.textContent = act.description;

  const metaEl = document.createElement('div');
  metaEl.className = 'ttm-mission-meta';
  metaEl.textContent = `${act.location.publicSpot}, ${act.location.city} · ${formatFullDateTime(act.scheduledAt)}`;

  cardEl.appendChild(header);
  cardEl.appendChild(descEl);
  cardEl.appendChild(metaEl);

  if (act.status === 'open' || act.status === 'modified' || act.status === 'confirmed') {
    const actionsRow = document.createElement('div');
    actionsRow.className = 'ttm-mission-actions';

    const myConf = act.confirmations[myUid];
    if ((act.status === 'open' || act.status === 'modified') && myConf !== 'accepted') {
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
      confirmBtn.textContent = t('activities.confirmBtn');
      confirmBtn.addEventListener('click', async () => {
        confirmBtn.disabled = true;
        try {
          await opts.onConfirmProposal?.(act.activityId);
          opts.onShowNotice(t('activities.confirmedNotice'));
        } catch (err) {
          confirmBtn.disabled = false;
          opts.onShowNotice(opts.extractError(err));
        }
      });
      actionsRow.appendChild(confirmBtn);
    }

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'ttm-btn-mini';
    editBtn.textContent = t('activities.proposeEditBtn');
    editBtn.addEventListener('click', () => {
      opts.onOpenEditModal(act);
    });
    actionsRow.appendChild(editBtn);

    const isCancelConfirm = opts.pendingCancelActivityId === act.activityId;
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = isCancelConfirm
      ? 'ttm-btn-mini ttm-btn-mini-danger is-confirming'
      : 'ttm-btn-mini ttm-btn-mini-danger';
    cancelBtn.textContent = isCancelConfirm
      ? t('activities.cancelConfirmBtn')
      : t('activities.cancelBtn');
    cancelBtn.addEventListener('click', async () => {
      if (opts.pendingCancelActivityId !== act.activityId) {
        opts.onRequestCancelToggle(act.activityId);
        return;
      }
      cancelBtn.disabled = true;
      try {
        await opts.onConfirmCancelProposal?.(act.activityId);
        opts.onShowNotice(t('activities.cancelledNotice'));
      } catch (err) {
        cancelBtn.disabled = false;
        opts.onShowNotice(opts.extractError(err));
      }
    });
    actionsRow.appendChild(cancelBtn);

    cardEl.appendChild(actionsRow);
  }

  if (act.status === 'confirmed') {
    const checkInRow = document.createElement('div');
    checkInRow.className = 'ttm-mission-checkin-row';

    if (act.creatorId === myUid) {
      const localCode = getLocalActivityCheckInCode(myUid, act.activityId);
      const peerVerified = act.checkIn.verifiedBy.some((u) => u !== myUid);

      const codeInfo = document.createElement('div');
      codeInfo.className = 'ttm-mission-checkin-creator';

      const codeLabel = document.createElement('span');
      codeLabel.className = 'ttm-mission-checkin-label';
      codeLabel.textContent = localCode
        ? t('activities.creatorCodeLabel', { code: formatActivityCodeForDisplay(localCode) })
        : t('activities.creatorCodeMissing');

      codeInfo.appendChild(codeLabel);

      if (localCode) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'ttm-btn-mini';
        copyBtn.textContent = t('activities.copyCodeBtn');
        copyBtn.addEventListener('click', () => {
          if (typeof navigator !== 'undefined' && navigator.clipboard) {
            void navigator.clipboard
              .writeText(localCode)
              .then(() => {
                opts.onShowNotice(t('activities.codeCopiedNotice'));
              })
              .catch(() => {});
          }
        });
        codeInfo.appendChild(copyBtn);
      }

      const statusNote = document.createElement('span');
      statusNote.className = peerVerified
        ? 'ttm-mission-verified-tag is-verified'
        : 'ttm-mission-verified-tag';
      statusNote.textContent = peerVerified
        ? t('activities.peerCheckedInLabel')
        : t('activities.awaitingPeerCheckInLabel');

      checkInRow.appendChild(codeInfo);
      checkInRow.appendChild(statusNote);
    } else {
      const amVerified = act.checkIn.verifiedBy.includes(myUid);
      if (amVerified) {
        const doneTag = document.createElement('div');
        doneTag.className = 'ttm-mission-verified-tag is-verified';
        doneTag.textContent = t('activities.selfCheckedInLabel');
        checkInRow.appendChild(doneTag);
      } else {
        const inputWrap = document.createElement('div');
        inputWrap.className = 'ttm-mission-checkin-form';
        const codeInput = document.createElement('input');
        codeInput.type = 'text';
        codeInput.className = 'ttm-input ttm-input-left ttm-mission-code-input';
        codeInput.placeholder = t('activities.enterCodePlaceholder');
        codeInput.maxLength = 20;
        codeInput.autocomplete = 'off';

        const verifyBtn = document.createElement('button');
        verifyBtn.type = 'button';
        verifyBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
        verifyBtn.textContent = t('activities.verifyCheckInBtn');

        const errEl = document.createElement('div');
        errEl.className = 'ttm-mission-checkin-err';

        verifyBtn.addEventListener('click', async () => {
          errEl.textContent = '';
          const raw = codeInput.value.trim();
          if (!raw) {
            errEl.textContent = t('activities.errInvalidCheckInCode');
            return;
          }
          verifyBtn.disabled = true;
          try {
            await opts.onVerifyCheckIn?.(act.activityId, raw);
            opts.onShowNotice(t('activities.checkInVerifiedNotice'));
          } catch (err) {
            verifyBtn.disabled = false;
            const msg = err instanceof Error ? err.message : '';
            if (msg.startsWith('activity/checkin-cooldown:')) {
              const secs = msg.split(':')[1] || '60';
              errEl.textContent = t('activities.errCheckInCooldown', { seconds: secs });
            } else if (msg === 'activity/checkin-invalid-code') {
              errEl.textContent = t('activities.errInvalidCheckInCode');
            } else {
              errEl.textContent = opts.extractError(err);
            }
          }
        });

        inputWrap.appendChild(codeInput);
        inputWrap.appendChild(verifyBtn);
        checkInRow.appendChild(inputWrap);
        checkInRow.appendChild(errEl);
      }
    }

    cardEl.appendChild(checkInRow);
  }

  if (isActivityFeedbackPendingForUser(act, myUid, Date.now())) {
    const fbRow = document.createElement('div');
    fbRow.className = 'ttm-mission-feedback-row';

    const fbTitle = document.createElement('div');
    fbTitle.className = 'ttm-mission-feedback-title';
    fbTitle.textContent = t('activities.feedbackPrompt');

    const fbChecks = document.createElement('div');
    fbChecks.className = 'ttm-mission-feedback-checks';

    const attendedLabel = document.createElement('label');
    attendedLabel.className = 'ttm-mission-fb-toggle';
    const attendedCheck = document.createElement('input');
    attendedCheck.type = 'checkbox';
    attendedCheck.checked = true;
    const attendedText = document.createElement('span');
    attendedText.textContent = t('activities.feedbackAttended');
    attendedLabel.appendChild(attendedCheck);
    attendedLabel.appendChild(attendedText);

    const alignedLabel = document.createElement('label');
    alignedLabel.className = 'ttm-mission-fb-toggle';
    const alignedCheck = document.createElement('input');
    alignedCheck.type = 'checkbox';
    alignedCheck.checked = true;
    const alignedText = document.createElement('span');
    alignedText.textContent = t('activities.feedbackAligned');
    alignedLabel.appendChild(alignedCheck);
    alignedLabel.appendChild(alignedText);

    const saveFbBtn = document.createElement('button');
    saveFbBtn.type = 'button';
    saveFbBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    saveFbBtn.textContent = t('activities.feedbackSaveBtn');
    saveFbBtn.addEventListener('click', async () => {
      saveFbBtn.disabled = true;
      try {
        await opts.onSubmitPrivateFeedback?.(act.activityId, {
          attended: attendedCheck.checked,
          aligned: alignedCheck.checked,
        });
        opts.onShowNotice(t('activities.feedbackSavedNotice'));
      } catch (err) {
        saveFbBtn.disabled = false;
        opts.onShowNotice(opts.extractError(err));
      }
    });

    fbChecks.appendChild(attendedLabel);
    fbChecks.appendChild(alignedLabel);
    fbChecks.appendChild(saveFbBtn);

    fbRow.appendChild(fbTitle);
    fbRow.appendChild(fbChecks);
    cardEl.appendChild(fbRow);
  }
}
