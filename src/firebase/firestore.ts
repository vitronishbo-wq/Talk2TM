import { initializeApp, deleteApp, getApps, FirebaseApp, FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  signInWithEmailAndPassword,
  signOut,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  Auth,
  User,
} from 'firebase/auth';
import {
  initializeFirestore,
  connectFirestoreEmulator,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  clearIndexedDbPersistence,
  Firestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  Unsubscribe,
  serverTimestamp,
  arrayUnion,
  writeBatch,
  runTransaction,
} from 'firebase/firestore';
import {
  Conversation,
  ConversationInvite,
  ConversationMessage,
  Message,
  PhoneDirectoryEntry,
  Room,
  UsernameDirectoryEntry,
  UserProfile,
} from '../types';
import { t } from '../i18n';
import { addBlockedUidLocally, isLocallyBlockedPair, recordInviteRateLimitAttempt } from '../safety';
import { maxIsoDate, selectLatestMessages } from '../utils/unread';
import { hashPhoneNumber, normalizePhoneNumber } from '../utils/phone';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

/**
 * Camada 2 — Estado de Autenticação Único
 * Distingue:
 * - uninitialized (não inicializada)
 * - authenticating (em processo de autenticação)
 * - authenticated_non_anonymous (autenticada não anônima)
 * - anonymous (sessão anônima)
 * - failed (autenticação falhada)
 */
export enum AuthState {
  UNINITIALIZED = 'uninitialized',
  AUTHENTICATING = 'authenticating',
  AUTHENTICATED_NON_ANONYMOUS = 'authenticated_non_anonymous',
  ANONYMOUS = 'anonymous',
  FAILED = 'failed',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let firebaseApp: FirebaseApp | null = null;
let firestoreDb: Firestore | null = null;
let firebaseAuth: Auth | null = null;
let activeAuthUser: User | null = null;
let currentAuthState: AuthState = AuthState.UNINITIALIZED;
let ongoingAuthPromise: Promise<User | null> | null = null;
let isConfigured = false;
let firestoreEmulatorConnected = false;
let authEmulatorConnected = false;
let ongoingInitPromise: Promise<{ db: Firestore | null; configured: boolean }> | null = null;
let resetPersistencePromise: Promise<void> | null = null;
let activeFirebaseConfig: Record<string, string | undefined> | null = null;

function isLoopbackHost(hostname: string | undefined): boolean {
  const clean = (hostname || '').trim().toLowerCase();
  return clean === '127.0.0.1' || clean === 'localhost' || clean === '::1' || clean === '[::1]';
}

function parseEmulatorHostPort(raw: string | undefined, fallbackHost: string, fallbackPort: number): {
  host: string;
  port: number;
} {
  const cleaned = (raw || '').trim().replace(/^https?:\/\//, '');
  const idx = cleaned.lastIndexOf(':');
  if (idx > 0) {
    const host = cleaned.slice(0, idx).trim();
    const port = Number.parseInt(cleaned.slice(idx + 1).trim(), 10);
    if (host && Number.isInteger(port) && port > 0 && port <= 65535) {
      return { host, port };
    }
  }
  return { host: fallbackHost, port: fallbackPort };
}

export function getAuthState(): AuthState {
  return currentAuthState;
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const currentUser = getCurrentAuthUser();
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid || null,
      email: currentUser?.email || null,
      emailVerified: currentUser?.emailVerified || null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId || null,
      providerInfo: currentUser?.providerData
        ? currentUser.providerData.map((p) => ({ providerId: p.providerId, email: p.email }))
        : [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function syncAuthState(user: User | null): void {
  activeAuthUser = user;
  if (user && !user.isAnonymous) {
    currentAuthState = AuthState.AUTHENTICATED_NON_ANONYMOUS;
  } else if (user && user.isAnonymous) {
    currentAuthState = AuthState.ANONYMOUS;
  } else {
    currentAuthState = AuthState.UNINITIALIZED;
  }
}

export function getCurrentAuthUser(): User | null {
  return firebaseAuth?.currentUser || activeAuthUser || null;
}

/**
 * Verifica com rigor se o usuário está autenticado no Firebase Auth e NÃO é anônimo.
 * Utilizado pelos guard checks de envio e outbox.
 */
export function isAuthValidAndNonAnonymous(): boolean {
  const user = getCurrentAuthUser();
  return !!user && user.isAnonymous === false && (
    currentAuthState === AuthState.AUTHENTICATED_NON_ANONYMOUS ||
    currentAuthState === AuthState.UNINITIALIZED ||
    currentAuthState === AuthState.FAILED
  );
}

export function getFirebaseAuth(): Auth | null {
  return firebaseAuth;
}

export function getFirebaseApp(): FirebaseApp | null {
  return firebaseApp;
}

export function getFirebaseDB(): Firestore | null {
  return firestoreDb;
}

export async function getFirebaseAppOptions(): Promise<FirebaseOptions | null> {
  if (!firebaseApp) {
    await initFirebase();
  }
  return firebaseApp ? firebaseApp.options : null;
}

export function trackOngoingAuthPromise(promise: Promise<User | null>): Promise<User | null> {
  const tracked = promise.catch(() => null);
  ongoingAuthPromise = tracked;
  void tracked.finally(() => {
    if (ongoingAuthPromise === tracked) {
      ongoingAuthPromise = null;
    }
  });
  return promise;
}

/**
 * Aguarda a conclusão de qualquer processo de autenticação em andamento ou restaura sessão.
 * Camada 2.2: Disponibiliza promessa que permite aguardar a conclusão antes de operações Firestore.
 */
export async function waitForAuthCompletion(timeoutMs: number = 3000): Promise<User | null> {
  const user = getCurrentAuthUser();
  if (user && !user.isAnonymous && currentAuthState === AuthState.AUTHENTICATED_NON_ANONYMOUS) {
    return user;
  }

  if (ongoingAuthPromise) {
    const timeout = new Promise<null>((res) => setTimeout(() => res(null), timeoutMs));
    return await Promise.race([ongoingAuthPromise, timeout]);
  }

  return await restoreAuthSession(timeoutMs);
}

/**
 * Restaura a sessão do Firebase Auth utilizando onAuthStateChanged (Camada 1 & 2)
 */
export async function restoreAuthSession(timeoutMs: number = 1500): Promise<User | null> {
  const { configured } = await initFirebase();
  if (!configured || !firebaseAuth) {
    currentAuthState = AuthState.UNINITIALIZED;
    return null;
  }

  if (firebaseAuth.currentUser && !firebaseAuth.currentUser.isAnonymous) {
    activeAuthUser = firebaseAuth.currentUser;
    currentAuthState = AuthState.AUTHENTICATED_NON_ANONYMOUS;
    return activeAuthUser;
  }

  return new Promise<User | null>((resolve) => {
    let resolved = false;
    const timer = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        const u = firebaseAuth?.currentUser || null;
        if (u && !u.isAnonymous) {
          activeAuthUser = u;
          currentAuthState = AuthState.AUTHENTICATED_NON_ANONYMOUS;
        } else if (u && u.isAnonymous) {
          currentAuthState = AuthState.ANONYMOUS;
        } else {
          currentAuthState = AuthState.UNINITIALIZED;
        }
        resolve(u);
      }
    }, timeoutMs);

    try {
      const unsubscribe = onAuthStateChanged(
        firebaseAuth!,
        (user) => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timer);
            activeAuthUser = user;
            if (user && !user.isAnonymous) {
              currentAuthState = AuthState.AUTHENTICATED_NON_ANONYMOUS;
            } else if (user && user.isAnonymous) {
              currentAuthState = AuthState.ANONYMOUS;
            } else {
              currentAuthState = AuthState.UNINITIALIZED;
            }
            unsubscribe();
            resolve(user);
          }
        },
        () => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timer);
            unsubscribe();
            currentAuthState = AuthState.FAILED;
            resolve(null);
          }
        }
      );
    } catch {
      if (!resolved) {
        resolved = true;
        clearTimeout(timer);
        currentAuthState = AuthState.FAILED;
        resolve(null);
      }
    }
  });
}

/**
 * Tenta inicializar o Firebase com persistência local avançada (Camadas 06 e 07)
 * Suporta:
 * 1. Variáveis de ambiente Vite (import.meta.env.VITE_FIREBASE_*) para Render, GitHub Pages, Firebase Hosting e produção
 * 2. Fallback Firebase Hosting (/__/firebase/init.json) quando executado em talk2tm.web.app
 * 3. Fallback para /firebase-applet-config.json gerado automaticamente no Google AI Studio
 */
export async function initFirebase(): Promise<{ db: Firestore | null; configured: boolean }> {
  if (resetPersistencePromise) {
    await resetPersistencePromise.catch(() => {});
  }
  if (firestoreDb) {
    return { db: firestoreDb, configured: isConfigured };
  }
  if (ongoingInitPromise) {
    return ongoingInitPromise;
  }

  ongoingInitPromise = initFirebaseInternal();
  try {
    return await ongoingInitPromise;
  } finally {
    ongoingInitPromise = null;
  }
}

