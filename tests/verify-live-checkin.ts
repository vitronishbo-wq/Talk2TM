/**
 * Talk2TM — Verificação E2E / Integração em Runtime de `activity-checkin` (SEC-001-F07)
 *
 * Autenticação: exclusivamente via Custom Tokens RS256 (especificação Firebase Admin
 * `createCustomToken`) + Client SDK `signInWithCustomToken`, sem fallback
 * `signInWithEmailAndPassword` e sem adicionar `firebase-admin` ao `package.json`
 * (usa Node 22 `crypto` nativo + Google OAuth2/Identity Toolkit/Firestore REST APIs,
 * seguindo o mesmo padrão de `scripts/reset-accounts.mjs`).
 *
 * Validações executadas em runtime contra o endpoint real `activity-checkin`:
 * 1. Fail-fast explícito para secrets (`FIREBASE_SERVICE_ACCOUNT_JSON` ou
 *    `FIREBASE_SERVICE_ACCOUNT`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) e
 *    validação estrita `serviceAccount.project_id === clientConfig.projectId`.
 * 2. Rejeição 401 sem token e com token inválido.
 * 3. Rejeição 400 (`1..4`) e cooldown persistente 429 + `Retry-After` (`5..6`) em
 *    `probeActivityId` único (`crypto.randomUUID()`).
 * 4. Contas Firebase descartáveis A/B com `users/{uid}` e `userProfiles/{talk2tmId}`
 *    semeados via credencial admin (cumprindo `isCallerActive()` em `firestore.rules`).
 * 5. Bloqueio direto de escrita do cliente em `checkIn.verifiedBy` (`permission-denied`).
 * 6. Rejeição 403 (`CHECKIN_INVALID_CODE`) para código errado de tamanho válido.
 * 7. Aprovação 200 com código correto + confirmação via `getDocFromServer` em
 *    `checkIn.verifiedBy` (`codeHash` intacto) + idempotência (`alreadyVerified: true`).
 * 8. Limpeza rigorosa em `finally` (nunca mascara ausência de limpeza admin):
 *    - Cancela a atividade via cliente (Conta A).
 *    - Remove fisicamente todos os docs Firestore criados (`activities/*`, `users/*`,
 *      `userProfiles/*`) via Service Account REST API.
 *    - Remove as contas Firebase descartáveis via `accounts:batchDelete`.
 *    - Limpa todas as linhas de sonda em `public.activity_checkin_attempts` via
 *      `SUPABASE_SERVICE_ROLE_KEY`.
 *    - Lista explicitamente qualquer recurso pendente/erro e sai com código `1`.
 *
 * Nunca regista chaves, tokens JWT, segredos ou códigos de check-in em claro.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInWithCustomToken, signOut } from 'firebase/auth';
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
const CUSTOM_TOKEN_AUDIENCE =
  'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';
const ADMIN_SCOPES =
  'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore';

interface ServiceAccountConfig {
  projectId: string;
  clientEmail: string;
  privateKeyPem: string;
}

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

function getFirebaseConfig(): { projectId: string; [key: string]: unknown } {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
  const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  if (!projectId) {
    throw new Error('firebase-applet-config.json não define projectId.');
  }
  return { ...parsed, projectId };
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Secret/variável obrigatória ausente: ${name}`);
  }
  return value;
}

function resolveServiceAccountRaw(): string {
  const primary = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || '';
  if (primary) return primary;
  const fallback = process.env.FIREBASE_SERVICE_ACCOUNT?.trim() || '';
  if (fallback) return fallback;
  throw new Error(
    'Secret obrigatório ausente: FIREBASE_SERVICE_ACCOUNT_JSON (ou FIREBASE_SERVICE_ACCOUNT).'
  );
}

function loadAndValidateServiceAccount(
  rawJson: string,
  expectedClientProjectId: string
): ServiceAccountConfig {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON inválido (JSON malformado).');
  }

  const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const privateKeyRaw = typeof parsed.private_key === 'string' ? parsed.private_key : '';
  const privateKeyPem = privateKeyRaw.replace(/\\n/g, '\n').trim();

  if (!projectId || !clientEmail || !privateKeyPem.includes('BEGIN PRIVATE KEY')) {
    throw new Error(
      'Service account inválida: project_id, client_email e private_key PEM são obrigatórios.'
    );
  }
  if (projectId !== expectedClientProjectId) {
    throw new Error(
      `Divergência de projeto Firebase: serviceAccount.project_id (${projectId}) !== clientConfig.projectId (${expectedClientProjectId}).`
    );
  }

  return { projectId, clientEmail, privateKeyPem };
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

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function signRs256Jwt(claims: Record<string, unknown>, privateKeyPem: string): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  return `${signingInput}.${base64UrlEncode(signer.sign(privateKeyPem))}`;
}

/**
 * Equivalente nativo a Firebase Admin SDK `getAuth().createCustomToken(uid)`.
 * Aceito diretamente pelo Client SDK `signInWithCustomToken(auth, token)`.
 */
