/**
 * Deterministic Firebase Auth & Firestore Emulator REST helpers for E2E isolation tests.
 * Safety invariant: strictly refuses non-loopback hosts so tests can never touch production.
 */
import crypto from 'node:crypto';
import {
  derivePortableAuthCredential,
  sealLoginDirectoryEntry,
} from '../../../src/identity';

export interface EmulatorConfig {
  projectId: string;
  authOrigin: string;
  firestoreOrigin: string;
  apiKey: string;
}

export interface SeededAccount {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  talk2tmId: string;
  pin: string;
  accountSalt: string;
  lookupId: string;
  privateNoteCanary: string;
}

export interface SeededConversation {
  conversationId: string;
  participantA: string;
  participantB: string;
  messageId: string;
  messageCanary: string;
}

function assertLoopbackOrigin(urlStr: string, label: string): string {
  const parsed = new URL(urlStr);
  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
    throw new Error(`Refusing non-loopback ${label} host: ${parsed.origin}`);
  }
  return parsed.origin;
}

function normalizeEmulatorOrigin(raw: string | undefined, fallback: string, label: string): string {
  const trimmed = (raw || fallback).trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return assertLoopbackOrigin(withScheme, label);
}

export function getEmulatorConfig(): EmulatorConfig {
  return {
    projectId: (process.env.E2E_FIREBASE_PROJECT_ID || 'gen-lang-client-0618196986').trim(),
    authOrigin: normalizeEmulatorOrigin(
      process.env.FIREBASE_AUTH_EMULATOR_HOST,
      '127.0.0.1:9099',
      'Auth Emulator'
    ),
    firestoreOrigin: normalizeEmulatorOrigin(
      process.env.FIRESTORE_EMULATOR_HOST,
      '127.0.0.1:8080',
      'Firestore Emulator'
    ),
    apiKey: (process.env.VITE_FIREBASE_API_KEY || 'demo-e2e-api-key').trim(),
  };
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { mapValue: { fields: Record<string, FirestoreValue> } }
  | { arrayValue: { values: FirestoreValue[] } };

function toFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function toFirestoreFields(docData: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(docData)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return fields;
}

export async function clearEmulators(cfg: EmulatorConfig = getEmulatorConfig()): Promise<void> {
  const authResetUrl = `${cfg.authOrigin}/emulator/v1/projects/${cfg.projectId}/accounts`;
  const fsResetUrl = `${cfg.firestoreOrigin}/emulator/v1/projects/${cfg.projectId}/databases/(default)/documents`;
  const [authRes, fsRes] = await Promise.all([
    fetch(authResetUrl, { method: 'DELETE' }),
    fetch(fsResetUrl, { method: 'DELETE' }),
  ]);
  if (!authRes.ok) {
    throw new Error(`Failed to reset Auth emulator (${authRes.status}): ${await authRes.text()}`);
  }
  if (!fsRes.ok) {
    throw new Error(`Failed to reset Firestore emulator (${fsRes.status}): ${await fsRes.text()}`);
  }
}

export async function writeEmulatorDocAdmin(
  docPath: string,
  data: Record<string, unknown>,
  cfg: EmulatorConfig = getEmulatorConfig()
): Promise<void> {
  const cleanPath = docPath.replace(/^\/+/, '');
  const url = `${cfg.firestoreOrigin}/v1/projects/${cfg.projectId}/databases/(default)/documents/${cleanPath}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify({ fields: toFirestoreFields(data) }),
  });
  if (!res.ok) {
    throw new Error(`Failed to seed Firestore doc ${cleanPath} (${res.status}): ${await res.text()}`);
  }
}

export async function readEmulatorDocAsUser(
  docPath: string,
  idToken: string,
  cfg: EmulatorConfig = getEmulatorConfig()
): Promise<{ status: number; bodyText: string; denied: boolean }> {
  const cleanPath = docPath.replace(/^\/+/, '');
  const url = `${cfg.firestoreOrigin}/v1/projects/${cfg.projectId}/databases/(default)/documents/${cleanPath}`;
  const headers: Record<string, string> = {};
  if (idToken.trim().length > 0) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  const res = await fetch(url, {
    method: 'GET',
    headers,
  });
  const bodyText = await res.text();
  const denied =
    res.status === 403 ||
    /PERMISSION_DENIED/i.test(bodyText);
  return { status: res.status, bodyText, denied };
}

export async function signInEmulatorUserRest(
  email: string,
  pin: string,
  accountSalt: string,
  cfg: EmulatorConfig = getEmulatorConfig()
): Promise<{ localId: string; idToken: string }> {
  const authPassword = await derivePortableAuthCredential(pin, accountSalt);
  const url = `${cfg.authOrigin}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(cfg.apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password: authPassword,
      returnSecureToken: true,
    }),
  });
  if (!res.ok) {
    throw new Error(`Emulator REST sign-in failed for ${email} (${res.status}): ${await res.text()}`);
  }
  const payload = (await res.json()) as { localId: string; idToken: string };
  return payload;
}

