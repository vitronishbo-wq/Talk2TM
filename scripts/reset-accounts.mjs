#!/usr/bin/env node
/**
 * Talk2TM — Reset Seletivo de Contas (Firebase Auth + Firestore)
 *
 * Regra de preservação:
 * - Preserva TODAS as contas Firebase Auth que possuam providerId === 'google.com'
 *   (em providerUserInfo), independentemente do plano/subscrição no Firestore.
 * - Opcionalmente preserva e-mails listados em RESET_PRESERVED_EMAILS (vazio por padrão).
 * - Expurga todas as restantes contas Firebase Auth e todos os documentos Firestore
 *   associados (incluindo coleções legadas rooms/messages, subcoleções e referências
 *   a utilizadores expurgados), validando ausência de referências órfãs ao final.
 *
 * Sem dependências externas (usa crypto nativo do Node 22 + fetch REST API).
 * Por segurança, roda em modo simulação (dry-run) a menos que seja passado --confirm-reset.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const DEFAULT_PROJECT_ID = 'gen-lang-client-0618196986';
const PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const AUTH_DELETE_CHUNK_SIZE = 1000;
const FIRESTORE_COMMIT_CHUNK_SIZE = 400;
const FIRESTORE_PAGE_SIZE = 300;
const MAX_REPORT_ORPHAN_SAMPLES = 50;

export const LEGACY_COLLECTIONS = Object.freeze(['rooms', 'messages']);

/**
 * Políticas declarativas de retenção para as 24 coleções raiz do Talk2TM.
 * - purge_all: remove todos os documentos (coleções legadas).
 * - owner: mantém apenas se o UID dono (docId ou campo indicado) estiver preservado.
 * - bilateral: mantém apenas se TODOS os UIDs participantes/referenciados estiverem preservados.
 * - activity: mantém apenas se creatorId e todos os participantIds estiverem preservados.
 */
export const COLLECTION_POLICIES = Object.freeze([
  { name: 'rooms', mode: 'purge_all' },
  { name: 'messages', mode: 'purge_all' },
  { name: 'users', mode: 'owner', fields: ['uid'], fallbackDocId: true },
  { name: 'userProfiles', mode: 'owner', fields: ['uid'], fallbackDocId: false },
  { name: 'phoneLookup', mode: 'owner', fields: ['uid'], fallbackDocId: false },
  { name: 'usernames', mode: 'owner', fields: ['uid'], fallbackDocId: false },
  { name: 'userPrivacy', mode: 'owner', fields: ['uid'], fallbackDocId: true },
  { name: 'publicDirectory', mode: 'owner', fields: ['uid'], fallbackDocId: true },
  { name: 'loginDirectory', mode: 'owner', fields: ['uid'], fallbackDocId: false },
  { name: 'userRateLimits', mode: 'owner', fields: ['uid'], fallbackDocId: true },
  { name: 'referralLinks', mode: 'owner', fields: ['referrerUid'], fallbackDocId: false },
  { name: 'referralStats', mode: 'owner', fields: ['uid'], fallbackDocId: true },
  { name: 'growthTelemetry', mode: 'owner', fields: ['uid'], fallbackDocId: true },
  { name: 'mediaKeys', mode: 'owner', fields: ['uid'], fallbackDocId: true },
  {
    name: 'datingProfiles',
    mode: 'owner',
    fields: ['uid'],
    fallbackDocId: true,
    subcollections: ['evaluations'],
  },
  {
    name: 'conversations',
    mode: 'bilateral',
    fields: ['participantA', 'participantB'],
    subcollections: ['messages'],
  },
  { name: 'conversationInvites', mode: 'bilateral', fields: ['fromUid', 'toUid'] },
  { name: 'datingLikes', mode: 'bilateral', fields: ['fromUid', 'toUid'] },
  { name: 'datingMatches', mode: 'bilateral', fields: ['participantA', 'participantB'] },
  { name: 'userBlocks', mode: 'bilateral', fields: ['blockerUid', 'blockedUid'] },
  { name: 'moderationReports', mode: 'bilateral', fields: ['reporterUid', 'targetUid'] },
  { name: 'referralAttributions', mode: 'bilateral', fields: ['newUid', 'referrerUid'] },
  { name: 'mediaTransfers', mode: 'bilateral', fields: ['fromUid', 'toUid'] },
  {
    name: 'activities',
    mode: 'activity',
    creatorField: 'creatorId',
    participantsField: 'participantIds',
    subcollections: ['privateFeedback'],
  },
]);