function createCustomToken(sa: ServiceAccountConfig, uid: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  return signRs256Jwt(
    {
      iss: sa.clientEmail,
      sub: sa.clientEmail,
      aud: CUSTOM_TOKEN_AUDIENCE,
      iat: nowSec,
      exp: nowSec + 3600,
      uid,
    },
    sa.privateKeyPem
  );
}

async function getGoogleAdminAccessToken(sa: ServiceAccountConfig): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const assertion = signRs256Jwt(
    {
      iss: sa.clientEmail,
      scope: ADMIN_SCOPES,
      aud: GOOGLE_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    },
    sa.privateKeyPem
  );

  const tokenResp = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!tokenResp.ok) {
    throw new Error(`Falha ao obter token OAuth2 admin (HTTP ${tokenResp.status}).`);
  }
  const tokenData = (await tokenResp.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error('Resposta OAuth2 admin sem access_token.');
  }
  return tokenData.access_token;
}

function buildFirestoreDocUrl(projectId: string, docPath: string): string {
  const encodedPath = docPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodedPath}`;
}

async function upsertFirestoreAdminDoc(
  projectId: string,
  accessToken: string,
  docPath: string,
  fields: Record<string, unknown>
): Promise<void> {
  const resp = await fetch(buildFirestoreDocUrl(projectId, docPath), {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!resp.ok) {
    throw new Error(`Falha ao semear ${docPath} via admin (HTTP ${resp.status}).`);
  }
}

async function deleteFirestoreAdminDoc(
  projectId: string,
  accessToken: string,
  docPath: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const resp = await fetch(buildFirestoreDocUrl(projectId, docPath), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (resp.ok || resp.status === 404) {
    return { ok: true, status: resp.status };
  }
  return { ok: false, status: resp.status, error: `DELETE ${docPath} recusado (HTTP ${resp.status})` };
}

async function deleteDisposableAuthUsers(
  projectId: string,
  accessToken: string,
  uids: string[]
): Promise<{ ok: boolean; failedUids: string[]; error?: string }> {
  if (uids.length === 0) return { ok: true, failedUids: [] };
  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:batchDelete`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ localIds: uids, force: true }),
    }
  );
  if (!resp.ok) {
    return {
      ok: false,
      failedUids: [...uids],
      error: `accounts:batchDelete falhou (HTTP ${resp.status})`,
    };
  }
  const result = (await resp.json()) as {
    errors?: Array<{ localId?: string; message?: string }>;
  };
  if (Array.isArray(result.errors) && result.errors.length > 0) {
    const realErrors = result.errors.filter(
      (e) => !String(e?.message || '').toUpperCase().includes('USER_NOT_FOUND')
    );
    if (realErrors.length > 0) {
      return {
        ok: false,
        failedUids: realErrors.map((e) => String(e.localId || 'unknown')),
        error: `accounts:batchDelete retornou ${realErrors.length} erro(s)`,
      };
    }
  }
  return { ok: true, failedUids: [] };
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

