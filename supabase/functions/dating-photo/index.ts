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
const MAX_RELAY_CHUNK_BYTES = 512 * 1024;
const DEFAULT_QUOTA_LIMIT_BYTES = 850 * 1024 * 1024; // 850 MB preventivos (limite real Free: 1 GB)
const DEFAULT_EGRESS_LIMIT_BYTES = 4563402752; // ~4.25 GB preventivos (85% de 5 GB Uncached Egress)
const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const FIREBASE_JWKS = createRemoteJWKSet(FIREBASE_JWKS_URL);

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,160}$/;
const VALID_TRANSFER_ID_REGEX = /^[a-zA-Z0-9_-]{4,160}$/;
const VALID_HEX_24_REGEX = /^[a-f0-9]{24}$/;
const VALID_HEX_64_REGEX = /^[a-f0-9]{64}$/;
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
    'Access-Control-Expose-Headers': 'X-Chunk-IV, X-Chunk-SHA256, X-Total-Chunks',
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

function hasDisallowedWebPMetadata(bytes: Uint8Array): boolean {
  if (!isWebPMagicBytes(bytes)) return false;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const c0 = bytes[offset];
    const c1 = bytes[offset + 1];
    const c2 = bytes[offset + 2];
    const c3 = bytes[offset + 3];
    const chunkId = String.fromCharCode(c0, c1, c2, c3);
    const chunkSize =
      (bytes[offset + 4] |
        (bytes[offset + 5] << 8) |
        (bytes[offset + 6] << 16) |
        (bytes[offset + 7] << 24)) >>>
      0;

    if (chunkId === 'EXIF' || chunkId === 'XMP ') {
      return true;
    }
    if (chunkId === 'VP8X' && chunkSize >= 1 && offset + 9 <= bytes.byteLength) {
      const vp8xFlags = bytes[offset + 8];
      // RFC 9649 VP8X flags: bit 3 (0x08) = EXIF metadata, bit 2 (0x04) = XMP metadata
      if ((vp8xFlags & 0x0c) !== 0) {
        return true;
      }
    }

    const paddedSize = chunkSize + (chunkSize & 1);
    const nextOffset = offset + 8 + paddedSize;
    if (nextOffset <= offset || nextOffset > bytes.byteLength) {
      break;
    }
    offset = nextOffset;
  }
  return false;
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
  // 128 bits aleatórios opacos (sem timestamp para evitar fuga de instante de upload)
  const randomBytes = new Uint8Array(16);
  crypto.getRandomValues(randomBytes);
  let hex = '';
  for (const b of randomBytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return `v_${hex}`;
}

