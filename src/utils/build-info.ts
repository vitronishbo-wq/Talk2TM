export const SW_BUILD_TOKEN = '__TTM_BUILD_ID__';
export const RELOAD_DRAFT_STORAGE_KEY = 'talk2tm_reload_draft_v1';

declare const __APP_BUILD_ID__: string | undefined;

export interface ReloadDraftPayload {
  channelId: string;
  uid: string;
  text: string;
  updatedAt: string;
}

export function getActiveBuildVersion(): string {
  try {
    if (typeof __APP_BUILD_ID__ !== 'undefined' && typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()) {
      return __APP_BUILD_ID__.trim();
    }
  } catch {
    // Fallback fora do bundle Vite (ex.: testes tsx)
  }
  return 'dev-local';
}

export function sanitizeBuildId(rawBuildId: string): string {
  const clean = String(rawBuildId || '').trim().replace(/[^a-zA-Z0-9._-]/g, '');
  return clean || 'dev-local';
}

export function applySwBuildStamp(swTemplate: string, buildId: string): string {
  const safeId = sanitizeBuildId(buildId);
  return swTemplate.split(SW_BUILD_TOKEN).join(safeId);
}

function getDefaultSessionStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage;
    }
  } catch {
    // Storage indisponível (modo restrito/SSR)
  }
  return null;
}

export function saveReloadDraft(
  draft: { channelId: string; uid: string; text: string; updatedAt?: string },
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = getDefaultSessionStorage()
): void {
  if (!storage) return;
  const channelId = (draft.channelId || '').trim();
  const uid = (draft.uid || '').trim();
  const text = typeof draft.text === 'string' ? draft.text : '';
  if (!channelId || !uid || !text.trim()) {
    try {
      storage.removeItem(RELOAD_DRAFT_STORAGE_KEY);
    } catch {
      // ignora erro de quota/storage
    }
    return;
  }
  const payload: ReloadDraftPayload = {
    channelId,
    uid,
    text: text.slice(0, 2000),
    updatedAt: draft.updatedAt || new Date().toISOString(),
  };
  try {
    storage.setItem(RELOAD_DRAFT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignora erro de storage
  }
}

export function loadReloadDraft(
  channelId: string,
  uid: string,
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null = getDefaultSessionStorage()
): string | null {
  if (!storage || !channelId || !uid) return null;
  try {
    const raw = storage.getItem(RELOAD_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReloadDraftPayload> | null;
    if (!parsed || parsed.channelId !== channelId || parsed.uid !== uid || typeof parsed.text !== 'string') {
      return null;
    }
    return parsed.text;
  } catch {
    return null;
  }
}

export function clearReloadDraft(
  storage: Pick<Storage, 'removeItem'> | null = getDefaultSessionStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(RELOAD_DRAFT_STORAGE_KEY);
  } catch {
    // ignora erro de storage
  }
}
