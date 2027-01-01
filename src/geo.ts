/**
 * Talk2TM — Proximidade Aproximada (Geohash grosso) & Ranking Server-Side (FEAT-DAT-GEO-01)
 *
 * - Codifica coordenadas APENAS em células geohash grossas (4–5 chars ≈ 4.9 km – 39 km).
 * - Nunca persiste nem transmite latitude/longitude exatas.
 * - Comunica com a Edge Function Supabase `dating-discovery` via Bearer ID Token Firebase,
 *   com timeout curto e fallback transparente para o fluxo local/Firestore.
 */

import { DatingDiscoveryFilters, DatingProximityBand } from './types';
import { getFirebaseAuth } from './firebase/firestore';

const GEOHASH_BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
const VALID_COARSE_GEOHASH_REGEX = /^[0123456789bcdefghjkmnpqrstuvwxyz]{4,5}$/;
const COARSE_GEOHASH_KEY_PREFIX = 'talk2tm_geo_cell_v1_';
const DEFAULT_GEO_TIMEOUT_MS = 4500;

export const GEO_MIN_PRECISION = 4;
export const GEO_MAX_PRECISION = 5;

const memoryGeoCells = new Map<string, string>();

export function isValidCoarseGeohash(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return VALID_COARSE_GEOHASH_REGEX.test(value.trim().toLowerCase());
}

/**
 * Converte coordenadas em célula geohash grossa (precisão estritamente limitada a 4..5 chars).
 * As coordenadas exatas são imediatamente descartadas após gerar o prefixo.
 */
export function encodeCoarseGeohash(
  latitude: number,
  longitude: number,
  precision = GEO_MAX_PRECISION
): string {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error('geo/invalid-coordinates');
  }
  const safePrecision = Math.max(
    GEO_MIN_PRECISION,
    Math.min(GEO_MAX_PRECISION, Math.floor(precision))
  );

  let latMin = -90.0;
  let latMax = 90.0;
  let lonMin = -180.0;
  let lonMax = 180.0;
  let isEven = true;
  let bit = 0;
  let ch = 0;
  let hash = '';

  while (hash.length < safePrecision) {
    if (isEven) {
      const mid = (lonMin + lonMax) / 2;
      if (longitude >= mid) {
        ch = (ch << 1) | 1;
        lonMin = mid;
      } else {
        ch = ch << 1;
        lonMax = mid;
      }
    } else {
      const mid = (latMin + latMax) / 2;
      if (latitude >= mid) {
        ch = (ch << 1) | 1;
        latMin = mid;
      } else {
        ch = ch << 1;
        latMax = mid;
      }
    }
    isEven = !isEven;
    bit++;
    if (bit === 5) {
      hash += GEOHASH_BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }

  return hash;
}

/**
 * Compara duas células grossas sem revelar distância exata (anti-trilateração).
 */
export function computeGeohashProximityBand(
  viewerGeohash?: string | null,
  candidateGeohash?: string | null
): 'nearby' | 'metro' | 'region' | null {
  if (!isValidCoarseGeohash(viewerGeohash) || !isValidCoarseGeohash(candidateGeohash)) {
    return null;
  }
  const v = viewerGeohash.trim().toLowerCase();
  const c = candidateGeohash.trim().toLowerCase();
  if (v.length === 5 && c.length === 5 && v === c) return 'nearby';
  if (v.slice(0, 4) === c.slice(0, 4)) return 'metro';
  if (v.slice(0, 3) === c.slice(0, 3)) return 'region';
  return null;
}

function normalizeEndpointUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !isLocal) return '';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function readPublicEnvVar(name: string): string {
  if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
    const val = String((import.meta as any).env[name] || '').trim();
    if (val) return val;
  }
  if (typeof process !== 'undefined' && process.env) {
    return String(process.env[name] || '').trim();
  }
  return '';
}

export function getDatingDiscoveryEndpoint(override?: string | null): string {
  if (typeof override === 'string') {
    const trimmed = override.trim();
    return trimmed ? normalizeEndpointUrl(trimmed) : '';
  }
  const explicit = readPublicEnvVar('VITE_DATING_DISCOVERY_ENDPOINT');
  if (explicit) {
    return normalizeEndpointUrl(explicit);
  }
  const photoEndpoint = readPublicEnvVar('VITE_PHOTO_STORAGE_ENDPOINT');
  if (photoEndpoint) {
    try {
      const parsed = new URL(photoEndpoint);
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (parsed.hostname.endsWith('.supabase.co') && (parsed.protocol === 'https:' || isLocal)) {
        return `${parsed.origin}/functions/v1/dating-discovery`;
      }
    } catch {
      // Sem endpoint configurado: fallback Firestore automático
    }
  }
  return '';
}

