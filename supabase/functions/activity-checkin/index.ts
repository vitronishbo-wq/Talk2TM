/**
 * Talk2TM — Edge Function de Prova Criptográfica de Check-in (SEC-001-F07)
 *
 * - Valida Firebase Auth ID Tokens (RS256) contra o JWKS oficial da Google e rejeita sessões anónimas.
 * - Aplica rate limit persistente por (uid, activityId) em Postgres (RLS + service_role).
 * - Lê e atualiza `activities/{activityId}` via Firestore REST API usando credencial de serviço
 *   (FIREBASE_SERVICE_ACCOUNT_JSON nos Secrets do servidor — zero segredos no cliente).
 * - Reproduz o hash exato `talk2tm:activity-checkin:v1:<activityId>:<normalizedCode>` (SHA-256 hex)
 *   e compara em tempo constante contra `checkIn.codeHash`.
 * - Escreve `checkIn.verifiedBy` e `updatedAt` (e promove `status: 'completed'` atomicamente
 *   quando >= 2 participantes distintos e válidos concluem o check-in) com pré-condição
 *   `currentDocument.updateTime`.
 * - Nunca regista códigos em claro, tokens ou segredos e nunca expõe detalhes internos ao cliente.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'npm:jose@5';

const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const FIREBASE_JWKS = createRemoteJWKSet(FIREBASE_JWKS_URL);
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';

const CHECKIN_WINDOW_BEFORE_MS = 15 * 60_000;
const RATE_LIMIT_WINDOW_SECONDS = 900;
const RATE_LIMIT_SOFT_LOCK_ATTEMPTS = 5;
const RATE_LIMIT_SOFT_LOCK_SECONDS = 60;
const RATE_LIMIT_HARD_LOCK_ATTEMPTS = 8;
const RATE_LIMIT_HARD_LOCK_SECONDS = 300;
const MAX_BODY_BYTES = 2048;
const MAX_CODE_RAW_LENGTH = 64;
const MIN_NORMALIZED_CODE_LENGTH = 6;
const MAX_NORMALIZED_CODE_LENGTH = 32;
const MAX_CONCURRENCY_RETRIES = 2;

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,160}$/;
const VALID_ACTIVITY_ID_REGEX = /^[a-zA-Z0-9_-]{4,160}$/;
const VALID_HEX_64_REGEX = /^[a-f0-9]{64}$/;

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
  if (extra.includes(origin)) return true;

  return false;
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
  origin: string | null,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(origin),
      ...(extraHeaders || {}),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function normalizeCheckInCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function computeActivityCheckInHash(activityId: string, normalizedCode: string): Promise<string> {
  const payload = `talk2tm:activity-checkin:v1:${activityId}:${normalizedCode}`;
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface VerifiedFirebaseUser {
  uid: string;
}

async function verifyFirebaseAuthHeader(
  req: Request,
  projectId: string
): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return null;
  }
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
    if (!uid || !VALID_UID_REGEX.test(uid)) {
      return null;
    }
    const firebaseClaim =
      payload.firebase && typeof payload.firebase === 'object'
        ? (payload.firebase as Record<string, unknown>)
        : null;
    if (firebaseClaim?.sign_in_provider === 'anonymous') {
      return null;
    }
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

    if (!clientEmail || !privateKeyPem.includes('BEGIN PRIVATE KEY')) {
      return null;
    }
    return { clientEmail, privateKeyPem, projectId };
  } catch {
    return null;
  }
}

let cachedAccessToken: {
  cacheKey: string;
  token: string;
  expiresAtMs: number;
} | null = null;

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

  if (!tokenResp.ok) {
    throw new Error('oauth_token_exchange_failed');
  }

  const tokenJson = (await tokenResp.json()) as { access_token?: unknown; expires_in?: unknown };
  const accessToken = typeof tokenJson.access_token === 'string' ? tokenJson.access_token.trim() : '';
  const expiresInSec =
    typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in)
      ? tokenJson.expires_in
      : 3600;

  if (!accessToken) {
    throw new Error('oauth_access_token_missing');
  }

  cachedAccessToken = {
    cacheKey,
    token: accessToken,
    expiresAtMs: nowMs + Math.max(120, expiresInSec) * 1000,
  };
  return accessToken;
}

interface FirestoreValue {
  stringValue?: string;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreActivityDoc {
  updateTime?: string;
  fields?: Record<string, FirestoreValue>;
}

function parseStringArray(val: FirestoreValue | undefined): string[] {
  const values = val?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values
    .map((item) => (typeof item?.stringValue === 'string' ? item.stringValue.trim() : ''))
    .filter(Boolean);
}

function parseTimestampMs(val: FirestoreValue | undefined): number {
  const raw = typeof val?.timestampValue === 'string' ? val.timestampValue.trim() : '';
  if (!raw) return Number.NaN;
  return Date.parse(raw);
}

function buildActivityDocUrl(projectId: string, activityId: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/activities/${encodeURIComponent(activityId)}`;
}

async function readActivityDoc(
  projectId: string,
  activityId: string,
  accessToken: string
): Promise<{ status: 'ok'; doc: FirestoreActivityDoc } | { status: 'not_found' } | { status: 'error' }> {
  const resp = await fetch(buildActivityDocUrl(projectId, activityId), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (resp.status === 404) {
    return { status: 'not_found' };
  }
  if (!resp.ok) {
    return { status: 'error' };
  }
  const doc = (await resp.json()) as FirestoreActivityDoc;
  return { status: 'ok', doc };
}

async function patchActivityVerifiedBy(
  projectId: string,
  activityId: string,
  accessToken: string,
  nextVerifiedBy: string[],
  expectedUpdateTime: string,
  nextStatus?: 'completed'
): Promise<'ok' | 'conflict' | 'error'> {
  const url = new URL(buildActivityDocUrl(projectId, activityId));
  url.searchParams.append('updateMask.fieldPaths', 'checkIn.verifiedBy');
  url.searchParams.append('updateMask.fieldPaths', 'updatedAt');
  if (nextStatus === 'completed') {
    url.searchParams.append('updateMask.fieldPaths', 'status');
  }
  url.searchParams.set('currentDocument.updateTime', expectedUpdateTime);

  const fields: Record<string, FirestoreValue> = {
    checkIn: {
      mapValue: {
        fields: {
          verifiedBy: {
            arrayValue: {
              values: nextVerifiedBy.map((uid) => ({ stringValue: uid })),
            },
          },
        },
      },
    },
    updatedAt: {
      timestampValue: new Date().toISOString(),
    },
  };
  if (nextStatus === 'completed') {
    fields.status = { stringValue: 'completed' };
  }

  const body = { fields };

  const resp = await fetch(url.toString(), {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (resp.ok) return 'ok';
  if (resp.status === 409 || resp.status === 412) {
    return 'conflict';
  }
  if (resp.status === 400) {
    const errBody = (await resp.json().catch(() => null)) as {
      error?: { status?: unknown };
    } | null;
    const errStatus = typeof errBody?.error?.status === 'string' ? errBody.error.status : '';
    if (errStatus === 'FAILED_PRECONDITION' || errStatus === 'ABORTED') {
      return 'conflict';
    }
    return 'error';
  }
  return 'error';
}

interface FailureRecordResult {
  retryAfterSec: number;
}

async function recordFailure(
  supabaseAdmin: ReturnType<typeof createClient>,
  uid: string,
  activityId: string
): Promise<FailureRecordResult | null> {
  const { data, error } = await supabaseAdmin.rpc('record_activity_checkin_failure', {
    p_uid: uid,
    p_activity_id: activityId,
    p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
    p_soft_lock_attempts: RATE_LIMIT_SOFT_LOCK_ATTEMPTS,
    p_soft_lock_seconds: RATE_LIMIT_SOFT_LOCK_SECONDS,
    p_hard_lock_attempts: RATE_LIMIT_HARD_LOCK_ATTEMPTS,
    p_hard_lock_seconds: RATE_LIMIT_HARD_LOCK_SECONDS,
  });

  if (error) {
    return null;
  }

  const row = Array.isArray(data) ? data[0] : data;
  const retryAfterSec =
    row && typeof row.retry_after_sec === 'number' && Number.isFinite(row.retry_after_sec)
      ? Math.max(0, Math.floor(row.retry_after_sec))
      : 0;
  return { retryAfterSec };
}

const SAFE_ERROR_CODE_REGEX = /^[A-Za-z0-9_.:-]{1,64}$/;
const ALLOWED_ERROR_NAMES = new Set<string>([
  'Error',
  'TypeError',
  'SyntaxError',
  'RangeError',
  'ReferenceError',
  'URIError',
  'AbortError',
  'TimeoutError',
  'DOMException',
  'PostgrestError',
  'AuthError',
  'JOSEError',
  'JWTExpired',
  'JWTInvalid',
  'JWSSignatureVerificationFailed',
]);

interface RequestTraceContext {
  requestId: string;
  phase: string;
}

function extractSafeErrorName(err: unknown): string {
  if (err instanceof Error && ALLOWED_ERROR_NAMES.has(err.name)) {
    return err.name;
  }
  return 'UnknownError';
}

function extractSafeErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const rawCode = (err as { code?: unknown }).code;
    if (typeof rawCode === 'string' && SAFE_ERROR_CODE_REGEX.test(rawCode)) {
      return rawCode;
    }
    if (typeof rawCode === 'number' && Number.isFinite(rawCode)) {
      return String(rawCode);
    }
  }
  return 'INTERNAL_ERROR';
}

async function resetAttempts(
  supabaseAdmin: ReturnType<typeof createClient>,
  uid: string,
  activityId: string,
  ctx?: RequestTraceContext
): Promise<void> {
  try {
    const { error } = await supabaseAdmin.rpc('reset_activity_checkin_attempts', {
      p_uid: uid,
      p_activity_id: activityId,
    });
    if (error) {
      console.warn('[activity-checkin] reset_attempts_failed', {
        requestId: ctx?.requestId || 'unknown',
        phase: 'rate_limit_reset',
        code: typeof error.code === 'string' && SAFE_ERROR_CODE_REGEX.test(error.code) ? error.code : 'unknown',
      });
    }
  } catch (err) {
    console.warn('[activity-checkin] reset_attempts_exception', {
      requestId: ctx?.requestId || 'unknown',
      phase: 'rate_limit_reset',
      code: extractSafeErrorCode(err),
      name: extractSafeErrorName(err),
    });
  }
}

async function handleRequest(
  req: Request,
  origin: string | null,
  ctx: RequestTraceContext
): Promise<Response> {
  ctx.phase = 'preflight';
  if (req.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin(origin)) {
      return new Response(null, { status: 403 });
    }
    return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
  }

  if (origin && !isAllowedOrigin(origin)) {
    return jsonResponse(403, { ok: false, code: 'ORIGIN_NOT_ALLOWED' }, origin);
  }

  if (req.method !== 'POST') {
    return jsonResponse(405, { ok: false, code: 'METHOD_NOT_ALLOWED' }, origin);
  }

  ctx.phase = 'config';
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const serviceAccount = loadServiceAccountConfig();
  const firebaseProjectId = (
    Deno.env.get('FIREBASE_PROJECT_ID') ||
    serviceAccount?.projectId ||
    'gen-lang-client-0618196986'
  ).trim();

  if (!supabaseUrl || !serviceRoleKey || !serviceAccount) {
    return jsonResponse(503, { ok: false, code: 'CHECKIN_BACKEND_NOT_CONFIGURED' }, origin);
  }

  ctx.phase = 'auth';
  const verifiedUser = await verifyFirebaseAuthHeader(req, firebaseProjectId);
  if (!verifiedUser) {
    return jsonResponse(401, { ok: false, code: 'AUTH_REQUIRED' }, origin);
  }

  ctx.phase = 'parse_body';
  const contentLengthRaw = req.headers.get('content-length');
  if (contentLengthRaw) {
    const contentLength = Number.parseInt(contentLengthRaw, 10);
    if (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > MAX_BODY_BYTES) {
      return jsonResponse(400, { ok: false, code: 'INVALID_REQUEST' }, origin);
    }
  }

  let rawBody = '';
  try {
    rawBody = await req.text();
  } catch {
    return jsonResponse(400, { ok: false, code: 'INVALID_REQUEST' }, origin);
  }
  if (!rawBody || new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse(400, { ok: false, code: 'INVALID_REQUEST' }, origin);
  }

  let parsedBody: Record<string, unknown>;
  try {
    const json = JSON.parse(rawBody);
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      return jsonResponse(400, { ok: false, code: 'INVALID_REQUEST' }, origin);
    }
    parsedBody = json as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { ok: false, code: 'INVALID_REQUEST' }, origin);
  }

  const activityId = typeof parsedBody.activityId === 'string' ? parsedBody.activityId.trim() : '';
  const rawCode = typeof parsedBody.code === 'string' ? parsedBody.code : '';
  if (!VALID_ACTIVITY_ID_REGEX.test(activityId) || rawCode.length === 0 || rawCode.length > MAX_CODE_RAW_LENGTH) {
    return jsonResponse(400, { ok: false, code: 'INVALID_REQUEST' }, origin);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Verifica bloqueio persistente por (uid, activityId) antes de qualquer consulta ao Firestore.
  ctx.phase = 'rate_limit_read';
  const { data: attemptRow, error: attemptReadErr } = await supabaseAdmin
    .from('activity_checkin_attempts')
    .select('locked_until')
    .eq('uid', verifiedUser.uid)
    .eq('activity_id', activityId)
    .maybeSingle();

  if (attemptReadErr) {
    return jsonResponse(503, { ok: false, code: 'RATE_LIMIT_UNAVAILABLE' }, origin);
  }

  if (attemptRow && typeof attemptRow.locked_until === 'string') {
    const lockedUntilMs = Date.parse(attemptRow.locked_until);
    if (Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now()) {
      const retryAfterSec = Math.max(1, Math.ceil((lockedUntilMs - Date.now()) / 1000));
      return jsonResponse(
        429,
        { ok: false, code: 'CHECKIN_COOLDOWN', retryAfterSec },
        origin,
        { 'Retry-After': String(retryAfterSec) }
      );
    }
  }

  // 2. Valida formato do código normalizado (tentativas inválidas contam para o rate limit).
  ctx.phase = 'code_validate';
  const normalizedCode = normalizeCheckInCode(rawCode);
  if (
    normalizedCode.length < MIN_NORMALIZED_CODE_LENGTH ||
    normalizedCode.length > MAX_NORMALIZED_CODE_LENGTH
  ) {
    ctx.phase = 'rate_limit_record';
    const fail = await recordFailure(supabaseAdmin, verifiedUser.uid, activityId);
    if (!fail) {
      return jsonResponse(503, { ok: false, code: 'RATE_LIMIT_UNAVAILABLE' }, origin);
    }
    if (fail.retryAfterSec > 0) {
      return jsonResponse(
        429,
        { ok: false, code: 'CHECKIN_COOLDOWN', retryAfterSec: fail.retryAfterSec },
        origin,
        { 'Retry-After': String(fail.retryAfterSec) }
      );
    }
    return jsonResponse(400, { ok: false, code: 'CHECKIN_INVALID_CODE' }, origin);
  }

  ctx.phase = 'google_token';
  let accessToken: string;
  try {
    accessToken = await getGoogleAccessToken(serviceAccount);
  } catch {
    return jsonResponse(503, { ok: false, code: 'CHECKIN_BACKEND_NOT_CONFIGURED' }, origin);
  }

  ctx.phase = 'hash_compute';
  const candidateHash = await computeActivityCheckInHash(activityId, normalizedCode);

  for (let attempt = 0; attempt < MAX_CONCURRENCY_RETRIES; attempt++) {
    ctx.phase = 'firestore_read';
    const docResult = await readActivityDoc(firebaseProjectId, activityId, accessToken);
    if (docResult.status === 'not_found') {
      return jsonResponse(404, { ok: false, code: 'NOT_FOUND' }, origin);
    }
    if (docResult.status === 'error') {
      return jsonResponse(502, { ok: false, code: 'BACKEND_ERROR' }, origin);
    }

    const fields = docResult.doc.fields || {};
    const updateTime = typeof docResult.doc.updateTime === 'string' ? docResult.doc.updateTime : '';
    const participantIds = parseStringArray(fields.participantIds);
    if (!participantIds.includes(verifiedUser.uid)) {
      return jsonResponse(403, { ok: false, code: 'NOT_PARTICIPANT' }, origin);
    }

    const participantSet = new Set(participantIds);
    const checkInFields = fields.checkIn?.mapValue?.fields || {};
    const storedCodeHash =
      typeof checkInFields.codeHash?.stringValue === 'string'
        ? checkInFields.codeHash.stringValue.trim().toLowerCase()
        : '';
    const currentVerifiedBy = parseStringArray(checkInFields.verifiedBy);
    const distinctCurrentVerifiedCount = new Set(
      currentVerifiedBy.filter((uid) => participantSet.has(uid))
    ).size;

    const status = typeof fields.status?.stringValue === 'string' ? fields.status.stringValue : '';
    const isAutoCompleted = status === 'completed' && distinctCurrentVerifiedCount >= 2;
    if (status !== 'confirmed' && !isAutoCompleted) {
      return jsonResponse(409, { ok: false, code: 'NOT_CONFIRMED' }, origin);
    }

    const scheduledAtMs = parseTimestampMs(fields.scheduledAt);
    const expiresAtMs = parseTimestampMs(fields.expiresAt);
    const nowMs = Date.now();
    if (
      !Number.isFinite(scheduledAtMs) ||
      !Number.isFinite(expiresAtMs) ||
      nowMs < scheduledAtMs - CHECKIN_WINDOW_BEFORE_MS ||
      nowMs > expiresAtMs
    ) {
      return jsonResponse(409, { ok: false, code: 'WINDOW_CLOSED' }, origin);
    }

    // Revalida o hash em tempo constante antes de confirmar/promover mesmo em retentativas.
    ctx.phase = 'hash_compare';
    if (!VALID_HEX_64_REGEX.test(storedCodeHash) || !constantTimeEquals(candidateHash, storedCodeHash)) {
      ctx.phase = 'rate_limit_record';
      const fail = await recordFailure(supabaseAdmin, verifiedUser.uid, activityId);
      if (!fail) {
        return jsonResponse(503, { ok: false, code: 'RATE_LIMIT_UNAVAILABLE' }, origin);
      }
      if (fail.retryAfterSec > 0) {
        return jsonResponse(
          429,
          { ok: false, code: 'CHECKIN_COOLDOWN', retryAfterSec: fail.retryAfterSec },
          origin,
          { 'Retry-After': String(fail.retryAfterSec) }
        );
      }
      return jsonResponse(403, { ok: false, code: 'CHECKIN_INVALID_CODE' }, origin);
    }

    const nextVerifiedBy = Array.from(new Set([...currentVerifiedBy, verifiedUser.uid]));
    const distinctNextVerifiedCount = new Set(
      nextVerifiedBy.filter((uid) => participantSet.has(uid))
    ).size;
    const shouldPromoteCompleted = status === 'confirmed' && distinctNextVerifiedCount >= 2;
    const nextStatus = shouldPromoteCompleted ? 'completed' : status;

    if (currentVerifiedBy.includes(verifiedUser.uid)) {
      if (shouldPromoteCompleted) {
        if (!updateTime) {
          return jsonResponse(502, { ok: false, code: 'BACKEND_ERROR' }, origin);
        }
        ctx.phase = 'firestore_patch';
        const promoteResult = await patchActivityVerifiedBy(
          firebaseProjectId,
          activityId,
          accessToken,
          nextVerifiedBy,
          updateTime,
          'completed'
        );
        if (promoteResult === 'conflict' && attempt < MAX_CONCURRENCY_RETRIES - 1) {
          continue;
        }
        if (promoteResult !== 'ok') {
          return jsonResponse(
            promoteResult === 'conflict' ? 409 : 502,
            { ok: false, code: promoteResult === 'conflict' ? 'CONFLICT' : 'BACKEND_ERROR' },
            origin
          );
        }
      }
      ctx.phase = 'rate_limit_reset';
      await resetAttempts(supabaseAdmin, verifiedUser.uid, activityId, ctx);
      ctx.phase = 'done';
      return jsonResponse(
        200,
        { ok: true, activityId, verifiedBy: nextVerifiedBy, status: nextStatus, alreadyVerified: true },
        origin
      );
    }

    if (!updateTime) {
      return jsonResponse(502, { ok: false, code: 'BACKEND_ERROR' }, origin);
    }

    ctx.phase = 'firestore_patch';
    const patchResult = await patchActivityVerifiedBy(
      firebaseProjectId,
      activityId,
      accessToken,
      nextVerifiedBy,
      updateTime,
      shouldPromoteCompleted ? 'completed' : undefined
    );

    if (patchResult === 'ok') {
      ctx.phase = 'rate_limit_reset';
      await resetAttempts(supabaseAdmin, verifiedUser.uid, activityId, ctx);
      ctx.phase = 'done';
      return jsonResponse(
        200,
        { ok: true, activityId, verifiedBy: nextVerifiedBy, status: nextStatus, alreadyVerified: false },
        origin
      );
    }

    if (patchResult === 'conflict' && attempt < MAX_CONCURRENCY_RETRIES - 1) {
      continue;
    }

    return jsonResponse(
      patchResult === 'conflict' ? 409 : 502,
      { ok: false, code: patchResult === 'conflict' ? 'CONFLICT' : 'BACKEND_ERROR' },
      origin
    );
  }

  return jsonResponse(409, { ok: false, code: 'CONFLICT' }, origin);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const ctx: RequestTraceContext = {
    requestId: crypto.randomUUID(),
    phase: 'init',
  };
  try {
    return await handleRequest(req, origin, ctx);
  } catch (err) {
    console.error('[activity-checkin] unhandled_exception', {
      requestId: ctx.requestId,
      phase: ctx.phase,
      code: extractSafeErrorCode(err),
      name: extractSafeErrorName(err),
    });
    return jsonResponse(500, { ok: false, code: 'INTERNAL_ERROR' }, origin);
  }
});