function currentMonthKey(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

type StorageCleanupReason = 'replaced' | 'deleted' | 'rollback' | 'account_deleted' | 'moderation';

async function enqueueStorageCleanup(
  supabaseAdmin: ReturnType<typeof createClient>,
  bucketId: string,
  paths: string[],
  ownerUid: string,
  reason: StorageCleanupReason
): Promise<void> {
  if (!paths.length || !VALID_UID_REGEX.test(ownerUid)) return;
  if (bucketId !== 'talk2tm-media' && bucketId !== 'talk2tm-relay') return;
  const nowIso = new Date().toISOString();
  const rows = Array.from(new Set(paths.filter(Boolean))).map((objectPath) => ({
    object_path: objectPath,
    bucket_id: bucketId,
    owner_uid: ownerUid,
    reason,
    attempts: 0,
    next_retry_at: nowIso,
  }));
  if (!rows.length) return;
  try {
    await supabaseAdmin
      .from('storage_cleanup_queue')
      .upsert(rows, { onConflict: 'object_path' });
  } catch {
    // Tabela aditiva pode ainda não ter sido aplicada no ambiente remoto
  }
}

async function removeStoragePathsWithRetryQueue(
  supabaseAdmin: ReturnType<typeof createClient>,
  bucketId: string,
  paths: string[],
  ownerUid: string,
  reason: StorageCleanupReason
): Promise<{ ok: boolean; queued: number }> {
  const cleanPaths = Array.from(new Set(paths.filter(Boolean)));
  if (cleanPaths.length === 0) return { ok: true, queued: 0 };
  try {
    const { error } = await supabaseAdmin.storage.from(bucketId).remove(cleanPaths);
    if (!error) return { ok: true, queued: 0 };
  } catch {
    // Segue para fila durável abaixo
  }
  await enqueueStorageCleanup(supabaseAdmin, bucketId, cleanPaths, ownerUid, reason);
  return { ok: false, queued: cleanPaths.length };
}

async function processStorageCleanupQueue(
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const { data: pending } = await supabaseAdmin
      .from('storage_cleanup_queue')
      .select('object_path, bucket_id, attempts')
      .lte('next_retry_at', nowIso)
      .order('next_retry_at', { ascending: true })
      .limit(25);

    if (!pending || pending.length === 0) return;

    for (const row of pending as Array<{ object_path: string; bucket_id: string; attempts: number }>) {
      let removed = false;
      try {
        const { error } = await supabaseAdmin.storage.from(row.bucket_id).remove([row.object_path]);
        removed = !error;
      } catch {
        removed = false;
      }
      if (removed) {
        await supabaseAdmin
          .from('storage_cleanup_queue')
          .delete()
          .eq('object_path', row.object_path);
      } else {
        const nextAttempts = Math.min(20, Number(row.attempts || 0) + 1);
        const backoffMs = Math.min(24 * 60 * 60 * 1000, 60_000 * Math.pow(2, Math.min(10, nextAttempts)));
        await supabaseAdmin
          .from('storage_cleanup_queue')
          .update({
            attempts: nextAttempts,
            next_retry_at: new Date(Date.now() + backoffMs).toISOString(),
          })
          .eq('object_path', row.object_path);
      }
    }
  } catch {
    // Limpeza oportunista best-effort nunca deve quebrar o pedido principal
  }
}

