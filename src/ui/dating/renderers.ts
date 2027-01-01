import {
  countMutualCheckInsForPeer,
  filterVisibleActivitiesForUser,
  hasVerifiedPresenceBadge,
  toActivityMillis,
} from '../../activities';
import {
  archiveMatchLocally,
  cacheCandidatePhotoUrl,
  computeDatingMatchStaleness,
  computeDatingProfileCompleteness,
  DATING_INTEREST_TAG_KEYS,
  DATING_MAX_INTERESTS,
  DATING_MAX_PROMPTS,
  DATING_MOOD_TAG_KEYS,
  DATING_PROFILE_QUALITY_BIO_MIN_LENGTH,
  DATING_PROFILE_QUALITY_INTERESTS_TARGET,
  DATING_PROMPT_ANSWER_MAX_LENGTH,
  DATING_PROMPT_QUESTION_IDS,
  type DatingProfileQualityKey,
  filterActiveDatingMatches,
  getActiveDatingMood,
  getCachedCandidatePhotoUrl,
  getDatingMatchPartner,
  loadArchivedMatchIds,
  normalizeCandidatePhotoUrl,
  unarchiveMatchLocally,
} from '../../dating';
import { t } from '../../i18n';
import { buildProfileIcebreakerSuggestions } from '../../privacy';
import type { Activity, DatingIntent, DatingInterestTag, DatingMatch, DatingMoodTag, DatingProfile, DatingPromptQuestionId, PublicDirectoryEntry } from '../../types';
import { formatFullDateTime } from '../../utils/sanitize';
import { buildVerifiedPresenceBadge, createMonogramAvatar } from './avatar';
import type { DatingPanelCallbacks, UnifiedDiscoveryItem } from './types';

const expandedArchivedUids = new Set<string>();
const lastArchivedByUid = new Map<string, { matchId: string; partnerName: string }>();

function buildFirstIcebreakerForMatch(partnerName: string): string {
  const suggestions = buildProfileIcebreakerSuggestions(
    { displayName: partnerName },
    {
      byCity: (city, name) => t('explore.icebreakerCity', { name, city }),
      byIntent: (intentLabel, name) => t('explore.icebreakerIntent', { name, intent: intentLabel }),
      generic: (name) => t('explore.icebreakerGeneric', { name }),
      intentLabels: {
        serious: t('dating.intentSerious'),
        meet_people: t('dating.intentMeetPeople'),
        chat: t('dating.intentChat'),
      },
    }
  );
  return suggestions[0] || t('explore.icebreakerGeneric', { name: partnerName });
}

export function formatDatingIntentLabel(intent?: DatingIntent | null): string {
  if (intent === 'serious') return t('dating.intentSerious');
  if (intent === 'chat') return t('dating.intentChat');
  return t('dating.intentMeetPeople');
}

export function formatDatingActivityTypeLabel(type: Activity['type']): string {
  switch (type) {
    case 'coffee':
      return t('activities.typeCoffee');
    case 'walk':
      return t('activities.typeWalk');
    case 'culture':
      return t('activities.typeCulture');
    case 'debate':
      return t('activities.typeDebate');
    case 'interest':
    default:
      return t('activities.typeInterest');
  }
}

export function formatDatingActivityStatusLabel(status: Activity['status']): string {
  switch (status) {
    case 'open':
      return t('activities.statusOpen');
    case 'modified':
      return t('activities.statusModified');
    case 'confirmed':
      return t('activities.statusConfirmed');
    case 'completed':
      return t('activities.statusCompleted');
    case 'cancelled':
    default:
      return t('activities.statusCancelled');
  }
}

