/**
 * Talk2TM — Verificação E2E / Integração em Runtime de `activity-checkin` (SEC-001-F07)
 *
 * Valida ponta-a-ponta o endpoint real da Supabase Edge Function `activity-checkin`
 * em conjunto com Firebase Auth (ID Token RS256), Firestore publicado e rate limit
 * persistente em Postgres (`public.activity_checkin_attempts`):
 *
 * 1. Rejeição 401 sem token e com token inválido.
 * 2. Rejeição 400 para códigos inválidos/curtos em `probeActivityId` único (`crypto.randomUUID()`).
 * 3. Ativação e persistência do rate limit / cooldown (HTTP 429 + `Retry-After`)
 *    na 5.ª tentativa consecutiva e bloqueio na 6.ª tentativa antes de ler o Firestore.
 * 4. Bloqueio direto de escrita do cliente em `checkIn.verifiedBy` (`permission-denied`).
 * 5. Rejeição 403 (`CHECKIN_INVALID_CODE`) para código errado de tamanho válido
 *    contra atividade real confirmada dentro da janela `[scheduledAt - 15m, expiresAt]`.
 * 6. Sucesso 200 com token Firebase válido + código correto, confirmando via
 *    `getDocFromServer` que `FIREBASE_SERVICE_ACCOUNT_JSON` gravou `uidB` em
 *    `checkIn.verifiedBy` no Firestore sem alterar `checkIn.codeHash`.
 * 7. Idempotência (2.ª chamada válida retorna 200 com `alreadyVerified: true`).
 * 8. Limpeza rigorosa em `finally` (nunca engole erros):
 *    - Tenta cancelar a atividade via cliente (Conta A).
 *    - Se falhar/recusar (ou se `FIREBASE_SERVICE_ACCOUNT_JSON` estiver presente),
 *      aplica fallback físico `DELETE` via service account.
 *    - Limpa as linhas de sonda em `public.activity_checkin_attempts` via
 *      `SUPABASE_SERVICE_ROLE_KEY`.
 *    - Se qualquer passo de limpeza falhar ou ficar pendente, lista explicitamente
 *      todos os recursos não limpos e sai com código de erro (`1`).
 *
 * Variáveis obrigatórias:
 * - LIVE_CHECKIN_EMAIL_A, LIVE_CHECKIN_PASS_A (criador)
 * - LIVE_CHECKIN_EMAIL_B, LIVE_CHECKIN_PASS_B (participante que faz check-in)
 * - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (para limpeza garantida de rate limit)
 *
 * Variáveis recomendadas / fallback:
 * - FIREBASE_SERVICE_ACCOUNT_JSON (fallback físico DELETE no Firestore)
 * - LIVE_CHECKIN_ENDPOINT (padrão: DEFAULT_ACTIVITY_CHECKIN_ENDPOINT)
 *
 * Segurança de logs: nunca regista senhas, tokens JWT, chaves, segredos ou códigos em claro.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';

const DEFAULT_ENDPOINT =
  'https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/activity-checkin';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';

interface AuditEntry {
  timestamp: string;
  event: string;
  status?: number;
  code?: string;
  retryAfterSec?: number;
  activityId?: string;
  probeActivityId?: string;
  uidA?: string;
  uidB?: string;
  detail?: string;
  error?: string;
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[JWT_REDACTED]')
    .slice(0, 400);
}

function logAudit(entry: Omit<AuditEntry, 'timestamp'>): void {
  const payload: AuditEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  if (payload.error) {
    payload.error = sanitizeErrorMessage(payload.error);
  }
  console.log(`[AUDIT] ${JSON.stringify(payload)}`);
}

function getFirebaseConfig() {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  }
  return value;
}

function resolveEndpoint(): string {
  const raw =
    process.env.LIVE_CHECKIN_ENDPOINT?.trim() ||
    process.env.VITE_ACTIVITY_CHECKIN_ENDPOINT?.trim() ||
    DEFAULT_ENDPOINT;
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'https:' &&
    parsed.hostname !== 'localhost' &&
    parsed.hostname !== '127.0.0.1'
  ) {
    throw new Error('LIVE_CHECKIN_ENDPOINT deve usar HTTPS (ou localhost/127.0.0.1).');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function sha256HexUtf8(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function computeActivityCheckInHash(activityId: string, rawCode: string): string {
  const normalized = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return sha256HexUtf8(`talk2tm:activity-checkin:v1:${activityId}:${normalized}`);
}

function generateTestCheckInCode(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(10);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERÇÃO FALHOU: ${msg}`);
  }
}

async function postCheckIn(
  endpoint: string,
  body: Record<string, unknown>,
  bearerToken?: string
): Promise<{ status: number; headers: Headers; json: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  let json: Record<string, unknown> = {};
  try {
    const parsed = await resp.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      json = parsed as Record<string, unknown>;
    }
  } catch {
    json = {};
  }
  return { status: resp.status, headers: resp.headers, json };
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function deleteFirestoreDocWithServiceAccount(
  projectId: string,
  activityId: string,
  rawServiceAccountJson: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  let sa: { client_email?: string; private_key?: string };
  try {
    sa = JSON.parse(rawServiceAccountJson) as {
      client_email?: string;
      private_key?: string;
    };
  } catch {
    return { ok: false, error: 'FIREBASE_SERVICE_ACCOUNT_JSON inválido (JSON malformado)' };
  }

  const clientEmail = String(sa.client_email || '').trim();
  const privateKey = String(sa.private_key || '').replace(/\\n/g, '\n').trim();
  if (!clientEmail || !privateKey.includes('BEGIN PRIVATE KEY')) {
    return { ok: false, error: 'FIREBASE_SERVICE_ACCOUNT_JSON sem client_email ou private_key válidos' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: FIRESTORE_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 300,
    })
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${signingInput}.${signature}`;

  const tokenResp = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!tokenResp.ok) {
    return { ok: false, status: tokenResp.status, error: `Falha ao obter token OAuth2 (HTTP ${tokenResp.status})` };
  }
  const tokenData = (await tokenResp.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    return { ok: false, error: 'Resposta OAuth2 sem access_token' };
  }

  const delUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/activities/${encodeURIComponent(activityId)}`;
  const delResp = await fetch(delUrl, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (delResp.ok || delResp.status === 404) {
    return { ok: true, status: delResp.status };
  }
  return { ok: false, status: delResp.status, error: `DELETE físico recusado (HTTP ${delResp.status})` };
}

async function resetSupabaseRateLimitRow(
  supabaseUrl: string,
  serviceRoleKey: string,
  uid: string,
  activityId: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const cleanUrl = supabaseUrl.replace(/\/+$/, '');
  const resp = await fetch(`${cleanUrl}/rest/v1/rpc/reset_activity_checkin_attempts`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_uid: uid,
      p_activity_id: activityId,
    }),
  });
  if (resp.ok) {
    return { ok: true, status: resp.status };
  }
  return {
    ok: false,
    status: resp.status,
    error: `RPC reset_activity_checkin_attempts falhou (HTTP ${resp.status})`,
  };
}

async function main(): Promise<void> {
  const emailA = getRequiredEnv('LIVE_CHECKIN_EMAIL_A');
  const passA = getRequiredEnv('LIVE_CHECKIN_PASS_A');
  const emailB = getRequiredEnv('LIVE_CHECKIN_EMAIL_B');
  const passB = getRequiredEnv('LIVE_CHECKIN_PASS_B');
  if (emailA.toLowerCase() === emailB.toLowerCase()) {
    throw new Error('LIVE_CHECKIN_EMAIL_A e LIVE_CHECKIN_EMAIL_B devem ser duas contas distintas.');
  }

  const endpoint = resolveEndpoint();
  const cfg = getFirebaseConfig();
  const projectId = String(cfg.projectId || 'gen-lang-client-0618196986');
  const app = getApps().length ? getApps()[0] : initializeApp(cfg);
  const auth = getAuth(app);
  const db = getFirestore(app);

  // IDs únicos por execução via crypto.randomUUID() para evitar qualquer colisão de rate limit ou doc.
  const activityId = `act_live_ck_${crypto.randomUUID()}`;
  const probeActivityId = `act_live_rl_${crypto.randomUUID()}`;
  const validCode = generateTestCheckInCode();
  const initialHash = computeActivityCheckInHash(activityId, validCode);
  const cancelledHash = sha256HexUtf8(
    `talk2tm:activity-invalidated:v1:${activityId}:${crypto.randomUUID()}`
  );

  let uidA = '';
  let uidB = '';
  let activityCreated = false;
  let activityCancelled = false;
  let activityHardDeleted = false;
  let probeRateLimitTouched = false;
  let activityRateLimitTouched = false;
  let checkInSucceeded = false;

  const testErrors: string[] = [];
  const cleanupErrors: string[] = [];
  const uncleanedResources: string[] = [];

  logAudit({
    event: 'run_start',
    activityId,
    probeActivityId,
    detail: `endpoint=${endpoint} projectId=${projectId}`,
  });

  try {
    // 1. Sem token -> 401
    const noTokenRes = await postCheckIn(endpoint, { activityId: probeActivityId, code: 'BAD' });
    logAudit({
      event: 'no_token_probe',
      status: noTokenRes.status,
      code: String(noTokenRes.json.code || ''),
      probeActivityId,
    });
    assert(
      noTokenRes.status === 401 && noTokenRes.json.code === 'AUTH_REQUIRED',
      `Esperava 401 AUTH_REQUIRED sem token, recebeu ${noTokenRes.status} (${String(noTokenRes.json.code || '')})`
    );

    // 2. Token inválido -> 401
    const badTokenRes = await postCheckIn(
      endpoint,
      { activityId: probeActivityId, code: 'BAD' },
      'invalid.jwt.token'
    );
    logAudit({
      event: 'bad_token_probe',
      status: badTokenRes.status,
      code: String(badTokenRes.json.code || ''),
      probeActivityId,
    });
    assert(
      badTokenRes.status === 401 && badTokenRes.json.code === 'AUTH_REQUIRED',
      `Esperava 401 AUTH_REQUIRED com token inválido, recebeu ${badTokenRes.status} (${String(badTokenRes.json.code || '')})`
    );

    // 3. Autentica Conta A e Conta B (distintas e não-anónimas)
    const credA = await signInWithEmailAndPassword(auth, emailA, passA);
    assert(!credA.user.isAnonymous, 'Conta A não pode ser anónima.');
    uidA = credA.user.uid;
    await signOut(auth);

    const credB = await signInWithEmailAndPassword(auth, emailB, passB);
    assert(!credB.user.isAnonymous, 'Conta B não pode ser anónima.');
    uidB = credB.user.uid;
    assert(uidA !== uidB, 'Conta A e Conta B devem ter UIDs distintos.');
    const idTokenB = await credB.user.getIdToken(true);

    logAudit({
      event: 'auth_ready',
      uidA,
      uidB,
      activityId,
      probeActivityId,
    });

    // 4. Rate limit persistente em probeActivityId único (sem poluir a atividade real)
    probeRateLimitTouched = true;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const rlRes = await postCheckIn(
        endpoint,
        { activityId: probeActivityId, code: 'BAD' },
        idTokenB
      );
      logAudit({
        event: `ratelimit_attempt_${attempt}`,
        status: rlRes.status,
        code: String(rlRes.json.code || ''),
        probeActivityId,
        uidB,
      });
      assert(
        rlRes.status === 400 && rlRes.json.code === 'CHECKIN_INVALID_CODE',
        `Tentativa curta ${attempt}: esperava 400 CHECKIN_INVALID_CODE, recebeu ${rlRes.status} (${String(rlRes.json.code || '')})`
      );
    }

    const rlLockRes = await postCheckIn(
      endpoint,
      { activityId: probeActivityId, code: 'BAD' },
      idTokenB
    );
    const retryAfterSec =
      typeof rlLockRes.json.retryAfterSec === 'number' ? rlLockRes.json.retryAfterSec : undefined;
    logAudit({
      event: 'ratelimit_lock_attempt_5',
      status: rlLockRes.status,
      code: String(rlLockRes.json.code || ''),
      retryAfterSec,
      probeActivityId,
      uidB,
    });
    assert(
      rlLockRes.status === 429 &&
        rlLockRes.json.code === 'CHECKIN_COOLDOWN' &&
        typeof retryAfterSec === 'number' &&
        retryAfterSec > 0 &&
        Boolean(rlLockRes.headers.get('retry-after')),
      `Tentativa 5: esperava 429 CHECKIN_COOLDOWN com Retry-After, recebeu ${rlLockRes.status} (${String(rlLockRes.json.code || '')})`
    );

    const rlBlockedRes = await postCheckIn(
      endpoint,
      { activityId: probeActivityId, code: 'WRONG9999' },
      idTokenB
    );
    logAudit({
      event: 'ratelimit_blocked_attempt_6',
      status: rlBlockedRes.status,
      code: String(rlBlockedRes.json.code || ''),
      probeActivityId,
      uidB,
    });
    assert(
      rlBlockedRes.status === 429 && rlBlockedRes.json.code === 'CHECKIN_COOLDOWN',
      `Tentativa 6 (durante cooldown): esperava 429 CHECKIN_COOLDOWN, recebeu ${rlBlockedRes.status} (${String(rlBlockedRes.json.code || '')})`
    );

    // 5. Cria atividade temporária como Conta A (scheduledAt = agora + 10 min)
    await signOut(auth);
    await signInWithEmailAndPassword(auth, emailA, passA);
    const nowMs = Date.now();
    await setDoc(doc(db, 'activities', activityId), {
      activityId,
      creatorId: uidA,
      participantIds: [uidA, uidB],
      type: 'coffee',
      description: 'SEC-001-F07 live verification probe (auto-cancelled)',
      location: { city: 'ProbeCity', publicSpot: 'Public Spot' },
      scheduledAt: Timestamp.fromMillis(nowMs + 10 * 60_000),
      expiresAt: Timestamp.fromMillis(nowMs + 24 * 3600_000),
      status: 'open',
      confirmations: { [uidA]: 'accepted', [uidB]: 'pending' },
      checkIn: { codeHash: initialHash, verifiedBy: [] },
      createdAt: Timestamp.fromMillis(nowMs),
      updatedAt: Timestamp.fromMillis(nowMs),
    });
    activityCreated = true;
    logAudit({ event: 'activity_created', activityId, uidA, uidB });

    // 6. Conta B confirma a atividade
    await signOut(auth);
    const credB2 = await signInWithEmailAndPassword(auth, emailB, passB);
    const freshTokenB = await credB2.user.getIdToken(true);
    await updateDoc(doc(db, 'activities', activityId), {
      confirmations: { [uidA]: 'accepted', [uidB]: 'accepted' },
      status: 'confirmed',
      updatedAt: Timestamp.now(),
    });
    logAudit({ event: 'activity_confirmed', activityId, uidB });

    // 7. Confirma que escrita direta do cliente em checkIn.verifiedBy falha em produção
    let directWriteBlocked = false;
    try {
      await updateDoc(doc(db, 'activities', activityId), {
        checkIn: { codeHash: initialHash, verifiedBy: [uidB] },
        updatedAt: Timestamp.now(),
      });
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      if (
        code === 'permission-denied' ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('Missing or insufficient permissions')
      ) {
        directWriteBlocked = true;
      } else {
        throw err;
      }
    }
    logAudit({
      event: 'direct_client_write_blocked',
      activityId,
      uidB,
      detail: `blocked=${directWriteBlocked}`,
    });
    assert(directWriteBlocked, 'Escrita direta de checkIn.verifiedBy pelo cliente deveria ter sido bloqueada.');

    // 8. Código errado de tamanho válido -> 403 CHECKIN_INVALID_CODE
    activityRateLimitTouched = true;
    const wrongCodeRes = await postCheckIn(
      endpoint,
      { activityId, code: 'ZZZZ9999' },
      freshTokenB
    );
    logAudit({
      event: 'wrong_valid_code',
      status: wrongCodeRes.status,
      code: String(wrongCodeRes.json.code || ''),
      activityId,
      uidB,
    });
    assert(
      wrongCodeRes.status === 403 && wrongCodeRes.json.code === 'CHECKIN_INVALID_CODE',
      `Esperava 403 CHECKIN_INVALID_CODE para código errado, recebeu ${wrongCodeRes.status} (${String(wrongCodeRes.json.code || '')})`
    );

    // 9. Código correto -> 200 e escrita efetiva em Firestore via FIREBASE_SERVICE_ACCOUNT_JSON
    const okRes = await postCheckIn(
      endpoint,
      { activityId, code: validCode },
      freshTokenB
    );
    logAudit({
      event: 'valid_checkin',
      status: okRes.status,
      code: okRes.json.ok === true ? 'OK' : String(okRes.json.code || ''),
      activityId,
      uidB,
      detail: `alreadyVerified=${String(okRes.json.alreadyVerified)}`,
    });
    assert(
      okRes.status === 200 &&
        okRes.json.ok === true &&
        Array.isArray(okRes.json.verifiedBy) &&
        okRes.json.verifiedBy.includes(uidB) &&
        okRes.json.alreadyVerified === false,
      `Esperava 200 ok com uidB em verifiedBy, recebeu ${okRes.status} (${String(okRes.json.code || '')})`
    );
    checkInSucceeded = true;

    // 10. Lê diretamente do servidor Firestore para provar escrita privilegiada + hash intacto
    const serverSnap = await getDocFromServer(doc(db, 'activities', activityId));
    assert(serverSnap.exists(), 'Atividade temporária deve existir no servidor Firestore.');
    const serverData = serverSnap.data() as {
      checkIn?: { codeHash?: string; verifiedBy?: string[] };
    };
    assert(
      Array.isArray(serverData.checkIn?.verifiedBy) && serverData.checkIn!.verifiedBy.includes(uidB),
      'Firestore não contém uidB em checkIn.verifiedBy após resposta 200.'
    );
    assert(
      serverData.checkIn?.codeHash === initialHash,
      'checkIn.codeHash não deveria ter sido alterado pela Edge Function.'
    );
    logAudit({
      event: 'firestore_server_verified',
      activityId,
      uidB,
      detail: 'verifiedBy_contains_uidB=true codeHash_intact=true',
    });

    // 11. Idempotência: repetir o mesmo pedido válido retorna 200 com alreadyVerified: true
    const idemRes = await postCheckIn(
      endpoint,
      { activityId, code: validCode },
      freshTokenB
    );
    logAudit({
      event: 'idempotent_checkin',
      status: idemRes.status,
      code: idemRes.json.ok === true ? 'OK' : String(idemRes.json.code || ''),
      activityId,
      uidB,
      detail: `alreadyVerified=${String(idemRes.json.alreadyVerified)}`,
    });
    assert(
      idemRes.status === 200 &&
        idemRes.json.ok === true &&
        idemRes.json.alreadyVerified === true,
      `Esperava 200 idempotente (alreadyVerified: true), recebeu ${idemRes.status} (${String(idemRes.json.code || '')})`
    );
  } catch (err) {
    const message = sanitizeErrorMessage(err);
    testErrors.push(message);
    logAudit({ event: 'test_failure', activityId, probeActivityId, uidA, uidB, error: message });
  } finally {
    // a) Sempre tenta cancelar a atividade temporária via cliente (Conta A).
    if (activityCreated) {
      try {
        await signOut(auth);
        await signInWithEmailAndPassword(auth, emailA, passA);
        await updateDoc(doc(db, 'activities', activityId), {
          status: 'cancelled',
          checkIn: { codeHash: cancelledHash, verifiedBy: [] },
          lastEditedByUid: uidA,
          updatedAt: Timestamp.now(),
        });
        activityCancelled = true;
        logAudit({ event: 'cleanup_client_cancel_ok', activityId, uidA });
      } catch (err) {
        const msg = sanitizeErrorMessage(err);
        cleanupErrors.push(`cancelamento_cliente(${activityId}): ${msg}`);
        logAudit({ event: 'cleanup_client_cancel_failed', activityId, uidA, error: msg });
      }
    }

    // b) Fallback físico via FIREBASE_SERVICE_ACCOUNT_JSON:
    //    - Obrigatório se o cancelamento via cliente falhou.
    //    - Executado também sempre que a variável estiver definida para não deixar doc residual.
    const saJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || '';
    if (activityCreated && (!activityCancelled || saJson)) {
      if (!saJson) {
        uncleanedResources.push(
          `firestore:activities/${activityId} (cancelamento via cliente falhou e FIREBASE_SERVICE_ACCOUNT_JSON ausente)`
        );
      } else {
        try {
          const delResult = await deleteFirestoreDocWithServiceAccount(projectId, activityId, saJson);
          if (delResult.ok) {
            activityHardDeleted = true;
            logAudit({
              event: 'cleanup_firestore_hard_delete_ok',
              status: delResult.status,
              activityId,
            });
          } else {
            const msg = delResult.error || 'falha desconhecida no DELETE físico';
            cleanupErrors.push(`delete_fisico(${activityId}): ${msg}`);
            uncleanedResources.push(`firestore:activities/${activityId} (${msg})`);
            logAudit({
              event: 'cleanup_firestore_hard_delete_failed',
              status: delResult.status,
              activityId,
              error: msg,
            });
          }
        } catch (err) {
          const msg = sanitizeErrorMessage(err);
          cleanupErrors.push(`delete_fisico(${activityId}): ${msg}`);
          uncleanedResources.push(`firestore:activities/${activityId} (${msg})`);
          logAudit({ event: 'cleanup_firestore_hard_delete_failed', activityId, error: msg });
        }
      }
    } else if (activityCreated && activityCancelled && !activityHardDeleted) {
      logAudit({
        event: 'cleanup_firestore_cancelled_only',
        activityId,
        detail: 'allow delete: if false para clientes; doc ficou cancelado/inativo',
      });
    }

    // c) Limpeza obrigatória das linhas de sonda em public.activity_checkin_attempts
    const supabaseUrl = process.env.SUPABASE_URL?.trim() || '';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const rowsToClean: string[] = [];
    if (probeRateLimitTouched && uidB) rowsToClean.push(probeActivityId);
    if (activityRateLimitTouched && uidB && (!checkInSucceeded || (supabaseUrl && serviceRoleKey))) {
      rowsToClean.push(activityId);
    }

    if (rowsToClean.length > 0) {
      if (!supabaseUrl || !serviceRoleKey) {
        for (const id of rowsToClean) {
          const resource = `supabase:public.activity_checkin_attempts(${uidB}, ${id}) (SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausente)`;
          uncleanedResources.push(resource);
          cleanupErrors.push(`limpeza_rate_limit(${id}): credenciais Supabase ausentes`);
        }
        logAudit({
          event: 'cleanup_ratelimit_skipped_missing_env',
          uidB,
          detail: `pendentes=${rowsToClean.join(',')}`,
        });
      } else {
        for (const id of rowsToClean) {
          try {
            const rlClean = await resetSupabaseRateLimitRow(supabaseUrl, serviceRoleKey, uidB, id);
            if (rlClean.ok) {
              logAudit({
                event: 'cleanup_ratelimit_ok',
                status: rlClean.status,
                activityId: id,
                uidB,
              });
            } else {
              const msg = rlClean.error || 'falha desconhecida ao limpar rate limit';
              cleanupErrors.push(`limpeza_rate_limit(${id}): ${msg}`);
              uncleanedResources.push(`supabase:public.activity_checkin_attempts(${uidB}, ${id}) (${msg})`);
              logAudit({
                event: 'cleanup_ratelimit_failed',
                status: rlClean.status,
                activityId: id,
                uidB,
                error: msg,
              });
            }
          } catch (err) {
            const msg = sanitizeErrorMessage(err);
            cleanupErrors.push(`limpeza_rate_limit(${id}): ${msg}`);
            uncleanedResources.push(`supabase:public.activity_checkin_attempts(${uidB}, ${id}) (${msg})`);
            logAudit({ event: 'cleanup_ratelimit_failed', activityId: id, uidB, error: msg });
          }
        }
      }
    }

    // d) Sign out explícito (sem engolir erro)
    try {
      await signOut(auth);
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      cleanupErrors.push(`signOut: ${msg}`);
      logAudit({ event: 'cleanup_signout_failed', error: msg });
    }
  }

  if (uncleanedResources.length > 0 || cleanupErrors.length > 0) {
    console.error('\n\x1b[31m✖ Recursos pendentes de limpeza / erros em finally:\x1b[0m');
    for (const err of cleanupErrors) {
      console.error(`  - ERRO: ${err}`);
    }
    for (const res of uncleanedResources) {
      console.error(`  - NÃO LIMPO: ${res}`);
    }
  }

  if (testErrors.length > 0 || cleanupErrors.length > 0 || uncleanedResources.length > 0) {
    logAudit({
      event: 'run_failed',
      activityId,
      probeActivityId,
      uidA,
      uidB,
      detail: `testErrors=${testErrors.length} cleanupErrors=${cleanupErrors.length} uncleanedResources=${uncleanedResources.length}`,
    });
    process.exit(1);
  }

  logAudit({
    event: 'run_passed',
    activityId,
    probeActivityId,
    uidA,
    uidB,
    detail: `activityCancelled=${activityCancelled} activityHardDeleted=${activityHardDeleted}`,
  });
  console.log('\n\x1b[32m✔ Verificação E2E/integração live de SEC-001-F07 concluída e limpa com 100% de aprovação.\x1b[0m');
  process.exit(0);
}

main().catch((err) => {
  const msg = sanitizeErrorMessage(err);
  logAudit({ event: 'run_fatal', error: msg });
  console.error('\x1b[31m✖ Falha fatal na verificação live de activity-checkin:\x1b[0m', msg);
  process.exit(1);
});
