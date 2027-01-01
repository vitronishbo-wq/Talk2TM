/**
 * Talk2TM — Edge Function de Verificação por Selfie Guiada / Liveness (FEAT-SEC-LIVENESS-01)
 *
 * Alternativa zero-cost (sem serviço biométrico pago) com fila humana em `src/ui/admin.ts`:
 * - Valida Firebase Auth ID Tokens (RS256) via JWKS oficial da Google e rejeita anónimos.
 * - Ações administrativas (`admin-queue`, `admin-review`) exigem e-mail verificado == ADMIN_EMAIL.
 * - Desafios aleatórios de pose com expiração de 10 min e limite diário de 3 submissões/24h.
 * - Valida magic bytes WebP (`RIFF....WEBP`) e tamanho <= 200 KB antes de gravar no bucket privado.
 * - Burn-After-Review: remove imediatamente a selfie do Storage ao aprovar/rejeitar/cancelar,
 *   retendo apenas o resultado auditável sem dados biométricos permanentes.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5';

const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const FIREBASE_JWKS = createRemoteJWKSet(FIREBASE_JWKS_URL);

const LIVENESS_BUCKET = 'talk2tm-liveness';
const MAX_SELFIE_BYTES = 204_800; // 200 KB
const MAX_JSON_CONTROL_BYTES = 4_096;
const MAX_UPLOAD_BODY_BYTES = 340_000; // ~200 KB em base64 + envelope JSON
const CHALLENGE_TTL_MS = 10 * 60_000;
const SIGNED_URL_TTL_SECONDS = 120;
const MAX_SUBMISSIONS_PER_24H = 3;
const MAX_ADMIN_QUEUE_PAGE = 20;
const MAX_REVIEW_NOTE_LENGTH = 240;

const POSES = ['turn_left', 'turn_right', 'smile', 'thumbs_up'] as const;
type ChallengePose = (typeof POSES)[number];

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,160}$/;
const VALID_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_ADMIN_STATUSES = new Set(['pending_review', 'approved', 'rejected']);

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
  console.error('[liveness-verify]', JSON.stringify({ requestId, phase, code, name }));
}

interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseAuthHeader(
  req: Request,
  projectId: string
): Promise<VerifiedCaller | null> {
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
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const emailVerified = payload.email_verified === true;
    return { uid, email, emailVerified };
  } catch {
    return null;
  }
}

function pickRandomChallengePose(): ChallengePose {
  const buf = new Uint8Array(1);
  crypto.getRandomValues(buf);
  return POSES[buf[0] % POSES.length];
}

function decodeBase64Strict(raw: string): Uint8Array | null {
  const cleaned = raw.replace(/^data:image\/webp;base64,/i, '').trim();
  if (!cleaned || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return null;
  }
  try {
    const bin = atob(cleaned);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function isValidWebpMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  return (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  );
}

function sanitizeNote(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_REVIEW_NOTE_LENGTH);
  return cleaned || null;
}

async function readJsonBodyBounded(
  req: Request,
  maxBytes: number
): Promise<Record<string, unknown> | null> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const len = Number.parseInt(contentLengthHeader, 10);
    if (!Number.isFinite(len) || len > maxBytes) return null;
  }
  const buf = await req.arrayBuffer();
  if (buf.byteLength > maxBytes) return null;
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
  const firebaseProjectId = (
    Deno.env.get('FIREBASE_PROJECT_ID') ||
    'gen-lang-client-0618196986'
  ).trim();
  const adminEmail = (
    Deno.env.get('ADMIN_EMAIL') ||
    'vitronis.hbo@gmail.com'
  ).trim().toLowerCase();

  if (!supabaseUrl || !serviceRoleKey || !firebaseProjectId) {
    return jsonResponse(503, { error: 'SERVICE_UNAVAILABLE' }, origin);
  }

  const caller = await verifyFirebaseAuthHeader(req, firebaseProjectId);
  if (!caller) {
    return jsonResponse(401, { error: 'UNAUTHORIZED' }, origin);
  }

  const body = await readJsonBodyBounded(req, MAX_UPLOAD_BODY_BYTES);
  if (!body) {
    return jsonResponse(400, { error: 'INVALID_BODY' }, origin);
  }
  const action = typeof body.action === 'string' ? body.action.trim() : '';

  if (action !== 'submit-selfie' && JSON.stringify(body).length > MAX_JSON_CONTROL_BYTES) {
    return jsonResponse(400, { error: 'PAYLOAD_TOO_LARGE' }, origin);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const isAdmin = Boolean(
    caller.email &&
      caller.emailVerified &&
      adminEmail &&
      caller.email === adminEmail
  );

  try {
    if (action === 'status') {
      const { data, error } = await supabaseAdmin
        .from('liveness_verifications')
        .select('id, status, challenge_pose, challenge_expires_at, submitted_at, decided_at, review_note')
        .eq('uid', caller.uid)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) {
        logSafeError(requestId, 'status', error);
        return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
      }
      if (!data) {
        return jsonResponse(200, { ok: true, verification: null }, origin);
      }
      return jsonResponse(
        200,
        {
          ok: true,
          verification: {
            id: data.id,
            status: data.status,
            pose: data.challenge_pose,
            challengeExpiresAt: data.challenge_expires_at,
            submittedAt: data.submitted_at,
            decidedAt: data.decided_at,
            reviewNote: data.review_note,
          },
        },
        origin
      );
    }

    if (action === 'start-challenge') {
      const { data: latest } = await supabaseAdmin
        .from('liveness_verifications')
        .select('id, status, challenge_pose, challenge_expires_at')
        .eq('uid', caller.uid)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latest?.status === 'approved') {
        return jsonResponse(409, { error: 'ALREADY_VERIFIED' }, origin);
      }
      if (latest?.status === 'pending_review') {
        return jsonResponse(409, { error: 'REVIEW_ALREADY_PENDING' }, origin);
      }

      const sinceIso = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
      const { count } = await supabaseAdmin
        .from('liveness_verifications')
        .select('id', { count: 'exact', head: true })
        .eq('uid', caller.uid)
        .not('submitted_at', 'is', null)
        .gte('submitted_at', sinceIso);
      if ((count ?? 0) >= MAX_SUBMISSIONS_PER_24H) {
        return jsonResponse(429, { error: 'DAILY_LIMIT_REACHED' }, origin);
      }

      const pose = pickRandomChallengePose();
      const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
      const { data: created, error } = await supabaseAdmin
        .from('liveness_verifications')
        .insert({
          uid: caller.uid,
          status: 'challenge_issued',
          challenge_pose: pose,
          challenge_expires_at: expiresAt,
        })
        .select('id, challenge_pose, challenge_expires_at')
        .single();
      if (error || !created) {
        logSafeError(requestId, 'start_challenge', error);
        return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
      }

      return jsonResponse(
        200,
        {
          ok: true,
          challenge: {
            id: created.id,
            pose: created.challenge_pose,
            expiresAt: created.challenge_expires_at,
          },
        },
        origin
      );
    }

    if (action === 'submit-selfie') {
      const challengeId = typeof body.challengeId === 'string' ? body.challengeId.trim() : '';
      const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
      if (!VALID_UUID_REGEX.test(challengeId) || !imageBase64) {
        return jsonResponse(400, { error: 'INVALID_SUBMISSION' }, origin);
      }

      const { data: row, error: fetchErr } = await supabaseAdmin
        .from('liveness_verifications')
        .select('id, uid, status, challenge_expires_at')
        .eq('id', challengeId)
        .maybeSingle();
      if (fetchErr || !row) {
        return jsonResponse(404, { error: 'CHALLENGE_NOT_FOUND' }, origin);
      }
      if (row.uid !== caller.uid) {
        return jsonResponse(403, { error: 'FORBIDDEN' }, origin);
      }
      if (row.status !== 'challenge_issued') {
        return jsonResponse(409, { error: 'CHALLENGE_ALREADY_USED' }, origin);
      }
      if (Date.parse(String(row.challenge_expires_at)) < Date.now()) {
        await supabaseAdmin
          .from('liveness_verifications')
          .update({ status: 'expired', updated_at: new Date().toISOString() })
          .eq('id', challengeId);
        return jsonResponse(410, { error: 'CHALLENGE_EXPIRED' }, origin);
      }

      const bytes = decodeBase64Strict(imageBase64);
      if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_SELFIE_BYTES) {
        return jsonResponse(400, { error: 'INVALID_IMAGE_SIZE' }, origin);
      }
      if (!isValidWebpMagicBytes(bytes)) {
        return jsonResponse(400, { error: 'INVALID_IMAGE_FORMAT' }, origin);
      }

      const storagePath = `${caller.uid}/${challengeId}.webp`;
      const { error: uploadErr } = await supabaseAdmin.storage
        .from(LIVENESS_BUCKET)
        .upload(storagePath, bytes, {
          contentType: 'image/webp',
          upsert: false,
          cacheControl: '0',
        });
      if (uploadErr) {
        logSafeError(requestId, 'upload_selfie', uploadErr);
        return jsonResponse(500, { error: 'UPLOAD_FAILED' }, origin);
      }

      const nowIso = new Date().toISOString();
      const { error: updErr } = await supabaseAdmin
        .from('liveness_verifications')
        .update({
          status: 'pending_review',
          storage_path: storagePath,
          mime_type: 'image/webp',
          byte_size: bytes.byteLength,
          submitted_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', challengeId)
        .eq('uid', caller.uid)
        .eq('status', 'challenge_issued');

      if (updErr) {
        await supabaseAdmin.storage.from(LIVENESS_BUCKET).remove([storagePath]);
        logSafeError(requestId, 'update_submitted', updErr);
        return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
      }

      return jsonResponse(
        200,
        { ok: true, id: challengeId, status: 'pending_review', submittedAt: nowIso },
        origin
      );
    }

    if (action === 'delete-own') {
      const { data: pendingRows } = await supabaseAdmin
        .from('liveness_verifications')
        .select('id, storage_path')
        .eq('uid', caller.uid)
        .in('status', ['challenge_issued', 'pending_review']);
      const rows = Array.isArray(pendingRows) ? pendingRows : [];
      const paths = rows
        .map((r) => (typeof r.storage_path === 'string' ? r.storage_path : ''))
        .filter(Boolean);
      if (paths.length > 0) {
        await supabaseAdmin.storage.from(LIVENESS_BUCKET).remove(paths);
      }
      if (rows.length > 0) {
        await supabaseAdmin
          .from('liveness_verifications')
          .update({
            status: 'expired',
            storage_path: null,
            updated_at: new Date().toISOString(),
          })
          .in(
            'id',
            rows.map((r) => r.id)
          )
          .eq('uid', caller.uid);
      }
      return jsonResponse(200, { ok: true, cleared: rows.length }, origin);
    }

    // Ações estritamente administrativas (fila humana em src/ui/admin.ts)
    if (action === 'admin-queue') {
      if (!isAdmin) {
        return jsonResponse(403, { error: 'FORBIDDEN' }, origin);
      }
      const rawStatus = typeof body.status === 'string' ? body.status.trim() : 'pending_review';
      const status = VALID_ADMIN_STATUSES.has(rawStatus) ? rawStatus : 'pending_review';

      const { data, error } = await supabaseAdmin
        .from('liveness_verifications')
        .select('id, uid, status, challenge_pose, storage_path, submitted_at, decided_at, review_note')
        .eq('status', status)
        .order(status === 'pending_review' ? 'submitted_at' : 'decided_at', {
          ascending: status === 'pending_review',
        })
        .limit(MAX_ADMIN_QUEUE_PAGE);

      if (error) {
        logSafeError(requestId, 'admin_queue', error);
        return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
      }

      const rows = Array.isArray(data) ? data : [];
      const items = await Promise.all(
        rows.map(async (r) => {
          let signedUrl: string | null = null;
          if (status === 'pending_review' && typeof r.storage_path === 'string' && r.storage_path) {
            const { data: signedData } = await supabaseAdmin.storage
              .from(LIVENESS_BUCKET)
              .createSignedUrl(r.storage_path, SIGNED_URL_TTL_SECONDS);
            signedUrl = signedData?.signedUrl ?? null;
          }
          return {
            id: r.id,
            uid: r.uid,
            status: r.status,
            pose: r.challenge_pose,
            signedUrl,
            submittedAt: r.submitted_at,
            decidedAt: r.decided_at,
            reviewNote: r.review_note,
          };
        })
      );

      return jsonResponse(200, { ok: true, items }, origin);
    }

    if (action === 'admin-review') {
      if (!isAdmin) {
        return jsonResponse(403, { error: 'FORBIDDEN' }, origin);
      }
      const verificationId =
        typeof body.verificationId === 'string' ? body.verificationId.trim() : '';
      const decision = typeof body.decision === 'string' ? body.decision.trim() : '';
      const note = sanitizeNote(body.note);

      if (
        !VALID_UUID_REGEX.test(verificationId) ||
        (decision !== 'approved' && decision !== 'rejected')
      ) {
        return jsonResponse(400, { error: 'INVALID_REVIEW' }, origin);
      }

      const { data: row, error: fetchErr } = await supabaseAdmin
        .from('liveness_verifications')
        .select('id, status, storage_path')
        .eq('id', verificationId)
        .maybeSingle();
      if (fetchErr || !row) {
        return jsonResponse(404, { error: 'VERIFICATION_NOT_FOUND' }, origin);
      }
      if (row.status !== 'pending_review') {
        return jsonResponse(409, { error: 'NOT_PENDING_REVIEW' }, origin);
      }

      const nowIso = new Date().toISOString();
      const { error: updErr } = await supabaseAdmin
        .from('liveness_verifications')
        .update({
          status: decision,
          storage_path: null,
          decided_at: nowIso,
          decided_by_uid: caller.uid,
          review_note: note,
          updated_at: nowIso,
        })
        .eq('id', verificationId)
        .eq('status', 'pending_review');
      if (updErr) {
        logSafeError(requestId, 'admin_review', updErr);
        return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
      }

      // Burn-After-Review: remove imediatamente a selfie do Storage privado
      if (typeof row.storage_path === 'string' && row.storage_path) {
        await supabaseAdmin.storage.from(LIVENESS_BUCKET).remove([row.storage_path]);
      }

      return jsonResponse(
        200,
        { ok: true, id: verificationId, status: decision, burnedSelfie: Boolean(row.storage_path) },
        origin
      );
    }

    return jsonResponse(400, { error: 'UNKNOWN_ACTION' }, origin);
  } catch (err) {
    logSafeError(requestId, action || 'dispatch', err);
    return jsonResponse(500, { error: 'INTERNAL_ERROR' }, origin);
  }
});