export function renderMatchesActivitiesSectionDom(params: {
  activitiesBoxEl: HTMLElement;
  activitiesTitleEl: HTMLElement;
  activitiesListEl: HTMLElement;
  discoveryFeedbackEl: HTMLElement;
  activities: Activity[];
  myUid: string;
  callbacks: DatingPanelCallbacks;
}): void {
  const { activitiesBoxEl, activitiesTitleEl, activitiesListEl, discoveryFeedbackEl, activities, myUid, callbacks } = params;
  if (!activitiesBoxEl || !activitiesListEl) return;
  const visible = myUid
    ? filterVisibleActivitiesForUser(activities, myUid, Date.now()).filter((a) => a.status !== 'cancelled')
    : [];

  activitiesTitleEl.textContent = t('activities.matchesSectionTitle', { count: visible.length });
  activitiesListEl.innerHTML = '';

  if (visible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ttm-connect-empty ttm-matches-activities-empty';
    empty.textContent = t('activities.matchesEmpty');
    activitiesListEl.appendChild(empty);
    return;
  }

  visible.forEach((act) => {
    const row = document.createElement('div');
    row.className = 'ttm-matches-activity-item';

    const info = document.createElement('div');
    info.className = 'ttm-matches-activity-info';

    const top = document.createElement('div');
    top.className = 'ttm-matches-activity-top';

    const typeTag = document.createElement('span');
    typeTag.className = 'ttm-mission-type-chip';
    typeTag.textContent = formatDatingActivityTypeLabel(act.type);

    const statusBadge = document.createElement('span');
    statusBadge.className = `ttm-mission-status-badge is-${act.status}`;
    statusBadge.textContent = formatDatingActivityStatusLabel(act.status);

    top.appendChild(typeTag);
    top.appendChild(statusBadge);

    const desc = document.createElement('div');
    desc.className = 'ttm-matches-activity-desc';
    desc.textContent = act.description;

    const meta = document.createElement('div');
    meta.className = 'ttm-matches-activity-meta';
    const acceptedCount = act.participantIds.filter((u) => act.confirmations[u] === 'accepted').length;
    const when = toActivityMillis(act.scheduledAt) > 0 ? formatFullDateTime(act.scheduledAt) : '';
    meta.textContent = `${act.location.publicSpot}, ${act.location.city} · ${when} · ${acceptedCount}/${act.participantIds.length}`;

    info.appendChild(top);
    info.appendChild(desc);
    info.appendChild(meta);

    const actActions = document.createElement('div');
    actActions.className = 'ttm-matches-activity-actions';

    const needsMyConfirm =
      (act.status === 'open' || act.status === 'modified') &&
      act.confirmations[myUid] !== 'accepted' &&
      Boolean(callbacks.onConfirmActivity);

    if (needsMyConfirm) {
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
      confirmBtn.textContent = t('activities.confirmBtn');
      confirmBtn.addEventListener('click', async () => {
        confirmBtn.disabled = true;
        try {
          await callbacks.onConfirmActivity?.(act.activityId);
        } catch (err: any) {
          discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
          discoveryFeedbackEl.classList.add('is-error');
          confirmBtn.disabled = false;
        }
      });
      actActions.appendChild(confirmBtn);
    }

    if (act.conversationId && callbacks.onOpenActivityChat) {
      const openChatBtn = document.createElement('button');
      openChatBtn.type = 'button';
      openChatBtn.className = 'ttm-btn-mini';
      openChatBtn.textContent = t('dating.matchOpenBtn');
      openChatBtn.addEventListener('click', async () => {
        openChatBtn.disabled = true;
        try {
          await callbacks.onOpenActivityChat?.(act);
        } catch {
          openChatBtn.disabled = false;
        }
      });
      actActions.appendChild(openChatBtn);
    }

    row.appendChild(info);
    row.appendChild(actActions);
    activitiesListEl.appendChild(row);
  });
}

