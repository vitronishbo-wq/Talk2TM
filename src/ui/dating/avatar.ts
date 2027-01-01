import { t } from '../../i18n';

export function computeMonogramInitials(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function computeAvatarToneIndex(seed: string): number {
  let sum = 0;
  for (let i = 0; i < seed.length; i++) {
    sum = (sum + seed.charCodeAt(i) * (i + 1)) % 997;
  }
  return sum % 5;
}

export function createMonogramAvatar(
  name: string,
  seed: string,
  size: 'sm' | 'md' | 'lg' | 'xl' = 'md',
  photoUrl?: string
): HTMLElement {
  const tone = computeAvatarToneIndex(seed || name || 'talk2tm');
  const el = document.createElement('div');
  el.className = `ttm-avatar-circle ttm-avatar-${size} ttm-tone-${tone}`;

  const initialsSpan = document.createElement('span');
  initialsSpan.className = 'ttm-avatar-initials';
  initialsSpan.textContent = computeMonogramInitials(name);
  el.appendChild(initialsSpan);

  const isAllowedPhotoUrl = Boolean(
    photoUrl &&
      (/^https:\/\//i.test(photoUrl) ||
        /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/i.test(photoUrl))
  );
  if (isAllowedPhotoUrl && photoUrl) {
    const img = document.createElement('img');
    img.className = 'ttm-avatar-img';
    img.src = photoUrl;
    img.alt = name || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      img.remove();
    });
    el.appendChild(img);
  }

  return el;
}

export function buildVerifiedPresenceBadge(mutualCount: number): HTMLElement {
  const badge = document.createElement('span');
  badge.className = 'ttm-verified-presence-badge';
  badge.title = t('activities.verifiedPresenceCount', { count: mutualCount });
  badge.innerHTML =
    '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>';
  const label = document.createElement('span');
  label.textContent = t('activities.verifiedPresenceBadge');
  badge.appendChild(label);
  return badge;
}