async function initFirebaseInternal(): Promise<{ db: Firestore | null; configured: boolean }> {
  let config: Record<string, string | undefined> | null = activeFirebaseConfig ? { ...activeFirebaseConfig } : null;

  // 1. Prioridade: Variáveis de ambiente VITE_FIREBASE_* (Render, GitHub Actions, Vercel, .env)
  const metaEnv: Record<string, string | undefined> =
    typeof import.meta !== 'undefined' && import.meta?.env ? (import.meta.env as unknown as Record<string, string | undefined>) : {};
  const procEnv: Record<string, string | undefined> =
    typeof process !== 'undefined' && process?.env ? (process.env as unknown as Record<string, string | undefined>) : {};
  const envProjectId = metaEnv.VITE_FIREBASE_PROJECT_ID || procEnv.VITE_FIREBASE_PROJECT_ID;
  const envApiKey = metaEnv.VITE_FIREBASE_API_KEY || procEnv.VITE_FIREBASE_API_KEY;

  if (!config || !config.projectId) {
    if (envProjectId && envApiKey) {
      const rawAuthDomain = (metaEnv.VITE_FIREBASE_AUTH_DOMAIN || procEnv.VITE_FIREBASE_AUTH_DOMAIN)?.trim();
      const cleanAuthDomain =
        rawAuthDomain && !rawAuthDomain.startsWith('://') && rawAuthDomain !== '://firebaseapp.com' && rawAuthDomain.includes('.')
          ? rawAuthDomain.replace(/^https?:\/\//, '')
          : `${envProjectId}.firebaseapp.com`;

      config = {
        apiKey: envApiKey,
        authDomain: cleanAuthDomain,
        projectId: envProjectId,
        storageBucket: metaEnv.VITE_FIREBASE_STORAGE_BUCKET || procEnv.VITE_FIREBASE_STORAGE_BUCKET || `${envProjectId}.firebasestorage.app`,
        messagingSenderId: metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || procEnv.VITE_FIREBASE_MESSAGING_SENDER_ID,
        appId: metaEnv.VITE_FIREBASE_APP_ID || procEnv.VITE_FIREBASE_APP_ID,
      };
    } else {
      // 2. Fallback Firebase Hosting para domínios *.web.app ou *.firebaseapp.com
      if (typeof window !== 'undefined' && window.location) {
        const host = window.location.hostname;
        if (host.includes('web.app') || host.includes('firebaseapp.com')) {
          try {
            const hostingRes = await fetch('/__/firebase/init.json');
            if (hostingRes.ok) {
              const hostingConfig = await hostingRes.json();
              if (hostingConfig && hostingConfig.projectId) {
                config = hostingConfig;
              }
            }
          } catch {
            // segue para os outros fallbacks
          }
        }
      }

      // 3. Fallback: carregar firebase-applet-config.json se existir no bundle/servidor
      if (!config || !config.projectId) {
        try {
          const response = await fetch('/firebase-applet-config.json');
          if (response.ok) {
            const fetched = await response.json();
            if (fetched && fetched.projectId) {
              config = fetched;
            }
          }
        } catch {
          // Ignora erro se a requisição falhar
        }
      }

      // 4. Fallback estático padrão do projeto gen-lang-client-0618196986
      if (!config || !config.projectId) {
        config = {
          apiKey: 'AIzaSyCfwTvVhyrRZHk4zzzRweShyVdMnimnzm0',
          authDomain: 'gen-lang-client-0618196986.firebaseapp.com',
          projectId: 'gen-lang-client-0618196986',
          storageBucket: 'gen-lang-client-0618196986.firebasestorage.app',
          messagingSenderId: '511328922010',
          appId: '1:511328922010:web:58c5982b1ab704d93f3223',
        };
      }
    }
  }

  if (!config || !config.projectId) {
    console.warn('Talk2TM: Rodando com mecanismo local offline (sem credenciais remotas do Firebase).');
    return { db: null, configured: false };
  }

  activeFirebaseConfig = { ...config };

  try {
    const defaultApp = getApps().find((a) => a.name === '[DEFAULT]');
    if (!defaultApp) {
      firebaseApp = initializeApp(config);
    } else {
      firebaseApp = defaultApp;
    }

    const useEmulatorsFlag =
      (metaEnv.VITE_FIREBASE_USE_EMULATORS || procEnv.VITE_FIREBASE_USE_EMULATORS || '').trim().toLowerCase() === 'true';
    const currentHostname =
      typeof window !== 'undefined' && window.location ? window.location.hostname : '127.0.0.1';
    const shouldConnectEmulators = useEmulatorsFlag && isLoopbackHost(currentHostname);

    try {
      firestoreDb = initializeFirestore(firebaseApp, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
    } catch {
      // Fallback se abas múltiplas não suportadas
      firestoreDb = initializeFirestore(firebaseApp, {});
    }

    if (shouldConnectEmulators && firestoreDb && !firestoreEmulatorConnected) {
      const fsTarget = parseEmulatorHostPort(
        metaEnv.VITE_FIRESTORE_EMULATOR_HOST || procEnv.VITE_FIRESTORE_EMULATOR_HOST,
        '127.0.0.1',
        8080
      );
      connectFirestoreEmulator(firestoreDb, fsTarget.host, fsTarget.port);
      firestoreEmulatorConnected = true;
    }

    try {
      firebaseAuth = getAuth(firebaseApp);
      if (shouldConnectEmulators && firebaseAuth && !authEmulatorConnected) {
        const authTarget = parseEmulatorHostPort(
          metaEnv.VITE_FIREBASE_AUTH_EMULATOR_HOST || procEnv.VITE_FIREBASE_AUTH_EMULATOR_HOST,
          '127.0.0.1',
          9099
        );
        connectAuthEmulator(firebaseAuth, `http://${authTarget.host}:${authTarget.port}`, {
          disableWarnings: true,
        });
        authEmulatorConnected = true;
      }
      try {
        await setPersistence(firebaseAuth, browserLocalPersistence);
      } catch (pErr) {
        console.debug('Talk2TM: Persistência local configurada ou padrão:', pErr);
      }
      onAuthStateChanged(firebaseAuth, (user) => {
        if (currentAuthState !== AuthState.AUTHENTICATING || (user && !user.isAnonymous)) {
          syncAuthState(user);
        }
      });
    } catch (authInitErr) {
      console.debug('Talk2TM: Inicialização do Firebase Auth ignorada:', authInitErr);
    }

    isConfigured = true;
    console.info(
      shouldConnectEmulators
        ? 'Talk2TM: Firestore/Auth conectados ao Emulator Suite local.'
        : 'Talk2TM: Firestore inicializado com persistência local.'
    );
    return { db: firestoreDb, configured: true };
  } catch (err) {
    console.warn('Talk2TM: Inicialização remota falhou. Modo offline local ativo.', err);
    return { db: null, configured: false };
  }
}

async function deleteResidualFirestoreIndexedDbs(timeoutMs: number = 1500): Promise<void> {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') {
    return;
  }
  try {
    const dbs = await indexedDB.databases();
    const targetNames = dbs
      .map((entry) => entry?.name || '')
      .filter((name) => name.startsWith('firestore/[DEFAULT]/'));

    await Promise.all(
      targetNames.map(
        (name) =>
          new Promise<void>((resolve) => {
            let settled = false;
            const finish = () => {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                resolve();
              }
            };
            const timer = setTimeout(finish, timeoutMs);
            try {
              const req = indexedDB.deleteDatabase(name);
              req.onsuccess = finish;
              req.onerror = finish;
              req.onblocked = finish;
            } catch {
              finish();
            }
          })
      )
    );
  } catch {
    // Falha silenciosa se indexedDB.databases() não estiver disponível no contexto
  }
}

/**
 * Encerra a instância ativa do Firestore com segurança (`terminate`), limpa a persistência local
 * (`clearIndexedDbPersistence` + varredura defensiva de bases `firestore/[DEFAULT]/...`),
 * remove a app `[DEFAULT]` (preservando `talk2tm-admin`) e recria a instância limpa para a
 * sessão seguinte sem deixar documentos privados da conta anterior em IndexedDB.
 */
export async function clearFirestorePersistenceAndReset(options?: {
  reinit?: boolean;
}): Promise<void> {
  if (resetPersistencePromise) {
    await resetPersistencePromise.catch(() => {});
    if (options?.reinit !== false && !firestoreDb) {
      await initFirebase().catch(() => {});
    }
    return;
  }

  const run = async (): Promise<void> => {
    if (ongoingInitPromise) {
      await ongoingInitPromise.catch(() => {});
    }

    const prevDb = firestoreDb;
    const prevAuth = firebaseAuth;
    const prevApp = firebaseApp;

    firestoreDb = null;
    firebaseAuth = null;
    firebaseApp = null;
    activeAuthUser = null;
    currentAuthState = AuthState.UNINITIALIZED;
    isConfigured = false;
    firestoreEmulatorConnected = false;
    authEmulatorConnected = false;
    ongoingAuthPromise = null;

    // Terminate the Firestore Listen WebChannel first on tick 0 so queued targets
    // cannot flush over the old SID while Auth signOut runs.
    if (prevDb) {
      try {
        await terminate(prevDb);
      } catch {
        // Ignora se já terminada
      }
      try {
        await clearIndexedDbPersistence(prevDb);
      } catch {
        // Fallback defensivo abaixo remove bases residuais firestore/[DEFAULT]/...
      }
    }

    if (prevAuth?.currentUser) {
      await signOut(prevAuth).catch(() => {});
    }

    await deleteResidualFirestoreIndexedDbs();

    if (prevApp && prevApp.name === '[DEFAULT]') {
      try {
        await deleteApp(prevApp);
      } catch {
        // Ignora erro caso já tenha sido removida
      }
    }
  };

  resetPersistencePromise = run();
  try {
    await resetPersistencePromise;
  } finally {
    resetPersistencePromise = null;
  }

  if (options?.reinit !== false) {
    await initFirebase().catch(() => {});
  }
}