export function renderMatchesListDom(params: {
  myUid: string;
  matches: DatingMatch[];
  activities: Activity[];
  matchesTitleEl: HTMLElement;
  matchesListEl: HTMLElement;
  discoveryFeedbackEl: HTMLElement;
  callbacks: DatingPanelCallbacks;
  getOpenMatchMenuId: () => string | null;
  setOpenMatchMenuId: (id: string | null) => void;
  getPendingBlockMatchId: () => string | null;
  onStartBlockConfirm: (matchId: string) => void;
  onClearBlockConfirm: () => void;
  getPendingUnmatchId: () => string | null;
  onStartUnmatchConfirm: (matchId: string) => void;
  onClearUnmatchConfirm: () => void;
  onReRender: () => void;
}): void {
  const {
    myUid,
    matches,
    activities,
    matchesTitleEl,
    matchesListEl,
    discoveryFeedbackEl,
    callbacks,
    getOpenMatchMenuId,
    setOpenMatchMenuId,
    getPendingBlockMatchId,
    onStartBlockConfirm,
    onClearBlockConfirm,
    getPendingUnmatchId,
    onStartUnmatchConfirm,
    onClearUnmatchConfirm,
    onReRender,
  } = params;

  const activeMatches = filterActiveDatingMatches(matches, myUid);
  const archivedSet = loadArchivedMatchIds(myUid);
  const visibleMatches = activeMatches.filter((m) => !archivedSet.has(m.matchId));
  const archivedMatches = activeMatches.filter((m) => archivedSet.has(m.matchId));

  matchesTitleEl.textContent = t('dating.matchesSectionTitle', { count: visibleMatches.length });
  matchesListEl.innerHTML = '';

  const undoState = myUid ? lastArchivedByUid.get(myUid) : undefined;
  if (undoState && archivedSet.has(undoState.matchId)) {
    const undoBar = document.createElement('div');
    undoBar.className = 'ttm-match-undo-bar';
    const undoText = document.createElement('span');
    undoText.className = 'ttm-match-undo-text';
    undoText.textContent = t('dating.matchArchivedNotice', { name: undoState.partnerName });
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'ttm-btn-mini ttm-match-undo-btn';
    undoBtn.textContent = t('dating.matchUndoBtn');
    undoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      unarchiveMatchLocally(myUid, undoState.matchId);
      lastArchivedByUid.delete(myUid);
      onReRender();
    });
    undoBar.appendChild(undoText);
    undoBar.appendChild(undoBtn);
    matchesListEl.appendChild(undoBar);
  } else if (myUid && undoState) {
    lastArchivedByUid.delete(myUid);
  }

  if (visibleMatches.length === 0 && archivedMatches.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ttm-connect-empty';
    empty.textContent = t('dating.matchesEmpty');
    matchesListEl.appendChild(empty);
    return;
  }

  const nowMs = Date.now();
  const renderMatchRow = (match: DatingMatch, isArchived: boolean): HTMLElement => {
    const partner = getDatingMatchPartner(match, myUid);
    const isSeen = match.participantA === myUid ? match.seenByA : match.seenByB;
    const staleness = isArchived ? { level: 'active' as const, hoursElapsed: 0 } : computeDatingMatchStaleness(match, nowMs);

    const item = document.createElement('div');
    item.className = `ttm-connect-item ttm-match-row${
      staleness.level === 'stale' ? ' is-stale' : staleness.level === 'waiting' ? ' is-waiting' : ''
    }${isArchived ? ' is-archived' : ''}`;

    const partnerName = partner.displayName || t('connect.defaultContact');
    const partnerPhoto = getCachedCandidatePhotoUrl(partner.uid);
    const avatar = createMonogramAvatar(partnerName, partner.uid || partnerName, 'md', partnerPhoto);
    avatar.classList.add('is-inspectable');
    avatar.setAttribute('aria-label', t('explore.viewProfileAria', { name: partnerName }));
    avatar.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onInspectMatchPartner?.(match);
    });
    item.appendChild(avatar);

    const meta = document.createElement('div');
    meta.className = 'ttm-connect-item-meta is-inspectable';
    meta.setAttribute('role', 'button');
    meta.tabIndex = 0;
    meta.setAttribute('aria-label', t('explore.viewProfileAria', { name: partnerName }));
    meta.addEventListener('click', () => {
      callbacks.onInspectMatchPartner?.(match);
    });
    meta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        callbacks.onInspectMatchPartner?.(match);
      }
    });

    const nameRow = document.createElement('div');
    nameRow.className = 'ttm-dating-match-name-row';

    const nameEl = document.createElement('div');
    nameEl.className = 'ttm-connect-item-name';
    nameEl.textContent = partner.displayName || t('connect.defaultContact');
    nameRow.appendChild(nameEl);

    if (!isSeen) {
      const newBadge = document.createElement('span');
      newBadge.className = 'ttm-dating-new-badge';
      newBadge.textContent = t('dating.matchNewBadge');
      nameRow.appendChild(newBadge);
    }

    if (staleness.level === 'waiting' || staleness.level === 'stale') {
      const ghostBadge = document.createElement('span');
      ghostBadge.className = `ttm-dating-ghost-badge is-${staleness.level}`;
      ghostBadge.textContent =
        staleness.level === 'stale' ? t('dating.matchStaleBadge') : t('dating.matchWaitingBadge');
      nameRow.appendChild(ghostBadge);
    }

    const mutualCheckIns = countMutualCheckInsForPeer(activities, myUid, partner.uid);
    if (hasVerifiedPresenceBadge(mutualCheckIns)) {
      nameRow.appendChild(buildVerifiedPresenceBadge(mutualCheckIns));
    }

    const subEl = document.createElement('div');
    subEl.className = 'ttm-connect-item-sub';
    if (staleness.level === 'stale') {
      subEl.textContent = t('dating.matchGhostStaleSub', {
        days: Math.max(3, Math.floor(staleness.hoursElapsed / 24)),
      });
    } else if (staleness.level === 'waiting') {
      subEl.textContent = t('dating.matchGhostWaitingSub', {
        hours: Math.max(24, Math.floor(staleness.hoursElapsed)),
      });
    } else {
      subEl.textContent = t('dating.matchSubLabel');
    }

    meta.appendChild(nameRow);
    meta.appendChild(subEl);

    const actions = document.createElement('div');
    actions.className = 'ttm-connect-item-actions';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'ttm-btn-mini ttm-btn-mini-primary';
    openBtn.textContent = t('dating.matchOpenBtn');
    openBtn.addEventListener('click', async () => {
      if (!callbacks.onOpenMatchChat) return;
      openBtn.disabled = true;
      try {
        await callbacks.onOpenMatchChat(match);
      } catch (err: any) {
        discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
        discoveryFeedbackEl.classList.add('is-error');
        openBtn.disabled = false;
      }
    });

    const moreWrap = document.createElement('div');
    moreWrap.className = 'ttm-more-wrap';

    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'ttm-more-btn';
    moreBtn.setAttribute('aria-label', t('dating.moreActionsAria'));
    moreBtn.setAttribute('aria-expanded', getOpenMatchMenuId() === match.matchId ? 'true' : 'false');
    moreBtn.textContent = '···';
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpenMatchMenuId(getOpenMatchMenuId() === match.matchId ? null : match.matchId);
      onReRender();
    });

    const menu = document.createElement('div');
    menu.className = 'ttm-more-menu';
    menu.style.display = getOpenMatchMenuId() === match.matchId ? 'flex' : 'none';

    const reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.className = 'ttm-more-menu-item';
    reportBtn.textContent = t('dating.reportBtn');
    reportBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpenMatchMenuId(null);
      callbacks.onReportMatch?.(match);
    });

    const isBlockConfirming = getPendingBlockMatchId() === match.matchId;
    const blockBtn = document.createElement('button');
    blockBtn.type = 'button';
    blockBtn.className = isBlockConfirming
      ? 'ttm-more-menu-item is-danger is-confirming'
      : 'ttm-more-menu-item is-danger';
    blockBtn.textContent = isBlockConfirming ? t('dating.blockConfirmBtn') : t('dating.blockBtn');
    blockBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (getPendingBlockMatchId() !== match.matchId) {
        onStartBlockConfirm(match.matchId);
        return;
      }
      onClearBlockConfirm();
      if (!callbacks.onBlockUser) return;
      blockBtn.disabled = true;
      openBtn.disabled = true;
      try {
        await callbacks.onBlockUser(partner.uid, partner.displayName || '');
        discoveryFeedbackEl.textContent = t('dating.blockedDoneNotice');
        discoveryFeedbackEl.classList.remove('is-error');
      } catch (err: any) {
        discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
        discoveryFeedbackEl.classList.add('is-error');
        blockBtn.disabled = false;
        openBtn.disabled = false;
      }
    });

    const isConfirming = getPendingUnmatchId() === match.matchId;
    const unmatchBtn = document.createElement('button');
    unmatchBtn.type = 'button';
    unmatchBtn.className = isConfirming
      ? 'ttm-more-menu-item is-danger is-confirming'
      : 'ttm-more-menu-item is-danger';
    unmatchBtn.textContent = isConfirming ? t('dating.unmatchConfirmBtn') : t('dating.unmatchBtn');
    unmatchBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (getPendingUnmatchId() !== match.matchId) {
        onStartUnmatchConfirm(match.matchId);
        return;
      }
      onClearUnmatchConfirm();
      if (!callbacks.onUnmatch) return;
      unmatchBtn.disabled = true;
      openBtn.disabled = true;
      try {
        await callbacks.onUnmatch(match.matchId);
        discoveryFeedbackEl.textContent = t('dating.unmatchDoneNotice');
        discoveryFeedbackEl.classList.remove('is-error');
      } catch (err: any) {
        discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
        discoveryFeedbackEl.classList.add('is-error');
        unmatchBtn.disabled = false;
        openBtn.disabled = false;
      }
    });

    const archiveToggleBtn = document.createElement('button');
    archiveToggleBtn.type = 'button';
    archiveToggleBtn.className = 'ttm-more-menu-item';
    archiveToggleBtn.textContent = isArchived ? t('dating.matchUnarchiveBtn') : t('dating.matchArchiveBtn');
    archiveToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpenMatchMenuId(null);
      if (!myUid) return;
      if (isArchived) {
        unarchiveMatchLocally(myUid, match.matchId);
        if (lastArchivedByUid.get(myUid)?.matchId === match.matchId) {
          lastArchivedByUid.delete(myUid);
        }
      } else {
        archiveMatchLocally(myUid, match.matchId);
        lastArchivedByUid.set(myUid, {
          matchId: match.matchId,
          partnerName,
        });
      }
      onReRender();
    });

    menu.appendChild(archiveToggleBtn);
    menu.appendChild(reportBtn);
    menu.appendChild(blockBtn);
    menu.appendChild(unmatchBtn);
    moreWrap.appendChild(moreBtn);
    moreWrap.appendChild(menu);

    if (!isArchived && match.chatStarted !== true && callbacks.onPrefillMatchIcebreaker) {
      const icebreakerText = buildFirstIcebreakerForMatch(partnerName);
      const iceBtn = document.createElement('button');
      iceBtn.type = 'button';
      iceBtn.className = 'ttm-btn-mini ttm-match-icebreaker-btn';
      iceBtn.textContent = t('dating.matchIcebreakerBtn');
      iceBtn.title = icebreakerText;
      iceBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        iceBtn.disabled = true;
        try {
          await callbacks.onPrefillMatchIcebreaker?.(match, icebreakerText);
        } catch (err: any) {
          discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
          discoveryFeedbackEl.classList.add('is-error');
          iceBtn.disabled = false;
        }
      });
      actions.appendChild(iceBtn);
    }

    if (callbacks.onRequestVoiceIntroForMatch && !isArchived) {
      const voiceBtn = document.createElement('button');
      voiceBtn.type = 'button';
      voiceBtn.className = 'ttm-btn-mini ttm-match-voice-btn';
      voiceBtn.textContent = t('media.voiceIntroMatchBtn');
      voiceBtn.title = t('media.voiceIntroMatchTitle');
      voiceBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        voiceBtn.disabled = true;
        try {
          await callbacks.onRequestVoiceIntroForMatch?.(match);
        } catch (err: any) {
          discoveryFeedbackEl.textContent = err?.message || t('app.unexpectedError');
          discoveryFeedbackEl.classList.add('is-error');
          voiceBtn.disabled = false;
        }
      });
      actions.appendChild(voiceBtn);
    }

    if (callbacks.onProposeActivityForMatch && !isArchived) {
      const proposeBtn = document.createElement('button');
      proposeBtn.type = 'button';
      proposeBtn.className = 'ttm-btn-mini ttm-match-activity-btn';
      proposeBtn.textContent = t('activities.proposeShortBtn');
      proposeBtn.title = t('activities.proposeTitle');
      proposeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onProposeActivityForMatch?.(match);
      });
      actions.appendChild(proposeBtn);
    }

    actions.appendChild(openBtn);
    actions.appendChild(moreWrap);
    item.appendChild(meta);
    item.appendChild(actions);
    return item;
  };

  if (visibleMatches.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ttm-connect-empty';
    empty.textContent = t('dating.matchesEmpty');
    matchesListEl.appendChild(empty);
  } else {
    visibleMatches.forEach((match) => {
      matchesListEl.appendChild(renderMatchRow(match, false));
    });
  }

  if (archivedMatches.length > 0 && myUid) {
    const isExpanded = expandedArchivedUids.has(myUid);
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'ttm-match-archived-toggle';
    toggleBtn.textContent = isExpanded
      ? t('dating.matchArchivedSectionHideBtn', { count: archivedMatches.length })
      : t('dating.matchArchivedSectionBtn', { count: archivedMatches.length });
    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (expandedArchivedUids.has(myUid)) {
        expandedArchivedUids.delete(myUid);
      } else {
        expandedArchivedUids.add(myUid);
      }
      onReRender();
    });
    matchesListEl.appendChild(toggleBtn);

    if (isExpanded) {
      const archivedWrap = document.createElement('div');
      archivedWrap.className = 'ttm-match-archived-list';
      archivedMatches.forEach((match) => {
        archivedWrap.appendChild(renderMatchRow(match, true));
      });
      matchesListEl.appendChild(archivedWrap);
    }
  }
}

