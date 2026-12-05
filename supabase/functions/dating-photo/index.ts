/**
 * Talk2TM — Edge Function Segura para Fotografias Dating (Supabase Storage Free)
 *
 * - Valida Firebase Auth ID Tokens (RS256) contra as chaves públicas JWKS da Google.
 * - Mantém SUPABASE_SERVICE_ROLE_KEY estritamente nos Secrets do servidor.
 * - Usa caminhos versionados não-enumeráveis: datingPhotos/{uid}/{versionId}.webp.
 * - Bloqueia preventivamente novos uploads aos 850 MB (891.289.600 bytes) via Postgres.
 * - Nunca apaga a foto antiga se o novo upload falhar.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5';

const MAX_WEBP_BYTES = 180 * 1024;
const DEFAULT_QUOTA_LIMIT_BYTES = 850 * 1024 * 1024; // 850 MB preventivos (limite real Free: 1 GB)
const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const FIREBASE_JWKS = createRemoteJWKSet(FIREBASE_JWKS_URL);

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,160}$/;
const VALID_PATH_REGEX = /^datingPhotos\/([a-zA-Z0-9_-]{1,160})\/([a-zA-Z0-9_-]{6,64})\.webp$/;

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

  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.run.app')) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Keepalive-Token',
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

function isWebPMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  // RIFF....WEBP
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateCapabilityVersionId(): string {
  const randomBytes = new Uint8Array(10);
  crypto.getRandomValues(randomBytes);
  let hex = '';
  for (const b of randomBytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return `v_${Date.now().toString(36)}_${hex}`;
}

interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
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
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      clockTolerance: 30,
    });
    const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
    if (!uid || !VALID_UID_REGEX.test(uid)) {
      return null;
    }
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : undefined;
    const emailVerified = payload.email_verified === true;
    return { uid, email, emailVerified };
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');

  if (req.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin(origin)) {
      return new Response(null, { status: 403 });
    }
    return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const bucket = (
    Deno.env.get('PHOTO_STORAGE_BUCKET') ||
    Deno.env.get('SUPABASE_STORAGE_BUCKET') ||
    'talk2tm-media'
  ).trim();
  const firebaseProjectId = (
    Deno.env.get('FIREBASE_PROJECT_ID') ||
    'gen-lang-client-0618196986'
  ).trim();
  const adminEmail = (
    Deno.env.get('ADMIN_EMAIL') ||
    'vitronis.hbo@gmail.com'
  ).trim().toLowerCase();
  const region = (
    Deno.env.get('PROJECT_REGION') ||
    Deno.env.get('SUPABASE_REGION') ||
    'eu-west-2'
  ).trim();
  const keepaliveSecret = (
    Deno.env.get('KEEPALIVE_TOKEN') ||
    Deno.env.get('SUPABASE_KEEPALIVE_TOKEN') ||
    ''
  ).trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      503,
      {
        ok: false,
        available: false,
        state: 'needs_activation',
        errorCode: 'STORAGE_UNAVAILABLE',
        detail: 'Supabase Edge Function secrets not configured.',
      },
      origin
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Sonda de disponibilidade e keepalive Postgres (GET)
  if (req.method === 'GET') {
    const reqUrl = new URL(req.url);
    const action = reqUrl.searchParams.get('action') || 'health';
    const checkedAt = new Date().toISOString();

    if (action === 'keepalive') {
      const providedToken = (req.headers.get('x-keepalive-token') || '').trim();
      if (!keepaliveSecret || !constantTimeEquals(providedToken, keepaliveSecret)) {
        return jsonResponse(401, { ok: false, error: 'UNAUTHORIZED_KEEPALIVE' }, origin);
      }
      const { data, error } = await supabaseAdmin.rpc('ping_storage_keepalive');
      if (error) {
        return jsonResponse(
          503,
          { ok: false, available: false, state: 'temporarily_unavailable', errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE', detail: error.message },
          origin
        );
      }
      const row = Array.isArray(data) ? data[0] : data;
      return jsonResponse(
        200,
        {
          ok: true,
          keepalive: true,
          usedBytes: Number(row?.total_bytes ?? 0),
          assetCount: Number(row?.asset_count ?? 0),
          maxBytes: Number(row?.quota_limit_bytes ?? DEFAULT_QUOTA_LIMIT_BYTES),
          region,
          checkedAt,
        },
        origin
      );
    }

    // Consulta leve read-only em Postgres (também confirma que a BD não está pausada)
    const { data: stateRow, error: stateErr } = await supabaseAdmin
      .from('storage_service_state')
      .select('total_bytes, asset_count, quota_limit_bytes')
      .eq('id', 1)
      .maybeSingle();

    if (stateErr) {
      return jsonResponse(
        503,
        {
          ok: false,
          available: false,
          state: 'temporarily_unavailable',
          errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE',
          detail: stateErr.message,
          region,
          checkedAt,
        },
        origin
      );
    }

    const usedBytes = Number(stateRow?.total_bytes ?? 0);
    const maxBytes = Number(stateRow?.quota_limit_bytes ?? DEFAULT_QUOTA_LIMIT_BYTES);
    const quotaFull = usedBytes >= maxBytes;

    return jsonResponse(
      quotaFull ? 507 : 200,
      {
        ok: !quotaFull,
        available: !quotaFull,
        state: quotaFull ? 'quota_exceeded' : 'available',
        errorCode: quotaFull ? 'STORAGE_QUOTA_EXCEEDED' : undefined,
        usedBytes,
        maxBytes,
        assetCount: Number(stateRow?.asset_count ?? 0),
        region,
        checkedAt,
      },
      origin
    );
  }

  // Mutações exigem origem permitida se houver cabeçalho Origin de browser
  if (origin && !isAllowedOrigin(origin)) {
    return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED', detail: 'Origin not allowed' }, origin);
  }

  const caller = await verifyFirebaseAuthHeader(req, firebaseProjectId);
  if (!caller) {
    return jsonResponse(
      401,
      { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED', detail: 'Invalid or missing Firebase ID Token' },
      origin
    );
  }

  // 2. Upload seguro de fotografia WebP versionada com bloqueio preventivo aos 850 MB
  if (req.method === 'POST') {
    let bytes: Uint8Array;
    let requestedUid = caller.uid;

    const contentType = (req.headers.get('content-type') || '').toLowerCase();
    try {
      if (contentType.includes('multipart/form-data')) {
        const form = await req.formData();
        const uidField = form.get('uid');
        if (typeof uidField === 'string' && uidField.trim()) {
          requestedUid = uidField.trim();
        }
        const file = form.get('file');
        if (!(file instanceof Blob)) {
          return jsonResponse(400, { ok: false, errorCode: 'PHOTO_EMPTY' }, origin);
        }
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        const reqUrl = new URL(req.url);
        const queryUid = reqUrl.searchParams.get('uid');
        if (queryUid && queryUid.trim()) {
          requestedUid = queryUid.trim();
        }
        bytes = new Uint8Array(await req.arrayBuffer());
      }
    } catch {
      return jsonResponse(400, { ok: false, errorCode: 'STORAGE_UPLOAD_FAILED', detail: 'Malformed upload body' }, origin);
    }

    if (requestedUid !== caller.uid || !VALID_UID_REGEX.test(requestedUid)) {
      return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
    }
    if (bytes.byteLength <= 0) {
      return jsonResponse(400, { ok: false, errorCode: 'PHOTO_EMPTY' }, origin);
    }
    if (bytes.byteLength > MAX_WEBP_BYTES) {
      return jsonResponse(413, { ok: false, errorCode: 'PHOTO_FILE_TOO_LARGE' }, origin);
    }
    if (!isWebPMagicBytes(bytes)) {
      return jsonResponse(415, { ok: false, errorCode: 'PHOTO_WEBP_REQUIRED' }, origin);
    }

    // Consulta estado de quota + registo anterior do utilizador
    const [{ data: stateRow, error: stateErr }, { data: prevAsset }] = await Promise.all([
      supabaseAdmin
        .from('storage_service_state')
        .select('total_bytes, quota_limit_bytes')
        .eq('id', 1)
        .maybeSingle(),
      supabaseAdmin
        .from('photo_assets')
        .select('object_path, byte_size')
        .eq('uid', caller.uid)
        .maybeSingle(),
    ]);

    if (stateErr) {
      return jsonResponse(
        503,
        { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE', detail: stateErr.message },
        origin
      );
    }

    const totalBytes = Number(stateRow?.total_bytes ?? 0);
    const maxBytes = Number(stateRow?.quota_limit_bytes ?? DEFAULT_QUOTA_LIMIT_BYTES);
    const previousBytes = Number(prevAsset?.byte_size ?? 0);
    const projectedBytes = Math.max(0, totalBytes - previousBytes) + bytes.byteLength;

    if (projectedBytes > maxBytes) {
      return jsonResponse(
        507,
        {
          ok: false,
          errorCode: 'STORAGE_QUOTA_EXCEEDED',
          detail: 'STORAGE_QUOTA_GUARD_REACHED',
          usedBytes: totalBytes,
          maxBytes,
        },
        origin
      );
    }

    const versionId = generateCapabilityVersionId();
    const newObjectPath = `datingPhotos/${caller.uid}/${versionId}.webp`;

    // Envia primeiro o novo objecto; se falhar, nada antigo foi apagado
    const { error: uploadErr } = await supabaseAdmin.storage
      .from(bucket)
      .upload(newObjectPath, bytes, {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: false,
      });

    if (uploadErr) {
      const msg = (uploadErr.message || '').toLowerCase();
      const status = msg.includes('not found') || msg.includes('bucket') ? 404 : 503;
      const errorCode = status === 404 ? 'STORAGE_UNAVAILABLE' : 'STORAGE_TEMPORARILY_UNAVAILABLE';
      return jsonResponse(status, { ok: false, errorCode, detail: uploadErr.message }, origin);
    }

    const { error: ledgerErr } = await supabaseAdmin.from('photo_assets').upsert(
      {
        uid: caller.uid,
        object_path: newObjectPath,
        version_id: versionId,
        byte_size: bytes.byteLength,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'uid' }
    );

    if (ledgerErr) {
      // Rollback do novo objecto se não foi possível contabilizar no ledger Postgres
      await supabaseAdmin.storage.from(bucket).remove([newObjectPath]).catch(() => {});
      return jsonResponse(
        503,
        { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE', detail: ledgerErr.message },
        origin
      );
    }

    // Limpeza best-effort do objecto anterior apenas APÓS o novo ficheiro estar confirmado e registado
    const stalePaths: string[] = [];
    if (prevAsset?.object_path && prevAsset.object_path !== newObjectPath) {
      stalePaths.push(prevAsset.object_path);
    }
    const legacyAvatarPath = `datingPhotos/${caller.uid}/avatar.webp`;
    if (legacyAvatarPath !== newObjectPath && !stalePaths.includes(legacyAvatarPath)) {
      stalePaths.push(legacyAvatarPath);
    }
    if (stalePaths.length > 0) {
      await supabaseAdmin.storage.from(bucket).remove(stalePaths).catch(() => {});
    }

    const { data: pub } = supabaseAdmin.storage.from(bucket).getPublicUrl(newObjectPath);
    return jsonResponse(
      200,
      {
        ok: true,
        photoUrl: pub.publicUrl,
        photoPath: newObjectPath,
        byteSize: bytes.byteLength,
        versionId,
      },
      origin
    );
  }

  // 3. Exclusão segura (próprio dono, Hard Delete ou moderação Admin)
  if (req.method === 'DELETE') {
    const reqUrl = new URL(req.url);
    let targetUid = (reqUrl.searchParams.get('uid') || '').trim();
    let requestedPath = (reqUrl.searchParams.get('photoPath') || '').trim();

    if (!targetUid) {
      try {
        const body = await req.json();
        if (body && typeof body.uid === 'string') targetUid = body.uid.trim();
        if (body && typeof body.photoPath === 'string') requestedPath = body.photoPath.trim();
      } catch {
        // body opcional
      }
    }
    if (!targetUid) targetUid = caller.uid;

    if (!VALID_UID_REGEX.test(targetUid)) {
      return jsonResponse(400, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
    }

    const isOwner = targetUid === caller.uid;
    const isAdmin = Boolean(caller.email && caller.email === adminEmail && caller.emailVerified);
    if (!isOwner && !isAdmin) {
      return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
    }

    const { data: prevAsset } = await supabaseAdmin
      .from('photo_assets')
      .select('object_path')
      .eq('uid', targetUid)
      .maybeSingle();

    const toRemove = new Set<string>([`datingPhotos/${targetUid}/avatar.webp`]);
    if (prevAsset?.object_path) {
      toRemove.add(prevAsset.object_path);
    }
    if (requestedPath) {
      const m = VALID_PATH_REGEX.exec(requestedPath);
      if (m && m[1] === targetUid) {
        toRemove.add(requestedPath);
      }
    }

    await supabaseAdmin.storage.from(bucket).remove(Array.from(toRemove)).catch(() => {});
    await supabaseAdmin.from('photo_assets').delete().eq('uid', targetUid);

    return jsonResponse(200, { ok: true, deleted: true, uid: targetUid }, origin);
  }

  return jsonResponse(405, { ok: false, error: 'METHOD_NOT_ALLOWED' }, origin);
});