export function parsePreservedEmails(rawValue) {
  return new Set(
    String(rawValue || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Identifica se o registo Firebase Auth possui o fornecedor Google (google.com),
 * independentemente do plano ou de outros fornecedores também vinculados.
 */
export function isGoogleAuthUser(user) {
  if (!user || typeof user !== 'object') return false;
  const providers = Array.isArray(user.providerUserInfo)
    ? user.providerUserInfo
    : Array.isArray(user.providerData)
      ? user.providerData
      : [];
  return providers.some((p) => p && p.providerId === 'google.com');
}

export function classifyAuthUser(user, extraPreservedEmails = new Set()) {
  const email = String(user?.email || '').trim().toLowerCase();
  if (isGoogleAuthUser(user)) {
    return { preserve: true, reason: 'google.com', email };
  }
  if (email && extraPreservedEmails.has(email)) {
    return { preserve: true, reason: 'email_allowlist', email };
  }
  return { preserve: false, reason: 'purge', email: email || '(sem email / anónimo)' };
}

export function parseFirestoreValue(value) {
  if (!value || typeof value !== 'object') return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('nullValue' in value) return null;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) {
    const values = Array.isArray(value.arrayValue?.values) ? value.arrayValue.values : [];
    return values.map(parseFirestoreValue);
  }
  if ('mapValue' in value) {
    return parseFirestoreFields(value.mapValue?.fields || {});
  }
  return undefined;
}

export function parseFirestoreFields(fields) {
  const out = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = parseFirestoreValue(v);
  }
  return out;
}

export function extractDocIdFromName(docName) {
  const str = String(docName || '');
  const idx = str.lastIndexOf('/');
  return idx >= 0 ? str.slice(idx + 1) : str;
}

/**
 * Decide se um documento raiz deve ser mantido dado o conjunto de UIDs preservados.
 * Qualquer referência a UID não preservado (ou ausente/inválido) resulta em remoção
 * para garantir zero referências órfãs.
 */
export function evaluateRootDocumentRetention(policy, docId, data, preservedUids) {
  if (!policy || policy.mode === 'purge_all') {
    return { keep: false, reason: 'legacy_purge_all' };
  }

  if (policy.mode === 'owner') {
    const candidates = [];
    for (const field of policy.fields || []) {
      const val = data?.[field];
      if (typeof val === 'string' && val.trim()) {
        candidates.push(val.trim());
      }
    }
    if (candidates.length === 0 && policy.fallbackDocId && typeof docId === 'string' && docId.trim()) {
      candidates.push(docId.trim());
    }
    if (candidates.length === 0) {
      return { keep: false, reason: 'missing_owner_uid' };
    }
    const allPreserved = candidates.every((uid) => preservedUids.has(uid));
    return allPreserved
      ? { keep: true, reason: 'owner_preserved' }
      : { keep: false, reason: 'owner_purged' };
  }

  if (policy.mode === 'bilateral') {
    const refs = (policy.fields || []).map((field) => {
      const val = data?.[field];
      return typeof val === 'string' ? val.trim() : '';
    });
    if (refs.length === 0 || refs.some((uid) => !uid)) {
      return { keep: false, reason: 'missing_participant_uid' };
    }
    const allPreserved = refs.every((uid) => preservedUids.has(uid));
    return allPreserved
      ? { keep: true, reason: 'all_participants_preserved' }
      : { keep: false, reason: 'participant_purged' };
  }

  if (policy.mode === 'activity') {
    const creatorId = typeof data?.[policy.creatorField] === 'string' ? data[policy.creatorField].trim() : '';
    const rawParticipants = Array.isArray(data?.[policy.participantsField]) ? data[policy.participantsField] : [];
    const participantIds = rawParticipants
      .map((p) => (typeof p === 'string' ? p.trim() : ''))
      .filter(Boolean);
    if (!creatorId || !preservedUids.has(creatorId)) {
      return { keep: false, reason: 'creator_purged' };
    }
    if (participantIds.length !== rawParticipants.length) {
      return { keep: false, reason: 'invalid_participant_entry' };
    }
    if (participantIds.some((uid) => !preservedUids.has(uid))) {
      return { keep: false, reason: 'participant_purged' };
    }
    return { keep: true, reason: 'activity_preserved' };
  }

  return { keep: false, reason: 'unknown_policy' };
}

export function evaluateSubcollectionDocumentRetention(subcollection, docId, data, preservedUids, parentKept) {
  if (!parentKept) {
    return { keep: false, reason: 'parent_purged' };
  }
  if (subcollection === 'evaluations') {
    const targetUid =
      (typeof data?.targetUid === 'string' && data.targetUid.trim()) || String(docId || '').trim();
    return targetUid && preservedUids.has(targetUid)
      ? { keep: true, reason: 'evaluation_target_preserved' }
      : { keep: false, reason: 'evaluation_target_purged' };
  }
  if (subcollection === 'messages') {
    const senderId = typeof data?.senderId === 'string' ? data.senderId.trim() : '';
    return senderId && preservedUids.has(senderId)
      ? { keep: true, reason: 'message_sender_preserved' }
      : { keep: false, reason: 'message_sender_purged' };
  }
  if (subcollection === 'privateFeedback') {
    const uid = String(docId || '').trim();
    return uid && preservedUids.has(uid)
      ? { keep: true, reason: 'feedback_owner_preserved' }
      : { keep: false, reason: 'feedback_owner_purged' };
  }
  return { keep: false, reason: 'unknown_subcollection' };
}

/**
 * Audita o conjunto de documentos remanescentes e sinaliza quaisquer referências órfãs.
 */
export function findOrphansInSnapshot(snapshot, preservedUids) {
  const orphans = [];
  const survivingConversations = new Set();

  for (const doc of snapshot.conversations || []) {
    const decision = evaluateRootDocumentRetention(
      COLLECTION_POLICIES.find((p) => p.name === 'conversations'),
      doc.id,
      doc.data,
      preservedUids
    );
    if (decision.keep) {
      survivingConversations.add(doc.id);
    }
  }

  for (const policy of COLLECTION_POLICIES) {
    const docs = snapshot[policy.name] || [];
    for (const doc of docs) {
      const decision = evaluateRootDocumentRetention(policy, doc.id, doc.data, preservedUids);
      if (!decision.keep) {
        orphans.push({
          collection: policy.name,
          docId: doc.id,
          reason: decision.reason,
        });
      } else if (
        ((policy.name === 'datingMatches' && doc.data?.chatStarted === true) ||
          (policy.name === 'conversationInvites' && doc.data?.status === 'accepted')) &&
        typeof doc.data?.conversationId === 'string' &&
        doc.data.conversationId.trim() &&
        !survivingConversations.has(doc.data.conversationId.trim())
      ) {
        orphans.push({
          collection: policy.name,
          docId: doc.id,
          reason: 'missing_conversation_ref',
        });
      }
    }
  }

  for (const sub of snapshot.__subcollections || []) {
    const decision = evaluateSubcollectionDocumentRetention(
      sub.subcollection,
      sub.id,
      sub.data,
      preservedUids,
      sub.parentKept
    );
    if (!decision.keep) {
      orphans.push({
        collection: `${sub.parentCollection}/${sub.parentId}/${sub.subcollection}`,
        docId: sub.id,
        reason: decision.reason,
      });
    }
  }

  return orphans;
}

function encodeFirestorePath(rawPath) {
  return String(rawPath || '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function resolveSafeReportPath(rawPath) {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return null;
  const resolved = path.resolve(trimmed);
  const allowedRoots = [path.resolve(process.cwd()), path.resolve(os.tmpdir())];
  if (process.env.RUNNER_TEMP) {
    allowedRoots.push(path.resolve(process.env.RUNNER_TEMP));
  }
  const insideAllowed = allowedRoots.some(
    (root) => resolved === root || resolved.startsWith(root + path.sep)
  );
  if (!insideAllowed) {
    throw new Error(
      'Caminho de relatório (--report-out) fora dos diretórios permitidos (workspace ou diretório temporário).'
    );
  }
  return resolved;
}

function parseCliArgs(argv) {
  const args = {
    confirmReset: false,
    allowZeroPreserved: false,
    reportOut: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--confirm-reset') {
      args.confirmReset = true;
    } else if (arg === '--allow-zero-preserved') {
      args.allowZeroPreserved = true;
    } else if (arg === '--report-out') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Argumento --report-out exige um caminho de ficheiro.');
      }
      args.reportOut = next;
      i += 1;
    } else if (arg.startsWith('--report-out=')) {
      args.reportOut = arg.slice('--report-out='.length);
    }
  }
  return args;
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function loadServiceAccount() {
  const inlineJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (inlineJson && inlineJson.trim()) {
    return JSON.parse(inlineJson);
  }
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credPath && fs.existsSync(credPath)) {
    return JSON.parse(fs.readFileSync(credPath, 'utf8'));
  }
  throw new Error(
    'Defina FIREBASE_SERVICE_ACCOUNT (JSON) ou GOOGLE_APPLICATION_CREDENTIALS (caminho para o JSON da Service Account).'
  );
}