async function createEmulatorAuthUser(
  account: { uid: string; email: string; displayName: string; password: string },
  cfg: EmulatorConfig
): Promise<void> {
  // Public accounts:signUp rejects localId (UNEXPECTED_PARAMETER: User ID).
  // Use the emulator Admin accounts endpoint with Bearer owner to preserve deterministic UID & emailVerified.
  const url = `${cfg.authOrigin}/identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/accounts`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify({
      localId: account.uid,
      email: account.email,
      password: account.password,
      displayName: account.displayName,
      emailVerified: true,
    }),
  });
  if (!res.ok) {
    throw new Error(`Emulator create user failed for ${account.uid} (${res.status}): ${await res.text()}`);
  }
}

export async function seedIsolatedAccount(
  params: {
    uid: string;
    email: string;
    username: string;
    displayName: string;
    talk2tmId: string;
    pin: string;
    privateNoteCanary: string;
    nowIso?: string;
  },
  cfg: EmulatorConfig = getEmulatorConfig()
): Promise<SeededAccount> {
  const nowIso = params.nowIso || '2026-12-30T10:00:00.000Z';
  const accountSalt = crypto
    .createHash('sha256')
    .update(`talk2tm-e2e-salt:${params.uid}`)
    .digest('hex')
    .slice(0, 32);
  const password = await derivePortableAuthCredential(params.pin, accountSalt);

  await createEmulatorAuthUser(
    {
      uid: params.uid,
      email: params.email,
      displayName: params.displayName,
      password,
    },
    cfg
  );

  const emailLookupTag = `email:${params.email.trim().toLowerCase()}`;
  const loginEntry = await sealLoginDirectoryEntry({
    uid: params.uid,
    email: params.email,
    pin: params.pin,
    lookupTag: emailLookupTag,
    accountSalt,
    updatedAt: nowIso,
  });

  await writeEmulatorDocAdmin(
    `users/${params.uid}`,
    {
      uid: params.uid,
      talk2tmId: params.talk2tmId,
      username: params.username,
      createdAt: nowIso,
      registrationCompleted: true,
    },
    cfg
  );

  await writeEmulatorDocAdmin(
    `userProfiles/${params.talk2tmId}`,
    {
      talk2tmId: params.talk2tmId,
      uid: params.uid,
      displayName: params.displayName,
      username: params.username,
      active: true,
      createdAt: nowIso,
    },
    cfg
  );

  await writeEmulatorDocAdmin(
    `userPrivacy/${params.uid}`,
    {
      uid: params.uid,
      visibility: 'private',
      showUsername: false,
      showPhoto: false,
      publicNote: params.privateNoteCanary.slice(0, 100),
      updatedAt: nowIso,
    },
    cfg
  );

  await writeEmulatorDocAdmin(`loginDirectory/${loginEntry.lookupId}`, { ...loginEntry }, cfg);

  return {
    uid: params.uid,
    email: params.email,
    username: params.username,
    displayName: params.displayName,
    talk2tmId: params.talk2tmId,
    pin: params.pin,
    accountSalt,
    lookupId: loginEntry.lookupId,
    privateNoteCanary: params.privateNoteCanary,
  };
}

export async function seedPrivateConversation(
  sender: SeededAccount,
  peer: SeededAccount,
  messageCanary: string,
  cfg: EmulatorConfig = getEmulatorConfig()
): Promise<SeededConversation> {
  const nowIso = '2026-12-30T10:05:00.000Z';
  const [first, second] = [sender, peer].sort((x, y) => x.uid.localeCompare(y.uid));
  const conversationId = `conv_${first.uid}_${second.uid}`;
  const messageId = `msg_e2e_${sender.uid}_001`;

  await writeEmulatorDocAdmin(
    `conversations/${conversationId}`,
    {
      conversationId,
      participantA: first.uid,
      participantB: second.uid,
      talk2tmIdA: first.talk2tmId,
      talk2tmIdB: second.talk2tmId,
      displayNameA: first.displayName,
      displayNameB: second.displayName,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    cfg
  );

  await writeEmulatorDocAdmin(
    `conversations/${conversationId}/messages/${messageId}`,
    {
      messageId,
      conversationId,
      senderId: sender.uid,
      senderTalk2tmId: sender.talk2tmId,
      text: messageCanary,
      clientId: `client_${messageId}`,
      createdAt: nowIso,
      status: 'synced',
    },
    cfg
  );

  return {
    conversationId,
    participantA: first.uid,
    participantB: second.uid,
    messageId,
    messageCanary,
  };
}