export function renderDiscoverMosaicGridDom(params: {
  discoverGridEl: HTMLElement;
  items: UnifiedDiscoveryItem[];
  brokenPhotoUids: Set<string>;
  callbacks: DatingPanelCallbacks;
  onBrokenPhoto: () => void;
}): void {
  const { discoverGridEl, items, brokenPhotoUids, callbacks, onBrokenPhoto } = params;
  discoverGridEl.innerHTML = '';
  for (const item of items) {
    const safePhoto = normalizeCandidatePhotoUrl(item.photoUrl) ? item.photoUrl : null;
    if (!safePhoto) continue;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ttm-discover-card';
    card.setAttribute('data-uid', item.uid);
    card.setAttribute('aria-label', t('explore.viewProfileAria', { name: item.displayName }));
    card.addEventListener('click', () => {
      callbacks.onInspectDiscoveryItem?.(item);
    });

    const mediaEl = document.createElement('div');
    mediaEl.className = 'ttm-discover-card-media';

    const rawBlur = item.datingCandidate?.photoBlurDataUrl;
    let blurImg: HTMLImageElement | null = null;
    if (rawBlur && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/i.test(rawBlur)) {
      blurImg = document.createElement('img');
      blurImg.className = 'ttm-discover-card-blur';
      blurImg.src = rawBlur;
      blurImg.alt = '';
      blurImg.setAttribute('aria-hidden', 'true');
      mediaEl.appendChild(blurImg);
    }
    cacheCandidatePhotoUrl(item.uid, safePhoto);
    const img = document.createElement('img');
    img.className = 'ttm-discover-card-img';
    img.alt = item.displayName;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    const cleanupBlur = () => {
      if (blurImg && blurImg.parentNode) {
        blurImg.remove();
        blurImg = null;
      }
    };
    const handleReady = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(cleanupBlur, cleanupBlur);
      } else {
        cleanupBlur();
      }
    };
    img.addEventListener('load', handleReady, { once: true });
    img.addEventListener('error', () => {
      cleanupBlur();
      if (!brokenPhotoUids.has(item.uid)) {
        brokenPhotoUids.add(item.uid);
        onBrokenPhoto();
      }
    });
    img.src = safePhoto;
    mediaEl.appendChild(img);
    if (img.complete && img.naturalWidth > 0) {
      handleReady();
    }

    const scrimEl = document.createElement('div');
    scrimEl.className = 'ttm-discover-card-scrim';

    const rowEl = document.createElement('div');
    rowEl.className = 'ttm-discover-card-row';

    const nameEl = document.createElement('span');
    nameEl.className = 'ttm-discover-card-name';
    nameEl.textContent =
      typeof item.age === 'number' && item.age >= 18
        ? `${item.displayName}, ${item.age}`
        : item.displayName;
    rowEl.appendChild(nameEl);
    scrimEl.appendChild(rowEl);

    const proximityBand = item.datingCandidate?.proximityBand;
    const proximityLabel =
      proximityBand === 'nearby' || proximityBand === 'metro' || proximityBand === 'region'
        ? t(`dating.proximityBand.${proximityBand}`)
        : '';
    const metaText = [proximityLabel, item.contextLine, item.recentActivityLabel]
      .filter(Boolean)
      .join(' · ');
    if (metaText) {
      const metaEl = document.createElement('div');
      metaEl.className = 'ttm-discover-card-meta';
      metaEl.textContent = metaText;
      scrimEl.appendChild(metaEl);
    }

    const activeMood = getActiveDatingMood(item);
    if (activeMood) {
      const moodBadge = document.createElement('span');
      moodBadge.className = `ttm-dating-mood-badge is-${activeMood.tag}`;
      moodBadge.textContent = t(`dating.moodTag.${activeMood.tag}`);
      scrimEl.appendChild(moodBadge);
    }

    mediaEl.appendChild(scrimEl);
    card.appendChild(mediaEl);
    discoverGridEl.appendChild(card);
  }
}