function generateProbeTalk2tmId(suffix: string): string {
  const digits = String(crypto.randomInt(1000, 9999));
  return `TM-PRB${suffix}-${digits}`;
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
  // 1. Fail-fast de todos os secrets obrigatórios (zero valores impressos).
  const supabaseUrl = getRequiredEnv('SUPABASE_URL');
  const serviceRoleKey = getRequiredEnv('SUPABASE_SERVICE_ROLE_KEY');
  const saRaw = resolveServiceAccountRaw();
  const parsedSupabaseUrl = new URL(supabaseUrl);
  if (parsedSupabaseUrl.protocol !== 'https:' && parsedSupabaseUrl.hostname !== 'localhost') {
    throw new Error('SUPABASE_URL deve usar HTTPS.');
  }

  const endpoint = resolveEndpoint();
  const cfg = getFirebaseConfig();
  const sa = loadAndValidateServiceAccount(saRaw, cfg.projectId);
  const adminAccessToken = await getGoogleAdminAccessToken(sa);

  const app = getApps().length ? getApps()[0] : initializeApp(cfg);
  const auth = getAuth(app);
  const db = getFirestore(app);

  // IDs únicos por execução via crypto.randomUUID() para evitar qualquer colisão.
  const runTokenA = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const runTokenB = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const uidA = `probe_ck_a_${runTokenA}`;
  const uidB = `probe_ck_b_${runTokenB}`;
  const talk2tmIdA = generateProbeTalk2tmId('A');
  const talk2tmIdB = generateProbeTalk2tmId('B');
  const activityId = `act_live_ck_${crypto.randomUUID()}`;
  const probeActivityId = `act_live_rl_${crypto.randomUUID()}`;
  const validCode = generateTestCheckInCode();
  const initialHash = computeActivityCheckInHash(activityId, validCode);
  const cancelledHash = sha256HexUtf8(
    `talk2tm:activity-invalidated:v1:${activityId}:${crypto.randomUUID()}`
  );

  const createdFirestoreDocs: string[] = [];
  const createdAuthUids: string[] = [];
  let activityCreated = false;
  let activityCancelled = false;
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
    uidA,
    uidB,
    detail: `project_match=true auth_mode=custom_token endpoint=${endpoint}`,
  });

  try {
    // 2. Sem token -> 401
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

    // 3. Token inválido -> 401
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

    // 4. Semeia perfis mínimos ativos para que isCallerActive() passe nas regras do Firestore
    const seedIso = new Date().toISOString();
    createdFirestoreDocs.push(
      `users/${uidA}`,
      `userProfiles/${talk2tmIdA}`,
      `users/${uidB}`,
      `userProfiles/${talk2tmIdB}`
    );
    await upsertFirestoreAdminDoc(cfg.projectId, adminAccessToken, `users/${uidA}`, {
      uid: { stringValue: uidA },
      talk2tmId: { stringValue: talk2tmIdA },
      accountStatus: { stringValue: 'active' },
      createdAt: { stringValue: seedIso },
    });
    await upsertFirestoreAdminDoc(cfg.projectId, adminAccessToken, `userProfiles/${talk2tmIdA}`, {
      talk2tmId: { stringValue: talk2tmIdA },
      uid: { stringValue: uidA },
      displayName: { stringValue: 'Probe A' },
      active: { booleanValue: true },
      createdAt: { stringValue: seedIso },
    });
    await upsertFirestoreAdminDoc(cfg.projectId, adminAccessToken, `users/${uidB}`, {
      uid: { stringValue: uidB },
      talk2tmId: { stringValue: talk2tmIdB },
      accountStatus: { stringValue: 'active' },
      createdAt: { stringValue: seedIso },
    });
    await upsertFirestoreAdminDoc(cfg.projectId, adminAccessToken, `userProfiles/${talk2tmIdB}`, {
      talk2tmId: { stringValue: talk2tmIdB },
      uid: { stringValue: uidB },
      displayName: { stringValue: 'Probe B' },
      active: { booleanValue: true },
      createdAt: { stringValue: seedIso },
    });

    // 5. Autentica contas descartáveis exclusivamente via createCustomToken + signInWithCustomToken
    createdAuthUids.push(uidA);
    const credA = await signInWithCustomToken(auth, createCustomToken(sa, uidA));
    assert(!credA.user.isAnonymous && credA.user.uid === uidA, 'Custom token Conta A inválido.');
    await signOut(auth);

    createdAuthUids.push(uidB);
    const credB = await signInWithCustomToken(auth, createCustomToken(sa, uidB));
    assert(!credB.user.isAnonymous && credB.user.uid === uidB, 'Custom token Conta B inválido.');
    const idTokenB = await credB.user.getIdToken(true);

    logAudit({
      event: 'auth_ready',
      uidA,
      uidB,
      activityId,
      probeActivityId,
    });

    // 6. Rate limit persistente em probeActivityId único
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

    // 7. Cria atividade temporária como Conta A (scheduledAt = agora + 10 min)
    await signOut(auth);
    await signInWithCustomToken(auth, createCustomToken(sa, uidA));
    const nowMs = Date.now();
    createdFirestoreDocs.push(`activities/${activityId}`);
    await setDoc(doc(db, 'activities', activityId), {
      activityId,
      creatorId: uidA,
      participantIds: [uidA, uidB],
      type: 'coffee',
      description: 'SEC-001-F07 live verification probe (auto-deleted)',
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

    // 8. Conta B confirma a atividade
    await signOut(auth);
    const credB2 = await signInWithCustomToken(auth, createCustomToken(sa, uidB));
    const freshTokenB = await credB2.user.getIdToken(true);
    await updateDoc(doc(db, 'activities', activityId), {
      confirmations: { [uidA]: 'accepted', [uidB]: 'accepted' },
      status: 'confirmed',
      updatedAt: Timestamp.now(),
    });
    logAudit({ event: 'activity_confirmed', activityId, uidB });

    // 9. Confirma que escrita direta do cliente em checkIn.verifiedBy falha em produção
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

    // 10. Código errado de tamanho válido -> 403 CHECKIN_INVALID_CODE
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

    // 11. Código correto -> 200 e escrita efetiva no Firestore via FIREBASE_SERVICE_ACCOUNT_JSON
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

    // 12. Confirmação direta no servidor Firestore (verifiedBy contém uidB e codeHash intacto)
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

    // 13. Idempotência: 2.ª chamada válida retorna 200 com alreadyVerified: true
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
    // a) Sempre tenta cancelar a atividade temporária via cliente (Conta A) usando custom token.
    if (activityCreated) {
      try {
        await signOut(auth);
        await signInWithCustomToken(auth, createCustomToken(sa, uidA));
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

    // b) Remove fisicamente TODOS os docs Firestore criados (activities/*, users/*, userProfiles/*).
    for (const docPath of [...createdFirestoreDocs].reverse()) {
      try {
        const delResult = await deleteFirestoreAdminDoc(cfg.projectId, adminAccessToken, docPath);
        if (delResult.ok) {
          logAudit({
            event: 'cleanup_firestore_doc_deleted',
            status: delResult.status,
            detail: docPath,
          });
        } else {
          const msg = delResult.error || `falha ao remover ${docPath}`;
          cleanupErrors.push(`delete_firestore(${docPath}): ${msg}`);
          uncleanedResources.push(`firestore:${docPath} (${msg})`);
          logAudit({ event: 'cleanup_firestore_doc_failed', status: delResult.status, detail: docPath, error: msg });
        }
      } catch (err) {
        const msg = sanitizeErrorMessage(err);
        cleanupErrors.push(`delete_firestore(${docPath}): ${msg}`);
        uncleanedResources.push(`firestore:${docPath} (${msg})`);
        logAudit({ event: 'cleanup_firestore_doc_failed', detail: docPath, error: msg });
      }
    }

    // c) Remove contas Firebase Auth descartáveis via Identity Toolkit accounts:batchDelete.
    if (createdAuthUids.length > 0) {
      try {
        const authClean = await deleteDisposableAuthUsers(
          cfg.projectId,
          adminAccessToken,
          createdAuthUids
        );
        if (authClean.ok) {
          logAudit({
            event: 'cleanup_auth_users_deleted',
            detail: `uids=${createdAuthUids.join(',')}`,
          });
        } else {
          const msg = authClean.error || 'falha em accounts:batchDelete';
          cleanupErrors.push(`delete_auth_users: ${msg}`);
          for (const failedUid of authClean.failedUids) {
            uncleanedResources.push(`firebase_auth:${failedUid} (${msg})`);
          }
          logAudit({ event: 'cleanup_auth_users_failed', error: msg });
        }
      } catch (err) {
        const msg = sanitizeErrorMessage(err);
        cleanupErrors.push(`delete_auth_users: ${msg}`);
        for (const u of createdAuthUids) {
          uncleanedResources.push(`firebase_auth:${u} (${msg})`);
        }
        logAudit({ event: 'cleanup_auth_users_failed', error: msg });
      }
    }

    // d) Limpa linhas temporárias em public.activity_checkin_attempts.
    const rowsToClean: string[] = [];
    if (probeRateLimitTouched) rowsToClean.push(probeActivityId);
    if (activityRateLimitTouched || checkInSucceeded) rowsToClean.push(activityId);

    for (const id of rowsToClean) {
      try {
        const rlClean = await resetSupabaseRateLimitRow(supabaseUrl, serviceRoleKey, uidB, id);
        if (rlClean.ok) {
          logAudit({ event: 'cleanup_ratelimit_ok', status: rlClean.status, activityId: id, uidB });
        } else {
          const msg = rlClean.error || 'falha ao limpar rate limit';
          cleanupErrors.push(`limpeza_rate_limit(${id}): ${msg}`);
          uncleanedResources.push(`supabase:public.activity_checkin_attempts(${uidB}, ${id}) (${msg})`);
          logAudit({ event: 'cleanup_ratelimit_failed', status: rlClean.status, activityId: id, uidB, error: msg });
        }
      } catch (err) {
        const msg = sanitizeErrorMessage(err);
        cleanupErrors.push(`limpeza_rate_limit(${id}): ${msg}`);
        uncleanedResources.push(`supabase:public.activity_checkin_attempts(${uidB}, ${id}) (${msg})`);
        logAudit({ event: 'cleanup_ratelimit_failed', activityId: id, uidB, error: msg });
      }
    }

    // e) Sign out explícito.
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
      detail: `activityCancelled=${activityCancelled} testErrors=${testErrors.length} cleanupErrors=${cleanupErrors.length} uncleanedResources=${uncleanedResources.length}`,
    });
    process.exit(1);
  }

  logAudit({
    event: 'run_passed',
    activityId,
    probeActivityId,
    uidA,
    uidB,
    detail: `activityCancelled=${activityCancelled} firestoreDocsCleaned=${createdFirestoreDocs.length} authUsersCleaned=${createdAuthUids.length}`,
  });
  console.log('\n\x1b[32m✔ Verificação E2E/integração live de SEC-001-F07 concluída e 100% limpa.\x1b[0m');
  process.exit(0);
}

main().catch((err) => {
  const msg = sanitizeErrorMessage(err);
  logAudit({ event: 'run_fatal', error: msg });
  console.error('\x1b[31m✖ Falha fatal na verificação live de activity-checkin:\x1b[0m', msg);
  process.exit(1);
});