/**
 * Garante que o usuário esteja autenticado no Firebase Auth (restaura sessão persistente)
 */
export async function ensureFirebaseAuth(): Promise<User | null> {
  const { configured } = await initFirebase();
  if (!configured || !firebaseAuth) {
    return null;
  }

  if (firebaseAuth.currentUser && !firebaseAuth.currentUser.isAnonymous) {
    activeAuthUser = firebaseAuth.currentUser;
    return firebaseAuth.currentUser;
  }

  return await restoreAuthSession(1500);
}

/**
 * Entra ou cria uma sala garantindo a regra de no máximo 2 participantes (Camadas 12 e 13)
 * Com timeout estrito de 2 segundos para nunca travar a interface do usuário em redes lentas ou offline.
 */
export async function joinFirestoreRoom(
  roomId: string,
  userId: string,
  userName: string
): Promise<{ success: boolean; room: Room; error?: string }> {
  // Garante que o UID real do Firebase Auth seja vinculado sob participantA / participantB
  const currentAuth = getCurrentAuthUser();
  const effectiveUid = currentAuth?.uid || userId;

  const nowIso = new Date().toISOString();
  const fallbackRoom: Room = {
    roomId,
    participantA: effectiveUid,
    participantAName: userName,
    participantB: null,
    participantBName: null,
    createdAt: nowIso,
    lastActivity: nowIso,
  };

  try {
    const initPromise = initFirebase();
    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000));
    const initRes = await Promise.race([initPromise, timeoutPromise]);

    if (!initRes || !initRes.db) {
      // Modo local / offline imediato
      return { success: true, room: fallbackRoom };
    }

    const db = initRes.db;
    const roomDocRef = doc(db, 'rooms', roomId);

    const fetchSnap = async () => {
      const snap = await getDoc(roomDocRef);

      if (!snap.exists()) {
        const newRoom: Room = {
          roomId,
          participantA: effectiveUid,
          participantAName: userName,
          participantB: null,
          participantBName: null,
          createdAt: nowIso,
          lastActivity: nowIso,
        };

        await setDoc(roomDocRef, newRoom);
        return { success: true, room: newRoom };
      }

      const data = snap.data() as Room;

      // 1. Se já é um dos participantes pelo UID exato
      if (data.participantA === effectiveUid || data.participantB === effectiveUid) {
        await updateDoc(roomDocRef, {
          lastActivity: nowIso,
        });
        return { success: true, room: { ...data, lastActivity: nowIso } };
      }

      // 2. Se o participante A tem o mesmo nome (atualiza UID com o UID real autenticado do Firebase Auth)
      if (data.participantAName === userName) {
        await updateDoc(roomDocRef, {
          participantA: effectiveUid,
          lastActivity: nowIso,
        });
        return {
          success: true,
          room: { ...data, participantA: effectiveUid, lastActivity: nowIso },
        };
      }

      // 3. Se o participante B tem o mesmo nome (atualiza UID com o UID real autenticado do Firebase Auth)
      if (data.participantBName === userName) {
        await updateDoc(roomDocRef, {
          participantB: effectiveUid,
          lastActivity: nowIso,
        });
        return {
          success: true,
          room: { ...data, participantB: effectiveUid, lastActivity: nowIso },
        };
      }

      // 4. Se a vaga B está disponível
      if (!data.participantB || data.participantB === '') {
        const updated = {
          participantB: effectiveUid,
          participantBName: userName,
          lastActivity: nowIso,
        };

        await updateDoc(roomDocRef, updated);

        return {
          success: true,
          room: {
            ...data,
            participantB: effectiveUid,
            participantBName: userName,
            lastActivity: nowIso,
          },
        };
      }

      // Sala já possui 2 participantes distintos
      return {
        success: false,
        room: data,
        error: t('err.roomFull'),
      };
    };

    const result = await Promise.race([
      fetchSnap(),
      new Promise<{ success: boolean; room: Room }>((resolve) =>
        setTimeout(() => resolve({ success: true, room: fallbackRoom }), 5000)
      ),
    ]);

    return result;
  } catch (error) {
    // Tolerância offline total: se falhar conexão remota, opera localmente
    console.warn('Talk2TM: Firestore não acessível no momento. Operando com armazenamento local.', error);
    return { success: true, room: fallbackRoom };
  }
}

/**
 * Envia mensagem para o Firestore com ID determinístico para idempotência (Camada 09).
 * Layer 2: Procede APENAS com usuário autenticado e não-anônimo.
 */
export interface IdempotentMessageWriteAdapter {
  writeDoc: () => Promise<void>;
  checkRemoteExistsOwnedBySender: () => Promise<boolean>;
}

export function isPermissionDeniedFirestoreError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    const msg = String(error || '').toLowerCase();
    return msg.includes('permission-denied') || msg.includes('insufficient permissions');
  }
  const code = 'code' in error ? String((error as { code?: unknown }).code || '').toLowerCase() : '';
  const msg = 'message' in error ? String((error as { message?: unknown }).message || '').toLowerCase() : '';
  return (
    code === 'permission-denied' ||
    code.endsWith('/permission-denied') ||
    msg.includes('permission-denied') ||
    msg.includes('insufficient permissions')
  );
}

/**
 * Reconcilia escrita idempotente de mensagem quando o ACK de rede foi perdido após commit remoto:
 * se o segundo `setDoc` receber `permission-denied`, verifica se o documento já existe no servidor
 * com o mesmo `senderId` antes de propagar erro de permissão (evita loop infinito no outbox).
 */
export async function writeMessageIdempotentlyOnLostAck(
  adapter: IdempotentMessageWriteAdapter
): Promise<'written' | 'already_synced'> {
  try {
    await adapter.writeDoc();
    return 'written';
  } catch (error) {
    if (isPermissionDeniedFirestoreError(error)) {
      const existsRemotely = await adapter.checkRemoteExistsOwnedBySender().catch(() => false);
      if (existsRemotely) {
        return 'already_synced';
      }
    }
    throw error;
  }
}

export async function sendFirestoreMessage(msg: Message): Promise<void> {
  const { db } = await initFirebase();
  if (!db) return;

  // Layer 2: Explicit guard check — proceed ONLY if auth.currentUser != null and auth.currentUser.isAnonymous === false.
  if (!isAuthValidAndNonAnonymous()) {
    console.warn('Talk2TM [Layer 2 Guard]: Escrita rejeitada em sendFirestoreMessage — usuário não autenticado ou anônimo.');
    throw new Error(t('err.authNonAnonRequired'));
  }

  const authUser = firebaseAuth?.currentUser;
  const effectiveSenderId = authUser ? authUser.uid : msg.senderId;

  const docRef = doc(db, 'messages', msg.messageId);
  const payload: Message = {
    messageId: msg.messageId,
    room: msg.room,
    sender: msg.sender,
    senderId: effectiveSenderId,
    text: msg.text,
    clientId: msg.clientId,
    createdAt: msg.createdAt || new Date().toISOString(),
    status: 'synced',
  };

  try {
    await writeMessageIdempotentlyOnLostAck({
      writeDoc: () => setDoc(docRef, payload),
      checkRemoteExistsOwnedBySender: async () => {
        const snap = await getDocFromServer(docRef);
        if (!snap.exists()) return false;
        const data = snap.data() as { senderId?: unknown; messageId?: unknown } | undefined;
        return data?.senderId === effectiveSenderId && (data?.messageId || snap.id) === msg.messageId;
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `messages/${msg.messageId}`);
  }
}

/**
 * Escuta mensagens de uma sala em tempo real com histórico limitado (Camada 06 e 11)
 */
export function subscribeToMessages(
  roomId: string,
  onNewMessages: (messages: Message[]) => void,
  onError: (err: Error) => void
): Unsubscribe | null {
  if (!firestoreDb || !isAuthValidAndNonAnonymous()) {
    console.debug('Talk2TM [Guard]: subscribeToMessages retido — autenticação necessária.');
    return null;
  }

  let activeUnsubscribe: Unsubscribe | null = null;

  const startListening = (withOrderBy: boolean) => {
    try {
      const q = withOrderBy
        ? query(
            collection(firestoreDb!, 'messages'),
            where('room', '==', roomId),
            orderBy('createdAt', 'desc'),
            limit(80)
          )
        : query(
            collection(firestoreDb!, 'messages'),
            where('room', '==', roomId)
          );

      activeUnsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const currentUid = getCurrentAuthUser()?.uid;
          const messages: Message[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as Message;
            // Se a mensagem foi marcada como apagada para este usuário na nuvem, ignora
            if (currentUid && data.deletedFor && Array.isArray(data.deletedFor) && data.deletedFor.includes(currentUid)) {
              return;
            }
            messages.push({
              ...data,
              messageId: data.messageId || d.id,
              status: 'synced',
            });
          });
          // Seleciona as mais recentes e ordena cronologicamente (nunca descarta recentes no fallback)
          onNewMessages(selectLatestMessages(messages, 80));
        },
        (err) => {
          if (withOrderBy) {
            console.warn('Talk2TM: Query com índice composto pendente. Ativando listener resiliente...', err);
            startListening(false);
          } else {
            console.warn('Erro no listener de mensagens:', err);
            onError(err);
          }
        }
      );
    } catch (e) {
      if (withOrderBy) {
        startListening(false);
      } else {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  };

  startListening(true);

  return () => {
    if (activeUnsubscribe) {
      activeUnsubscribe();
    }
  };
}

/**
 * Escuta status da sala em tempo real
 */
export function subscribeToRoom(
  roomId: string,
  onRoomUpdate: (room: Room) => void
): Unsubscribe | null {
  if (!firestoreDb || !isAuthValidAndNonAnonymous()) {
    console.debug('Talk2TM [Guard]: subscribeToRoom retido — autenticação necessária.');
    return null;
  }

  const docRef = doc(firestoreDb, 'rooms', roomId);
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        onRoomUpdate(snap.data() as Room);
      }
    },
    (err) => {
      console.warn('Erro no listener da sala:', err);
    }
  );
}