export function renderPublicDirectorySectionDom(params: {
  entries: PublicDirectoryEntry[];
  hideDir: boolean;
  showPublicDirectory: boolean;
  directoryHasMore: boolean;
  directorySectionEl: HTMLElement;
  directorySectionTitleEl: HTMLElement;
  directoryToggleBtn: HTMLButtonElement;
  directoryBodyEl: HTMLElement;
  directoryListEl: HTMLElement;
  loadMoreDirBtnEl: HTMLButtonElement;
  callbacks: DatingPanelCallbacks;
}): void {
  const {
    entries,
    hideDir,
    showPublicDirectory,
    directoryHasMore,
    directorySectionEl,
    directorySectionTitleEl,
    directoryToggleBtn,
    directoryBodyEl,
    directoryListEl,
    loadMoreDirBtnEl,
    callbacks,
  } = params;

  if (hideDir) {
    directorySectionEl.style.display = 'none';
    directoryListEl.innerHTML = '';
    loadMoreDirBtnEl.style.display = 'none';
    return;
  }

  directorySectionEl.style.display = 'flex';
  directorySectionTitleEl.textContent = t('explore.title');
  directoryToggleBtn.setAttribute('aria-expanded', showPublicDirectory ? 'true' : 'false');
  directoryToggleBtn.textContent = showPublicDirectory
    ? t('dating.peopleDirectoryHide')
    : t('dating.peopleDirectoryShow', { count: entries.length });

  directoryBodyEl.style.display = showPublicDirectory ? 'flex' : 'none';
  if (!showPublicDirectory) {
    loadMoreDirBtnEl.style.display = 'none';
    return;
  }

  directoryListEl.innerHTML = '';
  for (const entry of entries) {
    const rowBtn = document.createElement('button');
    rowBtn.type = 'button';
    rowBtn.className = 'ttm-directory-item';
    rowBtn.setAttribute('aria-label', t('explore.viewProfileAria', { name: entry.displayName }));
    rowBtn.addEventListener('click', () => {
      const safeDirPhoto = normalizeCandidatePhotoUrl(entry.photoUrl) ? entry.photoUrl : null;
      callbacks.onInspectDiscoveryItem?.({
        uid: entry.uid,
        talk2tmId: entry.talk2tmId,
        displayName: entry.displayName || t('connect.defaultContact'),
        username: entry.username,
        publicNote: entry.publicNote,
        photoUrl: safeDirPhoto,
        updatedAt: entry.updatedAt,
        source: 'people',
        directoryEntry: entry,
      });
    });

    const avatarPhoto = normalizeCandidatePhotoUrl(entry.photoUrl)
      ? (entry.photoUrl as string)
      : undefined;
    const avatarEl = createMonogramAvatar(entry.displayName, entry.uid, 'md', avatarPhoto);

    const metaEl = document.createElement('div');
    metaEl.className = 'ttm-directory-item-meta';

    const nameEl = document.createElement('div');
    nameEl.className = 'ttm-directory-item-name';
    nameEl.textContent = entry.displayName;
    metaEl.appendChild(nameEl);

    const subParts: string[] = [];
    if (entry.username) subParts.push(`@${entry.username}`);
    if (entry.publicNote) subParts.push(entry.publicNote);
    if (subParts.length > 0) {
      const subEl = document.createElement('div');
      subEl.className = 'ttm-directory-item-sub';
      subEl.textContent = subParts.join(' · ');
      metaEl.appendChild(subEl);
    }

    rowBtn.appendChild(avatarEl);
    rowBtn.appendChild(metaEl);
    directoryListEl.appendChild(rowBtn);
  }

  loadMoreDirBtnEl.style.display =
    directoryHasMore && callbacks.onLoadMoreDirectory ? 'inline-flex' : 'none';
}

