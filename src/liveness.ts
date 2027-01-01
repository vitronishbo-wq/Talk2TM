/**
 * Talk2TM — Cliente de Verificação por Selfie Guiada / Liveness (FEAT-SEC-LIVENESS-01)
 *
 * - Zero custo / sem SDK biométrico pago.
 * - Comunica com a Edge Function Supabase `liveness-verify` usando Bearer ID Token Firebase.
 * - Selfie WebP limitada a 200 KB e apagada imediatamente após revisão humana (burn-after-review).
 */

import { getFirebaseAuth } from './firebase/firestore';

export type LivenessChallengePose = 'turn_left' | 'turn_right' | 'smile' | 'thumbs_up';
export type LivenessVerificationStatus =
  | 'challenge_issued'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'expired';
export type AdminLivenessFilter = 'pending_review' | 'approved' | 'rejected';

export interface LivenessStatusSummary {
  id: string;
  status: LivenessVerificationStatus;
  pose: LivenessChallengePose;
  challengeExpiresAt: string;
  submittedAt: string | null;
  decidedAt: string | null;
  reviewNote: string | null;
}

export interface LivenessChallenge {
  id: string;
  pose: LivenessChallengePose;
  expiresAt: string;
}

export interface AdminLivenessQueueItem {
  id: string;
  uid: string;
  status: AdminLivenessFilter;
  pose: LivenessChallengePose;
  signedUrl: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  reviewNote: string | null;
}

export const LIVENESS_MAX_SELFIE_BYTES = 204_800; // 200 KB
const DEFAULT_LIVENESS_TIMEOUT_MS = 8_000;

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

export function getLivenessVerifyEndpoint(override?: string | null): string {
  if (typeof override === 'string') {
    const trimmed = override.trim();
    return trimmed ? normalizeEndpointUrl(trimmed) : '';
  }
  const explicit = readPublicEnvVar('VITE_LIVENESS_VERIFY_ENDPOINT');
  if (explicit) {
    return normalizeEndpointUrl(explicit);
  }
  const photoEndpoint = readPublicEnvVar('VITE_PHOTO_STORAGE_ENDPOINT');
  if (photoEndpoint) {
    try {
      const parsed = new URL(photoEndpoint);
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (parsed.hostname.endsWith('.supabase.co') && (parsed.protocol === 'https:' || isLocal)) {
        return `${parsed.origin}/functions/v1/liveness-verify`;
      }
    } catch {
      // Sem endpoint configurado
    }
  }
  return '';
}

export function validateLivenessSelfieBlob(blob: Blob): { valid: boolean; reason?: 'type' | 'size' } {
  if (!blob || blob.type !== 'image/webp') {
    return { valid: false, reason: 'type' };
  }
  if (blob.size <= 0 || blob.size > LIVENESS_MAX_SELFIE_BYTES) {
    return { valid: false, reason: 'size' };
  }
  return { valid: true };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function getPrimaryBearerToken(): Promise<string | null> {
  try {
    const user = getFirebaseAuth()?.currentUser;
    if (!user || user.isAnonymous) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

async function callLivenessEndpoint<T>(params: {
  body: Record<string, unknown>;
  endpointOverride?: string | null;
  idTokenOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<T> {
  const endpoint = getLivenessVerifyEndpoint(params.endpointOverride);
  if (!endpoint) {
    throw new Error('liveness/endpoint-unavailable');
  }
  const token = params.idTokenOverride ?? (await getPrimaryBearerToken());
  if (!token) {
    throw new Error('liveness/auth-required');
  }
  const fetchFn = params.fetchImpl ?? fetch;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), DEFAULT_LIVENESS_TIMEOUT_MS) : null;
  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params.body),
      signal: controller?.signal,
    });
    const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      const code = typeof json.error === 'string' ? json.error : `HTTP_${resp.status}`;
      throw new Error(`liveness/${code}`);
    }
    return json as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchOwnLivenessStatus(options?: {
  endpointOverride?: string | null;
  idTokenOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<LivenessStatusSummary | null> {
  const res = await callLivenessEndpoint<{ ok: boolean; verification: LivenessStatusSummary | null }>({
    body: { action: 'status' },
    endpointOverride: options?.endpointOverride,
    idTokenOverride: options?.idTokenOverride,
    fetchImpl: options?.fetchImpl,
  });
  return res.verification ?? null;
}

export async function startLivenessChallenge(options?: {
  endpointOverride?: string | null;
  idTokenOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<LivenessChallenge> {
  const res = await callLivenessEndpoint<{ ok: boolean; challenge: LivenessChallenge }>({
    body: { action: 'start-challenge' },
    endpointOverride: options?.endpointOverride,
    idTokenOverride: options?.idTokenOverride,
    fetchImpl: options?.fetchImpl,
  });
  return res.challenge;
}

export async function submitLivenessSelfie(params: {
  challengeId: string;
  imageBlob: Blob;
  endpointOverride?: string | null;
  idTokenOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ id: string; status: 'pending_review'; submittedAt: string }> {
  const check = validateLivenessSelfieBlob(params.imageBlob);
  if (!check.valid) {
    throw new Error(check.reason === 'size' ? 'liveness/INVALID_IMAGE_SIZE' : 'liveness/INVALID_IMAGE_FORMAT');
  }
  const buf = new Uint8Array(await params.imageBlob.arrayBuffer());
  const imageBase64 = bytesToBase64(buf);
  const res = await callLivenessEndpoint<{
    ok: boolean;
    id: string;
    status: 'pending_review';
    submittedAt: string;
  }>({
    body: {
      action: 'submit-selfie',
      challengeId: params.challengeId,
      imageBase64,
    },
    endpointOverride: params.endpointOverride,
    idTokenOverride: params.idTokenOverride,
    fetchImpl: params.fetchImpl,
  });
  return { id: res.id, status: res.status, submittedAt: res.submittedAt };
}

export async function withdrawOwnLivenessVerification(options?: {
  endpointOverride?: string | null;
  idTokenOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  await callLivenessEndpoint({
    body: { action: 'delete-own' },
    endpointOverride: options?.endpointOverride,
    idTokenOverride: options?.idTokenOverride,
    fetchImpl: options?.fetchImpl,
  });
}

export async function fetchAdminLivenessQueue(params: {
  status: AdminLivenessFilter;
  idToken: string;
  endpointOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<AdminLivenessQueueItem[]> {
  const res = await callLivenessEndpoint<{ ok: boolean; items: AdminLivenessQueueItem[] }>({
    body: { action: 'admin-queue', status: params.status },
    idTokenOverride: params.idToken,
    endpointOverride: params.endpointOverride,
    fetchImpl: params.fetchImpl,
  });
  return Array.isArray(res.items) ? res.items : [];
}

export async function reviewAdminLivenessVerification(params: {
  verificationId: string;
  decision: 'approved' | 'rejected';
  note?: string;
  idToken: string;
  endpointOverride?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ id: string; status: 'approved' | 'rejected'; burnedSelfie: boolean }> {
  const res = await callLivenessEndpoint<{
    ok: boolean;
    id: string;
    status: 'approved' | 'rejected';
    burnedSelfie: boolean;
  }>({
    body: {
      action: 'admin-review',
      verificationId: params.verificationId,
      decision: params.decision,
      note: params.note,
    },
    idTokenOverride: params.idToken,
    endpointOverride: params.endpointOverride,
    fetchImpl: params.fetchImpl,
  });
  return { id: res.id, status: res.status, burnedSelfie: Boolean(res.burnedSelfie) };
}