async function fetchGoogleAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: 'https://oauth2.googleapis.com/token',
      scope:
        'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore',
      iat: now,
      exp: now + 3600,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Falha ao obter token OAuth2 da Service Account (${res.status}): ${errText}`);
  }
  const data = await res.json();
  return data.access_token;
}

async function listAllAuthUsers(projectId, accessToken) {
  const users = [];
  let nextPageToken = '';

  do {
    const url = new URL(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:batchGet`
    );
    url.searchParams.set('maxResults', '500');
    if (nextPageToken) {
      url.searchParams.set('nextPageToken', nextPageToken);
    }

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Falha ao listar utilizadores no Firebase Auth (${res.status}): ${errText}`);
    }

    const data = await res.json();
    if (Array.isArray(data.users)) {
      users.push(...data.users);
    }
    nextPageToken = data.nextPageToken || '';
  } while (nextPageToken);

  return users;
}

async function batchDeleteAuthUsers(projectId, accessToken, uids) {
  let deletedTotal = 0;
  const errors = [];

  for (let i = 0; i < uids.length; i += AUTH_DELETE_CHUNK_SIZE) {
    const chunk = uids.slice(i, i + AUTH_DELETE_CHUNK_SIZE);
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:batchDelete`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ localIds: chunk, force: true }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Falha ao apagar utilizadores no Firebase Auth (${res.status}): ${errText}`);
    }
    const result = await res.json();
    if (Array.isArray(result.errors) && result.errors.length > 0) {
      errors.push(...result.errors);
    }
    deletedTotal += chunk.length - (result.errors?.length || 0);
  }

  return { deletedTotal, errors };
}

function firestoreDocumentsBaseUrl(projectId) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

async function listFirestoreCollectionDocs(projectId, accessToken, relativeCollectionPath) {
  const docs = [];
  let nextPageToken = '';
  const encodedPath = encodeFirestorePath(relativeCollectionPath);

  do {
    const url = new URL(`${firestoreDocumentsBaseUrl(projectId)}/${encodedPath}`);
    url.searchParams.set('pageSize', String(FIRESTORE_PAGE_SIZE));
    if (nextPageToken) {
      url.searchParams.set('pageToken', nextPageToken);
    }

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 404) {
      return [];
    }
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(
        `Falha ao listar coleção Firestore "${relativeCollectionPath}" (${res.status}): ${errText}`
      );
    }

    const data = await res.json();
    if (Array.isArray(data.documents)) {
      for (const rawDoc of data.documents) {
        docs.push({
          name: rawDoc.name,
          id: extractDocIdFromName(rawDoc.name),
          data: parseFirestoreFields(rawDoc.fields || {}),
        });
      }
    }
    nextPageToken = data.nextPageToken || '';
  } while (nextPageToken);

  return docs;
}

async function batchDeleteFirestoreDocs(projectId, accessToken, docNames) {
  let deleted = 0;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:commit`;

  for (let i = 0; i < docNames.length; i += FIRESTORE_COMMIT_CHUNK_SIZE) {
    const chunk = docNames.slice(i, i + FIRESTORE_COMMIT_CHUNK_SIZE);
    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: chunk.map((name) => ({ delete: name })),
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Falha ao apagar lote no Firestore (${res.status}): ${errText}`);
    }
    deleted += chunk.length;
  }

  return deleted;
}

async function listFirestoreCollectionGroupDocs(projectId, accessToken, collectionId) {
  const url = `${firestoreDocumentsBaseUrl(projectId)}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId, allDescendants: true }],
      },
    }),
  });

  if (res.status === 404) {
    return [];
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Falha ao consultar collection group "${collectionId}" (${res.status}): ${errText}`
    );
  }

  const rows = await res.json();
  const docs = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (row && row.document && row.document.name) {
        docs.push({
          name: row.document.name,
          id: extractDocIdFromName(row.document.name),
          data: parseFirestoreFields(row.document.fields || {}),
        });
      }
    }
  }
  return docs;
}

function parseSubcollectionPath(docName, expectedParentCollection, expectedSubcollection) {
  const marker = '/databases/(default)/documents/';
  const idx = String(docName || '').indexOf(marker);
  if (idx < 0) return null;
  const rel = docName.slice(idx + marker.length);
  const parts = rel.split('/');
  if (
    parts.length === 4 &&
    parts[0] === expectedParentCollection &&
    parts[2] === expectedSubcollection
  ) {
    return {
      parentCollection: parts[0],
      parentId: parts[1],
      subcollection: parts[2],
      id: parts[3],
    };
  }
  return null;
}

async function scanFirestoreState(projectId, accessToken, preservedUids) {
  const snapshot = { __subcollections: [] };
  const parentKeptByKey = new Map();
  const seenSubDocNames = new Set();

  for (const policy of COLLECTION_POLICIES) {
    const docs = await listFirestoreCollectionDocs(projectId, accessToken, policy.name);
    snapshot[policy.name] = docs;

    for (const doc of docs) {
      const decision = evaluateRootDocumentRetention(policy, doc.id, doc.data, preservedUids);
      parentKeptByKey.set(`${policy.name}/${doc.id}`, decision.keep);
    }
  }

  // Varredura por collection group captura também subcoleções órfãs sob documentos pai inexistentes.
  const subGroups = [
    { parentCollection: 'conversations', subcollection: 'messages' },
    { parentCollection: 'datingProfiles', subcollection: 'evaluations' },
    { parentCollection: 'activities', subcollection: 'privateFeedback' },
  ];

  for (const { parentCollection, subcollection } of subGroups) {
    const groupDocs = await listFirestoreCollectionGroupDocs(projectId, accessToken, subcollection);
    for (const doc of groupDocs) {
      const parsed = parseSubcollectionPath(doc.name, parentCollection, subcollection);
      if (!parsed || seenSubDocNames.has(doc.name)) continue;
      seenSubDocNames.add(doc.name);
      const parentKept = parentKeptByKey.get(`${parentCollection}/${parsed.parentId}`) === true;
      snapshot.__subcollections.push({
        parentCollection: parsed.parentCollection,
        parentId: parsed.parentId,
        subcollection: parsed.subcollection,
        parentKept,
        name: doc.name,
        id: doc.id,
        data: doc.data,
      });
    }
  }

  return { snapshot, parentKeptByKey };
}

function buildFirestoreDeletionPlan(snapshot, preservedUids) {
  const rootDeletes = [];
  const subDeletes = [];
  const collectionStats = {};

  for (const policy of COLLECTION_POLICIES) {
    const docs = snapshot[policy.name] || [];
    let kept = 0;
    let toDelete = 0;

    for (const doc of docs) {
      const decision = evaluateRootDocumentRetention(policy, doc.id, doc.data, preservedUids);
      if (decision.keep) {
        kept += 1;
      } else {
        toDelete += 1;
        rootDeletes.push(doc.name);
      }
    }

    collectionStats[policy.name] = {
      mode: policy.mode,
      total: docs.length,
      kept,
      toDelete,
    };
  }

  const subStats = {};
  for (const sub of snapshot.__subcollections || []) {
    const key = `${sub.parentCollection}/*/${sub.subcollection}`;
    if (!subStats[key]) {
      subStats[key] = { total: 0, kept: 0, toDelete: 0 };
    }
    subStats[key].total += 1;
    const decision = evaluateSubcollectionDocumentRetention(
      sub.subcollection,
      sub.id,
      sub.data,
      preservedUids,
      sub.parentKept
    );
    if (decision.keep) {
      subStats[key].kept += 1;
    } else {
      subStats[key].toDelete += 1;
      subDeletes.push(sub.name);
    }
  }

  return { rootDeletes, subDeletes, collectionStats, subStats };
}

function writeReportIfRequested(reportPath, report) {
  if (!reportPath) return;
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`Relatório gravado em: ${reportPath}`);
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const reportPath = resolveSafeReportPath(args.reportOut);
  const extraPreservedEmails = parsePreservedEmails(process.env.RESET_PRESERVED_EMAILS);
  const sa = loadServiceAccount();
  const projectId = String(sa.project_id || process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();

  if (!PROJECT_ID_PATTERN.test(projectId)) {
    throw new Error(`Identificador de projeto Firebase inválido: "${projectId}".`);
  }

  console.log(`Talk2TM Reset Seletivo — Projeto: ${projectId}`);
  console.log(`Modo: ${args.confirmReset ? 'EXECUÇÃO REAL (--confirm-reset)' : 'SIMULAÇÃO (dry-run)'}`);
  console.log(`Regra: preservar contas com providerId === 'google.com' (independentemente do plano).`);
  if (extraPreservedEmails.size > 0) {
    console.log(`Allowlist adicional (RESET_PRESERVED_EMAILS): ${extraPreservedEmails.size} e-mail(s).`);
  }

  const accessToken = await fetchGoogleAccessToken(sa);
  const allUsers = await listAllAuthUsers(projectId, accessToken);

  const preserved = [];
  const toDelete = [];
  for (const user of allUsers) {
    const verdict = classifyAuthUser(user, extraPreservedEmails);
    const entry = { uid: user.localId, email: verdict.email, reason: verdict.reason };
    if (verdict.preserve) {
      preserved.push(entry);
    } else {
      toDelete.push(entry);
    }
  }

  const preservedUids = new Set(preserved.map((u) => u.uid));

  console.log(`\n[1/4] Firebase Auth — Preservadas: ${preserved.length} | A expurgar: ${toDelete.length}`);
  for (const u of preserved) {
    console.log(`  ✔ PRESERVADA (${u.reason}): ${u.uid}`);
  }
  for (const u of toDelete) {
    console.log(`  - EXPURGAR: ${u.uid}`);
  }

  if (preserved.length === 0 && toDelete.length > 0 && !args.allowZeroPreserved) {
    throw new Error(
      'Bloqueio de segurança: nenhuma conta Google (google.com) foi identificada. Abortando para evitar expurgo total. Use --allow-zero-preserved apenas se tiver certeza absoluta.'
    );
  }

  console.log('\n[2/4] Firestore — Varredura de coleções e subcoleções...');
  const { snapshot } = await scanFirestoreState(projectId, accessToken, preservedUids);
  const plan = buildFirestoreDeletionPlan(snapshot, preservedUids);

  for (const [col, st] of Object.entries(plan.collectionStats)) {
    if (st.total > 0 || LEGACY_COLLECTIONS.includes(col)) {
      console.log(`  ${col} [${st.mode}]: total=${st.total} manter=${st.kept} expurgar=${st.toDelete}`);
    }
  }
  for (const [subKey, st] of Object.entries(plan.subStats)) {
    console.log(`  ${subKey}: total=${st.total} manter=${st.kept} expurgar=${st.toDelete}`);
  }

  const report = {
    executedAt: new Date().toISOString(),
    projectId,
    mode: args.confirmReset ? 'execute' : 'dry-run',
    preservationRule: "providerId === 'google.com' (independentemente do plano)",
    extraPreservedEmailsCount: extraPreservedEmails.size,
    auth: {
      totalBefore: allUsers.length,
      preservedCount: preserved.length,
      preservedUids: preserved.map((u) => u.uid),
      toDeleteCount: toDelete.length,
      deletedCount: 0,
      errorsCount: 0,
    },
    firestore: {
      collections: plan.collectionStats,
      subcollections: plan.subStats,
      plannedRootDeletes: plan.rootDeletes.length,
      plannedSubDeletes: plan.subDeletes.length,
      deletedSubDocs: 0,
      deletedRootDocs: 0,
    },
    orphanCheck: {
      executed: false,
      passed: null,
      count: 0,
      samples: [],
    },
  };

  if (!args.confirmReset) {
    console.log(
      `\nSimulação concluída: ${toDelete.length} conta(s) Auth e ${plan.subDeletes.length + plan.rootDeletes.length} doc(s) Firestore seriam expurgados.`
    );
    console.log('Nenhuma alteração foi feita. Passe --confirm-reset para executar.');
    writeReportIfRequested(reportPath, report);
    return;
  }

  // 2. Eliminar em massa as restantes contas Firebase Auth
  if (toDelete.length > 0) {
    const authRes = await batchDeleteAuthUsers(
      projectId,
      accessToken,
      toDelete.map((u) => u.uid)
    );
    report.auth.deletedCount = authRes.deletedTotal;
    report.auth.errorsCount = authRes.errors.length;
    if (authRes.errors.length > 0) {
      console.warn('Avisos em accounts:batchDelete:', JSON.stringify(authRes.errors));
    }
    console.log(`\n✔ Firebase Auth: ${authRes.deletedTotal} conta(s) removida(s); ${preserved.length} preservada(s).`);
  } else {
    console.log('\n✔ Firebase Auth: nenhuma conta não-Google encontrada para remover.');
  }

  // 3. Eliminar subcoleções primeiro e depois documentos raiz
  console.log('\n[3/4] Firestore — Removendo subcoleções e documentos associados...');
  if (plan.subDeletes.length > 0) {
    report.firestore.deletedSubDocs = await batchDeleteFirestoreDocs(projectId, accessToken, plan.subDeletes);
  }
  if (plan.rootDeletes.length > 0) {
    report.firestore.deletedRootDocs = await batchDeleteFirestoreDocs(projectId, accessToken, plan.rootDeletes);
  }
  console.log(
    `✔ Firestore: ${report.firestore.deletedSubDocs} subdoc(s) e ${report.firestore.deletedRootDocs} doc(s) raiz removido(s).`
  );

  // 4. Confirmar que não ficaram contas ou referências órfãs
  console.log('\n[4/4] Verificação de integridade e referências órfãs...');
  const remainingUsers = await listAllAuthUsers(projectId, accessToken);
  const remainingAuthUids = new Set(remainingUsers.map((u) => u.localId));
  const unauthorizedRemainingAuth = remainingUsers
    .filter((u) => !classifyAuthUser(u, extraPreservedEmails).preserve)
    .map((u) => ({ collection: 'firebase_auth', docId: u.localId, reason: 'auth_user_still_present' }));

  const { snapshot: afterSnapshot } = await scanFirestoreState(projectId, accessToken, remainingAuthUids);
  const firestoreOrphans = findOrphansInSnapshot(afterSnapshot, remainingAuthUids);
  const allOrphans = [...unauthorizedRemainingAuth, ...firestoreOrphans];

  report.orphanCheck = {
    executed: true,
    passed: allOrphans.length === 0,
    count: allOrphans.length,
    samples: allOrphans.slice(0, MAX_REPORT_ORPHAN_SAMPLES),
  };

  writeReportIfRequested(reportPath, report);

  if (allOrphans.length > 0) {
    console.error(`✖ Verificação encontrou ${allOrphans.length} referência(s) órfã(s).`);
    for (const o of report.orphanCheck.samples) {
      console.error(`  - ${o.collection}/${o.docId}: ${o.reason}`);
    }
    process.exit(1);
  }

  console.log('✔ Verificação concluída: 0 contas indevidas e 0 referências órfãs.');
}

const isMainModule =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  main().catch((err) => {
    console.error('✖ Erro no reset seletivo:', err?.message || err);
    process.exit(1);
  });
}