export function renderDatingQualityChecklistDom(params: {
  qualityCardEl: HTMLElement;
  qualityTitleEl: HTMLElement;
  qualityScoreEl: HTMLElement;
  qualityProgressTrackEl: HTMLElement;
  qualityProgressBarEl: HTMLElement;
  qualityHintEl: HTMLElement;
  qualityListEl: HTMLElement;
  draftProfile: Partial<DatingProfile>;
  hasMicroIntro: boolean;
  microIntroAvailable: boolean;
  onFocusItem: (key: DatingProfileQualityKey) => void;
}): void {
  const {
    qualityCardEl,
    qualityTitleEl,
    qualityScoreEl,
    qualityProgressTrackEl,
    qualityProgressBarEl,
    qualityHintEl,
    qualityListEl,
    draftProfile,
    hasMicroIntro,
    microIntroAvailable,
    onFocusItem,
  } = params;

  const completeness = computeDatingProfileCompleteness(draftProfile, { hasMicroIntro });
  const isComplete = completeness.score >= 100;

  qualityCardEl.classList.toggle('is-complete', isComplete);
  qualityTitleEl.textContent = t('dating.qualityTitle');
  qualityScoreEl.textContent = t('dating.qualityScoreValue', { score: completeness.score });
  qualityProgressBarEl.style.width = `${completeness.score}%`;
  qualityProgressTrackEl.setAttribute('aria-valuenow', String(completeness.score));
  qualityHintEl.textContent = isComplete
    ? t('dating.qualityHintComplete')
    : t('dating.qualityHintIncomplete');

  const photoPending = draftProfile.photoStatus === 'pending' && Boolean(draftProfile.photoUrl);

  qualityListEl.innerHTML = '';
  for (const item of completeness.items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isMicroIntroUnavailable = item.key === 'micro_intro' && !item.done && !microIntroAvailable;
    btn.className = `ttm-dating-quality-item${item.done ? ' is-done' : ''}${
      isMicroIntroUnavailable ? ' is-unavailable' : ''
    }`;
    btn.disabled = item.done || isMicroIntroUnavailable;

    const checkEl = document.createElement('span');
    checkEl.className = 'ttm-dating-quality-check';
    checkEl.setAttribute('aria-hidden', 'true');
    checkEl.textContent = item.done ? '✓' : '○';

    const labelEl = document.createElement('span');
    labelEl.className = 'ttm-dating-quality-item-label';
    if (item.key === 'photo') {
      labelEl.textContent = photoPending
        ? t('dating.qualityItem.photoPending')
        : t('dating.qualityItem.photo');
    } else if (item.key === 'bio') {
      labelEl.textContent = t('dating.qualityItem.bio', {
        min: DATING_PROFILE_QUALITY_BIO_MIN_LENGTH,
      });
    } else if (item.key === 'interests') {
      labelEl.textContent = t('dating.qualityItem.interests', {
        target: DATING_PROFILE_QUALITY_INTERESTS_TARGET,
      });
    } else if (item.key === 'prompts') {
      labelEl.textContent = t('dating.qualityItem.prompts');
    } else {
      labelEl.textContent = t('dating.qualityItem.micro_intro');
    }

    btn.appendChild(checkEl);
    btn.appendChild(labelEl);

    if (!item.done) {
      const remainingPts = item.maxPoints - item.points;
      const ptsEl = document.createElement('span');
      ptsEl.className = 'ttm-dating-quality-item-pts';
      ptsEl.textContent = t('dating.qualityItemPoints', { points: remainingPts });
      btn.appendChild(ptsEl);
      if (!isMicroIntroUnavailable) {
        btn.addEventListener('click', () => onFocusItem(item.key));
      }
    }

    qualityListEl.appendChild(btn);
  }
}