export function saveLocalCoarseGeohash(uid: string, geohash: string): boolean {
  if (!uid || !isValidCoarseGeohash(geohash)) return false;
  const clean = geohash.trim().toLowerCase();
  memoryGeoCells.set(uid, clean);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${COARSE_GEOHASH_KEY_PREFIX}${uid}`, clean);
    }
  } catch {
    // Fallback em memória
  }
  return true;
}

export function loadLocalCoarseGeohash(uid: string): string | null {
  if (!uid) return null;
  const mem = memoryGeoCells.get(uid);
  if (mem && isValidCoarseGeohash(mem)) return mem;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${COARSE_GEOHASH_KEY_PREFIX}${uid}`);
      if (raw && isValidCoarseGeohash(raw)) {
        const clean = raw.trim().toLowerCase();
        memoryGeoCells.set(uid, clean);
        return clean;
      }
    }
  } catch {
    // Ignora erro de storage
  }
  return null;
}

export function clearLocalCoarseGeohash(uid: string): void {
  if (!uid) return;
  memoryGeoCells.delete(uid);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${COARSE_GEOHASH_KEY_PREFIX}${uid}`);
    }
  } catch {
    // Ignora erro de storage
  }
}

export interface RankedGeoCandidateItem {
  uid: string;
  proximityBand: DatingProximityBand;
  rankScore: number;
  updatedAt?: string;
}

async function getBearerToken(): Promise<string | null> {
  try {
    const auth = getFirebaseAuth();
    const user = auth?.currentUser;
    if (!user || user.isAnonymous) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export async function syncDatingDiscoveryIndex(params: {
  uid: string;
  geohash?: string | null;
  endpointOverride?: string | null;
  idTokenOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const endpoint = getDatingDiscoveryEndpoint(params.endpointOverride);
  if (!endpoint || !params.uid) return false;
  const token = params.idTokenOverride ?? (await getBearerToken());
  if (!token) return false;
  const cell = params.geohash ?? loadLocalCoarseGeohash(params.uid);
  const fetchFn = params.fetchImpl ?? fetch;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), DEFAULT_GEO_TIMEOUT_MS) : null;
  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'sync-index',
        geohash: cell && isValidCoarseGeohash(cell) ? cell.trim().toLowerCase() : null,
      }),
      signal: controller?.signal,
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function deleteDatingDiscoveryIndex(params: {
  endpointOverride?: string | null;
  idTokenOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const endpoint = getDatingDiscoveryEndpoint(params.endpointOverride);
  if (!endpoint) return false;
  const token = params.idTokenOverride ?? (await getBearerToken());
  if (!token) return false;
  const fetchFn = params.fetchImpl ?? fetch;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), DEFAULT_GEO_TIMEOUT_MS) : null;
  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'delete-index' }),
      signal: controller?.signal,
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const VALID_BANDS = new Set<DatingProximityBand>([
  'nearby',
  'metro',
  'region',
  'same_city',
  'same_country',
  'global',
]);

export async function discoverRankedUidsViaSupabase(params: {
  viewerUid: string;
  filters: DatingDiscoveryFilters;
  excludedUids: string[];
  allowWidening: boolean;
  limit: number;
  geohash?: string | null;
  endpointOverride?: string | null;
  idTokenOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<RankedGeoCandidateItem[] | null> {
  const endpoint = getDatingDiscoveryEndpoint(params.endpointOverride);
  if (!endpoint || !params.viewerUid) return null;
  const token = params.idTokenOverride ?? (await getBearerToken());
  if (!token) return null;
  const cell = params.geohash ?? loadLocalCoarseGeohash(params.viewerUid);
  const fetchFn = params.fetchImpl ?? fetch;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), DEFAULT_GEO_TIMEOUT_MS) : null;
  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'discover',
        filters: params.filters,
        excludedUids: params.excludedUids.slice(0, 500),
        allowWidening: params.allowWidening,
        limit: Math.max(1, Math.min(50, Math.floor(params.limit || 25))),
        geohash: cell && isValidCoarseGeohash(cell) ? cell.trim().toLowerCase() : null,
      }),
      signal: controller?.signal,
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { source?: unknown; items?: unknown };
    if (json?.source !== 'supabase_geo' || !Array.isArray(json.items)) return null;
    return json.items
      .filter(
        (item): item is { uid: string; proximityBand?: string; rankScore?: number; updatedAt?: string } =>
          Boolean(item && typeof item === 'object' && typeof (item as any).uid === 'string')
      )
      .map((item) => ({
        uid: item.uid,
        proximityBand: VALID_BANDS.has(item.proximityBand as DatingProximityBand)
          ? (item.proximityBand as DatingProximityBand)
          : 'global',
        rankScore: typeof item.rankScore === 'number' && Number.isFinite(item.rankScore) ? item.rankScore : 0,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
      }));
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