async function cleanupExpiredRelayObjects(
  supabaseAdmin: ReturnType<typeof createClient>,
  relayBucket: string
): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const { data: expiredRows } = await supabaseAdmin
      .from('relay_objects')
      .select('transfer_id, chunk_index, sender_uid, object_path')
      .lt('expires_at', nowIso)
      .limit(40);

    if (expiredRows && expiredRows.length > 0) {
      const paths = expiredRows.map((r: any) => r.object_path).filter(Boolean);
      if (paths.length > 0) {
        const byOwner = new Map<string, string[]>();
        for (const r of expiredRows as any[]) {
          if (!r?.object_path) continue;
          const uid = VALID_UID_REGEX.test(String(r.sender_uid || '')) ? String(r.sender_uid) : 'unknown';
          const list = byOwner.get(uid) || [];
          list.push(String(r.object_path));
          byOwner.set(uid, list);
        }
        try {
          const { error } = await supabaseAdmin.storage.from(relayBucket).remove(paths);
          if (error) {
            for (const [ownerUid, ownerPaths] of byOwner.entries()) {
              if (ownerUid !== 'unknown') {
                await enqueueStorageCleanup(supabaseAdmin, relayBucket, ownerPaths, ownerUid, 'deleted');
              }
            }
          }
        } catch {
          for (const [ownerUid, ownerPaths] of byOwner.entries()) {
            if (ownerUid !== 'unknown') {
              await enqueueStorageCleanup(supabaseAdmin, relayBucket, ownerPaths, ownerUid, 'deleted');
            }
          }
        }
      }
      const transferIds = Array.from(new Set(expiredRows.map((r: any) => r.transfer_id)));
      if (transferIds.length > 0) {
        await supabaseAdmin
          .from('relay_objects')
          .delete()
          .in('transfer_id', transferIds)
          .lt('expires_at', nowIso);
      }
    }
  } catch {
    // Limpeza oportunista best-effort nunca deve quebrar o pedido principal
  }
  await processStorageCleanupQueue(supabaseAdmin);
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
  const relayBucket = (
    Deno.env.get('RELAY_STORAGE_BUCKET') ||
    'talk2tm-relay'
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

  // 1. Sonda de disponibilidade, keepalive Postgres e rotas GET do Relay Efémero
  if (req.method === 'GET') {
    const reqUrl = new URL(req.url);
    const action = reqUrl.searchParams.get('action') || 'health';
    const checkedAt = new Date().toISOString();

    if (action === 'keepalive') {
      const providedToken = (req.headers.get('x-keepalive-token') || '').trim();
      if (!keepaliveSecret || !constantTimeEquals(providedToken, keepaliveSecret)) {
        return jsonResponse(401, { ok: false, error: 'UNAUTHORIZED_KEEPALIVE' }, origin);
      }
      await cleanupExpiredRelayObjects(supabaseAdmin, relayBucket);
      const { data, error } = await supabaseAdmin.rpc('ping_storage_keepalive');
      if (error) {
        return jsonResponse(
          503,
          { ok: false, available: false, state: 'temporarily_unavailable', errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' },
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

    if (action === 'relay-health') {
      const caller = await verifyFirebaseAuthHeader(req, firebaseProjectId);
      if (!caller) {
        return jsonResponse(401, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      await cleanupExpiredRelayObjects(supabaseAdmin, relayBucket);
      const monthKey = currentMonthKey();
      const [{ data: stateRow, error: stateErr }, { data: egressRow }] = await Promise.all([
        supabaseAdmin
          .from('storage_service_state')
          .select('total_bytes, asset_count, quota_limit_bytes')
          .eq('id', 1)
          .maybeSingle(),
        supabaseAdmin
          .from('relay_egress_ledger')
          .select('egress_bytes, egress_limit_bytes')
          .eq('month_key', monthKey)
          .maybeSingle(),
      ]);

      if (stateErr) {
        return jsonResponse(
          503,
          { ok: false, available: false, state: 'temporarily_unavailable', errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' },
          origin
        );
      }

      const storageUsedBytes = Number(stateRow?.total_bytes ?? 0);
      const storageMaxBytes = Number(stateRow?.quota_limit_bytes ?? DEFAULT_QUOTA_LIMIT_BYTES);
      const egressUsedBytes = Number(egressRow?.egress_bytes ?? 0);
      const egressMaxBytes = Number(egressRow?.egress_limit_bytes ?? DEFAULT_EGRESS_LIMIT_BYTES);

      const storageFull = storageUsedBytes >= storageMaxBytes;
      const egressFull = egressUsedBytes >= egressMaxBytes;
      const blocked = storageFull || egressFull;
      const errorCode = egressFull
        ? 'EGRESS_QUOTA_EXCEEDED'
        : storageFull
        ? 'STORAGE_QUOTA_EXCEEDED'
        : undefined;

      return jsonResponse(
        blocked ? 507 : 200,
        {
          ok: !blocked,
          available: !blocked,
          errorCode,
          storageUsedBytes,
          storageMaxBytes,
          egressUsedBytes,
          egressMaxBytes,
          monthKey,
          region,
          checkedAt,
        },
        origin
      );
    }

    if (action === 'relay-status') {
      const caller = await verifyFirebaseAuthHeader(req, firebaseProjectId);
      if (!caller) {
        return jsonResponse(401, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      const transferId = (reqUrl.searchParams.get('transferId') || '').trim();
      if (!VALID_TRANSFER_ID_REGEX.test(transferId)) {
        return jsonResponse(400, { ok: false, errorCode: 'INVALID_TRANSFER_ID' }, origin);
      }
      await cleanupExpiredRelayObjects(supabaseAdmin, relayBucket);

      const { data: rows, error: rowsErr } = await supabaseAdmin
        .from('relay_objects')
        .select('chunk_index, total_chunks, sender_uid, recipient_uid, expires_at')
        .eq('transfer_id', transferId)
        .order('chunk_index', { ascending: true });

      if (rowsErr) {
        return jsonResponse(503, { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' }, origin);
      }
      if (!rows || rows.length === 0) {
        return jsonResponse(
          200,
          { ok: true, exists: false, receivedIndices: [], nextExpectedIndex: 0, expired: false },
          origin
        );
      }
      const first = rows[0] as any;
      if (first.sender_uid !== caller.uid && first.recipient_uid !== caller.uid) {
        return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      const receivedIndices = rows.map((r: any) => Number(r.chunk_index)).sort((a, b) => a - b);
      let nextExpectedIndex = 0;
      const haveSet = new Set(receivedIndices);
      while (haveSet.has(nextExpectedIndex)) nextExpectedIndex++;

      return jsonResponse(
        200,
        {
          ok: true,
          exists: true,
          receivedIndices,
          nextExpectedIndex,
          totalChunks: Number(first.total_chunks),
          expired: Date.parse(first.expires_at) <= Date.now(),
        },
        origin
      );
    }

    if (action === 'relay-chunk') {
      const caller = await verifyFirebaseAuthHeader(req, firebaseProjectId);
      if (!caller) {
        return jsonResponse(401, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      const transferId = (reqUrl.searchParams.get('transferId') || '').trim();
      const chunkIndex = Number(reqUrl.searchParams.get('chunkIndex'));
      if (!VALID_TRANSFER_ID_REGEX.test(transferId) || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
        return jsonResponse(400, { ok: false, errorCode: 'INVALID_RELAY_PARAMS' }, origin);
      }

      const monthKey = currentMonthKey();
      const { data: egressRow } = await supabaseAdmin
        .from('relay_egress_ledger')
        .select('egress_bytes, egress_limit_bytes')
        .eq('month_key', monthKey)
        .maybeSingle();

      if (
        egressRow &&
        Number(egressRow.egress_bytes ?? 0) >= Number(egressRow.egress_limit_bytes ?? DEFAULT_EGRESS_LIMIT_BYTES)
      ) {
        return jsonResponse(507, { ok: false, errorCode: 'EGRESS_QUOTA_EXCEEDED' }, origin);
      }

      const { data: chunkRow } = await supabaseAdmin
        .from('relay_objects')
        .select('recipient_uid, object_path, iv_hex, sha256_hex, total_chunks, byte_size, expires_at')
        .eq('transfer_id', transferId)
        .eq('chunk_index', chunkIndex)
        .maybeSingle();

      if (!chunkRow) {
        return jsonResponse(404, { ok: false, errorCode: 'RELAY_CHUNK_NOT_FOUND' }, origin);
      }
      if (chunkRow.recipient_uid !== caller.uid) {
        return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      if (Date.parse(chunkRow.expires_at) <= Date.now()) {
        await cleanupExpiredRelayObjects(supabaseAdmin, relayBucket);
        return jsonResponse(410, { ok: false, errorCode: 'RELAY_TRANSFER_EXPIRED' }, origin);
      }

      const { data: fileBlob, error: dlErr } = await supabaseAdmin.storage
        .from(relayBucket)
        .download(chunkRow.object_path);

      if (dlErr || !fileBlob) {
        return jsonResponse(404, { ok: false, errorCode: 'RELAY_CHUNK_NOT_FOUND' }, origin);
      }

      const buf = await fileBlob.arrayBuffer();
      await supabaseAdmin.rpc('record_relay_egress', {
        p_month_key: monthKey,
        p_bytes: buf.byteLength,
      });

      return new Response(buf, {
        status: 200,
        headers: {
          ...buildCorsHeaders(origin),
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'no-store',
          'X-Chunk-IV': String(chunkRow.iv_hex),
          'X-Chunk-SHA256': String(chunkRow.sha256_hex),
          'X-Total-Chunks': String(chunkRow.total_chunks),
        },
      });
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

  // 2. Upload seguro de fotografia WebP ou chunk cifrado do Relay Efémero
  if (req.method === 'POST') {
    const reqUrl = new URL(req.url);
    const action = reqUrl.searchParams.get('action') || 'photo';

    if (action === 'relay-chunk') {
      await cleanupExpiredRelayObjects(supabaseAdmin, relayBucket);
      const transferId = (reqUrl.searchParams.get('transferId') || '').trim();
      const toUid = (reqUrl.searchParams.get('toUid') || '').trim();
      const chunkIndex = Number(reqUrl.searchParams.get('chunkIndex'));
      const totalChunks = Number(reqUrl.searchParams.get('totalChunks'));
      const ivHex = (reqUrl.searchParams.get('ivHex') || '').trim().toLowerCase();
      const sha256Hex = (reqUrl.searchParams.get('sha256Hex') || '').trim().toLowerCase();
      const expiresAtRaw = (reqUrl.searchParams.get('expiresAt') || '').trim();

      if (
        !VALID_TRANSFER_ID_REGEX.test(transferId) ||
        !VALID_UID_REGEX.test(toUid) ||
        toUid === caller.uid ||
        !Number.isInteger(chunkIndex) ||
        chunkIndex < 0 ||
        chunkIndex >= 64 ||
        !Number.isInteger(totalChunks) ||
        totalChunks < 1 ||
        totalChunks > 64 ||
        chunkIndex >= totalChunks ||
        !VALID_HEX_24_REGEX.test(ivHex) ||
        !VALID_HEX_64_REGEX.test(sha256Hex)
      ) {
        return jsonResponse(400, { ok: false, errorCode: 'INVALID_RELAY_PARAMS' }, origin);
      }

      const maxTtlMs = 48 * 60 * 60 * 1000;
      const parsedExpMs = Date.parse(expiresAtRaw);
      const effectiveExpMs = Number.isFinite(parsedExpMs)
        ? Math.min(Date.now() + maxTtlMs, Math.max(Date.now() + 60_000, parsedExpMs))
        : Date.now() + 24 * 60 * 60 * 1000;
      const expiresAtIso = new Date(effectiveExpMs).toISOString();

      let encBytes: Uint8Array;
      try {
        encBytes = new Uint8Array(await req.arrayBuffer());
      } catch {
        return jsonResponse(400, { ok: false, errorCode: 'STORAGE_UPLOAD_FAILED' }, origin);
      }
      if (encBytes.byteLength <= 0 || encBytes.byteLength > MAX_RELAY_CHUNK_BYTES) {
        return jsonResponse(413, { ok: false, errorCode: 'PHOTO_FILE_TOO_LARGE' }, origin);
      }

      const monthKey = currentMonthKey();
      const [{ data: stateRow, error: stateErr }, { data: egressRow }] = await Promise.all([
        supabaseAdmin
          .from('storage_service_state')
          .select('total_bytes, quota_limit_bytes')
          .eq('id', 1)
          .maybeSingle(),
        supabaseAdmin
          .from('relay_egress_ledger')
          .select('egress_bytes, egress_limit_bytes')
          .eq('month_key', monthKey)
          .maybeSingle(),
      ]);

      if (stateErr) {
        return jsonResponse(503, { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' }, origin);
      }
      const totalBytes = Number(stateRow?.total_bytes ?? 0);
      const maxBytes = Number(stateRow?.quota_limit_bytes ?? DEFAULT_QUOTA_LIMIT_BYTES);
      if (totalBytes + encBytes.byteLength > maxBytes) {
        return jsonResponse(
          507,
          { ok: false, errorCode: 'STORAGE_QUOTA_EXCEEDED', detail: 'STORAGE_QUOTA_GUARD_REACHED' },
          origin
        );
      }
      if (
        egressRow &&
        Number(egressRow.egress_bytes ?? 0) >= Number(egressRow.egress_limit_bytes ?? DEFAULT_EGRESS_LIMIT_BYTES)
      ) {
        return jsonResponse(
          507,
          { ok: false, errorCode: 'EGRESS_QUOTA_EXCEEDED', detail: 'EGRESS_QUOTA_GUARD_REACHED' },
          origin
        );
      }

      // SEC-001-F08: valida posse do transfer_id antes de escrever no bucket ou fazer upsert em relay_objects
      const { data: existingRows, error: existingErr } = await supabaseAdmin
        .from('relay_objects')
        .select('sender_uid, recipient_uid, total_chunks')
        .eq('transfer_id', transferId)
        .limit(64);

      if (existingErr) {
        return jsonResponse(503, { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' }, origin);
      }
      if (Array.isArray(existingRows) && existingRows.length > 0) {
        const ownershipMismatch = existingRows.some(
          (r: any) => r.sender_uid !== caller.uid || r.recipient_uid !== toUid
        );
        if (ownershipMismatch) {
          return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
        }
        const totalMismatch = existingRows.some((r: any) => Number(r.total_chunks) !== totalChunks);
        if (totalMismatch) {
          return jsonResponse(409, { ok: false, errorCode: 'RELAY_TRANSFER_MISMATCH' }, origin);
        }
      }

      const objectPath = `relay/${caller.uid}/${transferId}/${chunkIndex}.bin`;
      const { error: uploadErr } = await supabaseAdmin.storage
        .from(relayBucket)
        .upload(objectPath, encBytes, {
          contentType: 'application/octet-stream',
          cacheControl: '0',
          upsert: true,
        });

      if (uploadErr) {
        return jsonResponse(503, { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' }, origin);
      }

      const { error: ledgerErr } = await supabaseAdmin.from('relay_objects').upsert(
        {
          transfer_id: transferId,
          chunk_index: chunkIndex,
          total_chunks: totalChunks,
          sender_uid: caller.uid,
          recipient_uid: toUid,
          object_path: objectPath,
          iv_hex: ivHex,
          sha256_hex: sha256Hex,
          byte_size: encBytes.byteLength,
          expires_at: expiresAtIso,
        },
        { onConflict: 'transfer_id,chunk_index' }
      );

      if (ledgerErr) {
        await supabaseAdmin.storage.from(relayBucket).remove([objectPath]).catch(() => {});
        return jsonResponse(503, { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' }, origin);
      }

      return jsonResponse(
        200,
        { ok: true, transferId, chunkIndex, byteSize: encBytes.byteLength, expiresAt: expiresAtIso },
        origin
      );
    }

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
    if (hasDisallowedWebPMetadata(bytes)) {
      return jsonResponse(415, { ok: false, errorCode: 'PHOTO_METADATA_NOT_ALLOWED' }, origin);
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
        { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' },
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
        cacheControl: '300',
        upsert: false,
      });

    if (uploadErr) {
      const msg = (uploadErr.message || '').toLowerCase();
      const status = msg.includes('not found') || msg.includes('bucket') ? 404 : 503;
      const errorCode = status === 404 ? 'STORAGE_UNAVAILABLE' : 'STORAGE_TEMPORARILY_UNAVAILABLE';
      return jsonResponse(status, { ok: false, errorCode }, origin);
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
      // Rollback do novo objecto com fila durável caso a remoção imediata falhe
      await removeStoragePathsWithRetryQueue(supabaseAdmin, bucket, [newObjectPath], caller.uid, 'rollback');
      return jsonResponse(
        503,
        { ok: false, errorCode: 'STORAGE_TEMPORARILY_UNAVAILABLE' },
        origin
      );
    }

    // Limpeza pós-commit com fila durável para evitar órfãos permanentes
    const stalePaths: string[] = [];
    if (prevAsset?.object_path && prevAsset.object_path !== newObjectPath) {
      stalePaths.push(prevAsset.object_path);
    }
    const legacyAvatarPath = `datingPhotos/${caller.uid}/avatar.webp`;
    if (legacyAvatarPath !== newObjectPath && !stalePaths.includes(legacyAvatarPath)) {
      stalePaths.push(legacyAvatarPath);
    }
    if (stalePaths.length > 0) {
      await removeStoragePathsWithRetryQueue(supabaseAdmin, bucket, stalePaths, caller.uid, 'replaced');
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

  // 3. Exclusão segura (Relay Burn-after-ACK, próprio dono, Hard Delete ou moderação Admin)
  if (req.method === 'DELETE') {
    const reqUrl = new URL(req.url);
    const action = reqUrl.searchParams.get('action') || 'photo';

    if (action === 'relay-ack') {
      const transferId = (reqUrl.searchParams.get('transferId') || '').trim();
      if (!VALID_TRANSFER_ID_REGEX.test(transferId)) {
        return jsonResponse(400, { ok: false, errorCode: 'INVALID_TRANSFER_ID' }, origin);
      }
      const { data: rows } = await supabaseAdmin
        .from('relay_objects')
        .select('sender_uid, recipient_uid, object_path')
        .eq('transfer_id', transferId);

      if (!rows || rows.length === 0) {
        return jsonResponse(200, { ok: true, burned: true, count: 0 }, origin);
      }
      const allowed = rows.every((r: any) => r.recipient_uid === caller.uid || r.sender_uid === caller.uid);
      if (!allowed) {
        return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      const paths = rows.map((r: any) => r.object_path).filter(Boolean);
      if (paths.length > 0) {
        const ownerUid = String((rows[0] as any)?.sender_uid || caller.uid);
        await removeStoragePathsWithRetryQueue(supabaseAdmin, relayBucket, paths, ownerUid, 'deleted');
      }
      await supabaseAdmin.from('relay_objects').delete().eq('transfer_id', transferId);
      return jsonResponse(200, { ok: true, burned: true, count: paths.length }, origin);
    }

    if (action === 'relay-purge-user') {
      let targetUid = (reqUrl.searchParams.get('uid') || '').trim();
      if (!targetUid) targetUid = caller.uid;
      if (!VALID_UID_REGEX.test(targetUid)) {
        return jsonResponse(400, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      const isOwner = targetUid === caller.uid;
      const isAdmin = Boolean(caller.email && caller.email === adminEmail && caller.emailVerified);
      if (!isOwner && !isAdmin) {
        return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      const [{ data: sentRows }, { data: recvRows }] = await Promise.all([
        supabaseAdmin
          .from('relay_objects')
          .select('transfer_id, object_path, sender_uid')
          .eq('sender_uid', targetUid)
          .limit(200),
        supabaseAdmin
          .from('relay_objects')
          .select('transfer_id, object_path, sender_uid')
          .eq('recipient_uid', targetUid)
          .limit(200),
      ]);
      const allRows = [...(sentRows || []), ...(recvRows || [])] as Array<{
        transfer_id: string;
        object_path: string;
        sender_uid?: string;
      }>;
      const paths = Array.from(new Set(allRows.map((r) => r.object_path).filter(Boolean)));
      const transferIds = Array.from(new Set(allRows.map((r) => r.transfer_id).filter(Boolean)));
      let queued = 0;
      if (paths.length > 0) {
        const res = await removeStoragePathsWithRetryQueue(
          supabaseAdmin,
          relayBucket,
          paths,
          targetUid,
          'account_deleted'
        );
        queued = res.queued;
      }
      if (transferIds.length > 0) {
        await supabaseAdmin.from('relay_objects').delete().in('transfer_id', transferIds);
      }
      await processStorageCleanupQueue(supabaseAdmin);
      return jsonResponse(200, { ok: true, purged: true, count: paths.length, queued }, origin);
    }

    if (action === 'photo-stale') {
      const requestedPath = (reqUrl.searchParams.get('photoPath') || '').trim();
      const match = VALID_PATH_REGEX.exec(requestedPath);
      if (!match || match[1] !== caller.uid) {
        return jsonResponse(403, { ok: false, errorCode: 'STORAGE_PERMISSION_DENIED' }, origin);
      }
      const { data: activeAsset } = await supabaseAdmin
        .from('photo_assets')
        .select('object_path')
        .eq('uid', caller.uid)
        .maybeSingle();
      if (activeAsset?.object_path === requestedPath) {
        return jsonResponse(200, { ok: true, deleted: false, reason: 'ACTIVE_ASSET' }, origin);
      }
      const res = await removeStoragePathsWithRetryQueue(
        supabaseAdmin,
        bucket,
        [requestedPath],
        caller.uid,
        'rollback'
      );
      return jsonResponse(200, { ok: true, deleted: res.ok, queued: res.queued }, origin);
    }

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

    const rmRes = await removeStoragePathsWithRetryQueue(
      supabaseAdmin,
      bucket,
      Array.from(toRemove),
      targetUid,
      isOwner ? 'deleted' : 'moderation'
    );
    await supabaseAdmin.from('photo_assets').delete().eq('uid', targetUid);

    return jsonResponse(200, { ok: true, deleted: rmRes.ok, queued: rmRes.queued, uid: targetUid }, origin);
  }

  return jsonResponse(405, { ok: false, error: 'METHOD_NOT_ALLOWED' }, origin);
});