export function renderDatingInterestsEditorDom(params: {
  interestsGridEl: HTMLElement | null;
  interestsCounterEl: HTMLElement | null;
  draftInterests: DatingInterestTag[];
  onToggle: (tag: DatingInterestTag, next: DatingInterestTag[]) => void;
}): void {
  const { interestsGridEl, interestsCounterEl, draftInterests, onToggle } = params;
  if (!interestsGridEl || !interestsCounterEl) return;
  const selectedSet = new Set(draftInterests);
  const atLimit = selectedSet.size >= DATING_MAX_INTERESTS;
  interestsCounterEl.textContent = t('dating.interestsCounter', {
    count: selectedSet.size,
    max: DATING_MAX_INTERESTS,
  });
  interestsGridEl.innerHTML = '';
  for (const tag of DATING_INTEREST_TAG_KEYS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isSelected = selectedSet.has(tag);
    btn.className = `ttm-dating-interest-chip${isSelected ? ' is-selected' : ''}`;
    btn.textContent = t(`dating.interestTag.${tag}`);
    btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    if (atLimit && !isSelected) btn.disabled = true;
    btn.addEventListener('click', () => {
      if (selectedSet.has(tag)) {
        onToggle(
          tag,
          draftInterests.filter((item) => item !== tag)
        );
      } else if (draftInterests.length < DATING_MAX_INTERESTS) {
        onToggle(tag, [...draftInterests, tag]);
      }
    });
    interestsGridEl.appendChild(btn);
  }
}

