/**
 * Talk2TM — Edge Function de Descoberta por Proximidade Aproximada (FEAT-DAT-GEO-01)
 *
 * - Valida Firebase Auth ID Tokens (RS256) via JWKS oficial da Google e rejeita sessões anónimas.
 * - Nunca aceita nem persiste coordenadas GPS exatas (lat/lng) — apenas célula geohash grossa (4–5 chars).
 * - `sync-index` lê o perfil autoritativo `datingProfiles/{caller.uid}` no Firestore via credencial de serviço
 *   para impedir falsificação de idade, estado de suspensão, moderação da foto ou consentimento adulto.
 * - `discover` delega o ranking server-side à RPC Postgres `rank_dating_discovery_candidates` e devolve
 *   apenas `{ uid, proximityBand, rankScore, updatedAt }` (sem geohash, sem coordenadas, sem PII).
 * - `delete-index` remove exclusivamente a entrada de `caller.uid`.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'npm:jose@5';

const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const FIREBASE_JWKS = createRemoteJWKSet(FIREBASE_JWKS_URL);
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';

const MAX_BODY_BYTES = 16384;
const MAX_EXCLUDED_UIDS = 500;
const MAX_DISCOVERY_LIMIT = 50;

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,160}$/;
const VALID_COUNTRY_REGEX = /^[A-Z]{2}$/;
const VALID_COARSE_GEOHASH_REGEX = /^[0123456789bcdefghjkmnpqrstuvwxyz]{4,5}$/;
const VALID_GENDERS = new Set(['woman', 'man', 'non_binary']);
const VALID_SEEKING = new Set(['women', 'men', 'all']);
const VALID_INTENTS = new Set(['serious', 'meet_people', 'chat', 'unsure']);
const VALID_MOODS = new Set(['coffee_today', 'chat_only', 'walk', 'open_to_meet']);

const STATIC_ALLOWED_ORIGINS = new Set<string>([
  'https://talk2tm.web.app',
  'https://talk2tm.firebaseapp.com',
  'https://gen-lang-client-0618196986.web.app',
  'https://gen-lang-client-0618196986.firebaseapp.com',
  'https://talk2tm.onrender.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

function isAllowedOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  if (STATIC_ALLOWED_ORIGINS.has(origin)) return true;
  const extra = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return extra.includes(origin);
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '3600',
  };
  if (isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  origin: string | null
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function logSafeError(requestId: string, phase: string, err: unknown): void {
  const record = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const code = typeof record?.code === 'string' ? record.code.slice(0, 64) : 'UNKNOWN';
  const name = typeof record?.name === 'string' ? record.name.slice(0, 64) : 'Error';
  console.error('[dating-discovery]', JSON.stringify({ requestId, phase, code, name }));
}

async function verifyFirebaseAuthHeader(
  req: Request,
  projectId: string
): Promise<{ uid: string } | null> {
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      algorithms: ['RS256'],
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      clockTolerance: 30,
    });
    const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
    if (!uid || !VALID_UID_REGEX.test(uid)) return null;
    const firebaseClaim =
      payload.firebase && typeof payload.firebase === 'object'
        ? (payload.firebase as Record<string, unknown>)
        : null;
    if (firebaseClaim?.sign_in_provider === 'anonymous') return null;
    return { uid };
  } catch {
    return null;
  }
}

interface ServiceAccountConfig {
  clientEmail: string;
  privateKeyPem: string;
  projectId?: string;
}

function loadServiceAccountConfig(): ServiceAccountConfig | null {
  const raw = (
    Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON') ||
    Deno.env.get('FIREBASE_SERVICE_ACCOUNT') ||
    ''
  ).trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
    const privateKeyRaw = typeof parsed.private_key === 'string' ? parsed.private_key : '';
    const privateKeyPem = privateKeyRaw.replace(/\\n/g, '\n').trim();
    const projectId =
      typeof parsed.project_id === 'string' && parsed.project_id.trim()
        ? parsed.project_id.trim()
        : undefined;
    if (!clientEmail || !privateKeyPem.includes('BEGIN PRIVATE KEY')) return null;
    return { clientEmail, privateKeyPem, projectId };
  } catch {
    return null;
  }
}

let cachedAccessToken: { cacheKey: string; token: string; expiresAtMs: number } | null = null;

async function getGoogleAccessToken(sa: ServiceAccountConfig): Promise<string> {
  const nowMs = Date.now();
  const cacheKey = `${sa.clientEmail}:${FIRESTORE_SCOPE}`;
  if (
    cachedAccessToken &&
    cachedAccessToken.cacheKey === cacheKey &&
    cachedAccessToken.expiresAtMs - nowMs > 60_000
  ) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const cryptoKey = await importPKCS8(sa.privateKeyPem, 'RS256');
  const assertion = await new SignJWT({ scope: FIRESTORE_SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.clientEmail)
    .setAudience(GOOGLE_TOKEN_URL)
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + 3600)
    .sign(cryptoKey);

  const formBody = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });
  const tokenResp = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
  });
  if (!tokenResp.ok) throw new Error('oauth_token_exchange_failed');
  const tokenJson = (await tokenResp.json()) as { access_token?: unknown; expires_in?: unknown };
  const accessToken = typeof tokenJson.access_token === 'string' ? tokenJson.access_token.trim() : '';
  const expiresInSec =
    typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in)
      ? tokenJson.expires_in
      : 3600;
  if (!accessToken) throw new Error('oauth_access_token_missing');
  cachedAccessToken = {
    cacheKey,
    token: accessToken,
    expiresAtMs: nowMs + Math.max(120, expiresInSec) * 1000,
  };
  return accessToken;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreValue[] };
}

interface FirestoreProfileDoc {
  fields?: Record<string, FirestoreValue>;
}

function readStr(fields: Record<string, FirestoreValue>, key: string): string {
  const v = fields[key]?.stringValue;
  return typeof v === 'string' ? v.trim() : '';
}

function readBool(fields: Record<string, FirestoreValue>, key: string, fallback = false): boolean {
  const v = fields[key]?.booleanValue;
  return typeof v === 'boolean' ? v : fallback;
}

function readInt(fields: Record<string, FirestoreValue>, key: string, fallback = 0): number {
  const rawInt = fields[key]?.integerValue;
  if (typeof rawInt === 'string') {
    const n = Number.parseInt(rawInt, 10);
    if (Number.isFinite(n)) return n;
  }
  const rawDbl = fields[key]?.doubleValue;
  if (typeof rawDbl === 'number' && Number.isFinite(rawDbl)) {
    return Math.round(rawDbl);
  }
  return fallback;
}

function readTimestampIso(fields: Record<string, FirestoreValue>, key: string): string | null {
  const raw = fields[key]?.timestampValue || fields[key]?.stringValue || '';
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const parsed = Date.parse(raw.trim());
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function normalizeCityKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function normalizeCoarseGeohash(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  return VALID_COARSE_GEOHASH_REGEX.test(clean) ? clean : null;
}

function computeCompletenessFromFields(fields: Record<string, FirestoreValue>, hasApprovedPhoto: boolean): number {
  let score = 0;
  if (hasApprovedPhoto) score += 35;
  if (readStr(fields, 'bio').length >= 15) score += 20;
  const interestsLen = Array.isArray(fields.interests?.arrayValue?.values)
    ? fields.interests!.arrayValue!.values!.length
    : 0;
  if (interestsLen >= 1) score += 15;
  const promptsLen = Array.isArray(fields.prompts?.arrayValue?.values)
    ? fields.prompts!.arrayValue!.values!.length
    : 0;
  if (promptsLen >= 1) score += 15;
  return Math.min(100, score);
}

async function readDatingProfileDoc(
  projectId: string,
  uid: string,
  accessToken: string
): Promise<{ status: 'ok'; fields: Record<string, FirestoreValue> } | { status: 'not_found' } | { status: 'error' }> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/datingProfiles/${encodeURIComponent(uid)}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (resp.status === 404) return { status: 'not_found' };
  if (!resp.ok) return { status: 'error' };
  const doc = (await resp.json()) as FirestoreProfileDoc;
  if (!doc?.fields || typeof doc.fields !== 'object') return { status: 'not_found' };
  return { status: 'ok', fields: doc.fields };
}

function rejectsRawCoordinates(body: Record<string, unknown>): boolean {
  return (
    'lat' in body ||
    'lng' in body ||
    'lon' in body ||
    'latitude' in body ||
    'longitude' in body ||
    'coords' in body
  );
}

async function readJsonBodyBounded(req: Request): Promise<Record<string, unknown> | null> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const len = Number.parseInt(contentLengthHeader, 10);
    if (!Number.isFinite(len) || len > MAX_BODY_BYTES) return null;
  }
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX_BODY_BYTES) return null;
  if (buf.byteLength === 0) return {};
  try {
    const parsed = JSON.parse(new TextDecoder().decode(buf));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('origin');
  const requestId = crypto.randomUUID();

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'METHOD_NOT_ALLOWED' }, origin);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const sa = loadServiceAccountConfig();
  const firebaseProjectId = (
    Deno.env.get('FIREBASE_PROJECT_ID') ||
    sa?.projectId ||
    ''
  ).trim();

  if (!supabaseUrl || !serviceRoleKey || !firebaseProjectId) {
    return jsonResponse(503, { error: 'SERVICE_UNAVAILABLE' }, origin);
  }

  const caller = await verifyFirebaseAuthHeader(req, firebaseProjectId);
  if (!caller) {
    return jsonResponse(401, { error: 'UNAUTHORIZED' }, origin);
  }

  const body = await readJsonBodyBounded(req);
  if (!body) {
    return jsonResponse(400, { error: 'INVALID_BODY' }, origin);
  }
  if (rejectsRawCoordinates(body)) {
    return jsonResponse(400, { error: 'EXACT_COORDINATES_FORBIDDEN' }, origin);
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    if (action === 'delete-index') {
      const { error } = await supabaseAdmin
        .from('dating_discovery_index')
        .delete()
        .eq('uid', caller.uid);
      if (error) {
        logSafeError(requestId, 'delete_index', error);
        return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
      }
      return jsonResponse(200, { ok: true }, origin);
    }

    if (!sa) {
      return jsonResponse(503, { error: 'SERVICE_ACCOUNT_REQUIRED' }, origin);
    }

    const accessToken = await getGoogleAccessToken(sa);
    const profileRes = await readDatingProfileDoc(firebaseProjectId, caller.uid, accessToken);
    if (profileRes.status === 'error') {
      return jsonResponse(502, { error: 'PROFILE_LOOKUP_FAILED' }, origin);
    }

    if (action === 'sync-index') {
      if (profileRes.status === 'not_found') {
        await supabaseAdmin.from('dating_discovery_index').delete().eq('uid', caller.uid);
        return jsonResponse(200, { ok: true, indexed: false }, origin);
      }
      const f = profileRes.fields;
      const countryCode = readStr(f, 'countryCode').toUpperCase();
      const cityKey = normalizeCityKey(readStr(f, 'cityKey') || readStr(f, 'city'));
      const age = readInt(f, 'age', 0);
      const gender = readStr(f, 'gender');
      const seeking = readStr(f, 'seeking');
      const intent = readStr(f, 'intent');

      if (
        !VALID_COUNTRY_REGEX.test(countryCode) ||
        !cityKey ||
        age < 18 ||
        age > 100 ||
        !VALID_GENDERS.has(gender) ||
        !VALID_SEEKING.has(seeking) ||
        !VALID_INTENTS.has(intent)
      ) {
        return jsonResponse(400, { error: 'PROFILE_INCOMPLETE' }, origin);
      }

      if (body.geohash !== undefined && body.geohash !== null && body.geohash !== '') {
        if (!normalizeCoarseGeohash(body.geohash)) {
          return jsonResponse(400, { error: 'INVALID_GEOHASH' }, origin);
        }
      }
      const geohash5 = normalizeCoarseGeohash(body.geohash);

      const photoStatus = readStr(f, 'photoStatus');
      const photoUrl = readStr(f, 'photoUrl');
      const hasApprovedPhoto = Boolean(photoUrl) && photoStatus === 'approved';
      const hasBlurPreview = Boolean(readStr(f, 'photoBlurDataUrl'));
      const rawMood = readStr(f, 'moodTag');
      const moodExpiryIso = readTimestampIso(f, 'moodExpiresAt');
      const validMood =
        VALID_MOODS.has(rawMood) && moodExpiryIso ? rawMood : null;
      const profileUpdatedAt = readTimestampIso(f, 'updatedAt') || new Date().toISOString();

      const row = {
        uid: caller.uid,
        country_code: countryCode,
        city_key: cityKey,
        geohash5,
        age,
        gender,
        seeking,
        intent,
        has_approved_photo: hasApprovedPhoto,
        has_blur_preview: hasBlurPreview,
        completeness_score: computeCompletenessFromFields(f, hasApprovedPhoto),
        mood_tag: validMood,
        mood_expires_at: validMood ? moodExpiryIso : null,
        discoverable: readBool(f, 'discoverable', false),
        paused: readBool(f, 'paused', false),
        suspended: readBool(f, 'suspended', false),
        adult_confirmed: readBool(f, 'adultConfirmed', false),
        profile_updated_at: profileUpdatedAt,
        indexed_at: new Date().toISOString(),
      };

      const { error } = await supabaseAdmin
        .from('dating_discovery_index')
        .upsert(row, { onConflict: 'uid' });
      if (error) {
        logSafeError(requestId, 'upsert_index', error);
        return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
      }

      return jsonResponse(200, { ok: true, indexed: true, coarseCell: Boolean(geohash5) }, origin);
    }

    if (action === 'discover') {
      if (profileRes.status === 'not_found') {
        return jsonResponse(404, { error: 'PROFILE_NOT_FOUND' }, origin);
      }
      const f = profileRes.fields;
      if (readBool(f, 'suspended', false) || !readBool(f, 'adultConfirmed', false)) {
        return jsonResponse(403, { error: 'PROFILE_NOT_ELIGIBLE' }, origin);
      }

      const viewerGender = readStr(f, 'gender');
      const viewerAge = readInt(f, 'age', 25);
      const viewerCountry = readStr(f, 'countryCode').toUpperCase();
      const viewerCityKey = normalizeCityKey(readStr(f, 'cityKey') || readStr(f, 'city'));
      const viewerIntent = VALID_INTENTS.has(readStr(f, 'intent')) ? readStr(f, 'intent') : null;
      if (!VALID_GENDERS.has(viewerGender)) {
        return jsonResponse(400, { error: 'PROFILE_INCOMPLETE' }, origin);
      }

      const rawFilters =
        body.filters && typeof body.filters === 'object'
          ? (body.filters as Record<string, unknown>)
          : {};
      const minAge = Math.max(18, Math.min(100, Math.floor(Number(rawFilters.minAge) || 18)));
      const maxAge = Math.max(minAge, Math.min(100, Math.floor(Number(rawFilters.maxAge) || 100)));
      const seeking =
        typeof rawFilters.seeking === 'string' && VALID_SEEKING.has(rawFilters.seeking)
          ? rawFilters.seeking
          : 'all';
      const rawFilterCountry =
        typeof rawFilters.countryCode === 'string' ? rawFilters.countryCode.trim().toUpperCase() : '';
      const filterCountry = VALID_COUNTRY_REGEX.test(rawFilterCountry) ? rawFilterCountry : null;
      const filterCityKey =
        typeof rawFilters.city === 'string' ? normalizeCityKey(rawFilters.city) || null : null;

      if (body.geohash !== undefined && body.geohash !== null && body.geohash !== '') {
        if (!normalizeCoarseGeohash(body.geohash)) {
          return jsonResponse(400, { error: 'INVALID_GEOHASH' }, origin);
        }
      }
      const viewerGeohash = normalizeCoarseGeohash(body.geohash);

      const rawExcluded = Array.isArray(body.excludedUids) ? body.excludedUids : [];
      const excludedUids = Array.from(
        new Set(
          rawExcluded
            .filter((u): u is string => typeof u === 'string' && VALID_UID_REGEX.test(u.trim()))
            .map((u) => u.trim())
        )
      ).slice(0, MAX_EXCLUDED_UIDS);

      const limitRaw = Math.floor(Number(body.limit) || 25);
      const safeLimit = Math.max(1, Math.min(MAX_DISCOVERY_LIMIT, limitRaw));
      const allowWidening = body.allowWidening === true;

      const { data, error } = await supabaseAdmin.rpc('rank_dating_discovery_candidates', {
        p_viewer_uid: caller.uid,
        p_viewer_gender: viewerGender,
        p_viewer_age: viewerAge,
        p_viewer_country_code: VALID_COUNTRY_REGEX.test(viewerCountry) ? viewerCountry : null,
        p_viewer_city_key: viewerCityKey || null,
        p_viewer_geohash: viewerGeohash,
        p_viewer_intent: viewerIntent,
        p_filter_min_age: minAge,
        p_filter_max_age: maxAge,
        p_filter_seeking: seeking,
        p_filter_country_code: filterCountry,
        p_filter_city_key: filterCityKey,
        p_excluded_uids: excludedUids,
        p_allow_widening: allowWidening,
        p_limit: safeLimit,
      });

      if (error) {
        logSafeError(requestId, 'discover_rpc', error);
        return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
      }

      const rows = Array.isArray(data) ? data : [];
      const items = rows
        .filter((r) => r && typeof r.uid === 'string' && VALID_UID_REGEX.test(r.uid))
        .map((r) => ({
          uid: String(r.uid),
          proximityBand:
            typeof r.proximity_band === 'string' ? r.proximity_band : 'global',
          rankScore: typeof r.rank_score === 'number' ? r.rank_score : 0,
          updatedAt:
            typeof r.profile_updated_at === 'string' ? r.profile_updated_at : undefined,
        }));

      return jsonResponse(
        200,
        {
          source: 'supabase_geo',
          items,
          totalReturned: items.length,
        },
        origin
      );
    }

    return jsonResponse(400, { error: 'UNKNOWN_ACTION' }, origin);
  } catch (err) {
    logSafeError(requestId, action || 'dispatch', err);
    return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
  }
});