/**
 * Atualiza a data da última leitura de um participante no Firestore
 */
export async function updateFirestoreLastRead(
  roomId: string,
  userId: string,
  userName: string,
  readAtIso: string
): Promise<void> {
  const { db, configured } = await initFirebase();
  if (!configured || !db) return;
  if (!isAuthValidAndNonAnonymous()) return;

  try {
    const roomDocRef = doc(db, 'rooms', roomId);
    await updateDoc(roomDocRef, {
      [`lastRead.${userName}`]: readAtIso,
      [`lastRead.${userId}`]: readAtIso,
      lastActivity: readAtIso,
    });
  } catch (error) {
    console.debug('Talk2TM: Falha silenciosa ao sincronizar lastRead no Firestore:', error);
  }
}

/**
 * Retorna a data ISO da última leitura do parceiro na sala
 */
export function getPartnerLastRead(
  room: Room | null,
  currentUserName: string,
  currentUserId?: string
): string | null {
  if (!room) return null;

  let partnerName = currentUserName === 'Truman' ? 'Mãezinha' : 'Truman';
  if (room.participantAName && room.participantBName) {
    if (room.participantAName === currentUserName || (currentUserId && room.participantA === currentUserId)) {
      partnerName = room.participantBName;
    } else if (room.participantBName === currentUserName || (currentUserId && room.participantB === currentUserId)) {
      partnerName = room.participantAName;
    }
  }

  let partnerId: string | null = null;
  if (currentUserId) {
    if (room.participantA === currentUserId) {
      partnerId = room.participantB || null;
    } else if (room.participantB === currentUserId) {
      partnerId = room.participantA || null;
    }
  }
  if (!partnerId) {
    if (room.participantAName === partnerName) {
      partnerId = room.participantA;
    } else if (room.participantBName === partnerName) {
      partnerId = room.participantB || null;
    }
  }

  const candidates: Array<string | null | undefined> = [];
  if (room.lastRead) {
    if (partnerName && room.lastRead[partnerName]) {
      candidates.push(room.lastRead[partnerName]);
    }
    if (partnerId && room.lastRead[partnerId]) {
      candidates.push(room.lastRead[partnerId]);
    }
  }
  if (
    (partnerId && room.participantA === partnerId) ||
    (partnerName && room.participantAName === partnerName)
  ) {
    candidates.push(room.lastReadA);
  }
  if (
    (partnerId && room.participantB === partnerId) ||
    (partnerName && room.participantBName === partnerName)
  ) {
    candidates.push(room.lastReadB);
  }

  return maxIsoDate(...candidates);
}

/**
 * Envia mensagem para o canal da conversa bilateral (conversations/{conversationId}/messages/{messageId}).
 * Respeita a regra de segurança isConversationParticipant e senderId == request.auth.uid.
 */