export function renderDatingMoodEditorDom(params: {
  moodGridEl: HTMLElement | null;
  selectedMood: DatingMoodTag | null;
  onSelect: (nextMood: DatingMoodTag | null) => void;
}): void {
  const { moodGridEl, selectedMood, onSelect } = params;
  if (!moodGridEl) return;
  moodGridEl.innerHTML = '';
  for (const tag of DATING_MOOD_TAG_KEYS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isSelected = selectedMood === tag;
    btn.className = `ttm-dating-mood-chip${isSelected ? ' is-selected' : ''}`;
    btn.textContent = t(`dating.moodTag.${tag}`);
    btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    btn.addEventListener('click', () => onSelect(isSelected ? null : tag));
    moodGridEl.appendChild(btn);
  }
}

export function renderDatingPromptsEditorDom(params: {
  promptsListEl: HTMLElement | null;
  promptsCounterEl: HTMLElement | null;
  promptAddBtn: HTMLButtonElement | null;
  draftPrompts: Array<{ questionId: DatingPromptQuestionId; answer: string }>;
  onChangeQuestion: (idx: number, nextQuestionId: DatingPromptQuestionId) => void;
  onRemove: (idx: number) => void;
  onInputAnswer: (idx: number, nextAnswer: string) => void;
}): void {
  const {
    promptsListEl,
    promptsCounterEl,
    promptAddBtn,
    draftPrompts,
    onChangeQuestion,
    onRemove,
    onInputAnswer,
  } = params;
  if (!promptsListEl || !promptsCounterEl || !promptAddBtn) return;
  promptsCounterEl.textContent = t('dating.interestsCounter', {
    count: draftPrompts.length,
    max: DATING_MAX_PROMPTS,
  });
  promptAddBtn.style.display = draftPrompts.length >= DATING_MAX_PROMPTS ? 'none' : 'inline-flex';
  promptsListEl.innerHTML = '';

  draftPrompts.forEach((entry, idx) => {
    const row = document.createElement('div');
    row.className = 'ttm-dating-prompt-row';

    const headRow = document.createElement('div');
    headRow.className = 'ttm-dating-prompt-row-head';

    const select = document.createElement('select');
    select.className = 'ttm-select';
    const otherUsed = new Set(draftPrompts.filter((_, i) => i !== idx).map((p) => p.questionId));
    for (const qId of DATING_PROMPT_QUESTION_IDS) {
      if (otherUsed.has(qId)) continue;
      const opt = document.createElement('option');
      opt.value = qId;
      opt.textContent = t(`dating.promptQuestion.${qId}`);
      opt.selected = qId === entry.questionId;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => onChangeQuestion(idx, select.value as DatingPromptQuestionId));

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'ttm-btn-mini';
    removeBtn.setAttribute('aria-label', t('dating.promptRemoveAria'));
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => onRemove(idx));

    headRow.appendChild(select);
    headRow.appendChild(removeBtn);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ttm-input';
    input.maxLength = DATING_PROMPT_ANSWER_MAX_LENGTH;
    input.placeholder = t('dating.promptAnswerPlaceholder');
    input.value = entry.answer;
    input.addEventListener('input', () => onInputAnswer(idx, input.value));

    row.appendChild(headRow);
    row.appendChild(input);
    promptsListEl.appendChild(row);
  });
}