export async function sendFirestoreConversationMessage(msg: Message | ConversationMessage): Promise<void> {
  const { db } = await initFirebase();
  if (!db) return;

  if (!isAuthValidAndNonAnonymous()) {
    console.warn('Talk2TM [Guard]: Escrita rejeitada em sendFirestoreConversationMessage — usuário não autenticado ou anônimo.');
    throw new Error(t('err.authNonAnonRequired'));
  }

  const authUser = firebaseAuth?.currentUser;
  const effectiveSenderId = authUser ? authUser.uid : msg.senderId;
  const conversationId = ('conversationId' in msg && msg.conversationId) ? msg.conversationId : ('room' in msg ? msg.room : '');

  if (!conversationId) {
    throw new Error(t('err.conversationIdRequired'));
  }

  const docRef = doc(db, 'conversations', conversationId, 'messages', msg.messageId);
  const nowIso = msg.createdAt || new Date().toISOString();

  const payload: ConversationMessage = {
    messageId: msg.messageId,
    conversationId,
    senderId: effectiveSenderId,
    senderTalk2tmId: ('senderTalk2tmId' in msg && msg.senderTalk2tmId) ? msg.senderTalk2tmId : ('sender' in msg ? msg.sender : ''),
    text: msg.text,
    clientId: msg.clientId,
    createdAt: nowIso,
    status: 'synced',
  };

  try {
    await writeMessageIdempotentlyOnLostAck({
      writeDoc: () => setDoc(docRef, payload),
      checkRemoteExistsOwnedBySender: async () => {
        const snap = await getDocFromServer(docRef);
        if (!snap.exists()) return false;
        const data = snap.data() as { senderId?: unknown; messageId?: unknown } | undefined;
        return data?.senderId === effectiveSenderId && (data?.messageId || snap.id) === msg.messageId;
      },
    });
    // Atualiza updatedAt na conversa em segundo plano
    try {
      const convDocRef = doc(db, 'conversations', conversationId);
      await updateDoc(convDocRef, {
        updatedAt: nowIso,
      });
    } catch {
      // Ignora erro não-bloqueante na atualização do pai
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${conversationId}/messages/${msg.messageId}`);
  }
}

/**
 * Escuta mensagens de uma conversa em tempo real
 */
export function subscribeToConversationMessages(
  conversationId: string,
  onNewMessages: (messages: Message[]) => void,
  onError: (err: Error) => void
): Unsubscribe | null {
  if (!firestoreDb || !isAuthValidAndNonAnonymous()) {
    console.debug('Talk2TM [Guard]: subscribeToConversationMessages retido — autenticação necessária.');
    return null;
  }

  let activeUnsubscribe: Unsubscribe | null = null;

  const startListening = (withOrderBy: boolean) => {
    try {
      const messagesCollection = collection(firestoreDb!, 'conversations', conversationId, 'messages');
      const q = withOrderBy
        ? query(messagesCollection, orderBy('createdAt', 'desc'), limit(80))
        : query(messagesCollection);

      activeUnsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const currentUid = getCurrentAuthUser()?.uid;
          const messages: Message[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as any;
            // Se a mensagem foi marcada como apagada para este usuário na nuvem, ignora
            if (currentUid && data.deletedFor && Array.isArray(data.deletedFor) && data.deletedFor.includes(currentUid)) {
              return;
            }
            messages.push({
              messageId: data.messageId || d.id,
              room: conversationId,
              conversationId: conversationId,
              sender: data.senderTalk2tmId || data.sender || '',
              senderTalk2tmId: data.senderTalk2tmId || '',
              senderId: data.senderId,
              text: data.text,
              clientId: data.clientId,
              createdAt: data.createdAt,
              status: 'synced',
              deletedFor: data.deletedFor || [],
            });
          });
          // Seleciona as mais recentes e ordena cronologicamente (nunca descarta recentes no fallback)
          onNewMessages(selectLatestMessages(messages, 80));
        },
        (err) => {
          if (withOrderBy) {
            console.warn('Talk2TM: Listener de conversa com orderBy pendente. Ativando listener resiliente...', err);
            startListening(false);
          } else {
            console.warn('Erro no listener de mensagens da conversa:', err);
            onError(err);
          }
        }
      );
    } catch (e) {
      if (withOrderBy) {
        startListening(false);
      } else {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  };

  startListening(true);

  return () => {
    if (activeUnsubscribe) {
      activeUnsubscribe();
    }
  };
}

/**
 * Escuta atualizações do documento da conversa em tempo real
 */
export function subscribeToConversation(
  conversationId: string,
  onConversationUpdate: (conv: Conversation) => void
): Unsubscribe | null {
  if (!firestoreDb || !isAuthValidAndNonAnonymous()) {
    console.debug('Talk2TM [Guard]: subscribeToConversation retido — autenticação necessária.');
    return null;
  }

  const docRef = doc(firestoreDb, 'conversations', conversationId);
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        onConversationUpdate(snap.data() as Conversation);
      }
    },
    (err) => {
      console.warn('Erro no listener da conversa:', err);
    }
  );
}

/**
 * Atualiza carimbo de leitura de conversa bilateral
 */
export async function updateConversationLastRead(
  conversationId: string,
  userId: string,
  _userName: string,
  readAtIso: string
): Promise<void> {
  const { db, configured } = await initFirebase();
  if (!configured || !db) return;
  if (!isAuthValidAndNonAnonymous()) return;

  try {
    const convDocRef = doc(db, 'conversations', conversationId);
    const snap = await getDoc(convDocRef);
    if (!snap.exists()) return;
    const conv = snap.data() as Conversation;

    const updates: Record<string, any> = {
      updatedAt: readAtIso,
    };
    if (conv.participantA === userId) {
      updates.lastReadA = readAtIso;
    } else if (conv.participantB === userId) {
      updates.lastReadB = readAtIso;
    }

    await updateDoc(convDocRef, updates);
  } catch (error) {
    console.debug('Talk2TM: Falha silenciosa ao sincronizar lastRead na conversa:', error);
  }
}

/**
 * Obtém ou cria uma conversa bilateral entre dois participantes
 */
export async function getOrCreateConversation(
  userA: { uid: string; talk2tmId: string; displayName: string },
  userB: { uid: string; talk2tmId: string; displayName: string }
): Promise<Conversation> {
  if (!userA.uid || !userB.uid || userA.uid === userB.uid) {
    throw new Error(t('err.bilateralNeedsTwo'));
  }

  const { db } = await initFirebase();
  const sortedUids = [userA.uid, userB.uid].sort();
  const conversationId = `conv_${sortedUids[0]}_${sortedUids[1]}`;

  const isAFirst = userA.uid === sortedUids[0];
  const pA = isAFirst ? userA : userB;
  const pB = isAFirst ? userB : userA;

  const now = new Date().toISOString();

  if (db && isAuthValidAndNonAnonymous()) {
    try {
      const convRef = doc(db, 'conversations', conversationId);
      const snap = await getDoc(convRef);
      if (snap.exists()) {
        return snap.data() as Conversation;
      }
      const newConv: Conversation = {
        conversationId,
        participantA: pA.uid,
        participantB: pB.uid,
        talk2tmIdA: pA.talk2tmId,
        talk2tmIdB: pB.talk2tmId,
        displayNameA: pA.displayName,
        displayNameB: pB.displayName,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(convRef, newConv);
      return newConv;
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `conversations/${conversationId}`);
    }
  }

  // Fallback offline
  return {
    conversationId,
    participantA: pA.uid,
    participantB: pB.uid,
    talk2tmIdA: pA.talk2tmId,
    talk2tmIdB: pB.talk2tmId,
    displayNameA: pA.displayName,
    displayNameB: pB.displayName,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Obtém uma conversa bilateral pelo ID caso o utilizador seja participante.
 */
export async function getConversationById(conversationId: string): Promise<Conversation | null> {
  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) return null;
  try {
    const snap = await getDoc(doc(db, 'conversations', conversationId));
    return snap.exists() ? (snap.data() as Conversation) : null;
  } catch {
    return null;
  }
}

/**
 * Consulta um perfil público interno pelo Talk2TM ID.
 */
export async function fetchUserProfileByTalk2tmId(talk2tmId: string): Promise<UserProfile | null> {
  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) return null;
  try {
    const snap = await getDoc(doc(db, 'userProfiles', talk2tmId.trim().toUpperCase()));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch {
    return null;
  }
}

export function assertOnlineForInviteOperation(
  isOnline: boolean = typeof navigator === 'undefined' ? true : navigator.onLine !== false
): void {
  if (!isOnline) {
    throw new Error(t('err.inviteOfflineUnavailable'));
  }
}

function isFirestoreNetworkOfflineError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline')
  );
}

function isDomainInviteError(err: unknown): err is Error {
  if (!(err instanceof Error)) return false;
  const known = new Set([
    t('err.inviteOfflineUnavailable'),
    t('err.inviteNoLongerPending'),
    t('safety.errBlockedInteraction'),
    t('err.cannotInviteSelf'),
    t('err.contactUnavailable'),
    t('err.usernameNotFound'),
  ]);
  return known.has(err.message);
}

export function buildCanonicalPairIds(uid1: string, uid2: string): {
  pairKey: string;
  conversationId: string;
  inviteId: string;
  participantA: string;
  participantB: string;
} {
  const sorted = [uid1, uid2].sort();
  const participantA = sorted[0];
  const participantB = sorted[1];
  const pairKey = `conv_${participantA}_${participantB}`;
  return {
    pairKey,
    conversationId: pairKey,
    inviteId: pairKey,
    participantA,
    participantB,
  };
}

export function buildCanonicalConversationDoc(
  user1: { uid: string; talk2tmId: string; displayName: string },
  user2: { uid: string; talk2tmId: string; displayName: string },
  nowIso: string = new Date().toISOString()
): Conversation {
  const { conversationId, participantA } = buildCanonicalPairIds(user1.uid, user2.uid);
  const pA = user1.uid === participantA ? user1 : user2;
  const pB = user1.uid === participantA ? user2 : user1;
  return {
    conversationId,
    participantA: pA.uid,
    participantB: pB.uid,
    talk2tmIdA: pA.talk2tmId,
    talk2tmIdB: pB.talk2tmId,
    displayNameA: (pA.displayName || pA.talk2tmId).slice(0, 30),
    displayNameB: (pB.displayName || pB.talk2tmId).slice(0, 30),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface InvitePairTransactionAdapter {
  getConversation(conversationId: string): Promise<Conversation | null>;
  getInvite(inviteId: string): Promise<ConversationInvite | null>;
  isPairBlocked(uidA: string, uidB: string): Promise<boolean>;
  setInvite(inviteId: string, invite: ConversationInvite): void;
  updateInvite(inviteId: string, fields: Partial<ConversationInvite>): void;
  setConversation(conversationId: string, conversation: Conversation): void;
}

export async function executeSendInvitePairTransaction(
  tx: InvitePairTransactionAdapter,
  fromUser: { uid: string; talk2tmId: string; displayName: string },
  targetProfile: { uid: string; talk2tmId: string; displayName: string },
  nowIso: string = new Date().toISOString()
): Promise<{ status: 'invited' | 'already_connected'; invite?: ConversationInvite; conversation?: Conversation }> {
  if (!fromUser.uid || !targetProfile.uid || targetProfile.uid === fromUser.uid) {
    throw new Error(t('err.cannotInviteSelf'));
  }

  const { conversationId, inviteId } = buildCanonicalPairIds(fromUser.uid, targetProfile.uid);

  // Todas as leituras antes de qualquer escrita (exigência transacional do Firestore)
  const [blocked, existingConv, existingInvite] = await Promise.all([
    tx.isPairBlocked(fromUser.uid, targetProfile.uid),
    tx.getConversation(conversationId),
    tx.getInvite(inviteId),
  ]);

  if (blocked) {
    throw new Error(t('safety.errBlockedInteraction'));
  }

  if (existingConv) {
    return { status: 'already_connected', conversation: existingConv };
  }

  const cleanFromName = (fromUser.displayName || fromUser.talk2tmId).slice(0, 30);

  if (existingInvite) {
    if (existingInvite.status === 'pending') {
      if (existingInvite.fromUid === fromUser.uid) {
        return { status: 'invited', invite: existingInvite };
      }
      // Convite cruzado simultâneo: aceita atomicamente o convite oposto e cria uma única conversa canónica
      tx.updateInvite(inviteId, {
        status: 'accepted',
        updatedAt: nowIso,
      });
      const conv = buildCanonicalConversationDoc(
        {
          uid: existingInvite.fromUid,
          talk2tmId: existingInvite.fromTalk2tmId,
          displayName: existingInvite.fromDisplayName,
        },
        fromUser,
        nowIso
      );
      tx.setConversation(conversationId, conv);
      return { status: 'already_connected', conversation: conv };
    }

    if (existingInvite.status === 'accepted') {
      // Recuperação de sincronização parcial: convite aceite sem documento conversations/{pairKey}
      const conv = buildCanonicalConversationDoc(targetProfile, fromUser, nowIso);
      tx.setConversation(conversationId, conv);
      return { status: 'already_connected', conversation: conv };
    }

    // Convite anterior estava 'declined' ou 'cancelled': reabre mantendo inviteId/conversationId/createdAt
    tx.updateInvite(inviteId, {
      fromUid: fromUser.uid,
      fromDisplayName: cleanFromName,
      fromTalk2tmId: fromUser.talk2tmId,
      toUid: targetProfile.uid,
      toTalk2tmId: targetProfile.talk2tmId,
      status: 'pending',
      updatedAt: nowIso,
    });
    return {
      status: 'invited',
      invite: {
        ...existingInvite,
        fromUid: fromUser.uid,
        fromDisplayName: cleanFromName,
        fromTalk2tmId: fromUser.talk2tmId,
        toTalk2tmId: targetProfile.talk2tmId,
        toUid: targetProfile.uid,
        status: 'pending',
        updatedAt: nowIso,
      },
    };
  }

  const invite: ConversationInvite = {
    inviteId,
    fromUid: fromUser.uid,
    fromDisplayName: cleanFromName,
    fromTalk2tmId: fromUser.talk2tmId,
    toTalk2tmId: targetProfile.talk2tmId,
    toUid: targetProfile.uid,
    conversationId,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  tx.setInvite(inviteId, invite);
  return { status: 'invited', invite };
}

export async function executeAcceptInviteTransaction(
  tx: InvitePairTransactionAdapter,
  invite: Pick<ConversationInvite, 'inviteId' | 'conversationId' | 'fromUid' | 'fromTalk2tmId' | 'fromDisplayName' | 'toUid'>,
  currentUser: { uid: string; talk2tmId: string; displayName: string },
  nowIso: string = new Date().toISOString()
): Promise<Conversation> {
  if (!invite?.inviteId || !currentUser?.uid) {
    throw new Error(t('err.inviteNoLongerPending'));
  }

  const { conversationId, inviteId } = buildCanonicalPairIds(invite.fromUid, currentUser.uid);
  const effectiveInviteId = invite.inviteId || inviteId;
  const effectiveConvId = invite.conversationId || conversationId;

  // Todas as leituras antes de qualquer escrita
  const [blocked, existingConv, existingInvite] = await Promise.all([
    tx.isPairBlocked(invite.fromUid, currentUser.uid),
    tx.getConversation(effectiveConvId),
    tx.getInvite(effectiveInviteId),
  ]);

  if (blocked) {
    throw new Error(t('safety.errBlockedInteraction'));
  }

  if (existingConv) {
    return existingConv;
  }

  if (!existingInvite) {
    throw new Error(t('err.inviteNoLongerPending'));
  }

  const isSelfSender = existingInvite.fromUid === currentUser.uid;
  const partner = isSelfSender
    ? {
        uid: existingInvite.toUid,
        talk2tmId: existingInvite.toTalk2tmId,
        displayName: existingInvite.toTalk2tmId,
      }
    : {
        uid: existingInvite.fromUid,
        talk2tmId: existingInvite.fromTalk2tmId,
        displayName: existingInvite.fromDisplayName,
      };

  if (existingInvite.status === 'accepted') {
    const recoveredConv = buildCanonicalConversationDoc(partner, currentUser, nowIso);
    tx.setConversation(effectiveConvId, recoveredConv);
    return recoveredConv;
  }

  if (existingInvite.status !== 'pending' || existingInvite.toUid !== currentUser.uid) {
    throw new Error(t('err.inviteNoLongerPending'));
  }

  tx.updateInvite(effectiveInviteId, {
    status: 'accepted',
    updatedAt: nowIso,
  });

  const newConv = buildCanonicalConversationDoc(partner, currentUser, nowIso);
  tx.setConversation(effectiveConvId, newConv);
  return newConv;
}

function createFirestoreInviteTxAdapter(
  db: Firestore,
  tx: Parameters<Parameters<typeof runTransaction>[1]>[0],
  fromUid: string
): InvitePairTransactionAdapter {
  return {
    async getConversation(conversationId: string): Promise<Conversation | null> {
      const snap = await tx.get(doc(db, 'conversations', conversationId));
      return snap.exists() ? (snap.data() as Conversation) : null;
    },
    async getInvite(inviteId: string): Promise<ConversationInvite | null> {
      const snap = await tx.get(doc(db, 'conversationInvites', inviteId));
      return snap.exists() ? (snap.data() as ConversationInvite) : null;
    },
    async isPairBlocked(uidA: string, uidB: string): Promise<boolean> {
      if (isLocallyBlockedPair(uidA, uidB)) {
        return true;
      }
      const [b1, b2] = await Promise.all([
        tx.get(doc(db, 'userBlocks', `${uidA}_${uidB}`)),
        tx.get(doc(db, 'userBlocks', `${uidB}_${uidA}`)),
      ]);
      if (b1.exists() || b2.exists()) {
        const peerUid = fromUid === uidA ? uidB : uidA;
        addBlockedUidLocally(fromUid, peerUid);
        return true;
      }
      return false;
    },
    setInvite(inviteId: string, invite: ConversationInvite): void {
      tx.set(doc(db, 'conversationInvites', inviteId), invite);
    },
    updateInvite(inviteId: string, fields: Partial<ConversationInvite>): void {
      tx.update(doc(db, 'conversationInvites', inviteId), fields);
    },
    setConversation(conversationId: string, conversation: Conversation): void {
      tx.set(doc(db, 'conversations', conversationId), conversation);
    },
  };
}

async function sendInviteToTargetProfile(
  db: Firestore,
  fromUser: { uid: string; talk2tmId: string; displayName: string },
  targetProfile: UserProfile
): Promise<{ status: 'invited' | 'already_connected'; invite?: ConversationInvite; conversation?: Conversation }> {
  assertOnlineForInviteOperation();

  if (targetProfile.uid === fromUser.uid) {
    throw new Error(t('err.cannotInviteSelf'));
  }

  if (isLocallyBlockedPair(fromUser.uid, targetProfile.uid)) {
    throw new Error(t('safety.errBlockedInteraction'));
  }

  await recordInviteRateLimitAttempt(fromUser.uid);

  const { inviteId } = buildCanonicalPairIds(fromUser.uid, targetProfile.uid);
  try {
    return await runTransaction(db, async (tx) => {
      const adapter = createFirestoreInviteTxAdapter(db, tx, fromUser.uid);
      return await executeSendInvitePairTransaction(adapter, fromUser, targetProfile);
    });
  } catch (err) {
    if (isDomainInviteError(err)) {
      throw err;
    }
    if (isFirestoreNetworkOfflineError(err)) {
      throw new Error(t('err.inviteOfflineUnavailable'));
    }
    handleFirestoreError(err, OperationType.WRITE, `conversationInvites/${inviteId}`);
  }
}

/**
 * Descoberta e Convite por Número de Telefone exato (via hash SHA-256 em phoneLookup).
 * Não expõe números brutos nem permite enumeração de utilizadores.
 */
export async function sendConversationInviteByPhone(
  fromUser: { uid: string; talk2tmId: string; displayName: string },
  rawTargetPhone: string
): Promise<{
  status: 'invited' | 'already_connected';
  invite?: ConversationInvite;
  conversation?: Conversation;
  targetDisplayName: string;
}> {
  assertOnlineForInviteOperation();

  const phoneCheck = normalizePhoneNumber(rawTargetPhone);
  if (!phoneCheck.valid || !phoneCheck.e164) {
    throw new Error(phoneCheck.error || t('onboarding.errPhoneInvalid'));
  }

  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) {
    throw new Error(t('err.authRequiredForContacts'));
  }

  const phoneHash = await hashPhoneNumber(phoneCheck.e164);
  let directoryEntry: PhoneDirectoryEntry | null = null;
  try {
    const lookupSnap = await getDocFromServer(doc(db, 'phoneLookup', phoneHash)).catch((err) => {
      if (isFirestoreNetworkOfflineError(err)) {
        throw new Error(t('err.inviteOfflineUnavailable'));
      }
      return getDoc(doc(db, 'phoneLookup', phoneHash));
    });
    if (lookupSnap.exists()) {
      directoryEntry = lookupSnap.data() as PhoneDirectoryEntry;
    }
  } catch (err) {
    if (isDomainInviteError(err)) throw err;
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    handleFirestoreError(err, OperationType.GET, `phoneLookup/${phoneHash}`);
  }

  if (!directoryEntry || directoryEntry.active === false) {
    throw new Error(t('err.phoneNotFound'));
  }
  if (directoryEntry.uid === fromUser.uid) {
    throw new Error(t('err.cannotInviteSelfPhone'));
  }

  // Confirma perfil ativo em userProfiles (mantém consistência de regras)
  let targetProfile: UserProfile | null = null;
  try {
    const profileSnap = await getDoc(doc(db, 'userProfiles', directoryEntry.talk2tmId));
    if (profileSnap.exists()) {
      targetProfile = profileSnap.data() as UserProfile;
    }
  } catch (err) {
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    handleFirestoreError(err, OperationType.GET, `userProfiles/${directoryEntry.talk2tmId}`);
  }

  if (!targetProfile || targetProfile.active === false) {
    throw new Error(t('err.contactUnavailable'));
  }

  const res = await sendInviteToTargetProfile(db, fromUser, targetProfile);
  return {
    ...res,
    targetDisplayName: targetProfile.displayName,
  };
}

/**
 * Descoberta e Convite por @username exato.
 * Contas com privacidade 'private' são bloqueadas pelas regras de Firestore e devolvem o mesmo erro neutro
 * que um utilizador inexistente, evitando enumeração ou fuga de existência.
 */
export async function sendConversationInviteByUsername(
  fromUser: { uid: string; talk2tmId: string; displayName: string },
  rawTargetUsername: string
): Promise<{
  status: 'invited' | 'already_connected';
  invite?: ConversationInvite;
  conversation?: Conversation;
  targetDisplayName: string;
}> {
  assertOnlineForInviteOperation();

  const cleaned = String(rawTargetUsername || '').trim().replace(/^@+/, '');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._]{2,23}$/.test(cleaned)) {
    throw new Error(t('err.usernameFormat'));
  }

  const usernameLower = cleaned.toLowerCase();
  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) {
    throw new Error(t('err.authRequiredForContacts'));
  }

  let directoryEntry: UsernameDirectoryEntry | null = null;
  try {
    const lookupSnap = await getDocFromServer(doc(db, 'usernames', usernameLower)).catch((err: any) => {
      if (err?.code === 'permission-denied') {
        throw err;
      }
      if (isFirestoreNetworkOfflineError(err)) {
        throw new Error(t('err.inviteOfflineUnavailable'));
      }
      return getDoc(doc(db, 'usernames', usernameLower));
    });
    if (lookupSnap.exists()) {
      directoryEntry = lookupSnap.data() as UsernameDirectoryEntry;
    }
  } catch (err: any) {
    if (err?.code === 'permission-denied') {
      throw new Error(t('err.usernameNotFound'));
    }
    if (isDomainInviteError(err)) throw err;
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    handleFirestoreError(err, OperationType.GET, `usernames/${usernameLower}`);
  }

  if (!directoryEntry || directoryEntry.visibility === 'private') {
    throw new Error(t('err.usernameNotFound'));
  }
  if (directoryEntry.uid === fromUser.uid) {
    throw new Error(t('err.cannotInviteSelfUsername'));
  }

  let targetProfile: UserProfile | null = null;
  try {
    const profileSnap = await getDoc(doc(db, 'userProfiles', directoryEntry.talk2tmId));
    if (profileSnap.exists()) {
      targetProfile = profileSnap.data() as UserProfile;
    }
  } catch (err) {
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    handleFirestoreError(err, OperationType.GET, `userProfiles/${directoryEntry.talk2tmId}`);
  }

  if (!targetProfile || targetProfile.active === false) {
    throw new Error(t('err.usernameNotFound'));
  }

  const res = await sendInviteToTargetProfile(db, fromUser, targetProfile);
  return {
    ...res,
    targetDisplayName: targetProfile.displayName,
  };
}

/**
 * Convite direto para uma pessoa listada no diretório "Explorar Pessoas".
 * Revalida publicDirectory/{uid} no servidor antes de avançar para impedir convites
 * a contas que tenham acabado de mudar para 'username' ou 'private'.
 */
export async function sendConversationInviteToPublicUser(
  fromUser: { uid: string; talk2tmId: string; displayName: string },
  target: { uid: string; talk2tmId: string; displayName: string }
): Promise<{
  status: 'invited' | 'already_connected';
  invite?: ConversationInvite;
  conversation?: Conversation;
  targetDisplayName: string;
}> {
  assertOnlineForInviteOperation();

  if (!target?.uid || !target?.talk2tmId) {
    throw new Error(t('err.contactUnavailable'));
  }
  if (target.uid === fromUser.uid) {
    throw new Error(t('err.cannotInviteSelfUsername'));
  }

  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) {
    throw new Error(t('err.authRequiredForContacts'));
  }

  // Reconfirma estado público atual no servidor antes de enviar o convite
  try {
    const dirSnap = await getDocFromServer(doc(db, 'publicDirectory', target.uid)).catch((err: any) => {
      if (isFirestoreNetworkOfflineError(err)) {
        throw new Error(t('err.inviteOfflineUnavailable'));
      }
      if (err?.code === 'permission-denied') {
        throw new Error(t('err.contactUnavailable'));
      }
      return getDoc(doc(db, 'publicDirectory', target.uid));
    });
    const dirData = dirSnap.exists()
      ? (dirSnap.data() as { visibility?: string; active?: boolean })
      : null;
    if (!dirData || dirData.active !== true || dirData.visibility !== 'public') {
      throw new Error(t('err.contactUnavailable'));
    }
  } catch (err) {
    if (isDomainInviteError(err)) throw err;
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    handleFirestoreError(err, OperationType.GET, `publicDirectory/${target.uid}`);
  }

  let targetProfile: UserProfile | null = null;
  try {
    const profileSnap = await getDoc(doc(db, 'userProfiles', target.talk2tmId));
    if (profileSnap.exists()) {
      targetProfile = profileSnap.data() as UserProfile;
    }
  } catch (err) {
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    handleFirestoreError(err, OperationType.GET, `userProfiles/${target.talk2tmId}`);
  }

  if (!targetProfile || targetProfile.active === false || targetProfile.uid !== target.uid) {
    throw new Error(t('err.contactUnavailable'));
  }

  const res = await sendInviteToTargetProfile(db, fromUser, targetProfile);
  return {
    ...res,
    targetDisplayName: targetProfile.displayName || target.displayName,
  };
}

/**
 * Fluxo Bilateral: Conta A procura Talk2TM ID da Conta B e envia convite direcionado (toUid obrigatório).
 */
export async function sendConversationInvite(
  fromUser: { uid: string; talk2tmId: string; displayName: string },
  targetTalk2tmId: string
): Promise<{ status: 'invited' | 'already_connected'; invite?: ConversationInvite; conversation?: Conversation }> {
  assertOnlineForInviteOperation();

  const cleanTargetId = targetTalk2tmId.trim().toUpperCase();
  if (!/^TM-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(cleanTargetId)) {
    throw new Error(t('err.invalidCodeFormat'));
  }
  if (cleanTargetId === fromUser.talk2tmId) {
    throw new Error(t('err.cannotInviteSelfCode'));
  }

  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) {
    throw new Error(t('err.authRequiredForInvite'));
  }

  let targetProfile: UserProfile | null = null;
  try {
    const profileSnap = await getDoc(doc(db, 'userProfiles', cleanTargetId));
    if (profileSnap.exists()) {
      targetProfile = profileSnap.data() as UserProfile;
    }
  } catch (err) {
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    handleFirestoreError(err, OperationType.GET, `userProfiles/${cleanTargetId}`);
  }

  if (!targetProfile || targetProfile.active === false) {
    throw new Error(t('err.codeNotFound'));
  }

  return await sendInviteToTargetProfile(db, fromUser, targetProfile);
}

/**
 * Conta B aceita convite pendente e cria a conversa bilateral (participantA + participantB)
 * dentro de uma única transação atómica do Firestore.
 */
export async function acceptConversationInvite(
  invite: ConversationInvite,
  currentUser: { uid: string; talk2tmId: string; displayName: string }
): Promise<Conversation> {
  assertOnlineForInviteOperation();

  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) {
    throw new Error(t('err.authRequiredForAccept'));
  }

  try {
    return await runTransaction(db, async (tx) => {
      const adapter = createFirestoreInviteTxAdapter(db, tx, currentUser.uid);
      return await executeAcceptInviteTransaction(adapter, invite, currentUser);
    });
  } catch (err) {
    if (isDomainInviteError(err)) {
      throw err;
    }
    if (isFirestoreNetworkOfflineError(err)) {
      throw new Error(t('err.inviteOfflineUnavailable'));
    }
    if ((err as { code?: string })?.code === 'permission-denied') {
      throw new Error(t('err.inviteNoLongerPending'));
    }
    handleFirestoreError(err, OperationType.WRITE, `conversationInvites/${invite.inviteId}`);
  }
}

/**
 * Conta B recusa um convite pendente (apenas se ainda estiver pendente).
 */
export async function declineConversationInvite(inviteId: string): Promise<void> {
  assertOnlineForInviteOperation();

  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) return;
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, 'conversationInvites', inviteId);
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error(t('err.inviteNoLongerPending'));
      }
      const inv = snap.data() as ConversationInvite;
      if (inv.status !== 'pending') {
        throw new Error(t('err.inviteNoLongerPending'));
      }
      tx.update(ref, {
        status: 'declined',
        updatedAt: new Date().toISOString(),
      });
    });
  } catch (err) {
    if (isDomainInviteError(err)) throw err;
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    if ((err as { code?: string })?.code === 'permission-denied') {
      throw new Error(t('err.inviteNoLongerPending'));
    }
    handleFirestoreError(err, OperationType.UPDATE, `conversationInvites/${inviteId}`);
  }
}

/**
 * Conta A cancela um convite pendente enviado (apenas se ainda estiver pendente).
 */
export async function cancelConversationInvite(inviteId: string): Promise<void> {
  assertOnlineForInviteOperation();

  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) return;
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, 'conversationInvites', inviteId);
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error(t('err.inviteNoLongerPending'));
      }
      const inv = snap.data() as ConversationInvite;
      if (inv.status !== 'pending') {
        throw new Error(t('err.inviteNoLongerPending'));
      }
      tx.update(ref, {
        status: 'cancelled',
        updatedAt: new Date().toISOString(),
      });
    });
  } catch (err) {
    if (isDomainInviteError(err)) throw err;
    if (isFirestoreNetworkOfflineError(err)) throw new Error(t('err.inviteOfflineUnavailable'));
    if ((err as { code?: string })?.code === 'permission-denied') {
      throw new Error(t('err.inviteNoLongerPending'));
    }
    handleFirestoreError(err, OperationType.UPDATE, `conversationInvites/${inviteId}`);
  }
}

/**
 * Escuta convites pendentes recebidos por Conta B (incluindo estado local pendente de sincronização).
 */
export function subscribeToIncomingInvites(
  myUid: string,
  onUpdate: (invites: ConversationInvite[]) => void
): Unsubscribe | null {
  if (!firestoreDb || !isAuthValidAndNonAnonymous() || !myUid) return null;
  const q = query(collection(firestoreDb, 'conversationInvites'), where('toUid', '==', myUid));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: ConversationInvite[] = [];
      snapshot.forEach((d) => {
        const inv = d.data() as ConversationInvite;
        if (inv.status === 'pending') {
          list.push({
            ...inv,
            pendingSync: d.metadata.hasPendingWrites,
          });
        }
      });
      list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      onUpdate(list);
    },
    (err) => {
      console.warn('Erro ao ouvir convites recebidos:', err);
    }
  );
}

/**
 * Escuta convites enviados por Conta A (pendentes ou recém-aceitos, distinguindo escritas ainda não confirmadas).
 */
export function subscribeToOutgoingInvites(
  myUid: string,
  onUpdate: (invites: ConversationInvite[]) => void
): Unsubscribe | null {
  if (!firestoreDb || !isAuthValidAndNonAnonymous() || !myUid) return null;
  const q = query(collection(firestoreDb, 'conversationInvites'), where('fromUid', '==', myUid));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: ConversationInvite[] = [];
      snapshot.forEach((d) => {
        const inv = d.data() as ConversationInvite;
        if (inv.status === 'pending' || inv.status === 'accepted') {
          list.push({
            ...inv,
            pendingSync: d.metadata.hasPendingWrites,
          });
        }
      });
      list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      onUpdate(list);
    },
    (err) => {
      console.warn('Erro ao ouvir convites enviados:', err);
    }
  );
}

/**
 * Escuta todas as conversas bilaterais em que o utilizador é participantA ou participantB.
 */
export function subscribeToUserConversations(
  myUid: string,
  onUpdate: (conversations: Conversation[], meta?: { fromCache: boolean }) => void
): Unsubscribe | null {
  if (!firestoreDb || !isAuthValidAndNonAnonymous() || !myUid) return null;

  const convMapA = new Map<string, Conversation>();
  const convMapB = new Map<string, Conversation>();
  let fromCacheA = true;
  let fromCacheB = true;

  const emitMerged = () => {
    const merged = new Map<string, Conversation>();
    convMapA.forEach((v, k) => merged.set(k, v));
    convMapB.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values()).sort((a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || '')
    );
    onUpdate(list, { fromCache: fromCacheA && fromCacheB });
  };

  const unsubA = onSnapshot(
    query(collection(firestoreDb, 'conversations'), where('participantA', '==', myUid)),
    (snap) => {
      fromCacheA = snap.metadata.fromCache;
      convMapA.clear();
      snap.forEach((d) => {
        const c = d.data() as Conversation;
        convMapA.set(c.conversationId || d.id, c);
      });
      emitMerged();
    },
    (err) => console.warn('Erro ao ouvir conversas (A):', err)
  );

  const unsubB = onSnapshot(
    query(collection(firestoreDb, 'conversations'), where('participantB', '==', myUid)),
    (snap) => {
      fromCacheB = snap.metadata.fromCache;
      convMapB.clear();
      snap.forEach((d) => {
        const c = d.data() as Conversation;
        convMapB.set(c.conversationId || d.id, c);
      });
      emitMerged();
    },
    (err) => console.warn('Erro ao ouvir conversas (B):', err)
  );

  return () => {
    unsubA();
    unsubB();
  };
}

/**
 * Marca mensagens como deletadas na nuvem para o usuário especificado (deletedFor: [uid]).
 * Isso impede que as mensagens voltem a aparecer quando a mesma conta for aberta em outros aparelhos,
 * mantendo o histórico visível apenas para o outro participante da conversa.
 */
export async function markFirestoreMessagesDeletedForUser(
  channelId: string,
  messageIds: string[],
  userId: string,
  isConversation: boolean = false
): Promise<void> {
  if (!firestoreDb || messageIds.length === 0 || !userId) return;

  try {
    const batch = writeBatch(firestoreDb);
    for (const msgId of messageIds) {
      const docRef = isConversation
        ? doc(firestoreDb, 'conversations', channelId, 'messages', msgId)
        : doc(firestoreDb, 'messages', msgId);

      batch.update(docRef, {
        deletedFor: arrayUnion(userId),
      });
    }
    await batch.commit();
    console.info(`Talk2TM [Sync]: ${messageIds.length} mensagens marcadas como excluídas no Firestore para ${userId}`);
  } catch (err) {
    console.warn('Erro ao marcar mensagens como excluídas no Firestore:', err);
  }
}

/**
 * Busca diretamente no servidor Firestore as mensagens mais recentes de uma sala ou conversa.
 * Essencial após retorno do PWA do repouso (visibilitychange / focus / online) para garantir
 * recuperação imediata mesmo quando o WebSocket em segundo plano foi suspenso pelo sistema operacional.
 */
export async function fetchLatestMessagesFromServer(
  channelId: string,
  isConversation: boolean = false,
  myUid?: string
): Promise<Message[]> {
  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) {
    return [];
  }

  const effectiveUid = myUid || getCurrentAuthUser()?.uid || '';

  const mapSnapshot = (snapshot: { forEach: (cb: (d: { id: string; data: () => any }) => void) => void }): Message[] => {
    const messages: Message[] = [];
    snapshot.forEach((d) => {
      const data = d.data();
      if (effectiveUid && data.deletedFor && Array.isArray(data.deletedFor) && data.deletedFor.includes(effectiveUid)) {
        return;
      }
      if (isConversation) {
        messages.push({
          messageId: data.messageId || d.id,
          room: channelId,
          conversationId: channelId,
          sender: data.senderTalk2tmId || data.sender || '',
          senderTalk2tmId: data.senderTalk2tmId || '',
          senderId: data.senderId,
          text: data.text,
          clientId: data.clientId,
          createdAt: data.createdAt,
          status: 'synced',
          deletedFor: data.deletedFor || [],
        });
      } else {
        messages.push({
          ...data,
          messageId: data.messageId || d.id,
          status: 'synced',
        } as Message);
      }
    });
    return selectLatestMessages(messages, 80);
  };

  const orderedQuery = isConversation
    ? query(collection(db, 'conversations', channelId, 'messages'), orderBy('createdAt', 'desc'), limit(80))
    : query(collection(db, 'messages'), where('room', '==', channelId), orderBy('createdAt', 'desc'), limit(80));

  const unorderedQuery = isConversation
    ? query(collection(db, 'conversations', channelId, 'messages'))
    : query(collection(db, 'messages'), where('room', '==', channelId));

  const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
    Promise.race([
      promise,
      new Promise<T>((_, reject) => setTimeout(() => reject(new Error('firestore_server_timeout')), ms)),
    ]);

  try {
    const snap = await withTimeout(getDocsFromServer(orderedQuery), 4500);
    return mapSnapshot(snap);
  } catch {
    // Pode falhar por índice composto ausente, timeout de socket ou rede momentaneamente indisponível
    try {
      const snapUnordered = await withTimeout(getDocsFromServer(unorderedQuery), 4500);
      return mapSnapshot(snapUnordered);
    } catch {
      try {
        const cachedOrdered = await getDocs(orderedQuery);
        return mapSnapshot(cachedOrdered);
      } catch {
        try {
          const cachedUnordered = await getDocs(unorderedQuery);
          return mapSnapshot(cachedUnordered);
        } catch {
          return [];
        }
      }
    }
  }
}

/**
 * Busca metadados atualizados da sala ou conversa diretamente do servidor
 * para manter lastRead sincronizado entre dispositivos.
 */
export async function fetchChannelMetadataFromServer(
  channelId: string,
  isConversation: boolean = false
): Promise<Room | Conversation | null> {
  const { db, configured } = await initFirebase();
  if (!configured || !db || !isAuthValidAndNonAnonymous()) {
    return null;
  }

  const docRef = isConversation ? doc(db, 'conversations', channelId) : doc(db, 'rooms', channelId);
  try {
    const snap = await Promise.race([
      getDocFromServer(docRef),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('firestore_meta_timeout')), 4000)),
    ]);
    return snap.exists() ? (snap.data() as Room | Conversation) : null;
  } catch {
    try {
      const cached = await getDoc(docRef);
      return cached.exists() ? (cached.data() as Room | Conversation) : null;
    } catch {
      return null;
    }
  }
}

/**
 * Monitora o próprio documento userProfiles/{talk2tmId} em tempo real enquanto a sessão está aberta,
 * permitindo aplicar desativação administrativa imediatamente sem esperar nova autenticação.
 */
export function subscribeToOwnUserProfile(
  talk2tmId: string,
  onProfile: (profile: UserProfile) => void
): Unsubscribe {
  if (!firestoreDb || !talk2tmId || !isAuthValidAndNonAnonymous()) {
    return () => {};
  }
  const ref = doc(firestoreDb, 'userProfiles', talk2tmId);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onProfile(snap.data() as UserProfile);
      }
    },
    (err) => {
      console.debug('Talk2TM: Listener de estado do perfil encerrado:', err?.message);
    }
  );
}

